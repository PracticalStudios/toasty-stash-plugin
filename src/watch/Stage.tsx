// WATCH-01 / WATCH-02A (G-WATCH-003): the watch page's video stage. ONE <video> in a 16:9 box (capped at 72 percent of the
// window's height, centered, black around it), playing the stream the existing choice gives (src/player/streams.ts: original
// first, then the fallbacks).
//
// FIRST FRAME (group 2A): the card's picture (or the scene's screenshot) covers the video until the first RENDERED frame (the app's
// first-frame gate, src/watch/firstFrame.ts), then fades out over --ts-dur-poster-fade (app: StashTokens.durPosterFade 220 ms,
// easeSheet, player_poster.dart:96-100). A new stream (a fallback after an error, a seek on a transcode that restarts the stream)
// closes the gate again: the last frame (copied to a canvas before the switch) or, when none was shown yet, the picture holds;
// never black. Buffering shows the app's ring after its 300 ms delay (the ring's CSS delay, src/ui/states/ui-06.css; app:
// BufferingIndicator after 300 ms, player_stage.dart:290-300). An error keeps the picture and shows the kit's plain line (the quiet
// retry and the failure line of D150 are built: see FAILURES below). FAILURES (the app's rule, D150 / D189 / D193): an attempt that gives no
// media data within WATCH_LOAD_LIMIT_MS, or whose original cannot be fetched (network error, 404, empty answer: no other stream is tried), is stopped
// (source removed, nothing can play), the loading look STAYS, and the original is tried again after 5, 15, 30, 60 s (the last repeats), up to
// WATCH_RETRY_LIMIT times; only then the plain error with "Try again" (which starts fresh and gives dead transcodes another chance). A stall never
// switches streams. The only fall-back is the FORMAT fall-back (a decode error, or a format error proven by a one-byte probe of the original), each
// stream at most once per attempt; a transcode that fails is dead (with its other resolutions) for this stage and scene. Media that arrives in a
// loading state simply plays.
//
// THE SEAM for the controls: this component owns the element; a controls layer is a `children` of this component (drawn over the
// video, class ts-watch-controls-slot) and reaches the video through the handle (`onHandle`); it listens through `onEvent`.
// `nativeControls={false}` switches the browser's controls off. Sound: the page's SoundState decides (src/player/sound.ts); the
// controls layer calls sound.setMuted / setVolume and this component follows.
import * as React from "react";
import type { PlayableScene, PlayerPhase, SoundState, StreamChoice } from "../player/api";
import { sourceAt } from "../player/streams";
import { BufferingIndicator } from "../ui/Spinner";
import { QuietLine } from "../ui/QuietLine";
import { resolveText, text } from "../ui/text";
import { createFirstFrameGate } from "./firstFrame";

/** D150 / D189 / the app's player (default_player_service.dart firstFrameTimeout; default_player_watch.dart): how long a stream may give no media data
 *  (readyState 0) and no error before an attempt counts as failed: 20 s, 40 s when the load starts at a saved point (startAt above 0). */
export const WATCH_LOAD_LIMIT_MS = 20000;
export const WATCH_LOAD_LIMIT_RESUME_MS = 40000;
/** The app's quiet retries (stream_fallback.dart quietRetryDelays, quietRetryLimit): pauses before retry 1, 2, 3, 4 (the last repeats), and the most retries. */
export const WATCH_RETRY_DELAYS_MS: ReadonlyArray<number> = [5000, 15000, 30000, 60000];
export const WATCH_RETRY_LIMIT = 10;
/** J1: how long the one-byte probe of the original may take before it counts as "no media". */
export const WATCH_PROBE_LIMIT_MS = 10000;

/** The phases the stage reports (a subset of the player's PlayerPhase). */
export type WatchStagePhase = Extract<PlayerPhase, "loading" | "playing" | "paused" | "buffering" | "ended" | "failed">;

export type WatchStageEvent =
  | { readonly type: "phase"; readonly phase: WatchStagePhase }
  /** The first real frame is on the screen (the gate opened: the picture fades out). */
  | { readonly type: "first_frame" }
  /** Scene-clock position, seconds (a transcode's offset applied); on every timeupdate of the element. */
  | { readonly type: "position"; readonly positionSec: number }
  | { readonly type: "ended" }
  /** `final`: the quiet retries (D150) are used up; the plain error shows. */
  | { readonly type: "failed"; readonly final: boolean }
  /** The stream now loaded (a fallback after an error changes it). */
  | { readonly type: "stream"; readonly choice: StreamChoice };

export interface WatchStageHandle {
  readonly element: HTMLVideoElement | null;
  play(): void;
  pause(): void;
  /** Scene-clock seconds. A transcode is seeked by reloading it with a start time (sourceAt). */
  seek(sec: number): void;
  /** Scene-clock position, seconds. */
  positionSec(): number;
  /** The scene's length from server data (never video.duration); null when unknown. */
  durationSec(): number | null;
  /** P3: scene-clock end of the buffered range that holds the position (the position itself when none does). */
  bufferedEndSec?(): number;
  phase(): WatchStagePhase;
  /** Shows (true) or hides the first caption track. False when the scene has no track. */
  setCaptions(on: boolean): boolean;
  captionsOn(): boolean;
  /** "Try again" (the plain error line's action): clears the dead transcodes and starts a fresh run from the current position. */
  retry(): void;
}

/** One caption file of the scene (Stash serves them as WebVTT at `paths.caption` + `?lang=&type=`). */
export interface WatchCaptionTrack { readonly language: string; readonly label: string; readonly url: string }

export interface WatchStageProps {
  readonly scene: PlayableScene;
  /** Where to start, scene-clock seconds. Read when the scene (or the stage's key) changes, not afterwards. */
  readonly startSec: number;
  /** The picture shown until the first frame: the opener's card picture, else the scene's own. */
  readonly posterUrl: string | null;
  readonly sound: SoundState;
  /** true (default): the browser's own controls. */
  readonly nativeControls?: boolean;
  readonly captions?: ReadonlyArray<WatchCaptionTrack>;
  readonly onEvent?: (e: WatchStageEvent) => void;
  readonly onHandle?: (h: WatchStageHandle | null) => void;
  /** A controls layer: drawn inside the stage box, over the video. */
  readonly children?: React.ReactNode;
}

export function WatchStage(props: WatchStageProps): React.ReactElement {
  const { scene, startSec, posterUrl, sound, nativeControls = true } = props;
  const videoRef = React.useRef<HTMLVideoElement>(null);
  const coverRef = React.useRef<HTMLDivElement>(null);
  const holdRef = React.useRef<HTMLCanvasElement>(null);
  const onEventRef = React.useRef(props.onEvent);
  onEventRef.current = props.onEvent;
  const onHandleRef = React.useRef(props.onHandle);
  onHandleRef.current = props.onHandle;
  const [ring, setRing] = React.useState(true);
  const [failed, setFailed] = React.useState(false);
  const retryRef = React.useRef<() => void>(() => undefined);

  React.useEffect(() => {
    const el = videoRef.current;
    if (el === null) return undefined;
    const cover = coverRef.current;
    const hold = holdRef.current;
    const emit = (e: WatchStageEvent): void => {
      try { onEventRef.current?.(e); } catch { /* a listener never breaks playback */ }
    };
    let index = 0;               // the stream being tried
    let offsetSec = 0;           // how far a restarted transcode's clock is behind the scene's
    let pendingSeek: number | null = null; // a byte-range stream: seek once its metadata is here
    let phase: WatchStagePhase = "loading";
    let gone = false;
    let everFrame = false;
    let coverKind: "poster" | "hold" = "poster"; // what covers the video while the gate is closed
    let captionsWanted = false;
    let loadSerial = 0;          // which load() a start answer belongs to (an answer for an older load says nothing)
    // HIDDEN TAB (owner ruling): no stall clock and no retry clock runs while the tab is hidden (document.visibilityState). A clock set while hidden
    // does not start; a running clock is paused with its remaining time saved. When the tab is shown the clock resumes with that REMAINING time
    // (a retry that was waiting continues its pause, it does not fire at once and does not start over). Hiding and showing the tab any number of
    // times therefore adds no request: a clock only ever fires once, after its full time has run while the tab was shown.
    const isHidden = (): boolean => typeof document !== "undefined" && document.visibilityState === "hidden";
    const makeClock = (): { set(ms: number, f: () => void): void; clear(): void; pause(): void; resume(): void } => {
      let id: number | null = null;
      let fn: (() => void) | null = null;
      let left = 0;
      let since = 0;
      const run = (): void => { id = null; const f = fn; fn = null; if (f !== null) f(); };
      const clear = (): void => { if (id !== null) window.clearTimeout(id); id = null; fn = null; };
      return {
        set: (ms, f) => { clear(); fn = f; left = ms; if (!isHidden()) { since = Date.now(); id = window.setTimeout(run, ms); } },
        clear,
        pause: () => { if (id !== null) { window.clearTimeout(id); id = null; left = Math.max(0, left - (Date.now() - since)); } },
        resume: () => { if (fn !== null && id === null) { since = Date.now(); id = window.setTimeout(run, left); } },
      };
    };
    const stallClock = makeClock(); // G4: a stream that gives neither a first byte of media nor an error (a request that never answers) must not spin for ever. (Firefox on a 404 does fire an error: measured.)
    const clearStall = (): void => stallClock.clear();
    const retryClock = makeClock(); // the pause before the next quiet retry
    const clearRetry = (): void => retryClock.clear();
    let stallFrom = 0;           // K2: the position the running stall check measures movement from (the app re-arms it on Play and on a seek)
    let retriesDone = 0;         // quiet retries made since the last first frame / fresh start
    let stopped = false;         // the request is stopped (no source): events of the old request mean nothing and nothing may play
    let lastLoadStart = 0;       // where the last load() asked to start (a stall never moved the clock)
    let playedThisLoad = false;  // the current request reached "playing"
    let resumeAt = 0;            // where a retry starts (a seek made while stopped moves it: J6)
    let userPaused = false;      // J6: the user pressed Pause (and not Play since): a retry loads without playing (the app's reopen keeps the play state, _Reopen.play)
    const deadStreams = new Set<number>(); // J1: transcodes that answered empty or failed: not asked again by this stage (one scene visit); cleared only by an explicit "Try again"
    let loadStarts = 0;          // "loadstart" events of the current load() (a third one = the browser re-requests in a loop)
    let errorSerial = -1;        // the load() whose error was handled (a second error for it = a loop)
    let currentUrl = "";         // the address of the current load()
    let probeEnd: (() => void) | null = null; // cancels the running one-byte probe (and its timer)
    let loopWatch: PerformanceObserver | null = null; // counts the requests for currentUrl until media data arrives (J1's loop cap)

    const setPhase = (p: WatchStagePhase): void => {
      if (p === phase) return;
      phase = p;
      setRing(p === "loading" || p === "buffering");
      emit({ type: "phase", phase: p });
    };
    const positionSec = (): number => (Number.isFinite(el.currentTime) ? el.currentTime : 0) + offsetSec;

    // ---- the first-frame gate: the cover over the video ----
    const setCover = (state: "poster" | "hold" | "open"): void => { if (cover !== null) cover.dataset.state = state; };
    const gate = createFirstFrameGate(el, {
      onOpen: () => {
        setCover("open");
        if (!everFrame) { everFrame = true; emit({ type: "first_frame" }); }
      },
      onClose: () => setCover(coverKind),
    });
    /** Before a stream switch: copy the frame on screen to the hold canvas (same box and fit as the video) so it can stay. */
    // K1: the hold changes ONLY when a NEW frame is copied. When nothing can be copied (gate closed, emptied element with no video size) the cover stays
    // as it is: once a frame was shown, the held frame stays through every retry pause, retry load and later failed attempt until a new first frame opens
    // the gate. Only a new stage (another scene) starts with the poster.
    const captureHold = (): void => {
      if (!gate.isOpen() || hold === null || el.videoWidth === 0 || el.videoHeight === 0) return;
      try {
        hold.width = el.videoWidth;
        hold.height = el.videoHeight;
        const ctx = hold.getContext("2d");
        if (ctx === null) return;
        ctx.drawImage(el, 0, 0, hold.width, hold.height);
        coverKind = "hold";
      } catch { coverKind = "poster"; /* the canvas was resized (so emptied) and the frame cannot be copied: the picture holds instead */ }
    };

    // The sound rule (src/player/sound.ts): the element may carry sound only once the page is unlocked and the user did not mute.
    const applySound = (): void => {
      const v = sound.view();
      el.volume = v.volume;
      el.muted = v.muted || !v.unlocked;
    };
    applySound();
    const unsubSound = sound.subscribe(applySound);

    const applyCaptions = (): void => {
      try {
        const t = el.textTracks[0];
        if (t !== undefined) t.mode = captionsWanted ? "showing" : "disabled";
      } catch { /* no tracks */ }
    };

    /** Stops the request: nothing can load or play until the next load() (an old start answer or event is ignored). */
    const stopRequest = (): void => {
      loadSerial++;
      stopped = true;
      clearStall();
      stopLoopWatch();
      stopProbe();
      try { el.removeAttribute("src"); el.load(); } catch { /* a detached or fake element */ }
    };
    /** The plain error: the request is stopped and the error line shows (Try again starts fresh). */
    const finalFail = (): void => {
      clearRetry();
      stopRequest();
      setPhase("failed");
      setFailed(true);
      emit({ type: "failed", final: true });
    };
    /** An attempt failed (a stall, or an error with no other stream): stop it, keep the loading look, try the original again after the app's pause. */
    const failAttempt = (): void => {
      resumeAt = playedThisLoad ? Math.max(0, positionSec()) : lastLoadStart;
      captureHold(); // J5: a frame on screen stays (the hold canvas) through the pause; stopRequest empties the element
      if (coverKind === "hold") setCover("hold");
      stopRequest();
      scheduleRetry();
    };
    /** The pause before the next quiet retry (or the plain error after the last one). */
    const scheduleRetry = (): void => {
      if (retriesDone >= WATCH_RETRY_LIMIT) { finalFail(); return; }
      const wait = WATCH_RETRY_DELAYS_MS[Math.min(retriesDone, WATCH_RETRY_DELAYS_MS.length - 1)];
      retriesDone++;
      setPhase("loading");
      retryClock.set(wait, () => {
        if (gone) return;
        index = firstLive();
        if (index < 0) { index = 0; scheduleRetry(); return; } // every stream is dead: this attempt requests nothing
        load(resumeAt, !userPaused);
      });
    };

    /** What the stream IS decides (never its position): only the original is the file itself; everything else is a live transcode. */
    const isOriginal = (i: number): boolean => scene.streams[i]?.kind === "original";
    /** A failed transcode is dead for this stage visit (one scene visit; "Try again" clears the list), with its other resolutions (same kind = same container: mp4, webm, hls ...). The original is never dead. */
    const killStream = (i: number): void => {
      const c = scene.streams[i];
      if (c === undefined || c.kind === "original") return;
      scene.streams.forEach((o, j) => { if (o.kind === c.kind) deadStreams.add(j); });
    };
    /** First stream of an attempt: the first not dead (-1 when every stream is dead). */
    const firstLive = (): number => scene.streams.findIndex((_, j) => !deadStreams.has(j));
    /** The stall check (ONE clock, no extra request; a failure goes through the same failAttempt path). A stall is not a decode error: the other streams of this
     *  scene would stall the same way, so it is never switched; the attempt is stopped and tried again quietly. `resumeLoad` picks the wait (20 s; 40 s only for a LOAD that starts from a point above 0, never for a Play or seek re-arm),
     *  `from` is the element position the movement is measured from.
     *  J4 (app: default_player_watchdog.dart:34-50, _onWatchdog): a stream with media data is stalled only when it was asked to play and its position has not
     *  moved more than 200 ms from `from` in that time; one that moved, or that the user (or the browser's refusal) left paused, is fine.
     *  K2 (app: default_player_service.dart 588, 688, 716): armed by load(), RE-ARMED from the new position on every Play and on every seek of the original (the jump is
     *  not progress), CANCELLED on a user Pause. A Play or a seek before any media data (readyState 0) keeps the running load-start check, so Play cannot extend a load. */
    // L1: only a LOAD that starts from a saved point waits 40 s (`resumeLoad`); a re-arm on Play or a seek always waits 20 s (the app: firstFrameTimeout 20 s every time).
    const armStall = (resumeLoad: boolean, from: number): void => {
      stallFrom = from;
      const serial = loadSerial;
      stallClock.set(resumeLoad ? WATCH_LOAD_LIMIT_RESUME_MS : WATCH_LOAD_LIMIT_MS, () => {
        if (gone || serial !== loadSerial || stopped || phase === "failed" || phase === "ended") return;
        if (el.readyState !== 0 && (el.paused || Math.abs(el.currentTime - stallFrom) > 0.2)) return;
        killStream(index); // a transcode that gives nothing is not asked again in this stage visit ("Try again" clears the list)
        failAttempt();
      });
    };
    const load = (startAt: number, autoplay: boolean): void => {
      const choice = scene.streams[index];
      if (choice === undefined) return;
      const src = sourceAt(choice, startAt);
      offsetSec = src.clockOffsetSec;
      pendingSeek = !choice.seekByRestart && startAt > 0 ? startAt : null;
      captureHold();
      const serial = ++loadSerial;
      stopped = false;
      playedThisLoad = false;
      lastLoadStart = startAt;
      setPhase("loading");
      el.src = src.url;
      currentUrl = el.src;
      loadStarts = 0;
      watchLoop(currentUrl, isOriginal(index) ? 6 : 2);
      armStall(startAt > 0, choice.seekByRestart ? 0 : startAt);
      gate.arm(el.src);
      applyCaptions();
      emit({ type: "stream", choice });
      if (autoplay) {
        // A refused start (a browser that blocks autoplay) must not stay at "loading": the paused state shows the play disc and
        // enables Play. The "playing" event is the only thing that leaves "paused" afterwards.
        void sound.tryPlay(el).then((r) => {
          if (r === "failed" && !gone && serial === loadSerial && phase === "loading") setPhase("paused");
        });
      }
    };

    const onMeta = (): void => {
      if (stopped) return;
      if (userPaused && phase === "loading") setPhase("paused"); // J6: a retry the user had paused shows the play state, not the ring
      stopLoopWatch(); // J4: the stall timer is NOT cleared here: it also ends a stream that gave metadata and then never moves (see the timer in load)
      applyCaptions();
      if (pendingSeek !== null) {
        const to = pendingSeek;
        pendingSeek = null;
        try { el.currentTime = to; } catch { /* not seekable yet: starts at 0 */ }
      }
    };
    const onPlaying = (): void => { if (stopped) return; playedThisLoad = true; retriesDone = 0; setPhase("playing"); };
    const onPause = (): void => {
      if (stopped || el.ended) return;
      setPhase("paused");
    };
    const onWaiting = (): void => { if (!stopped && phase === "playing") setPhase("buffering"); };
    const onTime = (): void => { if (!stopped) emit({ type: "position", positionSec: positionSec() }); };
    const onEnded = (): void => {
      if (stopped) return;
      setPhase("ended");
      emit({ type: "ended" });
    };
    // A seek to the very end (the End key, a click at the bar's end) can end the playback without a separate "ended" reaching us first.
    const onSeeked = (): void => { if (!stopped && el.ended && phase !== "ended") onEnded(); };
    /** The format fall-back (J1): the next stream not marked dead, each stream at most once per attempt (index only moves forward); none left: the attempt failed. */
    const nextStream = (): void => {
      let n = index + 1;
      while (n < scene.streams.length && deadStreams.has(n)) n++;
      if (n < scene.streams.length) {
        index = n;
        load(Math.max(0, positionSec()), true);
        return;
      }
      failAttempt();
    };
    /** Did the original deliver media bytes? (Range 0-0: a 404, any HTTP failure, a network error, an empty answer, or an HTML / JSON answer such as a login page says no.
     *  Called for the original only, never for a transcode: it would start ffmpeg.) */
    const probeOriginal = async (url: string): Promise<boolean> => {
      stopProbe();
      const ctrl = new AbortController();
      const timer = window.setTimeout(() => ctrl.abort(), WATCH_PROBE_LIMIT_MS);
      probeEnd = () => { window.clearTimeout(timer); ctrl.abort(); };
      try {
        const r = await fetch(url, { headers: { Range: "bytes=0-0" }, signal: ctrl.signal, cache: "no-store" });
        let got = false;
        const ct = (r.headers.get("content-type") ?? "").toLowerCase();
        if (r.ok && r.body !== null && !ct.includes("text/html") && !ct.includes("application/json")) {
          const c = await r.body.getReader().read();
          got = !c.done && c.value !== undefined && c.value.length > 0;
        }
        ctrl.abort();
        return got;
      } catch { return false; } finally { window.clearTimeout(timer); }
    };
    const stopProbe = (): void => { if (probeEnd !== null) { const f = probeEnd; probeEnd = null; f(); } };
    // Firefox's loop on an empty 200 fires no event the stage can count (measured: no loadstart, no error, one "progress" per 350 ms, thousands
    // of requests), but every request of it is a resource-timing entry for the address. Until media data arrives: more than 2 entries for a
    // transcode's address (6 for the original, whose range requests and one-byte probe are legitimate) is a loop: the request is stopped until the
    // next scheduled retry and the transcode is dead. A browser that does fire "loadstart" again and again is caught by onLoadStart below.
    const stopLoopWatch = (): void => { if (loopWatch !== null) { try { loopWatch.disconnect(); } catch { /* none */ } loopWatch = null; } };
    const watchLoop = (url: string, limit: number): void => {
      stopLoopWatch();
      if (typeof PerformanceObserver === "undefined") return;
      let seen = 0;
      try {
        const obs = new PerformanceObserver((list) => {
          for (const e of list.getEntries()) {
            if (e.name !== url || ++seen <= limit) continue;
            stopLoopWatch();
            if (gone || stopped || url !== currentUrl) return;
            killStream(index);
            failAttempt();
            return;
          }
        });
        obs.observe({ type: "resource" });
        loopWatch = obs;
      } catch { /* a browser without resource timing: the load limit is the net */ }
    };
    const onLoadStart = (): void => {
      if (gone || stopped) return;
      if (++loadStarts <= 2) return; // a late event of the previous request may add one; the third is a loop
      killStream(index);
      failAttempt();
    };
    // J1: from the ORIGINAL, a fall-back to another stream only on a real decode or format error of media that arrived. A 404, a network error, an
    // empty answer or a stall never switches streams: the original alone is retried quietly (D193). Any error on a transcode (wherever it stands in the
    // list) marks it dead and the walk goes on to the next stream not dead.
    const onError = (): void => {
      if (gone || stopped) return;
      clearStall();
      if (errorSerial === loadSerial) { // a second error for the same load: the browser is looping
        killStream(index);
        failAttempt();
        return;
      }
      errorSerial = loadSerial;
      const serial = loadSerial;
      const code = el.error !== null && el.error !== undefined ? el.error.code : 0;
      if (!isOriginal(index)) { // a transcode (at any position) that errors (empty answer, failed ffmpeg) is dead, with its other resolutions; the walk goes on
        killStream(index);
        nextStream();
        return;
      }
      if (code === 3) { nextStream(); return; } // MEDIA_ERR_DECODE: data arrived and cannot be decoded
      if (code === 2) { failAttempt(); return; } // MEDIA_ERR_NETWORK
      // Code 4 (no supported source) is what a 404 and an undecodable file both give: ask the original for one byte to tell them apart.
      void probeOriginal(currentUrl).then((delivered) => {
        if (gone || stopped || serial !== loadSerial) return;
        if (delivered) nextStream(); else failAttempt();
      });
    };
    const events: ReadonlyArray<readonly [string, () => void]> = [
      ["loadstart", onLoadStart], ["loadedmetadata", onMeta], ["playing", onPlaying], ["pause", onPause],
      ["waiting", onWaiting], ["timeupdate", onTime], ["ended", onEnded], ["seeked", onSeeked], ["error", onError],
    ];
    for (const [n, f] of events) el.addEventListener(n, f);
    // The hidden-tab rule (see makeClock): both clocks stop while the tab is hidden and resume with their remaining time when it is shown.
    const onVisibility = (): void => {
      if (gone) return;
      if (isHidden()) { stallClock.pause(); retryClock.pause(); } else { stallClock.resume(); retryClock.resume(); }
    };
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisibility);

    const handle: WatchStageHandle = {
      element: el,
      play: () => {
        userPaused = false;
        if (stopped) return;
        if (el.readyState !== 0) armStall(false, el.currentTime); // K2: an explicit Play re-arms the stall check from where it plays
        void sound.tryPlay(el);
      },
      pause: () => {
        userPaused = true;
        if (el.readyState !== 0) clearStall(); // K2: a user Pause cancels the check (with no media data yet, the load-start check keeps running: the request is what is stuck)
        el.pause();
      },
      seek: (sec) => {
        if (stopped) { resumeAt = Math.max(0, sec); return; } // J6: the retry starts where the user last asked
        const to = Math.max(0, sec);
        const choice = scene.streams[index];
        if (choice !== undefined && choice.seekByRestart) load(to, !el.paused || phase === "playing");
        else {
          try { el.currentTime = to; } catch { /* no metadata yet */ }
          if (el.readyState !== 0 && !userPaused) armStall(false, to); // K2: a seek of the original re-arms the check from the target (the jump itself is not progress)
        }
      },
      positionSec,
      durationSec: () => scene.durationSec,
      bufferedEndSec: () => {
        const t = el.currentTime;
        try {
          for (let i = 0; i < el.buffered.length; i++) if (el.buffered.start(i) <= t + 0.25 && t <= el.buffered.end(i)) return el.buffered.end(i) + offsetSec;
        } catch { /* no ranges yet */ }
        return positionSec();
      },
      phase: () => phase,
      setCaptions: (on) => {
        if (el.textTracks.length === 0) return false;
        captionsWanted = on;
        applyCaptions();
        return true;
      },
      captionsOn: () => captionsWanted,
      retry: () => {
        if (scene.streams.length === 0) return;
        clearRetry();
        deadStreams.clear(); // an explicit "Try again" gives every stream another chance; the automatic retries never do
        userPaused = false;  // K8: "Try again" is an explicit Play: a quiet retry after it autoplays
        index = 0;
        retriesDone = 0;
        setFailed(false);
        load(stopped ? resumeAt : Math.max(0, positionSec()), true);
      },
    };
    retryRef.current = handle.retry;
    onHandleRef.current?.(handle);

    if (scene.streams.length === 0) {
      finalFail();
    } else {
      load(startSec, true);
    }

    return () => {
      gone = true;
      clearStall();
      stopLoopWatch();
      stopProbe();
      clearRetry();
      gate.dispose();
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisibility);
      unsubSound();
      for (const [n, f] of events) el.removeEventListener(n, f);
      onHandleRef.current?.(null);
      // An element that leaves is emptied (src removed, load called): the browser closes the connection (a live transcode stops).
      try { el.pause(); el.removeAttribute("src"); el.load(); } catch { /* a detached or fake element */ }
    };
    // The stage restarts for another scene only; startSec and the poster are read at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene.id, sound]);

  const tracks = props.captions ?? [];
  return (
    <div className="ts-watch-stage-wrap" data-component="C-WATCH-STAGE">
      <div className="ts-watch-stage" tabIndex={nativeControls ? undefined : 0} role={nativeControls ? undefined : "group"}
        aria-label={nativeControls ? undefined : resolveText(text("scenePlayerTitle"))} data-testid="watch-stage">
        <video ref={videoRef} className="ts-watch-video" controls={nativeControls} playsInline preload="auto" data-testid="watch-video">
          {tracks.map((t) => <track key={t.language + t.url} kind="subtitles" srcLang={t.language} label={t.label} src={t.url} />)}
        </video>
        <div ref={coverRef} className="ts-watch-cover" data-state="poster" aria-hidden="true" data-testid="watch-cover">
          {posterUrl !== null ? <img className="ts-watch-cover__img" src={posterUrl} alt="" draggable={false} /> : null}
          <canvas ref={holdRef} className="ts-watch-cover__hold" />
        </div>
        {ring && !failed ? <BufferingIndicator shown kind="buffering" /> : null}
        {failed ? (
          <div className="ts-watch-stage__error" data-testid="watch-stage-error">
            <QuietLine text={text("sceneErrorTitle")} action={{ text: text("playerRetry"), onPress: () => retryRef.current() }} />
          </div>
        ) : null}
        {props.children}
      </div>
    </div>
  );
}
