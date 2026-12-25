/**
 * IV-09 zoomController.ts: the viewer's zoom layer (C-IV04, C-IV05): the transform of the photo on screen and every gesture that changes it.
 * Rules IV-058..IV-076, IV-F11, IV-F12. The math is zoomMath.ts (ported from the app); this file is the glue to the DOM.
 *
 *   - ONE transform: translate + scale on the active page's `.ts-iv8__zoom` element, written straight to its style (no React render per wheel
 *     event or pointer move, no layout: a transform only). A move that animates (keys, the buttons, a double click, reset) is one Web
 *     Animation of that transform, 240 ms on the emphasized curve (instant under reduced motion); wheel, drag and hold steps write at once.
 *   - the wheel: "zoom" at the pointer (wheelZoomAt; Shift + wheel's Windows deltaX reading comes through viewerWheelDelta), "pan" by the
 *     wheel's own movement. Keys: + and - step 0.15 around the centre, holding Up or Down steps 0.05 (no animation), arrows pan 30 px, back resets.
 *   - drag pans a zoomed photo (mouse or pen) after 6 px, with the pointer captured; a drag never ends in a click. A double click zooms to
 *     2.5x around the point, or back to fit when zoomed. A fitted photo ignores a drag.
 *   - a window resize or a change of the fitted size keeps the zoom (remapTransform); a page change starts fitted (the page that slid away
 *     keeps its picture until the slide is over). Zoom is 1x (fit) to 5x; above 1.02x counts as zoomed.
 * Everything it listens to is released by dispose() (the layer's unmount).
 */
import { VIEWER_CHROME_SELECTOR, VIEWER_SLIDE_MS } from "./keys";
import type { ViewerKeyAction } from "./keys";
import { viewerWheelDelta } from "./wheel";
import { CLIP_SELECTOR } from "./clipClasses";
import {
  buttonStep, doubleTap, holdStep, isZoomed, keyPanDelta, makeIdentity, panBy, remapTransform, clampTransform, wheelLinePixels, zoomBy, wheelZoomAt,
} from "./zoomMath";
import type { Point, Size, Transform } from "./zoomMath";

/** The zoom move's length: the app's durState (240 ms) on the emphasized curve. */
export const ZOOM_MOVE_MS = 240;
export const ZOOM_EASING = "cubic-bezier(0.2, 0, 0, 1)";
/** A pointer must travel this far before a drag starts (and before a click stops being a click). */
export const ZOOM_DRAG_PX = 6;

const PAGE_SELECTOR = ".ts-iv-pager__page[data-current] .ts-iv8";
const ZOOM_SELECTOR = ".ts-iv8__zoom";
// A video card's page (Clip.tsx, class names in clipClasses.ts): only photos zoom (IV-067). The pager sends a clip's wheel to paging
// (Ctrl + wheel and a pinch are eaten and ignored there, E12), so nothing here ever sees a zoom or pan decision for a clip.
/** A drag or a double click that starts on one of these is theirs, not the photo's. */
const NOT_THE_PHOTO = VIEWER_CHROME_SELECTOR + ", .ts-sheet, .ts-window, .ts-dialog, .ts-menu, .ts-ivo__sheet, .ts-ivbar, .ts-iv__zoom, button, a, input, textarea, select, [role='button']";

export interface ZoomControllerDeps {
  /** The viewer layer's element (the listeners sit on it). */
  readonly root: () => HTMLElement | null;
  readonly reduced: () => boolean;
  /** False while the details overlay is open or the grid is up: a drag and a double click do nothing then. */
  readonly enabled: () => boolean;
  /** The photo became zoomed (above 1.02x) or fitted again. */
  readonly onZoomed: (zoomed: boolean) => void;
  /** A drag really started (the first move past ZOOM_DRAG_PX): the layer ends the single click's 300 ms wait, so the overlay never opens mid-drag. */
  readonly onDragStart?: () => void;
}

export interface ZoomController {
  readonly zoomed: boolean;
  readonly scale: number;
  key(action: ViewerKeyAction): void;
  wheel(kind: "zoom" | "pan", e: WheelEvent): void;
  /** Back to fit (animated). */
  reset(): void;
  /** The photo on screen changed: start fitted (the pages that are not on screen keep their picture until the slide is over). */
  moved(slid?: boolean): void;
  /** The active page's fitted size and the window size (Page's onFit). */
  setFit(fit: Size, viewport: Size): void;
  /** The cluster's buttons: one step (animated), or one hold step (not animated). */
  step(delta: number, hold: boolean): void;
  /** The scale changed (for the cluster's percent); returns unsubscribe. */
  subscribe(l: () => void): () => void;
  dispose(): void;
}

function css(t: Transform): string {
  return "translate(" + t.offset.x + "px, " + t.offset.y + "px) scale(" + t.scale + ")";
}

export function createZoomController(deps: ZoomControllerDeps): ZoomController {
  let t: Transform = makeIdentity();
  let fit: Size | null = null;
  let viewport: Size | null = null;
  let zoomedNow = false;
  let anim: Animation | null = null;
  /** The page element the transform t was drawn on (a fit that belongs to another page is never remapped onto it). */
  let owner: HTMLElement | null = null;
  let clearTimer = 0;
  let notifyFrame = 0;
  let doubleTimer = 0;
  /** When the slide of the last page move is over (performance.now): a double click before it waits (IV-076). */
  let slideEndsAt = 0;
  let movedOnce = false;
  let shownPercent = 100;
  let dead = false;
  const listeners = new Set<() => void>();

  const pageEl = (): HTMLElement | null => deps.root()?.querySelector<HTMLElement>(PAGE_SELECTOR) ?? null;
  const zoomEl = (): HTMLElement | null => {
    const p = pageEl();
    return p === null || p.querySelector(CLIP_SELECTOR) !== null ? null : p.querySelector<HTMLElement>(ZOOM_SELECTOR);
  };
  /** The size the math works in: the reported one, else the page's own box. */
  const sizes = (): { readonly vp: Size; readonly fit: Size } | null => {
    let vp = viewport;
    if (vp === null) {
      const p = pageEl();
      if (p === null) return null;
      const r = p.getBoundingClientRect();
      vp = { width: r.width, height: r.height };
    }
    if (!(vp.width > 0) || !(vp.height > 0)) return null;
    return { vp, fit: fit ?? vp };
  };
  const pointerIn = (clientX: number, clientY: number): Point => {
    const p = pageEl();
    if (p === null) return { x: (viewport?.width ?? 0) / 2, y: (viewport?.height ?? 0) / 2 };
    const r = p.getBoundingClientRect();
    return { x: clientX - r.left, y: clientY - r.top };
  };
  const stopAnim = (): void => {
    if (anim === null) return;
    try { anim.cancel(); } catch { /* already finished */ }
    anim = null;
  };
  /** Tells the layer and the cluster, only when the zoomed state or the shown percent changed (the percent is told once per frame). */
  const tell = (): void => {
    const z = isZoomed(t);
    if (z !== zoomedNow) {
      const root = deps.root();
      if (root !== null) { if (z) root.setAttribute("data-zoomed", ""); else root.removeAttribute("data-zoomed"); }
      zoomedNow = z;
      try { deps.onZoomed(z); } catch { /* the layer's own */ }
    }
    const pct = Math.round(t.scale * 100);
    if (pct === shownPercent) return;
    shownPercent = pct;
    if (notifyFrame !== 0 || listeners.size === 0) return;
    const run = (): void => { notifyFrame = 0; for (const l of [...listeners]) { try { l(); } catch { /* a listener's error is its own */ } } };
    if (typeof requestAnimationFrame === "function") notifyFrame = requestAnimationFrame(run);
    else run();
  };
  /** Makes `next` the transform: written at once, or played as one 240 ms move from where the photo is drawn now. */
  const commit = (next: Transform, animate: boolean): void => {
    const el = zoomEl();
    const from = t;
    t = next;
    owner = el;
    if (el !== null) {
      let startFrom = css(from);
      if (anim !== null) { try { startFrom = getComputedStyle(el).transform || startFrom; } catch { /* the last target */ } }
      stopAnim();
      el.style.transform = css(next);
      if (animate && !deps.reduced() && typeof el.animate === "function" && startFrom !== css(next)) {
        try {
          const a = el.animate([{ transform: startFrom }, { transform: css(next) }], { duration: ZOOM_MOVE_MS, easing: ZOOM_EASING });
          anim = a;
          try { void a.finished.catch(() => { /* a cancelled move */ }); } catch { /* no finished promise */ }
          const done = (): void => { if (anim === a) anim = null; };
          a.addEventListener("finish", done);
          a.addEventListener("cancel", done);
        } catch { /* no animation: the transform is already set */ }
      }
    }
    tell();
  };
  const withSizes = (f: (vp: Size, fit: Size) => Transform, animate: boolean): void => {
    const s = sizes();
    if (s === null || dead || zoomEl() === null) return; // no photo drawn on the page on screen (it is still loading its list page): nothing to zoom
    commit(f(s.vp, s.fit), animate);
  };
  const clearOthers = (): void => {
    const root = deps.root();
    if (root === null) return;
    const mine = zoomEl();
    for (const el of Array.from(root.querySelectorAll<HTMLElement>(ZOOM_SELECTOR))) if (el !== mine && el.style.transform !== "") el.style.transform = "";
  };

  // ---- drag to pan, double click ----
  let drag: { readonly id: number; readonly x: number; readonly y: number; lastX: number; lastY: number; on: boolean; pan: boolean } | null = null;
  let swallowClick = false;
  const offTargets = (target: EventTarget | null): boolean => {
    const el = target as Element | null;
    return el === null || typeof el.closest !== "function" || el.closest(NOT_THE_PHOTO) !== null;
  };
  const onDown = (e: PointerEvent): void => {
    // every primary press on the photo is recorded, fitted or zoomed: a press that travels past ZOOM_DRAG_PX is never a click (IV-073)
    if (dead || e.button !== 0 || !e.isPrimary || !deps.enabled() || offTargets(e.target)) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, lastX: e.clientX, lastY: e.clientY, on: false, pan: false };
  };
  const onMove = (e: PointerEvent): void => {
    const d = drag;
    if (d === null || e.pointerId !== d.id) return;
    if (!d.on) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) <= ZOOM_DRAG_PX) return;
      d.on = true;
      d.pan = zoomedNow;
      try { deps.onDragStart?.(); } catch { /* the layer's own */ }
      if (d.pan) {
        stopAnim();
        deps.root()?.setAttribute("data-panning", "");
        try { deps.root()?.setPointerCapture(e.pointerId); } catch { /* the pointer is gone */ }
      }
    }
    if (!d.pan) return; // a fitted photo does not pan: the drag only ends its click
    const dx = e.clientX - d.lastX;
    const dy = e.clientY - d.lastY;
    d.lastX = e.clientX;
    d.lastY = e.clientY;
    withSizes((vp, ft) => panBy(t, { x: dx, y: dy }, vp, ft), false);
  };
  const onUp = (e: PointerEvent): void => {
    const d = drag;
    if (d === null || e.pointerId !== d.id) return;
    drag = null;
    const root = deps.root();
    root?.removeAttribute("data-panning");
    if (d.on) {
      if (d.pan) { try { root?.releasePointerCapture(e.pointerId); } catch { /* released already */ } }
      swallowClick = true; // a drag never ends in a click (the click that follows is eaten; a stray flag ends with the next task)
      window.setTimeout(() => { swallowClick = false; }, 0);
    }
  };
  const onClickCapture = (e: MouseEvent): void => {
    if (!swallowClick) return;
    swallowClick = false;
    e.stopPropagation();
    e.preventDefault();
  };
  const nowMs = (): number => (typeof performance !== "undefined" ? performance.now() : Date.now());
  const onDouble = (e: MouseEvent): void => {
    if (dead || !deps.enabled() || offTargets(e.target)) return;
    const x = e.clientX;
    const y = e.clientY;
    const scaleAtClick = t.scale;
    const run = (): void => {
      doubleTimer = 0;
      if (dead || !deps.enabled()) return;
      if (t.scale !== scaleAtClick) return; // zoomed by another route during the wait: the held double click is dropped, not toggled back
      const at = pointerIn(x, y);
      withSizes((vp, ft) => doubleTap(t, at, vp, ft), true);
    };
    // IV-076: a double click while a page move is settling waits for the slide to end (the pager lands first), then zooms the page that arrived
    window.clearTimeout(doubleTimer);
    const left = slideEndsAt - nowMs();
    if (left > 0) doubleTimer = window.setTimeout(run, left + 20);
    else run();
  };
  const rootEl = deps.root();
  if (rootEl !== null) {
    rootEl.addEventListener("pointerdown", onDown, true);
    rootEl.addEventListener("pointermove", onMove);
    rootEl.addEventListener("pointerup", onUp);
    rootEl.addEventListener("pointercancel", onUp);
    rootEl.addEventListener("click", onClickCapture, true);
    rootEl.addEventListener("dblclick", onDouble);
  }

  const api: ZoomController = {
    get zoomed() { return zoomedNow; },
    get scale() { return t.scale; },
    key(action) {
      switch (action) {
        case "zoomIn": withSizes((vp, ft) => zoomBy(t, buttonStep, vp, ft), true); break;
        case "zoomOut": withSizes((vp, ft) => zoomBy(t, -buttonStep, vp, ft), true); break;
        case "holdZoomIn": withSizes((vp, ft) => zoomBy(t, holdStep, vp, ft), false); break;
        case "holdZoomOut": withSizes((vp, ft) => zoomBy(t, -holdStep, vp, ft), false); break;
        case "panLeft": withSizes((vp, ft) => panBy(t, keyPanDelta("ArrowLeft"), vp, ft), true); break;
        case "panRight": withSizes((vp, ft) => panBy(t, keyPanDelta("ArrowRight"), vp, ft), true); break;
        case "panUp": withSizes((vp, ft) => panBy(t, keyPanDelta("ArrowUp"), vp, ft), true); break;
        case "panDown": withSizes((vp, ft) => panBy(t, keyPanDelta("ArrowDown"), vp, ft), true); break;
        case "resetZoom": api.reset(); break;
        default: break;
      }
    },
    wheel(kind, e) {
      if (dead || !deps.enabled()) return; // IV-09: the layer ignores gestures while the details overlay is open
      if (kind === "zoom") {
        const at = pointerIn(e.clientX, e.clientY);
        withSizes((vp, ft) => wheelZoomAt(t, viewerWheelDelta(e), e.deltaMode, at, vp, ft), false);
        return;
      }
      const s = sizes();
      const unit = e.deltaMode === 1 ? wheelLinePixels : e.deltaMode === 2 ? (s?.vp.height ?? 100) : 1;
      withSizes((vp, ft) => panBy(t, { x: -e.deltaX * unit, y: -e.deltaY * unit }, vp, ft), false);
    },
    reset() {
      if (!isZoomed(t) && t.scale === 1 && t.offset.x === 0 && t.offset.y === 0) return;
      commit(makeIdentity(), true);
    },
    moved(slid = true) {
      stopAnim();
      t = makeIdentity();
      owner = null;
      window.clearTimeout(doubleTimer); // a double click waiting for the slide belongs to the page that was left
      doubleTimer = 0;
      // the layer's first call is the first photo shown, not a move: it opens no window
      if (movedOnce) slideEndsAt = slid ? nowMs() + (deps.reduced() ? 0 : VIEWER_SLIDE_MS) : 0; // a jump also ends the window a slide opened
      movedOnce = true;
      // the page now on screen starts fitted at once (an earlier setFit or a quick there-and-back may have left a transform on it)
      const el = zoomEl();
      if (el !== null && el.style.transform !== "") el.style.transform = "";
      window.clearTimeout(clearTimer);
      // the page that slid away keeps its picture until the slide is over (then it is fitted again for when it comes back)
      clearTimer = window.setTimeout(clearOthers, deps.reduced() ? 0 : VIEWER_SLIDE_MS + 60);
      tell();
    },
    setFit(nextFit, nextViewport) {
      if (dead) return;
      const prevFit = fit;
      fit = nextFit;
      viewport = nextViewport;
      const el = zoomEl();
      if (prevFit !== null && isZoomed(t) && el !== null && el === owner) { // only the page the zoom was made on keeps it through a resize
        t = clampTransform(remapTransform(t, prevFit, nextFit, nextViewport), nextViewport, nextFit);
        stopAnim();
        el.style.transform = css(t);
        tell();
      }
    },
    step(delta, hold) {
      withSizes((vp, ft) => zoomBy(t, delta, vp, ft), !hold);
    },
    subscribe(l) {
      listeners.add(l);
      return () => { listeners.delete(l); };
    },
    dispose() {
      dead = true;
      stopAnim();
      window.clearTimeout(clearTimer);
      window.clearTimeout(doubleTimer);
      if (notifyFrame !== 0 && typeof cancelAnimationFrame === "function") cancelAnimationFrame(notifyFrame);
      notifyFrame = 0;
      listeners.clear();
      if (rootEl !== null) {
        rootEl.removeEventListener("pointerdown", onDown, true);
        rootEl.removeEventListener("pointermove", onMove);
        rootEl.removeEventListener("pointerup", onUp);
        rootEl.removeEventListener("pointercancel", onUp);
        rootEl.removeEventListener("click", onClickCapture, true);
        rootEl.removeEventListener("dblclick", onDouble);
        rootEl.removeAttribute("data-zoomed");
        rootEl.removeAttribute("data-panning");
      }
      drag = null;
    },
  };
  return api;
}
