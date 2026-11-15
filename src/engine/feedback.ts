/**
 * What the user tells For you directly (D76, D77), kept with the saved Feed state (per server, top-level keys the
 * add-on keeps untouched):
 *
 * - Never show: performers, studios and tags whose items never appear where For you ranks (Home, Reels, the Feed,
 *   Up next). It survives "Reset all", like the likes.
 * - More / Less like this: a strong like / meh on the item's performers, studio and tags; Less also hides the card.
 *   Each returns an undo record that puts the touched affinities back.
 * - Paused learning: while learning is paused a deliberate action (like, meh, More, Less, a real watch) is queued
 *   instead of moving the profile, and counts when learning resumes.
 *
 * Pure functions over the Feed state; O(item refs) per action, O(list) per Never show edit, O(queued) on resume
 * (<= pausedCap).
 *
 * A straight port of feed_feedback.dart (StashTV-Flutter/lib/features/feed/engine/feed_feedback.dart, read-only
 * reference, sha256 350821dc...). Imports: feed_constants.dart is constants.ts, feed_interactions.dart is
 * interactions.ts, feed_knobs.dart is knobs.ts, feed_models.dart is models.ts. feed_state.dart (E-05) is the
 * FeedAlgorithmStateShape declared in interactions.ts (see there).
 *
 * Conventions of this port:
 * - The state's extras are a Map (insertion order kept). Dart `{...extras, k: v}` is a copy of the Map with k set:
 *   an existing key keeps its place, a new one is appended, as in a Dart map literal.
 * - The values stored in extras are JSON-like values as Dart keeps them after jsonDecode: lists are arrays, maps are
 *   Maps (from dartJsonDecode) or plain objects (JSON.parse); every reader here accepts both.
 * - ForYouFeedbackUndo keeps its touched affinities as Maps (keys are tag, performer and studio ids). Its toJson gives
 *   plain objects built with orderedRecord, which jsJsonEncode writes in the Map's order, as Dart writes it; fromJson
 *   reads a Map (dartJsonDecode) in text order, or a plain object.
 */
import { FeedConstants } from "./constants";
import { clampInt53, jsonDouble, orderedRecord } from "./math";
import { ForYouLearning } from "./knobs";
import { AffinityProfile, FeedPost, FormatException, LikeAction, NamedRef, dartString, isJsonObject, jget, jsonEntries } from "./models";
import {
  FeedAlgorithmStateShape,
  FeedInteractionRecorder,
  InteractionOutcome,
  applyOverlayNudge,
  decayOverlay,
  learningOf,
} from "./interactions";

/** State key of the hidden cards (also the Feed's "Hide"). */
export const feedHiddenItemsKey: string = "hiddenItems";

/** State key of the Never show list. */
export const neverShowKey: string = "neverShow";

/** State keys of the More / Less like this items (kept as a record; they are not likes and never show in Liked). */
export const moreLikeThisKey: string = "moreLikeThis";
export const lessLikeThisKey: string = "lessLikeThis";

/** State key of the actions saved while learning was paused. */
export const pausedSignalsKey: string = "forYouPaused";

/** Most actions kept while paused (oldest dropped first). */
export const pausedCap: number = 200;

/** Most More / Less items remembered each. */
export const feedbackListCap: number = 500;

/** What a Never show entry is. */
export type NeverShowKind = "performer" | "studio" | "tag";
export const NeverShowKind = {
  performer: "performer" as NeverShowKind,
  studio: "studio" as NeverShowKind,
  tag: "tag" as NeverShowKind,
  values: ["performer", "studio", "tag"] as readonly NeverShowKind[],
} as const;

/** The Never show list: three lists of id + name, in the order added. */
export class NeverShowList {
  static readonly empty: NeverShowList = new NeverShowList();

  readonly performers: NamedRef[];
  readonly studios: NamedRef[];
  readonly tags: NamedRef[];

  // Dart `late final` sets: built on first use.
  private _pSet: Set<string> | null = null;
  private _sSet: Set<string> | null = null;
  private _tSet: Set<string> | null = null;

  constructor(init: { performers?: NamedRef[]; studios?: NamedRef[]; tags?: NamedRef[] } = {}) {
    this.performers = init.performers ?? [];
    this.studios = init.studios ?? [];
    this.tags = init.tags ?? [];
  }

  private get _p(): Set<string> {
    return (this._pSet ??= new Set<string>(this.performers.map((r) => r.id)));
  }

  private get _s(): Set<string> {
    return (this._sSet ??= new Set<string>(this.studios.map((r) => r.id)));
  }

  private get _t(): Set<string> {
    return (this._tSet ??= new Set<string>(this.tags.map((r) => r.id)));
  }

  get count(): number {
    return this.performers.length + this.studios.length + this.tags.length;
  }

  get isEmpty(): boolean {
    return this.count === 0;
  }

  of(kind: NeverShowKind): NamedRef[] {
    switch (kind) {
      case "performer":
        return this.performers;
      case "studio":
        return this.studios;
      case "tag":
        return this.tags;
    }
  }

  contains(kind: NeverShowKind, id: string): boolean {
    switch (kind) {
      case "performer":
        return this._p.has(id);
      case "studio":
        return this._s.has(id);
      case "tag":
        return this._t.has(id);
    }
  }

  /** Whether post has a listed performer, studio or tag. O(refs). */
  blocks(post: FeedPost): boolean {
    if (this.isEmpty) return false;
    for (const r of post.performers) {
      if (this._p.has(r.id)) return true;
    }
    const s = post.studio;
    if (s !== null && this._s.has(s.id)) return true;
    for (const r of post.tags) {
      if (this._t.has(r.id)) return true;
    }
    return false;
  }

  /** posts without the blocked ones (the same list when none is). */
  filter(posts: FeedPost[]): FeedPost[] {
    if (this.isEmpty) return posts;
    return posts.filter((p) => !this.blocks(p));
  }

  private _with(kind: NeverShowKind, list: NamedRef[]): NeverShowList {
    return new NeverShowList({
      performers: kind === NeverShowKind.performer ? list : this.performers,
      studios: kind === NeverShowKind.studio ? list : this.studios,
      tags: kind === NeverShowKind.tag ? list : this.tags,
    });
  }

  /** ref added (no change when it is listed). */
  add(kind: NeverShowKind, ref: NamedRef): NeverShowList {
    return this.contains(kind, ref.id) ? this : this._with(kind, [...this.of(kind), ref]);
  }

  /** The entry with id removed. */
  remove(kind: NeverShowKind, id: string): NeverShowList {
    return this._with(
      kind,
      this.of(kind).filter((r) => r.id !== id),
    );
  }

  toJson(): Record<string, unknown> {
    return {
      performers: this.performers.map((r) => r.toJson()),
      studios: this.studios.map((r) => r.toJson()),
      tags: this.tags.map((r) => r.toJson()),
    };
  }

  static fromJson(v: unknown): NeverShowList {
    if (!isJsonObject(v)) return NeverShowList.empty;
    const refs = (l: unknown): NamedRef[] => {
      if (!Array.isArray(l)) return [];
      const out: NamedRef[] = [];
      for (const e of l) {
        const r = NamedRef.fromJson(e);
        if (r !== null) out.push(r);
      }
      return out;
    };
    return new NeverShowList({
      performers: refs(jget(v, "performers")),
      studios: refs(jget(v, "studios")),
      tags: refs(jget(v, "tags")),
    });
  }

  /** The list saved in state. */
  static savedIn<S extends FeedAlgorithmStateShape<S>>(state: S): NeverShowList {
    return NeverShowList.fromJson(state.extras.get(neverShowKey));
  }
}

/** state with list as its Never show list. */
export function withNeverShow<S extends FeedAlgorithmStateShape<S>>(state: S, list: NeverShowList): S {
  const extras = new Map<string, unknown>(state.extras);
  extras.set(neverShowKey, list.toJson());
  return state.copyWith({ extras });
}

/** Dart `[for (e in v) ?e?.toString()]`: nulls skipped, the rest as text. */
function _keys(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const e of v) {
    // `?e?.toString()`: a null element (JSON null; undefined cannot come from JSON) is left out.
    if (e === null || e === undefined) continue;
    out.push(dartString(e));
  }
  return out;
}

/** The hidden card keys saved in state. */
export function hiddenItemsOf<S extends FeedAlgorithmStateShape<S>>(state: S): string[] {
  return _keys(state.extras.get(feedHiddenItemsKey));
}

// ---------------------------------------------------------------- paused

/** Actions saved while paused, oldest first. */
export function pausedSignalCount<S extends FeedAlgorithmStateShape<S>>(state: S): number {
  const raw = state.extras.get(pausedSignalsKey);
  return Array.isArray(raw) ? raw.length : 0;
}

/** state with a deliberate action on item of strength saved for later (learning paused). O(queued). */
export function queuePausedSignal<S extends FeedAlgorithmStateShape<S>>(
  state: S,
  item: FeedPost,
  strength: number,
): S {
  const raw = state.extras.get(pausedSignalsKey);
  const list: unknown[] = [...(Array.isArray(raw) ? raw : []), { post: item.light().toJson(), s: strength }];
  while (list.length > pausedCap) {
    list.shift(); // Dart list.removeAt(0)
  }
  const extras = new Map<string, unknown>(state.extras);
  extras.set(pausedSignalsKey, list);
  return state.copyWith({ extras });
}

/**
 * Learning resumed: every saved action nudges the learned profile now (at the current learning speed) and counts as
 * a deliberate interaction; one decay follows, as after any deliberate action. The queue is emptied.
 * O(queued x refs).
 */
export function drainPausedSignals<S extends FeedAlgorithmStateShape<S>>(state: S): S {
  const raw = state.extras.get(pausedSignalsKey);
  if (!Array.isArray(raw) || raw.length === 0) return state;
  const learn = learningOf(state.settings);
  let overlay: AffinityProfile = state.overlay;
  let n = 0;
  for (const e of raw as unknown[]) {
    if (!isJsonObject(e)) continue;
    const sv = jget(e, "s");
    // Dart `(e['s'] is num) ? (e['s'] as num).toDouble() : null`.
    const s: number | null = jsonDouble(sv); // also a BigInt (a decoded int beyond 2^53), as Dart's toDouble()
    if (s === null) continue;
    try {
      const post = FeedPost.fromJson(jget(e, "post"));
      overlay = applyOverlayNudge(overlay, post, ForYouLearning.scale(s, learn), { logged: true });
      n++;
    } catch (err) {
      // Dart `on FormatException { continue; }`: any other error propagates.
      if (err instanceof FormatException) continue;
      throw err;
    }
  }
  const extras = new Map<string, unknown>(state.extras);
  extras.delete(pausedSignalsKey);
  return state.copyWith({
    overlay: n > 0 ? decayOverlay(overlay) : overlay,
    feedInteractions: state.feedInteractions + n,
    extras,
  });
}

// ------------------------------------------------------- More / Less

/** More like this or Less like this. */
export type ForYouFeedbackKind = "more" | "less";
export const ForYouFeedbackKind = {
  more: "more" as ForYouFeedbackKind,
  less: "less" as ForYouFeedbackKind,
  values: ["more", "less"] as readonly ForYouFeedbackKind[],
} as const;

/** Strength of More like this (a full like) and Less like this (a strong meh: a meh is -0.25). */
export const moreLikeThisStrength: number = FeedConstants.likeMaxStrength;
export const lessLikeThisStrength: number = -FeedConstants.likeMaxStrength;

/** Map<String, double?> to a plain object that keeps the Map's order for jsJsonEncode (see orderedRecord in math.ts). */
function _nullableMapJson(m: Map<string, number | null>): Record<string, number | null> {
  return orderedRecord<number | null>(m);
}

/** What undoForYouFeedback needs to put an action back. */
export class ForYouFeedbackUndo {
  readonly kind: ForYouFeedbackKind;
  /** The item key. */
  readonly key: string;
  /** The touched affinities before the action (null: absent). */
  readonly tags: Map<string, number | null>;
  readonly performers: Map<string, number | null>;
  readonly studios: Map<string, number | null>;
  /** Deliberate interactions the action added. */
  readonly interactions: number;
  /** The action was saved for later (learning paused). */
  readonly queued: boolean;
  /** Less like this hid the card (it was not hidden before). */
  readonly hid: boolean;
  /** The overlay's action on this item before (null: none), so Undo puts back that action alone (D231). */
  readonly action: LikeAction | null;

  constructor(init: {
    kind: ForYouFeedbackKind;
    key: string;
    tags: Map<string, number | null>;
    performers: Map<string, number | null>;
    studios: Map<string, number | null>;
    interactions: number;
    queued: boolean;
    hid: boolean;
    action?: LikeAction | null;
  }) {
    this.kind = init.kind;
    this.key = init.key;
    this.tags = init.tags;
    this.performers = init.performers;
    this.studios = init.studios;
    this.interactions = init.interactions;
    this.queued = init.queued;
    this.hid = init.hid;
    this.action = init.action ?? null;
  }

  /** D242: kept with a queued Undo on the device. */
  toJson(): Record<string, unknown> {
    const out: Record<string, unknown> = {
      kind: this.kind,
      key: this.key,
      tags: _nullableMapJson(this.tags),
      performers: _nullableMapJson(this.performers),
      studios: _nullableMapJson(this.studios),
      interactions: this.interactions,
      queued: this.queued,
      hid: this.hid,
    };
    if (this.action !== null) out["action"] = this.action.toJson();
    return out;
  }

  /** Null when v is not a record toJson wrote. */
  static fromJson(v: unknown): ForYouFeedbackUndo | null {
    if (!isJsonObject(v) || typeof jget(v, "key") !== "string") return null;
    const kindName = jget(v, "kind");
    const kind = ForYouFeedbackKind.values.find((k) => k === kindName) ?? null;
    if (kind === null) return null;
    const values = (m: unknown): Map<string, number | null> => {
      const out = new Map<string, number | null>();
      if (isJsonObject(m)) {
        // A Map from dartJsonDecode keeps the text order; a plain object lists integer-like keys first, ascending.
        for (const [k, val] of jsonEntries(m)) {
          out.set(k, jsonDouble(val)); // also a BigInt (a decoded int beyond 2^53), as Dart's toDouble()
        }
      }
      return out;
    };
    const n = jget(v, "interactions");
    let interactions = 0;
    if (typeof n === "number" || typeof n === "bigint") {
      // Dart `n is num ? n.toInt() : 0` (feed_feedback.dart:303): truncates, throws UnsupportedError on NaN or Infinity,
      // and keeps an int beyond 2^53 (a BigInt from dartJsonDecode) which rule INT-LIMIT clamps at 2^53 - 1.
      if (typeof n === "number" && !Number.isFinite(n)) throw new Error(`Unsupported operation: ${n}.toInt()`);
      interactions = clampInt53(typeof n === "bigint" ? n : Math.trunc(n));
    }
    return new ForYouFeedbackUndo({
      kind,
      key: jget(v, "key") as string,
      tags: values(jget(v, "tags")),
      performers: values(jget(v, "performers")),
      studios: values(jget(v, "studios")),
      interactions,
      queued: jget(v, "queued") === true,
      hid: jget(v, "hid") === true,
      action: LikeAction.fromJson(jget(v, "action")),
    });
  }
}

function _capped(list: string[], key: string): string[] {
  const out: string[] = list.filter((k) => k !== key);
  out.push(key);
  return out.length > feedbackListCap ? out.slice(out.length - feedbackListCap) : out;
}

/**
 * More / Less like this on item (D76.4): the learned profile moves as for a full like / strong meh (at the learning
 * speed; queued while paused), the key is recorded, and Less hides the card. O(refs).
 */
export function applyForYouFeedback<S extends FeedAlgorithmStateShape<S>>(
  state: S,
  item: FeedPost,
  kind: ForYouFeedbackKind,
): { state: S; undo: ForYouFeedbackUndo } {
  const more = kind === ForYouFeedbackKind.more;
  // Dart `{for (id in ids) id: m[id]}`: a repeated id keeps its first place.
  const before = (m: Map<string, number>, ids: Iterable<string>): Map<string, number | null> => {
    const out = new Map<string, number | null>();
    for (const id of ids) out.set(id, m.get(id) ?? null);
    return out;
  };
  const o = state.overlay;
  const queuedBefore = pausedSignalCount(state);
  const out: InteractionOutcome<S> = new FeedInteractionRecorder().record(
    state,
    item,
    more ? moreLikeThisStrength : lessLikeThisStrength,
    { deliberate: true },
  );
  let next = out.state;
  const listKey = more ? moreLikeThisKey : lessLikeThisKey;
  const hidden = hiddenItemsOf(next);
  const hid = !more && !hidden.includes(item.key);
  const extras = new Map<string, unknown>(next.extras);
  extras.set(listKey, _capped(_keys(next.extras.get(listKey)), item.key));
  if (hid) extras.set(feedHiddenItemsKey, [...hidden, item.key]);
  next = next.copyWith({ extras });
  return {
    state: next,
    undo: new ForYouFeedbackUndo({
      kind,
      key: item.key,
      tags: before(
        o.tagAffinities,
        item.tags.map((r) => r.id),
      ),
      performers: before(
        o.performerAffinities,
        item.performers.map((r) => r.id),
      ),
      // Dart `<String>[?item.studio?.id]`.
      studios: before(o.studioAffinities, item.studio === null ? [] : [item.studio.id]),
      interactions: next.feedInteractions - state.feedInteractions,
      // At the cap (pausedCap queued) one more action drops the oldest, the count stays 200 and this is false, as
      // in Dart.
      queued: pausedSignalCount(next) > queuedBefore,
      hid,
      action: o.evidence.of(item.key),
    }),
  };
}

/**
 * Puts undo's action back: the touched affinities return to their values before it, its interaction and record
 * go, a hidden card shows again. O(refs + lists).
 */
export function undoForYouFeedback<S extends FeedAlgorithmStateShape<S>>(state: S, undo: ForYouFeedbackUndo): S {
  const restore = (m: Map<string, number>, b: Map<string, number | null>): Map<string, number> => {
    // Dart Map.of then remove / set: a restored key that is still there keeps its place, one that is gone is
    // appended.
    const out = new Map<string, number>(m);
    for (const [id, v] of b) {
      if (v === null) {
        out.delete(id);
      } else {
        out.set(id, v);
      }
    }
    return out;
  };

  const o = state.overlay;
  const extras = new Map<string, unknown>(state.extras);
  const listKey = undo.kind === ForYouFeedbackKind.more ? moreLikeThisKey : lessLikeThisKey;
  extras.set(
    listKey,
    _keys(extras.get(listKey)).filter((k) => k !== undo.key),
  );
  if (undo.hid) {
    extras.set(
      feedHiddenItemsKey,
      hiddenItemsOf(state).filter((k) => k !== undo.key),
    );
  }
  const pq = extras.get(pausedSignalsKey);
  if (undo.queued && Array.isArray(pq)) {
    const q: unknown[] = [...pq];
    for (let i = q.length - 1; i >= 0; i--) {
      const e = q[i];
      const post = isJsonObject(e) ? jget(e, "post") : null;
      // Dart `'${post['type']}-${post['id']}'`: string interpolation (a missing value prints "null").
      if (isJsonObject(post) && `${dartString(jget(post, "type") ?? null)}-${dartString(jget(post, "id") ?? null)}` === undo.key) {
        q.splice(i, 1);
        break;
      }
    }
    extras.set(pausedSignalsKey, q);
  }
  // Dart `.clamp(0, 1 << 31).toInt()` (feed_feedback.dart:431-433): Dart's `1 << 31` is the 64-bit int 2147483648.
  // JavaScript's `1 << 31` is a 32-bit -2147483648, so the bound is written as a number.
  const interactions = Math.min(Math.max(state.feedInteractions - undo.interactions, 0), 2147483648);
  return state.copyWith({
    overlay: undo.queued
      ? o
      : new AffinityProfile({
          tagAffinities: restore(o.tagAffinities, undo.tags),
          performerAffinities: restore(o.performerAffinities, undo.performers),
          studioAffinities: restore(o.studioAffinities, undo.studios),
          // Only this item's action goes back; the others, and the decay the action applied to them, stay as the
          // values do.
          evidence: o.evidence.restored(undo.key, undo.action),
        }),
    feedInteractions: interactions,
    extras,
  });
}
