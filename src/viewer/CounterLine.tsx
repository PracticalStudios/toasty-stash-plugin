// IV-13 CounterLine.tsx (C-IV14, the gallery LINE): the filmstrip of segments above the counter pill (viewer_counter_line.dart,
// viewer_counter_parts.dart), adapted to the mouse. Motion and gestures are lineModel.ts; sizes and the window are lineMath.ts.
//   - at most 2 x reach + 3 segments exist in the DOM, whatever the gallery's size (no per-photo element);
//   - hover or press on the band grows the segments taller (6 to 10 px, never wider); a click selects the image under the pointer on
//     release; a drag scrubs (the strip follows the pointer 1 to 1, the photo layer shows the image chosen: onScrub); a flick coasts;
//     the wheel is the pager's own (the layer listens for it, so a wheel over the line pages one photo);
//   - the line is NOT a tab stop and has no tooltip: the arrow keys of the stage keep paging (the pill is the live region);
//   - the band is `LINE_TOUCH_HEIGHT` tall from the pill's top and the full width of the counter's area, with a dead strip above it.
import * as React from "react";
import { LINE_DEAD_ZONE, LINE_SIDE_MARGIN, LINE_TOUCH_HEIGHT, SEG_WIDTH, boxWidth, heightAt, layoutSegments, metricsForScreen } from "./lineMath";
import { LineModel } from "./lineModel";
import type { LineMetrics } from "./lineMath";

export interface CounterLineProps {
  /** 0-based position of the viewer's photo. */
  readonly index: number;
  readonly total: number;
  /** The controls are shown and a seek is possible: the line responds to the pointer. */
  readonly interactive: boolean;
  /** Jump the viewer to image `i` (0-based). */
  readonly onSeek?: (index: number) => void;
  /** The image a gesture on the line is choosing (0-based), each time it changes; null once the gesture has ended. */
  readonly onScrub?: (index: number | null) => void;
  /** The image the line has chosen while a drag is in flight (the pill's number), else null. */
  readonly onChosen?: (index: number | null) => void;
}

function nowMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function reducedMotion(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function windowMetrics(): LineMetrics {
  return typeof window === "undefined" ? metricsForScreen(0, 0) : metricsForScreen(window.innerWidth, window.innerHeight);
}

export function CounterLine(props: CounterLineProps): React.ReactElement {
  const { index, total, interactive } = props;
  const [, force] = React.useReducer((n: number) => n + 1, 0);
  const bandRef = React.useRef<HTMLDivElement | null>(null);
  const propsRef = React.useRef(props);
  propsRef.current = props;
  const [areaWidth, setAreaWidth] = React.useState(0);
  const [metrics, setMetrics] = React.useState<LineMetrics>(windowMetrics);
  const [rtl, setRtl] = React.useState(false);
  const raf = React.useRef<number | null>(null);

  const modelRef = React.useRef<LineModel | null>(null);
  if (modelRef.current === null) {
    modelRef.current = new LineModel({
      total,
      index,
      metrics,
      rtl: false,
      reduced: reducedMotion(),
      interactive: interactive && props.onSeek !== undefined,
      events: {
        onSeek: (i) => propsRef.current.onSeek?.(i),
        onScrub: (i) => propsRef.current.onScrub?.(i),
      },
    });
  }
  const model = modelRef.current;
  model.total = total;
  model.metrics = metrics;
  model.rtl = rtl;
  model.interactive = interactive && props.onSeek !== undefined;

  const frame = React.useCallback((): void => {
    raf.current = null;
    const m = modelRef.current as LineModel;
    m.step(nowMs());
    if (m.needsReconcile) m.reconcile(nowMs());
    force();
    if (m.animating || m.needsReconcile) raf.current = window.requestAnimationFrame(frame);
  }, []);
  const wake = React.useCallback((): void => {
    force();
    if (raf.current === null && typeof window !== "undefined") raf.current = window.requestAnimationFrame(frame);
  }, [frame]);

  // the area the counter lives in (beside the side pane when it is open), the window's size (segment sizes), the direction
  React.useLayoutEffect(() => {
    const el = bandRef.current;
    if (el === null) return undefined;
    const measure = (): void => {
      setAreaWidth(el.getBoundingClientRect().width);
      setRtl(getComputedStyle(el).direction === "rtl");
    };
    measure();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    const onResize = (): void => setMetrics(windowMetrics());
    window.addEventListener("resize", onResize);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", onResize);
    };
  }, []);

  // the reduced-motion setting is followed live (the app follows MediaQuery): a change while the viewer is open takes effect at once
  React.useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return undefined;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = (): void => { model.reduced = mq.matches; wake(); };
    onChange();
    if (mq.addEventListener) mq.addEventListener("change", onChange); else mq.addListener(onChange);
    return () => { if (mq.removeEventListener) mq.removeEventListener("change", onChange); else mq.removeListener(onChange); };
  }, [model, wake]);
  // the viewer's photo changed (a key, the wheel, the slideshow, our own seek): the strip slides there
  React.useEffect(() => {
    model.setIndex(index, nowMs());
    wake();
  }, [index, model, wake]);
  // the controls hid (zoomed, slideshow): a gesture in flight ends where the viewer is
  React.useEffect(() => {
    if (!interactive) {
      model.cancel(nowMs());
      model.hover(false, nowMs());
      wake();
    }
  }, [interactive, model, wake]);
  React.useEffect(() => () => {
    if (raf.current !== null) window.cancelAnimationFrame(raf.current);
    model.cancel(nowMs());
  }, [model]);

  const dragging = model.isDragging;
  const chosen = dragging ? model.selected : null;
  React.useEffect(() => {
    propsRef.current.onChosen?.(chosen);
  }, [chosen]);

  const axisDx = (e: React.PointerEvent): number => {
    const r = (bandRef.current as HTMLDivElement).getBoundingClientRect();
    return e.clientX - (r.left + r.width / 2);
  };
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0 || !model.interactive || (model.isHeld && !model.isFlinging)) return;
    e.preventDefault(); // keeps the stage's focus: the arrow keys still page after a click on the line
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* a synthetic pointer: no capture */ }
    model.down(axisDx(e), e.clientX, nowMs());
    wake();
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (!model.isHeld) return;
    model.move(e.clientX, nowMs());
    wake();
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (!model.isHeld) return;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* none held */ }
    model.up(nowMs());
    wake();
  };
  const onPointerCancel = (): void => {
    model.cancel(nowMs());
    wake();
  };

  const maxWidth = Math.max(0, areaWidth - 2 * LINE_SIDE_MARGIN);
  const t = model.grown;
  const h = heightAt(t);
  const w = boxWidth(metrics, total, maxWidth);
  const area = Math.max(w, maxWidth);
  const shift = (area - w) / 2;
  const specs = areaWidth > 0 ? layoutSegments(metrics, total, model.drawCenter, { maxWidth, rtl, edgeHalf: area / 2 }) : [];
  const sel = model.selected;
  const sw = metrics.width;
  return (
    <>
      <div className="ts-ivc__line" aria-hidden="true">
        <div className="ts-ivc__strip" style={{ width: area, height: h }}>
          {specs.map((s) => {
            const segW = sw * s.scale;
            const segH = h * s.scale;
            return (
              <i
                key={s.index}
                className={"ts-ivc__seg" + (s.index <= sel ? " is-on" : "")}
                data-i={s.index}
                style={{ left: shift + s.center - segW / 2, top: (h - segH) / 2, width: segW, height: segH, borderRadius: segH / 2, opacity: s.opacity }}
              />
            );
          })}
        </div>
      </div>
      <div
        ref={bandRef}
        className={"ts-ivc__band" + (model.isHeld ? " is-held" : "")}
        data-component="C-IV14-line"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onPointerEnter={(e) => { if (e.pointerType !== "touch") { model.hover(true, nowMs()); wake(); } }}
        onPointerLeave={(e) => { if (e.pointerType !== "touch") { model.hover(false, nowMs()); wake(); } }}
        onMouseDown={(e) => e.preventDefault()}
        style={{ ["--ivc-seg-w" as string]: SEG_WIDTH + "px" }}
      />
      {interactive ? <div className="ts-ivc__dead" style={{ bottom: `calc(var(--ivc-pill-h) + ${LINE_TOUCH_HEIGHT}px)`, height: LINE_DEAD_ZONE }} aria-hidden="true" /> : null}
    </>
  );
}
