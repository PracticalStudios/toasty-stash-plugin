/**
 * Persisted Feed state: JSON shape, version migration, and the pure state updates (spec 9.8, 11.2, 12;
 * AO:src/core/types.ts:2-58, AO:src/core/sync.ts:45-83). A straight port of feed_state.dart
 * (StashTV-Flutter/lib/features/feed/engine/feed_state.dart, read-only reference).
 *
 * Imports of the Dart file: feed_constants.dart is constants.ts, feed_feedback.dart is feedback.ts, feed_math.dart is
 * math.ts, feed_models.dart is models.ts, feed_settings.dart is settings.ts. Dart's const FeedSettings.defaults and
 * FeedSettings.fromJson / merge need the knobs codec in this port: feedKnobsCodec from knobs.ts is passed.
 *
 * Conventions of this port:
 * - Dart maps are JavaScript Maps (insertion order). decodeState parses with dartJsonDecode (objects become Maps in
 *   text order); migrateState accepts a plain object or a Map at every level (isJsonObject / jget / jsonEntries).
 * - extras is a Map in insertion order; its values are kept exactly as given (Maps from dartJsonDecode stay Maps).
 * - toJson returns a JsonOrderedMap (a Map that JSON.stringify prints as an object): a top-level key of extras that is
 *   integer-like ("10") must keep its Dart position, which a plain object cannot do. jsJsonEncode writes it in order.
 * - Dart copyWith's `_unset` sentinel: for the nullable fields, a key absent (or undefined) keeps the value, null sets
 *   null; for the others, absent / undefined / null keep the value (Dart `??`).
 */
import type {
  CachedProfile as CachedProfileShape,
  ColdCacheRecord as ColdCacheRecordShape,
  FeedAlgorithmState as FeedAlgorithmStateShape,
  FeedAlgorithmStatePatch,
  SettingsUpdate as SettingsUpdateShape,
} from "./api";
import { FeedConstants } from "./constants";
import { drainPausedSignals } from "./feedback";
import { ForYouKnobs as ForYouKnobsFull, feedKnobsCodec } from "./knobs";
import { FormatException, dartJsonDecode, isoFromMs, jsJsonEncode, jsSliceFromEnd, jsonInt } from "./math";
import {
  AffinityProfile,
  DbState,
  FeedPost,
  JsonOrderedMap,
  LikeEvidence,
  SessionPrecomputed,
  dartString,
  isJsonObject,
  jget,
  jsonEntries,
} from "./models";
import { FeedSettings } from "./settings";

/** Saved first-paint pages for the ranked ("smart") sort (spec 11.2). */
export class ColdCacheRecord implements ColdCacheRecordShape {
  readonly signature: string;
  /** `dbState.lastDetected` when the pages were made. */
  readonly indexVersion: string;
  /** Deliberate interaction count when the pages were made. */
  readonly profileVersion: number;
  /** ISO time the pages were made. */
  readonly createdAt: string;
  /** Up to two pages of light posts. */
  readonly pages: ReadonlyArray<ReadonlyArray<FeedPost>>;
  readonly recentlyShownSnapshot: ReadonlyArray<string>;

  constructor(init: {
    signature: string;
    indexVersion: string;
    profileVersion: number;
    createdAt: string;
    pages: ReadonlyArray<ReadonlyArray<FeedPost>>;
    recentlyShownSnapshot?: ReadonlyArray<string>;
  }) {
    this.signature = init.signature;
    this.indexVersion = init.indexVersion;
    this.profileVersion = init.profileVersion;
    this.createdAt = init.createdAt;
    this.pages = init.pages;
    this.recentlyShownSnapshot = init.recentlyShownSnapshot ?? [];
  }

  toJson(): JsonOrderedMap<unknown> {
    return new JsonOrderedMap<unknown>([
      ["signature", this.signature],
      ["indexVersion", this.indexVersion],
      ["profileVersion", this.profileVersion],
      ["createdAt", this.createdAt],
      ["pages", this.pages.map((pg) => pg.map((p) => p.toJson()))],
      ["recentlyShownSnapshot", this.recentlyShownSnapshot],
    ]);
  }

  /** Null when the value is not a usable record. */
  static fromJson(v: unknown): ColdCacheRecord | null {
    if (!isJsonObject(v)) return null;
    try {
      const pages = jget(v, "pages");
      const signature = jget(v, "signature");
      const indexVersion = jget(v, "indexVersion");
      const createdAt = jget(v, "createdAt");
      const outPages: FeedPost[][] = [];
      if (Array.isArray(pages)) {
        for (const pg of pages) {
          if (Array.isArray(pg)) outPages.push(pg.map((p: unknown) => FeedPost.fromJson(p)));
        }
      }
      // Dart evaluates the constructor arguments in this order (signature, ..., pages, snapshot); only
      // FeedPost.fromJson can throw, and it throws only FormatException, so the order does not change the result.
      return new ColdCacheRecord({
        signature: typeof signature === "string" ? signature : "",
        indexVersion: typeof indexVersion === "string" ? indexVersion : "",
        profileVersion: jsonInt(jget(v, "profileVersion")) ?? 0,
        createdAt: typeof createdAt === "string" ? createdAt : "",
        pages: outPages,
        recentlyShownSnapshot: _stringList(jget(v, "recentlyShownSnapshot")),
      });
    } catch (err) {
      // Dart `on FormatException { return null; }`: any other error propagates.
      if (err instanceof FormatException) return null;
      throw err;
    }
  }
}

/** Session profile snapshot saved with the state (spec 8 step 6). */
export class CachedProfile implements CachedProfileShape {
  readonly baseProfile: AffinityProfile;
  readonly precomputed: SessionPrecomputed;
  readonly lastPlayTimestamp: string | null;

  constructor(init: {
    baseProfile: AffinityProfile;
    precomputed: SessionPrecomputed;
    lastPlayTimestamp?: string | null;
  }) {
    this.baseProfile = init.baseProfile;
    this.precomputed = init.precomputed;
    this.lastPlayTimestamp = init.lastPlayTimestamp ?? null;
  }

  toJson(): JsonOrderedMap<unknown> {
    return new JsonOrderedMap<unknown>([
      ["baseProfile", this.baseProfile.toJson()],
      ["precomputed", this.precomputed.toJson()],
      ["lastPlayTimestamp", this.lastPlayTimestamp],
    ]);
  }

  static fromJson(v: unknown): CachedProfile | null {
    if (!isJsonObject(v)) return null;
    const ts = jget(v, "lastPlayTimestamp");
    return new CachedProfile({
      baseProfile: AffinityProfile.fromJson(jget(v, "baseProfile")),
      precomputed: SessionPrecomputed.fromJson(jget(v, "precomputed")),
      lastPlayTimestamp: typeof ts === "string" ? ts : null,
    });
  }
}

export interface FeedAlgorithmStateInit {
  version?: number;
  overlay?: AffinityProfile;
  feedInteractions?: number;
  recentlyShown?: ReadonlyArray<string>;
  likedItems?: ReadonlyArray<string>;
  mehItems?: ReadonlyArray<string>;
  cachedProfile?: CachedProfileShape | null;
  coldCache?: ColdCacheRecordShape | null;
  lastUpdated?: string | null;
  dbState?: DbState | null;
  settings?: FeedSettings;
  extras?: Map<string, unknown>;
}

const _has = (o: object, k: string): boolean =>
  Object.prototype.hasOwnProperty.call(o, k) && (o as Record<string, unknown>)[k] !== undefined;

/** The persisted Feed state (spec 12). */
export class FeedAlgorithmState implements FeedAlgorithmStateShape {
  /** A fresh state with default settings. */
  static readonly initial: FeedAlgorithmState = new FeedAlgorithmState();

  readonly version: number;
  /** Learned affinities (-1..1) nudged by interactions. */
  readonly overlay: AffinityProfile;
  /** Deliberate interaction count; drives the blend and the random share. */
  readonly feedInteractions: number;
  /** Last H shown item keys, oldest first. */
  readonly recentlyShown: ReadonlyArray<string>;
  readonly likedItems: ReadonlyArray<string>;
  readonly mehItems: ReadonlyArray<string>;
  readonly cachedProfile: CachedProfileShape | null;
  readonly coldCache: ColdCacheRecordShape | null;
  readonly lastUpdated: string | null;
  readonly dbState: DbState | null;
  readonly settings: FeedSettings;
  /** Top-level keys this version does not know, kept across load/save (insertion order). */
  readonly extras: Map<string, unknown>;

  static readonly _known: ReadonlySet<string> = new Set<string>([
    "version", "overlay", "feedInteractions", "recentlyShown", "likedItems",
    "mehItems", "cachedProfile", "coldCache", "lastUpdated", "dbState",
    "settings", "likeEvidence",
  ]);

  constructor(init: FeedAlgorithmStateInit = {}) {
    this.version = init.version ?? FeedConstants.stateVersion;
    this.overlay = init.overlay ?? AffinityProfile.empty;
    this.feedInteractions = init.feedInteractions ?? 0;
    this.recentlyShown = init.recentlyShown ?? [];
    this.likedItems = init.likedItems ?? [];
    this.mehItems = init.mehItems ?? [];
    this.cachedProfile = init.cachedProfile ?? null;
    this.coldCache = init.coldCache ?? null;
    this.lastUpdated = init.lastUpdated ?? null;
    this.dbState = init.dbState ?? null;
    // Dart `this.settings = FeedSettings.defaults` (a const there; built with the knobs codec here).
    this.settings = init.settings ?? FeedSettings.defaults(feedKnobsCodec);
    this.extras = init.extras ?? new Map<string, unknown>();
  }

  copyWith(patch: FeedAlgorithmStatePatch): FeedAlgorithmState {
    return new FeedAlgorithmState({
      version: patch.version ?? this.version,
      overlay: patch.overlay ?? this.overlay,
      feedInteractions: patch.feedInteractions ?? this.feedInteractions,
      recentlyShown: patch.recentlyShown ?? this.recentlyShown,
      likedItems: patch.likedItems ?? this.likedItems,
      mehItems: patch.mehItems ?? this.mehItems,
      cachedProfile: _has(patch, "cachedProfile") ? (patch.cachedProfile as CachedProfileShape | null) : this.cachedProfile,
      coldCache: _has(patch, "coldCache") ? (patch.coldCache as ColdCacheRecordShape | null) : this.coldCache,
      lastUpdated: _has(patch, "lastUpdated") ? (patch.lastUpdated as string | null) : this.lastUpdated,
      dbState: _has(patch, "dbState") ? (patch.dbState as DbState | null) : this.dbState,
      settings: patch.settings ?? this.settings,
      extras: patch.extras ?? this.extras,
    });
  }

  /**
   * The saved JSON object. A JsonOrderedMap: the top-level keys keep Dart's
   * insertion order even when an extras key is integer-like.
   */
  toJson(): JsonOrderedMap<unknown> {
    const out = new JsonOrderedMap<unknown>();
    out.set("version", this.version);
    out.set("overlay", this.overlay.toJson());
    out.set("feedInteractions", this.feedInteractions);
    out.set("recentlyShown", this.recentlyShown);
    out.set("likedItems", this.likedItems);
    out.set("mehItems", this.mehItems);
    if (this.cachedProfile !== null) out.set("cachedProfile", this.cachedProfile.toJson());
    if (this.coldCache !== null) out.set("coldCache", this.coldCache.toJson());
    out.set("lastUpdated", this.lastUpdated);
    out.set("dbState", this.dbState === null ? null : this.dbState.toJson());
    out.set("settings", this.settings.toJson());
    // D231: a top-level key (the add-on keeps those), absent while empty.
    if (!this.overlay.evidence.isEmpty) out.set("likeEvidence", this.overlay.evidence.toJson());
    // Dart `...extras` at the end of the literal: a key already present keeps its place and takes the new value.
    for (const [k, v] of this.extras) out.set(k, v);
    return out;
  }
}

/** FeedAlgorithmState.initial (the interface file's name for it). */
export function initialFeedState(): FeedAlgorithmState {
  return FeedAlgorithmState.initial;
}

/** Dart `v is List ? [for (e in v) if (e != null) e.toString()] : []`. */
function _stringList(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const e of v) {
    if (e === null || e === undefined) continue;
    out.push(dartString(e));
  }
  return out;
}

/** Dart `v != null && v != false && v != 0 && v != '' && !(v is double && v.isNaN)`. */
function _jsTruthy(v: unknown): boolean {
  if (v === null || v === undefined || v === false || v === "") return false;
  // Dart `v != 0`: 0 and 0.0 and -0.0 equal 0; NaN is excluded by the last term.
  if (typeof v === "number" && (v === 0 || Number.isNaN(v))) return false;
  if (typeof v === "bigint" && v === 0n) return false;
  return true;
}

/**
 * Dart double.tryParse: surrounding whitespace ignored; decimal with optional sign, fraction and exponent;
 * "NaN", "Infinity", "-Infinity" (and "+Infinity"). Anything else is null.
 */
function _dartDoubleTryParse(s: string): number | null {
  const t = s.trim();
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(t)) return Number(t);
  if (t === "NaN") return NaN;
  if (t === "Infinity" || t === "+Infinity") return Infinity;
  if (t === "-Infinity") return -Infinity;
  return null;
}

/** Dart `json.remove(key)` on a JSON object that is a Map or a plain object. */
function _remove(o: Map<string, unknown> | Record<string, unknown>, key: string): void {
  if (o instanceof Map) o.delete(key);
  else delete o[key];
}

/** Dart `json[key] = value` on a JSON object that is a Map or a plain object. */
function _set(o: Map<string, unknown> | Record<string, unknown>, key: string, value: unknown): void {
  if (o instanceof Map) o.set(key, value);
  else o[key] = value;
}

/**
 * Bring any saved state up to version 3 (AO:src/core/sync.ts:45-83).
 *
 * - Not an object, or a falsy `version` -> defaults.
 * - Missing overlay maps -> {}; missing `feedInteractions` -> 0; non-list recentlyShown / likedItems / mehItems -> [].
 * - `likeEvidence` (D231) is read onto the overlay; missing -> none.
 * - Missing `settings` -> defaults; missing individual settings take their defaults.
 * - Version < 2: drop settings.freshnessBoost, durationPreference, newVsClassic and
 *   advancedWeights.unplayed / play / duration.
 * - Version != 3: drop `coldCache`.
 * - Unknown keys are kept, as in the add-on.
 */
export function migrateState(raw: unknown): FeedAlgorithmState {
  if (!isJsonObject(raw) || !_jsTruthy(jget(raw, "version"))) {
    return FeedAlgorithmState.initial;
  }
  const rawVersion = jget(raw, "version");
  const version: number =
    typeof rawVersion === "number"
      ? rawVersion
      : typeof rawVersion === "bigint"
        ? Number(rawVersion) // Dart int.toDouble()
        : typeof rawVersion === "string"
          ? (_dartDoubleTryParse(rawVersion) ?? NaN)
          : NaN;

  const rawSettings = jget(raw, "settings");
  let settings = _jsTruthy(rawSettings)
    ? FeedSettings.fromJson(rawSettings, feedKnobsCodec)
    : FeedSettings.defaults(feedKnobsCodec);
  if (version < 2) {
    const json = settings.toJson() as Map<string, unknown> | Record<string, unknown>;
    _remove(json, "freshnessBoost");
    _remove(json, "durationPreference");
    _remove(json, "newVsClassic");
    const aw = settings.advancedWeights.toJson() as Map<string, unknown> | Record<string, unknown>;
    _remove(aw, "unplayed");
    _remove(aw, "play");
    _remove(aw, "duration");
    _set(json, "advancedWeights", aw);
    settings = FeedSettings.fromJson(json, feedKnobsCodec);
  }

  const dropCold = version !== FeedConstants.stateVersion;
  const extras = new Map<string, unknown>();
  // The constructor arguments in Dart order (overlay, ..., settings, extras); none of the readers has side effects.
  const overlay = AffinityProfile.fromJson(jget(raw, "overlay")).withEvidence(
    LikeEvidence.fromJson(jget(raw, "likeEvidence")),
  );
  const feedInteractions = jsonInt(jget(raw, "feedInteractions")) ?? 0;
  const recentlyShown = _stringList(jget(raw, "recentlyShown"));
  const likedItems = _stringList(jget(raw, "likedItems"));
  const mehItems = _stringList(jget(raw, "mehItems"));
  const cachedProfile = CachedProfile.fromJson(jget(raw, "cachedProfile"));
  const coldCache = dropCold ? null : ColdCacheRecord.fromJson(jget(raw, "coldCache"));
  const lastUpdatedRaw = jget(raw, "lastUpdated");
  const dbState = DbState.fromJson(jget(raw, "dbState"));
  for (const [k, v] of jsonEntries(raw)) {
    if (!FeedAlgorithmState._known.has(k)) extras.set(k, v);
  }
  return new FeedAlgorithmState({
    version: FeedConstants.stateVersion,
    overlay,
    feedInteractions,
    recentlyShown,
    likedItems,
    mehItems,
    cachedProfile,
    coldCache,
    lastUpdated: typeof lastUpdatedRaw === "string" ? lastUpdatedRaw : null,
    dbState,
    settings,
    extras,
  });
}

/** State JSON text for the `algorithmState` key. */
export function encodeState(state: FeedAlgorithmStateShape): string {
  return jsJsonEncode(state.toJson());
}

/** Parse saved JSON text and migrate it; null or unparseable -> defaults. */
export function decodeState(json: string | null): FeedAlgorithmState {
  if (json === null || json === undefined || json.length === 0) return FeedAlgorithmState.initial;
  let decoded: unknown;
  try {
    decoded = dartJsonDecode(json);
  } catch (err) {
    // Dart `on FormatException`: jsonDecode throws only that on bad text.
    if (err instanceof FormatException) return FeedAlgorithmState.initial;
    throw err;
  }
  try {
    return migrateState(decoded);
  } catch (err) {
    // Dart's try also covers migrateState; a FormatException escaping it gives the defaults too.
    if (err instanceof FormatException) return FeedAlgorithmState.initial;
    throw err;
  }
}

/**
 * Append a committed page's item keys to the shown history, keeping the last `maxRecentlyShown || 500`
 * (AO:src/features/algorithm/engine.ts:257-273). An empty page changes nothing (the same object comes back).
 */
export function commitPage(state: FeedAlgorithmStateShape, shownIds: ReadonlyArray<string>): FeedAlgorithmStateShape {
  if (shownIds.length === 0) return state;
  return state.copyWith({
    recentlyShown: jsSliceFromEnd([...state.recentlyShown, ...shownIds], state.settings.historyCap),
  });
}

/**
 * Add keys painted from a cache to the shown history: duplicates removed keeping the first occurrence, then the last
 * `maxRecentlyShown || 500` kept (AO:src/features/feed/FeedPage.tsx:29-35).
 */
export function seedRecentlyShown(state: FeedAlgorithmStateShape, ids: ReadonlyArray<string>): FeedAlgorithmStateShape {
  if (ids.length === 0) return state;
  // Dart `<String>{...a, ...b}.toList()`: a LinkedHashSet, first occurrence kept.
  const merged = [...new Set<string>([...state.recentlyShown, ...ids])];
  return state.copyWith({ recentlyShown: jsSliceFromEnd(merged, state.settings.historyCap) });
}

/**
 * Reset All: overlay cleared, interactions 0, history cleared, settings defaults; likes, mehs and every other field
 * kept (AO:src/features/settings/SettingsPanel.tsx:50-66).
 */
export function resetAll(state: FeedAlgorithmStateShape): FeedAlgorithmStateShape {
  return state.copyWith({
    overlay: AffinityProfile.empty,
    feedInteractions: 0,
    recentlyShown: [],
    settings: FeedSettings.defaults(feedKnobsCodec),
  });
}

/** Result of persistSettings: the saved state and the live settings copy. */
export class SettingsUpdate implements SettingsUpdateShape {
  readonly state: FeedAlgorithmStateShape;
  readonly liveSettings: FeedSettings;

  constructor(state: FeedAlgorithmStateShape, liveSettings: FeedSettings) {
    this.state = state;
    this.liveSettings = liveSettings;
  }
}

/** Dart `settings.forYou.paused` (settings.ts types forYou minimally; the value is knobs.ts's ForYouKnobs). */
function _paused(settings: FeedSettings): boolean {
  return (settings.forYou as unknown as ForYouKnobsFull).paused;
}

/**
 * Merge partial into the saved state's settings and return the same settings as the live copy. No state yet -> null
 * (nothing changes) (AO:src/core/settings.ts:7-15).
 */
export function persistSettings(
  state: FeedAlgorithmStateShape | null,
  partial: Record<string, unknown>,
): SettingsUpdate | null {
  if (state === null || state === undefined) return null;
  const merged = state.settings.merge(partial, feedKnobsCodec);
  let next = state.copyWith({ settings: merged });
  // D77: learning resumed: what was saved while paused counts now.
  if (_paused(state.settings) && !_paused(merged)) {
    next = drainPausedSignals(next);
  }
  return new SettingsUpdate(next, merged);
}

/**
 * Build the cold-cache record from produced pages: only for the ranked sort; empty pages dropped; posts made light;
 * null when nothing is left (AO:src/features/algorithm/coldCache.ts:62-91).
 */
export function buildColdCacheRecord(args: {
  state: FeedAlgorithmStateShape;
  pages: ReadonlyArray<ReadonlyArray<FeedPost>>;
  shownIds: ReadonlyArray<string>;
  signature: string;
  nowMs: number;
}): ColdCacheRecord | null {
  const state = args.state;
  const sort = state.settings.sortValue.length === 0 ? "smart" : state.settings.sortValue;
  if (sort !== "smart") return null;
  const full = args.pages.filter((pg) => pg.length !== 0);
  if (full.length === 0) return null;
  return new ColdCacheRecord({
    signature: args.signature,
    indexVersion: state.dbState?.lastDetected ?? "",
    profileVersion: state.feedInteractions,
    createdAt: isoFromMs(args.nowMs),
    pages: full.map((pg) => pg.map((p) => p.light())),
    // Dart passes the caller's list itself.
    recentlyShownSnapshot: args.shownIds,
  });
}

/** ColdCacheRecord.fromJson (the interface file's name for it). */
export function coldCacheRecordFromJson(v: unknown): ColdCacheRecord | null {
  return ColdCacheRecord.fromJson(v);
}
