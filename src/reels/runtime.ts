/**
 * RL-03 runtime.ts: the one place with side effects for the Reels screen (interface: src/reels/types.ts
 * `createReelsRuntime`, ReelsRuntimeDeps, ReelsRuntime, ReelsViewState, rules RS3, RS4, RS6, RS7; core/api.ts R9; app:
 * lib/features/reels/ui/reels_runtime.dart (ReelsRuntime), ui/reels_players.dart 605-756 (cancelWork, the trackers),
 * domain/reels_watch.dart (ReelsWatchTrackers), ui/reels_screen.dart 236-360 (show / hide, likes, tracking, retry)).
 *
 * It feeds the pure machine (RL-01) intents, runs every effect the machine returns on the video pool, the data layer,
 * the user store, the shared likes and the pager host, and reports the results back as intents. It draws nothing.
 * One runtime (and its controller) lives for the page load, so the list, sort, filter and place survive leaving the
 * screen (R-006, R-010, D17 fix 4); `enter` / `leave` follow the screen.
 *
 * Rules (for the test writer; source in brackets):
 *  RT1  One handler per effect kind: `runEffect` is an exhaustive switch over ReelsEffect (a new kind is a compile
 *       error). Effects run in order; intents raised while effects run are queued and handled after (runtime 280-302).
 *       A handler that throws is logged ("[toasty] reels effect failed") and the next effect still runs.
 *  RT2  Pool effects map one to one (RS3): Preload->preload, PrepareSettled->prepareSettled, Play->play, Pause->pause,
 *       SetRepeat->setRepeat, StopSlots->stopSlots, StopAndClearAll->stopAndClearAll (also cancels page work, players
 *       708-717), ReleaseAll->releaseAll (also cancels page work), Seek->seek, SetSpeed->setSpeed,
 *       ApplyVolume->applyVolume (plus SoundState.setMuted(state.muted) when a SoundState is given).
 *  RT3  Page work (RS4, D17 fix 5): Preload / PrepareSettled are handed to the pool only while
 *       `acceptsPageWork(epoch)`; scene loads the pool makes go through the scene details (createReelsSceneDetails)
 *       and are answered "cancelled" when the epoch they started under is no longer accepted or when
 *       ReelsCancelPageWork aborted them (reels_players.dart 383-386). A settled scene read for an old epoch is
 *       dropped before it reaches the machine.
 *  RT4  Lists (runtime 451-508): a scenes answer reaches the machine only while `state.inFlight` is that request
 *       (R11); a full load that fails sets `loadFailure`, one that succeeds clears it and prunes the cards to the new
 *       list, the held slots and the details' scene (R09). A For you sort reads the For you service (source.ts).
 *  RT5  Saved filters (runtime 436-449): ReelsSavedFiltersLoaded or ReelsSavedFiltersFailed(error), logged.
 *  RT6  Preferences (RS7, R-011, R-012): ReelsStart gets `store.prefs("reels_prefs")` once the store has finished its
 *       first read (phase not "loading"); a failed read is logged as a warning and Reels still starts.
 *       ReelsPersistPrefs is ONE UserStore edit made with reelsPrefsEdit(prefs, store.newEditId(), clock.nowMs()).
 *  RT7  Details (runtime 110-111, 522-561): at most 8 full scenes are kept (oldest dropped); the settled reel's read
 *       gives ReelsSettledSceneLoaded(epoch, page, marker seconds or null); the info read gives ReelsSceneDetailLoaded(id or null) and `infoMissing`. An info answer that a newer
 *       info request has replaced is dropped [desktop difference: the beside panel asks once per settled reel].
 *  RT8  Play tracker (RS6; reels_players.dart 735-752, reels_watch.dart): ReelsStartWatchTracker makes ONE tracker
 *       (deps.tracker) with the length from server data (detail, else card, else the pool); it starts at once when the
 *       page already plays. The pool's events of that page and scene drive it: phase playing / not playing ->
 *       setPlaying(playing, position) ("buffering" keeps the last value), position -> position(), ended -> ended().
 *       ReelsReleaseWatchTracker -> releaseAt(last known position of that page, 0 when unknown).
 *  RT9  Lifecycle (core R9; PL-03 notes): "hidden" pauses the settled reel (pool.pause) and the tracker's bookkeeping
 *       (setPlaying(false)); a Play effect while hidden is held; "visible" plays the settled reel again unless the user
 *       had paused it; "leaving" calls releaseAt(position) on the tracker. Leaving Reels (`leave`) sends
 *       ReelsScreenLeft: the machine releases the tracker and then every element (ReleaseAll). [difference: the app
 *       hides the screen and releases its players when the app goes to the background, R-008; the interface rule
 *       says pause for a hidden tab.]
 *  RT10 Connection back (R9; reels_screen.dart 674-677): when Online turns online and the last full load failed with
 *       a connectivity error (offline, timeout), `retry()` runs: the failure is cleared and ReelsRetryLoad sent.
 *  RT11 Likes (reels_screen.dart 279, 678-681, 324-328): the scene ids of SharedLikes' "scene-<id>" keys are sent as
 *       ReelsLikesChanged at start, on every enter and on every change. ReelsSetLiked -> likes.setLiked(post of the
 *       card, liked, {watchedFraction}); no card known -> logged, nothing sent.
 *  RT12 Inputs (RS5): `input(action, source)` adds the settled reel's live values (playing from its phase, position
 *       from its last position report or seek, length from that report, else the pool) and sends one intent.
 *  RT13 No timers, no globals, no storage: time is the platform clock; the play tracker owns its own timer through
 *       the platform scheduler.
 *
 * Differences from the app (listed in the hand-back): no position timer (the pool reports positions about 4 times a
 * second while playing; the machine ignores samples that are not playing); no "two ahead" start-cache step (the pool
 * has no video start cache); the pool's own `wanted` stands in for the controller's wantsPreload; pre-cache
 * "prepared" reports are not sent to the machine (source.ts); hidden = pause, not release (RT9).
 */

import type { Logger, Platform, RequestOptions, Result, SharedLikes, StashData, ToastyError, Unsubscribe, UserStore,
  ReelsPrefsDoc, StoreChange } from "../core/api";
import type { SceneCardFields, SceneDetailFields } from "../core/contract";
import { isConnectivityError, toastyError } from "../core/errors";
import { feedPostOfScene } from "../foryou/pool";
import type { PlayableScene, PlayerEvent, PlayerPhase, PlayTracker, SoundState } from "../player/api";
import { reelsIntentOfAction } from "./intents";
import { reelsSlotFor } from "./pool";
import { readReelsPrefs, reelsPrefsChangedKeys, reelsPrefsEdit } from "./prefs";
import type { ReelsPrefKey } from "./prefs";
import { reelsProgressView } from "./progress";
import { reelsEffectiveVolume, reelsPrefsOf } from "./state";
import { reelsIntentOfPlayerEvent } from "./source";
import type { ReelsController, ReelsEffect, ReelsInputAction, ReelsInputSource, ReelsIntent, ReelsLiveValues,
  ReelsPageRequest, ReelsPrefs, ReelsRuntime, ReelsRuntimeDeps, ReelsSceneDetails, ReelsViewState } from "./types";

/** A first visit with no local copy waits this long for the store's first read, so a healthy store (about 0.3 s on a LAN) still gives the first page its saved
 *  sort, filter and picks. A slow or silent backend costs this much and no more (the first reel then starts on the defaults and the late answer is applied
 *  live); an absent backend (read_failed) starts at once. */
export const REELS_FIRST_PAINT_CAP_MS = 400;
/** The total wait (from the start of the wait) when the backend's ping has already answered ok when the short cap ends: the store is then alive
 *  and only slow, so the first reel still gets the saved order (measured: the answer came 0.45 s after the short cap at 150 ms round trip, 1.1 s at 400 ms). */
export const REELS_FIRST_PAINT_HEALTHY_CAP_MS = 1500;
/** The longest total wait while the backend's first ping is still in flight when the short cap ends (a loaded or slow link answers it after 0.4 s; the store
 *  is only read after the ping). A ping that answers ok in that time starts the healthy wait from its answer (REELS_FIRST_PAINT_HEALTHY_CAP_MS - REELS_FIRST_PAINT_CAP_MS
 *  more); one that does not (a hung backend) costs the first reel this much and no more. */
export const REELS_PING_WAIT_CAP_MS = 1500;
/** ReelsRuntime.detailCacheSize (runtime 111): full scenes kept for the settled page and the details. */
export const REELS_DETAIL_CACHE_SIZE = 8;

const SCENE_KEY_PREFIX = "scene-";

function cancelled(op: string): Result<never> {
  return { ok: false, error: toastyError("cancelled", "reels work cancelled", { operation: op }) };
}

function errorOf(op: string, e: unknown): ToastyError {
  return toastyError("unknown", e instanceof Error ? e.message : String(e), { operation: op });
}

function newAbort(): AbortController | null {
  return typeof AbortController === "function" ? new AbortController() : null;
}

// =====================================================================================================================
// Scene details: the one cache of full scenes (runtime 133-135, 522-537), shared by the pool's loads, the settled
// reel's read and the details panel.
// =====================================================================================================================

// ReelsSceneDetails: declared in ./types (interface batch 6 item 1).

/** RL-03: the scene details. `toPlayable` is PL-01's playableSceneOf with the browser's canPlayType and
 *  StashData.mediaUrl bound (the assembly's); `accepts` is the controller's acceptsPageWork. */
export function createReelsSceneDetails(deps: {
  readonly stash: StashData;
  readonly log: Logger;
  readonly toPlayable: (d: SceneDetailFields) => PlayableScene;
  readonly accepts: (epoch: number) => boolean;
}): ReelsSceneDetails {
  const { stash, log } = deps;
  const cache = new Map<string, SceneDetailFields>();
  interface Flight { readonly ctrl: AbortController | null; waiters: number; readonly promise: Promise<Result<SceneDetailFields | null>> }
  const flights = new Map<string, Flight>();
  let work = newAbort();
  let workEpoch: number | null = null;
  let disposed = false;

  const keep = (d: SceneDetailFields): void => {
    cache.delete(d.id);
    cache.set(d.id, d);
    while (cache.size > REELS_DETAIL_CACHE_SIZE) {
      const oldest = cache.keys().next().value as string;
      cache.delete(oldest);
    }
  };

  const startFlight = (id: string): Flight => {
    const ctrl = newAbort();
    const read = (async (): Promise<Result<SceneDetailFields | null>> => {
      try {
        return await stash.sceneDetail(id, ctrl ? { signal: ctrl.signal } : undefined);
      } catch (e) {
        return { ok: false, error: errorOf("reels.sceneDetail", e) };
      }
    })();
    // The flight is registered before its end is handled, so an answer (even a synchronous failure) always removes it.
    let made: Flight | null = null;
    const promise = read.then((r) => {
      if (made !== null && flights.get(id) === made) flights.delete(id);
      if (r.ok && r.value !== null && !disposed) keep(r.value);
      return r;
    });
    made = { ctrl, waiters: 0, promise };
    flights.set(id, made);
    return made;
  };

  const load = (id: string, signals: ReadonlyArray<AbortSignal | undefined> = []):
    Promise<Result<SceneDetailFields | null>> => {
    const have = cache.get(id);
    if (have) {
      keep(have);
      return Promise.resolve({ ok: true, value: have });
    }
    if (disposed) return Promise.resolve(cancelled("reels.sceneDetail"));
    for (const s of signals) {
      if (s?.aborted) return Promise.resolve(cancelled("reels.sceneDetail"));
    }
    const flight = flights.get(id) ?? startFlight(id);
    flight.waiters++;
    return new Promise((resolve) => {
      let done = false;
      const finish = (r: Result<SceneDetailFields | null>, gaveUp: boolean): void => {
        if (done) return;
        done = true;
        for (const s of signals) s?.removeEventListener("abort", onAbort);
        flight.waiters--;
        if (gaveUp && flight.waiters === 0 && flights.get(id) === flight) {
          flights.delete(id);
          flight.ctrl?.abort();
        }
        resolve(r);
      };
      const onAbort = (): void => finish(cancelled("reels.sceneDetail"), true);
      for (const s of signals) s?.addEventListener("abort", onAbort);
      void flight.promise.then((r) => finish(r, false));
    });
  };

  return {
    get: (id) => cache.get(id) ?? null,
    load,
    async loadPlayable(id, opts) {
      const epoch = workEpoch;
      const r = await load(id, [opts.signal, work?.signal]);
      if (!r.ok) return r;
      // RT3 (reels_players.dart 385-386): stale work never reaches a player.
      if (epoch !== null && !deps.accepts(epoch)) return cancelled("reels.loadScene");
      if (r.value === null) return { ok: true, value: null };
      try {
        return { ok: true, value: deps.toPlayable(r.value) };
      } catch (e) {
        log.warn("[toasty] reels scene could not be made playable", { sceneId: id });
        return { ok: false, error: errorOf("reels.toPlayable", e) };
      }
    },
    setWorkEpoch(epoch) {
      workEpoch = epoch;
    },
    workSignal: () => work?.signal,
    cancelWork() {
      work?.abort();
      work = newAbort();
    },
    dispose() {
      disposed = true;
      work?.abort();
      for (const f of flights.values()) f.ctrl?.abort();
      flights.clear();
      cache.clear();
    },
  };
}

// =====================================================================================================================
// The runtime
// =====================================================================================================================

// The view, the screen's calls (enter, leave, retry, trackingChanged) and the deps `scenes` and `sound` are declared
// in ./types (ReelsViewState, ReelsRuntime, ReelsRuntimeDeps; interface batch 6 items 1-3).

interface SlotRecord {
  page: number;
  sceneId: string;
  phase: PlayerPhase;
  playing: boolean;
  positionMs: number | null;
  durationMs: number | null;
}

interface TrackerRecord {
  readonly page: number;
  readonly sceneId: string;
  readonly t: PlayTracker;
  playing: boolean;
}

function durationSecOf(c: SceneCardFields | null | undefined): number | null {
  const d = c?.files[0]?.duration;
  return typeof d === "number" && d > 0 && Number.isFinite(d) ? d : null;
}

export function createReelsRuntime(deps: ReelsRuntimeDeps, controller: ReelsController): ReelsRuntime {
  const { platform, pool, source, store, likes, host } = deps;
  const log = platform.log;
  /** The wait after the last sort / filter change (see ReelsReloadSoon). */
  const REELS_RELOAD_SETTLE_MS = 300;
  let reloadTimer: number | null = null;
  const ownScenes = deps.scenes === undefined;
  const scenes: ReelsSceneDetails = deps.scenes ?? createReelsSceneDetails({
    stash: deps.stash, log,
    toPlayable: () => {
      throw new Error("no toPlayable: the pool's loads do not go through this cache");
    },
    accepts: (e) => controller.acceptsPageWork(e),
  });
  const life = newAbort();

  const cards = new Map<string, SceneCardFields>();
  const slots: Array<SlotRecord | null> = [null, null, null];
  const listeners = new Set<(v: ReelsViewState) => void>();
  const queue: ReelsIntent[] = [];
  let dispatching = false;
  let disposed = false;
  let starting = false;
  let wantEnter: { readonly panelBeside: boolean; readonly panelPushes?: boolean } | null = null;
  let loadFailure: ToastyError | null = null;
  let infoMissing = false;
  let infoFor: string | null = null;
  let tracker: TrackerRecord | null = null;
  /** The settled reel was paused (or a Play held) because the tab was hidden (RT9). */
  let hiddenPaused = false;
  let version = 0;
  let viewVersion = -1;
  let viewCache: ReelsViewState | null = null;
  let dirty = false;
  /** Stops waiting for the store's first read (dispose). */
  let waitStop: (() => void) | null = null;

  const state = () => controller.state;
  const settledPage = (): number | null => state().screen?.settledPage ?? null;
  const touch = (): void => {
    version++;
    dirty = true;
  };

  // ---- slot records (the pool's live values per page) -------------------------------------------------------------

  const recordOf = (page: number): SlotRecord | null => {
    const slot = reelsSlotFor(page);
    if (slot < 0) return null;
    const r = slots[slot];
    return r !== null && r.page === page ? r : null;
  };
  const recordFor = (page: number, sceneId: string): SlotRecord | null => {
    const slot = reelsSlotFor(page);
    if (slot < 0) return null;
    let r = slots[slot];
    if (r === null || r.page !== page || r.sceneId !== sceneId) {
      r = { page, sceneId, phase: "idle", playing: false, positionMs: null, durationMs: null };
      slots[slot] = r;
    }
    return r;
  };
  const clearRecords = (): void => {
    slots[0] = slots[1] = slots[2] = null;
  };

  const live = (): ReelsLiveValues => {
    const sc = state().screen;
    if (sc === null) return { isPlaying: false, positionMs: 0, durationMs: 0 };
    const page = sc.settledPage;
    const id = state().sceneIds[page];
    const r = recordOf(page);
    const ok = r !== null && r.sceneId === id;
    const dur = (ok ? r.durationMs : null) ?? pool.durationMsOf(page) ?? 0;
    return { isPlaying: ok ? r.playing : false, positionMs: ok ? r.positionMs ?? 0 : 0, durationMs: dur };
  };

  // ---- view ----------------------------------------------------------------------------------------------------------

  const view = (): ReelsViewState => {
    if (viewCache !== null && viewVersion === version && viewCache.state === state()) return viewCache;
    const s = state();
    const detailId = s.sceneDetailId;
    const v: ReelsViewState = {
      state: s,
      card: (id: string) => cards.get(id) ?? null,
      detail: detailId === null ? null : scenes.get(detailId),
      loadFailure,
      progress: s.screen === null ? null : reelsProgressView(s.screen),
      liked: (id: string) => likes.isLiked(SCENE_KEY_PREFIX + id),
      infoMissing,
      onScreen: s.screen !== null,
      live: live(),
    };
    viewCache = v;
    viewVersion = version;
    return v;
  };

  const notify = (): void => {
    dirty = false;
    if (disposed) return;
    const v = view();
    for (const l of [...listeners]) {
      try {
        l(v);
      } catch (e) {
        log.error("[toasty] reels view listener failed", e instanceof Error ? e.message : String(e));
      }
    }
  };

  // ---- dispatch (runtime 280-302) ------------------------------------------------------------------------------------

  const dispatch = (intent: ReelsIntent): void => {
    if (disposed) return;
    queue.push(intent);
    if (dispatching) return;
    dispatching = true;
    let changed = false;
    try {
      while (queue.length > 0) {
        const next = queue.shift() as ReelsIntent;
        const before = controller.state;
        let fx: ReadonlyArray<ReelsEffect> = [];
        try {
          fx = controller.dispatch(next);
        } catch (e) {
          log.error("[toasty] reels intent failed", { type: next.type, error: e instanceof Error ? e.message : String(e) });
        }
        if (before !== controller.state) changed = true;
        for (const e of fx) {
          try {
            runEffect(e);
          } catch (err) {
            log.error("[toasty] reels effect failed", { type: e.type, error: err instanceof Error ? err.message : String(err) });
          }
        }
      }
    } finally {
      dispatching = false;
    }
    if (changed) version++;
    if ((changed || dirty) && !disposed) notify();
  };

  // ---- effects (runtime 304-393) ---------------------------------------------------------------------------------

  function runEffect(e: ReelsEffect): void {
    switch (e.type) {
      case "ReelsLoadSavedFilters":
        void loadSavedFilters();
        return;
      case "ReelsFetchScenes":
        void fetchScenes(e.request);
        return;
      case "ReelsReloadSoon":
        // a burst of sort / filter changes reloads once, REELS_RELOAD_SETTLE_MS after the last one
        if (reloadTimer !== null) platform.scheduler.clearTimeout(reloadTimer);
        reloadTimer = platform.scheduler.setTimeout(() => {
          reloadTimer = null;
          dispatch({ type: "ReelsReloadDue" });
        }, REELS_RELOAD_SETTLE_MS);
        return;
      case "ReelsPersistPrefs":
        persist(e.prefs, e.migrate === true);
        return;
      case "ReelsLoadSceneDetail":
        infoMissing = false;
        touch();
        void loadInfo(e.sceneId);
        return;
      case "ReelsPreloadPages":
        if (!controller.acceptsPageWork(e.epoch)) return;
        scenes.setWorkEpoch(e.epoch);
        pool.preload(e.epoch, e.steps);
        return;
      case "ReelsPrepareSettled":
        if (!controller.acceptsPageWork(e.epoch)) return;
        scenes.setWorkEpoch(e.epoch);
        pool.prepareSettled(e.epoch, e.page, e.sceneId);
        return;
      case "ReelsPlay":
        if (platform.lifecycle.phase() === "hidden") {
          hiddenPaused = true;
          return;
        }
        pool.play(e.page);
        return;
      case "ReelsPause":
        pool.pause(e.page);
        return;
      case "ReelsSetRepeat":
        pool.setRepeat(e.page, e.repeatOne);
        return;
      case "ReelsStopSlots":
        pool.stopSlots(e.slots);
        return;
      case "ReelsStopAndClearAll":
        // players 707-717: stopAndClearAll cancels the page work first.
        scenes.cancelWork();
        pool.stopAndClearAll();
        clearRecords();
        touch();
        return;
      case "ReelsReleaseAll":
        // runtime 361-363 (players dispose, 755-769): page work stops, every element is emptied.
        scenes.cancelWork();
        pool.releaseAll();
        clearRecords();
        hiddenPaused = false;
        if (tracker !== null) {
          // The machine releases the tracker before this effect; one still here is dropped without a save.
          tracker.t.release();
          tracker = null;
        }
        touch();
        return;
      case "ReelsSeek": {
        pool.seek(e.page, e.positionMs);
        const r = recordOf(e.page);
        if (r !== null) r.positionMs = Math.max(0, e.positionMs);
        return;
      }
      case "ReelsSetSpeed":
        pool.setSpeed(e.page, e.speed);
        return;
      case "ReelsApplyVolume":
        pool.applyVolume(e.volume);
        deps.sound?.setMuted(state().muted);
        return;
      case "ReelsFetchSettledScene":
        void fetchSettled(e.epoch, e.page, e.sceneId);
        return;
      case "ReelsStartWatchTracker":
        startTracker(e.page, e.sceneId);
        return;
      case "ReelsReleaseWatchTracker":
        releaseTracker(e.page);
        return;
      case "ReelsCancelPageWork":
        scenes.cancelWork();
        return;
      case "ReelsAnimateToPage":
        host.animateToPage(e.page);
        return;
      case "ReelsScrollToPage":
        host.jumpToPage(e.page);
        return;
      case "ReelsNavigateBack":
        host.navigateBack();
        return;
      case "ReelsNavigate":
        host.navigate(e.destination);
        return;
      case "ReelsSetLiked":
        setLiked(e.sceneId, e.liked, e.watchedFraction);
        return;
      default: {
        const never: never = e;
        return never;
      }
    }
  }

  // ---- data ----------------------------------------------------------------------------------------------------------

  async function loadSavedFilters(): Promise<void> {
    const r = await source.savedFilters(life ? { signal: life.signal } : undefined);
    if (disposed) return;
    if (r.ok) {
      dispatch({ type: "ReelsSavedFiltersLoaded", filters: r.value });
    } else {
      log.info("[toasty] Reels saved filters could not be loaded", { kind: r.error.kind });
      dispatch({ type: "ReelsSavedFiltersFailed", failure: r.error });
    }
  }

  async function fetchScenes(req: ReelsPageRequest): Promise<void> {
    const r = await source.findScenes(req, life ? { signal: life.signal } : undefined);
    if (disposed) return;
    handleScenesResult(req, r);
  }

  /** runtime 471-495 (R11, R09). */
  function handleScenesResult(req: ReelsPageRequest, r: Result<ReadonlyArray<SceneCardFields>>): void {
    if (disposed || state().inFlight?.requestId !== req.requestId) return;
    if (r.ok) {
      for (const c of r.value) cards.set(c.id, c);
      if (!req.append) loadFailure = null;
      touch();
      const ids = r.value.map((c) => c.id);
      dispatch({ type: "ReelsScenesLoaded", requestId: req.requestId, sceneIds: ids });
      if (!req.append) pruneCards(ids);
      return;
    }
    log.info("[toasty] Reels scenes could not be loaded", { kind: r.error.kind });
    if (!req.append) loadFailure = r.error;
    touch();
    dispatch({ type: "ReelsScenesFailed", requestId: req.requestId });
  }

  /** runtime 499-508 (R09). */
  function pruneCards(listed: ReadonlyArray<string>): void {
    const s = state();
    const keep = new Set<string>(listed);
    for (const id of s.sceneIds) keep.add(id);
    for (const id of s.screen?.slotScene ?? []) if (id !== null) keep.add(id);
    if (s.sceneDetailId !== null) keep.add(s.sceneDetailId);
    for (const id of [...cards.keys()]) if (!keep.has(id)) cards.delete(id);
  }

  /** The preferences as this screen last knew them (read from the store, or written): a write carries only what differs from it. */
  let known: ReelsPrefs | null = null;
  const rebase = (): void => { known = reelsPrefsOf(state()); };

  function persist(prefs: ReelsPrefs, migrate: boolean): void {
    try {
      // One edit of ONLY the keys this screen changed (src/settings/prefs.ts does the same), never the whole set: a screen that started on
      // default prefs (the store answered after the 3 s cap) or holds an older copy (a Loop saved in the settings meanwhile) must not write
      // those values back over what is stored. `known` is the copy the changes are measured from.
      let only: Set<ReelsPrefKey> | undefined;
      if (known === null) only = migrate ? new Set<ReelsPrefKey>(["picks"]) : undefined;
      else {
        only = reelsPrefsChangedKeys(known, prefs);
        if (migrate) only.add("picks");
        if (only.size === 0) return;
      }
      known = prefs;
      // A deliberate choice of the user (sort, fill, filter, loop, mute), never a passive learning note (BACKEND-CONTRACT 6.7:
      // only interaction, commitPage and seedShown are passive): saved at once, as the Feed's sort and For you's settings are.
      store.edit(reelsPrefsEdit(prefs, store.newEditId(), platform.clock.nowMs(), only), { immediate: true });
    } catch (e) {
      log.warn("[toasty] Reels prefs could not be written", e instanceof Error ? e.message : String(e));
    }
  }

  async function fetchSettled(epoch: number, page: number, sceneId: string): Promise<void> {
    const r = await scenes.load(sceneId, [scenes.workSignal(), life?.signal]);
    if (disposed) return;
    // RS4: a read for an old epoch never reaches the machine.
    if (!controller.acceptsPageWork(epoch)) return;
    if (!r.ok) log.info("[toasty] Reels settled scene could not be read", { sceneId, kind: r.error.kind });
    const d = r.ok ? r.value : null;
    dispatch({
      type: "ReelsSettledSceneLoaded", epoch, page,
      markerSeconds: d === null ? null : d.scene_markers.map((m) => m.seconds),
    });
  }

  async function loadInfo(sceneId: string): Promise<void> {
    infoFor = sceneId;
    const r = await scenes.load(sceneId, [life?.signal]);
    if (disposed || infoFor !== sceneId) return;
    if (!r.ok) log.info("[toasty] Reels details could not be read", { sceneId, kind: r.error.kind });
    infoMissing = !(r.ok && r.value !== null);
    touch();
    dispatch({ type: "ReelsSceneDetailLoaded", sceneId: infoMissing ? null : sceneId });
  }

  function setLiked(sceneId: string, liked: boolean, watchedFraction: number | null): void {
    const card = cards.get(sceneId) ?? scenes.get(sceneId);
    if (!card) {
      log.warn("[toasty] Reels like not saved: the scene's card is not loaded", { sceneId });
      return;
    }
    // The app weighs a Reels like 0.5 flat (feed_likes.dart:197-218 -> feed_pending_queues.dart:186 likeStrength(null);
    // feed_controller.dart:760: the Feed tracker's share, null for a reel): the watched share is not passed on.
    void watchedFraction;
    likes.setLiked(feedPostOfScene(card), liked, { watchedFraction: null });
  }

  // ---- play tracker (RT8) ----------------------------------------------------------------------------------------

  function startTracker(page: number, sceneId: string): void {
    if (tracker !== null) {
      log.info("[toasty] Reels tracker replaced without a release", { sceneId: tracker.sceneId });
      tracker.t.release();
      tracker = null;
    }
    const durationMs = pool.durationMsOf(page);
    const durationSec = durationSecOf(scenes.get(sceneId)) ?? durationSecOf(cards.get(sceneId))
      ?? (durationMs !== null && durationMs > 0 ? durationMs / 1000 : null);
    let t: PlayTracker;
    try {
      t = deps.tracker({ sceneId, durationSec });
    } catch (e) {
      log.warn("[toasty] Reels watch tracker could not start", e instanceof Error ? e.message : String(e));
      return;
    }
    tracker = { page, sceneId, t, playing: false };
    // players 745-746: the tracker starts on a player that already plays.
    const r = recordOf(page);
    if (r !== null && r.sceneId === sceneId && r.playing) {
      tracker.playing = true;
      t.setPlaying(true, (r.positionMs ?? 0) / 1000);
    }
  }

  function releaseTracker(page: number): void {
    const cur = tracker;
    if (cur === null) return;
    tracker = null;
    const r = recordOf(page);
    cur.t.releaseAt((r?.positionMs ?? 0) / 1000);
  }

  // ---- pool events -------------------------------------------------------------------------------------------------

  function onPoolEvent(e: PlayerEvent): void {
    if (disposed) return;
    const settled = settledPage();
    switch (e.type) {
      case "phase": {
        const r = recordFor(e.page, e.sceneId);
        if (r === null) break;
        r.phase = e.phase;
        if (e.phase !== "buffering") r.playing = e.phase === "playing";
        // S-25: buffering is not play time. The tracker stops on "buffering" (the player's waiting / stalled) and resumes on
        // "playing"; the view's own `playing` keeps its last value while buffering (the app's play button does not flicker).
        if (tracker !== null && tracker.page === e.page && tracker.sceneId === e.sceneId) {
          const counts = e.phase === "playing";
          if (tracker.playing !== counts) {
            tracker.playing = counts;
            tracker.t.setPlaying(counts, (r.positionMs ?? 0) / 1000);
          }
        }
        if (e.page === settled) {
          touch();
          if (!dispatching) notify();
        }
        break;
      }
      case "position": {
        const r = recordFor(e.page, e.sceneId);
        if (r === null) break;
        r.positionMs = e.positionMs;
        if (e.durationMs !== null) r.durationMs = e.durationMs;
        if (tracker !== null && tracker.page === e.page && tracker.sceneId === e.sceneId) {
          tracker.t.position(e.positionMs / 1000);
        }
        break;
      }
      case "ended":
        if (tracker !== null && tracker.page === e.page && tracker.sceneId === e.sceneId) tracker.t.ended();
        break;
      default:
        break;
    }
    const intent = reelsIntentOfPlayerEvent(e, { settledPage: settled });
    if (intent !== null) dispatch(intent);
  }

  // ---- lifecycle -----------------------------------------------------------------------------------------------------

  function onLifecycle(phase: "visible" | "hidden" | "leaving"): void {
    if (disposed) return;
    const sc = state().screen;
    if (phase === "leaving") {
      // R9: the final save with the position reached.
      const cur = tracker;
      if (cur !== null) {
        tracker = null;
        const r = recordOf(cur.page);
        cur.t.releaseAt((r?.positionMs ?? 0) / 1000);
      }
      return;
    }
    if (phase === "hidden") {
      if (sc === null) return;
      if (!sc.isPaused) hiddenPaused = true;
      pool.pause(sc.settledPage);
      if (tracker !== null && tracker.playing) {
        tracker.playing = false;
        tracker.t.setPlaying(false, (recordOf(tracker.page)?.positionMs ?? 0) / 1000);
      }
      return;
    }
    // visible
    if (!hiddenPaused) return;
    hiddenPaused = false;
    if (sc === null || sc.isPaused) return;
    const s = state();
    if (sc.settledPage >= 0 && sc.settledPage < s.sceneIds.length) pool.play(sc.settledPage);
  }

  // ---- start, enter, leave (runtime 172-261) -----------------------------------------------------------------------

  const likedSceneIds = (): ReadonlySet<string> => {
    const out = new Set<string>();
    for (const key of likes.liked()) {
      if (key.startsWith(SCENE_KEY_PREFIX)) out.add(key.substring(SCENE_KEY_PREFIX.length));
    }
    return out;
  };

  function start(): void {
    if (state().started || starting || disposed) return;
    starting = true;
    const go = (failedRead: boolean): void => {
      starting = false;
      if (disposed || state().started) return;
      if (failedRead) log.warn("[toasty] Reels prefs could not be read");
      let doc: ReelsPrefsDoc;
      try {
        doc = store.prefs("reels_prefs");
      } catch (e) {
        log.warn("[toasty] Reels prefs could not be read", e instanceof Error ? e.message : String(e));
        doc = { v: 0 };
      }
      // D85.2: the like list is known before the first query (the app seeds it as the screen shows).
      dispatch({ type: "ReelsLikesChanged", sceneIds: likedSceneIds() });
      dispatch({ type: "ReelsStart", storedPrefs: doc });
      rebase();
      if (wantEnter !== null && state().screen === null) doEnter(wantEnter);
    };
    let phase: string;
    try {
      phase = store.status().phase;
    } catch {
      phase = "read_failed";
    }
    if (phase !== "loading") {
      go(phase === "read_failed");
      return;
    }
    // R-012: the stored prefs are read before the first start; the store's first read is still running.
    // The wait is capped (a slow or silent backend must not hold the first reel): after REELS_FIRST_PAINT_CAP_MS the screen starts
    // on the default prefs and the store's late answer is applied to the sound choice and the likes (`late`).
    let waiting = true;
    let late = false;
    let capTimer: ReturnType<typeof platform.scheduler.setTimeout> | null = null;
    let unsub: Unsubscribe | null = null;
    let pingUnsub: Unsubscribe | null = null;
    const stopWaiting = (): void => {
      if (!waiting) return;
      waiting = false;
      waitStop = null;
      if (capTimer !== null) platform.scheduler.clearTimeout(capTimer);
      capTimer = null;
      pingUnsub?.();
      pingUnsub = null;
      unsub?.();
    };
    waitStop = stopWaiting;
    unsub = store.subscribe((ch: StoreChange) => {
      if (!waiting || ch.kind !== "status" || ch.status.phase === "loading") return;
      stopWaiting();
      if (!late) {
        go(ch.status.phase === "read_failed");
        return;
      }
      if (disposed || ch.status.phase === "read_failed") return;
      try {
        const c = readReelsPrefs(store.prefs("reels_prefs"));
        dispatch({ type: "ReelsLikesChanged", sceneIds: likedSceneIds() });
        dispatch({ type: "ReelsSoundChoiceRead", muted: c.muted, volume: c.volume, loop: c.loop, autoAdvance: c.autoAdvance });
        // The saved sort, filter and picks too (the app reads its preferences before it starts); see the controller's lateSaved.
        dispatch({ type: "ReelsSavedPrefsLate", storedPrefs: store.prefs("reels_prefs") });
        rebase();
        pool.applyVolume(reelsEffectiveVolume(state()));
        deps.sound?.setMuted(state().muted);
      } catch (e) {
        log.warn("[toasty] Reels could not apply the late-read prefs", e instanceof Error ? e.message : String(e));
      }
    });
    if (!waiting) unsub();
    else {
      const startLate = (): void => {
        capTimer = null;
        pingUnsub?.();
        pingUnsub = null;
        if (!waiting || late) return;
        late = true;
        go(false);
      };
      const healthyExtra = REELS_FIRST_PAINT_HEALTHY_CAP_MS - REELS_FIRST_PAINT_CAP_MS;
      capTimer = platform.scheduler.setTimeout(() => {
        capTimer = null;
        if (!waiting || late) return;
        let st: string = "none";
        let pingInFlight = false;
        try {
          st = deps.backend?.state() ?? "none";
          pingInFlight = st === "unknown" && deps.backend?.firstPingFailed?.() !== true;
        } catch {
          st = "none";
        }
        if (st === "ready") {
          // The backend answered its ping: it is alive and only slow, wait on for the saved order.
          capTimer = platform.scheduler.setTimeout(startLate, healthyExtra);
        } else if (pingInFlight && deps.backend !== undefined) {
          // The first ping is still on its way: give it a little longer; when it answers ok the store gets the healthy wait from that moment.
          // No answer in that time (a hung backend) starts the first reel on the defaults.
          capTimer = platform.scheduler.setTimeout(startLate, REELS_PING_WAIT_CAP_MS - REELS_FIRST_PAINT_CAP_MS);
          pingUnsub = deps.backend.subscribe((bs) => {
            pingUnsub?.();
            pingUnsub = null;
            if (!waiting || late) return;
            if (capTimer !== null) platform.scheduler.clearTimeout(capTimer);
            if (bs === "ready") capTimer = platform.scheduler.setTimeout(startLate, healthyExtra);
            else startLate();
          });
        } else {
          startLate();
        }
      }, REELS_FIRST_PAINT_CAP_MS);
    }
  }

  function doEnter(args: { readonly panelBeside: boolean; readonly panelPushes?: boolean }): void {
    hiddenPaused = false;
    let track = false; // a failure never turns play reporting on (review B5)
    try {
      track = deps.gate().serverTrackActivity === true;
    } catch (e) {
      log.warn("[toasty] Reels could not read the tracking setting", e instanceof Error ? e.message : String(e));
    }
    dispatch({ type: "ReelsScreenEntered", serverTrackActivity: track, panelBeside: args.panelBeside, panelPushes: args.panelPushes });
    dispatch({ type: "ReelsLikesChanged", sceneIds: likedSceneIds() });
    // [desktop] The sound choice is read again on every open: the watch page may have changed it since the last visit. Applied, never saved.
    try {
      const c = readReelsPrefs(store.prefs("reels_prefs"));
      dispatch({ type: "ReelsSoundChoiceRead", muted: c.muted, volume: c.volume, loop: c.loop, autoAdvance: c.autoAdvance });
      rebase();
    } catch (e) {
      log.warn("[toasty] Reels could not re-read the sound choice", e instanceof Error ? e.message : String(e));
    }
    // The app's players read the volume when made (runtime 210): the kept pool gets it on every enter.
    pool.applyVolume(reelsEffectiveVolume(state()));
    deps.sound?.setMuted(state().muted);
  }

  const leave = (): void => {
    wantEnter = null;
    hiddenPaused = false;
    if (state().screen !== null) dispatch({ type: "ReelsScreenLeft" });
    if (tracker !== null) {
      const cur = tracker;
      tracker = null;
      cur.t.releaseAt((recordOf(cur.page)?.positionMs ?? 0) / 1000);
    }
  };

  const retry = (): void => {
    if (disposed) return;
    if (!state().started) {
      start();
      return;
    }
    loadFailure = null;
    touch();
    notify();
    dispatch({ type: "ReelsRetryLoad" });
  };

  // ---- subscriptions -----------------------------------------------------------------------------------------------

  const subs: Unsubscribe[] = [];
  subs.push(pool.subscribe(onPoolEvent));
  subs.push(platform.lifecycle.subscribe(onLifecycle));
  subs.push(deps.online.subscribe((online) => {
    if (online && loadFailure !== null && isConnectivityError(loadFailure)) retry();
    else if (online && state().screen !== null) pool.retryUnread?.();
  }));
  subs.push(likes.subscribe(() => dispatch({ type: "ReelsLikesChanged", sceneIds: likedSceneIds() })));

  return {
    view,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispatch,
    input(action: ReelsInputAction, src: ReelsInputSource) {
      const intent = reelsIntentOfAction(action, live(), src);
      if (intent !== null) dispatch(intent);
    },
    enter(args) {
      if (disposed) return;
      wantEnter = args;
      if (!state().started) {
        start();
        return;
      }
      if (state().screen === null) doEnter(args);
    },
    leave,
    retry,
    trackingChanged() {
      if (disposed || state().screen === null) return;
      let track: boolean;
      try {
        track = deps.gate().serverTrackActivity === true;
      } catch (e) {
        log.warn("[toasty] Reels could not read the tracking setting", e instanceof Error ? e.message : String(e));
        return;
      }
      dispatch({ type: "ReelsTrackingSettingsChanged", serverTrackActivity: track });
    },
    dispose() {
      if (disposed) return;
      leave();
      disposed = true;
      if (reloadTimer !== null) platform.scheduler.clearTimeout(reloadTimer);
      reloadTimer = null;
      waitStop?.();
      for (const u of subs) {
        try {
          u();
        } catch {
          // an unsubscribe that throws changes nothing more here
        }
      }
      life?.abort();
      if (ownScenes) scenes.dispose();
      listeners.clear();
      queue.length = 0;
    },
  };
}
