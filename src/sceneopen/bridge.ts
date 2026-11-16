// Piece 3 (SO-15 to SO-18): the stand-in for "the player" that Stash's own scene panel looks for, attached to the Home player's stage.
//   SO-15  the stage element gets the id `VideoJsPlayer` and a `player` object: `currentTime()` (scene clock: a converted stream's offset included, so
//          the position the page already keeps), `abLoopPlugin.getOptions()` / `setOptions()` (SCENE-OPEN-PROOF: everything Stash reads, nothing else).
//          Stash only READS a position here; every write (a marker, a cover) is Stash's own panel code on the user's explicit action.
//   SO-16  Stash's `sendSetTimestamp` (handed to the ScenePlayer stub, Takeover.tsx) is given a function that calls the stage's ordinary seek.
//   SO-17  the Filters tab writes the `style` of the first video inside the id element; this file never writes it, and removes what Stash wrote
//          when the scene changes (the element is reused by the next scene).
//   SO-18  a loop range set through `abLoopPlugin.setOptions` jumps back to the start when the position reaches the end. On a converted stream the
//          jump is made only when the start is inside the buffered, seekable part (the stage's own S-11 rule, so a plain seek with no request);
//          otherwise the loop ends. The bridge only calls the stage's `seek`, `positionSec`, `streams` and `streamIndex`: it never loads or reloads a source.
//          Stash's lookup (SceneVideoFilterPanel getVideoElement): inside the id element, the first <canvas> if there is any, else the first <video>. The id box is
//          therefore the stage's video box (`.ts-watch-vbox`, the video's parent: it holds the video and never the hold canvas, which sits in the cover).
// Stage.tsx only gained that wrapper box around the video; the id and the object are set from here through the handle's element, only while a scene is taken over
// (this seam is attached by the Home player page and nowhere else), and removed again when the scene changes or the page goes.
import { fillSeams, type BridgeSeam } from "./seams";
import type { WatchStageHandle } from "../watch/Stage";
import { inSeekableBuffer, isConvertedChoice } from "../player/converted";

/** The id Stash's panel looks the player up by (Stash's `VIDEO_PLAYER_ID`). */
export const STASH_PLAYER_ID = "VideoJsPlayer";
/** How often a running loop range compares the position with its end. */
export const LOOP_CHECK_MS = 100;

/** What Stash's marker form and Loop button read and write (videojs-abloop's options). */
export interface LoopOptions { start: number; end: number | false; enabled: boolean }

export interface StashPlayerStandIn {
  currentTime(): number;
  abLoopPlugin: { getOptions(): LoopOptions; setOptions(o: Partial<LoopOptions>): void };
}

const idBefore = new WeakMap<Element, { original: string | null; count: number }>(); // per box: the id there before ANY attach of ours, and how many attaches are live
let active: WatchStageHandle | null = null; // the stage Stash's functions act on (one per taken-over scene)
let loopEnd: (() => boolean) | null = null; // that stage's answer to "does an enabled loop take the end of the scene?" (M-3.1)

/** SO-16: Stash asks for a jump to `sec`. Stash's own player seeks, and starts playing unless it is started and paused; same here, through the stage's seek. */
export function seekFromStash(sec: number): void {
  const h = active;
  if (h === null || !(sec >= 0) || !Number.isFinite(sec)) return;
  const paused = h.phase() === "paused";
  h.seek(sec);
  if (!paused) h.play();
}

/** SO-16: the ScenePlayer stub gives Stash the seek function (Stash's `sendSetTimestamp`); returns the clean-up (Stash gets a do-nothing one back). */
export function registerStashSeek(send: ((fn: (value: number) => void) => void) | undefined): () => void {
  if (typeof send !== "function") return () => undefined;
  let alive = true;
  send((v) => { if (alive) seekFromStash(v); });
  return () => { alive = false; send(() => undefined); };
}

/** Attaches the stand-in to the stage of one scene; returns the function that removes it again. */
export function attachBridge(handle: WatchStageHandle): () => void {
  const el = handle.element;
  const box = el !== null ? el.parentElement : null; // the video's own box (`.ts-watch-vbox`): holds the video and no canvas (the cover canvas is outside it)
  if (el === null || box === null) return () => undefined;
  const rec = idBefore.get(box);
  if (rec === undefined) idBefore.set(box, { original: box.getAttribute("id") === STASH_PLAYER_ID ? null : box.getAttribute("id"), count: 1 }); else rec.count++;
  let opts: LoopOptions = { start: 0, end: false, enabled: false };
  let timer: number | null = null;
  let gone = false;
  // One pass = one jump of the loop. Its two facts (a seek is pending; play was asked for it) live in this one object: `beginPass` makes it, `endPass` is the only
  // place that drops it (the position seen before the loop's end again, `setOptions`, the loop ending itself, detach), so no fact outlives its pass.
  let pass: { playAsked: boolean } | null = null;
  const beginPass = (playAsked: boolean): void => { pass = { playAsked }; };
  const endPass = (): void => { pass = null; };

  const stopTimer = (): void => { if (timer !== null) { window.clearInterval(timer); timer = null; } };
  const endLoop = (): void => { opts = { ...opts, enabled: false }; stopTimer(); endPass(); };
  /** The loop's jump (one per pass). `ended`: the video reached its end. True when the loop took the moment (a seek is made or already under way); false when it did not (the loop ended itself: the page goes on as without a loop). */
  const restart = (ended: boolean, pos: number): boolean => {
    const choice = handle.streams !== undefined && handle.streamIndex !== undefined ? handle.streams()[handle.streamIndex()] : undefined;
    if (isConvertedChoice(choice)) {
      // SO-18 / STREAMS-SPEC S-11: only a start inside what is already buffered (a seek with no request); otherwise the loop ends, nothing is requested.
      const x = opts.start - (pos - (Number.isFinite(el.currentTime) ? el.currentTime : 0)); // element time of the start: scene time minus the clock offset
      if (!(x >= 0 && inSeekableBuffer(el, x))) { endLoop(); return false; }
    }
    beginPass(ended); // the one place a pass begins: `playAsked` is whether it plays now (from "ended") or not (from "playing")
    handle.seek(opts.start);
    // N-3.1: the end is told from a user pause by the handle's phase: a pass is only ever started from "playing" or "ended" (a user pause is phase "paused":
    // the loop never acts on it). A restart made from "ended" plays at once. A restart made from "playing" at the very end (the position reached the loop's end, the video
    // then stops by itself) leaves `playAsked` false: when the stop shows up (phase "ended", seen by the timer or by the page's ended question) play is asked, once.
    if (ended) handle.play();
    return true;
  };
  const tick = (): void => {
    if (gone || !opts.enabled || typeof opts.end !== "number" || !Number.isFinite(opts.start)) return;
    const ph = handle.phase();
    const pos = handle.positionSec();
    const ended = ph === "ended"; // a loop whose end is the scene's end: the video ends before the position "reaches" it
    const p = pass;
    if (p !== null) {
      if (ph !== "ended" && pos < opts.end) endPass(); // the seek landed: the pass is over
      else if (!p.playAsked && ph === "ended") { handle.play(); p.playAsked = true; } // started from "playing" and the video stopped at its end by itself (a user pause is "paused", never "ended")
      return;
    }
    if (!ended && (ph !== "playing" || pos < opts.end)) return;
    restart(ended, pos);
  };
  /** M-3.1: the page asks before it acts on "ended" (autoplay, the queue, the end screen). True: the loop handles the end (the page does nothing). */
  loopEnd = (): boolean => {
    if (gone || !opts.enabled || typeof opts.end !== "number" || !Number.isFinite(opts.start)) return false;
    const p = pass;
    if (p !== null) { if (!p.playAsked) { handle.play(); p.playAsked = true; } return true; } // this pass's seek is already made; make sure play has been asked for it
    return restart(true, handle.positionSec());
  };
  const standIn: StashPlayerStandIn = {
    currentTime: () => handle.positionSec(),
    abLoopPlugin: {
      getOptions: () => ({ ...opts }),
      setOptions: (o) => {
        opts = { start: o.start ?? opts.start, end: o.end ?? opts.end, enabled: o.enabled ?? opts.enabled };
        stopTimer();
        endPass();
        if (!gone && opts.enabled && typeof opts.end === "number") timer = window.setInterval(tick, LOOP_CHECK_MS);
      },
    },
  };
  (box as unknown as { player?: StashPlayerStandIn }).player = standIn;
  box.setAttribute("id", STASH_PLAYER_ID);
  active = handle;
  const mine = loopEnd;

  return () => {
    gone = true;
    stopTimer();
    endPass();
    if (active === handle) { active = null; if (loopEnd === mine) loopEnd = null; }
    const r2 = idBefore.get(box);
    if (r2 !== undefined && --r2.count <= 0) {
      idBefore.delete(box);
      if (r2.original === null) box.removeAttribute("id"); else box.setAttribute("id", r2.original);
      delete (box as unknown as { player?: StashPlayerStandIn }).player;
    }
    // SO-17: what Stash's Filters tab wrote into the video's style goes with the scene (the plugin sets no style on this element itself).
    if (el.hasAttribute("style")) el.removeAttribute("style");
  };
}

const bridge: BridgeSeam = { attach: (handle) => attachBridge(handle), loopHandlesEnd: () => (loopEnd !== null ? loopEnd() : false) };
fillSeams({ bridge });
