// HM-02: C-H09 Home's chip bar, with C-H11 (the divider) and C-H12 (the chip skeleton). Chip pills are the kit's Chip
// (C-H10; joining chips, C-H13, are its `joining` prop); the row that scrolls, with its edge buttons for a mouse, is the
// shared EdgeScroller (C-W15). The bar draws what the controller's view gives (ChipBarProps) and calls back.
// Keyboard: the chips are plain buttons in Tab order inside one named group; the chosen chip is pressed (aria-pressed).
// For you: pressing it while chosen, right-click, the Menu key or Shift + F10 open its style window (decision 40,
// onForYouMenu). D257: a hold on any chip (500 ms, right-click, Shift + F10, the Menu key) is onHoldChip (chipHold.ts): a row chip opens Stash's own list. Styles: src/ui/home/hm-02.css and
// src/ui/scroller/hm-02.css.
import * as React from "react";
import type { HomeChip } from "./api";
import type { ChipBarProps } from "../ui/props";
import { Chip } from "../ui/Chip";
import { Skeleton } from "../ui/Skeleton";
import { EdgeScroller, type EdgeScrollerPin } from "../ui/EdgeScroller";
import { resolveText, text } from "../ui/text";
import { animateScroll } from "../feed/scrollMotion";
import { useChipHold } from "./chipHold";

/** Gallery only. */
export interface ChipBarExtras {
  readonly pinScroller?: EdgeScrollerPin;
  /** Home chip sort: the Sort chip, pinned at the end of the bar outside the scrolling chips (SortControl.tsx); null on For you. */
  readonly sortNode?: React.ReactNode;
  /** D257: a chip was held (500 ms, right-click, Shift + F10 or the Menu key): a row chip's id, or "foryou". Not for the pinned Sort chip. */
  readonly onHoldChip?: (chipId: string, chip: HTMLElement) => void;
  /** Chip preload: these chips were pointed at or focused (`pointed`), or scrolled into view by the reader. Needs onHoldChip (its mark). */
  readonly onHintChips?: (chipIds: ReadonlyArray<string>, pointed: boolean) => void;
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
  const { chips, labelOf, selectedId, state, joiningIds, onSelect, onReselect, onForYouMenu, onRetry, refreshNode, onReshuffle, pinScroller, sortNode, onHoldChip, onHintChips } = props;
  const row = React.useRef<HTMLDivElement | null>(null);
  const bar = React.useRef<HTMLDivElement | null>(null);
  useChipHold(bar, (id, chip) => { if (onHoldChip !== undefined) onHoldChip(id, chip); });
  const placed = React.useRef(false);

  // Chip preload: a chip the pointer or the focus lands on, and the chips the reader's own scroll (wheel, touch, edge button) brings into
  // view, are told to the screen. The bar's own scroll to the chosen chip is not the reader's.
  const hint = React.useRef(onHintChips);
  hint.current = onHintChips;
  React.useEffect(() => {
    const el = row.current;
    const root = bar.current;
    if (el === null || root === null) return undefined;
    const CHIP = ".ts-chip[data-hold-chip]";
    let userAt = 0;
    let timer: number | null = null;
    let last: string | null = null;
    let seen: ReadonlySet<string> | null = null;
    const inView = (): string[] => {
      const box = el.getBoundingClientRect();
      return Array.from(el.querySelectorAll<HTMLElement>(CHIP)).filter((c) => {
        const r = c.getBoundingClientRect();
        return r.right > box.left && r.left < box.right;
      }).map((c) => c.getAttribute("data-hold-chip") as string);
    };
    const chipOf = (t: EventTarget | null): string | null =>
      t instanceof Element ? t.closest(CHIP)?.getAttribute("data-hold-chip") ?? null : null;
    const point = (e: Event): void => {
      const id = chipOf(e.target);
      if (id !== null && id !== last && hint.current !== undefined) hint.current([id], true);
      last = id;
    };
    const touched = (e: Event): void => {
      if (e.type === "pointerdown" && chipOf(e.target) !== null) return; // a press on a chip is not a scroll
      if (seen === null) seen = new Set(inView());
      userAt = Date.now();
    };
    const scrolled = (): void => {
      if (Date.now() - userAt > 1500 || timer !== null) return;
      timer = window.setTimeout(() => {
        timer = null;
        const now = inView();
        const fresh = now.filter((id) => seen === null || !seen.has(id));
        seen = new Set(now);
        if (fresh.length > 0 && hint.current !== undefined) hint.current(fresh, false);
      }, 150);
    };
    el.addEventListener("pointerover", point);
    el.addEventListener("focusin", point);
    el.addEventListener("scroll", scrolled, { passive: true });
    for (const t of ["wheel", "touchstart", "pointerdown"]) root.addEventListener(t, touched, { capture: true, passive: true });
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      el.removeEventListener("pointerover", point);
      el.removeEventListener("focusin", point);
      el.removeEventListener("scroll", scrolled);
      for (const t of ["wheel", "touchstart", "pointerdown"]) root.removeEventListener(t, touched, { capture: true } as EventListenerOptions);
    };
  }, []);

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
    // Customize rows is the last row of the Sort window (SortControl.tsx), not a chip (D257).
    if (chip.kind === "customize") return <React.Fragment key={chip.id} />;
    const chosen = chip.id === selectedId;
    if (chip.kind === "foryou") {
      return <Chip key={chip.id} componentId="C-H10" label={text("forYouLabel")} selected={chosen} icon={chosen ? "expand-more" : undefined}
        joining={joiningIds.has(chip.id)} holdId={onHoldChip !== undefined ? chip.id : undefined} onPress={() => (chosen ? forYouAnchor() : onSelect(chip.id))} onMenu={forYouAnchor} />;
    }
    return <Chip key={chip.id} componentId="C-H10" label={labelOf(chip)} selected={chosen} joining={joiningIds.has(chip.id)}
      holdId={onHoldChip !== undefined ? chip.id : undefined} onPress={() => (chosen ? onReselect(chip.id) : onSelect(chip.id))} />;
  };

  const first = chips[0];
  const hasForYou = first !== undefined && first.kind === "foryou";
  const rest = hasForYou ? chips.slice(1) : chips;
  const rows = rest.filter((c) => c.kind !== "customize");
  return (
    <div className="ts-home-chipbar" data-component="C-H09" ref={bar}>
      <EdgeScroller fill rowClassName="ts-chip-row ts-home-chipbar__scroll" rowRole="group" rowLabel={resolveText(text("homeChipsLabel"))} rowRef={row} pin={pinScroller}>
        {hasForYou && first !== undefined ? view(first) : null}
        {hasForYou ? <ChipDivider /> : null}
        {state === "loading" ? <ChipSkeletons /> : null}
        {rows.map(view)}
        {state === "retry" ? <Chip componentId="C-H10" iconOnly icon="refresh" label={text("browseRetry")} onPress={onRetry} /> : null}
        {onReshuffle !== undefined ? <Chip componentId="C-H10" iconOnly icon="shuffle" label={text("browseReshuffle")} onPress={onReshuffle} /> : null}
      </EdgeScroller>
      {refreshNode !== undefined && refreshNode !== null ? <div className="ts-home-chipbar__fixed">{refreshNode}</div> : null}
      {/* Sort stays pinned at the end of the bar (REFINE-A 8); Customize rows moved into its window (D257). */}
      {sortNode !== undefined && sortNode !== null ? <div className="ts-home-chipbar__fixed ts-home-chipbar__sort">{sortNode}</div> : null}
    </div>
  );
}
