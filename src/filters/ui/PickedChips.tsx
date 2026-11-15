/**
 * FD-11d PickedChips.tsx: the picked names of the name picker as removable chips (C-F122) and the fold toggle (C-F123).
 * Port of lib/features/browse/ui/criterion_id_picker_picked.dart (_pickedWrap :10, _picked :36, _pickedFolded :68,
 * _pickedChipWidth :130, _PickedToggle :146) and lib/ui/chips/chip_fold.dart (chipsShownInLines :60, _linesOf :120).
 *
 * What the app does (this port follows):
 *  - One small removable chip per pick, in the order of the picks (no sorting); the label is the name, or the id when there
 *    is no label; the cross removes that pick (criterion_id_picker.dart _toggle :453); its spoken name is "Remove {label}".
 *    Nothing is drawn while there are no picks.
 *  - Placement ABOVE the search box (the default: `pickedBelowSearch` false, criterion_id_picker.dart:53): every chip is
 *    shown, wrapping onto as many lines as needed; there is NO fold. Placement BELOW the search box and the count line
 *    (pickedBelowSearch true): at most `PICKED_BELOW_LINES` = 2 lines (criterion_id_picker.dart:120), then "+N more"
 *    (reelsFilterByMore) for the rest; the number of chips shown is not fixed: it is what fits two lines at the measured width
 *    (chipsShownInLines). "+N more" shows all of them in place and the toggle reads "Show less" (sceneShowLess), which folds
 *    them again. When every pick fits in two lines there is no toggle and the expanded state is cleared (:97-100), so the next
 *    overflow folds again. With no picks the expanded state is cleared (:38).
 *  - Widths: the app measures the text with the text scale (ChipTextMeasure). The web has the real laid-out widths: each fit
 *    draws every chip once before the page is painted (a layout effect), reads the widths of the chips and of one "+N more"
 *    probe per hidden count, and applies the app's chipsShownInLines to them.
 *
 * Pure functions (tests call them directly): pickedLinesOf, pickedChipsShownInLines, pickedFoldOf, pickedLabel.
 */
import * as React from "react";
import type { IdLabel } from "../api";
import type { PinnedState } from "../../ui/props";
import { Chip } from "../../ui/Chip";
import { Pressable, classes } from "../../ui/Pressable";
import { resolveText, text } from "../../ui/text";

/** IdPicker.pickedBelowLines (criterion_id_picker.dart:120). */
export const PICKED_BELOW_LINES = 2;
/** StashTokens.minTouchTarget: no chip is narrower than this (chip_fold.dart:77-80 uses it to cap how many are measured). */
export const PICKED_MIN_TOUCH = 48;

/** The shown label of a pick: the name, or the id (`s.label ?? s.id`, criterion_id_picker_picked.dart:23). */
export function pickedLabel(i: IdLabel): string {
  return i.label ?? i.id;
}

/** chip_fold.dart _linesOf: the lines a wrapped row of this width needs for children `widths` wide. */
export function pickedLinesOf(widths: ReadonlyArray<number>, width: number, spacing: number): number {
  let lines = 0;
  let run = 0;
  for (const w of widths) {
    if (lines === 0 || run + spacing + w > width) { lines++; run = w; } else run += spacing + w;
  }
  return lines;
}

/** chip_fold.dart chipsShownInLines: how many of `count` chips, in order, stay on `maxLines` lines when the rest need a
 *  "+N more" chip after them: all of them when they fit as they are; 0 when not even one fits beside "+N more". */
export function pickedChipsShownInLines(a: {
  readonly count: number; readonly width: number; readonly spacing: number; readonly maxLines: number;
  readonly chipWidth: (i: number) => number; readonly moreWidth: (hidden: number) => number;
}): number {
  const cap = Math.max(1, Math.min(a.count, Math.floor((a.maxLines * (a.width + a.spacing)) / (PICKED_MIN_TOUCH + a.spacing))));
  const widths: number[] = [];
  for (let i = 0; i < cap; i++) widths.push(Math.max(0, Math.min(a.chipWidth(i), a.width)));
  if (cap === a.count && pickedLinesOf(widths, a.width, a.spacing) <= a.maxLines) return a.count;
  for (let k = cap < a.count ? cap : cap - 1; k > 0; k--) {
    if (pickedLinesOf([...widths.slice(0, k), a.moreWidth(a.count - k)], a.width, a.spacing) <= a.maxLines) return k;
  }
  return 0;
}

/** _pickedFolded (:68-122): what to draw for `count` picks. `fitting` = chips that fit two lines; `expanded` = the app's
 *  `_pickedAll`. `overflow` false = every pick fits (no toggle, the expanded state is cleared). `showMore` = the "+N more"
 *  toggle (with `hidden` = N); `showLess` = the "Show less" toggle. */
export function pickedFoldOf(count: number, fitting: number, expanded: boolean): {
  readonly shown: number; readonly hidden: number; readonly overflow: boolean; readonly showMore: boolean; readonly showLess: boolean;
} {
  if (fitting >= count) return { shown: count, hidden: 0, overflow: false, showMore: false, showLess: false };
  const shown = expanded ? count : fitting;
  const hidden = count - shown;
  return { shown, hidden, overflow: true, showMore: hidden > 0, showLess: expanded };
}

export interface PickedChipsProps {
  readonly picked: ReadonlyArray<IdLabel>;
  /** "above": every chip, no fold (the Feed's default). "below": folded to two lines with "+N more". */
  readonly placement: "above" | "below";
  /** The app's `_pickedAll`: every pick is shown ("+N more" pressed). Only used with placement "below". */
  readonly expanded: boolean;
  readonly onExpanded: (expanded: boolean) => void;
  /** The cross of a chip. */
  readonly onRemove: (item: IdLabel) => void;
  /** The last chip was removed: the picker puts the focus back in its search box. */
  readonly onNoneLeft?: () => void;
  /** Gallery and tests: a forced look on the fold toggle or on one chip's cross (by index). */
  readonly pins?: { readonly toggle?: PinnedState; readonly remove?: { readonly index: number; readonly state: PinnedState } };
}

interface Fit { readonly sig: string; readonly fitting: number }

/** C-F123: the fold toggle. "+N more" (a text chip with an outline) while folded, "Show less" while expanded. */
export function PickedToggle(props: { readonly hidden: number; readonly expanded: boolean; readonly onPress: () => void; readonly pin?: PinnedState }): React.ReactElement {
  return props.expanded ? (
    <Chip componentId="C-F123" variant="outline" size="sm" label={text("sceneShowLess")} pin={props.pin} onPress={props.onPress} />
  ) : (
    <Chip componentId="C-F123" variant="outline" size="sm" label={text("reelsFilterByMore", { count: props.hidden })}
      ariaLabel={text("reelsFilterByMoreA11y", { count: props.hidden })} pin={props.pin} onPress={props.onPress} />
  );
}

/** One picked chip: the prototype's markup (a lit chip with its label and a cross button). The chip itself is not a control
 *  (nothing happens when it is pressed: the app's chip has only `onRemove`), so it is a plain span and the cross is the one tab
 *  stop; the kit's Chip would make the whole chip a focusable button as well. */
function PickedChip(props: { readonly item: IdLabel; readonly onRemove: () => void; readonly pin?: PinnedState }): React.ReactElement {
  const label = pickedLabel(props.item);
  return (
    <span className="ts-chip ts-chip--lit ts-chip--sm">
      <span className="ts-chip__label">{label}</span>
      <Pressable className={classes("ts-chip__remove")} labelText={resolveText(text("browseChipRemove", { label }))} pin={props.pin}
        onPress={() => props.onRemove()}>
        <span className="ts-icon ts-icon--close" aria-hidden="true" />
      </Pressable>
    </span>
  );
}

/** C-F122 and C-F123. Draws nothing while there are no picks. */
export function PickedChips(props: PickedChipsProps): React.ReactElement | null {
  const { picked, placement, expanded, onExpanded, onRemove, onNoneLeft, pins } = props;
  const below = placement === "below";
  const wrapRef = React.useRef<HTMLDivElement>(null);
  const stripRef = React.useRef<HTMLDivElement>(null);
  const probeRef = React.useRef<HTMLDivElement>(null);
  const [width, setWidth] = React.useState(0);
  const [fit, setFit] = React.useState<Fit | null>(null);
  const focusAfter = React.useRef<number | null>(null);
  const n = picked.length;

  const sig = [width, ...picked.map((p) => p.id + "=" + pickedLabel(p))].join("\u0001");
  const measuring = below && n > 0 && width > 0 && (fit === null || fit.sig !== sig);
  const fold = below && !measuring && fit !== null && width > 0 ? pickedFoldOf(n, fit.fitting, expanded) : null;

  // The strip's width (the fit is by width; a change of height never matters).
  React.useLayoutEffect(() => {
    const el = wrapRef.current;
    if (el === null || !below) return undefined;
    const read = (): void => { const w = el.clientWidth; setWidth((cur) => (cur === w ? cur : w)); };
    read();
    if (typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [below, n > 0]);

  // The measure pass: every chip is drawn, widths are read, and the app's chipsShownInLines decides (before the paint).
  React.useLayoutEffect(() => {
    if (!measuring) return;
    const strip = stripRef.current;
    const probes = probeRef.current;
    if (strip === null || probes === null) return;
    const cs = getComputedStyle(strip);
    const spacing = parseFloat(cs.columnGap) || 0;
    const avail = strip.clientWidth;
    const kids = Array.from(strip.children) as HTMLElement[];
    const probeKids = Array.from(probes.children) as HTMLElement[];
    const w = (el: HTMLElement | undefined): number => (el === undefined ? 0 : el.getBoundingClientRect().width);
    const fitting = avail <= 0 ? n : pickedChipsShownInLines({
      count: n, width: avail, spacing, maxLines: PICKED_BELOW_LINES,
      chipWidth: (i) => w(kids[i]),
      moreWidth: (hidden) => w(probeKids[Math.min(Math.max(hidden, 1), probeKids.length) - 1]),
    });
    setFit({ sig, fitting });
  });

  // Every pick fits in two lines: the expanded state is cleared (:97-100); no picks: cleared too (:38).
  React.useEffect(() => {
    if (!expanded) return;
    if (n === 0 || (fold !== null && !fold.overflow)) onExpanded(false);
  }, [expanded, n, fold === null ? null : fold.overflow]);

  // After a cross: the focus goes to the cross now at that place, else the search box.
  React.useLayoutEffect(() => {
    const at = focusAfter.current;
    if (at === null) return;
    focusAfter.current = null;
    const crosses = wrapRef.current === null ? [] : Array.from(wrapRef.current.querySelectorAll<HTMLElement>(".ts-chip__remove"));
    const to = crosses[Math.min(at, crosses.length - 1)];
    if (to !== undefined) { try { to.focus({ preventScroll: true }); } catch { /* a courtesy */ } } else if (onNoneLeft) onNoneLeft();
  }, [n]);

  if (n === 0) return null;
  const shownCount = below ? (measuring || fold === null ? n : fold.shown) : n;
  const remove = (i: number): void => { focusAfter.current = i; onRemove(picked[i]); };

  return (
    <div ref={wrapRef} className="ts-fsv-picker__picked" data-component="C-F122" data-fold={fold === null ? undefined : fold.overflow ? (expanded ? "expanded" : "folded") : "fits"}>
      <div ref={stripRef} className="ts-chip-row ts-chip-row--wrap">
        {picked.slice(0, shownCount).map((p, i) => (
          <PickedChip key={p.id} item={p} onRemove={() => remove(i)}
            pin={pins?.remove !== undefined && pins.remove.index === i ? pins.remove.state : undefined} />
        ))}
        {fold !== null && fold.showMore ? (
          <PickedToggle key="toggle" hidden={fold.hidden} expanded={false} pin={pins?.toggle} onPress={() => onExpanded(true)} />
        ) : fold !== null && fold.showLess ? (
          <PickedToggle key="toggle" hidden={0} expanded pin={pins?.toggle} onPress={() => onExpanded(false)} />
        ) : null}
      </div>
      {measuring ? (
        <div ref={probeRef} className="ts-fsv-picked-probe" aria-hidden="true">
          {picked.map((_, i) => (
            <Chip key={i} variant="outline" size="sm" label={text("reelsFilterByMore", { count: i + 1 })} />
          ))}
        </div>
      ) : null}
    </div>
  );
}
