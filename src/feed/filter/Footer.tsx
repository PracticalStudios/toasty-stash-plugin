/**
 * FD-11a Footer.tsx: the Feed filter window's footer (C-F84): "Clear filters" (text button) and "Apply" (filled button),
 * in the app's order, two equal halves; a short window (under 480 px tall) keeps each button at its own width and the
 * footer scrolls sideways; at large text a pair that no longer fits stacks (each button full width), never cut.
 * App: features/feed/ui/feed_sheets.dart:236-271 (the footer's LayoutBuilder, keys feed-filter-clear / feed-filter-apply).
 * It draws and calls back only; the window passes `dispatch({type:"clearAll"})` and `dispatch({type:"apply"})`.
 */
import * as React from "react";
import type { PinnedState } from "../../ui/props";
import { Button } from "../../ui/Button";
import { classes } from "../../ui/Pressable";
import { text } from "../../ui/text";

export interface FeedFilterFooterProps {
  /** Clear filters: clears the saved picks and the applied filters and closes (feed_sheets.dart:246-253). */
  readonly onClear: () => void;
  /** Apply: the whole draft becomes the applied filters and the window closes (feed_sheets.dart:259-266). */
  readonly onApply: () => void;
  /** Own-width buttons and a sideways scroll, drawn for a short window. The CSS applies the same rule by itself under
   *  480 px of window height (feed_sheets.dart:233-235); this flag is for the gallery's picture. */
  readonly shortWindow?: boolean;
  /** Gallery only. The app's Apply is never disabled (feed_sheets.dart:256-266: onPressed always set); the window
   *  passes nothing here. */
  readonly applyDisabled?: boolean;
  /** Gallery only: forces a look on a button. */
  readonly pins?: { readonly clear?: PinnedState; readonly apply?: PinnedState };
}

/** C-F84. Placed as the Sheet's `footer` (a single child that fills the footer). */
export function FeedFilterFooter(props: FeedFilterFooterProps): React.ReactElement {
  const { onClear, onApply, shortWindow, applyDisabled, pins } = props;
  return (
    <div className={classes("ts-fs-foot", shortWindow && "is-short")} data-component="C-F84">
      <Button variant="text" text={text("feedClearFilters")} onPress={onClear} pin={pins?.clear} />
      <Button variant="filled" text={text("feedApplyFilters")} onPress={onApply} disabled={applyDisabled} pin={pins?.apply} />
    </div>
  );
}
