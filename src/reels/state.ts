/**
 * RL-01 state.ts: the Reels state, its defaults and the rules the state itself answers (interface: src/reels/types.ts;
 * app: lib/features/reels/domain/reels_state.dart, all 557 lines).
 *
 * Pure: no browser call, no clock, no storage. Every function returns a new value; nothing is mutated.
 *
 * IMPORTS (seam S1 note, see the hand-back): the constants REELS_* are declared in the interface file itself (not in
 * a leaf), and the RL-02 / FL-01 rules this file needs are not built yet, so they are read from the interface files
 * by value. Each use is inside a function body, never at module evaluation, so the cycle types.ts <-> state.ts that
 * the re-export creates cannot see a half-initialized module. When RL-02 and FL-01 land, the value imports below move
 * to their files (lines given in the hand-back).
 */

import type {
  ReelsFilter, ReelsPrefs, ReelsScreen, ReelsState, ReelsSkipAmounts,
} from "./types";
import {
  REELS_ALL_SCENES, REELS_FILTER_DEFAULT_NAME, REELS_INITIAL_SORT, REELS_PICKS_NONE,
} from "./constants";
// RL-02's function, still a stub in ./types (interface batch 5 item 17): import it from RL-02's file once built.
import { reelsPicksIsEmpty } from "./picks";
import type { ObjectFilter, SavedFilter } from "../filters/api";
import { objectFilterToSaved, parseObjectFilter } from "../filters/api";

/** reels_prefs.dart ReelsPrefs.defaultVolume: the player's full level (the app ignores the stored level, D191; [desktop] the plugin plays at it). */
export const REELS_DEFAULT_VOLUME = 1;

// ---------------------------------------------------------------------------------------------------------------------
// ReelsFilter (reels_state.dart 23-84)
// ---------------------------------------------------------------------------------------------------------------------

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** ReelsFilter.fromStored (state 47-66, D17 fix 1): unreadable criteria, or criteria that are not a JSON object, give
 *  all scenes under the default name; `{}` keeps the stored name and id with no criteria. */
export function reelsFilterFromStored(args: { name: string | null; id: string | null; criteriaJson: string }):
  ReelsFilter {
  let decoded: unknown;
  try {
    decoded = JSON.parse(args.criteriaJson);
  } catch {
    return REELS_ALL_SCENES;
  }
  if (!isPlainObject(decoded)) return REELS_ALL_SCENES;
  return {
    name: args.name,
    savedFilterId: args.id,
    objectFilter: Object.keys(decoded).length === 0 ? null : parseObjectFilter("scene", decoded),
  };
}

/** ReelsFilter.fromSaved (state 79-83): a blank name becomes null. */
export function reelsFilterFromSaved(saved: SavedFilter): ReelsFilter {
  return {
    name: saved.name.trim().length === 0 ? null : saved.name,
    objectFilter: saved.objectFilter,
    savedFilterId: saved.id,
  };
}

/** ReelsFilter.sceneFilter (state 74-75): the criteria actually sent; only a scene filter. */
export function reelsFilterSceneFilter(f: ReelsFilter): ObjectFilter | null {
  return f.objectFilter !== null && f.objectFilter.entity === "scene" ? f.objectFilter : null;
}

/** ReelsFilter.isSaved (state 70-71): criteria, or a name of its own. */
export function reelsFilterIsSaved(f: ReelsFilter): boolean {
  return reelsFilterSceneFilter(f) !== null || (f.name !== null && f.name !== REELS_FILTER_DEFAULT_NAME);
}

/** ReelsFilter.criteriaJson (state 43): the saved object_filter JSON text, `{}` for all scenes. */
export function reelsFilterCriteriaJson(f: ReelsFilter): string {
  const sf = reelsFilterSceneFilter(f);
  return JSON.stringify(sf === null ? {} : objectFilterToSaved(sf));
}

// ---------------------------------------------------------------------------------------------------------------------
// ReelsScreen (reels_state.dart 144-260) and the desktop additions (RS8)
// ---------------------------------------------------------------------------------------------------------------------

/** A new screen state with the app's defaults (state 145-173) plus the desktop fields. */
export function newReelsScreen(args: {
  skip: ReelsSkipAmounts;
  startPage: number;
  epoch: number;
  flowsActive: boolean;
  trackingAllowed: boolean;
  panelBeside: boolean;
  panelPushes?: boolean;
}): ReelsScreen {
  return {
    skip: args.skip,
    targetPage: args.startPage,
    settledPage: args.startPage,
    currentPage: args.startPage,
    isPaused: false,
    fast: false,
    speedLatched: false,
    overlay: "none",
    positionMs: 0,
    durationMs: 0,
    markerPositionsMs: [],
    scrubPositionMs: 0,
    barDragging: false,
    barFocused: false,
    slotScene: [null, null, null],
    slotRepeatOne: [true, true, true],
    autoAdvancePage: null,
    trackerPage: null,
    trackingAllowed: args.trackingAllowed,
    epoch: args.epoch,
    flowsActive: args.flowsActive,
    lastTarget: null,
    preloadBusy: false,
    lastSettled: null,
    previousSettled: -1,
    settleJob: null,
    generationKey: null,
    autoAdvanceKey: null,
    panelBeside: args.panelBeside,
    panelPushes: args.panelPushes === true,
    infoPanelChoice: null,
  };
}

/** ReelsScreen.chromeVisible (state 245, D51.2): no timed hide; hidden only at 2x or while the bar is dragged. */
export function reelsChromeVisible(sc: ReelsScreen): boolean {
  return !sc.fast && !sc.barDragging;
}

/** RS8: the stage's details panel is open: the user's choice while the screen is shown, else CLOSED on every shape (owner: "reels should have that
 *  information side menu as a clickable button"; the 2026-11-14 ruling A: closed until chosen, as before design 3; the design's "open by default for a
 *  portrait reel" (5f) loses to it). False when not beside. */
export function reelsInfoPanelOpen(sc: ReelsScreen): boolean {
  if (!sc.panelBeside) return false;
  if (sc.infoPanelChoice !== null) return sc.infoPanelChoice === "open";
  return false;
}

// ---------------------------------------------------------------------------------------------------------------------
// ReelsState (reels_state.dart 339-556)
// ---------------------------------------------------------------------------------------------------------------------

/** ReelsState() defaults (state 340-368). */
export function initialReelsState(): ReelsState {
  return {
    started: false,
    sceneIds: [],
    currentIndex: 0,
    filter: REELS_ALL_SCENES,
    sort: REELS_INITIAL_SORT,
    resolvedSort: null,
    isLoading: false,
    generation: 0,
    loadedPage: 0,
    hasMore: true,
    inFlight: null,
    nextRequestId: 1,
    savedFilters: [],
    savedFiltersLoading: false,
    savedFiltersFailure: null,
    savedFiltersReads: 0,
    loop: true,
    autoAdvance: true,
    fillScreen: false,
    picks: REELS_PICKS_NONE,
    likedSceneIds: new Set<string>(),
    sceneDetailId: null,
    lastProcessedGeneration: 0,
    pendingFilterName: null,
    volume: REELS_DEFAULT_VOLUME,
    muted: false,
    screen: null,
  };
}

/** ReelsState.effectiveVolume (state 452): 0 muted, else the stored level. [desktop] The app plays at 1 (D191); the plugin's Reels has a
 *  level slider (owner 2026-11-14), so the stored level is heard. */
export function reelsEffectiveVolume(s: ReelsState): number {
  return s.muted ? 0 : s.volume;
}

/** ReelsState.narrows (state 486): a saved filter or a pick is on (the Filter pill's dot). */
export function reelsNarrows(s: ReelsState): boolean {
  return reelsFilterIsSaved(s.filter) || !reelsPicksIsEmpty(s.picks);
}

/** ReelsState.isSavedFilterSelected (state 476-482): the same id when both are known, else the same name. */
export function reelsIsSavedFilterSelected(s: ReelsState, f: SavedFilter): boolean {
  if (!reelsFilterIsSaved(s.filter)) return false;
  const active = s.filter.savedFilterId;
  if (active !== null && f.id !== null) return active === f.id;
  return s.filter.name === f.name;
}

/** ReelsState.prefs (state 460-471). migratedQuickFilters is false: only ReelsPrefs.read sets it. */
export function reelsPrefsOf(s: ReelsState): ReelsPrefs {
  return {
    sort: s.sort,
    loop: s.loop,
    autoAdvance: s.autoAdvance,
    fillScreen: s.fillScreen,
    filterName: s.filter.name,
    filterId: s.filter.savedFilterId,
    filterCriteriaJson: reelsFilterCriteriaJson(s.filter),
    picks: s.picks,
    migratedQuickFilters: false,
    volume: s.volume,
    muted: s.muted,
  };
}
