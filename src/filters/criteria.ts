/**
 * FL-01 criteria.ts: entities, modifiers, the value tables (resolution labels, enum labels), the small JSON helpers, and
 * the edit helpers of an ObjectFilter. Pure: no clock, no storage, no network, no browser code.
 *
 * Port of StashTV-Flutter lib/features/browse/domain/filter_entity.dart, criterion_modifier.dart, json_utils.dart,
 * object_filter.dart (withCriterion, without, operator []), criterion.dart (ResolutionCriterion tables,
 * EnumListCriterion.enumFor) and features/browse/ui/criterion_editor.dart (the default modifier of a new criterion).
 * Interface: src/filters/api.ts (rules F1-F5). Types only are imported from it.
 */

import type {
  Criterion, CriterionKind, CriterionModifier, CriterionSpec, FilterEntity, FilterMode, ModifierSetName,
  ObjectFilter,
} from "./api";

// =====================================================================================================================
// Entities (filter_entity.dart)
// =====================================================================================================================

/** The four filter inputs that only appear nested (files_filter, folders_filter, video_file_filter,
 *  image_file_filter; filter_entity.dart:16-19). The interface's FilterEntity does not name them, so a nested filter of
 *  one of them carries this name cast to FilterEntity (see nestedEntityName). */
export type NestedOnlyEntity = "file" | "folder" | "videoFile" | "imageFile";
/** Every filter input of the registry: the interface's entities plus the nested-only ones. */
export type AnyEntity = FilterEntity | NestedOnlyEntity;

/** filter_entity.dart:6-19 graphqlInputType per entity (`marker` = the app's sceneMarker). */
export const INPUT_TYPE_OF: Readonly<Record<AnyEntity, string>> = {
  scene: "SceneFilterType",
  gallery: "GalleryFilterType",
  image: "ImageFilterType",
  performer: "PerformerFilterType",
  studio: "StudioFilterType",
  tag: "TagFilterType",
  group: "GroupFilterType",
  marker: "SceneMarkerFilterType",
  movie: "MovieFilterType",
  file: "FileFilterType",
  folder: "FolderFilterType",
  videoFile: "VideoFileFilterInput",
  imageFile: "ImageFileFilterInput",
};

/** filter_entity.dart:47-52 fromInputType. */
export function entityOfInputType(name: string): AnyEntity | null {
  for (const e of Object.keys(INPUT_TYPE_OF) as AnyEntity[]) {
    if (INPUT_TYPE_OF[e] === name) return e;
  }
  return null;
}

/** The registry's entity names are a superset of the interface's FilterEntity; nested-only ones are cast here, in this
 *  one place (runtime value is the name in NestedOnlyEntity). */
export function asFilterEntity(e: AnyEntity): FilterEntity {
  return e as FilterEntity;
}

const MODE_OF: Readonly<Record<FilterEntity, FilterMode>> = {
  scene: "SCENES",
  gallery: "GALLERIES",
  image: "IMAGES",
  performer: "PERFORMERS",
  studio: "STUDIOS",
  tag: "TAGS",
  group: "GROUPS",
  marker: "SCENE_MARKERS",
  movie: "MOVIES",
};

/** FilterEntity.mode (filter_entity.dart:7-15). */
export function filterModeOf(entity: FilterEntity): FilterMode {
  return MODE_OF[entity];
}

/** FilterEntity.fromMode(FilterMode.fromWire(mode)) (filter_entity.dart:56-60, 79-86): exact wire text; `MOVIES`
 *  (the legacy name) resolves to `group`; anything else null. */
export function filterEntityOfMode(mode: string): FilterEntity | null {
  switch (mode) {
    case "SCENES": return "scene";
    case "GALLERIES": return "gallery";
    case "IMAGES": return "image";
    case "PERFORMERS": return "performer";
    case "STUDIOS": return "studio";
    case "TAGS": return "tag";
    case "GROUPS": return "group";
    case "SCENE_MARKERS": return "marker";
    case "MOVIES": return "group";
    default: return null;
  }
}

/** filter_entity.dart:42-45: every input except the marker, video file and image file inputs has AND / OR / NOT. */
export function supportsLogicalOperators(entity: FilterEntity): boolean {
  const e = entity as AnyEntity;
  return !(e === "marker" || e === "videoFile" || e === "imageFile");
}

// =====================================================================================================================
// Modifiers (criterion_modifier.dart)
// =====================================================================================================================

/** criterion_modifier.dart:3-16, in enum order (also the order of the custom-fields set). */
export const ALL_MODIFIERS: ReadonlyArray<CriterionModifier> = Object.freeze([
  "EQUALS", "NOT_EQUALS", "GREATER_THAN", "LESS_THAN", "IS_NULL", "NOT_NULL", "INCLUDES_ALL", "INCLUDES", "EXCLUDES",
  "MATCHES_REGEX", "NOT_MATCHES_REGEX", "BETWEEN", "NOT_BETWEEN",
] as CriterionModifier[]);

/** CriterionModifier.fromWire (criterion_modifier.dart:23-30): exact text of a known modifier, else null. */
export function modifierFromWire(v: unknown): CriterionModifier | null {
  if (v === null || v === undefined) return null;
  const s = dartString(v);
  return (ALL_MODIFIERS as ReadonlyArray<string>).includes(s) ? (s as CriterionModifier) : null;
}

/** criterion_modifier.dart:33 isNullCheck. */
export function modifierIsNullCheck(m: CriterionModifier): boolean {
  return m === "IS_NULL" || m === "NOT_NULL";
}

/** criterion_modifier.dart:36 usesSecondValue. */
export function modifierUsesSecondValue(m: CriterionModifier): boolean {
  return m === "BETWEEN" || m === "NOT_BETWEEN";
}

function frozen(list: CriterionModifier[]): ReadonlyArray<CriterionModifier> {
  return Object.freeze(list);
}

/** criterion_modifier.dart:42-124 ModifierSets, under the interface's names: string, range, equals (= the app's
 *  `boolean` and `isMissing`, both [EQUALS]), multi, studios (= singleRelation), resolution, enumList, stashId,
 *  phash (= phashDistance), all (= customField), none. */
export const MODIFIER_SETS: Readonly<Record<ModifierSetName, ReadonlyArray<CriterionModifier>>> = Object.freeze({
  string: frozen(["EQUALS", "NOT_EQUALS", "INCLUDES", "EXCLUDES", "IS_NULL", "NOT_NULL", "MATCHES_REGEX",
    "NOT_MATCHES_REGEX"]),
  range: frozen(["EQUALS", "NOT_EQUALS", "GREATER_THAN", "LESS_THAN", "BETWEEN", "NOT_BETWEEN", "IS_NULL",
    "NOT_NULL"]),
  equals: frozen(["EQUALS"]),
  multi: frozen(["INCLUDES_ALL", "INCLUDES", "EXCLUDES", "EQUALS", "IS_NULL", "NOT_NULL"]),
  studios: frozen(["INCLUDES", "EXCLUDES", "IS_NULL", "NOT_NULL"]),
  resolution: frozen(["EQUALS", "NOT_EQUALS", "GREATER_THAN", "LESS_THAN"]),
  enumList: frozen(["INCLUDES", "EXCLUDES", "IS_NULL", "NOT_NULL"]),
  stashId: frozen(["EQUALS", "NOT_EQUALS", "IS_NULL", "NOT_NULL"]),
  phash: frozen(["EQUALS", "NOT_EQUALS", "IS_NULL", "NOT_NULL"]),
  all: ALL_MODIFIERS,
  none: frozen([]),
});

// =====================================================================================================================
// Value tables (criterion.dart)
// =====================================================================================================================

/** criterion.dart:657-675: web UI label (lower case) -> ResolutionEnum; "114p" is the Kotlin client's typo for 144p. */
const RESOLUTION_BY_LABEL: Readonly<Record<string, string>> = {
  "144p": "VERY_LOW", "114p": "VERY_LOW", "240p": "LOW", "360p": "R360P", "480p": "STANDARD", "540p": "WEB_HD",
  "720p": "STANDARD_HD", "1080p": "FULL_HD", "1440p": "QUAD_HD", "1920p": "VR_HD", "4k": "FOUR_K", "5k": "FIVE_K",
  "6k": "SIX_K", "7k": "SEVEN_K", "8k": "EIGHT_K", "8k+": "HUGE", "huge": "HUGE",
};

/** ResolutionCriterion.resolutionEnumFor (criterion.dart:655-680): the label trimmed and lower-cased, else the enum
 *  name itself (trimmed, upper-cased); null when neither. */
export function resolutionEnumFor(label: string): string | null {
  const key = label.trim().toLowerCase();
  if (Object.prototype.hasOwnProperty.call(RESOLUTION_BY_LABEL, key)) return RESOLUTION_BY_LABEL[key];
  const upper = label.trim().toUpperCase();
  return Object.values(RESOLUTION_BY_LABEL).includes(upper) ? upper : null;
}

/** ResolutionCriterion.labels (criterion.dart:683-699) = the editor's resolutionChoices (criteria_catalog.dart:184-200),
 *  in that order: ResolutionEnum -> the label the web UI writes. */
export const RESOLUTION_LABELS: ReadonlyArray<readonly [string, string]> = Object.freeze([
  ["VERY_LOW", "144p"], ["LOW", "240p"], ["R360P", "360p"], ["STANDARD", "480p"], ["WEB_HD", "540p"],
  ["STANDARD_HD", "720p"], ["FULL_HD", "1080p"], ["QUAD_HD", "1440p"], ["VR_HD", "1920p"], ["FOUR_K", "4k"],
  ["FIVE_K", "5k"], ["SIX_K", "6k"], ["SEVEN_K", "7k"], ["EIGHT_K", "8k"], ["HUGE", "Huge"],
] as Array<readonly [string, string]>);

/** The saved label of a ResolutionEnum value, or null. */
export function resolutionLabelOf(value: string): string | null {
  for (const [v, l] of RESOLUTION_LABELS) if (v === value) return l;
  return null;
}

/** EnumListCriterion._allowed (criterion.dart:774-785). */
const ENUM_ALLOWED: Readonly<Record<"orientation" | "gender" | "circumcision", ReadonlyArray<string>>> = {
  orientation: ["LANDSCAPE", "PORTRAIT", "SQUARE"],
  gender: ["MALE", "FEMALE", "TRANSGENDER_MALE", "TRANSGENDER_FEMALE", "INTERSEX", "NON_BINARY"],
  circumcision: ["CUT", "UNCUT"],
};

/** EnumListCriterion.enumFor (criterion.dart:788-795): trimmed, upper case, spaces and hyphens to "_"; null when the
 *  result is not an allowed value of the kind ("Non-Binary" -> NON_BINARY). */
export function enumFor(kind: "orientation" | "gender" | "circumcision", label: string): string | null {
  const wire = label.trim().toUpperCase().split(" ").join("_").split("-").join("_");
  return ENUM_ALLOWED[kind].includes(wire) ? wire : null;
}

/** The editor's choices, enum value -> saved label (criteria_catalog.dart:203-220). */
export const GENDER_CHOICES: ReadonlyArray<readonly [string, string]> = Object.freeze([
  ["MALE", "Male"], ["FEMALE", "Female"], ["TRANSGENDER_MALE", "Transgender Male"],
  ["TRANSGENDER_FEMALE", "Transgender Female"], ["INTERSEX", "Intersex"], ["NON_BINARY", "Non-Binary"],
] as Array<readonly [string, string]>);
export const ORIENTATION_CHOICES: ReadonlyArray<readonly [string, string]> = Object.freeze([
  ["LANDSCAPE", "Landscape"], ["PORTRAIT", "Portrait"], ["SQUARE", "Square"],
] as Array<readonly [string, string]>);

// =====================================================================================================================
// JSON helpers (json_utils.dart) and Dart scalar semantics
// =====================================================================================================================

export function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** deepCopyJson (json_utils.dart:5-15). */
export function deepCopyJson(v: unknown): unknown {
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

export function deepCopyMap(v: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return deepCopyJson(v) as Record<string, unknown>;
}

/** extraKeys (json_utils.dart:57-62): the entries whose keys are not in `known`, deep-copied. */
export function extraKeys(map: Readonly<Record<string, unknown>>, known: ReadonlyArray<string>):
  Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(map)) if (!known.includes(k)) out[k] = deepCopyJson(map[k]);
  return out;
}

/** getCaseInsensitive (json_utils.dart:45-53): an exact key wins over a case-folded one; null when absent. */
export function getCaseInsensitive(map: Readonly<Record<string, unknown>> | null | undefined, key: string): unknown {
  if (map == null) return null;
  if (Object.prototype.hasOwnProperty.call(map, key)) return map[key];
  const lower = key.toLowerCase();
  for (const k of Object.keys(map)) if (k.toLowerCase() === lower) return map[k];
  return null;
}

/** Dart's `x.toString()` for decoded JSON scalars (objects and lists as JSON text: Dart would print `{a: 1}`; such a
 *  value is never valid where this is used). */
export function dartString(v: unknown): string {
  if (typeof v === "string") return v;
  if (v === null || v === undefined) return "null";
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return JSON.stringify(v);
}

/** Dart's `x?.toString()`. */
export function dartStringOrNull(v: unknown): string | null {
  return v === null || v === undefined ? null : dartString(v);
}

/** Dart int.tryParse: surrounding white space ignored, optional sign, decimal digits or a 0x hex number. */
export function dartIntTryParse(s: string): number | null {
  const t = s.trim();
  if (/^[+-]?\d+$/.test(t)) return Number(t);
  const hex = /^([+-]?)0[xX]([0-9a-fA-F]+)$/.exec(t);
  if (hex) return (hex[1] === "-" ? -1 : 1) * parseInt(hex[2], 16);
  return null;
}

/** Dart double.tryParse: decimal or exponent forms, NaN and Infinity. */
export function dartDoubleTryParse(s: string): number | null {
  const t = s.trim();
  if (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(t)) return Number(t);
  if (t === "NaN") return NaN;
  if (/^[+-]?Infinity$/.test(t)) return Number(t);
  return null;
}

/** jsonInt (json_utils.dart:66-72): ints kept, other numbers truncated, text parsed (int, then double truncated). */
export function jsonInt(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return Number.isFinite(v) ? Math.trunc(v) : null;
  const s = dartString(v).trim();
  const i = dartIntTryParse(s);
  if (i !== null) return i;
  const d = dartDoubleTryParse(s);
  return d === null || !Number.isFinite(d) ? null : Math.trunc(d);
}

/** jsonNum (json_utils.dart:75-80): numbers kept, text parsed as int then double. */
export function jsonNum(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return v;
  const s = dartString(v).trim();
  return dartIntTryParse(s) ?? dartDoubleTryParse(s);
}

// =====================================================================================================================
// ObjectFilter edits (object_filter.dart)
// =====================================================================================================================

/** A frozen ObjectFilter (inputs are never changed). */
export function makeObjectFilter(entity: FilterEntity, criteria: ReadonlyArray<Criterion>): ObjectFilter {
  return Object.freeze({ entity, criteria: Object.freeze([...criteria]) });
}

/** ObjectFilter(entity) (object_filter.dart:18-19). */
export function emptyObjectFilter(entity: FilterEntity): ObjectFilter {
  return makeObjectFilter(entity, []);
}

/** operator [] (object_filter.dart:36-41): the first criterion with this id, or null. */
export function criterionOf(f: ObjectFilter, id: string): Criterion | null {
  for (const c of f.criteria) if (c.id === id) return c;
  return null;
}

/** withCriterion (object_filter.dart:60-69): replaces the first criterion with the same id in place, else appends. */
export function withCriterion(f: ObjectFilter, c: Criterion): ObjectFilter {
  const list = [...f.criteria];
  const i = list.findIndex((x) => x.id === c.id);
  if (i >= 0) list[i] = c;
  else list.push(c);
  return makeObjectFilter(f.entity, list);
}

/** without (object_filter.dart:72-73): drops every criterion with this id. */
export function withoutCriterion(f: ObjectFilter, id: string): ObjectFilter {
  return makeObjectFilter(f.entity, f.criteria.filter((c) => c.id !== id));
}

/** The editor's default modifier (criterion_editor.dart:151-167): text, id lists and gender prefer INCLUDES; numbers,
 *  ratings, durations and dates GREATER_THAN; everything else EQUALS; a preferred modifier the spec does not allow
 *  gives the spec's first one. null for a spec without modifiers. */
export function defaultModifierOf(spec: CriterionSpec): CriterionModifier | null {
  const m = spec.allowedModifiers;
  if (m.length === 0) return null;
  let preferred: CriterionModifier;
  switch (spec.kind) {
    case "string": case "multiId": case "hierarchicalMultiId": case "gender":
      preferred = "INCLUDES"; break;
    case "integer": case "float": case "date": case "timestamp":
      preferred = "GREATER_THAN"; break;
    default:
      preferred = "EQUALS";
  }
  return m.includes(preferred) ? preferred : m[0];
}

const NO_EXTRAS: Readonly<Record<string, unknown>> = Object.freeze({});

/** A fresh criterion for a spec, as the app's editor starts it (criterion_editor.dart:99-131, 151-167, 230-345):
 *  booleans true with EQUALS (saved as text), flags "true", id lists with no items and, when hierarchical, depth 0
 *  (the include-sub-items switch off), gender and circumcision INCLUDES, orientation without a modifier. Kinds the app
 *  has no editor for (duplication, phash distance, stash ids, custom fields, fingerprints, sub filters) get an empty
 *  value of their shape; none of them is offered (registry.ts offeredCriteria). */
export function newCriterion(spec: CriterionSpec): Criterion {
  const id = spec.id;
  const extras = NO_EXTRAS;
  const mod = defaultModifierOf(spec) ?? "EQUALS";
  const kind: CriterionKind = spec.kind;
  switch (kind) {
    case "string":
      return { type: "string", id, extras, modifier: mod, value: null };
    case "integer": case "float":
      return { type: "number", id, extras, isFloat: kind === "float", modifier: mod, value: null, value2: null,
        valueExtras: NO_EXTRAS, hasValueObject: true };
    case "date": case "timestamp":
      return { type: "date", id, extras, isTimestamp: kind === "timestamp", modifier: mod, value: null, value2: null,
        valueExtras: NO_EXTRAS, hasValueObject: true };
    case "boolean":
      return { type: "boolean", id, extras, modifier: "EQUALS", value: true, savedAsString: true };
    case "stringFlag":
      return { type: "string_value", id, extras, modifier: "EQUALS", value: "true" };
    case "isMissing":
      return { type: "string_value", id, extras, modifier: "EQUALS", value: null };
    case "multiId": case "hierarchicalMultiId":
      return { type: "ids", id, extras, hierarchical: kind === "hierarchicalMultiId", modifier: mod, items: null,
        excluded: null, depth: kind === "hierarchicalMultiId" ? 0 : null, listForm: false,
        targetEntity: spec.targetEntity, valueExtras: NO_EXTRAS, hasValue: true };
    case "resolution":
      return { type: "resolution", id, extras, modifier: mod, label: "", value: "" };
    case "orientation":
      return { type: "enum_list", id, extras, kind: "orientation", modifier: null, labels: [], singleValue: false,
        hasValue: true };
    case "gender": case "circumcision":
      return { type: "enum_list", id, extras, kind, modifier: mod, labels: [], singleValue: false, hasValue: true };
    case "duplication": case "fileDuplication":
      return { type: "duplication", id, extras, isFile: kind === "fileDuplication", modifier: null, value: null,
        hasValue: false };
    case "phashDistance":
      return { type: "phash_distance", id, extras, modifier: mod, value: null, distance: null, hasValueObject: true,
        plainString: false, valueExtras: NO_EXTRAS };
    case "stashId": case "stashIds":
      return { type: "stash_id", id, extras, plural: kind === "stashIds", modifier: mod, endpoint: null,
        stashIds: null, listKey: null, plainString: false, hasValue: true, valueExtras: NO_EXTRAS };
    case "customFields":
      return { type: "custom_fields", id, extras, fields: [] };
    case "fingerprints":
      return { type: "fingerprints", id, extras, raw: [] };
    case "subFilter":
      return { type: "sub_filter", id, extras, filter: emptyObjectFilter(spec.nestedEntity ?? spec.entity) };
  }
}

/** Whether the criterion carries a value the server will use: a null check (IS_NULL / NOT_NULL) counts; an empty id
 *  list, an empty text, a missing number or date, an unread criterion do not. */
export function criterionHasValue(c: Criterion): boolean {
  const nullCheck = (m: CriterionModifier | null): boolean => m !== null && modifierIsNullCheck(m);
  switch (c.type) {
    case "unsupported":
      return false;
    case "string":
      return nullCheck(c.modifier) || (c.value !== null && c.value !== "");
    case "number":
      return nullCheck(c.modifier) || c.value !== null;
    case "date":
      return nullCheck(c.modifier) || (c.value !== null && c.value !== "");
    case "boolean":
      return c.modifier === "EQUALS" || c.modifier === "NOT_EQUALS";
    case "string_value":
      return c.value !== null;
    case "ids":
      return nullCheck(c.modifier) || (c.items !== null && c.items.length > 0)
        || (c.excluded !== null && c.excluded.length > 0);
    case "resolution":
      return c.value !== "";
    case "enum_list":
      return nullCheck(c.modifier) || c.labels.length > 0;
    case "duplication":
      return c.hasValue && c.value !== null && c.value !== undefined;
    case "phash_distance":
      return nullCheck(c.modifier) || (c.value !== null && c.value !== "");
    case "stash_id":
      return nullCheck(c.modifier) || c.endpoint !== null || (c.stashIds !== null && c.stashIds.length > 0);
    case "custom_fields":
      return c.fields.length > 0;
    case "fingerprints":
      return c.raw.length > 0;
    case "sub_filter":
      return c.filter.criteria.some(criterionHasValue);
  }
}
