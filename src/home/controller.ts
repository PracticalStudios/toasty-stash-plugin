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
import { createHomeForYouList, createHomeRowList, HomeRowListImpl } from "./lists";
import type { HomeListBase } from "./lists";
import type { BrowseItem } from "./api";
import { DEFAULT_HOME_FILTER_KIT, DEFAULT_SORT_OF_KIND, frontPageContentOf, HOME_FOR_YOU_CHIP, homeChipsOf, homeRowChipId, isRandomSort,
  resolveHomeRowsDetailed, uiWithFrontPageContent } from "./rows";
import type { HomeFilterKit, ResolvedHomeRow } from "./rows";
import { createHomeSnapshotStore } from "./snapshot";
import type { SortSpec } from "../filters/api";
import type { HomeSortPick } from "./sortCatalog";
import { readSortMemory, reconcileSortMemory, writeSortMemory } from "./sortMemory";

/** homeKeptRowLists: most row lists kept in memory while their chip is not shown (R09, H-052). */
export const HOME_KEPT_ROW_LISTS = 2;

/** A kept row list older than this is shown as it is and read again quietly in place (the app's shelf rule: five minutes). */
export const HOME_LIST_STALE_MS = 5 * 60 * 1000;

/** Chip prefetch: the wait between two prefetch reads, and before checking again while a read of the user's is running. */
export const HOME_PREFETCH_GAP_MS = 250;
/** Chip prefetch: how many of a chip's first cards have their pictures asked for in advance: the cards of the first screen (about one card per
 *  420 px of width and per 300 px of height), at least 6, at most 24. */
export function homeWarmCount(width: number, height: number): number {
  return Math.min(24, Math.max(6, Math.max(1, Math.floor(width / 420)) * Math.max(1, Math.ceil(height / 300))));
}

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
  /** Chip prefetch: on while the Home screen asked for it; the spec keys already tried this round; the one read being waited for. */
  /** True once the saved filters were read in full (this.savedFilters is real): saveRows prunes the sort memory only then. */
  private savedFiltersRead = false;
  private prefetchOn = false;
  private readonly prefetched = new Set<string>();
  private prefetchTimer: number | null = null;
  private prefetchWait: { readonly id: string; readonly key: string; readonly off: Unsubscribe } | null = null;
  /** The chip whose read was still open when stopPrefetch ran; a later startPrefetch waits for it instead of starting a second read. */
  private orphanRead: { readonly id: string; readonly key: string } | null = null;
  private refreshing = false;
  /** A refresh failed: no prefetch read starts until a refresh succeeds or a chip is pressed. */
  private prefetchHold = false;
  /** Chip prefetch: told the first items of a list that was read in advance, so their pictures can be asked for too (the Home screen sets it). */
  private warmSink: ((chipId: string, items: ReadonlyArray<BrowseItem>) => Promise<void> | void) | null = null;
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
    // H8 (rule R9, CAP-2): rows that failed load again when the connection comes back.
    this.offOnline = deps.online.subscribe((online) => {
      const back = online && !this.wasOnline;
      this.wasOnline = online;
      if (back && !this.disposed && this.phase === "error") this.floating(this.load());
      else if (back && !this.disposed) this.pumpPrefetch(); // the prefetch stopped while offline (pumpPrefetch); a hold or a stopped prefetch still blocks it
    });
    // home_controller.dart build(): the first load starts at once.
    this.floating(this.load());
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
    this.resolved = fresh.map((r) => {
      const kept = old.get(r.stableKey);
      return kept !== undefined && kept.spec.index === r.spec.index ? kept : r;
    });
    this.reconcileSorts(prune);
    const live = new Map<string, HomeRowSpec>();
    for (const r of this.resolved) live.set(homeRowChipId(r.spec), this.specOf(homeRowChipId(r.spec), r.spec));
    for (const [id, list] of Array.from(this.lists)) {
      if (id === HOME_FOR_YOU_CHIP) continue;
      if (!(list instanceof HomeRowListImpl) || live.get(id) !== list.spec) this.dropList(id);
    }
    this.phase = "ready";
    this.content = content;
    this.savedFilters = filters;
    this.failure = null;
    this.publish();
    this.schedulePrefetch(); // rows that are new or changed (the editor's save) are read in advance too, when a prefetch is on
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
      if (clean) this.pumpPrefetch();
      else this.stopPrefetchWork();
    }
  }

  private async refreshRun(opts?: RequestOptions): Promise<boolean> {
    const rowsFailure = await this.loadInternal(opts);
    if (this.disposed) return false;
    const chip = this.st.selectedChip;
    // Home again: every kept or prefetched list but the selected one goes (it may be stale now); the ones that can be read in advance
    // are prefetched again later.
    this.cancelPrefetchWait();
    for (const id of Array.from(this.lists.keys())) if (id !== HOME_FOR_YOU_CHIP && id !== chip) this.dropList(id);
    this.prefetched.clear();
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
      () => this.deps.stash.updateUiMap((ui) => uiWithFrontPageContent(ui, content), opts));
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
    const remembered = readSortMemory(open.map((r) => r.memoryKey));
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
    const keep = pick !== null && !this.isDefaultPick(r.spec, pick) ? pick : null;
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
    this.setChosen(id, true);
    this.publish();
  }

  /** R09: the list of the chip left is kept among the HOME_KEPT_ROW_LISTS most recently hidden; older ones go. */
  private parkList(left: string, entered: string): void {
    this.hidden = this.hidden.filter((c) => c !== entered && c !== left);
    if (left !== HOME_FOR_YOU_CHIP && this.lists.has(left)) {
      // A random order cannot be read the same again: such a list is not kept beyond the view (a revisit reads it again).
      const list = this.lists.get(left);
      if (list instanceof HomeRowListImpl && this.isRandomSpec(list.spec)) this.dropList(left);
      else this.hidden.push(left);
    }
    // Every visited (or prefetched) row list is kept for the session, at most one per row chip.
    const cap = Math.max(HOME_KEPT_ROW_LISTS, this.resolved.length);
    while (this.hidden.length > cap) {
      const oldest = this.hidden.shift() as string;
      this.dropList(oldest);
    }
  }

  private isRandomSpec(spec: HomeRowSpec): boolean {
    const s = spec.query.find.sort;
    return s !== null && s !== undefined && isRandomSort(s);
  }

  private dropList(id: string): void {
    const list = this.lists.get(id);
    if (list === undefined) return;
    if (this.prefetchWait !== null && this.prefetchWait.id === id) this.cancelPrefetchWait();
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
        if (!hidden) {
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
      created = createHomeRowList(spec, this.deps, this.kit);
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
  // Chip prefetch: page one of each unvisited row chip's list, read in advance, one chip at a time
  // ===================================================================================================================

  /** The Home screen has painted and the browser is idle: starts reading the unvisited row chips' lists (idempotent). */
  startPrefetch(): void {
    if (this.disposed) return;
    this.prefetchOn = true;
    this.pumpPrefetch();
  }

  /** The Home screen's wish to hear of each list read in advance (null: none). */
  setWarmSink(sink: ((chipId: string, items: ReadonlyArray<BrowseItem>) => Promise<void> | void) | null): void {
    this.warmSink = sink;
  }

  /** The reader left Home (or the screen went): no read is started from now on; one in flight finishes into its kept list. */
  stopPrefetch(): void {
    this.prefetchOn = false;
    if (this.prefetchWait !== null) this.orphanRead = { id: this.prefetchWait.id, key: this.prefetchWait.key };
    this.cancelPrefetchWait();
    if (this.prefetchTimer !== null) this.deps.platform.scheduler.clearTimeout(this.prefetchTimer);
    this.prefetchTimer = null;
  }

  /** Cancels a pending step and the wait without turning the prefetch off. */
  private stopPrefetchWork(): void {
    this.cancelPrefetchWait();
    if (this.prefetchTimer !== null) this.deps.platform.scheduler.clearTimeout(this.prefetchTimer);
    this.prefetchTimer = null;
  }

  private cancelPrefetchWait(): void {
    const w = this.prefetchWait;
    this.prefetchWait = null;
    if (w !== null) w.off();
  }

  private schedulePrefetch(): void {
    if (this.prefetchTimer !== null || !this.prefetchOn || this.disposed) return;
    this.prefetchTimer = this.deps.platform.scheduler.setTimeout(() => {
      this.prefetchTimer = null;
      this.pumpPrefetch();
    }, HOME_PREFETCH_GAP_MS);
  }

  /** One step: when nothing of the user's is being read, starts the next unvisited chip's list through listFor (so the sort and the spec
   *  are the chip's own now) and waits for its first answer. A press on that chip meanwhile gets that same list (listFor returns it). */
  private pumpPrefetch(): void {
    if (!this.prefetchOn || this.prefetchHold || this.disposed || this.phase !== "ready" || this.prefetchWait !== null || this.prefetchTimer !== null) return;
    if (!this.deps.online.isOnline()) return;
    const shown = this.lists.get(this.st.selectedChip);
    if (this.refreshing || this.sortTimer !== null || (shown !== undefined && shown.state().phase === "loading")) {
      this.schedulePrefetch();
      return;
    }
    if (this.orphanRead !== null) {
      const { id: oid, key } = this.orphanRead;
      this.orphanRead = null;
      const ol = this.lists.get(oid);
      if (ol !== undefined && ol.state().phase === "loading") {
        // Adopt the read left open by stopPrefetch: no second read starts until it settles.
        const settledOrphan = (): void => this.settleRead(oid, key, ol);
        const off = ol.subscribe((s) => {
          if (s.phase !== "loading") settledOrphan();
        });
        this.prefetchWait = { id: oid, key, off };
        return;
      }
    }
    for (const r of this.resolved) {
      const id = homeRowChipId(r.spec);
      if (id === this.st.selectedChip || this.lists.has(id)) continue;
      const spec = this.specOf(id, r.spec);
      if (this.isRandomSpec(spec) || this.prefetched.has(spec.key)) continue;
      this.prefetched.add(spec.key);
      const list = this.listFor(id, true);
      if (list === null) continue;
      const settled = (): void => this.settleRead(id, spec.key, list);
      if (list.state().phase !== "loading") {
        settled();
        return;
      }
      const off = list.subscribe((s) => {
        if (s.phase !== "loading") settled();
      });
      this.prefetchWait = { id, key: spec.key, off };
      return;
    }
  }

  /** A read of a chip's list has answered (a normal prefetch read or one adopted after stopPrefetch): the same failure, warm and next-step paths. */
  private settleRead(id: string, key: string, list: HomeListBase): void {
    this.cancelPrefetchWait();
    let netFailed = false;
    if (list.state().phase === "error" && id !== this.st.selectedChip) {
      const f = list.state().failure;
      netFailed = f !== null && isConnectivityError(f);
      this.dropList(id); // a failed read is not kept: the press reads again
      if (netFailed) this.prefetched.delete(key); // it failed for want of a connection (even if it is back by now): a later resume ('online', a press, a refresh) reads it again
    }
    // The next chip is read once this chip's pictures are in (or the warm wait ends): one chip at a time, so one wish never replaces another unfinished.
    const warming = !netFailed && this.warmSink !== null && id !== this.st.selectedChip && list.state().phase === "ready" ? this.warmSink(id, list.state().items) : undefined;
    if (!netFailed && warming !== undefined) {
      const next = (): void => { if (!this.disposed) this.schedulePrefetch(); };
      warming.then(next, next);
    } else if (!netFailed) this.schedulePrefetch(); // after a network failure no step is scheduled: one failure never starts a chain of re-reads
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
    this.listeners.clear();
    this.retapListeners.clear();
  }
}

/** createHomeController (interface signature, plus the optional FL-01 kit; rows.ts HomeFilterKit). */
export function createHomeController(deps: HomeControllerDeps, kit: HomeFilterKit = DEFAULT_HOME_FILTER_KIT):
  HomeController & { list(chipId: string): HomeListBase | null; setSort(chipId: string, pick: HomeSortPick | null): void;
    startPrefetch(): void; stopPrefetch(): void; setWarmSink(sink: ((chipId: string, items: ReadonlyArray<BrowseItem>) => Promise<void> | void) | null): void } {
  return new HomeControllerImpl(deps, kit);
}
