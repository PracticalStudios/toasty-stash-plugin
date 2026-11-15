/**
 * For you style library: a straight port of feed_styles.dart
 * (StashTV-Flutter/lib/features/feed/engine/feed_styles.dart, read-only reference).
 *
 * Imports of the Dart files: feed_knobs.dart is ported as src/engine/knobs.ts (the two files import each other; only
 * function bodies use the other file's names, so the cycle is safe). feed_math.dart is src/engine/math.ts.
 *
 * Dart's extension ForYouStyleLibrary on ForYouKnobs is ported as module functions. Each takes the knobs as its first
 * argument (self) and keeps the Dart name: ownOf(self, id), valuesOf(self, id), activeValues(self), and so on.
 */
import { clampNum, jsonDouble } from "./math";
import { isJsonObject, jget } from "./models";
import {
  ForYouKnobs,
  ForYouStyle,
  forYouPresets,
  forYouSlidersJson,
  forYouSlidersOf,
  forYouSameSliders,
  type ForYouPreset,
  type ForYouSliderValues,
} from "./knobs";

/** [p] as saved JSON. */
export function forYouPresetJson(p: ForYouPreset): Record<string, unknown> {
  return {
    discover: p.discover,
    sliders: forYouSlidersJson(p.sliders),
  };
}

/** A preset read back from forYouPresetJson (Dart: a non-Map gives Discover 50 and no sliders). */
export function forYouPresetOf(v: unknown): ForYouPreset {
  return {
    discover: clampNum(isJsonObject(v) ? (jsonDouble(jget(v, "discover")) ?? 50) : 50, 0, 100),
    sliders: forYouSlidersOf(isJsonObject(v) ? jget(v, "sliders") : null),
  };
}

/** Whether a and b are the same values. */
export function forYouSamePreset(a: ForYouPreset, b: ForYouPreset): boolean {
  return a.discover === b.discover && forYouSameSliders(a.sliders, b.sliders);
}

export interface ForYouOwnStyleInit {
  id: string;
  name?: string;
  discover?: number;
  sliders?: ForYouSliderValues;
}

/** One of the user's own styles: a name, Discover and the six sliders. */
export class ForYouOwnStyle {
  /** `own-<n>`; never reused. */
  readonly id: string;
  /** Empty for the style kept from the old "Custom" (the page calls it "My style" until renamed). */
  readonly name: string;
  readonly discover: number;
  readonly sliders: ForYouSliderValues;

  constructor(init: ForYouOwnStyleInit) {
    this.id = init.id;
    this.name = init.name ?? "";
    this.discover = init.discover ?? 50;
    this.sliders = init.sliders ?? new Map();
  }

  get values(): ForYouPreset {
    return { discover: this.discover, sliders: this.sliders };
  }

  toJson(): Record<string, unknown> {
    return {
      id: this.id,
      name: this.name,
      ...forYouPresetJson(this.values),
    };
  }

  static fromJson(v: unknown): ForYouOwnStyle | null {
    if (!isJsonObject(v) || typeof jget(v, "id") !== "string") return null;
    const p = forYouPresetOf(v);
    return new ForYouOwnStyle({
      id: jget(v, "id") as string,
      name: typeof jget(v, "name") === "string" ? (jget(v, "name") as string) : "",
      discover: p.discover,
      sliders: p.sliders,
    });
  }

  /** Dart copyWith({name, values}). */
  copyWith(patch: { name?: string; values?: ForYouPreset }): ForYouOwnStyle {
    return new ForYouOwnStyle({
      id: this.id,
      name: patch.name ?? this.name,
      discover: patch.values?.discover ?? this.discover,
      sliders: patch.values?.sliders ?? this.sliders,
    });
  }
}

/** The own style with id, or null. */
export function ownOf(self: ForYouKnobs, id: string): ForYouOwnStyle | null {
  for (const o of self.own) {
    if (o.id === id) return o;
  }
  return null;
}

/** Whether a style with id exists. */
export function hasStyle(self: ForYouKnobs, id: string): boolean {
  return ForYouStyle.builtInOf(id) !== null || ownOf(self, id) !== null;
}

/** Whether built-in s has an edit ("Edited"). */
export function isEdited(self: ForYouKnobs, s: ForYouStyle): boolean {
  return self.edited.has(s);
}

/**
 * The values style id ranks with: a built-in's edit or its default, an own style's; Balanced's for an unknown id.
 * (Dart: edited[b] ?? forYouPresets[b]!, ownOf(id)?.values ?? valuesOf(balanced).)
 */
export function valuesOf(self: ForYouKnobs, id: string): ForYouPreset {
  const b = ForYouStyle.builtInOf(id);
  if (b !== null) {
    const edit = self.edited.get(b);
    if (edit !== undefined) return edit;
    return forYouPresets.get(b) as ForYouPreset;
  }
  const o = ownOf(self, id);
  if (o !== null) return o.values;
  return valuesOf(self, ForYouStyle.balanced.key);
}

/** The active style's values. */
export function activeValues(self: ForYouKnobs): ForYouPreset {
  return valuesOf(self, self.activeId);
}

/** Makes id the active style (its values rank from now on). */
export function select(self: ForYouKnobs, id: string): ForYouKnobs {
  const b = ForYouStyle.builtInOf(id);
  if (b === null && ownOf(self, id) === null) return self;
  return self.copyWith({
    style: b ?? ForYouStyle.custom,
    ownId: b === null ? id : null,
    sliders: valuesOf(self, id).sliders,
  });
}

/**
 * Style id gets values. A built-in keeps them as an edit (none when they are its default again); an own style is
 * saved.
 */
export function withValues(self: ForYouKnobs, id: string, values: ForYouPreset): ForYouKnobs {
  const b = ForYouStyle.builtInOf(id);
  let k: ForYouKnobs;
  if (b !== null) {
    const e = new Map<ForYouStyle, ForYouPreset>(self.edited);
    if (forYouSamePreset(values, forYouPresets.get(b) as ForYouPreset)) {
      e.delete(b);
    } else {
      e.set(b, values);
    }
    k = self.copyWith({ edited: e });
  } else {
    if (ownOf(self, id) === null) return self;
    k = self.copyWith({
      own: self.own.map((o) => (o.id === id ? o.copyWith({ values }) : o)),
    });
  }
  return id === self.activeId ? k.copyWith({ sliders: values.sliders }) : k;
}

/** "Reset to default": built-in s goes back to its D77 values. */
export function resetBuiltIn(self: ForYouKnobs, s: ForYouStyle): ForYouKnobs {
  return withValues(self, s.key, forYouPresets.get(s) as ForYouPreset);
}

/** The id addOwn gives the next own style. */
export function nextOwnId(self: ForYouKnobs): string {
  return `own-${self.nextOwn}`;
}

/**
 * Adds an own style named name with values (at in the list, else last); select makes it active. Its id is nextOwnId.
 */
export function addOwn(
  self: ForYouKnobs,
  name: string,
  values: ForYouPreset,
  opts: { select?: boolean; at?: number | null } = {},
): ForYouKnobs {
  const o = new ForYouOwnStyle({
    id: nextOwnId(self),
    name,
    discover: values.discover,
    sliders: values.sliders,
  });
  const list = [...self.own];
  list.splice(clampNum(opts.at ?? self.own.length, 0, self.own.length), 0, o);
  const k = self.copyWith({ own: list, nextOwn: self.nextOwn + 1 });
  return opts.select ? select(k, o.id) : k;
}

/** Own style id is called name. */
export function renameOwn(self: ForYouKnobs, id: string, name: string): ForYouKnobs {
  return self.copyWith({
    own: self.own.map((o) => (o.id === id ? o.copyWith({ name }) : o)),
  });
}

/** Deletes own style id; if it was active, Balanced is. */
export function removeOwn(self: ForYouKnobs, id: string): ForYouKnobs {
  if (ownOf(self, id) === null) return self;
  const k = self.copyWith({ own: self.own.filter((o) => o.id !== id) });
  return id === self.activeId ? select(k, ForYouStyle.balanced.key) : k;
}

/** Undo of removeOwn: o back at at; select makes it active. */
export function restoreOwn(
  self: ForYouKnobs,
  o: ForYouOwnStyle,
  at: number,
  opts: { select?: boolean } = {},
): ForYouKnobs {
  if (ownOf(self, o.id) !== null) return self;
  const list = [...self.own];
  list.splice(clampNum(at, 0, self.own.length), 0, o);
  const k = self.copyWith({ own: list });
  return opts.select ? select(k, o.id) : k;
}
