/**
 * FD-06: the Feed's previews. Which card plays, when it starts and stops, the quiet retry and the sound rules, on the
 * player's PreviewPool (PL-02). Logic first (`pickPlayingCard`, `planFeedPreviews`, `createFeedPreviews`: no DOM, no
 * timers except Platform.scheduler), then one thin React binding (`useFeedPreviews`) that measures the cards on screen
 * and feeds the logic. No card drawing: the media frame and its states are FD-05's (it reads `stateOf` / `subscribe`).
 *
 * Ported from the app (StashTV-Flutter lib/features/feed/): state/feed_previews.dart, state/feed_previews_retry.dart,
 * domain/feed_tracking.dart (pickCurrentCard, planFeedPreviews), feed_root_screen.dart (_measure, _syncShown, the
 * generation release), player/domain/stream_fallback.dart (quiet retry delays). Inventory: FS-133..FS-165 (fates in
 * research/fate-feed-state.md), F-029..F-042; decision D68; component rows C-F17, C-F19, C-F23.
 *
 * Rules (the test writer's list with how to trigger each is in the FD-06 test writer note):
 *  V1 The playing card is the SCENE card with the largest visible share of its media frame, at least 0.5, measured
 *     against the list area under the top strip (feed_tracking.dart 10-26; feed_root_screen.dart 430-477; F-029, F-030,
 *     FS-134). Ties go to the card higher on screen (the app: the lower index). No card at 0.5: none plays.
 *  V2 No settle delay: the app measures after every frame and every scroll (feed_root_screen.dart 380-395) and starts
 *     the new card at once; the binding measures once per animation frame. Fast scrolling therefore moves the playing
 *     card with the scroll, as in the app.
 *  V3 One card plays (D68, FS-134); the previous card is paused when the playing card changes (FS-156). A card that has
 *     been the playing card is not released while it stays in the plan (FS-136).
 *  V4 The plan (planFeedPreviews, feed_tracking.dart 72-100; FS-132, FS-135, FS-154): players = min(maxPlayers, 3).
 *     Preload Off (0): only the playing card holds an element. Normal (1) and More (2): the playing card and the next
 *     scene card (prepared: loading, paused). The card two ahead is KEPT if it already holds
 *     an element but never given one: the app only fetches its start into a video start cache, which the plugin does
 *     not have (PL-02). The card three ahead (More) is never kept: with it, scrolling up held 4 elements against the app's 3
 *     (feed_previews.dart 139). Every card outside the plan gives its element back to the pool (FS-136).
 *  V5 Quiet retry (feed_previews_retry.dart 1-23; stream_fallback.dart 18-28; D150; FS-140..FS-143, FS-165): only the
 *     playing card; after the pool reports "failed" the card is claimed again after 5, 15, 30, 60, 60 ... s, at most 10
 *     times per card key in this Feed; a change of the playing card cancels the waiting retry (the count stays); a card
 *     that plays again resets its count. A card that scrolls away and comes back is claimed again at once (released).
 *  V6 Sound (decision D68 and this piece's ruling; FS-144, FS-146, FS-147; C-F23): every preview starts muted, every
 *     time a card becomes the playing card. `setMuted(false)` unmutes ONLY the playing card (the pool keeps any other
 *     element muted and plays it only once the page has had a user gesture, PL-02 P12); the next card that plays starts
 *     muted again. Stash's "sound on preview" setting is never read. Each unmute reports the card as played
 *     (`onPlayed`, the controller's cardPlayed: FS-121).
 *  V7 Nothing plays by itself when `setAllowed(false)`: the binding passes false with reduced motion on, with the
 *     previews setting off (ScreenSettings.homePreviews, D68.4) and in a layout of more than one column (D68.2; the
 *     plan row). Every element is then given back.
 *  V8 Hidden (Platform.lifecycle "hidden" / "leaving", FD-01 fix 1) or suspended (a sheet, the pager): every element is
 *     given back (FS-158, F-031); the playing card's position is returned by `suspend` for the pager. Visible again and
 *     resumed: the card is picked again from the last measure and plays (FS-159).
 *  V9 A new list (`listReplaced`, the controller's generation: F-042, FS-157): every element given back, no card plays.
 *  V10 Watch progress (FS-122, FS-123): while a card plays, its position is read every PROGRESS_POLL_MS and reported as
 *     a fraction of the scene's length (`durationFor`) each time it rises by more than 0.02. Only when the assembly
 *     passes `durationFor` and `onProgress` (meaningful only when `mediaFor` gives the scene's own stream, whose clock
 *     is the scene's).
 *  V11 Late or foreign pool events never act: an event is matched to a card this controller holds; an element the
 *     pool took back (phase "idle") is forgotten and claimed again at the next measure (FS-155).
 *  V12 Playback speed (FS-131, F-036): `setSpeed` applies to every held element and to every later claim.
 *
 * Memory: one record per held element (at most 3), one retry count per card that failed (bounded by the Feed window of
 * 200 cards per list; cleared on dispose), the last measure (the cards on screen). Each measure is O(cards on screen).
 */

import * as React from "react";
import type { ItemKey, Platform, Unsubscribe } from "../core/api";
import type { PlayerPhase, PreviewHandle, PreviewPool } from "../player/api";
import { QUIET_RETRY_LIMIT, quietRetryDelayMs } from "../player/retry";
import type { FeedCardVisibility, FeedPreviewCardState, FeedPreviews, FeedPreviewsDeps } from "./api";

/** A card counts as playing-eligible at half visible. App: domain/feed_tracking.dart line 11
 *  (feedIntersectionThreshold = 0.5), used by pickCurrentCard lines 15-26. */
export const FEED_PREVIEW_VISIBLE_THRESHOLD = 0.5;
/** Most preview players the Feed keeps (N, N+1, N+2). App: domain/feed_tracking.dart line 60
 *  (FeedPreviewPlan.maxPlayers = 3). */
export const FEED_PREVIEW_MAX_PLAYERS = 3;
/** Watch progress is reported when it rises by more than this. App: state/feed_previews.dart lines 433-438. */
export const FEED_PREVIEW_PROGRESS_STEP = 0.02;
/** How often the playing card's position is read (web only: PreviewPool sends no position events; the app's player
 *  pushed a snapshot on every position change, state/feed_previews.dart 423-440). */
export const PROGRESS_POLL_MS = 250;
/** Settle delay before a card starts: none. App: feed_root_screen.dart 380-395 and 430-477 measure after every frame
 *  and every scroll and call FeedPreviews.setCurrent at once; state/feed_previews.dart 195-263 opens and plays at once. */
export const FEED_PREVIEW_SETTLE_MS = 0;

// =====================================================================================================================
// Pure rules
// =====================================================================================================================

/**
 * V1: the playing card. The app's pickCurrentCard (feed_tracking.dart 15-26): the highest visible share at or above
 * 0.5 among scene cards, ties to the lower index (here: the smaller top, then the earlier entry). `current` is not used
 * by the app's rule (it has no keep threshold; the interface comment's "keep threshold" does not exist in the app):
 * kept for the interface's signature. Pure; O(cards).
 */
export function pickPlayingCard(cards: ReadonlyArray<FeedCardVisibility>, current: ItemKey | null): ItemKey | null {
  void current;
  let best: FeedCardVisibility | null = null;
  for (const c of cards) {
    if (!c.isScene || !Number.isFinite(c.ratio) || c.ratio < FEED_PREVIEW_VISIBLE_THRESHOLD) continue;
    if (best === null || c.ratio > best.ratio || (c.ratio === best.ratio && c.topPx < best.topPx)) best = c;
  }
  return best === null ? null : best.key;
}

export interface FeedPreviewPlan {
  /** Cards that get an element now, the playing card first. */
  readonly now: ReadonlyArray<ItemKey>;
  /** Cards allowed to keep an element they already hold (now plus the app's warm cards). */
  readonly keep: ReadonlySet<ItemKey>;
}

/**
 * V4: planFeedPreviews (feed_tracking.dart 72-100). `sceneKeys`: the scene cards in feed order. `ahead`: Preload next
 * videos 0 / 1 / 2. A current key not in `sceneKeys` (the list did not say its scenes yet) plays alone (the app
 * prepared nothing then: its list always held the key; a difference only before setScenes). Pure; O(scene cards).
 */
export function planFeedPreviews(sceneKeys: ReadonlyArray<ItemKey>, currentKey: ItemKey | null, maxPlayers: number,
  ahead: number): FeedPreviewPlan {
  if (currentKey === null) return { now: [], keep: new Set() };
  const players = Math.max(1, Math.min(FEED_PREVIEW_MAX_PLAYERS, Math.floor(Number.isFinite(maxPlayers) ? maxPlayers : 1)));
  const i = sceneKeys.indexOf(currentKey);
  if (i < 0 || ahead <= 0) return { now: [currentKey], keep: new Set([currentKey]) };
  const now: ItemKey[] = [];
  for (let k = i; k < sceneKeys.length && k < i + players && k < i + 2; k++) now.push(sceneKeys[k] as ItemKey);
  const keep = new Set<ItemKey>(now);
  const later = players >= 3 && i + 2 < sceneKeys.length ? sceneKeys[i + 2] : undefined;
  if (later !== undefined) keep.add(later);
  // The card past `later` (More) is the app's `farther`: only its start is fetched, never a player (feed_tracking.dart
  // 53-58, feed_previews.dart 139 "Most players held ... at most 3"). The plugin has no start cache, so it holds nothing
  // for it: an element it still holds from a scroll up is given back, which keeps the held set at N, N+1, N+2 (3).
  return { now, keep };
}

// =====================================================================================================================
// The controller
// =====================================================================================================================

// FeedPreviewCardState, FeedPreviewsDeps and the full FeedPreviews are declared in ./api (interface batch 6 items 11, 12).

interface Slot {
  readonly key: ItemKey;
  readonly handle: PreviewHandle;
  readonly container: HTMLElement;
  readonly src: string;
  phase: PlayerPhase;
  muted: boolean;
  reported: number;
  /** play() was asked and not undone by a pause (ours or the element's): no second play() per measure. */
  started: boolean;
}

export function createFeedPreviews(deps: FeedPreviewsDeps): FeedPreviews {
  const { pool, platform } = deps;
  const log = platform.log;
  const maxPlayers = Math.max(1, Math.min(FEED_PREVIEW_MAX_PLAYERS, Math.floor(deps.maxPlayers ?? FEED_PREVIEW_MAX_PLAYERS)));
  let ahead: 0 | 1 | 2 = deps.preloadNext ?? 1;
  let speed = 1;

  const slots = new Map<ItemKey, Slot>();
  const retries = new Map<ItemKey, number>();
  const listeners = new Set<(key: ItemKey | null) => void>();
  const noMedia = new Set<ItemKey>();
  let sceneKeys: ReadonlyArray<ItemKey> = [];
  let lastCards: ReadonlyArray<FeedCardVisibility> = [];
  /** The app's _current: kept while suspended or hidden (remembered for resume). */
  let current: ItemKey | null = null;
  let retryTimer: number | null = null;
  let retryKey: ItemKey | null = null;
  let pollTimer: number | null = null;
  let pageHidden = platform.lifecycle.phase() !== "visible";
  let suspended = false;
  let allowed = true;
  let disposed = false;
  let lastNotified: ItemKey | null | undefined;

  const active = (): boolean => !disposed && !pageHidden && !suspended && allowed;
  const playingKey = (): ItemKey | null => (active() ? current : null);

  function notify(force = false): void {
    const k = playingKey();
    if (!force && k === lastNotified) return;
    lastNotified = k;
    for (const l of [...listeners]) {
      try {
        l(k);
      } catch (err) {
        log.warn("[toasty] feed preview listener threw", err instanceof Error ? err.message : String(err));
      }
    }
  }

  // ---- retry (V5) ---------------------------------------------------------------------------------------------------
  function cancelRetry(): void {
    if (retryTimer !== null) platform.scheduler.clearTimeout(retryTimer);
    retryTimer = null;
    retryKey = null;
  }
  function scheduleRetry(key: ItemKey): void {
    if (disposed || key !== current) return;
    const done = retries.get(key) ?? 0;
    if (done >= QUIET_RETRY_LIMIT) {
      log.info("[toasty] feed preview: quiet retries used up", { key });
      return;
    }
    cancelRetry();
    retryKey = key;
    retryTimer = platform.scheduler.setTimeout(() => {
      retryTimer = null;
      retryKey = null;
      const slot = slots.get(key);
      if (!active() || current !== key || slot === undefined || slot.phase !== "failed") return;
      retries.set(key, done + 1);
      releaseSlot(key);
      current = null;
      setCurrent(key);
    }, quietRetryDelayMs(done));
  }

  // ---- progress (V10) -----------------------------------------------------------------------------------------------
  function stopPoll(): void {
    if (pollTimer !== null) platform.scheduler.clearTimeout(pollTimer);
    pollTimer = null;
  }
  function startPoll(): void {
    if (pollTimer !== null || !deps.onProgress || !deps.durationFor) return;
    const tick = (): void => {
      pollTimer = null;
      const slot = current === null ? undefined : slots.get(current);
      if (!active() || slot === undefined || slot.phase !== "playing") return;
      const dur = deps.durationFor?.(slot.key) ?? null;
      if (dur !== null && dur > 0) {
        const pct = slot.handle.positionSec() / dur;
        if (Number.isFinite(pct) && pct > slot.reported + FEED_PREVIEW_PROGRESS_STEP) {
          slot.reported = pct;
          try {
            deps.onProgress?.(slot.key, Math.min(1, pct));
          } catch (err) {
            log.warn("[toasty] feed preview progress listener threw", err instanceof Error ? err.message : String(err));
          }
        }
      }
      pollTimer = platform.scheduler.setTimeout(tick, PROGRESS_POLL_MS);
    };
    pollTimer = platform.scheduler.setTimeout(tick, PROGRESS_POLL_MS);
  }

  // ---- elements -----------------------------------------------------------------------------------------------------
  function releaseSlot(key: ItemKey): void {
    const slot = slots.get(key);
    if (slot === undefined) return;
    slots.delete(key); // first: the pool's "idle" event then finds no slot (V11)
    slot.handle.release();
  }
  function releaseAll(): void {
    cancelRetry();
    stopPoll();
    for (const k of [...slots.keys()]) releaseSlot(k);
  }

  /** The app's _prepare: an element for `key`; the playing card plays. */
  function prepare(key: ItemKey): void {
    const container = deps.containerFor(key);
    const have = slots.get(key);
    if (have !== undefined && (container === null || have.container === container)) {
      if (key === current) playSlot(have);
      return;
    }
    if (container === null) return; // not drawn yet: the next measure tries again
    const media = deps.mediaFor(key);
    if (media === null) {
      if (!noMedia.has(key)) {
        noMedia.add(key);
        log.info("[toasty] feed preview: no media for the card", { key });
      }
      return;
    }
    if (have !== undefined) releaseSlot(key); // the card's frame was drawn again: a new container
    let handle: PreviewHandle;
    try {
      handle = pool.claim({ key, container, src: media.src, fallbackSrc: media.fallbackSrc, startSec: media.startSec, loop: true });
    } catch (err) {
      log.warn("[toasty] feed preview: claim failed", err instanceof Error ? err.message : String(err));
      return;
    }
    const slot: Slot = { key, handle, container, src: media.src, phase: "loading", muted: true, reported: 0, started: false };
    slots.set(key, slot);
    handle.setMuted(true);
    if (speed !== 1) handle.setSpeed(speed);
    if (key === current) playSlot(slot);
  }

  function playSlot(slot: Slot): void {
    if (!active() || slot.key !== current) return;
    if (slot.phase === "failed") {
      // Becoming the playing card while failed: the quiet retry (the app left such a slot failed until it scrolled
      // away; listed as a difference).
      if (retryKey !== slot.key && (retries.get(slot.key) ?? 0) < QUIET_RETRY_LIMIT) scheduleRetry(slot.key);
      return;
    }
    if (slot.started) return;
    slot.started = true;
    slot.handle.play();
    startPoll();
  }

  function pauseSlot(slot: Slot | undefined): void {
    if (slot === undefined) return;
    slot.started = false;
    slot.handle.pause();
  }

  /** The app's setCurrent (feed_previews.dart 195-263) without the hand-off parts (FS-150..152 are D: not ported). */
  function setCurrent(key: ItemKey | null): void {
    if (disposed) return;
    if (key === null) {
      if (current === null) return;
      pauseSlot(slots.get(current));
      current = null;
      cancelRetry();
      stopPoll();
      notify();
      return;
    }
    if (!active()) {
      current = key; // remembered for resume
      return;
    }
    const before = current;
    if (key === current && slots.has(key)) {
      prepare(key); // same card: a redrawn frame gets a new claim; a held one keeps playing
      notify();
      return;
    }
    if (key !== current) cancelRetry();
    current = key;
    const plan = planFeedPreviews(sceneKeys, key, maxPlayers, ahead);
    if (before !== null && before !== key) {
      const b = slots.get(before);
      if (b !== undefined) {
        pauseSlot(b);
        if (!b.muted) {
          b.muted = true;
          b.handle.setMuted(true);
        }
      }
    }
    const cur = slots.get(key);
    if (cur !== undefined && !cur.muted) {
      cur.muted = true; // V6: a card that becomes the playing card starts muted
      cur.handle.setMuted(true);
    }
    for (const k of [...slots.keys()]) if (!plan.keep.has(k)) releaseSlot(k);
    stopPoll();
    for (const k of plan.now) prepare(k);
    notify();
  }

  function repick(): void {
    if (!active()) return;
    setCurrent(pickPlayingCard(lastCards, current));
  }

  // ---- pool events (V5, V11) ----------------------------------------------------------------------------------------
  const offPool = pool.subscribe((e) => {
    if (disposed) return;
    const slot = slots.get(e.key);
    if (slot === undefined) return;
    if (e.phase === "idle") {
      // The pool gave the element to another claim: forget it; the next measure claims again.
      slots.delete(e.key);
      if (e.key === current) stopPoll();
      notify(true);
      return;
    }
    const was = slot.phase;
    slot.phase = e.phase;
    if (e.phase === "paused" || e.phase === "failed" || e.phase === "ended") slot.started = false;
    if (e.phase === "failed" && was !== "failed") {
      log.info("[toasty] feed preview failed", { key: e.key, retry: e.key === current });
      if (e.key === current) {
        stopPoll();
        scheduleRetry(e.key);
      }
    } else if (e.phase === "playing") {
      retries.delete(e.key); // FS-143
      if (e.key === current) startPoll();
    }
    notify(true);
  });

  // ---- page lifecycle (V8) ------------------------------------------------------------------------------------------
  const offLife = platform.lifecycle.subscribe((phase) => {
    if (disposed) return;
    const hidden = phase !== "visible";
    if (hidden === pageHidden) return;
    pageHidden = hidden;
    if (hidden) {
      releaseAll();
      notify();
    } else {
      repick();
      notify();
    }
  });

  return {
    visibility(cards) {
      if (disposed) return;
      lastCards = cards;
      if (!active()) {
        if (allowed) current = pickPlayingCard(cards, current); // remembered while hidden or suspended
        return;
      }
      setCurrent(pickPlayingCard(cards, current));
    },
    playingKey,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    suspend(reason) {
      if (disposed) return null;
      const slot = current === null ? undefined : slots.get(current);
      const out = slot !== undefined && active() ? { key: slot.key, positionSec: slot.handle.positionSec() } : null;
      suspended = true;
      log.info("[toasty] feed previews suspended", { reason });
      releaseAll();
      notify();
      return out;
    },
    resume() {
      if (disposed || !suspended) return;
      suspended = false;
      repick();
      notify();
    },
    setMuted(muted) {
      if (disposed || current === null) return;
      const slot = slots.get(current);
      if (slot === undefined || !active()) return;
      slot.muted = muted;
      slot.handle.setMuted(muted);
      if (!muted) {
        try {
          deps.onPlayed?.(slot.key);
        } catch (err) {
          log.warn("[toasty] feed preview played listener threw", err instanceof Error ? err.message : String(err));
        }
      }
      notify(true);
    },
    dispose() {
      if (disposed) return;
      releaseAll();
      disposed = true;
      current = null;
      offPool();
      offLife();
      retries.clear();
      notify();
      listeners.clear();
    },
    setScenes(keys) {
      sceneKeys = keys;
    },
    listReplaced() {
      if (disposed) return;
      releaseAll();
      current = null;
      lastCards = [];
      noMedia.clear();
      notify();
    },
    setAllowed(next) {
      if (disposed || next === allowed) return;
      allowed = next;
      if (!next) {
        releaseAll();
        current = null;
        notify();
      } else {
        repick();
        notify();
      }
    },
    setSpeed(next) {
      speed = Number.isFinite(next) && next > 0 ? next : 1;
      for (const s of slots.values()) s.handle.setSpeed(speed);
    },
    setPreloadNext(value) {
      if (value === ahead) return;
      ahead = value;
      // The app (feed_previews.dart 148-155): the live plan follows at once.
      if (active() && current !== null) {
        const k = current;
        current = null;
        setCurrent(k);
      }
    },
    stateOf(key) {
      const s = slots.get(key);
      if (s === undefined) return null;
      const isPlaying = active() && key === current;
      return { phase: s.phase, playing: isPlaying, muted: s.muted, retrying: s.phase === "failed" && retryKey === key };
    },
    muted() {
      const s = current === null ? undefined : slots.get(current);
      return s === undefined || !active() ? true : s.muted;
    },
  };
}

// =====================================================================================================================
// The thin binding to the page
// =====================================================================================================================

export interface UseFeedPreviewsArgs {
  /** Made once (the first render's deps); disposed on unmount. */
  readonly deps: FeedPreviewsDeps;
  /** The scroll container of the list; null = the window. */
  readonly scrollRoot: HTMLElement | null;
  /** Height covered at the top of the scroll area (the Feed's top strip), px. */
  readonly topInsetPx: number;
  /** The keys of the cards drawn around the view (the list's visible range or exact set; a superset is fine: each is
   *  measured). */
  readonly keysInView: ReadonlyArray<ItemKey>;
  readonly isScene: (key: ItemKey) => boolean;
  /** The scene cards in feed order. */
  readonly sceneKeys: ReadonlyArray<ItemKey>;
  /** The list's generation (FeedViewState.generation): a change gives every element back (V9). */
  readonly generation: number;
  /** Columns of the list: autoplay only in one column (D68). */
  readonly columns: number;
  /** ScreenSettings.homePreviews ("Preview videos", D68.4). */
  readonly previewsOn: boolean;
  /** FeedSettings.playbackSpeed. */
  readonly speed: number;
  readonly preloadNext: 0 | 1 | 2;
}

/** Visible share of `r` inside [top, bottom] (feed_root_screen.dart 453-456). */
export function visibleShare(r: { top: number; bottom: number }, top: number, bottom: number): number {
  const h = r.bottom - r.top;
  if (!(h > 0)) return 0;
  const seen = Math.min(r.bottom, bottom) - Math.max(r.top, top);
  return Math.max(0, Math.min(h, seen)) / h;
}

function prefersReducedMotion(): boolean {
  try {
    return typeof window !== "undefined" && !!window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/**
 * The binding: measures the media frames of the cards in view once per animation frame after a scroll, a resize or a
 * change of the cards in view (V2), and passes the shares to the controller; follows reduced motion, the previews
 * setting and the column count (V7), the list's generation (V9), the speed and the preload setting. Returns the
 * controller (the Feed reads playingKey / stateOf / subscribe and calls setMuted, suspend, resume on it).
 */
export function useFeedPreviews(args: UseFeedPreviewsArgs): FeedPreviews {
  const ref = React.useRef<FeedPreviews | null>(null);
  if (ref.current === null) ref.current = createFeedPreviews(args.deps);
  const ctl = ref.current;
  const latest = React.useRef(args);
  latest.current = args;
  const frame = React.useRef<number | null>(null);
  const [reduced, setReduced] = React.useState<boolean>(prefersReducedMotion);

  const measure = React.useCallback((): void => {
    frame.current = null;
    const a = latest.current;
    const root = a.scrollRoot;
    let top = 0;
    let bottom = typeof window !== "undefined" ? window.innerHeight : 0;
    if (root !== null) {
      const rr = root.getBoundingClientRect();
      top = rr.top;
      bottom = rr.bottom;
    }
    top += a.topInsetPx;
    const cards: FeedCardVisibility[] = [];
    for (const key of a.keysInView) {
      const el = a.deps.containerFor(key);
      if (el === null) continue;
      const r = el.getBoundingClientRect();
      cards.push({ key, ratio: visibleShare(r, top, bottom), topPx: r.top - top, isScene: a.isScene(key) });
    }
    ctl.visibility(cards);
  }, [ctl]);

  const queue = React.useCallback((): void => {
    if (frame.current !== null) return;
    if (typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") {
      measure();
      return;
    }
    frame.current = window.requestAnimationFrame(measure);
  }, [measure]);

  React.useEffect(() => {
    const target: HTMLElement | Window = args.scrollRoot ?? window;
    target.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", queue);
    queue();
    return () => {
      target.removeEventListener("scroll", queue);
      window.removeEventListener("resize", queue);
    };
  }, [args.scrollRoot, queue]);

  React.useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return undefined;
    let mq: MediaQueryList;
    try {
      mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    } catch {
      return undefined;
    }
    const on = (): void => setReduced(mq.matches);
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, []);

  React.useEffect(() => {
    ctl.setScenes(args.sceneKeys);
  }, [ctl, args.sceneKeys]);

  const firstGeneration = React.useRef(args.generation);
  React.useEffect(() => {
    if (args.generation !== firstGeneration.current) {
      firstGeneration.current = args.generation;
      ctl.listReplaced();
      queue();
    }
  }, [ctl, args.generation, queue]);

  React.useEffect(() => {
    ctl.setAllowed(args.columns === 1 && args.previewsOn && !reduced);
    queue();
  }, [ctl, args.columns, args.previewsOn, reduced, queue]);

  React.useEffect(() => ctl.setSpeed(args.speed), [ctl, args.speed]);
  React.useEffect(() => ctl.setPreloadNext(args.preloadNext), [ctl, args.preloadNext]);

  // The cards in view changed (a render of the list): measure again.
  React.useEffect(() => {
    queue();
  }, [args.keysInView, queue]);

  React.useEffect(() => () => {
    if (frame.current !== null && typeof window !== "undefined") window.cancelAnimationFrame(frame.current);
    ctl.dispose();
  }, [ctl]);

  return ctl;
}
