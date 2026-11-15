// UI-14: the dialog (C-Y21 the For you reset question, C-Y27 the style name dialog): a small centered modal box with a title, a body
// and actions. Styles: src/ui/sheet/ui-14.css (ts-dialog) and src/ui/feed-saved/ui-14.css (the compact form), screens styles.
// It is a modal layer of the kit's focus module (focusLayers.ts), like the sheet:
//  - Back and Escape close it through the page's ONE OverlayHistory (the `overlays` extra, given by whoever opens it); Escape and a click on
//    the scrim call `onDismiss`, the Cancel action calls `cancel.onCancel` (both pop the history entry first).
//  - Focus moves in when it opens: to the field when the body holds one (its text selected), else to Cancel when the confirm action is
//    destructive, else to the confirm action. Tab stays inside and focus returns to the opener when it closes (all by focusLayers.ts).
//  - While it is open the page behind does not scroll (the counted lock of scrollLock.ts, shared with the sheet).
//  - Enter in the field of the body confirms when the confirm action is enabled and not busy.
// Position: fixed. Put it where no ancestor has a transform, filter or contain; it needs an ancestor with the class ts-root.
// The title is a div with role heading (as the sheet's): the gallery page's own `h2` rule would otherwise beat the class.
// The body: a string (or a number) is drawn as the dialog's text line; any other node (a field, a line and a field) is drawn as it is.
import * as React from "react";
import type { ComponentId, DialogProps, PinnedState } from "./props";
import type { OverlayHandle } from "../shell/api";
import { Button } from "./Button";
import { classes } from "./Pressable";
import { closeLayer, currentOpener, inLayer, isTopLayer, openLayer } from "./focusLayers";
import type { FocusLayer } from "./focusLayers";
import { transitionMs } from "./closeDelay";
import { lockScroll, unlockScroll } from "./scrollLock";
import { resolveText } from "./text";

/** Extra, optional inputs of this component (not in DialogProps). */
export interface DialogExtras {
  /** Drawn as it is, without focus handling, scroll lock, history entry or key handling (the gallery's pictures only). */
  readonly staticView?: boolean;
  /** Force a look on the two actions (gallery only: the prototype's hover and focus pictures). */
  readonly cancelPin?: PinnedState;
  readonly confirmPin?: PinnedState;
}

/** Used only where the closing transition cannot be read (no layout: tests). In the browser the timer is the dialog's own computed
 *  transition duration (closeDelay.ts), the value of --ts-dialog-dur in ui-14.css: 180 ms, the app's StashWindowLook.fade. */
const FALLBACK_CLOSE_MS = 180;
const FIELD = "input:not([type=\"hidden\"]):not([disabled]), textarea:not([disabled])";

const TABBABLE = "a[href], button:not([disabled]), input:not([disabled]):not([type=\"hidden\"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex=\"-1\"]), [contenteditable=\"true\"]";

let nextId = 1;

function seen(el: HTMLElement): boolean {
  return !el.hidden && el.getAttribute("aria-hidden") !== "true" && (el.getClientRects().length > 0 || el.offsetParent !== null || getComputedStyle(el).position === "fixed");
}
function tabbables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(TABBABLE)).filter((el) => seen(el) && el.tabIndex >= 0);
}

function focusEl(el: HTMLElement | null): void {
  try {
    if (el && el.isConnected) el.focus({ preventScroll: true });
  } catch {
    /* focus is a courtesy */
  }
}

/** The Enter key went down in a dialog: swallow its repeats until it is released, wherever focus goes meanwhile (a closing dialog
 *  hands focus back to its opener, a native button that would press again on every repeat: cause of the held-key reopen). */
let enterHeld = false;
function holdEnter(): void {
  if (enterHeld || typeof window === "undefined") return;
  enterHeld = true;
  const onDown = (ev: KeyboardEvent): void => {
    if (ev.key === "Enter" && ev.repeat) { ev.preventDefault(); ev.stopPropagation(); }
  };
  const done = (): void => {
    enterHeld = false;
    window.removeEventListener("keydown", onDown, true);
    window.removeEventListener("keyup", onUp, true);
    window.removeEventListener("blur", done);
  };
  const onUp = (ev: KeyboardEvent): void => { if (ev.key === "Enter") done(); };
  window.addEventListener("keydown", onDown, true);
  window.addEventListener("keyup", onUp, true);
  window.addEventListener("blur", done);
}

export function Dialog(props: DialogProps & DialogExtras): React.ReactElement | null {
  const { open, title, body, confirm, cancel, compact, onDismiss, componentId, overlays, staticView, cancelPin, confirmPin } = props;
  const live = staticView !== true;

  const [mounted, setMounted] = React.useState(open);
  const [shown, setShown] = React.useState(false);
  const ref = React.useRef<HTMLDivElement>(null);
  const idRef = React.useRef(0);
  if (idRef.current === 0) idRef.current = nextId++;
  const id = idRef.current;
  const dismissRef = React.useRef(onDismiss);
  dismissRef.current = onDismiss;
  const confirmRef = React.useRef(confirm);
  confirmRef.current = confirm;
  const handleRef = React.useRef<OverlayHandle | null>(null);
  // One accepted action per opening: a second press during the closing fade does nothing. `confirmed` blocks a second confirm;
  // `closed` (cancel or dismiss taken) blocks everything. While a confirm's promise is pending (or `busy`) dismissal stays possible
  // (ruling c); a confirm that is accepted and finished (or sync) blocks cancel and dismiss too. A rejected promise re-arms.
  const gate = React.useRef({ confirmed: false, closed: false, pending: false });
  const openRef = React.useRef(open);
  openRef.current = open;
  const takeClose = (): boolean => {
    const g = gate.current;
    if (g.closed || !openRef.current) return false;
    g.closed = true;
    return true;
  };
  const doConfirm = (): void => {
    const g = gate.current;
    if (g.confirmed || g.closed || !openRef.current) return;
    g.confirmed = true;
    let r: unknown;
    try {
      r = confirmRef.current.onConfirm();
    } catch (err) {
      g.confirmed = false;
      throw err;
    }
    if (r && typeof (r as PromiseLike<unknown>).then === "function") {
      g.pending = true;
      (r as PromiseLike<unknown>).then(
        () => { g.pending = false; if (openRef.current && !g.closed) g.confirmed = false; },
        () => { g.pending = false; g.confirmed = false; },
      );
    } else {
      // a synchronous confirm that left the dialog open (a refused name): the buttons work again
      Promise.resolve().then(() => { if (openRef.current && !g.closed) g.confirmed = false; });
    }
  };
  const layerRef = React.useRef<FocusLayer | null>(null);

  // Mount closed, force a style pass, then open: the dialog always plays its entering motion. Leaving: close, then unmount.
  React.useLayoutEffect(() => {
    if (open) {
      if (!mounted) { setMounted(true); return undefined; }
      if (ref.current) void ref.current.offsetHeight;
      setShown(true);
      return undefined;
    }
    if (!mounted) return undefined;
    setShown(false);
    const ms = transitionMs(ref.current, FALLBACK_CLOSE_MS); // 0 under reduced motion: gone at once
    if (ms <= 0) { setMounted(false); return undefined; }
    const t = window.setTimeout(() => setMounted(false), ms);
    return () => window.clearTimeout(t);
  }, [open, mounted]);

  // The layer: focus module entry (modal), scroll lock, history entry.
  React.useEffect(() => {
    if (!open || !live) return undefined;
    gate.current = { confirmed: false, closed: false, pending: false }; // opened again: the buttons work again
    const layer = openLayer(() => ref.current, currentOpener(), true);
    layerRef.current = layer;
    lockScroll();
    if (overlays) {
      // focus return is the layer module's (one rule for every layer)
      handleRef.current = overlays.push(() => { handleRef.current = null; if (takeClose()) dismissRef.current(); }, { returnFocus: null });
    }
    return () => {
      closeLayer(layer);
      if (layerRef.current === layer) layerRef.current = null;
      unlockScroll();
      const h = handleRef.current;
      handleRef.current = null;
      if (h && h.open) h.close(); // closed by the parent (a choice) or unmounted: pop our entry
    };
  }, [open, live, overlays, id]);

  // Focus in once it is shown: the field (text selected), else Cancel when destructive, else the confirm action, else the box itself.
  React.useEffect(() => {
    if (!shown || !live) return;
    const el = ref.current;
    if (!el || el.contains(document.activeElement)) return;
    const field = el.querySelector<HTMLInputElement | HTMLTextAreaElement>(FIELD);
    if (field) {
      focusEl(field);
      try { field.select(); } catch { /* selection is a courtesy */ }
      return;
    }
    const buttons = Array.from(el.querySelectorAll<HTMLElement>(".ts-dialog__actions button:not([disabled])"));
    focusEl((confirmRef.current.danger ? buttons[0] : buttons[buttons.length - 1]) || buttons[0] || el);
  }, [shown, live]);

  /** A close the user asked for here (Cancel): pop our entry, then run the caller's action. */
  const popEntry = (): void => {
    const h = handleRef.current;
    handleRef.current = null;
    if (h && h.open) h.close();
  };
  const userDismiss = (): void => { if (!takeClose()) return; popEntry(); onDismiss(); };
  const userCancel = (): void => { if (!takeClose()) return; popEntry(); if (cancel) cancel.onCancel(); else onDismiss(); };

  const canConfirm = confirm.disabled !== true && confirm.busy !== true;
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (!live || !isTopLayer(layerRef.current)) return;
    if (e.key === "Escape") {
      if (e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation(); // the key layer must not close a second layer
      if (overlays) overlays.closeTop();
      else if (takeClose()) onDismiss();
      return;
    }
    if (e.key === "Enter") {
      if (e.repeat) { e.preventDefault(); return; } // a held key acts once, never again on its repeats
      holdEnter();
    }
    if (e.key === "Tab") {
      // Tab and Shift+Tab wrap inside the dialog (as the sheet's: prototype note N2); the pull-back of focusLayers.ts is the safety net.
      const el = ref.current;
      if (!el || !inLayer(layerRef.current, e.target)) return;
      const list = tabbables(el);
      const active = document.activeElement as HTMLElement | null;
      if (list.length === 0) { e.preventDefault(); focusEl(el); return; }
      const first = list[0];
      const last = list[list.length - 1];
      if (e.shiftKey && (active === first || active === el || !active || !el.contains(active))) { e.preventDefault(); focusEl(last); }
      else if (!e.shiftKey && (active === last || !active || !el.contains(active))) { e.preventDefault(); focusEl(first); }
      return;
    }
    if (e.key === "Enter" && !e.defaultPrevented && canConfirm && !e.nativeEvent.isComposing) {
      const t = e.target;
      // Enter in a one-line field confirms; on a button it is that button's press, in a text area a new line
      if (t instanceof HTMLInputElement && t.type !== "button" && t.type !== "checkbox" && t.type !== "radio") {
        e.preventDefault();
        doConfirm();
      }
    }
  };

  if (!mounted) return null;
  const titleId = "ts-dialog-title-" + id;
  const bodyId = "ts-dialog-body-" + id;
  const plain = typeof body === "string" || typeof body === "number";
  return (
    <>
      <div className={classes("ts-scrim ts-scrim--dialog", shown && "is-open")} aria-hidden="true" onClick={live ? userDismiss : undefined} />
      <div
        ref={ref}
        className={classes("ts-dialog", compact && "ts-fsv-dialog--compact", shown && "is-open")}
        data-component={(componentId as ComponentId | undefined) ?? undefined}
        role={plain ? "alertdialog" : "dialog"}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={plain ? bodyId : undefined}
        aria-hidden={shown ? undefined : true}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <div className="ts-dialog__title" id={titleId} role="heading" aria-level={2}>{resolveText(title)}</div>
        {plain ? <p className="ts-dialog__body" id={bodyId}>{body}</p> : body !== undefined && body !== null && body !== false ? <div className="ts-dialog__content">{body}</div> : null}
        <div className="ts-dialog__actions">
          {cancel ? <Button variant="text" text={cancel.text} pin={cancelPin} onPress={live ? userCancel : undefined} /> : null}
          <Button
            variant={confirm.danger ? "danger" : "filled"}
            text={confirm.text}
            disabled={confirm.disabled}
            loading={confirm.busy}
            pin={confirmPin}
            onPress={live ? doConfirm : undefined}
          />
        </div>
      </div>
    </>
  );
}
