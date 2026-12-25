/**
 * E-07 service.ts: the shared For you service (one per page load, every screen). Port of StashTV-Flutter
 * lib/features/foryou/state/foryou_service.dart (EngineForYouService._next), foryou_service_inputs.dart (session
 * start, re-state), foryou_service_pool.dart (candidates), foryou_session_provider.dart (the session, favorites) and
 * the pager's pick rules of lib/features/player/upnext/feed_pager_up_next.dart (avoid list, scenes only, 3 reads).
 *
 * Interface: src/foryou/api.ts (ForYouService, ForYouServiceDeps, createForYouService); nothing beyond it.
 *
 * Where the app's local index store went (plan B4): the saved Feed state is the UserStore's (feedState(), synchronous);
 * "the index is built" and its aggregates come from one backend `init_session` read per session start (docs none,
 * one candidate: index status, profile rows, precomputed, db_state in one spawn); candidate pages from `candidates`;
 * the build's progress (landed, partial share) from the LibraryIndex view. Without a usable backend (unavailable or
 * old) the session has no index: candidates come from the server's own random order (the app's "no index yet" path),
 * and Home is a plain pick until the first copy is done (D195).
 *
 * Late answers and cancellation (the app's own guard, foryou_service.dart:280 and foryou_run.dart:11-25, kept as is):
 *  - each request has an `active` flag that a timeout (30 s) or the caller's AbortSignal clears; the caller is
 *    answered at once ("timeout" / "cancelled") and the late page is not consumed;
 *  - each consumer's list is a ForYouRun object; a page consumes (page counter, shown keys, pool, session record) only
 *    if its run is still the consumer's current run (`runs.get(consumer) === r`), so a restart or a new scope while a
 *    page is in flight makes that page's answer harmless: it is returned to its own caller and changes nothing;
 *  - session inputs are one shared promise; a reset (restart, index landed, backend change, timeout, failure)
 *    replaces it, and a page already waiting on the old one ranks with the old one (as in the app);
 *  - shared reads (session start, history, favorites) never take a caller's signal, so one screen's abort cannot
 *    spoil another screen's session; per-page reads (candidates, refills, display) do.
 * Unseeded draws and clock reads come from deps.platform only: run seed (generateSessionSeed, dart :204), session seed
 * (generateSessionSeed, inputs :153), page seed (nextInt(2^31), dart :268); session clock (inputs :88 and :208) and
 * page clock (dart :269) are separate reads.
 */
import type {
  BackendState,
  FeedItem,
  InitSession,
  Precomputed,
  Result,
  Unsubscribe,
} from "../core/api";
import { fail, ok, toastyError } from "../core/errors";
import type { GalleryCardFields, SceneCardFields } from "../core/contract";
import { hiddenItemsOf, NeverShowList } from "../engine/feedback";
import {
  consumerInPlayer,
  ForYouPlay,
  forYouPlayOfScene,
  forYouRankRequest,
  forYouSettings,
  ForYouSession,
  ForYouTuning,
  forYouCoverage,
} from "../engine/foryou";
import type { ForYouConsumer, ForYouRelated } from "../engine/foryou";
import { FeedConstants } from "../engine/constants";
import {
  AffinityProfile,
  DbState,
  FeedPost,
  ForYouFavorites,
  LibraryShares,
  ProfileRow,
  SessionPrecomputed,
} from "../engine/models";
import { rankFeedPage } from "../engine/selection";
import { generateSessionSeed, startSession } from "../engine/session";
import { FeedAlgorithmState } from "../engine/state";
import type { FeedSettings } from "../engine/settings";
import { homeRowSettings } from "./settings";
import type { ForYouScope, ForYouService, ForYouServiceDeps, PageRequest } from "./api";
import { forYouIndexLanded, forYouPlainPage, forYouPlainPick } from "./plainPick";
import type { ForYouBuiltProgress } from "./plainPick";
import { feedPostOfGallery, feedPostOfScene, ForYouCardCache, ForYouPoolReads } from "./pool";
import type { ForYouCandidateType } from "./pool";
import {
  cancelledError,
  ForYouRun,
  ForYouServiceConstants,
  forYouTimed,
  scopeActive,
  scopeEquals,
} from "./run";

const SCOPE_NONE: ForYouScope = { sceneFilter: null, ids: null };

/** The play-rate aggregates a session starts from (app FeedPrecomputedAggregate; defaults as Dart). */
interface Aggregate {
  readonly tagPlayRates: Map<string, number>;
  readonly performerPlayRates: Map<string, number>;
  readonly studioPlayRates: Map<string, number>;
  readonly shares: LibraryShares;
  readonly basePlayRate: number;
}
const EMPTY_AGGREGATE: Aggregate = {
  tagPlayRates: new Map(),
  performerPlayRates: new Map(),
  studioPlayRates: new Map(),
  shares: LibraryShares.none,
  basePlayRate: 0,
};

function mapOf(r: Readonly<Record<string, number>> | undefined | null): Map<string, number> {
  const m = new Map<string, number>();
  if (r == null) return m;
  for (const [k, v] of Object.entries(r)) if (typeof v === "number") m.set(k, v);
  return m;
}
function aggregateOf(p: Precomputed | null | undefined): Aggregate {
  if (p == null) return EMPTY_AGGREGATE;
  return {
    tagPlayRates: mapOf(p.tagPlayRates),
    performerPlayRates: mapOf(p.performerPlayRates),
    studioPlayRates: mapOf(p.studioPlayRates),
    shares: new LibraryShares({
      tags: mapOf(p.tagShares),
      performers: mapOf(p.performerShares),
      studios: mapOf(p.studioShares),
    }),
    basePlayRate: typeof p.basePlayRate === "number" ? p.basePlayRate : 0,
  };
}

/** Everything a session start reads (foryou_service_inputs.dart _Inputs). */
interface Inputs {
  readonly state: FeedAlgorithmState;
  /** The complete library copy ranks this session (the app's `store != null`). */
  readonly indexed: boolean;
  /** A partial copy (rows, not complete): mixed in by share (D58.3). */
  readonly partial: boolean;
  readonly profile: AffinityProfile;
  readonly precomputed: SessionPrecomputed;
  /** null without the index (estimated from each page's candidates). */
  readonly dbState: DbState | null;
  readonly history: Map<string, ForYouPlay>;
  readonly hidden: Set<string>;
  readonly never: NeverShowList;
  readonly favorites: ForYouFavorites;
  readonly rows: ProfileRow[];
  readonly aggregate: Aggregate;
  readonly aggregatesPending: boolean;
}

/** How long one session start waits for the plugin's backend (its library copy and the store's first read) before it ranks without them: the
 *  page then comes from the server's own order, and the backend's late answer is used by the next load or refresh, never to reorder a page
 *  that is already shown. The pictures never wait on the backend longer than this. */
export const FORYOU_BACKEND_WAIT_MS = 1500;
/** Most posts kept in lateServed while the saved state has not arrived (a store that never answers must not grow it for the whole session). */
export const FORYOU_LATE_SERVED_MAX = 500;

function backendUsable(s: BackendState): boolean {
  return s === "ready" || s === "unknown";
}

export function createForYouService(deps: ForYouServiceDeps): ForYouService {
  const svc = new EngineForYouService(deps);
  autoReaders.set(svc, () => readAutoInputs(deps.stash.gql, () => svc["favorites"]()));
  return svc;
}

/** FU1 (additive, no interface edited, no member added to the service object: te07Extras checks the members): what the style editor's
 *  Auto needs beyond the db state. `favorites` is the app's forYouFavoritesProvider count (performers + studios + tags,
 *  foryou_settings.dart:201,208); `oCountShare` is Popular's Auto (foryou_settings.dart:273-309 `_counts`: scenes with an O-count over
 *  scenes played, two one-row count reads), null when a read failed (the app then keeps the value it had, 0). */
export type ForYouAutoReader = () => Promise<{ readonly favorites: number; readonly oCountShare: number | null }>;

const autoReaders = new WeakMap<object, ForYouAutoReader>();

/** The service's auto reader, or null when the object is not the engine service (a test stand-in). */
export function autoReadsOf(service: ForYouService): ForYouAutoReader | null {
  return autoReaders.get(service) ?? null;
}

async function readAutoInputs(gql: ForYouServiceDeps["stash"]["gql"], favorites: () => Promise<ForYouFavorites>): Promise<{ readonly favorites: number; readonly oCountShare: number | null }> {
  const count = async (scene_filter: { o_counter?: { modifier: "GREATER_THAN"; value: number }; play_count?: { modifier: "GREATER_THAN"; value: number } }): Promise<number | null> => {
    try {
      const r = await gql.request("CountScenes", { filter: { page: 1, per_page: 1 }, scene_filter });
      return r.ok ? r.value.findScenes.count : null;
    } catch {
      return null;
    }
  };
  const gt0 = { modifier: "GREATER_THAN" as const, value: 0 };
  const [fav, o, played] = await Promise.all([favorites(), count({ o_counter: gt0 }), count({ play_count: gt0 })]);
  return { favorites: fav.count, oCountShare: o === null || played === null ? null : played === 0 ? 0 : o / played };
}

/** Runs of Home rows sorted by For you kept at once. The controller keeps a list for every row (at least HOME_KEPT_ROW_LISTS parked ones, or one per row when there are more rows), so this is
 *  larger than any usual front page; past it the least recently USED run goes and its row, when asked again, starts a new draw. */
const ROW_RUNS_KEPT = 32;

/** A run is the consumer's; a Home row has its own run per row (its scope), so a parked row keeps its pool, shown set and page. */
function runKeyOf(consumer: ForYouConsumer, scope: ForYouScope): string {
  return consumer === "homeRow"
    ? consumer + ":" + JSON.stringify([scope.rowKey ?? null, scope.kind ?? null, scope.q ?? null, scope.sceneFilter, scope.galleryFilter ?? null])
    : consumer;
}

function trimRowRuns(runs: Map<string, ForYouRun>): void {
  const keys = [...runs.keys()].filter((k) => k.startsWith("homeRow:"));
  for (let i = 0; i < keys.length - ROW_RUNS_KEPT; i++) runs.delete(keys[i] as string);
}

const NO_KEYS: ReadonlySet<string> = new Set<string>();

class EngineForYouService implements ForYouService {
  readonly session = new ForYouSession();
  private readonly runs = new Map<string, ForYouRun>();
  private readonly cards = new ForYouCardCache();
  private readonly reads: ForYouPoolReads;
  private inputs: Promise<Inputs> | null = null;
  /** The loaded inputs rank from a finished index; null until the first session start has finished (see the
   *  landed check in nextPage). */
  private inputsIndexed: boolean | null = null;
  private seenRevision = 0;
  private seenState = 0;
  private homePlainValue = false;
  private backendWasUsable: boolean;
  private readonly avoidSets = new Map<ForYouConsumer, Set<string>>();
  private readonly plainListeners = new Set<(plain: boolean) => void>();
  private defaultFavorites: Promise<ForYouFavorites> | null = null;
  /** The latest session start ranked with no saved state (the store had not read it and could not): the first state
   *  the store reports afterwards re-states the session (F0 safety net). */
  private builtWithoutState = false;
  /** The posts served while the session had no saved state (key to post), kept until the saved state arrives (subscribeBlocked). */
  private readonly lateServed = new Map<string, FeedPost>();
  /** After a status read timed out (hung backend) no page asks it again until the next session start (one wait, not one per page). */
  private statusSlow = false;
  /** An initSession answer that came after its cap won (a restate): the next restate uses it when its own read fails or is late. */
  private lateInit: InitSession | null = null;
  private readonly blockedListeners = new Set<(keys: ReadonlySet<string>) => void>();

  constructor(private readonly deps: ForYouServiceDeps) {
    this.reads = new ForYouPoolReads(deps.stash, deps.backend, this.cards);
    this.backendWasUsable = backendUsable(deps.backend.state());
    // The backend went away or came back: the next page reads the session inputs again (with or without the copy).
    // The index's progress needs no listener: the next page reads it (forYouIndexLanded), as in the app.
    deps.backend.subscribe((s) => {
      const usable = backendUsable(s);
      if (usable !== this.backendWasUsable) {
        this.backendWasUsable = usable;
        this.inputs = null;
      }
    });
    // F0 safety net: the saved state arrived after a session was built without it (the app awaits it, so this cannot
    // happen there): the next page re-reads it, so never-show, hidden and learned entries apply from then on.
    deps.store.subscribe(() => {
      if ((this.builtWithoutState || this.lateServed.size > 0) && deps.store.feedState() !== null) {
        this.builtWithoutState = false;
        this.restate();
        this.announceBlocked();
      }
    });
  }

  // ---- interface ---------------------------------------------------------------------------------------------------

  next(consumer: ForYouConsumer, req: PageRequest): Promise<Result<FeedItem[]>> {
    return this.page(consumer, req, null, SCOPE_NONE);
  }

  nextRelated(
    consumer: ForYouConsumer,
    req: PageRequest & { readonly related?: ForYouRelated | null },
  ): Promise<Result<FeedItem[]>> {
    return this.page(consumer, req, req.related ?? null, SCOPE_NONE);
  }

  nextScoped(consumer: ForYouConsumer, req: PageRequest & { readonly scope: ForYouScope }): Promise<Result<FeedItem[]>> {
    return this.page(consumer, req, null, req.scope);
  }

  /** Home's own saved page painted cards this service did not serve: while the saved state is missing they are kept like served posts,
   *  so the late state removes the blocked ones from that row too. */
  noteShownCards(cards: ReadonlyArray<{ readonly kind: string; readonly card: unknown }>): void {
    if (this.deps.store.feedState() !== null) return;
    for (const c of cards) {
      try {
        if (c.kind === "scene") this.rememberLate(feedPostOfScene(c.card as SceneCardFields));
        else if (c.kind === "gallery") this.rememberLate(feedPostOfGallery(c.card as GalleryCardFields));
      } catch (e) { this.deps.platform.log.warn("foryou: a shown card could not be noted", e); }
    }
  }

  private rememberLate(post: FeedPost): void {
    this.lateServed.delete(post.key);
    this.lateServed.set(post.key, post);
    while (this.lateServed.size > FORYOU_LATE_SERVED_MAX) {
      const oldest = this.lateServed.keys().next();
      if (oldest.done === true) break;
      this.lateServed.delete(oldest.value);
    }
  }

  subscribeBlocked(listener: (keys: ReadonlySet<string>) => void): Unsubscribe {
    this.blockedListeners.add(listener);
    return () => {
      this.blockedListeners.delete(listener);
    };
  }

  /** The saved state came after pages were served without it: tell the screens which of those posts it hides or blocks. */
  private announceBlocked(): void {
    const served = [...this.lateServed.values()];
    this.lateServed.clear();
    const state = this.deps.store.feedState() as unknown as FeedAlgorithmState | null;
    if (state === null || served.length === 0) return;
    const hidden = new Set<string>(hiddenItemsOf(state));
    const never = NeverShowList.savedIn(state);
    const keys = new Set<string>();
    for (const p of served) if (hidden.has(p.key) || never.blocks(p)) keys.add(p.key);
    if (keys.size === 0) return;
    for (const l of [...this.blockedListeners]) {
      try { l(keys); } catch (e) { this.deps.platform.log.warn("foryou: a blocked-keys listener threw", e); }
    }
  }

  avoid(consumer: ForYouConsumer, keys: Iterable<string>): void {
    this.avoidSets.set(consumer, new Set<string>(keys));
  }

  homePlain(): boolean {
    return this.homePlainValue;
  }

  subscribeHomePlain(listener: (plain: boolean) => void): Unsubscribe {
    this.plainListeners.add(listener);
    return () => {
      this.plainListeners.delete(listener);
    };
  }

  // ---- page --------------------------------------------------------------------------------------------------------

  /**
   * One page. With an avoid list (the pager, D194), the page is read through the pager's rules
   * (feed_pager_up_next.dart:93-122): scenes only, minus the avoided keys; a page left empty by the filter is read
   * again (at most 3 reads, `restart` only on the first); an empty page from the service ends the list.
   */
  private async page(
    consumer: ForYouConsumer,
    req: PageRequest,
    related: ForYouRelated | null,
    scope: ForYouScope,
  ): Promise<Result<FeedItem[]>> {
    const avoid = this.avoidSets.get(consumer);
    const pager = consumer === "pager";
    if (!pager) {
      return this.timed(consumer, req.pageSize, req.restart === true, related, scope, req.signal);
    }
    let fresh = req.restart === true;
    for (let i = 0; i < ForYouServiceConstants.avoidRefills; i++) {
      const r = await this.timed(consumer, req.pageSize, fresh, related, scope, req.signal);
      fresh = false;
      if (!r.ok) return r;
      if (r.value.length === 0) return r;
      const out = r.value.filter(
        (item) => item.scene !== null && (avoid === undefined || !avoid.has(item.post.key)),
      );
      if (out.length > 0) return ok(out);
    }
    return ok([]);
  }

  private timed(
    consumer: ForYouConsumer,
    pageSize: number,
    restart: boolean,
    related: ForYouRelated | null,
    scope: ForYouScope,
    signal: AbortSignal | undefined,
  ): Promise<Result<FeedItem[]>> {
    return forYouTimed<FeedItem[]>(
      (active) => this.nextPage(consumer, active, pageSize, restart, related, scope, signal),
      () => {
        this.inputs = null;
      },
      this.deps.platform.scheduler,
      signal,
    );
  }

  /** foryou_service.dart:189-300. */
  private async nextPage(
    consumer: ForYouConsumer,
    active: () => boolean,
    pageSize: number,
    restart: boolean,
    related: ForYouRelated | null,
    scope: ForYouScope,
    signal: AbortSignal | undefined,
  ): Promise<Result<FeedItem[]>> {
    const random = this.deps.platform.random;
    const clock = this.deps.platform.clock;
    const runKey = runKeyOf(consumer, scope);
    let run = this.runs.get(runKey);
    if (run !== undefined && consumer === "homeRow") { this.runs.delete(runKey); this.runs.set(runKey, run); } // last use goes last
    // The live settings edit (O-F22): a new revision re-ranks (R81, D85.8): the saved state is read again, the rest
    // of the session start is kept and no index update is asked for.
    const change = this.deps.settings.view();
    const rerank = change.revision !== this.seenRevision;
    const hadRun = run !== undefined;
    if (restart || run === undefined || !scopeEquals(run.scope, scope)) {
      run = new ForYouRun(generateSessionSeed(random), scope);
      this.runs.delete(runKey);
      this.runs.set(runKey, run);
      if (consumer === "homeRow") trimRowRuns(this.runs);
      // The player (and the Feed pager) restarts for every opened scene: a new order, but the session's profile,
      // history and cards stay.
      // (A Home row's FIRST run reuses the session the For you chip started: only a refresh of a run that existed reads the inputs again.)
      if (restart && !consumerInPlayer(consumer) && !rerank && (consumer !== "homeRow" || hadRun)) {
        this.inputs = null;
        this.cards.clear();
        this.deps.index.refresh("list_restarted");
      }
    }
    // RULED departure from the app (review E-07, section 2): the check is skipped until the first session start has
    // finished. The app's start value of the flag is an accident (foryou_service.dart:143 and :214,
    // foryou_plain_pick.dart:61): it makes a second screen drop the first start. Pinned by
    // tests/unit/foryou/te07Concurrency.test.ts. Single-screen sequences are unchanged.
    if (this.inputsIndexed !== null && forYouIndexLanded(this.inputsIndexed, this.indexProgress())) {
      this.inputs = null;
    }
    const r = run;
    if (rerank) {
      this.seenRevision = change.revision;
      this.restate();
    }
    const edits = this.deps.stateRevision();
    if (edits !== this.seenState) {
      this.seenState = edits;
      this.restate();
    }
    try {
      let inputs = await (this.inputs ??= this.load());
      if (inputs.aggregatesPending && (await this.aggregatesLanded(inputs))) {
        this.restate();
        inputs = await (this.inputs ??= this.load());
      }
      // The live edit, not the saved state, once an edit was made this run (the save may not have landed).
      const savedSettings: FeedSettings = change.revision > 0 ? change.feed : inputs.state.settings;
      // A Home row sorted by For you ranks one kind (scene or gallery) with Home's saved settings.
      const settings: FeedSettings = consumer === "homeRow" && r.scope.kind != null ? homeRowSettings(savedSettings, r.scope.kind) : savedSettings;
      r.plain = consumer === "home" ? this.homePlainDecision(inputs.indexed) : false;
      // Never show (D76.3): blocked candidates are dropped; a draw that was all blocked is remembered and drawn
      // again (at most 3 draws).
      let candidates: FeedPost[] = [];
      for (let tries = 0; tries < ForYouServiceConstants.neverShowTries && candidates.length === 0; tries++) {
        const c = await this.candidates(consumer, inputs, r, settings, signal);
        if (!c.ok) return fail(c.error);
        const all = c.value;
        if (all.length === 0) return ok([]);
        candidates = inputs.never.filter(all);
        if (candidates.length === 0) {
          const gone = new Set<string>(all.map((p) => p.key));
          r.remember(gone);
          r.removeFromPool(gone);
        }
      }
      if (candidates.length === 0) return ok([]);
      const winners: FeedPost[] = r.plain
        ? forYouPlainPage(candidates, pageSize)
        : rankFeedPage(
            forYouRankRequest({
              consumer,
              candidates,
              profile: inputs.profile,
              dbState: inputs.dbState ?? forYouCoverage(candidates, "server"),
              precomputed: inputs.precomputed,
              feedSettings: settings,
              feedInteractions: inputs.state.feedInteractions,
              mehItems: inputs.state.mehItems,
              seed: random.nextInt(2147483648),
              nowMs: clock.nowMs(),
              pageSize,
              likes: this.deps.likes.liked(),
              history: inputs.history,
              // A row of one filter is no screen of its own: no other screen's top picks are pushed down in it.
              others: consumer === "homeRow" ? NO_KEYS : this.session.othersOf(consumer),
              related,
              favorites: inputs.favorites,
            }),
          );
      const shown = await this.reads.display(winners, signal);
      if (shown.ok) {
        // A timed-out or cancelled caller, or a run replaced meanwhile, must not consume the page.
        if (!active() || this.runs.get(runKey) !== r) return shown;
        if (this.builtWithoutState) for (const i of shown.value) this.rememberLate(i.post);
        const first = r.page === 0;
        r.page++;
        const won = new Set<string>(winners.map((p) => p.key));
        r.remember(won);
        r.removeFromPool(won);
        // Up next and the Feed pager are not screens of their own: their picks do not push other screens' picks down.
        // A Home row sorted by For you records none either (plan 2.1: no top picks of its own).
        if (first && !consumerInPlayer(consumer) && consumer !== "homeRow") {
          this.session.record(consumer, shown.value.map((i) => i.post.key));
        }
      }
      return shown;
    } catch (e) {
      // A failed session start is read again next time.
      this.inputs = null;
      this.deps.platform.log.warn("foryou: page failed", e);
      return fail(toastyError("unknown", "For you failed", { operation: "foryou.page", cause: e }));
    }
  }

  // ---- candidates (foryou_service_pool.dart:14-74) -----------------------------------------------------------------

  private async candidates(
    consumer: ForYouConsumer,
    inputs: Inputs,
    run: ForYouRun,
    live: FeedSettings,
    signal: AbortSignal | undefined,
  ): Promise<Result<FeedPost[]>> {
    const skip = new Set<string>([...run.shown, ...inputs.hidden]);
    const type: ForYouCandidateType = forYouSettings(consumer, live).filterMode;
    const min = live.galleryMinImages;
    // A scope (Reels quick filters): only pages the server filtered.
    if (scopeActive(run.scope)) {
      if (run.scope.kind != null) {
        // A Home row sorted by For you: its own kind, filter and text; a window of up to 240 matches.
        return run.scopedPool(skip, ForYouServiceConstants.poolLow, () =>
          run.one(() => this.reads.fillRow(run, skip, min, signal)),
        );
      }
      return run.scopedPool(skip, ForYouServiceConstants.poolLow, () =>
        run.one(() => this.reads.fillPool(run, "scenes", 0, skip, signal)),
      );
    }
    if (inputs.indexed) {
      const rows = await this.reads.indexRows({
        seed: run.seed,
        page: run.page,
        perPage: FeedConstants.candidatePoolSize,
        type,
        min,
        skip,
        cursor: run.indexCursor,
        signal,
      });
      if (rows !== null) return ok(rows);
      if (signal?.aborted === true) return fail(cancelledError());
    }
    // No index (or it cannot be read now): a pool of the server's own random order.
    run.removeFromPool(skip);
    if (run.pool.length < ForYouServiceConstants.poolLow) {
      const f = await run.one(() => this.reads.fillPool(run, type, min, skip, signal));
      if (f !== null && run.pool.length === 0) return fail(f);
    }
    const out = [...run.pool];
    // D58.3: a partial index adds its built share (not on Home's plain page, D195).
    const share = run.plain ? 0 : this.rankingShare();
    const n = Math.round(FeedConstants.candidatePoolSize * share);
    if (inputs.partial && !inputs.indexed && n > 0) {
      const more = await this.reads.indexRows({
        seed: run.seed,
        page: run.indexPage++,
        perPage: n,
        type,
        min,
        skip,
        cursor: run.partialCursor,
        signal,
      });
      const have = new Set<string>(out.map((p) => p.key));
      for (const p of more ?? []) {
        if (!have.has(p.key)) {
          have.add(p.key);
          out.push(p);
        }
      }
    }
    return ok(out);
  }

  // ---- session inputs (foryou_service_inputs.dart) -----------------------------------------------------------------

  /** One session start. Never rejects for an expected failure (each read that fails ranks without it). */
  private async load(): Promise<Inputs> {
    // R81 (F5): the server reads start at once, alongside the index read.
    const historyRead = this.history();
    const favoritesRead = this.favorites();
    // F0 (foryou_service_inputs.dart:76-79: the app awaits the saved state before ranking): the store's first read is
    // awaited alongside the other session reads. A read that failed ranks without a saved state, as in the app.
    const storeRead = this.storeSettled();
    // The backend part (the library copy and the store's first read) is waited for FORYOU_BACKEND_WAIT_MS at most: a slow, silent or missing
    // backend must not hold the pictures. After the cap the session ranks without the copy and with the saved state of the local copy; the
    // late answer is used by the next load or refresh, never to reorder a page that is already shown.
    const backendPart = (async (): Promise<InitSession | null> => {
      let got: InitSession | null = null;
      if (backendUsable(this.deps.backend.state())) {
        const r = await this.deps.backend.initSession({ docs: [], perPage: 1 });
        got = r.ok ? r.value : null;
      }
      await storeRead;
      return got;
    })();
    const sch = this.deps.platform.scheduler;
    const waited = await new Promise<{ done: true; value: InitSession | null } | { done: false }>((res) => {
      const t = sch.setTimeout(() => res({ done: false }), FORYOU_BACKEND_WAIT_MS);
      backendPart.then((value) => { sch.clearTimeout(t); res({ done: true, value }); }, (e: unknown) => {
        sch.clearTimeout(t);
        this.deps.platform.log.warn("foryou: the session read failed unexpectedly; ranking without the library copy", e);
        res({ done: true, value: null });
      });
    });
    const index: InitSession | null = waited.done ? waited.value : null;
    if (!waited.done) this.deps.platform.log.warn("foryou: the backend did not answer in time; ranking without the library copy for now");
    this.builtWithoutState = this.deps.store.feedState() === null;
    this.statusSlow = false;
    const state = this.savedState(null);
    // D58.3: finished (complete) with rows; rows alone are a partial copy.
    const hasRows = index !== null && index.index.exists && index.index.indexed > 0;
    const indexed = hasRows && index !== null && index.index.complete;
    const history = await historyRead;
    const now = this.deps.platform.clock.nowMs();
    let rows: ProfileRow[] = [...history.values()].map((h) => h.profileRow);
    let aggregate = EMPTY_AGGREGATE;
    let dbState: DbState | null = null;
    let pending = false;
    if (indexed && index !== null) {
      rows = [...index.profile_rows] as ProfileRow[];
      aggregate = aggregateOf(index.precomputed);
      dbState = DbState.fromJson(index.db_state);
      pending = !index.index.aggregates_stored;
    }
    this.inputsIndexed = indexed;
    const favorites = await favoritesRead;
    const inputs = this.inputsOf({
      state,
      indexed,
      partial: !indexed && hasRows,
      rows,
      aggregate,
      dbState,
      history,
      favorites,
      aggregatesPending: pending,
      nowMs: now,
    });
    return inputs;
  }

  /** A session start from what was read (spec 8): draws the session seed. */
  private inputsOf(a: {
    state: FeedAlgorithmState;
    indexed: boolean;
    partial: boolean;
    rows: ProfileRow[];
    aggregate: Aggregate;
    dbState: DbState | null;
    history: Map<string, ForYouPlay>;
    favorites: ForYouFavorites;
    aggregatesPending: boolean;
    nowMs: number;
  }): Inputs {
    const start = startSession({
      savedState: a.state.toJson(),
      profileRows: a.rows,
      tagPlayRates: a.aggregate.tagPlayRates,
      performerPlayRates: a.aggregate.performerPlayRates,
      studioPlayRates: a.aggregate.studioPlayRates,
      shares: a.aggregate.shares,
      basePlayRate: a.aggregate.basePlayRate,
      dbState: a.dbState ?? new DbState(),
      sessionSeed: generateSessionSeed(this.deps.platform.random),
      nowMs: a.nowMs,
    });
    return {
      never: NeverShowList.savedIn(a.state),
      favorites: a.favorites,
      state: a.state,
      indexed: a.indexed,
      partial: a.partial,
      profile: start.blendedProfile,
      precomputed: start.precomputed,
      dbState: a.dbState,
      history: a.history,
      rows: a.rows,
      aggregate: a.aggregate,
      aggregatesPending: a.aggregatesPending,
      hidden: new Set<string>(hiddenItemsOf(a.state)),
    };
  }

  /**
   * R81: the session inputs started again from the saved state (read again) and, with the copy, the stored
   * aggregates (read again), with the session's history, profile rows and favorites kept. Without inputs yet the
   * next page loads them in full.
   */
  private restate(): void {
    const before = this.inputs;
    if (before === null) return;
    this.inputs = (async (): Promise<Inputs> => {
      let p: Inputs;
      try {
        p = await before;
      } catch {
        return this.load();
      }
      let aggregate = p.aggregate;
      let dbState = p.dbState;
      let pending = p.aggregatesPending;
      const now = this.deps.platform.clock.nowMs();
      const state = this.savedState(p.state);
      if (p.indexed && backendUsable(this.deps.backend.state())) {
        // Capped like the session start: a slow or hung backend must not hold the next page (the next restate uses a late answer).
        const got = await this.initSessionCapped();
        // Unreadable now or late: keep what the session had.
        if (got !== null) {
          aggregate = aggregateOf(got.precomputed);
          dbState = DbState.fromJson(got.db_state);
          pending = !got.index.aggregates_stored;
        }
      }
      return this.inputsOf({
        state,
        indexed: p.indexed,
        partial: p.partial,
        rows: p.rows,
        aggregate,
        dbState,
        history: p.history,
        favorites: p.favorites,
        aggregatesPending: pending,
        nowMs: now,
      });
    })();
  }

  /** One initSession read, waited FORYOU_BACKEND_WAIT_MS at most; null when it failed or is late. A late good answer is kept (lateInit) for the
   *  next restate, never applied to what is on screen. A stored late answer stands in for a failed or late read. */
  private async initSessionCapped(): Promise<InitSession | null> {
    const sch = this.deps.platform.scheduler;
    const read = this.deps.backend.initSession({ docs: [], perPage: 1 }).then(
      (r) => (r.ok ? r.value : null),
      () => null,
    );
    const out = await new Promise<{ done: boolean; value: InitSession | null }>((res) => {
      const t = sch.setTimeout(() => res({ done: false, value: null }), FORYOU_BACKEND_WAIT_MS);
      void read.then((value) => { sch.clearTimeout(t); res({ done: true, value }); });
    });
    if (!out.done) {
      void read.then((v) => { if (v !== null) this.lateInit = v; });
    }
    const late = this.lateInit;
    if (out.value !== null) { this.lateInit = null; return out.value; }
    if (late !== null) { this.lateInit = null; return late; }
    return null;
  }

  /** Whether the writer has stored the aggregates `inputs` ranked without (one status read per page meanwhile). */
  private async aggregatesLanded(inputs: Inputs): Promise<boolean> {
    if (!inputs.indexed || this.statusSlow) return false;
    // As the app's meta read (foryou_service_inputs.dart:241-247): a failed read counts as "not landed". Waited FORYOU_BACKEND_WAIT_MS at most;
    // after a timeout no page asks again until the next session start.
    const sch = this.deps.platform.scheduler;
    try {
      const read = this.deps.backend.status().then((r) => r.ok && r.value.index.aggregates_stored, () => false);
      return await new Promise<boolean>((res) => {
        const t = sch.setTimeout(() => { this.statusSlow = true; res(false); }, FORYOU_BACKEND_WAIT_MS);
        void read.then((v) => { sch.clearTimeout(t); res(v); });
      });
    } catch {
      return false;
    }
  }

  /** Resolves once the store has a saved state or has given up reading it (phase "read_failed"); at once when it
   *  already has. The wait is cut by the page's own 30 s limit (forYouTimed). */
  private storeSettled(): Promise<void> {
    const store = this.deps.store;
    const settled = (): boolean => store.feedState() !== null || store.status().phase === "read_failed";
    if (settled()) return Promise.resolve();
    return new Promise<void>((resolve) => {
      let off: Unsubscribe | null = null;
      let done = false;
      const check = (): void => {
        if (done || !settled()) return;
        done = true;
        off?.();
        resolve();
      };
      off = store.subscribe(check);
      check();
    });
  }

  /** The saved Feed state: the store's local copy with its queued edits; `keep` (or the initial state) when the store
   *  has none yet. */
  private savedState(keep: FeedAlgorithmState | null): FeedAlgorithmState {
    const s = this.deps.store.feedState() as unknown as FeedAlgorithmState | null;
    return s ?? keep ?? FeedAlgorithmState.initial;
  }

  /** The server's play history: played scenes, last played first. A failed read ranks without it. */
  private async history(): Promise<Map<string, ForYouPlay>> {
    const out = new Map<string, ForYouPlay>();
    try {
      const r = await this.deps.stash.gql.request("FindScenesCards", {
        filter: { page: 1, per_page: ForYouTuning.historySize, sort: "last_played_at", direction: "DESC" },
        scene_filter: { play_count: { modifier: "GREATER_THAN", value: 0 } },
      });
      if (!r.ok) return out;
      for (const s of r.value.findScenes.scenes as SceneCardFields[]) {
        const p = forYouPlayOfScene(s);
        out.set(p.key, p);
      }
    } catch (e) {
      this.deps.platform.log.warn("foryou: history read failed", e);
    }
    return out;
  }

  /** The favorites (none when a read fails): deps.favorites per session start, else the three id reads, once per
   *  page load (the app's forYouFavoritesProvider is cached per server session). */
  private async favorites(): Promise<ForYouFavorites> {
    try {
      if (this.deps.favorites !== undefined) return await this.deps.favorites();
      this.defaultFavorites ??= this.readFavorites();
      return await this.defaultFavorites;
    } catch {
      return ForYouFavorites.none;
    }
  }

  private async readFavorites(): Promise<ForYouFavorites> {
    const filter = { page: 1, per_page: 500 };
    const gql = this.deps.stash.gql;
    const [p, s, t] = await Promise.all([
      gql.request("FindFavoritePerformerIds", { filter, performer_filter: { filter_favorites: true } }),
      gql.request("FindFavoriteStudioIds", { filter, studio_filter: { favorite: true } }),
      gql.request("FindFavoriteTagIds", { filter, tag_filter: { favorite: true } }),
    ]);
    return new ForYouFavorites({
      performers: new Set<string>(p.ok ? p.value.findPerformers.performers.map((x) => x.id) : []),
      studios: new Set<string>(s.ok ? s.value.findStudios.studios.map((x) => x.id) : []),
      tags: new Set<string>(t.ok ? t.value.findTags.tags.map((x) => x.id) : []),
    });
  }

  // ---- index view, plain pick, revisions ---------------------------------------------------------------------------

  private indexProgress(): ForYouBuiltProgress | null {
    const st = this.deps.index.view().status;
    return st === null ? null : { indexed: st.indexed, complete: st.complete };
  }

  private rankingShare(): number {
    const st = this.deps.index.view().status;
    return st === null ? 0 : st.ranking_share;
  }

  /** First_load_line.dart:103-114: the stored per-server flag, kept by the data piece (IndexView.copyDone). */
  private firstCopyDone(): boolean {
    return this.deps.index.view().copyDone;
  }

  /** D195: decided once per Home page and recorded for the "not personalized yet" label. */
  private homePlainDecision(indexed: boolean): boolean {
    const plain = forYouPlainPick({ consumer: "home", indexed, firstCopyDone: this.firstCopyDone() });
    if (plain !== this.homePlainValue) {
      this.homePlainValue = plain;
      for (const l of [...this.plainListeners]) l(plain);
    }
    return plain;
  }
}
