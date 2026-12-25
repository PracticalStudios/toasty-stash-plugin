// RL-09 ScrubBar.tsx: the Reels scrub bar (C-R18), in the Reels screen the FOOT LINE (design 3 decision 3g: one line on the wall along the
// stage's bottom, the times at its two ends); the 48 px strip in the gallery's phone specimen, with the track, marker
// ticks, thumb, time pair and the bubble (sprite preview, marker name, time). Props: ScrubBarProps (src/ui/props.ts) plus
// the local extras below. Drag (pointer capture), click, arrow keys / Home / End as a slider. It starts no timer; the
// only scheduled work is one animation frame per pointer-move burst, cancelled on unmount. Styles: src/ui/reels/rl-09.css.
// Pure rules: scrubMath.ts, sprites.ts, progress.ts.
import * as React from "react";
import type { ScrubBarProps } from "../ui/props";
import { classes } from "../ui/Pressable";
import { resolveText, text } from "../ui/text";
import { formatReelsTime, reelsProgressFractionOf } from "./progress";
import { hoverTimeMs, markerNameAt, previewWidthFor, scrubAriaValues, scrubFractionAt, scrubKeyAction, tickPercents } from "./scrubMath";
import { loadSpriteCues, previewPictureStyle, spriteCueAtMs, sortedCues, type SpriteCue } from "./sprites";

/** Where the bar reads the live position, so a position report re-renders the bar only (never the reel page). */
export interface ScrubPositionSource {
  read(): { readonly positionMs: number; readonly durationMs: number };
  subscribe(listener: () => void): () => void;
}

/** What ScrubBarProps cannot say (listed in the hand-back). */
export interface ScrubBarExtras {
  /** Marker names, parallel to `view.markerFractions`, for the bubble ("Inside the slot"). */
  readonly markerLabels?: ReadonlyArray<string>;
  /** Live position; while not dragging it replaces the view's position, fraction and texts. */
  readonly positionSource?: ScrubPositionSource;
  /** Playing and not dragged: the fill glides between position reports (the app's ProgressGlide: see useProgressGlide). */
  readonly gliding?: boolean;
  /** The foot line's times fade with the column and the title (autoHide.ts); the line and its played part never fade (design 3 decision 4a). */
  readonly idle?: boolean;
  /** Gallery and tests only: cues instead of reading the VTT; the hover place held in place; a pinned state. */
  readonly cues?: ReadonlyArray<SpriteCue>;
  readonly hoverFraction?: number;
  readonly pin?: "hover" | "focus";
}

/** The app's ProgressGlide (lib/ui/media/progress_glide.dart): between two position reports the bar draws the position
 *  extrapolated from the last report at the rate the reports themselves advance (2x playback glides at 2x), frame by
 *  frame, only while `on` (playing, not dragged, not reduced motion). It never draws the position going backwards for a
 *  report that lags the glide a little (a report behind the glide by less than HOLD_MS is held until the glide catches
 *  up); a pause, a seek or a far report snaps to the report. Without a report for HORIZON_MS it stops (a stalled stream).
 *  Reduced motion: the report as it is. It writes --ts-reel-pos on the rail (the fill and the thumb read it; they move by transform, so a frame costs no layout), so a frame re-renders nothing; the one
 *  animation frame in flight is cancelled on unmount. */
const GLIDE_HORIZON_MS = 1000; // ProgressGlide.horizon
const GLIDE_HOLD_MS = 750; // ProgressGlide.hold
function useProgressGlide(root: React.RefObject<HTMLDivElement>, positionMs: number, durationMs: number, wantGlide: boolean): void {
  const st = React.useRef({ raf: 0, reported: 0, reportAt: 0, prevAt: -1, prevPos: -1, rate: 1, floor: 0, shown: 0, durationMs: 0, active: false });
  const write = (ms: number): void => {
    const el = root.current, d = st.current.durationMs;
    if (el && d > 0) el.style.setProperty("--ts-reel-pos", String(reelsProgressFractionOf(ms, d)));
  };
  const reduced = typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const on = wantGlide && durationMs > 0 && !reduced;
  React.useLayoutEffect(() => {
    const s = st.current;
    s.durationMs = durationMs;
    const stop = (): void => { if (s.raf !== 0) { cancelAnimationFrame(s.raf); s.raf = 0; } s.active = false; };
    if (!on || typeof requestAnimationFrame !== "function") {
      stop(); s.prevAt = s.prevPos = -1; s.reported = s.floor = s.shown = positionMs; write(positionMs); return;
    }
    const tick = (t: number): void => {
      s.raf = 0;
      const since = t - s.reportAt;
      if (since > GLIDE_HORIZON_MS) { s.active = false; return; }
      let next = s.reported + since * s.rate;
      if (next < s.floor) next = s.floor;
      if (next > s.durationMs) next = s.durationMs;
      if (next !== s.shown) { s.shown = next; write(next); }
      s.raf = requestAnimationFrame(tick);
    };
    const now = performance.now();
    if (!s.active) { s.prevAt = s.prevPos = -1; s.shown = positionMs; }
    if (s.prevPos >= 0 && s.prevAt >= 0) {
      const wall = now - s.prevAt, media = positionMs - s.prevPos;
      if (wall > 100 && media >= 0) s.rate = (s.rate + Math.min(4, Math.max(0.25, media / wall))) / 2;
    }
    s.prevPos = positionMs; s.prevAt = now;
    const ahead = s.shown - positionMs;
    s.floor = ahead > 0 && ahead < GLIDE_HOLD_MS ? s.shown : positionMs;
    if (s.floor === positionMs) s.shown = positionMs;
    s.reported = positionMs; s.reportAt = now;
    write(s.shown);
    s.active = true;
    if (s.raf === 0) s.raf = requestAnimationFrame(tick);
  }, [on, positionMs, durationMs]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => () => { const s = st.current; if (s.raf !== 0) cancelAnimationFrame(s.raf); s.raf = 0; s.active = false; }, []);
}

export type ScrubBarFrameProps = ScrubBarProps & ScrubBarExtras;

export function ScrubBar(props: ScrubBarFrameProps): React.ReactElement {
  const { view: viewIn, hidden, sprite, onDragStart, onDragMove, onDragEnd, onFocus, onStep, onJump, markerLabels,
    positionSource, gliding, idle = false, cues: cuesIn, hoverFraction: hoverPinned, pin } = props;

  // ---- live position (subscribed here only) -------------------------------------------------------------------
  const [, force] = React.useReducer((n: number) => n + 1, 0);
  const lastSeen = React.useRef<{ p: number; d: number } | null>(null);
  React.useEffect(() => {
    if (!positionSource) { lastSeen.current = null; return undefined; }
    const snap = (): void => {
      const r = positionSource.read();
      const prev = lastSeen.current;
      if (!prev || prev.p !== r.positionMs || prev.d !== r.durationMs) { lastSeen.current = { p: r.positionMs, d: r.durationMs }; force(); }
    };
    snap();
    return positionSource.subscribe(snap);
  }, [positionSource]);
  const dragging = viewIn.showBubble;
  const live = positionSource && !dragging ? positionSource.read() : null;
  const positionMs = live ? live.positionMs : viewIn.positionMs;
  const durationMs = live ? live.durationMs : viewIn.durationMs;
  const fraction = live ? reelsProgressFractionOf(positionMs, durationMs) : viewIn.fraction;
  const positionText = live ? formatReelsTime(positionMs) : viewIn.positionText;
  const durationText = live ? formatReelsTime(durationMs) : viewIn.durationText;

  // ---- pointer ---------------------------------------------------------------------------------------------------
  const stripRef = React.useRef<HTMLButtonElement>(null);
  const railRef = React.useRef<HTMLDivElement>(null);
  const drag = React.useRef<{ id: number; x: number } | null>(null);
  const hoverX = React.useRef<number | null>(null);
  const frame = React.useRef<number>(0);
  const callbacks = React.useRef({ onDragMove, onDragEnd });
  callbacks.current = { onDragMove, onDragEnd };
  const [hoverAt, setHoverAt] = React.useState<number | null>(null);

  /** The one layout read of a frame: the bar's box, the rail's side space and the direction. */
  const fractionOfX = (x: number): number => {
    const el = stripRef.current, rail = railRef.current;
    if (!el) return 0;
    const r = el.getBoundingClientRect();
    let side = 16, rtl = false;
    if (rail && typeof getComputedStyle === "function") {
      const cs = getComputedStyle(rail);
      const s = parseFloat(cs.insetInlineStart || cs.left);
      if (Number.isFinite(s)) side = s;
      rtl = cs.direction === "rtl";
    }
    return scrubFractionAt(x, r.left, r.width, side, rtl);
  };
  const flush = (): void => {
    frame.current = 0;
    const d = drag.current;
    if (d) { callbacks.current.onDragMove(fractionOfX(d.x)); return; }
    const hx = hoverX.current;
    if (hx !== null) {
      const f = Math.round(fractionOfX(hx) * 1000) / 1000;
      setHoverAt((prev) => (prev === f ? prev : f));
    }
  };
  const schedule = (): void => {
    if (frame.current === 0 && typeof requestAnimationFrame === "function") frame.current = requestAnimationFrame(flush);
  };
  const cancelFrame = (): void => {
    if (frame.current !== 0 && typeof cancelAnimationFrame === "function") cancelAnimationFrame(frame.current);
    frame.current = 0;
  };
  React.useEffect(() => () => {
    cancelFrame();
    if (drag.current) { drag.current = null; callbacks.current.onDragEnd(); }
  }, []);

  // ---- sprite cues, read once the pointer or focus first comes to the bar ----------------------------------------------
  const [cuesRead, setCuesRead] = React.useState<{ url: string; cues: SpriteCue[] } | null>(null);
  const wantUrl = sprite ? sprite.vttUrl : null;
  const [wanted, setWanted] = React.useState(false);
  React.useEffect(() => {
    if (!wanted || !wantUrl || cuesIn) return undefined;
    let alive = true;
    loadSpriteCues(wantUrl).then((c) => { if (alive) setCuesRead({ url: wantUrl, cues: sortedCues(c) }); }, () => undefined);
    return () => { alive = false; };
  }, [wanted, wantUrl, cuesIn]);
  const cues: ReadonlyArray<SpriteCue> = cuesIn ?? (cuesRead && cuesRead.url === wantUrl ? cuesRead.cues : []);
  // The bubble's picture box waits for the sprite sheet itself (the app's bubble draws no empty box: M-105): the sheet is loaded
  // and decoded as soon as the cues are in; the time label shows at once. Cues handed in by a gallery or a test skip the wait.
  const sheetUrl = sprite ? sprite.spriteUrl : null;
  const [sheetReady, setSheetReady] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (cuesIn || !wanted || !sheetUrl || cues.length === 0 || typeof Image === "undefined") return undefined;
    let alive = true;
    const img = new Image();
    const done = (): void => { if (alive) setSheetReady(sheetUrl); };
    img.onload = done;
    img.onerror = () => undefined; // a sheet that fails to load never gets a box
    img.src = sheetUrl;
    if (typeof img.decode === "function") img.decode().then(done, () => undefined);
    return () => { alive = false; };
  }, [cuesIn, wanted, sheetUrl, cues.length]);
  const sheetShown = cuesIn !== undefined || (sheetUrl !== null && sheetReady === sheetUrl);

  const onPointerDown = (e: React.PointerEvent<HTMLButtonElement>): void => {
    if (e.button !== 0 || drag.current) return;
    setWanted(true);
    drag.current = { id: e.pointerId, x: e.clientX };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* a synthetic pointer: the drag still works while it is over the bar */ }
    if (typeof document !== "undefined" && document.activeElement !== e.currentTarget) e.currentTarget.focus({ preventScroll: true });
    onDragStart();
    onDragMove(fractionOfX(e.clientX));
  };
  const onPointerMove = (e: React.PointerEvent<HTMLButtonElement>): void => {
    const d = drag.current;
    if (d) { if (e.pointerId === d.id) { d.x = e.clientX; schedule(); } return; }
    if (e.pointerType === "touch" || e.pointerType === "pen") return;
    setWanted(true);
    hoverX.current = e.clientX;
    schedule();
  };
  const endDrag = (e: React.PointerEvent<HTMLButtonElement>, commit: boolean): void => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    cancelFrame();
    if (commit) onDragMove(fractionOfX(e.clientX));
    drag.current = null;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* already released */ }
    onDragEnd();
  };
  const onPointerLeave = (): void => {
    if (drag.current) return;
    hoverX.current = null;
    cancelFrame();
    setHoverAt(null);
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>): void => {
    const a = scrubKeyAction(e.key, { ctrl: e.ctrlKey, alt: e.altKey, meta: e.metaKey });
    if (!a) return;
    e.preventDefault();
    e.stopPropagation();
    if (a.kind === "step") onStep(a.stepMs); else onJump(a.to);
  };

  // ---- drawing -------------------------------------------------------------------------------------------------------
  const hoverPlace = !dragging && (hoverPinned !== undefined || hoverAt !== null);
  const hovering = hoverPlace || (!dragging && pin === "hover");
  const shownFraction = dragging ? fraction : hoverPinned ?? hoverAt ?? fraction;
  const bubbleOn = !hidden && durationMs > 0 && (dragging || hoverPlace);
  const bubbleMs = dragging ? positionMs : hoverTimeMs(shownFraction, durationMs);
  const marker = bubbleOn ? markerNameAt(viewIn.markerFractions, markerLabels, shownFraction) : null;
  const cue = bubbleOn && sprite && sheetShown ? spriteCueAtMs(cues, bubbleMs) : null;
  const aria = scrubAriaValues(positionMs, durationMs);
  const valueText = resolveText(text("reelsTimeOf", { position: positionText, duration: durationText }));
  const ticks = tickPercents(viewIn.markerFractions);
  const inert: Record<string, string> = hidden ? { inert: "" } : {};
  const rootRef = React.useRef<HTMLDivElement>(null);
  useProgressGlide(railRef, positionMs, durationMs, gliding === true && !dragging);

  return (
    <div data-component="C-R18" ref={rootRef}
      className={classes("ts-reel-scrub", viewIn.showTimeRow && "is-paused", dragging && "is-dragging", hovering && "is-hover", bubbleOn && !dragging && "has-bubble",
        hidden && "is-hidden", idle && "is-idle")}
      {...inert}>
      <button ref={stripRef} type="button" role="slider" tabIndex={hidden ? -1 : 0}
        className={classes("ts-reel-scrub__strip", pin === "focus" && "is-focus")}
        aria-label={resolveText(text("playerSeek"))} aria-valuemin={aria.min} aria-valuemax={aria.max} aria-valuenow={aria.now}
        aria-valuetext={valueText}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={(e) => endDrag(e, true)}
        onPointerCancel={(e) => endDrag(e, false)} onLostPointerCapture={(e) => endDrag(e, false)}
        onPointerLeave={onPointerLeave} onKeyDown={onKeyDown}
        onFocus={() => { setWanted(true); onFocus(true); }} onBlur={() => onFocus(false)} />
      <div className="ts-reel-scrub__times" aria-hidden="true"><span>{positionText}</span><span>{durationText}</span></div>
      <div ref={railRef} className="ts-reel-scrub__rail" style={{ ["--ts-reel-pos" as string]: String(fraction) } as React.CSSProperties}>
        <div className="ts-reel-scrub__track">
          <i className="ts-reel-scrub__fill" />
          {ticks.map((p, i) => <i key={i} className="ts-reel-scrub__marker" style={{ ["--m" as string]: p + "%" } as React.CSSProperties} />)}
        </div>
        <i className="ts-reel-scrub__thumbpos"><i className="ts-reel-scrub__thumb" /></i>
      </div>
      {bubbleOn ? (
        <div className="ts-reel-scrub__bubble" style={{ ["--ts-reel-pos" as string]: String(shownFraction) } as React.CSSProperties}>
          {cue && sprite ? (
            <span className="ts-reel-scrub__preview" aria-hidden="true"
              style={{ width: previewWidthFor(cue.w, cue.h) + "px", ...previewPictureStyle(cue, cues, sprite.spriteUrl) }} />
          ) : null}
          {marker !== null ? <span className="ts-reel-scrub__name">{marker}</span> : null}
          <span>{formatReelsTime(bubbleMs)}</span>
        </div>
      ) : null}
    </div>
  );
}
