// FD-10: the Feed's sort order list (C-F41). DL-02: on a desktop it is a menu hanging from the sort button (kit AnchoredWindow,
// variant "menu", no title, no close X, clear barrier), not a sheet in the middle of the window. One choice row per order, in
// the order given; the current order has the tick. Choosing a row applies the order and closes the menu (onSelect, then
// onDismiss); Escape, an outside click and Back close it and focus returns to the sort button. It draws and calls back only:
// it reads and saves nothing. Texts come from the app table through text() (ui/text.ts).
import * as React from "react";
import type { FeedSort } from "./api";
import type { PinnedState, SortSheetProps, Text } from "../ui/props";
import { AnchoredWindow, WindowFrame } from "../ui/AnchoredWindow";
import { WindowRow } from "../ui/WindowRow";
import { text } from "../ui/text";

/** The name of each order (the app's feedSortLabel texts). */
const SORT_TEXT: Readonly<Record<FeedSort, Text>> = {
  smart: text("feedSortForYou"),
  created_at: text("feedSortRecentlyAdded"),
  updated_at: text("feedSortRecentlyUpdated"),
  play_count: text("feedSortMostViewed"),
  title: text("feedSortTitle"),
  random: text("feedSortRandom"),
};

/** SortSheetProps plus two gallery-only inputs (the gallery draws the prototype's pinned looks and static pictures). */
export interface SortSheetViewProps extends SortSheetProps {
  /** Gallery only: the box is drawn where it is put, without placement, focus handling or history entry (WindowFrame). */
  readonly staticView?: boolean;
  /** Gallery only: forces the hover or keyboard-focus look on one row. */
  readonly pinned?: { readonly sort: FeedSort; readonly pin: PinnedState };
}

/** Arrow keys, Home and End between the rows (the kit's AnchoredWindow has none; the card menu adds the same in Menu.tsx). */
function onRowKeys(e: React.KeyboardEvent<HTMLDivElement>): void {
  const rows = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("button.ts-window-row:not(:disabled)"));
  if (rows.length === 0) return;
  const at = rows.indexOf(document.activeElement as HTMLElement);
  let next = -1;
  if (e.key === "ArrowDown") next = at < 0 ? 0 : (at + 1) % rows.length;
  else if (e.key === "ArrowUp") next = at < 0 ? rows.length - 1 : (at - 1 + rows.length) % rows.length;
  else if (e.key === "Home") next = 0;
  else if (e.key === "End") next = rows.length - 1;
  else return;
  e.preventDefault();
  e.stopPropagation();
  rows[next].focus();
}

export function SortSheet(props: SortSheetViewProps): React.ReactElement | null {
  const { open, sorts, current, onSelect, onDismiss, staticView, pinned, overlays, anchor, align } = props;
  const choose = (sort: FeedSort): void => {
    onSelect(sort);
    onDismiss();
  };
  const rows = (
    <div className="ts-menu-list" onKeyDown={onRowKeys}>
      {sorts.map((sort) => (
        <WindowRow
          key={sort}
          componentId="C-F41"
          kind="choice"
          text={SORT_TEXT[sort]}
          selected={sort === current}
          pin={pinned && pinned.sort === sort ? pinned.pin : undefined}
          onPress={() => choose(sort)}
        />
      ))}
    </div>
  );
  if (staticView) {
    return <WindowFrame componentId="C-F41" open variant="menu" ariaLabel={text("feedSortTitleSheet")}>{rows}</WindowFrame>;
  }
  return (
    <AnchoredWindow componentId="C-F41" open={open && !!anchor} anchor={anchor ?? null} align={align ?? "start"} variant="menu"
      ariaLabel={text("feedSortTitleSheet")} overlays={overlays} onDismiss={onDismiss}>
      {rows}
    </AnchoredWindow>
  );
}
