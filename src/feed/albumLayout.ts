/**
 * FD-07: the Feed gallery card's layout engine. Pure functions; port of the app's
 * lib/features/feed/domain/feed_album_layout.dart (line references "dart:N" below), plus the three small card rules
 * that sit in the app's card and its caches (shown pictures, size of an unknown picture, count badge).
 * No drawing, no clock, no storage, no DOM; inputs are never changed; outputs are plain data.
 *
 * Numbers: Dart's `jsRoundInt` (feed_math.dart:15) is `(x + 0.5).floor()`, the engine's jsRoundInt in
 * src/engine/math.ts. Every `round` of the layout is that function (never Math.round on a negative, never Dart's own
 * `round`). `~/` becomes Math.floor on non-negative values; double arithmetic is IEEE in both languages.
 * All sizes are CSS pixels (the app's logical pixels); the device pixel ratio plays no part in any rule.
 */
import { jsRoundInt } from "../engine/math";
import type { AlbumCell, AlbumCollage, AlbumImageSize, AlbumLayout, GalleryCardLayout, GalleryPicture, WindowSize }
  from "./api";

/** dart:16 (SPACING). */
export const albumSpacing = 2;
/** dart:19 (MIN_WIDTH). */
export const albumMinSide = 80;
/** dart:22 (MAX_PER_ROW). */
export const albumMaxPerRow = 5;
/** dart:25. */
export const albumTheaterCandidateCap = 20000;
/** dart:33: the Feed card's candidate cap. */
export const feedCollageCandidateCap = 1200;
/** dart:114-116. */
export const feedGridSizePhone = 6;
export const feedGridSizeTablet = 9;
export const feedGridTabletFrom = 600;
/** dart:663. */
export const feedGridSizes: ReadonlyArray<number> = [4, 6, 9, 12];


// AlbumCell, AlbumLayout, AlbumImageSize, AlbumCollage, WindowSize, GalleryPicture and GalleryCardLayout are declared in
// ./api (interface batch 6 item 32).

const EMPTY_LAYOUT: AlbumLayout = { cells: [], total: 0, offsetX: 0 };
const EMPTY_COLLAGE: AlbumCollage = { cells: [], height: 0, boxLeft: 0, boxWidth: 0 };

const cell = (x: number, y: number, w: number, h: number): AlbumCell => ({ x, y, w, h });

/** dart:80: width / height, or 1 when that is not finite or not above 0. */
export function albumRatio(s: AlbumImageSize): number {
  const r = s.width / s.height;
  return Number.isFinite(r) && r > 0 ? r : 1;
}

const ratiosOf = (images: ReadonlyArray<AlbumImageSize>): number[] => images.map(albumRatio);

// ------------------------------------------------------------- batches

/** dart:105. */
export function resolvedGridSize(gridSize: number, window: WindowSize): number {
  if (feedGridSizes.includes(gridSize)) return gridSize;
  return Math.min(window.width, window.height) >= feedGridTabletFrom ? feedGridSizeTablet : feedGridSizePhone;
}

/** dart:94: pictures per inline batch, capped by the card width (below 400: 4, below 500: 6, else 12). Without a
 *  window, a size not above 0 counts as 9 (Dart: `gridSize > 0 ? gridSize : feedGridSizeTablet`). */
export function effectiveBatchSize(gridSize: number, width: number, window?: WindowSize | null): number {
  const size = window ? resolvedGridSize(gridSize, window) : gridSize > 0 ? gridSize : feedGridSizeTablet;
  return Math.min(size, width < 400 ? 4 : width < 500 ? 6 : 12);
}

/** feed_gallery_prep.dart:59: pictures a card reads (its collage and the viewer grid's first page). */
export function feedGalleryReadSize(gridSize: number, width: number, window: WindowSize): number {
  return Math.max(effectiveBatchSize(gridSize, width, window), resolvedGridSize(gridSize, window));
}

/** dart:119 (`~/` on a non-negative index). */
export function batchStartFor(index: number, size: number): number {
  return size <= 0 ? 0 : Math.trunc(index / size) * size;
}

/** dart:123. */
export function nextSlideshowStart(start: number, size: number, count: number): number {
  return size <= 0 || start + size >= count ? 0 : start + size;
}

/** dart:128 (`~/` truncates toward zero, as Math.trunc does). */
export function imagePageFor(start: number, size: number): { readonly page: number; readonly perPage: number } {
  if (size <= 0 || start < 0) return { page: 1, perPage: 1 };
  return { page: Math.trunc(start / size) + 1, perPage: size };
}

// -------------------------------------------------------------- inline

/** dart:136: the inline card layout for `images` at `width`. */
export function inlineAlbumLayout(images: ReadonlyArray<AlbumImageSize>, width: number): AlbumLayout {
  if (images.length === 0 || width <= 0) return EMPTY_LAYOUT;
  const r = ratiosOf(images);
  const budget = jsRoundInt(width * 1.3);
  if (r.length <= 4) {
    const l = small(r, width);
    return l.total > budget ? squash(l, budget) : l;
  }
  return rowsWithinBudget(r, width, budget);
}

/** dart:149. */
function shape(r: number): "w" | "n" | "q" {
  return r > 1.2 ? "w" : r < 0.8 ? "n" : "q";
}

/** dart:151. */
function small(r: number[], cw: number): AlbumLayout {
  const s = albumSpacing;
  switch (r.length) {
    case 1: {
      const h = jsRoundInt(cw / Math.max(r[0], 0.5));
      return { cells: [cell(0, 0, cw, h)], total: h, offsetX: 0 };
    }
    case 2: {
      if (shape(r[0]) === "w" && shape(r[1]) === "w" && Math.abs(r[0] - r[1]) < 0.2) {
        const h1 = jsRoundInt(cw / r[0]);
        const h2 = jsRoundInt(cw / r[1]);
        return { cells: [cell(0, 0, cw, h1), cell(0, h1 + s, cw, h2)], total: h1 + s + h2, offsetX: 0 };
      }
      const avail = cw - s;
      const w1 = jsRoundInt((avail * r[0]) / (r[0] + r[1]));
      const w2 = avail - w1;
      const h = jsRoundInt(Math.min(cw, Math.max(w1 / r[0], w2 / r[1])));
      return { cells: [cell(0, 0, w1, h), cell(w1 + s, 0, w2, h)], total: h, offsetX: 0 };
    }
    case 3: {
      const avail = cw - s;
      if (shape(r[0]) === "n") {
        const leftW = jsRoundInt(avail * 0.5);
        const totalH = jsRoundInt(leftW / r[0]);
        const rightW = avail - leftW;
        const h1 = jsRoundInt(((totalH - s) * r[1]) / (r[1] + r[2]));
        const h2 = totalH - s - h1;
        return {
          cells: [cell(0, 0, leftW, totalH), cell(leftW + s, 0, rightW, h1), cell(leftW + s, h1 + s, rightW, h2)],
          total: totalH,
          offsetX: 0,
        };
      }
      const topH = jsRoundInt((cw / r[0]) * 0.66);
      const w2 = jsRoundInt((avail * r[1]) / (r[1] + r[2]));
      const w3 = avail - w2;
      const botH = jsRoundInt(Math.max(w2 / r[1], w3 / r[2]));
      return {
        cells: [cell(0, 0, cw, topH), cell(0, topH + s, w2, botH), cell(w2 + s, topH + s, w3, botH)],
        total: topH + s + botH,
        offsetX: 0,
      };
    }
    default: {
      if (shape(r[0]) === "w") {
        const topH = jsRoundInt((cw / r[0]) * 0.66);
        const avail = cw - 2 * s;
        const sum = r[1] + r[2] + r[3];
        const w2 = jsRoundInt((avail * r[1]) / sum);
        const w3 = jsRoundInt((avail * r[2]) / sum);
        const w4 = avail - w2 - w3;
        const botH = jsRoundInt(avail / sum);
        const y = topH + s;
        return {
          cells: [cell(0, 0, cw, topH), cell(0, y, w2, botH), cell(w2 + s, y, w3, botH), cell(w2 + w3 + 2 * s, y, w4, botH)],
          total: y + botH,
          offsetX: 0,
        };
      }
      const leftW = jsRoundInt((cw - s) * 0.5);
      const totalH = jsRoundInt(leftW / r[0]);
      const rightW = cw - s - leftW;
      const unitH = (totalH - 2 * s) / (1 / r[1] + 1 / r[2] + 1 / r[3]);
      const h2 = jsRoundInt(unitH / r[1]);
      const h3 = jsRoundInt(unitH / r[2]);
      const h4 = totalH - 2 * s - h2 - h3;
      const x = leftW + s;
      return {
        cells: [cell(0, 0, leftW, totalH), cell(x, 0, rightW, h2), cell(x, h2 + s, rightW, h3), cell(x, h2 + h3 + 2 * s, rightW, h4)],
        total: totalH,
        offsetX: 0,
      };
    }
  }
}

/** dart:251: heights scaled into `budget`, widths untouched. */
function squash(l: AlbumLayout, budget: number): AlbumLayout {
  if (l.total <= 0) return l;
  const k = budget / l.total;
  return {
    cells: l.cells.map((c) => cell(c.x, jsRoundInt(c.y * k), c.w, jsRoundInt(c.h * k))),
    total: budget,
    offsetX: 0,
  };
}

/** dart:263. */
function rowsWithinBudget(r: number[], cw: number, budget: number): AlbumLayout {
  let sumR = r[0];
  for (let i = 1; i < r.length; i++) sumR = sumR + r[i]; // Dart reduce: left to right from the first element
  const avg = sumR / r.length;
  const target = cw / (avg * Math.max(1, Math.ceil(r.length / 3.5)));
  const first = rows(r, cw, target);
  if (first.total <= budget) return first;
  let best: AlbumLayout | null = null;
  let shortest: AlbumLayout | null = null;
  for (let s = 1; s <= 12; s++) {
    const l = rows(r, cw, (budget * s) / 12);
    if (shortest === null || l.total < shortest.total) shortest = l;
    if (l.total <= budget && (best === null || l.total > best.total)) best = l;
  }
  return best ?? squash(shortest as AlbumLayout, budget);
}

/** dart:281: row breaking by dynamic programming (rows of 1..5, rows taller than 3T skipped, stop below 0.3T). */
function rows(r: number[], cw: number, target: number): AlbumLayout {
  const n = r.length;
  const best: number[] = new Array(n + 1).fill(Infinity);
  const prev: number[] = new Array(n + 1).fill(-1);
  best[0] = 0;
  for (let i = 1; i <= n; i++) {
    let sum = 0;
    for (let k = 1; k <= Math.min(albumMaxPerRow, i); k++) {
      const j = i - k;
      sum += r[j];
      const h = (cw - (k - 1) * albumSpacing) / sum;
      if (h > 3 * target) continue;
      if (h < 0.3 * target) break;
      if (best[j] === Infinity) continue;
      const cost = best[j] + (h - target) * (h - target) * k;
      if (cost < best[i]) {
        best[i] = cost;
        prev[i] = j;
      }
    }
  }
  const spans: Array<[number, number]> = [];
  if (best[n] === Infinity) {
    spans.push([0, n]);
  } else {
    let i = n;
    while (i > 0) {
      spans.push([prev[i], i]);
      i = prev[i];
    }
  }
  const cells: AlbumCell[] = [];
  let y = 0;
  for (let q = spans.length - 1; q >= 0; q--) {
    const [from, to] = spans[q];
    let sum = 0;
    for (let i = from; i < to; i++) sum += r[i];
    const k = to - from;
    const rowH = jsRoundInt((cw - (k - 1) * albumSpacing) / sum);
    let x = 0;
    for (let i = from; i < to; i++) {
      const w = i === to - 1 ? cw - x : jsRoundInt(r[i] * rowH);
      cells.push(cell(x, y, w, rowH));
      x += w + albumSpacing;
    }
    y += rowH + albumSpacing;
  }
  return { cells, total: y - albumSpacing, offsetX: 0 };
}

// ------------------------------------------------------- feed collage

/** dart:372: height of a gallery card's cover placeholder at `width` (16:9 when the cover's size is unknown),
 *  clamped to 0.5 * width .. 1.25 * width. Dart's `num.clamp` throws when the lower bound exceeds the upper one
 *  (a negative width); this throws a plain Error with the same meaning. */
export function feedGalleryPlaceholderHeight(
  coverWidth: number | null | undefined,
  coverHeight: number | null | undefined,
  width: number,
): number {
  const aspect =
    coverWidth != null && coverHeight != null && coverWidth > 0 && coverHeight > 0 ? coverWidth / coverHeight : 16 / 9;
  const v = width / aspect;
  const lo = width * 0.5;
  const hi = width * 1.25;
  if (lo > hi) throw new Error(`Invalid argument(s): ${lo} > ${hi}`);
  return v < lo ? lo : v > hi ? hi : v;
}

function boxOf(cells: ReadonlyArray<AlbumCell>): { boxLeft: number; boxWidth: number } {
  if (cells.length === 0) return { boxLeft: 0, boxWidth: 0 };
  let left = cells[0].x;
  for (const c of cells) left = Math.min(left, c.x);
  let right = cells[0].x + cells[0].w;
  for (const c of cells) right = Math.max(right, c.x + c.w);
  return { boxLeft: left, boxWidth: right - left };
}

/** dart:392: the Feed card's collage of `images` at `width`: the theater layout made at the tallest frame (1.25 *
 *  width), drawn at its own height clamped between 0.5 * width and 1.25 * width, centered. No picture is cropped.
 *  `width` is an integer (the app floors the card width first: see feedGalleryCollage). */
export function feedAlbumLayout(images: ReadonlyArray<AlbumImageSize>, width: number): AlbumCollage {
  if (images.length === 0 || width <= 0) return EMPTY_COLLAGE;
  const maxHeight = jsRoundInt(width * 1.25);
  const minHeight = jsRoundInt(width * 0.5);
  const l = theaterAlbumLayout(images, width, maxHeight, feedCollageCandidateCap);
  if (l.cells.length === 0) return EMPTY_COLLAGE;
  let top = l.cells[0].y;
  let bottom = l.cells[0].y + l.cells[0].h;
  for (const c of l.cells) {
    top = Math.min(top, c.y);
    bottom = Math.max(bottom, c.y + c.h);
  }
  const content = bottom - top;
  const height = content < minHeight ? minHeight : content > maxHeight ? maxHeight : content;
  const dy = jsRoundInt((height - content) / 2) - top;
  const cells = l.cells.map((c) => cell(c.x + l.offsetX, c.y + dy, c.w, c.h));
  return { cells, height, ...boxOf(cells) };
}

// ------------------------------------------------------------- theater

/** dart:427: `0.75 * min(1.5, sum max(0, 1 - a / (0.6 * mean)))`; empty or all-zero gives 0. */
export function uniformityPenaltyFor(areas: ReadonlyArray<number>): number {
  if (areas.length === 0) return 0;
  let s = areas[0];
  for (let i = 1; i < areas.length; i++) s = s + areas[i];
  const mean = s / areas.length;
  if (!(mean > 0)) return 0;
  let shortfall = 0;
  for (const a of areas) shortfall += Math.max(0, 1 - a / (0.6 * mean));
  return 0.75 * Math.min(1.5, shortfall);
}

/** dart:440: one picture, or two stacked vertically. */
interface Item {
  readonly a: number;
  readonly b: number | null;
}
const itemRatio = (it: Item, r: number[]): number => (it.b === null ? r[it.a] : 1 / (1 / r[it.a] + 1 / r[it.b]));
const itemTopFraction = (it: Item, r: number[]): number => 1 / r[it.a] / (1 / r[it.a] + 1 / r[it.b as number]);

/** dart:460: every stacking of adjacent pairs, every row split, scored by coverage minus penalties; the best one is
 *  emitted, scaled into `maxHeight` and centered. At most `candidateCap` candidates are scored. */
export function theaterAlbumLayout(
  images: ReadonlyArray<AlbumImageSize>,
  width: number,
  maxHeight: number,
  candidateCap: number = albumTheaterCandidateCap,
): AlbumLayout {
  if (images.length === 0 || width <= 0 || maxHeight <= 0) return EMPTY_LAYOUT;
  const r = ratiosOf(images);
  const stackings: Item[][] = [];
  const stack = (i: number, acc: Item[]): void => {
    if (i >= r.length) {
      stackings.push(acc.slice());
      return;
    }
    stack(i + 1, [...acc, { a: i, b: null }]);
    if (i + 1 < r.length) stack(i + 2, [...acc, { a: i, b: i + 1 }]);
  };
  stack(0, []);

  let bestRows: Item[][] | null = null;
  let bestScore = -Infinity;
  let tried = 0;
  outer: for (const items of stackings) {
    const m = items.length;
    const masks = Math.pow(2, m - 1); // Dart `1 << (m - 1)`; exact for the m a stacking can have here
    for (let mask = 0; mask < masks; mask++) {
      if (tried++ >= candidateCap) break outer;
      const rowsList: Item[][] = [];
      let row: Item[] = [];
      let valid = true;
      for (let k = 0; k < m; k++) {
        row.push(items[k]);
        if (k === m - 1 || Math.floor(mask / Math.pow(2, k)) % 2 === 1) {
          if (row.length > albumMaxPerRow) {
            valid = false;
            break;
          }
          rowsList.push(row);
          row = [];
        }
      }
      if (!valid) continue;
      const score = theaterScore(rowsList, r, width, maxHeight);
      if (score > bestScore) {
        bestScore = score;
        bestRows = rowsList;
      }
    }
  }
  if (bestRows === null) return EMPTY_LAYOUT;
  return emitTheater(bestRows, r, width, maxHeight);
}

/** dart:519. */
function rowHeight(row: Item[], r: number[], width: number): number {
  let sum = 0;
  for (const it of row) sum += itemRatio(it, r);
  return (width - (row.length - 1) * albumSpacing) / sum;
}

/** dart:527. */
function theaterScore(rowsList: Item[][], r: number[], width: number, maxHeight: number): number {
  let h = (rowsList.length - 1) * albumSpacing;
  const heights: number[] = [];
  for (const row of rowsList) {
    const rh = rowHeight(row, r, width);
    heights.push(rh);
    h += rh;
  }
  const scale = Math.min(1, maxHeight / h);
  const coverage = (scale * scale * h) / maxHeight;
  let smallCount = 0;
  let stacks = 0;
  const areas: number[] = [];
  for (let i = 0; i < rowsList.length; i++) {
    const rh = heights[i];
    for (const it of rowsList[i]) {
      const ratio = itemRatio(it, r);
      if (it.b === null) {
        if (ratio * rh * scale < albumMinSide || rh * scale < albumMinSide) smallCount += 0.5;
        areas.push(ratio * rh * rh);
      } else {
        stacks++;
        const f = itemTopFraction(it, r);
        const colW = ratio * rh;
        if (colW * scale < albumMinSide) smallCount += 0.5;
        if (rh * scale * f < albumMinSide) smallCount += 0.5;
        if (rh * scale * (1 - f) < albumMinSide) smallCount += 0.5;
        areas.push(colW * rh * f);
        areas.push(colW * rh * (1 - f));
      }
    }
  }
  return coverage - Math.min(smallCount, 2) - 0.01 * stacks - uniformityPenaltyFor(areas);
}

/** dart:573. */
function emitTheater(rowsList: Item[][], r: number[], width: number, maxHeight: number): AlbumLayout {
  const placed = new Map<number, AlbumCell>();
  let y = 0;
  for (const row of rowsList) {
    const rh = rowHeight(row, r, width);
    const rowH = Math.max(1, jsRoundInt(rh));
    let x = 0;
    for (const it of row) {
      const w = Math.max(1, jsRoundInt(itemRatio(it, r) * rh));
      if (it.b === null) {
        placed.set(it.a, cell(x, y, w, rowH));
      } else {
        const inner = Math.max(1, rowH - albumSpacing);
        const top = Math.max(1, jsRoundInt(inner * itemTopFraction(it, r)));
        const bottom = Math.max(1, inner - top);
        placed.set(it.a, cell(x, y, w, top));
        placed.set(it.b, cell(x, y + top + albumSpacing, w, bottom));
      }
      x += w + albumSpacing;
    }
    y += rowH + albumSpacing;
  }
  const total = y - albumSpacing;
  const cells: AlbumCell[] = [];
  for (let i = 0; i < r.length; i++) cells.push(placed.get(i) as AlbumCell);
  if (total > maxHeight) {
    const k = maxHeight / total;
    return {
      cells: cells.map((c) => cell(jsRoundInt(c.x * k), jsRoundInt(c.y * k), jsRoundInt(c.w * k), jsRoundInt(c.h * k))),
      total: jsRoundInt(total * k),
      offsetX: jsRoundInt((width - width * k) / 2),
    };
  }
  const shift = jsRoundInt((maxHeight - total) / 2);
  return { cells: cells.map((c) => cell(c.x, c.y + shift, c.w, c.h)), total: maxHeight, offsetX: 0 };
}

/** dart:631: theater height, 90 % of the viewport, 96 % in full screen. */
export function theaterMaxHeight(viewportHeight: number, fullscreen: boolean = false): number {
  return jsRoundInt(viewportHeight * (fullscreen ? 0.96 : 0.9));
}

// ----------------------------------------------------- the card's rules


/** feed_collage_cache.dart:45: a missing width or height counts as 1 (so an unknown picture is square). */
export function collageSizesOf(pictures: ReadonlyArray<GalleryPicture>): AlbumImageSize[] {
  return pictures.map((p) => ({ width: p.width ?? 1, height: p.height ?? 1 }));
}

/** feed_gallery_card.dart:91, 185: the picture count the badge shows: the gallery's own count, else the post's, else 0. */
export function galleryBadgeCount(galleryCount: number | null | undefined, postCount: number | null | undefined): number {
  return galleryCount ?? postCount ?? 0;
}


/**
 * The whole card rule in one call (feed_gallery_card.dart:80-217, feed_collage_cache.dart:45-82): take the first
 * `effectiveBatchSize` pictures, floor the card width (`width.floor()`), lay them out with feedAlbumLayout, count the
 * badge, choose the frame height. `window` is the browser window size (for the "by device" grid size).
 */
export function feedGalleryCard(args: {
  readonly pictures: ReadonlyArray<GalleryPicture>;
  readonly galleryCount: number | null | undefined;
  readonly postCount: number | null | undefined;
  readonly hydrated: boolean;
  readonly cardWidth: number;
  readonly gridSize: number;
  readonly window?: WindowSize | null;
  readonly coverWidth?: number | null;
  readonly coverHeight?: number | null;
}): GalleryCardLayout {
  const badge = galleryBadgeCount(args.galleryCount, args.postCount);
  const size = effectiveBatchSize(args.gridSize, args.cardWidth, args.window);
  const taken = args.pictures.slice(0, Math.max(0, size));
  const collage = taken.length === 0 ? EMPTY_COLLAGE : feedAlbumLayout(collageSizesOf(taken), Math.floor(args.cardWidth));
  const frameHeight =
    taken.length === 0
      ? feedGalleryPlaceholderHeight(args.coverWidth, args.coverHeight, args.cardWidth)
      : collage.height;
  return { shown: taken.length, collage, badge, hidden: badge === 0 && args.hydrated, frameHeight };
}
