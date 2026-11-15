/**
 * For you knobs: a straight port of feed_knobs.dart
 * (StashTV-Flutter/lib/features/feed/engine/feed_knobs.dart, read-only reference).
 *
 * Imports of the Dart files that are not in this piece:
 * - feed_math.dart is ported as src/engine/math.ts (clampNum, jsonInt, jsonDouble, jsRoundInt).
 * - feed_styles.dart is ported as src/engine/styles.ts. The two Dart files import each other; so do these two
 *   TypeScript files. Only function bodies use the other file's names, never top-level code, so the cycle is safe.
 *
 * Dart enums are classes with static instances (identity comparison, as in Dart). Dart's `name` is kept as `name`,
 * the saved key as `key`.
 *
 * Map iteration order (Dart LinkedHashMap, insertion order) is kept with JavaScript Map objects everywhere a Map is
 * iterated: forYouPresets (matchForYouStyle picks the first match), ForYouKnobs.edited, sliders.
 */
import { clampNum, dartIntTryParse, jsonDouble, jsonInt, jsRoundInt } from "./math";
import { isJsonObject, jget, jsonEntries } from "./models";
import type { FeedKnobsCodec } from "./settings";
import {
  ForYouOwnStyle,
  forYouPresetJson,
  forYouPresetOf,
  type ForYouOwnStyleInit,
} from "./styles";

/** The six sliders (D76.5), in the order the page lists them. `key` is the saved JSON key. */
export class ForYouSlider {
  static readonly favorites = new ForYouSlider("favorites", "fav");
  static readonly unwatched = new ForYouSlider("unwatched", "unw");
  static readonly recent = new ForYouSlider("recent", "rec");
  static readonly rating = new ForYouSlider("rating", "rat");
  static readonly popular = new ForYouSlider("popular", "pop");
  static readonly similar = new ForYouSlider("similar", "sim");
  static readonly values: readonly ForYouSlider[] = [
    ForYouSlider.favorites,
    ForYouSlider.unwatched,
    ForYouSlider.recent,
    ForYouSlider.rating,
    ForYouSlider.popular,
    ForYouSlider.similar,
  ];

  private constructor(
    readonly name: string,
    readonly key: string,
  ) {}

  static byKey(k: string): ForYouSlider | null {
    for (const s of ForYouSlider.values) {
      if (s.key === k) return s;
    }
    return null;
  }
}

/** A slider's five stops: Off, Less, Normal, More, Most. */
export abstract class ForYouStops {
  static readonly off: number = 0;
  static readonly less: number = 1;
  static readonly normal: number = 2;
  static readonly more: number = 3;
  static readonly most: number = 4;

  /** Stop -> multiplier of the slider's weight (x0 ... x2). */
  static readonly factors: readonly number[] = [0, 0.5, 1, 1.5, 2];

  static factor(stop: number): number {
    return ForYouStops.factors[clampNum(stop, 0, 4)];
  }
}

/** How fast For you learns: Paused, Slow, Normal, Fast, Very fast. */
export abstract class ForYouLearning {
  static readonly paused: number = 0;
  static readonly slow: number = 1;
  static readonly normal: number = 2;
  static readonly fast: number = 3;
  static readonly veryFast: number = 4;

  /** Stop -> multiplier of every interaction's strength (x0 ... x2). */
  static readonly factors: readonly number[] = [0, 0.5, 1, 1.5, 2];

  static factor(stop: number): number {
    return ForYouLearning.factors[clampNum(stop, 0, 4)];
  }

  /** The most a single action may move one affinity at Fast and Very fast (a full-strength like is 0.6 at Normal). */
  static readonly maxActionStrength: number = 0.6;

  /** strength scaled for learning stop stop; faster stops are capped at maxActionStrength per action. */
  static scale(strength: number, stop: number): number {
    const f = ForYouLearning.factor(stop);
    const v = strength * f;
    if (f <= 1) return v;
    return clampNum(v, -ForYouLearning.maxActionStrength, ForYouLearning.maxActionStrength);
  }
}

/** The styles (D77): the four built-ins, and custom: one of the user's own styles (D83.6). */
export class ForYouStyle {
  static readonly balanced = new ForYouStyle("balanced", "balanced");
  static readonly fresh = new ForYouStyle("fresh", "fresh");
  static readonly favorites = new ForYouStyle("favorites", "favorites");
  static readonly deepCuts = new ForYouStyle("deepCuts", "deep");
  static readonly custom = new ForYouStyle("custom", "custom");
  static readonly values: readonly ForYouStyle[] = [
    ForYouStyle.balanced,
    ForYouStyle.fresh,
    ForYouStyle.favorites,
    ForYouStyle.deepCuts,
    ForYouStyle.custom,
  ];
  /** The four built-in styles, in list order. */
  static readonly builtIns: readonly ForYouStyle[] = [
    ForYouStyle.balanced,
    ForYouStyle.fresh,
    ForYouStyle.favorites,
    ForYouStyle.deepCuts,
  ];

  private constructor(
    readonly name: string,
    readonly key: string,
  ) {}

  static parse(v: unknown): ForYouStyle {
    for (const s of ForYouStyle.values) {
      if (s.key === v) return s;
    }
    return ForYouStyle.balanced;
  }

  /** The built-in style with id id, or null (an own style's id). */
  static builtInOf(id: string): ForYouStyle | null {
    for (const s of ForYouStyle.builtIns) {
      if (s.key === id) return s;
    }
    return null;
  }
}

/** What a style sets: Discover (0-100) and the sliders it moves (the rest stay on Auto). */
export interface ForYouPreset {
  discover: number;
  sliders: ForYouSliderValues;
}

/** Slider values: stop 0-4, or absent for Auto. Dart Map<ForYouSlider, int>. */
export type ForYouSliderValues = Map<ForYouSlider, number>;

/** Dart `const Map<ForYouStyle, ForYouPreset> forYouPresets`; iteration order is the Dart literal order. */
export const forYouPresets: Map<ForYouStyle, ForYouPreset> = new Map<ForYouStyle, ForYouPreset>([
  [ForYouStyle.balanced, { discover: 50, sliders: new Map<ForYouSlider, number>() }],
  [
    ForYouStyle.fresh,
    {
      discover: 65,
      sliders: new Map<ForYouSlider, number>([
        [ForYouSlider.recent, ForYouStops.most],
        [ForYouSlider.unwatched, ForYouStops.more],
      ]),
    },
  ],
  [
    ForYouStyle.favorites,
    {
      discover: 25,
      sliders: new Map<ForYouSlider, number>([
        [ForYouSlider.favorites, ForYouStops.most],
        [ForYouSlider.rating, ForYouStops.more],
        [ForYouSlider.similar, ForYouStops.more],
      ]),
    },
  ],
  [
    ForYouStyle.deepCuts,
    {
      discover: 80,
      sliders: new Map<ForYouSlider, number>([
        [ForYouSlider.unwatched, ForYouStops.most],
        [ForYouSlider.recent, ForYouStops.less],
        [ForYouSlider.popular, ForYouStops.less],
        [ForYouSlider.similar, ForYouStops.less],
      ]),
    },
  ],
]);

/** [v] as saved JSON (every slider key; null = Auto). */
export function forYouSlidersJson(v: ForYouSliderValues): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const s of ForYouSlider.values) {
    out[s.key] = v.get(s) ?? null;
  }
  return out;
}

/** Slider values read back from forYouSlidersJson (Dart: a non-Map gives an empty map). */
export function forYouSlidersOf(v: unknown): ForYouSliderValues {
  const out: ForYouSliderValues = new Map<ForYouSlider, number>();
  if (!isJsonObject(v)) return out;
  for (const [k, value] of jsonEntries(v)) {
    const s = ForYouSlider.byKey(String(k));
    if (s === null) continue;
    // Dart feed_knobs.dart:161 `jsonInt(e.value) case final int stop` (an int; output stays an int, clamped 0..4 at :161).
    const stop = jsonInt(value);
    if (stop === null) continue;
    out.set(s, clampNum(stop, 0, 4));
  }
  return out;
}

/** Whether a and b hold the same stops (Dart: same length, and each entry of a equal in b). */
export function forYouSameSliders(a: ForYouSliderValues, b: ForYouSliderValues): boolean {
  if (a.size !== b.size) return false;
  for (const [key, value] of a) {
    if (b.get(key) !== value) return false;
  }
  return true;
}

export interface ForYouKnobsInit {
  style?: ForYouStyle;
  ownId?: string | null;
  sliders?: ForYouSliderValues;
  edited?: Map<ForYouStyle, ForYouPreset>;
  own?: ForYouOwnStyle[];
  nextOwn?: number;
  learning?: number;
  resumeLearning?: number;
}

/** Dart copyWith arguments: a key that is present (even as null) is "given"; an absent key keeps the value. */
export interface ForYouKnobsPatch {
  style?: ForYouStyle;
  ownId?: string | null;
  sliders?: ForYouSliderValues;
  edited?: Map<ForYouStyle, ForYouPreset>;
  own?: ForYouOwnStyle[];
  nextOwn?: number;
  learning?: number;
  resumeLearning?: number;
}

/**
 * The shared ranking knobs (D77 S1) and the style library (D83.6). sliders (and the settings' Discover) always hold
 * the active style's values; ranking reads only those.
 */
export class ForYouKnobs {
  /** Dart `static const ForYouKnobs defaults = ForYouKnobs();` */
  static readonly defaults: ForYouKnobs = new ForYouKnobs();

  readonly style: ForYouStyle;
  readonly ownId: string | null;
  readonly sliders: ForYouSliderValues;
  readonly edited: Map<ForYouStyle, ForYouPreset>;
  readonly own: ForYouOwnStyle[];
  readonly nextOwn: number;
  readonly learning: number;
  readonly resumeLearning: number;

  constructor(init: ForYouKnobsInit = {}) {
    this.style = init.style ?? ForYouStyle.balanced;
    this.ownId = init.ownId ?? null;
    this.sliders = init.sliders ?? new Map<ForYouSlider, number>();
    this.edited = init.edited ?? new Map<ForYouStyle, ForYouPreset>();
    this.own = init.own ?? [];
    this.nextOwn = init.nextOwn ?? 1;
    this.learning = init.learning ?? ForYouLearning.normal;
    this.resumeLearning = init.resumeLearning ?? ForYouLearning.normal;
  }

  get paused(): boolean {
    return this.learning === ForYouLearning.paused;
  }

  /** The stop of s, or null on Auto. */
  stopOf(s: ForYouSlider): number | null {
    return this.sliders.get(s) ?? null;
  }

  /** Sliders moved off Auto. */
  get changed(): number {
    return this.sliders.size;
  }

  /** The id of the active style: a built-in's key or an own style's id. */
  get activeId(): string {
    return this.style === ForYouStyle.custom ? (this.ownId ?? ForYouStyle.balanced.key) : this.style.key;
  }

  toJson(): Record<string, unknown> {
    const edited: Record<string, unknown> = {};
    for (const [st, p] of this.edited) {
      edited[st.key] = forYouPresetJson(p);
    }
    return {
      style: this.style.key,
      ownId: this.ownId,
      sliders: forYouSlidersJson(this.sliders),
      edited,
      own: this.own.map((o) => o.toJson()),
      nextOwn: this.nextOwn,
      learning: this.learning,
      resumeLearning: this.resumeLearning,
    };
  }

  /** Only what ranks: the active sliders, the active style's identity. */
  rankingJson(): Record<string, unknown> {
    return {
      style: this.style.key,
      ownId: this.ownId,
      sliders: forYouSlidersJson(this.sliders),
    };
  }

  /**
   * v is the saved For you object; discover is the saved Discover (settings saved before D83.6 keep their Custom as an
   * own style, "My style", still active; their last Custom values the same way, not active).
   */
  static fromJson(v: unknown, discover: number = 50): ForYouKnobs {
    if (!isJsonObject(v)) return ForYouKnobs.defaults;
    const learning = clampNum(jsonInt(jget(v, "learning")) ?? ForYouLearning.normal, 0, 4);
    const resume = clampNum(jsonInt(jget(v, "resumeLearning")) ?? ForYouLearning.normal, 1, 4);
    const ownJson = jget(v, "own");
    const own: ForYouOwnStyle[] = [];
    if (Array.isArray(ownJson)) {
      for (const o of ownJson) {
        const s = ForYouOwnStyle.fromJson(o);
        if (s !== null) own.push(s);
      }
    }
    const editedJson = jget(v, "edited");
    const edited = new Map<ForYouStyle, ForYouPreset>();
    if (isJsonObject(editedJson)) {
      for (const [key, value] of jsonEntries(editedJson)) {
        const st = ForYouStyle.parse(key);
        if (st !== ForYouStyle.custom && st.key === key) {
          edited.set(st, forYouPresetOf(value));
        }
      }
    }
    // Dart: int next = jsonInt(v['nextOwn']) ?? 1; then each own id "own-<n>" raises it past n.
    let next = jsonInt(jget(v, "nextOwn")) ?? 1;
    for (const o of own) {
      const n = dartIntTryParse(o.id.replace("own-", ""));
      if (n !== null && n >= next) next = n + 1;
    }
    const style = ForYouStyle.parse(jget(v, "style"));
    const sliders = forYouSlidersOf(jget(v, "sliders"));
    let ownId: string | null =
      style === ForYouStyle.custom && typeof jget(v, "ownId") === "string" ? (jget(v, "ownId") as string) : null;
    const last = jget(v, "lastCustom");
    if (style === ForYouStyle.custom && !own.some((o) => o.id === ownId)) {
      // The old "Custom" (or a lost own style): the values in use become "My style", still active.
      ownId = `own-${next}`;
      next++;
      own.push(new ForYouOwnStyle({ id: ownId, discover, sliders }));
    } else if ((ownJson === undefined || ownJson === null) && isJsonObject(last)) {
      // Saved before D83.6 with Custom values not in use.
      const init: ForYouOwnStyleInit = {
        id: `own-${next}`,
        discover: jsonDouble(jget(last, "discover")) ?? 50,
        sliders: forYouSlidersOf(jget(last, "sliders")),
      };
      next++;
      own.push(new ForYouOwnStyle(init));
    }
    return new ForYouKnobs({
      style,
      ownId: style === ForYouStyle.custom ? ownId : null,
      sliders,
      edited,
      own,
      nextOwn: next,
      learning,
      resumeLearning: resume,
    });
  }

  /** Dart copyWith: a key present in patch (even as null) is given; an absent key keeps this value. */
  copyWith(patch: ForYouKnobsPatch): ForYouKnobs {
    return new ForYouKnobs({
      style: patch.style ?? this.style,
      ownId: "ownId" in patch ? (patch.ownId ?? null) : this.ownId,
      sliders: patch.sliders ?? this.sliders,
      edited: patch.edited ?? this.edited,
      own: patch.own ?? this.own,
      nextOwn: patch.nextOwn ?? this.nextOwn,
      learning: patch.learning ?? this.learning,
      resumeLearning: patch.resumeLearning ?? this.resumeLearning,
    });
  }

  /**
   * Knobs migrated from the old advanced weights (0-100, 50 = x1; null = auto): Recency -> Recently added, Performer /
   * Tag / Studio -> Similar to what I like (their mean), each to the closest stop (0, 25, 50, 75, 100 are exactly x0 ...
   * x2). Nothing set -> all Auto; values of no built-in become "My style" (active).
   */
  static fromAdvanced(args: {
    performer?: number | null;
    tag?: number | null;
    studio?: number | null;
    recency?: number | null;
    discover: number;
  }): ForYouKnobs {
    const performer = args.performer ?? null;
    const tag = args.tag ?? null;
    const studio = args.studio ?? null;
    const recency = args.recency ?? null;
    const discover = args.discover;
    // Dart feed_knobs.dart:342 `jsRoundInt(clampNum(v, 0, 100) / 25)`: double division, then round to an int.
    const stop = (v: number): number => jsRoundInt(clampNum(v, 0, 100) / 25);
    // Dart: <double>[?performer, ?tag, ?studio]
    const similar: number[] = [];
    for (const x of [performer, tag, studio]) {
      if (x !== null) similar.push(x);
    }
    const s: ForYouSliderValues = new Map<ForYouSlider, number>();
    if (recency !== null) s.set(ForYouSlider.recent, stop(recency));
    if (similar.length > 0) {
      // Dart: similar.reduce((a, b) => a + b) / similar.length (left fold)
      const sum = similar.reduce((a, b) => a + b);
      s.set(ForYouSlider.similar, stop(sum / similar.length));
    }
    const style = matchForYouStyle(discover, s);
    if (style !== ForYouStyle.custom) {
      return new ForYouKnobs({ style, sliders: s });
    }
    return new ForYouKnobs({
      style,
      ownId: "own-1",
      sliders: s,
      own: [new ForYouOwnStyle({ id: "own-1", discover, sliders: s })],
      nextOwn: 2,
    });
  }
}

/** The style whose values are exactly discover and sliders, else Custom. */
export function matchForYouStyle(discover: number, sliders: ForYouSliderValues): ForYouStyle {
  for (const [style, preset] of forYouPresets) {
    if (preset.discover === discover && forYouSameSliders(preset.sliders, sliders)) {
      return style;
    }
  }
  return ForYouStyle.custom;
}

/** What Home's For you shows (D76.1): videos and / or galleries and the mix between them (percent videos). */
export class HomeForYouContent {
  static readonly defaults: HomeForYouContent = new HomeForYouContent();

  readonly videos: boolean;
  readonly galleries: boolean;
  /** Share of videos, 0-100, when both kinds are on. */
  readonly mix: number;

  constructor(init: { videos?: boolean; galleries?: boolean; mix?: number } = {}) {
    this.videos = init.videos ?? true;
    this.galleries = init.galleries ?? true;
    this.mix = init.mix ?? 50;
  }

  toJson(): Record<string, unknown> {
    return { videos: this.videos, galleries: this.galleries, mix: this.mix };
  }

  static fromJson(v: unknown): HomeForYouContent {
    if (!isJsonObject(v)) return HomeForYouContent.defaults;
    const videos = typeof jget(v, "videos") === "boolean" ? (jget(v, "videos") as boolean) : true;
    const galleries = typeof jget(v, "galleries") === "boolean" ? (jget(v, "galleries") as boolean) : true;
    return new HomeForYouContent({
      // Never both off.
      videos: videos || !galleries,
      galleries,
      // Dart feed_knobs.dart:422: mix is a double (50 when absent, so it saves as 50.0).
      mix: clampNum(jsonDouble(jget(v, "mix")) ?? 50, 0, 100),
    });
  }
}

/** The library facts Auto reads (each slider's automatic stop). */
export class ForYouAutoInputs {
  /** Favorite performers + studios + tags. */
  readonly favorites: number;
  /** Share of the library with a rating (index coverage). */
  readonly ratedShare: number;
  /** Share of the library played at least once. */
  readonly playedShare: number;
  /** Share of played scenes with an O-count. */
  readonly oCountShare: number;
  /** Likes and plays the profile knows. */
  readonly known: number;

  constructor(
    init: {
      favorites?: number;
      ratedShare?: number;
      playedShare?: number;
      oCountShare?: number;
      known?: number;
    } = {},
  ) {
    this.favorites = init.favorites ?? 0;
    this.ratedShare = init.ratedShare ?? 0;
    this.playedShare = init.playedShare ?? 0;
    this.oCountShare = init.oCountShare ?? 0;
    this.known = init.known ?? 0;
  }

  /** The stop Auto stands for on slider s (D77 table). */
  stopOf(s: ForYouSlider): number {
    if (s === ForYouSlider.favorites) return this.favorites > 0 ? ForYouStops.normal : ForYouStops.off;
    if (s === ForYouSlider.unwatched) return this.playedShare < 0.5 ? ForYouStops.less : ForYouStops.normal;
    if (s === ForYouSlider.recent) return ForYouStops.normal;
    if (s === ForYouSlider.rating) {
      return this.ratedShare < 0.1
        ? ForYouStops.off
        : this.ratedShare < 0.4
          ? ForYouStops.less
          : ForYouStops.normal;
    }
    if (s === ForYouSlider.popular) return this.oCountShare >= 0.2 ? ForYouStops.normal : ForYouStops.less;
    return ForYouStops.normal; // similar
  }
}

/** The multiplier slider s ranks with: the set stop, else Auto's. */
export function forYouSliderFactor(knobs: ForYouKnobs, s: ForYouSlider, auto: ForYouAutoInputs): number {
  return ForYouStops.factor(knobs.stopOf(s) ?? auto.stopOf(s));
}

/**
 * The object the settings port (settings.ts, FeedKnobsCodec) is given: the static members of feed_knobs.dart that
 * feed_settings.dart calls.
 */
export const feedKnobsCodec: FeedKnobsCodec = {
  forYouDefaults: ForYouKnobs.defaults,
  homeForYouDefaults: HomeForYouContent.defaults,
  forYouFromJson: (v: unknown, discover: number) => ForYouKnobs.fromJson(v, discover),
  forYouFromAdvanced: (args) => ForYouKnobs.fromAdvanced(args),
  homeForYouFromJson: (v: unknown) => HomeForYouContent.fromJson(v),
};
