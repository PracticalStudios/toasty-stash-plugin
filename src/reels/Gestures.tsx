/**
 * RL-07 Gestures.tsx: the Reels mouse gestures and their feedback layer (C-R11 flash, C-R12 seek feedback, C-R13 heart
 * burst). Two components:
 *
 *  - `Gestures` draws the layer from ReelsGesturesProps (src/ui/props.ts) and reads the pointer: one transparent surface
 *    over the video and UNDER the chrome, so a click on a chrome control never reaches it. It reports a click (zone and
 *    point), a hold start and a hold end. It decides nothing about play, pause, seek or like.
 *  - `ReelsGestureLayer` connects it to the Reels runtime: the click wait (src/reels/gestureMath.ts createClickArbiter,
 *    the app's 300 ms), the intents the machine knows (ReelsTap through `input("playPause", "click")`, ReelsDoubleTapSeek,
 *    ReelsLike with likeOnly through `input("like", "double_click")`, ReelsHoldStart / ReelsHoldEnd) and the feedback it
 *    draws. No gesture rule or counting is re-implemented here: the thresholds and the count are in gestureMath.ts and
 *    the decisions are the machine's.
 *
 * Mounting (the Reels assembly): put <ReelsGestureLayer runtime={...} ref={gestures} /> in the pager's `frame` node, BEFORE
 * <ReelsChrome> (the surface has z-index 1, the chrome 2, the feedback 3), once for the settled reel. Route the key map's
 * `props.onAction(action, source)` through `gestures.current.input(action, source)` so a key skip or a key like draws its
 * feedback too (the prototype does); the rail and the Like button may use `runtime.input` directly (no feedback needed).
 *
 * Input rules (app lines in gestureMath.ts):
 *  - the primary button only; Ctrl / Meta clicks and every other button are left to the page (right-click opens the card
 *    menu, another piece's rule);
 *  - the pointer going down on the layer is not a text selection: user-select none, pointerdown / mousedown default
 *    prevented, the browser's double-click selection and dragging prevented;
 *  - a hold: the button down for HOLD_DELAY_MS starts 2x; it ends on release, pointer leave, window blur, the page
 *    becoming hidden and unmount; a press that held is not a click. The blur and visibility listeners exist only while a
 *    hold runs. No listener on `window` outlives the component;
 *  - the stage takes focus on a press (B18 point 2: the browser would not, the default is prevented), and Enter on the
 *    stage itself (the stage element has focus, nothing else) plays or pauses (prototype: "so do Space and Enter"); Space,
 *    K and the other keys are the pager's key handler.
 */
import * as React from "react";
import type { Scheduler } from "../core/api";
import type { ReelsGesturesProps } from "../ui/props";
import type { ClickArbiter, ReelsClickOutcome, ReelsInputAction, ReelsInputSource, ReelsRuntime } from "./types";
import {
  CLICK_SLOP_PX, CLICK_WAIT_MS, HOLD_DELAY_MS, SEEK_HIDE_MS, createClickArbiter, createHoldTracker, flashOfPauseChange,
  nextSeekCount, seekForwardOfZone, zoneOfX, type SeekCount,
} from "./gestureMath";
import { ReelsFlash } from "./Flash";
import { ReelsSeekFeedback } from "./SeekFeedback";
import { ReelsHearts } from "./Hearts";

const REAL_SCHEDULER: Scheduler = {
  setTimeout: (fn, ms) => window.setTimeout(fn, ms),
  clearTimeout: (h) => window.clearTimeout(h),
};

/** The stage element the layer sits in (Pager.tsx draws `.ts-reels`, tabindex 0). */
const STAGE_SELECTOR = ".ts-reels";

/** ReelsGesturesProps plus the local extras of this piece (interface line wanted). */
export interface GesturesProps extends ReelsGesturesProps {
  /** Counts the flash asks, so the same glyph asked again restarts the run. */
  readonly flashSerial?: number;
  /** Right-to-left text: the seek chevrons point the other way. */
  readonly rtl?: boolean;
  /** No pointer or key is read (a window, sheet or dialog is open over Reels, or the reel is not the settled one). */
  readonly disabled?: boolean;
  /** Enter on the stage plays or pauses; called once per press. */
  readonly onKeyPlayPause?: () => void;
  /** The layer's root element (the connected layer reads the direction and the middle from it). */
  readonly rootRef?: React.Ref<HTMLDivElement>;
  /** Timers (tests pass a fake). Default: the window's. */
  readonly scheduler?: Scheduler;
}

interface Press {
  readonly pointerId: number;
  readonly x: number;
  readonly y: number;
  moved: boolean;
}

export function Gestures(props: GesturesProps): React.ReactElement {
  const { flash, flashSerial, seek, heart, rtl, disabled, rootRef } = props;
  const propsRef = React.useRef(props);
  propsRef.current = props;
  const surface = React.useRef<HTMLDivElement>(null);
  const press = React.useRef<Press | null>(null);
  const scheduler = props.scheduler ?? REAL_SCHEDULER;
  const schedulerRef = React.useRef(scheduler);
  schedulerRef.current = scheduler;

  // The hold. Its blur and visibility listeners live only while a hold runs.
  const hold = React.useRef<ReturnType<typeof createHoldTracker> | null>(null);
  if (hold.current === null) {
    const end = (): void => hold.current?.end();
    hold.current = createHoldTracker({
      scheduler: { setTimeout: (fn, ms) => schedulerRef.current.setTimeout(fn, ms), clearTimeout: (h) => schedulerRef.current.clearTimeout(h) },
      delayMs: HOLD_DELAY_MS,
      onStart: () => {
        window.addEventListener("blur", end);
        document.addEventListener("visibilitychange", end);
        propsRef.current.onHoldStart();
      },
      onEnd: () => {
        window.removeEventListener("blur", end);
        document.removeEventListener("visibilitychange", end);
        propsRef.current.onHoldEnd();
      },
    });
  }
  React.useEffect(() => () => { hold.current?.dispose(); press.current = null; }, []);
  React.useEffect(() => {
    if (disabled === true) { hold.current?.end(); press.current = null; }
  }, [disabled]);

  // Enter on the stage element itself. An element-level listener, removed on unmount.
  React.useEffect(() => {
    const stage = surface.current ? surface.current.closest(STAGE_SELECTOR) : null;
    if (!stage) return undefined;
    const onKey = (e: Event): void => {
      const k = e as KeyboardEvent;
      const p = propsRef.current;
      if (k.key !== "Enter" || k.repeat || k.defaultPrevented || p.disabled === true || !p.onKeyPlayPause) return;
      if (k.ctrlKey || k.altKey || k.metaKey || k.shiftKey || k.target !== stage) return;
      k.preventDefault();
      p.onKeyPlayPause();
    };
    stage.addEventListener("keydown", onKey);
    return () => stage.removeEventListener("keydown", onKey);
  }, []);

  const local = (e: React.PointerEvent<HTMLDivElement>): { x: number; y: number; width: number } => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top, width: r.width };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (disabled === true || e.button !== 0 || !e.isPrimary || e.ctrlKey || e.metaKey || e.target !== e.currentTarget) return;
    e.preventDefault(); // no text selection, no drag, no focus move by the browser
    const stage = e.currentTarget.closest(STAGE_SELECTOR);
    if (stage instanceof HTMLElement && stage.hasAttribute("tabindex")) stage.focus({ preventScroll: true });
    press.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
    hold.current?.down();
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    const p = press.current;
    if (!p || p.pointerId !== e.pointerId || p.moved) return;
    if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > CLICK_SLOP_PX) {
      p.moved = true;
      if (!hold.current?.holding) hold.current?.abandon();
    }
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>): void => {
    const p = press.current;
    if (!p || p.pointerId !== e.pointerId) return;
    press.current = null;
    const wasHold = hold.current?.up() === true;
    if (wasHold || p.moved) return;
    const at = local(e);
    propsRef.current.onClick(zoneOfX(at.x, at.width), at.x, at.y);
  };
  const onPointerLeave = (): void => { press.current = null; hold.current?.end(); };
  const stop = (e: React.SyntheticEvent): void => e.preventDefault();

  return (
    <div ref={rootRef} className={"ts-reel-gestures" + (disabled === true ? " is-off" : "")}>
      <div ref={surface} className="ts-reel-gestures__surface"
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
        onPointerCancel={onPointerLeave} onPointerLeave={onPointerLeave}
        onMouseDown={(e) => { if (e.button === 0 && e.target === e.currentTarget) e.preventDefault(); }}
        onDoubleClick={stop} onDragStart={stop} />
      <ReelsFlash flash={flash} serial={flashSerial} />
      <ReelsSeekFeedback seek={seek} rtl={rtl} />
      <ReelsHearts heart={heart} />
    </div>
  );
}

/** What the screen keeps from the layer: the key map's route (see the file comment). */
export interface ReelsGesturesHandle {
  /** `runtime.input(action, source)`, plus the feedback a key shows: the seek label for a key skip, a centred heart for a
   *  key like. Other actions and sources only go to the runtime. */
  input(action: ReelsInputAction, source: ReelsInputSource): void;
}

export interface ReelsGestureLayerProps {
  readonly runtime: ReelsRuntime;
  /** A window, sheet or dialog is open over Reels. */
  readonly disabled?: boolean;
  /** Timers (tests pass a fake). Default: the window's. */
  readonly scheduler?: Scheduler;
}

interface FlashState { readonly glyph: "play" | "pause"; readonly serial: number }
interface HeartState { readonly x: number; readonly y: number; readonly id: number }

export const ReelsGestureLayer = React.forwardRef<ReelsGesturesHandle, ReelsGestureLayerProps>(function ReelsGestureLayer(props, ref) {
  const { runtime, disabled } = props;
  const scheduler = props.scheduler ?? REAL_SCHEDULER;
  const schedulerRef = React.useRef(scheduler);
  schedulerRef.current = scheduler;
  const runtimeRef = React.useRef(runtime);
  runtimeRef.current = runtime;
  const root = React.useRef<HTMLDivElement>(null);
  const [flash, setFlash] = React.useState<FlashState | null>(null);
  const [seek, setSeek] = React.useState<SeekCount | null>(null);
  const [heart, setHeart] = React.useState<HeartState | null>(null);
  const [rtl, setRtl] = React.useState(false);
  const seekRef = React.useRef<SeekCount | null>(null);
  const seekTimer = React.useRef<number | null>(null);
  const counters = React.useRef({ flash: 0, heart: 0 });

  React.useLayoutEffect(() => {
    const now = root.current !== null && typeof getComputedStyle === "function" && getComputedStyle(root.current).direction === "rtl";
    if (now !== rtl) setRtl(now);
  });

  const clearSeek = React.useCallback((): void => {
    if (seekTimer.current !== null) schedulerRef.current.clearTimeout(seekTimer.current);
    seekTimer.current = null;
    seekRef.current = null;
    setSeek(null);
  }, []);
  const showSeek = React.useCallback((forward: boolean, seconds: number): void => {
    const next = nextSeekCount(seekRef.current, forward, seconds);
    seekRef.current = next;
    setSeek(next);
    if (seekTimer.current !== null) schedulerRef.current.clearTimeout(seekTimer.current);
    seekTimer.current = schedulerRef.current.setTimeout(() => { seekTimer.current = null; seekRef.current = null; setSeek(null); }, SEEK_HIDE_MS);
  }, []);
  const burst = React.useCallback((x: number, y: number): void => {
    counters.current.heart += 1;
    setHeart({ x, y, id: counters.current.heart });
  }, []);

  // The flash follows what the machine did (reels_screen.dart 464-471: the pause state before and after); a new reel or a
  // scroll start (the target or settled page changed) clears the flash and the seek label (R-023, R-032).
  React.useEffect(() => {
    const read = (v: ReturnType<ReelsRuntime["view"]>): { page: number | null; target: number | null; paused: boolean | null } => {
      const sc = v.state.screen;
      return { page: sc ? sc.settledPage : null, target: sc ? sc.targetPage : null, paused: sc ? sc.isPaused : null };
    };
    let prev = read(runtime.view());
    return runtime.subscribe((v) => {
      const cur = read(v);
      const pageMoved = cur.page !== prev.page || cur.target !== prev.target;
      const asked = pageMoved ? null : flashOfPauseChange(prev.paused, cur.paused);
      prev = cur;
      if (pageMoved || cur.page === null) { setFlash(null); clearSeek(); return; }
      if (asked !== null) { counters.current.flash += 1; setFlash({ glyph: asked, serial: counters.current.flash }); }
    });
  }, [runtime, clearSeek]);

  React.useEffect(() => () => {
    if (seekTimer.current !== null) schedulerRef.current.clearTimeout(seekTimer.current);
    seekTimer.current = null;
  }, []);

  // The click wait. The arbiter reports through a ref'd function so it never holds a stale runtime.
  const outcome = React.useRef<(o: ReelsClickOutcome) => void>(() => undefined);
  outcome.current = (o: ReelsClickOutcome): void => {
    const rt = runtimeRef.current;
    const v = rt.view();
    const sc = v.state.screen;
    if (sc === null) return;
    if (o.kind === "single") { rt.input("playPause", "click"); return; }
    // reels_screen.dart 525-570: nothing while an overlay is open; no scene, no like
    if (sc.overlay !== "none") return;
    const forward = seekForwardOfZone(o.zone, rtl);
    if (forward !== null) {
      const live = v.live;
      rt.dispatch({ type: "ReelsDoubleTapSeek", forward, positionMs: live.positionMs, durationMs: live.durationMs });
      showSeek(forward, Math.round((forward ? sc.skip.forwardMs : sc.skip.backMs) / 1000));
      return;
    }
    if (v.state.sceneIds[sc.settledPage] === undefined) return;
    burst(o.x, o.y);
    rt.input("like", "double_click");
  };
  const arbiter = React.useRef<ClickArbiter | null>(null);
  if (arbiter.current === null) {
    arbiter.current = createClickArbiter({
      scheduler: { setTimeout: (fn, ms) => schedulerRef.current.setTimeout(fn, ms), clearTimeout: (h) => schedulerRef.current.clearTimeout(h) },
      intervalMs: CLICK_WAIT_MS,
      onOutcome: (o) => outcome.current(o),
    });
  }
  React.useEffect(() => () => arbiter.current?.dispose(), []);
  React.useEffect(() => {
    if (disabled === true) arbiter.current?.cancel();
  }, [disabled]);

  React.useImperativeHandle(ref, () => ({
    input(action: ReelsInputAction, source: ReelsInputSource): void {
      const rt = runtimeRef.current;
      const sc = rt.view().state.screen;
      rt.input(action, source);
      if (source !== "key" || sc === null || sc.overlay !== "none") return;
      if (action === "skipForward" || action === "skipBack") {
        const forward = action === "skipForward";
        showSeek(forward, Math.round((forward ? sc.skip.forwardMs : sc.skip.backMs) / 1000));
      } else if (action === "like" && root.current !== null) {
        const r = root.current.getBoundingClientRect();
        burst(r.width / 2, r.height * 0.48); // the prototype's centre (reels.js like())
      }
    },
  }), [showSeek, burst]);

  return (
    <Gestures
      flash={flash === null ? null : flash.glyph} flashSerial={flash === null ? undefined : flash.serial}
      seek={seek} heart={heart} rtl={rtl} disabled={disabled} rootRef={root} scheduler={scheduler}
      onClick={(zone, x, y) => arbiter.current?.click(zone, x, y)}
      onHoldStart={() => { arbiter.current?.cancel(); runtimeRef.current.dispatch({ type: "ReelsHoldStart" }); }}
      onHoldEnd={() => runtimeRef.current.dispatch({ type: "ReelsHoldEnd" })}
      onKeyPlayPause={() => runtimeRef.current.input("playPause", "key")}
    />
  );
});
