/**
 * IV-19b focus.ts: the viewer layer is MODAL (PLAN-GALLERY IV-F07, IV-F08, IV-F06, IV-210, C-IV01). Plain DOM code, no React.
 *
 *  - Two focus sentinels (the layer draws them: `data-iv-sentinel="start" | "end"`, both tabbable, nothing is set on Stash's DOM):
 *    Tab off the last control lands on the end sentinel and moves to the first control; Shift + Tab off the first lands on the start
 *    sentinel and moves to the last. So 30 Tab presses never leave the layer.
 *  - A focus that escapes (a script, a click on a page that did not reach us, a Tab from the page's body) is pulled back to the
 *    stage. Windows, menus, sheets and dialogs the layer opens are portaled outside it and keep the focus they take (keys.ts
 *    LAYER_SELECTOR's family); they return it themselves (src/ui/focusLayers.ts).
 *  - The layer remembers where focus came from (the card or button that opened it) and gives it back when it goes away.
 *  - "/" (the search shortcut, B18) does nothing while the layer is open (IV-F08): a capturing listener marks the key handled before
 *    the shell's own document listener sees it (that one checks defaultPrevented). Modified keys stay the browser's.
 */

export const SENTINEL_ATTR = "data-iv-sentinel";

/** A window, menu, sheet, dialog or tooltip the layer opened: portaled outside the layer root, allowed to hold focus. */
const OPENED_LAYER_SELECTOR = ".ts-sheet, .ts-window, .ts-window-portal, .ts-menu, .ts-dialog, [role='dialog'], [role='menu'], [role='listbox']";

const FOCUSABLE_SELECTOR =
  "a[href], area[href], button, input, select, textarea, summary, [tabindex], [contenteditable=''], [contenteditable='true']";

function visible(el: HTMLElement): boolean {
  if (typeof getComputedStyle !== "function") return true;
  const st = getComputedStyle(el);
  if (st.visibility === "hidden" || st.display === "none") return false;
  return el.getClientRects().length > 0;
}

/** The layer's tabbable controls in document order (the sentinels, hidden, disabled and tabindex < 0 ones left out). */
export function tabbables(root: HTMLElement): HTMLElement[] {
  const out: HTMLElement[] = [];
  root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR).forEach((el) => {
    if (el.hasAttribute(SENTINEL_ATTR)) return;
    if (el.tabIndex < 0) return;
    if ((el as HTMLButtonElement).disabled === true) return;
    if (el.closest("[inert], [aria-hidden='true']") !== null) return;
    if (!visible(el)) return;
    out.push(el);
  });
  return out;
}

function focusEl(el: HTMLElement): void {
  try {
    el.focus({ preventScroll: true });
  } catch {
    el.focus();
  }
}

/** A sentinel received focus: send it to the other end (the first control for the end sentinel, the last for the start one). */
export function cycleFrom(root: HTMLElement, which: "start" | "end", stage: HTMLElement | null): void {
  const list = tabbables(root);
  if (list.length === 0) {
    if (stage !== null) focusEl(stage);
    return;
  }
  focusEl(which === "end" ? list[0]! : list[list.length - 1]!);
}

export function isTypingTarget(el: Element | null): boolean {
  if (el === null) return false;
  const h = el as HTMLElement;
  if (h.isContentEditable) return true;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

export interface ModalFocusOptions {
  /** The layer's root (carries `data-iv-layer`). */
  readonly root: () => HTMLElement | null;
  /** Puts focus on the stage. */
  readonly focusStage: () => void;
  /** False while the layer closes: nothing is pulled back, so focus can go home. */
  readonly active: () => boolean;
  readonly doc?: Document;
}

/**
 * Installs the modal rules; returns the removal, which also gives focus back to where it was when the layer opened (when that
 * control is still in the page and focus is not on a live control of its own already).
 */
export function installModalFocus(o: ModalFocusOptions): () => void {
  const doc = o.doc ?? document;
  const opener = doc.activeElement instanceof HTMLElement && doc.activeElement !== doc.body ? doc.activeElement : null;

  const onFocusIn = (e: FocusEvent): void => {
    const root = o.root();
    const t = e.target as Element | null;
    if (root === null || t === null || !o.active()) return;
    if (root.contains(t)) {
      const s = (t as HTMLElement).getAttribute?.(SENTINEL_ATTR);
      if (s === "start" || s === "end") cycleFrom(root, s, root.querySelector<HTMLElement>(".ts-iv-pager"));
      return;
    }
    if (t.closest(OPENED_LAYER_SELECTOR) !== null) return; // a window the layer opened
    o.focusStage();
  };

  const onKeyCapture = (e: KeyboardEvent): void => {
    if (e.key !== "/" || e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
    const target = e.target instanceof Element ? e.target : doc.activeElement;
    if (isTypingTarget(target) || isTypingTarget(doc.activeElement)) return;
    // handled: the shell's "/" listener returns on defaultPrevented; nothing is typed (not a text target)
    e.preventDefault();
  };

  doc.addEventListener("focusin", onFocusIn);
  doc.addEventListener("keydown", onKeyCapture, true);
  return () => {
    doc.removeEventListener("focusin", onFocusIn);
    doc.removeEventListener("keydown", onKeyCapture, true);
    if (opener !== null && doc.contains(opener)) {
      const a = doc.activeElement;
      // focus is on nothing live (the layer's own control that just left, or the body): back to where it came from
      if (a === null || a === doc.body || a === doc.documentElement || !doc.contains(a) || a.closest("[data-iv-layer]") !== null) focusEl(opener);
    }
  };
}
