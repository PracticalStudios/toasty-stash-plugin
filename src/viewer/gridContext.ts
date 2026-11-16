/**
 * IV-15 gridContext.ts: what the Feed hands the viewer's grid for ONE open (PLAN-GALLERY IV-137, IV-138, IV-146, IV-149, IV-150, F-184).
 * A tiny module on purpose (the Feed imports it): the grid itself is in the lazily loaded viewer chunk.
 *
 *   - the Feed's saved grid size and full-resolution switch (the plugin's Feed preferences, PREF-01), the start of IV-137 / IV-138;
 *   - `save`, the Feed's own way to save a choice the Options window makes (the Feed's applySettings): absent when no Feed stands behind
 *     the grid (a reload on the address, an opener that is not the Feed), then the choice is kept for this visit only;
 *   - the Feed card's prepared pictures (its collage): the grid's first page before the list is read (F-184);
 *   - the gallery's picture count (the page count before the list is read).
 *
 * One entry; the layer reads it when it mounts and clears it when it unmounts, and it expires after SEED_TTL_MS, so a request the viewer refused can
 * never seed a later open. It holds no timers.
 */

import type { PreparedPicture } from "../feed/galleryPrep";

/** A context older than this is not used (the Feed waits at most 5 s for the host to attach). */
export const GRID_CONTEXT_TTL_MS = 10_000;

export interface GridContext {
  readonly galleryId: string;
  /** The Feed's saved grid size (0 or another value: by window width) and its saved full-resolution switch. */
  readonly gridSize: number;
  readonly fullRes: boolean;
  /** The gallery's picture count (0: unknown). */
  readonly count: number;
  /** The card's prepared pictures in the gallery's order (their thumbnails), or null. */
  readonly pictures: ReadonlyArray<PreparedPicture> | null;
  /** Saves a choice of the Options window in the Feed's preferences ("gridSize" or "theaterFullRes"). */
  readonly save?: (key: "gridSize" | "theaterFullRes", value: number | boolean) => void;
}

let held: { readonly at: number; readonly ctx: GridContext } | null = null;

/** The Feed sets the context just before it asks the viewer to open (and clears it when the open was refused). */
export function setGridContext(ctx: GridContext | null, now: number = Date.now()): void {
  held = ctx === null ? null : { at: now, ctx };
}

/** The context of the gallery the layer opened: another gallery's or an expired one is not given. It is NOT cleared here (a layer can render
 *  its first state twice); the layer clears it with `setGridContext(null)` when it unmounts. */
export function peekGridContext(galleryId: string | null, now: number = Date.now()): GridContext | null {
  const h = held;
  if (h === null || galleryId === null || h.ctx.galleryId !== galleryId || now - h.at > GRID_CONTEXT_TTL_MS) return null;
  return h.ctx;
}
