/**
 * IV-07 Pager.tsx: the image viewer's pager (C-IV03): the page strip, the keys, the wheel, the Previous and Next edge buttons,
 * the 420 ms slide, the edge toasts, the key hints (the buttons' tooltips) and the stage focus rules, over an
 * ImageViewerController (controller.ts). It draws NO page: the pages come from `renderPage` (IV-08's Page is dropped in there).
 *
 * Sources: PLAN-GALLERY IV-07 (rules IV-034, IV-202..IV-211, IV-F06, IV-F11, IV-F12), PLAN.md B18; the app's
 * features/image/ui/image_viewer_screen.dart _go (453-481: the end toast, reduced motion jumps, durPush + easeSheet) and _onKey
 * (659-702); the Reels pager (src/reels/Pager.tsx) for the page strip and the focus pattern.
 *
 * Who decides what:
 *   - PAGING is decided here: a key (Left / Right), a button, or a wheel notch becomes `controller.settle(target)`, at the START of
 *     the slide (the second move during a slide goes from the new page, like the Reels pager). At either end nothing moves and the
 *     app's toast shows ("First image" / "No more images", its imageAtStart / imageAtEnd).
 *   - everything else a key asks for (pan, zoom, hold zoom, reset zoom, overlay, close) is handed up through `onKey(action, event)`;
 *     the zoom layer (IV-09), the overlay (IV-10) and the layer's assembly (IV-19b) answer it. A wheel decision "zoom" or "pan" is
 *     handed up through `onWheel(kind, event)` (the event's default is already prevented).
 *   - a change of the controller's index that did not start here (a seek on the line, the slideshow) is an instant jump, not a slide.
 *
 * The page at rest has no transform and fills the stage; pages are placed by a CSS custom property (--iv-off = page - shown), so
 * the browser's scroll is never the source of truth. Reduced motion: no slide at all.
 *
 * Keys: ONE document keydown / keyup pair while the viewer is mounted (keys.ts decides every press); Stash's own bindings are
 * paused (MousetrapPause, A-38) from mount to unmount. The edge buttons and every chrome button (VIEWER_CHROME_SELECTOR) keep the
 * stage's keys after a pointer click (IV-F06).
 */
import { CLIP_SELECTOR } from "./clipClasses";
import * as React from "react";
import { IconButton } from "../ui/IconButton";
import { Toast } from "../ui/Toast";
import { text, webText } from "../ui/text";
import {
  VIEWER_CHROME_SELECTOR,
  VIEWER_LAYER_ATTR,
  VIEWER_SLIDE_MS,
  createViewerKeys,
  mirrorForDirection,
  sampleOf,
  stashKeyPause,
  viewerFocusOf,
  viewerKeyGate,
} from "./keys";
import type { StashKeyPause, ViewerKeyAction } from "./keys";
import { createViewerWheel } from "./wheel";
import type { ViewerWheelMode } from "./wheel";

/** The pointer rests this long and the edge buttons fade (prototype; the app's controls timer, token --ts-dur-controls-hide is 3 s on video). */
export const VIEWER_CHROME_REST_MS = 2500;

/** What the pager reads of the controller (ImageViewerController satisfies it). */
export interface ViewerPagerController {
  readonly index: number;
  readonly images: { readonly length: number; peekAt(index: number): { readonly id: string } | null };
  settle(index: number): void;
  subscribe(listener: () => void): () => void;
}

export interface ViewerPagerHandle {
  /** Focus the stage (when the viewer opens, after a click on a chrome button, when the overlay closes: IV-F06, IV-081). */
  focusStage(): void;
  /** One page back (-1) or forward (+1) with the slide; false (and the toast) at an end. */
  step(delta: -1 | 1): boolean;
}

export interface ViewerPagerProps {
  readonly controller: ViewerPagerController;
  /** Draws page `index` (IV-08's Page). Called for the shown page and the one on each side. */
  readonly renderPage: (index: number, info: { readonly current: boolean }) => React.ReactNode;
  /** The photo is zoomed (IV-09): keys pan and zoom instead of paging, the wheel pans, the edge buttons hide. */
  readonly zoomed?: boolean;
  /** The details overlay is open (IV-10): only Escape acts, the wheel is eaten, the edge buttons hide (unless `pageWhileOverlay`). */
  readonly overlayOpen?: boolean;
  /** Owner 2026-11-19 (item 1): the overlay is the side pane and the photo stays in view beside it: the keys, the wheel over the photo and the
   *  edge buttons keep paging while it is open, and the pane follows the photo. Escape still hides the pane first. */
  readonly pageWhileOverlay?: boolean;
  /** Hide the edge buttons for another reason (the slideshow plays). */
  readonly hideEdges?: boolean;
  /** The layer is closing, or the grid is up: no key, no wheel. */
  readonly disabled?: boolean;
  /** The layer's own idle clock for all chrome. Absent: the pager keeps its own (VIEWER_CHROME_REST_MS). */
  readonly chromeShown?: boolean;
  /** Right-to-left. Absent: read from the stage's computed direction. */
  readonly rtl?: boolean;
  /** Wheel mode (IV-F12). Absent: VIEWER_WHEEL_MODE of wheel.ts. */
  readonly wheelMode?: ViewerWheelMode;
  /** A key's action other than a page move (pan, zoom, hold zoom, reset, show or hide the overlay, close). The key's default is prevented. */
  readonly onKey?: (action: ViewerKeyAction, event: KeyboardEvent) => void;
  /** A page-move intent (a previous, next, first or last key, a wheel that pages, an edge button) happened, whether or not the index changes (the layer ends its click wait). */
  readonly onMoveKey?: () => void;
  /** The shown page changed (also once at mount, with false): true when the pager slid to it, false for a jump. Runs before the layer's own effects. */
  readonly onPageChange?: (slid: boolean) => void;
  /** A wheel event the zoom layer answers ("zoom": Ctrl + wheel, pinch, or the wheel in the other mode; "pan": the wheel while zoomed). Never sent for a clip page. */
  readonly onWheel?: (kind: "zoom" | "pan", event: WheelEvent) => void;
  /** The photo shown changed (at the start of a slide, and once for the first photo): feed it to the layer's `settled(index, imageId)`. */
  readonly onSettled?: (index: number, imageId: string) => void;
  /** Test seam: Stash's key pause. Default: the shared stashKeyPause. */
  readonly keyPause?: StashKeyPause;
  /** Spoken name of the stage (the layer passes the app's imageViewerSemantic text for the shown photo). */
  readonly ariaLabel?: string;
  /** More children of the stage (the layer's own chrome that lives inside the pager's box). */
  readonly children?: React.ReactNode;
}

function reducedMotion(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function now(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(Math.max(n, lo), hi);
}

/** The edge toasts (the app's imageAtStart / imageAtEnd). Two fixed requests: the kit's Toast restarts its dwell when the object changes. */
type EdgeToast = { readonly serial: number; readonly end: "start" | "end"; readonly shown: boolean };
const EDGE_TOAST = { start: { text: text("imageAtStart") }, end: { text: text("imageAtEnd") } } as const;

export const ViewerPager = React.forwardRef<ViewerPagerHandle, ViewerPagerProps>(function ViewerPager(props, ref) {
  const c = props.controller;
  const [, force] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => {
    const off = c.subscribe(force);
    force();
    return off;
  }, [c]);

  const length = c.images.length;
  const count = Math.max(1, length);
  const shown = clamp(c.index, 0, count - 1);

  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const stripRef = React.useRef<HTMLDivElement | null>(null);
  const propsRef = React.useRef(props);
  propsRef.current = props;
  const shownRef = React.useRef(shown);
  const slideAsked = React.useRef(false);
  const instantRef = React.useRef(false);
  /** The last change of the shown page: true when the pager slid to it, false for an instant jump (told to the layer by onPageChange). */
  const changeSlid = React.useRef(false);
  const keys = React.useRef(createViewerKeys());
  const wheel = React.useRef(createViewerWheel());
  const [, setTick] = React.useState(0);
  const [dirRtl, setDirRtl] = React.useState(false);
  const [awake, setAwake] = React.useState(true);
  const [toast, setToast] = React.useState<EdgeToast | null>(null);
  const toastSerial = React.useRef(0);
  const idleTimer = React.useRef<number | null>(null);

  const rtl = props.rtl ?? dirRtl;

  // ---- a change of the shown page: a slide only when this pager started it and it moved one page ---------------------------
  if (shownRef.current !== shown) {
    const prev = shownRef.current;
    shownRef.current = shown;
    const slid = slideAsked.current && Math.abs(shown - prev) === 1 && !reducedMotion();
    changeSlid.current = slid;
    if (!slid) instantRef.current = true;
    slideAsked.current = false;
  }
  const instant = instantRef.current;
  React.useLayoutEffect(() => { propsRef.current.onPageChange?.(changeSlid.current); }, [shown]);
  React.useLayoutEffect(() => {
    if (!instantRef.current) return;
    // the new offsets were applied with transitions off: flush the style, then switch transitions back on
    if (stripRef.current !== null) void stripRef.current.offsetHeight;
    instantRef.current = false;
    setTick((t) => t + 1);
  });

  React.useLayoutEffect(() => {
    const el = rootRef.current;
    if (props.rtl === undefined && el !== null && typeof getComputedStyle === "function") setDirRtl(getComputedStyle(el).direction === "rtl");
  }, [props.rtl]);

  // ---- the photo shown changed: tell the layer (settled at the START of a slide) -------------------------------------------
  const currentId = c.images.peekAt(shown)?.id ?? null;
  const reported = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (currentId === null) return;
    const key = shown + ":" + currentId;
    if (reported.current === key) return;
    reported.current = key;
    propsRef.current.onSettled?.(shown, currentId);
  }, [shown, currentId]);

  // ---- the chrome's rest clock --------------------------------------------------------------------------------------------
  const wake = React.useCallback((): void => {
    setAwake(true);
    if (idleTimer.current !== null) window.clearTimeout(idleTimer.current);
    idleTimer.current = window.setTimeout(() => {
      idleTimer.current = null;
      setAwake(false);
    }, VIEWER_CHROME_REST_MS);
  }, []);
  React.useEffect(() => {
    wake();
    return () => {
      if (idleTimer.current !== null) window.clearTimeout(idleTimer.current);
    };
  }, [wake]);

  // ---- focus --------------------------------------------------------------------------------------------------------------
  const layerRoot = (): HTMLElement | null => {
    const el = rootRef.current;
    return el === null ? null : (el.closest(`[${VIEWER_LAYER_ATTR}]`) as HTMLElement | null) ?? el;
  };
  const focusStage = React.useCallback((): void => {
    const el = rootRef.current;
    if (el !== null && document.activeElement !== el) {
      try {
        el.focus({ preventScroll: true });
      } catch {
        el.focus();
      }
    }
  }, []);

  // ---- one step -----------------------------------------------------------------------------------------------------------
  const step = React.useCallback((delta: -1 | 1): boolean => {
    if (propsRef.current.disabled) return false; // closing or grid: nothing pages (keys, wheel, buttons, the ref's step)
    const ctl = propsRef.current.controller;
    const len = ctl.images.length;
    if (len === 0) return false;
    const target = ctl.index + delta;
    if (target < 0 || target >= len) {
      setToast({ serial: ++toastSerial.current, end: target < 0 ? "start" : "end", shown: true });
      return false;
    }
    slideAsked.current = true;
    wheel.current.noteMove(now(), reducedMotion() ? 0 : VIEWER_SLIDE_MS);
    ctl.settle(target);
    // The render that answers the change reads the flag: at once (a native listener) or when a React handler returns; the
    // microtask clears it if the controller did not move.
    void Promise.resolve().then(() => {
      slideAsked.current = false;
    });
    return true;
  }, []);

  React.useImperativeHandle(ref, () => ({ focusStage, step }), [focusStage, step]);

  // ---- Stash's own key bindings are paused while the viewer is mounted ---------------------------------------------------
  React.useEffect(() => {
    const resume = (propsRef.current.keyPause ?? stashKeyPause).pause();
    return resume;
  }, []);

  // the stage takes focus when the viewer opens (IV-210) unless focus is already inside the viewer
  React.useEffect(() => {
    const f = viewerFocusOf(rootRef.current, layerRoot());
    if (f === "none") focusStage();
  }, [focusStage]);

  // ---- keys ---------------------------------------------------------------------------------------------------------------
  React.useEffect(() => {
    const dirOf = (): boolean => {
      const p = propsRef.current;
      if (p.rtl !== undefined) return p.rtl;
      const el = rootRef.current;
      return el !== null && getComputedStyle(el).direction === "rtl";
    };
    const handle = (e: KeyboardEvent): void => {
      const p = propsRef.current;
      if (p.disabled || e.defaultPrevented || e.isComposing) return;
      const focus = viewerFocusOf(rootRef.current, layerRoot());
      if (!viewerKeyGate(focus, e.key)) {
        if (e.type === "keyup") keys.current.reset();
        return;
      }
      const vertical = e.key === "ArrowUp" || e.key === "ArrowDown";
      const raw = keys.current.handle(sampleOf(e), { zoomed: p.zoomed === true, overlay: p.overlayOpen === true && p.pageWhileOverlay !== true });
      // an Up or Down press is ours (the page never scrolls under the viewer) even when it acts only at its release
      const ours = raw !== "none" || (vertical && !p.overlayOpen && !(e.ctrlKey || e.altKey || e.metaKey));
      if (!ours) return; // unhandled keys keep their normal job (IV-211)
      if (focus === "none") focusStage(); // focus had escaped to the page underneath
      e.preventDefault();
      if (raw === "none") return;
      wake();
      const a = mirrorForDirection(raw, dirOf());
      if (a === "previous" || a === "next" || a === "first" || a === "last") p.onMoveKey?.();
      if (a === "previous" || a === "next") {
        step(a === "next" ? 1 : -1);
        return;
      }
      if (a === "first" || a === "last") {
        // Home / End: the first or the last photo of the list (a jump to an index; a list read in pages loads the page it lands on)
        const ctl = p.controller;
        const len = ctl.images.length;
        const target = a === "first" ? 0 : len - 1;
        if (len > 0 && target !== ctl.index && !p.disabled) {
          slideAsked.current = true;
          wheel.current.noteMove(now(), reducedMotion() ? 0 : VIEWER_SLIDE_MS);
          ctl.settle(target);
          void Promise.resolve().then(() => { slideAsked.current = false; });
        }
        return;
      }
      p.onKey?.(a, e);
    };
    const onBlur = (): void => keys.current.reset();
    window.addEventListener("keydown", handle, true);
    window.addEventListener("keyup", handle, true);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", handle, true);
      window.removeEventListener("keyup", handle, true);
      window.removeEventListener("blur", onBlur);
      keys.current.reset();
    };
  }, [focusStage, step, wake]);

  // ---- the wheel: a native listener on the viewer's layer (passive: false) so preventDefault stops the page's scroll and zoom (E12) ---
  // The layer, not only the stage: with the side pane open the pane's dim lies over the photo, so a wheel over the photo lands on it
  // (owner 2026-11-19, item 1). Not ours: a panel that scrolls by itself (the pane's text, a window, the top bar's chips).
  React.useEffect(() => {
    const el = rootRef.current;
    if (el === null) return undefined;
    const host: HTMLElement = layerRoot() ?? el;
    const onWheel = (e: WheelEvent): void => {
      const p = propsRef.current;
      if (p.disabled || e.defaultPrevented) return;
      const t = e.target as Element | null;
      if (t !== null && t.closest && t.closest(".ts-sheet, .ts-window, .ts-menu, .ts-ivo__sheet, .ts-ivbar") !== null) return; // panels scroll by themselves
      const reduced = reducedMotion();
      // A video card does not zoom (IV-067): Ctrl + wheel and a pinch are eaten and ignored (E12: the browser's page zoom never moves under the
      // viewer; with the overlay up they are eaten too, so the blocked rule gives the same result); any other wheel pages one photo (the one
      // action that means something there), Shift or not; Shift's Windows deltaX-only reading counts as the wheel's own movement.
      const clip = host.querySelector(".ts-iv-pager__page[data-current]")?.querySelector(CLIP_SELECTOR) != null;
      if (clip && e.ctrlKey) { e.preventDefault(); return; }
      const sideways = clip && e.shiftKey && e.deltaY === 0;
      const sample = clip
        ? { deltaX: sideways ? 0 : e.deltaX, deltaY: sideways ? e.deltaX : e.deltaY, deltaMode: e.deltaMode, ctrlKey: false, shiftKey: false, timeStamp: e.timeStamp }
        : e;
      const d = wheel.current.decide(sample, {
        zoomed: !clip && p.zoomed === true,
        blocked: p.overlayOpen === true && p.pageWhileOverlay !== true,
        rtl: p.rtl ?? getComputedStyle(el).direction === "rtl",
        mode: clip ? "page" : p.wheelMode,
        slideMs: reduced ? 0 : VIEWER_SLIDE_MS,
      });
      if (d === "pass") return;
      e.preventDefault();
      if (d === "next" || d === "previous") {
        wake();
        p.onMoveKey?.();
        step(d === "next" ? 1 : -1);
      } else if (d === "zoom" || d === "pan") p.onWheel?.(d, e);
    };
    host.addEventListener("wheel", onWheel, { passive: false });
    return () => host.removeEventListener("wheel", onWheel);
  }, [step, wake]);

  // ---- IV-F06: a pointer click on a chrome button keeps (or returns) the stage's keys ---------------------------------------
  React.useEffect(() => {
    const inLayer = (t: Element | null): boolean => {
      const root = layerRoot();
      return t !== null && root !== null && root.contains(t);
    };
    const onDown = (e: MouseEvent): void => {
      const t = e.target as Element | null;
      // the button does not take focus from the stage (the prototype's mousedown rule)
      if (e.button === 0 && t !== null && t.closest && inLayer(t) && t.closest(VIEWER_CHROME_SELECTOR) !== null) e.preventDefault();
    };
    const onClick = (e: MouseEvent): void => {
      if (e.detail === 0) return; // a keyboard press keeps focus where it is
      const t = e.target as Element | null;
      if (t === null || !t.closest || !inLayer(t) || t.closest(VIEWER_CHROME_SELECTOR) === null) return;
      window.setTimeout(() => {
        const f = viewerFocusOf(rootRef.current, layerRoot());
        // a window the click opened keeps the focus it took
        if (f === "layer" || f === "text") return;
        focusStage();
      }, 0);
    };
    document.addEventListener("mousedown", onDown, true);
    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("mousedown", onDown, true);
      document.removeEventListener("click", onClick, true);
    };
  }, [focusStage]);

  // ---- the edge buttons' state: at an end the button says so (aria-disabled, never `disabled`: it keeps focus and its click gives the toast) ---
  const atStart = shown <= 0;
  const atEnd = shown >= count - 1;
  React.useLayoutEffect(() => {
    const el = rootRef.current;
    if (el === null) return;
    const set = (sel: string, on: boolean): void => {
      const b = el.querySelector(sel);
      if (b === null) return;
      if (on) b.setAttribute("aria-disabled", "true");
      else b.removeAttribute("aria-disabled");
    };
    set(".ts-iv-pager__prev", atStart);
    set(".ts-iv-pager__next", atEnd);
  });

  // ---- drawing ------------------------------------------------------------------------------------------------------------
  const lo = Math.max(0, shown - 1);
  const hi = Math.min(count - 1, shown + 1);
  const pages: number[] = [];
  for (let i = lo; i <= hi; i++) pages.push(i);

  const overlayHides = props.overlayOpen === true && props.pageWhileOverlay !== true;
  const edges = overlayHides || props.zoomed === true || props.hideEdges === true ? "off" : (props.chromeShown ?? awake) ? "on" : "rest";

  return (
    <div
      ref={rootRef}
      className="ts-iv-pager"
      data-component="C-IV03"
      data-dir={rtl ? "rtl" : "ltr"}
      data-edges={edges}
      data-overlay-beside={props.overlayOpen === true && props.pageWhileOverlay === true ? "true" : undefined}
      data-at-start={atStart ? "true" : undefined}
      data-at-end={atEnd ? "true" : undefined}
      tabIndex={-1}
      role="group"
      aria-label={props.ariaLabel}
      onPointerMove={wake}
      onPointerDown={wake}
      onFocus={wake}
    >
      <div ref={stripRef} className={"ts-iv-pager__strip" + (instant ? " is-instant" : "")}>
        {pages.map((i) => (
          <div
            key={i}
            className="ts-iv-pager__page"
            data-page={i}
            data-current={i === shown ? "true" : undefined}
            aria-hidden={i === shown ? undefined : true}
            style={{ ["--iv-off" as string]: i - shown } as React.CSSProperties}
          >
            {props.renderPage(i, { current: i === shown })}
          </div>
        ))}
      </div>
      <IconButton
        className="ts-iv-pager__prev"
        icon={rtl ? "chevron-right" : "chevron-left"}
        variant="onMedia"
       
        label={webText("webViewerPrevious")}
        onPress={() => { props.onMoveKey?.(); void step(-1); }}
      />
      <IconButton
        className="ts-iv-pager__next"
        icon={rtl ? "chevron-left" : "chevron-right"}
        variant="onMedia"
       
        label={webText("webViewerNext")}
        onPress={() => { props.onMoveKey?.(); void step(1); }}
      />
      {props.children}
      {toast !== null ? (
        <Toast
          key={toast.serial}
          toast={EDGE_TOAST[toast.end]}
          shown={toast.shown}
          onDismiss={() => setToast((cur) => (cur === null ? null : { ...cur, shown: false }))}
        />
      ) : null}
    </div>
  );
});
