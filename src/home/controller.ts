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
import type { FirstLoadLine, HomeChip, HomeController, HomeControllerDeps, HomePrefs, HomeRowSpec, HomeState }
  from "./api";
import { createHomeForYouList, createHomeRowList, HomeRowListImpl } from "./lists";
import type { HomeListBase } from "./lists";
import { DEFAULT_HOME_FILTER_KIT, frontPageContentOf, HOME_FOR_YOU_CHIP, homeChipsOf, homeRowChipId,
  resolveHomeRowsDetailed, uiWithFrontPageContent } from "./rows";
import type { HomeFilterKit, ResolvedHomeRow } from "./rows";
import { createHomeSnapshotStore } from "./snapshot";

/** homeKeptRowLists: most row lists kept in memory while their chip is not shown (R09, H-052). */
export const HOME_KEPT_ROW_LISTS = 2;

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

// =====================================================================================================================
// The first-load line (C-H07; first_load_line.dart, D195)
// =====================================================================================================================

/**
 * One state from IndexView, in the interface's order (first that holds wins): building, queued, notBuilt, ready,
 * hidden. Rules (first_load_line.dart):
 * - Once the first copy is done for this server the line never shows again (copyDone, D195), except the "ready"
 *   moment that follows a line shown in this page load: previous building, queued or notBuilt, and now done -> ready.
 * - "ready" stays ready while `previous` is ready: the caller (HM-05) shows it about 5 s (D195 Q4 B,
 *   first_load_line.dart:23) through the platform's scheduler, then passes `{ state: "hidden", copyDone: true }` as
 *   the next `previous`; from then on the result is hidden.
 * - building: status.phase "building", or our build job running (buildRun "running"), or the lease held while the
 *   copy is not complete (a build started from Stash's Tasks page is true information too). pass / done from the
 *   status; total = library_scenes in the scenes pass, library_galleries in the galleries pass, else null.
 * - queued: buildRun "queued". notBuilt: the index is empty and buildRun is a failed result (its code),
 *   ended_without_result or stopped, or status.build_error_code is set (that code).
 * - The backend missing (status null, buildRun idle): hidden.
 */
export function firstLoadLineOf(view: IndexView, previous: FirstLoadLine | null): FirstLoadLine {
  const status = view.status;
  const copyDone = view.copyDone || status?.complete === true;
  const shownBefore = previous !== null
    && (previous.state === "building" || previous.state === "queued" || previous.state === "notBuilt");
  if (copyDone) {
    if (shownBefore || previous?.state === "ready") return { copyDone: true, state: "ready" };
    return { copyDone: true, state: "hidden" };
  }
  if (previous?.copyDone === true) return { copyDone: true, state: "hidden" };
  const run = view.buildRun;
  const building = status?.phase === "building" || run.kind === "running"
    || (view.task?.lease_held === true && status !== null && !status.complete);
  if (building) {
    const pass = status?.pass ?? null;
    const total = status === null ? null
      : pass === "scenes" ? status.library_scenes
      : pass === "galleries" ? status.library_galleries
      : null;
    return { copyDone: false, state: "building", pass, done: status?.done ?? 0, total };
  }
  if (run.kind === "queued") return { copyDone: false, state: "queued" };
  const empty = status === null || (status.scenes === 0 && status.galleries === 0);
  if (empty) {
    if (run.kind === "result" && !run.result.ok) {
      return { copyDone: false, state: "notBuilt", reason: { kind: "failed", code: run.result.code } };
    }
    if (run.kind === "ended_without_result") return { copyDone: false, state: "notBuilt", reason: { kind: "ended_without_result" } };
    if (run.kind === "stopped") return { copyDone: false, state: "notBuilt", reason: { kind: "stopped" } };
    if (status !== null && status.build_error_code !== null) {
      return { copyDone: false, state: "notBuilt", reason: { kind: "failed", code: status.build_error_code } };
    }
  }
  return { copyDone: false, state: "hidden" };
}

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
    const filters = saved.ok ? saved.value : this.savedFilters;
    this.apply(frontPageContentOf(ui.value), filters);
    return saved.ok ? null : saved.error;
  }

  /** _apply: rows resolved; a row whose query did not change keeps its spec (and so its list, items, place and
   *  random seed; H-112). Lists of rows that changed or went are disposed. */
  private apply(content: ReadonlyArray<JsonMap>, filters: ReadonlyArray<SavedFilter>): void {
    const fresh = resolveHomeRowsDetailed(content, filters,
      (limit) => this.deps.platform.random.nextInt(limit), this.kit);
    const old = new Map<string, ResolvedHomeRow>();
    for (const r of this.resolved) old.set(r.stableKey, r);
    this.resolved = fresh.map((r) => {
      const kept = old.get(r.stableKey);
      return kept !== undefined && kept.spec.index === r.spec.index ? kept : r;
    });
    const live = new Map<string, HomeRowSpec>();
    for (const r of this.resolved) live.set(homeRowChipId(r.spec), r.spec);
    for (const [id, list] of Array.from(this.lists)) {
      if (id === HOME_FOR_YOU_CHIP) continue;
      if (!(list instanceof HomeRowListImpl) || live.get(id) !== list.spec) this.dropList(id);
    }
    this.phase = "ready";
    this.content = content;
    this.savedFilters = filters;
    this.failure = null;
    this.publish();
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
    const rowsFailure = await this.loadInternal(opts);
    if (this.disposed) return;
    const chip = this.st.selectedChip;
    // Only a list that exists is read again: one the screen never asked for starts fresh when it does (apply() has
    // already disposed the list of a row whose query changed in this load).
    const list = this.lists.get(chip) ?? null;
    this.resetFolds();
    if (chip === HOME_FOR_YOU_CHIP) this.deps.index.refresh("pull");
    else if (list instanceof HomeRowListImpl) list.dropCounts();
    const listFailure = list === null ? null : await list.refreshWithFailure();
    if (this.disposed) return;
    const tell = [listFailure, rowsFailure].find((f) => f !== null && !isConnectivityError(f) && f.kind !== "cancelled")
      ?? null;
    if (this.phase === "ready") {
      this.failure = tell;
      this.publish();
    }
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
    this.apply(stored, this.savedFilters);
    return ok(stored);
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
    this.pending = [];
    this.setChosen(id, true);
    this.publish();
  }

  /** R09: the list of the chip left is kept among the HOME_KEPT_ROW_LISTS most recently hidden; older ones go. */
  private parkList(left: string, entered: string): void {
    this.hidden = this.hidden.filter((c) => c !== entered && c !== left);
    if (left !== HOME_FOR_YOU_CHIP && this.lists.has(left)) this.hidden.push(left);
    while (this.hidden.length > HOME_KEPT_ROW_LISTS) {
      const oldest = this.hidden.shift() as string;
      this.dropList(oldest);
    }
  }

  private dropList(id: string): void {
    const list = this.lists.get(id);
    if (list === undefined) return;
    this.listOffs.get(id)?.();
    this.listOffs.delete(id);
    list.dispose();
    this.lists.delete(id);
    this.hidden = this.hidden.filter((c) => c !== id);
  }

  private listFor(chipId: string): HomeListBase | null {
    if (this.disposed) return null;
    const existing = this.lists.get(chipId);
    let created: HomeListBase | null = null;
    if (chipId === HOME_FOR_YOU_CHIP) {
      if (existing !== undefined) return existing;
      created = createHomeForYouList(this.deps, createHomeSnapshotStore(this.deps.platform));
    } else {
      const spec = this.phase === "ready"
        ? this.resolved.find((r) => homeRowChipId(r.spec) === chipId)?.spec ?? null
        : null;
      if (spec === null) return null;
      if (existing instanceof HomeRowListImpl && existing.spec === spec) return existing;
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
    created.start();
    return created;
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
    this.offOnline();
    this.listeners.clear();
    this.retapListeners.clear();
  }
}

/** createHomeController (interface signature, plus the optional FL-01 kit; rows.ts HomeFilterKit). */
export function createHomeController(deps: HomeControllerDeps, kit: HomeFilterKit = DEFAULT_HOME_FILTER_KIT):
  HomeController & { list(chipId: string): HomeListBase | null } {
  return new HomeControllerImpl(deps, kit);
}
