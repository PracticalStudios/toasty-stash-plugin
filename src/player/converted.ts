/**
 * Rules shared by the watch stage (src/watch/Stage.tsx) and the Reels pool (src/player/pool.ts) for CONVERTED streams
 * (`/scene/<id>/stream.mp4|.webm|.mkv`: every request starts an ffmpeg process on the user's own server). One home, so the two
 * cannot drift (review streams-1, round 2: R2-B1, R2-B2, R2-F1, R2-F2). No DOM, no React, no timers of its own.
 */

/** D150 / D189 / the app's player: how long a stream may give no media data and no error before the attempt counts as failed:
 *  20 s, 40 s when the load starts at a saved point (startAt above 0). */
export const CONVERTED_LOAD_LIMIT_MS = 20000;
export const CONVERTED_LOAD_LIMIT_RESUME_MS = 40000;
export function loadLimitMs(startAt: number): number {
  return startAt > 0 ? CONVERTED_LOAD_LIMIT_RESUME_MS : CONVERTED_LOAD_LIMIT_MS;
}

/** S-12 (Stash live.ts: lodash debounce 200 ms, leading edge): the seek window of a live transcode. */
export const SEEK_DEBOUNCE_MS = 200;

/** Requests for ONE converted address, counted by resource entries, before media data: more than 2 is a loop (S-08). */
export const CONVERTED_REQUESTS_BEFORE_DATA = 2;
/** R2-F2 (ruling C1, P2-N1): the watch counts resource entries for one converted address over the WHOLE load (the browser's own re-requests
 *  after a cut included) and stops the load when it SEES the 4th entry. That request has already gone out, so the real bound is 4 requests
 *  per load (the 4th is closed at once), not 3 (Chromium's mid-play cut: 21 before, 4 now). A healthy load makes 1, Firefox after a cut 2. The
 *  value is the most entries that are let through (3). A live converted answer has no byte ranges, so a re-request starts a new ffmpeg at 0. */
export const CONVERTED_ENTRIES_LET_THROUGH = 3;
export const CONVERTED_REQUESTS_PER_LOAD = CONVERTED_ENTRIES_LET_THROUGH;

/** The ranges of an element, as far as these rules read them. */
interface RangesLike { readonly length: number; start(i: number): number; end(i: number): number }
interface MediaLike { readonly buffered?: RangesLike; readonly seekable?: RangesLike }

function rangesHold(r: RangesLike | undefined, x: number): boolean {
  if (r === undefined) return false;
  try {
    for (let i = 0; i < r.length; i++) if (r.start(i) <= x && x <= r.end(i)) return true;
  } catch { /* no ranges yet */ }
  return false;
}

/**
 * P2-B1: is element time `x` "in the buffer" (a plain seek, no request)? Only when `buffered` holds it AND `seekable` holds it with a range
 * that is not empty. Chromium reports `seekable` = [0, 0] for a converted (live, no byte ranges) answer while `buffered` covers the data,
 * and then a position set inside the buffer plays from 0 (measured live). Firefox's seekable equals its buffered. A rig element with no
 * `seekable` counts as not seekable: the target restarts by request (`start=`).
 * Bound in a browser like Chromium: every seek outside what it reports seekable is a restart, so a drag across the bar is at most one request
 * at once + one trailing 200 ms after the last move of the burst (2), plus 1 more for every 200 ms+ pause inside the drag.
 */
export function inSeekableBuffer(el: MediaLike, x: number): boolean {
  const s = el.seekable;
  if (s === undefined || s.length === 0) return false;
  let nonEmpty = false;
  try {
    for (let i = 0; i < s.length; i++) if (s.end(i) > s.start(i)) nonEmpty = true;
  } catch { return false; }
  return nonEmpty && rangesHold(el.buffered, x) && rangesHold(s, x);
}

/** P2-B2: the END OF THE LAST BUFFERED RANGE of the element (element seconds), what actually ARRIVED; null when none can be read. */
export function lastBufferedEnd(el: MediaLike): number | null {
  const b = el.buffered;
  if (b === undefined) return null;
  try {
    if (b.length === 0) return null;
    const e = b.end(b.length - 1);
    return Number.isFinite(e) ? e : null;
  } catch { return null; }
}

/**
 * R4-F1: what a pass actually PLAYED. The element's position, duration and buffered end at `ended` are no evidence: a WebM that declares 60 s
 * and delivers 1.1 s makes Chromium (and Firefox, for the position) report 60 at `ended`, and the last `timeupdate` jumps there too (measured,
 * both browsers, no `seeking` event). So the witness credits a `timeupdate` step only when the position moved no more than the wall clock allows
 * (wall seconds x playback rate x 1.5 + 0.5 s), and a `seeking` / `seeked` event takes the position AT THE EVENT as the new baseline, credited as reached without playing (a seek moves the position without playing: the user seeking near
 * the end and letting it finish DID reach the end). Every `timeupdate` after it is judged by the wall allowance from that baseline: a seek never excuses a later jump. Feed it `timeupdate` and `seeking` of the element (never `ended`), and
 * call `reset` at every load. `now` is any monotonic or wall clock in ms; a hidden tab only makes the wall step larger.
 */
export interface PlayedWitness {
  reset(nowMs: number): void;
  /** A `seeking` or `seeked` event: the position at the event (element seconds) is the new baseline. */
  seeking(positionSec: number, nowMs: number): void;
  /** A `timeupdate` event while not ended. */
  update(positionSec: number, rate: number, nowMs: number): void;
  /** The largest position credited in element seconds; null when nothing was credited yet. */
  played(): number | null;
}

export function createPlayedWitness(): PlayedWitness {
  let anchor = 0;
  let at = 0;
  let rateSeen = 1;
  let best: number | null = null;
  const credit = (pos: number): void => { if (best === null || pos > best) best = pos; };
  return {
    reset(nowMs) { anchor = 0; at = nowMs; rateSeen = 1; best = null; },
    seeking(pos, nowMs) {
      if (!Number.isFinite(pos) || pos < 0) return;
      anchor = pos; at = nowMs;
      credit(pos);
    },
    update(pos, rate, nowMs) {
      if (!Number.isFinite(pos) || pos < 0) return;
      const r = Number.isFinite(rate) && rate > 0 ? rate : 1;
      rateSeen = Math.max(rateSeen, r);
      const wall = Math.max(0, nowMs - at) / 1000;
      const ok = pos <= anchor || pos - anchor <= wall * rateSeen * 1.5 + 0.5;
      if (ok) {
        credit(pos);
        anchor = pos;
        rateSeen = r;
      } else {
        // a jump no playing could make (the declared end at `ended`): not credited, and the anchor does not move
        rateSeen = r;
        return;
      }
      at = nowMs;
    },
    played: () => best,
  };
}

/** The value for `arrivedSec` (element seconds, offset not added): what played, capped by what the buffer holds; null when either is unknown. */
export function playedArrivedSec(el: MediaLike, w: PlayedWitness): number | null {
  const p = w.played();
  const b = lastBufferedEnd(el);
  return p === null || b === null ? null : Math.min(p, b);
}

/** R5-N4: THE one check for "is this stream a converted one" (a live transcode: every request starts an ffmpeg on the server), for the stage and the pool.
 *  By kind: only the Direct file (`original`) is not converted. */
export function isConvertedChoice(c: { readonly kind: string } | null | undefined): boolean {
  return c !== null && c !== undefined && c.kind !== "original";
}

/** R5-N3: the scene's length from the scene DATA is not known (null, 0, not finite): the end of a converted pass cannot be told from a break. */
export function lengthUnknown(durationSec: number | null | undefined): boolean {
  return typeof durationSec !== "number" || !Number.isFinite(durationSec) || durationSec <= 0;
}

/** The slack the end rule uses: max(1.5 s, 2 % of the scene's length). */
export function endSlackSec(durationSec: number): number {
  return Math.max(1.5, durationSec * 0.02);
}

/** R5-N2: is scene time `sec` within the end slack of the scene's end (a user seek there IS "the end")? false when the length is unknown. */
export function withinEndSlack(durationSec: number | null | undefined, sec: number): boolean {
  if (lengthUnknown(durationSec) || !Number.isFinite(sec)) return false;
  const d = durationSec as number;
  // a target far beyond the length is not "the end" (the controls clamp real seeks to the length; a wild number stays a normal restart)
  // and never the first half of a short scene (a scene shorter than the slack: a Loop seek to 0 is no end)
  return sec >= d - endSlackSec(d) && sec > d * 0.5 && sec <= d + endSlackSec(d);
}

/** R5-F1: the scene second a failed converted pass is remembered at (a "Try again" / reopen starts there, the failed line shows it): the load's offset
 *  + what the witness says PLAYED (capped by the buffer), never the element's position (a lying end reads the declared end there). With nothing
 *  credited: the pass's own start. */
export function convertedPlaceSec(el: MediaLike, w: PlayedWitness, offsetSec: number): number {
  const p = playedArrivedSec(el, w);
  return Math.max(0, offsetSec + (p === null ? 0 : p));
}

/**
 * R2-B1 / P2-B2: may a converted stream that fired "ended" be restarted (Loop on the stage, repeat in the Reels pool)? Only when what ARRIVED
 * reaches the scene's END: `arrivedSec` = the start offset of the load + what PLAYED (`createPlayedWitness` / `playedArrivedSec`, R4-F1: never the position,
 * the duration or the buffered end at "ended": a WebM that declares 60 s and ends after 1.1 s reports 60 for all three in Chromium). It must be within max(1.5 s, 2 %) of the scene's length. Earlier
 * is a truncated answer (a file that breaks early, an ffmpeg that died): the source FAILED and is not restarted.
 * `durationSec` is the scene's length from the scene DATA (never the element's); null, 0 or not finite = unknown: NO restart of a converted
 * stream (the end cannot be told from a break). `arrivedSec` null (the buffer cannot be read) = NOT complete.
 * `passStartSec` is the scene second the pass started at. Floor for a scene shorter than the 1.5 s slack: the pass must also have moved
 * min(0.5 s, half of what was left at its start), so an answer that ends at once never restarts.
 */
export function convertedPassEndedAtEnd(durationSec: number | null | undefined, arrivedSec: number | null, passStartSec = 0): boolean {
  if (typeof durationSec !== "number" || !Number.isFinite(durationSec) || durationSec <= 0) return false;
  if (arrivedSec === null || !Number.isFinite(arrivedSec) || !Number.isFinite(passStartSec)) return false;
  if (arrivedSec - passStartSec < Math.min(0.5, Math.max(0, durationSec - passStartSec) * 0.5)) return false;
  return arrivedSec >= durationSec - endSlackSec(durationSec);
}

/** What the seek debounce needs from its owner (the stage or one pool slot). */
export interface SeekDebounceHost {
  /** Sets the one timer (replacing a running one). The stage's timer holds while the tab is hidden. */
  schedule(ms: number, f: () => void): void;
  clear(): void;
  /** False when the owner is gone or has no source: a waiting trailing restart then does nothing. */
  canRun(): boolean;
  /** Element time of the scene time `t` when the buffer holds it (null: outside). */
  bufferedAt(t: number): number | null;
  /** A plain seek inside the buffer: no request. */
  seekInBuffer(x: number): void;
  /** One restart of the converted stream at scene time `t` (ONE request). May call `cancel()` (a load cancels a waiting restart). */
  load(t: number): void;
}

export interface SeekDebounce {
  /** One seek of a live transcode (scene seconds). */
  seek(to: number): void;
  /** Leaving, settling elsewhere, another load, dispose: no trailing restart comes. */
  cancel(): void;
}

/**
 * S-11 / S-12 (Stash live.ts), one rule for the stage and the pool: a target inside the buffer is a plain seek (no request, a waiting
 * trailing restart dropped); otherwise ONE restart at once, then at most ONE trailing restart 200 ms after the LAST seek of a burst; the
 * window also starts after the trailing restart, so two restarts are never closer than 200 ms (10 seeks 100 ms apart = 2 requests).
 */
export function createSeekDebounce(host: SeekDebounceHost): SeekDebounce {
  let windowOpen = false;
  let pending: number | null = null;
  const cancel = (): void => {
    host.clear();
    windowOpen = false;
    pending = null;
  };
  const arm = (): void => {
    windowOpen = true;
    host.schedule(SEEK_DEBOUNCE_MS, () => {
      windowOpen = false;
      const t = pending;
      pending = null;
      if (t === null || !host.canRun()) return;
      const x = host.bufferedAt(t);
      if (x !== null) host.seekInBuffer(x);
      else restart(t); // the restart just made may already hold the target: then no request
    });
  };
  const restart = (t: number): void => {
    host.load(t);
    arm();
  };
  return {
    seek(to) {
      const x = host.bufferedAt(to);
      if (x !== null) {
        pending = null; // the latest wish is in the buffer: a waiting trailing restart is dropped
        host.seekInBuffer(x);
        return;
      }
      if (!windowOpen) {
        restart(to);
        return;
      }
      pending = to;
      arm(); // the window restarts: the trailing restart comes 200 ms after the LAST seek
    },
    cancel,
  };
}
