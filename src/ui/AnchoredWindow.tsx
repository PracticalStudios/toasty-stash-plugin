// UI-05: the anchored window (C-R28 frame; also the frame of C-Y13, C-Y28, C-Y39, C-H42, C-RF01 and the menu kind of C-Y44).
// Drawing: prototype/components/window.css, copied to src/ui/window/ui-05.css. Types: src/ui/props.ts (AnchoredWindowProps).
//
// Behavior (the gallery cannot show it; the test writer's list is in the hand-back of UI-05):
//  - Placement: a fixed box beside `anchor`. align "end" (default): the window's end edge meets the anchor's end edge;
//    "start": start edges meet. 6 px below the anchor; above it when it does not fit below and fits (or has more room)
//    above. Never closer than 8 px to a viewport edge, never under the fixed top strip (its height is --toasty-strip-h,
//    plus --toasty-top-offset). When neither side has room the window takes the larger side and scrolls inside
//    (max-height); the tall variant keeps the token cap --ts-window-tall-max-h of the CSS. No positioning library.
//  - Follows its anchor on scroll (any scroller, capture phase) and on resize, and when its own size changes (text size,
//    content). When the anchor has left the visible page altogether (or left the document) the window closes (onDismiss).
//  - Overlay: one history entry (rule B-BACK) on the shared OverlayHistory: Back closes it, Escape closes it (keydown
//    inside the window; the key layer's closeLayer reaches the same entry), focus returns to the anchor on every close.
//    The shared instance is the one of the shell (`shellOverlayHistory()` of src/shell/Drawer.tsx) unless the opener
//    passes `overlays`. Focus return is not the history's: focusLayers.ts (shared with the sheet and the menu) does it.
//  - Extra fields: ariaLabel (name without a title), footer (ts-window__footer), back (sub-view arrow before the
//    title, ts-window__head--back), focusReturn (a prop in props.ts: where focus goes on close; default the anchor).
//  - Click outside: a clear barrier over the whole page (the prototype's clear scrim) closes it; the click lands on the
//    barrier, so what was under it is not pressed (the row says: "a tap outside (barrier) or Back closes it").
//  - Keyboard: focus moves into the window when it opens (first control, else the window); Tab and Shift + Tab wrap
//    inside it.
//  - Closed windows leave the DOM after the 160 ms fade (at once under reduced motion).
//  - fitFrame (optional, default off: every other window is placed as before): the box is held inside the screen's content frame
//    (the left edge of `.ts-screen`: beside the open side panel, the rail or the window edge; its width gives way when the frame is
//    narrower), and its max-height is the room left on its side of the anchor (the viewport edge minus 8 px), not the CSS cap.
// The box is drawn into a `ts-root` portal at the end of <body>, so no ancestor's transform or overflow can move or clip it.
import * as React from "react";
import * as ReactDOM from "react-dom";
import type { AnchoredWindowProps, Text } from "./props";
import type { OverlayHandle, OverlayHistory } from "../shell/api";
import { shellOverlayHistory } from "../shell/Drawer";
import { classes } from "./Pressable";
import { IconButton } from "./IconButton";
import { closeLayer, currentOpener, inLayer, isTopLayer, openLayer } from "./focusLayers";
import type { FocusLayer } from "./focusLayers";
import { transitionMs } from "./closeDelay";
import { resolveText } from "./text";

const MARGIN = 8; // px kept free at every viewport edge (the prototype's own clamp)
const GAP = 6; // px between the anchor and the window (DESKTOP-LOOK-DESIGN: "gap to the button 6 px", DL-02, DL-05; was 4)
const FALLBACK_FADE_MS = 160; // only where the closing transition cannot be read (no layout: tests); in the browser the timer is the window's own computed transition (closeDelay.ts): --ts-window-dur in ui-05.css, 160 ms
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

let serial = 0;

export interface WindowFrameProps {
  readonly componentId?: AnchoredWindowProps["componentId"];
  readonly open: boolean;
  readonly variant?: AnchoredWindowProps["variant"];
  readonly title?: AnchoredWindowProps["title"];
  readonly titleId?: string;
  readonly ariaLabel?: Text;
  readonly footer?: React.ReactNode;
  readonly back?: { readonly label: Text; readonly onPress: () => void } | null;
  readonly children: React.ReactNode;
  readonly style?: React.CSSProperties;
  readonly onKeyDown?: (e: React.KeyboardEvent<HTMLDivElement>) => void;
}

/** The drawn box only (frame, title row, scrolling body): no placement, no behavior. The gallery draws this beside a
 *  stand-in anchor with --ts-window-top / -left / -right set by hand, as the prototype's specimens do. */
export const WindowFrame = React.forwardRef<HTMLDivElement, WindowFrameProps>(function WindowFrame(props, ref) {
  const { componentId, open, variant, title, titleId, ariaLabel, footer, back, children, style, onKeyDown } = props;
  const cls = classes("ts-window", variant && variant !== "default" ? "ts-window--" + variant : "", open ? "is-open" : "");
  const label = title ? resolveText(title) : undefined;
  const name = label ?? (ariaLabel ? resolveText(ariaLabel) : undefined);
  return (
    <div
      ref={ref}
      className={cls}
      data-component={componentId}
      role={variant === "menu" ? "menu" : "dialog"}
      aria-label={name && !(label && titleId) ? name : undefined}
      aria-labelledby={label && titleId ? titleId : undefined}
      aria-hidden={open ? undefined : true}
      tabIndex={-1}
      style={style}
      onKeyDown={onKeyDown}
    >
      {label || back ? (
        <div className={classes("ts-window__head", back && "ts-window__head--back")}>
          {back ? <IconButton icon="arrow-back" label={back.label} onPress={back.onPress} /> : null}
          {label ? <h3 className="ts-window__title" id={titleId}>{label}</h3> : null}
        </div>
      ) : null}
      <div className="ts-window__scroll">{children}</div>
      {footer ? <div className="ts-window__footer">{footer}</div> : null}
    </div>
  );
});

function reducedMotion(): boolean {
  try {
    return typeof window !== "undefined" && !!window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/** Marks the scrolling body `is-overflowing` while its content is taller than it (the footer's separator line, ui-05.css). */
function markOverflow(el: HTMLElement): void {
  const sc = el.querySelector<HTMLElement>(".ts-window__scroll");
  if (sc) {
    sc.classList.toggle("is-overflowing", sc.scrollHeight > sc.clientHeight + 1);
    // review F3: rows below the fold get a visible cue (a soft fade at the bottom edge, ui-05.css) until the end is reached; overlay scrollbars hide themselves
    sc.classList.toggle("has-more", sc.scrollHeight > sc.clientHeight + 1 && sc.scrollTop + sc.clientHeight < sc.scrollHeight - 1);
  }
}

/** Puts `el` (position: fixed) beside `anchor`. Returns false when the anchor is no longer on the visible page. */
/** holdPosition's memory: the viewport place the window was last put at (left / top of its box), and which parts of it the next
 *  place() reuses instead of reading the anchor. Written by place(). */
interface HeldPlace { left: number; top: number; keepLeft: boolean; keepTop: boolean }

function place(el: HTMLElement, anchor: HTMLElement, align: "start" | "end", fitFrame = false, bounds: HTMLElement | null = null, hold: HeldPlace | null = null, overStrip = false): boolean {
  if (!anchor.isConnected) return false;
  const root = document.documentElement;
  const vw = root.clientWidth;
  const vh = window.innerHeight;
  const keepTransform = el.style.transform;
  const keepTransition = el.style.transition;
  el.style.transition = "none";
  el.style.transform = "none"; // measure the box at its full size, not mid-scale
  // The measure below lifts the room cap for a moment: the body gets taller, its scroll range shorter, and Firefox clamps the scroll position to
  // that shorter range and keeps it (a scroll to the end stopped 42 px short at 200 % text). The place is put back after the cap returns.
  const body = el.querySelector<HTMLElement>(".ts-window__scroll");
  const keepScroll = body ? body.scrollTop : 0;
  // fitFrame (FY fix B1/B6): no fixed height cap (the room under the anchor is the cap, set below) and the box is held inside the
  // screen's content frame (never over the side panel or the rail): its width gives way when the frame is narrower than the box.
  const frameEl = fitFrame ? document.querySelector<HTMLElement>(".ts-screen") : null;
  // Right-to-left (fitFrame only): the START edge is the right edge, so the placement and the frame clamp are mirrored: the window's right
  // edge meets the anchor's right edge, and the frame's right edge (where its side panel is) and the viewport's left edge hold it in.
  const rtl = fitFrame && (document.documentElement.getAttribute("dir") === "rtl" || getComputedStyle(document.documentElement).direction === "rtl");
  const minLeft = !rtl && frameEl ? Math.max(MARGIN, Math.round(frameEl.getBoundingClientRect().left) + MARGIN) : MARGIN;
  const maxRight = rtl && frameEl ? Math.min(vw - MARGIN, Math.round(frameEl.getBoundingClientRect().right) - MARGIN) : vw - MARGIN;
  el.style.maxHeight = fitFrame ? "none" : "";
  el.style.maxWidth = fitFrame ? Math.max(0, maxRight - minLeft) + "px" : "";
  const set = (k: string, v: string) => el.style.setProperty(k, v);
  set("--ts-window-right", "auto");
  set("--ts-window-bottom", "auto");
  set("--ts-window-left", "0px");
  set("--ts-window-top", "0px");
  const b0 = el.getBoundingClientRect(); // the box's own origin: a transformed ancestor cannot shift the result
  set("--ts-window-top", "calc(var(--toasty-top-offset, 0px) + var(--toasty-strip-h, 0px))");
  // top strip's lower edge in viewport coordinates (overStrip: the anchor's layer covers the strip, so there is none)
  const stripBottom = overStrip ? 0 : el.getBoundingClientRect().top - b0.top;
  set("--ts-window-top", "0px");
  const w = b0.width;
  const h = b0.height;
  const r = anchor.getBoundingClientRect();
  const visible = r.bottom > stripBottom && r.top < vh && r.right > 0 && r.left < vw && (r.width > 0 || r.height > 0);

  const minTop = stripBottom + MARGIN;
  const maxBottom = vh - MARGIN;
  const below = maxBottom - (r.bottom + GAP);
  const above = r.top - GAP - minTop;
  const useBelow = h <= below || (h > above && below >= above);
  const room = Math.max(0, useBelow ? below : above);
  const usedH = Math.min(h, room > 0 ? room : h);
  let top = useBelow ? r.bottom + GAP : r.top - GAP - usedH;
  if (hold !== null && hold.keepTop) top = hold.top;
  top = Math.max(minTop, Math.min(top, maxBottom - usedH));
  if (hold !== null) hold.top = top;
  if (h > room && room > 0) el.style.maxHeight = Math.floor(room) + "px";
  if (body && keepScroll > 0 && body.scrollTop !== keepScroll) body.scrollTop = keepScroll;

  let left = hold !== null && hold.keepLeft ? hold.left : (align === "start") !== rtl ? r.left : r.right - w;
  // bounds (optional): an element the window is kept inside (MARGIN from each edge; a window wider than it starts at its near edge).
  // Placed here, in the same pass as the anchor rule, so the first frame is already the final place and a resize follows it.
  if (bounds !== null && bounds.isConnected) {
    const bb = bounds.getBoundingClientRect();
    if (bb.width > 0) left = Math.max(bb.left + MARGIN, Math.min(left, bb.right - MARGIN - w));
  }
  left = Math.max(minLeft, Math.min(left, maxRight - w));
  if (maxRight - w < minLeft) left = minLeft;
  if (hold !== null) hold.left = left;
  set("--ts-window-left", Math.round(left - b0.left) + "px");
  set("--ts-window-top", Math.round(top - b0.top) + "px");
  // The window grows from the middle of the control that opened it, on the window's near edge (anchored_window.dart anchoredGrowOrigin:
  // x = where the control's middle falls along the window, clamped to its width; y = top when the window hangs under the control, bottom above it).
  const fx = w > 0 ? Math.max(0, Math.min(1, (r.left + r.width / 2 - left) / w)) : 0.5;
  set("--ts-window-origin", (fx * 100).toFixed(1) + "% " + (useBelow ? "0%" : "100%"));
  el.style.transform = keepTransform;
  void el.offsetWidth; // flush the restored transform while transitions are still off: the "before" style of the opening grow is the scaled one, not the measured one
  el.style.transition = keepTransition;
  return visible;
}

/** The element the browser's full screen is on, when there is one (a window drawn elsewhere would be invisible); null: the window goes to <body>. */
function fullscreenHost(): HTMLElement | null {
  if (typeof document === "undefined") return null;
  const fs = document.fullscreenElement;
  return fs !== null && fs !== undefined && fs !== document.documentElement && fs !== document.body && fs instanceof HTMLElement ? fs : null;
}

/** The anchored window. Extra optional prop `overlays`: the shared OverlayHistory when the opener holds it. */
export function AnchoredWindow(props: AnchoredWindowProps & { readonly bounds?: HTMLElement | null }): React.ReactElement | null {
  const { bounds = null, componentId, open, anchor, align = "end", variant, title, onDismiss, children, overlays, ariaLabel, footer, back, focusReturn, fitFrame = false, holdPosition = false, overStrip = false } = props;
  const [mounted, setMounted] = React.useState(open);
  const [shown, setShown] = React.useState(false);
  // The browser draws only the full-screen element's subtree: while one is on, the window is portaled into it (else into <body>, invisible then).
  const [host, setHost] = React.useState<HTMLElement | null>(() => fullscreenHost());
  const noStrip = overStrip || host !== null; // the top strip is not in the full-screen element: nothing to keep clear of
  React.useEffect(() => {
    if (typeof document === "undefined") return undefined;
    const onChange = (): void => setHost(fullscreenHost());
    document.addEventListener("fullscreenchange", onChange);
    onChange();
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  const elRef = React.useRef<HTMLDivElement>(null);
  const handleRef = React.useRef<OverlayHandle | null>(null);
  const layerRef = React.useRef<FocusLayer | null>(null);
  const dismissRef = React.useRef(onDismiss);
  dismissRef.current = onDismiss;
  const anchorRef = React.useRef(anchor);
  anchorRef.current = anchor;
  const focusReturnRef = React.useRef(focusReturn);
  focusReturnRef.current = focusReturn;
  const titleId = React.useMemo(() => "ts-window-title-" + ++serial, []);

  // mount, fade in; fade out, unmount
  React.useEffect(() => {
    if (open) {
      setMounted(true);
      const id = requestAnimationFrame(() => setShown(true));
      return () => cancelAnimationFrame(id);
    }
    setShown(false);
    if (reducedMotion()) { setMounted(false); return undefined; }
    const ms = transitionMs(elRef.current, FALLBACK_FADE_MS);
    if (ms <= 0) { setMounted(false); return undefined; }
    const t = setTimeout(() => setMounted(false), ms);
    return () => clearTimeout(t);
  }, [open]);

  // one history entry while open; every way of closing returns focus to the anchor (the history does it)
  React.useEffect(() => {
    if (!open) return undefined;
    const history = overlays ?? shellOverlayHistory();
    // focus return is the layer module's (focusLayers.ts), not the history's: one rule for sheets, windows and menus
    const layer = openLayer(() => elRef.current, focusReturnRef.current !== undefined ? focusReturnRef.current : anchorRef.current ?? currentOpener());
    layerRef.current = layer;
    const handle = history.push(() => dismissRef.current(), { returnFocus: null });
    handleRef.current = handle;
    return () => {
      handleRef.current = null;
      closeLayer(layer);
      if (layerRef.current === layer) layerRef.current = null;
      handle.close();
    };
    // not [anchor]: a changing anchor (a ref callback that re-sets state) must not close and reopen the entry, which would pop every layer above
  }, [open, overlays]);

  // placement: before paint, then on scroll, resize and size changes
  React.useLayoutEffect(() => {
    const el = elRef.current;
    if (!mounted || !open || !el || !anchor) return undefined;
    let frame = 0;
    let dead = false;
    // holdPosition (opt-in, default off): the window keeps its place while the layout moves its anchor because of a choice made inside
    // it (the anchor's ancestors or the window itself changed size: no scroll, no resize). A real resize places it afresh; a scroll
    // follows the anchor vertically and keeps the held left edge. The place still obeys every clamp (viewport, strip, frame, bounds).
    // The memory lives in this effect: a new open, or a new anchor, starts afresh.
    const held: HeldPlace | null = holdPosition ? { left: 0, top: 0, keepLeft: false, keepTop: false } : null;
    let cause: "layout" | "scroll" | "resize" = "layout";
    const run = () => {
      frame = 0;
      if (!elRef.current) return;
      // place() measures the box with its transform removed, which would cut the opening grow short (the first resize-observer
      // callback arrives while it runs): wait until the window's own transitions are over, then place again.
      const moving = typeof elRef.current.getAnimations === "function" ? elRef.current.getAnimations().filter((a) => a.playState === "running") : [];
      if (moving.length > 0) {
        const again = () => { if (!dead) schedule(); };
        Promise.all(moving.map((a) => a.finished)).then(again, again);
        return;
      }
      if (held !== null) {
        held.keepLeft = cause !== "resize";
        held.keepTop = cause === "layout";
      }
      cause = "layout";
      if (!place(elRef.current, anchor, align, fitFrame, bounds, held, noStrip)) dismissRef.current();
      if (elRef.current) markOverflow(elRef.current);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(run); };
    place(el, anchor, align, fitFrame, bounds, held, noStrip);
    markOverflow(el);
    // a resize outranks a scroll outranks a layout change when several arrive in one frame
    const onScroll = () => { if (cause === "layout") cause = "scroll"; schedule(); };
    const onResize = () => { cause = "resize"; schedule(); };
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    const RO = (window as unknown as { ResizeObserver?: typeof ResizeObserver }).ResizeObserver;
    const ro = RO ? new RO(schedule) : null;
    if (ro) ro.observe(el);
    const body = el.querySelector(".ts-window__scroll");
    if (ro && body) ro.observe(body);
    const onBodyScroll = () => { if (elRef.current) markOverflow(elRef.current); };
    if (body) body.addEventListener("scroll", onBodyScroll, { passive: true });
    // The window follows its anchor when the page moves it without a scroll or a resize (review F2: the Feed's columns change moves the
    // settings button while its window stays open): the anchor and its ancestors up to <body> are observed too; a size change of any of
    // them (a max-width, a column) places the window again. A place at an unchanged anchor is the same place.
    if (ro) {
      for (let el2: HTMLElement | null = anchor; el2 !== null && el2 !== document.body; el2 = el2.parentElement) ro.observe(el2);
      if (bounds !== null) ro.observe(bounds);
    }
    return () => {
      dead = true;
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
      if (ro) ro.disconnect();
      if (body) body.removeEventListener("scroll", onBodyScroll);
    };
  }, [mounted, open, anchor, align, variant, fitFrame, bounds, holdPosition, noStrip]);

  // focus in, once the window is shown
  React.useEffect(() => {
    const el = elRef.current;
    if (!shown || !open || !el) return;
    if (el.contains(document.activeElement)) return;
    const first = el.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? el).focus({ preventScroll: true });
  }, [shown, open]);

  const close = React.useCallback(() => {
    const h = handleRef.current;
    handleRef.current = null;
    if (h) h.close(); // pops the entry and returns focus to the anchor; its onClose is not called again
    dismissRef.current();
  }, []);

  // Escape at the window's own layer (RL-fix2): from the moment the window is open it closes on Escape wherever focus is. Focus moves
  // into the window one frame after it opens (the effect above), so Escape pressed by the opener (the pill that Enter opened it
  // from) never reached the onKeyDown below, and a page key handler (Reels' "Escape on a control: to the stage") took it instead.
  // Capture phase, before those; only for a key whose target is outside the window (inside, onKeyDown below decides, so a field's
  // own Escape and a view stack's step back keep working) and only for the top layer.
  React.useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (!isTopLayer(layerRef.current)) return;
      const el = elRef.current;
      if (el && e.target instanceof Node && el.contains(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      close();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [open, close]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!isTopLayer(layerRef.current)) return; // a layer above us (a menu opened from here) takes the keys
    if (e.key === "Escape") {
      if (e.defaultPrevented) return; // a field inside (TextField onEscape) already handled it
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (e.key !== "Tab") return;
    const el = elRef.current;
    if (!el || !inLayer(layerRef.current, e.target)) return;
    const items = Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((n) => n.getClientRects().length > 0);
    if (items.length === 0) { e.preventDefault(); el.focus({ preventScroll: true }); return; }
    const active = document.activeElement as HTMLElement | null;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && (active === first || active === el || !el.contains(active))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (active === last || !el.contains(active))) { e.preventDefault(); first.focus(); }
  };

  if (!mounted || typeof document === "undefined") return null;
  return ReactDOM.createPortal(
    <div className="ts-root ts-window-portal">
      {open ? (
        <div
          className="ts-scrim ts-scrim--clear is-open ts-window-barrier"
          aria-hidden="true"
          onClick={(e) => { e.preventDefault(); e.stopPropagation(); close(); }}
          onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); close(); }}
        />
      ) : null}
      <WindowFrame ref={elRef} componentId={componentId} open={open && shown} variant={variant} title={title} titleId={titleId} ariaLabel={ariaLabel} footer={footer} back={back} onKeyDown={onKeyDown}>
        {children}
      </WindowFrame>
    </div>,
    host ?? document.body,
  );
}
