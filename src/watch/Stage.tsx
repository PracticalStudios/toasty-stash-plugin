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
// media data within WATCH_LOAD_LIMIT_MS, or whose original cannot be fetched (network error, empty answer: no other stream is tried; a 404 or 410 shows the plain error at once), is stopped
// (source removed, nothing can play), the loading look STAYS, and the original is tried again after 5, 15, 30, 60 s (the last repeats), up to
// WATCH_RETRY_LIMIT times; only then the plain error with "Try again" (which starts fresh and gives dead transcodes another chance). A stall never
// switches streams. The only fall-back is the FORMAT fall-back (a decode error, or a format error proven by a one-byte probe of the original), each
// stream at most once per attempt; a transcode that fails is dead (with its other resolutions) for this stage and scene. Media that arrives in a
// loading state simply plays.
//
// STREAMS-SPEC (2026-11-15, pieces E1 to E3): the list is the server's, in the server's order, the Direct stream first and found out by playing it; only a decode
// error (3), a "not supported" error (4, a transcode, or the Direct stream when the one-byte probe got media bytes) or a picture-less file moves on, each source at most
// once per walk; a transcode is never retried by a timer; the walk's end is the plain error; a seek inside the buffer makes no request and one outside makes one restart
// (a burst: one at once and one 200 ms after the last seek); caption cues follow the restart's offset; "Try again" reads the scene again first; the handle carries the
// stream list and `chooseStream` (a hand pick turns automatic fallback off for the scene visit). Where this header and the FAILURES text above differ, this paragraph wins.
//
// THE SEAM for the controls: this component owns the element; a controls layer is a `children` of this component (drawn over the
// video, class ts-watch-controls-slot) and reaches the video through the handle (`onHandle`); it listens through `onEvent`.
// `nativeControls={false}` switches the browser's controls off. Sound: the page's SoundState decides (src/player/sound.ts); the
// controls layer calls sound.setMuted / setVolume and this component follows.
import * as React from "react";
import type { PlayableScene, PlayerPhase, SoundState, StreamChoice } from "../player/api";
import { sourceAt } from "../player/streams";
import {
  CONVERTED_LOAD_LIMIT_MS, CONVERTED_LOAD_LIMIT_RESUME_MS, CONVERTED_REQUESTS_BEFORE_DATA, CONVERTED_REQUESTS_PER_LOAD, SEEK_DEBOUNCE_MS,
  convertedPassEndedAtEnd, convertedPlaceSec, createPlayedWitness, createSeekDebounce, inSeekableBuffer, isConvertedChoice, lengthUnknown, playedArrivedSec, withinEndSlack,
} from "../player/converted";
import { BufferingIndicator } from "../ui/Spinner";
import { QuietLine } from "../ui/QuietLine";
import { resolveText, text } from "../ui/text";
import { createFirstFrameGate } from "./firstFrame";

/** D150 / D189 / the app's player (default_player_service.dart firstFrameTimeout; default_player_watch.dart): how long a stream may give no media data
 *  (readyState 0) and no error before an attempt counts as failed: 20 s, 40 s when the load starts at a saved point (startAt above 0). */
export const WATCH_LOAD_LIMIT_MS = CONVERTED_LOAD_LIMIT_MS; // shared with the Reels pool (src/player/converted.ts)
export const WATCH_LOAD_LIMIT_RESUME_MS = CONVERTED_LOAD_LIMIT_RESUME_MS;
/** The app's quiet retries (stream_fallback.dart quietRetryDelays, quietRetryLimit): pauses before retry 1, 2, 3, 4 (the last repeats), and the most retries. */
export const WATCH_RETRY_DELAYS_MS: ReadonlyArray<number> = [5000, 15000, 30000, 60000];
export const WATCH_RETRY_LIMIT = 10;
/** J1: how long the one-byte probe of the original may take before it counts as "no media". */
export const WATCH_PROBE_LIMIT_MS = 10000;
/** S-12 (Stash live.ts: lodash debounce 200 ms, leading edge): after a restart of a live transcode the next restart waits at least this long,
 *  and a burst of seeks collapses into one trailing restart 200 ms after the LAST seek. */
export const WATCH_SEEK_DEBOUNCE_MS = SEEK_DEBOUNCE_MS;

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
  | { readonly type: "stream"; readonly choice: StreamChoice }
  /** E3: the stream list, the marks of failed sources or the manual flag changed (a Quality row reads `streams()`, `failedStreams()`, `streamIndex()` again). */
  | { readonly type: "streams" };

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
  /** Shows (true) the first caption track or hides the shown one. False when the scene has no track. */
  setCaptions(on: boolean): boolean;
  captionsOn(): boolean;
  /** The gear window's caption choice: shows the caption file at `index` (null: none). False when there is no such file or it already failed to load; when the
   *  file fails to load later, the choice goes back to the one that worked and `onFailed` is called. Absent in a stage fake that has one file only. */
  setCaption?(index: number | null, onFailed?: () => void): boolean;
  /** The index of the caption file shown (null: none). */
  captionIndex?(): number | null;
  /** The scene's caption files in track order, as the window names them (the type is read from the track's address when the page did not give it). */
  captionFiles?(): ReadonlyArray<{ readonly language: string; readonly type: string }>;
  /** "Try again" (the plain error line's action): clears the dead transcodes and starts a fresh run from the current position. When the stage was given
   *  `refreshScene` it reads the scene again FIRST (one read, before any stream request: v0.32.0's signed addresses expire, S-24) and uses the new list. */
  retry(): void;
  /** E3 (STREAMS-SPEC S-15/S-16, for the Quality row): the scene's sources in the server's order with the server's labels (`label`, `kind`, `playable`). */
  streams?(): ReadonlyArray<StreamChoice>;
  /** B2 / R2-B1: the converted pass that ended ended at the scene's end (see Stage `passPlayed`); the Loop restart of a converted stream needs it. */
  passPlayed?(): boolean;
  /** B2: the pass that ended without playing fails the source (error line, once). */
  failPass?(): void;
  /** E3: index in `streams()` of the source now loaded or tried (the first playable one before the first load). */
  streamIndex?(): number;
  /** E3: indexes in `streams()` of sources that failed in this visit (shown "failed" in the menu; they stay pickable by hand). */
  failedStreams?(): ReadonlyArray<number>;
  /** E3: true after a hand pick (`chooseStream`): automatic fallback is off for the rest of this scene visit (S-09). Not remembered past the scene (S-16). */
  streamIsManual?(): boolean;
  /** E3 (S-15): plays the source at `index` from the current scene position, keeping the paused state, and turns automatic fallback off for this scene visit.
   *  A transcode loads at `start=<position>`. Ignored for the source already playing, an index out of range and a source that is not playable yet. */
  chooseStream?(index: number): void;
}

/** One caption file of the scene (Stash serves them as WebVTT at `paths.caption` + `?lang=&type=`). */
export interface WatchCaptionTrack { readonly language: string; readonly label: string; readonly url: string; readonly type?: string }

/** The caption type of a track: the page's own, else the `type` in its address (Stash's `?lang=&type=`). */
function captionTypeOf(t: WatchCaptionTrack): string {
  if (t.type !== undefined) return t.type;
  try { return new URL(t.url, typeof document !== "undefined" ? document.baseURI : undefined).searchParams.get("type") ?? ""; } catch { return ""; }
}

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
  /** S-24: reads the scene again for "Try again" (new `sceneStreams`: signed addresses expire); null or a rejection = keep the old list. Called once per "Try again", before any stream request. */
  readonly refreshScene?: () => Promise<PlayableScene | null>;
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
  const refreshRef = React.useRef(props.refreshScene);
  refreshRef.current = props.refreshScene;
  const [ring, setRing] = React.useState(true);
  const [failed, setFailed] = React.useState(false);
  const retryRef = React.useRef<() => void>(() => undefined);
  const captionsRef = React.useRef(props.captions);
  captionsRef.current = props.captions;

  React.useEffect(() => {
    const el = videoRef.current;
    if (el === null) return undefined;
    const cover = coverRef.current;
    const hold = holdRef.current;
    const emit = (e: WatchStageEvent): void => {
      try { onEventRef.current?.(e); } catch { /* a listener never breaks playback */ }
    };
    let streams: ReadonlyArray<StreamChoice> = scene.streams; // the sources (replaced by a fresh list on "Try again", S-24)
    const isPlayable = (i: number): boolean => streams[i] !== undefined && streams[i].playable !== false; // S-04: HLS / DASH are listed, not played yet
    const firstPlayable = (): number => streams.findIndex((_, j) => isPlayable(j));
    let index = Math.max(0, firstPlayable()); // the stream being tried (the first playable one: S-02, the Direct stream when the server lists it first)
    let manual = false;          // S-09: a hand pick turns automatic fallback off for the rest of this scene visit (a new scene = a new stage = false: S-16)
    const failedSet = new Set<number>(); // sources that failed in this visit (the menu's "failed" mark)
    let refreshing = false;      // S-24: a scene read for "Try again" is in flight
    let retrySerial = 0;
    let offsetSec = 0;           // how far a restarted transcode's clock is behind the scene's
    let pendingSeek: number | null = null; // a byte-range stream: seek once its metadata is here
    let phase: WatchStagePhase = "loading";
    let gone = false;
    let everFrame = false;
    let coverKind: "poster" | "hold" = "poster"; // what covers the video while the gate is closed
    let captionIdx: number | null = null; // the caption file shown (null: none)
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
    const seekClock = makeClock();  // S-12: the 200 ms window of the seek debounce (a hidden tab holds it: no request is made while the tab is hidden)
    const clearRetry = (): void => retryClock.clear();
    let stallFrom = 0;           // K2: the position the running stall check measures movement from (the app re-arms it on Play and on a seek)
    let retriesDone = 0;         // quiet retries made since the last first frame / fresh start
    let stopped = false;         // the request is stopped (no source): events of the old request mean nothing and nothing may play
    let lastLoadStart = 0;       // where the last load() asked to start (a stall never moved the clock)
    let endedBySeek = false;     // R5-N2: the user asked for the end of a converted stream (a seek within the end slack): this pass IS an end
    let playedThisLoad = false;  // the current request reached "playing"
    const witness = createPlayedWitness(); // R4-F1: what the current pass actually played (timeupdate / seeking only, never the state at `ended`)
    let resumeAt = 0;            // where a retry starts (a seek made while stopped moves it: J6)
    let userPaused = false;      // J6: the user pressed Pause (and not Play since): a retry loads without playing (the app's reopen keeps the play state, _Reopen.play)
    const deadStreams = new Set<number>(); // J1: transcodes that answered empty or failed: not asked again by this stage (one scene visit); cleared only by an explicit "Try again"
    let loadStarts = 0;          // "loadstart" events of the current load() (a third one = the browser re-requests in a loop)
    let errorSerial = -1;        // the load() whose error was handled (a second error for it = a loop)
    let currentUrl = "";         // the address of the current load()
    let probeEnd: (() => void) | null = null; // cancels the running one-byte probe (and its timer)
    let loopWatch: PerformanceObserver | null = null; // counts the requests for currentUrl (J1's loop cap): until media data for the Direct stream, the whole load for a converted one (R2-F2)
    let loopDataSeen = false;    // media data of the current load arrived (a converted load's watch then switches to its after-data cap)
    let loopAfter = Infinity;    // the most requests for one address after media data (Infinity: the Direct stream's range requests are normal)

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
        for (let i = 0; i < el.textTracks.length; i++) el.textTracks[i].mode = i === captionIdx ? "showing" : "disabled";
      } catch { /* no tracks */ }
      shiftCaptions();
    };

    // S-13 (Stash live.ts): the caption files hold SCENE times, the element's clock is behind the scene's by `offsetSec` after a transcode restart, so every
    // cue is moved to (its own time - offset). The first time a cue is seen its own times are remembered; later shifts start from them (a new offset, a new track load).
    const cueOwn = new WeakMap<object, { s: number; e: number }>();
    const shiftCaptions = (): void => {
      try {
        for (let i = 0; i < el.textTracks.length; i++) {
          const cues = el.textTracks[i].cues;
          if (cues === null) continue;
          for (let k = 0; k < cues.length; k++) {
            const cue = cues[k];
            let own = cueOwn.get(cue);
            if (own === undefined) { own = { s: cue.startTime, e: cue.endTime }; cueOwn.set(cue, own); }
            const e = Math.max(0, own.e - offsetSec);
            const s = Math.min(e, Math.max(0, own.s - offsetSec));
            if (s > cue.endTime) { cue.endTime = e; cue.startTime = s; } else { cue.startTime = s; cue.endTime = e; }
          }
        }
      } catch { /* no tracks, or a cue that cannot be moved */ }
    };
    // A caption file's cues arrive when its track loads (after the mode is set): shift them as they come ("load" does not bubble: capture on the element).
    const onTrackLoad = (): void => shiftCaptions();
    el.addEventListener("load", onTrackLoad, true);

    // S-12 / R2-B2: the seek debounce is the shared one (src/player/converted.ts createSeekDebounce); the clock is this stage's (holds while the tab is hidden).
    const seekDeb = createSeekDebounce({
      schedule: (ms, f) => seekClock.set(ms, f),
      clear: () => seekClock.clear(),
      canRun: () => !gone && !stopped,
      bufferedAt: (t) => bufferedAt(t),
      seekInBuffer: (x) => seekInBuffer(x),
      load: (t) => load(t, !el.paused || phase === "playing"), // one request: the same address with start=<t>; the old connection closes with the new src
    });
    const cancelSeekWindow = (): void => seekDeb.cancel();
    /** Stops the request: nothing can load or play until the next load() (an old start answer or event is ignored). */
    const stopRequest = (): void => {
      loadSerial++;
      stopped = true;
      cancelSeekWindow();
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
    /** Remembers where the user was (a retry or "Try again" starts there) and keeps the frame on screen, before the request is stopped. */
    const rememberPlace = (): void => {
      resumeAt = playedThisLoad ? Math.max(0, positionSec()) : lastLoadStart;
      captureHold(); // J5: a frame on screen stays (the hold canvas) through the pause; stopRequest empties the element
      if (coverKind === "hold") setCover("hold");
    };
    /** An attempt failed (a stall, a loop guard, a network error, a failed quiet retry): stop it, keep the loading look, try the ORIGINAL again after the app's pause (D150).
     *  S-06 / S-21: a TRANSCODE is never retried automatically (it is marked failed, and dead with its other resolutions, when it is the one that failed): only the Direct
     *  stream is retried by the timer; with no Direct stream in the list nothing is left to retry and the plain error shows at once. */
    const failAttempt = (): void => {
      // B1 (review streams-1; S-06, S-21): a converted stream that stalls or trips a loop guard goes straight to the error line: no timer ever leads to another converted request,
      // and a Direct stream that already failed for a format reason (marked failed) is not retried quietly either (the walk got to the converted stream because of it).
      if (!isOriginal(index)) { markFailed(index); rememberPlace(); finalFail(); return; }
      if (failedSet.has(index)) { rememberPlace(); finalFail(); return; }
      rememberPlace();
      if (firstLive() < 0 || !isOriginal(firstLive()) || (manual && !isOriginal(index))) { finalFail(); return; } // S-09: after a hand pick nothing else is requested
      stopRequest();
      scheduleRetry();
    };
    /** The pause before the next quiet retry (or the plain error after the last one). Only the Direct stream is ever retried by a timer (S-06). */
    const scheduleRetry = (): void => {
      if (retriesDone >= WATCH_RETRY_LIMIT) { finalFail(); return; }
      const wait = WATCH_RETRY_DELAYS_MS[Math.min(retriesDone, WATCH_RETRY_DELAYS_MS.length - 1)];
      retriesDone++;
      setPhase("loading");
      retryClock.set(wait, () => {
        if (gone) return;
        const i = firstLive();
        if (i < 0 || !isOriginal(i)) { finalFail(); return; } // no Direct stream to retry: nothing is requested, the plain error shows
        index = i;
        load(resumeAt, !userPaused);
      });
    };

    /** What the stream IS decides (never its position): only the original is the file itself; everything else is a live transcode (or, later, a segmented source). */
    const isOriginal = (i: number): boolean => streams[i]?.kind === "original";
    /** A failed transcode is dead for this stage visit (one scene visit; "Try again" clears the list), with its other resolutions (same kind = same container: mp4, webm, hls ...). The original is never dead. */
    const killStream = (i: number): void => {
      const c = streams[i];
      if (c === undefined || c.kind === "original") return;
      streams.forEach((o, j) => { if (o.kind === c.kind) deadStreams.add(j); });
    };
    /** E3: the source failed (the menu marks it); the stage tells its listeners the marks changed. */
    const markFailed = (i: number): void => {
      if (i < 0 || failedSet.has(i)) return;
      failedSet.add(i);
      emit({ type: "streams" });
    };
    /** First stream of an attempt: the first playable one not dead (-1 when none is left). */
    const firstLive = (): number => streams.findIndex((_, j) => isPlayable(j) && !deadStreams.has(j));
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
      const choice = streams[index];
      if (choice === undefined) return;
      cancelSeekWindow(); // S-12 / S-22: any other load (a fallback, a pick, "Try again") cancels a pending trailing restart; the seek path arms its window after this call
      const src = sourceAt(choice, startAt);
      offsetSec = src.clockOffsetSec;
      pendingSeek = !choice.seekByRestart && startAt > 0 ? startAt : null;
      captureHold();
      const serial = ++loadSerial;
      stopped = false;
      playedThisLoad = false;
      endedBySeek = false;
      witness.reset(Date.now());
      lastLoadStart = startAt;
      setPhase("loading");
      el.src = src.url;
      currentUrl = el.src;
      loadStarts = 0;
      // converted: 2 entries before media data, 3 let through in all (the 4th seen is closed at once: at most 4 requests go out, P2-N1); Direct: 6 before media data, no cap after
      if (isOriginal(index)) watchLoop(currentUrl, 6, Infinity); else watchLoop(currentUrl, CONVERTED_REQUESTS_BEFORE_DATA, CONVERTED_REQUESTS_PER_LOAD);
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
      // S-05 (d) (Stash source-selector.ts:150-169): the browser decoded the sound but not the picture (HEVC in Firefox): a file or a transcode with no video size is
      // treated as "source not supported" (code 4 with media proven, so no probe) and the walk moves on. Not for a segmented source (E5 / E6), and not for a scene the
      // server itself lists without a picture size (an audio-only file: every source would be the same).
      const here = streams[index];
      if (here !== undefined && (here.kind === "original" || here.seekByRestart) && el.videoWidth === 0 && el.videoHeight === 0 && (typeof scene.width === "number" || typeof scene.height === "number")) {
        clearStall();
        if (errorSerial !== loadSerial) {
          errorSerial = loadSerial; // an error event of this same load after this is the browser looping: nothing more is done for it
          markFailed(index);
          killStream(index);
          moveOn();
        }
        return;
      }
      if (userPaused && phase === "loading") setPhase("paused"); // J6: a retry the user had paused shows the play state, not the ring
      mediaDataArrived(); // J4: the stall timer is NOT cleared here: it also ends a stream that gave metadata and then never moves (see the timer in load)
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
    const onTime = (): void => {
      if (stopped) return;
      if (!el.ended) witness.update(el.currentTime, el.playbackRate, Date.now());
      // R5-F1: a converted element that already reads ended holds the DECLARED end (a lying answer): that is no place the user played to
      if (el.ended && isConvertedChoice(streams[index])) return;
      emit({ type: "position", positionSec: positionSec() });
    };
    const onSeeking = (): void => { if (!stopped) witness.seeking(el.currentTime, Date.now()); };
    // R5-F2: a CONVERTED pass that did not play to the scene's end (a lying or early end) is a failed source, not an end: no "ended" reaches the page
    // (it would open the next scene, whose converted stream would start another ffmpeg), no restart, the error line shows once. A Direct stream's end,
    // and every end of a converted pass that did reach the end, is the normal "ended" as before.
    const convertedPassReachedEnd = (): boolean => {
      if (endedBySeek) return true;
      const end = playedArrivedSec(el, witness);
      return playedThisLoad && convertedPassEndedAtEnd(scene.durationSec, end === null ? null : end + offsetSec, lastLoadStart);
    };
    /** The ended state: the phase, and "ended" to the page (autoplay-next, the tracker). */
    const reportEnded = (): void => { setPhase("ended"); emit({ type: "ended" }); };
    /** R5-F1: a converted pass that failed at its end is remembered where it really played to (offset + the witness), and the readout shows that place. */
    const failConvertedPass = (): void => {
      const place = convertedPlaceSec(el, witness, offsetSec);
      markFailed(index); killStream(index); rememberPlace();
      resumeAt = place;
      finalFail();
      emit({ type: "position", positionSec: place });
    };
    const onEnded = (): void => {
      if (stopped) return;
      if (isConvertedChoice(streams[index]) && !convertedPassReachedEnd()) {
        // R5-N3: a scene whose length is not known cannot tell its end from a break: it shows "ended" (the normal look) and NOTHING happens by itself
        // (no "ended" to the page = no autoplay-next, no Loop restart: Controls sees passPlayed() false, no retry); Replay and Next by the user work as usual.
        if (lengthUnknown(scene.durationSec)) { setPhase("ended"); return; }
        failConvertedPass();
        return;
      }
      reportEnded();
    };
    // A seek to the very end (the End key, a click at the bar's end) can end the playback without a separate "ended" reaching us first.
    const onSeeked = (): void => { if (!stopped) witness.seeking(el.currentTime, Date.now()); if (!stopped && el.ended && phase !== "ended") onEnded(); };
    /** The format fall-back (J1; S-05, S-07, S-09): the next playable stream not marked dead, each stream at most once per walk (index only moves forward), at the scene
     *  position reached, playing only if playback was intended (not after a user Pause: v0.32.0 `shouldAutoplay`). After a hand pick (manual) nothing else is tried;
     *  at the end of the list the walk is over: the plain error shows (no timer starts a new walk; "Try again" or a pick does). */
    const moveOn = (): void => {
      const at = !playedThisLoad && el.readyState === 0 && lastLoadStart > 0 ? lastLoadStart : Math.max(0, positionSec());
      let n = index + 1;
      while (n < streams.length && (deadStreams.has(n) || !isPlayable(n))) n++;
      if (!manual && n < streams.length) {
        index = n;
        load(at, !userPaused);
        return;
      }
      resumeAt = at;
      captureHold();
      if (coverKind === "hold") setCover("hold");
      finalFail();
    };
    /** Did the original deliver media bytes? (Range 0-0: a 404, any HTTP failure, a network error, an empty answer, or an HTML / JSON answer such as a login page says no.
     *  Called for the original only, never for a transcode: it would start ffmpeg.) */
    const probeOriginal = async (url: string): Promise<"media" | "missing" | "none"> => {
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
        if (got) return "media";
        return r.status === 404 || r.status === 410 ? "missing" : "none"; // refine-fix-1 item 1: a missing file is not transient
      } catch { return "none"; } finally { window.clearTimeout(timer); }
    };
    const stopProbe = (): void => { if (probeEnd !== null) { const f = probeEnd; probeEnd = null; f(); } };
    // Firefox's loop on an empty 200 fires no event the stage can count (measured: no loadstart, no error, one "progress" per 350 ms, thousands
    // of requests), but every request of it is a resource-timing entry for the address. Until media data arrives: more than 2 entries for a
    // transcode's address (6 for the original, whose range requests and one-byte probe are legitimate) is a loop: the request is stopped until the
    // next scheduled retry and the transcode is dead. A browser that does fire "loadstart" again and again is caught by onLoadStart below.
    const stopLoopWatch = (): void => { if (loopWatch !== null) { try { loopWatch.disconnect(); } catch { /* none */ } loopWatch = null; } };
    /** R2-F2: media data arrived. The Direct stream's watch ends here (its range requests are normal); a converted load's watch stays on with its after-data cap. */
    const mediaDataArrived = (): void => {
      loopDataSeen = true;
      if (loopAfter === Infinity) stopLoopWatch();
    };
    const watchLoop = (url: string, limit: number, limitAfterData: number): void => {
      stopLoopWatch();
      loopDataSeen = false;
      loopAfter = limitAfterData;
      if (typeof PerformanceObserver === "undefined") return;
      let seen = 0;
      try {
        const obs = new PerformanceObserver((list) => {
          for (const e of list.getEntries()) {
            if (e.name !== url || ++seen <= (loopDataSeen ? loopAfter : limit)) continue;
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
      const code = el.error !== null && el.error !== undefined ? el.error.code : 0; // 1 aborted, 2 network, 3 decode, 4 not supported (a 404 and an empty body too); 0 = none given: read as 4
      if (!isOriginal(index)) {
        // S-05 / S-06: a transcode (at any position) moves on only for code 3 or 4; it is dead with its other resolutions either way. Code 1 or 2 stops: no other stream, no automatic retry.
        markFailed(index);
        killStream(index);
        if (code === 1 || code === 2) { rememberPlace(); finalFail(); return; }
        moveOn();
        return;
      }
      if (code === 3) { markFailed(index); moveOn(); return; } // MEDIA_ERR_DECODE: data arrived and cannot be decoded
      if (code === 1 || code === 2) { failAttempt(); return; } // aborted / network: the Direct stream alone is retried quietly (S-06)
      // Code 4 (no supported source) is what a 404 and an undecodable file both give: ask the original for one byte to tell them apart.
      void probeOriginal(currentUrl).then((answer) => {
        if (gone || stopped || serial !== loadSerial) return;
        if (answer === "media") { markFailed(index); moveOn(); }
        else if (answer === "missing") { rememberPlace(); finalFail(); } // 404 / 410: the file is gone, the plain error shows at once (no 470 s of quiet retries)
        else failAttempt();
      });
    };
    const events: ReadonlyArray<readonly [string, () => void]> = [
      ["loadstart", onLoadStart], ["loadedmetadata", onMeta], ["playing", onPlaying], ["pause", onPause],
      ["waiting", onWaiting], ["timeupdate", onTime], ["ended", onEnded], ["seeking", onSeeking], ["seeked", onSeeked], ["error", onError],
    ];
    for (const [n, f] of events) el.addEventListener(n, f);
    // The hidden-tab rule (see makeClock): both clocks stop while the tab is hidden and resume with their remaining time when it is shown.
    const onVisibility = (): void => {
      if (gone) return;
      if (isHidden()) { stallClock.pause(); retryClock.pause(); seekClock.pause(); } else { stallClock.resume(); retryClock.resume(); seekClock.resume(); }
    };
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisibility);

    // ---- seeking a live transcode (S-10 to S-13; Stash live.ts) ----
    /** S-11: element time of the scene time `t` when it lies inside a buffered range of the element (null: outside, or not before the restart's own start). */
    const bufferedAt = (t: number): number | null => {
      const x = t - offsetSec;
      if (x < 0) return null;
      return inSeekableBuffer(el, x) ? x : null; // P2-B1: buffered AND seekable (Chromium reports seekable [0, 0] on a converted stream: the seek is a restart)
    };
    const seekInBuffer = (x: number): void => {
      try { el.currentTime = x; } catch { /* no metadata yet */ }
      if (el.readyState !== 0 && !userPaused) armStall(false, x);
    };
    /** S-11: a target inside the buffered part is a plain seek (no request); S-12: otherwise one restart at once, then at most one trailing restart 200 ms after the LAST
     *  seek of the burst (the window also starts after the trailing restart, so two restarts are never closer than 200 ms). The rule is the shared `seekDeb`. */
    const seekTranscode = (to: number): void => seekDeb.seek(to);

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
        const choice = streams[index];
        const toEnd = choice !== undefined && choice.seekByRestart && isConvertedChoice(choice) && withinEndSlack(scene.durationSec, to);
        if (!toEnd) endedBySeek = false; // any other seek leaves the "end" the user asked for
        if (choice !== undefined && choice.seekByRestart && isConvertedChoice(choice) && withinEndSlack(scene.durationSec, to)) {
          // R5-N2: the user asked for the END of a converted stream (the End key, a click at the end of the bar): that is the end, no request. The pass counts
          // as an end (Loop restarts from 0 as a normal pass, autoplay-next advances once: the user asked for it); the playing request is left as it is.
          cancelSeekWindow();
          clearStall();
          endedBySeek = true;
          el.pause();
          emit({ type: "position", positionSec: Math.min(to, scene.durationSec as number) });
          reportEnded(); // last: Loop (Controls) answers the phase with a seek to 0 at once
        } else if (choice !== undefined && choice.seekByRestart) seekTranscode(to);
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
        captionIdx = on ? 0 : null;
        applyCaptions();
        return true;
      },
      captionsOn: () => captionIdx !== null,
      captionIndex: () => captionIdx,
      captionFiles: () => (captionsRef.current ?? []).map((t) => ({ language: t.language, type: captionTypeOf(t) })),
      setCaption: (index, onFailed) => {
        if (index === null) { captionIdx = null; applyCaptions(); return true; }
        if (index < 0 || index >= el.textTracks.length) return false;
        const node = el.querySelectorAll("track")[index];
        if (node !== undefined && node.readyState === 3) return false; // this file already failed to load (HTMLTrackElement.ERROR)
        const before = captionIdx;
        captionIdx = index;
        applyCaptions();
        if (node !== undefined) {
          // a file that fails to load: the choice goes back to what worked, and the caller says so
          const bad = (): void => {
            node.removeEventListener("load", ok);
            if (captionIdx === index) { captionIdx = before; applyCaptions(); }
            if (onFailed !== undefined) onFailed();
          };
          const ok = (): void => { node.removeEventListener("error", bad); };
          node.addEventListener("error", bad, { once: true });
          node.addEventListener("load", ok, { once: true });
        }
        return true;
      },
      retry: () => {
        const refresh = refreshRef.current;
        if (streams.length === 0 && refresh === undefined) return;
        if (refreshing) return; // one scene read at a time
        clearRetry();
        cancelSeekWindow();
        deadStreams.clear(); // an explicit "Try again" gives every stream another chance; the automatic retries never do
        failedSet.clear();
        userPaused = false;  // K8: "Try again" is an explicit Play: a quiet retry after it autoplays
        retriesDone = 0;
        errorSerial = -1;
        const from = stopped ? resumeAt : Math.max(0, positionSec());
        const go = (): void => {
          // a new walk from the top; after a hand pick (manual) the picked source is tried again and nothing else (S-09)
          const i = manual && streams[index] !== undefined && isPlayable(index) ? index : firstPlayable();
          emit({ type: "streams" });
          if (i < 0) { resumeAt = from; finalFail(); return; }
          index = i;
          setFailed(false);
          load(from, true);
        };
        if (refresh === undefined) { go(); return; }
        // S-24: v0.32.0's signed addresses expire (4 h): read the scene again before any stream request. The request in flight (if any) is stopped first (S-20).
        refreshing = true;
        const serial = ++retrySerial;
        resumeAt = from;
        captureHold();
        if (coverKind === "hold") setCover("hold");
        stopRequest();
        setFailed(false);
        setPhase("loading");
        let read: Promise<PlayableScene | null>;
        try { read = refresh(); } catch { read = Promise.resolve(null); }
        void read.then((s) => s, () => null).then((fresh) => {
          refreshing = false;
          if (gone || serial !== retrySerial) return;
          if (fresh !== null && fresh.streams.length > 0) streams = fresh.streams;
          go();
        });
      },
      streams: () => streams,
      // R2-B1 (replaces B2's "moved 1 s"): did the converted pass that just ended end AT THE SCENE'S END (within max(1.5 s, 2 %) of the length from the scene data, shared rule
      // `convertedPassEndedAtEnd`)? The Loop restart of a converted stream asks. A scene with an unknown length (null or 0) never restarts a converted stream.
      passPlayed: () => convertedPassReachedEnd(),
      failPass: () => { if (gone || stopped) return; failConvertedPass(); },
      streamIndex: () => index,
      failedStreams: () => Array.from(failedSet),
      streamIsManual: () => manual,
      chooseStream: (i) => {
        if (gone || i < 0 || i >= streams.length || !isPlayable(i) || refreshing) return;
        if (i === index && !stopped) return; // the source already loaded: nothing to do
        // S-15: keep the scene position and the paused state; S-09: automatic fallback is off for the rest of this scene visit; S-16: nothing is remembered past this stage.
        const from = stopped ? resumeAt : Math.max(0, positionSec());
        const wasPaused = userPaused || (!stopped && el.paused && phase !== "loading" && phase !== "buffering");
        clearRetry();
        manual = true;
        deadStreams.delete(i);
        failedSet.delete(i);
        index = i;
        retriesDone = 0;
        errorSerial = -1;
        userPaused = wasPaused;
        setFailed(false);
        load(from, !wasPaused);
        emit({ type: "streams" });
      },
    };
    retryRef.current = handle.retry;
    onHandleRef.current?.(handle);

    if (firstPlayable() < 0) {
      finalFail(); // no source, or none the plugin can play yet: nothing is requested
    } else {
      load(startSec, true);
    }

    return () => {
      gone = true;
      retrySerial++;
      cancelSeekWindow(); // S-22: leaving cancels the pending trailing restart, the retry timer, the probe and the stall clock; the element is emptied below
      el.removeEventListener("load", onTrackLoad, true);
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
        <div className="ts-watch-vbox" data-testid="watch-vbox">{/* the box Stash's panel finds by id (bridge.ts): holds the video and no canvas, so its Filters tab styles the video */}
          <video ref={videoRef} className="ts-watch-video" controls={nativeControls} playsInline preload="auto" data-testid="watch-video">
            {tracks.map((t) => <track key={t.language + t.url} kind="subtitles" srcLang={t.language} label={t.label} src={t.url} />)}
          </video>
        </div>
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
