/**
 * The shared "For you" engine layer: a straight port of foryou_engine.dart
 * (StashTV-Flutter/lib/features/foryou/engine/foryou_engine.dart, read-only reference; D36.3).
 *
 * Imports of the Dart file: ../feed/engine/feed_engine.dart is the engine files of this folder (models.ts, settings.ts,
 * knobs.ts, weights.ts, math.ts); entity_repositories.dart (SceneCard, EntityRef, PerformerRef) is the data contract's
 * SceneCardFields (src/core/contract.ts), see forYouPlayOfScene.
 *
 * No clock and no generator: nowMs and the seed are parameters, as in Dart. Dart Sets are JavaScript Sets and Dart
 * Maps are JavaScript Maps (insertion order, as the sums and the session registry depend on it).
 *
 * Not in this file: forYouPlainPick, forYouIndexLanded and forYouPlainPage (they live in the app's state file
 * foryou_plain_pick.dart, not in foryou_engine.dart).
 */
import type { SceneCardFields } from "../core/contract";
import type { FeedRankRequest } from "./api";
import { ForYouSlider, feedKnobsCodec, forYouSliderFactor } from "./knobs";
import { dartIntTryParse, daysSince } from "./math";
// Re-exported only because tests/unit/engine/foryouE06Rules.test.ts imports it from this file.
export { dartIntTryParse };
import { DbState, FeedPost, ForYouFavorites, ProfileRow, feedItemKey } from "./models";
import type { AffinityProfile, SessionPrecomputed } from "./models";
import { FeedFilterMode, FeedSettings } from "./settings";
import { computeWeights, forYouAutoOf } from "./weights";

/**
 * The screens ranked by the shared engine. `player` is the video player's "Up next" list (D45.5), `pager` is the
 * Feed's full-screen next-video pager (D194).
 */
export type ForYouConsumer = "home" | "homeRow" | "reels" | "feed" | "player" | "pager";

/** ForYouConsumer.inPlayer: a list inside the player (Up next, the Feed pager), not a screen of its own. */
export function consumerInPlayer(c: ForYouConsumer): boolean {
  return c === "player" || c === "pager";
}

/** Tuning of the shared layer (ForYouTuning). */
export const ForYouTuning = {
  /** Home's default scene / gallery mix (O-F31). */
  homeSceneMix: 50,
  homeGalleryMix: 50,
  /** A liked item (Home, Reels). */
  likedBoost: 0.12,
  /** A scene started and not finished (Home only). */
  resumeBoost: 0.1,
  /** Scaled by min(oCount, 5) / 5 (Home, Reels) and by the Popular slider's stop. */
  oCountBoost: 0.08,
  /** Lowered score of another screen's top pick. */
  dedupPenalty: 0.35,
  /** Items at the head of a screen's first page that count as its top picks. */
  topPicks: 8,
  /** Keys remembered per screen (oldest dropped first). */
  sessionCap: 200,
  /** Up next in the player: performers count up to two, tags up to five. */
  relatedPerformerBoost: 0.15,
  relatedStudioBoost: 0.08,
  relatedTagBoost: 0.1,
  /** Played scenes read from the server per session start. */
  historySize: 100,
  /** Played scenes counted as interactions for Home and Reels. */
  historyInteractionCap: 100,
  /** A resume point this close to the end counts as finished. */
  finishedFraction: 0.9,
  /** A resume point older than this is not "in progress" any more. */
  resumeMaxAgeDays: 30,
} as const;

const THREE = (n: number): string => String(n).padStart(3, "0");
const TWO = (n: number): string => String(n).padStart(2, "0");

/**
 * Dart `DateTime.parse(text).toUtc().toIso8601String()`, or null when Dart would throw a FormatException. Same pattern
 * as Dart's parser (offset or Z gives a UTC instant; up to six fraction digits are kept, the rest cut; a text without
 * zone is local time, as in Dart). Microseconds are kept: the output has three fraction digits, or six when the
 * microsecond part is not 0.
 */
const DART_DATE_PARSE =
  /^([+-]?\d{4,6})-?(\d\d)-?(\d\d)(?:[ T](\d\d)(?::?(\d\d)(?::?(\d\d)(?:[.,](\d+))?)?)?( ?[zZ]| ?([-+])(\d\d)(?::?(\d\d))?)?)?$/;
export function dartUtcIsoOfText(text: string): string | null {
  const m = DART_DATE_PARSE.exec(text);
  if (m === null) return null;
  const years = parseInt(m[1], 10);
  const month = parseInt(m[2], 10);
  const day = parseInt(m[3], 10);
  const hour = m[4] === undefined ? 0 : parseInt(m[4], 10);
  let minute = m[5] === undefined ? 0 : parseInt(m[5], 10);
  const second = m[6] === undefined ? 0 : parseInt(m[6], 10);
  let frac = 0;
  const f = m[7];
  for (let i = 0; i < 6; i++) {
    frac *= 10;
    if (f !== undefined && i < f.length) frac += f.charCodeAt(i) - 48;
  }
  const milli = Math.floor(frac / 1000);
  const micro = frac % 1000;
  let isUtc = false;
  if (m[8] !== undefined) {
    isUtc = true;
    if (m[9] !== undefined) {
      const sign = m[9] === "-" ? -1 : 1;
      const hourDifference = parseInt(m[10], 10);
      const minuteDifference = (m[11] === undefined ? 0 : parseInt(m[11], 10)) + 60 * hourDifference;
      minute -= sign * minuteDifference;
    }
  }
  const d = new Date(0);
  if (isUtc) {
    d.setUTCFullYear(years, month - 1, day);
    d.setUTCHours(hour, minute, second, milli);
  } else {
    d.setFullYear(years, month - 1, day);
    d.setHours(hour, minute, second, milli);
  }
  const ms = d.getTime();
  if (Number.isNaN(ms)) return null;
  // Dart does not check month or day ranges (2026-02-30 is March 2, month 13 is January of the next year, as Date).
  // A microsecond part past the last representable millisecond is out of range in Dart.
  if (ms === 8.64e15 && micro !== 0) return null;
  const u = new Date(ms);
  const y = u.getUTCFullYear();
  // Dart: a year in -9999..9999 is the plain number, four digits at least (-2026, 0099); other years: sign and six digits.
  const ys =
    y >= -9999 && y <= 9999
      ? (y < 0 ? "-" : "") + String(Math.abs(y)).padStart(4, "0")
      : (y < 0 ? "-" : "+") + String(Math.abs(y)).padStart(6, "0");
  return (
    `${ys}-${TWO(u.getUTCMonth() + 1)}-${TWO(u.getUTCDate())}T${TWO(u.getUTCHours())}:${TWO(u.getUTCMinutes())}:` +
    `${TWO(u.getUTCSeconds())}.${THREE(u.getUTCMilliseconds())}${micro !== 0 ? THREE(micro) : ""}Z`
  );
}

export interface ForYouPlayInit {
  key: string;
  playCount?: number;
  lastPlayedAt?: string | null;
  resumeSeconds?: number | null;
  durationSeconds?: number | null;
  oCount?: number;
  tagIds?: ReadonlyArray<number>;
  performerIds?: ReadonlyArray<number>;
  studioId?: number | null;
}

/** One played scene of the server's play history. */
export class ForYouPlay {
  readonly key: string;
  readonly playCount: number;
  readonly lastPlayedAt: string | null;
  readonly resumeSeconds: number | null;
  readonly durationSeconds: number | null;
  readonly oCount: number;
  readonly tagIds: ReadonlyArray<number>;
  readonly performerIds: ReadonlyArray<number>;
  readonly studioId: number | null;

  constructor(init: ForYouPlayInit) {
    this.key = init.key;
    this.playCount = init.playCount ?? 0;
    this.lastPlayedAt = init.lastPlayedAt ?? null;
    this.resumeSeconds = init.resumeSeconds ?? null;
    this.durationSeconds = init.durationSeconds ?? null;
    this.oCount = init.oCount ?? 0;
    this.tagIds = init.tagIds ?? [];
    this.performerIds = init.performerIds ?? [];
    this.studioId = init.studioId ?? null;
  }

  /**
   * From a scene card of the history read (Dart SceneCard: durationSeconds is the primary (first) file's duration,
   * playCount and oCounter default to 0).
   */
  static ofScene(s: SceneCardFields): ForYouPlay {
    return forYouPlayOfScene(s);
  }

  /** Started, not finished, and played within ForYouTuning.resumeMaxAgeDays. */
  inProgress(nowMs: number): boolean {
    const at = this.resumeSeconds;
    if (at == null || at <= 0) return false;
    const d = this.durationSeconds;
    if (d != null && d > 0 && at >= d * ForYouTuning.finishedFraction) {
      return false;
    }
    const last = this.lastPlayedAt;
    if (last == null) return true;
    const days = daysSince(last, nowMs);
    return days == null || days <= ForYouTuning.resumeMaxAgeDays;
  }

  /** The history row as a base-profile row (index not built yet). */
  get profileRow(): ProfileRow {
    return new ProfileRow({
      tagIds: [...this.tagIds],
      performerIds: [...this.performerIds],
      studioId: this.studioId,
      lastPlayedAt: this.lastPlayedAt,
    });
  }
}

/** ForYouPlay.ofScene. A tag, performer or studio id that int.tryParse rejects is dropped. */
export function forYouPlayOfScene(s: SceneCardFields): ForYouPlay {
  const tagIds: number[] = [];
  for (const t of s.tags) {
    const n = dartIntTryParse(t.id);
    if (n !== null) tagIds.push(n);
  }
  const performerIds: number[] = [];
  for (const p of s.performers) {
    const n = dartIntTryParse(p.id);
    if (n !== null) performerIds.push(n);
  }
  return new ForYouPlay({
    key: feedItemKey("scene", s.id),
    playCount: s.play_count ?? 0,
    lastPlayedAt: s.last_played_at == null ? null : dartUtcIsoOfText(s.last_played_at),
    resumeSeconds: s.resume_time,
    durationSeconds: s.files.length === 0 ? null : s.files[0].duration,
    oCount: s.o_counter ?? 0,
    tagIds,
    performerIds,
    studioId: s.studio == null ? null : dartIntTryParse(s.studio.id),
  });
}

/**
 * What the player's "Up next" list is about (D45.5): the playing scene's performers, studio and tags. A candidate
 * sharing them ranks a little higher.
 */
export class ForYouRelated {
  readonly performers: ReadonlySet<string>;
  readonly studio: string | null;
  readonly tags: ReadonlySet<string>;

  constructor(init: { performers?: ReadonlySet<string>; studio?: string | null; tags?: ReadonlySet<string> } = {}) {
    this.performers = init.performers ?? new Set<string>();
    this.studio = init.studio ?? null;
    this.tags = init.tags ?? new Set<string>();
  }

  /** The scene s as context. */
  static ofScene(s: SceneCardFields): ForYouRelated {
    return forYouRelatedOfScene(s);
  }

  /** Score nudge for p (0 when it shares nothing). */
  boostOf(p: FeedPost): number {
    let perf = 0;
    for (const r of p.performers) {
      if (this.performers.has(r.id)) perf++;
    }
    let tag = 0;
    for (const r of p.tags) {
      if (this.tags.has(r.id)) tag++;
    }
    let v = 0;
    if (perf > 0) {
      v += (ForYouTuning.relatedPerformerBoost * Math.min(perf, 2)) / 2;
    }
    if (this.studio != null && p.studio?.id === this.studio) {
      v += ForYouTuning.relatedStudioBoost;
    }
    if (tag > 0) v += (ForYouTuning.relatedTagBoost * Math.min(tag, 5)) / 5;
    return v;
  }
}

export function forYouRelatedOfScene(s: SceneCardFields): ForYouRelated {
  return new ForYouRelated({
    performers: new Set<string>(s.performers.map((p) => p.id)),
    studio: s.studio?.id ?? null,
    tags: new Set<string>(s.tags.map((t) => t.id)),
  });
}

/**
 * Score adjustments for consumer over candidates. The Feed gets only the session de-duplication (others). O(C).
 * popularFactor defaults to 1 as in Dart.
 */
export function forYouAdjustments(args: {
  consumer: ForYouConsumer;
  candidates: Iterable<FeedPost>;
  likes: ReadonlySet<string>;
  history: ReadonlyMap<string, ForYouPlay>;
  others: ReadonlySet<string>;
  nowMs: number;
  related?: ForYouRelated | null;
  popularFactor?: number;
}): Map<string, number> {
  const { consumer, candidates, likes, history, others, nowMs } = args;
  const related = args.related ?? null;
  const popularFactor = args.popularFactor ?? 1;
  const out = new Map<string, number>();
  for (const p of candidates) {
    const key = p.key;
    let v = related === null ? 0 : related.boostOf(p);
    if (consumer !== "feed") {
      if (likes.has(key)) v += ForYouTuning.likedBoost;
      const h = history.get(key);
      if (h !== undefined) {
        if (h.oCount > 0) {
          v += (ForYouTuning.oCountBoost * popularFactor * Math.min(h.oCount, 5)) / 5;
        }
        if ((consumer === "home" || consumer === "homeRow") && h.inProgress(nowMs)) {
          v += ForYouTuning.resumeBoost;
        }
      }
    }
    if (others.has(key)) v -= ForYouTuning.dedupPenalty;
    if (v !== 0) out.set(key, v);
  }
  return out;
}

/** Interactions the random rate is computed from: the Feed's own count, plus (Home, Reels) the played scenes. */
export function forYouInteractions(consumer: ForYouConsumer, feedInteractions: number, historyCount: number): number {
  return consumer === "feed"
    ? feedInteractions
    : feedInteractions + Math.min(historyCount, ForYouTuning.historyInteractionCap);
}

/** The settings a screen ranks with (O-F31, D77 S1). */
export function forYouSettings(consumer: ForYouConsumer, feed: FeedSettings): FeedSettings {
  switch (consumer) {
    case "feed":
      return feed;
    case "homeRow":
      // A Home row sorted by For you (owner 2026-12-01): the list is one kind, so the service has already set the kind-forced mode and
      // mix on `feed` (homeRowSettings in src/foryou/settings.ts); the rest are Home's saved settings.
      return feed;
    case "home":
      return feed.copyWith({
        filterMode: homeMode(feed.homeForYou),
        sceneMix: feed.homeForYou.mix,
        galleryMix: 100 - feed.homeForYou.mix,
      });
    case "reels":
    case "player":
    case "pager": {
      const d = FeedSettings.defaults(feedKnobsCodec);
      return feed.copyWith({
        filterMode: FeedFilterMode.scenes,
        sceneMix: d.sceneMix,
        galleryMix: d.galleryMix,
      });
    }
  }
}

function homeMode(c: { videos: boolean; galleries: boolean }): FeedFilterMode {
  return c.videos && c.galleries ? FeedFilterMode.all : c.videos ? FeedFilterMode.scenes : FeedFilterMode.galleries;
}

/** Keys of the saved settings that every "For you" screen shares (O-F22, O-F31, D77 S1). */
export const forYouGlobalSettingKeys: ReadonlySet<string> = new Set<string>([
  "discoverVsFamiliar",
  "advancedWeights",
  "forYou",
]);

/** Library coverage estimated from posts (index not built yet). */
export function forYouCoverage(posts: Iterable<FeedPost>, stamp: string): DbState {
  let n = 0;
  let tags = 0;
  let performers = 0;
  let studios = 0;
  let rated = 0;
  let played = 0;
  for (const p of posts) {
    n++;
    if (p.tags.length > 0) tags++;
    if (p.performers.length > 0) performers++;
    if (p.studio != null) studios++;
    if (p.rating100 != null) rated++;
    if ((p.playCount ?? 0) > 0) played++;
  }
  const share = (k: number): number => (n === 0 ? 0 : k / n);
  return new DbState({
    tagCoverage: share(tags),
    performerCoverage: share(performers),
    studioCoverage: share(studios),
    ratingCoverage: share(rated),
    playDataCoverage: share(played),
    lastDetected: stamp,
  });
}

/** One ranking call of the shared engine, as the Feed engine's isolate request. others are the other screens' picks. */
export function forYouRankRequest(args: {
  consumer: ForYouConsumer;
  candidates: ReadonlyArray<FeedPost>;
  profile: AffinityProfile;
  dbState: DbState;
  precomputed: SessionPrecomputed;
  feedSettings: FeedSettings;
  feedInteractions: number;
  mehItems: ReadonlyArray<string>;
  seed: number;
  nowMs: number;
  pageSize: number;
  likes?: ReadonlySet<string>;
  history?: ReadonlyMap<string, ForYouPlay>;
  others?: ReadonlySet<string>;
  related?: ForYouRelated | null;
  favorites?: ForYouFavorites;
}): FeedRankRequest {
  const likes = args.likes ?? new Set<string>();
  const history = args.history ?? new Map<string, ForYouPlay>();
  const others = args.others ?? new Set<string>();
  const favorites = args.favorites ?? ForYouFavorites.none;
  const settings = forYouSettings(args.consumer, args.feedSettings);
  const auto = forYouAutoOf(args.dbState, favorites.count, forYouOCountShare(history.values()), likes.size + history.size);
  return {
    candidates: args.candidates,
    profile: args.profile,
    favorites,
    weights: computeWeights(args.dbState, settings, auto),
    precomputed: args.precomputed,
    settings,
    seed: args.seed,
    nowMs: args.nowMs,
    pageSize: args.pageSize,
    feedInteractions: forYouInteractions(args.consumer, args.feedInteractions, history.size),
    mehItems: args.mehItems,
    scoreAdjustments: forYouAdjustments({
      consumer: args.consumer,
      candidates: args.candidates,
      likes,
      history,
      others,
      nowMs: args.nowMs,
      related: args.related ?? null,
      popularFactor: forYouSliderFactor(settings.forYou, ForYouSlider.popular, auto),
    }),
    avoidKeys: others,
  };
}

/** Share of history (played scenes) with an O-count: Popular's Auto. */
export function forYouOCountShare(history: Iterable<ForYouPlay>): number {
  let n = 0;
  let o = 0;
  for (const h of history) {
    n++;
    if (h.oCount > 0) o++;
  }
  return n === 0 ? 0 : o / n;
}

/** The app session's top picks per screen (session de-duplication). Memory only. */
export class ForYouSession {
  private readonly _picks = new Map<ForYouConsumer, Set<string>>();

  constructor() {}

  /** consumer shows keys at the top of a first page: the first ForYouTuning.topPicks of them become its top picks. */
  record(consumer: ForYouConsumer, keys: Iterable<string>): void {
    let set = this._picks.get(consumer);
    if (set === undefined) {
      set = new Set<string>();
      this._picks.set(consumer, set);
    }
    let taken = 0;
    if (ForYouTuning.topPicks > 0) {
      for (const k of keys) {
        set.delete(k);
        set.add(k);
        taken++;
        if (taken >= ForYouTuning.topPicks) break;
      }
    }
    while (set.size > ForYouTuning.sessionCap) {
      // Dart set.remove(set.first): the oldest key.
      set.delete(set.values().next().value as string);
    }
  }

  /** Top picks of consumer (oldest first). A copy: later records do not change it. */
  picksOf(consumer: ForYouConsumer): ReadonlySet<string> {
    return new Set<string>(this._picks.get(consumer) ?? []);
  }

  /** Top picks of every screen other than consumer. */
  othersOf(consumer: ForYouConsumer): ReadonlySet<string> {
    const out = new Set<string>();
    for (const [c, set] of this._picks) {
      if (c !== consumer) for (const k of set) out.add(k);
    }
    return out;
  }

  /** Forget everything (server switch). */
  clear(): void {
    this._picks.clear();
  }
}
