/**
 * Reels: the video frame (design REELS-STAGE-DESIGN-3.md, decisions 1a to 1h). Pure: no DOM.
 *
 * The video is never put in a box: its frame is the video's own shape, as large as the room allows: W = min(RW, RH x a), H = W / a,
 * centered in the room, square corners, on the wall. With Fill on (amendment A: the owner's standing rule keeps the Fill button, its F key
 * and its note) the frame is the room and the picture covers it, as "fill" means in the app. The CSS (src/ui/reels-desktop/rl-04.css)
 * draws the same numbers; these functions are the rule in one place for the screen and for tests.
 */

/** True for a video taller than wide (aspect < 1); null when the size is not known. */
export function isPortraitSize(width: number | null | undefined, height: number | null | undefined): boolean | null {
  if (typeof width !== "number" || typeof height !== "number" || !(width > 0) || !(height > 0)) return null;
  return width < height;
}

/** A shape (width / height) from a size; null when the size is not a real one. */
export function aspectOfSize(width: number | null | undefined, height: number | null | undefined): number | null {
  if (typeof width !== "number" || typeof height !== "number" || !(width > 0) || !(height > 0)) return null;
  return width / height;
}

/** Decision 1h: the browser's shape wins when it is more than 1 % apart from the one before it. */
export const REELS_SHAPE_TOLERANCE = 0.01;

/** Decision 1f / 1h: the shape a frame is drawn in. The server's file size first, then the poster's own size, then the video's own size;
 *  the video's size also replaces a shape that is more than 1 % apart from it. null: no frame is drawn yet. */
export function reelsShapeOf(server: number | null, poster: number | null, video: number | null): number | null {
  const base = server !== null ? server : poster;
  if (video === null) return base;
  if (base === null) return video;
  // compared in whole millionths (x 1e6): 1.01 / 1 - 1 is 0.010000000000000009 in floating point, which must not count as "more than 1 %"
  return Math.round(Math.abs(video / base - 1) * 1e6) > Math.round(REELS_SHAPE_TOLERANCE * 1e6) ? video : base;
}

export interface FrameSize { readonly width: number; readonly height: number }

/** (The screen does not call this: the CSS computes the same numbers from `--rl-a`, and `.ts-reel-frame.is-unknown { visibility: hidden }` draws no frame
 *  while the shape is unknown, with Fill on as well, so the CSS follows the same rule as this function. This is the rule in one place for tests.) */
/** Decision 1a: the largest frame of the shape `aspect` that fits the room. Fill: the room itself. null while the shape is not known. */
export function reelsFrameSize(roomW: number, roomH: number, aspect: number | null | undefined, fill: boolean): FrameSize | null {
  if (!(roomW > 0) || !(roomH > 0)) return null;
  if (typeof aspect !== "number" || !(aspect > 0) || !isFinite(aspect)) return null; // decision 1f: no shape known, no frame (also with Fill on)
  if (fill) return { width: roomW, height: roomH };
  const width = Math.min(roomW, roomH * aspect);
  return { width, height: width / aspect };
}
