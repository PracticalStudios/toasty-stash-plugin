/**
 * Feed settings: a straight port of feed_settings.dart
 * (StashTV-Flutter/lib/features/feed/engine/feed_settings.dart, read-only reference, sha256 cfbf743e...).
 *
 * Imports of the Dart file that are not in this piece:
 * - feed_knobs.dart (ForYouKnobs, HomeForYouContent) is knobs.ts; its classes are imported here as types only (no
 *   run-time import, so no cycle), and FeedSettings.forYou / homeForYou are the real classes. The static members Dart calls (ForYouKnobs.defaults, ForYouKnobs.fromJson, ForYouKnobs.fromAdvanced,
 *   HomeForYouContent.defaults, HomeForYouContent.fromJson) are passed in as a FeedKnobsCodec. Dart's static calls
 *   become calls on that codec. Every function that needs them takes the codec as its last parameter.
 * - feed_math.dart is ported as src/engine/math.ts (jsonDouble, jsonInt).
 *
 * Other conventions:
 * - Dart copyWith "not given" is "key not present" (AdvancedWeights) or "null/undefined" (FeedSettings), as in Dart.
 * - Dart Map<String, Object?> extras are JavaScript Map instances (insertion order kept, as in Dart). toJson writes
 *   them with orderedRecord (math.ts), so jsJsonEncode keeps their order; fromJson accepts a plain object or a Map.
 * - Dart int and double are both number. Whole doubles print as integers in jsJsonEncode, as in Dart's jsJsonEncode.
 */
import { FeedConstants } from "./constants";
import { isJsonObject, jget, jsonEntries } from "./models";
import { jsonDouble, jsonInt, orderedRecord } from "./math";
import type { ForYouKnobs, HomeForYouContent } from "./knobs";

// The real classes of knobs.ts. A type-only import creates no run-time import (knobs.ts imports this file for its
// FeedKnobsCodec type, so the two files already refer to each other; neither loads the other at run time).
export type { ForYouKnobs, HomeForYouContent };

/** The static members of feed_knobs.dart that feed_settings.dart calls, passed in by the caller. */
export interface FeedKnobsCodec {
  /** ForYouKnobs.defaults */
  readonly forYouDefaults: ForYouKnobs;
  /** HomeForYouContent.defaults */
  readonly homeForYouDefaults: HomeForYouContent;
  /** ForYouKnobs.fromJson(v, discover: discover) */
  forYouFromJson(v: unknown, discover: number): ForYouKnobs;
  /** ForYouKnobs.fromAdvanced(performer:, tag:, studio:, recency:, discover:) */
  forYouFromAdvanced(args: {
    performer: number | null;
    tag: number | null;
    studio: number | null;
    recency: number | null;
    discover: number;
  }): ForYouKnobs;
  /** HomeForYouContent.fromJson(v) */
  homeForYouFromJson(v: unknown): HomeForYouContent;
}

/** Which item types the feed shows. */
export type FeedFilterMode = "all" | "scenes" | "galleries";
export const FeedFilterMode = {
  all: "all" as FeedFilterMode,
  scenes: "scenes" as FeedFilterMode,
  galleries: "galleries" as FeedFilterMode,
} as const;

/** Dart FeedFilterMode.parse. */
export function feedFilterModeParse(v: unknown): FeedFilterMode {
  switch (v) {
    case "scenes":
      return "scenes";
    case "galleries":
      return "galleries";
    default:
      return "all";
  }
}

/** Dart AdvancedWeights._known. */
const ADVANCED_KNOWN_KEYS = new Set<string>(["performer", "tag", "studio", "recency"]);

export interface AdvancedWeightsInit {
  performer?: number | null;
  tag?: number | null;
  studio?: number | null;
  recency?: number | null;
  extras?: Map<string, unknown>;
}

export interface AdvancedWeightsPatch {
  performer?: number | null;
  tag?: number | null;
  studio?: number | null;
  recency?: number | null;
  extras?: Map<string, unknown>;
}

/**
 * Optional per-signal slider overrides, 0 to 100 (50 = no change); null means "auto". Freshness has no override.
 */
export class AdvancedWeights {
  readonly performer: number | null;
  readonly tag: number | null;
  readonly studio: number | null;
  readonly recency: number | null;
  /** Keys this version does not know, kept so a save does not lose them. */
  readonly extras: Map<string, unknown>;

  constructor(init: AdvancedWeightsInit = {}) {
    this.performer = init.performer ?? null;
    this.tag = init.tag ?? null;
    this.studio = init.studio ?? null;
    this.recency = init.recency ?? null;
    this.extras = init.extras ?? new Map<string, unknown>();
  }

  /**
   * Dart copyWith. A field is replaced when the patch has that key (its value may be null), as Dart's `_unset`
   * sentinel does; otherwise it keeps its value.
   */
  copyWith(patch: AdvancedWeightsPatch = {}): AdvancedWeights {
    const has = (k: keyof AdvancedWeightsPatch): boolean => Object.prototype.hasOwnProperty.call(patch, k);
    return new AdvancedWeights({
      performer: has("performer") ? (patch.performer ?? null) : this.performer,
      tag: has("tag") ? (patch.tag ?? null) : this.tag,
      studio: has("studio") ? (patch.studio ?? null) : this.studio,
      recency: has("recency") ? (patch.recency ?? null) : this.recency,
      extras: patch.extras ?? this.extras,
    });
  }

  toJson(): Record<string, unknown> {
    // Known keys first, then the extras in their Map order (a plain object would list integer-like extras first).
    return orderedRecord<unknown>([
      ["performer", this.performer],
      ["tag", this.tag],
      ["studio", this.studio],
      ["recency", this.recency],
      ...this.extras,
    ]);
  }

  static fromJson(v: unknown): AdvancedWeights {
    if (!isJsonObject(v)) return new AdvancedWeights();
    const extras = new Map<string, unknown>();
    for (const [k, val] of jsonEntries(v)) {
      if (!ADVANCED_KNOWN_KEYS.has(k)) extras.set(k, val);
    }
    return new AdvancedWeights({
      performer: jsonDouble(jget(v, "performer")),
      tag: jsonDouble(jget(v, "tag")),
      studio: jsonDouble(jget(v, "studio")),
      recency: jsonDouble(jget(v, "recency")),
      extras,
    });
  }
}

/** Keys FeedSettings reads by name (Dart FeedSettings._known; the grid-size marker is one of them). */
const GRID_SIZE_VERSION_KEY = "gridSizeVersion";
const SETTINGS_KNOWN_KEYS = new Set<string>([
  "discoverVsFamiliar",
  "sceneMix",
  "galleryMix",
  "advancedWeights",
  "maxRecentlyShown",
  "zoom",
  "filterMode",
  "sortValue",
  "galleryMinImages",
  "volume",
  "playbackSpeed",
  "theaterSlideshowDelay",
  "theaterFullRes",
  "theaterSortBy",
  "theaterSortDir",
  "gridSize",
  GRID_SIZE_VERSION_KEY,
  "forYou",
  "homeForYou",
]);

export interface FeedSettingsInit {
  discoverVsFamiliar: number;
  sceneMix: number;
  galleryMix: number;
  advancedWeights: AdvancedWeights;
  maxRecentlyShown: number;
  zoom: number;
  filterMode: FeedFilterMode;
  sortValue: string;
  galleryMinImages: number;
  volume: number;
  playbackSpeed: number;
  theaterSlideshowDelay: number;
  theaterFullRes: boolean;
  theaterSortBy: string;
  theaterSortDir: string;
  gridSize: number;
  forYou: ForYouKnobs;
  homeForYou: HomeForYouContent;
  extras?: Map<string, unknown>;
}

export interface FeedSettingsPatch {
  discoverVsFamiliar?: number;
  sceneMix?: number;
  galleryMix?: number;
  advancedWeights?: AdvancedWeights;
  maxRecentlyShown?: number;
  filterMode?: FeedFilterMode;
  sortValue?: string;
  galleryMinImages?: number;
  forYou?: ForYouKnobs;
  homeForYou?: HomeForYouContent;
}

/** User settings. Missing keys in saved JSON take the defaults (FeedSettings.defaults). */
export class FeedSettings {
  /** Marks saved settings whose grid size went through the D99 r1 P2-4 migration. */
  static readonly gridSizeVersion: number = 1;

  /** 0 = more of what I like, 100 = more surprises. */
  readonly discoverVsFamiliar: number;
  readonly sceneMix: number;
  readonly galleryMix: number;
  readonly advancedWeights: AdvancedWeights;
  readonly maxRecentlyShown: number;
  readonly zoom: number;
  readonly filterMode: FeedFilterMode;
  readonly sortValue: string;
  readonly galleryMinImages: number;
  readonly volume: number;
  readonly playbackSpeed: number;
  readonly theaterSlideshowDelay: number;
  readonly theaterFullRes: boolean;
  readonly theaterSortBy: string;
  readonly theaterSortDir: string;
  readonly gridSize: number;
  /** The shared "For you" knobs (D77): style, sliders, learning speed. */
  readonly forYou: ForYouKnobs;
  /** What Home's For you shows (D76.1). */
  readonly homeForYou: HomeForYouContent;
  /** Unknown keys, kept across load and save. */
  readonly extras: Map<string, unknown>;

  constructor(init: FeedSettingsInit) {
    this.discoverVsFamiliar = init.discoverVsFamiliar;
    this.sceneMix = init.sceneMix;
    this.galleryMix = init.galleryMix;
    this.advancedWeights = init.advancedWeights;
    this.maxRecentlyShown = init.maxRecentlyShown;
    this.zoom = init.zoom;
    this.filterMode = init.filterMode;
    this.sortValue = init.sortValue;
    this.galleryMinImages = init.galleryMinImages;
    this.volume = init.volume;
    this.playbackSpeed = init.playbackSpeed;
    this.theaterSlideshowDelay = init.theaterSlideshowDelay;
    this.theaterFullRes = init.theaterFullRes;
    this.theaterSortBy = init.theaterSortBy;
    this.theaterSortDir = init.theaterSortDir;
    this.gridSize = init.gridSize;
    this.forYou = init.forYou;
    this.homeForYou = init.homeForYou;
    this.extras = init.extras ?? new Map<string, unknown>();
  }

  /** Dart FeedSettings.defaults (const FeedSettings()). */
  static defaults(knobs: FeedKnobsCodec): FeedSettings {
    return new FeedSettings({
      discoverVsFamiliar: 50,
      sceneMix: 50,
      galleryMix: 50,
      advancedWeights: new AdvancedWeights(),
      maxRecentlyShown: FeedConstants.maxRecentlyShownDefault,
      zoom: 600,
      filterMode: "all",
      sortValue: "smart",
      galleryMinImages: FeedConstants.defaultGalleryMinImages,
      volume: 0.1,
      playbackSpeed: 1,
      theaterSlideshowDelay: 5,
      theaterFullRes: false,
      theaterSortBy: "path",
      theaterSortDir: "asc",
      // 0: "by device" (D99.6A). A size the user picked is kept as picked.
      gridSize: 0,
      forYou: knobs.forYouDefaults,
      homeForYou: knobs.homeForYouDefaults,
      extras: new Map<string, unknown>(),
    });
  }

  toJson(): Record<string, unknown> {
    return orderedRecord<unknown>([
      ["discoverVsFamiliar", this.discoverVsFamiliar],
      ["sceneMix", this.sceneMix],
      ["galleryMix", this.galleryMix],
      ["advancedWeights", this.advancedWeights.toJson()],
      ["maxRecentlyShown", this.maxRecentlyShown],
      ["zoom", this.zoom],
      ["filterMode", this.filterMode],
      ["sortValue", this.sortValue],
      ["galleryMinImages", this.galleryMinImages],
      ["volume", this.volume],
      ["playbackSpeed", this.playbackSpeed],
      ["theaterSlideshowDelay", this.theaterSlideshowDelay],
      ["theaterFullRes", this.theaterFullRes],
      ["theaterSortBy", this.theaterSortBy],
      ["theaterSortDir", this.theaterSortDir],
      ["gridSize", this.gridSize],
      // D99 r1 P2-4: the one-time grid-size migration has run.
      [GRID_SIZE_VERSION_KEY, FeedSettings.gridSizeVersion],
      ["forYou", this.forYou.toJson()],
      ["homeForYou", this.homeForYou.toJson()],
      // Dart `...extras` at the end of the map literal, in the extras' Map order.
      ...this.extras,
    ]);
  }

  /** Dart _gridSizeOf: a 9 saved before the D99 migration is the old default, not a pick: it becomes 0, once. */
  private static gridSizeOf(v: Map<string, unknown> | Record<string, unknown>): number {
    const stored = jsonInt(jget(v, "gridSize"));
    if (stored === null) return 0; // Dart: defaults.gridSize (0)
    const migrated = jsonInt(jget(v, GRID_SIZE_VERSION_KEY)) === FeedSettings.gridSizeVersion;
    return !migrated && stored === 9 ? 0 : stored;
  }

  static fromJson(v: unknown, knobs: FeedKnobsCodec): FeedSettings {
    if (!isJsonObject(v)) return FeedSettings.defaults(knobs);
    const d = FeedSettings.defaults(knobs);
    const str = (k: string, fallback: string): string => {
      const s = jget(v, k);
      return typeof s === "string" ? s : fallback;
    };
    const has = (k: string): boolean => (v instanceof Map ? v.has(k) : Object.prototype.hasOwnProperty.call(v, k));
    const discover = jsonDouble(jget(v, "discoverVsFamiliar")) ?? d.discoverVsFamiliar;
    const advanced = has("advancedWeights") ? AdvancedWeights.fromJson(jget(v, "advancedWeights")) : d.advancedWeights;
    const extras = new Map<string, unknown>();
    for (const [k, val] of jsonEntries(v)) {
      if (!SETTINGS_KNOWN_KEYS.has(k)) extras.set(k, val);
    }
    return new FeedSettings({
      discoverVsFamiliar: discover,
      sceneMix: jsonDouble(jget(v, "sceneMix")) ?? d.sceneMix,
      galleryMix: jsonDouble(jget(v, "galleryMix")) ?? d.galleryMix,
      advancedWeights: advanced,
      maxRecentlyShown: jsonInt(jget(v, "maxRecentlyShown")) ?? d.maxRecentlyShown,
      zoom: jsonDouble(jget(v, "zoom")) ?? d.zoom,
      filterMode: has("filterMode") ? feedFilterModeParse(jget(v, "filterMode")) : d.filterMode,
      sortValue: str("sortValue", d.sortValue),
      galleryMinImages: jsonInt(jget(v, "galleryMinImages")) ?? d.galleryMinImages,
      volume: jsonDouble(jget(v, "volume")) ?? d.volume,
      playbackSpeed: jsonDouble(jget(v, "playbackSpeed")) ?? d.playbackSpeed,
      theaterSlideshowDelay: jsonDouble(jget(v, "theaterSlideshowDelay")) ?? d.theaterSlideshowDelay,
      theaterFullRes: typeof jget(v, "theaterFullRes") === "boolean" ? (jget(v, "theaterFullRes") as boolean) : d.theaterFullRes,
      theaterSortBy: str("theaterSortBy", d.theaterSortBy),
      theaterSortDir: str("theaterSortDir", d.theaterSortDir),
      gridSize: FeedSettings.gridSizeOf(v),
      // Saved before D77: the old advanced weights become the closest slider stops (or Auto).
      forYou: has("forYou")
        ? knobs.forYouFromJson(jget(v, "forYou"), discover)
        : knobs.forYouFromAdvanced({
            performer: advanced.performer,
            tag: advanced.tag,
            studio: advanced.studio,
            recency: advanced.recency,
            discover,
          }),
      // Dart v['homeForYou'] is null when the key is absent.
      homeForYou: knobs.homeForYouFromJson(jget(v, "homeForYou") ?? null),
      extras,
    });
  }

  /** Dart `{...settings, ...partial}`: the keys in partial replace these settings' values. */
  merge(partial: Record<string, unknown> | Map<string, unknown>, knobs: FeedKnobsCodec): FeedSettings {
    // Dart `{...this.toJson(), ...partial}`: this settings' entries in their order, then partial's (a key already
    // there keeps its place and takes the new value).
    const merged = new Map<string, unknown>(jsonEntries(this.toJson()));
    for (const [k, val] of jsonEntries(partial)) merged.set(k, val);
    return FeedSettings.fromJson(merged, knobs);
  }

  copyWith(patch: FeedSettingsPatch = {}): FeedSettings {
    return new FeedSettings({
      discoverVsFamiliar: patch.discoverVsFamiliar ?? this.discoverVsFamiliar,
      sceneMix: patch.sceneMix ?? this.sceneMix,
      galleryMix: patch.galleryMix ?? this.galleryMix,
      advancedWeights: patch.advancedWeights ?? this.advancedWeights,
      maxRecentlyShown: patch.maxRecentlyShown ?? this.maxRecentlyShown,
      zoom: this.zoom,
      filterMode: patch.filterMode ?? this.filterMode,
      sortValue: patch.sortValue ?? this.sortValue,
      galleryMinImages: patch.galleryMinImages ?? this.galleryMinImages,
      volume: this.volume,
      playbackSpeed: this.playbackSpeed,
      theaterSlideshowDelay: this.theaterSlideshowDelay,
      theaterFullRes: this.theaterFullRes,
      theaterSortBy: this.theaterSortBy,
      theaterSortDir: this.theaterSortDir,
      gridSize: this.gridSize,
      forYou: patch.forYou ?? this.forYou,
      homeForYou: patch.homeForYou ?? this.homeForYou,
      extras: this.extras,
    });
  }

  /** History cap used when committing pages: maxRecentlyShown || 500. */
  get historyCap(): number {
    return this.maxRecentlyShown !== 0 ? this.maxRecentlyShown : FeedConstants.maxRecentlyShownDefault;
  }
}
