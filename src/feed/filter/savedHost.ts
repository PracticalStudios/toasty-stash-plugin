/**
 * FD-11e savedHost.ts: the rules of the Feed's saved filters as pure functions (no React, no DOM, no server), the server
 * functions on Stash's OWN saved filters, and the page event that tells other screens about a write.
 *
 * Port of StashTV-Flutter lib (read-only):
 *   features/browse/ui/browse_sheets.dart      _SavedFiltersBody (list, name search over 10, rows), promptSaveCurrent (save,
 *                                              replace question, toasts), promptRenameSaved, _SaveNameDialog (_submit rules),
 *                                              confirmDeleteSaved
 *   features/browse/ui/saved_filters_host.dart SavedFiltersHost (what the sheet needs from a screen)
 *   features/feed/ui/feed_saved_filters.dart   FeedSavedHost (apply, clearActive, saveCurrent, _toWrite, renameSaved,
 *                                              deleteSaved), activeFeedPick (the highlight), _searchInEffect
 *   features/browse/state/browse_query.dart    toSavedFilter (what a NEW saved filter holds), SortCatalog.defaults
 * Decisions: D161 (the Feed's saved filters), D255 (a name search above 10 filters; the filter's search text is a chip of
 * its own type; saving stores the search in effect for the type).
 * Inventory rows BS-001..BS-051 (research/inv-feed-filter-sheets.md). Every rule is listed with its source line in
 * the FD-11e test writer note.
 *
 * Saved filters are Stash's own: they are written with SaveFilter (mode SCENES or GALLERIES, object_filter in the web UI's
 * saved shape: DATA-CONTRACT rule 9) and read with FindSavedFilters, so a filter saved here shows in Stash's own interface
 * and one saved there shows here.
 *
 * Imports: values only from leaf files of src/filters (seam rule S18); the data layer's types come in as types.
 */
import type { GqlClient, Result, ToastyError } from "../../core/api";
import type { SaveFilterInput } from "../../core/contract";
import type { FeedFilters } from "../api";
import type { FilterEntity, ObjectFilter, SavedFilter, SortSpec } from "../../filters/api";
import { parseSavedFilter } from "../../filters/decode";
import { savedFilterInput } from "../../filters/encode";
import { activePick, chipOfKind, criteriaOfKind } from "../../filters/ui/panelState";
import type { PanelAction, PanelKind, PanelState } from "../../filters/ui/panelState";
import type { Text, ToastHost } from "../../ui/props";
import { text } from "../../ui/text";

// ---------------------------------------------------------------------------------------------------------------------
// Constants and kinds
// ---------------------------------------------------------------------------------------------------------------------

/** D255 Q2 C (browse_sheets.dart :135 `searchAbove = 10`): the name search shows only when the list has MORE than this. */
export const SAVED_SEARCH_ABOVE = 10;

/** BrowseKind.entity of the two Feed types. */
export function savedEntityOf(kind: PanelKind): FilterEntity {
  return kind === "scene" ? "scene" : "gallery";
}
/** BrowseKind.mode.wire: the saved filters of a type are the server's SCENES or GALLERIES ones. */
export function savedModeOf(kind: PanelKind): "SCENES" | "GALLERIES" {
  return kind === "scene" ? "SCENES" : "GALLERIES";
}
/** BrowseStrings.kindPlural (browse_strings.dart :31): the kind in "Saves for {kind}.". */
export function savedKindText(kind: PanelKind): Text {
  return kind === "scene" ? text("browseKindScenes") : text("browseKindGalleries");
}

/** SortCatalog.defaults (sort.dart :322-331) for the two Feed types: a NEW saved filter stores this sort (BrowseQuery's
 *  sort when the query has none: browse_query.dart :127-139). Own copy: the Feed imports nothing from Home. */
export function savedDefaultSort(kind: PanelKind): SortSpec {
  return kind === "scene" ? { key: "date", direction: "desc", randomSeed: null } : { key: "path", direction: "asc", randomSeed: null };
}

// ---------------------------------------------------------------------------------------------------------------------
// The list: phase, search, rows
// ---------------------------------------------------------------------------------------------------------------------

/** What the sheet holds of one type's saved filters (browseSavedFiltersProvider(kind), cached per type). */
export interface FeedSavedListData {
  readonly filters: ReadonlyArray<SavedFilter>;
  /** A read is on the way. */
  readonly loading: boolean;
  /** The last read failed (the app's Err or AsyncError: the filters are then not held). */
  readonly failure: ToastyError | null;
  /** Reads that have ended (0: none yet, so the first frame is loading, not empty). */
  readonly reads: number;
}
export const EMPTY_SAVED_LIST: FeedSavedListData = { filters: [], loading: false, failure: null, reads: 0 };

/** The body's phase (browse_sheets.dart :170-296): loading (a spinner), error (block with Retry), empty (text under the Save
 *  row) or content. A failed read shows the error even when an older answer is held (the provider's value is the Err). */
export type FeedSavedPhase = "loading" | "error" | "empty" | "content";
export function savedPhase(list: FeedSavedListData): FeedSavedPhase {
  if (list.failure !== null) return "error";
  // A re-read after a write keeps the rows held (Riverpod keeps the last value while a provider reloads); a first read, and
  // a Retry (which drops what was held), have no rows and show the spinner.
  if (list.reads === 0) return "loading";
  return list.filters.length === 0 ? "empty" : "content";
}

/** BS-006 (browse_sheets.dart :134-135): the name search shows only above 10 filters (counted before the search). */
export function savedSearchShown(count: number): boolean {
  return count > SAVED_SEARCH_ABOVE;
}

/** BS-008 (:185, :208): the needle is the search text trimmed and lower-cased, and only while the search is shown. */
export function savedNeedle(searchText: string, count: number): string {
  return savedSearchShown(count) ? searchText.trim().toLowerCase() : "";
}

/** BS-005 and BS-008: the rows in the server's order (the sheet does not sort); with a needle only the filters whose name
 *  contains it, case-insensitive. An empty needle shows all. */
export function savedVisibleRows(filters: ReadonlyArray<SavedFilter>, needle: string): ReadonlyArray<SavedFilter> {
  if (needle === "") return filters;
  return filters.filter((f) => f.name.toLowerCase().includes(needle));
}

/** BS-009 / BS-039 (feed_saved_filters.dart :120-128 activeFeedPick, via panelState.activePick): the id of the highlighted
 *  row. It counts only while the shown type's draft criteria AND search chip still equal the pick's (any edit clears it). */
export function savedActiveId(state: PanelState): string | null {
  const p = activePick(state);
  return p === null ? null : p.id;
}
/** FeedSavedHost.activeName (:140-146): the name the Save dialog offers first: the active pick's, else empty. */
export function savedActiveName(state: PanelState): string {
  const p = activePick(state);
  return p === null ? "" : p.name;
}

// ---------------------------------------------------------------------------------------------------------------------
// Names: save, replace, rename
// ---------------------------------------------------------------------------------------------------------------------

/** _SaveNameDialogState._submit (browse_sheets.dart :522-532): the name is trimmed; blank is refused. */
export function savedTrimName(raw: string): string {
  return raw.trim();
}

/** promptSaveCurrent (:317-328): the filter a new name collides with: lower-case equality with another saved filter's name
 *  (the new name is already trimmed; the stored names are NOT trimmed); the LAST match wins. Null when none. */
export function savedNamedLike(filters: ReadonlyArray<SavedFilter>, name: string): SavedFilter | null {
  const key = name.toLowerCase();
  let hit: SavedFilter | null = null;
  for (const f of filters) if (f.name.toLowerCase() === key) hit = f;
  return hit;
}

/** The Save dialog's confirm (BS-025, BS-033): blank -> refused ("Enter a name."); a name another filter has -> the replace
 *  question first (nothing written yet); else write a new filter. `replaceId` is the id the write overwrites (null: new). */
export type SavedSaveCheck =
  | { readonly kind: "empty" }
  | { readonly kind: "replace"; readonly name: string; readonly target: SavedFilter }
  | { readonly kind: "write"; readonly name: string; readonly replaceId: string | null };
export function savedCheckSave(raw: string, filters: ReadonlyArray<SavedFilter>, replaceConfirmed: boolean): SavedSaveCheck {
  const name = savedTrimName(raw);
  if (name === "") return { kind: "empty" };
  const hit = savedNamedLike(filters, name);
  if (hit === null) return { kind: "write", name, replaceId: null };
  if (!replaceConfirmed) return { kind: "replace", name, target: hit };
  return { kind: "write", name, replaceId: hit.id };
}

/** promptRenameSaved (:394-418) with _submit (:522-532): blank -> "Enter a name."; the name (lower case) of ANOTHER saved
 *  filter -> "Name already used" (BS-026); the filter's own name, exactly -> nothing is written (BS-044); else write. The own
 *  name in another case is allowed (the app compares `name == f.name`). */
export type SavedRenameCheck =
  | { readonly kind: "empty" }
  | { readonly kind: "taken" }
  | { readonly kind: "unchanged" }
  | { readonly kind: "write"; readonly name: string };
export function savedCheckRename(raw: string, target: SavedFilter, filters: ReadonlyArray<SavedFilter>): SavedRenameCheck {
  const name = savedTrimName(raw);
  if (name === "") return { kind: "empty" };
  const key = name.toLowerCase();
  for (const o of filters) if (o.id !== target.id && o.name.toLowerCase() === key) return { kind: "taken" };
  if (name === target.name) return { kind: "unchanged" };
  return { kind: "write", name };
}

// ---------------------------------------------------------------------------------------------------------------------
// What a write holds
// ---------------------------------------------------------------------------------------------------------------------

/** FeedSavedHost._searchInEffect (:253-254, BS-035, D255): the search stored for a type: its chip, else the typed box
 *  (trimmed). Empty string when none. */
export function savedSearchInEffect(draft: FeedFilters, kind: PanelKind): string {
  const chip = chipOfKind(draft, kind);
  return chip !== null ? chip : draft.search.trim();
}

/** FeedSavedHost._toWrite (:256-300, BS-034, BS-035): the SaveFilter input for the draft's criteria of `kind`.
 *  - NEW (`old` null): the criteria, the search in effect (left out when empty) and the type's default sort; mode SCENES or
 *    GALLERIES (BrowseQuery.toSavedFilter: no per_page).
 *  - REPLACE (`old` given, the stored filter re-read by id): the stored filter's sort, per_page, page, ui_options, mode and
 *    any unknown field are kept; only the name, object_filter and the search text change (an empty search removes `q`).
 *    When the stored filter could not be re-read the app writes a new one over the id: `old` null with `id` given. */
export function savedWriteInput(a: {
  readonly kind: PanelKind;
  readonly name: string;
  readonly criteria: ObjectFilter;
  readonly search: string;
  readonly id: string | null;
  readonly old: SavedFilter | null;
}): SaveFilterInput {
  const entity = savedEntityOf(a.kind);
  const q = a.search === "" ? null : a.search;
  if (a.old === null) {
    return savedFilterInput({
      id: a.id, name: a.name, entity, filter: a.criteria,
      findFilter: { q, page: null, perPage: null, sort: savedDefaultSort(a.kind) }, base: null,
    });
  }
  return savedFilterInput({
    id: a.id, name: a.name, entity, filter: a.criteria,
    findFilter: { ...a.old.findFilter, q }, base: a.old,
  });
}

/** FeedSavedHost.renameSaved (:302-320, BS-044): the whole stored filter written back under the new name. Built from the
 *  server's own object (`raw`), so a criterion this plugin cannot read, a key of a newer Stash, the sort, the page size
 *  and the display options go back byte for byte (DATA-CONTRACT rule 9; FL-01 rule F2: only the name changes). Without
 *  `raw` (a filter built in memory) the model's own encoder is used. */
export function savedRenameInput(f: SavedFilter, name: string): SaveFilterInput {
  const raw = f.raw as unknown as Record<string, unknown> | null;
  if (raw === null) {
    if (f.entity === null || f.objectFilter === null) return { id: f.id, mode: f.modeWire as SaveFilterInput["mode"], name };
    return savedFilterInput({ id: f.id, name, entity: f.entity, filter: f.objectFilter, findFilter: f.findFilter, base: f });
  }
  const out: SaveFilterInput = { mode: (raw["mode"] ?? f.modeWire) as SaveFilterInput["mode"], name };
  if (f.id !== null) out.id = f.id;
  if ("find_filter" in raw) out.find_filter = stripTypename(raw["find_filter"]) as SaveFilterInput["find_filter"];
  if ("object_filter" in raw) out.object_filter = stripTypename(raw["object_filter"]) as SaveFilterInput["object_filter"];
  if ("ui_options" in raw) out.ui_options = stripTypename(raw["ui_options"]) as SaveFilterInput["ui_options"];
  return out;
}

/** The `__typename` keys GraphQL adds to a read object are not part of an input (the server rejects them); nothing else is
 *  touched, key order included. */
function stripTypename(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(stripTypename);
  if (v !== null && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v as Record<string, unknown>)) if (k !== "__typename") out[k] = stripTypename((v as Record<string, unknown>)[k]);
    return out;
  }
  return v;
}

// ---------------------------------------------------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------------------------------------------------

export type SavedAction = "save" | "rename" | "delete";

/** The toast of a failed write (browse_sheets.dart :358-366, :420-428, :661-668): "Couldn't save" when the server could not
 *  be reached (the app's OfflineFailure), else the action's own text. */
export function savedFailureText(action: SavedAction, error: ToastyError | null): Text {
  if (error !== null && error.kind === "offline") return text("browseWriteOffline");
  return action === "save" ? text("browseSavedSaveFailed") : action === "rename" ? text("browseSavedRenameFailed") : text("browseSavedDeleteFailed");
}
/** The toast of a write that worked: Saved “name”, Renamed to name, Deleted “name”. */
export function savedSuccessText(action: SavedAction, name: string): Text {
  return action === "save" ? text("browseSavedSaved", { name }) : action === "rename" ? text("browseSavedRenamed", { name }) : text("browseSavedDeleted", { name });
}

// ---------------------------------------------------------------------------------------------------------------------
// The dialog's room (BS-029): compact under 340 dp times the text scale (clamped 1 to 2)
// ---------------------------------------------------------------------------------------------------------------------

/** _SaveNameDialogState.build (:545-546): `room < 340 * clamp(textScale, 1, 2)`; room is the window's height. */
export function savedDialogCompact(room: number, textScale: number): boolean {
  const s = Math.min(2, Math.max(1, textScale));
  return room < 340 * s;
}

// ---------------------------------------------------------------------------------------------------------------------
// Server functions (Stash's own saved filters)
// ---------------------------------------------------------------------------------------------------------------------

/** The four calls the sheet makes. The components take these as parameters; `feedSavedServer(gql)` wires the real ones. */
export interface FeedSavedServer {
  /** FindSavedFilters(mode): the saved filters of one type, in the server's order. */
  readonly list: (kind: PanelKind) => Promise<Result<ReadonlyArray<SavedFilter>>>;
  /** FindSavedFilter(id): one filter; ok(null) when it no longer exists (BrowseSource.savedFilter). */
  readonly get: (id: string) => Promise<Result<SavedFilter | null>>;
  /** SaveFilter(input): creates (no id) or overwrites (id). One request, never retried. */
  readonly save: (input: SaveFilterInput) => Promise<Result<SavedFilter>>;
  /** DestroySavedFilter(id). */
  readonly remove: (id: string) => Promise<Result<boolean>>;
}

/** The real functions over the data layer's GraphQL client (DATA-CONTRACT: FindSavedFilters, FindSavedFilter, SaveFilter,
 *  DestroySavedFilter; the client adapts the keys a server lacks and never retries a write). */
export function feedSavedServer(gql: Pick<GqlClient, "request">): FeedSavedServer {
  return {
    async list(kind) {
      const r = await gql.request("FindSavedFilters", { mode: savedModeOf(kind) });
      return r.ok ? { ok: true, value: r.value.findSavedFilters.map((f) => parseSavedFilter(f)) } : r;
    },
    async get(id) {
      const r = await gql.request("FindSavedFilter", { id });
      return r.ok ? { ok: true, value: r.value.findSavedFilter === null ? null : parseSavedFilter(r.value.findSavedFilter) } : r;
    },
    async save(input) {
      const r = await gql.request("SaveFilter", { input });
      return r.ok ? { ok: true, value: parseSavedFilter(r.value.saveFilter) } : r;
    },
    async remove(id) {
      const r = await gql.request("DestroySavedFilter", { input: { id } });
      return r.ok ? { ok: true, value: r.value.destroySavedFilter } : r;
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// The page event: Home's saved rows and Reels' list learn of a write (a shared bus is the assembly's)
// ---------------------------------------------------------------------------------------------------------------------

/** The window event Reels already fires after a write (src/reels/index.tsx, detail = a ReelsSavedChange). */
export const SAVED_FILTERS_EVENT = "toasty:saved-filters-changed";

/** The detail of the event: the same three shapes Reels sends. `source` is "feed" on the ones this piece fires, so the Feed
 *  does not react to its own. `renamed` also covers a Replace over an existing name. */
export type SavedChange =
  | { readonly kind: "renamed"; readonly id: string; readonly name: string; readonly source?: string }
  | { readonly kind: "saved"; readonly id: string | null; readonly name: string; readonly source?: string }
  | { readonly kind: "deleted"; readonly id: string; readonly source?: string };

export function fireSavedChanged(change: SavedChange): void {
  try { window.dispatchEvent(new CustomEvent(SAVED_FILTERS_EVENT, { detail: { ...change, source: "feed" } })); } catch { /* no events */ }
}

/** Parses an event's detail defensively (a page event carries anything); null when it is not one of the three shapes. */
export function savedChangeOf(detail: unknown): SavedChange | null {
  if (detail === null || typeof detail !== "object") return null;
  const d = detail as Record<string, unknown>;
  const source = typeof d["source"] === "string" ? d["source"] : undefined;
  if (d["kind"] === "renamed" && typeof d["id"] === "string" && typeof d["name"] === "string") return { kind: "renamed", id: d["id"], name: d["name"], source };
  if (d["kind"] === "saved" && (typeof d["id"] === "string" || d["id"] === null) && typeof d["name"] === "string") return { kind: "saved", id: d["id"] as string | null, name: d["name"], source };
  if (d["kind"] === "deleted" && typeof d["id"] === "string") return { kind: "deleted", id: d["id"], source };
  return null;
}

/** FeedSavedPicks.build's listener (:64-80): a change made elsewhere (Reels, Home, Browse) keeps the picks current: a rename
 *  renames the picks with that id, a delete drops them (criteria stay on screen). A "saved" change touches no pick. */
export function panelActionForChange(c: SavedChange): PanelAction | null {
  if (c.kind === "renamed") return { type: "savedRenamed", id: c.id, name: c.name };
  if (c.kind === "deleted") return { type: "savedDeleted", id: c.id };
  return null;
}

/** Re-exported for the connected piece's callers. */
export type { PanelKind, PanelState, PanelAction, ToastHost };
export { criteriaOfKind };
