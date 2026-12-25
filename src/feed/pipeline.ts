/**
 * FD-01 pipeline.ts: the Feed's page production and the pure parts it needs. Port of StashTV-Flutter
 * lib/features/feed/state/feed_pipeline.dart (FeedPipeline: ranked pages from the candidate pool, the library copy or a
 * filtered server pool; plain sorted pages; the pool fill; the display read that turns posts into cards; hydrate),
 * lib/features/feed/domain/feed_items.dart (FeedSort, FeedFilters, feedShowsItem) and
 * lib/features/feed/state/feed_state_edits.dart (the Feed's own saves as edits: "set", "hide", "reset", "unhideAll",
 * plus the "passive" steps of src/feed/api.ts FE7).
 *
 * Where the app's local index store went (plan B4): candidate rows come from BackendClient.candidates (the library copy
 * on the server); cards from StashData.scenesByIds / galleriesByIds (DATA-CONTRACT rule 8: missing ids reported to
 * LibraryIndex.reportMissing, which batches the prune, FS-172); server pages from GqlClient FindScenesCards /
 * FindGalleriesCards. Every draw comes from the injected RandomSource, every time from the injected clock.
 *
 * Interface: src/feed/api.ts. Nothing here holds a timer or a global.
 */
import type {
  BackendClient, FeedItem, ItemKey, LibraryIndex, Logger, Result, StashData, StateEditApplier, StateEditEntry,
  ToastyError, AnswerMeta,
} from "../core/api";
import type { GalleryCardFields, SceneCardFields, SceneFilterType, GalleryFilterType } from "../core/contract";
import { fail, ok, toastyError } from "../core/errors";
import { PASSIVE_EDIT_KIND } from "../core/constants";
import { feedPostOfGallery, feedPostOfScene } from "../foryou/pool";
import {
  AffinityProfile, CandidatePool, DbState, FeedAlgorithmState, FeedConstants, FeedConstraints, FeedFilterMode, FeedPost,
  ForYouFavorites, IndexCandidate, NeverShowList, SessionPrecomputed, applyInteractionStep, commitPage,
  computePoolKey, computeWeights, feedHiddenItemsKey, forYouAutoOf, hiddenItemsOf, jsJsonEncode, persistSettings,
  rankFeedPage, reconcilePages, resetAll, seedRecentlyShown, shuffleInPlace,
} from "../engine/api";
import type { FeedSettings, RandomSource, FeedClock } from "../engine/api";
import { objectFilterEquals, objectFilterToGraphQL } from "../filters/api";
import type { ObjectFilter, SavedFilter } from "../filters/api";
import type { FeedEditData, FeedEditKind, FeedFilters, FeedPassiveStep, FeedSort } from "./api";

// =====================================================================================================================
// Sort (feed_items.dart FeedSort)
// =====================================================================================================================

const SORTS: ReadonlyArray<FeedSort> = ["smart", "created_at", "updated_at", "play_count", "title", "random"];

/** FeedSort.parse (feed_items.dart:136-139): unknown = smart. */
export function parseFeedSort(v: string | null | undefined): FeedSort {
  return SORTS.find((s) => s === v) ?? "smart";
}
/** FeedSort.ranked (feed_items.dart:141). */
export function feedSortRanked(s: FeedSort): boolean {
  return s === "smart";
}

// =====================================================================================================================
// Filters in memory (feed_items.dart FeedFilters, D47, D255)
// =====================================================================================================================

/** ObjectFilter with no criteria (ObjectFilter(entity) in the app). Built here as a literal: FL-01's
 *  emptyObjectFilter is not built yet and the shape is plain data. */
function noCriteria(entity: "scene" | "gallery"): ObjectFilter {
  return { entity, criteria: [] };
}
/** FeedFilters._chip (feed_items.dart:176-179): trimmed, blank = null. */
function chip(t: string | null | undefined): string | null {
  const v = (t ?? "").trim();
  return v.length === 0 ? null : v;
}

export function emptyFeedFilters(): FeedFilters {
  return { search: "", scenes: noCriteria("scene"), galleries: noCriteria("gallery"), sceneChip: null, galleryChip: null };
}
/** feed_items.dart hasFilters (:181). */
export function feedFiltersHasFilters(f: FeedFilters): boolean {
  return f.scenes.criteria.length > 0 || f.galleries.criteria.length > 0;
}
/** trimmedSearch (:201). */
export function feedFiltersTrimmedSearch(f: FeedFilters): string | null {
  const t = f.search.trim();
  return t.length === 0 ? null : t;
}
/** hasSearch (:214-215). */
export function feedFiltersHasSearch(f: FeedFilters): boolean {
  return feedFiltersTrimmedSearch(f) !== null || f.sceneChip !== null || f.galleryChip !== null;
}
/** criteriaCount + searchCount (:184, :219-222): the toolbar badge. */
export function feedFiltersBadgeCount(f: FeedFilters): number {
  return f.scenes.criteria.length + f.galleries.criteria.length
    + (feedFiltersTrimmedSearch(f) === null ? 0 : 1) + (f.sceneChip === null ? 0 : 1) + (f.galleryChip === null ? 0 : 1);
}
/** FeedViewState.constrained (feed_view_state.dart:119): search or filters applied. */
export function feedFiltersConstrained(f: FeedFilters): boolean {
  return feedFiltersHasSearch(f) || feedFiltersHasFilters(f);
}
/** FeedFilters == (:263-270). Two empty filters are equal without asking FL-01; otherwise objectFilterEquals. */
export function feedFiltersEqual(a: FeedFilters, b: FeedFilters): boolean {
  if (a.search !== b.search || a.sceneChip !== b.sceneChip || a.galleryChip !== b.galleryChip) return false;
  return sameFilter(a.scenes, b.scenes) && sameFilter(a.galleries, b.galleries);
}
function sameFilter(a: ObjectFilter, b: ObjectFilter): boolean {
  if (a.criteria.length === 0 && b.criteria.length === 0) return a.entity === b.entity;
  if (a.criteria.length !== b.criteria.length) return false;
  return objectFilterEquals(a, b);
}
/** One type's saved-filter pick (feed_saved_filters.dart:180-200, C-F49): that type's criteria and search chip are
 *  replaced by the saved filter's; the typed search, the other type and the sort stay. A saved filter of another
 *  entity changes nothing. */
export function feedFiltersWithSaved(f: FeedFilters, saved: SavedFilter): FeedFilters {
  if (saved.entity === "scene") {
    return { ...f, scenes: saved.objectFilter ?? noCriteria("scene"), sceneChip: chip(saved.findFilter.q) };
  }
  if (saved.entity === "gallery") {
    return { ...f, galleries: saved.objectFilter ?? noCriteria("gallery"), galleryChip: chip(saved.findFilter.q) };
  }
  return f;
}
/** sceneInput (:187-191): the server scene filter, or null. */
export function feedSceneInput(f: FeedFilters): SceneFilterType | null {
  if (f.scenes.criteria.length === 0) return null;
  const m = objectFilterToGraphQL(f.scenes as ObjectFilter & { entity: "scene" }).input;
  return Object.keys(m).length === 0 ? null : m;
}
/** galleryInput (:194-198). */
export function feedGalleryInput(f: FeedFilters): GalleryFilterType | null {
  if (f.galleries.criteria.length === 0) return null;
  const m = objectFilterToGraphQL(f.galleries as ObjectFilter & { entity: "gallery" }).input;
  return Object.keys(m).length === 0 ? null : m;
}
/** sceneQuery / galleryQuery (:204, :207): the chip, else the typed text. */
export function feedSceneQuery(f: FeedFilters): string | null {
  return f.sceneChip ?? feedFiltersTrimmedSearch(f);
}
export function feedGalleryQuery(f: FeedFilters): string | null {
  return f.galleryChip ?? feedFiltersTrimmedSearch(f);
}
/** searchKey (:226-228): the typed text alone while there is no chip, else all three as JSON. */
export function feedSearchKey(f: FeedFilters): string | null {
  return f.sceneChip === null && f.galleryChip === null
    ? feedFiltersTrimmedSearch(f)
    : jsJsonEncode([feedFiltersTrimmedSearch(f), f.sceneChip, f.galleryChip]);
}
/** FeedConstraints.fromSettings with the filters (feed_pipeline.dart:231-237). */
export function feedConstraintsOf(s: FeedSettings, f: FeedFilters): FeedConstraints {
  return FeedConstraints.fromSettings(s, {
    sceneFilter: feedSceneInput(f),
    galleryFilter: feedGalleryInput(f),
    search: feedSearchKey(f),
  });
}

// =====================================================================================================================
// Cards
// =====================================================================================================================

export function feedItemOfScene(s: SceneCardFields): FeedItem {
  return { post: feedPostOfScene(s), scene: s, gallery: null };
}
export function feedItemOfGallery(g: GalleryCardFields): FeedItem {
  return { post: feedPostOfGallery(g), scene: null, gallery: g };
}
/** FeedItem.light (feed_items.dart:34): a card painted from a saved page. */
export function feedItemLight(p: FeedPost): FeedItem {
  return { post: p, scene: null, gallery: null };
}
/** feedShowsItem (feed_items.dart:285-286): galleries with no images show nothing. */
export function feedShowsItem(i: FeedItem): boolean {
  return i.post.type === "scene" || (i.post.imageCount ?? i.gallery?.image_count ?? 1) > 0;
}

// =====================================================================================================================
// The Feed's own edits (feed_state_edits.dart; src/feed/api.ts FE1, FE3, FE7). Pure appliers of (state, d).
// =====================================================================================================================

function asState(s: unknown): FeedAlgorithmState {
  return s as FeedAlgorithmState;
}
function withHidden(s: FeedAlgorithmState, keys: ReadonlyArray<string>): FeedAlgorithmState {
  const extras = new Map<string, unknown>(s.extras);
  extras.set(feedHiddenItemsKey, [...keys]);
  return s.copyWith({ extras });
}

/** One passive step (FE7) applied to a state: interaction -> applyInteractionStep, commitPage -> commitPage,
 *  seedShown -> seedRecentlyShown, clearShown -> recentlyShown emptied (interface batch 5 item 10). A step that cannot be
 *  read, or is not known, leaves the state as it is. */
export function applyFeedPassiveStep(s: FeedAlgorithmState, step: FeedPassiveStep): FeedAlgorithmState {
  switch (step.k) {
    case "interaction": {
      let post: FeedPost;
      try {
        post = FeedPost.fromJson(step.post);
      } catch {
        return s;
      }
      return applyInteractionStep(s, post, step.strength, { deliberate: step.deliberate, reblend: step.reblend });
    }
    case "commitPage":
      return asState(commitPage(s, step.shown));
    case "seedShown":
      return asState(seedRecentlyShown(s, step.ids));
    case "clearShown":
      return s.copyWith({ recentlyShown: [] });
    default:
      return s;
  }
}

/** The appliers FD-01 owns ("set", "hide", "reset", "unhideAll", "passive"); FD-13 joins them with "like" and "meh"
 *  into src/feed/api.ts feedEditKinds. */
export const feedOwnEditKinds: Readonly<Record<Exclude<FeedEditKind, "like" | "meh">, StateEditApplier>> = {
  /** feedSettingsStep (feed_state_edits.dart:48-51): persistSettings(state, p). */
  set: (state, d) => {
    const p = (d as { p?: unknown }).p;
    if (typeof p !== "object" || p === null) return state;
    return asState(persistSettings(state, p as Record<string, unknown>)?.state ?? state);
  },
  /** feedHideStep (:61-71): idempotent. */
  hide: (state, d) => {
    const { key, hidden } = d as { key?: unknown; hidden?: unknown };
    if (typeof key !== "string" || typeof hidden !== "boolean") return state;
    const keys = hiddenItemsOf(state);
    const has = keys.includes(key);
    if (hidden === has) return state;
    return withHidden(state, hidden ? [...keys, key] : keys.filter((k) => k !== key));
  },
  /** feedResetEdit (:31-37): resetAll. */
  reset: (state) => asState(resetAll(state)),
  /** feedUnhideAllEdit (:15-17). */
  unhideAll: (state) => withHidden(state, []),
  /** FE7: the steps of one save-policy window, in order. */
  passive: (state, d) => {
    const steps = (d as { steps?: unknown }).steps;
    if (!Array.isArray(steps)) return state;
    let s = state;
    for (const step of steps as FeedPassiveStep[]) {
      if (typeof step === "object" && step !== null) s = applyFeedPassiveStep(s, step);
    }
    return s;
  },
};

/** feedSettingsTag (feed_pending_cap.dart:88-102): "set:" + the sorted leaf paths of `partial`. */
export function feedSettingsTag(partial: Readonly<Record<string, unknown>>): string {
  const leaves: string[] = [];
  const walk = (at: string, v: unknown): void => {
    if (typeof v === "object" && v !== null && !Array.isArray(v) && Object.keys(v).length > 0) {
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) walk(at.length === 0 ? k : at + "." + k, x);
    } else {
      leaves.push(at);
    }
  };
  walk("", partial);
  leaves.sort();
  return "set:" + leaves.join(",");
}

/** The StateEditEntry of a Feed edit with the tags of FE3: set / hide / reset / unhideAll are the Feed-own group
 *  (`o: true`; tags "set:<leaves>", "hide:<key>", "reset", "unhideAll"); like / meh carry `i` = the item key; passive
 *  has no tag. (src/feed/api.ts feedEdit is FD-13's; this is the same rule, used by the controller.) */
export function feedEditEntry(d: FeedEditData, ids: { readonly id: string; readonly at: number }): StateEditEntry {
  const base = { target: "state" as const, d: d as unknown as StateEditEntry["d"], id: ids.id, at: ids.at };
  switch (d.k) {
    case "set":
      return { ...base, t: feedSettingsTag(d.p), o: true };
    case "hide":
      return { ...base, t: "hide:" + d.key, o: true };
    case "reset":
      return { ...base, t: "reset", o: true };
    case "unhideAll":
      return { ...base, t: "unhideAll", o: true };
    case "like":
    case "meh": {
      const key = (d.post as { type?: unknown; id?: unknown });
      return { ...base, i: String(key.type) + "-" + String(key.id) };
    }
    default:
      return base;
  }
}

// =====================================================================================================================
// Page production (feed_pipeline.dart)
// =====================================================================================================================

/** Everything a ranked page needs from the session start (FeedRankInputs, feed_pipeline.dart:35-45). */
export interface FeedRankInputs {
  readonly profile: AffinityProfile;
  readonly precomputed: SessionPrecomputed;
  readonly dbState: DbState;
}
/** A produced page: its cards in order (FeedProducedPage) plus the sort the server used instead, if any. */
export interface FeedProducedPage {
  readonly items: ReadonlyArray<FeedItem>;
  readonly sortReplaced: AnswerMeta["sortReplaced"] | null;
}
export function producedShownIds(p: FeedProducedPage): ItemKey[] {
  return p.items.map((i) => i.post.key);
}

export interface FeedPipelineDeps {
  readonly stash: StashData;
  readonly backend: BackendClient;
  readonly index: LibraryIndex;
  readonly clock: FeedClock;
  readonly random: RandomSource;
  readonly log: Logger;
}

/** Most item keys the backend takes in `excluded` (BACKEND-CONTRACT 4.2). */
const MAX_EXCLUDED = 2000;
/** Cards kept in the card cache (feed_pipeline.dart:94). */
export const FEED_CARD_CACHE_CAP = 1000;

function lastExcluded(keys: Iterable<string>): string[] {
  const all = [...keys];
  return all.length > MAX_EXCLUDED ? all.slice(all.length - MAX_EXCLUDED) : all;
}
function typeOf(m: FeedFilterMode): "all" | "scenes" | "galleries" {
  return m === "scenes" ? "scenes" : m === "galleries" ? "galleries" : "all";
}

export class FeedPipeline {
  /** Unfiltered candidate buffer (spec 9.9). */
  readonly pool = new CandidatePool();
  /** Cards already read (least recently used dropped first). */
  private readonly cards = new Map<string, FeedItem>();
  private filteredKey = "";
  private filtered: FeedPost[] = [];
  private filteredPage = 0;
  private scenesDone = false;
  private galleriesDone = false;
  /** Keyset cursors of the backend's random order (ShuffleCursor): page 0 starts them over. */
  private indexCursor: string | null = null;
  private partialCursor: string | null = null;
  /** The plain Random sort's seed: drawn with page 0 of a generation, kept for its later pages. */
  private plainSeed: number | null = null;
  /** Bumped by reset() (fix 1, finding 5): a read that started before a reset never writes into the new list's pool,
   *  cursors or server page. */
  private epoch = 0;
  /** filteredCandidates calls run one after another (fix 1, finding 5): two overlapping reads of the same pool would
   *  each add the same rows and skip server pages. */
  private filteredChain: Promise<unknown> = Promise.resolve();

  constructor(private readonly deps: FeedPipelineDeps) {}

  private stale(op: string): Result<never> {
    return fail(toastyError("unknown", "Feed read of an earlier list dropped", { operation: op }));
  }

  private remember(item: FeedItem): void {
    const k = item.post.key;
    this.cards.delete(k);
    this.cards.set(k, item);
    while (this.cards.size > FEED_CARD_CACHE_CAP) this.cards.delete(this.cards.keys().next().value as string);
  }

  /** Controls changed (feed_pipeline.dart:121-130): the filtered pool is dropped, the index pool when its key changed. */
  reset(constraints: FeedConstraints): void {
    this.epoch++;
    if (this.pool.key.length > 0 && this.pool.key !== computePoolKey(constraints)) this.pool.invalidate();
    this.filteredKey = "";
    this.filtered = [];
    this.filteredPage = 0;
    this.scenesDone = false;
    this.galleriesDone = false;
  }

  /**
   * One ranked page (feed_pipeline.dart:155-229): candidates (pool, library copy or filtered server pool) minus the
   * shown history and `extraExclusions`, Never show applied, ranked to 40, then the cards in ranked order.
   * `indexShare` (D58.3) below 1 takes the server's own random order with that share of library-copy rows mixed in.
   */
  async produceRanked(a: {
    state: FeedAlgorithmState;
    inputs: FeedRankInputs;
    filters: FeedFilters;
    page: number;
    extraExclusions?: ReadonlySet<string>;
    scoreAdjustments?: ReadonlyMap<string, number>;
    avoidKeys?: ReadonlySet<string>;
    indexShare: number;
    favorites?: ForYouFavorites;
  }): Promise<Result<FeedProducedPage>> {
    const state = a.state;
    const settings = state.settings;
    const extra = a.extraExclusions ?? new Set<string>();
    const favorites = a.favorites ?? ForYouFavorites.none;
    const constraints = feedConstraintsOf(settings, a.filters);
    const exclusions: string[] = [...state.recentlyShown, ...extra];
    const whole = a.indexShare >= 1;
    const seed = a.inputs.precomputed.sessionSeed;
    let candidates: FeedPost[] | null = whole ? this.pool.getPoolCandidates(constraints, exclusions) : null;
    if (candidates === null) {
      let c: Result<FeedPost[]>;
      if (constraints.active || !whole) {
        // Unfiltered without the whole library copy: the server's own order stands in for the pool and is read
        // through, page after page (fix 1, finding 2); a filtered feed keeps the app's page rule.
        c = await this.filteredCandidates(state, a.filters, a.page, new Set(exclusions), seed, !constraints.active);
      } else {
        c = await this.indexCandidates(state, a.page, exclusions, seed, FeedConstants.candidatePoolSize, "whole");
      }
      if (!c.ok) return fail(c.error);
      candidates = c.value;
      if (!whole && !constraints.active && a.indexShare > 0) {
        candidates = mix(candidates, await this.partialCandidates(state, a.page, exclusions, a.indexShare, seed));
      }
    }
    if (extra.size > 0) candidates = candidates.filter((p) => !extra.has(p.key));
    // One candidate per key (fix 1, finding 5): a ranked page never holds the same card twice.
    candidates = uniqueByKey(candidates);
    // Never show (D76.3): a listed performer, studio or tag never ranks.
    candidates = NeverShowList.savedIn(state).filter(candidates);
    if (candidates.length === 0) return ok({ items: [], sortReplaced: null });
    const winners = rankFeedPage({
      candidates,
      profile: a.inputs.profile,
      weights: computeWeights(
        a.inputs.dbState,
        settings,
        forYouAutoOf(a.inputs.dbState, favorites.count, 0, state.likedItems.length + state.feedInteractions),
      ),
      favorites,
      precomputed: a.inputs.precomputed,
      settings,
      seed: this.deps.random.nextInt(2147483648),
      nowMs: this.deps.clock.nowMs(),
      feedInteractions: state.feedInteractions,
      mehItems: state.mehItems,
      scoreAdjustments: a.scoreAdjustments ?? new Map<string, number>(),
      avoidKeys: a.avoidKeys ?? new Set<string>(),
    });
    const shown = await this.displayFor(winners);
    if (!shown.ok) return fail(shown.error);
    return ok({ items: shown.value, sortReplaced: null });
  }

  /** Library-copy rows of a partial copy (`share` of a candidate page); a failed read adds nothing (:241-260). */
  private async partialCandidates(
    state: FeedAlgorithmState, page: number, exclusions: ReadonlyArray<string>, share: number, seed: number,
  ): Promise<FeedPost[]> {
    const n = Math.round(FeedConstants.candidatePoolSize * share);
    if (n <= 0) return [];
    const r = await this.indexCandidates(state, page, exclusions, seed, n, "partial");
    if (!r.ok) {
      this.deps.log.warn("feed: partial library-copy rows not read", r.error.kind);
      return [];
    }
    return r.value;
  }

  /** Library-copy candidates (:271-292): a gallery is kept only with at least galleryMinImages images. */
  private async indexCandidates(
    state: FeedAlgorithmState, page: number, exclusions: ReadonlyArray<string>, seed: number, perPage: number,
    cursor: "whole" | "partial",
  ): Promise<Result<FeedPost[]>> {
    if (page === 0) {
      if (cursor === "whole") this.indexCursor = null; else this.partialCursor = null;
    }
    const epoch = this.epoch;
    const r = await this.deps.backend.candidates({
      sort: `random_${seed}`,
      type: typeOf(state.settings.filterMode),
      perPage,
      page,
      cursor: cursor === "whole" ? this.indexCursor : this.partialCursor,
      excluded: lastExcluded(exclusions),
    });
    if (epoch !== this.epoch) return this.stale("feed.indexCandidates");
    if (!r.ok) return fail(r.error);
    if (cursor === "whole") this.indexCursor = r.value.cursor; else this.partialCursor = r.value.cursor;
    const min = state.settings.galleryMinImages;
    const out: FeedPost[] = [];
    for (const row of r.value.items as ReadonlyArray<IndexCandidate>) {
      if (row.type === "scene" || (row.imageCount ?? 0) >= min) out.push(row.toScoringPost());
    }
    return ok(out);
  }

  /**
   * Filtered pool (:299-374): server pages of 384 per kind in the session's random order until the pool holds 384,
   * the top-ups pass maxPoolTopups, or both kinds are done; shown and pooled items skipped, small galleries dropped.
   * The find queries carry no count: a short (or empty) page ends the kind.
   *
   * `keep` (fix 1, finding 2: the unfiltered Feed without the whole library copy, where the server's order stands in
   * for the candidate pool): the pool is NOT started over at each Feed page. It lives for the whole list (until
   * reset()), loses the rows that were shown or excluded, and the next server page is asked only when fewer rows than
   * one Feed page (candidatePageSize) are left: no row of a server page is skipped, and the list ends only after a short
   * server page per kind. Without `keep` (a filtered feed) the app's rule stays: server page = Feed page + 1.
   * Calls run one at a time; a call that began before a reset() returns a failure and writes nothing.
   */
  private filteredCandidates(
    state: FeedAlgorithmState, filters: FeedFilters, page: number, exclusions: ReadonlySet<string>, seed: number,
    keep = false,
  ): Promise<Result<FeedPost[]>> {
    const epoch = this.epoch;
    const run = this.filteredChain.then(() => (epoch !== this.epoch
      ? this.stale("feed.filteredCandidates")
      : this.filteredCandidatesNow(state, filters, page, exclusions, seed, keep, epoch)));
    this.filteredChain = run.catch(() => undefined);
    return run;
  }

  private async filteredCandidatesNow(
    state: FeedAlgorithmState, filters: FeedFilters, page: number, exclusions: ReadonlySet<string>, seed: number,
    keep: boolean, epoch: number,
  ): Promise<Result<FeedPost[]>> {
    const s = state.settings;
    const key = computePoolKey(feedConstraintsOf(s, filters)) + "|" + (keep ? "kept|" + seed : String(page));
    if (this.filteredKey !== key) {
      this.filteredKey = key;
      this.filtered = [];
      this.filteredPage = keep ? 0 : page;
      this.scenesDone = s.filterMode === "galleries";
      this.galleriesDone = s.filterMode === "scenes";
    } else {
      this.filtered = this.filtered.filter((p) => !exclusions.has(p.key));
    }
    const size = FeedConstants.candidatePoolSize;
    const want = keep ? FeedConstants.candidatePageSize : size;
    const sort = `random_${seed}`;
    const gql = this.deps.stash.gql;
    let topups = 0;
    while (this.filtered.length < want && topups <= FeedConstants.maxPoolTopups && !(this.scenesDone && this.galleriesDone)) {
      const have = new Set<string>(this.filtered.map((p) => p.key));
      const gqlPage = this.filteredPage + 1;
      if (!this.scenesDone) {
        const r = await gql.request("FindScenesCards", {
          filter: { page: gqlPage, per_page: size, sort, direction: "DESC", q: feedSceneQuery(filters) },
          scene_filter: feedSceneInput(filters),
        });
        if (epoch !== this.epoch) return this.stale("feed.filteredCandidates");
        if (!r.ok) return fail(r.error);
        const items = r.value.findScenes.scenes;
        for (const c of items) {
          const item = feedItemOfScene(c);
          this.remember(item);
          if (exclusions.has(item.post.key) || have.has(item.post.key)) continue;
          have.add(item.post.key);
          this.filtered.push(item.post);
        }
        if (items.length < size) this.scenesDone = true;
      }
      if (!this.galleriesDone) {
        const r = await gql.request("FindGalleriesCards", {
          filter: { page: gqlPage, per_page: size, sort, direction: "DESC", q: feedGalleryQuery(filters) },
          gallery_filter: feedGalleryInput(filters),
        });
        if (epoch !== this.epoch) return this.stale("feed.filteredCandidates");
        if (!r.ok) return fail(r.error);
        const items = r.value.findGalleries.galleries;
        for (const c of items) {
          if (c.image_count < s.galleryMinImages) continue;
          const item = feedItemOfGallery(c);
          this.remember(item);
          if (exclusions.has(item.post.key) || have.has(item.post.key)) continue;
          have.add(item.post.key);
          this.filtered.push(item.post);
        }
        if (items.length < size) this.galleriesDone = true;
      }
      this.filteredPage++;
      topups++;
    }
    return ok([...this.filtered]);
  }

  /** Background pool fill (:378-392): 600 library-copy rows in the session's random order, excluding the history
   *  and the pool. A failed read fills nothing (logged). */
  async fillPool(state: FeedAlgorithmState, filters: FeedFilters, seed: number): Promise<void> {
    const req = this.pool.beginFill({
      constraints: feedConstraintsOf(state.settings, filters),
      recentlyShown: state.recentlyShown,
      sessionSeed: seed,
    });
    if (req === null) return;
    const epoch = this.epoch;
    const r = await this.deps.backend.candidates({
      sort: req.sort as `random_${number}`,
      perPage: req.perPage,
      type: req.type,
      excluded: lastExcluded(req.excludedIds),
    });
    // A fill that began before a reset does not fill the new list's pool (fix 1, finding 5).
    if (epoch !== this.epoch) return;
    if (!r.ok) {
      this.deps.log.warn("feed: candidate pool fill failed", r.error.kind);
      return;
    }
    this.pool.completeFill(r.value.items, { galleryMinImages: state.settings.galleryMinImages });
  }

  /**
   * One page of a plain sort (:400-456): 40 per kind from the server with the filters and search, both kinds in
   * parallel; a failed kind contributes nothing; the page fails only when every kind asked failed; then shuffled.
   * `random` draws a new seed with page 0 (a generation starts there) and keeps it for the later pages. No gallery minimum.
   */
  async sortedPage(a: {
    sort: FeedSort; mode: FeedFilterMode; filters: FeedFilters; page: number; hidden: ReadonlySet<string>;
  }): Promise<Result<FeedProducedPage>> {
    if (a.sort === "random" && (a.page === 0 || this.plainSeed === null)) this.plainSeed = this.deps.random.nextInt(FeedConstants.sessionSeedRange);
    const key = a.sort === "random" ? `random_${this.plainSeed}` : a.sort;
    const direction = a.sort === "title" ? "ASC" : "DESC";
    const per = FeedConstants.queryPageSize;
    const gql = this.deps.stash.gql;
    const scenes = a.mode === "galleries" ? null : gql.requestWithMeta("FindScenesCards", {
      filter: { page: a.page + 1, per_page: per, sort: key, direction, q: feedSceneQuery(a.filters) },
      scene_filter: feedSceneInput(a.filters),
    });
    const galleries = a.mode === "scenes" ? null : gql.requestWithMeta("FindGalleriesCards", {
      filter: { page: a.page + 1, per_page: per, sort: key, direction, q: feedGalleryQuery(a.filters) },
      gallery_filter: feedGalleryInput(a.filters),
    });
    const sr = scenes === null ? null : await scenes;
    const gr = galleries === null ? null : await galleries;
    const anyOk = (sr !== null && sr.ok) || (gr !== null && gr.ok);
    if (!anyOk) {
      const e: ToastyError = (sr !== null && !sr.ok ? sr.error : null)
        ?? (gr !== null && !gr.ok ? gr.error : null)
        ?? toastyError("unknown", "Nothing to read", { operation: "feed.sortedPage" });
      return fail(e);
    }
    const items: FeedItem[] = [];
    if (sr !== null && sr.ok) for (const c of sr.value.data.findScenes.scenes) items.push(feedItemOfScene(c));
    if (gr !== null && gr.ok) for (const c of gr.value.data.findGalleries.galleries) items.push(feedItemOfGallery(c));
    const kept = items.filter((i) => !a.hidden.has(i.post.key) && feedShowsItem(i));
    shuffleInPlace(kept, this.deps.random);
    const replaced = (sr !== null && sr.ok ? sr.value.meta.sortReplaced : undefined)
      ?? (gr !== null && gr.ok ? gr.value.meta.sortReplaced : undefined) ?? null;
    return ok({ items: kept, sortReplaced: replaced });
  }

  /** Cards for `posts` in the same order (:463-492): cached cards reused, the rest read in one request per kind;
   *  posts the server no longer has are dropped and reported (LibraryIndex.reportMissing). */
  async displayFor(posts: ReadonlyArray<FeedPost>): Promise<Result<FeedItem[]>> {
    const sceneIds: string[] = [];
    const galleryIds: string[] = [];
    for (const p of posts) {
      if (this.cards.has(p.key)) continue;
      (p.type === "scene" ? sceneIds : galleryIds).push(p.id);
    }
    if (sceneIds.length > 0 || galleryIds.length > 0) {
      const r = await this.readCards(sceneIds, galleryIds);
      if (!r.ok) return fail(r.error);
      for (const i of r.value) this.remember(i);
    }
    const out: FeedItem[] = [];
    for (const p of posts) {
      const item = this.cards.get(p.key);
      if (item !== undefined && feedShowsItem(item)) out.push(item);
    }
    return ok(out);
  }

  /** Both kinds read together; a scene failure answers first. Missing ids go to the prune (FS-038, FS-172). */
  private async readCards(sceneIds: ReadonlyArray<string>, galleryIds: ReadonlyArray<string>): Promise<Result<FeedItem[]>> {
    const sRead = sceneIds.length === 0 ? null : this.deps.stash.scenesByIds(sceneIds);
    const gRead = galleryIds.length === 0 ? null : this.deps.stash.galleriesByIds(galleryIds);
    const out: FeedItem[] = [];
    const missing: { scenes: string[]; galleries: string[] } = { scenes: [], galleries: [] };
    if (sRead !== null) {
      const r = await sRead;
      if (!r.ok) return fail(r.error);
      for (const s of r.value.items) out.push(feedItemOfScene(s));
      missing.scenes = r.value.missing;
    }
    if (gRead !== null) {
      const r = await gRead;
      if (!r.ok) return fail(r.error);
      for (const g of r.value.items) out.push(feedItemOfGallery(g));
      missing.galleries = r.value.missing;
    }
    if (missing.scenes.length > 0 || missing.galleries.length > 0) this.deps.index.reportMissing(missing);
    return ok(out);
  }

  /** Fresh cards for painted (light) pages (:497-545): cache bypassed; items not returned dropped, empty pages
   *  removed (reconcilePages). */
  async hydrate(pages: ReadonlyArray<ReadonlyArray<FeedItem>>): Promise<Result<FeedItem[][]>> {
    const sceneIds: string[] = [];
    const galleryIds: string[] = [];
    for (const pg of pages) for (const i of pg) (i.post.type === "scene" ? sceneIds : galleryIds).push(i.post.id);
    const r = await this.readCards(sceneIds, galleryIds);
    if (!r.ok) return fail(r.error);
    const fresh = new Map<string, FeedPost>();
    const byKey = new Map<string, FeedItem>();
    for (const i of r.value) {
      fresh.set(i.post.key, i.post);
      byKey.set(i.post.key, i);
      this.remember(i);
    }
    const kept = reconcilePages(pages.map((pg) => pg.map((i) => i.post)), fresh);
    return ok(kept.map((pg) => pg.map((p) => byKey.get(p.key) as FeedItem).filter((i) => feedShowsItem(i))));
  }
}

function uniqueByKey(posts: FeedPost[]): FeedPost[] {
  const seen = new Set<string>();
  const out: FeedPost[] = [];
  for (const p of posts) {
    if (seen.has(p.key)) continue;
    seen.add(p.key);
    out.push(p);
  }
  return out.length === posts.length ? posts : out;
}

function mix(a: FeedPost[], b: FeedPost[]): FeedPost[] {
  const have = new Set<string>(a.map((p) => p.key));
  const out = [...a];
  for (const p of b) {
    if (!have.has(p.key)) {
      have.add(p.key);
      out.push(p);
    }
  }
  return out;
}

export { PASSIVE_EDIT_KIND };
