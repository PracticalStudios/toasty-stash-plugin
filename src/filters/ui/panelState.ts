/**
 * FD-11b panelState.ts: the Feed filter window's three states as one pure reducer (no React, no DOM): the APPLIED
 * filters (what the Feed shows), the DRAFT (what the window edits until Apply) and the per-type PICK of a saved filter
 * (which saved filter the criteria of a type were taken from, for the Saved chip's name). Plus the criteria panel's own
 * small state: the shown type, the one open editor and the editor generation.
 *
 * Port of StashTV-Flutter lib (read-only):
 *   features/feed/ui/feed_sheets.dart:219-401   showFeedFilterSheet (draft, Apply, Clear filters), _FilterBody (type,
 *                                                search box, panel host, search chip, Saved chip)
 *   features/feed/ui/feed_saved_filters.dart     FeedSavedPicks (picks, clear, set, rename, delete), _pickKey,
 *                                                activeFeedPick, FeedSavedHost.apply / clearActive / saveCurrent
 *   features/browse/ui/filter_panel.dart:73-269  _BrowseFilterPanelState (_open, _generation, rows, chips, extra rows)
 *   features/browse/state/criteria_catalog.dart:146-169  curatedCriteria, editableFor
 *   features/feed/domain/feed_items.dart:154-262 FeedFilters (copyWith, withChip, withoutChips)
 * Every rule is numbered in the FD-11b state rules note with its source line.
 *
 * The reducer never talks to the server and never changes a stored saved filter: a pick, a Save and a rename are the
 * saved-filter flows' (FD-11e); they report the outcome here with the actions `pickSaved`, `clearPick`, `savedDone`,
 * `savedRenamed`, `savedDeleted`. When `applied` changes (`appliedSerial` grows) the Feed assembly calls
 * `FeedController.setFilters(state.applied)` (the app's ctl.setFilters).
 */

import type { FeedFilters } from "../../feed/api";
import type { FeedFilterMode } from "../../engine/settings";
import { emptyFeedFilters } from "../../feed/pipeline";
import type { Criterion, CriterionGroup, CriterionSpec, ObjectFilter, SavedFilter } from "../api";
import { criterionOf, emptyObjectFilter, withCriterion, withoutCriterion } from "../criteria";
import { objectFilterToSaved } from "../encode";
import { criterionSpec, editorFor, offeredCriteria } from "../registry";

// =====================================================================================================================
// Types
// =====================================================================================================================

/** The two types the Feed's window filters (BrowseKind.scene / .gallery). */
export type PanelKind = "scene" | "gallery";

/** feed_saved_filters.dart FeedSavedPick: the saved filter a type's criteria were taken from (or saved as). `key` is
 *  the criteria and search chip as they were when picked (_pickKey), to tell a later edit. */
export interface FeedPick {
  readonly id: string;
  readonly name: string;
  readonly key: string;
}
/** FeedSavedPicks state: at most one pick per type; in memory only (a page load starts empty). */
export type FeedPicks = Readonly<Partial<Record<PanelKind, FeedPick>>>;

export interface PanelState {
  /** The window is open (a draft exists). */
  readonly open: boolean;
  /** What the Feed shows (FeedViewState.filters). Changes only on Apply, Clear filters, a saved-filter pick and the
   *  clear of a picked saved filter (each grows appliedSerial). */
  readonly applied: FeedFilters;
  /** Grows by one every time `applied` is set (the app calls ctl.setFilters each time, equal or not). */
  readonly appliedSerial: number;
  /** The window's draft (feed_sheets.dart:225 ValueNotifier<FeedFilters>); null while closed. */
  readonly draft: FeedFilters | null;
  /** The Feed's mode when the window opened (decides the start type and which chips typing removes). */
  readonly mode: FeedFilterMode;
  /** The type the panel shows (_FilterBodyState._kind). */
  readonly kind: PanelKind;
  /** The criterion whose editor is open, one at a time (_BrowseFilterPanelState._open). */
  readonly openId: string | null;
  /** Bumped when the shown criteria change from OUTSIDE the open editor (a chip's x, a saved-filter pick, a kind
   *  switch, a window opening): the editor is built again from the draft (filter_panel.dart:77-90, 200). */
  readonly generation: number;
  readonly picks: FeedPicks;
}

export type PanelAction =
  /** The window opens: the draft starts from the applied filters given (the controller's current ones), never from an
   *  earlier discarded draft (feed_sheets.dart:225-227); galleries mode starts on Galleries, else Scenes (:286-288). */
  | { readonly type: "open"; readonly applied: FeedFilters; readonly mode: FeedFilterMode }
  /** Back, Escape, the X or a click outside: the draft is dropped, nothing applies (feed_sheets.dart:272 dispose). */
  | { readonly type: "dismiss" }
  /** Apply: the WHOLE draft (both types, the typed search, both chips) becomes the applied filters (:259-266). */
  | { readonly type: "apply" }
  /** Clear filters: no picks; the applied filters become empty (both types, search, chips); the window closes
   *  (:246-253). */
  | { readonly type: "clearAll" }
  /** The Scenes / Galleries control (All mode only, :358-372); the panel is built again for that type (:376). */
  | { readonly type: "setKind"; readonly kind: PanelKind }
  /** A row's tap: opens its editor, or closes it when it is the open one (filter_panel.dart:94). */
  | { readonly type: "toggleRow"; readonly id: string }
  /** A chip's tap: opens that criterion's editor (:96-108); ignored for a chip with no editor (:261). */
  | { readonly type: "openFromChip"; readonly id: string }
  /** Escape or Back while an editor is open (web addition, FD-11b brief): closes the editor only. */
  | { readonly type: "closeEditor" }
  /** A valid edit inside the open editor: the criterion goes into the draft; the editor is NOT rebuilt (:110-113,
   *  204-205). */
  | { readonly type: "editorChange"; readonly criterion: Criterion }
  /** The editor cleared its criterion (onCleared, :206). */
  | { readonly type: "editorClear"; readonly id: string }
  /** A chip's x (:267): that criterion leaves the draft. */
  | { readonly type: "removeCriterion"; readonly id: string }
  /** The search chip's x (feed_sheets.dart:381-382): this type's chip leaves the draft. */
  | { readonly type: "removeSearchChip" }
  /** Typing in the window's search box (feed_sheets.dart:339-346, D255). */
  | { readonly type: "typeSearch"; readonly text: string }
  /** A saved filter picked in the saved-filters sheet (FeedSavedHost.apply, feed_saved_filters.dart:180-201). */
  | { readonly type: "pickSaved"; readonly saved: SavedFilter }
  /** The picked saved filter tapped again (FeedSavedHost.clearActive, :204-210). */
  | { readonly type: "clearPick" }
  /** A save of the current criteria succeeded (FeedSavedHost.saveCurrent, :228-243). */
  | { readonly type: "savedDone"; readonly id: string; readonly name: string }
  /** A saved filter was renamed anywhere (FeedSavedPicks.rename, :99-106; also a Replace that changed case, :245-249). */
  | { readonly type: "savedRenamed"; readonly id: string; readonly name: string }
  /** A saved filter was deleted anywhere (FeedSavedPicks.build listener, :73-76): its picks go; criteria stay. */
  | { readonly type: "savedDeleted"; readonly id: string }
  /** The active server changed (FeedSavedPicks.build watches it, :58): the picks start empty. */
  | { readonly type: "serverChanged" };

// =====================================================================================================================
// FeedFilters helpers (feed_items.dart; the Feed's own pipeline.ts has no withChip / withoutChips)
// =====================================================================================================================

/** FeedFilters._chip (feed_items.dart:176-179): trimmed, blank = null. */
function chipText(t: string | null | undefined): string | null {
  const v = (t ?? "").trim();
  return v.length === 0 ? null : v;
}
/** The criteria of one type. */
export function criteriaOfKind(f: FeedFilters, kind: PanelKind): ObjectFilter {
  return kind === "scene" ? f.scenes : f.galleries;
}
/** chipOf (feed_items.dart:210-211). */
export function chipOfKind(f: FeedFilters, kind: PanelKind): string | null {
  return kind === "scene" ? f.sceneChip : f.galleryChip;
}
function withCriteria(f: FeedFilters, kind: PanelKind, next: ObjectFilter): FeedFilters {
  return kind === "scene" ? { ...f, scenes: next } : { ...f, galleries: next };
}
/** withChip (feed_items.dart:239-246): null or blank removes it. */
function withChip(f: FeedFilters, kind: PanelKind, t: string | null): FeedFilters {
  return kind === "scene" ? { ...f, sceneChip: chipText(t) } : { ...f, galleryChip: chipText(t) };
}

/** _pickKey (feed_saved_filters.dart:115-116): jsonEncode([criteria.toSavedJson(), chip]); order matters, as there. */
export function pickKey(criteria: ObjectFilter, chip: string | null): string {
  return JSON.stringify([objectFilterToSaved(criteria), chip]);
}

// =====================================================================================================================
// Reducer
// =====================================================================================================================

/** The state of a Feed page that has not opened the window yet. */
export function initialPanelState(applied: FeedFilters = emptyFeedFilters(), mode: FeedFilterMode = "all"): PanelState {
  return {
    open: false, applied, appliedSerial: 0, draft: null, mode, kind: mode === "galleries" ? "gallery" : "scene",
    openId: null, generation: 0, picks: {},
  };
}

function setPick(picks: FeedPicks, kind: PanelKind, pick: FeedPick | null): FeedPicks {
  const next: Partial<Record<PanelKind, FeedPick>> = { ...picks };
  if (pick === null) delete next[kind];
  else next[kind] = pick;
  return next;
}

/** One step. Actions that need an open window are ignored while it is closed (a late event after Apply). */
export function panelReducer(s: PanelState, a: PanelAction): PanelState {
  switch (a.type) {
    case "open":
      return {
        ...s, open: true, applied: a.applied, draft: a.applied, mode: a.mode,
        kind: a.mode === "galleries" ? "gallery" : "scene", openId: null, generation: s.generation + 1,
      };
    case "serverChanged":
      return s.picks.scene === undefined && s.picks.gallery === undefined ? s : { ...s, picks: {} };
    case "savedRenamed": {
      let changed = false;
      const next: Partial<Record<PanelKind, FeedPick>> = {};
      for (const k of ["scene", "gallery"] as const) {
        const p = s.picks[k];
        if (p === undefined) continue;
        if (p.id === a.id) { next[k] = { id: p.id, name: a.name, key: p.key }; changed = true; }
        else next[k] = p;
      }
      return changed ? { ...s, picks: next } : s;
    }
    case "savedDeleted": {
      let changed = false;
      const next: Partial<Record<PanelKind, FeedPick>> = {};
      for (const k of ["scene", "gallery"] as const) {
        const p = s.picks[k];
        if (p === undefined) continue;
        if (p.id === a.id) changed = true;
        else next[k] = p;
      }
      return changed ? { ...s, picks: next } : s;
    }
    default:
      break;
  }
  const d = s.draft;
  if (!s.open || d === null) return s;
  switch (a.type) {
    case "dismiss":
      return { ...s, open: false, draft: null, openId: null };
    case "apply":
      return { ...s, open: false, applied: d, appliedSerial: s.appliedSerial + 1, draft: null, openId: null };
    case "clearAll":
      return {
        ...s, open: false, applied: emptyFeedFilters(), appliedSerial: s.appliedSerial + 1, draft: null, openId: null,
        picks: {},
      };
    case "setKind":
      if (s.mode !== "all" || a.kind === s.kind) return s;
      return { ...s, kind: a.kind, openId: null, generation: s.generation + 1 };
    case "toggleRow":
      return { ...s, openId: s.openId === a.id ? null : a.id };
    case "openFromChip": {
      const c = criterionOf(criteriaOfKind(d, s.kind), a.id);
      if (c === null || editableSpec(s.kind, c) === null) return s;
      return { ...s, openId: a.id };
    }
    case "closeEditor":
      return s.openId === null ? s : { ...s, openId: null };
    case "editorChange":
      return { ...s, draft: withCriteria(d, s.kind, withCriterion(criteriaOfKind(d, s.kind), a.criterion)) };
    case "editorClear":
      return { ...s, draft: withCriteria(d, s.kind, withoutCriterion(criteriaOfKind(d, s.kind), a.id)) };
    case "removeCriterion": {
      const cur = criteriaOfKind(d, s.kind);
      if (criterionOf(cur, a.id) === null) return s;
      return { ...s, draft: withCriteria(d, s.kind, withoutCriterion(cur, a.id)), generation: s.generation + 1 };
    }
    case "removeSearchChip":
      return { ...s, draft: withChip(d, s.kind, null) };
    case "typeSearch":
      return {
        ...s,
        draft: {
          ...d, search: a.text,
          sceneChip: s.mode !== "galleries" ? null : d.sceneChip,
          galleryChip: s.mode !== "scenes" ? null : d.galleryChip,
        },
      };
    case "pickSaved": {
      // A saved filter of the other type changes nothing (feedFiltersWithSaved: C-F49).
      if (a.saved.entity !== s.kind) return s;
      const next = a.saved.objectFilter ?? emptyObjectFilter(s.kind);
      const draft = withChip(withCriteria(d, s.kind, next), s.kind, a.saved.findFilter.q);
      const picks = a.saved.id === null ? s.picks
        : setPick(s.picks, s.kind, { id: a.saved.id, name: a.saved.name, key: pickKey(next, chipOfKind(draft, s.kind)) });
      return {
        ...s, draft, picks, applied: draft, appliedSerial: s.appliedSerial + 1, generation: s.generation + 1,
      };
    }
    case "clearPick": {
      const draft = withChip(withCriteria(d, s.kind, emptyObjectFilter(s.kind)), s.kind, null);
      return {
        ...s, draft, picks: setPick(s.picks, s.kind, null), applied: draft, appliedSerial: s.appliedSerial + 1,
        generation: s.generation + 1,
      };
    }
    case "savedDone":
      return {
        ...s,
        picks: setPick(s.picks, s.kind,
          { id: a.id, name: a.name, key: pickKey(criteriaOfKind(d, s.kind), chipOfKind(d, s.kind)) }),
      };
  }
}

// =====================================================================================================================
// Selectors: what the panel draws
// =====================================================================================================================

/** activeFeedPick (feed_saved_filters.dart:120-128): the pick of the shown type while the draft's criteria and chip of
 *  that type still equal it; null otherwise (an edit shows the plain "Saved" chip again; reverting the edit brings the
 *  name back). */
export function activePick(s: PanelState): FeedPick | null {
  const d = s.draft;
  if (d === null) return null;
  const p = s.picks[s.kind];
  return p !== undefined && p.key === pickKey(criteriaOfKind(d, s.kind), chipOfKind(d, s.kind)) ? p : null;
}

/** editableFor (criteria_catalog.dart:162-169): the spec of an applied criterion that can be opened in an editor:
 *  supported, known to the registry for this type, of an editable kind. NOT filtered by server support (D31 hides
 *  ROWS of the curated list only; filter_panel.dart:123-126 vs 137-141, 254). */
export function editableSpec(kind: PanelKind, c: Criterion): CriterionSpec | null {
  if (c.type === "unsupported") return null;
  const spec = criterionSpec(kind, c.id);
  if (spec === null || editorFor(spec) === null) return null;
  return spec;
}

/** D31 input: whether the connected server's filter input has this key. The app's acceptsCriterion answers true when
 *  it does not know (server_support.dart:33-34); so does `acceptAll`. */
export type AcceptsCriterion = (entity: PanelKind, id: string) => boolean;
export const acceptAll: AcceptsCriterion = () => true;

/** One chip of the strip after Saved and search (filter_panel.dart:164, 250-269), in the criteria's order. */
export interface PanelChipModel {
  readonly criterion: Criterion;
  /** The spec when the chip opens an editor (tappable); null: not tappable, its x still removes it (BF-007). */
  readonly editable: CriterionSpec | null;
  /** An unsupported criterion (warning look, "(not supported)" label; BF-008). */
  readonly unsupported: boolean;
}
export interface PanelModel {
  readonly kind: PanelKind;
  /** The shown type's draft criteria. */
  readonly criteria: ObjectFilter;
  /** Curated rows minus those the server lacks (D31), by group in group order, empty groups left out (:121-134). */
  readonly groups: ReadonlyArray<{ readonly group: CriterionGroup; readonly specs: ReadonlyArray<CriterionSpec> }>;
  /** Applied criteria outside the (server-filtered) curated list that still have an editor: the "Applied criteria"
   *  rows (:135-141, 241-244), in the criteria's order. */
  readonly extraSpecs: ReadonlyArray<CriterionSpec>;
  readonly chips: ReadonlyArray<PanelChipModel>;
  /** The Saved chip's name: the active pick's, or null for the plain "Saved" (feed_sheets.dart:309-316, 379). */
  readonly savedName: string | null;
  /** This type's search chip text, or null (:380). */
  readonly searchChip: string | null;
  /** Any criterion of the shown type cannot be read (:166-168, 223-235). */
  readonly unsupportedNote: boolean;
  readonly openId: string | null;
  readonly generation: number;
}

/** The panel's model for the shown type of the draft; null while the window is closed. */
export function panelModel(s: PanelState, accepts: AcceptsCriterion = acceptAll): PanelModel | null {
  const d = s.draft;
  if (d === null) return null;
  const kind = s.kind;
  const criteria = criteriaOfKind(d, kind);
  const groups: Array<{ group: CriterionGroup; specs: ReadonlyArray<CriterionSpec> }> = [];
  const curated = new Set<string>();
  for (const block of offeredCriteria(kind, "feed")) {
    const specs = block.specs.filter((sp) => accepts(kind, sp.id));
    for (const sp of specs) curated.add(sp.id);
    if (specs.length > 0) groups.push({ group: block.group, specs });
  }
  const extraSpecs: CriterionSpec[] = [];
  for (const c of criteria.criteria) {
    if (curated.has(c.id)) continue;
    const sp = editableSpec(kind, c);
    if (sp !== null) extraSpecs.push(sp);
  }
  const chips = criteria.criteria.map((c) => ({ criterion: c, editable: editableSpec(kind, c), unsupported: c.type === "unsupported" }));
  const pick = activePick(s);
  return {
    kind, criteria, groups, extraSpecs, chips,
    savedName: pick === null ? null : pick.name,
    searchChip: chipOfKind(d, kind),
    unsupportedNote: criteria.criteria.some((c) => c.type === "unsupported"),
    openId: s.openId, generation: s.generation,
  };
}

/** The draft criterion of the open editor's field (the editor's `existing`, filter_panel.dart:203), or null. */
export function openCriterion(s: PanelState): Criterion | null {
  if (s.draft === null || s.openId === null) return null;
  return criterionOf(criteriaOfKind(s.draft, s.kind), s.openId);
}
