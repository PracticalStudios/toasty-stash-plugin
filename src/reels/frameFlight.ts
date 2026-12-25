// L2: the Reels frame goes to its new size (Fill on or off, or the video's own shape replacing the server's) with WAAPI transform and clip-path only.
// Like the app, only the PICTURE moves: the frame and everything on it (title, scrim, notes) are at their final place from the first frame.
//   - the frame's own clip-path goes from the old frame's box (written in the final frame's coordinates) to inset(0): the frame is not transformed, so
//     the linear inset change is a linear window between the two boxes and never leaves either of them;
//   - the picture layers (poster, media/video) get one uniform scale + translate that lands the picture they show on the picture the old frame showed
//     (the same contain / cover rule as object-fit), to none. The picture never distorts and the video keeps playing (same nodes).
// 240 ms --ts-dur-state on --ts-ease-sheet. Layout properties are never animated. While it runs the frame carries data-rf (overflow visible, so the
// picture may stand past the final box inside the clip; src/ui/reels/rl-05.css), and where the picture the frame ends with is bigger than the frame (Fill)
// the picture layers also hold their full size (--rf-* vars): set once at the start, removed once at the end, never animated. Reduced motion plays nothing.
export interface FrameSnap { readonly win: DOMRect; readonly layer: DOMRect }
const SAME_PX = 0.5;
const LAYERS = ".ts-reel-page__poster, .ts-reel-page__media";
const flights = new WeakMap<Element, Animation[]>();

function msOf(raw: string): number {
  const t = raw.trim();
  const n = parseFloat(t);
  if (!Number.isFinite(n)) return 0;
  return t.endsWith("ms") ? n : t.endsWith("s") ? n * 1000 : n;
}

function reduced(): boolean {
  try { return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
}

function clearHold(frame: HTMLElement): void {
  frame.removeAttribute("data-rf");
  for (const k of ["--rf-l", "--rf-t", "--rf-w", "--rf-h"]) frame.style.removeProperty(k);
}

/** The picture's size inside a frame: contained (the frame has the picture's shape) or covering (Fill), as object-fit does. */
function pic(w: number, h: number, a: number, cover: boolean): { w: number; h: number } {
  const wide = w / h > a;
  return cover === wide ? { w, h: w / a } : { w: h * a, h };
}

/** The four insets of a computed `inset(...)` clip-path (CSS shorthand order), or zeros. */
function insetsOf(clip: string): [number, number, number, number] {
  const m = /^inset\(([^)]*)\)/.exec(clip.trim());
  if (m === null) return [0, 0, 0, 0];
  const v = (m[1] as string).trim().split(/\s+/).map(parseFloat);
  if (v.length === 0 || v.length > 4 || v.some((x) => !Number.isFinite(x))) return [0, 0, 0, 0];
  const t = v[0] as number, r = v[1] ?? t, b = v[2] ?? t, l = v[3] ?? r;
  return [t, r, b, l];
}

/**
 * What the frame shows right now: the window (the frame's box less its clip, so a flight in progress is read where it is) and the picture layer's box.
 * Read while the render that changes the layout is built, when the DOM still shows the old layout. Null where there is no frame.
 */
export function frameSnap(frame: HTMLElement | null): FrameSnap | null {
  if (frame === null) return null;
  try {
    const f = frame.getBoundingClientRect();
    const [t, r, b, l] = insetsOf(getComputedStyle(frame).clipPath);
    const layer = frame.querySelector<HTMLElement>(LAYERS);
    const lr = layer === null ? f : layer.getBoundingClientRect();
    return { win: new DOMRect(f.left + l, f.top + t, f.width - l - r, f.height - t - b), layer: lr };
  } catch { return null; }
}

/**
 * Call after the new layout is in the DOM. `a` is the picture's shape (width / height); `coverBefore` and `coverAfter` say whether Fill was on.
 * Returns true when a flight started.
 */
export function frameFlight(frame: HTMLElement, snap: FrameSnap, a: number, coverBefore: boolean, coverAfter: boolean): boolean {
  if (typeof frame.animate !== "function" || !(a > 0)) return false;
  const old = flights.get(frame);
  if (old !== undefined) { flights.delete(frame); for (const x of old) { try { x.cancel(); } catch { /* already gone */ } } }
  clearHold(frame); // the old flight's held picture size goes now (its own done() no longer owns the frame); a new flight that needs it sets it again below, before paint
  if (reduced()) return false;
  const b = frame.getBoundingClientRect();
  const { win, layer } = snap;
  if (b.width < 1 || b.height < 1 || win.width < 1 || win.height < 1 || layer.width < 1 || layer.height < 1) return false;
  const near = (x: number, y: number): boolean => Math.abs(x - y) < SAME_PX;
  if (near(win.left, b.left) && near(win.top, b.top) && near(win.width, b.width) && near(win.height, b.height) && near(layer.width, b.width) && near(layer.height, b.height) && near(layer.left, b.left) && near(layer.top, b.top)) return false;
  const cs = getComputedStyle(frame);
  const dur = msOf(cs.getPropertyValue("--ts-dur-state"));
  if (dur <= 1) return false;
  const ease = cs.getPropertyValue("--ts-ease-sheet").trim() || "ease";
  const pa = pic(layer.width, layer.height, a, coverBefore);
  const pb = pic(b.width, b.height, a, coverAfter);
  const s = pa.w / pb.w;
  if (!(s > 0) || !Number.isFinite(s)) return false;
  const over = coverAfter && (pb.w > b.width + SAME_PX || pb.h > b.height + SAME_PX);
  const lw = over ? pb.w : b.width, lh = over ? pb.h : b.height;
  const ll = over ? b.left + (b.width - pb.w) / 2 : b.left, lt = over ? b.top + (b.height - pb.h) / 2 : b.top;
  // the picture's center before (screen) and after (the layer's own center); the layers' transform origin is their own top-left corner
  const tx = layer.left + layer.width / 2 - ll - (lw / 2) * s;
  const ty = layer.top + layer.height / 2 - lt - (lh / 2) * s;
  const px = (v: number): string => v.toFixed(3) + "px";
  const clip = `inset(${px(win.top - b.top)} ${px(b.right - win.right)} ${px(b.bottom - win.bottom)} ${px(win.left - b.left)})`;
  frame.setAttribute("data-rf", "");
  if (over) {
    frame.style.setProperty("--rf-l", px((b.width - pb.w) / 2));
    frame.style.setProperty("--rf-t", px((b.height - pb.h) / 2));
    frame.style.setProperty("--rf-w", px(pb.w));
    frame.style.setProperty("--rf-h", px(pb.h));
  }
  const layers = Array.from(frame.querySelectorAll<HTMLElement>(LAYERS));
  const opts: KeyframeAnimationOptions = { duration: dur, easing: ease, fill: "forwards" };
  const anims: Animation[] = [frame.animate([{ clipPath: clip }, { clipPath: "inset(0px 0px 0px 0px)" }], opts)];
  for (const l of layers) {
    l.style.transformOrigin = "0 0";
    anims.push(l.animate([{ transform: `translate(${tx}px, ${ty}px) scale(${s})` }, { transform: "none" }], opts));
  }
  flights.set(frame, anims);
  const onResize = (): void => { for (const x of anims) { try { x.cancel(); } catch { /* already gone */ } } };
  window.addEventListener("resize", onResize);
  const done = (): void => {
    window.removeEventListener("resize", onResize);
    if (flights.get(frame) !== anims) return; // a newer flight owns the frame
    flights.delete(frame);
    // the held state goes first, and the animations (still holding inset(0) and no transform) are dropped in the same task, so no frame shows the picture past the box
    clearHold(frame);
    for (const l of layers) l.style.removeProperty("transform-origin");
    for (const x of anims) { try { x.cancel(); } catch { /* already gone */ } }
  };
  (anims[0] as Animation).addEventListener("finish", done);
  (anims[0] as Animation).addEventListener("cancel", done);
  return true;
}
