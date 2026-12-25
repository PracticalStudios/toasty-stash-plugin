// FLIP helper (TRANSITIONS.md batch P1): move one element from where it WAS to where the layout now puts it, with one WAAPI `transform`
// (translate + scale from origin 0 0), the way the app morphs the player's box (player_tokens.dart:144-149: 280 ms, Cubic(0.05, 0.7, 0.1, 1)).
// Transform and opacity only; no layout property is animated. Every number and curve is read from the tokens (--ts-dur-morph, --ts-ease-morph,
// --ts-dur-pane-fade), which collapse to 1 ms under prefers-reduced-motion; the helper also checks the media query itself, so a reduced-motion page
// never plays anything.
//
// Use (two steps around ONE layout change, both before paint):
//   flipBegin(el)          just BEFORE the user's change: remembers the rect the element shows right now (a flight in progress is read where it is).
//   flipRun(root, el, fade) in a layout effect after the change: finds the new rect, plays first -> last, fades `fade` in. Nothing remembered
//                          (a size-driven change, a mount) = nothing plays: only a user's action calls flipBegin.
// Interrupt: flipBegin during a flight reads the current visual rect; flipRun then cancels the old flight and starts the new one from that rect.
// The element is the same DOM node throughout, so a video inside it keeps playing.

interface Pending { readonly el: Element; readonly rect: DOMRect; readonly at: number }

/** A remembered rect is only valid for this long (the change is synchronous; anything older is a leftover and is dropped). */
const PENDING_MAX_MS = 400;
/** Rects closer than this (px) are the same: nothing to animate. */
const SAME_PX = 0.5;
const FLIGHT_ATTR = "data-ts-flight";

let pending: Pending | null = null;
const flights = new WeakMap<Element, Animation[]>();

function reduced(): boolean {
  try { return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
}

function msOf(raw: string): number {
  const t = raw.trim();
  if (t === "") return 0;
  const n = parseFloat(t);
  if (!Number.isFinite(n)) return 0;
  return t.endsWith("ms") ? n : t.endsWith("s") ? n * 1000 : n;
}

function same(a: DOMRect, b: DOMRect): boolean {
  return Math.abs(a.left - b.left) < SAME_PX && Math.abs(a.top - b.top) < SAME_PX && Math.abs(a.width - b.width) < SAME_PX && Math.abs(a.height - b.height) < SAME_PX;
}

/** Remember where `el` is now (its visual rect, transform included). Call right before a user's change; pass null where there is no element. */
export function flipBegin(el: Element | null): void {
  pending = null;
  if (el === null || typeof el.getBoundingClientRect !== "function") return;
  pending = { el, rect: el.getBoundingClientRect(), at: Date.now() };
}

/** Forget a remembered rect (a change that did not happen). */
export function flipForget(): void { pending = null; }

function endFlight(el: HTMLElement, anims: Animation[]): void {
  if (flights.get(el) !== anims) return; // a newer flight owns the element
  flights.delete(el);
  el.removeAttribute(FLIGHT_ATTR);
  el.style.removeProperty("will-change");
  el.style.removeProperty("transform-origin");
}

/**
 * After the change: play the flight begun by flipBegin on `el` and fade `fade` in. Returns true when a flight started.
 * A rect that is not remembered, is too old, is for another element, or equals the new one plays nothing.
 */
export function flipRun(root: HTMLElement, el: HTMLElement | null, fade: readonly (Element | null)[]): boolean {
  const p = pending;
  pending = null;
  if (p === null || el === null || p.el !== el || Date.now() - p.at > PENDING_MAX_MS) return false;
  if (typeof el.animate !== "function") return false;
  // a flight still running is dropped now (its transform goes away at once); the rect to start from was read before, in flipBegin
  const old = flights.get(el);
  if (old !== undefined) { flights.delete(el); for (const a of old) { try { a.cancel(); } catch { /* already gone */ } } }
  el.removeAttribute(FLIGHT_ATTR);
  el.style.removeProperty("will-change");
  el.style.removeProperty("transform-origin");
  const last = el.getBoundingClientRect();
  if (reduced() || same(p.rect, last) || last.width < 1 || last.height < 1) return false;
  const cs = getComputedStyle(root);
  const dur = msOf(cs.getPropertyValue("--ts-dur-morph"));
  if (dur <= 1) return false;
  const ease = cs.getPropertyValue("--ts-ease-morph").trim() || "ease";
  const fadeMs = msOf(cs.getPropertyValue("--ts-dur-pane-fade"));
  const dx = p.rect.left - last.left, dy = p.rect.top - last.top, sx = p.rect.width / last.width, sy = p.rect.height / last.height;
  el.style.transformOrigin = "0 0";
  el.style.willChange = "transform";
  el.setAttribute(FLIGHT_ATTR, "");
  const anims: Animation[] = [];
  const move = el.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` }, { transform: "none" }], { duration: dur, easing: ease });
  anims.push(move);
  if (fadeMs > 1) {
    for (const f of fade) {
      if (f === null || typeof f.animate !== "function") continue;
      const prev = flights.get(f);
      if (prev !== undefined) for (const a of prev) { try { a.cancel(); } catch { /* already gone */ } }
      const fa = f.animate([{ opacity: 0 }, { opacity: 1 }], { duration: fadeMs, easing: "linear" });
      flights.set(f, [fa]);
      anims.push(fa);
    }
  }
  flights.set(el, anims);
  // a window resize during the flight ends it at once (the layout is size-driven then, D91.1; plan P1 acceptance e): cancel, the element is at its final rect
  const onResize = (): void => { for (const a of anims) { try { a.cancel(); } catch { /* already gone */ } } };
  window.addEventListener("resize", onResize);
  const done = (): void => { window.removeEventListener("resize", onResize); endFlight(el, anims); };
  move.addEventListener("finish", done);
  move.addEventListener("cancel", done);
  return true;
}

/** True when motion may play (no reduced-motion preference; a missing matchMedia counts as reduced, so a bare test DOM plays nothing). */
export function motionAllowed(): boolean {
  try { return typeof matchMedia === "function" && !matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
}

/** The rects (visual, transform included) of a list of elements, by key; call right before a change that reorders them. */
export function rectsOf(items: ReadonlyArray<readonly [string, Element]>): Map<string, DOMRect> {
  const m = new Map<string, DOMRect>();
  for (const [k, el] of items) m.set(k, el.getBoundingClientRect());
  return m;
}

const listFlights = new WeakMap<Element, Animation>();

/**
 * A list reorder (Saved playlist rows, TRANSITIONS.md L1): after the change, every element that moved plays one WAAPI `transform` (translate only,
 * old place -> new place) over --ts-dur-micro on --ts-ease-sheet. `from` holds the rects read before the change. A flight still running is
 * dropped first (its rect was read with the transform in it). Reduced motion plays nothing. Returns how many elements moved.
 */
export function flipList(root: HTMLElement, items: ReadonlyArray<readonly [string, HTMLElement]>, from: ReadonlyMap<string, DOMRect>): number {
  if (!motionAllowed()) return 0;
  for (const [, el] of items) { const o = listFlights.get(el); if (o !== undefined) { listFlights.delete(el); try { o.cancel(); } catch { /* gone */ } } }
  const cs = getComputedStyle(root);
  const dur = msOf(cs.getPropertyValue("--ts-dur-micro"));
  if (dur <= 1) return 0;
  const ease = cs.getPropertyValue("--ts-ease-sheet").trim() || "ease";
  let n = 0;
  for (const [k, el] of items) {
    const a = from.get(k);
    if (a === undefined || typeof el.animate !== "function") continue;
    const b = el.getBoundingClientRect();
    const dx = a.left - b.left, dy = a.top - b.top;
    if (Math.abs(dx) < SAME_PX && Math.abs(dy) < SAME_PX) continue;
    const an = el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: dur, easing: ease });
    listFlights.set(el, an);
    const done = (): void => { if (listFlights.get(el) === an) listFlights.delete(el); };
    an.addEventListener("finish", done);
    an.addEventListener("cancel", done);
    n++;
  }
  return n;
}
