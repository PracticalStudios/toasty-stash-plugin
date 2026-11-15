/**
 * RL-02 picks.ts: what the Reels Filter window narrows by, and the Stash filter those picks make (app:
 * lib/features/reels/domain/reels_picks.dart and reels_picks_query.dart; interface: src/reels/types.ts "Picks").
 * Pure; the clock comes in as `nowMs`. Values are imported from the filter leaf files only (seam rule S18); every
 * criterion is built with the filter piece's own shapes, never by hand into a request.
 */
import type { Criterion, CriterionModifier, IdLabel, ObjectFilter } from "../filters/api";
import { criterionOf, makeObjectFilter, resolutionLabelOf, withCriterion } from "../filters/criteria";
import type {
  ReelsFlag, ReelsLength, ReelsMatch, ReelsPickKind, ReelsPicks, ReelsRating, ReelsResolution, ReelsResolutionMatch,
  ReelsResolutionSize,
} from "./types";
import { REELS_PICKS_NONE } from "./constants";

// ---------------------------------------------------------------------------------------------------------------------
// Constants (reels_picks.dart)
// ---------------------------------------------------------------------------------------------------------------------

/** The kinds of pick in the window's order. */
export const REELS_PICK_KINDS: ReadonlyArray<ReelsPickKind> = Object.freeze(["performer", "studio", "tag", "group"]);
/** ReelsPickKind.field: the SceneFilterType field and the stored key. */
export const REELS_PICK_FIELD: Readonly<Record<ReelsPickKind, "performers" | "studios" | "tags" | "groups">> =
  Object.freeze({ performer: "performers", studio: "studios", tag: "tags", group: "groups" });
/** ReelsPickKind.hierarchical: studio, tag, group send HierarchicalMultiCriterionInput (depth 0). */
const HIERARCHICAL: Readonly<Record<ReelsPickKind, boolean>> =
  Object.freeze({ performer: false, studio: true, tag: true, group: true });
const KIND_ENTITY = Object.freeze({ performer: "performer", studio: "studio", tag: "tag", group: "group" } as const);
/** ReelsMatch.modifier. */
const MATCH_MODIFIER: Readonly<Record<ReelsMatch, CriterionModifier>> =
  Object.freeze({ includes: "INCLUDES", includesAll: "INCLUDES_ALL", excludes: "EXCLUDES" });
const ALL_MATCHES: ReadonlyArray<ReelsMatch> = Object.freeze(["includes", "includesAll", "excludes"]);
/** Stored key of the titles and of their condition. */
export const REELS_TITLES_FIELD = "titles";

export const REELS_LENGTH_PRESETS: ReadonlyArray<number> = Object.freeze([30, 60, 90, 180]);

const size = (wire: string, label: string, min: number, max: number, usual = false): ReelsResolutionSize =>
  Object.freeze({ wire, label, min, max, usual });
/** ReelsResolutionSize.all: every size in Stash's order (4K and 1920p overlap). */
export const REELS_RESOLUTION_SIZES: ReadonlyArray<ReelsResolutionSize> = Object.freeze([
  size("VERY_LOW", "144p", 144, 239),
  size("LOW", "240p", 240, 359),
  size("R360P", "360p", 360, 479, true),
  size("STANDARD", "480p", 480, 539, true),
  size("WEB_HD", "540p", 540, 719),
  size("STANDARD_HD", "720p", 720, 1079, true),
  size("FULL_HD", "1080p", 1080, 1439, true),
  size("QUAD_HD", "1440p", 1440, 1919, true),
  size("VR_HD", "1920p", 1920, 2159),
  size("FOUR_K", "4K", 1920, 2559, true),
  size("FIVE_K", "5K", 2560, 2999),
  size("SIX_K", "6K", 3000, 3583),
  size("SEVEN_K", "7K", 3584, 3839),
  size("EIGHT_K", "8K", 3840, 6143),
  size("HUGE", "Huge", 6144, 9999),
]);

const RESOLUTION_MATCH_WIRE: Readonly<Record<ReelsResolutionMatch, string>> =
  Object.freeze({ atLeast: "AT_LEAST", equals: "EQUALS", notEquals: "NOT_EQUALS", lessThan: "LESS_THAN" });

/** ReelsRating.modifiers: the conditions offered. */
export const REELS_RATING_MODIFIERS: ReadonlyArray<CriterionModifier> =
  Object.freeze(["GREATER_THAN", "EQUALS", "LESS_THAN"]);

export const REELS_FLAGS: ReadonlyArray<ReelsFlag> =
  Object.freeze(["favoritePerformer", "hasMarkers", "interactive", "organized"]);
export const REELS_FLAG_FIELD: Readonly<Record<ReelsFlag, string>> = Object.freeze({
  favoritePerformer: "performer_favorite", hasMarkers: "has_markers", interactive: "interactive", organized: "organized",
});
export const REELS_ORIENTATIONS: ReadonlyArray<"PORTRAIT" | "LANDSCAPE" | "SQUARE"> =
  Object.freeze(["PORTRAIT", "LANDSCAPE", "SQUARE"]);
export const REELS_RECENT_CHOICES: ReadonlyArray<number> = Object.freeze([7, 30, 90]);

/** ReelsResolutionSize.of. */
export function reelsResolutionSizeOf(wire: unknown): ReelsResolutionSize | null {
  return REELS_RESOLUTION_SIZES.find((s) => s.wire === wire) ?? null;
}
/** ReelsResolutionSize.below: the size whose range ends right under this one's start; null for 144p. */
export function reelsResolutionBelow(s: ReelsResolutionSize): ReelsResolutionSize | null {
  return REELS_RESOLUTION_SIZES.find((x) => x.max === s.min - 1) ?? null;
}
/** ReelsRating.stars. */
export function reelsRatingStars(r: ReelsRating): number {
  return Math.round(r.value100 / 20);
}

/** The conditions a kind offers: performers and tags all three; studios and groups includes / excludes. */
export function reelsMatchesOf(kind: ReelsPickKind): ReadonlyArray<ReelsMatch> {
  return kind === "performer" || kind === "tag" ? ALL_MATCHES : Object.freeze<ReelsMatch[]>(["includes", "excludes"]);
}

// ---------------------------------------------------------------------------------------------------------------------
// ReelsPicks (reels_picks.dart)
// ---------------------------------------------------------------------------------------------------------------------

function lengthIsEmpty(l: ReelsLength): boolean {
  return l.under == null && l.min == null && l.max == null;
}

/** ReelsPicks.isEmpty: nothing narrows the list (conditions alone narrow nothing). */
export function reelsPicksIsEmpty(p: ReelsPicks): boolean {
  return p.titles.length === 0 && p.performers.length === 0 && p.studios.length === 0 && p.groups.length === 0
    && p.tags.length === 0 && (p.length === null || lengthIsEmpty(p.length)) && p.orientation === null
    && p.recentDays === null && !p.favorites && !p.unwatched && p.rating === null
    && Object.keys(p.flags).length === 0 && p.resolution === null;
}

/** Something under More filters is set (the row's dot). */
export function reelsPicksHasMore(p: ReelsPicks): boolean {
  return p.rating !== null || Object.keys(p.flags).length > 0 || p.resolution !== null;
}

/** The picks of one kind. */
export function reelsPicksOf(p: ReelsPicks, kind: ReelsPickKind): ReadonlyArray<IdLabel> {
  switch (kind) {
    case "performer": return p.performers;
    case "studio": return p.studios;
    case "group": return p.groups;
    case "tag": return p.tags;
  }
}

/** ReelsPicks.matchOf: the kind's condition; one the kind does not offer reads as includes. */
export function reelsPicksMatchOf(p: ReelsPicks, kind: ReelsPickKind): ReelsMatch {
  const m = p.matches[REELS_PICK_FIELD[kind]] ?? "includes";
  return reelsMatchesOf(kind).includes(m) ? m : "includes";
}

/** ReelsPicks.titleMatch. */
export function reelsPicksTitleMatch(p: ReelsPicks): ReelsMatch {
  return p.matches[REELS_TITLES_FIELD] ?? "includes";
}

/** Every pick with its kind in chip order (C-RF09). */
export function reelsPicksEntries(p: ReelsPicks): ReadonlyArray<{ readonly kind: ReelsPickKind; readonly item: IdLabel }> {
  const out: { kind: ReelsPickKind; item: IdLabel }[] = [];
  for (const kind of REELS_PICK_KINDS) for (const item of reelsPicksOf(p, kind)) out.push({ kind, item });
  return out;
}

/** Dart IdLabel ==: the id and the label (extras are not compared). */
function idLabelEquals(a: IdLabel, b: IdLabel): boolean {
  return a.id === b.id && (a.label ?? null) === (b.label ?? null);
}
function listEquals<T>(a: ReadonlyArray<T>, b: ReadonlyArray<T>, eq: (x: T, y: T) => boolean): boolean {
  return a.length === b.length && a.every((x, i) => eq(x, b[i]));
}
function recordEquals<V>(a: Readonly<Record<string, V | undefined>>, b: Readonly<Record<string, V | undefined>>): boolean {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => k in b && a[k] === b[k]);
}
function lengthEquals(a: ReelsLength | null, b: ReelsLength | null): boolean {
  if (a === null || b === null) return a === b;
  return (a.under ?? null) === (b.under ?? null) && (a.min ?? null) === (b.min ?? null)
    && (a.max ?? null) === (b.max ?? null);
}

export function reelsPicksEquals(a: ReelsPicks, b: ReelsPicks): boolean {
  return listEquals(a.titles, b.titles, (x, y) => x === y)
    && listEquals(a.performers, b.performers, idLabelEquals) && listEquals(a.studios, b.studios, idLabelEquals)
    && listEquals(a.groups, b.groups, idLabelEquals) && listEquals(a.tags, b.tags, idLabelEquals)
    && recordEquals(a.matches, b.matches) && lengthEquals(a.length, b.length) && a.orientation === b.orientation
    && a.recentDays === b.recentDays && a.favorites === b.favorites && a.unwatched === b.unwatched
    && (a.rating === b.rating || (a.rating !== null && b.rating !== null && a.rating.modifier === b.rating.modifier
      && a.rating.value100 === b.rating.value100))
    && recordEquals(a.flags, b.flags)
    && (a.resolution === b.resolution || (a.resolution !== null && b.resolution !== null
      && a.resolution.match === b.resolution.match && a.resolution.size.wire === b.resolution.size.wire));
}

// ---- changes (every change makes a copy) ----------------------------------------------------------------------------

/** ReelsPicks.hasTitle: ignoring case. */
export function reelsPicksHasTitle(p: ReelsPicks, title: string): boolean {
  const t = title.trim().toLowerCase();
  return p.titles.some((x) => x.toLowerCase() === t);
}
export function reelsPicksHas(p: ReelsPicks, kind: ReelsPickKind, id: string): boolean {
  return reelsPicksOf(p, kind).some((i) => i.id === id);
}
/** ReelsPicks.withKind: the picks of `kind` replaced by `items`; a repeated id is kept once (the first wins). */
export function reelsPicksWithKind(p: ReelsPicks, kind: ReelsPickKind, items: ReadonlyArray<IdLabel>): ReelsPicks {
  const seen = new Set<string>();
  const list: IdLabel[] = [];
  for (const i of items) if (!seen.has(i.id)) { seen.add(i.id); list.push({ id: i.id, label: i.label }); }
  return {
    ...p,
    performers: kind === "performer" ? list : p.performers,
    studios: kind === "studio" ? list : p.studios,
    groups: kind === "group" ? list : p.groups,
    tags: kind === "tag" ? list : p.tags,
  };
}
/** ReelsPicks.adding: `item` at the end of `kind` (once). */
export function reelsPicksAdding(p: ReelsPicks, kind: ReelsPickKind, item: IdLabel): ReelsPicks {
  return reelsPicksHas(p, kind, item.id) ? p : reelsPicksWithKind(p, kind, [...reelsPicksOf(p, kind), item]);
}
/** ReelsPicks.without: the pick `id` of `kind` removed (a chip's cross). */
export function reelsPicksWithout(p: ReelsPicks, kind: ReelsPickKind, id: string): ReelsPicks {
  return reelsPicksWithKind(p, kind, reelsPicksOf(p, kind).filter((i) => i.id !== id));
}
/** ReelsPicks.addingTitle: trimmed, once, ignoring case; the same picks when blank or already there. */
export function reelsPicksAddingTitle(p: ReelsPicks, title: string): ReelsPicks {
  const t = title.trim();
  if (t === "" || reelsPicksHasTitle(p, t)) return p;
  return { ...p, titles: [...p.titles, t] };
}
/** ReelsPicks.withoutTitle: ignoring case. */
export function reelsPicksWithoutTitle(p: ReelsPicks, title: string): ReelsPicks {
  const t = title.trim().toLowerCase();
  return { ...p, titles: p.titles.filter((x) => x.toLowerCase() !== t) };
}
/** ReelsPicks.withMatch: includes removes the entry. `field` is REELS_TITLES_FIELD or a kind's field. */
export function reelsPicksWithMatch(p: ReelsPicks, field: string, match: ReelsMatch): ReelsPicks {
  const next: Record<string, ReelsMatch> = { ...p.matches };
  if (match === "includes") delete next[field];
  else next[field] = match;
  return { ...p, matches: next };
}
/** ReelsPicks.withFlag: `value` null is Any. */
export function reelsPicksWithFlag(p: ReelsPicks, flag: ReelsFlag, value: boolean | null): ReelsPicks {
  const next: Partial<Record<ReelsFlag, boolean>> = { ...p.flags };
  if (value === null) delete next[flag];
  else next[flag] = value;
  return { ...p, flags: next };
}

// ---- stored form -----------------------------------------------------------------------------------------------------

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
/** Dart `v is int`: a JSON number with no fraction (JavaScript cannot tell 5 from 5.0). */
function isInt(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v);
}

function lengthToStored(l: ReelsLength): Record<string, number> {
  const out: Record<string, number> = {};
  if (l.under != null) out.under = l.under;
  if (l.min != null) out.min = l.min;
  if (l.max != null) out.max = l.max;
  return out;
}
/** ReelsLength.fromStored: values must be whole numbers >= 0; under > 0 wins; an empty range is null. */
function lengthFromStored(raw: unknown): ReelsLength | null {
  if (!isRecord(raw)) return null;
  const n = (v: unknown): number | null => (isInt(v) && v >= 0 ? v : null);
  const under = n(raw.under);
  if (under !== null && under > 0) return { under };
  const r: ReelsLength = { min: n(raw.min), max: n(raw.max) };
  return lengthIsEmpty(r) ? null : r;
}
function ratingFromStored(raw: unknown): ReelsRating | null {
  if (!isRecord(raw)) return null;
  const m = raw.modifier;
  const v = raw.value;
  const modifier = REELS_RATING_MODIFIERS.find((x) => x === m);
  if (modifier === undefined || !isInt(v)) return null;
  if (v < 20 || v > 100) return null;
  return { modifier, value100: v };
}
function resolutionFromStored(raw: unknown): ReelsResolution | null {
  if (!isRecord(raw)) return null;
  const match = (Object.keys(RESOLUTION_MATCH_WIRE) as ReelsResolutionMatch[])
    .find((k) => RESOLUTION_MATCH_WIRE[k] === raw.modifier);
  const sz = reelsResolutionSizeOf(raw.value);
  return match === undefined || sz === null ? null : { match, size: sz };
}
function matchFromWire(raw: unknown): ReelsMatch | null {
  return ALL_MATCHES.find((m) => MATCH_MODIFIER[m] === raw) ?? null;
}

/** JSON text for reels_prefs.reels_picks; null when nothing is set (the key is removed). Key order as the app's. */
export function reelsPicksToStored(p: ReelsPicks): string | null {
  if (reelsPicksIsEmpty(p) && Object.keys(p.matches).length === 0) return null;
  const o: Record<string, unknown> = {};
  for (const k of REELS_PICK_KINDS) {
    const list = reelsPicksOf(p, k);
    if (list.length > 0) o[REELS_PICK_FIELD[k]] = list.map((i) => ({ id: i.id, label: i.label ?? i.id }));
  }
  if (p.titles.length > 0) o[REELS_TITLES_FIELD] = [...p.titles];
  const matchKeys = Object.keys(p.matches);
  if (matchKeys.length > 0) {
    const m: Record<string, string> = {};
    for (const key of matchKeys) m[key] = MATCH_MODIFIER[p.matches[key]];
    o.match = m;
  }
  if (p.length !== null && !lengthIsEmpty(p.length)) o.length = lengthToStored(p.length);
  if (p.orientation !== null) o.orientation = p.orientation;
  if (p.recentDays !== null) o.recent_days = p.recentDays;
  if (p.favorites) o.favorites = true;
  if (p.unwatched) o.unwatched = true;
  if (p.rating !== null) o.rating = { modifier: p.rating.modifier, value: p.rating.value100 };
  // The app writes the flags in the map's insertion order (not the enum order).
  for (const f of Object.keys(p.flags) as ReelsFlag[]) {
    const v = p.flags[f];
    if (v !== undefined) o[REELS_FLAG_FIELD[f]] = v;
  }
  if (p.resolution !== null) {
    o.resolution = { modifier: RESOLUTION_MATCH_WIRE[p.resolution.match], value: p.resolution.size.wire };
  }
  return JSON.stringify(o);
}

/** ReelsPicks.fromStored: reads reelsPicksToStored (and the D229 store, which held the four kinds only); anything
 *  unreadable is dropped; text that is not a JSON object gives no picks. */
export function reelsPicksFromStored(raw: unknown): ReelsPicks {
  if (typeof raw !== "string") return REELS_PICKS_NONE;
  let decoded: unknown;
  try {
    decoded = JSON.parse(raw);
  } catch {
    return REELS_PICKS_NONE;
  }
  if (!isRecord(decoded)) return REELS_PICKS_NONE;
  const d = decoded;
  const list = (v: unknown): IdLabel[] => {
    const out: IdLabel[] = [];
    if (Array.isArray(v)) {
      for (const e of v) {
        if (isRecord(e) && typeof e.id === "string") {
          out.push({ id: e.id, label: e.label === undefined || e.label === null ? null : String(e.label) });
        }
      }
    }
    return out;
  };
  const matchFields = new Set<string>([REELS_TITLES_FIELD, ...REELS_PICK_KINDS.map((k) => REELS_PICK_FIELD[k])]);
  const matches: Record<string, ReelsMatch> = {};
  if (isRecord(d.match)) {
    for (const [key, val] of Object.entries(d.match)) {
      const m = matchFromWire(val);
      if (matchFields.has(key) && m !== null && m !== "includes") matches[key] = m;
    }
  }
  const orientation = d.orientation;
  const flags: Partial<Record<ReelsFlag, boolean>> = {};
  for (const f of REELS_FLAGS) {
    const v = d[REELS_FLAG_FIELD[f]];
    if (typeof v === "boolean") flags[f] = v;
  }
  let out: ReelsPicks = {
    ...REELS_PICKS_NONE,
    matches,
    length: lengthFromStored(d.length),
    orientation: typeof orientation === "string" && (REELS_ORIENTATIONS as ReadonlyArray<string>).includes(orientation)
      ? (orientation as "PORTRAIT" | "LANDSCAPE" | "SQUARE") : null,
    recentDays: isInt(d.recent_days) && d.recent_days > 0 ? d.recent_days : null,
    favorites: d.favorites === true,
    unwatched: d.unwatched === true,
    rating: ratingFromStored(d.rating),
    flags,
    resolution: resolutionFromStored(d.resolution),
  };
  if (Array.isArray(d[REELS_TITLES_FIELD])) {
    for (const t of d[REELS_TITLES_FIELD] as unknown[]) if (typeof t === "string") out = reelsPicksAddingTitle(out, t);
  }
  for (const k of REELS_PICK_KINDS) out = reelsPicksWithKind(out, k, list(d[REELS_PICK_FIELD[k]]));
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// The query (reels_picks_query.dart)
// ---------------------------------------------------------------------------------------------------------------------

const NO_EXTRAS: Readonly<Record<string, unknown>> = Object.freeze({});

/** `YYYY-MM-DD` bound for `days` before `nowMs`, in local time (the `created_at` width the web UI stores). */
export function reelsRecentBoundary(nowMs: number, days: number): string {
  const d = new Date(nowMs - days * 86400000);
  const two = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/** The title as Stash's text search reads it as one phrase. */
export function reelsQuotedTitle(title: string): string {
  return `"${title.trim()}"`;
}

/** Whether Stash's quoted LIKE search finds exactly `title`: not when it holds % or _ (LIKE wildcards) or starts or
 *  ends with a double quote (Stash trims every quote at the ends of the text). */
export function reelsTitleLikeSafe(title: string): boolean {
  const t = title.trim();
  return !t.includes("%") && !t.includes("_") && !t.startsWith('"') && !t.endsWith('"');
}

/** The text as a literal for Stash's regex engine (Go RE2): every ASCII punctuation mark gets a backslash. */
export function reelsRegexLiteral(text: string): string {
  let b = "";
  for (const ch of text.trim()) {
    const c = ch.codePointAt(0) as number;
    const punct = (c >= 0x21 && c <= 0x2f) || (c >= 0x3a && c <= 0x40) || (c >= 0x5b && c <= 0x60)
      || (c >= 0x7b && c <= 0x7e);
    b += punct ? "\\" + ch : ch;
  }
  return b;
}

/** One case-insensitive pattern that matches any of `titles` anywhere in the title. */
export function reelsTitlesPattern(titles: ReadonlyArray<string>): string {
  return `(?i)(${titles.map(reelsRegexLiteral).join("|")})`;
}

const stringCriterion = (id: string, modifier: CriterionModifier, value: string): Criterion =>
  ({ type: "string", id, extras: NO_EXTRAS, modifier, value });

/** The criterion for one title: the quoted LIKE search, or, for a title LIKE would not find exactly, the same match as
 *  a case-insensitive regex. */
export function reelsTitleCriterion(title: string, exclude: boolean): Criterion {
  return reelsTitleLikeSafe(title)
    ? stringCriterion("title", exclude ? "EXCLUDES" : "INCLUDES", reelsQuotedTitle(title))
    : stringCriterion("title", exclude ? "NOT_MATCHES_REGEX" : "MATCHES_REGEX", `(?i)${reelsRegexLiteral(title)}`);
}

function numberCriterion(id: string, modifier: CriterionModifier, value: number, value2: number | null = null): Criterion {
  return { type: "number", id, extras: NO_EXTRAS, isFloat: false, modifier, value, value2, valueExtras: NO_EXTRAS,
    hasValueObject: true };
}

/** Length (`duration`, whole seconds): the custom range includes both ends: from and to is BETWEEN (swapped when
 *  reversed), from alone GREATER_THAN one less, to alone LESS_THAN one more. */
function lengthCriterion(l: ReelsLength | null): Criterion | null {
  if (l === null || lengthIsEmpty(l)) return null;
  if (l.under != null) return numberCriterion("duration", "LESS_THAN", l.under);
  const min = l.min ?? null;
  const max = l.max ?? null;
  if (min !== null && max !== null) {
    return min <= max ? numberCriterion("duration", "BETWEEN", min, max) : numberCriterion("duration", "BETWEEN", max, min);
  }
  if (min !== null) return numberCriterion("duration", "GREATER_THAN", min - 1);
  return numberCriterion("duration", "LESS_THAN", (max as number) + 1);
}

function resolutionCriterion(r: ReelsResolution | null): Criterion | null {
  if (r === null) return null;
  let sent: { modifier: CriterionModifier; size: ReelsResolutionSize } | null;
  switch (r.match) {
    case "atLeast": {
      const below = reelsResolutionBelow(r.size);
      sent = below === null ? null : { modifier: "GREATER_THAN", size: below };
      break;
    }
    case "equals": sent = { modifier: "EQUALS", size: r.size }; break;
    case "notEquals": sent = { modifier: "NOT_EQUALS", size: r.size }; break;
    case "lessThan": sent = { modifier: "LESS_THAN", size: r.size }; break;
  }
  if (sent === null) return null;
  return { type: "resolution", id: "resolution", extras: NO_EXTRAS, modifier: sent.modifier,
    label: resolutionLabelOf(sent.size.wire) ?? sent.size.label, value: sent.size.wire };
}

/** The criteria of the kinds and rows that sit on one level (titles excluded), in the window's order. */
export function reelsPicksRowCriteria(p: ReelsPicks, nowMs: number): Criterion[] {
  const out: Criterion[] = [];
  for (const k of REELS_PICK_KINDS) {
    const items = reelsPicksOf(p, k);
    if (items.length === 0) continue;
    out.push({ type: "ids", id: REELS_PICK_FIELD[k], extras: NO_EXTRAS, hierarchical: HIERARCHICAL[k],
      modifier: MATCH_MODIFIER[reelsPicksMatchOf(p, k)], items: [...items], excluded: null,
      depth: HIERARCHICAL[k] ? 0 : null, listForm: false, targetEntity: KIND_ENTITY[k], valueExtras: NO_EXTRAS,
      hasValue: true });
  }
  const len = lengthCriterion(p.length);
  if (len !== null) out.push(len);
  if (p.orientation !== null) {
    out.push({ type: "enum_list", id: "orientation", extras: NO_EXTRAS, kind: "orientation", modifier: null,
      labels: [p.orientation], singleValue: false, hasValue: true });
  }
  if (p.unwatched) out.push(numberCriterion("play_count", "EQUALS", 0));
  if (p.recentDays !== null) {
    out.push({ type: "date", id: "created_at", extras: NO_EXTRAS, isTimestamp: true, modifier: "GREATER_THAN",
      value: reelsRecentBoundary(nowMs, p.recentDays), value2: null, valueExtras: NO_EXTRAS, hasValueObject: true });
  }
  if (p.rating !== null) out.push(numberCriterion("rating100", p.rating.modifier, p.rating.value100));
  for (const f of REELS_FLAGS) {
    const on = p.flags[f];
    if (on === undefined) continue;
    out.push(f === "hasMarkers"
      ? { type: "string_value", id: REELS_FLAG_FIELD[f], extras: NO_EXTRAS, modifier: "EQUALS", value: on ? "true" : "false" }
      : { type: "boolean", id: REELS_FLAG_FIELD[f], extras: NO_EXTRAS, modifier: "EQUALS", value: on,
        savedAsString: false });
  }
  const res = resolutionCriterion(p.resolution);
  if (res !== null) out.push(res);
  return out;
}

const sceneFilter = (criteria: ReadonlyArray<Criterion>): ObjectFilter => makeObjectFilter("scene", criteria);
const subFilter = (id: string, filter: ObjectFilter): Criterion =>
  ({ type: "sub_filter", id, extras: NO_EXTRAS, filter });

/** `{title: a, OR: {title: b, OR: {title: c}}}`: any of the titles. */
function orGroup(titles: ReadonlyArray<string>): ObjectFilter {
  let acc: ObjectFilter | null = null;
  for (let i = titles.length - 1; i >= 0; i--) {
    const c: Criterion[] = [reelsTitleCriterion(titles[i], false)];
    if (acc !== null) c.push(subFilter("OR", acc));
    acc = sceneFilter(c);
  }
  return acc as ObjectFilter;
}

/** `f` AND `tail`, with `tail` at the end of f's AND chain; null when the chain ends in an OR or a NOT. */
function appendAnd(f: ObjectFilter, tail: ObjectFilter): ObjectFilter | null {
  if (criterionOf(f, "OR") !== null || criterionOf(f, "NOT") !== null) return null;
  const and = criterionOf(f, "AND");
  if (and !== null && and.type === "sub_filter") {
    const inner = appendAnd(and.filter, tail);
    if (inner === null) return null;
    return withCriterion(f, subFilter("AND", inner));
  }
  return withCriterion(f, subFilter("AND", tail));
}

/** reels_picks_query.dart narrow: the saved filter's scene criteria (`base`; empty for none) narrowed by the picks: the
 *  picks' levels first, `base` as the AND sub-filter of the last one. `base` alone when nothing is picked. `nowMs` dates
 *  "recently added". Favorites is NOT here (it is the request's `ids`). */
export function reelsPicksNarrow(p: ReelsPicks, base: ObjectFilter, nowMs: number): ObjectFilter {
  if (reelsPicksIsEmpty(p)) return base;
  const levels: Criterion[][] = [reelsPicksRowCriteria(p, nowMs)];
  const t = p.titles;
  let tail: ObjectFilter | null = base.criteria.length === 0 ? null : base;
  if (t.length > 0) {
    const m = reelsPicksTitleMatch(p);
    if (m === "includes" && t.length > 1) {
      const group = orGroup(t);
      if (tail === null) {
        tail = group;
      } else {
        const joined = appendAnd(tail, group);
        if (joined !== null) tail = joined;
        else levels[0].push(stringCriterion("title", "MATCHES_REGEX", reelsTitlesPattern(t)));
      }
    } else {
      // One title per level (the first joins the row criteria).
      for (let i = 0; i < t.length; i++) {
        const c = reelsTitleCriterion(t[i], m === "excludes");
        if (i === 0) levels[0].push(c);
        else levels.push([c]);
      }
    }
  }
  let acc: ObjectFilter | null = tail;
  for (let i = levels.length - 1; i >= 0; i--) {
    const level = levels[i];
    if (level.length === 0) continue;
    acc = sceneFilter(acc !== null ? [...level, subFilter("AND", acc)] : level);
  }
  return acc ?? base;
}
