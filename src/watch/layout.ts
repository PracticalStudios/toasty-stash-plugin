// WINDOW-SPACE (rules W-01 to W-16 of .planning/plugin/ref/WINDOW-SPACE-DESIGN.md): the ONE pure function that decides the watch page's form, the
// stage's box and the number of side columns. No DOM, no state, no clock: the same inputs always give the same answer. The shell (Shell.tsx) feeds it
// MEASURED INPUTS only (the page width, the window height, the top bar's height, the root text size, the video's shape, the theater choice) and writes
// the answer into CSS custom properties; it never feeds an output back as an input, so there is no loop. A port of `after()` in the designer's
// reference implementation (layout.cjs); `tools` scratch script SPACE-BUILD/compare.cjs runs both for 14 sizes x 5 shapes x default / theater.
//
// Words: P page width (px; the watch page has no rail, so P = the window's width), H window height, s the top bar's height, rem the root text size,
// r the picture's width / height (the "shape"), rb the shape clamped to 0.5 .. 2.4. The stage is the box the video plays in; the picture is the video
// image itself; the ground is the black band behind the stage where the stage is centered on the page width (stacked, theater).

export type WatchForm = "side" | "tall" | "stacked" | "theater";

export interface WatchLayoutInput {
  /** P: the page's width in px. */
  readonly pageW: number;
  /** H: the window's inner height in px. */
  readonly windowH: number;
  /** s: the top bar's height (its bottom edge) in px. */
  readonly stripH: number;
  /** The root text size in px (16 at 100 % text). */
  readonly rem: number;
  /** r: the picture's width / height. null, 0, negative or NaN (a video with no size yet) = 16:9. */
  readonly shape: number | null | undefined;
  /** The user chose theater (honored only where the side or tall form would be drawn and P >= 1024). */
  readonly theater: boolean;
}

export interface WatchLayoutBox {
  readonly form: WatchForm;
  /** Which of side / tall / stacked the window alone decides (before the theater choice is applied). */
  readonly baseForm: "side" | "tall" | "stacked";
  /** The stage's box: width x height in px (the picture's box; wider than it only at the 360 px least width). */
  readonly stageW: number;
  readonly stageH: number;
  /** The stage's left edge (px, left to right) and top edge (px from the window's top, scroll 0): a reference position; the CSS centers the real boxes. */
  readonly x: number;
  readonly y: number;
  /** The picture's box inside the stage (the picture keeps its own shape; the part of the shape outside 0.5 .. 2.4 is fitted inside the clamped box). */
  readonly pictureW: number;
  readonly pictureH: number;
  /** W-06: the number of side columns (side form; 0 in the other forms). */
  readonly cols: number;
  /** The side block's width, n x 360 + (n - 1) x 12 (side form; 0 elsewhere). */
  readonly sideBlockW: number;
  /** W-07: the tall form's end column width (0 elsewhere). */
  readonly endW: number;
  /** W-08 / W-09: the widest the details and Up next are drawn under the stage in the stacked and theater forms (px; includes the two gutters). */
  readonly detailsMaxW: number;
  /** Which limit decided the stage (the design's table wording). */
  readonly decidedBy: string;
}

/** The design's constants (W-01 .. W-09). */
export const WATCH_SIDE_PAD_PX = 24;   // side padding and the gap between the stage and the side block
export const WATCH_COL_PX = 360;       // one Up next column
export const WATCH_CARD_GAP_PX = 12;   // the gap between side columns
export const WATCH_TOP_PAD_PX = 12;    // the top padding of the side and tall forms
export const WATCH_BOTTOM_PX = 24;     // the tall form keeps 24 px under the picture
export const WATCH_STAGE_MIN_PX = 360; // S_MIN: the stage is never narrower
export const WATCH_GUTTER_PX = 16;     // --ts-gutter: the stacked and theater forms' text side padding
export const WATCH_SHAPE_MIN = 0.5;
export const WATCH_SHAPE_MAX = 2.4;
export const WATCH_SIDE_FROM_PX = 1024;
export const WATCH_TALL_FROM_PX = 792;

/** Fallbacks for an input that is missing or odd (0, negative, NaN, Infinity). */
export const WATCH_FALLBACK = { pageW: 1024, windowH: 768, stripH: 48, rem: 16, shape: 16 / 9 } as const;

const MAX_PX = 100000;
function sane(v: number | null | undefined, fallback: number, min: number): number {
  return typeof v === "number" && Number.isFinite(v) && v > min ? Math.min(v, MAX_PX) : fallback;
}

/** The inputs made safe: every number finite and positive; a shape of 16:9 while it is unknown. */
export function watchSaneInput(i: WatchLayoutInput): { P: number; H: number; s: number; rem: number; r: number; theater: boolean } {
  const H = sane(i.windowH, WATCH_FALLBACK.windowH, 0);
  const s = typeof i.stripH === "number" && Number.isFinite(i.stripH) && i.stripH >= 0 ? Math.min(i.stripH, H) : WATCH_FALLBACK.stripH;
  return {
    P: sane(i.pageW, WATCH_FALLBACK.pageW, 0),
    H,
    s,
    rem: sane(i.rem, WATCH_FALLBACK.rem, 0),
    r: sane(i.shape, WATCH_FALLBACK.shape, 0),
    theater: i.theater === true,
  };
}

export function computeWatchLayout(input: WatchLayoutInput): WatchLayoutBox {
  const { P, H, s, rem, r, theater } = watchSaneInput(input);
  const ROW = 8 * rem;   // the title, the facts line and the people / buttons row stay on screen under the stage
  const TITLE = 3.5 * rem; // theater: the title's first line stays on screen
  const rb = Math.min(Math.max(r, WATCH_SHAPE_MIN), WATCH_SHAPE_MAX);
  const TOP = WATCH_TOP_PAD_PX, G = WATCH_SIDE_PAD_PX, COL = WATCH_COL_PX, CG = WATCH_CARD_GAP_PX;
  // W-03: the height limits; today's shares are the floors.
  const capSide = Math.max(0.72 * H, H - s - TOP - ROW);
  const capStackedOf = (shape: number): number => Math.max((shape < 1 ? 0.75 : 0.72) * H, H - s - ROW);
  const capTheater = r < 1 ? H - s : Math.max(0.85 * H, H - s - TITLE);
  const capTall = H - s - TOP - WATCH_BOTTOM_PX;
  // W-04: which form (the window decides; a 16:9 stand-in for every landscape / square shape so Up next never jumps between two landscape videos).
  let baseForm: "side" | "tall" | "stacked";
  if (r < 1) {
    const hTall = Math.max(0, Math.min(capTall * rb, P - 432)) / rb;
    const hStackedV = Math.min(P, capStackedOf(r) * rb) / rb;
    baseForm = P >= WATCH_TALL_FROM_PX && hTall >= 0.75 * hStackedV ? "tall" : "stacked";
  } else {
    const hSide = Math.min((P - 432) * 9 / 16, capSide);
    const hStacked = Math.min(P * 9 / 16, capStackedOf(16 / 9));
    baseForm = P >= WATCH_SIDE_FROM_PX && hSide >= 0.75 * hStacked ? "side" : "stacked";
  }
  const form: WatchForm = theater && baseForm !== "stacked" && P >= WATCH_SIDE_FROM_PX ? "theater" : baseForm;

  let pw: number, ph: number, sw: number, x: number, y: number, cols = 0, endW = 0, by: string;
  if (form === "side") {
    const avail = P - 432; // two 24 px sides, the 24 px gap, one 360 column
    pw = Math.max(0, Math.min(avail, capSide * rb)); ph = pw / rb; sw = Math.max(pw, WATCH_STAGE_MIN_PX);
    by = pw < avail ? (capSide > 0.72 * H ? "height: window - strip - 12 - 8rem" : "height: 72 % floor") : "width: page - 432";
    cols = 1 + Math.max(0, Math.floor((avail - sw) / (COL + CG)));
    x = G + (avail - sw - (cols - 1) * (COL + CG)) / 2; y = s + TOP;
  } else if (form === "tall") {
    pw = Math.max(0, Math.min(capTall * rb, P - 432)); ph = pw / rb; sw = Math.max(pw, WATCH_STAGE_MIN_PX); x = G; y = s + TOP;
    endW = Math.max(COL, P - 2 * G - sw - G);
    by = pw < P - 432 ? "height: window - strip - 36" : "width: page - 432";
  } else {
    const th = form === "theater";
    const cap = th ? capTheater : capStackedOf(r);
    const floor = th ? (r < 1 ? 0 : 0.85) : (r < 1 ? 0.75 : 0.72);
    pw = Math.max(0, Math.min(P, cap * rb)); ph = pw / rb; sw = Math.max(pw, Math.min(P, WATCH_STAGE_MIN_PX)); x = (P - sw) / 2; y = s;
    by = pw < P ? (cap > floor * H ? "height: window - strip" + (th ? (r < 1 ? "" : " - 3.5rem") : " - 8rem") : "height: " + Math.round(floor * 100) + " % floor") : "width: page";
  }
  const capRef = form === "theater" ? Math.max(0.85 * H, H - s - TITLE) : capStackedOf(16 / 9);
  return {
    form, baseForm, stageW: sw, stageH: ph, x, y, pictureW: pw, pictureH: ph, cols,
    sideBlockW: cols > 0 ? cols * COL + (cols - 1) * CG : 0, endW, detailsMaxW: capRef * 16 / 9 + 2 * WATCH_GUTTER_PX, decidedBy: by,
  };
}
