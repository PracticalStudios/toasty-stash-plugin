/**
 * FD-11c summary.ts: BrowseStrings.criterionSummary (features/browse/ui/browse_strings.dart:356-434) as PURE functions: the
 * text that shows a criterion's value on a panel row (C-F69) and after the label on a chip (C-F65, "{label}: {value}").
 * Plus the formatters it uses: stars (:208), duration (:218), number (:239), modifier (:172), gender (:189), orientation (:199).
 *
 * The texts come from the app's string keys through `t` (src/core/strings.ts), so these functions need no registration
 * (the panel's slot `valueTextOf` is `valueTextOf` below). English number format: ICU "en" grouping with at most three
 * decimals (NumberFormat.decimalPattern) for numbers, "0.##" for stars.
 *
 * Rules (app line in brackets):
 *  - text: `{modifier} “{value}”` (curly quotes; an empty value reads “”); a null check reads the modifier alone (:362).
 *  - number: rating100 value shown as stars (value truncated to a whole rating100, /20, up to two decimals); duration as
 *    h:mm:ss or m:ss; any other as a grouped number; BETWEEN / NOT_BETWEEN read `{modifier} {from} – {to}` (:366-379).
 *  - date and timestamp: the stored text; the range form the same way (:380-390).
 *  - boolean: Yes or No by toGraphQL (EQUALS value, NOT_EQUALS the opposite); any other modifier: nothing (:391-393).
 *  - flag (string value): the text of `is_missing`; else "true" (any case) Yes, anything else No (:394-399).
 *  - names: labels (the id when a label is missing); at most two joined with ", "; more: "{two names} +{count}" where
 *    count = the rest (browseMoreNames, :400-409).
 *  - resolution: `{modifier} {label}` (:410).
 *  - gender / orientation: the table words of each saved label, joined with ", "; no labels with a modifier: the modifier
 *    alone; no modifier (orientation): the words alone (:411-428).
 *  - every other kind (unsupported, duplication, ...): nothing (the row shows no value, the chip the label alone).
 */
import { t } from "../../core/strings";
import type { StringKey } from "../../core/strings";
import type { Criterion, CriterionModifier } from "../api";
import { enumFor, modifierIsNullCheck, modifierUsesSecondValue } from "../criteria";

const MODIFIER_KEY: Readonly<Record<CriterionModifier, StringKey>> = {
  EQUALS: "browseModEquals", NOT_EQUALS: "browseModNotEquals", GREATER_THAN: "browseModGreater", LESS_THAN: "browseModLess",
  IS_NULL: "browseModIsNull", NOT_NULL: "browseModNotNull", INCLUDES_ALL: "browseModIncludesAll", INCLUDES: "browseModIncludes",
  EXCLUDES: "browseModExcludes", MATCHES_REGEX: "browseModRegex", NOT_MATCHES_REGEX: "browseModNotRegex",
  BETWEEN: "browseModBetween", NOT_BETWEEN: "browseModNotBetween",
} as Readonly<Record<CriterionModifier, StringKey>>;

/** The strings-table key of a condition's words (browse_strings.dart:172-187). */
export function modifierKey(m: CriterionModifier): StringKey {
  return MODIFIER_KEY[m];
}

/** BrowseStrings.modifier: "includes", "greater than", ... */
export function modifierWords(m: CriterionModifier): string {
  return (t as (k: StringKey) => string)(MODIFIER_KEY[m]);
}

const GENDER_KEY: Readonly<Record<string, StringKey>> = {
  MALE: "browseGenderMale", FEMALE: "browseGenderFemale", TRANSGENDER_MALE: "browseGenderTransMale",
  TRANSGENDER_FEMALE: "browseGenderTransFemale", INTERSEX: "browseGenderIntersex", NON_BINARY: "browseGenderNonBinary",
};
const ORIENT_KEY: Readonly<Record<string, StringKey>> = {
  LANDSCAPE: "browseOrientLandscape", PORTRAIT: "browseOrientPortrait", SQUARE: "browseOrientSquare",
};

/** BrowseStrings.gender (:189): the words of a wire value; an unknown value reads as itself. */
export function genderWords(wire: string): string {
  const k = GENDER_KEY[wire];
  return k === undefined ? wire : (t as (k: StringKey) => string)(k);
}
/** BrowseStrings.orientation (:199). */
export function orientationWords(wire: string): string {
  const k = ORIENT_KEY[wire];
  return k === undefined ? wire : (t as (k: StringKey) => string)(k);
}

const NUMBER_FORMAT = new Intl.NumberFormat("en", { maximumFractionDigits: 3 });
const STAR_FORMAT = new Intl.NumberFormat("en", { maximumFractionDigits: 2, minimumFractionDigits: 0, useGrouping: false });

/** BrowseStrings.number (:239): grouped, at most three decimals ("12,345.678"). */
export function numberWords(n: number): string {
  return NUMBER_FORMAT.format(n);
}
/** BrowseStrings.stars (:208): the rating100 as stars out of five, "0.##" ("4", "4.5", "3.75"). */
export function starsWords(rating100: number): string {
  return STAR_FORMAT.format(rating100 / 20);
}
/** BrowseStrings.duration (:218): seconds (rounded half away from zero, as Dart's round) as `h:mm:ss`, or `m:ss` under an hour. */
export function durationWords(seconds: number): string {
  const total = Math.sign(seconds) * Math.round(Math.abs(seconds));
  const h = Math.trunc(total / 3600);
  const m = Math.trunc((total % 3600) / 60);
  const s = total % 60;
  const two = (n: number): string => String(n).padStart(2, "0");
  return h > 0 ? String(h) + ":" + two(m) + ":" + two(s) : String(m) + ":" + two(s);
}

function withMod(m: CriterionModifier, v: string): string {
  return modifierIsNullCheck(m) ? modifierWords(m) : t("browseModValue", { modifier: modifierWords(m), value: v });
}

/** BrowseStrings.criterionSummary: the value text, or null when there is nothing to add to the field label. */
export function criterionSummary(c: Criterion): string | null {
  switch (c.type) {
    case "string":
      return withMod(c.modifier, "“" + (c.value ?? "") + "”");
    case "number": {
      const fmt = (n: number | null): string => {
        if (n === null) return "";
        if (c.id === "rating100") return starsWords(Math.trunc(n));
        if (c.id === "duration") return durationWords(n);
        return numberWords(n);
      };
      if (modifierUsesSecondValue(c.modifier)) {
        return t("browseModValue", { modifier: modifierWords(c.modifier), value: t("browseRange", { from: fmt(c.value), to: fmt(c.value2) }) });
      }
      return withMod(c.modifier, fmt(c.value));
    }
    case "date": {
      if (modifierUsesSecondValue(c.modifier)) {
        return t("browseModValue", { modifier: modifierWords(c.modifier), value: t("browseRange", { from: c.value ?? "", to: c.value2 ?? "" }) });
      }
      return withMod(c.modifier, c.value ?? "");
    }
    case "boolean": {
      // BooleanCriterion.toGraphQL (criterion.dart:432): EQUALS the value, NOT_EQUALS the opposite, else nothing.
      const v = c.modifier === "EQUALS" ? c.value : c.modifier === "NOT_EQUALS" ? !c.value : null;
      return v === null ? null : t(v ? "browseEditorYes" : "browseEditorNo");
    }
    case "string_value":
      if (c.id === "is_missing") return c.value;
      return c.value !== null && c.value.toLowerCase() === "true" ? t("browseEditorYes") : t("browseEditorNo");
    case "ids": {
      const names = (c.items ?? []).map((i) => i.label ?? i.id);
      const shown = names.length <= 2 ? names.join(", ") : t("browseMoreNames", { names: names.slice(0, 2).join(", "), count: names.length - 2 });
      const included = withMod(c.modifier, shown);
      const out = (c.excluded ?? []).map((i) => i.label ?? i.id);
      if (out.length === 0) return included;
      // Excluded names (kept by the editor, not editable in it) are told with the existing "excludes" condition word.
      const outShown = out.length <= 2 ? out.join(", ") : t("browseMoreNames", { names: out.slice(0, 2).join(", "), count: out.length - 2 });
      const outText = withMod("EXCLUDES", outShown);
      return names.length === 0 && !modifierIsNullCheck(c.modifier) ? outText : included + ", " + outText;
    }
    case "resolution":
      return withMod(c.modifier, c.label);
    case "enum_list": {
      const words = c.labels.map((l) => {
        const wire = c.kind === "circumcision" ? enumFor("circumcision", l) : enumFor(c.kind, l);
        const w = wire ?? l;
        return c.kind === "orientation" ? orientationWords(w) : c.kind === "gender" ? genderWords(w) : w;
      }).join(", ");
      if (c.labels.length === 0 && c.modifier !== null) return modifierWords(c.modifier);
      return c.modifier === null ? words : withMod(c.modifier, words);
    }
    default:
      return null;
  }
}

/** The panel's `valueTextOf` (Panel.tsx, FeedFilterPanelProps): the summary, "" when there is none. */
export function valueTextOf(c: Criterion): string {
  return criterionSummary(c) ?? "";
}
