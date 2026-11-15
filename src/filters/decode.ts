/**
 * FL-01 decode.ts: reading Stash's saved filters (the web UI's saved shape, rule F1) into criteria, and reading a sort.
 * Never throws (rule F2): a field the registry does not know, or a value this model cannot read, becomes an
 * `unsupported` criterion that keeps its raw JSON. Pure: no clock, no storage, no network, no browser code.
 *
 * Port of StashTV-Flutter lib/features/browse/domain/criterion.dart (Criterion.parse and every `_parse`),
 * object_filter.dart (ObjectFilter.parse), saved_filter.dart (SavedFilter.parse), find_filter.dart (FindFilter.parse,
 * sortSpec) and sort.dart (SortDirection.fromWire, SortSpec.parse). Interface: src/filters/api.ts.
 */

import type { SavedFilterFieldsFields, SortDirectionEnum } from "../core/contract";
import type {
  Criterion, CriterionModifier, CriterionSpec, CustomFieldValue, FilterEntity, FindFilter, IdLabel, ObjectFilter,
  SavedFilter, SavedCriterionJson, SortDirection, SortSpec,
} from "./api";
import {
  dartIntTryParse, dartString, dartStringOrNull, deepCopyJson, deepCopyMap, enumFor, extraKeys, filterEntityOfMode,
  getCaseInsensitive, isPlainObject, jsonInt, jsonNum, makeObjectFilter, modifierFromWire, resolutionEnumFor,
  supportsLogicalOperators,
} from "./criteria";
import { criterionSpec } from "./registry";

/** The app's FormatException: caught per criterion and turned into an unsupported criterion. */
class ParseError extends Error {}

function fail(message: string): never {
  throw new ParseError(message);
}

/** _map (criterion.dart:183-186). */
function asMap(raw: unknown): Record<string, unknown> {
  if (isPlainObject(raw)) return raw;
  return fail("Expected an object");
}

/** _modifier (criterion.dart:188-200): a missing (or null) modifier fails when required; an unknown one always fails. */
function readModifier(map: Record<string, unknown>, required: boolean): CriterionModifier | null {
  const raw = map["modifier"];
  if (raw === null || raw === undefined) {
    if (required) fail("Missing modifier");
    return null;
  }
  const m = modifierFromWire(raw);
  if (m === null) fail("Unknown modifier " + dartString(raw));
  return m;
}

function unsupported(id: string, raw: unknown, reason: string): Criterion {
  return Object.freeze({ type: "unsupported", id, extras: Object.freeze({}), raw: deepCopyJson(raw), reason });
}

/** _guard (criterion.dart:65-71). The app catches FormatException only; here any error becomes unsupported, so
 *  parsing never throws (F2). */
function guard(id: string, raw: unknown, body: () => Criterion): Criterion {
  try {
    return body();
  } catch (e) {
    return unsupported(id, raw, e instanceof Error ? e.message : String(e));
  }
}

/** Criterion.parse (criterion.dart:38-63). */
export function parseCriterion(entity: FilterEntity, id: string, raw: SavedCriterionJson): Criterion {
  if (id === "AND" || id === "OR" || id === "NOT") {
    if (!supportsLogicalOperators(entity)) return unsupported(id, raw, "filter of " + entity + " has no " + id);
    return guard(id, raw, () => Object.freeze({
      type: "sub_filter", id, extras: Object.freeze({}), filter: parseObjectFilter(entity, asMap(raw)),
    }));
  }
  const spec = criterionSpec(entity, id);
  if (spec === null) return unsupported(id, raw, "Not a field of the " + entity + " filter in Stash v0.31.1");
  return guard(id, raw, () => Object.freeze(parseKnown(spec, raw)));
}

/** ObjectFilter.parse (object_filter.dart:24-32): null gives an empty filter; keys in the map's order. */
export function parseObjectFilter(entity: FilterEntity, json: Readonly<Record<string, unknown>> | null):
  ObjectFilter {
  if (json === null || json === undefined) return makeObjectFilter(entity, []);
  return makeObjectFilter(entity, Object.keys(json).map((k) => parseCriterion(entity, k, json[k])));
}

/** _needsModifier (criterion.dart:176-181). */
function needsModifier(spec: CriterionSpec): boolean {
  return !(spec.kind === "orientation" || spec.kind === "duplication" || spec.kind === "fileDuplication");
}

/** _parseKnown (criterion.dart:73-174). */
function parseKnown(spec: CriterionSpec, raw: unknown): Criterion {
  const id = spec.id;
  switch (spec.kind) {
    case "customFields": {
      if (!Array.isArray(raw)) fail("Expected a list");
      return { type: "custom_fields", id, extras: {}, fields: raw.map(parseCustomField) };
    }
    case "fingerprints":
      if (!Array.isArray(raw)) fail("Expected a list");
      return { type: "fingerprints", id, extras: {}, raw: deepCopyJson(raw) as unknown[] };
    case "subFilter":
      return { type: "sub_filter", id, extras: {}, filter: parseObjectFilter(spec.nestedEntity ?? spec.entity, asMap(raw)) };
    default:
      break;
  }
  const map = asMap(raw);
  const modifier = readModifier(map, needsModifier(spec));
  const extras = extraKeys(map, ["modifier", "value"]);
  const value = map["value"];
  const hasValue = Object.prototype.hasOwnProperty.call(map, "value");
  const m = modifier as CriterionModifier;
  switch (spec.kind) {
    case "string":
      return { type: "string", id, extras, modifier: m, value: dartStringOrNull(value) };
    case "integer": case "float":
      return parseNumber(id, spec.kind === "float", m, value, extras);
    case "date": case "timestamp":
      return parseDate(id, spec.kind === "timestamp", m, value, extras);
    case "boolean":
      // criterion.dart:394-414: a bool is kept; any other value is true only for "true" in any case (Kotlin
      // String?.toBoolean()), and is written back as text.
      return {
        type: "boolean", id, extras, modifier: m,
        value: typeof value === "boolean" ? value : (value === null || value === undefined ? false
          : dartString(value).toLowerCase() === "true"),
        savedAsString: typeof value !== "boolean",
      };
    case "stringFlag": case "isMissing":
      return { type: "string_value", id, extras, modifier: m, value: dartStringOrNull(value) };
    case "multiId": case "hierarchicalMultiId":
      return parseIds(spec, m, value, hasValue, extras);
    case "resolution": {
      const label = value === null || value === undefined ? "" : dartString(value);
      const wire = resolutionEnumFor(label);
      if (wire === null) fail("Unknown resolution \"" + label + "\"");
      return { type: "resolution", id, extras, modifier: m, label, value: wire };
    }
    case "orientation": case "gender": case "circumcision":
      return parseEnumList(id, spec.kind, modifier, value, hasValue, extras);
    case "duplication": case "fileDuplication":
      if (value !== null && value !== undefined && !isPlainObject(value) && typeof value !== "string"
        && typeof value !== "boolean") {
        fail("Bad duplication value");
      }
      return {
        type: "duplication", id, extras, isFile: spec.kind === "fileDuplication", modifier,
        value: value === undefined ? null : deepCopyJson(value), hasValue,
      };
    case "phashDistance":
      return parsePhash(id, m, value, extras);
    case "stashId": case "stashIds":
      return parseStashId(id, spec.kind === "stashIds", m, value, hasValue, extras);
    default:
      return fail("Unhandled kind " + spec.kind);
  }
}

/** NumberCriterion._parse (criterion.dart:250-282). */
function parseNumber(id: string, isFloat: boolean, modifier: CriterionModifier, value: unknown,
  extras: Record<string, unknown>): Criterion {
  if (value === null || value === undefined) {
    return { type: "number", id, extras, isFloat, modifier, value: null, value2: null, valueExtras: {},
      hasValueObject: false };
  }
  if (!isPlainObject(value)) fail("Expected a number range");
  const n1 = jsonNum(value["value"]);
  const n2 = jsonNum(value["value2"]);
  if (value["value"] !== null && value["value"] !== undefined && n1 === null) {
    fail("Not a number: " + dartString(value["value"]));
  }
  return { type: "number", id, extras, isFloat, modifier, value: n1, value2: n2,
    valueExtras: extraKeys(value, ["value", "value2"]), hasValueObject: true };
}

/** DateCriterion._parse (criterion.dart:329-356). */
function parseDate(id: string, isTimestamp: boolean, modifier: CriterionModifier, value: unknown,
  extras: Record<string, unknown>): Criterion {
  if (value === null || value === undefined) {
    return { type: "date", id, extras, isTimestamp, modifier, value: null, value2: null, valueExtras: {},
      hasValueObject: false };
  }
  if (!isPlainObject(value)) fail("Expected a date range");
  return { type: "date", id, extras, isTimestamp, modifier, value: dartStringOrNull(value["value"]),
    value2: dartStringOrNull(value["value2"]), valueExtras: extraKeys(value, ["value", "value2"]),
    hasValueObject: true };
}

/** IdLabel.parse (criterion.dart:469-481). */
function parseIdLabel(raw: unknown): IdLabel {
  if (isPlainObject(raw)) {
    const id = raw["id"];
    if (id === null || id === undefined) fail("Item without id");
    return Object.freeze({ id: dartString(id), label: dartStringOrNull(raw["label"]),
      extras: extraKeys(raw, ["id", "label"]) });
  }
  if (typeof raw === "string" || typeof raw === "number") return Object.freeze({ id: dartString(raw), label: null, extras: {} });
  return fail("Bad id item");
}

function idList(v: unknown): IdLabel[] | null {
  if (v === null || v === undefined) return null;
  if (!Array.isArray(v)) fail("Expected an id list");
  return v.map(parseIdLabel);
}

/** IdsCriterion._parse (criterion.dart:517-567). */
function parseIds(spec: CriterionSpec, modifier: CriterionModifier, value: unknown, hasValue: boolean,
  extras: Record<string, unknown>): Criterion {
  const hierarchical = spec.kind === "hierarchicalMultiId";
  const base = { type: "ids" as const, id: spec.id, extras, hierarchical, modifier, targetEntity: spec.targetEntity };
  if (Array.isArray(value)) {
    return { ...base, items: idList(value), excluded: null, depth: null, listForm: true, valueExtras: {},
      hasValue: true };
  }
  if (value === null || value === undefined) {
    return { ...base, items: null, excluded: null, depth: null, listForm: false, valueExtras: {}, hasValue };
  }
  if (!isPlainObject(value)) fail("Expected an id object");
  return { ...base, items: idList(value["items"]), excluded: idList(value["excluded"]), depth: jsonInt(value["depth"]),
    listForm: false, valueExtras: extraKeys(value, ["items", "excluded", "depth"]), hasValue: true };
}

/** EnumListCriterion._parse (criterion.dart:729-764). */
function parseEnumList(id: string, kind: "orientation" | "gender" | "circumcision", modifier: CriterionModifier | null,
  value: unknown, hasValue: boolean, extras: Record<string, unknown>): Criterion {
  let labels: string[];
  let single = false;
  if (Array.isArray(value)) {
    labels = value.filter((v) => v !== null && v !== undefined).map(dartString);
  } else if (value !== null && value !== undefined) {
    labels = [dartString(value)];
    single = true;
  } else {
    labels = [];
  }
  for (const l of labels) if (enumFor(kind, l) === null) fail("Unknown " + kind + " value \"" + l + "\"");
  return { type: "enum_list", id, extras, kind, modifier, labels, singleValue: single, hasValue };
}

/** PhashDistanceCriterion._parse (criterion.dart:910-944). */
function parsePhash(id: string, modifier: CriterionModifier, value: unknown, extras: Record<string, unknown>):
  Criterion {
  const base = { type: "phash_distance" as const, id, extras, modifier };
  if (value === null || value === undefined) {
    return { ...base, value: null, distance: null, hasValueObject: false, plainString: false, valueExtras: {} };
  }
  if (typeof value === "string") {
    return { ...base, value, distance: null, hasValueObject: false, plainString: true, valueExtras: {} };
  }
  if (!isPlainObject(value)) fail("Bad phash value");
  return { ...base, value: dartStringOrNull(value["value"]), distance: jsonInt(value["distance"]),
    hasValueObject: true, plainString: false, valueExtras: extraKeys(value, ["value", "distance"]) };
}

/** StashIdCriterion._parse (criterion.dart:997-1052). */
function parseStashId(id: string, plural: boolean, modifier: CriterionModifier, value: unknown, hasValue: boolean,
  extras: Record<string, unknown>): Criterion {
  const base = { type: "stash_id" as const, id, extras, plural, modifier };
  if (value === null || value === undefined) {
    return { ...base, endpoint: null, stashIds: null, listKey: null, plainString: false, hasValue, valueExtras: {} };
  }
  if (typeof value === "string") {
    return { ...base, endpoint: null, stashIds: [value], listKey: null, plainString: true, hasValue: true,
      valueExtras: {} };
  }
  if (!isPlainObject(value)) fail("Bad stash id value");
  let listKey: string | null = null;
  let ids: string[] | null = null;
  for (const key of ["stashIDs", "stash_ids", "stashID", "stash_id"]) {
    if (!Object.prototype.hasOwnProperty.call(value, key)) continue;
    listKey = key;
    const r = value[key];
    if (Array.isArray(r)) ids = r.filter((i) => i !== null && i !== undefined).map(dartString);
    else if (r !== null && r !== undefined) ids = [dartString(r)];
    break;
  }
  return { ...base, endpoint: dartStringOrNull(value["endpoint"]), stashIds: ids, listKey, plainString: false,
    hasValue: true, valueExtras: extraKeys(value, listKey === null ? ["endpoint"] : ["endpoint", listKey]) };
}

/** CustomFieldValue.parse (criterion.dart:1109-1126). */
function parseCustomField(raw: unknown): CustomFieldValue {
  if (!isPlainObject(raw)) fail("Bad custom field");
  const field = raw["field"];
  const modifier = modifierFromWire(raw["modifier"]);
  if (field === null || field === undefined || modifier === null) fail("Custom field needs field and modifier");
  const value = raw["value"];
  if (value !== null && value !== undefined && !Array.isArray(value)) fail("Custom field value must be a list");
  return Object.freeze({
    field: dartString(field), modifier,
    value: value === null || value === undefined ? null : (deepCopyJson(value) as unknown[]),
    extras: extraKeys(raw, ["field", "modifier", "value"]),
  });
}

// =====================================================================================================================
// Sort (sort.dart) and find_filter (find_filter.dart)
// =====================================================================================================================

/** SortDirection.fromWire (sort.dart:14-21): exact "ASC" / "DESC", else null. */
export function sortDirectionFromWire(v: unknown): SortDirection | null {
  if (v === "ASC") return "asc";
  if (v === "DESC") return "desc";
  return null;
}

/** SortSpec.parse (sort.dart:62-78): a sort starting with "random" is the random key; with useRandomSeed (default
 *  true) and a "_" in it, the seed is int.tryParse of the text after the first "_" up to the next "_" (null when not
 *  a number). A missing or unknown direction is ascending. */
export function parseSortSpec(sort: string, direction: SortDirectionEnum | null,
  opts?: { useRandomSeed?: boolean }): SortSpec {
  const dir = sortDirectionFromWire(direction) ?? "asc";
  const useRandomSeed = opts?.useRandomSeed ?? true;
  if (sort.startsWith("random")) {
    let seed: number | null = null;
    if (useRandomSeed && sort.includes("_")) seed = dartIntTryParse(sort.split("_")[1]);
    return Object.freeze({ key: "random", direction: dir, randomSeed: seed });
  }
  return Object.freeze({ key: sort, direction: dir, randomSeed: null });
}

/** FindFilter.parse + sortSpec (find_filter.dart:16-31, 58-66): keys matched ignoring case; a blank sort is none. */
export function parseFindFilter(json: Readonly<Record<string, unknown>> | null,
  opts?: { useRandomSeed?: boolean }): FindFilter {
  if (json === null) return Object.freeze({ q: null, page: null, perPage: null, sort: null });
  const sortRaw = dartStringOrNull(getCaseInsensitive(json, "sort"));
  const dirRaw = dartStringOrNull(getCaseInsensitive(json, "direction"));
  const sort = sortRaw === null || sortRaw.trim() === "" ? null
    : parseSortSpec(sortRaw, sortDirectionFromWire(dirRaw) === null ? null : (dirRaw as SortDirectionEnum), opts);
  return Object.freeze({
    q: dartStringOrNull(getCaseInsensitive(json, "q")),
    page: jsonInt(getCaseInsensitive(json, "page")),
    perPage: jsonInt(getCaseInsensitive(json, "per_page")),
    sort,
  });
}

/** SavedFilter.parse (saved_filter.dart:26-55). An unknown mode gives entity and objectFilter null; `raw` is a deep
 *  copy of the whole object, the source of every key the model does not hold (lossless writes, encode.ts). */
export function parseSavedFilter(fields: SavedFilterFieldsFields): SavedFilter {
  const json = fields as unknown as Record<string, unknown>;
  const modeWire = dartStringOrNull(json["mode"]) ?? "";
  const entity = filterEntityOfMode(modeWire);
  const of = json["object_filter"];
  const ff = json["find_filter"];
  const ui = json["ui_options"];
  return Object.freeze({
    id: dartStringOrNull(json["id"]),
    modeWire,
    entity,
    name: dartStringOrNull(json["name"]) ?? "",
    findFilter: parseFindFilter(isPlainObject(ff) ? ff : null),
    objectFilter: entity === null ? null : parseObjectFilter(entity, isPlainObject(of) ? of : null),
    uiOptions: isPlainObject(ui) ? deepCopyMap(ui) : null,
    raw: deepCopyJson(fields) as SavedFilterFieldsFields,
  });
}
