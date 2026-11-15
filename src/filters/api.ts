/**
 * Interface file of the filter criteria (W0-TYPES-B). FL-01 is built: its 30 functions and constants are re-exported
 * from its files (interface batch 5 item 28; each line keeps its signature as a comment). Still stubs (throw
 * `not built: FL-01`): DEFAULT_SORT and savedFilterEffectiveSort (batch 5 items 16 and 30). CRITERION_GROUPS and all
 * types are declared here.
 *
 * One criteria model shared by the Feed filter window (FD-11a..FD-11e), the Reels filter window (RL-12..RL-15, through
 * the Reels picks of src/reels/types.ts, which narrow a saved filter's ObjectFilter), the name picker (FD-11d, RL-13),
 * and Home's saved-filter rows (HM-01). Search does not use it (scope correction 1 item 10: the results page lists
 * videos by text only and links to Stash's own list pages for other kinds).
 *
 * Implemented by (piece: file):
 *   FL-01: src/filters/criteria.ts (Criterion, value types), registry.ts (CRITERION_REGISTRY, criterionSpec,
 *          criteriaOf, offeredCriteria, CRITERION_GROUPS), encode.ts (objectFilterToSaved, objectFilterToGraphQL,
 *          savedFilterInput), decode.ts (parseCriterion, parseObjectFilter, parseSavedFilter, parseSortSpec),
 *          equal.ts (criterionEquals, objectFilterEquals), and the edit helpers below (withCriterion, withoutCriterion).
 *   FL-01: src/filters/names.ts (createNameSource; review ruling Q-B5).
 * Called by: FD-01 (filters on the Feed's requests), FD-11a..FD-11e, FD-14L, RL-01 / RL-02 (ReelsFilter, picks narrow),
 *   RL-12..RL-15, HM-01 (Home rows: saved filters as queries), T-FL-*.
 * Mirrors: app lib/features/browse/domain/criterion.dart (Criterion and its 15 classes), criterion_registry.dart
 *   (CriterionKind, CriterionGroup, CriterionSpec, CriterionRegistry), criterion_modifier.dart (ModifierSets),
 *   object_filter.dart, saved_filter.dart, sort.dart (SortDirection, SortSpec), filter_entity.dart; research
 *   inv-feed-filter-criteria.md (criteria table); ref/DATA-CONTRACT.md rule 9 (saved filters in the web UI's shape).
 *
 * RULES (binding; a type cannot say them):
 * F1  Two shapes, never mixed. `SavedCriterionJson` / ObjectFilter.toSaved = the web UI's saved shape (what Stash's
 *     own pages read back: `organized: {modifier:"EQUALS", value:"true"}`, `rating100: {modifier, value:{value:50}}`,
 *     id lists as `[{id,label}]`). `objectFilterToGraphQL` = the find query input (SceneFilterType, GalleryFilterType).
 *     SaveFilter always sends the saved shape (DATA-CONTRACT rule 9). Nothing else converts.
 * F2  Lossless. Parsing never throws: an unknown field or a value this model cannot read becomes an `unsupported`
 *     criterion that keeps its raw JSON, and is written back unchanged; every criterion keeps `extras` (top-level keys
 *     of its saved JSON that the model does not use). A saved filter read and written back without an edit is equal
 *     (objectFilterEquals) to what was read.
 * F3  Data, not code. CriterionSpec rows are plain data (one per field of the 0.31.1 filter inputs); which are OFFERED
 *     in a window, in which order and group, is `offeredCriteria(entity, surface)`. A field the server lacks is dropped
 *     by the data layer's adaptation rule (step 3), not here.
 * F4  Ids are strings (IdLabel.id). Ratings are rating100 (0..100). Durations are seconds. Dates are `YYYY-MM-DD`,
 *     timestamps the server's text (DATA-CONTRACT rule 4).
 * F5  Everything here is synchronous and pure, except NameSource (network, Result per core rule R3).
 */

import type { GqlClient, RequestOptions, Result } from "../core/api";
import type {
  CriterionModifier,
  FilterMode,
  FindFilterType,
  GalleryFilterType,
  SaveFilterInput,
  SavedFilterFieldsFields,
  SceneFilterType,
  SortDirectionEnum,
} from "../core/contract";

export type { CriterionModifier, FilterMode, SortDirectionEnum } from "../core/contract";

function notBuilt(piece: string): never {
  throw new Error("not built: " + piece);
}

// =====================================================================================================================
// Entities, modifiers, kinds (filter_entity.dart, criterion_modifier.dart, criterion_registry.dart)
// =====================================================================================================================

/** filter_entity.dart FilterEntity (the filter input types). `movie` exists for old saved filters only. */
export type FilterEntity = "scene" | "gallery" | "image" | "performer" | "studio" | "tag" | "group" | "marker" | "movie";
/** The filter inputs that exist only NESTED inside another filter (files_filter, folders_filter, ... of 0.31.1;
 *  interface batch 5 item 29). At run time `ObjectFilter.entity` of such a nested filter, and `CriterionSpec.entity`,
 *  `targetEntity`, `nestedEntity` of the 42 specs reached through criterionSpec / criteriaOf for them, hold one of these
 *  names, cast to FilterEntity in ONE place (FL-01 criteria.ts asFilterEntity). The four fields stay typed FilterEntity
 *  because widening them is not additive (filterModeOf, emptyObjectFilter, parseObjectFilter, objectFilterToGraphQL and
 *  their built callers in the Feed and Reels take FilterEntity). Rule: code outside src/filters never reads the entity
 *  of a nested filter (a SubFilterCriterion's `filter`) as a FilterEntity; it passes it back to src/filters only. */
export type NestedFilterEntity = "file" | "folder" | "videoFile" | "imageFile";
/** FilterEntity -> FilterMode wire value; null for none. */
// Built (FL-01 criteria.ts): export function filterModeOf(entity: FilterEntity): FilterMode
export { filterModeOf } from "./criteria";
/** FilterMode wire value -> entity; null for an unknown mode (the saved filter is kept raw, F2). */
// Built (FL-01 criteria.ts): export function filterEntityOfMode(mode: string): FilterEntity | null
export { filterEntityOfMode } from "./criteria";
/** Entities whose input supports AND / OR / NOT (filter_entity.dart supportsLogicalOperators). */
// Built (FL-01 criteria.ts): export function supportsLogicalOperators(entity: FilterEntity): boolean
export { supportsLogicalOperators } from "./criteria";

/** criterion_modifier.dart: modifiers that take no value. */
// Built (FL-01 criteria.ts): export function modifierIsNullCheck(m: CriterionModifier): boolean
export { modifierIsNullCheck } from "./criteria";
/** criterion_modifier.dart: modifiers that use the second value of a range. */
// Built (FL-01 criteria.ts): export function modifierUsesSecondValue(m: CriterionModifier): boolean
export { modifierUsesSecondValue } from "./criteria";
/** criterion_modifier.dart ModifierSets (STR, RNG, EQ, MULTI, SREL, RES, ENUM, SID, PHD, ALL of the research table). */
export type ModifierSetName =
  | "string" | "range" | "equals" | "multi" | "studios" | "resolution" | "enumList" | "stashId" | "phash" | "all" | "none";
// Built (FL-01 criteria.ts): export const MODIFIER_SETS: Readonly<Record<ModifierSetName,
//   ReadonlyArray<CriterionModifier>>>
export { MODIFIER_SETS } from "./criteria";

/** criterion_registry.dart CriterionKind: the shape of a criterion's value (one per schema input type). */
export type CriterionKind =
  | "string" | "integer" | "float" | "date" | "timestamp" | "boolean" | "stringFlag" | "isMissing" | "multiId"
  | "hierarchicalMultiId" | "resolution" | "orientation" | "gender" | "circumcision" | "duplication"
  | "fileDuplication" | "phashDistance" | "stashId" | "stashIds" | "customFields" | "fingerprints" | "subFilter";

/** criterion_registry.dart CriterionGroup: the six groups of the filter panel, in order (C-F67). The label is a
 *  strings-table key chosen by FL-01 / FD-11b (the app's labels: Common, People & tags, Media & quality, File & path,
 *  Dates & counts, Duplicates & tools). */
export type CriterionGroup =
  | "common" | "peopleAndTags" | "mediaAndQuality" | "fileAndPath" | "datesAndCounts" | "duplicatesAndTools";
export const CRITERION_GROUPS: ReadonlyArray<CriterionGroup> = [
  "common", "peopleAndTags", "mediaAndQuality", "fileAndPath", "datesAndCounts", "duplicatesAndTools",
];

/** criterion_registry.dart CriterionSpec: one filterable field of one filter input (data, rule F3). */
export interface CriterionSpec {
  /** Field name in the filter input and in the saved JSON (`rating100`, `tags`, `AND` is not a spec). */
  readonly id: string;
  /** This field, `targetEntity` and `nestedEntity` may hold a NestedFilterEntity name at run time (see there). */
  readonly entity: FilterEntity;
  /** Schema type, e.g. "HierarchicalMultiCriterionInput". */
  readonly graphqlType: string;
  readonly kind: CriterionKind;
  /** The conditions the UI may offer, in menu order. Empty for kinds without a modifier (orientation, sub filters). */
  readonly allowedModifiers: ReadonlyArray<CriterionModifier>;
  readonly group: CriterionGroup;
  /** Id-list kinds: the entity the ids name (the name picker's kind). */
  readonly targetEntity: FilterEntity | null;
  /** subFilter: the nested filter's entity. */
  readonly nestedEntity: FilterEntity | null;
  readonly deprecated: boolean;
}

/** Every field of every filter input of 0.31.1, as data (the plugin offers only the scene and gallery ones, in the
 *  Feed's and Reels' windows; the other entities are kept so saved filters of any mode read and write back unchanged). */
// Built (FL-01 registry.ts): export const CRITERION_REGISTRY: ReadonlyArray<CriterionSpec>
export { CRITERION_REGISTRY } from "./registry";
// Built (FL-01 registry.ts): export function criterionSpec(entity: FilterEntity, id: string): CriterionSpec | null
export { criterionSpec } from "./registry";
/** All specs of one entity in registry order. */
// Built (FL-01 registry.ts): export function criteriaOf(entity: FilterEntity): ReadonlyArray<CriterionSpec>
export { criteriaOf } from "./registry";
/** Where a criteria list is shown: only inside the Feed and Reels (scope correction 1 item 7: Stash's own list pages
 *  keep Stash's own filters). */
export type FilterSurface = "feed" | "reels";
/** The criteria a window OFFERS, grouped and in order (the registry piece of FL-01; the app's filter panel). */
// Built (FL-01 registry.ts): export function offeredCriteria(entity: FilterEntity, surface: FilterSurface):
//   ReadonlyArray<{ readonly group: CriterionGroup; readonly specs: ReadonlyArray<CriterionSpec> }>
export { offeredCriteria } from "./registry";

// =====================================================================================================================
// Criteria (criterion.dart). One discriminated union; `type` names the Dart class.
// =====================================================================================================================

/** criterion.dart IdLabel: an id with the label it had when picked (labels are shown, ids are sent). */
export interface IdLabel {
  readonly id: string;
  readonly label: string | null;
  readonly extras?: Readonly<Record<string, unknown>>;
}

interface CriterionBase {
  /** Field name (CriterionSpec.id), or AND / OR / NOT for a sub_filter. */
  readonly id: string;
  /** Top-level keys of the saved JSON this model does not use (F2). */
  readonly extras: Readonly<Record<string, unknown>>;
}
export interface StringCriterion extends CriterionBase {
  readonly type: "string";
  readonly modifier: CriterionModifier;
  readonly value: string | null;
}
export interface NumberCriterion extends CriterionBase {
  readonly type: "number";
  readonly isFloat: boolean;
  readonly modifier: CriterionModifier;
  readonly value: number | null;
  /** Second value of BETWEEN / NOT_BETWEEN. */
  readonly value2: number | null;
  readonly valueExtras: Readonly<Record<string, unknown>>;
  readonly hasValueObject: boolean;
}
export interface DateCriterion extends CriterionBase {
  readonly type: "date";
  readonly isTimestamp: boolean;
  readonly modifier: CriterionModifier;
  readonly value: string | null;
  readonly value2: string | null;
  readonly valueExtras: Readonly<Record<string, unknown>>;
  readonly hasValueObject: boolean;
}
export interface BooleanCriterion extends CriterionBase {
  readonly type: "boolean";
  readonly modifier: CriterionModifier;
  readonly value: boolean;
  /** The saved JSON held "true" / "false" as text (Stash's web UI does): written back the same way. */
  readonly savedAsString: boolean;
}
/** Plain String fields: stringFlag (has_markers, has_chapters) and isMissing. */
export interface StringValueCriterion extends CriterionBase {
  readonly type: "string_value";
  readonly modifier: CriterionModifier;
  readonly value: string | null;
}
export interface IdsCriterion extends CriterionBase {
  readonly type: "ids";
  readonly hierarchical: boolean;
  readonly modifier: CriterionModifier;
  readonly items: ReadonlyArray<IdLabel> | null;
  readonly excluded: ReadonlyArray<IdLabel> | null;
  /** Hierarchical: 0 = only the picked item, -1 = all sub-items (the include-sub-items switch, C-F77). */
  readonly depth: number | null;
  /** The saved JSON was a bare list (old filters), written back the same way. */
  readonly listForm: boolean;
  readonly targetEntity: FilterEntity | null;
  readonly valueExtras: Readonly<Record<string, unknown>>;
  readonly hasValue: boolean;
}
export interface ResolutionCriterion extends CriterionBase {
  readonly type: "resolution";
  readonly modifier: CriterionModifier;
  /** The web UI's label ("1080p"). */
  readonly label: string;
  /** ResolutionEnum wire value ("FULL_HD"). */
  readonly value: string;
}
/** orientation, gender, circumcision. */
export interface EnumListCriterion extends CriterionBase {
  readonly type: "enum_list";
  readonly kind: "orientation" | "gender" | "circumcision";
  readonly modifier: CriterionModifier | null;
  readonly labels: ReadonlyArray<string>;
  readonly singleValue: boolean;
  readonly hasValue: boolean;
}
export interface DuplicationCriterion extends CriterionBase {
  readonly type: "duplication";
  readonly isFile: boolean;
  readonly modifier: CriterionModifier | null;
  readonly value: unknown;
  readonly hasValue: boolean;
}
export interface PhashDistanceCriterion extends CriterionBase {
  readonly type: "phash_distance";
  readonly modifier: CriterionModifier;
  readonly value: string | null;
  readonly distance: number | null;
  readonly hasValueObject: boolean;
  readonly plainString: boolean;
  readonly valueExtras: Readonly<Record<string, unknown>>;
}
export interface StashIdCriterion extends CriterionBase {
  readonly type: "stash_id";
  readonly plural: boolean;
  readonly modifier: CriterionModifier;
  readonly endpoint: string | null;
  readonly stashIds: ReadonlyArray<string> | null;
  readonly listKey: string | null;
  readonly plainString: boolean;
  readonly hasValue: boolean;
  readonly valueExtras: Readonly<Record<string, unknown>>;
}
export interface CustomFieldValue {
  readonly field: string;
  readonly modifier: CriterionModifier;
  readonly value: ReadonlyArray<unknown> | null;
  readonly extras: Readonly<Record<string, unknown>>;
}
export interface CustomFieldsCriterion extends CriterionBase {
  readonly type: "custom_fields";
  readonly fields: ReadonlyArray<CustomFieldValue>;
}
export interface FingerprintsCriterion extends CriterionBase {
  readonly type: "fingerprints";
  readonly raw: ReadonlyArray<unknown>;
}
/** A nested filter (`*_filter`, or AND / OR / NOT). */
export interface SubFilterCriterion extends CriterionBase {
  readonly type: "sub_filter";
  readonly filter: ObjectFilter;
}
/** F2: kept raw and written back unchanged; the panel shows the unsupported note (C-F68). */
export interface UnsupportedCriterion extends CriterionBase {
  readonly type: "unsupported";
  readonly raw: unknown;
  /** For logs only. */
  readonly reason: string;
}
export type Criterion =
  | StringCriterion | NumberCriterion | DateCriterion | BooleanCriterion | StringValueCriterion | IdsCriterion
  | ResolutionCriterion | EnumListCriterion | DuplicationCriterion | PhashDistanceCriterion | StashIdCriterion
  | CustomFieldsCriterion | FingerprintsCriterion | SubFilterCriterion | UnsupportedCriterion;
export type CriterionType = Criterion["type"];

/** object_filter.dart ObjectFilter: the criteria of one entity, in insertion order (immutable). */
export interface ObjectFilter {
  /** Inside a nested filter: a NestedFilterEntity name at run time (see NestedFilterEntity). */
  readonly entity: FilterEntity;
  readonly criteria: ReadonlyArray<Criterion>;
}
// Built (FL-01 criteria.ts): export function emptyObjectFilter(entity: FilterEntity): ObjectFilter
export { emptyObjectFilter } from "./criteria";
/** The criterion of one field, or null. */
// Built (FL-01 criteria.ts): export function criterionOf(f: ObjectFilter, id: string): Criterion | null
export { criterionOf } from "./criteria";
/** Replaces the criterion with the same id (keeps its place) or appends it. */
// Built (FL-01 criteria.ts): export function withCriterion(f: ObjectFilter, c: Criterion): ObjectFilter
export { withCriterion } from "./criteria";
// Built (FL-01 criteria.ts): export function withoutCriterion(f: ObjectFilter, id: string): ObjectFilter
export { withoutCriterion } from "./criteria";
/** A fresh criterion for a spec with the editor's default modifier (booleans and flags EQUALS, criterion.dart:389). */
// Built (FL-01 criteria.ts): export function newCriterion(spec: CriterionSpec): Criterion
export { newCriterion } from "./criteria";
/** The criterion carries a value the server will use (a null check counts; an empty id list does not). */
// Built (FL-01 criteria.ts): export function criterionHasValue(c: Criterion): boolean
export { criterionHasValue } from "./criteria";

// ---- decode (FL-01 decode.ts) ---------------------------------------------------------------------------------------

/** One saved criterion as Stash's web UI stores it (free-form; F1). */
export type SavedCriterionJson = unknown;
/** Never throws (F2). */
// Built (FL-01 decode.ts): export function parseCriterion(entity: FilterEntity, id: string, raw: SavedCriterionJson):
//   Criterion
export { parseCriterion } from "./decode";
/** A saved `object_filter` map; null gives an empty filter. Never throws (F2). */
// Built (FL-01 decode.ts): export function parseObjectFilter(entity: FilterEntity, json: Readonly<Record<string,
//   unknown>> | null): ObjectFilter
export { parseObjectFilter } from "./decode";

// ---- encode (FL-01 encode.ts) ---------------------------------------------------------------------------------------

/** The saved (web UI) shape of the whole filter (F1); what SaveFilter sends and the Reels prefs store as text. */
// Built (FL-01 encode.ts): export function objectFilterToSaved(f: ObjectFilter): Record<string, unknown>
export { objectFilterToSaved } from "./encode";
/** object_filter.dart GraphQLFilterResult: the find-query input, plus the fields that contribute nothing (an empty id
 *  list, an unsupported criterion) for the "cannot be read" note. */
export interface GraphQLFilterResult<T> {
  readonly input: T;
  readonly skipped: ReadonlyArray<string>;
}
export type FilterInputOf<E extends FilterEntity> = E extends "scene" ? SceneFilterType
  : E extends "gallery" ? GalleryFilterType
  : Record<string, unknown>;
// Built (FL-01 encode.ts): export function objectFilterToGraphQL<E extends FilterEntity>(f: ObjectFilter & { readonly
//   entity: E }): GraphQLFilterResult<FilterInputOf<E>>
export { objectFilterToGraphQL } from "./encode";

// ---- equal (FL-01 equal.ts) -----------------------------------------------------------------------------------------

/** Same field, modifier and values. Whether criteria ORDER matters is FL-01's to fix against the app (research
 *  inv-feed-filter-criteria.md Unsure 8: the app compares saved JSON text, so order matters there); the saved-filter
 *  highlight (C-F49, C-RF28) and the Feed's FeedFilters equality use this one function. */
// Built (FL-01 equal.ts): export function criterionEquals(a: Criterion, b: Criterion): boolean
export { criterionEquals } from "./equal";
// Built (FL-01 equal.ts): export function objectFilterEquals(a: ObjectFilter, b: ObjectFilter): boolean
export { objectFilterEquals } from "./equal";

// =====================================================================================================================
// Sort (sort.dart)
// =====================================================================================================================

export type SortDirection = "asc" | "desc";
/** sort.dart SortSpec. A random sort carries its seed once resolved for a load (`random_<seed>` on the wire). */
export interface SortSpec {
  readonly key: string;
  readonly direction: SortDirection;
  readonly randomSeed: number | null;
}
// Built (FL-01 encode.ts): export function sortDirectionWire(d: SortDirection): SortDirectionEnum
export { sortDirectionWire } from "./encode";
/** SortSpec.parse: `random_123` -> key random, seed 123 (dropped when useRandomSeed is false); missing direction ASC. */
// Built (FL-01 decode.ts): export function parseSortSpec(sort: string, direction: SortDirectionEnum | null, opts?: {
//   useRandomSeed?: boolean }): SortSpec
export { parseSortSpec } from "./decode";
/** The `sort` string sent: `random_<seed>` for a seeded random sort, else the key. */
// Built (FL-01 encode.ts): export function sortKeyWire(s: SortSpec): string
export { sortKeyWire } from "./encode";
/** SortSpec.reshuffled: a random sort gets a new seed from `nextSeed(limit)`; other sorts are unchanged. */
// Built (FL-01 encode.ts): export function reshuffled(s: SortSpec, nextSeed: (limit: number) => number): SortSpec
export { reshuffled } from "./encode";
/** sort.dart SortCatalog.defaults (322-331): the sort of an entity when a row or saved filter names none (scene date
 *  DESC; image, gallery path ASC; performer, studio, tag, group name ASC; marker title ASC; no `movie` entry).
 *  Interface batch 5 item 30: the ONE copy. Stub until FL-01 adds it to decode.ts; then Home's rows.ts
 *  DEFAULT_SORT_OF_KIND and the Reels controller's private table are deleted in favor of it (HM-01 and RL-01
 *  follow-ups). */
export const DEFAULT_SORT: Readonly<Partial<Record<FilterEntity, SortSpec>>> = new Proxy(
  {} as Readonly<Partial<Record<FilterEntity, SortSpec>>>,
  { get: () => notBuilt("FL-01 (decode.ts DEFAULT_SORT, interface batch 5 item 30)") },
);

// =====================================================================================================================
// Saved filters (saved_filter.dart; DATA-CONTRACT rule 9). Stash's own saved filters, read and written in the web UI shape.
// =====================================================================================================================

/** find_filter.dart FindFilter as the plugin reads it from a saved filter. */
export interface FindFilter {
  readonly q: string | null;
  readonly page: number | null;
  readonly perPage: number | null;
  readonly sort: SortSpec | null;
}
/** saved_filter.dart SavedFilter. `raw` is the server's object, kept for a lossless write (F2). */
export interface SavedFilter {
  /** null only for a filter not yet saved. */
  readonly id: string | null;
  readonly modeWire: string;
  readonly entity: FilterEntity | null;
  readonly name: string;
  readonly findFilter: FindFilter;
  /** null when the mode is unknown (kept in raw). */
  readonly objectFilter: ObjectFilter | null;
  readonly uiOptions: Readonly<Record<string, unknown>> | null;
  readonly raw: SavedFilterFieldsFields | null;
}
// Built (FL-01 decode.ts): export function parseSavedFilter(fields: SavedFilterFieldsFields): SavedFilter
export { parseSavedFilter } from "./decode";
/** The SaveFilter input for a new or renamed filter: object_filter in the saved shape (F1); keys of `raw` the model
 *  does not know (find_filter extras, ui_options) are carried over. `id` null creates. */
// Built (FL-01 encode.ts): export function savedFilterInput(args: { readonly id: string | null; readonly name:
//   string; readonly entity: FilterEntity; readonly filter: ObjectFilter; readonly findFilter?: FindFilter | null;
//   readonly base?: SavedFilter | null; }): SaveFilterInput
export { savedFilterInput } from "./encode";
/** FindFilterType of a saved filter for a find query (text, sort; page and per_page are the caller's). */
// Built (FL-01 encode.ts): export function findFilterInput(f: FindFilter, page: { page: number; perPage: number }):
//   FindFilterType
export { findFilterInput } from "./encode";
/** saved_filter.dart SavedFilter.effectiveSort (86-89): the saved find_filter sort, else DEFAULT_SORT[entity], else
 *  created_at DESC (an unknown mode). Interface batch 5 items 16 and 30: the ONE copy (the Reels controller's private
 *  savedEffectiveSort is deleted by an RL-01 follow-up once this is built). Stub until FL-01 adds it to decode.ts. */
export function savedFilterEffectiveSort(f: SavedFilter): SortSpec {
  return notBuilt("FL-01 (decode.ts savedFilterEffectiveSort, interface batch 5 items 16 and 30)");
}

// =====================================================================================================================
// The name picker's data (FD-11d, RL-13; the app's IdPicker with its loader). Network: callers are logic pieces only.
// =====================================================================================================================

/** The entities a name picker lists. */
export type NameKind = "performer" | "studio" | "tag" | "group";
export interface NameRow {
  readonly id: string;
  readonly name: string;
  /** Same-origin picture URL, or null (initial letter shown). */
  readonly imageUrl: string | null;
  /** null when the read had no counts (the plain names query). */
  readonly sceneCount: number | null;
}
export interface NamePage {
  readonly rows: ReadonlyArray<NameRow>;
  /** Server total for the text (the count line, C-F126 / C-RF12 "N matches"). */
  readonly total: number;
  /** 1-based page that was read. */
  readonly page: number;
  readonly hasMore: boolean;
}
export interface NameQuery {
  readonly kind: NameKind;
  /** Trimmed; "" lists by the source's default order. */
  readonly text: string;
  readonly page: number;
  readonly perPage: number;
  /** Read scene counts (Find<Kind>NamesWithSceneCounts) or names only (Find<Kind>Names). */
  readonly withCounts: boolean;
  /** The order of the names: "name" A to Z (absent: the same; the pickers, browse_source.dart 629-636), or
   *  "scenes_count" most first (the Reels window's suggestions: reels_filter_search.dart 270-288 ->
   *  search_rank.dart 168-174; D253). Batch 6 item 28: declared; names.ts namesFindFilter applies it in FL-01's
   *  follow-up (until then every page is name A to Z). */
  readonly sort?: "name" | "scenes_count";
}
/** The app's picker wait before a typed text is searched (FD-11d "the app's wait time"); FD-11d / RL-13 read it from
 *  the app's IdPicker and put the number here when they bind it. */
export interface NameSource {
  search(q: NameQuery, opts?: RequestOptions): Promise<Result<NamePage>>;
}
/** Built by an assembly piece from the data layer; components get the bound `search` as a callback (core rule R1). */
// Built (FL-01 names.ts): export function createNameSource(gql: GqlClient): NameSource
export { createNameSource } from "./names";

/** One picker's selection state (shared by the Feed's and Reels' pickers): picked ids in order with their labels,
 *  and the fold of the picked chips (C-F122, C-F123). */
export interface NamePickState {
  readonly kind: NameKind;
  readonly picked: ReadonlyArray<IdLabel>;
  readonly folded: boolean;
}
