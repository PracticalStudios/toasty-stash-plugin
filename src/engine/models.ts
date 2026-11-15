/**
 * Plain data types for the Feed engine: a straight port of feed_models.dart
 * (StashTV-Flutter/lib/features/feed/engine/feed_models.dart, read-only reference, sha256 6575b914...).
 *
 * Conventions of this port:
 * - Dart nullable fields are `T | null`; Dart defaults are applied in the constructors.
 * - Dart Map<String, X> fields are JavaScript Map<string, X> (insertion order kept, as in Dart). toJson hands maps out as
 *   JsonOrderedMap (a Map; JSON.stringify still prints it as an object), and jsJsonEncode writes a Map in insertion
 *   order, so saved text has Dart's key order. Every fromJson accepts a plain object (JSON.parse: integer-like keys are
 *   already reordered, ascending, before the model sees them) or a Map (dartJsonDecode: the order of the text is kept).
 *   Callers that care about key order parse with dartJsonDecode.
 * - Dart `==` on NamedRef is the method `equals`. Dart hashCode is not ported (no hashing in the engine).
 * - Dart `'$x'` string interpolation is `dartString`; see its comment for what a JavaScript number cannot tell.
 * - Dart `int` and `double` are both `number`. jsJsonEncode writes a whole double as an integer, as the Dart
 *   jsJsonEncode in feed_math.dart does, so the saved JSON does not depend on that distinction.
 */
import { FormatException, jsonDouble, jsonInt, recordEntries } from "./math";

/** Dart `is Map` for a decoded JSON value: a plain object (not a Map), not null, not a list. */
export function isDartMap(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Dart `is Map` for a decoded JSON value that is either a plain object or a Map from dartJsonDecode. */
export function isJsonObject(v: unknown): v is Map<string, unknown> | Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Dart `map[key]` on a plain object or a Map (undefined when absent). */
export function jget(v: Map<string, unknown> | Record<string, unknown>, key: string): unknown {
  if (v instanceof Map) return v.get(key);
  return Object.prototype.hasOwnProperty.call(v, key) ? v[key] : undefined;
}

/** The entries of a plain object or Map, in its order (a plain object: integer-like keys first, ascending, unless made by orderedRecord). */
export function jsonEntries(v: Map<string, unknown> | Record<string, unknown>): [string, unknown][] {
  return v instanceof Map ? [...v.entries()] : recordEntries(v);
}

/** Dart `is List` for a decoded JSON value. */
export function isDartList(v: unknown): v is unknown[] {
  return Array.isArray(v);
}

/**
 * Dart `'$x'` for a decoded JSON value. Reproduced exactly: strings, null, bools, lists `[1, 2]`, maps `{a: 1}` (in Map
 * order; a plain object in its JavaScript order), non-whole numbers, NaN, infinities, -0.0 (a decoded "-0.0" is -0 and
 * a decoded "-0" is +0), whole numbers of 2^53 or more (decoded from an int they are BigInt: digits; as a number they
 * came from a double: "...0.0"), 1e21 and above ("1e+21").
 * NOT reproducible from a JavaScript number: a whole number below 2^53 does not remember whether the JSON text was `1`
 * (Dart int, prints "1") or `1.0` (Dart double, prints "1.0"). It prints as an int. Telling them apart needs a decoder
 * that keeps a double marker on whole doubles; none exists here because every other reader would then have to unwrap it.
 */
export function dartString(v: unknown): string {
  if (typeof v === "string") return v;
  if (v === null || v === undefined) return "null";
  if (typeof v === "number") {
    if (Object.is(v, -0)) return "-0.0";
    const t = String(v);
    if (Number.isInteger(v) && Math.abs(v) >= 9007199254740992 && !/e/.test(t)) return `${t}.0`;
    return t;
  }
  if (Array.isArray(v)) return `[${v.map(dartString).join(", ")}]`;
  if (v instanceof Map) return `{${[...v.entries()].map(([k, e]) => `${dartString(k)}: ${dartString(e)}`).join(", ")}}`;
  if (typeof v === "object") {
    return `{${Object.entries(v as Record<string, unknown>).map(([k, e]) => `${k}: ${dartString(e)}`).join(", ")}}`;
  }
  return String(v);
}

/**
 * A Map that JSON.stringify prints as a plain object (so code that round-trips toJson through JSON.stringify keeps
 * working), while jsJsonEncode and other Map readers see the insertion order.
 */
export class JsonOrderedMap<V> extends Map<string, V> {
  toJSON(): Record<string, V> {
    return Object.fromEntries(this);
  }
}

/** Map<String, double> for toJson: a copy in the same (insertion) order, written in that order by jsJsonEncode. */
export function mapToJsonObject(m: Map<string, number>): JsonOrderedMap<number> {
  return new JsonOrderedMap<number>(m);
}

/** Dart FormatException (defined in math.ts, which the JSON decoder throws it from). */
export { FormatException };

/** Kind of feed item. The item key is "<name>-<id>", e.g. scene-12. */
export type FeedItemType = "scene" | "gallery";
export const FeedItemType = {
  scene: "scene" as FeedItemType,
  gallery: "gallery" as FeedItemType,
} as const;

/** Dart FeedItemType.tryParse. */
export function feedItemTypeTryParse(v: unknown): FeedItemType | null {
  switch (v) {
    case "scene":
      return "scene";
    case "gallery":
      return "gallery";
    default:
      return null;
  }
}

/** Item key "<type>-<id>". */
export function feedItemKey(type: FeedItemType, id: string): string {
  return `${type}-${id}`;
}

/** An id + display name pair (studio, performer, or tag). */
export class NamedRef {
  readonly id: string;
  readonly name: string;

  constructor(id: string, name: string = "") {
    this.id = id;
    this.name = name;
  }

  toJson(): Record<string, unknown> {
    return { id: this.id, name: this.name };
  }

  static fromJson(v: unknown): NamedRef | null {
    if (!isJsonObject(v)) return null;
    const id = jget(v, "id");
    if (id == null) return null;
    const name = jget(v, "name");
    return new NamedRef(dartString(id), typeof name === "string" ? name : "");
  }

  /** Dart operator ==. */
  equals(other: unknown): boolean {
    return other instanceof NamedRef && other.id === this.id && other.name === this.name;
  }
}

export interface FeedPostInit {
  type: FeedItemType;
  id: string;
  title?: string;
  studio?: NamedRef | null;
  performers?: NamedRef[];
  tags?: NamedRef[];
  createdAt?: string;
  playCount?: number | null;
  lastPlayedAt?: string | null;
  duration?: number | null;
  rating100?: number | null;
  aspectRatio?: number | null;
  imageCount?: number | null;
  streamUrl?: string | null;
  screenshotUrl?: string | null;
  coverUrl?: string | null;
  previewUrl?: string | null;
}

/** A feed item (scene or gallery): the scoring fields plus the light display fields kept by cached pages. */
export class FeedPost {
  readonly type: FeedItemType;
  readonly id: string;
  readonly title: string;
  readonly studio: NamedRef | null;
  readonly performers: NamedRef[];
  readonly tags: NamedRef[];
  readonly createdAt: string;
  readonly playCount: number | null;
  readonly lastPlayedAt: string | null;
  readonly duration: number | null;
  readonly rating100: number | null;
  readonly aspectRatio: number | null;
  readonly imageCount: number | null;
  readonly streamUrl: string | null;
  readonly screenshotUrl: string | null;
  readonly coverUrl: string | null;
  readonly previewUrl: string | null;

  constructor(init: FeedPostInit) {
    this.type = init.type;
    this.id = init.id;
    this.title = init.title ?? "";
    this.studio = init.studio ?? null;
    this.performers = init.performers ?? [];
    this.tags = init.tags ?? [];
    this.createdAt = init.createdAt ?? "";
    this.playCount = init.playCount ?? null;
    this.lastPlayedAt = init.lastPlayedAt ?? null;
    this.duration = init.duration ?? null;
    this.rating100 = init.rating100 ?? null;
    this.aspectRatio = init.aspectRatio ?? null;
    this.imageCount = init.imageCount ?? null;
    this.streamUrl = init.streamUrl ?? null;
    this.screenshotUrl = init.screenshotUrl ?? null;
    this.coverUrl = init.coverUrl ?? null;
    this.previewUrl = init.previewUrl ?? null;
  }

  /** "<type>-<id>". */
  get key(): string {
    return feedItemKey(this.type, this.id);
  }

  /** The "light" copy stored in caches: every media URL removed. */
  light(): FeedPost {
    return new FeedPost({
      type: this.type,
      id: this.id,
      title: this.title,
      studio: this.studio,
      performers: this.performers,
      tags: this.tags,
      createdAt: this.createdAt,
      playCount: this.playCount,
      lastPlayedAt: this.lastPlayedAt,
      duration: this.duration,
      rating100: this.rating100,
      aspectRatio: this.aspectRatio,
      imageCount: this.imageCount,
    });
  }

  toJson(): Record<string, unknown> {
    const out: Record<string, unknown> = {
      type: this.type,
      id: this.id,
      title: this.title,
      studio: this.studio === null ? null : this.studio.toJson(),
      performers: this.performers.map((p) => p.toJson()),
      tags: this.tags.map((t) => t.toJson()),
      createdAt: this.createdAt,
    };
    // Dart `if (x != null) 'key': x` entries: left out when null.
    if (this.playCount != null) out["playCount"] = this.playCount;
    if (this.lastPlayedAt != null) out["lastPlayedAt"] = this.lastPlayedAt;
    if (this.duration != null) out["duration"] = this.duration;
    if (this.rating100 != null) out["rating100"] = this.rating100;
    if (this.aspectRatio != null) out["aspectRatio"] = this.aspectRatio;
    if (this.imageCount != null) out["imageCount"] = this.imageCount;
    out["streamUrl"] = this.streamUrl;
    out["screenshotUrl"] = this.screenshotUrl;
    out["coverUrl"] = this.coverUrl;
    out["previewUrl"] = this.previewUrl;
    return out;
  }

  /** Decode a post; throws FormatException when the type or id is missing. */
  static fromJson(v: unknown): FeedPost {
    if (!isJsonObject(v)) throw new FormatException("post is not an object");
    const type = feedItemTypeTryParse(jget(v, "type"));
    const id = jget(v, "id");
    if (type === null || id == null) {
      throw new FormatException("post needs a type and an id");
    }
    const refs = (list: unknown): NamedRef[] => {
      if (!isDartList(list)) return [];
      const out: NamedRef[] = [];
      for (const e of list) {
        const r = NamedRef.fromJson(e);
        if (r !== null) out.push(r);
      }
      return out;
    };
    const str = (s: unknown): string | null => (typeof s === "string" ? s : null);
    return new FeedPost({
      type,
      id: dartString(id),
      title: str(jget(v, "title")) ?? "",
      studio: NamedRef.fromJson(jget(v, "studio")),
      performers: refs(jget(v, "performers")),
      tags: refs(jget(v, "tags")),
      createdAt: str(jget(v, "createdAt")) ?? "",
      playCount: jsonInt(jget(v, "playCount")),
      lastPlayedAt: str(jget(v, "lastPlayedAt")),
      duration: jsonDouble(jget(v, "duration")),
      rating100: jsonInt(jget(v, "rating100")),
      aspectRatio: jsonDouble(jget(v, "aspectRatio")),
      imageCount: jsonInt(jget(v, "imageCount")),
      streamUrl: str(jget(v, "streamUrl")),
      screenshotUrl: str(jget(v, "screenshotUrl")),
      coverUrl: str(jget(v, "coverUrl")),
      previewUrl: str(jget(v, "previewUrl")),
    });
  }
}

export interface LikeActionInit {
  key: string;
  strength: number;
  tags?: string[];
  performers?: string[];
  studio?: string | null;
}

/**
 * One deliberate positive action of the learned overlay (D231): a like, More like this, a real watch, a gallery
 * browse. The item key, the action's strength (decayed with the overlay) and what the item carried.
 */
export class LikeAction {
  readonly key: string;
  readonly strength: number;
  readonly tags: string[];
  readonly performers: string[];
  readonly studio: string | null;

  constructor(init: LikeActionInit) {
    this.key = init.key;
    this.strength = init.strength;
    this.tags = init.tags ?? [];
    this.performers = init.performers ?? [];
    this.studio = init.studio ?? null;
  }

  /** The action on item at strength. */
  static of(item: FeedPost, strength: number): LikeAction {
    return new LikeAction({
      key: item.key,
      strength,
      tags: item.tags.map((t) => t.id),
      performers: item.performers.map((p) => p.id),
      studio: item.studio === null ? null : item.studio.id,
    });
  }

  withStrength(strength: number): LikeAction {
    return new LikeAction({
      key: this.key,
      strength,
      tags: this.tags,
      performers: this.performers,
      studio: this.studio,
    });
  }

  toJson(): Record<string, unknown> {
    const out: Record<string, unknown> = {
      k: this.key,
      s: this.strength,
      t: this.tags,
      p: this.performers,
    };
    if (this.studio !== null) out["st"] = this.studio;
    return out;
  }

  /** Null when v is not an action with a key and a finite strength > 0. */
  static fromJson(v: unknown): LikeAction | null {
    if (!isJsonObject(v)) return null;
    const key = jget(v, "k");
    const strength = jsonDouble(jget(v, "s"));
    if (typeof key !== "string" || strength === null || !Number.isFinite(strength)) return null;
    if (!(strength > 0)) return null;
    const ids = (l: unknown): string[] => {
      if (!isDartList(l)) return [];
      const out: string[] = [];
      for (const e of l) if (e != null) out.push(dartString(e));
      return out;
    };
    const studio = jget(v, "st");
    return new LikeAction({
      key,
      strength,
      tags: ids(jget(v, "t")),
      performers: ids(jget(v, "p")),
      studio: studio == null ? null : dartString(studio),
    });
  }
}

/**
 * What the deliberate positive actions of a learned overlay were about (D231): one LikeAction per item, the newest
 * last. Saved with the state as the top-level key likeEvidence, left out while empty.
 */
export class LikeEvidence {
  /** Most actions a saved log is read with. */
  static readonly maxActions: number = 640;

  static readonly none: LikeEvidence = new LikeEvidence();

  readonly actions: LikeAction[];

  constructor(init: { actions?: LikeAction[] } = {}) {
    this.actions = init.actions ?? [];
  }

  get isEmpty(): boolean {
    return this.actions.length === 0;
  }

  /** The summed strength of the actions (Dart fold from 0.0, in list order). */
  get weight(): number {
    return this.actions.reduce((sum, a) => sum + a.strength, 0);
  }

  /** Per tag: the summed strength of the actions whose item carried it. */
  get tags(): Map<string, number> {
    return this.sums((a) => a.tags);
  }

  /** Per performer: the summed strength of the actions whose item carried it. */
  get performers(): Map<string, number> {
    return this.sums((a) => a.performers);
  }

  /** Per studio: the summed strength of the actions whose item carried it. */
  get studios(): Map<string, number> {
    return this.sums((a) => (a.studio === null ? [] : [a.studio]));
  }

  private sums(ids: (a: LikeAction) => string[]): Map<string, number> {
    const out = new Map<string, number>();
    for (const a of this.actions) {
      // Dart ids(a).toSet(): each id once per action, in first-seen order.
      for (const id of new Set(ids(a))) {
        out.set(id, (out.get(id) ?? 0) + a.strength);
      }
    }
    return out;
  }

  /** The action on key, or null. */
  of(key: string): LikeAction | null {
    for (const a of this.actions) {
      if (a.key === key) return a;
    }
    return null;
  }

  /**
   * With action as the newest; an earlier action on the same item is replaced and its strength kept when larger,
   * so acting again on one item (like, unlike, like) never counts it twice.
   */
  withAction(action: LikeAction): LikeEvidence {
    const old = this.of(action.key);
    const kept = this.actions.filter((a) => a.key !== action.key);
    kept.push(old !== null && old.strength > action.strength ? action.withStrength(old.strength) : action);
    return new LikeEvidence({ actions: kept });
  }

  /** Without the action on key. */
  without(key: string): LikeEvidence {
    if (this.of(key) === null) return this;
    return new LikeEvidence({ actions: this.actions.filter((a) => a.key !== key) });
  }

  /** The action on key put back to before (null: none), the others as they are. */
  restored(key: string, before: LikeAction | null): LikeEvidence {
    return before === null ? this.without(key) : this.without(key).withAction(before);
  }

  toJson(): Record<string, unknown> {
    return { actions: this.actions.map((a) => a.toJson()) };
  }

  /**
   * Missing or malformed gives none; unusable actions are skipped, and only the newest maxActions are kept.
   */
  static fromJson(v: unknown): LikeEvidence {
    if (!isJsonObject(v)) return LikeEvidence.none;
    const list = jget(v, "actions");
    if (!isDartList(list)) return LikeEvidence.none;
    const actions: LikeAction[] = [];
    const seen = new Set<string>();
    for (const e of list) {
      const a = LikeAction.fromJson(e);
      if (a !== null && !seen.has(a.key)) {
        seen.add(a.key);
        actions.push(a);
      }
    }
    if (actions.length === 0) return LikeEvidence.none;
    return new LikeEvidence({
      actions:
        actions.length > LikeEvidence.maxActions
          ? actions.slice(actions.length - LikeEvidence.maxActions)
          : actions,
    });
  }
}

export interface LibrarySharesInit {
  tags?: Map<string, number>;
  performers?: Map<string, number>;
  studios?: Map<string, number>;
}

/** The share of the library's scenes that carry a tag, a performer or a studio (0..1), for those at or above the floor. */
export class LibraryShares {
  static readonly none: LibraryShares = new LibraryShares();

  readonly tags: Map<string, number>;
  readonly performers: Map<string, number>;
  readonly studios: Map<string, number>;

  constructor(init: LibrarySharesInit = {}) {
    this.tags = init.tags ?? new Map<string, number>();
    this.performers = init.performers ?? new Map<string, number>();
    this.studios = init.studios ?? new Map<string, number>();
  }
}

/** Dart _numMap: a map whose numeric values are kept (as doubles), others skipped; the input's key order is kept. */
function numMap(v: unknown): Map<string, number> {
  const out = new Map<string, number>();
  if (!isJsonObject(v)) return out;
  for (const [k, val] of jsonEntries(v)) {
    // jsonDouble, not `typeof val === "number"`: a decoded Dart int beyond 2^53 arrives as a BigInt and Dart keeps it
    // (as a double) here (feed_models.dart:449-455).
    const d = jsonDouble(val);
    if (d !== null) out.set(k, d);
  }
  return out;
}

export interface AffinityProfileInit {
  tagAffinities?: Map<string, number>;
  performerAffinities?: Map<string, number>;
  studioAffinities?: Map<string, number>;
  historyShare?: number;
  performerLifts?: Map<string, number>;
  studioLifts?: Map<string, number>;
  shares?: LibraryShares;
  evidence?: LikeEvidence;
}

/** Tag / performer / studio affinity maps (id to value). */
export class AffinityProfile {
  static readonly empty: AffinityProfile = new AffinityProfile();

  readonly tagAffinities: Map<string, number>;
  readonly performerAffinities: Map<string, number>;
  readonly studioAffinities: Map<string, number>;
  /** The play history's share of a blended profile (blendAlpha; 1 for a base profile). Not saved. */
  readonly historyShare: number;
  /** Per performer and studio of a base profile: its play rate over the base play rate. Not saved. */
  readonly performerLifts: Map<string, number>;
  readonly studioLifts: Map<string, number>;
  /** On a base profile: how common each tag, performer and studio is in the library. Not saved. */
  readonly shares: LibraryShares;
  /** On a learned overlay: what its positive actions were about (D231). */
  readonly evidence: LikeEvidence;

  constructor(init: AffinityProfileInit = {}) {
    this.tagAffinities = init.tagAffinities ?? new Map<string, number>();
    this.performerAffinities = init.performerAffinities ?? new Map<string, number>();
    this.studioAffinities = init.studioAffinities ?? new Map<string, number>();
    this.historyShare = init.historyShare ?? 1;
    this.performerLifts = init.performerLifts ?? new Map<string, number>();
    this.studioLifts = init.studioLifts ?? new Map<string, number>();
    this.shares = init.shares ?? LibraryShares.none;
    this.evidence = init.evidence ?? LikeEvidence.none;
  }

  /** This profile with the lifts of its performers and studios, and the library shares. */
  withLifts(
    performers: Map<string, number>,
    studios: Map<string, number>,
    shares: LibraryShares = LibraryShares.none,
  ): AffinityProfile {
    return new AffinityProfile({
      tagAffinities: this.tagAffinities,
      performerAffinities: this.performerAffinities,
      studioAffinities: this.studioAffinities,
      historyShare: this.historyShare,
      performerLifts: performers,
      studioLifts: studios,
      shares,
      evidence: this.evidence,
    });
  }

  /** This profile with evidence (an overlay read from a saved state). */
  withEvidence(evidence: LikeEvidence): AffinityProfile {
    return new AffinityProfile({
      tagAffinities: this.tagAffinities,
      performerAffinities: this.performerAffinities,
      studioAffinities: this.studioAffinities,
      historyShare: this.historyShare,
      performerLifts: this.performerLifts,
      studioLifts: this.studioLifts,
      shares: this.shares,
      evidence,
    });
  }

  get isEmpty(): boolean {
    return this.tagAffinities.size === 0 && this.performerAffinities.size === 0 && this.studioAffinities.size === 0;
  }

  toJson(): Record<string, unknown> {
    return {
      tagAffinities: mapToJsonObject(this.tagAffinities),
      performerAffinities: mapToJsonObject(this.performerAffinities),
      studioAffinities: mapToJsonObject(this.studioAffinities),
    };
  }

  /** Missing or malformed maps read as empty; non-numeric values are skipped. */
  static fromJson(v: unknown): AffinityProfile {
    if (!isJsonObject(v)) return AffinityProfile.empty;
    return new AffinityProfile({
      tagAffinities: numMap(jget(v, "tagAffinities")),
      performerAffinities: numMap(jget(v, "performerAffinities")),
      studioAffinities: numMap(jget(v, "studioAffinities")),
    });
  }
}

export interface SessionPrecomputedInit {
  tagLifts?: Map<string, number>;
  maxTagLift?: number;
  basePlayRate?: number;
  sessionSeed?: number;
}

/** Session-only numbers computed at session start. */
export class SessionPrecomputed {
  readonly tagLifts: Map<string, number>;
  readonly maxTagLift: number;
  readonly basePlayRate: number;
  readonly sessionSeed: number;

  constructor(init: SessionPrecomputedInit = {}) {
    this.tagLifts = init.tagLifts ?? new Map<string, number>();
    this.maxTagLift = init.maxTagLift ?? 1;
    this.basePlayRate = init.basePlayRate ?? 0;
    this.sessionSeed = init.sessionSeed ?? 0;
  }

  toJson(): Record<string, unknown> {
    return {
      tagLifts: mapToJsonObject(this.tagLifts),
      maxTagLift: this.maxTagLift,
      basePlayRate: this.basePlayRate,
      sessionSeed: this.sessionSeed,
    };
  }

  static fromJson(v: unknown): SessionPrecomputed {
    if (!isJsonObject(v)) return new SessionPrecomputed();
    return new SessionPrecomputed({
      tagLifts: numMap(jget(v, "tagLifts")),
      maxTagLift: jsonDouble(jget(v, "maxTagLift")) ?? 1,
      basePlayRate: jsonDouble(jget(v, "basePlayRate")) ?? 0,
      sessionSeed: jsonInt(jget(v, "sessionSeed")) ?? 0,
    });
  }
}

export interface DbStateInit {
  tagCoverage?: number;
  ratingCoverage?: number;
  performerCoverage?: number;
  studioCoverage?: number;
  playDataCoverage?: number;
  lastDetected?: string;
}

/** Library metadata coverage, each 0..1. */
export class DbState {
  readonly tagCoverage: number;
  readonly ratingCoverage: number;
  readonly performerCoverage: number;
  readonly studioCoverage: number;
  readonly playDataCoverage: number;
  /** When coverage was measured; doubles as the cache "index version". */
  readonly lastDetected: string;

  constructor(init: DbStateInit = {}) {
    this.tagCoverage = init.tagCoverage ?? 0;
    this.ratingCoverage = init.ratingCoverage ?? 0;
    this.performerCoverage = init.performerCoverage ?? 0;
    this.studioCoverage = init.studioCoverage ?? 0;
    this.playDataCoverage = init.playDataCoverage ?? 0;
    this.lastDetected = init.lastDetected ?? "";
  }

  toJson(): Record<string, unknown> {
    return {
      tagCoverage: this.tagCoverage,
      ratingCoverage: this.ratingCoverage,
      performerCoverage: this.performerCoverage,
      studioCoverage: this.studioCoverage,
      playDataCoverage: this.playDataCoverage,
      lastDetected: this.lastDetected,
    };
  }

  static fromJson(v: unknown): DbState | null {
    if (!isJsonObject(v)) return null;
    const lastDetected = jget(v, "lastDetected");
    return new DbState({
      tagCoverage: jsonDouble(jget(v, "tagCoverage")) ?? 0,
      ratingCoverage: jsonDouble(jget(v, "ratingCoverage")) ?? 0,
      performerCoverage: jsonDouble(jget(v, "performerCoverage")) ?? 0,
      studioCoverage: jsonDouble(jget(v, "studioCoverage")) ?? 0,
      playDataCoverage: jsonDouble(jget(v, "playDataCoverage")) ?? 0,
      lastDetected: typeof lastDetected === "string" ? lastDetected : "",
    });
  }
}

export interface SignalWeightsInit {
  performer: number;
  tag: number;
  studio: number;
  recency: number;
  freshness: number;
  favorite?: number;
  unwatched?: number;
  rating?: number;
}

/**
 * The five signal weights; they sum to 1. The D77 sliders add three more on top of them (favorite, unwatched, rating;
 * 0 unless a slider or Auto turns them on), outside that sum.
 */
export class SignalWeights {
  readonly performer: number;
  readonly tag: number;
  readonly studio: number;
  readonly recency: number;
  readonly freshness: number;
  readonly favorite: number;
  readonly unwatched: number;
  readonly rating: number;

  constructor(init: SignalWeightsInit) {
    this.performer = init.performer;
    this.tag = init.tag;
    this.studio = init.studio;
    this.recency = init.recency;
    this.freshness = init.freshness;
    this.favorite = init.favorite ?? 0;
    this.unwatched = init.unwatched ?? 0;
    this.rating = init.rating ?? 0;
  }

  /** Sum of the five normalized signals (the add-on's weights), added in this order. */
  get sum(): number {
    return this.performer + this.tag + this.studio + this.recency + this.freshness;
  }

  withExtras(extras: { favorite?: number; unwatched?: number; rating?: number } = {}): SignalWeights {
    return new SignalWeights({
      performer: this.performer,
      tag: this.tag,
      studio: this.studio,
      recency: this.recency,
      freshness: this.freshness,
      favorite: extras.favorite ?? 0,
      unwatched: extras.unwatched ?? 0,
      rating: extras.rating ?? 0,
    });
  }
}

/** The user's favorite performers, studios and tags (ids), read once per session. */
export class ForYouFavorites {
  static readonly none: ForYouFavorites = new ForYouFavorites();

  readonly performers: Set<string>;
  readonly studios: Set<string>;
  readonly tags: Set<string>;

  constructor(init: { performers?: Set<string>; studios?: Set<string>; tags?: Set<string> } = {}) {
    this.performers = init.performers ?? new Set<string>();
    this.studios = init.studios ?? new Set<string>();
    this.tags = init.tags ?? new Set<string>();
  }

  get count(): number {
    return this.performers.size + this.studios.size + this.tags.size;
  }

  get isEmpty(): boolean {
    return this.count === 0;
  }
}

export interface ProfileRowInit {
  tagIds?: number[];
  performerIds?: number[];
  studioId?: number | null;
  lastPlayedAt?: string | null;
}

/** One played scene from the index, used to build the base profile. */
export class ProfileRow {
  readonly tagIds: number[];
  readonly performerIds: number[];
  readonly studioId: number | null;
  readonly lastPlayedAt: string | null;

  constructor(init: ProfileRowInit = {}) {
    this.tagIds = init.tagIds ?? [];
    this.performerIds = init.performerIds ?? [];
    this.studioId = init.studioId ?? null;
    this.lastPlayedAt = init.lastPlayedAt ?? null;
  }
}

export interface IndexCandidateInit {
  type: FeedItemType;
  id: number;
  title?: string;
  studioId?: number | null;
  studioName?: string | null;
  rating?: number | null;
  playCount?: number;
  lastPlayedAt?: string | null;
  createdAt?: string;
  duration?: number;
  performerIds?: number[];
  performerNames?: string[];
  tagIds?: number[];
  tagNames?: string[];
  imageCount?: number | null;
}

/** A raw candidate row from the index. */
export class IndexCandidate {
  readonly type: FeedItemType;
  readonly id: number;
  readonly title: string;
  readonly studioId: number | null;
  readonly studioName: string | null;
  readonly rating: number | null;
  readonly playCount: number;
  readonly lastPlayedAt: string | null;
  readonly createdAt: string;
  readonly duration: number;
  readonly performerIds: number[];
  readonly performerNames: string[];
  readonly tagIds: number[];
  readonly tagNames: string[];
  readonly imageCount: number | null;

  constructor(init: IndexCandidateInit) {
    this.type = init.type;
    this.id = init.id;
    this.title = init.title ?? "";
    this.studioId = init.studioId ?? null;
    this.studioName = init.studioName ?? null;
    this.rating = init.rating ?? null;
    this.playCount = init.playCount ?? 0;
    this.lastPlayedAt = init.lastPlayedAt ?? null;
    this.createdAt = init.createdAt ?? "";
    this.duration = init.duration ?? 0;
    this.performerIds = init.performerIds ?? [];
    this.performerNames = init.performerNames ?? [];
    this.tagIds = init.tagIds ?? [];
    this.tagNames = init.tagNames ?? [];
    this.imageCount = init.imageCount ?? null;
  }

  /**
   * Scoring post: ids as strings, studio only when its id is non-zero, names zipped with ids (missing name gives ""),
   * all URLs null.
   */
  toScoringPost(): FeedPost {
    const sid = this.studioId;
    return new FeedPost({
      type: this.type,
      id: String(this.id),
      title: this.title,
      studio: sid !== null && sid !== 0 ? new NamedRef(String(sid), this.studioName ?? "") : null,
      performers: this.performerIds.map(
        (pid, i) => new NamedRef(String(pid), i < this.performerNames.length ? this.performerNames[i] : ""),
      ),
      tags: this.tagIds.map(
        (tid, i) => new NamedRef(String(tid), i < this.tagNames.length ? this.tagNames[i] : ""),
      ),
      createdAt: this.createdAt,
      playCount: this.playCount,
      lastPlayedAt: this.lastPlayedAt,
      duration: this.duration,
      rating100: this.rating,
      imageCount: this.imageCount,
    });
  }
}
