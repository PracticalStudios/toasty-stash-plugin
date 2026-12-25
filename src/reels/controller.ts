/**
 * RL-01 controller.ts: Reels as one pure state machine (interface: src/reels/types.ts `createReelsController`, rules
 * RS1-RS8; app: lib/features/reels/domain/reels_controller.dart 1-722, reels_controller_list.dart 1-200,
 * reels_controller_gestures.dart 1-113, reels_controller_filters.dart 1-156; inventory RD-001..RD-110).
 *
 * `dispatch(intent)` replaces the state and returns the effects to run, in order. No clock, no timer, no storage, no
 * browser call: time comes in as `now()` (only for "recently added" in the picks query), randomness as
 * `nextSeed(limit)`, everything else as intents. The private fields below are the app's private controller fields
 * (_nextEpoch, _reloadRequested, _savedRead, _savedReadAgain, _preloadSettled) plus one desktop field
 * (detailRequestedFor, RS8).
 *
 * The port follows the app's code state by state. Owner ruling D17 (six fixes of the Kotlin behavior) is kept as the
 * app has it; the comments name the fix. Changes for the desktop (RS2) are marked [desktop].
 *
 * IMPORTS (seam S1 note, see the hand-back): the RL-02 rules (pool policy, sort, prefs, picks, skip, progress, watch)
 * and the FL-01 rules (reshuffled, objectFilterToSaved) are not built; they are read from the interface files by
 * value, always inside function bodies. When those pieces land, the value imports move to their files.
 */

import type {
  ReelsController, ReelsDestination, ReelsEffect, ReelsFilter, ReelsIntent, ReelsOverlay, ReelsPageRequest,
  ReelsPicks, ReelsScreen, ReelsSkipAmounts, ReelsState,
} from "./types";
import {
  REELS_ALL_SCENES, REELS_FILTER_DEFAULT_NAME, REELS_LOAD_MORE_THRESHOLD, REELS_PAGE_SIZE, REELS_PICKS_NONE,
  REELS_SKIP_AMOUNTS,
} from "./constants";
import { reelsDistantSlots, reelsInitialPage, reelsPreloadPlan, reelsSlotFor } from "./pool";
import { reelsPicksEquals, reelsPicksIsEmpty, reelsPicksNarrow } from "./picks";
import { REELS_PREFS_MIN_VOLUME, readReelsPrefs, reelsPrefsIsLegacyNameOnly, reelsSkipBackFrom, reelsSkipForwardFrom } from "./prefs";
import { reelsSeekFraction } from "./progress";
import { reelsSortOnTap, reelsSortResolveForLoad } from "./sort";
import { reelsTrackingAllowed } from "./watch";
import type { ObjectFilter, SavedFilter, SortSpec } from "../filters/api";
import { objectFilterToSaved, reshuffled } from "../filters/api";
import type { ReelsPrefsDoc, ToastyError } from "../core/api";
import { toastyError } from "../core/errors";
import {
  initialReelsState, newReelsScreen, reelsEffectiveVolume, reelsFilterFromSaved, reelsFilterFromStored,
  reelsFilterIsSaved, reelsFilterSceneFilter, reelsInfoPanelOpen, reelsPrefsOf,
} from "./state";

// ---------------------------------------------------------------------------------------------------------------------
// Small pure helpers
// ---------------------------------------------------------------------------------------------------------------------

/** reels_controller_filters.dart _sameJson (1-22): decoded JSON values say the same, object keys in any order. */
function sameJson(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!sameJson(a[i], b[i])) return false;
    }
    return true;
  }
  const isMap = (v: unknown): v is Record<string, unknown> =>
    typeof v === "object" && v !== null && !Array.isArray(v);
  if (isMap(a) && isMap(b)) {
    const ka = Object.keys(a);
    if (ka.length !== Object.keys(b).length) return false;
    for (const k of ka) {
      if (!Object.prototype.hasOwnProperty.call(b, k) || !sameJson(a[k], b[k])) return false;
    }
    return true;
  }
  return a === b;
}

/** reels_controller_list.dart _sameList (192-199). */
function sameList(a: ReadonlyArray<string>, b: ReadonlyArray<string>): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/** flutter setEquals. */
function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const v of a) {
    if (!b.has(v)) return false;
  }
  return true;
}

/** saved_filter.dart effectiveSort (86-89): the saved find_filter sort, else the entity's default sort
 *  (SortCatalog.defaults; scenes: date DESC), else created_at DESC. No FL-01 function declares it. */
function savedEffectiveSort(saved: SavedFilter): SortSpec {
  if (saved.findFilter.sort !== null) return saved.findFilter.sort;
  const defaults: Readonly<Record<string, SortSpec>> = {
    scene: { key: "date", direction: "desc", randomSeed: null },
    image: { key: "path", direction: "asc", randomSeed: null },
    gallery: { key: "path", direction: "asc", randomSeed: null },
    performer: { key: "name", direction: "asc", randomSeed: null },
    studio: { key: "name", direction: "asc", randomSeed: null },
    tag: { key: "name", direction: "asc", randomSeed: null },
    group: { key: "name", direction: "asc", randomSeed: null },
    marker: { key: "title", direction: "asc", randomSeed: null },
  };
  const d = saved.entity !== null ? defaults[saved.entity] : undefined;
  return d ?? { key: "created_at", direction: "desc", randomSeed: null };
}

function withSlot<T>(arr: readonly [T, T, T], slot: number, v: T): readonly [T, T, T] {
  const next: [T, T, T] = [arr[0], arr[1], arr[2]];
  next[slot] = v;
  return next;
}

// ---------------------------------------------------------------------------------------------------------------------
// The controller
// ---------------------------------------------------------------------------------------------------------------------

export function createReelsController(deps: {
  readonly now: () => number;
  readonly nextSeed: (limit: number) => number;
  readonly initial?: ReelsState;
  /** True: a sort / filter / picks change asks the runtime to wait (ReelsReloadSoon -> ReelsReloadDue) instead of reloading at once. */
  readonly settleReloads?: boolean;
  /** The skip amounts asked at every open of Reels (Settings > Feed & Reels); default REELS_SKIP_AMOUNTS. */
  readonly skip?: () => ReelsSkipAmounts;
}): ReelsController {
  const { now, nextSeed } = deps;
  let s: ReelsState = deps.initial ?? initialReelsState();
  let fx: ReelsEffect[] = [];
  let nextEpoch = 1;
  /** A filter change arrived while a load ran: the full load is repeated once that load answers (controller 72-75). */
  let reloadRequested = false;
  /** A read of the saved filters is on the way (one at a time) (controller 77-78). */
  let savedRead = false;
  /** Another read was asked for while one ran (controller 80-81). */
  let savedReadAgain = false;
  /** Settled page the last emitted preload pass was planned against (controller 83-86, D84.12). */
  let preloadSettled: number | null = null;
  /** [desktop] A live sound step was heard and not saved yet (ReelsSetSound): the next commit saves even when it changes nothing. */
  let soundDirty = false;
  /** [desktop] RS8: scene whose details were last asked for the beside panel (one request per settled reel). */
  let detailRequestedFor: string | null = null;
  /** [desktop] (rl01fix) The page of the last ReelsPlay not yet undone by a Pause of that page, a StopSlots of its slot,
   *  StopAndClearAll or ReleaseAll: the one element the pool may still be playing (its play() pauses all others,
   *  src/player/pool.ts 823-829 and 541-549). The app has no such field: see restartFlows. */
  let lastPlayed: number | null = null;

  // ---- helpers (controller 137-168) --------------------------------------------------------------------------------

  const sc = (): ReelsScreen | null => s.screen;
  const set = (patch: Partial<ReelsState>): void => {
    s = { ...s, ...patch };
  };
  const setScreen = (next: ReelsScreen): void => {
    s = { ...s, screen: next };
  };
  const patchScreen = (patch: Partial<ReelsScreen>): void => {
    const cur = s.screen;
    if (cur !== null) s = { ...s, screen: { ...cur, ...patch } };
  };
  const emit = (e: ReelsEffect): void => {
    fx.push(e);
    if (e.type === "ReelsPlay") lastPlayed = e.page;
    else if (lastPlayed === null) return;
    else if (e.type === "ReelsPause" && e.page === lastPlayed) lastPlayed = null;
    else if (e.type === "ReelsStopSlots" && e.slots.includes(reelsSlotFor(lastPlayed))) lastPlayed = null;
    else if (e.type === "ReelsStopAndClearAll" || e.type === "ReelsReleaseAll") lastPlayed = null;
  };
  const persist = (): void => emit({ type: "ReelsPersistPrefs", prefs: reelsPrefsOf(s) });

  /** controller 141-147. */
  const hasSettledPlayer = (): boolean => {
    const c = s.screen;
    return c !== null && s.sceneIds.length > 0 && c.settledPage >= 0 && c.settledPage < s.sceneIds.length;
  };

  /** controller 157-163 (D197 Q3 A, D253 Q3 B): saved criteria narrowed by the picks; null when nothing narrows. */
  const effectiveSceneFilter = (): ObjectFilter | null => {
    const base: ObjectFilter = reelsFilterSceneFilter(s.filter) ?? { entity: "scene", criteria: [] };
    const merged = reelsPicksNarrow(s.picks, base, now());
    return merged.criteria.length === 0 ? null : merged;
  };

  /** controller 167-168 (D85.2): the liked ids, sorted, while Favorites is on. */
  const effectiveSceneIds = (): ReadonlyArray<string> | null =>
    s.picks.favorites ? [...s.likedSceneIds].sort() : null;

  /** What the list on screen is loaded with (sort, filter, picks, favorite ids), as text; null before the first load. */
  let builtKey: string | null = null;
  const reloadKey = (): string => JSON.stringify([s.sort, s.filter, s.picks, effectiveSceneIds()]);
  /** A sort / filter / picks change: the choice shows at once, the reload waits for the runtime's quiet time (ReelsReloadDue). */
  const reloadSoon = (direct: () => void = () => requestReload()): void => {
    if (deps.settleReloads === true) emit({ type: "ReelsReloadSoon" });
    else direct(); // the pure machine alone (no runtime clock): the app's immediate reload
  };

  // ---- list part (reels_controller_list.dart) ----------------------------------------------------------------------

  /** list 13-46 (RD-011..RD-014, D17 fix 1, D253). */
  const start = (stored: ReelsPrefsDoc): void => {
    if (s.started) return;
    const prefs = readReelsPrefs(stored);
    const criteria = prefs.filterCriteriaJson;
    let filter: ReelsFilter = REELS_ALL_SCENES;
    let pending: string | null = null;
    if (criteria !== null) {
      filter = reelsFilterFromStored({ name: prefs.filterName, id: prefs.filterId, criteriaJson: criteria });
    } else if (reelsPrefsIsLegacyNameOnly(prefs)) {
      pending = prefs.filterName;
    }
    set({
      started: true, sort: prefs.sort, loop: prefs.loop, autoAdvance: prefs.autoAdvance,
      fillScreen: prefs.fillScreen, filter, pendingFilterName: pending, picks: prefs.picks,
      volume: prefs.volume, muted: prefs.muted,
    });
    startedOn = { sort: JSON.stringify(s.sort), filter: JSON.stringify(s.filter), picks: JSON.stringify(s.picks) };
    if (prefs.migratedQuickFilters && pending === null) emit({ type: "ReelsPersistPrefs", prefs: reelsPrefsOf(s), migrate: true });
    readSavedFilters();
    loadScenes();
  };

  /** What start() read, as text: lateSaved only replaces a value that still equals it (the reader has not changed it since). */
  let startedOn: { readonly sort: string; readonly filter: string; readonly picks: string } | null = null;

  /** The store answered after the runtime's 3 s cap, so start() ran on the default prefs. The app reads its preferences before it starts
   *  (R-012); here the saved sort, filter and picks are taken in when the answer comes, unless the reader changed that setting meanwhile
   *  (the change already went to the store as its own key). A saved filter that is only a name (before D17) is left as it is.
   *  The list is read again in the saved form at once. Reels already on screen are NOT thrown away: the reel on screen (and any
   *  passed, or being swiped to) keeps its place and its video, the saved order follows it (onScenesLoaded). The chips show the saved values at once.
   *  Nothing is written back: the values come from the store. */
  const lateSaved = (stored: ReelsPrefsDoc): void => {
    const was = startedOn;
    startedOn = null;
    if (!s.started || was === null) return;
    const prefs = readReelsPrefs(stored);
    let changed = false;
    if (JSON.stringify(s.sort) === was.sort && JSON.stringify(prefs.sort) !== was.sort) {
      set({ sort: prefs.sort });
      changed = true;
    }
    if (prefs.filterCriteriaJson !== null && JSON.stringify(s.filter) === was.filter) {
      const f = reelsFilterFromStored({ name: prefs.filterName, id: prefs.filterId, criteriaJson: prefs.filterCriteriaJson });
      if (JSON.stringify(f) !== was.filter) {
        set({ filter: f });
        changed = true;
      }
    }
    if (JSON.stringify(s.picks) === was.picks && JSON.stringify(prefs.picks) !== was.picks) {
      set({ picks: prefs.picks });
      changed = true;
    }
    if (!changed) return;
    set({ resolvedSort: null });
    // The list is read again in the saved form at once. Reels already on screen stay: the reel being watched (and any passed) keeps
    // its place and the saved order follows it (onScenesLoaded), so the chip and the list agree without a jump.
    lateArmed = true;
    if (s.sceneIds.length === 0) reloadSoon();
    else requestReload();
  };
  /** A late saved sort/filter/picks was taken in: the next full list read keeps the reels up to the one on screen. */
  let lateArmed = false;
  /** The request id of that read (null when none); its answer rebuilds the list behind the on-screen reel instead of replacing it. */
  let keepReqId: number | null = null;
  /** The list was rebuilt behind the on-screen reel: a later page drops ids already in the list. */
  let dedupeAppend = false;

  /** list 52-66 (RD-013, D17 fix 1). */
  const resolvePendingFilter = (): void => {
    const name = s.pendingFilterName;
    if (name === null) return;
    let filter: ReelsFilter = REELS_ALL_SCENES;
    for (const f of s.savedFilters) {
      if (f.name === name) {
        filter = reelsFilterFromSaved(f);
        break;
      }
    }
    set({ filter, pendingFilterName: null });
    persist();
    loadScenes();
  };

  /** list 69-73 (RD-015). */
  const setSort = (sort: SortSpec): void => {
    set({ sort, resolvedSort: null });
    persist();
    reloadSoon(loadScenes);
  };

  /** list 77-98 (RD-003, RD-021). */
  const loadScenes = (): void => {
    if (s.isLoading || s.pendingFilterName !== null) return;
    const resolved = reelsSortResolveForLoad(s.sort, nextSeed);
    builtKey = reloadKey();
    keepReqId = lateArmed ? s.nextRequestId : null;
    lateArmed = false;
    dedupeAppend = false;
    const req: ReelsPageRequest = {
      requestId: s.nextRequestId, page: 1, perPage: REELS_PAGE_SIZE, sort: resolved,
      sceneFilter: effectiveSceneFilter(), ids: effectiveSceneIds(), append: false,
    };
    set({
      isLoading: true,
      // The late saved-order rebuild (keepReqId) never bumps the generation: the generation step stops every player, scrolls to page 0 and clears the
      // slots, which would kill the video on screen and throw the reader back. Only the reels after the one on screen change (onScenesLoaded).
      generation: keepReqId !== null ? s.generation : s.generation + 1, loadedPage: 0, hasMore: true, resolvedSort: resolved,
      inFlight: req, nextRequestId: s.nextRequestId + 1,
    });
    emit({ type: "ReelsFetchScenes", request: req });
  };

  /** list 102-120 (RD-002, RD-007). */
  const loadMore = (): void => {
    if (s.isLoading || !s.hasMore) return;
    const sort = s.resolvedSort ?? reelsSortResolveForLoad(s.sort, nextSeed);
    const req: ReelsPageRequest = {
      requestId: s.nextRequestId, page: s.loadedPage + 1, perPage: REELS_PAGE_SIZE, sort,
      sceneFilter: effectiveSceneFilter(), ids: effectiveSceneIds(), append: true,
    };
    set({ isLoading: true, inFlight: req, nextRequestId: s.nextRequestId + 1 });
    emit({ type: "ReelsFetchScenes", request: req });
  };

  /** list 122-150 (RD-004, RD-005, RD-018..RD-020). */
  const onScenesLoaded = (requestId: number, ids: ReadonlyArray<string>): void => {
    const req = s.inFlight;
    if (req === null || req.requestId !== requestId) return;
    if (!req.append && req.requestId === keepReqId && reloadKey() !== builtKey) {
      // The reader changed sort, filter or picks after this rebuild was read: its answer (the saved order) is dropped, never shown
      // under the reader's chip. The list stays as it is until the reader's own read (already waiting) answers; the reset paging
      // of that read is held (hasMore false) so nothing is appended meanwhile.
      keepReqId = null;
      set({ isLoading: false, inFlight: null, hasMore: false });
      return;
    }
    const old = s.sceneIds;
    let list = old;
    let kept = false;
    if (!req.append) {
      const screen = sc();
      if (req.requestId === keepReqId && screen !== null && old.length > 0) {
        // The saved sort arrived after the first reels were shown: the reels up to the one on screen (or being swiped to) stay in
        // place, the saved order follows. A saved filter that excludes the on-screen reel still keeps it on screen, never after it.
        const at = Math.min(old.length - 1, Math.max(screen.settledPage, screen.targetPage, screen.currentPage, 0));
        const head = old.slice(0, at + 1);
        const seen = new Set(head);
        list = [...head, ...ids.filter((id) => !seen.has(id))];
        kept = true;
        dedupeAppend = true;
      } else {
        list = [...ids];
      }
      set({ loadedPage: 1, hasMore: ids.length >= REELS_PAGE_SIZE });
    } else {
      if (ids.length > 0) {
        const seen = dedupeAppend ? new Set(old) : null;
        const add = seen === null ? ids : ids.filter((id) => !seen.has(id));
        list = add.length > 0 ? [...old, ...add] : old;
        set({ loadedPage: req.page });
      }
      set({ hasMore: ids.length >= REELS_PAGE_SIZE });
    }
    set({ isLoading: false, inFlight: null, sceneIds: list });
    if (kept) {
      // Same reel on screen, same video: only what follows it changed, so nothing restarts (as in ReelsHideLate).
      if (!sameList(old, list)) refreshPreloadAfterAppend();
      return;
    }
    if (sameList(old, list)) {
      if (!req.append) resumeAfterSameReload();
      return;
    }
    if (req.append) refreshPreloadAfterAppend();
    else restartFlows();
  };

  /** list 155-161 (RD-020, D17 fix 3). */
  const refreshPreloadAfterAppend = (): void => {
    if (sc() === null) return;
    patchScreen({ lastTarget: null, flowsActive: s.sceneIds.length > 0 });
  };

  /** list 168-181 (RD-018). */
  const resumeAfterSameReload = (): void => {
    const c = sc();
    if (c === null || s.sceneIds.length === 0) return;
    const page = c.settledPage;
    const slot = reelsSlotFor(page);
    const held = page >= 0 && page < s.sceneIds.length && slot >= 0 && c.slotScene[slot] === s.sceneIds[page];
    if (!held) {
      restartFlows();
      return;
    }
    patchScreen({ lastTarget: null, flowsActive: true });
  };

  /** list 186-190 (RD-010). */
  const retryLoad = (): void => {
    if (!s.started || s.isLoading || s.sceneIds.length > 0) return;
    if (s.savedFilters.length === 0) readSavedFilters();
    loadScenes();
  };

  /** controller 116-122. */
  const flushReload = (): void => {
    if (!reloadRequested || s.isLoading || s.pendingFilterName !== null) return;
    reloadRequested = false;
    loadScenes();
  };

  /** controller 126-132 (RD-025). */
  const requestReload = (): void => {
    if (s.isLoading || s.pendingFilterName !== null) {
      reloadRequested = true;
      return;
    }
    loadScenes();
  };

  // ---- saved filters (reels_controller_filters.dart) ---------------------------------------------------------------

  /** filters 31-44 (RD-026). */
  const readSavedFilters = (): void => {
    if (savedRead) {
      savedReadAgain = true;
      return;
    }
    savedRead = true;
    set({ savedFiltersLoading: s.savedFilters.length === 0, savedFiltersFailure: null });
    emit({ type: "ReelsLoadSavedFilters" });
  };

  /** filters 109-113. */
  const rereadSavedLater = (): void => {
    if (!savedReadAgain) return;
    savedReadAgain = false;
    readSavedFilters();
  };

  /** filters 51-93 (RD-027, RD-029, D253 Q3 B). */
  const onSavedFiltersLoaded = (filters: ReadonlyArray<SavedFilter>): void => {
    savedRead = false;
    rereadSavedLater();
    const scenes = filters.filter((f) => f.modeWire === "SCENES");
    let filter = s.filter;
    const activeId = filter.savedFilterId;
    let edited = false;
    if (activeId !== null && reelsFilterIsSaved(filter)) {
      for (const f of scenes) {
        if (f.id !== activeId) continue;
        const fresh = reelsFilterFromSaved(f);
        const freshSf = reelsFilterSceneFilter(fresh);
        const curSf = reelsFilterSceneFilter(filter);
        edited = !sameJson(freshSf === null ? null : objectFilterToSaved(freshSf),
          curSf === null ? null : objectFilterToSaved(curSf));
        if (edited || fresh.name !== filter.name) {
          filter = {
            name: fresh.name,
            objectFilter: edited ? fresh.objectFilter : filter.objectFilter,
            savedFilterId: activeId,
          };
        }
        break;
      }
    }
    const changed = edited || filter.name !== s.filter.name;
    set({
      savedFilters: scenes, savedFiltersLoading: false, savedFiltersFailure: null,
      savedFiltersReads: s.savedFiltersReads + 1, filter, resolvedSort: edited ? null : s.resolvedSort,
    });
    if (changed) persist();
    resolvePendingFilter();
    if (edited) requestReload();
  };

  /** filters 96-107 (RD-028). The app's UnknownFailure text is a log message only (no user text). */
  const onSavedFiltersFailed = (failure: ToastyError | null): void => {
    savedRead = false;
    rereadSavedLater();
    set({
      savedFiltersLoading: false,
      savedFiltersFailure: failure ?? toastyError("unknown", "The saved filters could not be read"),
      savedFiltersReads: s.savedFiltersReads + 1,
    });
    resolvePendingFilter();
  };

  /** filters 120-129 (RD-030). */
  const selectSaved = (saved: SavedFilter): void => {
    set({
      filter: reelsFilterFromSaved(saved),
      sort: reshuffled(savedEffectiveSort(saved), nextSeed),
      resolvedSort: null,
      pendingFilterName: null,
    });
    persist();
    reloadSoon();
  };

  /** filters 133-141 (RD-031, D60.4). */
  const selectAllScenes = (): void => {
    set({ filter: REELS_ALL_SCENES, resolvedSort: null, pendingFilterName: null });
    persist();
    reloadSoon();
  };

  /** filters 145-155 (RD-032, D229, D253). */
  const clearFilterBy = (): void => {
    if (reelsPicksIsEmpty(s.picks) && !reelsFilterIsSaved(s.filter)) return;
    set({ picks: REELS_PICKS_NONE, filter: REELS_ALL_SCENES, resolvedSort: null, pendingFilterName: null });
    persist();
    reloadSoon();
  };

  // ---- screen lifecycle (controller 448-476) -----------------------------------------------------------------------

  /** controller 448-464 (RD-023) and [desktop] RS8 (panel beside, the user's choice reset per showing). */
  const enterScreen = (trackingAllowed: boolean, panelBeside: boolean, panelPushes: boolean): void => {
    const startPage = reelsInitialPage(s.currentIndex, s.sceneIds.length);
    detailRequestedFor = null;
    setScreen(newReelsScreen({
      skip: deps.skip ? deps.skip() : REELS_SKIP_AMOUNTS, startPage, epoch: nextEpoch++, flowsActive: s.sceneIds.length > 0,
      trackingAllowed, panelBeside, panelPushes,
    }));
  };

  /** controller 467-476 (RD-098). */
  const leaveScreen = (): void => {
    const c = sc();
    if (c === null) return;
    if (c.preloadBusy || c.settleJob !== null) emit({ type: "ReelsCancelPageWork" });
    releaseTracker(c);
    emit({ type: "ReelsReleaseAll" });
    detailRequestedFor = null;
    set({ screen: null });
  };

  /** controller 506-511 (RD-058, D17 fix 3): emits the release and returns the screen without a tracker. */
  const releaseTracker = (c: ReelsScreen): ReelsScreen => {
    const page = c.trackerPage;
    if (page === null) return c;
    emit({ type: "ReelsReleaseWatchTracker", page });
    return { ...c, trackerPage: null };
  };

  // ---- keyed steps (controller 481-552) ----------------------------------------------------------------------------

  const afterEffects = (): void => {
    let c = sc();
    if (c === null) return;
    if (c.generationKey !== s.generation) {
      patchScreen({ generationKey: s.generation });
      generationStep();
    }
    c = sc();
    if (c === null) return;
    const key = c.autoAdvanceKey;
    if (key === null || key[0] !== s.autoAdvance || key[1] !== c.settledPage) {
      patchScreen({ autoAdvanceKey: [s.autoAdvance, c.settledPage] });
      autoAdvanceStep();
    }
    pumpFlows();
    besidePanelStep();
  };

  /** controller 520-528 (RD-016, RD-017, D17 fix 4). */
  const generationStep = (): void => {
    if (s.generation === s.lastProcessedGeneration) return;
    set({ lastProcessedGeneration: s.generation });
    if (s.sceneIds.length === 0) return;
    const c = releaseTracker(sc() as ReelsScreen);
    emit({ type: "ReelsStopAndClearAll" });
    emit({ type: "ReelsScrollToPage", page: 0 });
    setScreen({ ...c, slotScene: [null, null, null] });
  };

  /** controller 533-539 (RD-079, D17 fix 2). */
  const autoAdvanceStep = (): void => {
    const c = sc() as ReelsScreen;
    const size = s.sceneIds.length;
    if (!s.autoAdvance || s.loop) return;
    if (size === 0 || c.settledPage >= size) return;
    patchScreen({ autoAdvancePage: c.settledPage });
  };

  /** controller 543-552 (RD-080). */
  const onPlayerEnded = (slot: number): void => {
    const c = sc();
    const page = c?.autoAdvancePage ?? null;
    if (c === null || page === null) return;
    if (reelsSlotFor(page) !== slot) return;
    const next = page + 1;
    if (s.autoAdvance && !s.loop && next < s.sceneIds.length) emit({ type: "ReelsAnimateToPage", page: next });
  };

  // ---- page flows (controller 557-718) -----------------------------------------------------------------------------

  /** controller 557-574 (RD-019, RD-099), with two [desktop] deviations (rl01fix):
   *  1. The reel the last Play started is paused. The app sends nothing here: a Play sent after the reload's
   *     StopAndClearAll (an open settle finishing on the OLD list while the new list loads) kept playing, with sound,
   *     until the new list's first Play (pool.ts play() pauses the others), i.e. for the whole PrepareSettled of the
   *     new reel when its slot holds another scene (FINDING-1).
   *  2. Pages past the end of a shorter list are clamped to its last page. The app's controller leaves them; its pager
   *     corrects them (PageView itemCount = pagerPageCount(n), reels_screen_chrome.dart 177; Flutter's idle scroll goes
   *     ballistic on new dimensions, scroll_activity.dart 186-188; the scroll end dispatches target, current and
   *     settled = the clamped page, reels_screen_scroll.dart 50-58). The desktop pager (Pager.tsx 92) only DRAWS the
   *     clamped page and reports nothing, so without this no reel would settle or play and the info row would name
   *     no scene. Same end state as the app's controller plus pager, in one step. */
  const restartFlows = (): void => {
    const c = sc();
    if (c === null) return;
    if (c.preloadBusy || c.settleJob !== null) emit({ type: "ReelsCancelPageWork" });
    if (lastPlayed !== null) emit({ type: "ReelsPause", page: lastPlayed });
    const hi = s.sceneIds.length - 1;
    const fit = (p: number): number => (hi >= 0 && p > hi ? hi : p);
    setScreen({
      ...c, epoch: nextEpoch++, flowsActive: s.sceneIds.length > 0, lastTarget: null, preloadBusy: false,
      lastSettled: null, previousSettled: -1, settleJob: null,
      targetPage: fit(c.targetPage), currentPage: fit(c.currentPage), settledPage: fit(c.settledPage),
    });
  };

  /** controller 576-611 (RD-100, RD-101). */
  const pumpFlows = (): void => {
    let c = sc();
    if (c === null || !c.flowsActive) return;
    const size = s.sceneIds.length;
    if (!c.preloadBusy && c.lastTarget !== c.targetPage) {
      const plan = reelsPreloadPlan({ target: c.targetPage, settled: c.settledPage, listSize: size });
      patchScreen({ lastTarget: c.targetPage, preloadBusy: plan.length > 0 });
      if (plan.length > 0) {
        preloadSettled = c.settledPage;
        emit({
          type: "ReelsPreloadPages", epoch: c.epoch,
          steps: plan.map((st) => ({ page: st.page, sceneId: s.sceneIds[st.page], preCache: st.preCache })),
        });
      }
    }
    c = sc() as ReelsScreen;
    if (c.settleJob === null && c.lastSettled !== c.settledPage) {
      const settled = c.settledPage;
      patchScreen({ lastSettled: settled });
      if (settled >= 0 && settled < size) beginSettle(settled);
    }
  };

  /** controller 614-659 (RD-024, RD-002, RD-058, RD-074, RD-075, RD-078). */
  const beginSettle = (page: number): void => {
    set({ currentIndex: page });
    if (page >= s.sceneIds.length - REELS_LOAD_MORE_THRESHOLD) loadMore();
    let c = sc() as ReelsScreen;
    const size = s.sceneIds.length;
    const prev = c.previousSettled;
    c = releaseTracker(c);
    if (prev >= 0 && prev < size) emit({ type: "ReelsPause", page: prev });
    if (c.fast) {
      if (prev >= 0 && prev < size) emit({ type: "ReelsSetSpeed", page: prev, speed: 1 });
      c = { ...c, fast: false };
    }
    // [desktop] the 2x latch is the stand-in for the hold: a new reel starts at 1x, latch off.
    if (c.speedLatched) c = { ...c, speedLatched: false };
    const slot = reelsSlotFor(page);
    emit({ type: "ReelsSetRepeat", page, repeatOne: s.loop });
    c = { ...c, slotRepeatOne: withSlot(c.slotRepeatOne, slot, s.loop) };
    if (c.slotScene[slot] !== s.sceneIds[page]) {
      setScreen({ ...c, settleJob: { page, stage: "awaitingPrepare" } });
      emit({ type: "ReelsPrepareSettled", epoch: c.epoch, page, sceneId: s.sceneIds[page] });
    } else {
      setScreen(c);
      settleContinue(page);
    }
  };

  /** controller 662-683 (RD-074, RD-076, RD-101 D84.12). */
  const settleContinue = (page: number): void => {
    const c = sc() as ReelsScreen;
    emit({ type: "ReelsPlay", page });
    const distant = reelsDistantSlots(page, s.sceneIds.length);
    if (distant.length > 0) emit({ type: "ReelsStopSlots", slots: distant });
    emit({ type: "ReelsFetchSettledScene", epoch: c.epoch, page, sceneId: s.sceneIds[page] });
    setScreen({
      ...c, isPaused: false, settleJob: { page, stage: "awaitingDetail" },
      lastTarget: preloadSettled === page ? c.lastTarget : null,
    });
  };

  /** controller 685-707 (RD-057, RD-077, D17 fix 6). */
  const onSettledSceneLoaded = (epoch: number, page: number, markers: ReadonlyArray<number> | null): void => {
    const c = sc();
    const job = c?.settleJob ?? null;
    if (c === null || job === null || c.epoch !== epoch || job.page !== page || job.stage !== "awaitingDetail") return;
    let next: ReelsScreen = { ...c, previousSettled: page, settleJob: null };
    if (markers !== null) {
      next = { ...next, markerPositionsMs: markers.map((m) => Math.trunc(m * 1000)) };
      if (c.trackingAllowed) {
        next = { ...next, trackerPage: page };
        emit({ type: "ReelsStartWatchTracker", page, sceneId: s.sceneIds[page] });
      }
    }
    setScreen(next);
  };

  /** controller 710-718 (RD-103, D17 fix 5). */
  const onPagePrepared = (epoch: number, page: number, sceneId: string): void => {
    const c = sc();
    if (c === null || c.epoch !== epoch) return;
    const slot = reelsSlotFor(page);
    if (slot < 0) return;
    setScreen({ ...c, slotScene: withSlot(c.slotScene, slot, sceneId) });
  };

  /** [desktop] RS8: while the beside panel is open it shows the settled reel: its details are asked for once per
   *  settled scene (the app's overlay asked once per open, ReelsOpenInfo; the overlay blocked swiping, the panel
   *  does not). */
  const besidePanelStep = (): void => {
    const c = sc();
    if (c === null || !reelsInfoPanelOpen(c) || !hasSettledPlayer()) return;
    const id = s.sceneIds[c.settledPage];
    if (detailRequestedFor === id) return;
    detailRequestedFor = id;
    set({ sceneDetailId: null });
    emit({ type: "ReelsLoadSceneDetail", sceneId: id });
  };

  // ---- gestures, keys and back (reels_controller_gestures.dart) ----------------------------------------------------

  const setOverlay = (o: ReelsOverlay): void => patchScreen({ overlay: o });

  /** gestures 13-24 (RD-086); also Space / K / a media key (the app's Enter key, gestures 77-86). */
  const onTap = (isPlaying: boolean): void => {
    const c = sc();
    if (c === null || c.overlay !== "none") return;
    if (!hasSettledPlayer()) return;
    if (isPlaying) {
      emit({ type: "ReelsPause", page: c.settledPage });
      patchScreen({ isPaused: true });
    } else {
      emit({ type: "ReelsPlay", page: c.settledPage });
      patchScreen({ isPaused: false });
    }
  };

  /** gestures 29-44 (RD-087, RD-105, D51.2). ReelsHaptic is dropped (RS2). [desktop] while the 2x latch is on, a
   *  hold changes nothing (fast is already on; its end does not clear the latch). */
  const onHold = (on: boolean): void => {
    const c = sc();
    if (c === null) return;
    if (!on) {
      if (!c.fast || c.speedLatched) return;
      patchScreen({ fast: false });
      if (hasSettledPlayer()) emit({ type: "ReelsSetSpeed", page: c.settledPage, speed: 1 });
      return;
    }
    if (c.fast || c.overlay !== "none" || !hasSettledPlayer()) return;
    emit({ type: "ReelsSetSpeed", page: c.settledPage, speed: 2 });
    patchScreen({ fast: true });
  };

  /** [desktop] The rail's 2x button and Shift + . : latch on under the same conditions as a hold start; latch off
   *  always returns to 1x. */
  const onSpeedLatch = (): void => {
    const c = sc();
    if (c === null) return;
    if (c.speedLatched) {
      patchScreen({ speedLatched: false, fast: false });
      if (hasSettledPlayer()) emit({ type: "ReelsSetSpeed", page: c.settledPage, speed: 1 });
      return;
    }
    if (c.overlay !== "none" || !hasSettledPlayer()) return;
    if (!c.fast) emit({ type: "ReelsSetSpeed", page: c.settledPage, speed: 2 });
    patchScreen({ speedLatched: true, fast: true });
  };

  /** [desktop] The app's Up / Down keys (gestures 59-65, RD-090): one page, not past the ends, from the pager's
   *  current page; nothing while an overlay is open (gestures 50-55, RD-097). */
  const onStep = (direction: "next" | "previous"): void => {
    const c = sc();
    if (c === null || c.overlay !== "none") return;
    if (direction === "previous") {
      if (c.currentPage > 0) emit({ type: "ReelsAnimateToPage", page: c.currentPage - 1 });
    } else if (c.currentPage < s.sceneIds.length - 1) {
      emit({ type: "ReelsAnimateToPage", page: c.currentPage + 1 });
    }
  };

  /** controller 282-297 (D71.9) and gestures 66-76 (the Left / Right keys): seek by the skip amounts; not while an
   *  overlay is open. */
  const onSkipSeek = (forward: boolean, positionMs: number, durationMs: number): void => {
    const c = sc();
    if (c === null || !hasSettledPlayer() || c.overlay !== "none") return;
    emit({
      type: "ReelsSeek", page: c.settledPage,
      positionMs: forward ? reelsSkipForwardFrom(c.skip, positionMs, durationMs) : reelsSkipBackFrom(c.skip, positionMs),
    });
  };

  /** [desktop] The focused scrub bar as a slider (B18): like a drag, not blocked by an overlay (RD-097); the shown
   *  position follows at once so a paused reel's bar moves. */
  const barSeekTo = (positionMs: number): void => {
    const c = sc();
    if (c === null || !hasSettledPlayer()) return;
    emit({ type: "ReelsSeek", page: c.settledPage, positionMs });
    patchScreen({ positionMs });
  };

  /** [desktop] Like the settled reel (ReelsSetLiked). likeOnly: a middle double click never unlikes. The like list
   *  is updated at once; SharedLikes answers with ReelsLikesChanged. */
  const onLike = (likeOnly: boolean, positionMs: number, durationMs: number): void => {
    const c = sc();
    if (c === null || !hasSettledPlayer()) return;
    const id = s.sceneIds[c.settledPage];
    const liked = likeOnly ? true : !s.likedSceneIds.has(id);
    const fraction = durationMs > 0 ? Math.min(1, Math.max(0, positionMs / durationMs)) : null;
    emit({ type: "ReelsSetLiked", sceneId: id, liked, watchedFraction: fraction });
    if (liked !== s.likedSceneIds.has(id)) {
      const next = new Set(s.likedSceneIds);
      if (liked) next.add(id);
      else next.delete(id);
      set({ likedSceneIds: next });
    }
  };

  /** controller 328-336 (RD-094): the overlay for the pager's current page. [desktop] beside (RS8): the info row
   *  opens the panel. */
  const openInfo = (): void => {
    const c = sc();
    if (c === null) return;
    if (c.panelBeside) {
      patchScreen({ infoPanelChoice: "open" });
      return;
    }
    if (s.sceneIds.length > 0 && c.currentPage < s.sceneIds.length) {
      emit({ type: "ReelsLoadSceneDetail", sceneId: s.sceneIds[c.currentPage] });
      setOverlay("info");
    }
  };

  /** controller 341-343 (RD-094): close and clear the detail. [desktop] beside: the X closes the panel. */
  const dismissInfo = (): void => {
    const c = sc();
    if (c !== null && c.panelBeside && c.overlay !== "info") {
      if (reelsInfoPanelOpen(c)) {
        patchScreen({ infoPanelChoice: "closed" });
        detailRequestedFor = null;
        set({ sceneDetailId: null });
      }
      return;
    }
    setOverlay("none");
    set({ sceneDetailId: null });
  };

  /** [desktop] I key / info row (RS8): beside, flip the panel; narrow, open or close the info overlay. Ignored while
   *  the Sort or Filter window is open. */
  const toggleInfo = (): void => {
    const c = sc();
    if (c === null) return;
    if (c.panelBeside) {
      if (reelsInfoPanelOpen(c)) dismissInfo();
      else patchScreen({ infoPanelChoice: "open" });
      return;
    }
    if (c.overlay === "info") dismissInfo();
    else if (c.overlay === "none") openInfo();
  };

  /** [desktop] The details' fit changed (RS8, stageFit.ts). An open info overlay becomes the open beside panel. */
  const onLayoutChanged = (panelBeside: boolean, panelPushes: boolean): void => {
    const c = sc();
    if (c === null || (c.panelBeside === panelBeside && c.panelPushes === panelPushes)) return;
    if (panelBeside && !c.panelBeside && c.overlay === "info") {
      patchScreen({ panelBeside, panelPushes, overlay: "none", infoPanelChoice: "open" });
      detailRequestedFor = s.sceneDetailId;
      return;
    }
    patchScreen({ panelBeside, panelPushes });
  };

  /** gestures 98-112 (RD-096): info closes and clears; sort and filter close; none closes an open beside panel first (R2,
   *  2026-11-14: as the app's back closes its sheet; the beside panel is not an overlay of the machine, RS8, but it is the next
   *  step of the ladder) and only then leaves the screen. */
  const onSystemBack = (): void => {
    const c = sc();
    if (c === null) return;
    switch (c.overlay) {
      case "info":
        setOverlay("none");
        set({ sceneDetailId: null });
        return;
      case "sort":
      case "filter":
        setOverlay("none");
        return;
      case "none":
        if (c.panelBeside && reelsInfoPanelOpen(c)) {
          dismissInfo();
          return;
        }
        emit({ type: "ReelsNavigateBack" });
        return;
    }
  };

  // ---- intent handling (controller 173-428) ------------------------------------------------------------------------

  const handle = (intent: ReelsIntent): void => {
    switch (intent.type) {
      case "ReelsStart":
        start(intent.storedPrefs);
        return;
      case "ReelsSavedPrefsLate":
        lateSaved(intent.storedPrefs);
        return;
      case "ReelsSavedFiltersLoaded":
        onSavedFiltersLoaded(intent.filters);
        return;
      case "ReelsSavedFiltersFailed":
        onSavedFiltersFailed(intent.failure);
        return;
      case "ReelsReloadSavedFilters":
        readSavedFilters();
        return;
      case "ReelsScenesLoaded":
        onScenesLoaded(intent.requestId, intent.sceneIds);
        return;
      case "ReelsScenesFailed":
        // controller 185-188 (RD-008): only the request in flight; list, page and hasMore unchanged.
        if (s.inFlight !== null && s.inFlight.requestId === intent.requestId) set({ isLoading: false, inFlight: null });
        return;
      case "ReelsRetryLoad":
        retryLoad();
        return;
      case "ReelsReloadDue":
        // the presses stopped: reload only when the list on screen was loaded with something else (a burst that ends where it began reads nothing)
        if (s.started && reloadKey() !== builtKey) requestReload();
        return;
      case "ReelsScreenEntered":
        enterScreen(reelsTrackingAllowed(intent.serverTrackActivity), intent.panelBeside, intent.panelPushes === true);
        return;
      case "ReelsTrackingSettingsChanged":
        // controller 200-214 (RD-059).
        patchScreen({ trackingAllowed: reelsTrackingAllowed(intent.serverTrackActivity) });
        return;
      case "ReelsScreenLeft":
        leaveScreen();
        return;
      case "ReelsTargetPageChanged":
        patchScreen({ targetPage: intent.page });
        return;
      case "ReelsSettledPageChanged":
        patchScreen({ settledPage: intent.page });
        return;
      case "ReelsCurrentPageChanged":
        patchScreen({ currentPage: intent.page });
        return;
      case "ReelsLayoutChanged":
        onLayoutChanged(intent.panelBeside, intent.panelPushes === true);
        return;
      case "ReelsPagePrepared":
        onPagePrepared(intent.epoch, intent.page, intent.sceneId);
        return;
      case "ReelsPreloadFinished": {
        const c = sc();
        if (c !== null && c.epoch === intent.epoch) patchScreen({ preloadBusy: false });
        return;
      }
      case "ReelsSettlePrepareFinished": {
        const c = sc();
        const job = c?.settleJob ?? null;
        if (c !== null && c.epoch === intent.epoch && job !== null && job.stage === "awaitingPrepare") {
          settleContinue(job.page);
        }
        return;
      }
      case "ReelsSettledSceneLoaded":
        onSettledSceneLoaded(intent.epoch, intent.page, intent.markerSeconds);
        return;
      case "ReelsPlayerEnded":
        onPlayerEnded(intent.slot);
        return;
      case "ReelsPositionSample": {
        // controller 255-264 (RD-085): only while the settled player plays; a negative duration is 0.
        if (sc() !== null && hasSettledPlayer() && intent.isPlaying) {
          patchScreen({ positionMs: intent.positionMs, durationMs: intent.durationMs < 0 ? 0 : intent.durationMs });
        }
        return;
      }
      case "ReelsPlayerFailed":
        // [desktop] The app's controller has no failure input: the pool's quiet retry (or none) is the player's;
        // the page keeps its loading look. No state change, no effect.
        return;
      case "ReelsTap":
        onTap(intent.isPlaying);
        return;
      case "ReelsHoldStart":
        onHold(true);
        return;
      case "ReelsHoldEnd":
        onHold(false);
        return;
      case "ReelsSpeedLatchToggled":
        onSpeedLatch();
        return;
      case "ReelsDoubleTapSeek":
      case "ReelsSkip":
        onSkipSeek(intent.forward, intent.positionMs, intent.durationMs);
        return;
      case "ReelsStep":
        onStep(intent.direction);
        return;
      case "ReelsBarDragStart": {
        const c = sc();
        if (c !== null) patchScreen({ barDragging: true, scrubPositionMs: c.positionMs });
        return;
      }
      case "ReelsBarDragMove": {
        // controller 305-313 (RD-093): seeks on every move.
        const c = sc();
        if (c !== null && hasSettledPlayer()) {
          const pos = reelsSeekFraction(intent.fraction, c.durationMs);
          patchScreen({ scrubPositionMs: pos });
          emit({ type: "ReelsSeek", page: c.settledPage, positionMs: pos });
        }
        return;
      }
      case "ReelsBarDragEnd":
        patchScreen({ barDragging: false });
        return;
      case "ReelsBarFocusChanged":
        patchScreen({ barFocused: intent.focused });
        return;
      case "ReelsBarStep": {
        const cap = Math.max(intent.durationMs, 0);
        barSeekTo(Math.min(cap, Math.max(0, intent.positionMs + intent.stepMs)));
        return;
      }
      case "ReelsBarJump":
        barSeekTo(intent.to === "start" ? 0 : Math.max(intent.durationMs, 0));
        return;
      case "ReelsSystemBack":
        onSystemBack();
        return;
      case "ReelsLike":
        onLike(intent.likeOnly, intent.positionMs, intent.durationMs);
        return;
      case "ReelsOpenSort":
        setOverlay("sort");
        return;
      case "ReelsOpenFilter":
        setOverlay("filter");
        return;
      case "ReelsOpenInfo":
        openInfo();
        return;
      case "ReelsToggleInfo":
        toggleInfo();
        return;
      case "ReelsSceneDetailLoaded":
        set({ sceneDetailId: intent.sceneId });
        return;
      case "ReelsOverlayDismissed":
        setOverlay("none");
        return;
      case "ReelsInfoDismissed":
        dismissInfo();
        return;
      case "ReelsInfoNavigate":
        // controller 344-347: closes without clearing the detail.
        navigateFromInfo(intent.destination);
        return;
      case "ReelsInfoSeekToMarker": {
        setOverlay("none");
        const c = sc();
        if (c !== null && hasSettledPlayer()) {
          emit({ type: "ReelsSeek", page: c.settledPage, positionMs: Math.trunc(intent.seconds * 1000) });
        }
        return;
      }
      case "ReelsSortTapped":
        // controller 354-357 (RD-015, D51.2): the window stays open.
        setSort(reelsSortOnTap(s.sort, intent.option));
        return;
      case "ReelsSavedFilterSelected":
        selectSaved(intent.filter);
        return;
      case "ReelsAllScenesSelected":
        selectAllScenes();
        return;
      case "ReelsClearFilterBy":
        clearFilterBy();
        return;
      case "ReelsToggleLoop":
        set({ loop: !s.loop });
        persist();
        return;
      case "ReelsToggleAutoAdvance":
        set({ autoAdvance: !s.autoAdvance });
        persist();
        return;
      case "ReelsToggleFillScreen":
        set({ fillScreen: !s.fillScreen });
        persist();
        return;
      case "ReelsOpenSavedList":
        readSavedFilters();
        return;
      case "ReelsSavedFilterSaved":
        // controller 375-384 (RD-033).
        set({
          filter: reelsFilterFromSaved(intent.filter),
          picks: { ...REELS_PICKS_NONE, favorites: s.picks.favorites } as ReelsPicks,
          resolvedSort: null,
          pendingFilterName: null,
        });
        persist();
        reloadSoon();
        readSavedFilters();
        return;
      case "ReelsSavedFilterDeleted":
        // controller 385-387 (RD-034).
        if (s.filter.savedFilterId === intent.id) selectAllScenes();
        readSavedFilters();
        return;
      case "ReelsPicksChanged":
        // controller 388-392 (RD-035).
        if (reelsPicksEquals(intent.picks, s.picks)) return;
        set({ picks: intent.picks });
        persist();
        reloadSoon();
        return;
      case "ReelsHideLate": {
        // Nothing at or before the reel on screen or the one being swiped to is removed: the swipe's target stays the same scene.
        const screen = sc();
        const keep = screen === null ? -1 : Math.max(screen.settledPage, screen.targetPage, screen.currentPage);
        const next = s.sceneIds.filter((id, at) => at <= keep || !intent.sceneIds.has(id));
        if (next.length === s.sceneIds.length) return;
        set({ sceneIds: next });
        refreshPreloadAfterAppend();
        return;
      }
      case "ReelsLikesChanged": {
        // controller 393-402 (RD-036).
        if (sameSet(intent.sceneIds, s.likedSceneIds)) return;
        const fill = s.picks.favorites && s.sceneIds.length === 0 && intent.sceneIds.size > 0;
        set({ likedSceneIds: intent.sceneIds });
        if (fill) requestReload();
        return;
      }
      case "ReelsToggleMute":
        // controller 403-407 (RD-106, D191).
        set({ muted: !s.muted });
        emit({ type: "ReelsApplyVolume", volume: reelsEffectiveVolume(s) });
        persist();
        return;
      case "ReelsSetSound": {
        // [desktop] the sound control: live steps are heard at once; the commit saves once (a commit that changed nothing and follows
        // no live step writes nothing).
        const volume = typeof intent.volume === "number" && Number.isFinite(intent.volume)
          ? Math.min(1, Math.max(REELS_PREFS_MIN_VOLUME, intent.volume)) : s.volume;
        const changed = intent.muted !== s.muted || volume !== s.volume;
        if (changed) {
          set({ muted: intent.muted, volume });
          emit({ type: "ReelsApplyVolume", volume: reelsEffectiveVolume(s) });
          if (!intent.commit) soundDirty = true;
        }
        if (intent.commit && (changed || soundDirty)) {
          persist();
          soundDirty = false;
        }
        return;
      }
      case "ReelsSoundChoiceRead": {
        // [desktop] re-read on every open of Reels: applied, never saved.
        if (!s.started) return;
        const volume = typeof intent.volume === "number" && Number.isFinite(intent.volume)
          ? Math.min(1, Math.max(REELS_PREFS_MIN_VOLUME, intent.volume)) : s.volume;
        // Loop and Auto-advance come with it (Settings > Feed & Reels writes them while Reels is closed): applied, never saved.
        const loop = typeof intent.loop === "boolean" ? intent.loop : s.loop;
        const autoAdvance = typeof intent.autoAdvance === "boolean" ? intent.autoAdvance : s.autoAdvance;
        const loopChanged = loop !== s.loop;
        if (loopChanged || autoAdvance !== s.autoAdvance) set({ loop, autoAdvance });
        // The prefs can arrive after the first reel was set up with the default (the store was still reading): the reel on screen follows the saved choice now.
        if (loopChanged && s.sceneIds.length > 0 && s.currentIndex >= 0 && s.currentIndex < s.sceneIds.length) {
          emit({ type: "ReelsSetRepeat", page: s.currentIndex, repeatOne: loop });
          const sc0 = sc() as ReelsScreen | null;
          if (sc0) setScreen({ ...sc0, slotRepeatOne: withSlot(sc0.slotRepeatOne, reelsSlotFor(s.currentIndex), loop) });
        }
        if (intent.muted === s.muted && volume === s.volume) return;
        set({ muted: intent.muted, volume });
        emit({ type: "ReelsApplyVolume", volume: reelsEffectiveVolume(s) });
        return;
      }
      case "ReelsSetFilter":
        // controller 408-418 (RD-110).
        set({
          filter: { name: intent.name ?? intent.filter.name ?? REELS_FILTER_DEFAULT_NAME,
            objectFilter: intent.filter.objectFilter, savedFilterId: null },
          resolvedSort: null,
          pendingFilterName: null,
        });
        persist();
        reloadSoon(loadScenes);
        return;
      case "ReelsSetQuickFilter":
        // controller 419-426 (RD-110).
        set({
          filter: { name: intent.name, objectFilter: intent.filter.objectFilter, savedFilterId: null },
          resolvedSort: null,
          pendingFilterName: null,
        });
        persist();
        reloadSoon(loadScenes);
        return;
      default: {
        const never: never = intent;
        return never;
      }
    }
  };

  const navigateFromInfo = (destination: ReelsDestination): void => {
    setOverlay("none");
    emit({ type: "ReelsNavigate", destination });
  };

  return {
    get state(): ReelsState {
      return s;
    },
    /** controller 106-112. */
    dispatch(intent: ReelsIntent): ReadonlyArray<ReelsEffect> {
      fx = [];
      handle(intent);
      afterEffects();
      flushReload();
      return fx;
    },
    /** controller 93 (RS4, D17 fix 5). */
    acceptsPageWork(epoch: number): boolean {
      return s.screen !== null && s.screen.epoch === epoch;
    },
    /** controller 100-104 (RD-102). */
    wantsPreload(page: number): boolean {
      const c = s.screen;
      if (c === null) return false;
      return Math.abs(page - c.targetPage) <= 1 || page === c.settledPage;
    },
    effectiveSceneFilter,
    effectiveSceneIds,
  };
}
