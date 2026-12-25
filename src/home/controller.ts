/**
 * HM-01 controller.ts: the Home controller (rows, chips, the selected chip, loading, refresh, the editor's save, the
 * re-tap signal), the home_prefs resolver and edit, and the first-load line's state. A port of StashTV-Flutter
 * lib/features/home/state/home_controller.dart, home_retap.dart, first_load_line.dart, data/home_source.dart and the
 * chip-selection and refresh logic of home_root_screen.dart (lines 184-300) and home_chip_list.dart (lines 152-185).
 * Interface: src/home/api.ts (rules H1-H9); this file imports only types from it.
 *
 * No timers and no globals: everything waits only on the injected services; the connection-back rule listens to the
 * injected `Online`. Methods resolve void and put a failure into the state (H7); saveRows resolves a Result.
 */

import type { IndexView, PrefsEditEntry, RequestOptions, Result, ToastyError, Unsubscribe, HomePrefsDoc } from "../core/api";
import type { JsonMap } from "../core/contract";
import { fail, isConnectivityError, ok, toastyError } from "../core/errors";
import type { SavedFilter } from "../filters/api";
import type { HomeChip, HomeController, HomeControllerDeps, HomePrefs, HomeRowSpec, HomeState }
  from "./api";
import { AutoRetryGate, createHomeForYouList, createHomeRowForYouList, createHomeRowList, HomeRowForYouListImpl, HomeRowListImpl } from "./lists";
import type { HomeListBase } from "./lists";
import type { BrowseItem } from "./api";
import { DEFAULT_HOME_FILTER_KIT, DEFAULT_SORT_OF_KIND, frontPageContentOf, HOME_FOR_YOU_CHIP, homeChipsOf, homeRowChipId, isRandomSort,
  resolveHomeRowsDetailed, uiWithFrontPageContent, withKeptSavedFilterRows } from "./rows";
import type { HomeFilterKit, ResolvedHomeRow } from "./rows";
import { createHomeSnapshotStore } from "./snapshot";
import type { SortSpec } from "../filters/api";
import type { HomeSortPick } from "./sortCatalog";
import { allowsForYouSort, FOR_YOU_SORT_KEY } from "./foryouSort";
import { preloadNetwork } from "./preloadGate";
import { readSortMemory, reconcileSortMemory, writeSortMemory } from "./sortMemory";

/** homeKeptRowLists: most row lists kept in memory while their chip is not shown (R09, H-052). */
export const HOME_KEPT_ROW_LISTS = 2;

/** A kept row list older than this is shown as it is and read again quietly in place (the app's shelf rule: five minutes). */
export const HOME_LIST_STALE_MS = 5 * 60 * 1000;

/** Chip prefetch (the owner's policy, 2026-12-23): every row chip's first page is read in advance, nearest to the open chip first, and the
 *  chips pointed at, focused or scrolled into view before the others. The wait between two reads, and before looking again while a read of
 *  the user's is running. */
export const HOME_PREFETCH_GAP_MS = 250;
/** Reads in advance that run at the same time. */
export const HOME_PREFETCH_PARALLEL = 2;
/** A read over HOME_PREFETCH_SLOW_READ_MS: for HOME_PREFETCH_SLOW_FOR_MS one read at a time, HOME_PREFETCH_BACKOFF times the gap apart. */
export const HOME_PREFETCH_SLOW_READ_MS = 1500;
export const HOME_PREFETCH_SLOW_FOR_MS = 30_000;
export const HOME_PREFETCH_BACKOFF = 4;
/** A read still open after this long no longer holds up the next one. */
export const HOME_PREFETCH_STUCK_MS = 8000;
/** A failed read is tried again after this long, twice as long after each further failure, at most HOME_PREFETCH_RETRY_MAX_MS. */
export const HOME_PREFETCH_RETRY_MS = 30_000;
export const HOME_PREFETCH_RETRY_MAX_MS = 5 * 60_000;
/** A 2g/3g class link: cards only, for this many nearest chips. */
export const HOME_PREFETCH_SLOW_CHIPS = 2;
/** Pictures are asked for in advance for this many chips nearest to the open chip (or to the one pointed at or scrolled into view). */
export const HOME_PICTURE_CHIPS = 6;
/** Chip prefetch: how many of a chip's first cards have their pictures asked for in advance: the cards of the first screen (about one card per
 *  420 px of width and per 300 px of height), at least 6, at most 24. */
export function homeWarmCount(width: number, height: number): number {
  return Math.min(24, Math.max(6, Math.max(1, Math.floor(width / 420)) * Math.max(1, Math.ceil(height / 300))));
}

/** What the picture side of the preload is told: a chip's first items (none: not wanted any more), and whether it is the one pointed at. */
export type HomeWarmSink = (chipId: string, items: ReadonlyArray<BrowseItem>, urgent: boolean) => Promise<void> | void;

/** Home chip sort: a burst of Sort presses reads the list once, this long after the last press (Feed's FEED_SETTLE_MS). */
export const HOME_SORT_SETTLE_MS = 300;

/** One chip's sort pick with the identity of the row it was made for (a row that changed in Stash drops its pick). */
interface SortRecord {
  readonly pick: HomeSortPick;
  readonly stableKey: string;
}

function pickMap(m: ReadonlyMap<string, SortRecord>): ReadonlyMap<string, HomeSortPick> {
  const out = new Map<string, HomeSortPick>();
  for (const [id, r] of m) out.set(id, r.pick);
  return out;
}

// =====================================================================================================================
// home_prefs (H3; review B-5: one resolver)
// =====================================================================================================================

/** The one resolver of home_prefs: `last_chip` when it is a non-empty text other than "foryou", else null (For you). */
export function readHomePrefs(doc: HomePrefsDoc): HomePrefs {
  const c = doc.last_chip;
  return { lastChip: typeof c === "string" && c !== "" && c !== HOME_FOR_YOU_CHIP ? c : null };
}

/** The edit that stores the selected chip; For you is stored as the default (the key removed, `null`). */
export function homeChipEdit(chipId: string, ids: { readonly id: string; readonly at: number }):
  PrefsEditEntry & { readonly doc: "home_prefs" } {
  return {
    target: "prefs", doc: "home_prefs",
    set: { last_chip: chipId === HOME_FOR_YOU_CHIP ? null : chipId },
    id: ids.id, at: ids.at,
  };
}

// The first-load line (C-H07): firstLoadLineOf lives in src/core/firstLoadLine.ts since build status P1; re-exported here.
export { firstLoadLineOf } from "../core/firstLoadLine";

// =====================================================================================================================
// The controller
// =====================================================================================================================

/** S2: a read that rejects (a bug below) becomes an "unknown" failed result, logged, so the state can show Retry (H7). */
async function guarded<T>(deps: HomeControllerDeps, what: string, run: () => Promise<Result<T>>): Promise<Result<T>> {
  try {
    return await run();
  } catch (e) {
    deps.platform.log.error(`[toasty] home: ${what} threw`, e);
    return fail(toastyError("unknown", `home: ${what} threw`, { cause: e }));
  }
}

/** Saved filters of every kind (FindSavedFilters; home_source.dart savedFilters). */
async function readSavedFilters(deps: HomeControllerDeps, kit: HomeFilterKit, opts?: RequestOptions):
  Promise<Result<ReadonlyArray<SavedFilter>>> {
  const r = await guarded(deps, "FindSavedFilters", () => deps.stash.gql.request("FindSavedFilters", {}, opts));
  if (!r.ok) return r;
  return ok(r.value.findSavedFilters.map((f) => kit.parseSavedFilter(f)));
}

/** X3: the chip this TAB shows, kept in sessionStorage so a reload of a page in between (the watch page, then Back) opens Home on the
 *  chip the reader left. It wins over the stored preference (home_prefs.last_chip, which is read when the store has loaded and
 *  can name an older chip); a new tab has none and uses the preference. Every access is guarded: storage may be blocked. */
const TAB_CHIP_KEY = "toasty.home.chip.v1";
function readTabChip(): string | null {
  try {
    const v = window.sessionStorage.getItem(TAB_CHIP_KEY);
    return typeof v === "string" && v !== "" ? v : null;
  } catch {
    return null;
  }
}
function writeTabChip(id: string): void {
  try {
    window.sessionStorage.setItem(TAB_CHIP_KEY, id);
  } catch { /* blocked or full: the preference is used */ }
}

class HomeControllerImpl implements HomeController {
  private phase: HomeState["phase"] = "loading";
  private content: ReadonlyArray<JsonMap> = [];
  private savedFilters: ReadonlyArray<SavedFilter> = [];
  private resolved: ReadonlyArray<ResolvedHomeRow> = [];
  private failure: ToastyError | null = null;
  private saving = false;
  /** The chip the user chose (may name a row not listed yet). */
  private chosen: string = HOME_FOR_YOU_CHIP;
  /** The chips to apply once the rows are known, in order: this tab's own chip, then the stored one (home_root_screen.dart
   *  _pendingChip is the stored one alone). The first that exists now is applied; none: For you. */
  private pending: ReadonlyArray<string>;
  private st: HomeState;
  private readonly listeners = new Set<(s: HomeState) => void>();
  private readonly retapListeners = new Set<() => void>();
  private readonly lists = new Map<string, HomeListBase>();
  private readonly listOffs = new Map<string, Unsubscribe>();
  /** Hidden row chips whose list is kept, least recently hidden first (R09). */
  private hidden: string[] = [];
  private disposed = false;
  /** When each kept row list was read last (platform clock ms): an old one is shown as it is and read again quietly. */
  private readonly stamps = new Map<string, number>();
  /** True once the saved filters were read in full (this.savedFilters is real): saveRows prunes the sort memory only then. */
  private savedFiltersRead = false;
  /** Chip prefetch: on while the Home screen asked for it (off while the tab is hidden or Home is left). */
  private prefetchOn = false;
  /** Called when no chip is left to read (every chip read, or its read failed and waits for its retry): the screen's next warm step. */
  private idleSink: (() => void) | null = null;
  /** The spec keys read in advance since the last refresh or scan change (the 2g/3g limit counts them). */
  private readonly prefetched = new Set<string>();
  /** The reads in advance that are open, by chip. A `stuck` one no longer counts against HOME_PREFETCH_PARALLEL. */
  private readonly waits = new Map<string, { readonly key: string; readonly started: number; readonly pointed: boolean; off: Unsubscribe; timer: number; stuck: boolean }>();
  /** Failed reads by spec key: when to try again and how often it has failed. */
  private readonly retries = new Map<string, { readonly at: number; readonly tries: number; readonly offline: boolean }>();
  private readsStarted = 0;
  private slowUntil = 0;
  /** A read failed for want of a connection: nothing is read in advance before this time (or the connection's return). */
  private netHoldUntil = 0;
  private prefetchTimer: number | null = null;
  private retryTimer: number | null = null;
  private refreshing = false;
  /** A refresh failed: no prefetch read starts until a refresh succeeds or a chip is pressed. */
  private prefetchHold = false;
  /** Chip pictures: told the first items of the chips whose pictures are wanted, nearest first (none: that chip's are not wanted any more;
   *  urgent: the chip pointed at). The Home screen sets it. */
  private warmSink: HomeWarmSink | null = null;
  /** The chips the sink holds pictures for, the last plan told to it, the chips hinted by the reader (front of the read order), the chip the
   *  picture window is centered on instead of the open one, and the chip pointed at. */
  private readonly warmed = new Set<string>();
  private warmPlan = "";
  private front: ReadonlyArray<string> = [];
  private center: string | null = null;
  private urgent: string | null = null;
  /** Home chip sort: what the Sort control shows (picks) and what the shown lists were built from (applied); applied follows picks when
   *  the press burst settles. Every press changes `picks` at once and re-arms one timer: no read per press. */
  private readonly picks = new Map<string, SortRecord>();
  private readonly applied = new Map<string, SortRecord>();
  private readonly effective = new Map<string, { readonly base: HomeRowSpec; readonly rec: SortRecord; readonly spec: HomeRowSpec }>();
  private sortRev = 0;
  private sortTimer: number | null = null;
  /** Generation of the rows read (H-127): an answer for an older run is ignored. */
  private loadRun = 0;
  private wasOnline: boolean;
  private readonly offOnline: Unsubscribe;
  private readonly retryGate: AutoRetryGate;

  constructor(private readonly deps: HomeControllerDeps, private readonly kit: HomeFilterKit) {
    let stored: string | null = null;
    try {
      stored = readHomePrefs(deps.store.prefs("home_prefs")).lastChip;
    } catch (e) {
      deps.platform.log.warn("[toasty] home: home_prefs could not be read", e);
    }
    // Y4: a damaged or unknown tab value is ignored in publish (it is not a chip that exists now); the stored preference is tried next.
    const candidates: string[] = [];
    const tab = readTabChip();
    if (tab !== null) candidates.push(tab);
    if (stored !== null && stored !== "") candidates.push(stored);
    this.pending = candidates;
    this.st = this.compose();
    this.wasOnline = deps.online.isOnline();
    this.retryGate = new AutoRetryGate(deps.platform);
    // H8 (rule R9, CAP-2): rows that failed load again when the connection comes back.
    this.offOnline = deps.online.subscribe((online) => {
      const back = online && !this.wasOnline;
      this.wasOnline = online;
      if (!back || this.disposed) return;
      // Spaced out (AutoRetryGate): a failing list read plus a succeeding Count flips online on and off, and each flip must not start a read.
      this.retryGate.request(() => {
        if (this.disposed) return false;
        if (this.phase === "error") { this.floating(this.load()); return true; }
        const before = this.readsStarted;
        this.netHoldUntil = 0;
        // Only the reads that failed as offline are due at once: one that timed out keeps its wait (no loop of reads).
        for (const [key, r] of Array.from(this.retries)) if (r.offline) this.retries.delete(key);
        this.clearPrefetchTimers();
        this.pumpPrefetch(); // the prefetch stopped while offline (pumpPrefetch); a hold or a stopped prefetch still blocks it
        return this.readsStarted > before;
      });
    });
    // home_controller.dart build(): the first load starts at once.
    this.floating(this.load());
  }

  /** The Home screen tells what the library copy just did (src/core/indexChanged.ts). "ready": the first build ended; a For you list that is
   *  showing plain picks is read again once, keeping the place (the row and "Not personalized yet" follow the "For you is now personalized"
   *  toast). "changed": an update ended with other counts (a Stash scan added videos); the shown list is read again, keeping the place, and the
   *  kept lists of other chips go (they are read again when pressed). A row with a stored random sort is left alone (it cannot be read the same again), except a row sorted by For you (its order is its run's draw). */
  indexChanged(kind: "ready" | "changed"): void {
    if (this.disposed || this.refreshing || this.phase !== "ready") return;
    const chip = this.st.selectedChip;
    if (kind === "ready") {
      const forYou = this.lists.get(HOME_FOR_YOU_CHIP);
      if (forYou !== undefined && forYou.state().plain) this.floating(forYou.refreshWithFailure({ keepPosition: true }));
      return;
    }
    for (const id of Array.from(this.lists.keys())) {
      if (id === HOME_FOR_YOU_CHIP || id === chip) continue;
      this.adoptSeed(id, this.lists.get(id)); // a random order read again is the same order
      this.dropList(id);
    }
    this.prefetched.clear();
    this.retries.clear();
    this.warmPlan = "";
    this.schedulePrefetch(); // the lists that went are read in advance again
    const list = this.lists.get(chip);
    if (list === undefined || this.isRandomList(list)) return;
    if (list instanceof HomeRowListImpl) list.dropCounts();
    this.floating(list.refreshWithFailure({ keepPosition: true }));
  }

  private floating(p: Promise<unknown>): void {
    p.catch((e: unknown) => this.deps.platform.log.error("[toasty] home: controller work failed", e));
  }

  private get rows(): ReadonlyArray<HomeRowSpec> {
    return this.resolved.map((r) => r.spec);
  }

  /** The chip shown: a chosen row that is not listed (still loading, or edited away) shows For you. */
  private shownChip(chips: ReadonlyArray<HomeChip>): string {
    if (this.chosen === HOME_FOR_YOU_CHIP) return HOME_FOR_YOU_CHIP;
    return chips.some((c) => c.kind === "row" && c.id === this.chosen) ? this.chosen : HOME_FOR_YOU_CHIP;
  }

  private compose(): HomeState {
    const ready = this.phase === "ready";
    const rows = this.rows;
    const chips = homeChipsOf(ready ? rows : [], ready);
    return {
      phase: this.phase, content: this.content, savedFilters: this.savedFilters, rows, chips,
      selectedChip: this.shownChip(chips), failure: this.failure, saving: this.saving,
      sortPicks: pickMap(this.picks), sortApplied: pickMap(this.applied), sortRev: this.sortRev,
    };
  }

  /** Publishes the state; once the rows are known (not loading) the stored chip is applied or dropped and a chosen
   *  row that is gone falls back to For you (home_root_screen.dart:265-292). */
  private publish(): void {
    if (this.disposed) return;
    if (this.phase !== "loading") {
      const chips = homeChipsOf(this.phase === "ready" ? this.rows : [], this.phase === "ready");
      const listed = (id: string) => chips.some((c) => c.kind === "row" && c.id === id);
      const pending = this.pending;
      if (pending.length > 0) {
        this.pending = [];
        // The first value that is a chip now wins: a listed row chip, or the For you id itself (valid, and it ends the search: a tab
        // that says For you does not fall through to the stored preference). An unknown value is skipped.
        for (const id of pending) {
          if (id === HOME_FOR_YOU_CHIP) break;
          if (listed(id)) {
            this.setChosen(id, false);
            break;
          }
        }
      }
      if (this.chosen !== HOME_FOR_YOU_CHIP && !listed(this.chosen)) this.setChosen(HOME_FOR_YOU_CHIP, true);
    }
    this.st = this.compose();
    if (this.phase === "ready") writeTabChip(this.st.selectedChip);
    for (const l of Array.from(this.listeners)) {
      try {
        l(this.st);
      } catch (e) {
        this.deps.platform.log.error("[toasty] home: a listener threw", e);
      }
    }
  }

  state(): HomeState {
    return this.st;
  }

  subscribe(listener: (s: HomeState) => void): Unsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** home_controller.dart load(): the ui map and the saved filters, read together. With rows shown a failure keeps
   *  them and the state unchanged (it is returned, for refresh()); the first load's failure is the error state. Without the
   *  saved filters only saved-filter rows are missing. Returns the failure for refresh(). */
  private async loadInternal(opts?: RequestOptions): Promise<ToastyError | null> {
    if (this.disposed) return null;
    if (this.phase === "error") {
      this.phase = "loading";
      this.content = [];
      this.savedFilters = [];
      this.savedFiltersRead = false;
      this.resolved = [];
      this.failure = null;
      this.saving = false;
      this.publish();
    }
    const run = ++this.loadRun;
    const savedRead = readSavedFilters(this.deps, this.kit, opts);
    const ui = await guarded(this.deps, "readUiMap", () => this.deps.stash.readUiMap(opts));
    // A failed ui read is the answer: the saved filters are not waited for (they cannot make rows without it).
    if (this.disposed || run !== this.loadRun) return null;
    if (!ui.ok) {
      if (this.phase !== "ready") {
        this.phase = "error";
        this.failure = ui.error;
        this.publish();
      }
      return ui.error;
    }
    const saved = await savedRead;
    if (this.disposed || run !== this.loadRun) return null;
    if (saved.ok) this.savedFiltersRead = true;
    const filters = saved.ok ? saved.value : this.savedFilters;
    this.apply(frontPageContentOf(ui.value), filters, saved.ok);
    return saved.ok ? null : saved.error;
  }

  /** _apply: rows resolved; a row whose query did not change keeps its spec (and so its list, items, place and
   *  random seed; H-112). Lists of rows that changed or went are disposed. */
  private apply(content: ReadonlyArray<JsonMap>, filters: ReadonlyArray<SavedFilter>, prune: boolean): void {
    const fresh = resolveHomeRowsDetailed(content, filters,
      (limit) => this.deps.platform.random.nextInt(limit), this.kit);
    const old = new Map<string, ResolvedHomeRow>();
    for (const r of this.resolved) old.set(r.stableKey, r);
    const shown = this.st.selectedChip;
    this.resolved = fresh.map((r) => {
      const kept = old.get(r.stableKey);
      if (kept === undefined || kept.spec.index !== r.spec.index) return r;
      // Refresh and Home again: a random row takes its new seed (the shown chip's own list draws its new one as it is read again).
      if (this.reseedRows && this.isRandomSpec(r.spec) && !(homeRowChipId(r.spec) === shown && this.lists.has(shown))) return r;
      return kept;
    });
    if (this.reseedRows) {
      // A random pick on another chip is drawn again too (its list goes with the refresh).
      for (const [id, memo] of Array.from(this.effective)) if (id !== shown && this.isRandomSpec(memo.spec)) this.effective.delete(id);
    }
    this.reconcileSorts(prune);
    const live = new Map<string, HomeRowSpec>();
    for (const r of this.resolved) live.set(homeRowChipId(r.spec), this.specOf(homeRowChipId(r.spec), r.spec));
    for (const [id, list] of Array.from(this.lists)) {
      if (id === HOME_FOR_YOU_CHIP) continue;
      if (!(list instanceof HomeRowListImpl) || live.get(id) !== list.spec) this.dropList(id);
    }
    this.phase = "ready";
    this.retryGate.succeeded();
    this.content = content;
    this.savedFilters = filters;
    this.failure = null;
    this.publish();
    this.schedulePrefetch(); // rows that are new or changed (the editor's save) are read in advance too, when a prefetch is on
    this.syncPictures();
  }

  async load(opts?: RequestOptions): Promise<void> {
    await this.loadInternal(opts);
  }

  /** The Refresh button (C-W11) and the For you chip pressed at the top (D141): the rows again, then the selected
   *  list as the app's pull does (home_chip_list.dart:152-185): its folds go (D85.5); For you asks the library copy
   *  for an update now (D129, trigger "pull"); a row drops its memoized total (D210). The list stays shown until the
   *  new one arrives. A failure worth telling (not a connection failure, not a dropped read; D57.7-8) is put into
   *  `failure` with the phase left as it was: the screen shows "Couldn't refresh Home" when phase is "ready". */
  async refresh(opts?: RequestOptions): Promise<void> {
    if (this.disposed) return;
    this.refreshing = true;
    let clean = false;
    try {
      clean = await this.refreshRun(opts);
    } finally {
      this.refreshing = false;
      // The other lists were dropped by the refresh: they are prefetched again, one at a time, once this one has ended (not after a
      // failed refresh: the server is not answering well, the reads come with the next presses).
      if (this.disposed) return;
      // After a failed refresh Home starts no read on its own (the idle prefetch included) until a refresh succeeds or the reader presses a chip.
      this.prefetchHold = !clean;
      if (clean) { this.pumpPrefetch(); this.syncPictures(); }
      else this.stopPrefetchWork();
    }
  }

  /** True while a refresh reads the rows: apply() then gives every random row a new seed. */
  private reseedRows = false;

  private async refreshRun(opts?: RequestOptions): Promise<boolean> {
    this.reseedRows = true;
    let rowsFailure: ToastyError | null;
    try {
      rowsFailure = await this.loadInternal(opts);
    } finally {
      this.reseedRows = false;
    }
    if (this.disposed) return false;
    const chip = this.st.selectedChip;
    // Home again: every kept or prefetched list but the selected one goes (it may be stale now); the ones that can be read in advance
    // are prefetched again later.
    this.cancelWaits();
    for (const id of Array.from(this.lists.keys())) if (id !== HOME_FOR_YOU_CHIP && id !== chip) this.dropList(id);
    this.prefetched.clear();
    this.retries.clear();
    this.netHoldUntil = 0;
    this.warmPlan = "";
    // Only a list that exists is read again: one the screen never asked for starts fresh when it does (apply() has
    // already disposed the list of a row whose query changed in this load).
    const list = this.lists.get(chip) ?? null;
    this.resetFolds();
    if (chip === HOME_FOR_YOU_CHIP) this.deps.index.refresh("pull");
    else if (list instanceof HomeRowListImpl) list.dropCounts();
    if (list !== null) this.stamps.set(chip, this.deps.platform.clock.nowMs());
    const listFailure = list === null ? null : await list.refreshWithFailure();
    if (this.disposed) return false;
    const tell = [listFailure, rowsFailure].find((f) => f !== null && !isConnectivityError(f) && f.kind !== "cancelled")
      ?? null;
    if (this.phase === "ready") {
      this.failure = tell;
      this.publish();
    }
    return listFailure === null && rowsFailure === null;
  }

  private resetFolds(): void {
    try {
      this.deps.folds.surfaceReset("home");
    } catch (e) {
      this.deps.platform.log.warn("[toasty] home: folds could not be reset", e);
    }
  }

  /** The editor's Save (H1, H-146): read whole, rows replaced in a copy, written whole (StashData.updateUiMap);
   *  blocked while offline; resolves with the rows the server now holds. */
  async saveRows(content: ReadonlyArray<JsonMap>, opts?: RequestOptions): Promise<Result<ReadonlyArray<JsonMap>>> {
    if (this.disposed) return fail(toastyError("cancelled", "home: controller disposed"));
    if (!this.deps.online.isOnline()) {
      return fail(toastyError("offline", "home: rows not saved while offline", { operation: "FrontPageConfigureUi" }));
    }
    this.saving = true;
    this.publish();
    const r = await guarded(this.deps, "updateUiMap",
      () => this.deps.stash.updateUiMap((ui) => uiWithFrontPageContent(ui,
        // Saved filters not read: the editor held no saved-filter row, so the ones the server holds are kept as they are (never lost by a Save).
        this.savedFiltersRead ? content : withKeptSavedFilterRows(frontPageContentOf(ui), content)), opts));
    if (this.disposed) return r.ok ? ok(frontPageContentOf(r.value)) : r;
    this.saving = false;
    if (!r.ok) {
      this.publish();
      return r;
    }
    const stored = frontPageContentOf(r.value);
    this.apply(stored, this.savedFilters, this.savedFiltersRead); // prune only when the saved filters were read (else their rows resolve to nothing)
    return ok(stored);
  }

  // ===================================================================================================================
  // Home chip sort (decision page home-chip-sort.html, 2026-11-17)
  // ===================================================================================================================

  /** The row's stored sort: what a chip opens with and what "Reset to default" returns to. */
  private defaultSortOf(spec: HomeRowSpec): SortSpec {
    return spec.query.find.sort ?? DEFAULT_SORT_OF_KIND[spec.query.kind];
  }

  /** A pick that is the row's own sort is no pick (on a random row: any Random pick, which Reshuffle covers). */
  private isDefaultPick(spec: HomeRowSpec, pick: HomeSortPick): boolean {
    if (pick.key === FOR_YOU_SORT_KEY) return false; // For you is never the row's own sort
    const d = this.defaultSortOf(spec);
    return pick.key === d.key && (pick.key === "random" || pick.direction === d.direction);
  }

  /** The spec a chip's list is built from: the row's own, or the row with the SETTLED pick's sort (a random pick gets its seed here,
   *  once per pick, so the order stays put while the list scrolls or is parked and read again). */
  private specOf(chipId: string, base: HomeRowSpec): HomeRowSpec {
    const rec = this.applied.get(chipId);
    if (rec === undefined) return base;
    const memo = this.effective.get(chipId);
    if (memo !== undefined && memo.base === base && memo.rec === rec) return memo.spec;
    if (rec.pick.key === FOR_YOU_SORT_KEY) {
      // For you (owner 2026-12-01): the row's query is untouched (its stored sort stays what a hold opens and Reset returns to); the spec
      // differs by its key only, so the list is built as the For you list of the row (listFor) and an earlier list is replaced.
      const spec: HomeRowSpec = { ...base, key: base.key + "|foryou" };
      this.effective.set(chipId, { base, rec, spec });
      return spec;
    }
    const plain: SortSpec = { key: rec.pick.key, direction: rec.pick.direction, randomSeed: null };
    const sort = isRandomSort(plain) ? this.kit.reshuffled(plain, (limit) => this.deps.platform.random.nextInt(limit)) : plain;
    const spec: HomeRowSpec = {
      ...base,
      query: { ...base.query, find: { ...base.query.find, sort } },
      key: base.key + "|sort:" + this.kit.sortKeyWire(sort) + "|" + this.kit.sortDirectionWire(sort.direction),
    };
    this.effective.set(chipId, { base, rec, spec });
    return spec;
  }

  /** The row a chip stands for, with the sort the chip shows (its own, or the remembered / latest pick), for the hold that opens Stash's own
   *  list (stashList.ts). The order must be the one Home shows or is about to show, so: (1) a pick that has not settled yet is settled now
   *  (the timer is cleared and the lists follow it), which fixes the seed of a Random pick in specOf's memo, the one the list is built with;
   *  (2) a live list's own query wins for the sort, because Reshuffle (list.refresh()) draws a new seed inside the list that the controller
   *  does not track. Null for For you and for a chip that is not listed. */
  openSpec(chipId: string): HomeRowSpec | null {
    if (this.disposed || this.phase !== "ready") return null;
    const r = this.resolved.find((x) => homeRowChipId(x.spec) === chipId);
    if (r === undefined) return null;
    if (this.picks.get(chipId) !== this.applied.get(chipId)) {
      if (this.sortTimer !== null) this.deps.platform.scheduler.clearTimeout(this.sortTimer);
      this.sortTimer = null;
      this.settleSorts();
    }
    const spec = this.specOf(chipId, r.spec);
    const live = this.lists.get(chipId);
    const sort = live instanceof HomeRowListImpl && live.spec === spec ? live.state().query?.find.sort ?? null : null;
    if (sort === null || sort === undefined) return spec;
    return { ...spec, query: { ...spec.query, find: { ...spec.query.find, sort } } };
  }

  /** After the rows were resolved: a pick made for a row that changed (or went) is dropped; a chip with no pick takes the one remembered
   *  in this browser for its row (sortMemory.ts), applied at once (nothing is settling at load). */
  private reconcileSorts(prune: boolean): void {
    reconcileSortMemory(this.resolved.map((r) => ({ key: r.memoryKey, legacy: r.stableKey })), prune && this.resolved.length > 0);
    const ids = new Set<string>();
    for (const r of this.resolved) ids.add(homeRowChipId(r.spec));
    for (const id of Array.from(this.picks.keys())) {
      const r = this.resolved.find((x) => homeRowChipId(x.spec) === id);
      if (r === undefined || this.picks.get(id)?.stableKey !== r.stableKey) {
        this.picks.delete(id);
        this.applied.delete(id);
        this.effective.delete(id);
      }
    }
    for (const id of Array.from(this.applied.keys())) {
      if (!ids.has(id)) {
        this.applied.delete(id);
        this.effective.delete(id);
      }
    }
    const open = this.resolved.filter((r) => !this.picks.has(homeRowChipId(r.spec)));
    if (open.length === 0) return;
    // A remembered For you pick on a row that no longer offers it is ignored and forgotten.
    const byMemory = new Map(open.map((r) => [r.memoryKey, r] as const));
    const remembered = readSortMemory(open.map((r) => r.memoryKey), (key, pick) => {
      if (pick.key !== FOR_YOU_SORT_KEY) return true;
      const row = byMemory.get(key);
      const ok = row !== undefined && allowsForYouSort(row.spec.query);
      if (!ok) writeSortMemory(key, null);
      return ok;
    });
    for (const r of open) {
      const pick = remembered.get(r.memoryKey);
      if (pick === undefined || this.isDefaultPick(r.spec, pick)) continue;
      const rec: SortRecord = { pick, stableKey: r.stableKey };
      this.picks.set(homeRowChipId(r.spec), rec);
      this.applied.set(homeRowChipId(r.spec), rec);
    }
  }

  /** The Sort control's pick (null: Reset to default). The control shows it at once; the list is read again once, when the presses
   *  have stopped for HOME_SORT_SETTLE_MS, from the last pick (repeated presses never queue reads). The pick is remembered per chip. */
  setSort(chipId: string, pick: HomeSortPick | null): void {
    if (this.disposed) return;
    const r = this.resolved.find((x) => homeRowChipId(x.spec) === chipId);
    if (r === undefined) return;
    if (pick !== null && pick.key === FOR_YOU_SORT_KEY && !allowsForYouSort(r.spec.query)) return; // a row that does not offer For you
    const normal = pick !== null && pick.key === FOR_YOU_SORT_KEY ? { key: FOR_YOU_SORT_KEY, direction: "desc" as const } : pick;
    const keep = normal !== null && !this.isDefaultPick(r.spec, normal) ? normal : null;
    if (keep === null) {
      if (!this.picks.has(chipId)) return;
      this.picks.delete(chipId);
    } else {
      this.picks.set(chipId, { pick: keep, stableKey: r.stableKey });
    }
    writeSortMemory(r.memoryKey, keep);
    const sch = this.deps.platform.scheduler;
    if (this.sortTimer !== null) sch.clearTimeout(this.sortTimer);
    this.sortTimer = sch.setTimeout(() => this.settleSorts(), HOME_SORT_SETTLE_MS);
    this.publish();
  }

  /** The burst is over: the lists follow the last picks. A list whose sort changed is built again from page one (listFor sees its spec
   *  changed); `sortRev` tells a screen that holds the list in a memo. */
  private settleSorts(): void {
    this.sortTimer = null;
    if (this.disposed) return;
    let changed = false;
    for (const id of new Set([...this.picks.keys(), ...this.applied.keys()])) {
      const want = this.picks.get(id);
      const have = this.applied.get(id);
      if (have === want) continue;
      // A burst that ended on the sort the list already has (an even number of flips) changes nothing: no read. A Random pick is always a
      // new pick (a new seed).
      if (have !== undefined && want !== undefined && have.pick.key === want.pick.key && have.pick.direction === want.pick.direction
        && have.pick.key !== "random") continue;
      if (want === undefined) {
        this.applied.delete(id);
        this.effective.delete(id);
      } else {
        this.applied.set(id, want);
      }
      changed = true;
    }
    if (!changed) return;
    this.sortRev++;
    this.publish();
  }

  private setChosen(id: string, store: boolean): void {
    const before = this.chosen;
    this.chosen = id;
    if (before !== id) this.parkList(before, id);
    if (!store) return;
    try {
      this.deps.store.edit(homeChipEdit(id, { id: this.deps.store.newEditId(), at: this.deps.platform.clock.nowMs() }),
        { immediate: true });
    } catch (e) {
      this.deps.platform.log.warn("[toasty] home: the selected chip could not be stored", e);
    }
  }

  /** H3: a chip tap. The shown chip again does nothing here (its scroll-to-top or refresh is the screen's, D141). */
  selectChip(id: string): void {
    if (this.disposed || id === this.st.selectedChip) return;
    this.prefetchHold = false; // a press ends the hold a failed refresh set
    this.pending = [];
    this.front = [];
    this.center = null;
    this.urgent = null;
    this.setChosen(id, true);
    this.publish();
    this.syncPictures(); // the picture window moves with the open chip
    this.schedulePrefetch(); // not at once: the pressed chip's own read goes first
  }

  /** R09: the list of the chip left is kept among the HOME_KEPT_ROW_LISTS most recently hidden; older ones go. */
  private parkList(left: string, entered: string): void {
    this.hidden = this.hidden.filter((c) => c !== entered && c !== left);
    const parked = this.lists.get(left);
    if (parked instanceof HomeRowForYouListImpl) parked.setVisible(false);
    const entering = this.lists.get(entered);
    if (entering instanceof HomeRowForYouListImpl) entering.setVisible(true);
    // A random list is kept like the others: its order cannot be read the same again, and a read still open is not made a second time.
    if (left !== HOME_FOR_YOU_CHIP && this.lists.has(left)) this.hidden.push(left);
    // Every visited (or prefetched) row list is kept for the session, at most one per row chip.
    const cap = Math.max(HOME_KEPT_ROW_LISTS, this.resolved.length);
    while (this.hidden.length > cap) {
      const oldest = this.hidden.shift() as string;
      this.dropList(oldest);
    }
  }

  /** A row list whose order is its stored random sort (cannot be read the same again). A For you row list is not: its order is the run's draw,
   *  kept while parked whatever the row's stored sort is. */
  private isRandomList(list: HomeListBase | undefined): boolean {
    return list instanceof HomeRowListImpl && !(list instanceof HomeRowForYouListImpl) && this.isRandomSpec(list.spec);
  }

  /** A random list that is left carries its current order (a Reshuffle or refresh drew a new seed inside it) into the spec its next list is
   *  built from, so coming back shows that order. */
  private adoptSeed(id: string, list: HomeListBase | undefined): void {
    if (!(list instanceof HomeRowListImpl)) return;
    const sort = list.state().query?.find.sort;
    const was = list.spec.query.find.sort;
    if (sort === undefined || sort === null || !isRandomSort(sort) || was == null || sort.randomSeed === was.randomSeed) return;
    const oldWire = JSON.stringify(this.kit.sortKeyWire(was));
    const newWire = JSON.stringify(this.kit.sortKeyWire(sort));
    const spec: HomeRowSpec = {
      ...list.spec,
      query: { ...list.spec.query, find: { ...list.spec.query.find, sort } },
      key: list.spec.key.replace(oldWire, newWire),
    };
    const memo = this.effective.get(id);
    if (memo !== undefined && memo.spec === list.spec) {
      this.effective.set(id, { ...memo, spec });
      return;
    }
    this.resolved = this.resolved.map((r) => (r.spec === list.spec ? { ...r, spec } : r));
  }

  private isRandomSpec(spec: HomeRowSpec): boolean {
    const s = spec.query.find.sort;
    return s !== null && s !== undefined && isRandomSort(s);
  }

  private dropList(id: string): void {
    const list = this.lists.get(id);
    if (list === undefined) return;
    this.cancelWait(id);
    this.stamps.delete(id);
    this.listOffs.get(id)?.();
    this.listOffs.delete(id);
    list.dispose();
    this.lists.delete(id);
    this.hidden = this.hidden.filter((c) => c !== id);
  }

  private listFor(chipId: string, hidden = false): HomeListBase | null {
    if (this.disposed) return null;
    const existing = this.lists.get(chipId);
    let created: HomeListBase | null = null;
    if (chipId === HOME_FOR_YOU_CHIP) {
      if (existing !== undefined) return existing;
      created = createHomeForYouList(this.deps, createHomeSnapshotStore(this.deps.platform));
    } else {
      const base = this.phase === "ready"
        ? this.resolved.find((r) => homeRowChipId(r.spec) === chipId)?.spec ?? null
        : null;
      const spec = base === null ? null : this.specOf(chipId, base);
      if (spec === null) return null;
      if (existing instanceof HomeRowListImpl && existing.spec === spec) {
        // A kept list older than HOME_LIST_STALE_MS (when the screen asks for it to be shown) is shown as it is and read again quietly.
        if (existing instanceof HomeRowForYouListImpl && !hidden) existing.setVisible(true);
        // (A row sorted by For you keeps its draw, and a random one its order: a seeded order is not read again under the reader.)
        if (!hidden && !(existing instanceof HomeRowForYouListImpl) && !this.isRandomList(existing)) {
          const at = this.stamps.get(chipId);
          const now = this.deps.platform.clock.nowMs();
          if (at !== undefined && now - at > HOME_LIST_STALE_MS) {
            this.stamps.set(chipId, now);
            this.floating(existing.refreshWithFailure({ keepPosition: true }));
          }
        }
        return existing;
      }
      if (existing !== undefined) this.dropList(chipId);
      created = this.applied.get(chipId)?.pick.key === FOR_YOU_SORT_KEY
        ? createHomeRowForYouList(spec, this.deps, this.kit)
        : createHomeRowList(spec, this.deps, this.kit);
    }
    // D85.5: a list replaced under the user (a refresh, a reshuffle) starts without the old fold placeholders.
    let generation = created.state().generation;
    this.listOffs.set(chipId, created.subscribe((s) => {
      if (s.generation !== generation) {
        generation = s.generation;
        this.resetFolds();
      }
    }));
    this.lists.set(chipId, created);
    this.stamps.set(chipId, this.deps.platform.clock.nowMs());
    // A list made in advance is hidden (kept for its chip's first press); a prefetch never shows a list.
    if (hidden && chipId !== HOME_FOR_YOU_CHIP && !this.hidden.includes(chipId)) this.hidden.push(chipId);
    created.start();
    return created;
  }

  // ===================================================================================================================
  // Chip prefetch: page one of each row chip's missing list, read in advance, HOME_PREFETCH_PARALLEL at a time; then the pictures nearby
  // ===================================================================================================================

  /** The first screen is up and the browser is idle (and again when the tab is shown or Home entered again): reads the row chips' lists
   *  that are missing (idempotent). */
  startPrefetch(): void {
    if (this.disposed) return;
    this.prefetchOn = true;
    this.pumpPrefetch();
    this.syncPictures();
  }

  /** The Home screen's wish to be told which chips' pictures are wanted (null: none; what was wanted is taken back). */
  setWarmSink(sink: HomeWarmSink | null): void {
    const old = this.warmSink;
    if (old !== null) for (const id of this.warmed) void old(id, [], false);
    this.warmed.clear();
    this.warmPlan = "";
    this.warmSink = sink;
    this.syncPictures();
  }

  /** The Home screen's wish to hear that no chip is left to read (null: none). */
  setIdleSink(sink: (() => void) | null): void {
    this.idleSink = sink;
  }

  /** The reader left Home (or the tab is hidden): no read is started from now on; the open ones finish into their kept lists. */
  stopPrefetch(): void {
    this.prefetchOn = false;
    this.clearPrefetchTimers();
  }

  /** The reader points at (`pointed`: a pointer on the chip, or focus) or scrolls into view these chips: they are read before the others.
   *  Chips scrolled into view move the picture window to them; a pointed one does not (it has its own picture channel). A chip pointed at is
   *  read at once if no other pointed read is open, reads are not slow and the shown list is not loading; else it is next in line. */
  hint(chipIds: ReadonlyArray<string>, pointed: boolean): void {
    if (this.disposed || this.phase !== "ready" || preloadNetwork() === "off") return;
    const rows = chipIds.filter((id) => this.resolved.some((r) => homeRowChipId(r.spec) === id));
    if (rows.length === 0) return;
    this.front = [...rows, ...this.front.filter((id) => !rows.includes(id))];
    if (!pointed) this.center = rows[Math.floor((rows.length - 1) / 2)];
    else {
      this.urgent = rows[0];
      const pointedOpen = Array.from(this.waits.values()).some((w) => w.pointed && !w.stuck);
      if (this.prefetchOn && !this.prefetchHold && !this.refreshing && this.deps.online.isOnline() && !pointedOpen
        && this.deps.platform.clock.nowMs() >= this.slowUntil && this.lists.get(this.st.selectedChip)?.state().phase !== "loading"
        && this.toRead(rows[0]) !== null) {
        this.readAhead(rows[0], true);
      }
    }
    this.syncPictures();
    this.schedulePrefetch();
  }

  /** Cancels the pending steps and the waits without turning the prefetch off. */
  private stopPrefetchWork(): void {
    this.cancelWaits();
    this.clearPrefetchTimers();
  }

  private clearPrefetchTimers(): void {
    if (this.prefetchTimer !== null) this.deps.platform.scheduler.clearTimeout(this.prefetchTimer);
    if (this.retryTimer !== null) this.deps.platform.scheduler.clearTimeout(this.retryTimer);
    this.prefetchTimer = null;
    this.retryTimer = null;
  }

  private cancelWait(id: string): void {
    const w = this.waits.get(id);
    if (w === undefined) return;
    this.waits.delete(id);
    this.deps.platform.scheduler.clearTimeout(w.timer);
    w.off();
  }

  private cancelWaits(): void {
    for (const id of Array.from(this.waits.keys())) this.cancelWait(id);
  }

  private schedulePrefetch(gapMs: number = HOME_PREFETCH_GAP_MS): void {
    if (this.prefetchTimer !== null || !this.prefetchOn || this.disposed) return;
    this.prefetchTimer = this.deps.platform.scheduler.setTimeout(() => {
      this.prefetchTimer = null;
      this.pumpPrefetch();
    }, gapMs);
  }

  private retryAt(at: number): void {
    if (!this.prefetchOn || this.disposed) return;
    const sch = this.deps.platform.scheduler;
    if (this.retryTimer !== null) sch.clearTimeout(this.retryTimer);
    this.retryTimer = sch.setTimeout(() => {
      this.retryTimer = null;
      this.pumpPrefetch();
    }, Math.max(HOME_PREFETCH_GAP_MS, at - this.deps.platform.clock.nowMs()));
  }

  /** The spec to read a chip in advance with, or null: it has its list already (of the sort it shows now), it is open, being read, sorted
   *  by For you (read on its first press only), waiting for its retry, or past the 2g/3g limit. */
  private toRead(id: string): HomeRowSpec | null {
    if (id === this.st.selectedChip || this.waits.has(id)) return null;
    const row = this.resolved.find((r) => homeRowChipId(r.spec) === id);
    if (row === undefined || this.applied.get(id)?.pick.key === FOR_YOU_SORT_KEY) return null;
    const spec = this.specOf(id, row.spec);
    const list = this.lists.get(id);
    if (list !== undefined && !(list instanceof HomeRowListImpl && list.spec !== spec)) return null;
    const retry = this.retries.get(spec.key);
    if (retry !== undefined && this.deps.platform.clock.nowMs() < retry.at) return null;
    if (preloadNetwork() === "slow" && this.prefetched.size >= HOME_PREFETCH_SLOW_CHIPS) return null;
    return spec;
  }

  /** The row chips, nearest to `from` first (right neighbor before left). */
  private nearest(from: string): string[] {
    const ids = this.resolved.map((r) => homeRowChipId(r.spec));
    const at = from === HOME_FOR_YOU_CHIP ? 0 : ids.indexOf(from) + 1;
    return ids.map((id, i) => ({ id, pos: i + 1 }))
      .sort((a, b) => Math.abs(a.pos - at) - Math.abs(b.pos - at) || b.pos - a.pos)
      .map((e) => e.id);
  }

  /** One step: when nothing of the user's is being read, starts the missing chips' lists through listFor (so the sort and the spec are the
   *  chip's own now). A press on such a chip meanwhile gets that same list (listFor returns it). */
  private pumpPrefetch(): void {
    if (!this.prefetchOn || this.prefetchHold || this.disposed || this.phase !== "ready" || this.prefetchTimer !== null) return;
    if (!this.deps.online.isOnline()) return;
    const network = preloadNetwork(); // Data Saver on: no preload at all (not even the Feed's picture peek)
    if (network === "off") return;
    const shown = this.lists.get(this.st.selectedChip);
    if (this.refreshing || this.sortTimer !== null || (shown !== undefined && shown.state().phase === "loading")) {
      this.schedulePrefetch();
      return;
    }
    const now = this.deps.platform.clock.nowMs();
    if (now < this.netHoldUntil) {
      this.retryAt(this.netHoldUntil);
      return;
    }
    const slow = now < this.slowUntil;
    const parallel = slow || network === "slow" ? 1 : HOME_PREFETCH_PARALLEL;
    let open = 0;
    for (const w of this.waits.values()) if (!w.stuck) open += 1;
    for (const id of new Set([...this.front, ...this.nearest(this.st.selectedChip)])) {
      if (open >= parallel) return;
      if (this.toRead(id) === null) continue;
      this.readAhead(id);
      if (this.waits.has(id)) open += 1;
      if (this.prefetchTimer !== null) return; // it had answered already: the next one after the gap
    }
    if (open > 0) return;
    let next = Infinity;
    for (const r of this.retries.values()) if (r.at > now) next = Math.min(next, r.at);
    if (next !== Infinity) this.retryAt(next);
    if (network !== "slow" && this.idleSink !== null) this.idleSink();
  }

  private readAhead(id: string, pointed = false): void {
    const spec = this.toRead(id);
    if (spec === null) return;
    const started = this.deps.platform.clock.nowMs();
    this.prefetched.add(spec.key);
    this.readsStarted += 1;
    const list = this.listFor(id, true);
    if (list === null) return;
    const wait = { key: spec.key, started, pointed, off: (): void => undefined, timer: 0, stuck: false };
    this.waits.set(id, wait);
    if (list.state().phase !== "loading") {
      this.settleRead(id, list);
      return;
    }
    wait.off = list.subscribe((s) => {
      if (s.phase !== "loading") this.settleRead(id, list);
    });
    wait.timer = this.deps.platform.scheduler.setTimeout(() => {
      wait.stuck = true;
      this.slowUntil = this.deps.platform.clock.nowMs() + HOME_PREFETCH_SLOW_FOR_MS;
      this.pumpPrefetch();
    }, HOME_PREFETCH_STUCK_MS);
  }

  /** A read made in advance has answered. */
  private settleRead(id: string, list: HomeListBase): void {
    const wait = this.waits.get(id);
    if (wait === undefined) return;
    this.cancelWait(id);
    const now = this.deps.platform.clock.nowMs();
    if (now - wait.started > HOME_PREFETCH_SLOW_READ_MS) this.slowUntil = now + HOME_PREFETCH_SLOW_FOR_MS;
    const phase = list.state().phase;
    if (phase === "ready" || phase === "empty") {
      this.retries.delete(wait.key);
      this.retryGate.succeeded();
    }
    if (phase === "error" && id !== this.st.selectedChip) {
      const f = list.state().failure;
      const netFailed = f !== null && isConnectivityError(f);
      this.dropList(id); // a failed read is not kept: the press reads again
      // The session is lost: no more reads in advance until a press (or a refresh that succeeds).
      if (f !== null && f.kind === "unauthorized") this.prefetchHold = true;
      const tries = (this.retries.get(wait.key)?.tries ?? 0) + 1;
      const delay = Math.min(HOME_PREFETCH_RETRY_MAX_MS, HOME_PREFETCH_RETRY_MS * 2 ** (tries - 1));
      this.retries.set(wait.key, { at: now + delay, tries, offline: f !== null && f.kind === "offline" });
      if (netFailed) {
        // One failure for want of a connection never starts a chain of reads; it does not use up the 2g/3g limit either.
        this.prefetched.delete(wait.key);
        this.netHoldUntil = now + HOME_PREFETCH_RETRY_MS;
      }
    }
    this.syncPictures();
    if (now < this.netHoldUntil) {
      this.retryAt(this.netHoldUntil); // no next step: the retry, or the connection's return
      return;
    }
    this.schedulePrefetch(now < this.slowUntil ? HOME_PREFETCH_GAP_MS * HOME_PREFETCH_BACKOFF : HOME_PREFETCH_GAP_MS);
  }

  /** Tells the warm sink which chips' pictures are wanted: the HOME_PICTURE_CHIPS nearest to the open chip (or to the one hinted), with the
   *  first screen's worth of items of those that are read. None on a 2g/3g link or with Data Saver. */
  private syncPictures(): void {
    const sink = this.warmSink;
    if (sink === null || this.disposed) return;
    const want: string[] = [];
    if (this.phase === "ready" && preloadNetwork() === "full") {
      for (const id of this.nearest(this.center ?? this.st.selectedChip)) {
        if (id === this.st.selectedChip || this.applied.get(id)?.pick.key === FOR_YOU_SORT_KEY) continue;
        want.push(id);
        if (want.length >= HOME_PICTURE_CHIPS) break;
      }
      const u = this.urgent;
      if (u !== null && u !== this.st.selectedChip && !want.includes(u) && this.applied.get(u)?.pick.key !== FOR_YOU_SORT_KEY) want.push(u);
    }
    for (const id of Array.from(this.warmed)) {
      if (want.includes(id)) continue;
      this.warmed.delete(id);
      void sink(id, [], false);
    }
    const w = typeof window === "undefined" ? { innerWidth: 1280, innerHeight: 800 } : window;
    const count = homeWarmCount(w.innerWidth, w.innerHeight);
    const plan: Array<{ readonly id: string; readonly items: ReadonlyArray<BrowseItem>; readonly urgent: boolean }> = [];
    for (const id of want) {
      const list = this.lists.get(id);
      if (list === undefined || list.state().phase !== "ready") continue;
      plan.push({ id, items: list.state().items.slice(0, count), urgent: id === this.urgent });
    }
    const signature = JSON.stringify(plan.map((p) => [p.id, p.urgent, p.items.map((i) => i.id)]));
    if (signature === this.warmPlan) return;
    this.warmPlan = signature;
    for (const p of plan) {
      this.warmed.add(p.id);
      void sink(p.id, p.items, p.urgent);
    }
  }

  /** The list of a chip, created and started on first use; kept while Home is shown (R09 for hidden rows). Null for
   *  Customize and for a row chip that is not listed. */
  list(chipId: string): HomeListBase | null {
    return this.listFor(chipId);
  }

  retap(): void {
    for (const l of Array.from(this.retapListeners)) {
      try {
        l();
      } catch (e) {
        this.deps.platform.log.error("[toasty] home: a re-tap listener threw", e);
      }
    }
  }

  subscribeRetap(listener: () => void): Unsubscribe {
    this.retapListeners.add(listener);
    return () => {
      this.retapListeners.delete(listener);
    };
  }

  dispose(): void {
    if (this.disposed) return;
    for (const id of Array.from(this.lists.keys())) this.dropList(id);
    this.disposed = true;
    this.stopPrefetch();
    if (this.sortTimer !== null) this.deps.platform.scheduler.clearTimeout(this.sortTimer);
    this.sortTimer = null;
    this.offOnline();
    this.retryGate.dispose();
    this.listeners.clear();
    this.retapListeners.clear();
  }
}

/** createHomeController (interface signature, plus the optional FL-01 kit; rows.ts HomeFilterKit). */
export function createHomeController(deps: HomeControllerDeps, kit: HomeFilterKit = DEFAULT_HOME_FILTER_KIT):
  HomeController & { list(chipId: string): HomeListBase | null; openSpec(chipId: string): HomeRowSpec | null; setSort(chipId: string, pick: HomeSortPick | null): void;
    startPrefetch(): void; stopPrefetch(): void; indexChanged(kind: "ready" | "changed"): void; setIdleSink(sink: (() => void) | null): void; setWarmSink(sink: HomeWarmSink | null): void;
    hint(chipIds: ReadonlyArray<string>, pointed: boolean): void } {
  return new HomeControllerImpl(deps, kit);
}
