/**
 * IV-15 gridMotion.ts: the moves between the grid and the single photo (TRANSITIONS.md batch V1, D-7; the app's theater numbers:
 * feed_theater_motion.dart). The photo grows out of its grid cell in 160 ms (--ts-dur-open-page, --ts-ease-sheet) while a still copy of the
 * grid, kept under it, fades out over the second half; going back, a still copy of the photo shrinks into its cell in 240 ms
 * (--ts-dur-theater-close, --ts-ease-out) over the new grid, which is opaque at once. A cell that is not on screen (or no cell: the bar's
 * chips) gives the fade + scale 0.96 form instead. The destination is real and laid out from the first frame; only transform and opacity move.
 *
 * `apply` always runs once, synchronously, first (the change is never delayed). The flight is read one frame later, before the first paint of
 * the change (every layout effect of the change has settled by then). Reduced motion, no Web Animations, or no layer = the plain swap.
 * A new move, a window resize or a missing target ends the one in flight at once (the copies are dropped; the photo is at its final place).
 * A back at +80 ms into the open starts from where the photo is NOW (its box is read with the flight's transform in it).
 */

export interface MotionRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

interface Job {
  readonly kind: "single" | "grid";
  readonly from: MotionRect | null;
  readonly index: number;
  readonly ghost: HTMLElement | null;
  /** The stage's box before the change and the transform and clip it shows now (grid kind). */
  readonly geo: { readonly lay: MotionRect; readonly t: string; readonly c: string } | null;
  tries: number;
}

/** Frames to wait for the target to be laid out: the photo's box (a page just mounted) / the grid's cell (absent for a photo off the page). */
const WAIT_SINGLE = 6;
const WAIT_GRID = 2;

let job: Job | null = null;
let live: Animation[] = [];
let stop: (() => void) | null = null;

function reduced(): boolean {
  try { return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
}

/** End whatever is in flight at once: animations cancelled, copies removed. */
function end(): void {
  const s = stop;
  stop = null;
  const j = job;
  job = null;
  for (const a of live) { try { a.cancel(); } catch { /* already gone */ } }
  live = [];
  if (j !== null && j.ghost !== null) j.ghost.remove();
  if (s !== null) s();
}

function box(r: DOMRect): MotionRect { return { left: r.left, top: r.top, width: r.width, height: r.height }; }

function activeTurn(root: HTMLElement): HTMLElement | null {
  return root.querySelector<HTMLElement>('.ts-iv8[data-active="true"] .ts-iv8__turn');
}

/** A still copy of the grid (without its bar and chevrons) as the first child of the layer, under whatever the change draws. */
function ghostOfGrid(root: HTMLElement): HTMLElement | null {
  const g = root.querySelector<HTMLElement>(".ts-iv15");
  if (g === null) return null;
  const copy = g.cloneNode(true) as HTMLElement;
  copy.querySelectorAll(".ts-ivbar, .ts-iv15__bar, .ts-iv15__chev").forEach((n) => n.remove());
  const wrap = document.createElement("div");
  wrap.className = "ts-iv15-ghost";
  wrap.setAttribute("aria-hidden", "true");
  wrap.setAttribute("inert", "");
  wrap.appendChild(copy);
  root.insertBefore(wrap, root.firstChild);
  return wrap;
}

function onScreen(r: MotionRect): boolean {
  return r.width > 1 && r.height > 1 && r.left < window.innerWidth && r.top < window.innerHeight && r.left + r.width > 0 && r.top + r.height > 0;
}

/** The app's theater frame (feed_theater_motion.dart TheaterExpand): the stage-sized content `h` scaled UNIFORMLY to cover the frame `c` and
 *  clipped to it, corners at the thumbnail radius (a radius in the clip's own, unscaled units, so `RADIUS / s` on screen). Transform + clip-path only. */
const RADIUS = 12; // --ts-radius-thumb
const FULL_CLIP = "inset(0px 0px 0px 0px round 0px)";
function frameOf(h: MotionRect, c: MotionRect): { transform: string; clipPath: string } {
  const s = Math.max(c.width / h.width, c.height / h.height);
  const ix = (h.width - c.width / s) / 2, iy = (h.height - c.height / s) / 2;
  const tx = c.left + c.width / 2 - (h.left + h.width / 2), ty = c.top + c.height / 2 - (h.top + h.height / 2);
  return { transform: "translate(" + tx + "px, " + ty + "px) scale(" + s + ")", clipPath: "inset(" + iy + "px " + ix + "px " + iy + "px " + ix + "px round " + RADIUS / s + "px)" };
}

/** A resize ends the move, queued or running (the layout is size-driven then). Removed by end(). */
function arm(): void {
  const resize = (): void => end();
  window.addEventListener("resize", resize);
  stop = () => window.removeEventListener("resize", resize);
}

function run(root: HTMLElement, j: Job): void {
  if (job !== j) return;
  const single = j.kind === "single";
  const turn = single ? activeTurn(root) : null;
  const cellEl = single ? null : root.querySelector<HTMLElement>('.ts-iv15 [data-iv15-pos="' + j.index + '"]');
  const waiting = single ? turn === null || !turn.style.width.endsWith("px") : cellEl === null;
  if (waiting && j.tries++ < (single ? WAIT_SINGLE : WAIT_GRID)) { requestAnimationFrame(() => run(root, j)); return; }
  if (single && turn === null) { end(); return; } // the plain swap
  const cs = getComputedStyle(root);
  const raw = cs.getPropertyValue(single ? "--ts-dur-open-page" : "--ts-dur-theater-close").trim(); // a token may be written 160ms or .16s
  const dur = parseFloat(raw) * (raw.endsWith("ms") ? 1 : 1000);
  const ease = cs.getPropertyValue(single ? "--ts-ease-sheet" : "--ts-ease-out").trim() || "ease";
  if (!(dur > 1)) { end(); return; }
  const on = (el: HTMLElement, frames: Keyframe[], easing: string): void => { live.push(el.animate(frames, { duration: dur, easing })); };
  if (single) {
    const holder = (turn as HTMLElement).parentElement as HTMLElement;
    const f = box((turn as HTMLElement).getBoundingClientRect());
    const h = box(holder.getBoundingClientRect());
    const cell = j.from !== null && onScreen(j.from) && f.width > 1 && f.height > 1 ? j.from : null;
    on(holder, cell !== null
      ? [frameOf(h, cell), { transform: "none", clipPath: FULL_CLIP }]
      : [{ opacity: 0, transform: "scale(0.96)" }, { opacity: 1, transform: "none" }], ease);
    if (j.ghost !== null) on(j.ghost, [{ opacity: 1 }, { opacity: 1, offset: 0.5 }, { opacity: 0 }], "linear");
  } else {
    const fly = j.ghost as HTMLElement;
    const g = j.geo as NonNullable<Job["geo"]>;
    const c = cellEl !== null ? box(cellEl.getBoundingClientRect()) : null;
    if (c !== null && onScreen(c)) {
      on(fly, [{ transform: g.t, clipPath: g.c }, frameOf(g.lay, c)], ease);
    } else {
      on(fly, [{ opacity: 1, transform: g.t }, { opacity: 0, transform: "scale(0.96)" }], ease);
    }
  }
  const done = (): void => { if (job === j) end(); };
  live[0].addEventListener("finish", done);
  live[0].addEventListener("cancel", done);
}

/** A click on a grid cell (or a chip: `from` null): the single view opens. `root` is the viewer layer; null = the plain swap. */
export function toSingle(from: MotionRect | null, apply: () => void, root: HTMLElement | null = null): void {
  end();
  let ghost: HTMLElement | null = null;
  const can = root !== null && !reduced() && typeof root.animate === "function";
  if (can) { try { ghost = ghostOfGrid(root as HTMLElement); } catch { ghost = null; } }
  const j: Job | null = can && ghost !== null ? { kind: "single", from, index: 0, ghost, geo: null, tries: 0 } : null;
  job = j;
  if (j !== null) arm();
  apply();
  if (j !== null) requestAnimationFrame(() => run(root as HTMLElement, j));
}

/** From the single photo back to the grid (Escape, the grid button); `index` is the photo's list position (its cell is the target). */
export function toGrid(_from: MotionRect | null, apply: () => void, root: HTMLElement | null = null, index = 0): void {
  const turn = root !== null ? activeTurn(root) : null;
  const start = turn !== null ? box(turn.getBoundingClientRect()) : null; // the photo's box NOW (read before end(): a flight in progress is read where it is)
  let fly: HTMLElement | null = null;
  let geo: Job["geo"] = null;
  if (root !== null && turn !== null && start !== null && !reduced() && typeof root.animate === "function" && start.width > 1 && start.height > 1
    && !/rotate[(](?!0deg)/.test(turn.style.transform)) {
    try {
      // the stage (the photo's holder) as it shows now: its box, the transform and the clip a flight in progress gives it
      const holder = turn.parentElement as HTMLElement;
      const hv = box(holder.getBoundingClientRect());
      const cs = getComputedStyle(holder);
      const t = cs.transform !== "" ? cs.transform : "none";
      const c = cs.clipPath.startsWith("inset(") ? cs.clipPath : FULL_CLIP;
      const m = t !== "none" && typeof DOMMatrix === "function" ? new DOMMatrix(t) : null;
      const s = holder.offsetWidth > 0 ? hv.width / holder.offsetWidth : 1;
      const lw = hv.width / s, lh = hv.height / s;
      const lay = { left: hv.left + hv.width / 2 - (m !== null ? m.e : 0) - lw / 2, top: hv.top + hv.height / 2 - (m !== null ? m.f : 0) - lh / 2, width: lw, height: lh };
      geo = { lay, t, c };
      fly = document.createElement("div");
      fly.className = "ts-iv15-fly";
      fly.setAttribute("aria-hidden", "true");
      fly.setAttribute("inert", "");
      fly.style.cssText = "left:" + lay.left + "px;top:" + lay.top + "px;width:" + lw + "px;height:" + lh + "px;transform:" + t + ";clip-path:" + c;
      const pic = document.createElement("div"); // the photo's box inside the stage, in the stage's own units
      pic.style.cssText = "position:absolute;left:" + (start.left - hv.left) / s + "px;top:" + (start.top - hv.top) / s + "px;width:" + start.width / s + "px;height:" + start.height / s + "px";
      fly.appendChild(pic);
      turn.querySelectorAll("img").forEach((i) => { if (i.getAttribute("src")) pic.appendChild(i.cloneNode(true)); });
    } catch { fly = null; }
  }
  end();
  if (fly !== null && root !== null) root.appendChild(fly);
  const j: Job | null = fly !== null && root !== null && geo !== null ? { kind: "grid", from: null, index, ghost: fly, geo, tries: 0 } : null;
  job = j;
  if (j !== null) arm();
  apply();
  if (j !== null && root !== null) requestAnimationFrame(() => run(root, j));
}

/** The plain moves (no layer given): the change at once. Kept for callers that have no layer. */
export function openFromCell(from: MotionRect | null, apply: () => void): void { toSingle(from, apply, null); }
export function backToGrid(from: MotionRect | null, apply: () => void): void { toGrid(from, apply, null); }
