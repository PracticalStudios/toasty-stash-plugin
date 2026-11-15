// SR-02: the "/" key that focuses the search field. WEB-01 (the key layer) is not built, so this is a small binding of our own,
// all in this one file: when the key layer exists it takes over `searchKeyAction` (the rule, pure) and drops `bindSearchSlash`
// (the one document listener). Nothing else in the plugin knows about this key.
//
// The rule (RULINGS-SHELL item 2): "/" focuses OUR field on our screens; on Stash's own list pages (a page that has Stash's
// own list box) "/" stays Stash's and our hint is hidden (CSS, `stashListBoxSelector`); on Stash's other pages (no list box,
// so "/" means nothing to Stash) it focuses ours, as the visible hint promises. Never while typing in another field, never with
// Ctrl/Alt/Meta, never while a window, dialog, sheet or menu is open.

/** Stash's own list box: the one Stash component that binds "/" (`SearchTermInput`, class `search-term-input`, the same in 0.31.1
 *  and 0.32.0). Not `input.clearable-text-field`: that class is also on the "Filter..." boxes of Settings > Plugins and Metadata
 *  Providers, which do not bind "/". The hint is hidden by the same selector in CSS (src/ui/search/sr-02.shell.css), so the key and
 *  the hint cannot disagree. */
export const STASH_LIST_BOX_SELECTOR = "#root .search-term-input input";
/** Windows, dialogs, sheets and menus of ours, the open side drawer's scrim, and Stash's own open modal. */
export const OPEN_LAYER_SELECTOR = ".ts-window.is-open, .ts-dialog.is-open, .ts-sheet.is-open, .ts-menu, .ts-side-scrim.is-open, .modal.show";

export interface SlashSample {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly metaKey: boolean;
  readonly defaultPrevented: boolean;
  readonly isComposing?: boolean;
}

export interface SlashContext {
  /** The key went to a field where text is typed (input, textarea, select, contenteditable), the search field itself too. */
  readonly typing: boolean;
  /** A window, dialog, sheet or menu is open. */
  readonly layerOpen: boolean;
  /** The page has Stash's own list box (and is not one of ours). */
  readonly stashListBox: boolean;
}

/** "focus": take the key and focus our field; null: leave the key alone. */
export function searchKeyAction(k: SlashSample, c: SlashContext): "focus" | null {
  if (k.key !== "/" || k.defaultPrevented || k.isComposing === true) return null;
  if (k.ctrlKey || k.altKey || k.metaKey) return null;
  if (c.typing || c.layerOpen || c.stashListBox) return null;
  return "focus";
}

export function isTypingTarget(el: Element | null): boolean {
  if (!el) return false;
  const h = el as HTMLElement;
  if (h.isContentEditable) return true;
  return el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT";
}

function ourAddress(pathname: string): boolean {
  return /(^|\/)plugins\/toasty(\/|$)/.test(pathname);
}

/** Binds the key on the document; returns the unbind. `onFocus` focuses the field (opening the narrow form's field when the
 *  strip shows only the icon). */
export function bindSearchSlash(onFocus: () => void, doc: Document = document): () => void {
  const onKey = (e: KeyboardEvent): void => {
    const target = e.target instanceof Element ? e.target : doc.activeElement;
    const ours = ourAddress(doc.location ? doc.location.pathname : "");
    const a = searchKeyAction(e, {
      typing: isTypingTarget(target) || isTypingTarget(doc.activeElement),
      layerOpen: doc.querySelector(OPEN_LAYER_SELECTOR) !== null,
      stashListBox: !ours && doc.querySelector(STASH_LIST_BOX_SELECTOR) !== null,
    });
    if (a !== "focus") return;
    e.preventDefault(); // so the slash is not typed into the field that takes focus
    onFocus();
  };
  doc.addEventListener("keydown", onKey);
  return () => doc.removeEventListener("keydown", onKey);
}
