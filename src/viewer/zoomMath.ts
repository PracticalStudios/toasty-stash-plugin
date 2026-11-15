/**
 * Zoom and pan math of the plugin's image viewer (piece IV-03). Pure
 * functions: no drawing, no gestures, no DOM.
 *
 * Port of the app's lib/features/image/domain/viewer_zoom.dart (V) and
 * lib/features/image/state/viewer_zoom_controller.dart (C). Line ranges:
 *
 *   Transform, identity, isZoomed ..... V 13-23 (isZoomed 22-23)
 *   ZOOM constants .................... V 55-69 (the detail-decode constants
 *                                        at V 68-75 are NOT ported: no decode
 *                                        size in a browser, rule IV-077)
 *   fitted ............................ V 77-91
 *   clampOffset ....................... V 93-103
 *   zoomAt ............................ V 105-120
 *   zoomBy (buttons, hold, keys) ...... V 122-128
 *   panBy (key pan, drag pan) ......... V 130-142
 *   doubleTap ......................... V 144-152
 *   remapTransform (resize) ........... C 98-119 (used by C layout 134-172)
 *   clampTransform (layout w/o resize)  C 154-159
 *   wheelZoomAt ....................... NOT in the app: the plan's desktop
 *                                        addition (PLAN-GALLERY IV-066,
 *                                        IV-F12, A23), built on zoomAt.
 *
 * NOT ported on purpose: ViewerPull and all pinch / pull code
 * (V 167-291, C 259-331), the fling glide (C 333-369, IV-074), the
 * animation controller (C 174-244; the viewer's drawing code animates).
 *
 * A point x of the page (laid out at scale 1, photo fitted inside the
 * viewport) is drawn at  c + offset + scale * (x - c),  c = viewport centre.
 */

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Transform {
  scale: number;
  offset: Point;
}

// ---- constants (the app's names and values, V 55-66) ----

export const minScale = 1;
export const maxScale = 5;
/** V 59-60: the code value 2.5 (the file's comment says 1.5). */
export const doubleTapScale = 2.5;
export const buttonStep = 0.15;
export const holdStep = 0.05;
/** V 64-65: arrow-key pan per press while zoomed. */
export const keyPanStep = 30;
/** V 66: zoomed only above this; at or below it zoomAt snaps to fit. */
export const zoomedThreshold = 1.02;

/**
 * Wheel zoom (desktop addition, not in the app): scale is multiplied by
 * exp(-delta * wheelZoomSensitivity), delta in pixels, clamped to
 * +-wheelZoomMaxDelta per event. 100 px (one mouse notch) = x1.284.
 */
export const wheelZoomSensitivity = 0.0025;
export const wheelZoomMaxDelta = 100;
/** WheelEvent.deltaMode LINE and PAGE to pixels. */
/** First scale a wheel zoom-in from fit lands on (just above 1.02). */
export const wheelMinZoomedScale = 1.0201;
export const wheelLinePixels = 16;
export const wheelPagePixels = 100;

export const identityTransform: Readonly<Transform> = Object.freeze({
  scale: 1,
  offset: Object.freeze({ x: 0, y: 0 }) as Point,
});

export function makeIdentity(): Transform {
  return { scale: 1, offset: { x: 0, y: 0 } };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(Math.max(v, lo), hi);
}

/** A non-finite number is "no change": the fallback is used instead. */
function fin(v: number, fallback: number): number {
  return Number.isFinite(v) ? v : fallback;
}

/** NaN is "no change" (0); an infinite offset or delta is kept, because
 * the Dart clamp turns it into the limit (V 102). */
function noNaN(v: number): number {
  return Number.isNaN(v) ? 0 : v;
}

function isEmptySize(s: Size): boolean {
  return !(s.width > 0) || !(s.height > 0) || !Number.isFinite(s.width) || !Number.isFinite(s.height);
}

/** V 22-23. */
export function isZoomed(t: Transform): boolean {
  return t.scale > zoomedThreshold;
}

/** V 77-91: content fitted inside viewport; the viewport itself when the
 * content size is unknown (null, empty, not finite) or the viewport is empty. */
export function fitted(content: Size | null | undefined, viewport: Size): Size {
  if (
    content == null ||
    isEmptySize(content) ||
    !Number.isFinite(content.width) ||
    !Number.isFinite(content.height) ||
    isEmptySize(viewport)
  ) {
    return { width: viewport.width, height: viewport.height };
  }
  const s = Math.min(viewport.width / content.width, viewport.height / content.height);
  return { width: content.width * s, height: content.height * s };
}

/** V 93-103: offset limited to half the overflow on each side. */
export function clampOffset(offset: Point, scale: number, fit: Size, viewport: Size): Point {
  const mx = Math.max(0, fin((fit.width * scale - viewport.width) / 2, 0));
  const my = Math.max(0, fin((fit.height * scale - viewport.height) / 2, 0));
  return { x: clamp(noNaN(offset.x), -mx, mx), y: clamp(noNaN(offset.y), -my, my) };
}

/** V 105-120: zoom to scale (clamped 1..5) keeping the page point under
 * focal (viewport coordinates) where it is. At or below 1.02: identity. */
export function zoomAt(
  t: Transform,
  scale: number,
  focal: Point,
  viewport: Size,
  fit: Size,
): Transform {
  const ts = Number.isFinite(t.scale) && t.scale > 0 ? t.scale : 1;
  const s = clamp(fin(scale, ts), minScale, maxScale);
  if (s <= zoomedThreshold) return makeIdentity();
  const cx = fin(viewport.width / 2, 0);
  const cy = fin(viewport.height / 2, 0);
  const fx = fin(focal.x, cx);
  const fy = fin(focal.y, cy);
  // page point under focal
  const px = cx + (fx - cx - fin(t.offset.x, 0)) / ts;
  const py = cy + (fy - cy - fin(t.offset.y, 0)) / ts;
  const o = { x: fx - cx - (px - cx) * s, y: fy - cy - (py - cy) * s };
  return { scale: s, offset: clampOffset(o, s, fit, viewport) };
}

/** V 122-128: add delta to the zoom around the viewport centre. Buttons:
 * +-buttonStep; held button or Up/Down key: +-holdStep. */
export function zoomBy(t: Transform, delta: number, viewport: Size, fit: Size): Transform {
  return zoomAt(t, t.scale + fin(delta, 0), { x: viewport.width / 2, y: viewport.height / 2 }, viewport, fit);
}

/** V 130-142: move a zoomed photo by delta; a fitted photo does not move
 * (returns identity). Key pan: use keyPanDelta. */
export function panBy(t: Transform, delta: Point, viewport: Size, fit: Size): Transform {
  if (!isZoomed(t)) return makeIdentity();
  return {
    scale: t.scale,
    offset: clampOffset({ x: noNaN(t.offset.x) + noNaN(delta.x), y: noNaN(t.offset.y) + noNaN(delta.y) }, t.scale, fit, viewport),
  };
}

/** Delta for an arrow key (IV-062, IV-205: "the image moves the other way",
 * i.e. Right shows more of the right side: offset.x decreases). */
export function keyPanDelta(key: 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown'): Point {
  switch (key) {
    case 'ArrowLeft':
      return { x: keyPanStep, y: 0 };
    case 'ArrowRight':
      return { x: -keyPanStep, y: 0 };
    case 'ArrowUp':
      return { x: 0, y: keyPanStep };
    case 'ArrowDown':
      return { x: 0, y: -keyPanStep };
    default:
      return { x: 0, y: 0 };
  }
}

/** V 144-152: zoom in at focal, or back to fit when zoomed. */
export function doubleTap(t: Transform, focal: Point, viewport: Size, fit: Size): Transform {
  return isZoomed(t) ? makeIdentity() : zoomAt(t, doubleTapScale, focal, viewport, fit);
}

/** C 101-119: the same image point stays at the viewport centre when the
 * fitted size changes from `from` to `to`: offset scales by to/from, zoom
 * kept, offset clamped. Unzoomed or an empty size: returned unchanged. */
export function remapTransform(t: Transform, from: Size, to: Size, viewport: Size): Transform {
  if (!isZoomed(t) || isEmptySize(from) || isEmptySize(to)) return t;
  const kx = to.width / from.width;
  const ky = to.height / from.height;
  return {
    scale: t.scale,
    offset: clampOffset({ x: t.offset.x * kx, y: t.offset.y * ky }, t.scale, to, viewport),
  };
}

/** C 154-159: a layout without a viewport change only re-clamps a zoomed
 * transform. */
export function clampTransform(t: Transform, viewport: Size, fit: Size): Transform {
  if (!isZoomed(t)) return t;
  return { scale: t.scale, offset: clampOffset(t.offset, t.scale, fit, viewport) };
}

/** Wheel-zoom scale factor for one wheel event (desktop addition).
 * deltaY > 0 (wheel down / pinch in) zooms out. deltaMode 0 pixel,
 * 1 line, 2 page. Result is exp(-clampedPixels * wheelZoomSensitivity). */
export function wheelZoomFactor(deltaY: number, deltaMode = 0): number {
  const px =
    deltaMode === 1 ? deltaY * wheelLinePixels : deltaMode === 2 ? deltaY * wheelPagePixels : deltaY;
  const c = clamp(Number.isFinite(px) ? px : 0, -wheelZoomMaxDelta, wheelZoomMaxDelta);
  return Math.exp(-c * wheelZoomSensitivity);
}

/** Wheel zoom around the pointer: zoomAt(t.scale * factor, pointer).
 * Keeps the page point under the pointer (until a clamp bites at an edge);
 * ends at identity when the result is at or below 1.02. */
export function wheelZoomAt(
  t: Transform,
  deltaY: number,
  deltaMode: number,
  pointer: Point,
  viewport: Size,
  fit: Size,
): Transform {
  const f = wheelZoomFactor(deltaY, deltaMode);
  let s = t.scale * f;
  // A small zoom-in step from fit would land at or below 1.02 and snap back
  // to fit every time (a trackpad pinch sends 1 to 5 px events): lift it to
  // just above the threshold so zooming in from fit always starts.
  if (f > 1 && s <= zoomedThreshold) s = wheelMinZoomedScale;
  return zoomAt(t, s, pointer, viewport, fit);
}
