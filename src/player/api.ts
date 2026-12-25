/**
 * Interface file of the player (W0-TYPES-A). Types and signatures only; PL-01, PL-02 and PL-03 built (re-exported).
 *
 * Implemented by (piece: file):
 *   PL-01 (built): src/player/streams.ts (chooseStreams, sourceAt, playableSceneOf)
 *   PL-02 (built): src/player/pool.ts, element.ts (ReelsPlayerPool, PreviewPool)
 *   PL-03 (built): src/player/sound.ts, visibility.ts, retry.ts (SoundState, bindUserGesture, PageVisibility,
 *          QuietRetry)
 *   PL-03 (built): src/player/playTracker.ts (PlayTracker: app player/domain/play_accounting.dart, the timing of watch
 *          saves). Interface batch 5 confirmed the PL-02 / PL-03 re-exports and PlayTracker.ended (items 18-20).
 * Fix round 1: PlayTracker is PL-03's (src/player/playTracker.ts, plan row); three PlayerEvent variants added for
 *   part B's Reels runtime (prepared, preload_finished, settle_prepare_finished: review ruling Q-B1).
 * Called by: RL-03 (runs the Reels effects on the pool), RL-05 / RL-09 (attach the element, read position and length),
 *   FD-05 / FD-06 (Feed previews on PreviewPool), IN-01 (the full-screen pager uses ReelsPlayerPool), WEB-01 (media
 *   keys and wake lock follow PlayerEvent), T-PL-*.
 * Mirrors: app features/reels/ui/reels_players.dart, reels_players_retry.dart, reels_prepare_permits.dart,
 *   reels/domain/reels_pool_policy.dart, reels/domain/reels_effects.dart (ReelsPrepareStep, ReelsPreloadPages,
 *   ReelsPrepareSettled, ReelsPlay, ReelsPause, ReelsSetRepeat, ReelsStopSlots, ReelsStopAndClearAll, ReelsReleaseAll,
 *   ReelsSeek, ReelsSetSpeed, ReelsApplyVolume: one pool method each), player/domain/stream_fallback.dart,
 *   player/domain/play_accounting.dart; research/inv-reels-playback.md R-004, R-139..R-171; PLAN B5.
 *
 * Rules:
 * - Desktop browsers only. At most 3 video elements for Reels and the pager (A-14; page mod 3), at most the app's
 *   count for previews; an element that leaves is emptied (src removed, load() called).
 * - Playback falls back to Stash's own conversion: the list is the server's sceneStreams in the server's order, the
 *   Direct stream first and found out by playing it (STREAMS-SPEC S-01, S-02; `canPlayType` is no longer read). A transcode is seeked by restarting it with a start time (A-13b).
 * - The length of a scene ALWAYS comes from server data (PlayableScene.durationSec), never from video.duration (A-13b).
 * - Pool commands are synchronous (they start work and return); what happens arrives as PlayerEvent through
 *   subscribe(). A refused play() (NotAllowedError) is never an error: it is the "blocked" sound state (B5, PL-03).
 * - The pool loads a scene through an injected loader (StashData.sceneDetail) with a 15 s limit (R-147); it never
 *   calls GraphQL itself. Times are injected (Platform scheduler and clock).
 * - Speed is a value: the pool does not know which key or button latched 2x (WEB-01 / TYPES-B own inputs).
 */

import type { Platform, RequestOptions, Result, ToastyError, Unsubscribe, PlayActivitySender, PlayGate, ServerPlayPolicy } from "../core/api";
import type { SceneDetailFields } from "../core/contract";

function notBuilt(piece: string): never {
  throw new Error("not built: " + piece);
}

// ---------------------------------------------------------------------------------------------------------------------
// Streams (PL-01)
// ---------------------------------------------------------------------------------------------------------------------

export type StreamKind = "original" | "mp4" | "webm" | "hls" | "dash" | "other";
export interface StreamChoice {
  /** Same-origin URL (StashData.mediaUrl applied). */
  readonly url: string;
  readonly mime: string | null;
  readonly label: string | null;
  readonly kind: StreamKind;
  /** True for live transcodes: seek = new request with a start time. */
  readonly seekByRestart: boolean;
  /** STREAMS-SPEC E1: how the source is seeked, from the URL PATH: "offset" = a live file transcode (`.mp4`, `.webm`, `.mkv`:
   *  restart with `start=`, the element's clock is behind the scene's); "native" = the Direct stream and the segmented sources.
   *  Absent (a hand-made fixture): read `seekByRestart`. */
  readonly seekMode?: SeekMode;
  /** STREAMS-SPEC S-04: false = the plugin cannot play this kind yet (HLS and DASH until pieces E5 / E6): kept in the list for
   *  the menu, skipped by the automatic walk. Absent: playable. Set in ONE place (`NOT_PLAYABLE_YET`, streams.ts). */
  readonly playable?: boolean;
}
export type SeekMode = "native" | "offset";
/** What the player needs of a scene; built from FindSceneDetail. */
export interface PlayableScene {
  readonly id: string;
  /** Seconds, from the primary file (server data). null when unknown: then no play count is ever added. */
  readonly durationSec: number | null;
  readonly width: number | null;
  readonly height: number | null;
  readonly posterUrl: string | null;
  readonly vttUrl: string | null;
  readonly spriteUrl: string | null;
  /** In the order to try; empty = unplayable (the page shows the failure). */
  readonly streams: ReadonlyArray<StreamChoice>;
  readonly resumeTimeSec: number | null;
}
/** Built (PL-01 streams.ts). chooseStreams(scene, canPlayType, mediaUrl): StreamChoice[] and playableSceneOf(scene,
 *  canPlayType, mediaUrl): PlayableScene (`canPlayType` is injected: the browser's HTMLMediaElement.canPlayType; tests
 *  pass a table). sourceAt(choice, startSec): { url, clockOffsetSec }: the source to load to start at `startSec`: the
 *  same URL for a byte-range stream (the element seeks), a URL with a start time for a transcode, plus the offset the
 *  element's clock is behind the scene's clock. */
export { chooseStreams, playableSceneOf, sourceAt } from "./streams";

// ---------------------------------------------------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------------------------------------------------

export type PlayerPhase = "idle" | "loading" | "ready" | "playing" | "paused" | "buffering" | "ended" | "failed";
export type PlayerEvent =
  | { readonly type: "phase"; readonly page: number; readonly sceneId: string; readonly phase: PlayerPhase }
  /** First real frame painted: the poster may fade (R-051). */
  | { readonly type: "first_frame"; readonly page: number; readonly sceneId: string }
  /** Scene-clock position (transcode offset applied), ms; about 4 times a second while playing. */
  | { readonly type: "position"; readonly page: number; readonly sceneId: string; readonly positionMs: number;
      readonly durationMs: number | null }
  /** A non-repeating reel reached its end (R-164): the controller decides auto-advance. */
  | { readonly type: "ended"; readonly page: number; readonly sceneId: string }
  | { readonly type: "failed"; readonly page: number; readonly sceneId: string; readonly error: ToastyError;
      /** The quiet retry will try again (settled slot only, D150). */
      readonly retrying: boolean }
  | { readonly type: "sound"; readonly state: SoundStateView }
  /** A preload or prepare step finished SUCCESSFULLY for (epoch, page, sceneId) (the app's ReelsPagePrepared intent,
   *  reels_runtime.dart 317-349). `preCache` true: the step was a pre-cache step (see PrepareStep.preCache); RL-03 may ignore it.
   *  Never sent for a step that failed or was cancelled. */
  | { readonly type: "prepared"; readonly epoch: number; readonly page: number; readonly sceneId: string;
      readonly preCache: boolean;
      /** false: no video element holds the page (a pre-cache step two or more pages from the settled reel loaded only
       *  the scene data, pool.ts P5). Absent: an element holds the page (every other "prepared" report: the pool sends
       *  them only when the slot still holds that page and scene). Read it as `held !== false` (batch 6 item 4). */
      readonly held?: false }
  /** Every step of one preload(epoch, steps) call has ended (done, failed or cancelled): ReelsPreloadFinished. */
  | { readonly type: "preload_finished"; readonly epoch: number }
  /** prepareSettled(epoch, ...) has ended, WHETHER OR NOT it succeeded: ReelsSettlePrepareFinished. */
  | { readonly type: "settle_prepare_finished"; readonly epoch: number };

// ---------------------------------------------------------------------------------------------------------------------
// The Reels / pager pool (PL-02). One method per Reels effect.
// ---------------------------------------------------------------------------------------------------------------------

/** reels_effects.dart ReelsPrepareStep (W0-TYPES-B's Reels type has the same fields; it must stay assignable). */
export interface PrepareStep {
  readonly page: number;
  readonly sceneId: string;
  /** A pre-cache step (R-151). As in the app (reels_players.dart 535-541): a step 2 or more pages from the settled
   *  reel gets no element, and a step within 1 page still gets one, or the next reel would not be prepared. The pool
   *  then loads only the scene data; the app also pre-fetches the start of the stream into its video start cache
   *  (_preCacheOnly, 424-454), which this pool does not do. */
  readonly preCache: boolean;
}
export interface ReelsPoolOptions {
  /** Preload next videos: 0 Off = one live element, 1 Normal, 2 More (R-145). The app's setting is not ported
   *  (scope correction 1): the assembly passes APP_DEFAULTS.preloadNext (1). */
  readonly preloadNext: 0 | 1 | 2;
  /** reels_prefs.reels_loop: repeat-one by default (R-163). */
  readonly repeatOne: boolean;
}
export interface ReelsPlayerPool {
  /** page mod 3 (ReelsPoolPolicy.slotFor). */
  slotFor(page: number): number;
  /** Mount the element that holds `page` into `container` (null when the page has no element); the React page
   *  calls it from an effect and calls the returned function on unmount. Never re-creates an element. */
  attach(page: number, container: HTMLElement): Unsubscribe;
  preload(epoch: number, steps: ReadonlyArray<PrepareStep>): void;
  prepareSettled(epoch: number, page: number, sceneId: string): void;
  play(page: number): void;
  pause(page: number): void;
  setRepeat(page: number, repeatOne: boolean): void;
  seek(page: number, positionMs: number): void;
  setSpeed(page: number, speed: number): void;
  stopSlots(slots: ReadonlyArray<number>): void;
  /** The server is reachable again: the settled reel whose scene could not be read is asked for again. */
  retryUnread?(): void;
  stopAndClearAll(): void;
  /** Hiding Reels, leaving the page: every element emptied (R-006). */
  releaseAll(): void;
  /** 0..1; 0 when muted (R-070). */
  applyVolume(volume: number): void;
  setOptions(opts: ReelsPoolOptions): void;
  /** The scene's length from server data, ms, once the scene is loaded. */
  durationMsOf(page: number): number | null;
  subscribe(listener: (e: PlayerEvent) => void): Unsubscribe;
  dispose(): void;
}
export interface ReelsPoolDeps {
  readonly platform: Platform;
  readonly loadScene: (sceneId: string, opts: RequestOptions) => Promise<Result<PlayableScene | null>>;
  readonly sound: SoundState;
  readonly retry: QuietRetry;
  /** Makes the video elements (document.createElement in the browser; a fake in tests). */
  readonly createVideo: () => HTMLVideoElement;
}
/** Built (PL-02 pool.ts). createReelsPlayerPool(deps: ReelsPoolDeps, opts: ReelsPoolOptions): ReelsPlayerPool. */
export { createReelsPlayerPool } from "./pool";

// ---------------------------------------------------------------------------------------------------------------------
// Feed previews (PL-02): one playing preview at a time (D68), a small pool of elements.
// ---------------------------------------------------------------------------------------------------------------------

/** Feed and Home previews play muted, as in the app (scope correction 1: Stash's own "sound on preview" is not read;
 *  StashSettings has no sound field); PreviewHandle.setMuted is for the user's own unmute. */
export interface PreviewRequest {
  /** Item key of the card. */
  readonly key: string;
  readonly container: HTMLElement;
  /** The preview file URL, or the stream start when a moving preview is required and the preview 404s (A-28). */
  readonly src: string;
  readonly fallbackSrc: string | null;
  readonly startSec: number;
  readonly loop: boolean;
  /** What the element may load before it plays; absent = "auto" (a small preview clip). The Feed asks "metadata" for every card, because
   *  its source is the scene's whole original file: a card that is only prepared then reads no more than the file's head (play() raises it to "auto"). */
  readonly preload?: "metadata" | "auto";
}
export interface PreviewHandle {
  readonly key: string;
  play(): void;
  pause(): void;
  setMuted(muted: boolean): void;
  setSpeed(speed: number): void;
  /** Current position, seconds (the full-screen pager starts there). */
  positionSec(): number;
  release(): void;
}
export interface PreviewPool {
  claim(req: PreviewRequest): PreviewHandle;
  releaseAll(): void;
  subscribe(listener: (e: { key: string; phase: PlayerPhase }) => void): Unsubscribe;
}
/** Built (PL-02 pool.ts). createPreviewPool(deps: { platform: Platform; sound: SoundState;
 *  createVideo: () => HTMLVideoElement }, maxElements: number): PreviewPool (maxElements is clamped to 1..3). */
export { createPreviewPool } from "./pool";

// ---------------------------------------------------------------------------------------------------------------------
// Sound, visibility, quiet retry (PL-03)
// ---------------------------------------------------------------------------------------------------------------------

export interface SoundStateView {
  /** The user's choice (reels_prefs.reels_muted). */
  readonly muted: boolean;
  /** 0.01..1 (reels_prefs.reels_volume). */
  readonly volume: number;
  /** A user gesture has happened on the page since load, so sound may play. */
  readonly unlocked: boolean;
  /** The last play() with sound was refused: shown as muted with the hint (C-W04), never as an error. */
  readonly blocked: boolean;
}
export interface SoundState {
  view(): SoundStateView;
  subscribe(listener: (v: SoundStateView) => void): Unsubscribe;
  setMuted(muted: boolean): void;
  setVolume(volume: number): void;
  /** Called through bindUserGesture (below) on the first trusted pointer or key gesture. Sets `unlocked`; while
   *  `blocked` it clears `blocked` and notifies again EVEN WHEN already unlocked (the pool then unmutes; batch 5 item
   *  20); once unlocked and not blocked, a call does nothing. */
  noteUserGesture(): void;
  /** play() with the sound rule: resolves "playing", "blocked" (started muted instead) or "failed". Never rejects.
   *  "blocked" also when the element is ALREADY muted while the user wants sound (the pool muted it because the page is
   *  not unlocked yet): the user's choice is not met, so the hint shows (batch 5 item 20). "failed": not started even
   *  muted, or an AbortError (the load was replaced). */
  tryPlay(el: HTMLVideoElement): Promise<"playing" | "blocked" | "failed">;
}
/** Built (PL-03 sound.ts). createSoundState(deps: { platform: Platform; initial: { muted: boolean; volume: number };
 *  persist: (v: { muted: boolean; volume: number }) => void }): SoundState. */
export { createSoundState } from "./sound";
/** Built (PL-03 sound.ts; batch 5 item 19). bindUserGesture(target: GestureTarget, sound: Pick<SoundState,
 *  "noteUserGesture">): Unsubscribe: the first TRUSTED pointerdown, mousedown, keydown (not Escape or a lone modifier),
 *  touchend or click on `target` calls sound.noteUserGesture() once and removes the listeners; the returned function
 *  removes them without a gesture. The shell (SH-INT) calls it ONCE per page load with `document` and the one
 *  SoundState. GestureTarget: addEventListener / removeEventListener (a Document or a test fake). */
export { bindUserGesture } from "./sound";
export type { GestureTarget } from "./sound";
export interface PageVisibility {
  hidden(): boolean;
  subscribe(listener: (hidden: boolean) => void): Unsubscribe;
}
/** Built (PL-03 visibility.ts). createPageVisibility(doc: Document): PageVisibility. It only reports; it pauses and
 *  saves nothing. */
export { createPageVisibility } from "./visibility";
/** reels_players_retry.dart (D150): delays 5, 15, 30, 60 s, then 60 s; at most 10 tries per slot. */
export interface QuietRetry {
  /** `false`: nothing was scheduled (the limit of tries is reached). Anything else (a timer set, or no answer from a fake) counts as scheduled. */
  schedule(slot: number, attempt: () => void): boolean | void;
  reset(slot: number): void;
  cancel(slot: number): void;
  cancelAll(): void;
}
/** Built (PL-03 retry.ts). createQuietRetry(platform: Platform): QuietRetry. */
export { createQuietRetry } from "./retry";

// ---------------------------------------------------------------------------------------------------------------------
// Play tracker (play_accounting.dart; DATA-CONTRACT play reporting 1-6). PL-03: src/player/playTracker.ts.
// Its holder (RL-03, IN-01) calls releaseAt(position) when Platform.lifecycle says "leaving" (core/api.ts R9).
// ---------------------------------------------------------------------------------------------------------------------

export interface PlayTracker {
  /** The element started or stopped playing (ticks every 1 s after a 1 s delay while playing). */
  setPlaying(playing: boolean, positionSec: number): void;
  /** Position reports while playing (scene clock). */
  position(positionSec: number): void;
  /** Leaving with a known position: final save. */
  releaseAt(positionSec: number): void;
  /** Scene switch without a position: no final save. */
  release(): void;
  /** Carry-over when another player takes over a running one (one continuous watch counts one play). */
  handOver(): { playedSec: number; counted: boolean };
  /** The video reached its end: the chunk is saved with the scene's length as the position, which the resume rule
   *  turns into 0 (at or past 98 %); unknown length = no save (the app's onEnded, play_accounting.dart). Added with
   *  PL-03; confirmed by interface batch 5 (item 18). */
  ended(): void;
}
/** Built (PL-03 playTracker.ts). createPlayTracker(args: { sceneId: string; durationSec: number | null; gate: PlayGate;
 *  policy: ServerPlayPolicy; sender: PlayActivitySender; platform: Platform;
 *  carried?: { playedSec: number; counted: boolean } }): PlayTracker. */
export { createPlayTracker } from "./playTracker";
