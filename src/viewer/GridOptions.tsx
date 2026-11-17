/**
 * IV-15 GridOptions.tsx: the grid's Options window (C-IV17; the app's image_viewer_modes.dart _gridOptions 452-554; PLAN-GALLERY IV-145,
 * IV-146). A small window hanging from the bar's Options button (the kit's AnchoredWindow, one RT-01 entry while open; Escape and a click
 * outside close it; a choice does not close it): title "Grid options", the "Full resolution" switch and the size control 4, 6, 9, 12.
 * The choices are the caller's: it keeps them for this visit and saves them in the Feed's preferences when a Feed stands behind the grid.
 *
 * NOT built: the "Slideshow" switch (the slideshow, IV-16, is not built) and the "Sort" row (the sort window, GV-07, is not built).
 * The window grows with the text size (the kit's window) and mirrors in right-to-left (the segmented control reads its arrow keys by direction).
 */
import * as React from "react";
import type { OverlayHistory } from "../shell/api";
import { AnchoredWindow } from "../ui/AnchoredWindow";
import { Segmented } from "../ui/Segmented";
import { SwitchRow } from "../ui/SwitchRow";
import { resolveText, text } from "../ui/text";
import { GRID_SIZES } from "./gridGeometry";

export interface GridOptionsProps {
  readonly open: boolean;
  /** The Options button the window hangs from. */
  readonly anchor: HTMLElement | null;
  readonly overlays?: OverlayHistory;
  /** The size in use (one of 4, 6, 9, 12). */
  readonly size: number;
  readonly fullRes: boolean;
  readonly onSize: (n: number) => void;
  readonly onFullRes: (on: boolean) => void;
  readonly onDismiss: () => void;
}

export function GridOptions(props: GridOptionsProps): React.ReactElement | null {
  const { open, anchor, overlays, size, fullRes, onSize, onFullRes, onDismiss } = props;
  const label = text("feedGridSizeLabel");
  // The window's end edge meets the button's end edge. AnchoredWindow mirrors its placement only with fitFrame (which the viewer must not
  // use: it holds the box inside the page's .ts-screen, under this layer), so in right-to-left the mirrored side is asked for here.
  const rtl = typeof document !== "undefined" && (document.documentElement.getAttribute("dir") === "rtl" || getComputedStyle(document.documentElement).direction === "rtl");
  return (
    <AnchoredWindow
      open={open && anchor !== null}
      anchor={anchor}
      align={rtl ? "start" : "end"}
      variant="compact"
      title={text("imageGridOptions")}
      holdPosition
      overStrip
      overlays={overlays}
      onDismiss={onDismiss}
    >
      <div className="ts-fs-settings__body ts-iv15-options" data-component="C-IV17" data-iv15-options="">
        <SwitchRow form="row" text={text("feedTheaterFullRes")} on={fullRes} onChange={onFullRes} />
        <div className="ts-fs-settings__row ts-fs-settings__row--stack">
          <span className="ts-fs-settings__label">{resolveText(label)}</span>
          <div className="ts-fs-settings__control">
            <Segmented
              hug
              label={label}
              options={GRID_SIZES.map((n) => ({ value: n, text: String(n), label: text("feedGridSize", { count: n }) }))}
              value={size}
              onChange={onSize}
            />
          </div>
        </div>
      </div>
    </AnchoredWindow>
  );
}
