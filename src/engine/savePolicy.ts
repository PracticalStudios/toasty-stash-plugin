/**
 * When to save the Feed state: a straight port of feed_save_policy.dart
 * (StashTV-Flutter/lib/features/feed/engine/feed_save_policy.dart, read-only reference, sha256 45041a24...).
 * Pure timing rules; the host owns real timers and calls FeedSavePolicy.poll when nextDeadlineMs passes.
 *
 * Clock: engine code never reads the clock. Dart's SystemFeedClock reads DateTime.now(); here SystemFeedClock takes
 * the reader as a parameter, and the host passes () => Date.now().
 */
import { FeedConstants } from "./constants";

/** Source of the current time in epoch milliseconds (injectable for tests). */
export interface FeedClock {
  nowMs(): number;
}

/** Wall-clock FeedClock. The host passes the reader (Dart: DateTime.now().millisecondsSinceEpoch). */
export class SystemFeedClock implements FeedClock {
  private readonly readEpochMs: () => number;

  constructor(readEpochMs: () => number) {
    this.readEpochMs = readEpochMs;
  }

  nowMs(): number {
    return this.readEpochMs();
  }
}

/** Why a save is due. */
export type FeedSaveReason = "debounce" | "deliberate" | "interval" | "hidden" | "leaveFeed";
export const FeedSaveReason = {
  /** The single 30 s timer armed by the first unsaved change fired. */
  debounce: "debounce" as FeedSaveReason,
  /** Like / meh: save at once and cancel the timer. */
  deliberate: "deliberate" as FeedSaveReason,
  /** The 5-minute interval tick while the page is visible. */
  interval: "interval" as FeedSaveReason,
  /** The page was hidden (send-and-forget save). */
  hidden: "hidden" as FeedSaveReason,
  /** The user left the feed (send-and-forget save). */
  leaveFeed: "leaveFeed" as FeedSaveReason,
} as const;

export interface FeedSavePolicyInit {
  clock: FeedClock;
  debounceMs?: number;
  intervalMs?: number;
}

/**
 * Save timing rules:
 * - the first change arms one timer at now + 30 s; later changes do not move it;
 * - a like/meh saves at once and cancels the timer;
 * - an interval tick every 5 minutes from creation saves only while visible;
 * - hiding the page and leaving the feed each save at once and leave the timer alone.
 */
export class FeedSavePolicy {
  private readonly _clock: FeedClock;
  readonly debounceMs: number;
  readonly intervalMs: number;
  private _debounceDeadlineMs: number | null = null;
  private _nextIntervalMs: number;

  constructor(init: FeedSavePolicyInit) {
    this._clock = init.clock;
    this.debounceMs = init.debounceMs ?? FeedConstants.saveDebounceMs;
    this.intervalMs = init.intervalMs ?? FeedConstants.periodicSaveMs;
    this._nextIntervalMs = this._clock.nowMs() + this.intervalMs;
  }

  /** Time the armed debounce timer fires, or null. */
  get debounceDeadlineMs(): number | null {
    return this._debounceDeadlineMs;
  }

  /** Earliest time poll can return a reason. */
  get nextDeadlineMs(): number {
    const d = this._debounceDeadlineMs;
    return d === null || d > this._nextIntervalMs ? this._nextIntervalMs : d;
  }

  /** An unsaved change happened. Arms the timer when not armed (Dart ??=); returns the time it fires. */
  markChanged(): number {
    let d = this._debounceDeadlineMs;
    if (d === null) {
      d = this._clock.nowMs() + this.debounceMs;
      this._debounceDeadlineMs = d;
    }
    return d;
  }

  /** A like/meh happened: cancel the timer and save now. */
  markDeliberate(): FeedSaveReason {
    this._debounceDeadlineMs = null;
    return FeedSaveReason.deliberate;
  }

  /**
   * Saves due at the current time. A due timer is disarmed; passed interval ticks advance to the next future tick
   * and count only when visible.
   */
  poll(init: { visible: boolean }): FeedSaveReason[] {
    const now = this._clock.nowMs();
    const due: FeedSaveReason[] = [];
    const d = this._debounceDeadlineMs;
    if (d !== null && now >= d) {
      this._debounceDeadlineMs = null;
      due.push(FeedSaveReason.debounce);
    }
    if (now >= this._nextIntervalMs) {
      while (now >= this._nextIntervalMs) {
        this._nextIntervalMs += this.intervalMs;
      }
      if (init.visible) due.push(FeedSaveReason.interval);
    }
    return due;
  }

  /** The page was hidden. */
  onHidden(): FeedSaveReason {
    return FeedSaveReason.hidden;
  }

  /** The user left the feed. */
  onLeaveFeed(): FeedSaveReason {
    return FeedSaveReason.leaveFeed;
  }
}
