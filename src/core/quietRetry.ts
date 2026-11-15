/**
 * Quiet background reconnect. Port of StashTV-Flutter lib/core/offline/quiet_retry.dart (class QuietRetry, 14-110): while the
 * server cannot be reached, one cheap request is sent after a growing pause (3 s, 6 s, 12 s, 24 s, 48 s, then every 60 s). Its
 * outcome goes through the connection tracker (the probe must be a request that records on it, e.g. a GraphQL request), so
 * the first answer flips the state back to online and every screen's reconnect hook reloads what it shows. Nothing is shown.
 * App wiring: the session starts it (server_session.dart:92, probe = the server version read, D57.7-8).
 *
 * Cost: one timer while offline and one small request per attempt; no work at all while online.
 */
import type { Scheduler } from "./api";
import type { OnlineTracker } from "./online";

/** Pauses between attempts in ms; the last one repeats (quiet_retry.dart:36-43). */
export const QUIET_RETRY_BACKOFF_MS: ReadonlyArray<number> = [3000, 6000, 12000, 24000, 48000, 60000];

export interface QuietRetryDeps {
  readonly online: OnlineTracker;
  readonly scheduler: Scheduler;
  /** The cheap request; its outcome must be recorded on `online` (a GraphQL client request does that). */
  readonly probe: () => Promise<unknown>;
  readonly backoffMs?: ReadonlyArray<number>;
}

export interface QuietRetry {
  /** Attempts sent since the server was last reached. */
  attempts(): number;
  /** A retry is waiting to fire. */
  pending(): boolean;
  dispose(): void;
}

export function createQuietRetry(deps: QuietRetryDeps): QuietRetry {
  const backoff = deps.backoffMs !== undefined && deps.backoffMs.length > 0 ? deps.backoffMs : QUIET_RETRY_BACKOFF_MS;
  let timer: number | null = null;
  let attempt = 0;
  let probing = false;
  let disposed = false;

  function schedule(): void {
    if (disposed || probing || timer !== null) return;
    const wait = backoff[Math.min(attempt, backoff.length - 1)]!;
    timer = deps.scheduler.setTimeout(() => { void fire(); }, wait);
  }
  async function fire(): Promise<void> {
    timer = null;
    if (disposed || deps.online.isOnline()) return;
    attempt++;
    probing = true;
    try {
      await deps.probe();
    } catch {
      // The tracker already recorded the outcome; a throw only means the attempt was abandoned.
    } finally {
      probing = false;
    }
    if (!disposed && !deps.online.isOnline()) schedule();
  }
  const off = deps.online.subscribe((on) => {
    if (on) {
      if (timer !== null) deps.scheduler.clearTimeout(timer);
      timer = null;
      attempt = 0;
    } else {
      schedule();
    }
  });
  if (!deps.online.isOnline()) schedule();
  return {
    attempts: () => attempt,
    pending: () => timer !== null,
    dispose(): void {
      disposed = true;
      if (timer !== null) deps.scheduler.clearTimeout(timer);
      timer = null;
      off();
    },
  };
}
