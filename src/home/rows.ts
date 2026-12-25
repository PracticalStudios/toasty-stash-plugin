/**
 * HM-01 rows.ts: Home's rows from Stash's own front-page setting (`configuration.ui.frontPageContent`), the chips, and
 * the customize editor's pure operations. A port of StashTV-Flutter lib/features/home/domain/home_rows.dart,
 * lib/features/browse/domain/front_page.dart (FrontPageParser), the BrowseKind table of
 * lib/features/browse/model/browse_kind.dart and the editor titles' data of lib/features/home/ui/home_strings.dart.
 * Interface: src/home/api.ts (rules H1, H2); this file imports only types from it (seam S1).
 *
 * The filter model is FL-01's (src/filters/api.ts). Every FL-01 function this file needs goes through one
 * `HomeFilterKit` (below); the default kit calls src/filters/api.ts, a test passes its own. Functions that need it take
 * the kit as a trailing optional argument, so their interface signatures stay callable as declared.
 *
 * Pure: no clock, no storage, no network; inputs are never changed (rows are deep-copied as the app does).
 */

import type { JsonMap } from "../core/contract";
import { HOME_PAGE_SIZE } from "./constants";
import type { FilterEntity, ObjectFilter, SavedFilter, SortSpec, SortDirection } from "../filters/api";
import * as filters from "../filters/api";
import { filterModeOf } from "../filters/criteria";
import type {
  BrowseKind, EditorRowView, FrontPageRow, HomeChip, HomeRowMessage, HomeRowQuery, HomeRowSpec, PremadeRow,
} from "./api";

// =====================================================================================================================
// The FL-01 functions Home uses (one seam, so Home can be tested before and apart from FL-01)
// =====================================================================================================================

export interface HomeFilterKit {
  /** FilterMode wire value -> entity; null for an unknown mode. */
  filterEntityOfMode(mode: string): FilterEntity | null;
  /** SortSpec.parse (`random_123` -> key random, seed 123; missing direction ASC). */
  parseSortSpec(sort: string, direction: "ASC" | "DESC" | null): SortSpec;
  /** SortSpec.reshuffled: a random sort gets a new seed from nextSeed(limit); others unchanged. */
  reshuffled(s: SortSpec, nextSeed: (limit: number) => number): SortSpec;
  /** The `sort` string sent (`random_<seed>` for a seeded random sort). */
  sortKeyWire(s: SortSpec): string;
  sortDirectionWire(d: SortDirection): "ASC" | "DESC";
  /** The saved (web UI) shape of a filter (row identity). */
  objectFilterToSaved(f: ObjectFilter): Record<string, unknown>;
  /** The find-query input of a filter (`input` of objectFilterToGraphQL). */
  objectFilterToGraphQL(f: ObjectFilter): Record<string, unknown>;
  /** One saved filter from FindSavedFilters. */
  parseSavedFilter(fields: Parameters<typeof filters.parseSavedFilter>[0]): SavedFilter;
}

/** The kit over src/filters/api.ts (FL-01). Until FL-01 is built each call throws `not built: FL-01`. */
export const DEFAULT_HOME_FILTER_KIT: HomeFilterKit = {
  filterEntityOfMode: (mode) => filters.filterEntityOfMode(mode),
  parseSortSpec: (sort, direction) => filters.parseSortSpec(sort, direction),
  reshuffled: (s, nextSeed) => filters.reshuffled(s, nextSeed),
  sortKeyWire: (s) => filters.sortKeyWire(s),
  sortDirectionWire: (d) => filters.sortDirectionWire(d),
  objectFilterToSaved: (f) => filters.objectFilterToSaved(f),
  objectFilterToGraphQL: (f) => filters.objectFilterToGraphQL(f).input as Record<string, unknown>,
  parseSavedFilter: (fields) => filters.parseSavedFilter(fields),
};

// =====================================================================================================================
// Small JSON helpers (json_utils.dart)
// =====================================================================================================================

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** deepCopyJson: maps and lists copied, keys as text. */
function deepCopyJson(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(deepCopyJson);
  if (isPlainObject(v)) {
    const out: Record<string, unknown> = {};
    // defineProperty, not assignment: assigning the key "__proto__" would set the copy's prototype and lose the key
    for (const k of Object.keys(v)) {
      Object.defineProperty(out, k, { value: deepCopyJson(v[k]), enumerable: true, writable: true, configurable: true });
    }
    return out;
  }
  return v;
}
function deepCopyMap(v: Record<string, unknown>): JsonMap {
  return deepCopyJson(v) as JsonMap;
}

/** getCaseInsensitive: an exact key wins over a case-folded one. */
export function getCaseInsensitive(map: Record<string, unknown> | null | undefined, key: string): unknown {
  if (map == null) return null;
  if (Object.prototype.hasOwnProperty.call(map, key)) return map[key];
  const lower = key.toLowerCase();
  for (const k of Object.keys(map)) {
    if (k.toLowerCase() === lower) return map[k];
  }
  return null;
}

/** Dart's `x?.toString()` for JSON scalars (null stays null). */
function dartString(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return JSON.stringify(v);
}

// =====================================================================================================================
// BrowseKind table (browse_kind.dart) and the front-page constants (home_rows.dart)
// =====================================================================================================================

/** Cards read per row page (home_rows.dart homeRowWindow = 20; the leaf ./constants HOME_PAGE_SIZE, one copy). */
export const HOME_ROW_WINDOW = HOME_PAGE_SIZE;
/** Key of the rows inside configuration.ui. */
export const FRONT_PAGE_CONTENT_KEY = "frontPageContent";
/** SortSpec.randomSeedLimit (sort.dart:94): exclusive upper bound for seeds. */
export const RANDOM_SEED_LIMIT = 100000000;

/** BrowseKind.fromEntity (marker = sceneMarker). `movie` (old saved filters) resolves to groups, as the app's
 *  BrowseKind.fromModeWire("MOVIES") does. */
export function kindOfEntity(entity: FilterEntity | null | undefined): BrowseKind | null {
  switch (entity) {
    case "scene": case "gallery": case "image": case "performer": case "studio": case "tag": case "group":
    case "marker":
      return entity;
    case "movie":
      return "group";
    default:
      return null;
  }
}

/** SortCatalog.defaults (sort.dart:322-331): a kind's sort when a row or saved filter names none. */
export const DEFAULT_SORT_OF_KIND: Readonly<Record<BrowseKind, SortSpec>> = {
  scene: { key: "date", direction: "desc", randomSeed: null },
  image: { key: "path", direction: "asc", randomSeed: null },
  gallery: { key: "path", direction: "asc", randomSeed: null },
  performer: { key: "name", direction: "asc", randomSeed: null },
  studio: { key: "name", direction: "asc", randomSeed: null },
  tag: { key: "name", direction: "asc", randomSeed: null },
  group: { key: "name", direction: "asc", randomSeed: null },
  marker: { key: "title", direction: "asc", randomSeed: null },
};

/** SortSpec.isRandom. */
export function isRandomSort(s: SortSpec): boolean {
  return s.key === "random";
}
/** SortSpec.withResolvedRandom: a random sort gets a fresh seed from nextSeed(RANDOM_SEED_LIMIT) for this load; a seed that came
 *  inside a saved filter is not replayed. */
function withResolvedRandom(s: SortSpec, nextSeed: (limit: number) => number, kit: HomeFilterKit): SortSpec {
  return isRandomSort(s) ? kit.reshuffled(s, nextSeed) : s;
}

// =====================================================================================================================
// Parsing (front_page.dart FrontPageParser)
// =====================================================================================================================

/** FrontPageParser.parse: each entry by its `__typename` (any case): CustomFilter, SavedFilter, else unsupported.
 *  `raw` is a deep copy of the stored row (H1: unknown rows are kept and written back unchanged). */
export function parseFrontPageContent(content: ReadonlyArray<unknown>,
  kit: HomeFilterKit = DEFAULT_HOME_FILTER_KIT): ReadonlyArray<FrontPageRow> {
  return content.map((entry) => parseOne(entry, kit));
}

function parseOne(entry: unknown, kit: HomeFilterKit): FrontPageRow {
  if (!isPlainObject(entry)) return { type: "unsupported", raw: {}, reason: "Row is not an object" };
  const raw = deepCopyMap(entry);
  const type = dartString(raw["__typename"])?.toLowerCase() ?? null;
  switch (type) {
    case "customfilter":
      return parseCustom(raw, kit);
    case "savedfilter": {
      const id = getCaseInsensitive(raw, "savedFilterId");
      if (id === null || id === undefined) return { type: "invalid", raw, reason: "No savedFilterId" };
      return { type: "saved", raw, savedFilterId: dartString(id) as string };
    }
    default:
      return { type: "unsupported", raw, reason: "Unknown row type " + String(type) };
  }
}

function parseCustom(raw: JsonMap, kit: HomeFilterKit): FrontPageRow {
  const msg = raw["message"];
  if (!isPlainObject(msg)) return { type: "invalid", raw, reason: "No message" };
  const values = msg["values"];
  const objects = isPlainObject(values) ? values["objects"] : null;
  if (typeof objects !== "string") return { type: "invalid", raw, reason: "No message.values.objects" };
  const messageId = dartString(msg["id"]) ?? "";
  const mode = dartString(raw["mode"]);
  const entity = mode === null ? null : kit.filterEntityOfMode(mode);
  const kind = kindOfEntity(entity);
  if (entity === null || kind === null) {
    return { type: "unsupported", raw, reason: "Unknown mode " + String(raw["mode"] ?? null) };
  }
  // sortBy, else a default per message id; with no sort at all the kind's default applies (front_page.dart:111-123).
  // Dart casts sortBy `as String?` (a non-text value would throw there); here a non-text sortBy counts as absent.
  const storedSort = getCaseInsensitive(raw, "sortBy");
  const sortBy = typeof storedSort === "string" ? storedSort
    : messageId === "recently_added_objects" ? "created_at"
    : messageId === "recently_released_objects" ? "date"
    : null;
  const dirRaw = raw["direction"];
  const direction = dirRaw === "ASC" || dirRaw === "DESC" ? dirRaw : null;
  const sort = sortBy === null ? DEFAULT_SORT_OF_KIND[kind] : kit.parseSortSpec(sortBy, direction);
  return { type: "custom", raw, messageId, objectsLabel: objects, entity, sort };
}

/** The stored rows of the ui map (copies); the web UI's default rows when the key is absent or not a list (shown,
 *  never written until the editor saves). An entry that is not an object becomes `{}` (home_rows.dart:65-72). */
export function frontPageContentOf(ui: JsonMap): ReadonlyArray<JsonMap> {
  const content = getCaseInsensitive(ui, FRONT_PAGE_CONTENT_KEY);
  if (!Array.isArray(content)) return defaultFrontPageContent();
  return content.map((e) => (isPlainObject(e) ? deepCopyMap(e) : {}));
}

/** A copy of the whole ui map with frontPageContent replaced; every other letter case of the key is dropped (H1). */
export function uiWithFrontPageContent(ui: JsonMap, content: ReadonlyArray<JsonMap>): JsonMap {
  const out = deepCopyMap(ui);
  const lower = FRONT_PAGE_CONTENT_KEY.toLowerCase();
  for (const k of Object.keys(out)) {
    if (k.toLowerCase() === lower) delete out[k];
  }
  out[FRONT_PAGE_CONTENT_KEY] = content.map((r) => deepCopyMap(r));
  return out;
}

// =====================================================================================================================
// Resolving rows (home_rows.dart resolveHomeRows)
// =====================================================================================================================

/** homeRowMessageOf. */
export function homeRowMessageOf(messageId: string): HomeRowMessage {
  return messageId === "recently_added_objects" ? "recentlyAdded"
    : messageId === "recently_released_objects" ? "recentlyReleased"
    : "other";
}

/** A custom row's own title (`title`, not blank), else `message.values.objects` (home_rows.dart:156-163). */
function customTitle(raw: JsonMap): string | null {
  const title = raw["title"];
  if (typeof title === "string" && title.trim() !== "") return title;
  const msg = raw["message"];
  const values = isPlainObject(msg) ? msg["values"] : null;
  const objects = isPlainObject(values) ? values["objects"] : null;
  return typeof objects === "string" ? objects : null;
}

/** One resolved row plus what the controller needs to keep a row whose query did not change (home_controller.dart
 *  _stableKey: the identity without the random seed). */
export interface ResolvedHomeRow {
  readonly spec: HomeRowSpec;
  /** `index|kind|sort key (random without seed)|direction|q|filter saved JSON|saved filter id`. */
  readonly stableKey: string;
  /** The row's identity without its position (`kind|sort|direction|q|filter|saved filter id`): the key of the sort memory, so a row keeps its
   *  pick when other rows are removed, added or moved; `stableKey` is `index|memoryKey`. */
  readonly memoryKey: string;
  /** The saved filter the row lists, or null for a custom row. */
  readonly savedFilterId: string | null;
}

/** BrowseQuery.toJson's identity: kind + q + saved filter + sort + direction + saved filter id and name. */
function queryJson(query: HomeRowQuery, sfId: string | null, sfName: string | null, kit: HomeFilterKit): {
  key: string; stableKey: (index: number) => string; memoryKey: string;
} {
  const sort = query.find.sort ?? DEFAULT_SORT_OF_KIND[query.kind];
  const filterJson = JSON.stringify(query.filter === null ? {} : kit.objectFilterToSaved(query.filter));
  const q = query.find.q ?? "";
  const sortWire = kit.sortKeyWire(sort);
  const dirWire = kit.sortDirectionWire(sort.direction);
  const key = query.kind + "|" + JSON.stringify({
    kind: query.kind, q, filter: JSON.parse(filterJson) as unknown, sort: sortWire, dir: dirWire, sfId, sfName,
  });
  const seedless = isRandomSort(sort) ? "random" : sortWire;
  const memoryKey = [query.kind, seedless, dirWire, q, filterJson, String(sfId)].join("|");
  return {
    key,
    stableKey: (index) => index + "|" + memoryKey,
    memoryKey,
  };
}

/** resolveHomeRows with the identity the controller keeps rows by. Unknown row types, rows naming a missing saved
 *  filter and saved filters of an unknown kind are left out (H2; H-131). A random sort gets its seed here, once. */
export function resolveHomeRowsDetailed(content: ReadonlyArray<JsonMap>, savedFilters: ReadonlyArray<SavedFilter>,
  nextSeed: (limit: number) => number, kit: HomeFilterKit = DEFAULT_HOME_FILTER_KIT): ReadonlyArray<ResolvedHomeRow> {
  const byId = new Map<string, SavedFilter>();
  for (const f of savedFilters) if (f.id !== null) byId.set(f.id, f);
  const rows = parseFrontPageContent(content, kit);
  const out: ResolvedHomeRow[] = [];
  rows.forEach((row, i) => {
    switch (row.type) {
      case "custom": {
        const kind = kindOfEntity(row.entity);
        if (kind === null) return;
        const query: HomeRowQuery = {
          kind, filter: null,
          find: { q: null, page: null, perPage: null, sort: withResolvedRandom(row.sort, nextSeed, kit) },
        };
        const id = queryJson(query, null, null, kit);
        out.push({
          spec: { index: i, query, message: homeRowMessageOf(row.messageId), name: customTitle(row.raw), key: id.key },
          stableKey: id.stableKey(i), memoryKey: id.memoryKey, savedFilterId: null,
        });
        return;
      }
      case "saved": {
        const f = byId.get(row.savedFilterId);
        const kind = f === undefined ? null : kindOfEntity(f.entity ?? kit.filterEntityOfMode(f.modeWire));
        if (f === undefined || kind === null) return;
        // BrowseQuery.fromSaved: the filter's text, criteria and sort; an unknown or missing sort is the kind's default.
        const sort = f.findFilter.sort ?? DEFAULT_SORT_OF_KIND[kind];
        const query: HomeRowQuery = {
          kind, filter: f.objectFilter,
          find: { q: f.findFilter.q, page: null, perPage: f.findFilter.perPage, sort: withResolvedRandom(sort, nextSeed, kit) },
        };
        const id = queryJson(query, f.id, f.name, kit);
        out.push({ spec: { index: i, query, message: "other", name: f.name, key: id.key }, stableKey: id.stableKey(i),
          memoryKey: id.memoryKey, savedFilterId: f.id });
        return;
      }
      default:
        return;
    }
  });
  // Rows with the same base memory key (identical kind, sort, text, filter) get their own entry: the first keeps the plain key (stored picks
  // stay valid), the next ones add "#<occurrence>". stableKey keeps the plain key (it is also the old `index|key` of the migration).
  const seen = new Map<string, number>();
  return out.map((r) => {
    const n = (seen.get(r.memoryKey) ?? 0) + 1;
    seen.set(r.memoryKey, n);
    return n === 1 ? r : { ...r, memoryKey: r.memoryKey + "#" + String(n) };
  });
}

/** resolveHomeRows (interface signature, plus the optional kit). */
export function resolveHomeRows(content: ReadonlyArray<JsonMap>, savedFilters: ReadonlyArray<SavedFilter>,
  nextSeed: (limit: number) => number, kit: HomeFilterKit = DEFAULT_HOME_FILTER_KIT): ReadonlyArray<HomeRowSpec> {
  return resolveHomeRowsDetailed(content, savedFilters, nextSeed, kit).map((r) => r.spec);
}

// =====================================================================================================================
// Chips (H2; home_controller.dart homeForYouChip, homeRowChipId; home_root_screen.dart:256-264)
// =====================================================================================================================

export const HOME_FOR_YOU_CHIP = "foryou";
export const HOME_CUSTOMIZE_CHIP = "customize";
/** homeRowChipId: `row-<stored index>`. */
export function homeRowChipId(row: HomeRowSpec): string {
  return "row-" + String(row.index);
}

/** For you first; then one chip per resolved row in stored order, only once the rows are read (the app lists no row
 *  chip before that, home_root_screen.dart:256); then Customize, also only once the rows are read (interface H2). */
export function homeChipsOf(rows: ReadonlyArray<HomeRowSpec>, rowsReady: boolean): ReadonlyArray<HomeChip> {
  const chips: HomeChip[] = [{ kind: "foryou", id: "foryou" }];
  if (!rowsReady) return chips;
  for (const row of rows) chips.push({ kind: "row", id: homeRowChipId(row), row });
  chips.push({ kind: "customize", id: "customize" });
  return chips;
}

// =====================================================================================================================
// The customize editor's operations (home_rows.dart; HM-06 calls them). All return new arrays.
// =====================================================================================================================

/** The web UI's premade rows in its order (generatePremadeFrontPageContent; home_rows.dart:207-218). */
export const PREMADE_ROWS: ReadonlyArray<PremadeRow> = Object.freeze([
  { kind: "scene", message: "recentlyReleased" },
  { kind: "scene", message: "recentlyAdded" },
  { kind: "gallery", message: "recentlyReleased" },
  { kind: "gallery", message: "recentlyAdded" },
  { kind: "image", message: "recentlyAdded" },
  { kind: "group", message: "recentlyReleased" },
  { kind: "group", message: "recentlyAdded" },
  { kind: "studio", message: "recentlyAdded" },
  { kind: "performer", message: "recentlyAdded" },
  { kind: "marker", message: "recentlyAdded" },
] as PremadeRow[]);

/** The web UI's "objects" word per kind: stored data Stash's own front page shows, never shown by the plugin. */
const OBJECTS_WORD: Readonly<Record<BrowseKind, string>> = {
  scene: "Scenes", gallery: "Galleries", image: "Images", performer: "Performers", studio: "Studios", tag: "Tags",
  group: "Groups", marker: "Markers",
};

/** A built-in row (config.ts recentlyAdded / recentlyReleased; home_rows.dart:188-200). */
export function premadeRowJson(row: PremadeRow): JsonMap {
  const added = row.message === "recentlyAdded";
  return {
    __typename: "CustomFilter",
    message: {
      id: added ? "recently_added_objects" : "recently_released_objects",
      values: { objects: OBJECTS_WORD[row.kind] },
    },
    mode: filterModeOf(row.kind),
    sortBy: added ? "created_at" : "date",
    direction: "DESC",
  };
}

/** The web UI's rows for a server that has none (generateDefaultFrontPageContent; home_rows.dart:222-228). */
export function defaultFrontPageContent(): ReadonlyArray<JsonMap> {
  return [
    premadeRowJson({ kind: "scene", message: "recentlyReleased" }),
    premadeRowJson({ kind: "studio", message: "recentlyAdded" }),
    premadeRowJson({ kind: "group", message: "recentlyReleased" }),
    premadeRowJson({ kind: "performer", message: "recentlyAdded" }),
    premadeRowJson({ kind: "gallery", message: "recentlyReleased" }),
  ];
}

/** `{__typename: "SavedFilter", savedFilterId}`; the id as a number when it is one (Dart int.tryParse). */
export function savedFilterRowJson(savedFilterId: string): JsonMap {
  const asInt = /^[+-]?\d+$/.test(savedFilterId) ? Number(savedFilterId) : NaN;
  return {
    __typename: "SavedFilter",
    savedFilterId: Number.isSafeInteger(asInt) ? asInt : savedFilterId,
  };
}

/** Saved-filter id of a stored row, or null for other row types. */
export function savedFilterIdOfRow(row: JsonMap): string | null {
  if (dartString(row["__typename"])?.toLowerCase() !== "savedfilter") return null;
  return dartString(getCaseInsensitive(row, "savedFilterId"));
}

/** The rows the editor opens with: rows naming a saved filter that no longer exists are left out (H2; H-139). */
export function editableContent(content: ReadonlyArray<JsonMap>, savedFilters: ReadonlyArray<SavedFilter>):
  ReadonlyArray<JsonMap> {
  const ids = new Set<string>();
  for (const f of savedFilters) if (f.id !== null) ids.add(f.id);
  return content.filter((r) => {
    const id = savedFilterIdOfRow(r);
    return id === null || ids.has(id);
  });
}

/** The rows to write when the saved filters were NOT read (editableContent then left every saved-filter row out of the editor): the
 *  edited rows plus each saved-filter row of `stored` that the edit does not hold, exactly as stored, put back right after the
 *  nearest stored row before it that the edit still has (at the top when none). Nothing of the user's front page is lost by a Save
 *  made without the saved-filter list. */
export function withKeptSavedFilterRows(stored: ReadonlyArray<JsonMap>, edited: ReadonlyArray<JsonMap>): ReadonlyArray<JsonMap> {
  const have = new Set<string>();
  for (const r of edited) { const id = savedFilterIdOfRow(r); if (id !== null) have.add(id); }
  // Which edited row each stored row became (stored index -> edited index), by identity that survives edits: the same object (the
  // editor moves and removes rows without copying them), a saved filter by its id, then the n-th identical row with the n-th
  // identical row (the memoryKey "#n" scheme: equal rows pair in order), and last a row the editor changed in place: the edited
  // row in the same gap between matched rows, when the gap holds as many changed as edited rows.
  const json = (r: JsonMap): string => JSON.stringify(r);
  const at = new Map<number, number>();
  const taken = new Set<number>();
  const claim = (i: number, k: number): void => { at.set(i, k); taken.add(k); };
  stored.forEach((r, i) => {
    const k = edited.indexOf(r);
    if (k >= 0 && !taken.has(k)) claim(i, k);
  });
  stored.forEach((r, i) => {
    if (at.has(i)) return;
    const id = savedFilterIdOfRow(r);
    if (id === null) return;
    const k = edited.findIndex((o, n) => !taken.has(n) && savedFilterIdOfRow(o) === id);
    if (k >= 0) claim(i, k);
  });
  stored.forEach((r, i) => {
    if (at.has(i)) return;
    const s = json(r);
    const k = edited.findIndex((o, n) => !taken.has(n) && json(o) === s);
    if (k >= 0) claim(i, k);
  });
  const isKept = (r: JsonMap): boolean => { const id = savedFilterIdOfRow(r); return id !== null && !have.has(id); };
  const storedPlain = stored.map((_, i) => i).filter((i) => savedFilterIdOfRow(stored[i] as JsonMap) === null);
  const editedPlain = edited.map((_, n) => n).filter((n) => savedFilterIdOfRow(edited[n] as JsonMap) === null);
  // A changed row is paired only inside a gap between two matched plain rows (increasing on both sides) that holds the same
  // number of unmatched stored and unmatched edited plain rows: a deleted row is then never paired with an edited one.
  const bounds: Array<[number, number]> = [[-1, -1]];
  for (const i of storedPlain) {
    const k = at.get(i);
    if (k !== undefined && editedPlain.includes(k) && k > (bounds[bounds.length - 1] as [number, number])[1]) bounds.push([i, k]);
  }
  bounds.push([stored.length, edited.length]);
  for (let g = 0; g + 1 < bounds.length; g++) {
    const [si, ek] = bounds[g] as [number, number];
    const [sj, el] = bounds[g + 1] as [number, number];
    const sg = storedPlain.filter((i) => i > si && i < sj && !at.has(i));
    const eg = editedPlain.filter((n) => n > ek && n < el && !taken.has(n));
    if (sg.length === eg.length) sg.forEach((i, r) => claim(i, eg[r] as number));
  }
  // Each kept row goes right after the nearest earlier stored row that still has a place in the edit (the top when none).
  const after = new Map<number, JsonMap[]>();
  stored.forEach((r, i) => {
    if (!isKept(r)) return;
    let anchor = -1;
    for (let j = i - 1; j >= 0 && anchor < 0; j--) { const k = at.get(j); if (k !== undefined) anchor = k; }
    const list = after.get(anchor) ?? [];
    list.push(r);
    after.set(anchor, list);
  });
  const out: JsonMap[] = [...(after.get(-1) ?? [])];
  edited.forEach((o, n) => { out.push(o, ...(after.get(n) ?? [])); });
  return out;
}

/** The row at `from` moved so it ends at `to` (clamped); an out-of-range `from` returns a plain copy. */
export function moveRow(content: ReadonlyArray<JsonMap>, from: number, to: number): ReadonlyArray<JsonMap> {
  const out = content.slice();
  if (from < 0 || from >= out.length) return out;
  const [row] = out.splice(from, 1);
  out.splice(Math.min(Math.max(to, 0), out.length), 0, row);
  return out;
}

/** The row at `index` removed (front_page_editor.dart's ×); an out-of-range index returns a plain copy. */
export function removeRow(content: ReadonlyArray<JsonMap>, index: number): ReadonlyArray<JsonMap> {
  const out = content.slice();
  if (index < 0 || index >= out.length) return out;
  out.splice(index, 1);
  return out;
}

/** `row` added at the end (the add-a-row sheet). */
export function appendRow(content: ReadonlyArray<JsonMap>, row: JsonMap): ReadonlyArray<JsonMap> {
  return [...content, row];
}

/** jsonEncode equality: order and content (Save is disabled while unchanged; H-142). */
export function sameContent(a: ReadonlyArray<JsonMap>, b: ReadonlyArray<JsonMap>): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** One editor row per stored row (home_strings.dart contentTitle): a built-in row ("Recently added <kind>"), a custom
 *  row with its own title (`title` when it is text, else message.values.objects), a saved filter ("<Kind>: <name>",
 *  kind null when its mode is unknown), or unsupported (unknown type or mode, or a saved filter that is gone). */
export function editorRowsOf(content: ReadonlyArray<JsonMap>, savedFilters: ReadonlyArray<SavedFilter>,
  kit: HomeFilterKit = DEFAULT_HOME_FILTER_KIT): ReadonlyArray<EditorRowView> {
  return content.map((raw, index): EditorRowView => {
    const row = parseOne(raw, kit);
    const unsupported: EditorRowView = { index, variant: "unsupported", kind: null, name: null, message: null };
    switch (row.type) {
      case "custom": {
        const kind = kindOfEntity(row.entity);
        if (kind === null) return unsupported;
        const message = homeRowMessageOf(row.messageId);
        if (message !== "other") return { index, variant: "builtIn", kind, name: null, message };
        const title = row.raw["title"];
        return { index, variant: "customTitle", kind, name: typeof title === "string" ? title : row.objectsLabel,
          message };
      }
      case "saved": {
        const f = savedFilters.find((s) => s.id === row.savedFilterId);
        if (f === undefined) return unsupported;
        return { index, variant: "savedFilter", kind: kindOfEntity(f.entity ?? kit.filterEntityOfMode(f.modeWire)),
          name: f.name, message: "other" };
      }
      default:
        return unsupported;
    }
  });
}
