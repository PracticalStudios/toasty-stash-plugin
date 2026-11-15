/**
 * RL-12 Chips.tsx: the "Filter by" block of the Reels Filter window: the heading with Clear all (C-RF05, C-RF06), the
 * Saved chip (C-RF07), the saved state line (C-RF08), the chip strip with "+N more" / "Show less" (C-RF09), the filter
 * chips (C-RF10) and the ring on the chip added last (C-RF11).
 * App: lib/features/reels/ui/reels_filter_by.dart (ReelsWindowHeader :30, ReelsFilterBySection :70, fit :191-337),
 * reels_filter_labels.dart (reelsActiveChips :273, chip keys :264-268, labels :170-196), lib/ui/chips/chip_fold.dart:60
 * (chipsShownInLines). Drawing: prototype components/filter.css and window.css (ts-window-section), copied to
 * src/ui/reels/rl-12.css; the chips themselves are the kit's Chip (UI-02).
 *
 * Rules:
 *  - Chip order (reelsActiveChips): titles, performers, studios, tags, groups, Length, Orientation, Favorites,
 *    Unwatched, Recently added, the four flags, Rating, Resolution.
 *  - An excluded title or pick reads "Not {name}" (the kit chip's `excluded`). The cross removes only that filter.
 *    A tap opens that filter's editor; Favorites and Unwatched chips only remove (their rows are switches).
 *  - Two lines at most; the chips that do not fit fold into "+N more" at the end of line two; the chip added last is
 *    never folded (the chips before it give way). Expanded, "Show less" shows when all chips take more than two lines.
 *    Widths are measured in the page (the app measures text); the fit is the app's chipsShownInLines.
 */
import * as React from "react";
import type { IdLabel, CriterionModifier } from "../../filters/api";
import type { ReelsFlag, ReelsLength, ReelsPickKind, ReelsPicks, ReelsResolutionMatch } from "../types";
import {
  REELS_FLAGS, REELS_FLAG_FIELD, REELS_PICK_FIELD, REELS_TITLES_FIELD, reelsPicksEntries, reelsPicksIsEmpty, reelsPicksMatchOf,
  reelsPicksTitleMatch, reelsPicksWithFlag, reelsPicksWithout, reelsPicksWithoutTitle, reelsRatingStars,
} from "../picks";
import { Chip } from "../../ui/Chip";
import { Button } from "../../ui/Button";
import { resolveText, text } from "../../ui/text";
import type { IconName, ReelsFilterViewId, Text } from "../../ui/props";

// ---------------------------------------------------------------------------------------------------------------------
// The views a chip opens (the window's view ids; Window.tsx uses the same type)
// ---------------------------------------------------------------------------------------------------------------------

/** reels_filter_labels.dart ReelsFilterView: declared in src/ui/props.ts (interface batch 6 item 25). */
export type { ReelsFilterViewId } from "../../ui/props";

// ---------------------------------------------------------------------------------------------------------------------
// Labels (reels_filter_labels.dart)
// ---------------------------------------------------------------------------------------------------------------------

const s = (t: Text): string => resolveText(t);

/** Name of a pick kind (a row, a heading, a chip's spoken kind). */
export function reelsPickKindLabel(kind: ReelsPickKind): Text {
  switch (kind) {
    case "performer": return text("browseKindPerformers");
    case "studio": return text("browseKindStudios");
    case "group": return text("browseKindGroups");
    case "tag": return text("browseKindTags");
  }
}
/** Name of a yes / no row. */
export function reelsFlagLabel(flag: ReelsFlag): Text {
  switch (flag) {
    case "favoritePerformer": return text("browseCritPerformerFavorite");
    case "hasMarkers": return text("browseCritHasMarkers");
    case "interactive": return text("browseCritInteractive");
    case "organized": return text("browseCritOrganized");
  }
}
/** BrowseStrings.modifier for the modifiers the window uses. */
export function reelsModifierLabel(m: CriterionModifier): Text {
  switch (m) {
    case "GREATER_THAN": return text("browseModGreater");
    case "LESS_THAN": return text("browseModLess");
    case "NOT_EQUALS": return text("browseModNotEquals");
    case "INCLUDES": return text("browseModIncludes");
    case "INCLUDES_ALL": return text("browseModIncludesAll");
    case "EXCLUDES": return text("browseModExcludes");
    default: return text("browseModEquals");
  }
}
/** reelsResolutionMatchLabel: "at least", then Browse's words. */
export function reelsResolutionMatchLabel(m: ReelsResolutionMatch): Text {
  switch (m) {
    case "atLeast": return text("reelsFilterAtLeast");
    case "equals": return text("browseModEquals");
    case "notEquals": return text("browseModNotEquals");
    case "lessThan": return text("browseModLess");
  }
}
/** reelsUnderLabel: "Under 60 s", "Under 3 min" (minutes from 120 s when whole). */
export function reelsUnderLabel(seconds: number): Text {
  return seconds >= 120 && seconds % 60 === 0
    ? text("reelsFilterUnderMinutes", { minutes: String(seconds / 60) })
    : text("reelsQuickShort", { seconds: String(seconds) });
}
/** reelsLengthLabel: the Length chip. */
export function reelsLengthLabel(l: ReelsLength): Text {
  if (l.under != null) return reelsUnderLabel(l.under);
  const min = l.min ?? null;
  const max = l.max ?? null;
  if (min !== null && max !== null) return text("reelsFilterLengthRange", { from: String(min), to: String(max) });
  if (min !== null) return text("reelsFilterLengthFrom", { from: String(min) });
  return text("reelsFilterLengthTo", { to: String(max ?? 0) });
}
/** An orientation in Browse's words. */
export function reelsOrientationLabel(o: "PORTRAIT" | "LANDSCAPE" | "SQUARE"): Text {
  return o === "PORTRAIT" ? text("browseOrientPortrait") : o === "LANDSCAPE" ? text("browseOrientLandscape") : text("browseOrientSquare");
}

/** Icons of the window's rows, shared by their chips (the prototype's icon names; app ReelsFilterIcons). */
export const REELS_FILTER_ICONS = Object.freeze({
  title: "title", performer: "person", studio: "studio", tag: "tag", group: "group", length: "clock",
  orientation: "portrait", favorites: "heart-outline", unwatched: "visibility-off", recent: "calendar", more: "tune",
  rating: "star", resolution: "image",
  favoritePerformer: "heart-outline", hasMarkers: "marker", interactive: "sparkle", organized: "check",
} as const satisfies Readonly<Record<string, IconName>>);

/** Key of a pick's chip (also how the chip added last is named): `<field>:<id>`. */
export function reelsPickChipKey(kind: ReelsPickKind, id: string): string {
  return REELS_PICK_FIELD[kind] + ":" + id;
}
/** Key of a title's chip: `titles:<lower-case text>`. */
export function reelsTitleChipKey(title: string): string {
  return REELS_TITLES_FIELD + ":" + title.trim().toLowerCase();
}

/** One active filter as a chip of the strip. */
export interface ReelsActiveChip {
  /** Stable id: the React key and the chip added last. */
  readonly key: string;
  /** The editor a tap opens; "main" for Favorites and Unwatched (a tap does nothing). */
  readonly view: ReelsFilterViewId;
  /** The label without the "Not" prefix (the kit chip adds it when `excluded`). */
  readonly label: string;
  readonly excluded: boolean;
  /** The row's name, spoken with the chip. */
  readonly kindLabel: string;
  readonly letter: string | null;
  readonly icon: IconName | null;
  /** The picks without this chip's filter (its cross). */
  readonly remove: (p: ReelsPicks) => ReelsPicks;
}

/** reelsActiveChips: the active filters of `p` as chips, in the window's order. */
export function reelsActiveChips(p: ReelsPicks): ReelsActiveChip[] {
  const out: ReelsActiveChip[] = [];
  const notTitle = reelsPicksTitleMatch(p) === "excludes";
  for (const t of p.titles) {
    out.push({ key: reelsTitleChipKey(t), view: "title", label: s(text("reelsFilterChipTitle", { text: t })), excluded: notTitle,
      kindLabel: s(text("browseCritTitle")), letter: null, icon: REELS_FILTER_ICONS.title, remove: (x) => reelsPicksWithoutTitle(x, t) });
  }
  for (const { kind, item } of reelsPicksEntries(p)) {
    const kindLabel = s(reelsPickKindLabel(kind));
    out.push({ key: reelsPickChipKey(kind, item.id), view: kind, label: labelOf(item),
      excluded: reelsPicksMatchOf(p, kind) === "excludes", kindLabel,
      letter: firstLetter(kindLabel), icon: null, remove: (x) => reelsPicksWithout(x, kind, item.id) });
  }
  if (p.length !== null && !(p.length.under == null && p.length.min == null && p.length.max == null)) {
    out.push(plain("length", "length", s(reelsLengthLabel(p.length)), s(text("reelsFilterLength")), REELS_FILTER_ICONS.length,
      (x) => ({ ...x, length: null })));
  }
  if (p.orientation !== null) {
    out.push(plain("orientation", "orientation", s(reelsOrientationLabel(p.orientation)), s(text("browseCritOrientation")),
      REELS_FILTER_ICONS.orientation, (x) => ({ ...x, orientation: null })));
  }
  if (p.favorites) {
    const l = s(text("reelsQuickFavorites"));
    out.push(plain("favorites", "main", l, l, REELS_FILTER_ICONS.favorites, (x) => ({ ...x, favorites: false })));
  }
  if (p.unwatched) {
    const l = s(text("reelsQuickUnwatched"));
    out.push(plain("unwatched", "main", l, l, REELS_FILTER_ICONS.unwatched, (x) => ({ ...x, unwatched: false })));
  }
  if (p.recentDays !== null) {
    out.push(plain("recent", "recent", s(text("reelsFilterLastDays", { days: String(p.recentDays) })), s(text("reelsQuickRecentName")),
      REELS_FILTER_ICONS.recent, (x) => ({ ...x, recentDays: null })));
  }
  for (const f of REELS_FLAGS) {
    const on = p.flags[f];
    if (on === undefined) continue;
    const name = s(reelsFlagLabel(f));
    out.push(plain(REELS_FLAG_FIELD[f], f, s(text("reelsFilterChipValue", { label: name, value: s(on ? text("browseEditorYes") : text("browseEditorNo")) })),
      name, REELS_FILTER_ICONS[f], (x) => reelsPicksWithFlag(x, f, null)));
  }
  if (p.rating !== null) {
    const r = p.rating;
    const name = s(text("browseCritRating"));
    const value = s(text("browseModValue", { modifier: s(reelsModifierLabel(r.modifier)), value: s(text("browseEditorStars", { count: reelsRatingStars(r) })) }));
    out.push(plain("rating", "rating", s(text("reelsFilterChipValue", { label: name, value })), name, REELS_FILTER_ICONS.rating,
      (x) => ({ ...x, rating: null })));
  }
  if (p.resolution !== null) {
    const r = p.resolution;
    const name = s(text("browseCritResolution"));
    const value = s(text("browseModValue", { modifier: s(reelsResolutionMatchLabel(r.match)), value: r.size.label }));
    out.push(plain("resolution", "resolution", s(text("reelsFilterChipValue", { label: name, value })), name, REELS_FILTER_ICONS.resolution,
      (x) => ({ ...x, resolution: null })));
  }
  return out;
}

function labelOf(i: IdLabel): string {
  return i.label ?? i.id;
}
/** The first character in upper case (Dart `characters.first`: one user-perceived character, here one code point). */
function firstLetter(v: string): string {
  const first = Array.from(v)[0];
  return first === undefined ? "" : first.toUpperCase();
}
function plain(key: string, view: ReelsFilterViewId, label: string, kindLabel: string, icon: IconName,
  remove: (p: ReelsPicks) => ReelsPicks): ReelsActiveChip {
  return { key, view, label, excluded: false, kindLabel, letter: null, icon, remove };
}

// ---------------------------------------------------------------------------------------------------------------------
// The fit (chip_fold.dart chipsShownInLines, reels_filter_by.dart _fit / _overflows)
// ---------------------------------------------------------------------------------------------------------------------

/** StashTokens.minTouchTarget: no chip is narrower than this (only used to cap how many chips are measured). */
const MIN_TOUCH = 48;
/** ReelsFilterBySection.maxLines. */
export const REELS_CHIP_LINES = 2;

/** Lines a wrapped row of this width needs for children `widths` wide (chip_fold.dart _linesOf). */
export function reelsLinesOf(widths: ReadonlyArray<number>, width: number, spacing: number): number {
  let lines = 0;
  let run = 0;
  for (const w of widths) {
    if (lines === 0 || run + spacing + w > width) { lines++; run = w; } else run += spacing + w;
  }
  return lines;
}

/** chip_fold.dart chipsShownInLines: how many of `count` chips show in `maxLines` lines, leaving room at the end for the
 *  "+N more" chip when not all fit. */
export function reelsChipsShownInLines(a: {
  count: number; width: number; spacing: number; maxLines: number;
  chipWidth: (i: number) => number; moreWidth: (hidden: number) => number;
}): number {
  const cap = Math.max(1, Math.min(a.count, Math.floor((a.maxLines * (a.width + a.spacing)) / (MIN_TOUCH + a.spacing))));
  const widths: number[] = [];
  for (let i = 0; i < cap; i++) widths.push(Math.max(0, Math.min(a.chipWidth(i), a.width)));
  if (cap === a.count && reelsLinesOf(widths, a.width, a.spacing) <= a.maxLines) return a.count;
  for (let k = cap < a.count ? cap : cap - 1; k > 0; k--) {
    if (reelsLinesOf([...widths.slice(0, k), a.moreWidth(a.count - k)], a.width, a.spacing) <= a.maxLines) return k;
  }
  return 0;
}

/** reels_filter_by.dart _fit: the chips that fit in two lines after the Saved chip, with "+N more" last; the chip added
 *  last (`lastAdded` key) takes the place of chips before it until it fits. Widths are by key. */
export function reelsFitChips<C extends { readonly key: string }>(a: {
  all: ReadonlyArray<C>; width: number; spacing: number; savedWidth: number;
  chipWidth: (c: C) => number; moreWidth: (hidden: number) => number; lastAdded: string | null;
}): C[] {
  const count = (order: ReadonlyArray<C>): number => reelsChipsShownInLines({
    count: order.length + 1, width: a.width, spacing: a.spacing, maxLines: REELS_CHIP_LINES,
    chipWidth: (i) => (i === 0 ? a.savedWidth : a.chipWidth(order[i - 1])), moreWidth: a.moreWidth,
  }) - 1;
  const all = a.all;
  const k = Math.max(0, count(all));
  if (k >= all.length) return [...all];
  const last = all.findIndex((c) => c.key === a.lastAdded);
  if (last < k) return all.slice(0, k);
  const newest = all[last];
  const rest = all.filter((_, i) => i !== last);
  for (let before = Math.min(k, rest.length); before >= 0; before--) {
    const order = [...rest.slice(0, before), newest, ...rest.slice(before)];
    if (count(order) > before) return order.slice(0, before + 1);
  }
  return all.slice(0, k);
}

/** reels_filter_by.dart _overflows: every chip together (with the Saved chip) takes more than two lines. */
export function reelsChipsOverflow(widths: ReadonlyArray<number>, width: number, spacing: number): boolean {
  return reelsChipsShownInLines({
    count: widths.length, width, spacing, maxLines: REELS_CHIP_LINES, chipWidth: (i) => widths[i], moreWidth: () => 0,
  }) < widths.length;
}

// ---------------------------------------------------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------------------------------------------------

export interface ReelsChipStripProps {
  readonly chips: ReadonlyArray<ReelsActiveChip>;
  /** Name of the active saved filter, or null (the chip then reads "Saved"). */
  readonly savedName: string | null;
  readonly expanded: boolean;
  readonly lastAdded: string | null;
  /** The ring shows on `lastAdded` (until the next tap in the window). */
  readonly ring: boolean;
  readonly onOpenSaved: () => void;
  readonly onOpen: (view: ReelsFilterViewId) => void;
  readonly onRemove: (c: ReelsActiveChip) => void;
  readonly onExpand: (expanded: boolean) => void;
}

interface Fit { readonly sig: string; readonly shown: ReadonlyArray<string>; readonly overflow: boolean }

/** C-RF07, C-RF09, C-RF10, C-RF11: the Saved chip, then the active filters in two lines at most. */
export function ReelsChipStrip(props: ReelsChipStripProps): React.ReactElement {
  const { chips, savedName, expanded, lastAdded, ring, onOpenSaved, onOpen, onRemove, onExpand } = props;
  const stripRef = React.useRef<HTMLDivElement>(null);
  const [width, setWidth] = React.useState(0);
  const sig = [expanded ? "x" : "c", lastAdded ?? "", savedName ?? "", width, ...chips.map((c) => c.key + "=" + c.label + (c.excluded ? "!" : ""))].join("\u0001");
  const [fit, setFit] = React.useState<Fit | null>(null);
  const measuring = fit === null || fit.sig !== sig;
  // one probe per count that can be hidden (1 to chips.length): the "+N more" chip is measured with the count it would
  // really show, never with the widest one, so no chip folds early
  const moreProbes = chips.map((_, i) => resolveText(text("reelsFilterByMore", { count: i + 1 })));

  // measure pass: every chip is drawn (plus a "+N more" probe); widths decide what shows, before the page is painted
  React.useLayoutEffect(() => {
    const el = stripRef.current;
    if (!measuring || el === null) return;
    const cs = getComputedStyle(el);
    const spacing = parseFloat(cs.columnGap) || 0;
    const avail = el.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
    const kids = Array.from(el.children) as HTMLElement[];
    const w = (n: HTMLElement | undefined): number => (n ? n.getBoundingClientRect().width : 0);
    const savedWidth = w(kids[0]);
    const byKey = new Map<string, number>();
    chips.forEach((c, i) => byKey.set(c.key, w(kids[i + 1])));
    const probes = chips.map((_, i) => w(kids[chips.length + 1 + i])); // probes[h - 1]: the width of "+h more"
    let shown: string[];
    let overflow = false;
    if (avail <= 0) shown = chips.map((c) => c.key);
    else if (expanded) {
      shown = chips.map((c) => c.key);
      overflow = reelsChipsOverflow([savedWidth, ...chips.map((c) => byKey.get(c.key) ?? 0)], avail, spacing);
    } else {
      shown = reelsFitChips({ all: chips, width: avail, spacing, savedWidth, chipWidth: (c) => byKey.get(c.key) ?? 0,
        moreWidth: (hidden) => probes[Math.min(Math.max(hidden, 1), probes.length) - 1] ?? 0, lastAdded }).map((c) => c.key);
    }
    setFit({ sig, shown, overflow });
  });

  // the strip's width (window size, text size): a new fit
  React.useEffect(() => {
    const el = stripRef.current;
    if (el === null) return undefined;
    const RO = (window as unknown as { ResizeObserver?: typeof ResizeObserver }).ResizeObserver;
    if (!RO) return undefined;
    const ro = new RO(() => setWidth(Math.round(el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const shownKeys = new Set(measuring ? chips.map((c) => c.key) : fit.shown);
  const shown = chips.filter((c) => shownKeys.has(c.key));
  // the chip added last keeps its place in the fitted order (it may have moved before chips that gave way)
  const ordered = measuring || fit === null ? shown : fit.shown.map((k) => shown.find((c) => c.key === k)).filter((c): c is ReelsActiveChip => c !== undefined);
  const hidden = measuring ? 0 : chips.length - ordered.length;
  return (
    <div ref={stripRef} className="ts-chip-row ts-chip-row--wrap ts-rf-chips" data-component="C-RF09">
      <Chip
        componentId="C-RF07"
        icon="bookmark"
        variant={savedName !== null ? "lit" : "plain"}
        label={savedName ?? text("reelsKindSaved")}
        ariaLabel={savedName === null ? text("browseFilterSavedChip") : text("browseChipSaved", { name: savedName })}
        onPress={onOpenSaved}
      />
      {ordered.map((c) => (
        <Chip
          key={c.key}
          componentId="C-RF10"
          variant="outline"
          label={c.label}
          excluded={c.excluded}
          mark={c.letter !== null ? { letter: c.letter } : c.icon !== null ? { icon: c.icon } : undefined}
          lastAdded={ring && c.key === lastAdded}
          ariaLabel={c.view === "main" ? undefined
            : text("reelsFilterChipA11y", { kind: c.kindLabel, name: c.excluded ? resolveText(text("reelsFilterChipNot", { name: c.label })) : c.label })}
          onPress={() => { if (c.view !== "main") onOpen(c.view); }}
          onRemove={() => onRemove(c)}
        />
      ))}
      {measuring ? moreProbes.map((label) => <Chip key={"probe:" + label} componentId="C-RF09" variant="outline" label={label} onPress={noop} />) : null}
      {!measuring && hidden > 0 ? (
        <Chip componentId="C-RF09" variant="outline" label={text("reelsFilterByMore", { count: hidden })}
          ariaLabel={text("reelsFilterByMoreA11y", { count: hidden })} onPress={() => onExpand(true)} />
      ) : null}
      {!measuring && hidden === 0 && expanded && fit !== null && fit.overflow ? (
        <Chip componentId="C-RF09" variant="outline" label={text("reelsFilterShowLess")} onPress={() => onExpand(false)} />
      ) : null}
    </div>
  );
}

function noop(): void { /* the measuring probe is never shown */ }

export interface ReelsFilterBySectionProps extends ReelsChipStripProps {
  readonly picks: ReelsPicks;
  /** The heading shows (it steps aside while the suggestions show; see Window.tsx). */
  readonly showHeading: boolean;
  /** Clear all; null when nothing is on (the heading then has no action). */
  readonly onClearAll: (() => void) | null;
}

/** C-RF05..C-RF11: heading with Clear all, the chip strip, and the saved state line. */
export function ReelsFilterBySection(props: ReelsFilterBySectionProps): React.ReactElement {
  const { picks, showHeading, onClearAll, savedName } = props;
  return (
    <div className="ts-rf-by">
      {showHeading ? <ReelsFilterByHeading onClearAll={onClearAll} /> : null}
      <div className="ts-rf-by__body">
        <ReelsChipStrip {...props} />
        <ReelsSavedLine savedName={savedName} changed={!reelsPicksIsEmpty(picks)} />
      </div>
    </div>
  );
}

/** C-RF05 with C-RF06: "Filter by" and, while anything is on, Clear all (it wraps under the heading at large text). */
export function ReelsFilterByHeading(props: { readonly onClearAll: (() => void) | null; readonly pin?: "hover" | "focus" }): React.ReactElement {
  return (
    <div className="ts-window-section" data-component="C-RF05">
      <h3 className="ts-window-section__label">{resolveText(text("reelsFilterBy"))}</h3>
      {props.onClearAll !== null
        ? <Button componentId="C-RF06" variant="text" size="sm" text={text("reelsFilterClearAll")} pin={props.pin} onPress={props.onClearAll} />
        : null}
    </div>
  );
}

/** C-RF08: one line under the chips while a saved filter is on: "applies as one block", or "Changed since saved" once a
 *  pick narrows it. Nothing while no saved filter is on. */
export function ReelsSavedLine(props: { readonly savedName: string | null; readonly changed: boolean }): React.ReactElement | null {
  if (props.savedName === null) return null;
  return props.changed
    ? <p className="ts-rf-by__line ts-rf-by__line--changed" data-component="C-RF08">{resolveText(text("reelsFilterChanged"))}</p>
    : <p className="ts-rf-by__line" data-component="C-RF08">{resolveText(text("reelsFilterBlock", { name: props.savedName }))}</p>;
}
