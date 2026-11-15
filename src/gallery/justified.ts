/**
 * Justified rows for the gallery page's images (GV-02; plan GV-060..GV-065).
 *
 * Port of the app's StashTV-Flutter/lib/features/gallery/domain/justified_layout.dart
 * (294 lines). Pure logic, no drawing. Every image keeps its own aspect
 * ratio, uncropped; each row has one height; a full row fills the width;
 * the last row keeps the target height and is not stretched. Aspects are
 * clamped to [minAspect, maxAspect]. Unknown sizes count as squares.
 *
 * Memory: a Float32 per image, an Int32 and two Float64 per row
 * (10,000 images at about 4 per row: about 107 KB).
 *
 * Where each piece comes from (Dart line ranges):
 *   justifiedUnknownAspect ........ 20-21
 *   constructor / fields .......... 23-45
 *   count, rowCount, extent ....... 47-54 (extent = tops[last] + heights[last], no trailing gap)
 *   aspectAt, rowStart, rowLength,
 *   rowHeight, rowTop, isLastRow .. 56-66
 *   rowWidths ..................... 68-85
 *   rowOf (binary search) ......... 87-100
 *   rowAt (binary search by top) .. 102-115
 *   resized ....................... 117-134
 *   setCount ...................... 136-150
 *   setAspects .................... 152-167
 *   clampAspect ................... 169-173
 *   isShortLast (private) ......... 175-183
 *   relayout (incremental, resume
 *   rule, tops refresh) ........... 185-251
 *   find (private) ................ 253-267
 *   breakRow (private) ............ 269-293
 *
 * Not in the Dart (plan GV-084, anchor on resize): anchorAt / offsetOfAnchor, which keep the offset as a share of the
 * row step (height + gap) exactly as the app's _keepAnchor does.
 * Deviation: a NaN width or height counts as an unknown size (the Dart
 * would throw on NaN.clamp).
 */

/** Aspect ratio used for an image of unknown size (Dart 20-21). */
export const justifiedUnknownAspect = 1;

export interface JustifiedOptions {
  width: number;
  targetHeight: number;
  gap: number;
  /** Default 0.5. */
  minAspect?: number;
  /** Default 3. */
  maxAspect?: number;
}

/** The image at the top of the view and the offset into its row (GV-084). */
export interface JustifiedAnchor {
  /** First image of the row at the offset. */
  index: number;
  /** The share (0 to 1) of the row's step (its height plus one gap) that lies above the offset, as the app keeps it
   *  (gallery_justified_grid.dart _keepAnchor): it is stored as a share so a row that changes height keeps the same
   *  relative place. A non-finite or non-positive offset gives 0 (no anchor offset). */
  offsetInRow: number;
}

export class JustifiedLayout {
  readonly width: number;
  readonly targetHeight: number;
  readonly gap: number;
  readonly minAspect: number;
  readonly maxAspect: number;

  private _aspects = new Float32Array(0);
  private _count = 0;

  // Rows: first image, height, top; _rows of them are valid.
  private _starts = new Int32Array(0);
  private _heights = new Float64Array(0);
  private _tops = new Float64Array(0);
  private _rows = 0;

  constructor(o: JustifiedOptions) {
    if (!(o.width > 0 && o.targetHeight > 0 && o.gap >= 0)) {
      throw new RangeError('JustifiedLayout: need width > 0, targetHeight > 0, gap >= 0');
    }
    this.width = o.width;
    this.targetHeight = o.targetHeight;
    this.gap = o.gap;
    this.minAspect = o.minAspect ?? 0.5;
    this.maxAspect = o.maxAspect ?? 3;
  }

  /** Images laid out. */
  get count(): number {
    return this._count;
  }

  /** Rows. */
  get rowCount(): number {
    return this._rows;
  }

  /** Height of all rows with the gaps between them (no trailing gap). */
  get extent(): number {
    return this._rows === 0 ? 0 : this._tops[this._rows - 1] + this._heights[this._rows - 1];
  }

  /** The layout's aspect of image i (clamped; float32 precision). */
  aspectAt(i: number): number {
    return this._aspects[i];
  }

  rowStart(row: number): number {
    return this._starts[row];
  }

  rowLength(row: number): number {
    return (row + 1 < this._rows ? this._starts[row + 1] : this._count) - this._starts[row];
  }

  rowHeight(row: number): number {
    return this._heights[row];
  }

  rowTop(row: number): number {
    return this._tops[row];
  }

  /** Whether row is the last one (kept at the target height). */
  isLastRow(row: number): boolean {
    return row === this._rows - 1;
  }

  /**
   * Widths of the images of row; a full row sums to width with its gaps
   * (the last image takes the rounding rest).
   */
  rowWidths(row: number): number[] {
    const start = this._starts[row];
    const n = this.rowLength(row);
    const h = this._heights[row];
    const w: number[] = new Array<number>(n).fill(0);
    let used = 0;
    for (let i = 0; i < n; i++) {
      w[i] = this._aspects[start + i] * h;
      used += w[i];
    }
    if (!this.isShortLast(row)) {
      const room = this.width - this.gap * (n - 1);
      w[n - 1] += room - used;
    }
    return w;
  }

  /** The row holding image index (binary search, O(log rows)). */
  rowOf(index: number): number {
    let lo = 0;
    let hi = this._rows - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this._starts[mid] <= index) {
        lo = mid;
      } else {
        hi = mid - 1;
      }
    }
    return lo;
  }

  /** The row at offset from the top of the layout (binary search by top). */
  rowAt(offset: number): number {
    let lo = 0;
    let hi = this._rows - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this._tops[mid] <= offset) {
        lo = mid;
      } else {
        hi = mid - 1;
      }
    }
    return lo;
  }

  /** Anchor for the view at offset: first image of that row and the offset into it (GV-084). */
  anchorAt(offset: number): JustifiedAnchor {
    if (this._rows === 0) return { index: 0, offsetInRow: 0 };
    if (!Number.isFinite(offset) || offset <= 0) return { index: this._starts[0], offsetInRow: 0 };
    const r = this.rowAt(offset);
    const step = this._heights[r] + this.gap;
    const into = step <= 0 ? 0 : (offset - this._tops[r]) / step;
    return { index: this._starts[r], offsetInRow: Math.min(1, Math.max(0, into)) };
  }

  /** The offset that puts the anchor back at the top of the view (in this layout). */
  offsetOfAnchor(a: JustifiedAnchor): number {
    if (this._rows === 0) return 0;
    const r = this.rowOf(Math.min(Math.max(a.index, 0), this._count - 1));
    const into = Number.isFinite(a.offsetInRow) ? Math.min(1, Math.max(0, a.offsetInRow)) : 0;
    return this._tops[r] + into * (this._heights[r] + this.gap);
  }

  /** The same images laid out for another width / targetHeight (rotation, resize). O(N). */
  resized(width: number, targetHeight: number): JustifiedLayout {
    const l = new JustifiedLayout({
      width,
      targetHeight,
      gap: this.gap,
      minAspect: this.minAspect,
      maxAspect: this.maxAspect,
    });
    l._aspects = Float32Array.from(this._aspects);
    l._count = this._count;
    l.relayout(0, this._count, true);
    return l;
  }

  /** Sets the number of images (all new ones unknown) and lays out. */
  setCount(count: number): void {
    if (count === this._count) return;
    const a = new Float32Array(count);
    const keep = Math.min(count, this._count);
    a.set(this._aspects.subarray(0, keep), 0);
    for (let i = keep; i < count; i++) {
      a[i] = justifiedUnknownAspect;
    }
    this._aspects = a;
    this._count = count;
    // A change of length changes which row is last: lay out from the
    // row holding the old end.
    this.relayout(keep === 0 ? 0 : keep - 1, count, true);
  }

  /** Sizes of images from start on ([width, height]; 0 = unknown). */
  setAspects(start: number, sizes: ReadonlyArray<readonly [number, number]>): void {
    let first = -1;
    let last = -1;
    for (let k = 0; k < sizes.length; k++) {
      const i = start + k;
      if (i < 0 || i >= this._count) continue;
      const a = this.clampAspect(sizes[k][0], sizes[k][1]);
      if (a !== this._aspects[i]) {
        this._aspects[i] = a;
        if (first < 0) first = i;
        last = i;
      }
    }
    if (first >= 0) this.relayout(first, last, false);
  }

  /** w / h clamped to the layout range; unknown sizes are squares. */
  clampAspect(w: number, h: number): number {
    if (!(w > 0) || !(h > 0)) return justifiedUnknownAspect;
    return Math.min(Math.max(w / h, this.minAspect), this.maxAspect);
  }

  private isShortLast(row: number): boolean {
    if (row !== this._rows - 1) return false;
    const start = this._starts[row];
    let natural = 0;
    for (let i = start; i < this._count; i++) {
      natural += this._aspects[i] * this.targetHeight;
    }
    return natural + this.gap * (this._count - start - 1) < this.width;
  }

  /**
   * Breaks rows again from the row holding index; stops once a row starts
   * where an old row started past last (the last changed image).
   */
  private relayout(index: number, last: number, force: boolean): void {
    if (this._count === 0) {
      this._rows = 0;
      return;
    }
    let row = this._rows === 0 ? 0 : this.rowOf(Math.min(index, this._count - 1));
    // The row before may have taken fewer images than it can now.
    if (row > 0) row--;
    const oldStarts = this._starts;
    const oldHeights = this._heights;
    const oldRows = this._rows;
    let i = row < oldRows ? oldStarts[row] : 0;
    if (row >= oldRows) row = 0;
    const starts: number[] = [];
    const heights: number[] = [];
    let resume = -1;
    while (i < this._count) {
      // Realigned with an old row past the change: the rest is the same.
      if (!force && starts.length > 0 && i > last) {
        const old = JustifiedLayout.find(oldStarts, oldRows, i);
        if (old >= 0) {
          resume = old;
          break;
        }
      }
      const [n, h] = this.breakRow(i);
      starts.push(i);
      heights.push(h);
      i += n;
    }
    const tail = resume < 0 ? 0 : oldRows - resume;
    const total = row + starts.length + tail;
    const ns = new Int32Array(total);
    const nh = new Float64Array(total);
    ns.set(oldStarts.subarray(0, row), 0);
    nh.set(oldHeights.subarray(0, row), 0);
    for (let k = 0; k < starts.length; k++) {
      ns[row + k] = starts[k];
      nh[row + k] = heights[k];
    }
    if (tail > 0) {
      ns.set(oldStarts.subarray(resume, resume + tail), row + starts.length);
      nh.set(oldHeights.subarray(resume, resume + tail), row + starts.length);
    }
    // The last row may have changed from full to short: lay it out again.
    if (total > 0 && resume >= 0) {
      const [, lastH] = this.breakRow(ns[total - 1]);
      nh[total - 1] = lastH;
    }
    this._starts = ns;
    this._heights = nh;
    this._rows = total;
    let tops: Float64Array<ArrayBuffer>;
    if (this._tops.length >= total) {
      tops = this._tops;
    } else {
      tops = new Float64Array(Math.max(total, this._tops.length * 2));
      tops.set(this._tops.subarray(0, Math.min(row, this._tops.length)), 0);
    }
    let y = row === 0 ? 0 : tops[row - 1] + nh[row - 1] + this.gap;
    for (let r = row; r < total; r++) {
      tops[r] = y;
      y += nh[r] + this.gap;
    }
    this._tops = tops;
  }

  private static find(starts: Int32Array, rows: number, value: number): number {
    let lo = 0;
    let hi = rows - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const v = starts[mid];
      if (v === value) return mid;
      if (v < value) {
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return -1;
  }

  /**
   * One row from image start: how many images and its height. Images are
   * added while the row is narrower than the width at the target height;
   * the row then ends with or without the last one, whichever height is
   * nearer the target. A short last row keeps the target.
   */
  private breakRow(start: number): [number, number] {
    let sum = 0;
    let n = 0;
    while (start + n < this._count) {
      const a = this._aspects[start + n];
      const withIt = sum + a;
      const k = n + 1;
      const natural = withIt * this.targetHeight + this.gap * (k - 1);
      if (natural >= this.width) {
        const hWith = (this.width - this.gap * (k - 1)) / withIt;
        if (n === 0) return [1, hWith];
        const hWithout = (this.width - this.gap * (n - 1)) / sum;
        return Math.abs(hWith - this.targetHeight) <= Math.abs(hWithout - this.targetHeight)
          ? [k, hWith]
          : [n, hWithout];
      }
      sum = withIt;
      n = k;
    }
    return [n, this.targetHeight];
  }
}
