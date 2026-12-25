/**
 * IV-19b state.ts: the viewer layer's own state machine (PLAN-GALLERY IV-026, IV-081, IV-082, IV-210, C-IV01), pure: no React, no
 * timers, no DOM. The layer (Layer.tsx) keeps one `ViewerUi` with `viewerUiReducer` and asks `backStep` what Escape does.
 *
 * THE BACK ORDER (IV-026), one level per press of Escape:
 *   (1) the details overlay (shown or still leaving) hides;
 *   (2) a zoomed photo returns to fit;
 *   (3) a single photo opened from the grid returns to the grid (grid mode is not built yet: `fromGrid` is never true);
 *   (4) the viewer closes.
 * The browser's Back is not this order: it closes the topmost RT-01 entry only (the overlay's own entry, else the viewer's);
 * zoom has no entry (IV-026). The windows the overlay opens (More, the About text) are above all of these and take their own Escape.
 *
 * The overlay's three states: "hidden" (not mounted), "shown", "exiting" (mounted, playing its close motion; the overlay calls
 * onExited and the layer answers `overlayExited`). A show during "exiting" shows again at once (the motion turns round).
 *
 * ZOOM is IV-09's: `ZoomPort` is the ONE place the layer hands the zoom actions to (the pager's pan / zoom keys and the wheel's "zoom"
 * and "pan"). `noZoom` does nothing and is never zoomed; IV-09's real port is ZoomLayer.tsx `useZoomLayer` (the layer no longer uses `noZoom`; it stays for fakes).
 */

import type { ViewerKeyAction } from "./keys";

export type OverlayState = "hidden" | "shown" | "exiting";
export type ViewerMode = "single" | "grid";

export interface ViewerUi {
  readonly overlay: OverlayState;
  /** The photo is zoomed in (the zoom port says so). */
  readonly zoomed: boolean;
  readonly mode: ViewerMode;
  /** The single view was reached from the grid (Escape returns to it). */
  readonly fromGrid: boolean;
}

export type ViewerUiAction =
  | { readonly type: "showOverlay" }
  | { readonly type: "hideOverlay" }
  | { readonly type: "overlayExited" }
  | { readonly type: "zoomed"; readonly zoomed: boolean }
  | { readonly type: "mode"; readonly mode: ViewerMode; readonly fromGrid?: boolean };

export function initialViewerUi(): ViewerUi {
  return { overlay: "hidden", zoomed: false, mode: "single", fromGrid: false };
}

export function viewerUiReducer(s: ViewerUi, a: ViewerUiAction): ViewerUi {
  switch (a.type) {
    case "showOverlay":
      return s.overlay === "shown" ? s : { ...s, overlay: "shown" };
    case "hideOverlay":
      return s.overlay === "shown" ? { ...s, overlay: "exiting" } : s;
    case "overlayExited":
      return s.overlay === "exiting" ? { ...s, overlay: "hidden" } : s;
    case "zoomed":
      return s.zoomed === a.zoomed ? s : { ...s, zoomed: a.zoomed };
    case "mode":
      return s.mode === a.mode && s.fromGrid === (a.fromGrid ?? s.fromGrid) ? s : { ...s, mode: a.mode, fromGrid: a.fromGrid ?? s.fromGrid };
  }
}

/** True while the overlay is mounted (shown, or playing its close motion). */
export function overlayMounted(s: ViewerUi): boolean {
  return s.overlay !== "hidden";
}

/** What Escape does now (IV-026). */
export type BackStep = "hideOverlay" | "resetZoom" | "toGrid" | "close";

export function backStep(s: ViewerUi): BackStep {
  if (s.overlay !== "hidden") return "hideOverlay";
  if (s.zoomed) return "resetZoom";
  if (s.mode === "single" && s.fromGrid) return "toGrid";
  return "close";
}

// ---- the zoom port (IV-09 plugs in here) ----------------------------------------------------------------------------------

/** The zoom layer as the viewer layer sees it. */
export interface ZoomPort {
  /** The photo is zoomed now. */
  readonly zoomed: boolean;
  /** A pan, zoom, hold-zoom or reset key (the pager's `onKey` actions other than paging, overlay and close). */
  key(action: ViewerKeyAction, event: KeyboardEvent): void;
  /** A wheel decision "zoom" or "pan" (the event's default is already prevented). */
  wheel(kind: "zoom" | "pan", event: WheelEvent): void;
  /** Back to fit (the back order's step 2). */
  reset(): void;
}

/** A port that does nothing and is never zoomed (a fake for tests; the layer's real port is ZoomLayer.tsx `useZoomLayer`). */
export const noZoom: ZoomPort = {
  zoomed: false,
  key() {
    /* IV-09 */
  },
  wheel() {
    /* IV-09 */
  },
  reset() {
    /* IV-09 */
  },
};

// ---- the flights (IV-013, IV-014, IV-015, C-IV01) -------------------------------------------------------------------------

/** The card pop (open and close) in ms: IV-013 / IV-015. */
export const VIEWER_CARD_FLIGHT_MS = 100;
/** The plain open in ms (IV-014): open.ts VIEWER_OPEN_PLAIN_MS; the plain close is VIEWER_CLOSE_PLAIN_MS. Repeated here so this file has no import. */
export const VIEWER_PLAIN_OPEN_MS = 400;
export const VIEWER_PLAIN_CLOSE_MS = 240;
/** Reduced motion: no motion at all (1 ms). */
export const VIEWER_REDUCED_MS = 1;

export type FlightKind = "card" | "plain";

/** The open flight's length. */
export function openMs(flight: FlightKind, reduced: boolean): number {
  if (reduced) return VIEWER_REDUCED_MS;
  return flight === "card" ? VIEWER_CARD_FLIGHT_MS : VIEWER_PLAIN_OPEN_MS;
}

/** The close flight's length. */
export function closeMs(flight: FlightKind, reduced: boolean): number {
  if (reduced) return VIEWER_REDUCED_MS;
  return flight === "card" ? VIEWER_CARD_FLIGHT_MS : VIEWER_PLAIN_CLOSE_MS;
}

/** The rectangle a card flight starts from, as a transform of the full-window layer: scale about the layer's centre, then a shift of that centre. */
export interface FlightFrom {
  readonly scale: number;
  readonly dx: number;
  readonly dy: number;
}

export function flightFrom(origin: { readonly left: number; readonly top: number; readonly width: number; readonly height: number },
  win: { readonly width: number; readonly height: number }): FlightFrom {
  const w = Math.max(win.width, 1);
  const h = Math.max(win.height, 1);
  // the layer shrinks so its window rectangle lands on the card's: the card's size / the window's, the larger of the two sides so the card is covered
  const scale = Math.min(Math.max(origin.width / w, origin.height / h, 0.05), 1);
  return {
    scale,
    dx: origin.left + origin.width / 2 - w / 2,
    dy: origin.top + origin.height / 2 - h / 2,
  };
}

/** A card close shrinks into the card only while the photo shown is the one that was opened; any other photo fades (IV-015). */
export function closeShrinks(flight: FlightKind, openedId: string | null, shownId: string | null): boolean {
  return flight === "card" && openedId !== null && openedId === shownId;
}
