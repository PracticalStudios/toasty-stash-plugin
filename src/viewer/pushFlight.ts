// L2 (TRANSITIONS.md batch L2): the side details pane pushes the photo beside it. The stage takes its final width at once (no layout property is
// animated); the photo's page moves from where the photo WAS to where it is now with one WAAPI transform (translate + a uniform scale, origin 0 0), the
// pane's own 320 ms (--ts-dur-overlay-in) on --ts-ease-sheet. Transform only, so a video-free photo layer repaints nothing but its own layer.
// Use: pushFirst(layer) while the render that flips the overlay is built (the page still shows the old layout), pushPlay(layer, rect) in a layout
// effect after it (the photo's box takes its new size from a JS read of the page, so pushPlay first asks every page to read at once). Reduced motion (the token is 1 ms), a zoomed photo, a different photo shape and a missing photo play nothing: the end frame is final.
const PAGE = ".ts-iv-pager__page[data-current] .ts-iv8";
const TURN = ".ts-iv8__turn";
const ATTR = "data-push";
/** Rects closer than this (px) are the same. */
const SAME_PX = 0.5;
/** A scale that is this far from uniform (relative) is not a push of one picture: nothing plays. */
const UNIFORM = 0.01;
const flights = new WeakMap<Element, Animation>();

function msOf(raw: string): number {
  const t = raw.trim();
  const n = parseFloat(t);
  if (!Number.isFinite(n)) return 0;
  return t.endsWith("ms") ? n : t.endsWith("s") ? n * 1000 : n;
}

function turnRect(layer: HTMLElement): DOMRect | null {
  const page = layer.querySelector<HTMLElement>(PAGE);
  const turn = page === null ? null : page.querySelector<HTMLElement>(TURN);
  return turn === null ? null : turn.getBoundingClientRect();
}

/** The photo's rect now (a flight in progress is read where it is); null where there is no photo. */
export function pushFirst(layer: HTMLElement | null): DOMRect | null {
  if (layer === null) return null;
  try { return turnRect(layer); } catch { return null; }
}

/** The event a page answers by reading its window size at once (Page.tsx), so the photo is at its new size before this frame is painted. */
export const PUSH_MEASURE_EVENT = "ts-iv-measure";

/**
 * After the layout changed (layout effect of the layer): make the pages read their new size now, then play the push from `first` once that re-render is
 * in (the microtask runs after React's synchronous flush of the pages' state, before paint).
 */
export function pushPlay(layer: HTMLElement | null, first: DOMRect | null): void {
  if (layer === null || first === null) return;
  for (const p of Array.from(layer.querySelectorAll<HTMLElement>(".ts-iv8"))) p.dispatchEvent(new Event(PUSH_MEASURE_EVENT));
  queueMicrotask(() => { if (layer.isConnected) play(layer, first); });
}

function play(layer: HTMLElement, first: DOMRect): boolean {
  const page = layer.querySelector<HTMLElement>(PAGE);
  const last = turnRect(layer);
  if (page === null || last === null || typeof page.animate !== "function" || last.width < 1 || last.height < 1) return false;
  const cs = getComputedStyle(layer);
  const dur = msOf(cs.getPropertyValue("--ts-dur-overlay-in"));
  if (dur <= 1) return false;
  const old = flights.get(page);
  if (old !== undefined) { flights.delete(page); try { old.cancel(); } catch { /* already gone */ } }
  const sx = first.width / last.width, sy = first.height / last.height;
  if (Math.abs(sx - sy) > UNIFORM * sx) return false;
  if (Math.abs(first.left - last.left) < SAME_PX && Math.abs(first.top - last.top) < SAME_PX && Math.abs(sx - 1) < UNIFORM) return false;
  const box = page.getBoundingClientRect();
  const tx = first.left - box.left - (last.left - box.left) * sx;
  const ty = first.top - box.top - (last.top - box.top) * sx;
  const ease = cs.getPropertyValue("--ts-ease-sheet").trim() || "ease";
  page.style.transformOrigin = "0 0";
  page.style.willChange = "transform";
  layer.setAttribute(ATTR, "");
  const a = page.animate([{ transform: `translate(${tx}px, ${ty}px) scale(${sx})` }, { transform: "none" }], { duration: dur, easing: ease });
  flights.set(page, a);
  const onResize = (): void => { try { a.cancel(); } catch { /* already gone */ } };
  window.addEventListener("resize", onResize);
  const done = (): void => {
    window.removeEventListener("resize", onResize);
    if (flights.get(page) !== a) return; // a newer push owns the page
    flights.delete(page);
    layer.removeAttribute(ATTR);
    page.style.removeProperty("will-change");
    page.style.removeProperty("transform-origin");
  };
  a.addEventListener("finish", done);
  a.addEventListener("cancel", done);
  return true;
}
