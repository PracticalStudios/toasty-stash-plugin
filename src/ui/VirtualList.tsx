/**
 * UI-11: the windowed list. Only the cards near the view exist in the page; cards have their own heights; the grid form
 * (N cards per row) serves the card lists; the masonry form is the Feed's two columns (C-F10); a list returns to its
 * place by Back (C-F09, C-F10, C-H15; PLAN row UI-11). Styles: src/ui/card/ui-11.css. Props: VirtualListProps
 * (src/ui/props.ts) plus the optional VirtualListExtras below.
 *
 * How it works
 *  - The PAGE scrolls (window / document.scrollingElement): our screens live inside Stash's root, and the fixed top
 *    strip covers the top of the view (body padding-top = --toasty-top-offset + --toasty-strip-h, src/shell/mount.ts).
 *    The view, in list coordinates, is [scrollY + bodyPaddingTop - listTop, scrollY + innerHeight - listTop].
 *  - The cells are ONE flat list keyed by keyOf under one "window" element, in both forms (review B16): a change of the
 *    column count or of the form moves a card's element, it never remounts it (a playing preview keeps playing). DOM
 *    order = screen order (rows: item order; masonry: sorted by top, then column), so Tab order follows the screen.
 *  - "rows" (default): items grouped into rows of `columns` items (row r holds items r*columns .. r*columns+columns-1),
 *    drawn by a CSS grid on the window element (a row as tall as its tallest cell). The row heights live in a Fenwick
 *    tree (a binary indexed tree: prefix sums and "which row holds this offset" in O(log rows)). A row's height is its
 *    measured height, or the largest of its items' measured or estimated heights, plus the row gap. The window is moved
 *    down to the first drawn row (translateY).
 *  - "masonry" (C-F10, F-009; used when `columns` > 1): each item goes to the shorter column when first placed (column
 *    load = the sum of its items' estimateHeight plus the gap, ties to the first column; the app's _columnFor,
 *    feed_root_screen.dart:399-413, which also places by estimate) and NEVER changes column afterwards: the place is kept
 *    by key across width changes, appended pages, rows dropped at the head and a change to one column and back; it is
 *    cleared only for a new list (the list emptied, or a head that does not continue the old list: the Feed's refresh,
 *    feed_root_screen.dart:515-520). A different column count (other than 1) places every item again. One Fenwick tree
 *    per column; cells are absolutely placed (left = column, translateY = top in the column).
 *  - Measured item heights are kept by item key for the current cell width; a new cell width (a resize, the side panel
 *    opening or minimizing, a new column count) clears them. Unmeasured items use estimate x ratioUsed (the measured /
 *    estimated ratio seen so far), so an estimate off by a constant factor does not pile up over thousands of items.
 *  - An ANCHOR (the item at the top of the view, by key, and how many px of its row / card lie above the view top) is
 *    taken on every scroll. Whenever heights, items, columns or the width change, the anchor item keeps its place in the
 *    view: rows / cards above that change height move a SHIFT (a drawn offset; one per column in masonry, so every
 *    column's cards on screen hold still), the page is not scrolled (a smooth scroll is never cut short); the shift goes
 *    back to 0 with one compensating scroll when the head is drawn. In masonry the other column's shift goes to 0 when
 *    its head is drawn (its cards move by what the estimates were off, only near the top of the list). At the very end
 *    of the page the end is kept instead. The browser's own scroll anchoring is off (overflow-anchor: none).
 *  - Measuring: after every render (useLayoutEffect, before paint) and when a drawn cell changes size by itself
 *    (ResizeObserver; new cells are observed from the next frame so the observer never loops). The width is watched
 *    through a zero-height probe element, so a change of the list's own height never notifies the observer.
 *  - A cell holding keyboard focus is never removed while it has focus; when it is outside the window it is drawn on its
 *    own at its place.
 *  - onVisibleRange: rows: the items of the rows that cross the view; masonry: the lowest and highest index of the cards
 *    that cross the view in any column.
 *  - onVisibleItems: the exact indexes of the items at least partly in the view (ascending), called from an animation
 *    frame (after layout, never in render), once per frame at most, only when the set changed.
 *  - generation: a new value is a new list: every masonry place is forgotten, the page height hold (`tail`) is reset, and
 *    the view goes to the list's start (or to `restoreIndex`, read again); cards that stay (same keys) are not remounted.
 *    Absent: the masonry places are kept or cleared by a guess from the head keys.
 *  - Page height hold (`tail`, both forms): while the list's end is not drawn the page keeps its height when items below
 *    the view are measured, so a running End key / scrollTo(max) reaches the true end (Firefox; Chromium with estimates
 *    off by 25 %).
 *  - Restore: `restoreIndex` puts that item at the top of the view once the items reach it, then calls onRestored.
 *    The `restore` extra uses createListRestore's store (src/core/restore.ts): on unmount and on pagehide the place
 *    {index, key} is saved; the offset inside the row is kept in memory for this page load (ListPlace has no offset
 *    field), so Back within the page restores the item and the offset, a reload restores the item. On return the item
 *    is looked up by key first (the content may have been re-read in another order), then by index.
 * Browser features used: ResizeObserver, passive scroll listener, getBoundingClientRect, scrollTo (Chromium and Firefox
 * desktop both have them). No dependency.
 */
import * as React from "react";
import type { VirtualListProps } from "./props";
import type { ListRestore } from "../shell/api";

/** Extra, optional input of this component (not in VirtualListProps; the scroll-restore note of the UI-11 brief). */
export interface VirtualListExtras<T = unknown> {
  /** X2: the keys of the CARDS an item holds, in order (a row of cards holds one per card), stable when the item's own key is not (a
   *  column-count change re-chunks Home's rows, so the row keys mean other cards). The list anchors and restores by the first card's
   *  key when it is given: the reader's card stays, not the row number. Absent: the item key alone, as before. */
  readonly subKeysOf?: ((item: T, index: number) => ReadonlyArray<string>) | null;
  /** Save the place on leaving and restore it on return: the store is createListRestore(...) of src/core/restore.ts. */
  readonly restore?: { readonly store: ListRestore; readonly listId: string } | null;
  /** Name of a CSS custom property (a px length, e.g. "--ts-home-pin-h") holding the height of a bar pinned under the top
   *  strip. The list's "top of the view" is then the bottom of that bar: the anchor (the first row in view) is the first row
   *  BELOW the bar, and a restore puts it there, never under the bar. Read from the list's own element (inherited). */
  readonly pinVar?: string | null;
  /** The caller's "more can be loaded" state (a value that changes when loading more becomes possible or impossible, e.g. `!exhausted`).
   *  The end call (onEndReached) fires again, with the last row drawn, whenever this value differs from the one it last fired with, besides
   *  the row-count rule: the app asks again on every scroll tick and build while the end is near (a level check). Absent: row count only. */
  readonly moreKey?: string | number | boolean | null;
}

/** Rows drawn beyond the view: px above and below, as parts of the view height. */
const OVERSCAN_ABOVE = 0.75;
const OVERSCAN_BELOW = 1.25;
/** Hard cap of rows in the page (plan row UI-11: under 60); masonry: this many cards over all columns. */
const MAX_ROWS = 48;
/** Row gap used until the window's row-gap is read (the token --ts-card-gap is 12 px). */
const GAP_GUESS = 12;
/** Masonry: cards whose measured / estimated ratio corrects the estimates (then the ratio is kept). */
const RATIO_CARDS = 24;
/** Re-measure rounds allowed in one frame before the rest waits for the next frame. */
const MAX_ROUNDS = 6;
/** The column gap of the cells (masonry and the kept focused cell), as the stylesheet's grid uses it. */
const COL_GAP = "var(--ts-vlist-col-gap, var(--ts-card-gap))";

/** In-memory offsets of saved places, per listId, for this page load (ListPlace stores no offset). */
interface SavedOffset {
  key: string | null; px: number; frac: number;
  /** X2: the first card's key of the saved row. */
  sub?: string | null;
  /** U4: the card the reader opened (last pressed or focused) and how far below the pinned bar's bottom it was, with the layout it was
   *  seen in. A different layout (columns, window size, text size) on return anchors on this card instead of the first row. */
  touch?: { key: string; sub?: string | null; off: number } | null;
  sig?: { cols: number; w: number; h: number; font: number };
}
const OFFSETS = new Map<string, SavedOffset>();
/** U11: the same offsets are also kept in sessionStorage (this tab only, 12 lists at most, versioned), so a reload of the page in
 *  between does not lose the offset inside the row. Every access is guarded: storage may be blocked. */
const OFFSET_STORE = "toasty.vl.offsets.v1";
/** X6: the stored object, or {} when the entry is missing, damaged (not JSON, null, an array, a number) or the storage throws:
 *  a damaged entry is replaced by the next write, never left blocking it. */
function readStoreObject(): Record<string, SavedOffset> {
  try {
    const raw = window.sessionStorage.getItem(OFFSET_STORE);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, SavedOffset>) : {};
  } catch {
    return {};
  }
}
function readStoredOffset(listId: string): SavedOffset | undefined {
  try {
    const all = readStoreObject();
    const v = all[listId];
    return v && typeof v === "object" && typeof v.px === "number" && typeof v.frac === "number" ? v : undefined;
  } catch {
    return undefined;
  }
}
function writeStoredOffset(listId: string, v: SavedOffset | null): void {
  try {
    const all = readStoreObject();
    delete all[listId];
    if (v) all[listId] = v;
    const ids = Object.keys(all);
    while (ids.length > 12) delete all[ids.shift() as string];
    window.sessionStorage.setItem(OFFSET_STORE, JSON.stringify(all));
  } catch { /* storage blocked or full: the offset stays in memory only */ }
}

/** In-memory measured heights of a list that has a restore store, per listId, for this page load: kept when the list is
 *  taken out of the page and given back to the engine when the list comes back (Back / Forward), so the rows above the saved
 *  place have their real heights at once (the place lands exactly and the page is as tall as it was; estimates alone were
 *  off by a card's second title line, and at the end of a long list the page was too short to reach the place). Used only
 *  when the cell width, the column count, the form, the gap and the text size are the same as when it was kept. */
interface HeightMemo {
  cellW: number;
  cols: number;
  masonry: boolean;
  gap: number;
  fontPx: number;
  itemH: Map<string, number>;
  counted: Set<string>;
  mSum: number;
  eSum: number;
  ratioUsed: number;
}
const MEMOS = new Map<string, HeightMemo>();
const MEMO_LISTS = 12;

function rootFontPx(): number {
  try {
    const v = parseFloat(getComputedStyle(document.documentElement).fontSize);
    return Number.isFinite(v) ? v : 16;
  } catch {
    return 16;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Fenwick tree of heights (rows, or the cards of one masonry column)
// ---------------------------------------------------------------------------------------------------------------------

class RowHeights {
  n = 0;
  private tree: Float64Array = new Float64Array(1);
  private vals: Float64Array = new Float64Array(0);
  private sum = 0;

  reset(vals: Float64Array): void {
    this.n = vals.length;
    this.vals = vals;
    const t = new Float64Array(this.n + 1);
    let s = 0;
    for (let i = 1; i <= this.n; i++) {
      t[i] += vals[i - 1];
      s += vals[i - 1];
      const j = i + (i & -i);
      if (j <= this.n) t[j] += t[i];
    }
    this.tree = t;
    this.sum = s;
  }
  get(i: number): number {
    return this.vals[i];
  }
  set(i: number, v: number): void {
    const d = v - this.vals[i];
    if (d === 0) return;
    this.vals[i] = v;
    this.sum += d;
    for (let k = i + 1; k <= this.n; k += k & -k) this.tree[k] += d;
  }
  total(): number {
    return this.sum;
  }
  /** Top of entry i (sum of the entries before it). */
  top(i: number): number {
    let s = 0;
    for (let k = Math.min(i, this.n); k > 0; k -= k & -k) s += this.tree[k];
    return s;
  }
  /** The entry that holds offset y (clamped to 0 .. n-1). */
  rowAt(y: number): number {
    if (this.n === 0) return 0;
    if (y <= 0) return 0;
    let pos = 0;
    let rest = y;
    let step = 1;
    while (step * 2 <= this.n) step *= 2;
    for (; step > 0; step >>= 1) {
      const nx = pos + step;
      if (nx <= this.n && this.tree[nx] <= rest) {
        pos = nx;
        rest -= this.tree[nx];
      }
    }
    return Math.min(pos, this.n - 1);
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The engine: model of rows / columns, anchor and view (one per mounted list; mutable, read by render)
// ---------------------------------------------------------------------------------------------------------------------

interface Anchor {
  /** The item at the top of the view and its key (null when the list is empty). */
  index: number;
  key: string | null;
  /** px of the anchor's row (masonry: card) above the view top (negative: the view top is above it). */
  px: number;
  /** X2: the key of the first card of the anchor's item (see subKeysOf), or null/absent. */
  sub?: string | null;
}

/** Drawn rows first..last (rows), or per column [first, last] positions in `cols` (masonry; last < first: none). */
interface Range {
  first: number;
  last: number;
  cols: number[] | null;
}

/** A masonry column's card held in place across a model change: its column, its key, where it is drawn. */
interface Hold {
  key: string;
  y: number;
}

class Engine<T> {
  items: ReadonlyArray<T> = [];
  cols = 1;
  masonry = false;
  keyOf: (item: T, index: number) => string = () => "";
  estimate: (item: T, index: number) => number = () => 0;
  keyIndex = new Map<string, number>();
  /** X2: card key -> the item that holds it (only when subKeysOf is given). */
  subIndex = new Map<string, number>();
  subKeysOf: ((item: T, index: number) => ReadonlyArray<string>) | null = null;
  itemH = new Map<string, number>();
  /** Keys measured so far at this cell width (each counted once into the measured / estimated ratio). */
  counted = new Set<string>();
  mSum = 0;
  eSum = 0;
  ratioUsed = 1;
  cellW = -1;
  gap = GAP_GUESS;
  /** rows form */
  rows = new RowHeights();
  rowCount = 0;
  shift = 0;
  /** masonry form: key -> column (assigned once), each column's load at placement, the column count placed for. */
  place = new Map<string, number>();
  load: number[] = [];
  placeCols = 0;
  colIdx: number[][] = [];
  colOf = new Int32Array(0);
  posOf = new Int32Array(0);
  colH: RowHeights[] = [];
  mShift: number[] = [];
  /** px added under the rows / columns so that measuring items BELOW the view does not change the page's height while
   *  the list's end is not drawn (a running End / Home scroll ends early when the scroll height changes: Firefox, and
   *  Chromium with inexact estimates); negative when the items below were measured taller; back to 0 once the end is
   *  drawn. Both forms. */
  tail = 0;
  /** Recent scroll positions (time ms, scrollY), newest last, for fastUp(). */
  trail: number[] = [];
  noteScroll(y: number): void {
    const t = typeof performance !== "undefined" ? performance.now() : Date.now();
    this.trail.push(t, y);
    while (this.trail.length > 2 && t - this.trail[0] > 200) this.trail.splice(0, 2);
  }
  /** The page moved up by more than a view in the last 200 ms. */
  fastUp(): boolean {
    const n = this.trail.length;
    if (n < 4) return false;
    const t = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (t - this.trail[n - 2] > 200) return false;
    return this.trail[1] - this.trail[n - 1] > this.viewH;
  }
  anchor: Anchor = { index: 0, key: null, px: 0 };
  /** The page was scrolled to its end at the last scroll: keep the end instead of the anchor. */
  atEnd = false;
  listTop = 0;
  inset = 0;
  viewH = 800;
  focusKey: string | null = null;

  rowOf(index: number): number {
    return Math.floor(index / this.cols);
  }
  /** An item's measured height, else its estimate x ratioUsed (0 when not a positive number). */
  itemHeight(i: number): number {
    const it = this.items[i];
    const m = this.itemH.get(this.keyOf(it, i));
    const e = m !== undefined ? m : this.estimate(it, i) * this.ratioUsed;
    return Number.isFinite(e) && e > 0 ? e : 0;
  }
  /** X2: the first card's key of item i (null when no subKeysOf, or the item has no card). */
  subOf(i: number): string | null {
    if (!this.subKeysOf || i < 0 || i >= this.items.length) return null;
    const k = this.subKeysOf(this.items[i], i);
    return k.length > 0 ? k[0] : null;
  }
  /** X2: the item for an anchor / place: by the card's key first (it survives a re-chunking), else by the item key. */
  find(key: string | null, sub: string | null | undefined): number | undefined {
    if (sub !== null && sub !== undefined) {
      const s = this.subIndex.get(sub);
      if (s !== undefined) return s;
    }
    return key !== null ? this.keyIndex.get(key) : undefined;
  }
  /** Height of row r from the measured / estimated item heights. */
  rowEstimate(r: number): number {
    const a = r * this.cols;
    const b = Math.min(this.items.length, a + this.cols);
    let h = 0;
    for (let i = a; i < b; i++) h = Math.max(h, this.itemHeight(i));
    return h + this.gap;
  }
  /** Masonry: give every item without a column the shorter one (estimate plus gap; ties to the first), in item order. */
  ensurePlaced(): void {
    if (this.placeCols !== this.cols) {
      this.place.clear();
      this.load = new Array<number>(this.cols).fill(0);
      this.placeCols = this.cols;
    }
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      const k = this.keyOf(it, i);
      if (this.place.has(k)) continue;
      let c = 0;
      for (let j = 1; j < this.cols; j++) if (this.load[j] < this.load[c]) c = j;
      this.place.set(k, c);
      const est = this.estimate(it, i);
      this.load[c] += (Number.isFinite(est) && est > 0 ? est : 0) + this.gap;
    }
  }
  /** Forget every masonry place (a new list). */
  clearPlaces(): void {
    this.place.clear();
    this.placeCols = 0;
    this.load = [];
  }
  rebuild(): void {
    if (!this.masonry) {
      this.rowCount = Math.ceil(this.items.length / this.cols);
      const vals = new Float64Array(this.rowCount);
      for (let r = 0; r < this.rowCount; r++) vals[r] = this.rowEstimate(r);
      this.rows.reset(vals);
      return;
    }
    this.ensurePlaced();
    const n = this.items.length;
    this.colIdx = [];
    for (let c = 0; c < this.cols; c++) this.colIdx.push([]);
    this.colOf = new Int32Array(n);
    this.posOf = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      const c = this.place.get(this.keyOf(this.items[i], i)) ?? 0;
      this.colOf[i] = c;
      this.posOf[i] = this.colIdx[c].length;
      this.colIdx[c].push(i);
    }
    while (this.colH.length < this.cols) this.colH.push(new RowHeights());
    this.colH.length = this.cols;
    while (this.mShift.length < this.cols) this.mShift.push(0);
    this.mShift.length = this.cols;
    for (let c = 0; c < this.cols; c++) {
      const list = this.colIdx[c];
      const vals = new Float64Array(list.length);
      for (let p = 0; p < list.length; p++) vals[p] = this.itemHeight(list[p]) + this.gap;
      this.colH[c].reset(vals);
    }
    this.rowCount = n > 0 ? 1 : 0; // masonry: only "is there anything" is read from it
  }
  reindex(): void {
    this.keyIndex = new Map();
    this.subIndex = new Map();
    const sk = this.subKeysOf;
    for (let i = 0; i < this.items.length; i++) {
      this.keyIndex.set(this.keyOf(this.items[i], i), i);
      if (sk) for (const k of sk(this.items[i], i)) this.subIndex.set(k, i);
    }
  }
  /** Where row r is drawn, in list coordinates: its model top plus the shift. */
  shownTop(r: number): number {
    return this.rows.top(r) + this.shift;
  }
  /** The row drawn at y (list coordinates). */
  rowAtShown(y: number): number {
    return this.rows.rowAt(y - this.shift);
  }
  /** Masonry: where item i is drawn (list coordinates). */
  cardTop(i: number): number {
    const c = this.colOf[i];
    return this.colH[c].top(this.posOf[i]) + this.mShift[c];
  }
  /** The anchor's unit (row, or card in masonry) for item i: its drawn top and its height (gap included). */
  unitTop(i: number): number {
    return this.masonry ? this.cardTop(i) : this.shownTop(Math.min(this.rowOf(i), this.rowCount - 1));
  }
  unitH(i: number): number {
    if (this.items.length === 0) return 0;
    if (this.masonry) return this.colH[this.colOf[i]].get(this.posOf[i]);
    return this.rows.get(Math.min(this.rowOf(i), this.rowCount - 1));
  }
  /** The list's drawn height (masonry: the taller column, without its last gap). */
  shownHeight(): number {
    return Math.max(0, this.rawHeight() + this.tail);
  }
  /** The drawn height without the tail: rows: the rows plus the shift; masonry: the taller column. */
  rawHeight(): number {
    if (!this.masonry) return Math.max(0, this.rows.total() + this.shift);
    return this.cardsHeight();
  }
  /** Masonry: the taller column's drawn height without the tail. */
  cardsHeight(): number {
    let h = 0;
    for (let c = 0; c < this.cols; c++) {
      if (this.colIdx[c].length === 0) continue;
      h = Math.max(h, this.colH[c].total() + this.mShift[c] - this.gap);
    }
    return Math.max(0, h);
  }
  /** The view top in list coordinates as the anchor says. */
  anchoredViewTop(): number {
    if (this.items.length === 0) return this.anchor.px;
    return this.unitTop(Math.min(this.anchor.index, this.items.length - 1)) + this.anchor.px;
  }
  /** Masonry: the card of column c drawn at y (the column's last card when y is below it), or -1 (empty column). */
  cardAt(c: number, y: number): number {
    const list = this.colIdx[c];
    if (list.length === 0) return -1;
    return list[this.colH[c].rowAt(y - this.mShift[c])];
  }
  /** Take the anchor from a view top (list coordinates). */
  anchorFrom(viewTop: number): void {
    if (this.items.length === 0) {
      this.anchor = { index: 0, key: null, px: viewTop };
      return;
    }
    let index: number;
    if (this.masonry) {
      // The card at the view top with the lowest index (reading order); a column that ended above the view top only
      // counts when no column reaches the view top.
      index = -1;
      let fallback = -1;
      let fallbackBottom = -Infinity;
      for (let c = 0; c < this.cols; c++) {
        const i = this.cardAt(c, viewTop);
        if (i < 0) continue;
        const bottom = this.cardTop(i) + this.unitH(i);
        if (bottom > viewTop) {
          if (index < 0 || i < index) index = i;
        } else if (bottom > fallbackBottom) {
          fallbackBottom = bottom;
          fallback = i;
        }
      }
      if (index < 0) index = fallback;
      if (index < 0) index = 0;
    } else {
      index = Math.min(this.rowAtShown(viewTop) * this.cols, this.items.length - 1);
      // X2: a list with card keys (Home's For you) anchors on the first CARD at or below the view top: when the row at the view top is
      // already partly above it and the next row's top is near (within half a view), the next row is the anchor, at a negative offset.
      // Through a column-count or width change the reader's card then keeps its distance below the bar, not a part of a row that
      // holds other cards afterwards.
      if (this.subKeysOf && this.subOf(index) !== null && index + this.cols < this.items.length && viewTop > this.unitTop(index) + 0.5) {
        const nx = index + this.cols;
        const d = this.unitTop(nx) - viewTop;
        if (d >= 0 && d <= this.viewH * 0.5 && this.subOf(nx) !== null) index = nx;
      }
    }
    this.anchor = { index, key: this.keyOf(this.items[index], index), px: viewTop - this.unitTop(index), sub: this.subOf(index) };
  }
  /** Set the shift (masonry: the anchor's column's) so that the anchor is drawn where the view top `viewTop` already
   *  is (nothing on screen moves). */
  holdView(viewTop: number): void {
    if (this.items.length === 0) {
      this.shift = 0;
      for (let c = 0; c < this.mShift.length; c++) this.mShift[c] = 0;
      return;
    }
    const i = Math.min(this.anchor.index, this.items.length - 1);
    if (this.masonry) {
      const c = this.colOf[i];
      this.mShift[c] = viewTop - this.anchor.px - this.colH[c].top(this.posOf[i]);
    } else {
      this.shift = viewTop - this.anchor.px - this.rows.top(Math.min(this.rowOf(i), this.rowCount - 1));
    }
  }
  /** X4 (masonry): the first card whose top is at or below the view top and within half a view of it (the reader's card under the bar), as an
   *  anchor at a negative offset; null when there is none. Used when the column count changes and every card is placed again: the card
   *  partly under the bar cannot hold, the first card below it can. */
  firstCardBelow(viewTop: number): Anchor | null {
    if (!this.masonry || this.items.length === 0) return null;
    let best = -1;
    let bestTop = Infinity;
    for (let c = 0; c < this.cols; c++) {
      const list = this.colIdx[c];
      if (list.length === 0) continue;
      let p = this.colH[c].rowAt(viewTop - this.mShift[c]);
      while (p < list.length && this.cardTop(list[p]) < viewTop - 0.5) p++;
      if (p >= list.length) continue;
      const i = list[p];
      const t = this.cardTop(i);
      if (t - viewTop <= this.viewH * 0.5 && t < bestTop - 0.5) { best = i; bestTop = t; }
    }
    if (best < 0) return null;
    return { index: best, key: this.keyOf(this.items[best], best), px: viewTop - bestTop, sub: null };
  }
  /** X4 (rows): the first item of the first row that starts at or below the view top, within half a view of it, as an anchor at a negative
   *  offset; null when the row at the view top starts at it or there is no such row. */
  firstRowBelow(viewTop: number): Anchor | null {
    if (this.masonry || this.items.length === 0) return null;
    const r = this.rowAtShown(viewTop);
    if (this.shownTop(r) >= viewTop - 0.5 || r + 1 >= this.rowCount) return null;
    const top = this.shownTop(r + 1);
    if (top - viewTop > this.viewH * 0.5) return null;
    const index = Math.min((r + 1) * this.cols, this.items.length - 1);
    return { index, key: this.keyOf(this.items[index], index), px: viewTop - top, sub: this.subOf(index) };
  }
  /** Masonry: for each column, the card at the view top and where it is drawn (to hold it across a model change). */
  holds(viewTop: number): (Hold | null)[] {
    const out: (Hold | null)[] = [];
    if (!this.masonry) return out;
    for (let c = 0; c < this.cols; c++) {
      const i = this.cardAt(c, viewTop);
      out.push(i < 0 ? null : { key: this.keyOf(this.items[i], i), y: this.cardTop(i) });
    }
    return out;
  }
  /** Masonry: put back the held cards of the columns other than the anchor's (a column without one follows the
   *  anchor's column). */
  applyHolds(h: (Hold | null)[]): void {
    if (!this.masonry || this.items.length === 0) return;
    const a = this.colOf[Math.min(this.anchor.index, this.items.length - 1)];
    for (let c = 0; c < this.cols; c++) {
      if (c === a) continue;
      const hold = c < h.length ? h[c] : null;
      const i = hold ? this.keyIndex.get(hold.key) : undefined;
      if (hold && i !== undefined && this.colOf[i] === c) this.mShift[c] = hold.y - this.colH[c].top(this.posOf[i]);
      else this.mShift[c] = this.mShift[a];
    }
  }
  range(): Range {
    if (this.items.length === 0) return { first: 0, last: -1, cols: this.masonry ? [] : null };
    const top = this.anchoredViewTop();
    const visible = Math.max(0, this.viewH - this.inset);
    const lo = top - this.viewH * OVERSCAN_ABOVE;
    const hi = top + visible + this.viewH * OVERSCAN_BELOW;
    if (this.masonry) {
      const out: number[] = [];
      const cap = Math.max(1, Math.floor(MAX_ROWS / this.cols));
      for (let c = 0; c < this.cols; c++) {
        const t = this.colH[c];
        const s = this.mShift[c];
        if (t.n === 0) {
          out.push(0, -1);
          continue;
        }
        // A column that ends above the band draws its last card, one that starts below it its first (just outside
        // the view): its head is then drawn and its shift goes back to 0 (measure), as in the rows form.
        let first = t.rowAt(lo - s);
        let last = t.rowAt(hi - s);
        if (last - first + 1 > cap) {
          const vFirst = t.rowAt(top - s);
          const vLast = t.rowAt(top + visible - s);
          const budget = cap - (vLast - vFirst + 1);
          if (budget <= 0) {
            first = vFirst;
            last = vFirst + cap - 1;
          } else {
            const up = Math.min(vFirst - first, Math.floor(budget / 3));
            first = vFirst - up;
            last = Math.min(last, vLast + (budget - up));
          }
        }
        out.push(first, last);
      }
      return { first: 0, last: -1, cols: out };
    }
    let first = this.rowAtShown(lo);
    let last = this.rowAtShown(hi);
    if (last - first + 1 > MAX_ROWS) {
      // Too many short rows: keep the rows in view, cut the overscan (a third above, the rest below).
      const vFirst = this.rowAtShown(top);
      const vLast = this.rowAtShown(top + visible);
      const budget = MAX_ROWS - (vLast - vFirst + 1);
      if (budget <= 0) {
        first = vFirst;
        last = vFirst + MAX_ROWS - 1;
      } else {
        const up = Math.min(vFirst - first, Math.floor(budget / 3));
        first = vFirst - up;
        last = Math.min(last, vLast + (budget - up));
      }
    }
    return { first, last, cols: null };
  }
  visibleItems(): { first: number; last: number } {
    if (this.items.length === 0) return { first: 0, last: -1 };
    const top = this.anchoredViewTop();
    const bottom = top + Math.max(0, this.viewH - this.inset);
    if (this.masonry) {
      let first = -1;
      let last = -1;
      for (let c = 0; c < this.cols; c++) {
        const list = this.colIdx[c];
        if (list.length === 0) continue;
        const t = this.colH[c];
        const s = this.mShift[c];
        for (let p = t.rowAt(top - s); p < list.length; p++) {
          const y = t.top(p) + s;
          if (y >= bottom) break;
          if (y + t.get(p) - this.gap <= top) continue;
          const i = list[p];
          if (first < 0 || i < first) first = i;
          if (i > last) last = i;
        }
      }
      return first < 0 ? { first: 0, last: -1 } : { first, last };
    }
    const r0 = this.rowAtShown(Math.max(this.shift, top));
    const r1 = this.rowAtShown(bottom - 1);
    return { first: r0 * this.cols, last: Math.min(this.items.length - 1, r1 * this.cols + this.cols - 1) };
  }
  /** The indexes of exactly the items that are at least partly inside the view (the part of the view under the fixed top
   *  strip is not counted), ascending. Rows: an item counts by its own height, not by its row's (a short item in a tall
   *  row may end above the view). Masonry: the cards of every column. */
  visibleSet(): number[] {
    const out: number[] = [];
    if (this.items.length === 0) return out;
    const top = this.anchoredViewTop();
    const bottom = top + Math.max(0, this.viewH - this.inset);
    if (this.masonry) {
      for (let c = 0; c < this.cols; c++) {
        const list = this.colIdx[c];
        if (list.length === 0) continue;
        const t = this.colH[c];
        const s = this.mShift[c];
        for (let p = t.rowAt(top - s); p < list.length; p++) {
          const y = t.top(p) + s;
          if (y >= bottom) break;
          if (y + t.get(p) - this.gap <= top) continue;
          out.push(list[p]);
        }
      }
      out.sort((a, b) => a - b);
      return out;
    }
    const r0 = this.rowAtShown(Math.max(this.shift, top));
    const r1 = this.rowAtShown(bottom - 1);
    for (let r = r0; r <= r1; r++) {
      const y = this.shownTop(r);
      if (y >= bottom) break;
      const b = Math.min(this.items.length, r * this.cols + this.cols);
      for (let i = r * this.cols; i < b; i++) if (y + this.itemHeight(i) > top) out.push(i);
    }
    return out;
  }
  /** The last item of some column (masonry) or the last row (rows) is drawn. */
  endDrawn(r: Range): boolean {
    if (this.items.length === 0) return false;
    if (this.masonry && r.cols) {
      for (let c = 0; c < this.cols; c++) {
        const n = this.colIdx[c].length;
        if (n > 0 && r.cols[2 * c + 1] >= n - 1) return true;
      }
      return false;
    }
    return r.last >= this.rowCount - 1;
  }
}

function sameRange(a: Range, b: Range): boolean {
  if (a.first !== b.first || a.last !== b.last) return false;
  if (a.cols === null || b.cols === null) return a.cols === b.cols;
  if (a.cols.length !== b.cols.length) return false;
  for (let i = 0; i < a.cols.length; i++) if (a.cols[i] !== b.cols[i]) return false;
  return true;
}

function sameIndexes(a: ReadonlyArray<number>, b: ReadonlyArray<number>): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function bodyInset(): number {
  try {
    const v = parseFloat(getComputedStyle(document.body).paddingTop);
    return Number.isFinite(v) ? v : 0;
  } catch {
    return 0;
  }
}

/** The height of the pinned bar named by `pinVar`, read at `el` (0 when there is none). */
function pinHeight(el: Element | null, pinVar: string | null | undefined): number {
  if (!el || !pinVar) return 0;
  try {
    const v = parseFloat(getComputedStyle(el).getPropertyValue(pinVar));
    return Number.isFinite(v) && v > 0 ? v : 0;
  } catch {
    return 0;
  }
}

function pageScrollY(): number {
  return window.scrollY || document.documentElement.scrollTop || 0;
}

function pageAtEnd(): boolean {
  const el = document.scrollingElement || document.documentElement;
  return pageScrollY() > 0 && pageScrollY() + window.innerHeight >= el.scrollHeight - 2;
}

/** The window's row gap in px (the stylesheet sets it from --ts-vlist-gap), or null when it cannot be read. */
function rowGapOf(el: Element): number | null {
  try {
    const v = parseFloat(getComputedStyle(el).rowGap);
    return Number.isFinite(v) && v >= 0 ? v : null;
  } catch {
    return null;
  }
}

/** Width and left edge of column c of n (the grid's columns: equal, with the column gap between them). */
function colWidth(n: number): string {
  return "calc((100% - " + (n - 1) + " * " + COL_GAP + ") / " + n + ")";
}
function colLeft(c: number, n: number): string {
  return c === 0 ? "0px" : "calc(" + c + " * ((100% - " + (n - 1) + " * " + COL_GAP + ") / " + n + " + " + COL_GAP + "))";
}

// ---------------------------------------------------------------------------------------------------------------------
// The component
// ---------------------------------------------------------------------------------------------------------------------

type Pending = { index: number; key: string | null; sub?: string | null; px: number; frac: number | null; fromProp: boolean };

export function VirtualList<T>(props: VirtualListProps<T> & VirtualListExtras<T>): React.ReactElement {
  const cols = Math.max(1, Math.floor(props.columns ?? 1) || 1);
  const wantMasonry = props.layout === "masonry";
  const masonry = wantMasonry && cols > 1;
  const engRef = React.useRef<Engine<T> | null>(null);
  if (engRef.current === null) engRef.current = new Engine<T>();
  const eng = engRef.current;
  eng.keyOf = props.keyOf;
  eng.estimate = props.estimateHeight;
  eng.subKeysOf = props.subKeysOf ?? null;

  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const probeRef = React.useRef<HTMLDivElement | null>(null);
  const windowRef = React.useRef<HTMLDivElement | null>(null);
  const [, setTick] = React.useState(0);
  const mounted = React.useRef(false);
  const renderedRange = React.useRef<Range>({ first: 0, last: -1, cols: null });
  const lastDropped = React.useRef(props.droppedHead ?? 0);
  /** A restore waiting for its item (frac: the offset as a part of the row, used when the row's height changed). */
  const pending = React.useRef<Pending | null>(null);
  const lastRestoreIndex = React.useRef<number | null | undefined>(undefined);
  const tookStore = React.useRef(false);
  const restoredNow = React.useRef(false);
  /** The reader has used the wheel, a key, a touch or the mouse on this page since the list mounted. */
  const userMoved = React.useRef(false);
  /** The heights this list had when it was left (MEMOS), kept for this mount: a column count that settles after the first
   *  render (the grid reads its width first) clears the measured heights, and they are given back when the count matches. */
  const memoRef = React.useRef<HeightMemo | null>(null);
  /** The saved place just applied (this mount, for 2 s, until the reader moves the page): a column count that settles after
   *  the first render (the grid reads its width first) would otherwise keep the place of the first render's guess. */
  const placeTarget = React.useRef<{ key: string | null; px: number; frac: number | null } | null>(null);
  const placeTimer = React.useRef(0);
  /** The model moved the anchor (items, columns, restore): the next measure scrolls the page to it. */
  const scrollNeeded = React.useRef(false);
  const rounds = React.useRef(0);
  const endFiredFor = React.useRef(-1);
  const moreFiredFor = React.useRef<string | number | boolean | null | undefined>(undefined);
  const lastVisible = React.useRef<{ first: number; last: number }>({ first: -1, last: -2 });
  const roRef = React.useRef<ResizeObserver | null>(null);
  const observed = React.useRef(new Set<Element>());
  const saveRef = React.useRef<() => void>(() => undefined);
  const staleY = React.useRef<number | null>(null); // page y at a window resize that changed the pinned bar's height; the anchor is not yet taken again
  const touchKey = React.useRef<string | null>(null); // the cell (row) last pressed or focused (U4)
  const touchSub = React.useRef<string | null>(null); // X2: the card inside it (data-vl-touch), when the list has card keys
  /** Keys drawn by the last render; on a change of the column count or form they are all drawn once more (the new
   *  range comes from estimates until measured: a card on screen must not leave the page for one render, B16). */
  const drawnKeys = React.useRef<string[]>([]);
  const carry = React.useRef<Set<string> | null>(null);
  const carriedRef = React.useRef(false);
  const cb = React.useRef(props);
  cb.current = props;
  /** onVisibleItems: the set last passed on, and the animation frame waiting to pass on a changed one. */
  const lastSet = React.useRef<number[]>([]);
  const setFrame = React.useRef(0);
  /** The generation of the last render: a different value is a NEW list (items placed again, the view at the list's start). */
  const lastGen = React.useRef<number | undefined>(props.generation);
  const genChanged = props.generation !== undefined && lastGen.current !== undefined && props.generation !== lastGen.current;
  lastGen.current = props.generation;
  if (genChanged) {
    // The new list's place comes from the props again: restoreIndex is read once more (also when its value is unchanged).
    lastRestoreIndex.current = undefined;
    pending.current = null;
  }

  /** Give the engine the heights kept at the last leave, when they were measured for this column count and form and text size. */
  const seedMemo = (): void => {
    const memo = memoRef.current;
    if (!memo || memo.cols !== cols || memo.masonry !== masonry || Math.abs(memo.fontPx - rootFontPx()) > 0.01) return;
    eng.itemH = new Map(memo.itemH);
    eng.counted = new Set(memo.counted);
    eng.mSum = memo.mSum;
    eng.eSum = memo.eSum;
    eng.ratioUsed = memo.ratioUsed;
    eng.cellW = memo.cellW;
    eng.gap = memo.gap;
  };

  // ---- restore inputs: the store once per mount; the restoreIndex prop whenever it changes ----
  if (!tookStore.current) {
    tookStore.current = true;
    const cfg = props.restore ?? null;
    if (cfg) {
      let place: { index: number; key: string | null } | null = null;
      try {
        place = cfg.store.take(cfg.listId);
      } catch (err) {
        console.error("[toasty] VirtualList could not read the list place", err);
        place = null;
      }
      const mem = OFFSETS.get(cfg.listId) ?? readStoredOffset(cfg.listId);
      OFFSETS.delete(cfg.listId);
      writeStoredOffset(cfg.listId, null);
      const memo = MEMOS.get(cfg.listId);
      MEMOS.delete(cfg.listId);
      memoRef.current = place ? memo ?? null : null;
      seedMemo();
      if (place) {
        const fits = mem !== undefined && mem.key === place.key;
        pending.current = { index: place.index, key: place.key, sub: fits ? mem.sub ?? null : null, px: fits ? mem.px : 0, frac: fits ? mem.frac : null, fromProp: false };
        // U4: the layout differs from the one the place was saved in (a resize in between, another column count or text size):
        // the first row no longer says where the opened card is. Anchor on the card the reader opened, at the same distance
        // below the bar (clamped to the room, below).
        const s = mem?.sig;
        const differs = !!s && (s.cols !== cols || Math.abs(s.w - window.innerWidth) > 1 || Math.abs(s.h - window.innerHeight) > 1 || Math.abs(s.font - rootFontPx()) > 0.01);
        if (differs && mem?.touch) pending.current = { index: place.index, key: mem.touch.key, sub: mem.touch.sub ?? null, px: -Math.max(0, mem.touch.off), frac: null, fromProp: false };
      }
    }
  }
  if (props.restoreIndex !== lastRestoreIndex.current) {
    lastRestoreIndex.current = props.restoreIndex;
    const ri = props.restoreIndex;
    if (ri !== null && ri !== undefined && Number.isFinite(ri) && ri >= 0 && pending.current === null) {
      pending.current = { index: Math.floor(ri), key: null, px: 0, frac: null, fromProp: true };
    }
  }

  // ---- sync the model with the props (render phase; nothing on screen moves: the shift holds the view) ----
  if (props.items !== eng.items || cols !== eng.cols || masonry !== eng.masonry || genChanged) {
    let old = eng.anchor;
    let reapplied = false;
    const viewBefore = eng.anchoredViewTop();
    const oldUnitH = eng.items.length > 0 ? eng.unitH(Math.min(old.index, eng.items.length - 1)) : 0;
    const held = eng.holds(viewBefore);
    const formChanged = cols !== eng.cols || masonry !== eng.masonry;
    if (formChanged && !genChanged && mounted.current && eng.items.length > 0) {
      // X4: a column-count change places the cards again: the card partly under the bar cannot hold, the first card at or below it can.
      const below = eng.masonry ? eng.firstCardBelow(viewBefore) : eng.firstRowBelow(viewBefore);
      if (below !== null) old = below;
    }
    if ((formChanged || genChanged) && mounted.current) carry.current = new Set(drawnKeys.current);
    const dropped = props.droppedHead ?? 0;
    const shift = dropped - lastDropped.current;
    lastDropped.current = dropped;
    if (genChanged) {
      // A new generation is a new list, said by the caller: every place is forgotten, whatever the keys are.
      eng.clearPlaces();
      eng.tail = 0;
    } else if (wantMasonry && props.generation === undefined && props.items !== eng.items) {
      // No generation given: the list guesses. A new list (emptied, or a head that does not continue the old list) forgets the masonry places (the app clears
      // them on a new generation: refresh, control change). A continuation: the old list less `shift` head items, or a
      // head that is two consecutive items of the old list (head rows dropped without droppedHead).
      const oldItems = eng.items;
      const n = props.items.length;
      let continued = false;
      if (n > 0 && oldItems.length > 0) {
        const k0 = props.keyOf(props.items[0], 0);
        const s = Math.max(0, shift);
        if (s < oldItems.length && props.keyOf(oldItems[s], s) === k0) continued = true;
        else {
          const at = eng.keyIndex.get(k0);
          if (at !== undefined && n > 1 && at + 1 < oldItems.length && props.keyOf(oldItems[at + 1], at + 1) === props.keyOf(props.items[1], 1)) continued = true;
        }
      }
      if (!continued) eng.clearPlaces();
    }
    eng.items = props.items;
    eng.cols = cols;
    eng.masonry = masonry;
    if (formChanged) {
      eng.itemH.clear();
      eng.counted.clear();
      eng.mSum = 0;
      eng.eSum = 0;
      seedMemo();
    }
    eng.reindex();
    eng.rebuild();
    if (props.items.length === 0) {
      eng.anchor = { index: 0, key: null, px: Math.min(old.px, 0) };
    } else {
      // Find the anchor item again: by key, else by the head shift (droppedHead), else clamp.
      let idx = eng.find(old.key, old.sub);
      if (idx === undefined) idx = old.index - (shift > 0 ? shift : 0);
      idx = Math.max(0, Math.min(idx, props.items.length - 1));
      const newUnitH = eng.unitH(idx);
      let px = old.px;
      if (formChanged && oldUnitH > 0 && px > 0) px = (px / oldUnitH) * newUnitH;
      const t = placeTarget.current;
      if (formChanged && t !== null && t.key !== null) {
        const ti = eng.keyIndex.get(t.key);
        if (ti !== undefined) {
          // The saved place again, in the settled form: exact px when the kept heights fit (same row), else the same part of the row.
          idx = ti;
          const th = eng.unitH(ti);
          px = eng.itemH.size > 0 || t.frac === null ? Math.min(t.px, Math.max(0, th - 1)) : t.frac * th;
          reapplied = true;
        }
      }
      if (old.key !== null && px > 0 && px >= newUnitH) px = Math.max(0, newUnitH - 1);
      eng.anchor = { index: idx, key: eng.keyOf(props.items[idx], idx), px, sub: eng.subOf(idx) };
      if (reapplied) {
        eng.atEnd = false;
        scrollNeeded.current = true;
      }
      if (genChanged) {
        // The new list starts at its first item (a restoreIndex prop, if any, takes over below). A view that is inside the
        // list is scrolled to the list's start; a view above it stays where it is.
        eng.anchor = { index: 0, key: eng.keyOf(props.items[0], 0), px: Math.min(viewBefore, 0), sub: eng.subOf(0) };
        eng.atEnd = false;
        if (viewBefore > 0) scrollNeeded.current = true;
      }
    }
    if (mounted.current && !genChanged && !reapplied) {
      eng.holdView(viewBefore);
      eng.applyHolds(formChanged ? [] : held);
    } else {
      eng.shift = 0;
      for (let c = 0; c < eng.mShift.length; c++) eng.mShift[c] = 0;
    }
  }

  // A waiting restore whose item has arrived becomes the anchor.
  const waiting = pending.current;
  if (waiting !== null && props.items.length > 0) {
    let idx = eng.find(waiting.key, waiting.sub);
    if (idx === undefined && waiting.index < props.items.length) idx = waiting.index;
    if (idx !== undefined) {
      const rowH = eng.unitH(idx);
      // A negative px: the card is to sit that far below the bar's bottom; never farther than the room under the bar leaves
      // (a short window), so the card is on screen (U4).
      const room = Math.max(0, window.innerHeight - (eng.inset > 0 ? eng.inset : bodyInset() + pinHeight(rootRef.current, props.pinVar)) - rowH);
      const px = waiting.px < 0 ? -Math.min(-waiting.px, room) : waiting.frac !== null && waiting.px >= rowH ? waiting.frac * rowH : Math.min(waiting.px, Math.max(0, rowH - 1));
      eng.anchor = { index: idx, key: eng.keyOf(props.items[idx], idx), px, sub: eng.subOf(idx) };
      eng.shift = 0;
      for (let c = 0; c < eng.mShift.length; c++) eng.mShift[c] = 0;
      eng.atEnd = false;
      if (!waiting.fromProp && waiting.key !== null) {
        placeTarget.current = { key: waiting.key, px: waiting.px, frac: waiting.frac };
        if (placeTimer.current !== 0) window.clearTimeout(placeTimer.current);
        placeTimer.current = window.setTimeout(() => { placeTarget.current = null; }, 2000);
      }
      pending.current = null;
      scrollNeeded.current = true;
      restoredNow.current = true; // onRestored follows the scroll, in the layout effect
    }
  }

  const range = eng.range();
  renderedRange.current = range;

  // ---- the page side ----
  /** onVisibleItems: the exact set, only when it changed, from an animation frame (after layout, never during render),
   *  at most once per frame. */
  const emitSet = (): void => {
    setFrame.current = 0;
    const fn = cb.current.onVisibleItems;
    if (!fn || !mounted.current) return;
    const s = (engRef.current as Engine<T>).visibleSet();
    if (sameIndexes(s, lastSet.current)) return;
    lastSet.current = s;
    try {
      fn(s.slice());
    } catch (err) {
      console.error("[toasty] VirtualList onVisibleItems failed", err);
    }
  };
  const reportVisible = (): void => {
    const e = engRef.current as Engine<T>;
    if (cb.current.onVisibleItems && setFrame.current === 0 && !sameIndexes(e.visibleSet(), lastSet.current)) {
      setFrame.current = requestAnimationFrame(emitSet);
    }
    const v = e.visibleItems();
    if (v.first === lastVisible.current.first && v.last === lastVisible.current.last) return;
    lastVisible.current = v;
    if (v.last < v.first) return;
    try {
      cb.current.onVisibleRange?.(v.first, v.last);
    } catch (err) {
      console.error("[toasty] VirtualList onVisibleRange failed", err);
    }
  };

  /** Measure the drawn cells, update the model and keep the anchor (or the page end) in its place. */
  const measure = (): void => {
    const root = rootRef.current;
    const win = windowRef.current;
    if (!root || !win || !root.isConnected) return;
    const e = engRef.current as Engine<T>;
    const y = pageScrollY();
    // Where the anchor is drawn now (list coordinates), before anything below changes the model.
    const want = e.anchoredViewTop();
    const held = e.holds(want);
    const heightBefore = e.shownHeight();
    const listTop = root.getBoundingClientRect().top + y;
    // Something above the list changed height: follow it only while the view top is inside this list (a list off
    // screen never scrolls the page).
    const followList = Math.abs(listTop - e.listTop) > 0.5 && want >= 0 && want < heightBefore;
    e.listTop = listTop;
    // The pinned bar's height is written by the screen after the list's first layout (and changes with the text size): when
    // it differs from the inset in use, the view top moves. Before the reader has moved the page the anchor keeps its place
    // (the page is scrolled to it again, so the restored row is the first one BELOW the bar); afterwards the page stays and
    // the anchor is taken again from the view.
    let holdAnchor = false;
    const inset = bodyInset() + pinHeight(root, cb.current.pinVar);
    if (Math.abs(inset - e.inset) > 0.5) {
      e.inset = inset;
      if (userMoved.current || e.items.length === 0) e.anchorFrom(y + e.inset - e.listTop);
      else holdAnchor = true;
    }
    // Reads first (fractional sizes: rounding would add up over many items), then model writes, then at most one scroll.
    const cells: { el: HTMLElement; key: string; i: number; h: number }[] = [];
    let w = -1;
    for (const el of Array.from(win.children) as HTMLElement[]) {
      const k = el.getAttribute("data-vl-key");
      if (k === null) continue;
      const i = e.keyIndex.get(k);
      if (i === undefined) continue;
      // rows: a kept (focused, outside the window) cell is alone, its row is not measured from it
      if (!e.masonry && el.hasAttribute("data-vl-kept")) continue;
      const cr = el.getBoundingClientRect();
      if (w < 0) w = cr.width;
      cells.push({ el, key: k, i, h: cr.height });
    }
    const gapRead = rowGapOf(win);
    let gapChanged = false;
    if (gapRead !== null && Math.abs(gapRead - e.gap) > 0.25) {
      e.gap = gapRead;
      gapChanged = true;
    }
    let widthChanged = false;
    if (w >= 0 && Math.abs(w - e.cellW) > 0.5) {
      widthChanged = e.cellW >= 0;
      e.cellW = w;
    }
    const ai = e.items.length > 0 ? Math.min(e.anchor.index, e.items.length - 1) : 0;
    const oldAnchorH = e.unitH(ai);
    const totalBefore = heightBefore;
    if (widthChanged) {
      e.itemH.clear();
      e.counted.clear();
      e.mSum = 0;
      e.eSum = 0;
    }
    // The measured / estimated ratio: each item (rows: each row's tallest) counted once per cell width.
    const rowMax = new Map<number, { h: number; est: number; first: string }>();
    for (const c of cells) {
      const est = e.estimate(e.items[c.i], c.i);
      const estOk = Number.isFinite(est) && est > 0 ? est : 0;
      if (e.masonry) {
        if (!e.counted.has(c.key)) {
          e.counted.add(c.key);
          if (estOk > 0) {
            e.mSum += c.h;
            e.eSum += estOk;
          }
        }
      } else {
        const r = e.rowOf(c.i);
        const m = rowMax.get(r);
        if (!m) rowMax.set(r, { h: c.h, est: estOk, first: e.keyOf(e.items[r * e.cols], r * e.cols) });
        else {
          m.h = Math.max(m.h, c.h);
          m.est = Math.max(m.est, estOk);
        }
      }
      e.itemH.set(c.key, c.h);
    }
    if (!e.masonry) {
      rowMax.forEach((m) => {
        if (e.counted.has(m.first)) return;
        e.counted.add(m.first);
        if (m.est > 0) {
          e.mSum += m.h;
          e.eSum += m.est;
        }
      });
    }
    // Masonry: the ratio is taken from the first RATIO_CARDS cards only, then kept: a ratio change re-sizes every
    // unmeasured card at once (thousands), which would move the list's end under a running End scroll.
    const ratio = e.eSum > 0 && (!e.masonry || e.counted.size <= RATIO_CARDS) ? e.mSum / e.eSum : e.ratioUsed;
    const ratioMoved = Math.abs(ratio / e.ratioUsed - 1) > 0.01;
    if (ratioMoved) e.ratioUsed = ratio;
    if (widthChanged || ratioMoved || gapChanged) {
      // New cell width (resize, side panel, columns), gap or estimate ratio: the model is rebuilt; the anchor item keeps
      // its place on screen (holdView below), its offset scaled with its row / card on a new width.
      e.rebuild();
      const newH = e.unitH(ai);
      if (widthChanged && oldAnchorH > 0 && e.anchor.px > 0) e.anchor.px = Math.min((e.anchor.px / oldAnchorH) * newH, Math.max(0, newH - 1));
    }
    if (e.masonry) {
      for (const c of cells) {
        const t = e.colH[e.colOf[c.i]];
        const p = e.posOf[c.i];
        const v = c.h + e.gap;
        if (Math.abs(v - t.get(p)) > 0.25) t.set(p, v);
      }
    } else {
      rowMax.forEach((m, r) => {
        const v = m.h + (r < e.rowCount - 1 ? e.gap : 0);
        if (Math.abs(v - e.rows.get(r)) > 0.25) e.rows.set(r, v);
      });
    }
    // Rows / cards above the anchor changed: the shift absorbs it, the page is not scrolled (a smooth scroll goes on).
    e.holdView(want);
    e.applyHolds(held);
    // The head is drawn: the shift goes back to 0, with one scroll that leaves the view as it is.
    let normalized = false;
    const rr = renderedRange.current;
    if (e.masonry && rr.cols && e.items.length > 0) {
      const a = e.colOf[ai];
      // The band above the view reaches the list's top: every column's head must sit at 0 (content drawn above the
      // list's top could never be scrolled to).
      const nearTop = e.anchoredViewTop() - e.viewH * OVERSCAN_ABOVE <= 0;
      const headDrawn = (c: number): boolean => nearTop || (rr.cols !== null && rr.cols[2 * c] === 0 && rr.cols[2 * c + 1] >= 0);
      if (e.anchoredViewTop() <= 0 && !scrollNeeded.current) {
        // The view top is at or above the list's start (Home, a jump to the top): the user looks at the head, so the
        // heads go to 0 where they are, without a compensating scroll.
        for (let c = 0; c < e.cols; c++) e.mShift[c] = 0;
        e.anchorFrom(y + e.inset - e.listTop);
      } else if (headDrawn(a) && Math.abs(e.mShift[a]) > 0.25) {
        const d = e.mShift[a];
        for (let c = 0; c < e.cols; c++) e.mShift[c] -= d;
        // A fast scroll up (Home, a drag of the scrollbar: more than a view in the last 200 ms) is not cut short by a
        // compensating scroll (Firefox stops a smooth scroll at any scrollTo): the cards move under it instead.
        if (e.fastUp()) e.anchorFrom(y + e.inset - e.listTop);
        else normalized = true;
      }
      for (let c = 0; c < e.cols; c++) {
        if (c !== a && headDrawn(c) && Math.abs(e.mShift[c]) > 0.25) e.mShift[c] = 0;
      }
    } else if (!e.masonry && rr.first === 0 && rr.last >= 0 && Math.abs(e.shift) > 0.25) {
      e.shift = 0;
      normalized = true;
    }
    {
      // Keep the page's height while the end is not drawn (see `tail`); at the end it is the rows' / columns' own height.
      const raw = e.rawHeight();
      // The tail may also be negative (items measured taller), but the list's bottom stays at least one view below
      // the drawn band, so an item drawn past the bottom can never be seen.
      const minTail = e.anchoredViewTop() + e.viewH * (2 + OVERSCAN_BELOW) - raw;
      e.tail = e.endDrawn(e.range()) || e.items.length === 0 ? 0 : Math.max(minTail, heightBefore - raw);
    }
    // The drawn sizes and places follow the model (also when React's last values equal the new ones).
    const height = e.shownHeight() + "px";
    if (root.style.height !== height) root.style.height = height;
    if (e.masonry) {
      if (win.style.transform !== "translateY(0px)") win.style.transform = "translateY(0px)";
      for (const el of Array.from(win.children) as HTMLElement[]) {
        const k = el.getAttribute("data-vl-key");
        const i = k === null ? undefined : e.keyIndex.get(k);
        if (i === undefined) continue;
        const tr = "translateY(" + e.cardTop(i) + "px)";
        if (el.style.transform !== tr) el.style.transform = tr;
      }
    } else {
      const first = rr.first;
      const tr = "translateY(" + (e.rowCount > 0 && rr.last >= first ? e.shownTop(first) : 0) + "px)";
      if (win.style.transform !== tr) win.style.transform = tr;
    }
    const se = document.scrollingElement || document.documentElement;
    let target = y;
    // X5: a reader who has not moved the page and is at its very top (y <= 1) stays at the top when the layout above or around the list
    // changes (a text-size change grows the head line and the pinned row): the anchor is taken from the view again, not held.
    const keepTop = y <= 1 && !userMoved.current && !scrollNeeded.current && !normalized && (followList || holdAnchor);
    if (keepTop) e.anchorFrom(y + e.inset - e.listTop);
    if (keepTop) target = y;
    else if (scrollNeeded.current || normalized || followList || holdAnchor) target = e.listTop + e.anchoredViewTop() - e.inset;
    else if (e.atEnd && Math.abs(e.shownHeight() - totalBefore) > 0.25) target = se.scrollHeight - window.innerHeight;
    target = Math.max(0, target);
    scrollNeeded.current = false;
    if (Math.abs(target - y) >= 1) window.scrollTo(0, Math.round(target));
  };

  /** Re-render when the cells to draw changed. */
  const follow = (): void => {
    const e = engRef.current as Engine<T>;
    if (!sameRange(e.range(), renderedRange.current)) setTick((t) => t + 1);
    else reportVisible();
  };

  const handlers = React.useRef({ measure, follow });
  handlers.current = { measure, follow };

  // Mount: listeners, the observer, the focus keeper, the place saver. Declared before the per-render effect so it runs first.
  React.useLayoutEffect(() => {
    const e = engRef.current as Engine<T>;
    const root = rootRef.current;
    e.inset = bodyInset() + pinHeight(root, cb.current.pinVar);
    e.viewH = window.innerHeight;
    if (root) e.listTop = root.getBoundingClientRect().top + pageScrollY();
    // The real gap, before the first measure: masonry places (load = estimate + gap) are made with it, not the guess.
    const g = windowRef.current ? rowGapOf(windowRef.current) : null;
    if (g !== null && Math.abs(g - e.gap) > 0.25) {
      e.gap = g;
      if (e.placeCols > 0 && e.items.length > 0) e.clearPlaces();
      e.rebuild();
      setTick((t) => t + 1); // draw the cells in their columns before the first paint
    }
    if (!scrollNeeded.current) e.anchorFrom(pageScrollY() + e.inset - e.listTop); // no restore: the page stays where it is
    mounted.current = true;
    // Two frames after the mount the screen's pinned bar has its height: measure once more (see measure's inset check).
    let f1 = 0;
    let f2 = 0;
    f1 = requestAnimationFrame(() => { f2 = requestAnimationFrame(() => handlers.current.measure()); });

    const onScroll = (): void => {
      const r = rootRef.current;
      if (!r || scrollNeeded.current) return;
      staleY.current = null;
      e.listTop = r.getBoundingClientRect().top + pageScrollY();
      e.inset = bodyInset() + pinHeight(r, cb.current.pinVar);
      e.anchorFrom(pageScrollY() + e.inset - e.listTop);
      e.atEnd = pageAtEnd();
      if (e.masonry) e.noteScroll(pageScrollY());
      handlers.current.follow();
    };
    const onResize = (): void => {
      const inset = bodyInset() + pinHeight(rootRef.current, cb.current.pinVar);
      // A window resize that also changes the pinned bar's height: the page stays where it is, but the anchor still says the old
      // inset (measure() sees no change after this write). The next scroll takes the anchor again; until then a save does it
      // (saveRef): without it Back put the row off by the bar's change.
      if (Math.abs(inset - e.inset) > 0.5) staleY.current = pageScrollY();
      e.inset = inset;
      e.viewH = window.innerHeight;
      handlers.current.measure();
      handlers.current.follow();
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver === "function") {
      ro = new ResizeObserver(() => {
        // A drawn cell changed size by itself, or the width changed (the probe): keep the anchor, then follow.
        handlers.current.measure();
        handlers.current.follow();
      });
      if (probeRef.current) ro.observe(probeRef.current);
      roRef.current = ro;
    } else {
      console.error("[toasty] VirtualList: ResizeObserver is missing; cells are measured only when the list redraws");
    }
    const subOfTarget = (t: Element | null): string | null => {
      const c = t && typeof t.closest === "function" ? t.closest("[data-vl-touch]") : null;
      return c ? c.getAttribute("data-vl-touch") : null;
    };
    const onFocusIn = (ev: FocusEvent): void => {
      const t = ev.target as Element | null;
      const cell = t && typeof t.closest === "function" ? t.closest("[data-vl-key]") : null;
      e.focusKey = cell ? cell.getAttribute("data-vl-key") : null;
      if (e.focusKey !== null) { touchKey.current = e.focusKey; touchSub.current = subOfTarget(t); }
    };
    const onPress = (ev: Event): void => {
      const t = ev.target as Element | null;
      const cell = t && typeof t.closest === "function" ? t.closest("[data-vl-key]") : null;
      if (cell) { touchKey.current = cell.getAttribute("data-vl-key"); touchSub.current = subOfTarget(t); }
    };
    root?.addEventListener("pointerdown", onPress, true);
    const onFocusOut = (ev: FocusEvent): void => {
      const to = ev.relatedTarget as Node | null;
      if (to && root && root.contains(to)) return;
      if (e.focusKey !== null) {
        e.focusKey = null;
        setTick((t) => t + 1);
      }
    };
    root?.addEventListener("focusin", onFocusIn);
    root?.addEventListener("focusout", onFocusOut);
    const onPageHide = (): void => saveRef.current();
    window.addEventListener("pagehide", onPageHide);
    // A restore still waiting for its rows is cancelled by the user's own input (wheel, key, touch, a press on the page):
    // the place must never be forced on a reader who has started to scroll. onRestored is still called, so a caller that
    // waits for it (the Feed's restoreIndex) is released.
    const onUserInput = (): void => {
      userMoved.current = true;
      placeTarget.current = null;
      if (pending.current === null) return;
      pending.current = null;
      try {
        cb.current.onRestored?.();
      } catch (err) {
        console.error("[toasty] VirtualList onRestored failed", err);
      }
    };
    window.addEventListener("wheel", onUserInput, { passive: true });
    window.addEventListener("keydown", onUserInput);
    window.addEventListener("touchstart", onUserInput, { passive: true });
    window.addEventListener("mousedown", onUserInput);
    return () => {
      if (placeTimer.current !== 0) window.clearTimeout(placeTimer.current);
      cancelAnimationFrame(f1);
      cancelAnimationFrame(f2);
      window.removeEventListener("wheel", onUserInput);
      window.removeEventListener("keydown", onUserInput);
      window.removeEventListener("touchstart", onUserInput);
      window.removeEventListener("mousedown", onUserInput);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pagehide", onPageHide);
      root?.removeEventListener("focusin", onFocusIn);
      root?.removeEventListener("pointerdown", onPress, true);
      root?.removeEventListener("focusout", onFocusOut);
      if (setFrame.current !== 0) cancelAnimationFrame(setFrame.current);
      setFrame.current = 0;
      if (ro) ro.disconnect();
      roRef.current = null;
      observed.current.clear();
      saveRef.current();
    };
  }, []);

  // Every render: measure before paint, keep the anchor, draw again while the cells to draw move.
  React.useLayoutEffect(() => {
    const e = engRef.current as Engine<T>;
    measure();
    if (restoredNow.current) {
      restoredNow.current = false;
      try {
        cb.current.onRestored?.();
      } catch (err) {
        console.error("[toasty] VirtualList onRestored failed", err);
      }
    }
    if (carriedRef.current || !sameRange(e.range(), renderedRange.current)) {
      carriedRef.current = false;
      if (rounds.current < MAX_ROUNDS) {
        rounds.current++;
        setTick((t) => t + 1);
        return;
      }
      requestAnimationFrame(() => setTick((t) => t + 1)); // too many rounds in one frame: finish next frame
    }
    rounds.current = 0;
    reportVisible();
    // The end call is asked once per drawn end and per row count, and (moreKey given) once more whenever the caller's "more can be loaded"
    // state changed since the last call: a list that painted a saved page as finished and then became loadable keeps its row count.
    const moreNow = cb.current.moreKey;
    if (e.endDrawn(renderedRange.current) && (endFiredFor.current !== e.items.length || (moreNow !== undefined && moreFiredFor.current !== moreNow))) {
      endFiredFor.current = e.items.length;
      moreFiredFor.current = moreNow;
      try {
        cb.current.onEndReached?.();
      } catch (err) {
        console.error("[toasty] VirtualList onEndReached failed", err);
      }
    }
    // Observe the drawn cells from the next frame (never inside the observer's own delivery: no observer loop).
    const ro = roRef.current;
    if (ro) {
      requestAnimationFrame(() => {
        const win = windowRef.current;
        if (!win || roRef.current !== ro) return;
        const now = new Set<Element>(Array.from(win.children));
        observed.current.forEach((el) => {
          if (!now.has(el)) {
            ro.unobserve(el);
            observed.current.delete(el);
          }
        });
        now.forEach((el) => {
          if (!observed.current.has(el)) {
            ro.observe(el);
            observed.current.add(el);
          }
        });
      });
    }
  });

  // ---- save the place (unmount, pagehide): the store gets {index, key}, this page load keeps the offset ----
  saveRef.current = (): void => {
    const cfg = cb.current.restore;
    if (!cfg) return;
    const e = engRef.current as Engine<T>;
    const w = pending.current;
    try {
      if (w !== null && !w.fromProp) {
        // The list left before its saved place came back: keep that place.
        cfg.store.save(cfg.listId, { index: w.index, key: w.key });
        const kept: SavedOffset = { key: w.key, px: w.px, frac: w.frac ?? 0 };
        OFFSETS.set(cfg.listId, kept);
        writeStoredOffset(cfg.listId, kept);
        return;
      }
      if (e.items.length === 0) return;
      if (staleY.current !== null) { e.anchorFrom(staleY.current + e.inset - e.listTop); staleY.current = null; }
      const a = e.anchor;
      cfg.store.save(cfg.listId, { index: a.index, key: a.key });
      if (e.cellW > 0) {
        MEMOS.delete(cfg.listId);
        MEMOS.set(cfg.listId, { cellW: e.cellW, cols: e.cols, masonry: e.masonry, gap: e.gap, fontPx: rootFontPx(), itemH: new Map(e.itemH),
          counted: new Set(e.counted), mSum: e.mSum, eSum: e.eSum, ratioUsed: e.ratioUsed });
        while (MEMOS.size > MEMO_LISTS) MEMOS.delete(MEMOS.keys().next().value as string);
      }
      const rowH = e.unitH(Math.min(a.index, e.items.length - 1));
      let touch: SavedOffset["touch"] = null;
      const tk = touchKey.current;
      const ts = touchSub.current;
      const ti = e.find(tk, ts);
      if (tk !== null && ti !== undefined) touch = { key: e.keyOf(e.items[ti], ti), sub: ts, off: Math.round(e.unitTop(ti) - e.anchoredViewTop()) };
      const saved: SavedOffset = { key: a.key, sub: a.sub ?? null, px: a.px, frac: rowH > 0 ? a.px / rowH : 0, touch,
        sig: { cols: e.cols, w: window.innerWidth, h: window.innerHeight, font: rootFontPx() } };
      OFFSETS.set(cfg.listId, saved);
      writeStoredOffset(cfg.listId, saved);
    } catch (err) {
      console.error("[toasty] VirtualList could not save the list place", err);
    }
  };

  // ---- draw: one flat list of cells keyed by item ----
  const drawCell = (i: number, style: React.CSSProperties | undefined, kept: boolean, col: number | null): React.ReactElement => {
    const it = props.items[i];
    const k = props.keyOf(it, i);
    return (
      <div className="ts-vlist__cell" key={k} data-vl-key={k} data-vl-index={i} data-vl-col={col ?? undefined} data-vl-kept={kept ? "" : undefined}
        style={style}>
        {props.renderItem(it, i)}
      </div>
    );
  };
  const cellsOut: React.ReactElement[] = [];
  let winTop = 0;
  if (masonry && range.cols) {
    const width = colWidth(cols);
    const list: { i: number; c: number; y: number; kept: boolean }[] = [];
    const drawn = new Set<number>();
    for (let c = 0; c < cols; c++) {
      const f = range.cols[2 * c];
      const l = range.cols[2 * c + 1];
      for (let p = f; p <= l; p++) {
        const i = eng.colIdx[c][p];
        drawn.add(i);
        list.push({ i, c, y: eng.cardTop(i), kept: false });
      }
    }
    // The focused card, once it has left the window, stays drawn at its place (sorted first or last: React never moves it).
    if (eng.focusKey !== null) {
      const fi = eng.keyIndex.get(eng.focusKey);
      if (fi === undefined) eng.focusKey = null;
      else if (!drawn.has(fi)) {
        drawn.add(fi);
        list.push({ i: fi, c: eng.colOf[fi], y: eng.cardTop(fi), kept: true });
      }
    }
    if (carry.current) {
      carry.current.forEach((k) => {
        const i = eng.keyIndex.get(k);
        if (i === undefined || drawn.has(i)) return;
        drawn.add(i);
        list.push({ i, c: eng.colOf[i], y: eng.cardTop(i), kept: true });
      });
    }
    // Screen order: by top, then column (Tab order follows the screen).
    list.sort((a, b) => (Math.abs(a.y - b.y) > 0.5 ? a.y - b.y : a.c - b.c));
    for (const x of list) {
      cellsOut.push(drawCell(x.i, { position: "absolute", top: 0, left: colLeft(x.c, cols), width, transform: "translateY(" + x.y + "px)" }, x.kept, x.c));
    }
  } else {
    for (let r = range.first; r <= range.last; r++) {
      const b = Math.min(props.items.length, r * cols + cols);
      for (let i = r * cols; i < b; i++) cellsOut.push(drawCell(i, undefined, false, null));
    }
    winTop = eng.rowCount > 0 && range.last >= range.first ? eng.shownTop(range.first) : 0;
    // The focused card, once it has left the window, stays drawn at its place, in the same parent element (a focused
    // element that is removed or moved to another parent loses focus): first or last child of the window, so React never
    // moves it, positioned absolutely from the window's top.
    if (eng.focusKey !== null) {
      const fi = eng.keyIndex.get(eng.focusKey);
      if (fi === undefined) {
        eng.focusKey = null;
      } else {
        const fr = eng.rowOf(fi);
        if (fr < range.first || fr > range.last) {
          const c = fi % cols;
          const kept = drawCell(fi, { position: "absolute", top: eng.shownTop(fr) - winTop, left: colLeft(c, cols), width: colWidth(cols) }, true, null);
          if (fr < range.first) cellsOut.unshift(kept);
          else cellsOut.push(kept);
        }
      }
    }
    if (carry.current) {
      const before: React.ReactElement[] = [];
      const after: React.ReactElement[] = [];
      carry.current.forEach((k) => {
        const i = eng.keyIndex.get(k);
        if (i === undefined || k === eng.focusKey) return;
        const r = eng.rowOf(i);
        if (r >= range.first && r <= range.last) return;
        const c = i % cols;
        const el = drawCell(i, { position: "absolute", top: eng.shownTop(r) - winTop, left: colLeft(c, cols), width: colWidth(cols) }, true, null);
        if (r < range.first) before.push(el);
        else after.push(el);
      });
      cellsOut.unshift(...before);
      cellsOut.push(...after);
    }
  }
  const carried = carry.current !== null;
  carry.current = null;
  drawnKeys.current = cellsOut.map((el) => String(el.key));
  if (carried) carriedRef.current = true; // draw once more without them, after the measure

  return (
    <>
      <div className={masonry ? "ts-vlist ts-vlist--masonry" : "ts-vlist"} ref={rootRef} style={{ height: eng.shownHeight() }}
        data-component={props.componentId ?? undefined} data-vl-columns={cols} data-vl-layout={masonry ? "masonry" : "rows"}>
        <div className="ts-vlist__probe" ref={probeRef} aria-hidden="true" />
        <div className="ts-vlist__window" ref={windowRef}
          style={masonry ? { transform: "translateY(0px)" } : { transform: "translateY(" + winTop + "px)", gridTemplateColumns: "repeat(" + cols + ", minmax(0, 1fr))" }}>
          {cellsOut}
        </div>
      </div>
      {props.footer ?? null}
    </>
  );
}
