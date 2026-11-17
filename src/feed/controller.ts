/**
 * FD-01 controller.ts: the Feed's state machine (no drawing). Port of StashTV-Flutter
 * lib/features/feed/state/feed_controller.dart, feed_controller_actions.dart and the session / paint / recycle parts
 * of feed_controller_unverified.dart; view state of feed_view_state.dart.
 *
 * What moved where in the web port (src/feed/api.ts FE1..FE9, core/api.ts R9, the batching rule):
 *  - The saved state is the UserStore's (feedState(), synchronous). Every write is a store edit: deliberate ones
 *    (set, hide, reset, unhideAll, meh) one each with `immediate`; the passive steps (interaction, commitPage,
 *    seedShown) are kept in memory and written as ONE "passive" edit per FeedSavePolicy window, at once before a
 *    deliberate edit, on page hidden / leaving and on dispose. The state the controller ranks with is the store's
 *    state with the unwritten passive steps applied on top (the same appliers), never an engine outcome's state.
 *  - The app's op logs, read-failed retries, pending queues and leave-saves (FS-077..FS-103, FS-176..FS-183) are the
 *    store's (ST-01); "read failed" shows as stateUnverified (store phase read_failed: defaults are ranked).
 *  - The library copy's build, update, verify and prune are LibraryIndex's (D-02): the Feed asks refresh("page_open")
 *    on start and refresh("pull") on Refresh / Shuffle, waits at most 1 s for it (feedFirstChunkWait), reads the
 *    ranking share, reports missing ids. Session inputs come from one BackendClient.initSession read.
 *  - Browser-only (FE2): the instant cache and the cold cache (Platform.kv), the saved place (Platform.kv, per list),
 *    the session seed and the library coverage (memory).
 *  - Timers only through Platform.scheduler, time only through Platform.clock, draws only through Platform.random.
 */
import type {
  FeedItem, IndexView, ItemKey, JobRunState, PagePhase, StateEditApplier, StoreChange, ToastyError, Unsubscribe,
} from "../core/api";
import { toastyError } from "../core/errors";
import {
  AffinityProfile, FeedAlgorithmState, FeedInstantCache, FeedInteractionRecorder, FeedSavePolicy, FeedSettings,
  ForYouLearning, ForYouTuning, InteractionSignals, LibraryShares, NeverShowList, SessionPrecomputed, DbState,
  blendProfiles, buildColdCacheRecord, coldCacheNeedsBackgroundRefresh, coldCacheRecordFromJson,
  computeSignature, dartJsonDecode, feedKnobsCodec, generateSessionSeed, hiddenItemsOf, isColdCacheUsable, jget,
  jsJsonEncode, learningOf, neverShowKey, persistSettings, startSession,
} from "../engine/api";
import type { ColdCacheRecord, FeedPost, InteractionSignal, ProfileRow } from "../engine/api";
import type {
  FeedCardVisibility, FeedController, FeedControllerDeps, FeedEditData, FeedFilters, FeedPassiveStep, FeedPlace,
  FeedSort, FeedVerifyRow, FeedViewState,
} from "./api";
import { feedEditKinds } from "./editKinds";
import { FEED_PLACE_KEY_PREFIX, FEED_WINDOW_ITEMS } from "./constants";
import {
  FeedPipeline, applyFeedPassiveStep, emptyFeedFilters, feedConstraintsOf, feedEditEntry, feedFiltersConstrained,
  feedFiltersEqual, feedGalleryInput, feedItemLight, feedSceneInput, feedSearchKey, feedSortRanked, parseFeedSort,
  producedShownIds,
} from "./pipeline";
import type { FeedProducedPage, FeedRankInputs } from "./pipeline";
import { FeedEngagementTracker, feedExitSignal } from "./tracking";
import type { FeedCardExit } from "./tracking";
import type { Result } from "../core/api";

// ---- constants (app files and lines in the comments) ----------------------------------------------------------------

/** A burst of chip / sort changes reloads once, this long after the last press (longer than a quick repeat press). */
export const FEED_SETTLE_MS = 300;
/** feed_background_build.dart:74 feedFirstChunkWait: the Feed waits at most one chunk for the library copy. */
export const FEED_READY_WAIT_MS = 1000;
/** feed_controller_actions.dart:84: a control change reloads after 200 ms. */
export const FEED_RESET_RELOAD_MS = 200;
/** feed_controller.dart:489: a failed hydrate is tried once more after 5 s. */
export const FEED_HYDRATE_RETRY_MS = 5000;
/** Platform.kv key of the cold cache (FE2: the app kept it in the saved state as `coldCache`). */
export const FEED_COLD_CACHE_KEY = "toasty.feed.coldCache";
/** feed_controller.dart:62-72: settings whose change reloads the list (`forYou`: its ranking part only). */
export const FEED_RELOADING_SETTINGS: ReadonlyArray<string> = [
  "discoverVsFamiliar", "sceneMix", "galleryMix", "advancedWeights", "maxRecentlyShown", "galleryMinImages",
  "filterMode", "sortValue", "forYou",
];

// ---- small pure helpers of the interface ----------------------------------------------------------------------------

/** IndexView.verifyRun to the sheet's row (src/feed/api.ts FeedVerifyRow). */
export function feedVerifyRowOf(run: JobRunState): FeedVerifyRow {
  switch (run.kind) {
    case "idle":
      return { kind: "idle" };
    case "queued":
      return { kind: "queued" };
    case "running":
      return { kind: "running" };
    case "result": {
      if (!run.result.ok) return { kind: "failed", code: run.result.code };
      const d = run.result.details;
      const n = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
      return { kind: "done", removed: n(d?.["extras_pruned"]), added: n(d?.["missing_added"]) };
    }
    case "ended_without_result":
      return { kind: "couldNotCheck" };
    case "stopped":
      return { kind: "stopped" };
    default:
      return { kind: "idle" };
  }
}
/** FeedViewState.sort (feed_view_state.dart:116). */
export function feedViewSort(v: FeedViewState): FeedSort {
  return parseFeedSort(v.settings.sortValue);
}

function sameSettings(a: FeedSettings, b: FeedSettings): boolean {
  return jsJsonEncode(a.toJson()) === jsJsonEncode(b.toJson());
}
function rankingPart(s: FeedSettings, key: string): string {
  if (key === "forYou") {
    return jsJsonEncode((s.forYou as unknown as { rankingJson(): Record<string, unknown> }).rankingJson());
  }
  return jsJsonEncode(jget(s.toJson(), key) ?? null);
}
/** _reloads (feed_controller_actions.dart:177-182): the learning speed re-ranks nothing (D77). */
export function feedSettingsReload(before: FeedSettings, after: FeedSettings): boolean {
  return FEED_RELOADING_SETTINGS.some((k) => rankingPart(before, k) !== rankingPart(after, k));
}
function mapOf(r: Readonly<Record<string, number>> | undefined | null): Map<string, number> {
  const m = new Map<string, number>();
  if (r == null) return m;
  for (const [k, v] of Object.entries(r)) if (typeof v === "number") m.set(k, v);
  return m;
}

/** The same list when no key repeats, else a copy with the first card of each key (fix 1, finding 5). */
function uniqueItems(items: ReadonlyArray<FeedItem>): ReadonlyArray<FeedItem> {
  const seen = new Set<string>();
  let dup = false;
  for (const i of items) {
    if (seen.has(i.post.key)) {
      dup = true;
      break;
    }
    seen.add(i.post.key);
  }
  if (!dup) return items;
  seen.clear();
  const out: FeedItem[] = [];
  for (const i of items) {
    if (seen.has(i.post.key)) continue;
    seen.add(i.post.key);
    out.push(i);
  }
  return out;
}

interface Prefetch {
  readonly gen: number;
  readonly page: number;
  readonly result: Promise<Result<FeedProducedPage>>;
}

export function createFeedController(deps: FeedControllerDeps): FeedController {
  return new FeedControllerImpl(deps);
}

class FeedControllerImpl implements FeedController {
  private state: FeedViewState;
  private readonly listeners = new Set<(v: FeedViewState) => void>();
  private readonly pipeline: FeedPipeline;
  private readonly instant: FeedInstantCache;
  private readonly tracker = new FeedEngagementTracker();
  private recorder = new FeedInteractionRecorder();
  private savePolicy: FeedSavePolicy | null = null;
  private inputs: FeedRankInputs | null = null;
  private base: AffinityProfile = AffinityProfile.empty;
  /** Library coverage of this session (FE2: memory, not the saved state). */
  private db: DbState | null = null;

  /** Bumped by a start, a retry of a failed start and dispose: async work of an older run stops. */
  private run = 0;
  /** Bumped by every reset: page work of an older generation is dropped. */
  private gen = 0;
  private page = 0;
  private loading = false;
  /** The page read that owns `loading` (fix 1, finding 5): a read of an older generation that ends late does not clear
   *  the flag of the newer read, so two reads of one generation never run at once. */
  private loadToken = 0;
  /** The page is hidden (Platform.lifecycle "hidden" or "leaving"; fix 1, finding 1): nothing is seen, no dwell runs. */
  private pageHidden = false;
  /** Cards whose dwell was running when the page went hidden: started again from zero when it is visible. */
  private suspended: ItemKey[] = [];
  /** Own edits written while the store has no view yet (feedState() null: first read failed, no local copy; fix 1,
   *  finding 4): the store queues them but does not apply them, so they are applied here on top until it has a view. */
  private unseen: FeedEditData[] = [];
  private recycledGen = -1;
  private prefetch: Prefetch | null = null;
  private harvest: FeedItem[][] = [];

  private started = false;
  private disposed = false;
  private stateLoaded = false;
  private visible = true;
  private readonly whenLoaded: Array<() => void> = [];
  private pendingSettings: Record<string, unknown> | null = null;
  /** A list read has started at least once: before that, a settings change (an early press replayed at load) has no built list to differ from. */
  private listStarted = false;
  /** The first list read waits here while presses are still settling (a burst picks the list once): resolved when the settle ends, a reset or dispose. */
  private settleWaiters: Array<() => void> = [];
  /** A press made before the first list read (not in the error state) is settling: that read waits for it. */
  private firstReadHeld = false;
  private loadedWaiters: Array<() => void> = [];
  private reloadWaiters: Array<() => void> = [];

  /** Passive steps not written yet (FE7), oldest first. */
  private pending: FeedPassiveStep[] = [];
  private localVer = 0;
  private cache: { base: FeedAlgorithmState | null; ver: number; value: FeedAlgorithmState } | null = null;
  /** The state as last taken in (to tell what an outside edit changed, FS-067). */
  private seen: FeedAlgorithmState = FeedAlgorithmState.initial;
  private ownWrite = 0;

  private loadTimer: number | null = null;
  /** A burst of chip / sort changes waits here (FEED_SETTLE_MS after the last press); `listSettings` are the settings
   *  the list on screen was built from, so a burst that ends on them reloads nothing. */
  private settleTimer: number | null = null;
  private listSettings: FeedSettings | null = null;
  private hydrateTimer: number | null = null;
  private saveTimer: number | null = null;
  private readonly unsubs: Unsubscribe[] = [];

  private posts: Map<string, FeedPost> | null = null;
  private postsFor: ReadonlyArray<FeedItem> | null = null;

  constructor(private readonly deps: FeedControllerDeps) {
    const p = deps.platform;
    this.pipeline = new FeedPipeline({
      stash: deps.stash, backend: deps.backend, index: deps.index, clock: p.clock, random: p.random, log: p.log,
    });
    this.instant = new FeedInstantCache(p.kv, p.clock);
    const iv = deps.index.view();
    this.state = {
      phase: "idle",
      items: [],
      loadingMore: false,
      exhausted: false,
      failure: null,
      moreFailure: null,
      build: iv,
      settings: FeedSettings.defaults(feedKnobsCodec),
      filters: emptyFeedFilters(),
      liked: new Set<ItemKey>(),
      meh: new Set<ItemKey>(),
      hidden: new Set<ItemKey>(),
      dbState: null,
      fromCache: false,
      hydrating: false,
      generation: 0,
      restoreIndex: null,
      droppedHead: 0,
      stateUnverified: deps.store.status().phase === "read_failed",
      sortReplaced: null,
      playingKey: null,
      verify: feedVerifyRowOf(iv.verifyRun),
    };
  }

  // ===================================================================================================================
  // view
  // ===================================================================================================================

  view(): FeedViewState {
    return this.state;
  }
  subscribe(listener: (v: FeedViewState) => void): Unsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  private emit(patch: Partial<FeedViewState>): void {
    // The last line of defense (fix 1, finding 5): the list never holds a key twice, whatever arrives.
    if (patch.items !== undefined) {
      const items = uniqueItems(patch.items);
      if (items !== patch.items) {
        this.deps.platform.log.warn("feed: a card arrived twice; the repeat was dropped", String(patch.items.length - items.length));
        patch = { ...patch, items };
      }
    }
    this.state = { ...this.state, ...patch };
    for (const l of [...this.listeners]) {
      try {
        l(this.state);
      } catch (e) {
        this.deps.platform.log.error("feed: a view subscriber threw", String(e));
      }
    }
  }
  private live(run: number): boolean {
    return !this.disposed && run === this.run;
  }

  // ===================================================================================================================
  // the state: store + unwritten passive steps (FE1, FE7)
  // ===================================================================================================================

  private unverified(): boolean {
    return this.deps.store.status().phase === "read_failed";
  }
  private storeState(): FeedAlgorithmState | null {
    const s = this.deps.store.feedState() as FeedAlgorithmState | null;
    if (s !== null) return s;
    return this.unverified() ? FeedAlgorithmState.initial : null;
  }
  private algo(): FeedAlgorithmState {
    // The store has a view again: it holds the queued edits itself (fix 1, finding 4).
    if (this.unseen.length > 0 && this.deps.store.feedState() !== null) {
      this.unseen = [];
      this.localVer++;
    }
    const base = this.storeState();
    const c = this.cache;
    if (c !== null && c.base === base && c.ver === this.localVer) return c.value;
    let s = base ?? FeedAlgorithmState.initial;
    for (const d of this.unseen) {
      const apply = (feedEditKinds as Readonly<Record<string, StateEditApplier>>)[d.k];
      if (apply === undefined) continue;
      try {
        s = apply(s as never, d as never) as FeedAlgorithmState;
      } catch {
        // an edit that cannot be applied here leaves the state as it is (the store decides when it has a view)
      }
    }
    for (const step of this.pending) s = applyFeedPassiveStep(s, step);
    this.cache = { base, ver: this.localVer, value: s };
    return s;
  }
  private touched(): void {
    this.localVer++;
  }
  /** One passive step (FE7). */
  private addPassive(step: FeedPassiveStep): void {
    this.pending = [...this.pending, step];
    this.touched();
    this.markChanged();
  }
  /** Empties the "recently shown" history in the saved state: a "clearShown" passive step (interface batch 5 item 10),
   *  written with the other passive steps, in order. */
  private clearShown(): void {
    this.addPassive({ k: "clearShown" });
  }
  /** Writes the collected passive steps as one "passive" edit. */
  private flushPassive(immediate: boolean): void {
    if (this.pending.length === 0) return;
    const steps = this.pending;
    this.pending = [];
    this.touched();
    // Not taken by the store (it threw): the steps stay in memory for the next save.
    if (!this.write({ k: "passive", steps }, immediate)) {
      this.pending = [...steps, ...this.pending];
      this.touched();
    }
  }
  /** One store edit; a deliberate one first writes the passive steps collected before it (FE7). */
  private write(d: FeedEditData, immediate: boolean): boolean {
    if (d.k !== "passive") this.flushPassive(false);
    const store = this.deps.store;
    const viewless = store.feedState() === null;
    let taken = true;
    this.ownWrite++;
    try {
      const entry = feedEditEntry(d, { id: store.newEditId(), at: this.deps.platform.clock.nowMs() });
      store.edit(entry, { immediate });
      if (viewless && store.feedState() === null) this.unseen = [...this.unseen, d];
    } catch (e) {
      // UserStore.edit is declared non-failing (fix 1, finding 3): if it throws anyway, the action's list change stays,
      // the failure is logged once here (one line per failed edit), and the store's own notices tell the user.
      this.deps.platform.log.error("feed: the store did not take a change (" + d.k + ")", String(e));
      taken = false;
    } finally {
      this.ownWrite--;
    }
    this.touched();
    this.seen = this.algo();
    return taken;
  }
  private markChanged(): void {
    const p = this.savePolicy;
    if (p === null) return;
    p.markChanged();
    this.armSave();
  }
  /** _armSave (feed_controller_actions.dart:637-648): a timer follows the policy's next deadline. */
  private armSave(): void {
    const p = this.savePolicy;
    if (p === null || this.disposed) return;
    const sch = this.deps.platform.scheduler;
    if (this.saveTimer !== null) sch.clearTimeout(this.saveTimer);
    const wait = Math.max(0, p.nextDeadlineMs - this.deps.platform.clock.nowMs());
    this.saveTimer = sch.setTimeout(() => {
      this.saveTimer = null;
      if (this.disposed) return;
      const due = p.poll({ visible: this.visible });
      if (due.length > 0 && this.pending.length > 0) this.flushPassive(false);
      this.armSave();
    }, wait);
  }

  // ===================================================================================================================
  // start (feed_controller.dart _open)
  // ===================================================================================================================

  start(): void {
    if (this.started || this.disposed) return;
    this.started = true;
    const d = this.deps;
    this.unsubs.push(d.store.subscribe((c) => this.onStore(c)));
    this.unsubs.push(d.index.subscribe((v) => this.onIndex(v)));
    this.unsubs.push(d.folds.subscribe(() => this.pruneUnfolded()));
    this.unsubs.push(d.online.subscribe((on) => this.onOnline(on)));
    this.unsubs.push(d.platform.lifecycle.subscribe((ph) => this.onLifecycle(ph)));
    try {
      if (d.platform.lifecycle.phase() !== "visible") this.pageHidden = true;
    } catch {
      // phase unknown: taken as visible
    }
    if (this.storeState() !== null) this.onLoaded();
    const run = ++this.run;
    this.emit({ phase: "starting" });
    void this.openGuarded(run);
  }

  private async openGuarded(run: number): Promise<void> {
    try {
      await this.open(run);
    } catch (e) {
      if (!this.live(run)) return;
      this.inputs = null;
      this.deps.platform.log.error("feed: the Feed could not be started", String(e));
      this.emit({
        phase: "error",
        failure: toastyError("unknown", "The Feed could not be started", { operation: "feed.start", cause: e }),
      });
    }
  }

  private waitLoaded(): Promise<void> {
    if (this.stateLoaded) return Promise.resolve();
    return new Promise<void>((res) => this.loadedWaiters.push(res));
  }

  private async open(run: number): Promise<void> {
    // D58.3: the Feed never builds; it asks the shared background work and waits at most one chunk.
    this.deps.index.refresh("page_open");
    await this.waitLoaded();
    if (!this.live(run)) return;
    let painted = false;
    let instant: ReturnType<FeedInstantCache["read"]> = null;
    if (this.rankedUnconstrained()) {
      instant = this.instant.read("smart", this.algo().settings.filterMode, "");
      if (instant !== null) painted = this.paint(instant.pages);
    }
    try {
      await this.deps.index.ready(FEED_READY_WAIT_MS);
    } catch (e) {
      this.deps.platform.log.warn("feed: library copy readiness not known", String(e));
    }
    if (!this.live(run)) return;
    await this.startSession(run);
    if (!this.live(run)) return;
    // The instant paint's full signature must still match (FS-009).
    if (painted && instant !== null && instant.signature !== this.signature()) {
      this.instant.clear();
      this.clearShown();
      painted = false;
      this.emit({ items: [], fromCache: false });
    }
    if (!painted && this.rankedUnconstrained()) {
      const cold = this.readCold();
      if (cold !== null && isColdCacheUsable(cold, this.signature(), this.deps.platform.clock.nowMs())) {
        const shown = new Set<string>(this.algo().recentlyShown);
        painted = this.paint(cold.pages.map((pg) => pg.filter((p) => !shown.has(p.key))));
      }
    }
    if (painted) {
      this.page = 1;
      this.addPassive({ k: "seedShown", ids: this.state.items.map((i) => i.post.key) });
      this.emit({ restoreIndex: this.placeIndex() });
      void this.hydrate(this.gen, true);
      this.startPrefetch();
    } else {
      // The first read starts with the settings the presses have settled on, never with a pick of a burst that is still going on.
      if (this.firstReadHeld && this.settleTimer !== null) {
        await new Promise<void>((res) => this.settleWaiters.push(res));
        if (!this.live(run)) return;
      }
      await this.loadPage();
    }
  }

  private flushSettleWaiters(): void {
    const w = this.settleWaiters;
    this.settleWaiters = [];
    for (const r of w) r();
  }

  /** Session start (feed_controller_unverified.dart:42-70, FS-055): profile rows, precomputed lifts and coverage from
   *  the library copy, a new session seed, the blend with the learned overlay. Without a usable backend (or when the
   *  read fails, logged) the session ranks with no rows, as an empty copy would. */
  private async startSession(run: number): Promise<void> {
    const d = this.deps;
    let rows: ProfileRow[] = [];
    let pre = null as null | { tag: Map<string, number>; perf: Map<string, number>; studio: Map<string, number>;
      shares: LibraryShares; base: number };
    let db = new DbState();
    const bs = d.backend.state();
    if (bs === "ready" || bs === "unknown") {
      const r = await d.backend.initSession({ docs: [], perPage: 1 });
      if (!this.live(run)) return;
      if (r.ok) {
        rows = [...r.value.profile_rows] as ProfileRow[];
        const p = r.value.precomputed;
        pre = {
          tag: mapOf(p?.tagPlayRates), perf: mapOf(p?.performerPlayRates), studio: mapOf(p?.studioPlayRates),
          shares: new LibraryShares({ tags: mapOf(p?.tagShares), performers: mapOf(p?.performerShares),
            studios: mapOf(p?.studioShares) }),
          base: typeof p?.basePlayRate === "number" ? p.basePlayRate : 0,
        };
        db = DbState.fromJson(r.value.db_state) ?? new DbState();
      } else {
        d.platform.log.warn("feed: session inputs not read; ranking without the library copy", r.error.kind);
      }
    }
    const start = startSession({
      savedState: this.algo().toJson(),
      profileRows: rows,
      tagPlayRates: pre?.tag ?? new Map<string, number>(),
      performerPlayRates: pre?.perf,
      studioPlayRates: pre?.studio,
      shares: pre?.shares,
      basePlayRate: pre?.base ?? 0,
      dbState: db,
      sessionSeed: generateSessionSeed(d.platform.random),
      nowMs: d.platform.clock.nowMs(),
    });
    this.base = start.baseProfile;
    this.inputs = { profile: start.blendedProfile, precomputed: start.precomputed, dbState: db };
    this.db = db;
    this.emit({ dbState: db });
  }

  /** The saved state is known (store ready, a local copy, or read_failed: defaults). */
  private onLoaded(): void {
    if (this.stateLoaded) return;
    this.stateLoaded = true;
    this.savePolicy = new FeedSavePolicy({ clock: this.deps.platform.clock });
    const s = this.algo();
    this.seen = s;
    this.emit({
      settings: s.settings,
      liked: new Set(s.likedItems),
      meh: new Set(s.mehItems),
      hidden: new Set(hiddenItemsOf(s)),
      stateUnverified: this.unverified(),
    });
    // Changes made before the state was read run now, in order (FS-068).
    const queued = this.whenLoaded.splice(0);
    for (const f of queued) f();
    const w = this.loadedWaiters;
    this.loadedWaiters = [];
    for (const r of w) r();
  }

  private rankedUnconstrained(): boolean {
    return feedSortRanked(parseFeedSort(this.algo().settings.sortValue)) && !feedFiltersConstrained(this.state.filters);
  }

  /** D58.3 / FS-053: 1 once the copy is complete, its ranking share while it fills, 0 without a status. */
  private indexShare(): number {
    const st = this.deps.index.view().status;
    if (st === null) return 0;
    return st.complete ? 1 : st.ranking_share;
  }

  private signature(): string {
    const s = this.algo().settings;
    const f = this.state.filters;
    return computeSignature(s, {
      sort: s.sortValue.length === 0 ? "smart" : s.sortValue,
      filterMode: s.filterMode,
      sceneFilter: feedSceneInput(f),
      galleryFilter: feedGalleryInput(f),
      search: feedSearchKey(f),
    });
  }

  /** Light cards of saved pages, minus hidden and Never-show posts; false when nothing is left (FS-056). */
  private paint(pages: ReadonlyArray<ReadonlyArray<FeedPost>>): boolean {
    const hidden = this.state.hidden;
    const never = NeverShowList.savedIn(this.algo());
    const items: FeedItem[] = [];
    for (const pg of pages) for (const p of pg) if (!hidden.has(p.key) && !never.blocks(p)) items.push(feedItemLight(p));
    if (items.length === 0) return false;
    this.emit({ phase: "ready", items, fromCache: true, exhausted: false });
    return true;
  }

  // ===================================================================================================================
  // hydrate (feed_controller.dart:451-496)
  // ===================================================================================================================

  private async hydrate(gen: number, retry: boolean): Promise<void> {
    if (!this.state.fromCache) return;
    this.emit({ hydrating: true });
    const painted = this.state.items;
    let r: Result<FeedItem[][]>;
    try {
      r = await this.pipeline.hydrate([painted]);
    } catch (e) {
      r = { ok: false, error: toastyError("unknown", "Feed hydrate failed", { operation: "feed.hydrate", cause: e }) };
    }
    if (this.disposed || gen !== this.gen) return;
    if (r.ok) {
      const fresh = new Map<string, FeedItem>();
      for (const pg of r.value) for (const i of pg) fresh.set(i.post.key, i);
      const paintedKeys = new Set<string>(painted.map((i) => i.post.key));
      const items: FeedItem[] = [];
      for (const i of this.state.items) {
        if (!paintedKeys.has(i.post.key)) items.push(i);
        else {
          const f = fresh.get(i.post.key);
          if (f !== undefined) items.push(f);
        }
      }
      this.emit({ items, fromCache: false, hydrating: false });
      if (items.length === 0) await this.loadPage();
      return;
    }
    this.deps.platform.log.warn("feed: hydrate failed; light cards kept", r.error.kind);
    this.emit({ hydrating: false });
    if (retry) {
      const sch = this.deps.platform.scheduler;
      if (this.hydrateTimer !== null) sch.clearTimeout(this.hydrateTimer);
      this.hydrateTimer = sch.setTimeout(() => {
        this.hydrateTimer = null;
        if (!this.disposed && gen === this.gen) void this.hydrate(gen, false);
      }, FEED_HYDRATE_RETRY_MS);
    }
  }

  // ===================================================================================================================
  // pages (feed_controller.dart:500-674)
  // ===================================================================================================================

  loadMore(): Promise<void> {
    return this.loadPage();
  }

  private async loadPage(): Promise<void> {
    if (!this.stateLoaded || this.loading || this.state.exhausted) return;
    const sort = feedViewSort(this.state);
    const ranked = feedSortRanked(sort);
    if (ranked && this.inputs === null) return;
    this.loading = true;
    this.listStarted = true;
    const token = ++this.loadToken;
    const gen = this.gen;
    const page = this.page;
    const first = this.state.items.length === 0;
    this.emit({
      phase: first ? "loading" : this.state.phase,
      loadingMore: !first,
      moreFailure: null,
      failure: first ? null : this.state.failure,
    });
    let r: Result<FeedProducedPage>;
    try {
      if (ranked) {
        const pre = this.prefetch;
        this.prefetch = null;
        r = pre !== null && pre.gen === gen && pre.page === page ? await pre.result : await this.produce(page);
        // A stored read-ahead that FAILED is never reused: it is dropped and the page is read afresh, so an ask after a
        // connection blip (the reader reaching the end, Retry, the connection back) makes a real request.
        if (!r.ok && pre !== null && pre.gen === gen && pre.page === page) r = await this.produce(page);
      } else {
        r = await this.pipeline.sortedPage({
          sort, mode: this.state.settings.filterMode, filters: this.state.filters, page, hidden: this.state.hidden,
        });
      }
    } catch (e) {
      r = { ok: false, error: toastyError("unknown", "Feed page failed", { operation: "feed.page", cause: e }) };
    }
    // Only the read that owns the flag clears it: a late read of an older generation leaves the newer one's alone.
    if (token === this.loadToken) this.loading = false;
    if (this.disposed || gen !== this.gen) return;
    if (!r.ok) {
      const failure: ToastyError = r.error;
      this.emit(first ? { phase: "error", failure, loadingMore: false } : { moreFailure: failure, loadingMore: false });
      return;
    }
    const value = r.value;
    let items: FeedItem[] = [...value.items];
    if (ranked) {
      const ids = producedShownIds(value);
      this.addPassive({ k: "commitPage", shown: ids });
      this.pipeline.pool.drain(ids);
      if (page === 0) this.deps.forYou.session.record("feed", ids);
      if (this.harvest.length < 2 && items.length > 0) this.harvest.push(items);
      const mode = this.algo().settings.filterMode;
      if (mode !== "all") {
        const want = mode === "scenes" ? "scene" : "gallery";
        items = items.filter((i) => i.post.type === want);
      }
    }
    // Not on screen, not hidden, and once per page (fix 1, finding 5).
    const have = new Set<string>(this.state.items.map((i) => i.post.key));
    items = items.filter((i) => {
      if (have.has(i.post.key) || this.state.hidden.has(i.post.key)) return false;
      have.add(i.post.key);
      return true;
    });
    if (value.items.length === 0) {
      if (first && this.recycleShown(gen)) return this.loadPage();
      this.emit({
        exhausted: true,
        loadingMore: false,
        phase: this.state.items.length === 0 ? "empty" : "ready",
        sortReplaced: value.sortReplaced,
      });
      this.maybeHarvest();
      return;
    }
    this.page++;
    // B2-4: a bounded window; the oldest cards leave the head.
    let next = [...this.state.items, ...items];
    let dropped = 0;
    if (next.length > FEED_WINDOW_ITEMS) {
      dropped = next.length - FEED_WINDOW_ITEMS;
      next = next.slice(dropped);
    }
    this.emit({
      items: next,
      droppedHead: this.state.droppedHead + dropped,
      phase: "ready",
      loadingMore: false,
      sortReplaced: value.sortReplaced,
    });
    if (ranked) {
      this.startPrefetch();
      if (page >= 1) this.maybeHarvest();
      if (this.indexShare() >= 1 && this.pipeline.pool.needsRefill(this.constraints())) {
        const seed = this.inputs?.precomputed.sessionSeed ?? 0;
        void this.pipeline.fillPool(this.algo(), this.state.filters, seed)
          .then(() => this.maybeHarvest())
          .catch((e: unknown) => this.deps.platform.log.warn("feed: pool fill failed", String(e)));
      }
    }
    // A short page after filtering: keep going.
    if (items.length === 0 && !this.state.exhausted) void this.loadPage();
  }

  private constraints() {
    return feedConstraintsOf(this.algo().settings, this.state.filters);
  }

  private produce(page: number, extra?: ReadonlySet<string>): Promise<Result<FeedProducedPage>> {
    // D36.3 forYouFeedHooks: other screens' top picks this session are lowered and avoided.
    const others = this.deps.forYou.session.othersOf("feed");
    const adjustments = new Map<string, number>();
    for (const k of others) adjustments.set(k, -ForYouTuning.dedupPenalty);
    const exclusions = new Set<string>([...this.state.hidden, ...(extra ?? [])]);
    return this.pipeline.produceRanked({
      state: this.algo(),
      inputs: this.inputs as FeedRankInputs,
      filters: this.state.filters,
      page,
      extraExclusions: exclusions,
      scoreAdjustments: adjustments,
      avoidKeys: others,
      indexShare: this.indexShare(),
    });
  }

  /** One-ahead page (ranked only), excluding the cards on screen (FS-028). */
  private startPrefetch(): void {
    if (!feedSortRanked(feedViewSort(this.state)) || this.inputs === null) return;
    const gen = this.gen;
    const page = this.page;
    const onScreen = new Set<string>(this.state.items.map((i) => i.post.key));
    const result = this.produce(page, onScreen).catch((e: unknown) => ({
      ok: false as const,
      error: toastyError("unknown", "Prefetch failed", { operation: "feed.prefetch", cause: e }),
    }));
    this.prefetch = { gen, page, result };
  }

  /** Everything shown on a small library (feed_controller_unverified.dart:93-109, D53): an unfiltered ranked first page
   *  came back empty while the shown history holds keys: the history is cleared and the page asked again, once per
   *  generation (an empty library, or one whose every item is hidden, still ends empty). */
  private recycleShown(gen: number): boolean {
    if (!this.rankedUnconstrained() || this.algo().recentlyShown.length === 0 || this.recycledGen === gen) return false;
    this.recycledGen = gen;
    this.clearShown();
    this.pipeline.reset(this.constraints());
    this.markChanged();
    return true;
  }

  /** The cold-cache harvest (feed_controller_actions.dart:737-767): the first two produced pages become the next
   *  session's first paint when the saved ones are due for a refresh. */
  private maybeHarvest(): void {
    if (!this.rankedUnconstrained() || this.harvest.length === 0) return;
    const sig = this.signature();
    const now = this.deps.platform.clock.nowMs();
    const s = this.algo();
    if (!coldCacheNeedsBackgroundRefresh(this.readCold(), sig, {
      indexVersion: this.db?.lastDetected ?? null, feedInteractions: s.feedInteractions, nowMs: now,
    })) return;
    const pages = this.harvest.slice(0, 2).map((pg) => pg.map((i) => i.post));
    const record = buildColdCacheRecord({
      state: s.copyWith({ dbState: this.db }),
      pages,
      shownIds: pages.flatMap((pg) => pg.map((p) => p.key)),
      signature: sig,
      nowMs: now,
    });
    if (record === null) return;
    this.writeCold(record);
    this.instant.write(pages, sig);
  }

  private readCold(): ColdCacheRecord | null {
    try {
      const raw = this.deps.platform.kv.getString(FEED_COLD_CACHE_KEY);
      return raw === null || raw.length === 0 ? null : coldCacheRecordFromJson(dartJsonDecode(raw));
    } catch {
      return null;
    }
  }
  private writeCold(r: ColdCacheRecord): void {
    try {
      this.deps.platform.kv.setString(FEED_COLD_CACHE_KEY, jsJsonEncode(r.toJson()));
    } catch (e) {
      this.deps.platform.log.warn("feed: cold cache not stored", String(e));
    }
  }

  // ===================================================================================================================
  // controls (feed_controller_actions.dart:7-301)
  // ===================================================================================================================

  async retry(): Promise<void> {
    if (this.inputs === null && this.state.phase === "error") {
      const run = ++this.run;
      this.emit({ phase: "starting", failure: null });
      await this.openGuarded(run);
      return;
    }
    if (this.state.items.length === 0) this.emit({ failure: null });
    await this.loadPage();
  }

  refresh(): Promise<void> {
    return this.shuffleThen();
  }
  shuffle(): void {
    void this.shuffleThen();
  }
  /** Shuffle / pull to refresh (FS-042): the library copy is asked to refresh, a new session seed, the pool dropped,
   *  then a reset. Resolves when the reload's first page is in (or at once when nothing reloads). */
  private shuffleThen(): Promise<void> {
    this.deps.index.refresh("pull");
    const inputs = this.inputs;
    if (inputs !== null) {
      const p = inputs.precomputed;
      this.inputs = {
        profile: inputs.profile,
        precomputed: new SessionPrecomputed({
          tagLifts: p.tagLifts, maxTagLift: p.maxTagLift, basePlayRate: p.basePlayRate,
          sessionSeed: generateSessionSeed(this.deps.platform.random),
        }),
        dbState: inputs.dbState,
      };
      this.pipeline.pool.invalidate();
    }
    if (!this.reset()) return Promise.resolve();
    return new Promise<void>((res) => this.reloadWaiters.push(res));
  }

  /** Every control change (FS-041): page work of the old generation dropped, folds cleared, pipeline reset, prefetch and
   *  harvest dropped, instant cache cleared, shown history emptied, list emptied, reload after 200 ms. False when a
   *  failed start keeps its own Reload. */
  private reset(loadDelayMs: number = FEED_RESET_RELOAD_MS): boolean {
    if (this.state.phase === "error" && this.inputs === null) return false;
    this.gen++;
    if (this.settleTimer !== null) this.deps.platform.scheduler.clearTimeout(this.settleTimer);
    this.settleTimer = null;
    this.flushSettleWaiters();
    this.listSettings = null;
    this.deps.folds.surfaceReset("feed");
    this.pipeline.reset(this.constraints());
    this.prefetch = null;
    this.harvest = [];
    this.instant.clear();
    this.clearShown();
    const now = this.deps.platform.clock.nowMs();
    for (const i of this.state.items) this.exit(this.tracker.removed(i.post.key, now));
    this.page = 0;
    this.loading = false;
    this.emit({
      items: [], exhausted: false, phase: "loading", failure: null, moreFailure: null, fromCache: false,
      generation: this.gen, restoreIndex: null,
    });
    this.markChanged();
    const sch = this.deps.platform.scheduler;
    if (this.loadTimer !== null) sch.clearTimeout(this.loadTimer);
    this.loadTimer = sch.setTimeout(() => {
      this.loadTimer = null;
      if (this.disposed) return;
      const waiters = this.reloadWaiters;
      this.reloadWaiters = [];
      void this.loadPage().finally(() => {
        for (const w of waiters) w();
      });
    }, loadDelayMs);
    return true;
  }

  setSort(sort: FeedSort): void {
    this.applySettings({ sortValue: sort });
  }
  setMode(mode: FeedViewState["settings"]["filterMode"]): void {
    this.applySettings({ filterMode: mode });
  }
  setSearch(search: string): void {
    if (search === this.state.filters.search) return;
    this.emit({ filters: { ...this.state.filters, search } });
    this.reset();
  }
  setFilters(filters: FeedFilters): void {
    if (feedFiltersEqual(filters, this.state.filters)) return;
    this.emit({ filters });
    this.reset();
  }

  /** feed_controller_actions.dart:141-168: a change that changes nothing is not recorded; a ranking change reloads;
   *  every change clears the instant cache and re-blends. Before the state is read it waits (FS-068). */
  applySettings(partial: Readonly<Record<string, unknown>>): void {
    if (!this.stateLoaded && this.state.phase !== "error") {
      // One pending action, not one per press: later presses overwrite the same keys of it (a press on another knob adds that knob only).
      this.pendingSettings = { ...(this.pendingSettings ?? {}), ...partial };
      if (this.whenLoaded.length === 0) {
        this.whenLoaded.push(() => {
          const p = this.pendingSettings;
          this.pendingSettings = null;
          if (p !== null) this.applySettings(p);
        });
      }
      // The pick shows at once (the chip or sort the reader pressed), and it wins: the read state replaces the shown settings
      // only for a moment, then the queued pick runs on it (onLoaded). Nothing is saved or reloaded before the state is read.
      try {
        this.emit({ settings: this.state.settings.merge({ ...partial }, feedKnobsCodec) });
      } catch { /* a pick that cannot be shown yet is still applied when the state is read */ }
      return;
    }
    const s = this.algo();
    const u = persistSettings(s, { ...partial });
    if (u === null || sameSettings(s.settings, u.state.settings)) return;
    const before = s.settings;
    this.write({ k: "set", p: { ...partial } }, true);
    const after = this.stateLoaded ? this.algo().settings : u.liveSettings;
    this.emit({ settings: after });
    this.instant.clear();
    this.reblend();
    if (this.listStarted) this.listSettings ??= before;
    else if (this.state.phase !== "error") this.firstReadHeld = true;
    // The chip or sort shown changes at once; the reload waits until the presses stop, and is skipped when the last
    // press leaves the settings the list was built from.
    const sch = this.deps.platform.scheduler;
    if (this.settleTimer !== null) sch.clearTimeout(this.settleTimer);
    this.settleTimer = sch.setTimeout(() => {
      this.settleTimer = null;
      this.firstReadHeld = false;
      this.flushSettleWaiters();
      const built = this.listSettings;
      this.listSettings = null;
      if (this.disposed || built === null) return;
      if (feedSettingsReload(built, this.stateLoaded ? this.algo().settings : after)) this.reset(0);
    }, FEED_SETTLE_MS);
  }

  /** feed_controller_actions.dart:259-273: saved, no reload. The interface also takes the volume (see hand-back). */
  setPlayback(args: { speed?: number; volume?: number }): void {
    const partial: Record<string, unknown> = {};
    if (args.speed !== undefined) partial["playbackSpeed"] = args.speed;
    if (args.volume !== undefined) partial["volume"] = args.volume;
    if (Object.keys(partial).length === 0 || !this.stateLoaded) return;
    const s = this.algo();
    const u = persistSettings(s, partial);
    if (u === null || sameSettings(s.settings, u.state.settings)) return;
    this.write({ k: "set", p: partial }, true);
    this.emit({ settings: this.algo().settings });
  }

  settingsSheetOpen(open: boolean): void {
    this.deps.index.watchVerify(open);
  }
  verifyIndex(): void {
    void this.deps.index.verify({ force: true }).then((r) => {
      if (!r.ok) this.deps.platform.log.warn("feed: verify could not be started", r.error.kind);
    });
  }

  /** feed_controller_actions.dart:280-300: overlay, interactions, history and settings reset; likes, meh and hidden kept. */
  resetAllPreferences(): void {
    this.write({ k: "reset" }, true);
    this.recorder = new FeedInteractionRecorder();
    if (this.inputs !== null) {
      this.inputs = { ...this.inputs, profile: blendProfiles(this.base, AffinityProfile.empty, 0) };
    }
    this.emit({ settings: this.algo().settings });
    this.instant.clear();
    this.reset();
  }

  private reblend(): void {
    const inputs = this.inputs;
    if (inputs === null) return;
    const s = this.algo();
    this.inputs = { ...inputs, profile: blendProfiles(this.base, s.overlay, s.feedInteractions) };
  }

  // ===================================================================================================================
  // reactions, hide (feed_controller_actions.dart:341-465)
  // ===================================================================================================================

  toggleMeh(item: FeedItem): void {
    const key = item.post.key;
    const add = !this.state.meh.has(key);
    const paused = learningOf(this.algo().settings) === ForYouLearning.paused;
    // The deliberate reaction re-blends and starts the passive counter over (applyDeliberateReaction).
    if (add && !paused) this.recorder = new FeedInteractionRecorder();
    this.write({ k: "meh", post: item.post.light().toJson(), add }, true);
    this.savePolicy?.markDeliberate();
    const s = this.algo();
    if (add && !paused && this.inputs !== null) {
      this.inputs = { ...this.inputs, profile: blendProfiles(this.base, s.overlay, s.feedInteractions) };
    }
    this.emit({ liked: new Set(s.likedItems), meh: new Set(s.mehItems) });
  }

  hide(item: FeedItem, _index: number): void {
    const key = item.post.key;
    this.write({ k: "hide", key, hidden: true }, true);
    this.exit(this.tracker.removed(key, this.deps.platform.clock.nowMs()));
    const hidden = new Set(this.state.hidden);
    hidden.add(key);
    this.emit({ hidden, items: this.state.items.filter((i) => i.post.key !== key) });
  }

  unhide(item: FeedItem, index: number): void {
    const key = item.post.key;
    this.write({ k: "hide", key, hidden: false }, true);
    const hidden = new Set(this.state.hidden);
    hidden.delete(key);
    const items = [...this.state.items];
    if (!items.some((i) => i.post.key === key)) items.splice(Math.max(0, Math.min(index, items.length)), 0, item);
    this.emit({ hidden, items });
  }

  unhideAll(): void {
    if (this.state.hidden.size === 0) return;
    this.write({ k: "unhideAll" }, true);
    this.emit({ hidden: new Set<ItemKey>() });
    this.reset();
  }

  // ===================================================================================================================
  // tracking (feed_controller_actions.dart:469-572)
  // ===================================================================================================================

  visibility(cards: ReadonlyArray<FeedCardVisibility>): void {
    // A hidden page sees nothing (fix 1, finding 1).
    if (this.pageHidden) return;
    const now = this.deps.platform.clock.nowMs();
    for (const c of cards) this.exit(this.tracker.visibility(c.key, c.ratio, now));
  }
  cardRemoved(key: ItemKey): void {
    if (this.suspended.length > 0) this.suspended = this.suspended.filter((k) => k !== key);
    this.exit(this.tracker.removed(key, this.deps.platform.clock.nowMs()));
  }
  cardPlayed(key: ItemKey): void {
    if (this.pageHidden) return;
    this.tracker.played(key);
  }
  watchProgress(key: ItemKey, fraction: number): void {
    if (this.pageHidden) return;
    this.tracker.progress(key, fraction);
  }
  /** The largest share of the card's preview watched so far, else null (the app's `tracker.watched(key)`, which the like's
   *  strength reads: feed_controller.dart:762, feed_controller_actions.dart:327). Not in the FeedController interface (api.ts), so the screen reads it by a local type. */
  watchedFraction(key: ItemKey): number | null {
    return this.tracker.watched(key);
  }
  /** Fix 1, finding 1: the page went hidden (or is leaving): the running dwell timers stop without an exit and the
   *  time of that visit does not count; visibility, plays and watch progress are ignored until it is visible. */
  private suspendTracking(): void {
    if (this.pageHidden) return;
    this.pageHidden = true;
    this.suspended = this.tracker.suspend();
  }
  /** The page is visible again: the cards whose dwell ran when it was hidden, and are still listed, start their dwell
   *  again from zero (the next visible range report confirms or ends them). */
  private resumeTracking(): void {
    if (!this.pageHidden) return;
    this.pageHidden = false;
    const keys = this.suspended;
    this.suspended = [];
    const listed = new Set<string>(this.state.items.map((i) => i.post.key));
    const now = this.deps.platform.clock.nowMs();
    for (const k of keys) if (listed.has(k)) this.tracker.visibility(k, 1, now);
  }
  galleryOpened(item: FeedItem): void {
    this.signal(item.post, InteractionSignals.lightboxOpened);
  }
  galleryBrowsed(item: FeedItem, browsed: number): void {
    const s = InteractionSignals.lightboxClosed({
      browsed, imageCount: item.post.imageCount ?? item.gallery?.image_count ?? 0,
    });
    if (s !== null) this.signal(item.post, s);
  }
  /** D194: the pager moved to `key`: it counts as shown and leaves the pool; the cards on screen stay. */
  pagerShown(key: ItemKey): void {
    if (this.algo().recentlyShown.includes(key)) return;
    this.addPassive({ k: "seedShown", ids: [key] });
    this.pipeline.pool.drain([key]);
  }
  /** D194 pagerAvoid: the Feed's history and its cards. */
  shownKeys(): ReadonlyArray<ItemKey> {
    return [...new Set<string>([...this.algo().recentlyShown, ...this.state.items.map((i) => i.post.key)])];
  }

  private exit(e: FeedCardExit | null): void {
    if (e === null) return;
    const s = feedExitSignal(e);
    if (s === null) return;
    const post = this.postOf(e.key);
    if (post !== null) this.signal(post, s);
  }
  private postOf(key: ItemKey): FeedPost | null {
    const items = this.state.items;
    if (this.posts === null || this.postsFor !== items) {
      this.postsFor = items;
      this.posts = new Map(items.map((i) => [i.post.key, i.post]));
    }
    return this.posts.get(key) ?? null;
  }
  /** _signal (feed_controller_actions.dart:549-572): through the recorder; its decision (re-blend) is kept in the
   *  "interaction" step (FE1); the blended profile is session memory. */
  private signal(post: FeedPost, s: InteractionSignal): void {
    if (!this.stateLoaded) return;
    const o = this.recorder.record(this.algo(), post, s.strength, { deliberate: s.deliberate, baseProfile: this.base });
    this.addPassive({
      k: "interaction", post: post.light().toJson(), strength: s.strength, deliberate: s.deliberate, reblend: o.reblended,
    });
    if (o.blendedProfile !== null && this.inputs !== null) this.inputs = { ...this.inputs, profile: o.blendedProfile };
  }

  // ===================================================================================================================
  // the saved place (FE2, FS-012, FS-126): Platform.kv, one per list
  // ===================================================================================================================

  private placeKey(): string {
    const s = this.algo().settings;
    const f = this.state.filters;
    try {
      return FEED_PLACE_KEY_PREFIX + jsJsonEncode([
        s.sortValue.length === 0 ? "smart" : s.sortValue, s.filterMode, f.search.trim(), f.sceneChip, f.galleryChip,
        f.scenes.criteria, f.galleries.criteria,
      ]);
    } catch {
      return FEED_PLACE_KEY_PREFIX + s.sortValue + "|" + s.filterMode;
    }
  }
  saveScrollIndex(place: FeedPlace): void {
    const key = this.placeKey();
    const text = JSON.stringify({ index: place.index, key: place.key });
    try {
      if (this.deps.platform.kv.getString(key) === text) return;
      this.deps.platform.kv.setString(key, text);
    } catch (e) {
      this.deps.platform.log.warn("feed: place not stored", String(e));
    }
  }
  /** The restore index after a paint: the saved card's index when it is still listed, else the saved index; only when
   *  it is > 0 and inside the list (FS-012). */
  private placeIndex(): number | null {
    let raw: string | null = null;
    try {
      raw = this.deps.platform.kv.getString(this.placeKey());
    } catch {
      raw = null;
    }
    if (raw === null) return null;
    let p: { index?: unknown; key?: unknown };
    try {
      p = JSON.parse(raw) as { index?: unknown; key?: unknown };
    } catch {
      return null;
    }
    const items = this.state.items;
    const at = typeof p.key === "string" ? items.findIndex((i) => i.post.key === p.key) : -1;
    const idx = at >= 0 ? at : typeof p.index === "number" ? p.index - this.state.droppedHead : -1;
    return Number.isInteger(idx) && idx > 0 && idx < items.length ? idx : null;
  }
  restored(): void {
    this.emit({ restoreIndex: null });
  }

  // ===================================================================================================================
  // outside events
  // ===================================================================================================================

  /** FS-067: an edit of the saved state from elsewhere (a like through SharedLikes, More / Less like this, Never show,
   *  another tab): profile re-blended when settings, overlay or interactions changed; cards newly hidden or blocked
   *  leave the list (folded cards stay); a reload only when a reload key changed. */
  private onStore(c: StoreChange): void {
    if (c.kind === "status") {
      const unverified = c.status.phase === "read_failed";
      if (unverified !== this.state.stateUnverified) this.emit({ stateUnverified: unverified });
      if (!this.stateLoaded && unverified) this.onLoaded();
      return;
    }
    if (c.kind !== "state") return;
    this.touched();
    if (this.ownWrite > 0) return;
    if (!this.stateLoaded) {
      this.onLoaded();
      return;
    }
    const before = this.seen;
    const after = this.algo();
    this.seen = after;
    const settingsChanged = !sameSettings(before.settings, after.settings);
    const neverChanged = jsJsonEncode(before.extras.get(neverShowKey) ?? null)
      !== jsJsonEncode(after.extras.get(neverShowKey) ?? null);
    const hidden = new Set<string>(hiddenItemsOf(after));
    const never = NeverShowList.savedIn(after);
    const paused = learningOf(after.settings) === ForYouLearning.paused;
    const beforeReacted = new Set<string>([...before.likedItems, ...before.mehItems]);
    const reacted = [...after.likedItems, ...after.mehItems].some((k) => !beforeReacted.has(k));
    if (reacted && !paused) this.recorder = new FeedInteractionRecorder();
    if (settingsChanged || before.overlay !== after.overlay || before.feedInteractions !== after.feedInteractions) {
      this.reblend();
    }
    const folds = this.deps.folds;
    const items = this.state.items.filter((i) => folds.foldOf(i.post.key) !== null
      || (!hidden.has(i.post.key) && !(neverChanged && never.blocks(i.post))));
    this.emit({
      settings: after.settings,
      hidden,
      liked: new Set(after.likedItems),
      meh: new Set(after.mehItems),
      items: items.length === this.state.items.length ? this.state.items : items,
    });
    if (settingsChanged || neverChanged || reacted || before.feedInteractions !== after.feedInteractions
      || before.likedItems.length !== after.likedItems.length) this.instant.clear();
    if (settingsChanged && feedSettingsReload(before.settings, after.settings)) this.reset();
  }

  /** D85.5: a hidden or Never-show card whose fold was dropped leaves the list. */
  private pruneUnfolded(): void {
    if (!this.stateLoaded || this.state.items.length === 0) return;
    const never = NeverShowList.savedIn(this.algo());
    const folds = this.deps.folds;
    const items = this.state.items.filter((i) => folds.foldOf(i.post.key) !== null
      || (!this.state.hidden.has(i.post.key) && !never.blocks(i.post)));
    if (items.length !== this.state.items.length) this.emit({ items });
  }

  private onIndex(v: IndexView): void {
    this.emit({ build: v, verify: feedVerifyRowOf(v.verifyRun) });
  }

  /** FE8: the connection came back while the view shows a failure: one retry, as the user's Reload. */
  private onOnline(on: boolean): void {
    if (!on || this.disposed) return;
    if (this.state.phase === "error" || this.state.moreFailure !== null) void this.retry();
  }

  /** FE7 / R9: hidden saves at once; leaving also flushes every open card exit (FS-087, FS-088). */
  private onLifecycle(ph: PagePhase): void {
    if (this.disposed) return;
    if (ph === "hidden") {
      this.suspendTracking();
      this.savePolicy?.onHidden();
      this.flushPassive(true);
    } else if (ph === "leaving") {
      this.flushExits();
      this.suspendTracking();
      this.flushPassive(true);
    } else {
      this.resumeTracking();
    }
  }

  setVisible(visible: boolean): void {
    if (this.visible === visible) return;
    this.visible = visible;
    if (visible) {
      if (this.unverified()) {
        void this.deps.store.refresh().then((r) => {
          if (!r.ok) this.deps.platform.log.warn("feed: saved state still unreadable", r.error.kind);
        });
      }
      return;
    }
    this.savePolicy?.onHidden();
    this.flushPassive(true);
  }

  private flushExits(): void {
    const now = this.deps.platform.clock.nowMs();
    for (const e of this.tracker.flushAll(now)) this.exit(e);
    for (const e of this.tracker.flushWatch()) this.exit(e);
  }

  dispose(): void {
    if (this.disposed) return;
    this.flushExits();
    this.savePolicy?.onLeaveFeed();
    this.flushPassive(true);
    this.disposed = true;
    this.run++;
    const sch = this.deps.platform.scheduler;
    for (const t of [this.loadTimer, this.settleTimer, this.hydrateTimer, this.saveTimer]) if (t !== null) sch.clearTimeout(t);
    this.settleTimer = null;
    this.flushSettleWaiters();
    this.loadTimer =this.hydrateTimer = this.saveTimer = null;
    for (const u of this.unsubs.splice(0)) {
      try {
        u();
      } catch (e) {
        this.deps.platform.log.warn("feed: unsubscribe threw", String(e));
      }
    }
    const w = [...this.reloadWaiters, ...this.loadedWaiters];
    this.reloadWaiters = [];
    this.loadedWaiters = [];
    for (const r of w) r();
    this.listeners.clear();
  }
}
