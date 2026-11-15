/**
 * Taste profile: base profile from play history, and its blend with the learned overlay (spec 9.3-9.4,
 * AO:src/features/algorithm/profile.ts). A straight port of feed_profile.dart
 * (StashTV-Flutter/lib/features/feed/engine/feed_profile.dart, read-only reference, sha256 a46ea7c2...).
 *
 * Owner decisions behind the rules: D231 (likes single out what they were about; the history floor; the early
 * confirmation) and D235 (history users follow their plays more strongly).
 *
 * Conventions of this port:
 * - Imports: feed_constants.dart is constants.ts, feed_math.dart is math.ts, feed_models.dart is models.ts.
 * - Every Dart Map<String, double> is a JavaScript Map (insertion order kept, as in Dart). Every sum, max, cap and
 *   output map below iterates in the same order as the Dart: Map insertion order, list order, or index order.
 * - Dart `math.pow(b, 4)` and `math.pow(x, 8)` are pow4 / pow8 (repeated multiplication, plan section C6): equal to
 *   Dart within a relative 1e-12, identical in every browser. `math.exp` is exp from math.ts.
 * - Dart `math.max` / `math.min` on doubles are Math.max / Math.min: the same result for every value here, including
 *   NaN (both give NaN) and signed zeros (max(0.0, -0.0) is 0.0 in both).
 * - Dart `List.sort` is not stable (dual-pivot quicksort above 33 elements). The one sort here feeds prefix sums, so
 *   the order of equal keys changes the sums in the last bits; dartSort below is a port of the SDK's
 *   dart:_internal Sort (sdk lib/internal/sort.dart), so equal keys end in the same places as in Dart.
 */
import { FeedConstants } from "./constants";
import { clampNum, daysSince, exp, exponentialDecay, pow4, pow8 } from "./math";
import { AffinityProfile, LibraryShares, LikeAction, ProfileRow } from "./models";

/**
 * Build the base profile from played scenes.
 *
 * Each row with a parseable last-played date adds `0.5^(days/30)` to each of its tags, performers, and its studio
 * (keys as strings); rows with a missing or unparseable date add nothing. Each map is then divided by
 * `max(largest value, 1)` and clamped to 0..1.
 *
 * O(R x F) time and O(distinct keys) memory, where R <= 1000 profile rows and F is the tags + performers per row.
 */
export function buildBaseProfileFromData(rows: ReadonlyArray<ProfileRow>, nowMs: number): AffinityProfile {
  const tags = new Map<string, number>();
  const performers = new Map<string, number>();
  const studios = new Map<string, number>();
  for (const row of rows) {
    const last = row.lastPlayedAt;
    if (last === null || last.length === 0) continue;
    const days = daysSince(last, nowMs);
    if (days === null) continue;
    const w = exponentialDecay(days, FeedConstants.profileHalfLifeDays);
    // Dart `map.update('$id', (v) => v + w, ifAbsent: () => w)`: a new key is appended, an existing one keeps its
    // place. The ids are Dart ints, so '$id' is String(id).
    for (const id of row.tagIds) {
      const k = String(id);
      const v = tags.get(k);
      tags.set(k, v === undefined ? w : v + w);
    }
    for (const id of row.performerIds) {
      const k = String(id);
      const v = performers.get(k);
      performers.set(k, v === undefined ? w : v + w);
    }
    const sid = row.studioId;
    if (sid !== null) {
      const k = String(sid);
      const v = studios.get(k);
      studios.set(k, v === undefined ? w : v + w);
    }
  }
  _normalize(tags);
  _normalize(performers);
  _normalize(studios);
  return new AffinityProfile({
    tagAffinities: tags,
    performerAffinities: performers,
    studioAffinities: studios,
  });
}

function _normalize(map: Map<string, number>): void {
  if (map.size === 0) return;
  // Dart `map.values.reduce(math.max)`, in insertion order.
  let largest: number | undefined;
  for (const v of map.values()) largest = largest === undefined ? v : Math.max(largest, v);
  const divisor = Math.max(largest as number, 1.0);
  // Dart iterates `map.keys.toList()` and overwrites each value: the keys keep their places.
  for (const k of Array.from(map.keys())) {
    map.set(k, clampNum((map.get(k) as number) / divisor, 0, 1));
  }
}

/** Weight of the base profile in the blend: `0.3 + 0.7*exp(-n/1)`, where n is the deliberate interaction count (not finite -> 0). */
export function blendAlpha(feedInteractions: number): number {
  const n = Number.isFinite(feedInteractions) ? feedInteractions : 0.0;
  // Dart `-n / FeedConstants.blendInteractions` is a double division (n = 0 gives -0.0, and exp(-0.0) is 1).
  return 0.3 + 0.7 * exp(-n / FeedConstants.blendInteractions);
}

/**
 * For every key in base and overlay: `clamp(alpha*base + (1-alpha)*overlay, -1, 1)` with missing values read as 0.
 *
 * A performer or studio (not a tag) with a positive base value and an overlay that is absent or not negative also
 * keeps at least `(alpha + (1-alpha)*max(confirmed^2, early^2))*base`, where `confirmed` (0..1) says how much the
 * deliberate actions point where the play history already points (_confirmedByTags, _recall) and `early` is the same
 * judged against what the first few actions can reach (_earlyConfirmed). Without the base profile's performer and
 * studio lifts (AffinityProfile.performerLifts) nothing counts and there is no floor.
 *
 * The overlay is first reduced to what its likes single out (_singledOut).
 *
 * O(keys) time and memory.
 */
export function blendProfiles(
  base: AffinityProfile,
  overlay: AffinityProfile,
  feedInteractions: number,
): AffinityProfile {
  overlay = _singledOut(overlay, base.shares);
  const alpha = blendAlpha(feedInteractions);
  const confirmed = Math.max(
    _confirmedByTags(base.tagAffinities, overlay.tagAffinities),
    Math.max(
      _recall(base.performerAffinities, overlay.performerAffinities, base.performerLifts),
      _recall(base.studioAffinities, overlay.studioAffinities, base.studioLifts),
    ),
  );
  // Few actions cannot cover much of a history, so with one or two likes the coverage is judged against what that
  // many actions could cover.
  const early = _earlyConfirmed(
    base.tagAffinities,
    overlay.tagAffinities,
    base.shares.tags,
    overlay.evidence.actions.length,
  );
  const kept = alpha + (1 - alpha) * Math.max(confirmed * confirmed, early * early);
  return new AffinityProfile({
    tagAffinities: _blendMaps(base.tagAffinities, overlay.tagAffinities, alpha),
    performerAffinities: _blendMaps(base.performerAffinities, overlay.performerAffinities, alpha, kept),
    studioAffinities: _blendMaps(base.studioAffinities, overlay.studioAffinities, alpha, kept),
    historyShare: alpha,
  });
}

/**
 * The overlay with each positive value scaled by how far the recorded actions (LikeEvidence) single its entity out
 * (D231). Each class (tags, performers, studios) on its own, over the actions i (strength s_i) and their total W:
 *
 * 1. `r_e = max(0, c_e - W*share_e)`: how far the actions that carried e (summed strength c_e) go beyond its share
 *    of the library (LibraryShares); 0 for a value of 0 or less.
 * 2. Each action is explained by its strongest entity, `M_i = max r` over what it carried, and credits e with
 *    `s_i (r_e + s_i) / (M_i + s_i)`.
 * 3. `v_e` = that credit less what an entity of e's share would get by chance under the same rule
 *    (`share_e * sum s_i (r_e + s_i) / (max(M_i, r_e) + s_i)`), at least 0.
 * 4. The value is scaled by `v_e / L_e`, at most 1, where L_e is the credit-weighted mean, over the actions that
 *    credited e, of the largest v on the action (never under one action's strength).
 *
 * Values of 0 or less, entities no recorded action carried, and an overlay with no recorded action are left as they
 * are. O(A x E + S x A) time; memory O(A + entities).
 */
function _singledOut(overlay: AffinityProfile, shares: LibraryShares): AffinityProfile {
  const actions = overlay.evidence.actions;
  if (actions.length === 0) return overlay;
  return new AffinityProfile({
    tagAffinities: _singledClass(overlay.tagAffinities, actions, (a) => a.tags, shares.tags),
    performerAffinities: _singledClass(overlay.performerAffinities, actions, (a) => a.performers, shares.performers),
    // Dart `[?a.studio]`: the studio, or nothing.
    studioAffinities: _singledClass(
      overlay.studioAffinities,
      actions,
      (a) => (a.studio === null ? [] : [a.studio]),
      shares.studios,
      true,
    ),
    evidence: overlay.evidence,
  });
}

/**
 * _singledOut for one class. With oneEach (studios: one per item) an entity of the class cannot come along with
 * another one, so its chance is simply `share x W`.
 */
function _singledClass(
  values: Map<string, number>,
  actions: LikeAction[],
  idsOf: (a: LikeAction) => string[],
  shares: Map<string, number>,
  oneEach: boolean = false,
): Map<string, number> {
  const n = actions.length;
  // Entities as indexes, so the passes below are over plain lists.
  const index = new Map<string, number>();
  const names: string[] = [];
  const s: number[] = new Array<number>(n).fill(0);
  const on: number[][] = new Array<number[]>(n).fill([]);
  let total = 0.0;
  for (let i = 0; i < n; i++) {
    s[i] = actions[i].strength;
    total += s[i];
    const ids: number[] = [];
    for (const id of idsOf(actions[i])) {
      // Dart index.putIfAbsent(id, () { names.add(id); return names.length - 1; })
      let k = index.get(id);
      if (k === undefined) {
        names.push(id);
        k = names.length - 1;
        index.set(id, k);
      }
      if (!ids.includes(k)) ids.push(k);
    }
    on[i] = ids;
  }
  const count = names.length;
  const share: number[] = [];
  for (let k = 0; k < count; k++) {
    const v = shares.get(names[k]) ?? 0;
    share.push(Number.isFinite(v) ? clampNum(v, 0, 1) : 0.0);
  }
  // 1. Carried strength and the excess over chance.
  const carried: number[] = new Array<number>(count).fill(0);
  for (let i = 0; i < n; i++) {
    for (const k of on[i]) {
      carried[k] += s[i];
    }
  }
  const r: number[] = [];
  for (let k = 0; k < count; k++) {
    r.push((values.get(names[k]) ?? 0) <= 0 ? 0.0 : Math.max(0.0, carried[k] - total * share[k]));
  }
  // 2. Each action's strongest entity, and the credit it gives.
  const m: number[] = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    for (const k of on[i]) {
      if (r[k] > m[i]) m[i] = r[k];
    }
  }
  const credit: number[] = new Array<number>(count).fill(0);
  for (let i = 0; i < n; i++) {
    for (const k of on[i]) {
      credit[k] += (s[i] * (r[k] + s[i])) / (m[i] + s[i]);
    }
  }
  // 3. Less what its share would get by chance: per action, s when the entity would be its strongest, else
  // `r*a + b` with `a = s / (M + s)`, `b = s^2 / (M + s)`; summed by binary search over the actions sorted by M, so
  // each entity costs O(log n).
  const order: number[] = [];
  for (let i = 0; i < n; i++) order.push(i);
  // Dart `..sort((x, y) => m[x].compareTo(m[y]))`: the SDK's unstable sort with double.compareTo, ported below, so
  // actions with equal M are summed into sBelow / aAbove / bAbove in the same order as in Dart.
  dartSort(order, (x, y) => dartDoubleCompareTo(m[x], m[y]));
  const sortedM: number[] = order.map((i) => m[i]);
  const sBelow: number[] = new Array<number>(n + 1).fill(0);
  const aAbove: number[] = new Array<number>(n + 1).fill(0);
  const bAbove: number[] = new Array<number>(n + 1).fill(0);
  for (let j = 0; j < n; j++) {
    sBelow[j + 1] = sBelow[j] + s[order[j]];
  }
  for (let j = n - 1; j >= 0; j--) {
    const i = order[j];
    aAbove[j] = aAbove[j + 1] + s[i] / (m[i] + s[i]);
    bAbove[j] = bAbove[j + 1] + (s[i] * s[i]) / (m[i] + s[i]);
  }
  const v: number[] = new Array<number>(count).fill(0);
  for (let k = 0; k < count; k++) {
    let chance = 0.0;
    if (share[k] > 0) {
      if (oneEach) {
        chance = share[k] * total;
      } else {
        let lo = 0;
        let hi = n; // first action with M > r
        while (lo < hi) {
          // Dart `(lo + hi) >> 1` on ints; n <= 640 here (LikeEvidence.maxActions), far below 2^31.
          const mid = (lo + hi) >> 1;
          if (sortedM[mid] <= r[k]) {
            lo = mid + 1;
          } else {
            hi = mid;
          }
        }
        chance = share[k] * (sBelow[lo] + r[k] * aAbove[lo] + bAbove[lo]);
      }
    }
    v[k] = Math.max(0.0, credit[k] - chance);
  }
  // 4. Against the strongest entity of its own actions.
  const against: number[] = new Array<number>(count).fill(0);
  for (let i = 0; i < n; i++) {
    let top = s[i];
    for (const k of on[i]) {
      if (v[k] > top) top = v[k];
    }
    for (const k of on[i]) {
      against[k] += ((s[i] * (r[k] + s[i])) / (m[i] + s[i])) * top;
    }
  }
  // Dart map comprehension over values.entries: the same keys in the same order.
  const out = new Map<string, number>();
  for (const [key, o] of values) {
    const k = index.get(key);
    out.set(key, o <= 0 || k === undefined ? o : o * _ratio(v[k] * credit[k], against[k]));
  }
  return out;
}

/** part / whole in 0..1; 1 when that is not a number. */
function _ratio(part: number, whole: number): number {
  // Dart double division: 0/0 is NaN and x/0 is +-Infinity, both "not finite" -> 1, as in JavaScript.
  const q = part / whole;
  return Number.isFinite(q) ? clampNum(q, 0, 1) : 1;
}

/**
 * Share of the strongest base entries (weight `affinity^4`, so incidental ones count for almost nothing) that carry
 * a positive overlay (counted up to 1), 0..1; no base -> 0. With lifts (performers and studios), an entry also weighs
 * `lift - 1` (0..1; a missing lift reads as 1). Dart's optional named `lifts` is null when not given (tags).
 */
function _recall(
  base: Map<string, number>,
  overlay: Map<string, number>,
  lifts: Map<string, number> | null = null,
): number {
  let total = 0.0;
  let covered = 0.0;
  // Dart base.forEach, in insertion order (the order of the sums).
  for (const [key, b] of base) {
    if (b <= 0) continue;
    const w = pow4(b); // Dart math.pow(b, 4).toDouble()
    total += w;
    const o = overlay.get(key) ?? 0;
    if (o <= 0) continue;
    const telling = lifts === null ? 1.0 : clampNum((lifts.get(key) ?? 1) - 1, 0, 1);
    covered += w * telling * Math.min(o, 1.0);
  }
  return total === 0 ? 0 : covered / total;
}

/**
 * _recall of the tags times the share of the overlay's strongest tags (weight `overlay^8`) that are strong in the
 * history.
 */
function _confirmedByTags(base: Map<string, number>, overlay: Map<string, number>): number {
  let weight = 0.0;
  let strong = 0.0;
  // Dart overlay.forEach, in insertion order.
  for (const [key, o] of overlay) {
    if (o <= 0) continue;
    const w = pow8(Math.min(o, 1.0)); // Dart math.pow(math.min(o, 1.0), 8).toDouble()
    const b = base.get(key) ?? 0;
    weight += w;
    if (b > 0) strong += w * pow4(b); // Dart w * math.pow(b, 4)
  }
  // Dart left to right: (_recall * strong) / weight.
  return weight === 0 ? 0 : (_recall(base, overlay) * strong) / weight;
}

/**
 * What the first likes confirm of the history's tags: _recall times the share of the overlay's strong tags (weight
 * `overlay^8`) that are at least half as strong in the history as its strongest tag (tags on half the library or
 * more left out; the share is soft, `min(1, b / (0.5*top))`), judged against the coverage `actions` actions can
 * reach (`0.15` each). 0..1.
 */
function _earlyConfirmed(
  base: Map<string, number>,
  overlay: Map<string, number>,
  shares: Map<string, number>,
  actions: number,
): number {
  if (actions <= 0) return 0;
  // A tag on half the library or more says nothing about taste.
  const tells = (key: string): boolean => (shares.get(key) ?? 0) < 0.5;
  // Dart map comprehensions with a filter: the kept entries in their order.
  const fb = new Map<string, number>();
  for (const [k, v] of base) if (tells(k)) fb.set(k, v);
  base = fb;
  const fo = new Map<string, number>();
  for (const [k, v] of overlay) if (tells(k)) fo.set(k, v);
  overlay = fo;
  let top = 0.0;
  for (const b of base.values()) {
    if (b > top) top = b;
  }
  if (top <= 0) return 0;
  let weight = 0.0;
  let strong = 0.0;
  for (const [key, o] of overlay) {
    if (o <= 0) continue;
    const w = pow8(Math.min(o, 1.0)); // Dart math.pow(math.min(o, 1.0), 8).toDouble()
    weight += w;
    strong += w * Math.min(1.0, (base.get(key) ?? 0) / (0.5 * top));
  }
  if (weight === 0) return 0;
  // Dart `actions * 0.15`: int times double.
  const reach = actions * 0.15;
  // Dart left to right: ((_recall * strong) / weight) / reach.
  return Math.min(1.0, (_recall(base, overlay) * strong) / weight / reach);
}

/** floor is the share of a positive base value that stays while the overlay is absent or not negative (0 = no floor). */
function _blendMaps(
  base: Map<string, number>,
  overlay: Map<string, number>,
  alpha: number,
  floor: number = 0,
): Map<string, number> {
  const out = new Map<string, number>();
  // Dart `{...base.keys, ...overlay.keys}`: a LinkedHashSet, base keys first, then the overlay's new keys.
  const keys = new Set<string>(base.keys());
  for (const k of overlay.keys()) keys.add(k);
  for (const key of keys) {
    const b = base.get(key) ?? 0;
    const o = overlay.get(key) ?? 0;
    let v = alpha * b + (1 - alpha) * o;
    if (b > 0 && o >= 0) v = Math.max(v, floor * b);
    out.set(key, clampNum(v, -1, 1));
  }
  return out;
}

// ------------------------------------------------------------- Dart sort

/**
 * Dart `double.compareTo`: -0.0 sorts before 0.0, and NaN sorts after everything (equal to itself). The JavaScript
 * comparison operators treat -0.0 and 0.0 as equal and NaN as unordered, so this is written out.
 */
function dartDoubleCompareTo(a: number, b: number): number {
  if (a < b) return -1;
  if (a > b) return 1;
  if (a === b) {
    if (a === 0) {
      const an = Object.is(a, -0);
      const bn = Object.is(b, -0);
      if (an === bn) return 0;
      return an ? -1 : 1;
    }
    return 0;
  }
  // At least one is NaN.
  const aNaN = Number.isNaN(a);
  const bNaN = Number.isNaN(b);
  if (aNaN && bNaN) return 0;
  return aNaN ? 1 : -1;
}

/** Dart List.sort: dart:_internal Sort.sort (SDK lib/internal/sort.dart), ported line for line. */
export function dartSort<E>(a: E[], compare: (x: E, y: E) => number): void {
  _dartDoSort(a, 0, a.length - 1, compare);
}

const _INSERTION_SORT_THRESHOLD = 32;

function _dartDoSort<E>(a: E[], left: number, right: number, compare: (x: E, y: E) => number): void {
  if (right - left <= _INSERTION_SORT_THRESHOLD) {
    _dartInsertionSort(a, left, right, compare);
  } else {
    _dartDualPivotQuicksort(a, left, right, compare);
  }
}

function _dartInsertionSort<E>(a: E[], left: number, right: number, compare: (x: E, y: E) => number): void {
  for (let i = left + 1; i <= right; i++) {
    const el = a[i];
    let j = i;
    while (j > left && compare(a[j - 1], el) > 0) {
      a[j] = a[j - 1];
      j--;
    }
    a[j] = el;
  }
}

function _dartDualPivotQuicksort<E>(a: E[], left: number, right: number, compare: (x: E, y: E) => number): void {
  // Dart `~/` (truncating integer division) on non-negative ints: Math.floor of the quotient.
  const sixth = Math.floor((right - left + 1) / 6);
  const index1 = left + sixth;
  const index5 = right - sixth;
  const index3 = Math.floor((left + right) / 2); // The midpoint.
  const index2 = index3 - sixth;
  const index4 = index3 + sixth;

  let el1 = a[index1];
  let el2 = a[index2];
  let el3 = a[index3];
  let el4 = a[index4];
  let el5 = a[index5];

  // Sort the selected 5 elements using a sorting network.
  let t: E;
  if (compare(el1, el2) > 0) { t = el1; el1 = el2; el2 = t; }
  if (compare(el4, el5) > 0) { t = el4; el4 = el5; el5 = t; }
  if (compare(el1, el3) > 0) { t = el1; el1 = el3; el3 = t; }
  if (compare(el2, el3) > 0) { t = el2; el2 = el3; el3 = t; }
  if (compare(el1, el4) > 0) { t = el1; el1 = el4; el4 = t; }
  if (compare(el3, el4) > 0) { t = el3; el3 = el4; el4 = t; }
  if (compare(el2, el5) > 0) { t = el2; el2 = el5; el5 = t; }
  if (compare(el2, el3) > 0) { t = el2; el2 = el3; el3 = t; }
  if (compare(el4, el5) > 0) { t = el4; el4 = el5; el5 = t; }

  const pivot1 = el2;
  const pivot2 = el4;

  a[index1] = el1;
  a[index3] = el3;
  a[index5] = el5;

  a[index2] = a[left];
  a[index4] = a[right];

  let less = left + 1; // First element in the middle partition.
  let great = right - 1; // Last element in the middle partition.

  const pivotsAreEqual = compare(pivot1, pivot2) === 0;
  if (pivotsAreEqual) {
    const pivot = pivot1;
    for (let k = less; k <= great; k++) {
      const ak = a[k];
      let comp = compare(ak, pivot);
      if (comp === 0) continue;
      if (comp < 0) {
        if (k !== less) {
          a[k] = a[less];
          a[less] = ak;
        }
        less++;
      } else {
        for (;;) {
          comp = compare(a[great], pivot);
          if (comp > 0) {
            great--;
            continue;
          } else if (comp < 0) {
            // Triple exchange.
            a[k] = a[less];
            a[less++] = a[great];
            a[great--] = ak;
            break;
          } else {
            a[k] = a[great];
            a[great--] = ak;
            break;
          }
        }
      }
    }
  } else {
    for (let k = less; k <= great; k++) {
      const ak = a[k];
      const compPivot1 = compare(ak, pivot1);
      if (compPivot1 < 0) {
        if (k !== less) {
          a[k] = a[less];
          a[less] = ak;
        }
        less++;
      } else {
        const compPivot2 = compare(ak, pivot2);
        if (compPivot2 > 0) {
          for (;;) {
            let comp = compare(a[great], pivot2);
            if (comp > 0) {
              great--;
              if (great < k) break;
              continue;
            } else {
              comp = compare(a[great], pivot1);
              if (comp < 0) {
                a[k] = a[less];
                a[less++] = a[great];
                a[great--] = ak;
              } else {
                a[k] = a[great];
                a[great--] = ak;
              }
              break;
            }
          }
        }
      }
    }
  }

  // Move pivots into their final positions.
  a[left] = a[less - 1];
  a[less - 1] = pivot1;
  a[right] = a[great + 1];
  a[great + 1] = pivot2;

  _dartDoSort(a, left, less - 2, compare);
  _dartDoSort(a, great + 2, right, compare);

  if (pivotsAreEqual) {
    return;
  }

  if (less < index1 && great > index5) {
    while (compare(a[less], pivot1) === 0) {
      less++;
    }
    while (compare(a[great], pivot2) === 0) {
      great--;
    }
    for (let k = less; k <= great; k++) {
      const ak = a[k];
      const compPivot1 = compare(ak, pivot1);
      if (compPivot1 === 0) {
        if (k !== less) {
          a[k] = a[less];
          a[less] = ak;
        }
        less++;
      } else {
        const compPivot2 = compare(ak, pivot2);
        if (compPivot2 === 0) {
          for (;;) {
            let comp = compare(a[great], pivot2);
            if (comp === 0) {
              great--;
              if (great < k) break;
              continue;
            } else {
              comp = compare(a[great], pivot1);
              if (comp < 0) {
                a[k] = a[less];
                a[less++] = a[great];
                a[great--] = ak;
              } else {
                a[k] = a[great];
                a[great--] = ak;
              }
              break;
            }
          }
        }
      }
    }
    _dartDoSort(a, less, great, compare);
  } else {
    _dartDoSort(a, less, great, compare);
  }
}
