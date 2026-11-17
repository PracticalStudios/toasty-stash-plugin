/**
 * IV-15 gridGeometry.ts: the grid mode's geometry and page arithmetic (pure: no React, no DOM, no timers). Port of the app's
 * lib/features/image/ui/viewer_grid_cell.dart ViewerGridGeometry (37-62, 100-150) and the page rules of viewer_grid.dart
 * (PLAN-GALLERY IV-137, IV-153, C-IV16).
 *
 * THE LAYOUT IS THE FEED THEATER'S, NOT A COPY: `theaterAlbumLayout` and `theaterMaxHeight` of src/feed/albumLayout.ts
 * (piece FD-07), fed the app's geometry:
 *   stage  = the window minus the 48 px bar and, from 600 px of width, two 48 px chevron columns;
 *   frame  = width: the stage's width (whole pixels); height: min(stage height, 90 % of the window), centred in the stage.
 * The layout fills the frame's width with its own offsetX on each side; `gridFrame` gives the box the photos really cover.
 *
 * Worked figures (the plan's own check): the prototype's first 9 photos at 1440 x 900: stage 1344 x 852, max height 810, frame
 * 1098 x 810, offsetX 123; at 800 x 900: stage 704 x 852, frame 680 x 810, offsetX 12.
 *
 * Cost: a layout is scored once per (sizes, width, height) and kept in a 16-entry cache (the app's ViewerGridLayouts); one
 * scoring measured here (node, cold): 4 photos 0.01 ms, 6 0.05 ms, 9 3.5 ms, 12 26 ms; three pages are laid out per window size.
 */

import type { AlbumImageSize, AlbumLayout } from "../feed/api";
import { feedGridSizes, theaterAlbumLayout, theaterMaxHeight } from "../feed/albumLayout";

/** The grid bar's height (the app's minTouchTarget). */
export const GRID_BAR_PX = 48;
/** From this window width the chevron columns exist (viewer_grid_cell.dart chevronsFromWidth). */
export const GRID_CHEVRONS_FROM_PX = 600;
/** One chevron column's width. */
export const GRID_CHEVRON_PX = 48;
/** The page slide (durState) in ms. */
export const GRID_SLIDE_MS = 240;
/** The grid sizes offered (D247): the Feed's own list. */
export const GRID_SIZES: ReadonlyArray<number> = feedGridSizes;
/** The layout cache's size (viewer_grid_cell.dart ViewerGridLayouts._max). */
const LAYOUT_CACHE_MAX = 16;

export interface GridWindow {
  readonly width: number;
  readonly height: number;
}

export interface GridStage {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface GridGeometry {
  readonly window: GridWindow;
  readonly stage: GridStage;
  /** The two chevron columns exist (window width from 600 px). */
  readonly chevrons: boolean;
  /** The frame's layout width: the stage's whole-pixel width. */
  readonly frameWidth: number;
  /** The frame's layout height: min(stage height, 90 % of the window), at least 1. */
  readonly maxHeight: number;
}

/** The stage and the frame limits for a window (viewer_grid_cell.dart:37-62, no safe area on a desktop page). */
export function gridGeometry(win: GridWindow): GridGeometry {
  const w = Math.max(0, Math.floor(win.width));
  const h = Math.max(0, Math.floor(win.height));
  const chevrons = w >= GRID_CHEVRONS_FROM_PX;
  const side = chevrons ? GRID_CHEVRON_PX : 0;
  const stage: GridStage = {
    left: side,
    top: GRID_BAR_PX,
    width: Math.max(0, w - 2 * side),
    height: Math.max(0, h - GRID_BAR_PX),
  };
  return {
    window: { width: w, height: h },
    stage,
    chevrons,
    frameWidth: Math.max(1, Math.floor(stage.width)),
    maxHeight: Math.max(1, Math.min(Math.floor(stage.height), theaterMaxHeight(h))),
  };
}

const cache = new Map<string, AlbumLayout>();

/**
 * Keeps the mosaic's cells inside the frame and apart. The theater layout, scaled down to the stage's height, rounds each cell's
 * x, y, width and height on their own, so a cell can end 1 or 2 px past the frame (the right edge, the bottom) or reach 1 px into
 * its neighbour. Here a cell is cut back to the frame, and where two cells overlap the left (or upper) one gives up the overlap
 * (the one cut is the cell that starts first, so no origin moves). The Feed's own theater keeps the layout as the app has it.
 */
export function snapGridCells(layout: AlbumLayout, frameWidth: number): AlbumLayout {
  const fw = Math.max(0, frameWidth - 2 * layout.offsetX);
  const cells = layout.cells.map((c) => ({
    x: c.x,
    y: c.y,
    w: Math.max(1, Math.min(c.w, fw - c.x)),
    h: Math.max(1, Math.min(c.h, layout.total - c.y)),
  }));
  for (let a = 0; a < cells.length; a++) {
    for (let b = 0; b < cells.length; b++) {
      if (a === b) continue;
      const A = cells[a];
      const B = cells[b];
      const dx = Math.min(A.x + A.w, B.x + B.w) - Math.max(A.x, B.x);
      const dy = Math.min(A.y + A.h, B.y + B.h) - Math.max(A.y, B.y);
      if (dx <= 0 || dy <= 0) continue;
      // A is the one that starts first on the axis with the smaller overlap (ties: the one earlier in the list)
      if (dx <= dy) {
        if (A.x < B.x || (A.x === B.x && a < b)) A.w = Math.max(1, A.w - dx);
      } else if (A.y < B.y || (A.y === B.y && a < b)) A.h = Math.max(1, A.h - dy);
    }
  }
  return { cells, total: layout.total, offsetX: layout.offsetX };
}

/** The page's mosaic (the Feed theater's coverage-scored layout) for these photo sizes in this geometry; cached. */
export function gridLayoutFor(sizes: ReadonlyArray<AlbumImageSize>, geom: GridGeometry): AlbumLayout {
  let key = geom.frameWidth + "|" + geom.maxHeight;
  for (const s of sizes) key += "|" + s.width + "x" + s.height;
  const hit = cache.get(key);
  if (hit !== undefined) {
    cache.delete(key);
    cache.set(key, hit); // most recently used last
    return hit;
  }
  // the Feed theater's own candidate cap (albumTheaterCandidateCap, 20000: the plan's figures); the app's grid passes 1200 and finds another mosaic for the same photos
  const layout = snapGridCells(theaterAlbumLayout(sizes, geom.frameWidth, geom.maxHeight), geom.frameWidth);
  if (cache.size >= LAYOUT_CACHE_MAX) {
    const first = cache.keys().next();
    if (!first.done) cache.delete(first.value);
  }
  cache.set(key, layout);
  return layout;
}

/** The box the photos cover (the layout's offsetX on each side of the stage's width; its height is the layout's total). */
export function gridFrame(layout: AlbumLayout, geom: GridGeometry): { readonly width: number; readonly height: number; readonly offsetX: number } {
  return { width: Math.max(0, geom.frameWidth - 2 * layout.offsetX), height: layout.total, offsetX: layout.offsetX };
}

/** A photo's size for the layout: a missing side counts as 1 (an unknown photo is square), as the Feed's collage does. */
export function gridSizeOf(p: { readonly width: number | null; readonly height: number | null }): AlbumImageSize {
  return { width: p.width ?? 1, height: p.height ?? 1 };
}

/** Pages of `total` photos at `size` per page (at least 1). */
export function gridPageCount(total: number, size: number): number {
  return size <= 0 ? 1 : Math.max(1, Math.ceil(total / size));
}

/** The page holding list position `index`. */
export function gridPageOf(index: number, size: number): number {
  return size <= 0 ? 0 : Math.max(0, Math.floor(index / size));
}

/** A page number held to the pages that exist. */
export function gridClampPage(page: number, total: number, size: number): number {
  return Math.max(0, Math.min(page, gridPageCount(total, size) - 1));
}

/** The page's list positions: `[start, end)`. */
export function gridPageRange(page: number, total: number, size: number): { readonly start: number; readonly end: number } {
  const start = Math.max(0, page * size);
  return { start, end: Math.max(start, Math.min(total, start + size)) };
}

/** The size when nothing is chosen: 6 below 600 px of width, 9 from 600 px (D106.4). */
export function gridDefaultSize(windowWidth: number): number {
  return windowWidth >= GRID_CHEVRONS_FROM_PX ? 9 : 6;
}

/** Photos per page (IV-137): this visit's Options choice, else the Feed's saved size, else the default by window width. Only the
 *  four offered sizes count as a choice; anything else (0 = by device) falls through. */
export function gridSizeFor(visitChoice: number | null, saved: number | null, windowWidth: number): number {
  if (visitChoice !== null && GRID_SIZES.includes(visitChoice)) return visitChoice;
  if (saved !== null && GRID_SIZES.includes(saved)) return saved;
  return gridDefaultSize(windowWidth);
}

/** The full-resolution switch (IV-138): this visit's choice, else the Feed's saved value, else off. */
export function gridFullResFor(visitChoice: boolean | null, saved: boolean | null): boolean {
  return visitChoice ?? saved ?? false;
}

/** The page after a size change: the page holding the first photo of the page shown (viewer_grid.dart didUpdateWidget). */
export function gridPageAfterResize(page: number, oldSize: number, newSize: number, total: number): number {
  return gridClampPage(newSize <= 0 ? 0 : Math.floor((page * oldSize) / newSize), total, newSize);
}
