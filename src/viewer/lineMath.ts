/**
 * IV-13 lineMath.ts: the gallery line's geometry (pure), a port of the app's viewer_counter_geometry.dart (SegmentWindow, LineMetrics, D82.15,
 * D89, R77) with 1 dp = 1 px. Segments are 12 x 6 px with a 3 px gap; a press / hover grows only the height (6 to 10); at most 2 x reach + 3
 * specs are laid out whatever the gallery's size (a list of 5,000 photos lays out as many boxes as one of 40).
 */

export const SEG_WIDTH = 12;
export const SEG_HEIGHT = 6;
export const SEG_PRESSED_HEIGHT = 10;
export const SEG_GAP = 3;
/** The invisible touch band: its full counter-area width, this tall, from the pill's top (viewer_counter_geometry.dart:260). */
export const LINE_TOUCH_HEIGHT = 56;
/** The strip above the band where nothing responds, so a photo swipe or click and a line gesture never mix. */
export const LINE_DEAD_ZONE = 12;
export const LINE_SIDE_MARGIN = 16;
export const LINE_REACH = 9;
export const LINE_FADE_COUNT = 4;
export const LINE_MIN_SCALE = 0.5;
export const LINE_EDGE_FADE_SLOTS = 1.5;
export const LINE_RUBBER_MAX = 2.2;
export const LINE_RUBBER_STIFFNESS = 0.55;
export const LINE_TABLET_SHORTEST_SIDE = 600;
export const LINE_TABLET_FRACTION = 0.6;
export const LINE_TABLET_MAX_WIDTH = 960;
export const LINE_MAX_SEGMENT_SCALE = 1.6;

export interface LineMetrics {
  readonly width: number;
  readonly gap: number;
  /** Segments drawn on each side of the current one. */
  readonly reach: number;
  /** Segments nearest each edge that shrink and fade. */
  readonly fadeCount: number;
}

export interface SegmentSpec {
  /** 0-based image index. */
  readonly index: number;
  /** Horizontal centre inside the line box (px). */
  readonly center: number;
  readonly scale: number;
  readonly opacity: number;
}

export const PHONE_METRICS: LineMetrics = { width: SEG_WIDTH, gap: SEG_GAP, reach: LINE_REACH, fadeCount: LINE_FADE_COUNT };

export function slotOf(m: LineMetrics): number {
  return m.width + m.gap;
}

export function fullUpTo(m: LineMetrics): number {
  return 2 * m.reach + 1;
}

/** Segment height at pressed progress t (0 at rest, 1 fully grown). */
export function heightAt(t: number): number {
  return SEG_HEIGHT + (SEG_PRESSED_HEIGHT - SEG_HEIGHT) * t;
}

/** The line's sizes for a window of w x h: the phone line unless the shorter side is a tablet's; then about 60 % of the width up to 960, segments up to 1.6 x wider, as many as fit. */
export function metricsForScreen(w: number, h: number): LineMetrics {
  if (Math.min(w, h) < LINE_TABLET_SHORTEST_SIDE) return PHONE_METRICS;
  const target = Math.min(LINE_TABLET_FRACTION * w, LINE_TABLET_MAX_WIDTH);
  const phoneLine = naturalWidth(PHONE_METRICS, 1 << 20);
  const k = Math.min(LINE_MAX_SEGMENT_SCALE, Math.max(1, Math.sqrt(Math.max(1, target / phoneLine))));
  const width = SEG_WIDTH * k;
  const gap = SEG_GAP * k;
  const n = Math.floor((target + gap) / (width + gap));
  const reach = Math.max(LINE_REACH, Math.floor((n - 1) / 2));
  return { width, gap, reach, fadeCount: Math.round((reach * LINE_FADE_COUNT) / LINE_REACH) };
}

export function naturalWidth(m: LineMetrics, count: number): number {
  const slot = slotOf(m);
  return count <= fullUpTo(m) ? Math.max(0, count * slot - m.gap) : fullUpTo(m) * slot - m.gap;
}

export function boxWidth(m: LineMetrics, count: number, maxWidth?: number): number {
  const nat = naturalWidth(m, count);
  return maxWidth === undefined ? nat : Math.min(nat, maxWidth);
}

/** The drawn position (in images, fractional) of a raw position in a gallery whose last index is `last`: rubber-banded past either end. */
export function rubber(raw: number, last: number): number {
  const give = (x: number): number => LINE_RUBBER_MAX * (1 - 1 / (1 + (x * LINE_RUBBER_STIFFNESS) / LINE_RUBBER_MAX));
  if (raw < 0) return -give(-raw);
  if (raw > last) return last + give(raw - last);
  return raw;
}

function faded(s: SegmentSpec, e: number): SegmentSpec {
  if (e >= 1) return s;
  const f = s.opacity * e;
  return { index: s.index, center: s.center, scale: LINE_MIN_SCALE + (1 - LINE_MIN_SCALE) * f, opacity: f };
}

function baseLayout(m: LineMetrics, count: number, center: number, maxWidth: number | undefined, rtl: boolean): SegmentSpec[] {
  if (count <= 0) return [];
  const slot = slotOf(m);
  const mid = boxWidth(m, count, maxWidth) / 2;
  const sign = rtl ? -1 : 1;
  if (count <= fullUpTo(m)) {
    const out: SegmentSpec[] = [];
    for (let i = 0; i < count; i++) out.push({ index: i, center: mid + sign * (i - center) * slot, scale: 1, opacity: 1 });
    return out;
  }
  const fadeStart = m.reach - m.fadeCount;
  const fadeEnd = m.reach + 1;
  const first = Math.max(0, Math.ceil(center - fadeEnd));
  const last = Math.min(count - 1, Math.floor(center + fadeEnd));
  const out: SegmentSpec[] = [];
  for (let i = first; i <= last; i++) {
    const d = i - center;
    const ad = Math.abs(d);
    if (ad >= fadeEnd) continue;
    const fade = ad <= fadeStart ? 1 : Math.min(1, Math.max(0, (fadeEnd - ad) / (fadeEnd - fadeStart)));
    out.push({ index: i, center: mid + sign * d * slot, scale: LINE_MIN_SCALE + (1 - LINE_MIN_SCALE) * fade, opacity: fade });
  }
  return out;
}

/**
 * The segments to draw for `count` images with the window centred on `center` (0-based, fractional while it slides). `edgeHalf` (R77 N2)
 * is half the width the strip may be drawn in; segments within 1.5 slots of that edge shrink and fade and are gone before their
 * outer end reaches it. `rtl` mirrors the strip.
 */
export function layoutSegments(m: LineMetrics, count: number, center: number, opts: { readonly maxWidth?: number; readonly rtl?: boolean; readonly edgeHalf?: number } = {}): SegmentSpec[] {
  const out = baseLayout(m, count, center, opts.maxWidth, opts.rtl === true);
  const edgeHalf = opts.edgeHalf;
  if (edgeHalf === undefined) return out;
  const slot = slotOf(m);
  const mid = boxWidth(m, count, opts.maxWidth) / 2;
  const end = edgeHalf - m.width / 2;
  let full = end - LINE_EDGE_FADE_SLOTS * slot;
  if (count <= fullUpTo(m)) full = Math.max(end - slot, (count / 2) * slot);
  full = Math.min(full, end - 1e-6);
  const res: SegmentSpec[] = [];
  for (const s of out) {
    const room = end - Math.abs(s.center - mid);
    if (room > 0) res.push(faded(s, Math.min(1, Math.max(0, room / (end - full)))));
  }
  return res;
}

/** The image index under the pointer: `dx` is its distance from the line's middle axis, `center` the strip's centre. */
export function indexAtOffset(m: LineMetrics, count: number, center: number, dx: number, rtl: boolean): number {
  if (count <= 1) return 0;
  const off = dx / slotOf(m);
  return Math.min(count - 1, Math.max(0, Math.round(center + (rtl ? -off : off))));
}

/** A CSS-style cubic-bezier easing (x1, y1, x2, y2), solved by bisection like Flutter's Cubic. */
export function cubic(x1: number, y1: number, x2: number, y2: number): (t: number) => number {
  const at = (a: number, b: number, s: number): number => 3 * a * s * (1 - s) * (1 - s) + 3 * b * s * s * (1 - s) + s * s * s;
  return (t: number): number => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      const x = at(x1, x2, mid);
      if (Math.abs(x - t) < 1e-5) return at(y1, y2, mid);
      if (x < t) lo = mid;
      else hi = mid;
    }
    return at(y1, y2, (lo + hi) / 2);
  };
}

/** The strip's slide (340 ms, cubic(0.22, 0.8, 0.2, 1)) and the growth's ease-out (Curves.easeOut = cubic(0, 0, 0.58, 1)). */
export const slideCurve = cubic(0.22, 0.8, 0.2, 1);
export const growCurve = cubic(0, 0, 0.58, 1);

export interface Friction {
  /** Position (px) after `s` seconds. */
  x(s: number): number;
  /** Speed (px/s) after `s` seconds. */
  dx(s: number): number;
  readonly finalX: number;
}

/** Flutter's FrictionSimulation: the speed keeps `drag` of itself per second. */
export function friction(drag: number, x0: number, v0: number): Friction {
  const dl = Math.log(drag);
  return {
    x: (s) => x0 + (v0 * Math.pow(drag, s)) / dl - v0 / dl,
    dx: (s) => v0 * Math.pow(drag, s),
    finalX: x0 - v0 / dl,
  };
}
