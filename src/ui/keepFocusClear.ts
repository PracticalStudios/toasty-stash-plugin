// Shared helper (G2, review feed-3): keeps a control that took KEYBOARD focus out from under a bar that is pinned over the top of the page.
// The browser scrolls a focused control into view only when it is outside the window; Firefox leaves one that is inside the window but under
// the pinned bar where it is (Chromium scrolls it clear). This listens for focusin on a screen's root and, when the focused element's top is
// above `bottom() + margin`, scrolls the page by the difference; and (X1) when its card's bottom is below the window's bottom edge,
// scrolls down by the difference (the control's top never goes above the bar).
//
// Who uses it: the Feed (src/feed/index.tsx). Home's pinned chip bar and the search page can call the same function later:
//   const stop = keepFocusClear(rootEl, () => barBottomInViewportPx, (el) => el.closest(".the-bar") !== null);  // call stop() on unmount
//
// Rules: keyboard focus only (`:focus-visible`; a mouse press never moves the page); nothing inside the bar itself; nothing within
// QUIET_MS after the user's own wheel, touch or scroll key (the user's scroll is never fought); one instant scrollBy, no animation.
const QUIET_MS = 250;
const SCROLL_KEYS = new Set(["PageUp", "PageDown", "Home", "End"]);

export function keepFocusClear(root: HTMLElement, bottom: () => number, skip: (el: HTMLElement) => boolean = () => false, margin = 8): () => void {
  let lastUserScroll = -1e9;
  const now = (): number => (typeof performance !== "undefined" ? performance.now() : Date.now());
  const mark = (): void => { lastUserScroll = now(); };
  const onKey = (e: KeyboardEvent): void => { if (SCROLL_KEYS.has(e.key)) mark(); };
  const onFocusIn = (e: FocusEvent): void => {
    const el = e.target;
    if (!(el instanceof HTMLElement) || skip(el)) return; // `skip`: the bar itself and anything else that is not under it
    if (el.closest("[aria-modal='true']") !== null) return; // a sheet or window over the page is fixed to the window: focus in it never moves the page behind
    try { if (!el.matches(":focus-visible")) return; } catch { return; }
    if (now() - lastUserScroll < QUIET_MS) return;
    const limit = bottom() + margin;
    if (el.getClientRects().length === 0) return;
    const top = el.getBoundingClientRect().top;
    if (top < limit) {
      window.scrollBy({ top: top - limit, left: 0, behavior: "instant" as ScrollBehavior });
      return;
    }
    // X1: the bottom edge. Firefox leaves a control that is partly inside the window where it is, so its card's lower part (the title)
    // can sit below the window. Measure the whole CARD; scroll down by what is out, but never so far that the focused control's own top
    // would pass the bar (a card taller than the room keeps its top under the bar, the top limit wins).
    const card = el.closest("[data-vl-key]") ?? el;
    const cardBottom = card.getBoundingClientRect().bottom;
    const room = window.innerHeight - margin;
    if (cardBottom <= room) return;
    const down = Math.min(cardBottom - room, top - limit);
    if (down >= 1) window.scrollBy({ top: down, left: 0, behavior: "instant" as ScrollBehavior });
  };
  window.addEventListener("wheel", mark, { passive: true, capture: true });
  window.addEventListener("touchmove", mark, { passive: true, capture: true });
  window.addEventListener("keydown", onKey, true);
  root.addEventListener("focusin", onFocusIn);
  return () => {
    window.removeEventListener("wheel", mark, true);
    window.removeEventListener("touchmove", mark, true);
    window.removeEventListener("keydown", onKey, true);
    root.removeEventListener("focusin", onFocusIn);
  };
}
