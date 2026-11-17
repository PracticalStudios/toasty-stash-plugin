// HM-02: C-H09 Home's chip bar, with C-H11 (the divider) and C-H12 (the chip skeleton). Chip pills are the kit's Chip
// (C-H10; joining chips, C-H13, are its `joining` prop); the row that scrolls, with its edge buttons for a mouse, is the
// shared EdgeScroller (C-W15). The bar draws what the controller's view gives (ChipBarProps) and calls back.
// Keyboard: the chips are plain buttons in Tab order inside one named group; the chosen chip is pressed (aria-pressed).
// For you: pressing it while chosen, right-click, the Menu key or Shift + F10 open its style window (decision 40,
// onForYouMenu). Other chips take no menu (D170 and the prototype give none). Styles: src/ui/home/hm-02.css and
// src/ui/scroller/hm-02.css.
import * as React from "react";
import type { HomeChip } from "./api";
import type { ChipBarProps } from "../ui/props";
import { Chip } from "../ui/Chip";
import { Skeleton } from "../ui/Skeleton";
import { EdgeScroller, type EdgeScrollerPin } from "../ui/EdgeScroller";
import { resolveText, text } from "../ui/text";
import { animateScroll } from "../feed/scrollMotion";

/** Gallery only. */
export interface ChipBarExtras {
  readonly pinScroller?: EdgeScrollerPin;
  /** Home chip sort: the Sort chip, pinned at the end of the bar outside the scrolling chips (SortControl.tsx); null on For you. */
  readonly sortNode?: React.ReactNode;
}

/** C-H11: the thin line between For you and the row chips. */
export function ChipDivider(): React.ReactElement {
  return <span className="ts-home-divider" data-component="C-H11" aria-hidden="true" />;
}

/** C-H12: three skeleton chips while the rows are read. */
export function ChipSkeletons(): React.ReactElement {
  return <>{[0, 1, 2].map((i) => <Skeleton key={i} componentId="C-H12" shape="chip" />)}</>;
}

export function ChipBar(props: ChipBarProps & ChipBarExtras): React.ReactElement {
  const { chips, labelOf, selectedId, state, customizeDisabled, joiningIds, onSelect, onReselect, onForYouMenu, onCustomize, onRetry, refreshNode, onReshuffle, pinScroller, sortNode } = props;
  const row = React.useRef<HTMLDivElement | null>(null);
  const placed = React.useRef(false);

  // The chosen chip is scrolled to the middle of the row at start and whenever it changes.
  React.useLayoutEffect(() => {
    const el = row.current;
    const chip = el === null ? null : el.querySelector<HTMLElement>(".ts-chip.is-selected");
    if (el === null || chip === null) return undefined;
    const rowBox = el.getBoundingClientRect();
    const chipBox = chip.getBoundingClientRect();
    const left = el.scrollLeft + (chipBox.left - rowBox.left) - (el.clientWidth - chipBox.width) / 2;
    const target = Math.max(0, left);
    let stop: (() => void) | undefined;
    // M-058: ensureVisible over durFade (220 ms) on easeSheet (home_chip_bar.dart:242-243); the first placement is a jump.
    if (placed.current) stop = animateScroll(el, "x", target, "--ts-dur-fade", "--ts-ease-sheet");
    else el.scrollLeft = target;
    placed.current = true;
    return stop;
  }, [selectedId, chips.length]);

  // The anchor of the For you window is the For you chip, always the first chip of the row.
  const forYouAnchor = (): void => {
    const el = row.current === null ? null : row.current.querySelector<HTMLElement>(".ts-chip");
    if (el !== null) onForYouMenu(el);
  };

  const view = (chip: HomeChip): React.ReactElement => {
    if (chip.kind === "customize") {
      return <Chip key={chip.id} componentId="C-H10" iconOnly icon="tune" label={text("homeCustomizeButton")} disabled={customizeDisabled}
        joining={joiningIds.has(chip.id)} onPress={onCustomize} />;
    }
    const chosen = chip.id === selectedId;
    if (chip.kind === "foryou") {
      return <Chip key={chip.id} componentId="C-H10" label={text("forYouLabel")} selected={chosen} icon={chosen ? "expand-more" : undefined}
        joining={joiningIds.has(chip.id)} onPress={() => (chosen ? forYouAnchor() : onSelect(chip.id))} onMenu={forYouAnchor} />;
    }
    return <Chip key={chip.id} componentId="C-H10" label={labelOf(chip)} selected={chosen} joining={joiningIds.has(chip.id)}
      onPress={() => (chosen ? onReselect(chip.id) : onSelect(chip.id))} />;
  };

  const first = chips[0];
  const hasForYou = first !== undefined && first.kind === "foryou";
  const rest = hasForYou ? chips.slice(1) : chips;
  const rows = rest.filter((c) => c.kind !== "customize");
  const customize = rest.filter((c) => c.kind === "customize");
  return (
    <div className="ts-home-chipbar" data-component="C-H09">
      <EdgeScroller fill rowClassName="ts-chip-row ts-home-chipbar__scroll" rowRole="group" rowLabel={resolveText(text("homeChipsLabel"))} rowRef={row} pin={pinScroller}>
        {hasForYou && first !== undefined ? view(first) : null}
        {hasForYou ? <ChipDivider /> : null}
        {state === "loading" ? <ChipSkeletons /> : null}
        {rows.map(view)}
        {state === "retry" ? <Chip componentId="C-H10" iconOnly icon="refresh" label={text("browseRetry")} onPress={onRetry} /> : null}
        {onReshuffle !== undefined ? <Chip componentId="C-H10" iconOnly icon="shuffle" label={text("browseReshuffle")} onPress={onReshuffle} /> : null}
        {customize.map(view)}
      </EdgeScroller>
      {refreshNode !== undefined && refreshNode !== null ? <div className="ts-home-chipbar__fixed">{refreshNode}</div> : null}
      {sortNode !== undefined && sortNode !== null ? <div className="ts-home-chipbar__fixed ts-home-chipbar__sort">{sortNode}</div> : null}
    </div>
  );
}
