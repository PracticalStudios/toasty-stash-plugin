// Motion rows M-058 and M-085: an animated scroll of one element (or the window) along one axis, for the places where the
// app scrolls with a duration and a curve (ensureVisible: home_chip_bar.dart:242-243 and filter_panel.dart:101-105)
// and the browser's `behavior: "smooth"` would use its own time and curve. The time and the curve are tokens, read
// when the scroll starts. Instant under the reduced-motion setting (the media query, or the token at 1 ms).
// One running scroll per scroller: a new one replaces the old; the returned function stops it (call it on unmount).
// A wheel, touch, key or mouse press of the user also stops it. No frame is left behind after the end or the stop.
import { readMsToken } from "../ui/Spinner";
import { easeOfToken } from "./BackToTop";

export type ScrollAxis = "x" | "y";

const running = new WeakMap<object, () => void>();

function reduced(): boolean {
  try { return !!window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
}

/** The nearest ancestor that scrolls on `axis` (null: the page). */
export function scrollParentOf(el: HTMLElement, axis: ScrollAxis): HTMLElement | null {
  for (let p = el.parentElement; p !== null; p = p.parentElement) {
    const cs = getComputedStyle(p);
    const o = axis === "y" ? cs.overflowY : cs.overflowX;
    const room = axis === "y" ? p.scrollHeight > p.clientHeight + 1 : p.scrollWidth > p.clientWidth + 1;
    if ((o === "auto" || o === "scroll") && room) return p;
  }
  return null;
}

/**
 * Scrolls `scroller` (null: the window) to `to` px on `axis`, over the token `durToken` on the curve token `easeToken`.
 * Returns the stop function.
 */
export function animateScroll(scroller: HTMLElement | null, axis: ScrollAxis, to: number, durToken: string, easeToken: string): () => void {
  const owner: object = scroller ?? window;
  running.get(owner)?.();
  const read = (): number => (scroller === null ? (axis === "y" ? window.scrollY : window.scrollX) : (axis === "y" ? scroller.scrollTop : scroller.scrollLeft));
  const write = (v: number): void => {
    if (scroller === null) { if (axis === "y") window.scrollTo(window.scrollX, v); else window.scrollTo(v, window.scrollY); }
    else if (axis === "y") scroller.scrollTop = v;
    else scroller.scrollLeft = v;
  };
  const from = read();
  const dur = readMsToken(durToken, 220);
  if (reduced() || dur <= 1 || Math.abs(to - from) < 1) { write(to); return () => undefined; }
  const ease = easeOfToken(easeToken);
  const t0 = performance.now();
  let raf = 0;
  const events = ["wheel", "touchstart", "keydown", "mousedown"] as const;
  const stop = (): void => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    for (const e of events) window.removeEventListener(e, stop, true);
    if (running.get(owner) === stop) running.delete(owner);
  };
  const step = (now: number): void => {
    const p = Math.min(1, (now - t0) / dur);
    write(from + (to - from) * ease(p));
    if (p >= 1) { stop(); return; }
    raf = requestAnimationFrame(step);
  };
  running.set(owner, stop);
  for (const e of events) window.addEventListener(e, stop, { capture: true, passive: true });
  raf = requestAnimationFrame(step);
  return stop;
}
