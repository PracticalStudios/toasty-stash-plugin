/**
 * IV-01 listRetry.ts: the quiet retry of a failed list read (the viewer's list, a viewer page, a gallery grid page).
 * No failure text, no Retry button: while a failed read is on screen, `onRetry` is called on a backoff.
 *
 * Port of the app's lib/ui/states/quiet_list_retry.dart (QuietListRetry, lines 5-204) without the widget:
 *   rules of the header ..................... 5-37
 *   backoff, slowAfter, slow ................ 69-79  -> LIST_RETRY_BACKOFF_MS, LIST_RETRY_SLOW_AFTER, LIST_RETRY_SLOW_MS
 *   per retryKey / retrySlot tries .......... 28-33, 65-67, 85-105 -> the WeakMap book below
 *   _syncReads .............................. 107-115
 *   TickerMode (a covered route) ............ 117-143 -> setActive(false / true)
 *   didUpdateWidget (serverBack, timed) ..... 145-164 -> update({ serverBack, timed, reads, onRetry })
 *   _arm / _retry / dispose ................. 166-200
 * The app defers the immediate retries to the next frame (addPostFrameCallback); here they run inside the call that
 * caused them (update / setActive), which the view makes from an effect, not from a render.
 *
 * Plan rule A3 (PLAN-GALLERY): waits of 1, 2, 4, 8, 16, 30 s (6 tries), then every 5 min; a try also runs when the
 * server answers again. This is NOT src/core/quietRetry.ts (the server reconnect, 3..60 s).
 * Rule IV-220: a list that failed to read is read again quietly when the server answers again.
 * Rule IV-032 / IV-218: a failed page / list waits for this retry; nothing else reads it again.
 *
 * Timers only through the injected Scheduler (no setTimeout / Date.now here), so tests drive it with a fake clock.
 * Memory: one timer per retry, and per retryKey one small record per retrySlot (weakly held by the key).
 */

import type { Scheduler } from "../core/api";

/** Waits of the fast lane in ms; the last one repeats until LIST_RETRY_SLOW_AFTER tries (quiet_list_retry.dart:70-77). */
export const LIST_RETRY_BACKOFF_MS: ReadonlyArray<number> = [1000, 2000, 4000, 8000, 16000, 30000];
/** Tries after which the slow lane starts (quiet_list_retry.dart:78). */
export const LIST_RETRY_SLOW_AFTER = 6;
/** The slow lane's wait in ms: 5 min (quiet_list_retry.dart:79). */
export const LIST_RETRY_SLOW_MS = 300000;

/** The wait before the next try after `tries` counted tries (quiet_list_retry.dart:176-181). */
export function listRetryWait(tries: number): number {
  if (tries >= LIST_RETRY_SLOW_AFTER) return LIST_RETRY_SLOW_MS;
  const i = Math.min(Math.max(tries, 0), LIST_RETRY_BACKOFF_MS.length - 1);
  return LIST_RETRY_BACKOFF_MS[i]!;
}

/** One read's retry state (quiet_list_retry.dart:85-90). */
interface Backoff {
  tries: number;
  reads: number | null;
}

/** Tries per retryKey and retrySlot, weakly held by the key (the app's Expando, quiet_list_retry.dart:65-67). */
const book = new WeakMap<object, Map<unknown, Backoff>>();

export interface ListRetryOptions {
  readonly scheduler: Scheduler;
  /** The read to try again (for a list: `() => void list.retry()`; a page: `() => void list.retryFailedIn(a, b)`). */
  readonly onRetry: (() => void) | null;
  /** True (default): its own backoff timer. False (a connectivity failure): no timer; only serverBack retries. */
  readonly timed?: boolean;
  /** A counter of "the server answers again" events; a change retries at once and starts the backoff over. */
  readonly serverBack?: number;
  /** The list object: keeps the tries across a remount of the view (a new failure continues the backoff). */
  readonly retryKey?: object | null;
  /** Which read of retryKey this is (a list page number); null: the whole list. Compared with SameValueZero. */
  readonly retrySlot?: string | number | null;
  /**
   * Successful reads of the read this retries (list.reads for the list, list.readsAt(index) for a page); a change
   * starts the backoff over. Must not be a count that onRetry's own read can change on failure. Null: only serverBack
   * resets the backoff.
   */
  readonly reads?: number | null;
  /** False while the view is covered (the app's TickerMode off). Default true. */
  readonly active?: boolean;
}

export interface ListRetryUpdate {
  readonly onRetry?: (() => void) | null;
  readonly timed?: boolean;
  readonly serverBack?: number;
  readonly reads?: number | null;
}

export interface ListRetry {
  /** New values from the view (the app's didUpdateWidget). */
  update(next: ListRetryUpdate): void;
  /** Covered (false) or shown (true). A retry that came due while covered runs when shown again. */
  setActive(active: boolean): void;
  /** Counted tries so far (shared by key and slot). */
  tries(): number;
  /** The wait now armed in ms, or null when no timer runs. */
  armedWaitMs(): number | null;
  /** True when a retry came due while covered and waits for setActive(true). */
  due(): boolean;
  /** The view went away: the timer stops; the tries stay in the book for the key and slot. */
  dispose(): void;
}

export function createListRetry(opts: ListRetryOptions): ListRetry {
  const scheduler = opts.scheduler;
  let onRetry = opts.onRetry;
  let timed = opts.timed ?? true;
  let serverBack = opts.serverBack ?? 0;
  let reads: number | null = opts.reads ?? null;
  let active = opts.active ?? true;
  const own: Backoff = { tries: 0, reads: null };
  const key = opts.retryKey ?? null;
  const slot = opts.retrySlot ?? null;
  let timer: number | null = null;
  let armedWait: number | null = null;
  let isDue = false;
  /** Whether the retry that came due while covered is a backoff step (timed) or not (server back). */
  let dueCounts = true;
  let disposed = false;

  function backoff(): Backoff {
    if (key === null) return own;
    let slots = book.get(key);
    if (slots === undefined) {
      slots = new Map<unknown, Backoff>();
      book.set(key, slots);
    }
    let b = slots.get(slot);
    if (b === undefined) {
      b = { tries: 0, reads: null };
      slots.set(slot, b);
    }
    return b;
  }

  /** A read succeeded since the tries were counted: start over (quiet_list_retry.dart:107-115). */
  function syncReads(): void {
    if (reads === null) return;
    const b = backoff();
    if (b.reads === reads) return;
    if (b.reads !== null) b.tries = 0;
    b.reads = reads;
  }

  function cancel(): void {
    if (timer !== null) scheduler.clearTimeout(timer);
    timer = null;
    armedWait = null;
  }

  function arm(): void {
    cancel();
    if (!timed || disposed) return;
    const wait = listRetryWait(backoff().tries); // rule A3: 1, 2, 4, 8, 16, 30 s, then 5 min
    armedWait = wait;
    timer = scheduler.setTimeout(() => {
      timer = null;
      armedWait = null;
      if (disposed) return;
      if (!active) {
        isDue = true;
        return;
      }
      retry(true);
    }, wait);
  }

  function retry(count: boolean): void {
    if (disposed) return;
    if (count) backoff().tries++;
    onRetry?.();
    // Still failing after this read, the retry stays and the next wait starts; a read that succeeds makes the view
    // drop this retry (dispose).
    if (!disposed) arm();
  }

  syncReads();
  arm();

  return {
    update(next) {
      if (disposed) return;
      if (next.onRetry !== undefined) onRetry = next.onRetry;
      if (next.reads !== undefined) reads = next.reads;
      syncReads();
      const nextServerBack = next.serverBack ?? serverBack;
      const nextTimed = next.timed ?? timed;
      const timedChanged = nextTimed !== timed;
      timed = nextTimed;
      if (nextServerBack !== serverBack) {
        serverBack = nextServerBack;
        // Rule IV-220: the server answers again: retry at once; it is not a backoff step, the next wait is 1 s.
        backoff().tries = 0;
        if (!active) {
          cancel();
          isDue = true;
          dueCounts = false;
          return;
        }
        retry(false);
      } else if (timedChanged) {
        arm();
      }
    },
    setActive(next) {
      if (disposed || next === active) return;
      active = next;
      if (active && isDue) {
        isDue = false;
        const count = dueCounts;
        dueCounts = true;
        retry(count);
      }
    },
    tries() {
      return backoff().tries;
    },
    armedWaitMs() {
      return armedWait;
    },
    due() {
      return isDue;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      cancel();
    },
  };
}
