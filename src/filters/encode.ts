/**
 * FL-01 encode.ts: writing criteria in the web UI's saved shape (what SaveFilter sends, rule F1), turning them into the
 * find query's filter input, the SaveFilter input of a saved filter, the find filter of a query, and the sort wire
 * values. Pure: no clock, no storage, no network, no browser code.
 *
 * Port of StashTV-Flutter lib/features/browse/domain/criterion.dart (every toSavedJson / toGraphQL),
 * object_filter.dart (toSavedJson, toGraphQL), saved_filter.dart (toSaveFilterInput), find_filter.dart (toSavedJson)
 * and sort.dart (sortKey, reshuffled). Interface: src/filters/api.ts.
 */

import type { FindFilterType, SaveFilterInput, SortDirectionEnum } from "../core/contract";
import type {
  Criterion, CustomFieldValue, FilterEntity, FilterInputOf, FindFilter, GraphQLFilterResult, IdLabel, ObjectFilter,
  SavedFilter, SortDirection, SortSpec,
} from "./api";
import { dartString, deepCopyJson, deepCopyMap, enumFor, filterModeOf, isPlainObject, jsonInt } from "./criteria";

// =====================================================================================================================
// Saved shape (toSavedJson)
// =====================================================================================================================

/** _withModifier (criterion.dart:203-209): the extras first, then the modifier when there is one. */
function withModifier(modifier: string | null, extras: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const out = deepCopyMap(extras);
  if (modifier !== null) out["modifier"] = modifier;
  return out;
}

/** IdLabel.toJson (criterion.dart:483-487): a missing label is written as the id. */
function idLabelJson(i: IdLabel): Record<string, unknown> {
  const out = deepCopyMap(i.extras ?? {});
  out["id"] = i.id;
  out["label"] = i.label ?? i.id;
  return out;
}

function customFieldSaved(f: CustomFieldValue): Record<string, unknown> {
  const out = deepCopyMap(f.extras);
  out["field"] = f.field;
  out["modifier"] = f.modifier;
  if (f.value !== null) out["value"] = deepCopyJson(f.value);
  return out;
}

/** One criterion in the saved (web UI) shape (criterion.dart toSavedJson of each class). */
export function criterionToSaved(c: Criterion): unknown {
  switch (c.type) {
    case "string": {
      const out = withModifier(c.modifier, c.extras);
      if (c.value !== null) out["value"] = c.value;
      return out;
    }
    case "number": case "date": {
      const out = withModifier(c.modifier, c.extras);
      if (c.hasValueObject) {
        const v = deepCopyMap(c.valueExtras);
        if (c.value !== null) v["value"] = c.value;
        if (c.value2 !== null) v["value2"] = c.value2;
        out["value"] = v;
      }
      return out;
    }
    case "boolean": {
      const out = withModifier(c.modifier, c.extras);
      out["value"] = c.savedAsString ? String(c.value) : c.value;
      return out;
    }
    case "string_value": {
      const out = withModifier(c.modifier, c.extras);
      if (c.value !== null) out["value"] = c.value;
      return out;
    }
    case "ids": {
      const out = withModifier(c.modifier, c.extras);
      if (c.listForm) {
        out["value"] = (c.items ?? []).map(idLabelJson);
        return out;
      }
      if (c.items === null && c.excluded === null && c.depth === null) {
        if (c.hasValue) out["value"] = deepCopyMap(c.valueExtras);
        return out;
      }
      const v = deepCopyMap(c.valueExtras);
      if (c.items !== null) v["items"] = c.items.map(idLabelJson);
      if (c.excluded !== null) v["excluded"] = c.excluded.map(idLabelJson);
      if (c.depth !== null) v["depth"] = c.depth;
      out["value"] = v;
      return out;
    }
    case "resolution": {
      const out = withModifier(c.modifier, c.extras);
      out["value"] = c.label;
      return out;
    }
    case "enum_list": {
      const out = withModifier(c.modifier, c.extras);
      if (c.hasValue) out["value"] = c.singleValue ? c.labels[0] : [...c.labels];
      return out;
    }
    case "duplication": {
      const out = withModifier(c.modifier, c.extras);
      if (c.hasValue) out["value"] = deepCopyJson(c.value);
      return out;
    }
    case "phash_distance": {
      const out = withModifier(c.modifier, c.extras);
      if (c.plainString) out["value"] = c.value;
      if (c.hasValueObject) {
        const v = deepCopyMap(c.valueExtras);
        if (c.value !== null) v["value"] = c.value;
        if (c.distance !== null) v["distance"] = c.distance;
        out["value"] = v;
      }
      return out;
    }
    case "stash_id": {
      const out = withModifier(c.modifier, c.extras);
      if (c.plainString) {
        out["value"] = (c.stashIds ?? [])[0];
        return out;
      }
      if (!c.hasValue) return out;
      const key = c.listKey ?? (c.stashIds === null ? null : (c.plural ? "stashIDs" : "stashID"));
      const singular = key === "stashID" || key === "stash_id";
      const v = deepCopyMap(c.valueExtras);
      if (c.endpoint !== null) v["endpoint"] = c.endpoint;
      if (key !== null) {
        v[key] = c.stashIds === null ? null
          : singular ? (c.stashIds.length === 0 ? "" : c.stashIds[0]) : [...c.stashIds];
      }
      out["value"] = v;
      return out;
    }
    case "custom_fields":
      return c.fields.map(customFieldSaved);
    case "fingerprints":
      return deepCopyJson(c.raw);
    case "sub_filter":
      return objectFilterToSaved(c.filter);
    case "unsupported":
      return deepCopyJson(c.raw);
  }
}

/** ObjectFilter.toSavedJson (object_filter.dart:76-78): one key per criterion, in criteria order (a later criterion
 *  with the same id replaces the earlier value, as a Dart map literal does). */
export function objectFilterToSaved(f: ObjectFilter): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const c of f.criteria) out[c.id] = criterionToSaved(c);
  return out;
}

// =====================================================================================================================
// Find-query input (toGraphQL)
// =====================================================================================================================

const SCENE_DUP_KEYS = ["duplicated", "distance", "phash", "url", "stash_id", "title"];
const FILE_DUP_KEYS = ["duplicated", "distance", "phash"];

/** One criterion's filter-input value, or null when it contributes nothing (criterion.dart toGraphQL of each class).
 *  Sub filters are handled by objectFilterToGraphQL. */
export function criterionToGraphQL(c: Criterion): unknown {
  switch (c.type) {
    case "string":
      return { value: c.value ?? "", modifier: c.modifier };
    case "number": {
      const conv = (n: number): number => (c.isFloat ? n : Math.trunc(n));
      const out: Record<string, unknown> = { value: conv(c.value ?? 0) };
      if (c.value2 !== null) out["value2"] = conv(c.value2);
      out["modifier"] = c.modifier;
      // Stash 0.32 tag counts take a depth (HierarchicalCountInput); pruned for an input that has none.
      if (typeof c.valueExtras["depth"] === "number") out["depth"] = c.valueExtras["depth"];
      return out;
    }
    case "date": {
      const out: Record<string, unknown> = { value: c.value ?? "" };
      if (c.value2 !== null) out["value2"] = c.value2;
      out["modifier"] = c.modifier;
      return out;
    }
    case "boolean":
      // criterion.dart:429-436 (Kotlin FilterParser.convertBoolean).
      return c.modifier === "EQUALS" ? c.value : c.modifier === "NOT_EQUALS" ? !c.value : null;
    case "string_value":
      return c.value;
    case "ids": {
      const out: Record<string, unknown> = {};
      if (c.items !== null) out["value"] = c.items.map((i) => i.id);
      out["modifier"] = c.modifier;
      if (c.hierarchical && c.depth !== null) out["depth"] = c.depth;
      if (c.excluded !== null) out["excludes"] = c.excluded.map((i) => i.id);
      return out;
    }
    case "resolution":
      return { value: c.value, modifier: c.modifier };
    case "enum_list": {
      const values = c.labels.map((l) => enumFor(c.kind, l) as string);
      if (c.kind === "orientation") return { value: values };
      if (c.kind === "gender") return { value_list: values, modifier: c.modifier ?? "INCLUDES" };
      return { value: values, modifier: c.modifier ?? "INCLUDES" };
    }
    case "duplication": {
      const v = c.value;
      if (isPlainObject(v)) {
        const out: Record<string, unknown> = {};
        for (const key of c.isFile ? FILE_DUP_KEYS : SCENE_DUP_KEYS) {
          if (!Object.prototype.hasOwnProperty.call(v, key) || v[key] === null || v[key] === undefined) continue;
          out[key] = key === "distance" ? jsonInt(v[key]) : dartString(v[key]).toLowerCase() === "true";
        }
        return out;
      }
      // `duplicated` is deprecated in v0.31.1 in favor of `phash` (criterion.dart:891-892).
      return { phash: dartString(v).toLowerCase() === "true" };
    }
    case "phash_distance": {
      const out: Record<string, unknown> = { value: c.value ?? "", modifier: c.modifier };
      if (c.distance !== null) out["distance"] = c.distance;
      return out;
    }
    case "stash_id": {
      const out: Record<string, unknown> = {};
      if (c.endpoint !== null) out["endpoint"] = c.endpoint;
      if (c.stashIds !== null) {
        if (c.plural) out["stash_ids"] = [...c.stashIds];
        else out["stash_id"] = c.stashIds.length === 0 ? "" : c.stashIds[0];
      }
      out["modifier"] = c.modifier;
      return out;
    }
    case "custom_fields":
      return c.fields.map((f) => {
        const out: Record<string, unknown> = { field: f.field };
        if (f.value !== null) out["value"] = deepCopyJson(f.value);
        out["modifier"] = f.modifier;
        return out;
      });
    case "fingerprints": {
      const out: unknown[] = [];
      for (const r of c.raw) {
        if (!isPlainObject(r)) continue;
        const item: Record<string, unknown> = { type: r["type"] ?? null, value: r["value"] ?? null };
        if (r["distance"] !== null && r["distance"] !== undefined) item["distance"] = jsonInt(r["distance"]);
        out.push(item);
      }
      return out;
    }
    case "sub_filter":
      return objectFilterToGraphQL(c.filter).input;
    case "unsupported":
      return null;
  }
}

/** ObjectFilter.toGraphQL (object_filter.dart:81-101): sub filters recurse (their skipped paths dotted under the
 *  field), a criterion whose value is null is left out and listed as skipped. */
export function objectFilterToGraphQL<E extends FilterEntity>(f: ObjectFilter & { readonly entity: E }):
  GraphQLFilterResult<FilterInputOf<E>> {
  const input: Record<string, unknown> = {};
  const skipped: string[] = [];
  for (const c of f.criteria) {
    if (c.type === "sub_filter") {
      const nested = objectFilterToGraphQL(c.filter);
      input[c.id] = nested.input;
      for (const p of nested.skipped) skipped.push(c.id + "." + p);
      continue;
    }
    const value = criterionToGraphQL(c);
    if (value === null || value === undefined) skipped.push(c.id);
    else input[c.id] = value;
  }
  return { input: input as FilterInputOf<E>, skipped };
}

// =====================================================================================================================
// Sort wire values (sort.dart)
// =====================================================================================================================

/** SortDirection.wire. */
export function sortDirectionWire(d: SortDirection): SortDirectionEnum {
  return d === "desc" ? "DESC" : "ASC";
}

/** SortSpec.sortKey (sort.dart:90-91). */
export function sortKeyWire(s: SortSpec): string {
  return s.key === "random" && s.randomSeed !== null ? "random_" + s.randomSeed : s.key;
}

/** SortSpec.randomSeedLimit (sort.dart:94). */
export const RANDOM_SEED_LIMIT = 100000000;

/** SortSpec.reshuffled (sort.dart:105-107): a random sort gets nextSeed(RANDOM_SEED_LIMIT); others unchanged. */
export function reshuffled(s: SortSpec, nextSeed: (limit: number) => number): SortSpec {
  return s.key === "random"
    ? Object.freeze({ key: s.key, direction: s.direction, randomSeed: nextSeed(RANDOM_SEED_LIMIT) })
    : s;
}

// =====================================================================================================================
// Saved filters (saved_filter.dart, find_filter.dart)
// =====================================================================================================================

const FIND_KNOWN = ["q", "page", "per_page", "sort", "direction", "__typename"];

function sortEquals(a: SortSpec | null, b: SortSpec | null): boolean {
  if (a === null || b === null) return a === b;
  return a.key === b.key && a.direction === b.direction && a.randomSeed === b.randomSeed;
}

function findFilterEquals(a: FindFilter, b: FindFilter): boolean {
  return a.q === b.q && a.page === b.page && a.perPage === b.perPage && sortEquals(a.sort, b.sort);
}

/** The saved find_filter (find_filter.dart:79-86 toSavedJson): keys of `baseRaw` this model does not hold are kept
 *  (`__typename` dropped); null fields are left out; a sort is written as its wire key and direction. */
function findFilterSaved(f: FindFilter, baseRaw: Readonly<Record<string, unknown>> | null): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (baseRaw !== null) {
    for (const k of Object.keys(baseRaw)) {
      if (!FIND_KNOWN.includes(k.toLowerCase())) out[k] = deepCopyJson(baseRaw[k]);
    }
  }
  if (f.q !== null) out["q"] = f.q;
  if (f.page !== null) out["page"] = f.page;
  if (f.perPage !== null) out["per_page"] = f.perPage;
  if (f.sort !== null) {
    out["sort"] = sortKeyWire(f.sort);
    out["direction"] = sortDirectionWire(f.sort.direction);
  }
  return out;
}

function withoutTypename(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(withoutTypename);
  if (isPlainObject(v)) {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v)) if (k !== "__typename") out[k] = withoutTypename(v[k]);
    return out;
  }
  return v;
}

/** SavedFilter.toSaveFilterInput (saved_filter.dart:107-114) for a new (`id` null) or existing filter.
 *  - mode: the base's own mode text when the base lists the same entity (keeps a legacy `MOVIES`), else the entity's.
 *  - find_filter: without `findFilter`, or with one equal to the base's, the base's stored find_filter unchanged
 *    (lossless, nulls included); a changed one is written from the model over the base's unknown keys; no base and no
 *    findFilter gives `{}` (the app writes FindFilter().toSavedJson()).
 *  - object_filter: objectFilterToSaved(filter) (rule F1).
 *  - ui_options: the base's, unchanged; left out without a base. */
export function savedFilterInput(args: {
  readonly id: string | null;
  readonly name: string;
  readonly entity: FilterEntity;
  readonly filter: ObjectFilter;
  readonly findFilter?: FindFilter | null;
  readonly base?: SavedFilter | null;
}): SaveFilterInput {
  const base = args.base ?? null;
  const rawFind = base !== null && base.raw !== null && isPlainObject(base.raw.find_filter)
    ? (base.raw.find_filter as Record<string, unknown>) : null;
  let findFilter: Record<string, unknown>;
  const given = args.findFilter ?? null;
  if (given === null || (base !== null && findFilterEquals(given, base.findFilter))) {
    findFilter = rawFind !== null ? (withoutTypename(rawFind) as Record<string, unknown>)
      : base !== null ? findFilterSaved(base.findFilter, null) : {};
  } else {
    findFilter = findFilterSaved(given, rawFind);
  }
  const mode = base !== null && base.entity === args.entity && base.modeWire !== ""
    ? base.modeWire : filterModeOf(args.entity);
  const out: SaveFilterInput = {
    mode: mode as SaveFilterInput["mode"],
    name: args.name,
    find_filter: findFilter as FindFilterType,
    object_filter: objectFilterToSaved(args.filter),
  };
  if (args.id !== null) out.id = args.id;
  if (base !== null && base.uiOptions !== null) out.ui_options = deepCopyMap(base.uiOptions);
  return out;
}

/** FindFilterType of a saved filter for a find query: its text (when not empty) and sort; page and per_page are the
 *  caller's. A random sort still without a seed is sent as plain `random` (the caller resolves it first, as the app
 *  does with withResolvedRandom). */
export function findFilterInput(f: FindFilter, page: { page: number; perPage: number }): FindFilterType {
  const out: FindFilterType = {};
  if (f.q !== null && f.q !== "") out.q = f.q;
  out.page = page.page;
  out.per_page = page.perPage;
  if (f.sort !== null) {
    out.sort = sortKeyWire(f.sort);
    out.direction = sortDirectionWire(f.sort.direction);
  }
  return out;
}
