/**
 * PL-02: the pools of video elements (rule B-PLAYER). Implements `createReelsPlayerPool` and `createPreviewPool` of
 * src/player/api.ts with the same signatures; imports only types from it (INTERFACES-CORE S1).
 *
 * Reels and the full-screen pager: three elements reused by page (slot = page mod 3, ReelsPoolPolicy.slotFor; app
 * reels_pool_policy.dart 33, 64), one method per Reels effect (reels_effects.dart), answers as PlayerEvent.
 * Feed and Home previews: a small pool of muted elements, one playing at a time (D68).
 *
 * Rules, with their sources (the test writer's list is in the hand-back):
 *  P1  At most 3 elements for Reels, made lazily, never re-created (R-004, R-176; api.ts rules). Previews: at most
 *      `maxElements`, clamped to 1..3 (FS-133).
 *  P2  A page that loses its element releases it: pause, src removed, load() (plan row PL-02; element.ts). This closes
 *      the HTTP request: for a Stash live transcode that is how the cancel reaches Stash (its ffmpeg sees the closed
 *      connection and stops).
 *  P3  Preload next videos (R-145, PD-20; ScreenSettings.preloadNext, constant 1 "Normal"): 0 Off = one live element,
 *      no neighbour preload; 1 Normal and 2 More = the target and its neighbours within one page (Reels has no "More"
 *      beyond three elements: R-144 caps live players at 3).
 *  P4  A preload pass: the target first, then the neighbour in the swipe direction, then the other (forwardFirst,
 *      reels_players.dart 585-602); at most 2 NEW element loads of preload steps at once across passes; a step that
 *      joins a load of the same scene already running takes no place (R-141, R-142, reels_prepare_permits.dart). A newer
 *      pass makes the older pass's waiting steps stale. A step whose page is no longer within one page of the newest
 *      target (or the settled page) is skipped (the controller's wantsPreload, R-141, packet R15).
 *  P5  A pre-cache step two or more pages from the settled page gets no element (R-139, D84.12): only its scene is
 *      loaded into a small cache (6 scenes), so its element opens without waiting for the server when it is next.
 *      No media bytes are fetched for it (B-PLAYER: the app's byte counts are dropped; the browser decides).
 *  P6  Each prepare first loads the scene with a 15 s limit (R-147); a load over 15 s gives up (logged, R-148).
 *  P7  Read-ahead (R-153, R-154; X-106): the settled reel loads with preload "auto"; a held neighbour loads with "auto"
 *      until it can play through, then is held with "metadata" (the browser stops reading ahead where it supports it).
 *  P8  Converted streams cost the server CPU (STREAMS-SPEC S-30, S-31, S-20, S-23; E7): a live transcode is loaded ONLY
 *      for the settled page, never for the page a swipe heads to or a neighbour; any other slot holding one is emptied
 *      (P2), and settling on a new reel empties the previous reel's converted stream first. At most one converted request
 *      is open in the pool: a converted load first empties every other slot that holds one. Never requested for a
 *      pre-cache step (P5) or with preload Off beyond the current reel.
 *  P9  Streams are tried in PL-01's order (decision G-2; S-05 to S-09): on a media error of the source in use, the next
 *      one NOT DEAD is loaded at the scene position reached (a transcode by restart with a start time, A-13b); the index
 *      only moves forward and each source is asked at most once per walk. What moves on: code 3, code 4 on a converted
 *      stream, code 4 on the Direct stream only when a one-byte probe got media bytes, audio only at `loadedmetadata`.
 *      What does not: code 1 or 2, a 404 on the Direct stream (the probe got no bytes). A failed converted stream is dead
 *      for the visit with the others of its format (Stage's killStream) and is never asked again by a timer. The
 *      settled slot gets the quiet retry (D150, R-158, R-159) for the DIRECT stream only (5 / 15 / 30 / 60 s, at most
 *      10); it never clears dead sources. A swipe back to a failed reel (a new settle) retries the Direct stream once,
 *      or, when the reel has no Direct stream, walks its converted sources once more (R-160). Retry count resets when
 *      playing (R-161). The loop guards of S-08 apply: a 3rd `loadstart` for one load, more than 2 resource entries for
 *      one converted address (6 for the Direct stream) before media data, a 2nd error for one load.
 *  P10 Positions and lengths are on the scene's clock: element time + the transcode's start offset; the length is
 *      always PlayableScene.durationSec (A-13b; api.ts rules).
 *  P11 Loop (R-163): repeat-one by default. A byte-range source loops natively; a transcode never uses the native loop
 *      (it would restart at its start offset): at its end it is restarted at 0. With loop off the end is reported (R-164).
 *  P12 Sound: only the current reel's element is ever unmuted; every other element is paused and muted before the
 *      current one is unmuted (B5). Volume 0 = muted (R-070). Before the user's first gesture the element stays muted
 *      (SoundState.view().unlocked). Starting is SoundState.tryPlay (PL-03): a refused start is never an error.
 *      Previews are always muted unless the user unmutes that card (D68, FS-146); a card that stops being the playing one
 *      is muted again.
 *  P13 Stale work never reaches an element: every prepare carries the slot's assignment generation and the pool's work
 *      counter (D17 fix 5); stopAndClearAll / releaseAll / dispose bump the counter and abort scene loads.
 *  P14 Seek: byte-range = currentTime; transcode = inside the buffered window: currentTime, else a restart with
 *      sourceAt(choice, t), at most one restart per 200 ms with the last target kept (the add-on's RELOAD_DEBOUNCE_MS).
 *
 * Memory per Reels pool: 3 elements, 3 slot records, a scene cache of at most 6 PlayableScene objects, one permit
 * queue (at most the waiting steps of the passes in flight, 3 each), the listener set. Nothing grows with swipes.
 */

import type { Logger, Platform, RequestOptions, Result, ToastyError, Unsubscribe } from "../core/api";
import type {
  PlayableScene, PlayerEvent, PlayerPhase, PrepareStep, PreviewHandle, PreviewPool, PreviewRequest, QuietRetry,
  ReelsPlayerPool, ReelsPoolDeps, ReelsPoolOptions, SoundState, SoundStateView, StreamChoice,
} from "./api";
import { sourceAt } from "./streams";
import {
  CONVERTED_REQUESTS_BEFORE_DATA, CONVERTED_REQUESTS_PER_LOAD, SEEK_DEBOUNCE_MS, convertedPassEndedAtEnd, convertedPlaceSec, createPlayedWitness, isConvertedChoice, lengthUnknown, createSeekDebounce, inSeekableBuffer, loadLimitMs, playedArrivedSec,
} from "./converted";
import type { PlayedWitness, SeekDebounce } from "./converted";
import {
  HAVE_CURRENT_DATA, HAVE_FUTURE_DATA, MEDIA_ERR_ABORTED, MEDIA_ERR_DECODE, MEDIA_ERR_NETWORK, MEDIA_ERR_SRC_NOT_SUPPORTED, PooledVideo,
  bufferedAheadSec,
} from "./element";
import type { MediaSignal } from "./element";

/** ReelsPoolPolicy.poolSize (reels_pool_policy.dart 33). */
export const REELS_POOL_SIZE = 3;
/** ReelsPoolPolicy.sceneLoadTimeout (reels_pool_policy.dart 57). */
export const SCENE_LOAD_TIMEOUT_MS = 15_000;
/** ReelsPlayers.parallelPrepares (reels_players.dart 305). */
export const PARALLEL_PREPARES = 2;
/** How long a prepare waits for the first frame before it gives up its place (the element keeps loading). */
export const PREPARE_WAIT_MS = 20_000;
/** Position events while playing: about 4 a second (api.ts PlayerEvent "position"). */
export const POSITION_INTERVAL_MS = 240;
/** One transcode restart per this many ms while seeking (add-on PlayerPool.ts RELOAD_DEBOUNCE_MS). */
export const RESTART_DEBOUNCE_MS = SEEK_DEBOUNCE_MS; // the stage's rule, shared (src/player/converted.ts)
/** Scenes kept loaded for pre-cache steps and swipes back. */
export const SCENE_CACHE_SIZE = 6;
/** Seconds buffered ahead after which a held neighbour is switched to preload "metadata". */
export const HELD_AHEAD_SEC = 4;
/** How long the one-byte probe of the Direct stream may take (the watch stage's WATCH_PROBE_LIMIT_MS). */
export const PROBE_LIMIT_MS = 10_000;
/** Resource entries for one address before media data that count as a loop (S-08): converted, Direct. */
export const LOOP_LIMIT_CONVERTED = CONVERTED_REQUESTS_BEFORE_DATA;
/** R2-F2 / P2-N1: resource entries for one converted address let through in a whole load (after media data too); the 4th seen stops the load, but it is already out: at most 4 requests per load. */
export const CAP_CONVERTED_PER_LOAD = CONVERTED_REQUESTS_PER_LOAD;
export const LOOP_LIMIT_DIRECT = 6;
/** FS-133: never more preview elements than three. */
export const PREVIEW_MAX_ELEMENTS = 3;

function mod3(page: number): number {
  // Kotlin `pageIndex % 3` keeps the sign: page -1 has no slot (reels_pool_policy.dart 62-64).
  return page < 0 || !Number.isInteger(page) ? -1 : page % REELS_POOL_SIZE;
}

function mediaError(message: string, code: number | null, sceneId: string): ToastyError {
  const reason = code === MEDIA_ERR_DECODE ? "decode" : code === MEDIA_ERR_ABORTED ? "aborted" : "source";
  return Object.freeze({ kind: "media" as const, message, mediaReason: reason, operation: "play scene " + sceneId });
}

function plainError(kind: ToastyError["kind"], message: string, sceneId: string): ToastyError {
  return Object.freeze({ kind, message, operation: "load scene " + sceneId });
}

// ---------------------------------------------------------------------------------------------------------------------
// The places of preload steps (reels_prepare_permits.dart)
// ---------------------------------------------------------------------------------------------------------------------

class Permits {
  private held = 0;
  private waiting: Array<() => void> = [];
  constructor(private readonly max: number) {}
  async take(stale: () => boolean): Promise<boolean> {
    while (this.held >= this.max) {
      if (stale()) return false;
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    }
    if (stale()) return false;
    this.held++;
    return true;
  }
  give(): void {
    this.held = Math.max(0, this.held - 1);
    const w = this.waiting.shift();
    if (w) w();
  }
  wakeAll(): void {
    const ws = this.waiting;
    this.waiting = [];
    for (const w of ws) w();
  }
  heldNow(): number {
    return this.held;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Reels / pager pool
// ---------------------------------------------------------------------------------------------------------------------

interface Opening {
  readonly gen: number;
  readonly promise: Promise<boolean>;
}

interface Slot {
  readonly index: number;
  video: PooledVideo | null;
  page: number | null;
  sceneId: string | null;
  scene: PlayableScene | null;
  /** Generation of the assignment (page, scene); bumped on every reassignment and clear. */
  gen: number;
  /** Index into scene.streams of the source loaded; -1 when none. */
  streamIdx: number;
  /** Seconds the element's clock is behind the scene's clock (transcode start). */
  offsetSec: number;
  /** Token of the loaded source (PooledVideo.token) when a source is loaded. */
  token: number;
  /** A frame of the loaded source is available. */
  ready: boolean;
  firstFrameSent: boolean;
  failed: boolean;
  phase: PlayerPhase;
  repeat: boolean;
  speed: number;
  wantPlay: boolean;
  /** A byte-range start to apply once metadata is known (reopen at a position). */
  pendingStartSec: number;
  opening: Opening | null;
  readyWaiters: Array<(ok: boolean) => void>;
  loadAbort: AbortController | null;
  lastPositionAt: number;
  lastPositionSec: number;
  /** The seek debounce of this slot (the stage's rule, shared: createSeekDebounce) and its timer. */
  seekDeb: SeekDebounce | null;
  seekTimer: number | null;
  /** The load limit's timer (R2-F1): no media data when it fires = the attempt failed. */
  loadTimer: number | null;
  /** R4-N2: the load limit's callback and its remaining time while the tab is hidden (no limit runs while the document is hidden, as on the stage). */
  loadFire: (() => void) | null;
  loadLeft: number;
  loadSince: number;
  /** Media data of the current load arrived; a converted load's request watch then uses `watchAfter`. */
  watchData: boolean;
  watchAfter: number;
  /** The quiet retry is scheduled for this slot. */
  retrying: boolean;
  /** The settled reel failed because its scene could not be read: the connectivity error kind, else null. */
  unread: "offline" | "timeout" | null;
  /** Reconnects that already asked for this scene again (retryUnread): at most UNREAD_RECONNECT_LIMIT. */
  reconnects: number;
  /** The loaded source has played (a parked reel is set again with preload "metadata", P7). */
  played: boolean;
  /** R4-F1: what the current converted pass actually played (timeupdate / seeking only; never the state at `ended`). */
  witness: PlayedWitness;
  /** Indexes of streams that failed in this visit of the scene (P9): a failed converted stream is dead with the others
   *  of its format, the Direct stream is dead only for the walk it failed in. Cleared on a new scene, and by a walk that
   *  an explicit return to a reel without a Direct stream starts. */
  dead: Set<number>;
  /** The pool's settle serial (`settleSerial`) for which a walk of this slot was started: a failed settled reel whose
   *  serial differs was swiped away from and back, so its return is an explicit retry (P9). */
  walkedFor: number;
  /** `PooledVideo.token` whose error was handled (a 2nd error for one load is the browser looping, S-08). */
  errorToken: number;
  /** Counts `loadStream` calls on this slot: a scene read that finds it changed knows another path already loaded a source. */
  loadSeq: number;
  /** `loadstart` events of the current load (a third one is a loop, S-08). */
  loadStarts: number;
  /** Counts resource entries for the loaded address until media data arrives (S-08). */
  loopWatch: PerformanceObserver | null;
  /** Ends the running one-byte probe of the Direct stream. */
  probeEnd: (() => void) | null;
  onLoadStart: (() => void) | null;
}

/** An unreachable server's return asks for the unread scene at once, this many times per scene; then only the quiet timer does. */
const UNREAD_RECONNECT_LIMIT = 3;

export function createReelsPlayerPool(deps: ReelsPoolDeps, initial: ReelsPoolOptions): ReelsPlayerPool {
  const { platform, sound, retry } = deps;
  const log: Logger = platform.log;
  const listeners = new Set<(e: PlayerEvent) => void>();
  const containers = new Map<number, HTMLElement>();
  const sceneCache = new Map<string, PlayableScene>();
  const sceneLoads = new Map<string, Promise<Result<PlayableScene | null>>>();
  const permits = new Permits(PARALLEL_PREPARES);
  let opts: ReelsPoolOptions = { preloadNext: initial.preloadNext, repeatOne: initial.repeatOne };
  let work = 0;
  let pass = 0;
  let newestEpoch = Number.NEGATIVE_INFINITY;
  /** The settled page (prepareSettled or play). */
  let current: number | null = null;
  /** The page the newest preload pass heads to. */
  let target: number | null = null;
  /** +1 forward, -1 backward: the direction of the last move. */
  let direction = 1;
  let outputVolume = (() => {
    const v = sound.view();
    return v.muted ? 0 : v.volume;
  })();
  let disposed = false;
  let elementsMade = 0;
  /** Bumped each time a page becomes the settled one (prepareSettled or play on a new page): a failed reel is retried
   *  by an explicit return only once per settle (P9). */
  let settleSerial = 0;

  const slots: Slot[] = [0, 1, 2].map((index) => ({
    index, video: null, page: null, sceneId: null, scene: null, gen: 0, streamIdx: -1, offsetSec: 0, token: -1,
    ready: false, firstFrameSent: false, failed: false, phase: "idle" as PlayerPhase, repeat: initial.repeatOne, speed: 1,
    wantPlay: false, pendingStartSec: 0, opening: null, readyWaiters: [], loadAbort: null, lastPositionAt: 0,
    lastPositionSec: 0, seekDeb: null, seekTimer: null, loadTimer: null, loadFire: null, loadLeft: 0, loadSince: 0, watchData: false, watchAfter: Infinity, retrying: false, unread: null, reconnects: 0, played: false, witness: createPlayedWitness(),
    dead: new Set<number>(), walkedFor: -1, errorToken: -1, loadSeq: 0, loadStarts: 0, loopWatch: null, probeEnd: null, onLoadStart: null,
  }));

  function emit(e: PlayerEvent): void {
    for (const l of [...listeners]) {
      try {
        l(e);
      } catch (err) {
        log.warn("[toasty] player event listener threw", err instanceof Error ? err.message : String(err));
      }
    }
  }

  const unsubscribeSound = sound.subscribe((v: SoundStateView) => {
    if (disposed) return;
    applySoundToCurrent();
    emit({ type: "sound", state: v });
  });

  function setPhase(s: Slot, phase: PlayerPhase): void {
    if (s.phase === phase) return;
    s.phase = phase;
    if (s.page !== null && s.sceneId !== null) emit({ type: "phase", page: s.page, sceneId: s.sceneId, phase });
  }

  function videoOf(s: Slot): PooledVideo {
    if (s.video) return s.video;
    if (elementsMade >= REELS_POOL_SIZE) throw new Error("[toasty] reels pool: element cap reached");
    elementsMade++;
    const v = new PooledVideo(deps.createVideo(), "reels-" + s.index, (sig, tok) => onSignal(s, sig, tok));
    s.video = v;
    v.el.setAttribute("data-slot", String(s.index));
    // S-08: a third `loadstart` for one load is the browser requesting the source again and again (PooledVideo does not
    // deliver this event; the pool listens itself, once per element).
    s.onLoadStart = (): void => {
      if (disposed || v.source() === null) return;
      if (++s.loadStarts <= 2) return; // a late event of the previous request may add one; the third is a loop
      loopTripped(s);
    };
    v.el.addEventListener("loadstart", s.onLoadStart);
    return v;
  }

  /** What the stream IS decides (its kind, never its position): only the original is the file itself. */
  function isDirectAt(s: Slot, i: number): boolean {
    const c = s.scene && i >= 0 ? s.scene.streams[i] : undefined;
    return c !== undefined && c.kind === "original";
  }

  /** The Direct stream of the scene (the only source a timer retries); -1 when the list has none. */
  function directIndex(s: Slot): number {
    const sc = s.scene;
    if (!sc) return -1;
    return sc.streams.findIndex((c) => c.kind === "original" && c.playable !== false);
  }

  /** A failed converted stream is dead for the visit with the others of its format (Stage's killStream); the Direct
   *  stream is dead only for the walk it failed in (a timer or an explicit return still tries it). */
  function killStream(s: Slot, i: number): void {
    const sc = s.scene;
    const c = sc ? sc.streams[i] : undefined;
    if (!sc || c === undefined) return;
    if (c.kind === "original") {
      s.dead.add(i);
      return;
    }
    sc.streams.forEach((o, j) => {
      if (o.kind === c.kind) s.dead.add(j);
    });
  }

  function stopObserver(s: Slot): void {
    if (s.loopWatch !== null) {
      try {
        s.loopWatch.disconnect();
      } catch {
        /* none */
      }
      s.loopWatch = null;
    }
  }

  function stopLoadTimer(s: Slot): void {
    if (s.loadTimer !== null) platform.scheduler.clearTimeout(s.loadTimer);
    s.loadTimer = null;
    s.loadFire = null;
  }
  // R4-N2 (mirrors the stage's makeClock): no load limit runs while the document is hidden. A limit set while hidden starts when the tab is shown;
  // a running one is paused with its remaining time and resumes with it. Hiding and showing adds no request.
  const docHidden = (): boolean => typeof document !== "undefined" && document.visibilityState === "hidden";
  function startLoadTimer(s: Slot, ms: number, f: () => void): void {
    stopLoadTimer(s);
    s.loadFire = f;
    s.loadLeft = ms;
    if (docHidden()) return;
    s.loadSince = platform.clock.nowMs();
    s.loadTimer = platform.scheduler.setTimeout(() => { const fire = s.loadFire; s.loadTimer = null; s.loadFire = null; if (fire !== null) fire(); }, ms);
  }
  const onDocVisibility = (): void => {
    if (disposed) return;
    for (const s of slots) {
      if (s.loadFire === null) continue;
      if (docHidden()) {
        if (s.loadTimer !== null) {
          platform.scheduler.clearTimeout(s.loadTimer);
          s.loadTimer = null;
          s.loadLeft = Math.max(0, s.loadLeft - (platform.clock.nowMs() - s.loadSince));
        }
      } else if (s.loadTimer === null) {
        s.loadSince = platform.clock.nowMs();
        s.loadTimer = platform.scheduler.setTimeout(() => { const fire = s.loadFire; s.loadTimer = null; s.loadFire = null; if (fire !== null) fire(); }, s.loadLeft);
      }
    }
  };
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", onDocVisibility);

  /** Ends everything that watches the load: the request counter and the load limit's timer. */
  function stopWatch(s: Slot): void {
    stopObserver(s);
    stopLoadTimer(s);
  }

  /** R2-F1 / R2-F2: media data of the current load arrived. The load limit is over; the Direct stream's request watch ends (its range
   *  requests are normal), a converted load's watch stays on with its after-data cap. */
  function mediaData(s: Slot): void {
    stopLoadTimer(s);
    s.watchData = true;
    if (s.watchAfter === Infinity) stopObserver(s);
  }

  /** R2-F1: the load limit (the stage's WATCH_LOAD_LIMIT_MS, shared): no media data in time. A converted stream is closed and failed, no
   *  timer; the Direct stream is closed and handed to the quiet retry (Stage armStall -> failAttempt). */
  function armLoadLimit(s: Slot, startSec: number, tok: number): void {
    stopLoadTimer(s);
    startLoadTimer(s, loadLimitMs(startSec), () => {
      if (disposed || s.token !== tok || s.page === null || s.sceneId === null || !s.scene || s.streamIdx < 0) return;
      if (s.video && s.video.el.readyState !== 0) return; // media data is here after all
      const at = sceneSec(s);
      log.warn("[toasty] stream load limit", { sceneId: s.sceneId, stream: s.scene.streams[s.streamIdx]?.label ?? null });
      const converted = !isDirectAt(s, s.streamIdx);
      if (converted) killStream(s, s.streamIdx);
      stopSource(s, at);
      failSlot(s, mediaError("stream gave no data in time", null, s.sceneId), at, !converted);
    });
  }

  function stopProbe(s: Slot): void {
    if (s.probeEnd !== null) {
      const f = s.probeEnd;
      s.probeEnd = null;
      f();
    }
  }

  /** S-08: until media data arrives, more than `limit` resource entries for the loaded address are a loop (2 for a converted
   *  stream; 6 for the Direct stream, whose range requests and one-byte probe are legitimate). Firefox on an empty 200 fires no
   *  event the pool can count, but every request is a resource-timing entry. */
  function watchLoop(s: Slot, url: string, limit: number, limitAfterData: number, tok: number): void {
    stopObserver(s);
    s.watchData = false;
    s.watchAfter = limitAfterData;
    if (typeof PerformanceObserver === "undefined") return;
    let seen = 0;
    try {
      const obs = new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          if (e.name !== url || ++seen <= (s.watchData ? s.watchAfter : limit)) continue;
          const afterData = s.watchData;
          stopWatch(s);
          if (disposed || s.token !== tok) return;
          loopTripped(s, afterData);
          return;
        }
      });
      obs.observe({ type: "resource" });
      s.loopWatch = obs;
    } catch {
      /* a browser without resource timing */
    }
  }

  /** Did the Direct stream deliver media bytes? (Range 0-0: a 404, any HTTP failure, a network error, an empty answer or an
   *  HTML / JSON answer such as a login page says no.) Direct stream only: asked of a converted address it would start ffmpeg. */
  function probeDirect(s: Slot, url: string): Promise<boolean> {
    stopProbe(s);
    if (typeof fetch !== "function" || typeof AbortController !== "function") return Promise.resolve(true);
    const ctrl = new AbortController();
    const timer = platform.scheduler.setTimeout(() => ctrl.abort(), PROBE_LIMIT_MS);
    s.probeEnd = () => {
      platform.scheduler.clearTimeout(timer);
      ctrl.abort();
    };
    return (async (): Promise<boolean> => {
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
      } catch {
        return false;
      } finally {
        platform.scheduler.clearTimeout(timer);
      }
    })();
  }

  /** Stops the request of the slot (no source stays); the position reached is kept for a retry. */
  function stopSource(s: Slot, at: number): void {
    stopWatch(s);
    stopProbe(s);
    cancelRestart(s);
    s.lastPositionSec = at;
    if (s.video) s.video.empty();
    s.token = -1;
    s.streamIdx = -1;
    s.offsetSec = 0;
    s.ready = false;
  }

  /** S-08: the browser is looping on one source. It is stopped; a converted one is dead; the Direct stream is left to the
   *  quiet retry (a timer never asks a converted stream again). */
  function loopTripped(s: Slot, afterData = false): void {
    if (disposed || s.page === null || s.sceneId === null || !s.scene || s.streamIdx < 0) return;
    const at = sceneSec(s);
    log.warn("[toasty] stream loop stopped", { sceneId: s.sceneId, stream: s.scene.streams[s.streamIdx]?.label ?? null });
    // Stage's failAttempt (review streams-1 B1): a converted stream that trips a guard goes straight to failed, no timer; a
    // Direct stream that loops is left to the quiet retry (it did not fail for a format reason).
    const converted = !isDirectAt(s, s.streamIdx);
    if (converted) killStream(s, s.streamIdx);
    stopSource(s, at);
    // R2-F2: the cap after media data (a converted address asked a 4th time in one load) is a network error.
    failSlot(s, mediaError("stream loop stopped", afterData ? MEDIA_ERR_NETWORK : null, s.sceneId), at, !converted);
  }

  function isTranscode(s: Slot): boolean {
    const c = s.scene && s.streamIdx >= 0 ? s.scene.streams[s.streamIdx] : null;
    return isConvertedChoice(c); // R5-N4: the one check shared with the stage (by kind)
  }

  function sceneSec(s: Slot): number {
    const el = s.video?.el;
    if (!el || s.streamIdx < 0) return s.lastPositionSec;
    const t = s.offsetSec + (Number.isFinite(el.currentTime) ? el.currentTime : 0);
    return t;
  }

  /** Is a converted stream allowed for `page` now (P8, S-30)? Only the settled reel: never the page a swipe heads to, never a
   *  neighbour. A reel whose first source is converted is prepared with its scene data only; its stream starts when it settles. */
  function transcodeAllowed(page: number): boolean {
    return current !== null && page === current;
  }

  /** P7: "auto" for the settled page, the page the swipe heads to and the next one in the swipe direction (it must
   *  start at once); "metadata" for any other (the browser loads the first frame and stops reading; measured). */
  function preloadFor(page: number): "auto" | "metadata" {
    if (page === current || page === target) return "auto";
    const from = current ?? target;
    return from !== null && page === from + direction ? "auto" : "metadata";
  }

  /**
   * P7: a reel the user swiped past keeps its frame and position for a swipe back, but its element must not keep
   * downloading. Neither browser stops reading for a played element on a change of `preload` (measured: Chromium
   * halves the rate, Firefox ignores it), so its source is set again at the position reached with preload "metadata":
   * the old request is closed, the new one reads the first frame there and stops. Converted streams are emptied by P8
   * instead.
   */
  function park(s: Slot): void {
    if (!s.played || s.page === null || s.streamIdx < 0 || isTranscode(s)) return;
    const at = sceneSec(s);
    loadStream(s, s.streamIdx, at);
  }

  /** Whether preparing `page` is still useful (P4: the controller's wantsPreload). */
  function wanted(page: number): boolean {
    if (page === current) return true;
    const from = target ?? current;
    return from === null || Math.abs(page - from) <= 1;
  }

  // ---- placing the element in the page -------------------------------------------------------------------------

  function placeElement(s: Slot): void {
    if (!s.video || s.page === null) return;
    const c = containers.get(s.page);
    if (c && s.video.el.parentNode !== c) c.appendChild(s.video.el);
  }

  // ---- release ---------------------------------------------------------------------------------------------------

  /** The waiting trailing seek restart (and the window) of the slot is dropped: leaving, settling elsewhere, another load, dispose. */
  function cancelRestart(s: Slot): void {
    if (s.seekDeb !== null) s.seekDeb.cancel();
    if (s.seekTimer !== null) platform.scheduler.clearTimeout(s.seekTimer);
    s.seekTimer = null;
  }

  /** The shared seek debounce (src/player/converted.ts) of one slot; the pool's timer is the platform scheduler. */
  // Accepted difference (item 6): unlike the stage's clock, this window does not hold while the tab is hidden. The cost is at most one
  // trailing restart, which the user asked for with the last seek of the burst.
  function seekDebounceOf(s: Slot): SeekDebounce {
    if (s.seekDeb !== null) return s.seekDeb;
    s.seekDeb = createSeekDebounce({
      schedule: (ms, f) => {
        if (s.seekTimer !== null) platform.scheduler.clearTimeout(s.seekTimer);
        s.seekTimer = platform.scheduler.setTimeout(() => {
          s.seekTimer = null;
          f();
        }, ms);
      },
      clear: () => {
        if (s.seekTimer !== null) platform.scheduler.clearTimeout(s.seekTimer);
        s.seekTimer = null;
      },
      canRun: () => !disposed && s.streamIdx >= 0 && s.video !== null,
      bufferedAt: (t) => {
        const local = t - s.offsetSec;
        return s.video !== null && local >= 0 && inSeekableBuffer(s.video.el, local) ? local : null; // P2-B1: buffered AND seekable
      },
      seekInBuffer: (x) => {
        if (s.video !== null) s.video.el.currentTime = x;
      },
      load: (t) => {
        const wasPlaying = (s.video !== null && !s.video.el.paused) || s.wantPlay;
        loadStream(s, s.streamIdx, t); // a load cancels the debounce; the shared code arms the window again right after
        s.wantPlay = wasPlaying && s.page === current;
      },
    });
    return s.seekDeb;
  }

  function settleWaiters(s: Slot, ok: boolean): void {
    const ws = s.readyWaiters;
    s.readyWaiters = [];
    for (const w of ws) w(ok);
  }

  /** Empties the element of `s` (P2); the assignment stays unless `forget`. Either way a prepare still running for
   *  the slot is cancelled (the generation changes, P13). */
  function emptySlot(s: Slot, forget: boolean): void {
    s.gen++;
    cancelRestart(s);
    stopWatch(s);
    stopProbe(s);
    if (s.retrying) retry.cancel(s.index);
    s.retrying = false;
    if (s.loadAbort && forget) s.loadAbort.abort();
    if (forget) s.loadAbort = null;
    if (s.video) {
      s.lastPositionSec = s.streamIdx >= 0 ? sceneSec(s) : s.lastPositionSec;
      s.video.empty();
    }
    s.token = -1;
    s.streamIdx = -1;
    s.offsetSec = 0;
    s.ready = false;
    s.wantPlay = false;
    s.pendingStartSec = 0;
    settleWaiters(s, false);
    s.opening = null;
    setPhase(s, "idle");
    if (forget) {
      s.page = null;
      s.sceneId = null;
      s.scene = null;
      s.failed = false;
      s.unread = null;
      s.reconnects = 0;
      s.firstFrameSent = false;
      s.lastPositionSec = 0;
      s.dead.clear();
      s.walkedFor = -1;
      s.errorToken = -1;
      if (s.video) s.video.detach();
    }
  }

  // ---- loading a source ------------------------------------------------------------------------------------------

  function loadStream(s: Slot, idx: number, startSec: number): void {
    const scene = s.scene;
    if (!scene || idx < 0 || idx >= scene.streams.length) return;
    const choice: StreamChoice = scene.streams[idx];
    const src = sourceAt(choice, startSec);
    const v = videoOf(s);
    if (choice.seekByRestart) {
      // S-31 / S-20: at most one converted request open in the pool. Any other slot that holds one is emptied first (the
      // settled reel is the only one that may ask for one, so this is a net under P8).
      for (const o of slots) if (o !== s && o.streamIdx >= 0 && isTranscode(o)) emptySlot(o, false);
    }
    stopWatch(s);
    stopProbe(s);
    cancelRestart(s); // any other load (a walk, a retry, a return) drops a waiting trailing seek restart; the seek path arms its window after this call
    s.loadSeq++;
    s.loadStarts = 0;
    s.played = false;
    s.witness.reset(platform.clock.nowMs());
    s.streamIdx = idx;
    s.offsetSec = src.clockOffsetSec;
    s.pendingStartSec = choice.seekByRestart ? 0 : Math.max(0, startSec);
    s.ready = false;
    s.failed = false;
    s.unread = null;
    s.reconnects = 0;
    s.token = v.setSource(src.url, s.page === null ? "metadata" : preloadFor(s.page));
    // P11: a transcode never loops natively.
    v.el.loop = s.repeat && !choice.seekByRestart;
    v.el.defaultPlaybackRate = s.speed;
    v.el.playbackRate = s.speed;
    placeElement(s);
    setPhase(s, "loading");
    if (s.page !== null && s.page === current) s.walkedFor = settleSerial;
    // converted: 2 entries before media data, 3 let through in all (the 4th seen is closed at once: at most 4 requests go out, P2-N1); Direct: 6 before media data, no cap after.
    if (choice.kind === "original") watchLoop(s, v.el.src || src.url, LOOP_LIMIT_DIRECT, Infinity, s.token);
    else watchLoop(s, v.el.src || src.url, LOOP_LIMIT_CONVERTED, CAP_CONVERTED_PER_LOAD, s.token);
    armLoadLimit(s, startSec, s.token); // R2-F1: the stage's load limit
  }

  function pickStart(s: Slot, from: number): number {
    // The first stream at or after `from` whose kind is allowed for this page now (P8). -1: none allowed yet.
    const scene = s.scene;
    if (!scene || s.page === null) return -1;
    for (let i = from; i < scene.streams.length; i++) {
      // A stream that failed in this visit is not asked again by a walk (P9, S-07).
      if (s.dead.has(i)) continue;
      if (scene.streams[i].playable === false) continue; // S-04: HLS / DASH are in the list but not played yet (E5 / E6)
      if (!scene.streams[i].seekByRestart || transcodeAllowed(s.page)) return i;
      return -1; // a transcode that is not allowed now: wait (the order of PL-01 is kept, never skipped)
    }
    return -1;
  }

  // ---- media signals ---------------------------------------------------------------------------------------------

  function onSignal(s: Slot, sig: MediaSignal, tok: number): void {
    if (disposed || tok !== s.token || s.page === null || s.sceneId === null) return;
    const el = s.video!.el;
    switch (sig) {
      case "loadedmetadata": {
        // S-05 (d): the browser decoded the sound but not the picture (HEVC in Firefox): a Direct or converted source with no
        // video size is code 4 with media proven, so no probe: the walk moves on. Not for a scene the server itself lists
        // without a picture size (an audio-only file: every source would be the same).
        const here = s.scene && s.streamIdx >= 0 ? s.scene.streams[s.streamIdx] : undefined;
        if (here !== undefined && (here.kind === "original" || here.seekByRestart) && el.videoWidth === 0 && el.videoHeight === 0
          && s.scene !== null && (s.scene.width !== null || s.scene.height !== null)) {
          stopWatch(s);
          if (s.errorToken !== s.token) {
            s.errorToken = s.token; // an error event of this same load after this is the browser looping
            const at = sceneSec(s);
            killStream(s, s.streamIdx);
            walkOn(s, at, "no picture in the source", MEDIA_ERR_SRC_NOT_SUPPORTED);
          }
          return;
        }
        mediaData(s); // media data is here: the load limit is over, the loop guard switches to its after-data cap (converted) or ends (Direct)
        if (s.pendingStartSec > 0) {
          const d = Number.isFinite(el.duration) ? el.duration : Infinity;
          el.currentTime = Math.min(s.pendingStartSec, Math.max(0, d - 0.5));
          s.pendingStartSec = 0;
        }
        return;
      }
      case "loadeddata":
      case "canplay":
        mediaData(s);
        if (el.readyState >= HAVE_CURRENT_DATA && !s.ready) {
          s.ready = true;
          if (!s.firstFrameSent) {
            s.firstFrameSent = true;
            emit({ type: "first_frame", page: s.page, sceneId: s.sceneId });
          }
          if (el.paused) setPhase(s, "ready");
          settleWaiters(s, true);
        }
        if (s.wantPlay && s.page === current && el.paused) startPlaying(s);
        holdIfEnough(s);
        return;
      case "canplaythrough":
      case "progress":
        holdIfEnough(s);
        return;
      case "playing":
        mediaData(s);
        s.played = true;
        s.failed = false;
        if (s.retrying) {
          s.retrying = false;
        }
        retry.reset(s.index);
        setPhase(s, "playing");
        return;
      case "pause":
        if (s.phase === "playing" || s.phase === "buffering") setPhase(s, "paused");
        return;
      case "waiting":
      case "stalled":
        if (!el.paused && el.readyState < HAVE_FUTURE_DATA) setPhase(s, "buffering");
        return;
      case "seeking":
        s.witness.seeking(el.currentTime, platform.clock.nowMs());
        return;
      case "seeked":
        s.witness.seeking(el.currentTime, platform.clock.nowMs());
        if (!el.paused && el.readyState >= HAVE_FUTURE_DATA) setPhase(s, "playing");
        return;
      case "timeupdate": {
        if (!el.ended) s.witness.update(el.currentTime, el.playbackRate, platform.clock.nowMs());
        if (s.page !== current || el.paused || (el.ended && isTranscode(s))) return; // R5-F1: an ended converted element holds the declared end, no place played
        const now = platform.clock.nowMs();
        if (now - s.lastPositionAt < POSITION_INTERVAL_MS) return;
        s.lastPositionAt = now;
        const pos = sceneSec(s);
        s.lastPositionSec = pos;
        const dur = s.scene?.durationSec ?? null;
        emit({ type: "position", page: s.page, sceneId: s.sceneId, positionMs: Math.round(pos * 1000),
          durationMs: dur === null ? null : Math.round(dur * 1000) });
        return;
      }
      case "ended":
        onEnded(s);
        return;
      case "error":
        onError(s);
        return;
    }
  }

  /** P7: a held neighbour that can play through stops reading ahead. */
  function holdIfEnough(s: Slot): void {
    if (!s.video || s.page === null || s.page === current || !s.ready) return;
    const el = s.video.el;
    if (el.preload !== "auto") return;
    if (el.readyState >= HAVE_FUTURE_DATA && bufferedAheadSec(el) >= HELD_AHEAD_SEC) s.video.setPreload("metadata");
  }

  function onEnded(s: Slot): void {
    if (s.page === null || s.sceneId === null) return;
    // R5-F2: a CONVERTED pass that did not play to the scene's END (the stage's rule `convertedPassEndedAtEnd`, fed by what PLAYED: R4-F1) is a failed
    // source whether or not the reel repeats: no "ended" reaches the controller (auto-advance would open the next reel and another converted request),
    // no restart; closed, dead with its format, failed, no timer. An unknown scene length counts as not at the end.
    if (isTranscode(s)) {
      const end = s.video ? playedArrivedSec(s.video.el, s.witness) : null;
      const atEnd = s.played && convertedPassEndedAtEnd(s.scene?.durationSec, end === null ? null : end + s.offsetSec, s.offsetSec);
      if (!atEnd) {
        // R5-N3: a scene whose length is unknown cannot tell its end from a break: the normal "ended" look, nothing by itself (no "ended" to the controller =
        // no auto-advance, no repeat restart, no retry). The user's own swipe / replay works as usual.
        if (lengthUnknown(s.scene?.durationSec)) { setPhase(s, "ended"); return; }
        if (s.scene && s.streamIdx >= 0) {
          // R5-F1: remember where the pass really played to (offset + the witness), never the element's position (a lying end reads the declared end there)
          const at = s.video ? convertedPlaceSec(s.video.el, s.witness, s.offsetSec) : s.offsetSec;
          killStream(s, s.streamIdx);
          stopSource(s, at);
          failSlot(s, mediaError("stream ended early", null, s.sceneId), at, false);
        }
        return;
      }
      if (s.repeat) {
        // Repeating (P11, S-14): ONE request restarts the transcode at 0 (never `el.loop`).
        const wasCurrent = s.page === current;
        loadStream(s, s.streamIdx, 0);
        s.wantPlay = wasCurrent;
        return;
      }
    } else if (s.repeat) {
      return;
    }
    setPhase(s, "ended");
    emit({ type: "ended", page: s.page, sceneId: s.sceneId });
  }

  function onError(s: Slot): void {
    const el = s.video!.el;
    const code = el.error ? el.error.code : null;
    const msg = el.error && el.error.message ? el.error.message : "media error " + String(code);
    const scene = s.scene;
    if (!scene || s.page === null || s.sceneId === null) return;
    stopLoadTimer(s); // an error answers the load (the stage's onError clears its stall clock): a probe or a walk follows, the limit must not fire in between
    const at = s.streamIdx >= 0 ? sceneSec(s) : s.lastPositionSec;
    log.warn("[toasty] stream failed", { sceneId: s.sceneId, stream: scene.streams[s.streamIdx]?.label ?? null, code });
    if (s.errorToken === s.token) {
      // S-08: a second error for the same load is the browser looping on it: stop it, no walk.
      loopTripped(s);
      return;
    }
    s.errorToken = s.token;
    const i = s.streamIdx;
    if (!isDirectAt(s, i)) {
      // S-05 / S-06 / S-07: a converted stream is dead with its format either way. Code 1 or 2 stops: no other stream and no
      // timer (Stash makes no automatic retry of a transcode). Code 3 or 4 moves on.
      killStream(s, i);
      if (code === MEDIA_ERR_ABORTED || code === MEDIA_ERR_NETWORK) {
        failSlot(s, mediaError(msg, code, s.sceneId), at, false);
        return;
      }
      walkOn(s, at, msg, code);
      return;
    }
    // The Direct stream. Code 3: media arrived and cannot be decoded, move on. Code 1 or 2: no move on, the quiet retry of
    // the Direct stream alone. Code 4 is what a 404 and an undecodable file both give: one byte tells them apart (S-05 c, S-06).
    if (code === MEDIA_ERR_DECODE) {
      s.dead.add(i);
      walkOn(s, at, msg, code);
      return;
    }
    if (code === MEDIA_ERR_ABORTED || code === MEDIA_ERR_NETWORK || nextAlive(s, i + 1) < 0) {
      // Nothing to move on to: the probe would change nothing, so it is not made (one request fewer on a missing file).
      failSlot(s, mediaError(msg, code, s.sceneId), at, true);
      return;
    }
    const tok = s.token;
    const gen = s.gen;
    void probeDirect(s, s.video!.el.src || s.video!.source() || "").then((delivered) => {
      if (disposed || s.gen !== gen || s.token !== tok || s.page === null || s.sceneId === null) return;
      s.probeEnd = null;
      if (delivered) {
        s.dead.add(i);
        walkOn(s, at, msg, code);
      } else {
        failSlot(s, mediaError(msg, code, s.sceneId!), at, true);
      }
    });
  }

  /** The first source after `from` that is not dead and playable (-1: none). */
  function nextAlive(s: Slot, from: number): number {
    const scene = s.scene;
    if (!scene) return -1;
    for (let i = from; i < scene.streams.length; i++) {
      if (s.dead.has(i) || scene.streams[i].playable === false) continue; // S-04, S-07
      return i;
    }
    return -1;
  }

  /** The format fall-back (S-05, S-07): the next source not dead, at the scene position reached; the index only moves
   *  forward. A converted source that the page may not ask for now is not a failure: the page is simply not prepared, and its
   *  stream starts when it settles. At the end of the list the walk is over: the slot fails (only the Direct stream is retried). */
  function walkOn(s: Slot, at: number, msg: string, code: number | null): void {
    if (s.page === null || s.sceneId === null || !s.scene) return;
    const el = s.video ? s.video.el : null;
    const i = nextAlive(s, s.streamIdx + 1);
    if (i >= 0) {
      if (s.scene.streams[i].seekByRestart && !transcodeAllowed(s.page)) {
        s.lastPositionSec = at;
        emptySlot(s, false);
        return;
      }
      const wasPlaying = s.wantPlay || (el !== null && !el.paused) || s.phase === "playing" || s.phase === "buffering";
      loadStream(s, i, at);
      s.wantPlay = wasPlaying && s.page === current;
      return;
    }
    failSlot(s, mediaError(msg, code, s.sceneId), at, true);
  }

  /** `retryDirect`: the Direct stream may be retried by the quiet timer (S-06): never a converted one. */
  function failSlot(s: Slot, error: ToastyError, at: number, retryDirect: boolean): void {
    if (s.page === null || s.sceneId === null) return;
    stopLoadTimer(s); // the attempt ended (an error, a guard): the load limit of it means nothing now
    s.failed = true;
    s.ready = false;
    s.lastPositionSec = at;
    settleWaiters(s, false);
    setPhase(s, "failed");
    const settled = s.page === current;
    // A slot without a scene because the server could not be reached (offline, timeout) reads the scene again on the timer. Any other
    // unread scene (not found, an error answer) gets no timer and the event says `retrying: false`; a swipe back reads it again. A scene without a Direct stream gets
    // no timer either (the reel is retried by an explicit return, once).
    // A Direct stream that already failed for a format reason (it is in `dead`: the walk got to the converted sources because of
    // it) is not retried quietly either (Stage's failAttempt).
    s.unread = s.scene === null && (error.kind === "offline" || error.kind === "timeout") ? error.kind : null;
    let timer = settled && retryDirect
      && (s.scene === null ? s.unread !== null : directIndex(s) >= 0 && !s.dead.has(directIndex(s)));
    if (timer) {
      const gen = s.gen;
      s.retrying = true;
      const scheduled = retry.schedule(s.index, () => {
        if (disposed || s.gen !== gen || !s.failed) return;
        s.retrying = false;
        if (s.scene === null) rereadScene(s);
        else reopenDirect(s, s.page === current);
      });
      // Q2: after the 10th try nothing is scheduled, so the flag must not say a retry is coming.
      if (scheduled === false) {
        s.retrying = false;
        timer = false;
      }
    }
    emit({ type: "failed", page: s.page, sceneId: s.sceneId, error, retrying: timer });
  }

  /** The scene of the settled, failed reel is read again (one request); what was wanted (play or pause) stays as it is. */
  function rereadScene(s: Slot): void {
    if (s.page === null || s.page !== current || s.sceneId === null || s.opening !== null) return;
    s.walkedFor = -1;
    void prepare(s.page, s.sceneId);
  }

  /** R-160 (quiet retry): the Direct stream again at the last position. A converted source is never asked by a timer and
   *  nothing dead is cleared. */
  function reopenDirect(s: Slot, play: boolean): void {
    if (!s.scene || s.page === null) return;
    const idx = directIndex(s);
    if (idx < 0) return;
    loadStream(s, idx, s.lastPositionSec);
    s.wantPlay = play;
  }

  /** R-160 (an explicit return: a swipe back to a failed reel, a new settle): a reel with a Direct stream retries the Direct
   *  stream (dead sources stay dead); one with none walks its converted sources once more, each at most once. */
  function reopen(s: Slot, play: boolean): void {
    if (!s.scene || s.page === null) return;
    if (directIndex(s) >= 0) {
      reopenDirect(s, play);
      return;
    }
    s.dead.clear();
    const idx = pickStart(s, 0);
    if (idx < 0) return;
    loadStream(s, idx, s.lastPositionSec);
    s.wantPlay = play;
  }

  // ---- playing ---------------------------------------------------------------------------------------------------

  /** P12: every element but the current one is paused and muted; the current one gets the sound rule. */
  function silenceOthers(keep: Slot | null): void {
    for (const o of slots) {
      if (o === keep || !o.video) continue;
      const el = o.video.el;
      el.muted = true;
      if (!el.paused) el.pause();
      o.wantPlay = false;
    }
  }

  function applySoundToCurrent(): void {
    if (current === null) return;
    const s = slots[mod3(current)];
    if (!s || !s.video || s.page !== current) return;
    const el = s.video.el;
    const v = sound.view();
    const audible = outputVolume > 0 && v.unlocked;
    if (audible) {
      silenceOthers(s);
      el.volume = Math.min(1, Math.max(0, outputVolume));
    }
    el.muted = !audible;
  }

  function startPlaying(s: Slot): void {
    const v = s.video;
    if (!v || disposed) return;
    const tok = s.token;
    const gen = s.gen;
    silenceOthers(s);
    v.setPreload("auto");
    v.el.playbackRate = s.speed;
    applySoundToCurrent();
    s.wantPlay = false;
    sound.tryPlay(v.el).then((r) => {
      if (disposed || s.gen !== gen || s.token !== tok) return;
      if (r === "failed") {
        log.warn("[toasty] play did not start", { sceneId: s.sceneId });
        if (!s.failed && s.phase !== "failed") setPhase(s, "paused");
      }
    }, (err: unknown) => {
      // SoundState.tryPlay never rejects (api.ts); kept so a broken implementation is logged, not thrown.
      log.warn("[toasty] tryPlay rejected", err instanceof Error ? err.message : String(err));
    });
  }

  // ---- scenes ----------------------------------------------------------------------------------------------------

  function remember(scene: PlayableScene): void {
    sceneCache.delete(scene.id);
    sceneCache.set(scene.id, scene);
    while (sceneCache.size > SCENE_CACHE_SIZE) {
      const oldest = sceneCache.keys().next().value as string;
      sceneCache.delete(oldest);
    }
  }

  function loadSceneLimited(sceneId: string, signal: AbortSignal | undefined): Promise<Result<PlayableScene | null>> {
    const have = sceneCache.get(sceneId);
    if (have) {
      remember(have);
      return Promise.resolve({ ok: true, value: have });
    }
    const running = sceneLoads.get(sceneId);
    if (running) return running;
    const ro: RequestOptions = { timeoutMs: SCENE_LOAD_TIMEOUT_MS };
    if (signal) ro.signal = signal;
    const p = new Promise<Result<PlayableScene | null>>((resolve) => {
      const timer = platform.scheduler.setTimeout(() => {
        resolve({ ok: false, error: plainError("timeout", "scene load over 15 s", sceneId) });
      }, SCENE_LOAD_TIMEOUT_MS);
      let call: Promise<Result<PlayableScene | null>>;
      try {
        call = deps.loadScene(sceneId, ro);
      } catch (e) {
        call = Promise.resolve({ ok: false, error: plainError("unknown", e instanceof Error ? e.message : String(e), sceneId) });
      }
      call.then((r) => {
        platform.scheduler.clearTimeout(timer);
        if (r.ok && r.value) remember(r.value);
        resolve(r);
      }, (e: unknown) => {
        platform.scheduler.clearTimeout(timer);
        resolve({ ok: false, error: plainError("unknown", e instanceof Error ? e.message : String(e), sceneId) });
      });
    });
    sceneLoads.set(sceneId, p);
    void p.then(() => {
      if (sceneLoads.get(sceneId) === p) sceneLoads.delete(sceneId);
    });
    return p;
  }

  // ---- prepare ---------------------------------------------------------------------------------------------------

  function waitReady(s: Slot): Promise<boolean> {
    if (s.ready) return Promise.resolve(true);
    if (s.failed) return Promise.resolve(false);
    return new Promise<boolean>((resolve) => {
      const timer = platform.scheduler.setTimeout(() => {
        const i = s.readyWaiters.indexOf(done);
        if (i >= 0) s.readyWaiters.splice(i, 1);
        resolve(false);
      }, PREPARE_WAIT_MS);
      function done(ok: boolean): void {
        platform.scheduler.clearTimeout(timer);
        resolve(ok);
      }
      s.readyWaiters.push(done);
    });
  }

  /**
   * Loads `sceneId` paused into the slot of `page`. Resolves true once a frame is available. A second call for the
   * scene the slot is already opening joins that open (R-142). A slot whose open failed is opened again.
   */
  function prepare(page: number, sceneId: string): Promise<boolean> {
    const idx = mod3(page);
    if (idx < 0 || disposed) return Promise.resolve(false);
    const s = slots[idx];
    if (s.page === page && s.sceneId === sceneId && !s.failed) {
      if (s.opening) return s.opening.promise;
      if (s.ready) return Promise.resolve(true);
      if (s.streamIdx >= 0) return waitReady(s);
    }
    // P9 / S-32: a failed reel is opened again only by its own settle (a swipe back to it, once per settle). A preload pass
    // never retries a failed neighbour, and a second call for the same settle never starts a second walk.
    let explicit = false;
    if (s.page === page && s.sceneId === sceneId && s.failed) {
      if (page !== current || s.walkedFor === settleSerial) return Promise.resolve(false);
      explicit = true;
    }
    if (page === current) s.walkedFor = settleSerial;
    if (s.page !== page || s.sceneId !== sceneId) {
      emptySlot(s, true);
      s.page = page;
      s.sceneId = sceneId;
      s.repeat = opts.repeatOne;
    } else {
      // Same scene, no source (stopped, failed or never started): keep the position.
      cancelRestart(s);
      if (s.retrying) retry.cancel(s.index);
      s.retrying = false;
    }
    const gen = s.gen;
    const seqAtStart = s.loadSeq;
    const myWork = work;
    const abort = typeof AbortController === "function" ? new AbortController() : null;
    s.loadAbort = abort;
    const promise = (async (): Promise<boolean> => {
      const r = await loadSceneLimited(sceneId, abort?.signal);
      if (disposed || s.gen !== gen || work !== myWork) return false;
      s.loadAbort = null;
      if (!r.ok) {
        if (r.error.kind === "timeout") log.info("[toasty] reels scene load timed out", { sceneId });
        else log.warn("[toasty] reels scene load failed", { sceneId, kind: r.error.kind });
        if (page === current && r.error.kind !== "cancelled") failSlot(s, r.error, s.lastPositionSec, true);
        return false;
      }
      const scene = r.value;
      if (!scene) {
        if (page === current) failSlot(s, plainError("not_found", "scene not found", sceneId), 0, true);
        return false;
      }
      s.scene = scene;
      if (scene.streams.length === 0) {
        failSlot(s, mediaError("no playable stream", null, sceneId), 0, true);
        return false;
      }
      // One settle asks a given source at most once (S-30 to S-32): when `play` already loaded this slot (the scene was cached on
      // it, so play did not wait for this read) the slot has a source for this generation, and this open only waits for it.
      if (s.loadSeq !== seqAtStart) return waitReady(s);
      let first = -1;
      if (explicit && directIndex(s) >= 0) {
        first = directIndex(s); // an explicit return: the Direct stream again, dead converted sources stay dead
      } else {
        if (explicit) s.dead.clear(); // no Direct stream: the converted sources are walked once more, each at most once
        first = pickStart(s, 0);
      }
      if (first < 0) {
        // P8: a converted stream not allowed for this page yet. When nothing at all is left to try, the settled reel fails.
        if (page === current && nextAlive(s, 0) < 0) failSlot(s, mediaError("no playable stream", null, sceneId), s.lastPositionSec, false);
        return false;
      }
      loadStream(s, first, s.lastPositionSec);
      return waitReady(s);
    })();
    const opening: Opening = { gen, promise };
    s.opening = opening;
    void promise.then(() => {
      if (s.opening === opening) s.opening = null;
    });
    return promise;
  }

  /** Steps in start order: the target, then the neighbour in the swipe direction, then the other (P4). */
  function forwardFirst(steps: ReadonlyArray<PrepareStep>): PrepareStep[] {
    let tgt: number | null = null;
    for (const st of steps) if (!st.preCache) tgt = st.page;
    const from = tgt ?? current ?? 0;
    const back = tgt !== null && current !== null && tgt < current;
    const rank = (st: PrepareStep): number => (!st.preCache ? 0 : (st.page > from) !== back ? 1 : 2);
    return [...steps].sort((a, b) => rank(a) - rank(b));
  }

  /** P8 and P3: empties slots that may not hold what they hold now. */
  function enforceLimits(): void {
    for (const s of slots) {
      if (s.page === null || s.streamIdx < 0) continue;
      if (opts.preloadNext === 0 && s.page !== current && s.page !== target) {
        emptySlot(s, false);
        continue;
      }
      if (isTranscode(s) && !transcodeAllowed(s.page)) emptySlot(s, false);
    }
  }

  // ---- the interface -----------------------------------------------------------------------------------------------

  const pool: ReelsPlayerPool = {
    slotFor: (page) => mod3(page),

    attach(page, container) {
      if (disposed) return () => undefined;
      containers.set(page, container);
      const s = slots[mod3(page)];
      if (s && s.page === page) placeElement(s);
      return () => {
        if (containers.get(page) === container) containers.delete(page);
        const sl = slots[mod3(page)];
        if (sl && sl.video && sl.video.el.parentNode === container) container.removeChild(sl.video.el);
      };
    },

    preload(epoch, steps) {
      if (disposed) return;
      if (epoch < newestEpoch) {
        emit({ type: "preload_finished", epoch });
        return;
      }
      newestEpoch = epoch;
      const myPass = ++pass;
      const myWork = work;
      permits.wakeAll();
      for (const st of steps) {
        if (!st.preCache) {
          if (target !== null && st.page !== target) direction = st.page > target ? 1 : -1;
          else if (current !== null && st.page !== current) direction = st.page > current ? 1 : -1;
          target = st.page;
        }
      }
      enforceLimits();
      const stale = (): boolean => disposed || work !== myWork || pass !== myPass;
      // P3: Off = nothing ahead (only the settled reel, by prepareSettled).
      const order = opts.preloadNext === 0 ? forwardFirst(steps).filter((st) => !st.preCache) : forwardFirst(steps);
      let next = 0;
      const worker = async (): Promise<void> => {
        while (next < order.length) {
          const st = order[next++];
          if (stale()) return;
          if (!wanted(st.page)) continue;
          // P5: two or more away from the settled reel: the scene only, no element.
          if (st.preCache && current !== null && Math.abs(st.page - current) > 1) {
            const r = await loadSceneLimited(st.sceneId, undefined);
            if (!stale() && r.ok && r.value) emit({ type: "prepared", epoch, page: st.page, sceneId: st.sceneId, preCache: true, held: false });
            continue;
          }
          const s = slots[mod3(st.page)];
          const joins = !!s && s.page === st.page && s.sceneId === st.sceneId && (s.opening !== null || s.ready);
          if (!joins && !(await permits.take(stale))) return;
          let ok = false;
          try {
            ok = await prepare(st.page, st.sceneId);
          } finally {
            if (!joins) permits.give();
          }
          if (ok && !stale() && s && s.page === st.page && s.sceneId === st.sceneId) {
            emit({ type: "prepared", epoch, page: st.page, sceneId: st.sceneId, preCache: st.preCache });
          }
        }
      };
      void Promise.all([worker(), worker()]).then(() => {
        if (!disposed) emit({ type: "preload_finished", epoch });
      });
    },

    prepareSettled(epoch, page, sceneId) {
      if (disposed) return;
      if (epoch > newestEpoch) newestEpoch = epoch;
      if (current !== null && page !== current) direction = page > current ? 1 : -1;
      if (current !== page) settleSerial++; // a new settle: a failed reel opens again once (P9)
      current = page;
      target = page;
      const s = slots[mod3(page)];
      if (s && s.video && s.page === page) s.video.setPreload("auto");
      enforceLimits();
      void prepare(page, sceneId).then((ok) => {
        if (disposed) return;
        if (ok && s && s.page === page && s.sceneId === sceneId) {
          emit({ type: "prepared", epoch, page, sceneId, preCache: false });
        }
        emit({ type: "settle_prepare_finished", epoch });
      });
    },

    play(page) {
      if (disposed) return;
      if (current !== null && page !== current) direction = page > current ? 1 : -1;
      if (current !== page) settleSerial++; // a new settle: a failed reel opens again once (P9)
      current = page;
      if (target === null) target = page;
      const s = slots[mod3(page)];
      silenceOthers(s ?? null);
      enforceLimits();
      for (const o of slots) {
        if (o === s || !o.video || o.page === null || o.streamIdx < 0) continue;
        if (o.played) park(o);
        else if (preloadFor(o.page) === "auto") o.video.setPreload("auto");
        else holdIfEnough(o);
      }
      if (!s || s.page !== page) return; // nothing loaded for this page yet: prepareSettled will bring it
      if (s.failed) {
        // R-160: a swipe back to a failed reel opens it again at once, ONCE per settle (P9, S-32): when this settle already
        // walked the reel (the walk failed, the quiet timer owns the Direct retry) a second play asks for nothing.
        // A reel whose scene was never read has no stream to reopen here: the wish to play is kept for the read (retry or settle).
        if (s.walkedFor === settleSerial || !s.scene) {
          s.wantPlay = true;
          return;
        }
        if (s.retrying) retry.cancel(s.index);
        s.retrying = false;
        s.walkedFor = settleSerial;
        reopen(s, true);
        return;
      }
      if (s.streamIdx < 0) {
        // Stopped or emptied (P3, P8): load again at the last position; a walk that was held back goes on where it was
        // (sources that failed stay dead, P9).
        if (s.scene) {
          const idx = pickStart(s, 0);
          if (idx >= 0) {
            loadStream(s, idx, s.lastPositionSec);
            s.wantPlay = true;
          }
        } else s.wantPlay = true;
        return;
      }
      if (s.ready || (s.video && s.video.el.readyState >= HAVE_CURRENT_DATA)) startPlaying(s);
      else s.wantPlay = true;
    },

    pause(page) {
      const s = slots[mod3(page)];
      if (!s || s.page !== page) return;
      s.wantPlay = false;
      if (s.video && !s.video.el.paused) s.video.el.pause();
    },

    setRepeat(page, repeatOne) {
      // Loop is one choice for every reel: a reel opened later (the first one, whose slot is filled after this call) starts with it, not with the value the pool was made with.
      opts = { preloadNext: opts.preloadNext, repeatOne };
      const s = slots[mod3(page)];
      if (!s) return;
      s.repeat = repeatOne;
      if (s.video) s.video.el.loop = repeatOne && !isTranscode(s);
    },

    seek(page, positionMs) {
      const s = slots[mod3(page)];
      if (!s || s.page !== page || !s.video || s.streamIdx < 0 || !s.scene) return;
      const durSec = s.scene.durationSec;
      let t = Math.max(0, (Number.isFinite(positionMs) ? positionMs : 0) / 1000);
      if (durSec !== null) t = Math.min(t, Math.max(0, durSec - 0.25));
      const el = s.video.el;
      if (!isTranscode(s)) {
        el.currentTime = t;
        return;
      }
      // P14 / R2-B2: the stage's rule, shared (createSeekDebounce): inside the buffer = a plain seek, no request; otherwise one restart at
      // once and at most one trailing restart 200 ms after the LAST seek of a burst (10 seeks 100 ms apart = 2 requests).
      seekDebounceOf(s).seek(t);
    },

    setSpeed(page, speed) {
      const s = slots[mod3(page)];
      if (!s || s.page !== page) return;
      const v = Number.isFinite(speed) && speed > 0 ? speed : 1;
      s.speed = v;
      if (s.video) {
        s.video.el.defaultPlaybackRate = v;
        s.video.el.playbackRate = v;
      }
    },

    retryUnread() {
      if (disposed || current === null) return;
      const s = slots[mod3(current)];
      if (!s || s.page !== current || !s.failed || s.unread !== "offline" || s.opening !== null) return;
      if (s.reconnects >= UNREAD_RECONNECT_LIMIT) return;
      s.reconnects++;
      rereadScene(s);
    },

    stopSlots(list) {
      for (const i of list) {
        const s = slots[i];
        if (s) emptySlot(s, false);
      }
    },

    stopAndClearAll() {
      work++;
      permits.wakeAll();
      retry.cancelAll();
      for (const s of slots) emptySlot(s, true);
      current = null;
      target = null;
    },

    releaseAll() {
      work++;
      permits.wakeAll();
      retry.cancelAll();
      for (const s of slots) {
        emptySlot(s, true);
        if (s.video) s.video.detach();
      }
      current = null;
      target = null;
      sceneCache.clear();
    },

    applyVolume(volume) {
      outputVolume = Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : 0;
      applySoundToCurrent();
    },

    setOptions(next) {
      opts = { preloadNext: next.preloadNext, repeatOne: next.repeatOne };
      for (const s of slots) {
        s.repeat = next.repeatOne;
        if (s.video) s.video.el.loop = next.repeatOne && !isTranscode(s);
      }
      enforceLimits();
    },

    durationMsOf(page) {
      const s = slots[mod3(page)];
      if (!s || s.page !== page || !s.scene || s.scene.durationSec === null) return null;
      return Math.round(s.scene.durationSec * 1000);
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    dispose() {
      if (disposed) return;
      pool.releaseAll();
      disposed = true;
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onDocVisibility);
      unsubscribeSound();
      for (const s of slots) {
        settleWaiters(s, false);
        stopWatch(s);
        stopProbe(s);
        if (s.video && s.onLoadStart) s.video.el.removeEventListener("loadstart", s.onLoadStart);
        if (s.video) s.video.dispose();
        s.video = null;
      }
      containers.clear();
      sceneLoads.clear();
      listeners.clear();
    },
  };
  // Diagnostics for tests and the measurement harness (not part of the interface).
  Object.defineProperty(pool, "_debug", {
    enumerable: false,
    value: () => ({
      elementsMade,
      permitsHeld: permits.heldNow(),
      sceneCache: sceneCache.size,
      slots: slots.map((s) => ({ page: s.page, sceneId: s.sceneId, phase: s.phase, ready: s.ready, stream: s.streamIdx,
        offsetSec: s.offsetSec, failed: s.failed, src: s.video?.source() ?? null })),
    }),
  });
  return pool;
}

// ---------------------------------------------------------------------------------------------------------------------
// Feed and Home previews
// ---------------------------------------------------------------------------------------------------------------------

interface PreviewEntry {
  video: PooledVideo;
  handle: PreviewHandleImpl | null;
  lastUsed: number;
}

class PreviewHandleImpl implements PreviewHandle {
  released = false;
  userMuted = true;
  usedFallback = false;
  speed = 1;
  phase: PlayerPhase = "idle";
  constructor(readonly key: string, readonly entry: PreviewEntry, readonly req: PreviewRequest,
    private readonly ctl: PreviewController) {}
  play(): void {
    if (!this.released) this.ctl.play(this);
  }
  pause(): void {
    if (this.released) return;
    const el = this.entry.video.el;
    if (!el.paused) el.pause();
  }
  setMuted(muted: boolean): void {
    if (this.released) return;
    this.userMuted = muted;
    this.ctl.applySound(this);
  }
  setSpeed(speed: number): void {
    if (this.released) return;
    this.speed = Number.isFinite(speed) && speed > 0 ? speed : 1;
    this.entry.video.el.defaultPlaybackRate = this.speed;
    this.entry.video.el.playbackRate = this.speed;
  }
  positionSec(): number {
    if (this.released) return 0;
    const t = this.entry.video.el.currentTime;
    return Number.isFinite(t) ? t : 0;
  }
  release(): void {
    if (!this.released) this.ctl.release(this);
  }
}

interface PreviewController {
  play(h: PreviewHandleImpl): void;
  applySound(h: PreviewHandleImpl): void;
  release(h: PreviewHandleImpl): void;
}

export function createPreviewPool(deps: { platform: Platform; sound: SoundState; createVideo: () => HTMLVideoElement },
  maxElements: number): PreviewPool {
  const { platform, sound } = deps;
  const cap = Math.max(1, Math.min(PREVIEW_MAX_ELEMENTS, Math.floor(Number.isFinite(maxElements) ? maxElements : 1)));
  const entries: PreviewEntry[] = [];
  const byKey = new Map<string, PreviewHandleImpl>();
  const listeners = new Set<(e: { key: string; phase: PlayerPhase }) => void>();
  let playing: PreviewHandleImpl | null = null;
  let tick = 0;

  function emit(h: PreviewHandleImpl, phase: PlayerPhase): void {
    if (h.phase === phase) return;
    h.phase = phase;
    for (const l of [...listeners]) {
      try {
        l({ key: h.key, phase });
      } catch (err) {
        platform.log.warn("[toasty] preview listener threw", err instanceof Error ? err.message : String(err));
      }
    }
  }

  function onSignal(entry: PreviewEntry, sig: MediaSignal, tok: number): void {
    const h = entry.handle;
    if (!h || h.released || tok !== entry.video.token()) return;
    const el = entry.video.el;
    switch (sig) {
      case "loadedmetadata":
        if (h.req.startSec > 0 && Number.isFinite(el.duration) && h.req.startSec < el.duration) el.currentTime = h.req.startSec;
        return;
      case "loadeddata":
      case "canplay":
        if (el.paused && h.phase === "loading") emit(h, "ready");
        return;
      case "playing":
        emit(h, "playing");
        return;
      case "pause":
        if (h.phase === "playing" || h.phase === "buffering") emit(h, "paused");
        return;
      case "waiting":
        if (!el.paused) emit(h, "buffering");
        return;
      case "ended":
        if (!h.req.loop) emit(h, "ended");
        return;
      case "error": {
        // A-28: the preview file is missing -> the stream start, once.
        if (!h.usedFallback && h.req.fallbackSrc) {
          h.usedFallback = true;
          const wasPlaying = playing === h;
          entry.video.setSource(h.req.fallbackSrc, "auto");
          el.loop = h.req.loop;
          emit(h, "loading");
          if (wasPlaying) ctl.play(h);
          return;
        }
        platform.log.warn("[toasty] preview failed", { key: h.key, code: el.error ? el.error.code : null });
        if (playing === h) playing = null;
        emit(h, "failed");
        return;
      }
      default:
        return;
    }
  }

  function freeEntry(): PreviewEntry {
    const free = entries.find((e) => e.handle === null);
    if (free) return free;
    if (entries.length < cap) {
      const e = { handle: null, lastUsed: 0 } as unknown as PreviewEntry;
      e.video = new PooledVideo(deps.createVideo(), "preview-" + entries.length, (sig, tok) => onSignal(e, sig, tok));
      entries.push(e);
      return e;
    }
    // Full: the least recently claimed card that is not playing gives its element up (then the playing one).
    const sorted = [...entries].sort((a, b) => a.lastUsed - b.lastUsed);
    const victim = sorted.find((e) => e.handle !== playing) ?? sorted[0];
    if (victim.handle) ctl.release(victim.handle);
    return victim;
  }

  const ctl: PreviewController = {
    play(h) {
      // D68: one preview plays at a time; every other one is paused and muted first (P12).
      for (const e of entries) {
        if (e === h.entry) continue;
        e.video.el.muted = true;
        if (!e.video.el.paused) e.video.el.pause();
      }
      playing = h;
      h.entry.lastUsed = ++tick;
      h.entry.video.setPreload("auto");
      const el = h.entry.video.el;
      el.playbackRate = h.speed;
      ctl.applySound(h);
      if (el.muted) {
        void el.play().catch((err: unknown) => {
          const name = err && typeof err === "object" && "name" in err ? String((err as { name: unknown }).name) : "";
          // A clip Stash never generated (the address answers 404) is an expected state, as in the app (feed_previews.dart: info "could not open"): not a warning.
          if (name === "AbortError") return;
          if (el.error !== null) platform.log.info("[toasty] muted preview did not start", { key: h.key, name });
          else platform.log.warn("[toasty] muted preview did not start", { key: h.key, name });
        });
      } else {
        void sound.tryPlay(el).then((r) => {
          if (r === "failed") platform.log.warn("[toasty] preview play did not start", { key: h.key });
        });
      }
    },
    applySound(h) {
      const el = h.entry.video.el;
      const audible = !h.userMuted && playing === h && sound.view().unlocked;
      el.muted = !audible;
      if (audible) el.volume = 1; // FS-146: unmuted = full volume
    },
    release(h) {
      h.released = true;
      if (playing === h) playing = null;
      if (byKey.get(h.key) === h) byKey.delete(h.key);
      h.entry.video.empty();
      h.entry.video.detach();
      h.entry.handle = null;
      emit(h, "idle");
    },
  };

  return {
    claim(req) {
      const have = byKey.get(req.key);
      if (have && !have.released) {
        if (have.req.src === req.src && have.req.container === req.container) {
          have.entry.lastUsed = ++tick;
          return have;
        }
        ctl.release(have);
      }
      const entry = freeEntry();
      const h = new PreviewHandleImpl(req.key, entry, req, ctl);
      entry.handle = h;
      entry.lastUsed = ++tick;
      byKey.set(req.key, h);
      const el = entry.video.el;
      entry.video.setSource(req.src, req.preload ?? "auto");
      el.loop = req.loop;
      el.muted = true;
      if (el.parentNode !== req.container) req.container.appendChild(el);
      emit(h, "loading");
      return h;
    },
    releaseAll() {
      for (const e of entries) if (e.handle) ctl.release(e.handle);
      playing = null;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
