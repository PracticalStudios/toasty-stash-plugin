// WINDOW-SPACE (rules W-01 to W-16 of .planning/plugin/ref/WINDOW-SPACE-DESIGN.md): the ONE pure function that decides the watch page's form, the
// stage's box and the number of side columns. No DOM, no state, no clock: the same inputs always give the same answer. The shell (Shell.tsx) feeds it
// MEASURED INPUTS only (the page width, the window height, the top bar's height, the root text size, the theater choice) and writes the answer into
// CSS custom properties; it never feeds an output back as an input, so there is no loop.
// OWNER 2026-11-16: the video's shape (its aspect ratio) never changes the page. Every video gets the 16:9 forms, breaks and box; a video of another shape
// is fitted whole inside the box by the player (object-fit: contain, on the stage's own ground), as on YouTube's desktop watch page. There is no tall form.
//
// Words: P page width (px; the watch page has no rail, so P = the window's width), H window height, s the top bar's height (its bottom edge), rem the root
// text size, rb the box's shape (always 16:9). The stage is the box the video plays in; the picture is the box's image area; the ground is the black band
// behind the stage where the stage is centered on the page width (stacked, theater).

export type WatchForm = "side" | "stacked" | "theater";

export interface WatchLayoutInput {
  /** P: the page's width in px (what the boxes are sized in: a classic scrollbar's width is not in it). */
  readonly pageW: number;
  /** The width the FORM is decided by: the page area's width INCLUDING a classic scrollbar's gutter (the open side panel still counts), so 1024 px with the
   *  panel closed is side with or without a scrollbar. Absent or odd: pageW. */
  readonly breakW?: number | undefined;
  /** H: the window's inner height in px. */
  readonly windowH: number;
  /** s: the top bar's height (its bottom edge) in px. */
  readonly stripH: number;
  /** The root text size in px (16 at 100 % text). */
  readonly rem: number;
  /** The user chose theater (honored only where the side form would be drawn and P >= 1024). */
  readonly theater: boolean;
}

export interface WatchLayoutBox {
  readonly form: WatchForm;
  /** Which of side / stacked the window alone decides (before the theater choice is applied). */
  readonly baseForm: "side" | "stacked";
  /** The stage's box: width x height in px (the picture's box; wider than it only at the 360 px least width). */
  readonly stageW: number;
  readonly stageH: number;
  /** The stage's left edge (px, left to right) and top edge (px from the window's top, scroll 0): a reference position; the CSS centers the real boxes. */
  readonly x: number;
  readonly y: number;
  /** The picture's box inside the stage: the whole 16:9 box (a video of another shape is fitted inside it by object-fit: contain). */
  readonly pictureW: number;
  readonly pictureH: number;
  /** W-06: the number of side columns (side form; 0 in the other forms). */
  readonly cols: number;
  /** The side block's width, n x 360 + (n - 1) x 12 (side form; 0 elsewhere). */
  readonly sideBlockW: number;
  /** W-08 / W-09: the widest the details and Up next are drawn under the stage in the stacked and theater forms (px; includes the two gutters). */
  readonly detailsMaxW: number;
  /** Which limit decided the stage (the design's table wording). */
  readonly decidedBy: string;
}

/** The design's constants (W-01 .. W-09). */
export const WATCH_SIDE_PAD_PX = 24;   // side padding and the gap between the stage and the side block
export const WATCH_COL_PX = 360;       // one Up next column
export const WATCH_CARD_GAP_PX = 12;   // the gap between side columns
export const WATCH_TOP_PAD_PX = 12;    // the top padding of the side form
export const WATCH_STAGE_MIN_PX = 360; // S_MIN: the stage is never narrower
export const WATCH_GUTTER_PX = 16;     // --ts-gutter: the stacked and theater forms' text side padding
export const WATCH_BOX_SHAPE = 16 / 9; // the stage's box shape for every video
export const WATCH_SIDE_FROM_PX = 1024;

/** Fallbacks for an input that is missing or odd (0, negative, NaN, Infinity). */
export const WATCH_FALLBACK = { pageW: 1024, windowH: 768, stripH: 48, rem: 16 } as const;

const MAX_PX = 100000;
function sane(v: number | null | undefined, fallback: number, min: number): number {
  return typeof v === "number" && Number.isFinite(v) && v > min ? Math.min(v, MAX_PX) : fallback;
}

/** The inputs made safe: every number finite and positive. (The video's shape is not an input.) */
export function watchSaneInput(i: WatchLayoutInput): { P: number; B: number; H: number; s: number; rem: number; theater: boolean } {
  const H = sane(i.windowH, WATCH_FALLBACK.windowH, 0);
  const P0 = sane(i.pageW, WATCH_FALLBACK.pageW, 0);
  const s = typeof i.stripH === "number" && Number.isFinite(i.stripH) && i.stripH >= 0 ? Math.min(i.stripH, H) : WATCH_FALLBACK.stripH;
  return {
    P: P0,
    B: sane(i.breakW, P0, 0),
    H,
    s,
    rem: sane(i.rem, WATCH_FALLBACK.rem, 0),
    theater: i.theater === true,
  };
}

/** m3: which term of a cap decided it: the room that exists, the plain floor (a share of H) or the fixed-room term. */
function capLabel(floorV: number, termV: number, roomV: number, floorLabel: string, termLabel: string, roomLabel: string): string {
  if (roomV < Math.max(floorV, termV)) return roomLabel;
  return termV > floorV ? termLabel : floorLabel;
}

export function computeWatchLayout(input: WatchLayoutInput): WatchLayoutBox {
  const { P, B, H, s, rem, theater } = watchSaneInput(input);
  const ROW = 8 * rem;   // the title, the facts line and the people / buttons row stay on screen under the stage
  const TITLE = 3.5 * rem; // theater: the title's first line stays on screen
  const rb = WATCH_BOX_SHAPE;
  const TOP = WATCH_TOP_PAD_PX, G = WATCH_SIDE_PAD_PX, COL = WATCH_COL_PX, CG = WATCH_CARD_GAP_PX;
  // W-03: the height limits; today's shares are the floors.
  // Correction (orchestrator 2026-11-15, W-03): every cap is also limited by the room that exists, so nothing is ever cut; "nothing cut" wins over "never smaller than today".
  // When even that room is under what the 360 px least width would need, the picture is as tall as the room allows, never taller (the stage's height is the picture's).
  const capSide = Math.max(0, Math.min(Math.max(0.72 * H, H - s - TOP - ROW), H - s - TOP));
  const capStacked = Math.max(0, Math.min(Math.max(0.72 * H, H - s - ROW), H - s));
  const capTheater = Math.max(0, Math.min(Math.max(0.85 * H, H - s - TITLE), H - s));
  // W-04 (owner 2026-11-16, as YouTube): which form. The page's WIDTH alone decides, whatever the height and whatever the video's shape: `side` from 1024 px,
  // `stacked` below. In a short window the picture is smaller (the height caps above), the page does not scroll to see it. One guard: when the window is taller
  // than the top bar but has NO room left for a picture beside the video (H <= s + 12), the stage would be 0 px tall, so the form is `stacked` (its room is H - s).
  // A window no taller than the top bar keeps the form with the 0 px stage (m5, below).
  const baseForm: "side" | "stacked" = B >= WATCH_SIDE_FROM_PX && !(H > s && capSide <= 0) ? "side" : "stacked";
  const form: WatchForm = theater && baseForm !== "stacked" && B >= WATCH_SIDE_FROM_PX ? "theater" : baseForm;

  let pw: number, ph: number, sw: number, x: number, y: number, cols = 0, by: string;
  if (form === "side") {
    const avail = P - 432; // two 24 px sides, the 24 px gap, one 360 column
    pw = Math.max(0, Math.min(avail, capSide * rb)); ph = pw / rb; sw = Math.max(pw, WATCH_STAGE_MIN_PX);
    by = pw < avail ? capLabel(0.72 * H, H - s - TOP - ROW, H - s - TOP, "height: 72 % floor", "height: window - strip - 12 - 8rem", "height: window - strip - 12 (room)") : "width: page - 432";
    // m5: a window shorter than the top bar leaves no height (stage 0 px tall): one column, never the extra columns of a width that has no picture
    cols = ph > 0 ? 1 + Math.max(0, Math.floor((avail - sw) / (COL + CG))) : 1;
    x = G + (avail - sw - (cols - 1) * (COL + CG)) / 2; y = s + TOP;
  } else {
    const th = form === "theater";
    const cap = th ? capTheater : capStacked;
    const floor = th ? 0.85 : 0.72;
    pw = Math.max(0, Math.min(P, cap * rb)); ph = pw / rb; sw = Math.max(pw, Math.min(P, WATCH_STAGE_MIN_PX)); x = (P - sw) / 2; y = s;
    const termV = th ? H - s - TITLE : H - s - ROW;
    by = pw < P ? capLabel(floor * H, termV, H - s, "height: " + Math.round(floor * 100) + " % floor", "height: window - strip" + (th ? " - 3.5rem" : " - 8rem"), "height: window - strip (room)") : "width: page";
  }
  // W-08 / W-09: the details' widest under the stage (stacked and theater: the cap that stage used; the side form keeps the stacked cap as before).
  const capRef = form === "theater" ? capTheater : capStacked;
  const detailsMaxW = capRef * 16 / 9 + 2 * WATCH_GUTTER_PX;
  // The picture is the whole box; a video of another shape is fitted whole inside it by the player (object-fit: contain), on the stage's own ground.
  return {
    form, baseForm, stageW: sw, stageH: ph, x, y, pictureW: pw, pictureH: ph, cols,
    sideBlockW: cols > 0 ? cols * COL + (cols - 1) * CG : 0, detailsMaxW, decidedBy: by,
  };
}
