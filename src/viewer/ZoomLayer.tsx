/**
 * IV-09 ZoomLayer.tsx: the zoom port of the viewer layer (state.ts ZoomPort) on top of zoomController.ts, and the zoom cluster
 * (IV-060, IV-061): minus, the current percent (a press returns to fit) and plus; drawn only while the photo is zoomed.
 * The hook creates the controller once the layer is mounted and disposes it (every listener, timer and animation) when the layer goes.
 */
import * as React from "react";
import { createZoomController } from "./zoomController";
import type { ZoomController } from "./zoomController";
import { buttonStep, holdStep } from "./zoomMath";
import type { Size } from "./zoomMath";
import type { ZoomPort } from "./state";
import type { ViewerKeyAction } from "./keys";

import { zoomWord } from "./zoomWords";

export interface ZoomLayerPort extends ZoomPort {
  /** Page's onFit for the page on screen. */
  onFit(fit: Size, viewport: Size): void;
  /** The photo on screen changed (the layer calls it when the index changes); `slid` is false for an instant jump (no slide to wait for). */
  moved(slid?: boolean): void;
  readonly controller: ZoomController | null;
}

export function useZoomLayer(opts: {
  readonly root: () => HTMLElement | null;
  readonly reduced: () => boolean;
  readonly enabled: () => boolean;
  /** A drag started (ends the click wait). */
  readonly onDragStart?: () => void;
}): ZoomLayerPort {
  const [zoomed, setZoomed] = React.useState(false);
  const [ctl, setCtl] = React.useState<ZoomController | null>(null);
  const optsRef = React.useRef(opts);
  optsRef.current = opts;
  const ref = React.useRef<ZoomController | null>(null);
  React.useEffect(() => {
    const c = createZoomController({
      root: () => optsRef.current.root(),
      reduced: () => optsRef.current.reduced(),
      enabled: () => optsRef.current.enabled(),
      onZoomed: setZoomed,
      onDragStart: () => optsRef.current.onDragStart?.(),
    });
    ref.current = c;
    setCtl(c);
    return () => {
      ref.current = null;
      c.dispose();
    };
  }, []);
  return {
    zoomed,
    controller: ctl,
    key: (action: ViewerKeyAction) => ref.current?.key(action),
    wheel: (kind, event) => ref.current?.wheel(kind, event),
    reset: () => ref.current?.reset(),
    moved: (slid) => ref.current?.moved(slid),
    onFit: (fit, viewport) => ref.current?.setFit(fit, viewport),
  };
}

/** The cluster. A press steps 0.15 (animated); a button held past 350 ms steps 0.05 every 50 ms (no animation) until it is let go. */
export function ZoomCluster(props: { readonly controller: ZoomController; readonly focusStage: () => void; readonly onAction?: () => void }): React.ReactElement {
  const c = props.controller;
  const [, tick] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => c.subscribe(tick), [c]);
  const hold = React.useRef<{ delay: number; every: number; fired: boolean } | null>(null);
  const stop = (): void => {
    const h = hold.current;
    if (h === null) return;
    window.clearTimeout(h.delay);
    window.clearInterval(h.every);
  };
  React.useEffect(() => () => stop(), []);
  /** A step; when it fits the photo the cluster goes away, so focus goes to the stage first (the percent button does the same). */
  const stepTo = (delta: number, hold: boolean): void => {
    c.step(delta, hold);
    if (!c.zoomed) { stop(); props.focusStage(); } // once: a hold's interval ends with the cluster
  };
  const begin = (sign: 1 | -1) => (e: React.PointerEvent): void => {
    if (e.button !== 0 || !e.isPrimary) return;
    props.onAction?.(); // any press on the cluster ends a single click's wait
    stop();
    const h = { delay: 0, every: 0, fired: false };
    hold.current = h;
    h.delay = window.setTimeout(() => {
      h.fired = true;
      h.every = window.setInterval(() => stepTo(sign * holdStep, true), 50);
    }, 350);
  };
  const press = (sign: 1 | -1) => (): void => {
    const fired = hold.current?.fired === true;
    props.onAction?.();
    stop();
    hold.current = null;
    if (!fired) stepTo(sign * buttonStep, false);
  };
  const percent = Math.round(c.scale * 100);
  return (
    <div className="ts-iv__zoom" role="group" aria-label={zoomWord("group")} data-component="C-IV05">
      <button type="button" className="ts-iv__zoom-btn" aria-label={zoomWord("out")} onPointerDown={begin(-1)} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop} onClick={press(-1)}>{"\u2212"}</button>
      <button type="button" className="ts-iv__zoom-btn ts-iv__zoom-pct" aria-label={zoomWord("reset", { percent })} onPointerDown={(e) => { if (e.button === 0 && e.isPrimary) props.onAction?.(); }} onClick={() => { props.onAction?.(); props.focusStage(); c.reset(); }}>{percent + " %"}</button>
      <button type="button" className="ts-iv__zoom-btn" aria-label={zoomWord("in")} onPointerDown={begin(1)} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop} onClick={press(1)}>+</button>
    </div>
  );
}
