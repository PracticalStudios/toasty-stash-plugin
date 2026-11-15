/**
 * Feed ranking constants: a straight port of feed_constants.dart
 * (StashTV-Flutter/lib/features/feed/engine/feed_constants.dart, read-only reference, sha256 13cb3e00...).
 * Every value is copied exactly as the Dart writes it. Dart int and double are both `number` here.
 * The Dart doc comments that cite the add-on (AO:...) are kept in short form.
 */

export class FeedConstants {
  /** Persisted state schema version. */
  static readonly stateVersion: number = 3;

  /** H: how many shown item keys are remembered to avoid repeats. */
  static readonly maxRecentlyShownDefault: number = 500;

  /** Half-life, in days, of a play's weight in the base profile. */
  static readonly profileHalfLifeDays: number = 30;

  /** Half-life, in days, of the "recently added" signal. */
  static readonly recencyHalfLifeDays: number = 90;

  /** Half-life, in days, of play fatigue. */
  static readonly fatigueHalfLifeDays: number = 14;

  /** A card that leaves the screen before this many ms counts as scrolled past. */
  static readonly scrollPastThresholdMs: number = 3000;

  /** Overlay nudge for a scroll-past. */
  static readonly scrollPastStrength: number = -0.05;

  /** A card seen strictly longer than this (never played) counts as a linger. */
  static readonly lingerThresholdMs: number = 10000;

  /** Overlay nudge for a linger. */
  static readonly lingerStrength: number = 0.02;

  /** Lowest and highest floor for the share of random picks. */
  static readonly randomFloorMin: number = 0.10;
  static readonly randomFloorMax: number = 0.30;

  /** How fast random picks give way to ranked picks as interactions grow. */
  static readonly convergenceRate: number = 0.5;

  /** Deliberate interactions over which the learned overlay takes its share of the blended profile. */
  static readonly blendInteractions: number = 1;

  /** How much the softmax temperature grows over the Discover slider. */
  static readonly temperatureSpan: number = 0.15;

  /** Like strength range; the like is scaled by how much of the card was watched. */
  static readonly likeBaseStrength: number = 0.5;
  static readonly likeMaxStrength: number = 0.6;

  /** The smallest share of the library's scenes at which a tag, performer or studio is listed in LibraryShares. */
  static readonly libraryShareFloor: number = 0.002;

  /** Meh strength. */
  static readonly mehStrength: number = -0.25;

  /** A watch of at least this fraction counts as deliberate. */
  static readonly meaningfulWatchPct: number = 0.25;

  /** Watch nudge = max(minimum, perFraction * fraction). */
  static readonly watchMinStrength: number = 0.02;
  static readonly watchStrengthPerFraction: number = 0.15;

  /** Gallery lightbox nudges. */
  static readonly lightboxOpenStrength: number = 0.05;
  static readonly lightboxBrowseStrength: number = 0.15;

  /** Every overlay value is multiplied by this on each re-blend. */
  static readonly overlayDecay: number = 0.99;

  /** Overlay entries whose size falls below this after decay are dropped. */
  static readonly overlayPruneBelow: number = 0.001;

  /** K: items per feed page. */
  static readonly candidatePageSize: number = 40;

  /** C: candidates scored per page. */
  static readonly candidatePoolSize: number = 384;

  /** Page size for the non-ranked sorts. */
  static readonly queryPageSize: number = 40;

  /** Passive nudges between re-blends. */
  static readonly passiveReblendEvery: number = 20;

  /** Single save timer length after the first unsaved change. */
  static readonly saveDebounceMs: number = 30000;

  /** Interval save while visible. */
  static readonly periodicSaveMs: number = 300000;

  /** Candidate pool fetch size and refill threshold. */
  static readonly poolFetchSize: number = 600;
  static readonly poolRefillThreshold: number = 400;

  /** Extra server pages allowed when filling a filtered pool. */
  static readonly maxPoolTopups: number = 2;

  /** Diversity pass: W, and the performer/studio and tag limits. */
  static readonly diversityWindow: number = 5;
  static readonly diversityMaxSame: number = 2;
  static readonly diversityTagMaxSame: number = 3;

  /** Saved first-paint pages: hard age limit, reuse age, and the interaction count that regenerates them. */
  static readonly coldCacheMaxAgeMs: number = 7 * 24 * 60 * 60 * 1000;
  static readonly coldCacheRefreshAgeMs: number = 60 * 60 * 1000;
  static readonly profileDriftThreshold: number = 3;

  /** Instant (device-local) first-paint cache age limit and storage key. */
  static readonly instantCacheMaxAgeMs: number = 7 * 24 * 60 * 60 * 1000;
  static readonly instantCacheKey: string = "stashFeed.instantCache";

  /** Saved state key. */
  static readonly stateKey: string = "algorithmState";

  /** Galleries with fewer images are dropped from ranking. */
  static readonly defaultGalleryMinImages: number = 5;

  /** Session seeds are drawn from [0, this). */
  static readonly sessionSeedRange: number = 100000000;

  static readonly msPerDay: number = 86400000;
}
