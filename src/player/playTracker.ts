/**
 * PL-03: the play tracker, the timing half of play reporting (app: player/domain/play_accounting.dart
 * PlayActivityTracker; DATA-CONTRACT "Play reporting" items 1-6; the sender half is D-01's PlayActivitySender).
 *
 * The tracker is a state machine that decides WHEN to save and WHAT a save holds; it sends through the injected
 * `sender` (a test passes a fake) and takes every time from the injected platform (clock.nowMs, scheduler.setTimeout).
 *
 * Rules (source: play_accounting.dart unless noted):
 *  T1  Nothing is sent at play start. While playing, a timer ticks 1 s after play starts and then every 1 s
 *      (initialDelay, tickInterval); each tick adds the wall time since the last tick to the unsent chunk. When the
 *      chunk reaches 10 s (saveInterval) it moves into the total and a save goes out with the live position.
 *  T2  Pause (setPlaying(false)) cancels the timer, moves the unsent chunk into the total and saves it (only when the
 *      chunk is above 0 ms).
 *  T3  ended() (see "difference" below): the chunk is flushed and the scene duration is saved as the position (which
 *      clears the resume point); nothing is saved when the duration is unknown.
 *  T4  releaseAt(positionSec): stop; with a position of 0 or more, the chunk is added to the total and saved with
 *      that position; a negative or non-finite position saves nothing. release(): stop, no save. After either, every
 *      call does nothing.
 *  T5  A save has resumeTimeSec = position, or 0 when position is at or past policy.resumeClearPercent of the
 *      duration (98); playDurationSec = chunk seconds, null when under 1 ms; with an unknown or non-positive duration
 *      the position is saved as it is and no play is ever added.
 *  T6  addPlay is true in at most one save per tracker: when the total playing time is above 0 and its share of the
 *      duration is at or above policy.minimumPlayPercent.
 *  T7  handOver(): playedSec (total plus the unsent chunk) and counted, then the tracker is released without a save;
 *      a new tracker made with `carried` starts from those values (one continuous watch counts one play).
 *  T8  The gate: nothing is ever sent, and no timer runs, unless gate.savePlayHistory && gate.serverTrackActivity &&
 *      !gate.markerQueue && policy.trackActivity (DATA-CONTRACT play reporting 6). Previews never make a tracker.
 *  T9  A sender that rejects (it should not) is logged, never thrown.
 *
 * Differences from the app (listed in the hand-back): the timer runs only while playing and the timestamp is set when
 * play starts (the app's timer runs from creation, so its first chunk could include up to 1 s before play);
 * ended() is an addition to the interface; handOver() includes the unsent chunk.
 */
import type { PlayActivitySender, PlayGate, Platform, ServerPlayPolicy } from "../core/api";
import type { PlayTracker } from "./api";

export const TICK_MS = 1000;
export const INITIAL_DELAY_MS = 1000;
export const SAVE_INTERVAL_MS = 10000;

/** The interface's PlayTracker plus ended() (the app's onEnded; the interface has no call for it). */
export interface PlayTrackerWithEnd extends PlayTracker {
  /** Playback reached the end: flush and save the scene duration as the position. */
  ended(): void;
}

/** App resumePositionToSave, in seconds out. */
function resumeToSave(positionMs: number, durationSec: number | null, clearPercent: number): number {
  if (durationSec === null || !(durationSec > 0)) return positionMs;
  const percent = (positionMs / 1000) / durationSec * 100;
  return percent >= clearPercent ? 0 : positionMs;
}

export function createPlayTracker(args: {
  sceneId: string;
  durationSec: number | null;
  gate: PlayGate;
  policy: ServerPlayPolicy;
  sender: PlayActivitySender;
  platform: Platform;
  carried?: { playedSec: number; counted: boolean };
  /** The stored resume point to leave alone until the video plays past it (Play all starts it from the beginning). */
  keepResumeSec?: number | null;
}): PlayTrackerWithEnd {
  const { sceneId, gate, policy, sender, platform } = args;
  const durationSec = args.durationSec !== null && args.durationSec > 0 && Number.isFinite(args.durationSec) ? args.durationSec : null;
  const active = gate.savePlayHistory === true && gate.serverTrackActivity === true && gate.markerQueue === false
    && policy.trackActivity === true;
  const clearPercent = policy.resumeClearPercent >= 1 && policy.resumeClearPercent <= 100 ? policy.resumeClearPercent : 98;
  const minPercent = Number.isFinite(policy.minimumPlayPercent) ? policy.minimumPlayPercent : 0;

  const carriedMs = args.carried && args.carried.playedSec > 0 && Number.isFinite(args.carried.playedSec)
    ? Math.round(args.carried.playedSec * 1000) : 0;
  let totalMs = carriedMs;
  let chunkMs = 0;
  let counted = args.carried?.counted === true;
  let playing = false;
  let released = false;
  let timestamp = platform.clock.nowMs();
  let positionMs = 0;
  let timer: number | null = null;
  let keepMs = (args.keepResumeSec ?? 0) * 1000;

  function stopTimer(): void {
    if (timer !== null) {
      platform.scheduler.clearTimeout(timer);
      timer = null;
    }
  }

  function transmit(resumeMs: number, durationMs: number): void {
    if (!active) return;
    const d = durationSec;
    let resume = resumeMs;
    let addPlay = false;
    const keep = resumeMs < keepMs;
    if (!keep) keepMs = 0;
    if (d !== null) {
      resume = resumeToSave(resumeMs, d, clearPercent);
      const totalPercent = (totalMs / 1000) / d * 100;
      if (totalMs > 0 && totalPercent >= minPercent && !counted) {
        counted = true;
        addPlay = true;
      }
    }
    const save = {
      sceneId,
      resumeTimeSec: keep ? null : resume / 1000,
      playDurationSec: durationMs >= 1 ? durationMs / 1000 : null,
      addPlay,
    };
    try {
      void sender.send(save).catch((err: unknown) => {
        platform.log.warn("[toasty] play save was rejected", err instanceof Error ? err.message : String(err));
      });
    } catch (err) {
      platform.log.warn("[toasty] play save threw", err instanceof Error ? err.message : String(err));
    }
  }

  function tick(): void {
    timer = null;
    if (released || !playing) return;
    const now = platform.clock.nowMs();
    chunkMs += now - timestamp;
    timestamp = now;
    if (chunkMs >= SAVE_INTERVAL_MS) {
      const current = chunkMs;
      chunkMs = 0;
      totalMs += current;
      transmit(positionMs, current);
    }
    if (!released && playing) timer = platform.scheduler.setTimeout(tick, TICK_MS);
  }

  function flush(): number {
    const diff = chunkMs;
    chunkMs = 0;
    totalMs += diff;
    return diff;
  }

  return {
    setPlaying(isPlaying, positionSec) {
      if (released) return;
      if (Number.isFinite(positionSec) && positionSec >= 0) positionMs = Math.round(positionSec * 1000);
      if (isPlaying) {
        if (playing || !active) {
          playing = isPlaying;
          return;
        }
        playing = true;
        timestamp = platform.clock.nowMs();
        stopTimer();
        timer = platform.scheduler.setTimeout(tick, INITIAL_DELAY_MS);
        return;
      }
      if (!playing) return;
      playing = false;
      stopTimer();
      const diff = chunkMs;
      chunkMs = 0;
      if (diff <= 0) return;
      totalMs += diff;
      transmit(positionMs, diff);
    },
    position(positionSec) {
      if (released) return;
      if (Number.isFinite(positionSec) && positionSec >= 0) positionMs = Math.round(positionSec * 1000);
    },
    ended() {
      if (released) return;
      const diff = flush();
      if (durationSec === null) return;
      transmit(Math.trunc(durationSec * 1000), diff);
    },
    releaseAt(positionSec) {
      if (released) return;
      released = true;
      playing = false;
      stopTimer();
      if (!Number.isFinite(positionSec) || positionSec < 0) return;
      const diff = flush();
      // Unlike the app (play_accounting.dart:299-306), a tracker with no playing time at all saves nothing: a reel that never
      // played (a missing file) would write resume 0 over the resume point the user has in Stash.
      if (totalMs <= 0) return;
      transmit(Math.round(positionSec * 1000), diff);
    },
    release() {
      released = true;
      playing = false;
      stopTimer();
    },
    handOver() {
      const out = { playedSec: (totalMs + chunkMs) / 1000, counted };
      released = true;
      playing = false;
      stopTimer();
      return out;
    },
  };
}
