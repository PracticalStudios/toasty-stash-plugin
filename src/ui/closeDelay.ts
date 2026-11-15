// How long a layer (dialog, sheet, anchored window) must stay in the page after it starts to close: exactly as long as its own
// closing transition. The time is READ from the element's computed transition, so the stylesheet is the only place that holds it
// and the timer that removes the layer can never drift from the motion (one source: the CSS custom property the transition uses;
// under reduced motion the stylesheet makes it 0 and the layer is removed at once, as the app's `still` route does).
// Where there is no layout (jsdom, a detached element) the computed value is empty and `fallbackMs` is used.

function toMs(part: string): number {
  const s = part.trim();
  const n = parseFloat(s);
  if (!isFinite(n)) return NaN;
  return s.endsWith("ms") ? n : s.endsWith("s") ? n * 1000 : NaN;
}

/** The longest transition duration (ms) of `el`'s computed style; `fallbackMs` when it cannot be read. */
export function transitionMs(el: Element | null | undefined, fallbackMs: number): number {
  try {
    if (!el || typeof window === "undefined" || typeof window.getComputedStyle !== "function") return fallbackMs;
    const raw = window.getComputedStyle(el).transitionDuration;
    if (!raw) return fallbackMs;
    let best = NaN;
    for (const part of raw.split(",")) {
      const ms = toMs(part);
      if (isFinite(ms) && !(ms <= best)) best = ms;
    }
    return isFinite(best) ? Math.ceil(best) : fallbackMs;
  } catch {
    return fallbackMs;
  }
}
