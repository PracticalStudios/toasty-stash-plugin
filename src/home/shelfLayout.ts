/**
 * HM-04A: the shelf placement of the Home "For you" list, a pure function. A line-for-line port of
 * StashTV-Flutter/lib/features/home/domain/foryou_shelves.dart (read-only reference; D45.2, D203, D208).
 *
 * Pure: no clock, no random source, no state; the inputs are never changed (every row array is a new frozen array).
 * Dart integers are plain JavaScript numbers here (every value is a small whole number: list positions, counts and
 * columns; rule INT-LIMIT of src/engine/math.ts is not reached). Dart's `~/` on non-negative ints is Math.floor; Dart's
 * `double.floor()` throws on NaN and Infinity, and `gridColumnsFor` does the same with `floorInt` below (the message
 * is Dart's, as `jsRoundInt` in src/engine/math.ts does).
 *
 * Differences from the Dart file, all inputs-only:
 *   - Dart's `BrowseKind` enum is the string union of ./api; "gallery" is the only kind that goes to shelves.
 *   - Dart's `columns`, `firstPage` and the band numbers are `int`; here a non-integer (or NaN) throws a RangeError
 *     instead of drifting through the arithmetic; a band must have 1 <= min <= max. (The app can never pass these.)
 *   - `shelfBandFor` takes the content area's width and height as numbers (the app passes a Size).
 *   - `gridColumnsFor` is the desktop form of MediaGridLayout.resolve (see its comment).
 * The constants and types are declared in ./api too (the interface file); a test compares the two copies.
 */

import type { BrowseKind, ForYouLayoutInput, ForYouRow, ForYouShelfBand } from "./api";

/** ForYouShelfBand.phone / tabletPortrait / tabletLandscape (foryou_shelves.dart lines 87, 90, 93). */
export const FOR_YOU_SHELF_BANDS = {
  phone: { min: 3, max: 6 },
  tabletPortrait: { min: 4, max: 7 },
  tabletLandscape: { min: 5, max: 9 },
} as const satisfies Readonly<Record<string, ForYouShelfBand>>;

/** ForYouShelfRules constants (foryou_shelves.dart lines 155-177). */
export const FOR_YOU_SHELF_RULES = {
  phoneEvery: 4, rowsBetween: 3, minSets: 3, fewBelow: 6, maxSets: 6, targetSets: 4, laterFlushAt: 5,
} as const;

/** WindowBreakpoints.medium (app/shell/window_class.dart line 10): below this shortest side is a phone. */
const WINDOW_MEDIUM_PX = 600;
/** The card grid's minimum card width and gap on desktop (src/core/tokens.css --ts-grid-min-card 320 px, --ts-card-gap 12 px)
 *  and its most columns (UI-COMPONENTS.md, "Grid": a 320 px minimum card width since the approved prototype's round 4, at most 5 columns). */
const GRID_MIN_CARD_PX = 320;
const GRID_GAP_PX = 12;
const GRID_MAX_COLUMNS = 5;

function requireInt(name: string, v: number): void {
  if (!Number.isInteger(v)) throw new RangeError(`layoutForYou: ${name} must be an integer, got ${v}`);
}

function requireBand(band: ForYouShelfBand): void {
  requireInt("band.min", band.min);
  requireInt("band.max", band.max);
  if (band.min < 1 || band.max < band.min) {
    throw new RangeError(`layoutForYou: band must have 1 <= min <= max, got ${band.min}-${band.max}`);
  }
}

/** Dart `double.floor()` as an int: throws Dart's message for NaN and plus or minus Infinity. */
function floorInt(x: number): number {
  if (!Number.isFinite(x)) throw new Error(`Unsupported operation: ${x}.floor()`);
  return Math.floor(x);
}

/**
 * ForYouShelfBand.of (lines 99-103): shortest side under 600 gives the phone band; otherwise a window at least as
 * tall as wide gives the portrait-tablet band and a wider one the landscape-tablet band. On a desktop the sizes are
 * the content area's CSS pixels (one dp is one CSS px), so an 800 x 900 area is the portrait band (4-7) and a
 * 1200 x 800 area the landscape band (5-9); an area narrower than 600 in either side is the phone band.
 */
export function shelfBandFor(widthPx: number, heightPx: number): ForYouShelfBand {
  if (Math.min(widthPx, heightPx) < WINDOW_MEDIUM_PX) return FOR_YOU_SHELF_BANDS.phone;
  return heightPx >= widthPx ? FOR_YOU_SHELF_BANDS.tabletPortrait : FOR_YOU_SHELF_BANDS.tabletLandscape;
}

/** ForYouShelfBand.target (line 106): `(min + max) ~/ 2`. */
function bandTarget(band: ForYouShelfBand): number {
  return Math.floor((band.min + band.max) / 2);
}

/** ForYouShelfBand.laterFlushAt (line 109): `max - 1`. */
function bandLaterFlushAt(band: ForYouShelfBand): number {
  return band.max - 1;
}

/**
 * ForYouShelfBand.takeCount (lines 115-152): sets of `queued` that go into the next shelf: the first shelf of the
 * split of `queued` into min..max sets with the smallest total distance from the middle (fewer shelves, then larger
 * first, on ties), never leaving fewer than min behind.
 */
export function shelfTakeCount(band: ForYouShelfBand, queued: number): number {
  requireBand(band);
  requireInt("queued", queued);
  const min = band.min;
  const max = band.max;
  if (queued <= max) return queued;
  const big = 1 << 30;
  const mid2 = min + max;
  const cost: number[] = new Array<number>(queued + 1).fill(big);
  const count: number[] = new Array<number>(queued + 1).fill(big);
  cost[0] = 0;
  count[0] = 0;
  for (let i = 0; i <= queued; i++) {
    if (i !== 0 && (i < min || cost[i] >= big)) continue;
    for (let k = min; k <= max; k++) {
      const j = i + k;
      if (j > queued) continue;
      const c = cost[i] + Math.abs(2 * k - mid2);
      const n = count[i] + 1;
      if (c < cost[j] || (c === cost[j] && n < count[j])) {
        cost[j] = c;
        count[j] = n;
      }
    }
  }
  let bestK = min;
  let bestCost = big;
  let bestLen = big;
  for (let k = max; k >= min; k--) {
    if (k > queued) continue;
    const rest = queued - k;
    if (rest !== 0 && (rest < min || cost[rest] >= big)) continue;
    const c = Math.abs(2 * k - mid2) + (rest === 0 ? 0 : cost[rest]);
    const n = 1 + (rest === 0 ? 0 : count[rest]);
    if (c < bestCost || (c === bestCost && n < bestLen)) {
      bestCost = c;
      bestLen = n;
      bestK = k;
    }
  }
  return bestK;
}

/** ForYouShelfRules.everyFor (lines 186-187): scenes between shelves for a grid of `columns`. */
export function shelfEveryFor(columns: number): number {
  requireInt("columns", columns);
  return columns <= 1 ? FOR_YOU_SHELF_RULES.phoneEvery : columns * FOR_YOU_SHELF_RULES.rowsBetween;
}

/** ForYouShelfRules.stallFor (lines 190-191): scenes a queued set waits before it is shown on its own. */
function stallFor(columns: number): number {
  return shelfEveryFor(columns) * FOR_YOU_SHELF_RULES.minSets;
}

/**
 * The card grid's columns for a content width (desktop form of MediaGridLayout.resolve, media_grid.dart lines
 * 49-59, landscape branch of a tablet): `max(1, min(5, floor((width + gap) / (minCard + gap))))` with a 320 px
 * minimum card, a 12 px gap and at most 5 columns (ruling "Grid"; the token --ts-grid-min-card in src/core/tokens.css is the source). The app's phone
 * and portrait branches (fixed 1 or 2 columns) are not used on a desktop: the width alone decides. Measured by
 * formula: 1200 px gives 3, 1368 gives 4, 728 gives 2, 300 gives 1, 3000 gives 5.
 */
export function gridColumnsFor(contentWidthPx: number): number {
  return Math.max(1, Math.min(GRID_MAX_COLUMNS, floorInt((contentWidthPx + GRID_GAP_PX) / (GRID_MIN_CARD_PX + GRID_GAP_PX))));
}

type CardsRow = Extract<ForYouRow, { type: "cards" }>;
type ShelfRow = Extract<ForYouRow, { type: "shelf" }>;

/** foryou_shelves.dart lines 314-337 (_joinLastShelf): `rows` and `waiting` are the caller's working lists. */
function joinLastShelf(rows: ForYouRow[], waiting: number[][], sets: number[], maxSets: number): boolean {
  if (waiting.length > 0) {
    const last = waiting[waiting.length - 1];
    if (last.length + sets.length > maxSets) return false;
    last.push(...sets);
    return true;
  }
  let i = -1;
  for (let r = rows.length - 1; r >= 0; r--) {
    if (rows[r].type === "shelf") {
      i = r;
      break;
    }
  }
  if (i < 0 || rows[i].positions.length + sets.length > maxSets) return false;
  const old = rows[i] as ShelfRow;
  rows[i] = Object.freeze({ type: "shelf", positions: Object.freeze([...old.positions, ...sets]), first: old.first });
  return true;
}

/**
 * layoutForYou (foryou_shelves.dart lines 195-312). Lays out positions 0 .. kinds.length - 1 (galleries go to
 * shelves, everything else to card rows) for a grid of `columns`. `firstPage` is the size of the list's first page;
 * `complete` is true once the list has ended, so what is still queued is shown. Reads only its argument, never changes
 * it, and returns new frozen arrays. A longer list only adds rows at its end (the prefix rule, H5).
 */
export function layoutForYou(input: ForYouLayoutInput): ReadonlyArray<ForYouRow> {
  const kinds: ReadonlyArray<BrowseKind> = input.kinds;
  const band = input.band;
  const firstPage = input.firstPage;
  const complete = input.complete;
  requireInt("columns", input.columns);
  requireInt("firstPage", firstPage);
  requireBand(band);
  const bandMin = band.min;
  const bandMax = band.max;
  const bandTargetSets = bandTarget(band);
  const bandLaterFlush = bandLaterFlushAt(band);

  const cols = Math.max(1, input.columns);
  const every = shelfEveryFor(cols);
  const stall = stallFor(cols);
  const rows: ForYouRow[] = [];
  let row: number[] = [];
  const waiting: number[][] = [];
  let anyShelf = false;

  const emitShelf = (sets: number[]): void => {
    const shelf: ShelfRow = { type: "shelf", positions: Object.freeze([...sets]), first: !anyShelf };
    rows.push(Object.freeze(shelf));
    anyShelf = true;
  };

  // A shelf waits for the current row of cards to complete.
  const placeShelf = (sets: number[]): void => {
    if (sets.length === 0) return;
    if (row.length === 0) {
      emitShelf(sets);
    } else {
      waiting.push(sets);
    }
  };

  const addCard = (p: number): void => {
    row.push(p);
    if (row.length < cols) return;
    const cards: CardsRow = { type: "cards", positions: Object.freeze([...row]) };
    rows.push(Object.freeze(cards));
    row = [];
    for (const s of waiting) emitShelf(s);
    waiting.length = 0;
  };

  const head = Math.min(firstPage, kinds.length);
  const fewSets: number[] = [];
  for (let i = 0; i < head; i++) {
    if (kinds[i] === "gallery") fewSets.push(i);
  }
  const few = fewSets.length > 0 && fewSets.length < FOR_YOU_SHELF_RULES.fewBelow;
  let fewPending = few;
  let queue: number[] = [];
  let since = 0;
  let waited3 = 0;

  // D203: shows the first takeCount sets of `pool` as one shelf and returns the rest, which stay queued.
  const flush = (pool: number[]): number[] => {
    const n = shelfTakeCount(band, pool.length);
    placeShelf(pool.slice(0, n));
    since = 0;
    waited3 = 0;
    return pool.slice(n);
  };

  for (let p = 0; p < kinds.length; p++) {
    if (kinds[p] === "gallery") {
      // Few: the first page's sets are held for their one shelf.
      if (few && p < head) continue;
      queue.push(p);
      const limit = anyShelf ? bandLaterFlush : bandMax;
      if (!fewPending && queue.length >= limit) {
        queue = flush(queue);
      }
      continue;
    }
    addCard(p);
    since++;
    if (anyShelf) {
      const waitingFor = (fewPending ? fewSets.length : 0) + queue.length;
      if (waitingFor >= bandMin) waited3++;
    }
    if (since < every) continue;
    const pool: number[] = fewPending ? [...fewSets, ...queue] : [...queue];
    // D208 Q1 A: the first shelf waits for the band's minimum at the cadence (fewer wait for the list's end).
    // Later shelves (D203) wait for the middle and fall back to the minimum only after the stall with the minimum
    // queued.
    if (!anyShelf) {
      if (pool.length >= bandMin) {
        fewPending = false;
        queue = flush(pool);
      }
    } else if (pool.length >= bandTargetSets || (pool.length >= bandMin && waited3 >= stall)) {
      fewPending = false;
      queue = flush(pool);
    }
  }
  if (complete) {
    let pool: number[] = fewPending ? [...fewSets, ...queue] : [...queue];
    while (pool.length > 0) {
      if (pool.length < bandMin && joinLastShelf(rows, waiting, pool, bandMax)) break;
      pool = flush(pool);
    }
    if (row.length > 0) rows.push(Object.freeze({ type: "cards", positions: Object.freeze([...row]) } as CardsRow));
    for (const s of waiting) emitShelf(s);
  } else if (row.length > 0) {
    // The last row so far; later pages complete it in place.
    rows.push(Object.freeze({ type: "cards", positions: Object.freeze([...row]) } as CardsRow));
  }
  return Object.freeze(rows);
}
