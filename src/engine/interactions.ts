/**
 * Interaction signals and learning (spec 10.1-10.2, AO:src/features/algorithm/engine.ts:284-405,
 * AO:src/features/feed/FeedPage.tsx:359-398). A straight port of feed_interactions.dart
 * (StashTV-Flutter/lib/features/feed/engine/feed_interactions.dart, read-only reference, sha256 090054ed...).
 *
 * Imports of the Dart file:
 * - feed_constants.dart is constants.ts, feed_knobs.dart is knobs.ts, feed_models.dart is models.ts,
 *   feed_profile.dart is profile.ts, feed_feedback.dart is feedback.ts.
 * - feed_state.dart (FeedAlgorithmState) belongs to piece E-05 and does not exist yet. The members this file and
 *   feedback.ts use are declared below as FeedAlgorithmStateShape<S>; every function is generic in the state type S
 *   and returns the caller's own state type from S.copyWith. E-05's FeedAlgorithmState must satisfy it (E-INT may
 *   replace the shape with `import type { FeedAlgorithmState } from "./state"`).
 *
 * Conventions: Dart Map<String, double> is a JavaScript Map (insertion order kept); Dart named parameters are an
 * options object; Dart enums are string unions with a const object of their values.
 */
import { FeedConstants } from "./constants";
import { ForYouLearning } from "./knobs";
import { AffinityProfile, FeedPost, LikeAction, LikeEvidence } from "./models";
import { blendProfiles } from "./profile";
import { FeedSettings } from "./settings";
import { queuePausedSignal } from "./feedback";
import type { FeedAlgorithmState, FeedAlgorithmStatePatch } from "./api";

// defined in feed_state.dart, owned by piece E-05: the members of FeedAlgorithmState that E-04 uses.
export interface FeedAlgorithmStateShape<S> {
  /** Learned affinities (-1..1) nudged by interactions. */
  readonly overlay: AffinityProfile;
  /** Deliberate interaction count; drives the blend and the random share. */
  readonly feedInteractions: number;
  readonly likedItems: readonly string[];
  readonly mehItems: readonly string[];
  readonly settings: FeedSettings;
  /** Top-level keys this version does not know, kept across load/save (Dart Map<String, Object?>, insertion order). */
  readonly extras: ReadonlyMap<string, unknown>;
  /** Dart copyWith: a field not given (undefined) keeps its value. */
  copyWith(patch: FeedAlgorithmStatePatch): S;
}

/** Dart `state.settings.forYou.learning`. */
export function learningOf(settings: FeedSettings): number {
  return settings.forYou.learning;
}

/**
 * One overlay nudge: its strength and whether it is deliberate (a like, a meh, a watch of >= 25%, or a gallery
 * browse on lightbox close).
 */
export class InteractionSignal {
  readonly strength: number;
  readonly deliberate: boolean;

  constructor(strength: number, opts: { deliberate?: boolean } = {}) {
    this.strength = strength;
    this.deliberate = opts.deliberate ?? false;
  }

  /** Dart operator == (Dart double == : NaN is not equal to itself, 0.0 equals -0.0, as JavaScript ===). */
  equals(other: unknown): boolean {
    return (
      other instanceof InteractionSignal && other.strength === this.strength && other.deliberate === this.deliberate
    );
  }

  toString(): string {
    return `InteractionSignal(${this.strength}, deliberate: ${this.deliberate})`;
  }
}

/** The signal table of spec 10.1. */
export abstract class InteractionSignals {
  /**
   * A card left the screen (or the page closed).
   *
   * maxWatchFraction is the largest watched fraction reported for the card, or null when it was never played.
   * Played with a fraction > 0 -> the watch signal; played with 0 -> no signal. Never played: dwell < 3000 ms ->
   * -0.05; dwell > 10000 ms -> +0.02; otherwise no signal. All dwell signals are passive.
   */
  static cardExit(args: { dwellMs: number; maxWatchFraction?: number | null }): InteractionSignal | null {
    const maxWatchFraction = args.maxWatchFraction ?? null;
    if (maxWatchFraction !== null) return InteractionSignals.watch(maxWatchFraction);
    if (args.dwellMs < FeedConstants.scrollPastThresholdMs) {
      return new InteractionSignal(FeedConstants.scrollPastStrength);
    }
    if (args.dwellMs > FeedConstants.lingerThresholdMs) {
      return new InteractionSignal(FeedConstants.lingerStrength);
    }
    return null;
  }

  /**
   * Watch progress p: `max(0.02, 0.15 x p)`, deliberate when p >= 0.25; p <= 0 (or NaN) -> no signal. Also used for
   * the flush of pending watch progress when the page closes.
   */
  static watch(fraction: number): InteractionSignal | null {
    if (!(fraction > 0)) return null;
    return new InteractionSignal(
      Math.max(FeedConstants.watchMinStrength, FeedConstants.watchStrengthPerFraction * fraction),
      { deliberate: fraction >= FeedConstants.meaningfulWatchPct },
    );
  }

  /**
   * Like strength `0.5 + 0.1 x clamp(engagement, 0, 1)`, where engagement is that card's largest watched fraction
   * (galleries: null -> 0) (AO:src/features/feed/LikeButton.tsx:44-49).
   */
  static likeStrength(engagement: number | null): number {
    const eng = engagement === null ? 0.0 : Math.min(1.0, Math.max(0.0, engagement));
    // Kept as Dart writes it: (0.6 - 0.5) is 0.09999999999999998 in doubles.
    return (
      FeedConstants.likeBaseStrength + (FeedConstants.likeMaxStrength - FeedConstants.likeBaseStrength) * eng
    );
  }

  /** Meh strength. */
  static readonly mehStrength: number = FeedConstants.mehStrength;

  /** A gallery image was opened in the lightbox: +0.05, passive. */
  static readonly lightboxOpened: InteractionSignal = new InteractionSignal(FeedConstants.lightboxOpenStrength);

  /**
   * The lightbox closed after browsed images (starts at 1, +1 per image change):
   * `0.15 x min(browsed, imageCount) / max(imageCount, 1)`, deliberate; a ratio of 0 -> no signal.
   */
  static lightboxClosed(args: { browsed: number; imageCount: number }): InteractionSignal | null {
    // Dart int / int is a double division (feed_interactions.dart:96).
    const ratio = Math.min(args.browsed, args.imageCount) / Math.max(args.imageCount, 1);
    if (!(ratio > 0)) return null;
    return new InteractionSignal(FeedConstants.lightboxBrowseStrength * ratio, { deliberate: true });
  }
}

/** Non-finite -> 0, else clamp to -1..1 (engine.ts:371-374). */
export function clampAffinity(v: number): number {
  return Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0;
}

/**
 * Add strength to the overlay entry of each tag, performer, and the studio of item, clamping each to -1..1. Maps are
 * unbounded, as in the add-on.
 *
 * With logged (a deliberate action), a positive strength also records the action in the overlay's LikeEvidence (one
 * per item, D231), and a negative one takes its own amount off the item's action; the action goes when what is left
 * is under overlayPruneBelow, so a Less removes a like.
 */
export function applyOverlayNudge(
  overlay: AffinityProfile,
  item: FeedPost,
  strength: number,
  opts: { logged?: boolean } = {},
): AffinityProfile {
  const logged = opts.logged ?? false;
  // Dart Map.of: copies in insertion order; setting an existing key keeps its place, a new key is appended.
  const tags = new Map<string, number>(overlay.tagAffinities);
  const performers = new Map<string, number>(overlay.performerAffinities);
  const studios = new Map<string, number>(overlay.studioAffinities);
  for (const t of item.tags) {
    tags.set(t.id, clampAffinity((tags.get(t.id) ?? 0) + strength));
  }
  for (const p of item.performers) {
    performers.set(p.id, clampAffinity((performers.get(p.id) ?? 0) + strength));
  }
  const s = item.studio;
  if (s !== null) studios.set(s.id, clampAffinity((studios.get(s.id) ?? 0) + strength));
  let evidence = overlay.evidence;
  if (logged && Number.isFinite(strength)) {
    if (strength > 0) {
      evidence = evidence.withAction(LikeAction.of(item, strength));
    } else if (strength < 0) {
      // A meh lowers the item's action by its own amount; a Less removes it.
      const had = evidence.of(item.key);
      const left = had === null ? 0.0 : had.strength + strength;
      evidence =
        left >= FeedConstants.overlayPruneBelow
          ? evidence.restored(item.key, (had as LikeAction).withStrength(left))
          : evidence.without(item.key);
    }
  }
  return new AffinityProfile({
    tagAffinities: tags,
    performerAffinities: performers,
    studioAffinities: studios,
    evidence,
  });
}

/**
 * Multiply every overlay value by 0.99 and drop entries whose size is below 0.001 (engine.ts:356-363). The overlay's
 * LikeEvidence decays with it, so an old like fades from both alike.
 */
export function decayOverlay(overlay: AffinityProfile): AffinityProfile {
  const decay = (m: Map<string, number>): Map<string, number> => {
    const out = new Map<string, number>();
    for (const [k, v] of m) {
      const d = v * FeedConstants.overlayDecay;
      if (Math.abs(d) >= FeedConstants.overlayPruneBelow) out.set(k, d);
    }
    return out;
  };

  const actions: LikeAction[] = [];
  for (const a of overlay.evidence.actions) {
    const d = a.strength * FeedConstants.overlayDecay;
    if (d >= FeedConstants.overlayPruneBelow) actions.push(a.withStrength(d));
  }
  return new AffinityProfile({
    tagAffinities: decay(overlay.tagAffinities),
    performerAffinities: decay(overlay.performerAffinities),
    studioAffinities: decay(overlay.studioAffinities),
    evidence: actions.length === 0 ? LikeEvidence.none : new LikeEvidence({ actions }),
  });
}

/** How the host should save after a state change. */
export type FeedSaveRequest = "debounced" | "immediate";
export const FeedSaveRequest = {
  /** Arm (or keep) the single 30 s save timer. */
  debounced: "debounced" as FeedSaveRequest,
  /** Save now and cancel the timer (like / meh). */
  immediate: "immediate" as FeedSaveRequest,
  values: ["debounced", "immediate"] as readonly FeedSaveRequest[],
} as const;

/** Result of recording an interaction. */
export class InteractionOutcome<S = FeedAlgorithmState> {
  readonly state: S;
  /** True when the overlay was decayed and the profile re-blended. */
  readonly reblended: boolean;
  /** The new blended profile when reblended and a base profile was given. */
  readonly blendedProfile: AffinityProfile | null;
  readonly save: FeedSaveRequest;

  constructor(init: { state: S; reblended: boolean; save: FeedSaveRequest; blendedProfile?: AffinityProfile | null }) {
    this.state = init.state;
    this.reblended = init.reblended;
    this.save = init.save;
    this.blendedProfile = init.blendedProfile ?? null;
  }
}

/** Which reaction list a deliberate reaction changes. */
export type ReactionList = "liked" | "meh";
export const ReactionList = {
  liked: "liked" as ReactionList,
  meh: "meh" as ReactionList,
  values: ["liked", "meh"] as readonly ReactionList[],
} as const;

/**
 * The pure state change of FeedInteractionRecorder.record (the one implementation; record() calls it). Learning
 * paused: a deliberate step with a non-zero strength is queued for later (queuePausedSignal), anything else leaves the
 * state unchanged, and reblend is ignored. Otherwise: the strength is scaled by the learning speed, the overlay is
 * nudged (logged = deliberate), a deliberate step adds 1 interaction, and when reblend is true the overlay is decayed.
 * The decay is the only state effect of a re-blend; the blended profile is session memory the caller recomputes.
 */
export function applyInteractionStep<S extends FeedAlgorithmStateShape<S> = FeedAlgorithmState>(
  state: S,
  item: FeedPost,
  strength: number,
  opts: { deliberate: boolean; reblend: boolean },
): S {
  const { deliberate, reblend } = opts;
  const learn = learningOf(state.settings);
  if (learn === ForYouLearning.paused) {
    // Dart `strength != 0`: NaN != 0 is true, as in JavaScript.
    return deliberate && strength !== 0 ? queuePausedSignal(state, item, strength) : state;
  }
  const scaled = ForYouLearning.scale(strength, learn);
  let overlay = applyOverlayNudge(state.overlay, item, scaled, { logged: deliberate });
  const interactions = state.feedInteractions + (deliberate ? 1 : 0);
  if (reblend) overlay = decayOverlay(overlay);
  return state.copyWith({ overlay, feedInteractions: interactions });
}

/**
 * Learns from interactions. Holds the passive-nudge counter for one app session (the add-on keeps it in a module
 * variable), so create one per session.
 */
export class FeedInteractionRecorder {
  private _passiveSinceReblend: number = 0;

  /** Passive nudges since the last re-blend. */
  get passiveSinceReblend(): number {
    return this._passiveSinceReblend;
  }

  /**
   * Record one interaction (engine.ts:284-348):
   * 1. nudge the overlay for the item's tags, performers and studio;
   * 2. deliberate -> interactions + 1;
   * 3. re-blend when deliberate or on the 20th passive nudge (the counter resets on every re-blend);
   * 4. on re-blend, decay the overlay and blend it with baseProfile (when given) using the new count;
   * 5. ask for a debounced save.
   *
   * The strength is first scaled by the learning speed (D77); while learning is paused nothing of this happens and
   * a deliberate action is saved for later (queuePausedSignal).
   */
  record<S extends FeedAlgorithmStateShape<S>>(
    state: S,
    item: FeedPost,
    strength: number,
    opts: { deliberate?: boolean; baseProfile?: AffinityProfile | null } = {},
  ): InteractionOutcome<S> {
    const deliberate = opts.deliberate ?? false;
    const baseProfile = opts.baseProfile ?? null;
    // D77 learning speed: every strength is scaled (x0 ... x2, one action capped at Fast / Very fast). Paused: the
    // profile stays frozen and a deliberate action is saved to count when learning resumes.
    const learn = learningOf(state.settings);
    if (learn === ForYouLearning.paused) {
      return new InteractionOutcome<S>({
        state: applyInteractionStep(state, item, strength, { deliberate, reblend: false }),
        reblended: false,
        save: FeedSaveRequest.debounced,
      });
    }
    let reblend = deliberate;
    // Dart `!deliberate && ++_passiveSinceReblend >= 20`: the counter moves only for a passive nudge (short-circuit).
    // A Dart int; it resets at 20, so it never comes near any integer limit.
    if (!deliberate && ++this._passiveSinceReblend >= FeedConstants.passiveReblendEvery) {
      reblend = true;
    }
    if (reblend) this._passiveSinceReblend = 0;
    const next = applyInteractionStep(state, item, strength, { deliberate, reblend });
    return new InteractionOutcome<S>({
      state: next,
      reblended: reblend,
      blendedProfile: reblend && baseProfile !== null ? blendProfiles(baseProfile, next.overlay, next.feedInteractions) : null,
      save: FeedSaveRequest.debounced,
    });
  }

  /**
   * Like or meh (engine.ts:383-405): when add, record a deliberate interaction; then add the key to (or remove it
   * from) the list and ask for an immediate save. Removal carries no signal. Lists are unbounded, as in the add-on.
   */
  applyDeliberateReaction<S extends FeedAlgorithmStateShape<S>>(
    state: S,
    args: {
      itemKey: string;
      item: FeedPost;
      strength: number;
      list: ReactionList;
      add: boolean;
      baseProfile?: AffinityProfile | null;
    },
  ): InteractionOutcome<S> {
    let next = state;
    let reblended = false;
    let blended: AffinityProfile | null = null;
    if (args.add) {
      const o = this.record(state, args.item, args.strength, {
        deliberate: true,
        baseProfile: args.baseProfile ?? null,
      });
      next = o.state;
      reblended = o.reblended;
      blended = o.blendedProfile;
    }
    const current = args.list === ReactionList.liked ? next.likedItems : next.mehItems;
    const updated: string[] = args.add ? [...current, args.itemKey] : current.filter((k) => k !== args.itemKey);
    next = args.list === ReactionList.liked ? next.copyWith({ likedItems: updated }) : next.copyWith({ mehItems: updated });
    return new InteractionOutcome<S>({
      state: next,
      reblended,
      blendedProfile: blended,
      save: FeedSaveRequest.immediate,
    });
  }
}
