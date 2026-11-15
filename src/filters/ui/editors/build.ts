/**
 * FD-11c editors/build.ts: the pure logic of the Feed filter window's criterion editor: what the editor holds while the person
 * types (the draft), how it starts from an existing criterion, and how it builds a criterion or says why it cannot.
 * App: features/browse/ui/criterion_editor.dart (CriterionEditorState: _prefill :145-196, _build :233-345, _changed :138-150,
 * parseDuration :672-683, isValidDate :685-699; modifier lists :113-121, default modifier :151-167).
 * FL-01 supplies the criteria, the registry, the modifier helpers and the value tables; no filter rule is written here.
 *
 * Rules (each with its app line):
 *  - Editor types: FL-01's `editorFor` (criteria_catalog.dart:127-143). Conditions: the spec's allowed conditions, none for
 *    yes / no, flag and orientation (:113-121). The first condition of a new editor: `defaultModifierOf` (:151-167).
 *  - A text editor needs a non-empty trimmed value unless the condition is a null check; its value is the trimmed text (:239-251).
 *  - A number is Dart's `num.tryParse(text.trim())` (an integer, else a decimal); a duration is `parseDuration`: `h:mm:ss`,
 *    `m:ss` or plain seconds, one to three whole non-negative parts. A range (BETWEEN, NOT_BETWEEN) needs both (:252-272).
 *    A null check stores value 0 (:255) and no second value.
 *  - A rating needs a star in each shown row (:273-285); stored as stars x 20 (:278-279).
 *  - A date is `YYYY`, `YYYY-MM` or `YYYY-MM-DD`, a real calendar date, both ends for a range (:286-297); timestamp kinds the same.
 *  - Yes / no and flag always build (:298-301); the flag's value is the text "true" or "false".
 *  - Names need at least one unless a null check (:302-315); hierarchical specs carry depth -1 (sub-items on) or 0.
 *  - Resolution needs a pick (:316-329); stored with the table's label and wire value. Gender and orientation need one unless
 *    a null check (:330-345); labels in table order; orientation has no condition.
 *  - Inline editing (:138-150): the criterion goes up only when the draft builds; a half-filled editor ("Enter a value.",
 *    "Pick at least one.") stays quiet; any other problem is shown at once.
 *  - Deviation from the app (listed in the hand-back): a number that reads as NaN or Infinity is refused ("Enter a number.");
 *    the app's own parse accepts them and its query building then throws.
 */
import type { Criterion, CriterionModifier, CriterionSpec, IdLabel } from "../../api";
import {
  GENDER_CHOICES, ORIENTATION_CHOICES, RESOLUTION_LABELS, dartDoubleTryParse, dartIntTryParse, defaultModifierOf, enumFor,
  modifierIsNullCheck, modifierUsesSecondValue, newCriterion, resolutionLabelOf,
} from "../../criteria";
import { editorFor } from "../../registry";
import type { CriterionEditorType } from "../../registry";
import { durationWords } from "../summary";

export type { CriterionEditorType };

/** The five texts an editor shows as its message (browseEditor* keys). The sixth case of the component row (a range with
 *  a missing second value) reads "Enter a number." (BF-059). */
export type EditorErrorKey =
  | "browseEditorEmptyValue" | "browseEditorInvalidNumber" | "browseEditorInvalidDuration" | "browseEditorInvalidDate"
  | "browseEditorPickRequired";

/** What the editor holds (CriterionEditorState's fields). */
export interface EditorDraft {
  readonly modifier: CriterionModifier | null;
  /** The first and second text fields (number, duration, date, text). */
  readonly v1: string;
  readonly v2: string;
  /** Yes / no and flag: the value; `any` is "no criterion" (the inline three-way control, :131, :140). */
  readonly bool: boolean;
  readonly any: boolean;
  readonly stars1: number;
  readonly stars2: number;
  readonly ids: ReadonlyArray<IdLabel>;
  readonly subItems: boolean;
  /** Resolution wire value, or null. */
  readonly resolution: string | null;
  /** Gender / orientation wire values picked. */
  readonly enums: ReadonlyArray<string>;
}

/** The conditions an editor offers: the spec's, none for yes / no, flag and orientation (:113-121). */
export function modifiersOf(spec: CriterionSpec): ReadonlyArray<CriterionModifier> {
  const type = editorFor(spec);
  if (type === "boolean" || type === "flag" || type === "orientation" || type === null) return [];
  return spec.allowedModifiers;
}

/** Dart's `n.round()` (half away from zero). */
function dartRound(n: number): number {
  return Math.sign(n) * Math.round(Math.abs(n));
}

/** Dart `num.tryParse(s.trim())`: an integer (decimal or 0x hex), else a decimal; null when unreadable. NaN and Infinity are
 *  refused (see the file header). */
export function parseNumber(s: string): number | null {
  const n = dartIntTryParse(s) ?? dartDoubleTryParse(s);
  return n === null || !Number.isFinite(n) ? null : n;
}

/** criterion_editor.dart:672-683: `h:mm:ss`, `m:ss` or plain seconds to seconds; null when unreadable (empty, more than three
 *  parts, a part that is not a whole number, a negative part). */
export function parseDuration(raw: string): number | null {
  const s = raw.trim();
  if (s === "") return null;
  const parts = s.split(":");
  if (parts.length > 3) return null;
  let total = 0;
  for (const p of parts) {
    const n = dartIntTryParse(p.trim());
    if (n === null || n < 0) return null;
    total = total * 60 + n;
  }
  return total;
}

/** criterion_editor.dart:685-699: `YYYY`, `YYYY-MM` or `YYYY-MM-DD`, a real calendar date. */
export function isValidDate(s: string): boolean {
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(s);
  if (m === null) return false;
  const y = parseInt(m[1], 10);
  const mo = m[2] === undefined ? 1 : parseInt(m[2], 10);
  const d = m[3] === undefined ? 1 : parseInt(m[3], 10);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const dim = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
  return d <= dim;
}

/** The characters a number field takes: digits, minus, plus and the decimal point (the app's numeric keyboard, signed and
 *  decimal). A change with any other character is refused and the old text stays (a paste of other text). */
export function numberFieldAccepts(v: string): boolean {
  return /^[0-9+\-.]*$/.test(v);
}

/** CriterionEditorState.initState + _prefill (:130-196): the draft of an editor opened on `existing` (null: a new one). `inline`
 *  is always true in the panel (the Any choice of yes / no starts selected when nothing exists). */
export function draftOf(spec: CriterionSpec, existing: Criterion | null): EditorDraft {
  const type = editorFor(spec);
  const mods = modifiersOf(spec);
  let modifier: CriterionModifier | null = mods.length === 0 ? null : defaultModifierOf(spec);
  let v1 = "";
  let v2 = "";
  let bool = true;
  let stars1 = 0;
  let stars2 = 0;
  let ids: ReadonlyArray<IdLabel> = [];
  let subItems = false;
  let resolution: string | null = null;
  let enums: string[] = [];
  const c = existing;
  if (c !== null) {
    switch (c.type) {
      case "string":
        modifier = c.modifier;
        v1 = c.value ?? "";
        break;
      case "number":
        modifier = c.modifier;
        if (type === "rating") {
          stars1 = dartRound((c.value ?? 0) / 20);
          stars2 = dartRound((c.value2 ?? 0) / 20);
        } else if (type === "duration") {
          v1 = c.value === null ? "" : durationWords(c.value);
          v2 = c.value2 === null ? "" : durationWords(c.value2);
        } else {
          v1 = c.value === null ? "" : String(c.value);
          v2 = c.value2 === null ? "" : String(c.value2);
        }
        break;
      case "date":
        modifier = c.modifier;
        v1 = c.value ?? "";
        v2 = c.value2 ?? "";
        break;
      case "boolean":
        // BooleanCriterion.toGraphQL: EQUALS the value, NOT_EQUALS the opposite, else true
        bool = c.modifier === "EQUALS" ? c.value : c.modifier === "NOT_EQUALS" ? !c.value : true;
        break;
      case "string_value":
        bool = c.value !== null && c.value.toLowerCase() === "true";
        break;
      case "ids":
        modifier = c.modifier;
        ids = c.items ?? [];
        subItems = c.depth !== null && c.depth !== 0;
        break;
      case "resolution":
        modifier = c.modifier;
        resolution = c.value === "" ? null : c.value;
        break;
      case "enum_list":
        if (c.modifier !== null) modifier = c.modifier;
        enums = c.labels.map((l) => enumFor(c.kind, l)).filter((w): w is string => w !== null);
        break;
      default:
        break;
    }
    if (modifier !== null && !mods.includes(modifier)) modifier = mods.length === 0 ? null : defaultModifierOf(spec);
  }
  return { modifier, v1, v2, bool, any: c === null, stars1, stars2, ids, subItems, resolution, enums };
}

/** The result of `buildCriterion`: the criterion, or the reason there is none (exactly one is non-null). */
export interface BuildResult {
  readonly criterion: Criterion | null;
  readonly error: EditorErrorKey | null;
}

/** CriterionEditorState._build (:233-345). Starts from FL-01's `newCriterion` so every field of the shape is present. */
export function buildCriterion(spec: CriterionSpec, d: EditorDraft, existing: Criterion | null = null): BuildResult {
  const r = buildFresh(spec, d);
  if (r.criterion === null || existing === null) return r;
  return { criterion: carryOver(spec, d, existing, r.criterion), error: null };
}

/** The plugin's rule for the user's own Stash data: WHAT THE USER DID NOT EDIT IS KEPT. When an existing criterion is edited,
 *  the result is the existing criterion with ONLY the fields this editor shows replaced by the built ones: every extra key
 *  (criterion extras, value extras, list form, ...) stays; names keep `excluded` (minus an id now picked as included: the
 *  user's explicit pick wins); depth is replaced only when the include-sub-items switch was toggled; a number, duration or
 *  rating value is replaced only when its field was changed. Unlike the app's `_build`, which builds anew. */
function carryOver(spec: CriterionSpec, d: EditorDraft, old: Criterion, built: Criterion): Criterion {
  if (old.type !== built.type || old.id !== built.id) return built;
  const init = draftOf(spec, old);
  const type = editorFor(spec);
  const m = d.modifier;
  const needsValue = !(m !== null && modifierIsNullCheck(m));
  const needsSecond = m !== null && modifierUsesSecondValue(m);
  if (old.type === "number" && built.type === "number") {
    const rating = type === "rating";
    const same1 = rating ? d.stars1 === init.stars1 : d.v1 === init.v1;
    const same2 = rating ? d.stars2 === init.stars2 : d.v2 === init.v2;
    return {
      ...old, modifier: built.modifier,
      value: needsValue && same1 ? old.value : built.value,
      value2: same2 && old.value2 !== null ? old.value2 : built.value2, // also under a single-value condition, where the field is not shown: a stored second value the user never saw is not ours to erase
    };
  }
  if (old.type === "ids" && built.type === "ids") {
    const picked = new Set((built.items ?? []).map((i) => i.id));
    const excluded = old.excluded === null ? null : old.excluded.filter((i) => !picked.has(i.id));
    const depth = !built.hierarchical || d.subItems === init.subItems ? old.depth : built.depth;
    return { ...old, modifier: built.modifier, items: built.items, excluded, depth };
  }
  if (old.type === "enum_list" && built.type === "enum_list") {
    const unknown = old.labels.filter((l) => enumFor(old.kind, l) === null);
    return { ...old, modifier: built.modifier, labels: [...built.labels, ...unknown] };
  }
  if (old.type === "string" && built.type === "string") return { ...old, modifier: built.modifier, value: built.value };
  if (old.type === "date" && built.type === "date") return { ...old, modifier: built.modifier, value: built.value, value2: built.value2 };
  if (old.type === "boolean" && built.type === "boolean") return { ...old, modifier: built.modifier, value: built.value };
  if (old.type === "string_value" && built.type === "string_value") return { ...old, modifier: built.modifier, value: built.value };
  if (old.type === "resolution" && built.type === "resolution") return { ...old, modifier: built.modifier, label: built.label, value: built.value };
  return built;
}

function buildFresh(spec: CriterionSpec, d: EditorDraft): BuildResult {
  const type = editorFor(spec);
  const m = d.modifier;
  const needsValue = !(m !== null && modifierIsNullCheck(m));
  const needsSecond = m !== null && modifierUsesSecondValue(m);
  const base = newCriterion(spec);
  const ok = (criterion: Criterion): BuildResult => ({ criterion, error: null });
  const bad = (error: EditorErrorKey): BuildResult => ({ criterion: null, error });
  switch (type) {
    case "text": {
      if (needsValue && d.v1.trim() === "") return bad("browseEditorEmptyValue");
      return ok({ ...base, type: "string", modifier: m ?? "EQUALS", value: needsValue ? d.v1.trim() : null } as Criterion);
    }
    case "number":
    case "duration": {
      const isDuration = type === "duration";
      const parse = (s: string): number | null => (isDuration ? parseDuration(s) : parseNumber(s));
      const a = needsValue ? parse(d.v1) : 0;
      const b = needsSecond ? parse(d.v2) : null;
      if (a === null || (needsSecond && b === null)) return bad(isDuration ? "browseEditorInvalidDuration" : "browseEditorInvalidNumber");
      return ok({ ...base, type: "number", isFloat: spec.kind === "float", modifier: m ?? "EQUALS", value: a, value2: b } as Criterion);
    }
    case "rating": {
      if (needsValue && (d.stars1 === 0 || (needsSecond && d.stars2 === 0))) return bad("browseEditorEmptyValue");
      return ok({ ...base, type: "number", isFloat: false, modifier: m ?? "EQUALS", value: d.stars1 * 20, value2: needsSecond ? d.stars2 * 20 : null } as Criterion);
    }
    case "date": {
      const a = d.v1.trim();
      const b = d.v2.trim();
      if (needsValue && (!isValidDate(a) || (needsSecond && !isValidDate(b)))) return bad("browseEditorInvalidDate");
      return ok({
        ...base, type: "date", isTimestamp: spec.kind === "timestamp", modifier: m ?? "EQUALS",
        value: needsValue ? a : null, value2: needsSecond ? b : null,
      } as Criterion);
    }
    case "boolean":
      return ok({ ...base, type: "boolean", modifier: "EQUALS", value: d.bool, savedAsString: true } as Criterion);
    case "flag":
      return ok({ ...base, type: "string_value", modifier: "EQUALS", value: d.bool ? "true" : "false" } as Criterion);
    case "ids": {
      if (needsValue && d.ids.length === 0) return bad("browseEditorPickRequired");
      const hierarchical = spec.kind === "hierarchicalMultiId";
      return ok({
        ...base, type: "ids", hierarchical, modifier: m ?? "INCLUDES", items: needsValue ? d.ids.slice() : null,
        depth: hierarchical ? (d.subItems ? -1 : 0) : null, targetEntity: spec.targetEntity,
      } as Criterion);
    }
    case "resolution": {
      const r = d.resolution;
      if (r === null) return bad("browseEditorPickRequired");
      return ok({ ...base, type: "resolution", modifier: m ?? "EQUALS", label: resolutionLabelOf(r) ?? r, value: r } as Criterion);
    }
    case "gender":
    case "orientation": {
      const gender = type === "gender";
      if (needsValue && d.enums.length === 0) return bad("browseEditorPickRequired");
      const choices = gender ? GENDER_CHOICES : ORIENTATION_CHOICES;
      const labels = choices.filter(([wire]) => needsValue && d.enums.includes(wire)).map(([, label]) => label);
      return ok({ ...base, type: "enum_list", kind: gender ? "gender" : "orientation", modifier: gender ? m : null, labels } as Criterion);
    }
    default:
      return bad("browseEditorEmptyValue");
  }
}

/** The inline editor's quiet cases (:138-150): a half-filled editor shows no message. */
export function isQuietError(e: EditorErrorKey | null): boolean {
  return e === "browseEditorEmptyValue" || e === "browseEditorPickRequired";
}

/** The message an inline edit shows: nothing for a quiet case, else the error. */
export function shownError(e: EditorErrorKey | null): EditorErrorKey | null {
  return isQuietError(e) ? null : e;
}

/** The choices of the single-choice resolution chips: wire value and label (criteria_catalog.dart:184-200). */
export const RESOLUTION_CHOICES: ReadonlyArray<readonly [string, string]> = RESOLUTION_LABELS;
