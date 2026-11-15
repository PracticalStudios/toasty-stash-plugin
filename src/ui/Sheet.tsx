// UI-04: the sheet (C-H36, C-F116, the frame of C-R20): a side panel at the end edge on wide windows (tall), a centered
// card for short lists (normal), and under 600 px the form the prototype draws for narrow widths (rises from the bottom; a
// tall sheet fills the window). Styles: src/ui/sheet/ui-04.css (a screens style). It is an overlay (rule B-BACK, SH5):
//  - Back and Escape close the top one through the page's ONE OverlayHistory, given as the `overlays` prop by whoever opens the
//    sheet (never created here); the X, a click on the scrim and Escape inside the sheet pop its entry the same way.
//  - Focus moves in when it opens, Tab and Shift + Tab wrap inside it, focus that lands outside it is pulled back (by focusLayers.ts), and
//    focus returns to the control that opened it when it closes.
//  - While it is open the page behind does not scroll (a counted lock: two stacked sheets lock once).
// The sheet is position: fixed: put it where no ancestor has a transform, filter or contain (each stacked sheet is a SIBLING
// of the others, not a child of one). It needs an ancestor with the class ts-root (tokens and the focus ring).
import * as React from "react";
import type { ComponentId, PinnedState, SheetProps, Text } from "./props";
import type { OverlayHandle } from "../shell/api";
import { IconButton } from "./IconButton";
import { classes } from "./Pressable";
import { transitionMs } from "./closeDelay";
import { lockScroll, unlockScroll } from "./scrollLock";
import { closeLayer, currentOpener, inLayer, isTopLayer, openLayer } from "./focusLayers";
import type { FocusLayer } from "./focusLayers";
import { resolveText, text as appText } from "./text";
import { useCutTitle } from "./cutTitle";

/** Extra, optional inputs of this component (not in SheetProps): gallery only. */
export interface SheetExtras {
  /** Drawn as it is, without focus handling, scroll lock, history entry or key handling (the gallery's pictures only). */
  readonly staticView?: boolean;
  /** Forces a look on the X (gallery only: the prototype's hover and focus pictures). */
  readonly closePin?: PinnedState;
}

/** Used only where the closing transition cannot be read (no layout: tests). In the browser the timer is the sheet's own computed
 *  transition duration (closeDelay.ts): --ts-dur-sheet, 280 ms (StashWindowLook.slide), 0 under reduced motion. */
const FALLBACK_CLOSE_MS = 280;
const TABBABLE = "a[href], button:not([disabled]), input:not([disabled]):not([type=\"hidden\"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex=\"-1\"]), [contenteditable=\"true\"]";

let nextId = 1;

function visible(el: HTMLElement): boolean {
  return !el.hidden && el.getAttribute("aria-hidden") !== "true" && (el.getClientRects().length > 0 || el.offsetParent !== null || getComputedStyle(el).position === "fixed");
}
function tabbables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(TABBABLE)).filter((el) => visible(el) && el.tabIndex >= 0);
}
function focusEl(el: HTMLElement | null): void {
  try {
    if (el && el.isConnected) el.focus({ preventScroll: true });
  } catch {
    /* focus is a courtesy */
  }
}
const asString = (v: Text | string): string => (typeof v === "string" ? v : resolveText(v));

/** One sheet (C-H36, C-F116, the frame of C-R20). `tall` (or form "sidePanel") is the side panel; otherwise a card. When both
 *  `tall` and `form` are given, `tall` wins. Closed, it draws nothing (it stays mounted for the leaving motion). */
export function Sheet(props: SheetProps & SheetExtras): React.ReactElement | null {
  const { open, title, tall, form, footer, onDismiss, children, componentId, overlays, subtitle, flush, footerSplit, staticView, closePin } = props;
  const isTall = tall !== undefined ? tall : form === "sidePanel";
  const live = staticView !== true;
  const history = overlays;

  const [mounted, setMounted] = React.useState(open);
  const [shown, setShown] = React.useState(false);
  const ref = React.useRef<HTMLDivElement>(null);
  const idRef = React.useRef(0);
  if (idRef.current === 0) idRef.current = nextId++;
  const id = idRef.current;
  const dismissRef = React.useRef(onDismiss);
  dismissRef.current = onDismiss;
  const handleRef = React.useRef<OverlayHandle | null>(null);
  const layerRef = React.useRef<FocusLayer | null>(null);
  const titleRef = React.useRef<HTMLDivElement>(null);
  useCutTitle(titleRef, "y", "self", mounted);

  // Mount closed, force a style pass, then open: the sheet always plays its entering motion. Leaving: close, then unmount.
  React.useLayoutEffect(() => {
    if (open) {
      if (!mounted) { setMounted(true); return undefined; }
      if (ref.current) void ref.current.offsetHeight;
      setShown(true);
      return undefined;
    }
    if (!mounted) return undefined;
    setShown(false);
    const ms = transitionMs(ref.current, FALLBACK_CLOSE_MS);
    if (ms <= 0) { setMounted(false); return undefined; }
    const t = window.setTimeout(() => setMounted(false), ms);
    return () => window.clearTimeout(t);
  }, [open, mounted]);

  // The overlay: history entry, scroll lock, the stack of open sheets, focus return.
  React.useEffect(() => {
    if (!open || !live) return undefined;
    const layer = openLayer(() => ref.current, currentOpener(), true);
    layerRef.current = layer;
    lockScroll();
    if (history) {
      // focus return is the layer module's (one rule for every layer, after all layers of one render have closed)
      handleRef.current = history.push(() => { handleRef.current = null; dismissRef.current(); }, { returnFocus: null });
    }
    return () => {
      closeLayer(layer);
      if (layerRef.current === layer) layerRef.current = null;
      unlockScroll();
      const h = handleRef.current;
      handleRef.current = null;
      if (h && h.open) h.close(); // closed by the parent (a choice, a save) or unmounted: pop our entry
    };
  }, [open, live, history, id]);

  // Focus in once it is shown: the first control of the body, else the first of the sheet (the X), else the sheet itself.
  React.useEffect(() => {
    if (!shown || !live) return;
    const el = ref.current;
    if (!el || el.contains(document.activeElement)) return;
    const body = el.querySelector<HTMLElement>(".ts-sheet__body");
    focusEl((body && tabbables(body)[0]) || tabbables(el)[0] || el);
  }, [shown, live]);

  /** A close the user asked for here (the X, the scrim): pop our entry, then tell the parent. */
  const userClose = (): void => {
    const h = handleRef.current;
    handleRef.current = null;
    if (h && h.open) h.close();
    onDismiss();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (!live || !isTopLayer(layerRef.current)) return;
    if (e.key === "Escape") {
      if (e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation(); // the key layer must not close a second layer; a sheet inside a sheet's React tree must not either
      if (history) history.closeTop();
      else onDismiss();
      return;
    }
    if (e.key !== "Tab") return;
    const el = ref.current;
    if (!el || !inLayer(layerRef.current, e.target)) return; // a key from a portal child (a window in our React children) is not ours
    const list = tabbables(el);
    const active = document.activeElement as HTMLElement | null;
    if (list.length === 0) { e.preventDefault(); focusEl(el); return; }
    const first = list[0];
    const last = list[list.length - 1];
    if (e.shiftKey && (active === first || active === el || !active || !el.contains(active))) { e.preventDefault(); focusEl(last); }
    else if (!e.shiftKey && (active === last || !active || !el.contains(active))) { e.preventDefault(); focusEl(first); }
  };

  if (!mounted) return null;
  const titleId = "ts-sheet-title-" + id;
  const heading = asString(title);
  const sub = subtitle === undefined ? null : asString(subtitle);
  return (
    <>
      <div className={classes("ts-scrim", shown && "is-open")} aria-hidden="true" onClick={live ? userClose : undefined} />
      <div
        ref={ref}
        className={classes("ts-sheet", isTall && "ts-sheet--tall", shown && "is-open")}
        data-component={(componentId as ComponentId | undefined) ?? "C-H36"}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-hidden={shown ? undefined : true}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <span className="ts-sheet__handle" aria-hidden="true" />
        <header className="ts-sheet__header">
          <div className="ts-sheet__titles">
            <div className="ts-sheet__title" id={titleId} ref={titleRef} role="heading" aria-level={2}>{heading}</div>
            {sub !== null ? <p className="ts-sheet__subtitle">{sub}</p> : null}
          </div>
          <IconButton icon="close" label={appText("reelsClose")} tooltipPlacement="belowEnd" onPress={live ? userClose : undefined} pin={closePin} />
        </header>
        <div className={classes("ts-sheet__body", flush && "ts-sheet__body--flush")}>{children}</div>
        {footer ? <footer className={classes("ts-sheet__footer", footerSplit && "ts-sheet__footer--split")}>{footer}</footer> : null}
      </div>
    </>
  );
}
