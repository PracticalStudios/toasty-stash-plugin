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
 *    of the page the end is kept instead, except when items are appended after the old last item (a next page: the reader stays on the
 *    cards in view and the new ones appear below; F3 of review engine 5). The browser's own scroll anchoring is off (overflow-anchor: none).
 *    At rest the rows form keeps no shift (E18): when a hold ends (by its timer, by the reader's input such as End or the wheel, E18d, or
 *    by a reader's scroll that reaches the page's end, E18e), and when the page is at its end with the list's end drawn, the shift is
 *    folded into the scroll position in the same frame (nothing moves on screen; the list is again as tall as its rows); a band above the
 *    view that reaches the list's start always draws the head at the list's top, and a page at its very top (y <= 1) gets the head
 *    there without a compensating scroll (E18c: a jump to the top stays at the top). Within the two frames
 *    after a layout change, a scroll the engine did not write is taken as the browser's clamp or adjustment (the place is put back) only
 *    when it moves the page up or down by less than half a view; a larger move down is the reader's. The anchor always names the unit the view top is in (H1),
 *    so a height change of a unit wholly above the view moves nothing in view. A text-size change drops the measured heights (as a new cell
 *    width does) and reads every estimate again: a caller's estimate must follow the text size.
 *  - RELAYOUT (RL1; the owner's older Feed plugin "captures the top card before the change and re-pins it"): when the LIST'S LAYOUT changes
 *    (a window resize, the list's own width, e.g. the Feed's card max, the column count or form, the text size, a caller's re-cut of its
 *    rows), every row's height is read again. Then the engine holds the READER'S UNIT as it was just before the change. RL2 (the ruling of
 *    2026-11-15, replacing RL1's top-most visible unit): the reader's unit is THE UNIT SHOWING THE MOST OF ITSELF IN THE VIEW, the one with
 *    the largest visible height between the bar and the view's bottom (its own box, its gap excluded; more than SLIVER, 0.5 px; ties within
 *    AT_BAR, 1 px: the upper one; the ruling said 0.5 px, widened to the engine's sub-pixel "at the bar" margin so that a card cut by
 *    0.9 px at the bar still counts as level with an equally tall card below it, tvl4Holds pin 4). Rows: that row, kept by its first card's key, so after a column-count change the row that now holds the SAME
 *    card is held. Masonry: each column's own reader card is the one with the largest visible height in that column (ties: the upper); the
 *    LEADER (the engine's anchor) is the one of those with the largest visible height (ties: the upper, then the left column). A unit
 *    whose top is at or below the bar (within AT_BAR) keeps its TOP's offset from the bar exactly; RL3: a unit that HANGS OVER THE BAR
 *    (its top more than AT_BAR above it when the hold starts) keeps the same FRACTION of itself above the bar (offset now = offset at the
 *    start x its own height now / its own height at the start; the fraction is taken once, at the hold's start, and never compounded, so a
 *    height that flips back and forth returns to exactly the same place; the offset is taken from the view as the page shows it, and a held
 *    hanging unit's place is written back whenever it is off by half a px or more, so a scaled offset lands within 0.5 px; other holds keep
 *    the 1 px write threshold), through the whole hold (HOLD_MS after the last layout
 *    change; late layout inside the hold, e.g. pictures arriving, is held too). So a card hanging over the bar and filling most of the view
 *    is held (the Feed's width control) with the part the reader looked at still at the bar; a sliver above a fully visible card is not:
 *    the fully visible one is held, and the sliver moves by what it gained or lost. Masonry, the other columns (ENGINE-OPEN-POINTS-RULING
 *    5.A, replacing the per-column reader cards of the 2026-11-15 ruling): ONE card is held per hold, the leader; while a hold runs, in
 *    every measure, every other column takes the leader's column's shift (the columns stay level: every card sits where the true layout
 *    puts it relative to the leader), on every layout change (width, text size, column count or form). So the difference between what the
 *    columns lost or gained above the view moves the other columns' cards in the frame of the layout change itself, and nothing is left
 *    to pay at the hold's end. The unit is chosen ONCE, at the start of a hold (a burst of changes keeps it), never per
 *    frame. A list whose start is at or below the bar keeps RL1's top-most unit (the list's start stays where it is); a reader at the very
 *    top (y <= 1) stays there; at the page's end the end clamps the place and the anchor follows the view. Every other event (an item's
 *    own height change, rows measured for the first time, a jump, a scroll) keeps the anchor rules above unchanged.
 *  - J1, jumps inside a hold: a browser's clamp moves the page UP only TO THE PAGE'S END; a scroll the engine did not write that moves the
 *    page up and does not end at the page's end is the reader's (a script's jump, a scrollbar click), also within the two frames after a
 *    layout change: the hold ends and the jump is kept (V3 applies), it is no longer written back to the held place. Left as before (pinned
 *    by tvl2Hold rules 4 and 8 d): within those two frames a move DOWN by less than half a view, and during the hold a move down of less
 *    than half a view that ends at the page's end, are taken as the browser's and the held place is put back; a script's jump of that kind
 *    cannot be told apart and is put back too.
 *  - W1, masonry on a plain scroll or jump: a column whose first card in view was not drawn by the last measure (it is drawn now for the
 *    first time, at the view's top) holds its first card in view that WAS drawn (the reader saw it there), in the anchor's column too; the
 *    new cards' real heights go into the column's shift above it. A card measured long ago but not drawn by the last measure does not count.
 *  - W2, the masonry head zone: the view top within OVERSCAN_ABOVE x the view's height of the list's top (nearTop) sends every column's
 *    head to 0, the anchor's column with one compensating scroll; outside that zone a column's head goes to 0 only when its first card is
 *    drawn AND reaches into the view or below it. What the reader sees in the zone: the anchor's column stays still; every other column
 *    whose shift differs from the anchor column's moves by that difference (the estimate error of the cards above it that were never
 *    measured, or measured at another width), and the page position moves by the anchor column's shift (after a resize or a text-size
 *    change far down the list this can be thousands of px: the scroll bar jumps while the cards stay). With estimates that equal the drawn
 *    heights at the width the list lays out for (estimateHeight's third argument, estimateKey) the columns' shifts do not differ and nothing
 *    moves; this reset, and the payment at a hold's end (R3-3), are the net for an estimate miss, which is a fault of that estimate.
 *    While a hold keeps the columns level (5.A) a non-anchor column's head is not reset alone (its head card may reach into the view when
 *    cards are taller than the band above the view); the fold at the hold's end takes every column's head to 0 together.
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
  /** The caller's "more can be loaded" state. Contract: with the list's last row drawn, every change of this value to anything other than
   *  `false` makes exactly ONE end call (onEndReached), besides the row-count rule (the app asks again on every scroll tick and build while
   *  the end is near: a level check). The value `false` means "cannot load now" (loading, exhausted, failed): a change to `false` makes no
   *  call, and the next value other than `false` asks once, even when it equals the value of the last call (true -> false -> true asks
   *  again). Any other value (true, a string token such as footer state + generation, a number, null) is a "something changed, ask
   *  again" token: one call per change. Callers: pass `false` whenever loading more is impossible right now, and still refuse in
   *  onEndReached while busy (a token value cannot say "busy"). The engine makes no request itself. Absent: row count only. */
  readonly moreKey?: string | number | boolean | null;
  /** "The caller's estimates changed for reasons the list cannot see" (the Feed: its text metrics, grid size, window, folds). A new value
   *  makes the next measure read again the estimate of every item without a measured height (the model is rebuilt as on a change of the
   *  measured / estimated ratio: measured heights, the anchor and a running hold are kept, no new hold starts). Absent or unchanged:
   *  nothing. */
  readonly estimateKey?: string | number | null;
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
/** R3: the reader's card is held this long after the last layout change of a resize (a burst of resizes keeps it held). */
const HOLD_MS = 400;
/** M5: the cell width's changes that follow each other within this many ms (about two frames) and go back and forth are a scrollbar flip. */
const FLIP_MS = 50;
/** M5: how long the two widths of a flip count as one width (the lock ends sooner at a width outside the pair or a window resize). */
const FLIP_LOCK_MS = 1000;
/** R3: a card whose top is up to this many px under the pinned bar counts as AT the bar (sub-pixel layout): it is the reader's card. */
const AT_BAR = 1;
/** RL1 / RL2: a unit with at most this many px of its own height in the view (sub-pixel layout) is not visible. */
const SLIVER = 0.5;
/** The column gap of the cells (masonry and the kept focused cell), as the stylesheet's grid uses it. */
const COL_GAP = "var(--ts-vlist-col-gap, var(--ts-card-gap))";

/** When the page last went Back / Forward (popstate, performance.now): the browser puts the page back at the position it kept for that entry
 *  right after it, a scroll that is not the reader's (see the list's onScroll). */
let lastPopAt = -1e9;
if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("popstate", () => { lastPopAt = typeof performance !== "undefined" ? performance.now() : Date.now(); });
}
const BROWSER_RESTORE_MS = 2000;

/** The handle: every mounted list registers its `toTop` here (the screens do not pass a ref through their own lists). */
const TO_TOP = new Set<() => void>();
/** Put the page at its top through the mounted lists' engines (see the list's `toTop`): the hold ends, the first item is the anchor, the
 *  page is written to 0 and the top is kept through a layout change of the same or the next frames. Returns false when no list is mounted
 *  (the caller scrolls itself). */
export function listsToTop(): boolean {
  if (TO_TOP.size === 0) return false;
  for (const f of Array.from(TO_TOP)) f();
  return true;
}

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
  estimate: (item: T, index: number, cellWidthPx?: number) => number = () => 0;
  /** The caller's estimate, given the cell width laid out for (when known): a caller whose width arrives one render late still estimates
   *  for the width the model is built at. */
  est(it: T, i: number): number {
    return this.cellW > 0 ? this.estimate(it, i, this.cellW) : this.estimate(it, i);
  }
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
  /** R3 / RL2: the READER'S UNIT, frozen at the first layout change of a resize (window, list width, column count, text size): the
   *  unit showing the most of itself (readerAnchor) and how far its top is above the bar (px, may be negative). Taken from the last settled layout,
   *  never from a half-new one; while `holding` every model change and every measure puts that unit's top back at that offset. Taken again
   *  at the start of a hold when the reader has moved since the last one, else kept with its fraction (M1, holdStart: there and back); forgotten when the reader moves the page (input, or a scroll the engine did not cause), on a new list or on
   *  a restore. `top`: the reader was at the very top of the page when it was taken (the page then stays at the top). `frac` (RL3): for a
   *  unit hanging over the bar, px / its own height at the hold's start (else 0; intentPx). `fit` is no longer used (always false). */
  intent: (Anchor & { frac: number; top: boolean; fit: boolean }) | null = null;
  holding = false;
  /** 5.A / FIX 10: the running hold put back a layout from a snapshot (a there-and-back while the reader did not move). That layout is the
   *  one the reader saw, with its own column shifts: for the rest of this hold it is held as a plain measure holds it (each column keeps
   *  its card at the view top, W1), not levelled, so a card measured for the first time in it moves nothing in view. Cleared at a new
   *  hold, a new layout change, a column-count change and a hold's end. */
  restoredHold = false;
  /** 5.A: while a hold runs, one card is held (the leader) and every other column takes the leader's column's shift (level); not in a
   *  restored layout (restoredHold). */
  levelCols(): boolean {
    return this.holding && this.intent !== null && !this.restoredHold;
  }
  /** True from a layout change of the hold until the second animation frame after it: a scroll the engine did not write that arrives in
   *  this window is the browser's (its clamp or adjustment of that layout reaches the page as a scroll event in the next frame); a later
   *  one is the reader's (a scrollbar drag sends no input event). */
  fresh = false;
  /** The page's scroll position as the engine last left it (after its own write and the browser's clamp); null: unknown. */
  expectY: number | null = null;
  /** The root font size the model was measured with (a change is a layout change of the whole list). */
  fontPx = -1;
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
    const e = m !== undefined ? m : this.est(it, i) * this.ratioUsed;
    return Number.isFinite(e) && e > 0 ? e : 0;
  }
  /** X2: the first card's key of item i (null when no subKeysOf, or the item has no card). */
  subOf(i: number): string | null {
    if (!this.subKeysOf || i < 0 || i >= this.items.length) return null;
    const k = this.subKeysOf(this.items[i], i);
    return k.length > 0 ? k[0] : null;
  }
  /** R3: the card key to keep for item i: `sub` when item i holds it (the reader's card, which may now be the second or third card of its
   *  row after the rows were cut again), else the item's first card. */
  subIn(i: number, sub: string | null | undefined): string | null {
    return sub !== null && sub !== undefined && this.subIndex.get(sub) === i ? sub : this.subOf(i);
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
      const est = this.est(it, i);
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
  /** The cards each item key held at the last reindex (only with subKeysOf). */
  subSig = new Map<string, string>();
  /** The last reindex found item keys that now hold other cards. */
  reshaped = false;
  /** With card keys: `items` (not yet the model's) is a re-cut of the model's items (more than one item key that now holds other
   *  cards, as reindex counts it). */
  recut(items: ReadonlyArray<T>, keyOf: (item: T, index: number) => string): boolean {
    const sk = this.subKeysOf;
    if (!sk || items === this.items || this.items.length === 0 || this.subSig.size === 0) return false;
    let changed = 0;
    for (let i = 0; i < items.length; i++) {
      const was = this.subSig.get(keyOf(items[i], i));
      if (was === undefined) continue;
      const subs = sk(items[i], i);
      if (was !== subs.length + ":" + (subs.length > 0 ? subs[0] + "|" + subs[subs.length - 1] : "") && ++changed > 1) return true;
    }
    return false;
  }
  reindex(): void {
    this.keyIndex = new Map();
    this.subIndex = new Map();
    const sk = this.subKeysOf;
    const sig = new Map<string, string>();
    let changed = 0;
    for (let i = 0; i < this.items.length; i++) {
      const key = this.keyOf(this.items[i], i);
      this.keyIndex.set(key, i);
      if (sk) {
        const subs = sk(this.items[i], i);
        for (const k of subs) this.subIndex.set(k, i);
        const s = subs.length + ":" + (subs.length > 0 ? subs[0] + "|" + subs[subs.length - 1] : "");
        sig.set(key, s);
        const was = this.subSig.get(key);
        if (was !== undefined && was !== s) {
          // The same item key now holds other cards (Home's rows cut again for another column count): its measured height is stale.
          this.itemH.delete(key);
          this.counted.delete(key);
          changed++;
        }
      }
    }
    this.subSig = sig;
    // More than one key holding other cards is a re-cut of the rows (one key alone is a last row filled by appended cards).
    this.reshaped = changed > 1;
    if (this.reshaped) {
      // The measured / estimated ratio was learned on items of another shape (e.g. one card per row): it starts again.
      this.counted.clear();
      this.mSum = 0;
      this.eSum = 0;
      this.ratioUsed = 1;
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
  /** H1: masonry: the card of column c whose own box (its gap excluded) reaches below y: the card at y, or the next card of the column when
   *  y is in the gap under the card at y and that next card is measured (the card at y is wholly above y: holding it would move the column's
   *  cards below it by its own height changes); -1 for an empty column. */
  cardAtOwn(c: number, y: number): number {
    const i = this.cardAt(c, y);
    if (i < 0) return i;
    const list = this.colIdx[c];
    const p = this.posOf[i];
    // The next card only when it is measured (drawn: the reader sees it); an unmeasured one is left to W1 (measure's seenHold).
    return p + 1 < list.length && y >= this.cardTop(i) + this.unitH(i) - this.gap - 0.01 && this.unitMeasured(list[p + 1]) ? list[p + 1] : i;
  }
  /** H1: the anchor's unit lies wholly above the view top (its px is at or past the unit's own height, its gap excluded: the unit shrank
   *  under the anchor since it was taken, or the view top is in the gap under it): the anchor moves to the unit the view top is in, else to
   *  the next unit (rows: the next row; masonry: the next card of the same column) at a small negative px. Nothing on screen moves (the view
   *  top in list coordinates is the same); only the unit that is held changes, so a height change of a unit wholly above the view moves
   *  nothing in view. A px <= 0 (a card held at or below the view top: R3, a restore, X2) is kept. */
  reanchor(): void {
    if (this.items.length === 0 || this.anchor.px <= 0) return;
    let i = Math.min(this.anchor.index, this.items.length - 1);
    if (this.anchor.px < this.unitOwnH(i) - 0.01) return;
    const view = this.anchoredViewTop();
    const sub = this.anchor.sub;
    if (!this.masonry) {
      this.anchorFrom(view);
      i = Math.min(this.anchor.index, this.items.length - 1);
      const r = Math.min(this.rowOf(i), this.rowCount - 1);
      if (this.anchor.px >= this.unitOwnH(i) - 0.01 && r + 1 < this.rowCount) i = Math.min((r + 1) * this.cols, this.items.length - 1);
      else if (this.anchor.index === i && this.anchor.px < this.unitOwnH(i) - 0.01) { if (sub !== null && sub !== undefined) this.anchor.sub = this.subIn(i, sub); return; }
    } else {
      const list = this.colIdx[this.colOf[i]];
      const p = this.colH[this.colOf[i]].rowAt(view - this.mShift[this.colOf[i]]);
      i = list[p];
      if (view >= this.cardTop(i) + this.unitOwnH(i) - 0.01 && p + 1 < list.length) i = list[p + 1];
    }
    this.anchor = { index: i, key: this.keyOf(this.items[i], i), px: view - this.unitTop(i), sub: this.subIn(i, sub) };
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
  /** V3: the units after item i's (rows: each next row's first item; masonry: the next cards of item i's column) that start inside the
   *  visible part of the view whose top is `viewTop`, in order, with their drawn tops and whether they are measured. */
  nextInView(i: number, viewTop: number): { index: number; top: number; seen: boolean }[] {
    const out: { index: number; top: number; seen: boolean }[] = [];
    if (this.items.length === 0) return out;
    const bottom = viewTop + Math.max(1, this.viewH - this.inset) - 0.01;
    const list = this.masonry ? this.colIdx[this.colOf[i]] : null;
    for (let k = 1; ; k++) {
      let n: number;
      if (list !== null) {
        const p = this.posOf[i] + k;
        if (p >= list.length) break;
        n = list[p];
      } else {
        const r = Math.min(this.rowOf(i), this.rowCount - 1) + k;
        if (r >= this.rowCount) break;
        n = Math.min(r * this.cols, this.items.length - 1);
      }
      const top = this.unitTop(n);
      if (top >= bottom) break;
      if (top > viewTop) out.push({ index: n, top, seen: this.unitMeasured(n) });
    }
    return out;
  }
  /** V3: of the units `nextInView` gave (before a measure), the first that was measured then (drawn before: the reader saw it); null when
   *  there is none (nothing the reader saw can move: the anchor is kept). */
  keptAfter(next: { index: number; top: number; seen: boolean }[]): { index: number; top: number } | null {
    for (const n of next) if (n.seen) return n;
    return null;
  }
  /** W1 (masonry, a plain measure): column c's first card in view (its own box below the view top `viewTop`, its top above the view's
   *  bottom) when that card is not in `seen` (the cards drawn by the last measure): the first card in view after it that is (the reader saw
   *  it there), as a hold at its drawn top; null when the first card in view was seen (the column's usual hold is right) or none was. */
  seenHold(c: number, viewTop: number, seen: ReadonlySet<string>): Hold | null {
    const list = this.colIdx[c];
    if (!this.masonry || list === undefined || list.length === 0) return null;
    const vb = viewTop + Math.max(1, this.viewH - this.inset) - 0.01;
    let first = true;
    for (let p = this.colH[c].rowAt(viewTop - this.mShift[c]); p < list.length; p++) {
      const i = list[p];
      const t = this.cardTop(i);
      if (t >= vb) break;
      if (t + this.unitOwnH(i) <= viewTop + 0.01) continue; // wholly above the view top (it is in the gap under it)
      const k = this.keyOf(this.items[i], i);
      if (seen.has(k) && this.unitMeasured(i)) return first ? null : { key: k, y: t };
      first = false;
    }
    return null;
  }
  /** W1 for rows (plain scroll): rows from the first one that reaches into the view (view top `viewTop`) to the first row that was drawn by the
   *  last measure (`seen`: its first item's key; the reader saw it there) and is measured. Null when the first row in view was itself seen (the
   *  usual hold is right) or no seen row starts in the view. `from` is the first row in view, `to` the seen row, `top` its drawn top and
   *  `heights` the model heights of rows from..to-1 now (compared after the measure: a late height of a row above a seen row). */
  seenRowHold(viewTop: number, seen: ReadonlySet<string>): { from: number; to: number; top: number; heights: number[] } | null {
    if (this.masonry || this.items.length === 0 || this.rowCount === 0) return null;
    const vb = viewTop + Math.max(1, this.viewH - this.inset) - 0.01;
    let from = -1;
    for (let r = this.rowAtShown(viewTop); r < this.rowCount; r++) {
      const t = this.shownTop(r);
      if (t >= vb) break;
      const i = Math.min(r * this.cols, this.items.length - 1);
      if (t + this.unitOwnH(i) <= viewTop + 0.01) continue;
      const isSeen = seen.has(this.keyOf(this.items[i], i)) && this.unitMeasured(i);
      if (from < 0) {
        if (isSeen) return null;
        from = r;
      } else if (isSeen) {
        const heights: number[] = [];
        for (let q = from; q < r; q++) heights.push(this.rows.get(q));
        return { from, to: r, top: t, heights };
      }
    }
    return null;
  }
  /** V3: item i's unit (rows: every item of its row; masonry: the card) has a measured height. */
  unitMeasured(i: number): boolean {
    if (this.masonry) return this.itemH.has(this.keyOf(this.items[i], i));
    const a = Math.min(this.rowOf(i), this.rowCount - 1) * this.cols;
    const b = Math.min(this.items.length, a + this.cols);
    for (let j = a; j < b; j++) if (!this.itemH.has(this.keyOf(this.items[j], j))) return false;
    return true;
  }
  /** RL2: the reader's unit for the view top `viewTop` of the CURRENT model (call it before the model changes): the unit SHOWING THE MOST
   *  OF ITSELF, i.e. the largest visible height (its own box, its gap excluded) between the bar and the view's bottom (ties within AT_BAR,
   *  1 px: the upper one), with px = how far its top is above the view top (px > 0: it hangs over the bar; px <= 0: it starts at or below the
   *  bar). Rows: that row, named by its first item (with card keys: its first card, so a re-cut of the rows holds the row that now holds
   *  that card). Masonry: the card with the largest visible height of all columns (colReaders; level: the upper, then the left column).
   *  The list's start at or below the bar: RL1's top-most unit (the list's start stays where it is). The engine's anchor is not changed. */
  readerAnchor(viewTop: number, y: number): Anchor & { frac: number; top: boolean; fit: boolean } {
    const top = y <= 1;
    if (this.items.length === 0) return { index: 0, key: null, px: viewTop, frac: 0, top, fit: false };
    let index = -1;
    const vb = viewTop + Math.max(1, this.viewH - this.inset);
    if (!this.masonry) {
      let r = this.rowAtShown(viewTop);
      if (this.rowCount > 0 && viewTop > this.shownTop(0) + SLIVER) {
        // RL2: of the rows between the bar and the view's bottom, the one with the largest visible height (ties within AT_BAR: the upper).
        let best = -1;
        let bestV = -Infinity;
        for (let k = r; k < this.rowCount; k++) {
          const t = this.shownTop(k);
          if (t >= vb) break;
          const v = Math.min(t + this.unitOwnH(Math.min(k * this.cols, this.items.length - 1)), vb) - Math.max(t, viewTop);
          if (v > SLIVER && v > bestV + AT_BAR) { best = k; bestV = v; }
        }
        if (best >= 0) r = best;
        else if (r + 1 < this.rowCount && viewTop >= this.shownTop(r) + this.unitOwnH(Math.min(r * this.cols, this.items.length - 1)) - SLIVER) r++;
      }
      // (the list's first row at or below the bar: that row, the list's start stays where it is)
      index = Math.min(r * this.cols, this.items.length - 1);
    } else {
      if (viewTop > SLIVER) {
        // RL2: the leader is the card with the largest visible height of all columns (each column's own reader, colReaders; ties within
        // 0.5 px: the upper, then the left column).
        const order: { index: number; top: number; v: number; c: number }[] = [];
        this.colReaders(viewTop).forEach((p, c) => { if (p !== null) order.push({ ...p, c }); });
        order.sort((a, b) => (Math.abs(a.top - b.top) > 0.5 ? a.top - b.top : a.c - b.c));
        let bestV = -Infinity;
        for (const q of order) if (q.v > bestV + AT_BAR) { index = q.index; bestV = q.v; }
      } else {
        // The list's start at or below the bar (in list coordinates the view top is at or above the list's top): RL1's top-most card (each
        // column's first card that reaches below the bar; of those the highest): the list's start stays where it is.
        let bestTop = Infinity;
        for (let c = 0; c < this.cols; c++) {
          const list = this.colIdx[c];
          if (list.length === 0) continue;
          const p = this.colH[c].rowAt(viewTop - this.mShift[c]);
          let i = list[p];
          if (viewTop >= this.cardTop(i) + this.unitOwnH(i) - SLIVER) {
            if (p + 1 >= list.length) continue;
            i = list[p + 1];
          }
          const t = this.cardTop(i);
          if (t < bestTop - 0.5) { bestTop = t; index = i; }
        }
      }
      if (index < 0) {
        // Every column ends above the view top (the view is past the list's end): the anchor's own rule.
        const keep = this.anchor;
        this.anchorFrom(viewTop);
        index = Math.min(this.anchor.index, this.items.length - 1);
        this.anchor = keep;
      }
    }
    return { index, key: this.keyOf(this.items[index], index), px: viewTop - this.unitTop(index), sub: this.subOf(index), frac: 0, top, fit: false };
  }
  /** The drawn height of item i's unit without its gap (rows: the last row carries no gap). */
  unitOwnH(i: number): number {
    if (this.items.length === 0) return 0;
    const h = this.unitH(i);
    const lastRow = !this.masonry && Math.min(this.rowOf(i), this.rowCount - 1) === this.rowCount - 1;
    return Math.max(0, lastRow ? h : h - this.gap);
  }
  /** RL1 / RL3: the anchor that puts the reader's unit back in the current model, or null when the unit is gone. A unit that started at
   *  or below the bar keeps its top's offset exactly; one that HUNG OVER THE BAR when the hold started (frac > 0) keeps the same fraction of
   *  itself above the bar (intentPx). */
  intentAnchor(): Anchor | null {
    const it = this.intent;
    if (it === null || this.items.length === 0) return null;
    const i = this.find(it.key, it.sub);
    if (i === undefined) return null;
    return { index: i, key: this.keyOf(this.items[i], i), px: this.intentPx(i), sub: this.subIn(i, it.sub) };
  }
  /** RL3: the held offset of the reader's unit (item i) in the current model: its fraction (taken ONCE at the hold's start, from the unit's
   *  own height then) times the unit's own height now, for a unit that hung over the bar; else the offset as taken. No compounding: the
   *  same height gives the same offset, so a height that flips back and forth returns the view to exactly the same place. */
  intentPx(i: number): number {
    const it = this.intent;
    if (it === null) return 0;
    if (it.frac > 0) {
      const h = this.unitOwnH(i);
      if (h > 0) return it.frac * h;
    }
    return it.px;
  }
  /** RL2 (masonry): per column the card with the largest visible height between the view top `viewTop` and the view's bottom (its own box;
   *  ties within AT_BAR: the upper), with its drawn top and that visible height; null for a column with no card more than SLIVER in view. */
  colReaders(viewTop: number): ({ index: number; top: number; v: number } | null)[] {
    const out: ({ index: number; top: number; v: number } | null)[] = [];
    if (!this.masonry) return out;
    const vb = viewTop + Math.max(1, this.viewH - this.inset);
    for (let c = 0; c < this.cols; c++) {
      const list = this.colIdx[c];
      let best: { index: number; top: number; v: number } | null = null;
      if (list.length > 0) {
        for (let p = this.colH[c].rowAt(viewTop - this.mShift[c]); p < list.length; p++) {
          const i = list[p];
          const t = this.cardTop(i);
          if (t >= vb) break;
          const v = Math.min(t + this.unitOwnH(i), vb) - Math.max(t, viewTop);
          if (v > SLIVER && (best === null || v > best.v + AT_BAR)) best = { index: i, top: t, v };
        }
      }
      out.push(best);
    }
    return out;
  }
  /** FIX 10: the configuration key of the model as the last measure left it ("" for the rows form or before the first measure). */
  cfgKey = "";
  /** The cell width of that configuration. A width change that reaches measure with no window resize event before it (the list's own width:
   *  the Feed's card-width control, the side panel) writes cellW BEFORE measure starts the hold, so the snapshot of the layout being left takes
   *  this, not cellW (with cellW the snapshot would carry the new width, fail snapFits on the way back and never be used). A window resize
   *  starts the hold in onResize first, where cellW is still this value. (The gap needs no such copy: the only masonry caller, the Feed, has a
   *  fixed px gap, --ts-feed-card-gap, so no measure that starts a hold also changes the gap; were it to, the snapshot would only fail
   *  snapFits and the carried hold would act, as with no snapshot.) */
  cfgCellW = -1;
  /** Masonry, outside a hold: for each column, the card at the view top and where it is drawn (to hold it across a model change). H1: a view
   *  top in the gap under a card holds the column's next card (cardAtOwn): the card above is wholly above the view. While a hold runs these
   *  are not used (the other columns are level with the leader's: applyHolds([]), 5.A), except in a restored layout (restoredHold). */
  holds(viewTop: number): (Hold | null)[] {
    const out: (Hold | null)[] = [];
    if (!this.masonry) return out;
    for (let c = 0; c < this.cols; c++) {
      const i = this.cardAtOwn(c, viewTop);
      out.push(i < 0 ? null : { key: this.keyOf(this.items[i], i), y: this.cardTop(i) });
    }
    return out;
  }
  /** Masonry: put back the held cards of the columns other than the anchor's (a column without one follows the
   *  anchor's column; an empty list: every column takes the anchor column's shift, level, as while a hold runs). */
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

/** M2: the keys that scroll the page (the others, e.g. the Feed's column-toggle keys, never end a hold). */
const SCROLL_KEYS = new Set(["PageUp", "PageDown", "Home", "End", " ", "Spacebar", "ArrowUp", "ArrowDown"]);
/** M2: where a keydown does not scroll the page: a text field, a control, a dialog, a menu, a list box, a radio group, a slider, a tab list. */
const KEY_OWNERS = "input, textarea, select, button, summary, [contenteditable], [role=textbox], [role=searchbox], [role=combobox], [role=button], "
  + "[role=dialog], [role=alertdialog], dialog, [role=menu], [role=menubar], [role=menuitem], [role=menuitemradio], [role=menuitemcheckbox], "
  + "[role=listbox], [role=option], [role=radiogroup], [role=radio], [role=slider], [role=spinbutton], [role=tablist], [role=tab], "
  + "[role=switch], [role=checkbox], [role=tree], [role=treeitem], [role=grid]";
/** M2: does this keydown scroll the page (and so end a hold)? Only PageUp, PageDown, Home, End, Space, ArrowUp, ArrowDown, without Alt / Meta
 *  (Ctrl only with Home / End), and not from inside a text field, a control, a dialog, a menu, a list box or a radio group. */
function keyScrollsPage(ev: KeyboardEvent): boolean {
  if (!SCROLL_KEYS.has(ev.key)) return false;
  if (ev.altKey || ev.metaKey) return false;
  if (ev.ctrlKey && ev.key !== "Home" && ev.key !== "End") return false;
  const t = ev.target as Element | null;
  try {
    if (t && typeof t.closest === "function" && t.closest(KEY_OWNERS) !== null) return false;
  } catch {
    return true;
  }
  return true;
}

/** M2 for presses: a mousedown / touchstart whose target is inside a control, a dialog, a menu, a list box or a radio group (KEY_OWNERS):
 *  it cannot scroll the page, so it is not the reader moving. */
function pressOnControl(ev: Event): boolean {
  const t = ev.target as Element | null;
  try {
    // (The shell's own chrome, the side panel, the rail and the top strip, is not the page: a press on a row of the panel is the reader
    // choosing a page, not moving this one; it must not drop the place the list is holding and saves on leaving.)
    return !!t && typeof t.closest === "function" && t.closest(KEY_OWNERS + ", #toasty-side, .ts-rail, [data-toasty-strip]") !== null;
  } catch {
    return false;
  }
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

/** FIX 10 (masonry): the whole layout of a configuration the list has left (column count, list width, text size), kept so that undoing the
 *  change while the reader has not moved puts every card back exactly: the place map, the measured heights, every column's shift, the view
 *  and the page-height hold. At most MAX_SNAPS, newest first; cleared by any reader movement, a new item list, a new generation and unmount. */
interface MSnap<T> {
  key: string; cols: number; items: ReadonlyArray<T>; place: Map<string, number>; load: number[]; placeCols: number;
  itemH: Map<string, number>; counted: Set<string>; mSum: number; eSum: number; ratioUsed: number; cellW: number; gap: number;
  mShift: number[]; viewTop: number; tail: number;
}
const MAX_SNAPS = 4;
/** The configuration key: what decides every card's width and height (column count, the list's own width, the root text size), and the width
 *  the cells are drawn at now (review engine 4, must-fix 2b: right after a column-count change that comes with a new list width, e.g. a window
 *  dragged across the Feed's two-column threshold, the first measure finds the cells still drawn at the old form's width; that layout is not
 *  the configuration that was left, and judging the snapshot by it dropped the snapshot before the cells reached their own width). */
function cfgKeyOf(cols: number, listW: number, font: number, cellW: number): string {
  return cols + "|" + Math.round(listW) + "|" + font + "|" + Math.round(cellW);
}
function sameItemKeys<T>(a: ReadonlyArray<T>, b: ReadonlyArray<T>, keyOf: (item: T, index: number) => string): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (keyOf(a[i], i) !== keyOf(b[i], i)) return false;
  return true;
}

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
  /** Set (nowMs, so not 0) when `toTop` ran (Home pressed again); 0: not asked, or the reader pressed a control since (a chip, a button: the
   *  reader's own change of list, which lands at the list's start as it always did). While it is set and the reader has moved the page since
   *  the press, no new generation scrolls the page to the list's start, however late it comes (the press's refresh, a quiet retry): the
   *  reader's place stays. It ends with the next press of Home, a control press or the page changing (the list unmounts), not with a timer. */
  const topAsked = React.useRef(0);
  /** Until when (nowMs) the page is not moved by the fold of the new list's measuring (see measure; set with the keep of the reader's place). */
  const keepPageUntil = React.useRef(0);
  /** The page's y at the moment the new list took the reader's place (set with keepPageUntil). */
  const keepY = React.useRef<number | null>(null);
  /** The page's height as the keep last saw it: a move of the page that comes with another height is the browser's (its clamp or scroll
   *  anchoring on the new rows); a move at the same height is the reader's (a scrollbar drag sends no wheel or key). */
  const keepH = React.useRef(0);
  /** The heights this list had when it was left (MEMOS), kept for this mount: a column count that settles after the first
   *  render (the grid reads its width first) clears the measured heights, and they are given back when the count matches. */
  const memoRef = React.useRef<HeightMemo | null>(null);
  /** The heights as they were at rest before the layout changed (taken when a hold starts with no carried unit: the reader's own layout), and the
   *  width, gap and text size those heights belong to (read at the start of the measure, before it takes the new ones). A list left while the
   *  reader's unit is still held (the panel pushed the page aside and the reader chose a row of it) keeps these for Back, not the heights of
   *  the layout the page around it made. */
  const restMemo = React.useRef<HeightMemo | null>(null);
  const layoutCtx = React.useRef({ cellW: -1, gap: 0, fontPx: -1 });
  /** The saved place just applied (this mount, for 2 s, until the reader moves the page): a column count that settles after
   *  the first render (the grid reads its width first) would otherwise keep the place of the first render's guess. */
  const placeTarget = React.useRef<{ key: string | null; sub?: string | null; px: number; frac: number | null } | null>(null);
  const placeTimer = React.useRef(0);
  /** The model moved the anchor (items, columns, restore): the next measure scrolls the page to it. */
  const scrollNeeded = React.useRef(false);
  /** E18: the next measure folds the rows' shift into the scroll position (set when a hold ends). */
  const foldShift = React.useRef(false);
  /** B1: the masonry column whose shift the next fold takes (the leader's, found before the hold ended); null: the anchor's column. */
  const foldCol = React.useRef<number | null>(null);
  /** FIX 10: the layouts left (masonry), and the restore just made (its snapshot, checked by the next measures against the drawn heights). */
  const snaps = React.useRef<MSnap<T>[]>([]);
  const restoreCheck = React.useRef<{ snap: MSnap<T>; left: number } | null>(null);
  /** M5: the cell width's recent changes (a classic scrollbar that appears and disappears with the list's own height flips it every frame). */
  const widthFlip = React.useRef({ from: -1, t: 0, iw: 0, ih: 0, n: 0, lockUntil: 0, lo: 0, hi: 0 });
  /** 5.B (H1 after a hold): a hold ended without a scroll while the flip lock was held; the anchor is taken again from the view at the start
   *  of the first measure after the lock (retake). Cleared by a new hold and by a scroll. */
  const retakeAnchor = React.useRef(false);
  /** W1: the keys of the cells the last measure found drawn (what the reader may have seen before this measure). */
  const seenKeys = React.useRef<Set<string>>(new Set());
  const rounds = React.useRef(0);
  const endFiredFor = React.useRef(-1);
  const moreFiredFor = React.useRef<string | number | boolean | null | undefined>(undefined);
  /** estimateKey as the last measure saw it (undefined: never given). */
  const estKeyRef = React.useRef<string | number | null | undefined>(undefined);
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
    eng.intent = null;
    eng.holding = false;
    snaps.current = [];
    restoreCheck.current = null;
  }

  /** R3 / RL1: a layout change of the resize kind (window size, list width, column count or form, text size) begins or extends the hold.
   *  At its start the reader's unit (RL2: the one showing the most of itself; masonry: the leader) is taken from the model as it is NOW, i.e. the last settled layout
   *  (callers: before the model changes); within the hold it stays the same unit. */
  const holdTimer = React.useRef(0);
  const freshGen = React.useRef(0);
  const holdStart = (): void => {
    const e = engRef.current as Engine<T>;
    if (!mounted.current || e.items.length === 0) return;
    retakeAnchor.current = false;
    if (!e.holding) {
      // FIX 10: the configuration being left is kept whole (masonry): undoing the change while the reader has not moved restores it exactly.
      if (e.masonry && e.cfgKey !== "" && e.cfgCellW > 0) {
        const av0 = e.anchoredViewTop();
        const sn: MSnap<T> = {
          key: e.cfgKey, cols: e.cols, items: e.items, place: new Map(e.place), load: e.load.slice(), placeCols: e.placeCols, itemH: new Map(e.itemH),
          counted: new Set(e.counted), mSum: e.mSum, eSum: e.eSum, ratioUsed: e.ratioUsed, cellW: e.cfgCellW, gap: e.gap, mShift: e.mShift.slice(),
          // The model's own view top, never the page's whole-px scroll position: the page differs from the model by the rounding of the last
          // write (under 1 px); taking the page's value put that rounding into the restored layout, and the hold then gave it to a column's
          // shift, once per there-and-back (the creep, review engine 4 must-fix 2c: +0.46 px per cycle in the card-max model, 17 / 39.6 px at
          // 100 cycles live). The page itself is put back by the rounded write, at the same whole px. Where it acts: the model's view top is not
          // a whole px from the page's (a list whose top or pinned bar is at a fractional px, e.g. 200 % text; a hanging leader whose RL3 offset
          // the engine wrote rounded), and the reader goes there and back many times without moving.
          viewTop: av0, tail: e.tail,
        };
        snaps.current = [sn, ...snaps.current.filter((x) => x.key !== sn.key)].slice(0, MAX_SNAPS);
      }
      e.holding = true;
      e.restoredHold = false;
      // M1: there and back. While the reader has not moved the page since the last hold (the engine forgets the unit at every reader's input
      // and at every scroll it did not cause, and the page is still where the engine left it: expectY), the new hold keeps that hold's unit
      // and its RL3 fraction instead of picking again from the layout the last hold produced (a pick from the changed layout is not the
      // reader's). The page's start (a reader at y <= 1) picks again.
      const prev = e.intent;
      const prevAt = prev !== null && !prev.top && e.expectY !== null && Math.abs(pageScrollY() - e.expectY) < 1 ? e.find(prev.key, prev.sub) : undefined;
      const carried = prevAt !== undefined ? e.intentAnchor() : null;
      if (prev !== null && carried !== null) {
        // (Masonry: the carried leader is the one held card; the other columns are level with its column in every measure of the hold, 5.A.)
        e.anchor = carried;
      } else {
        // RL1: taken again at the start of a hold when the reader has moved (or there was none). The view is the anchor's: with the carry (M1)
        // a fresh pick follows a reader's move, when the anchor was just taken from the page as it is (review engine 3, round 3: M26).
        const lc = layoutCtx.current;
        restMemo.current = lc.cellW > 0 && e.itemH.size > 0 ? { cellW: lc.cellW, cols: e.cols, masonry: e.masonry, gap: lc.gap, fontPx: lc.fontPx,
          itemH: new Map(e.itemH), counted: new Set(e.counted), mSum: e.mSum, eSum: e.eSum, ratioUsed: e.ratioUsed } : null;
        const vt = e.anchoredViewTop();
        // (A place waiting to be written to the page, a restore at Back: the view is the anchor's, not the page's y that has not been written
        // yet; with y 0 the pick would be the page's top, "a reader at the very top", and the saved place would be lost.)
        e.intent = e.readerAnchor(vt, scrollNeeded.current ? Math.max(0, e.listTop + vt - e.inset) : pageScrollY());
        // A saved place in force (placeTarget: a restore at Back, the reader has not moved since) is the reader's unit: the pick above takes the
        // unit that shows the most of itself, which can be a shelf under the restored row (its row's estimate error then moved the
        // reader's card 14 px in Chromium at Back to Home). The same row with another card (Home's rows cut again for the settled column
        // count: the saved card p4 sat in row 0 of the first cut, and the pick names that row's first card p0) is the same loss: the
        // reader's card is the place, so the anchor's card wins (Back from the first visible For you card landed one row low).
        if (placeTarget.current !== null && placeTarget.current.key !== null && (e.intent.index !== e.anchor.index || (e.anchor.sub ?? null) !== (e.intent.sub ?? null))) {
          const a = e.anchor;
          e.intent = { index: a.index, key: a.key, px: a.px, sub: a.sub, frac: 0, top: false, fit: false };
        }
        // RL3: a unit hanging over the bar (its top more than AT_BAR above it) keeps the FRACTION of itself above the bar, taken here once.
        const h0 = e.unitOwnH(e.intent.index);
        if (e.intent.px > AT_BAR && h0 > 0) e.intent.frac = e.intent.px / h0;
        e.anchor = { index: e.intent.index, key: e.intent.key, px: e.intent.px, sub: e.intent.sub };
      }
    }
    e.fresh = true;
    const g = ++freshGen.current;
    // A screen may write its pinned bar's height (pinVar) from its own ResizeObserver after this list measured (Home: the chip bar wraps
    // to two lines at a large text size in a narrow window); nothing else measures the list again. So the list measures once more two
    // frames after the change and at the hold's end, while the card is still held: a new bar height then keeps the card's distance.
    const again = (): void => { if (mounted.current && e.holding) { handlers.current.measure(); handlers.current.follow(); } };
    requestAnimationFrame(() => { requestAnimationFrame(() => { if (freshGen.current === g) { e.fresh = false; again(); } }); });
    if (holdTimer.current !== 0) window.clearTimeout(holdTimer.current);
    holdTimer.current = window.setTimeout(() => {
      holdTimer.current = 0;
      again();
      const lead = leaderCol(e);
      e.holding = false;
      e.restoredHold = false;
      // E18 / B1: the hold is over: the shift it left (rows: the shift; masonry: the leading column's) is folded into the scroll position
      // (measure).
      if (mounted.current && foldWanted(e, lead)) {
        foldShift.current = true;
        foldCol.current = lead;
        handlers.current.measure();
        handlers.current.follow();
      }
      if (mounted.current) retakeAfterHold();
    }, HOLD_MS);
  };
  /** 5.B, H1 after a hold: a hold that ended without a scroll (its timer, or an input that scrolls nothing) leaves the anchor on the held
   *  unit; when that unit's top is below the view top (RL2 held the unit showing the most, not the one across the bar) while the list's
   *  start is above it, the anchor is taken again from the view, so the unit the view top is in is the one that stays still at the next
   *  height change. Nothing moves (the view is the same). Inside the flip lock (M5) the lock wins: the held unit stays the anchor until the
   *  lock ends, then measure takes it again at its start. */
  const retake = (e: Engine<T>): void => {
    if (e.items.length > 0 && e.anchor.px < 0 && e.anchoredViewTop() > 0) e.anchorFrom(e.anchoredViewTop());
  };
  const nowMs = (): number => (typeof performance !== "undefined" ? performance.now() : Date.now());
  const retakeAfterHold = (): void => {
    const e = engRef.current as Engine<T>;
    if (e.holding) return;
    if (nowMs() < widthFlip.current.lockUntil) retakeAnchor.current = true;
    else retake(e);
  };
  /** E18 / B1 / R3-3: a hold's end has something to fold: rows: the shift; masonry: the leading column's shift, or any column's leftover
   *  shift (measure's fold pays the leftovers whose head the next screens would reach). */
  const foldWanted = (e: Engine<T>, lead: number): boolean => {
    if (Math.abs(foldShiftOf(e, lead)) > 0.25) return true;
    if (!e.masonry) return false;
    for (let c = 0; c < e.cols && c < e.mShift.length; c++) if (Math.abs(e.mShift[c]) > 0.25) return true;
    return false;
  };
  /** B1 (masonry): the leading column, i.e. the column of the reader's unit the hold kept still (the carried or frozen intent; else the
   *  anchor's); -1 for the rows form. */
  const leaderCol = (e: Engine<T>): number => {
    if (!e.masonry || e.items.length === 0) return -1;
    const li = e.intent !== null ? e.find(e.intent.key, e.intent.sub) : undefined;
    return e.colOf[li !== undefined ? li : Math.min(e.anchor.index, e.items.length - 1)];
  };
  /** The shift a fold would take: rows: the shift; masonry: the leading column `lead`'s. */
  const foldShiftOf = (e: Engine<T>, lead: number): number => (e.masonry ? (lead >= 0 && lead < e.mShift.length ? e.mShift[lead] : 0) : e.shift);
  /** The reader moved the page: the frozen card is forgotten and the hold ends. */
  const holdEnd = (): void => {
    const e = engRef.current as Engine<T>;
    e.intent = null;
    e.holding = false;
    e.restoredHold = false;
    snaps.current = []; // FIX 10: a reader who moved has no place to go back to
    restoreCheck.current = null;
    if (holdTimer.current !== 0) { window.clearTimeout(holdTimer.current); holdTimer.current = 0; }
  };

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
        let differs = !!s && (s.cols !== cols || Math.abs(s.w - window.innerWidth) > 1 || Math.abs(s.h - window.innerHeight) > 1 || Math.abs(s.font - rootFontPx()) > 0.01);
        // With card keys the caller may have cut its rows again (Home's For you: other cards per row at another width, with the list's own
        // column count still 1): the opened card is no longer in the row that was saved, so the saved row says nothing about it.
        const sk = props.subKeysOf;
        const tsub = mem?.touch?.sub ?? null;
        if (!differs && sk && mem?.touch && tsub !== null) {
          let holder: string | null = null;
          for (let i = 0; i < props.items.length && holder === null; i++) if (sk(props.items[i], i).includes(tsub)) holder = props.keyOf(props.items[i], i);
          if (holder !== mem.touch.key) differs = true;
        }
        if (differs && mem?.touch) pending.current = { index: place.index, key: mem.touch.key, sub: mem.touch.sub ?? null, px: -Math.max(0, mem.touch.off), frac: null, fromProp: false };
      }
    }
  }
  if (props.restoreIndex !== lastRestoreIndex.current) {
    lastRestoreIndex.current = props.restoreIndex;
    const ri = props.restoreIndex;
    // A value that changes while this mount's saved place (the restore store's) is still the place in force (placeTarget: until the reader
    // moves, 2 s at most) is that same place told in other units (a caller in ROW units whose column count settled after the first draw,
    // e.g. 1 then 3): not a new request, or it would put that row at the top with px 0 and undo the saved place.
    if (ri !== null && ri !== undefined && Number.isFinite(ri) && ri >= 0 && pending.current === null && placeTarget.current === null) {
      pending.current = { index: Math.floor(ri), key: null, px: 0, frac: null, fromProp: true };
    }
  }

  // ---- sync the model with the props (render phase; nothing on screen moves: the shift holds the view) ----
  if (props.items !== eng.items || cols !== eng.cols || masonry !== eng.masonry || genChanged) {
    const formChanged = cols !== eng.cols || masonry !== eng.masonry;
    // R3: a column-count or form change is a layout change of the resize kind: the reader's card is frozen from the model as it is
    // now (before the change) and held, by its key, at its distance below the bar (X4, X2).
    // The same holds for a re-cut of the caller's rows (Home's For you cuts its cards into rows of another length when its width changes):
    // it can reach the list before the list's own resize handler (the caller's handler ran first), and the anchor then names the new
    // row's first card, not the reader's card.
    if ((formChanged || (!eng.holding && eng.recut(props.items, props.keyOf))) && !genChanged) holdStart();
    let old: Anchor = eng.anchor;
    if (eng.holding && !genChanged) old = eng.intentAnchor() ?? old;
    let reapplied = false;
    const viewBefore = eng.anchoredViewTop();
    const oldUnitH = eng.items.length > 0 ? eng.unitH(Math.min(old.index, eng.items.length - 1)) : 0;
    const held = eng.holds(viewBefore);
    if ((formChanged || genChanged) && mounted.current) carry.current = new Set(drawnKeys.current);
    if (formChanged || genChanged) eng.restoredHold = false; // every card is placed again: level (5.A)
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
    // The page-height hold (`tail`) keeps the height while items BELOW the view are measured; it is not carried into another layout: a
    // column-count or form change, a resize in progress, or fewer items than before (a caller's rows cut again into longer rows) starts
    // from the new model's own height (otherwise the old layout's height stayed as a blank band under the list, e.g. 1 then 3 columns).
    if (!genChanged && (formChanged || eng.holding || props.items.length < eng.items.length)) eng.tail = 0;
    if (snaps.current.length > 0 && !sameItemKeys(snaps.current[0].items, props.items, props.keyOf)) { snaps.current = []; restoreCheck.current = null; }
    const lastOld = eng.items.length > 0 ? props.keyOf(eng.items[eng.items.length - 1], eng.items.length - 1) : null;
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
    // F3 (review engine 5): items appended after the old last item (the Feed's next page, cards admitted at the end): the page's end the
    // reader reached is no longer the list's end, so the end is not kept (measure's keepEnd); the reader stays on the cards in view and the
    // new cards appear below. No list of this plugin is pinned to its end by design. `atEnd` is read again at the reader's next scroll.
    if (!genChanged && lastOld !== null) {
      const at = eng.keyIndex.get(lastOld);
      if (at !== undefined && at < props.items.length - 1) eng.atEnd = false;
    }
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
      // RL1: the reader's unit held through a relayout keeps its top's offset exactly (no scaling, no clamp into the unit).
      const exact = eng.holding && eng.intent !== null && !genChanged;
      if (!exact && formChanged && oldUnitH > 0 && px > AT_BAR) px = (px / oldUnitH) * newUnitH;
      const t = placeTarget.current;
      // Also when the caller cut its items again (its rows, for a column count that settled after the first draw): found by the card's key.
      // Also when the row the anchor names is gone (Back to Home: the first draw cut the rows for another width, one row of it held the
      // reader's card, and the next cut has no row of that key): the anchor's own card may be another card of that row, so the saved
      // card says where the place is (Firefox landed one row above, 396 instead of 700).
      const anchorRowGone = old.key !== null && !eng.keyIndex.has(old.key);
      if ((formChanged || eng.reshaped || anchorRowGone) && t !== null && t.key !== null) {
        const ti = eng.reshaped || anchorRowGone ? eng.find(t.key, t.sub) : eng.keyIndex.get(t.key);
        if (ti !== undefined) {
          // The saved place again, in the settled form: exact px when the kept heights fit (same row), else the same part of the row.
          idx = ti;
          const th = eng.unitH(ti);
          px = eng.itemH.size > 0 || t.frac === null ? Math.min(t.px, Math.max(0, th - 1)) : t.frac * th;
          reapplied = true;
        }
      }
      if (!exact && old.key !== null && px > 0 && px >= newUnitH) px = Math.max(0, newUnitH - 1);
      eng.anchor = { index: idx, key: eng.keyOf(props.items[idx], idx), px, sub: eng.subIn(idx, old.sub) };
      if (reapplied) {
        eng.atEnd = false;
        eng.intent = null; // the saved place is applied again: it is the reader's place
        scrollNeeded.current = true;
      }
      if (genChanged) {
        // The new list starts at its first item (a restoreIndex prop, if any, takes over below). A view that is inside the
        // list is scrolled to the list's start; a view above it stays where it is.
        eng.anchor = { index: 0, key: eng.keyOf(props.items[0], 0), px: Math.min(viewBefore, 0), sub: eng.subOf(0) };
        eng.atEnd = false;
        // The refresh of a "Home again" press (toTop) ends after the reader has scrolled on: nothing but the reader moves the page then;
        // the new list is shown at the view the reader has (the anchor taken from it), not scrolled to the list's start.
        const askedAt = topAsked.current;
        if (viewBefore > 0 && askedAt > 0 && userMoved.current) {
          eng.anchorFrom(pageScrollY() + eng.inset - eng.listTop);
          keepPageUntil.current = nowMs() + 1500;
          keepY.current = pageScrollY();
          keepH.current = (document.scrollingElement || document.documentElement).scrollHeight;
        }
        else if (viewBefore > 0) scrollNeeded.current = true;
      }
    }
    if (mounted.current && !genChanged && !reapplied) {
      eng.holdView(viewBefore);
      // While a hold runs (and on a column-count or form change, which starts one) the other columns are level with the leader's (5.A).
      eng.applyHolds(formChanged || eng.levelCols() ? [] : held);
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
      // (At least a quarter of the room is left to the card: a card as tall as the window, or one the reader had partly below the window's
      // edge, would otherwise lose its offset below the bar and be put at the bar, 239 px off at 1000 px wide in Chromium.)
      const avail = Math.max(0, window.innerHeight - (eng.inset > 0 ? eng.inset : bodyInset() + pinHeight(rootRef.current, props.pinVar)));
      const room = avail - Math.min(rowH, avail * 0.25);
      const px = waiting.px < 0 ? -Math.min(-waiting.px, room) : waiting.frac !== null && waiting.px >= rowH ? waiting.frac * rowH : Math.min(waiting.px, Math.max(0, rowH - 1));
      eng.anchor = { index: idx, key: eng.keyOf(props.items[idx], idx), px, sub: eng.subIn(idx, waiting.sub) };
      eng.shift = 0;
      for (let c = 0; c < eng.mShift.length; c++) eng.mShift[c] = 0;
      eng.atEnd = false;
      if (!waiting.fromProp && waiting.key !== null) {
        placeTarget.current = { key: waiting.key, sub: waiting.sub ?? null, px: waiting.px, frac: waiting.frac };
        if (placeTimer.current !== 0) window.clearTimeout(placeTimer.current);
        placeTimer.current = window.setTimeout(() => { placeTarget.current = null; }, 2000);
      }
      pending.current = null;
      eng.intent = null; // the restored place is the reader's place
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
    if (!mounted.current) return; // M4: no report after the list is gone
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
    layoutCtx.current = { cellW: e.cellW, gap: e.gap, fontPx: e.fontPx };
    // H1: the anchor names the unit the view top is in (not one that has shrunk above it since it was taken), before this measure's changes.
    if (!e.holding && !scrollNeeded.current) e.reanchor();
    // 5.B: a hold that ended inside the flip lock: the anchor is taken again from the view once the lock is over (before the model changes).
    if (retakeAnchor.current && !e.holding && !scrollNeeded.current && pending.current === null && nowMs() >= widthFlip.current.lockUntil) {
      retakeAnchor.current = false;
      retake(e);
    }
    // Where the anchor is drawn now (list coordinates), before anything below changes the model.
    let want = e.anchoredViewTop();
    let held = e.holds(want);
    let heightBefore = e.shownHeight();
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
      // M5: a classic scrollbar can flip the width every frame (the scrollbar's room appears when the page grows past the window and goes when
      // it does not). Rule: when the width goes back to the value it had before the last change, three changes in a row each within
      // FLIP_MS of the one before (A to B, B to A, A to B) with the window's size unchanged, it is a flip, not a layout change: for
      // FLIP_LOCK_MS the two widths count as one (the narrower is kept: no new hold, heights not dropped). A width outside the pair, a
      // window resize, or the lock's end ends it, so a real change is taken at once and a one-off return is never hidden.
      const f = widthFlip.current;
      const now = typeof performance !== "undefined" ? performance.now() : Date.now();
      const sameWin = window.innerWidth === f.iw && window.innerHeight === f.ih;
      if (e.cellW >= 0 && now < f.lockUntil && sameWin && w >= f.lo - 0.5 && w <= f.hi + 0.5) {
        e.cellW = f.lo;
      } else {
        const back = e.cellW >= 0 && f.from >= 0 && sameWin && now - f.t <= FLIP_MS && Math.abs(w - f.from) <= 0.5;
        f.n = back ? f.n + 1 : 0;
        f.from = e.cellW;
        f.t = now;
        f.iw = window.innerWidth;
        f.ih = window.innerHeight;
        if (f.n >= 2) {
          f.lo = Math.min(w, e.cellW);
          f.hi = Math.max(w, e.cellW);
          f.lockUntil = now + FLIP_LOCK_MS;
          f.n = 0;
          e.cellW = f.lo;
        } else {
          widthChanged = e.cellW >= 0;
          e.cellW = w;
        }
      }
    }
    // R3: a new cell width (window, side panel) or text size is a layout change of the resize kind: the reader's card is frozen from
    // the model as it still is (the last settled layout) before anything below changes it.
    const font = rootFontPx();
    let fontChanged = e.fontPx >= 0 && Math.abs(font - e.fontPx) > 0.01;
    e.fontPx = font;
    // FIX 10: a restore just made is checked against the heights now drawn (two measures): a card that differs by more than 0.5 px drops it and
    // the change is taken as an ordinary layout change (the carried hold).
    const snapFits = (sn: MSnap<T>): boolean =>
      sameItemKeys(sn.items, e.items, e.keyOf) && (w < 0 || Math.abs(sn.cellW - w) <= 0.5) && (gapRead === null || Math.abs(gapRead - sn.gap) <= 0.25)
      && cells.every((c) => { const h = sn.itemH.get(c.key); return h === undefined || Math.abs(h - c.h) <= 0.5; });
    const cfgNow = cfgKeyOf(e.cols, root.getBoundingClientRect().width, font, w >= 0 ? w : e.cellW);
    const rc = restoreCheck.current;
    if (rc !== null) {
      rc.left--;
      // (a later change of the configuration, e.g. the column count toggled back, ends the check: those cells are another layout's)
      if (rc.left < 0 || !e.masonry || cfgNow !== rc.snap.key) restoreCheck.current = null;
      else if (!snapFits(rc.snap)) { restoreCheck.current = null; widthChanged = true; }
    }
    if (widthChanged || fontChanged) holdStart();
    if (widthChanged || fontChanged) e.restoredHold = false; // a new layout: the columns are level (5.A)
    let restoredLayout = false;
    let snapWait = false;
    if (e.masonry && e.cfgKey !== cfgNow && e.items.length > 0 && !scrollNeeded.current) {
      const sn = snaps.current.find((x) => x.key === cfgNow);
      // The same configuration as one left earlier, the reader has not moved since (any move cleared the snapshots; the page is where the
      // engine left it, as in the M1 carry), the same items, and every drawn card the height it had: put that layout back exactly.
      const carriedOk = sn !== undefined && e.intent !== null && !e.intent.top && e.expectY !== null && Math.abs(y - e.expectY) < 1;
      if (carriedOk && sn !== undefined && !snapFits(sn)) snapWait = true;
      if (carriedOk && sn !== undefined && e.intent !== null && snapFits(sn)) {
        const was = {
          place: e.place, load: e.load, placeCols: e.placeCols, itemH: e.itemH, counted: e.counted, mSum: e.mSum, eSum: e.eSum, ratioUsed: e.ratioUsed,
          cellW: e.cellW, gap: e.gap, tail: e.tail, mShift: e.mShift.slice(), anchor: e.anchor,
        };
        e.place = new Map(sn.place); e.load = sn.load.slice(); e.placeCols = sn.placeCols;
        e.itemH = new Map(sn.itemH); e.counted = new Set(sn.counted);
        e.mSum = sn.mSum; e.eSum = sn.eSum; e.ratioUsed = sn.ratioUsed; e.cellW = sn.cellW; e.gap = sn.gap; e.tail = sn.tail;
        e.rebuild();
        for (let c = 0; c < e.cols; c++) e.mShift[c] = c < sn.mShift.length ? sn.mShift[c] : 0;
        e.anchorFrom(sn.viewTop);
        // The carried unit must sit at its held offset in the restored layout (it did not when that layout was left with the unit pushed off
        // its place, e.g. by a page clamp): then the carry puts it back and the snapshot is not used (the old model is put back untouched).
        const li = e.find(e.intent.key, e.intent.sub);
        if (li === undefined || Math.abs(e.unitTop(li) + e.intentPx(li) - sn.viewTop) > 1) {
          e.place = was.place; e.load = was.load; e.placeCols = was.placeCols; e.itemH = was.itemH; e.counted = was.counted; e.mSum = was.mSum;
          e.eSum = was.eSum; e.ratioUsed = was.ratioUsed; e.cellW = was.cellW; e.gap = was.gap; e.tail = was.tail;
          e.rebuild();
          for (let c = 0; c < e.cols; c++) e.mShift[c] = was.mShift[c] ?? 0;
          e.anchor = was.anchor;
          snaps.current = snaps.current.filter((x) => x !== sn);
        } else {
        snaps.current = snaps.current.filter((x) => x !== sn);
        // The page goes to the restored view. The hold of this change goes on (late heights, such as pictures arriving, are still held): it
        // holds the carried unit, which sits at its held offset in this layout (checked above); the other columns stay level with its column.
        foldShift.current = false; staleY.current = null;
        e.restoredHold = true; // the restored layout is held as at rest for the rest of this hold (its own column shifts)
        scrollNeeded.current = true;
        widthChanged = false; fontChanged = false; restoredLayout = true;
        restoreCheck.current = { snap: sn, left: 2 };
        want = e.anchoredViewTop(); held = e.holds(want); heightBefore = e.shownHeight();
        }
      }
    }
    // The pinned bar's height (see above). While the reader's card is held it stays at its distance below the bar's new bottom.
    if (Math.abs(inset - e.inset) > 0.5) {
      e.inset = inset;
      if (restoredLayout) { /* the restored view is the anchor (list coordinates); the page goes to it below */ }
      else if (e.holding && e.intent !== null) holdAnchor = true;
      else if (userMoved.current || e.items.length === 0) e.anchorFrom(y + e.inset - e.listTop);
      else holdAnchor = true;
    }
    // V3: the anchor is a row (masonry: a card, and per column the card across the view top) never measured, which gets its real height in
    // this measure (a jump into rows never drawn): holding its top would move everything the reader sees below it by its estimate error, so
    // a row (card) after it that starts inside the view and was measured before (drawn: the reader saw it) is held instead and the error
    // goes into the shift above. Taken from the model as it is now; not while the reader's card is held (R3), a place is restored or the
    // bar's height changed (those keep their own anchor).
    const plain = e.items.length > 0 && !e.holding && !scrollNeeded.current && !holdAnchor;
    // W1 (masonry, every column): a column whose first card in view was not drawn by the last measure (a card drawn now for the first time
    // at the view's top: a wheel or scroll up, a jump) holds its first card in view that WAS drawn (seenHold: the reader saw it there), so
    // the new cards' real heights go into the column's shift above it; in the anchor's column that card becomes the anchor. A card measured
    // long ago but not drawn by the last measure does not count as seen (its place may be off by the unmeasured card under it).
    if (plain && e.masonry) {
      const ac = e.colOf[Math.min(e.anchor.index, e.items.length - 1)];
      for (let c = 0; c < held.length; c++) {
        const s = e.seenHold(c, want, seenKeys.current);
        if (s === null) continue;
        held[c] = s;
        const si = e.keyIndex.get(s.key);
        if (c === ac && si !== undefined) e.anchor = { index: si, key: s.key, px: want - s.y, sub: e.subOf(si) };
      }
    }
    // W1 for rows: the first row in view was not drawn by the last measure (it comes into view in this scroll) and a later row in view was:
    // if a height above that seen row changes in this measure, the seen row is held (below, after the heights are written).
    const seenRow = plain ? e.seenRowHold(want, seenKeys.current) : null;
    seenKeys.current = new Set(cells.map((c) => c.key));
    let ai = e.items.length > 0 ? Math.min(e.anchor.index, e.items.length - 1) : 0;
    const oldAnchorH = e.unitH(ai);
    const nextA = plain && !e.unitMeasured(ai) ? e.nextInView(ai, want) : [];
    const totalBefore = heightBefore;
    if (widthChanged || fontChanged) {
      // A new cell width or text size: every measured height is stale (rows not drawn again would keep the old size: a list too short or
      // too tall at its end); the estimates are read again by the rebuild below.
      e.itemH.clear();
      e.counted.clear();
      e.mSum = 0;
      e.eSum = 0;
    }
    // estimateKey: the caller's estimates changed. Measured heights stay; the measured / estimated ratio was learned on the old estimates, so
    // it is learned again from the cells drawn now (counted below against the new estimates).
    const ek = cb.current.estimateKey;
    const estChanged = ek !== undefined && estKeyRef.current !== undefined && ek !== estKeyRef.current;
    if (ek !== undefined) estKeyRef.current = ek;
    if (estChanged && !widthChanged && !fontChanged) {
      e.counted.clear();
      e.mSum = 0;
      e.eSum = 0;
      e.ratioUsed = 1;
    }
    // The measured / estimated ratio: each item (rows: each row's tallest) counted once per cell width.
    const rowMax = new Map<number, { h: number; est: number; first: string }>();
    for (const c of cells) {
      const est = e.est(e.items[c.i], c.i);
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
    if (widthChanged || fontChanged || ratioMoved || gapChanged || estChanged) {
      // New cell width (resize, side panel, columns), gap or estimate ratio: the model is rebuilt; the anchor item keeps
      // its place on screen (holdView below), its offset scaled with its row / card on a new width.
      e.rebuild();
      const newH = e.unitH(ai);
      if ((widthChanged || fontChanged) && !(e.holding && e.intent !== null) && oldAnchorH > 0 && e.anchor.px > AT_BAR) e.anchor.px = Math.min((e.anchor.px / oldAnchorH) * newH, Math.max(0, newH - 1));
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
    const kA = nextA.length > 0 && Math.abs(e.unitH(ai) - oldAnchorH) > 0.25 ? e.keptAfter(nextA) : null;
    if (kA !== null) {
      e.anchor = { index: kA.index, key: e.keyOf(e.items[kA.index], kA.index), px: want - kA.top, sub: e.subIn(kA.index, e.anchor.sub) };
      ai = kA.index;
    } else if (seenRow !== null && e.rowCount > seenRow.to && seenRow.heights.some((h, k) => Math.abs(e.rows.get(seenRow.from + k) - h) > 0.25)) {
      const si = Math.min(seenRow.to * e.cols, e.items.length - 1);
      e.anchor = { index: si, key: e.keyOf(e.items[si], si), px: want - seenRow.top, sub: e.subOf(si) };
      ai = si;
    }
    // Rows / cards above the anchor changed: the shift absorbs it, the page is not scrolled (a smooth scroll goes on).
    e.holdView(want);
    // 5.A: while a hold runs, one card is held (the leader, put back below) and every other column takes its column's shift (level); the
    // per-column holds (W1) are for a plain measure.
    const levelCols = e.levelCols();
    e.applyHolds(levelCols ? [] : held);
    // R3: while the reader's card is held it is the anchor again (a clamp may have made the view the anchor): every measure puts it back
    // at its distance below the bar. The scroll this asks for comes from the drawn, measured rows between the view and the card (the
    // shift above has kept what is on screen in place); rows above the view that are still estimates stay in the shift.
    let reapply = false;
    if (e.holding && e.intent !== null && !scrollNeeded.current) {
      const back = e.intentAnchor();
      if (back === null) e.intent = null;
      else if (e.intent.top && y <= 1) e.anchorFrom(y + e.inset - e.listTop); // X5: a reader at the very top stays there
      else {
        e.anchor = back;
        ai = back.index;
        reapply = true;
        staleY.current = null;
        if (levelCols) e.applyHolds([]); // 5.A: the other columns are level with the leader's column
      }
    }
    // The head is drawn: the shift goes back to 0, with one scroll that leaves the view as it is.
    const rawPreNorm = e.rawHeight();
    let normalized = false;
    const rr = renderedRange.current;
    if (e.masonry && rr.cols && e.items.length > 0) {
      const a = e.colOf[ai];
      // The band above the view reaches the list's top: every column's head must sit at 0 (content drawn above the
      // list's top could never be scrolled to).
      const nearTop = e.anchoredViewTop() - e.viewH * OVERSCAN_ABOVE <= 0;
      let retake = false;
      // W2: outside that band a column's head goes to 0 only when it is drawn AND reaches into the view or below it (a column whose cards
      // all sit below the view, or a head card across the view top); a head drawn wholly above the view, in the band over it, keeps its
      // shift until the band reaches the list's top (moving it earlier moved the cards the reader sees in the other columns by the
      // difference of the shifts on a plain scroll).
      const vt0 = e.anchoredViewTop();
      const headIn: boolean[] = [];
      for (let c = 0; c < e.cols; c++) {
        const h0 = e.colIdx[c].length > 0 ? e.colIdx[c][0] : -1;
        headIn.push(h0 >= 0 && rr.cols[2 * c] === 0 && rr.cols[2 * c + 1] >= 0 && e.cardTop(h0) + e.unitOwnH(h0) > vt0);
      }
      const headDrawn = (c: number): boolean => nearTop || headIn[c];
      if (e.anchoredViewTop() <= 0 && !scrollNeeded.current) {
        // The view top is at or above the list's start (Home, a jump to the top): the user looks at the head, so the
        // heads go to 0 where they are, without a compensating scroll.
        for (let c = 0; c < e.cols; c++) e.mShift[c] = 0;
        // R3: a held card keeps its distance (the page is scrolled to it below); otherwise the anchor is the view as it is.
        if (!reapply) e.anchorFrom(y + e.inset - e.listTop);
      } else if (headDrawn(a) && Math.abs(e.mShift[a]) > 0.25) {
        // R2-2: outside a hold, when another column's shift is closer to 0 than the anchor column's (a column that kept a leftover after a
        // fold, whose head now comes into the band), the page is compensated with THAT column's shift (all columns and the page move by its
        // d, so nothing moves, and the page does not jump by the leftover) and only the anchor column pays its leftover alone (its head goes
        // to 0; the anchor is taken from the view again). The old rule (compensate with the anchor column) moved every other column and the
        // page by the leftover.
        let k = a;
        if (!e.holding && !scrollNeeded.current && !reapply && !e.fastUp()) {
          for (let c = 0; c < e.cols; c++) if (Math.abs(e.mShift[c]) < Math.abs(e.mShift[k]) - 0.25) k = c;
        }
        if (k !== a) {
          let dk = e.mShift[k];
          if (dk > 0) dk = Math.min(dk, Math.max(0, y));
          for (let c = 0; c < e.cols; c++) e.mShift[c] -= dk;
          e.mShift[a] = 0;
          e.anchorFrom(y - dk + e.inset - e.listTop);
          normalized = Math.abs(dk) > 0.25;
        } else {
        const d = e.mShift[a];
        for (let c = 0; c < e.cols; c++) e.mShift[c] -= d;
        // A fast scroll up (Home, a drag of the scrollbar: more than a view in the last 200 ms) is not cut short by a
        // compensating scroll (Firefox stops a smooth scroll at any scrollTo): the cards move under it instead.
        if (e.fastUp()) retake = true;
        else normalized = true;
        }
      } else if (foldShift.current && !e.holding && !scrollNeeded.current && !reapply) {
        // B1: at rest (the hold just ended, by its timer or by the reader's input) the leading column's shift is folded into the scroll
        // position, as the rows form does (E18): every column's shift goes down by the leader's d and the page is scrolled by the same d
        // (anchor.px is unchanged, the anchor's column is in the set), so nothing moves on screen and the page position is true for the
        // leader. Never for a reader at the very top (X5), and only from a view the anchor describes. (No clamp at the page's top: a leader
        // shift larger than y puts the head in the band above the view, where the head compensation above runs instead.)
        const fc = foldCol.current;
        const d = fc !== null && fc >= 0 && fc < e.mShift.length ? e.mShift[fc] : e.mShift[a];
        if (y > 1 && Math.abs(e.listTop + e.anchoredViewTop() - e.inset - y) < 1) {
          if (Math.abs(d) > 0.25) {
            for (let c = 0; c < e.cols; c++) e.mShift[c] -= d;
            normalized = true;
          }
          // R3-3 (the net for an estimate miss: with exact estimates there is under 1 px to pay): a column's leftover shift is paid here, at the
          // hold's end, never during a later plain scroll: every column other than the
          // anchor's whose head card (drawn from its shift down: the column's model top is 0) reaches within one view plus the band above
          // the view (OVERSCAN_ABOVE) above the view's top, as the fold leaves it, goes to 0 now (the head card's bottom, not its top: a tall
          // head card is drawn, and its column reset, as soon as the view top passes its bottom). That column's cards move once, with the
          // layout change; the page and the other columns do not move.
          const reach = e.anchoredViewTop() - e.viewH * (1 + OVERSCAN_ABOVE);
          for (let c = 0; c < e.cols; c++) {
            const h0 = e.colIdx[c].length > 0 ? e.colIdx[c][0] : -1;
            if (c !== a && h0 >= 0 && Math.abs(e.mShift[c]) > 0.25 && e.cardTop(h0) + e.unitOwnH(h0) >= reach) e.mShift[c] = 0;
          }
        }
      }
      for (let c = 0; c < e.cols; c++) {
        // (Not while the columns are kept level in a hold, 5.A: a column reset here alone would leave it off the leader's column, and the
        // hold's end would then pay the difference on screen; the fold at the hold's end brings every column's head to 0 together.)
        if (c !== a && headDrawn(c) && Math.abs(e.mShift[c]) > 0.25 && !levelCols) e.mShift[c] = 0;
      }
      // The anchor is taken from the view once every column's shift is final (taken before, a card of another column whose shift then went
      // to 0 left the anchor's view top off by that shift).
      if (retake) e.anchorFrom(y + e.inset - e.listTop);
    } else if (!e.masonry && rr.first === 0 && rr.last >= 0 && Math.abs(e.shift) > 0.25) {
      // E18c: a page at its very top (y <= 1) with the head drawn ABOVE the list's start (a negative shift: a jump to the top after rows above
      // were shifted up), outside a hold or a restore: the reader asked for the top, so the head goes to the list's top where it is, without
      // a compensating scroll (that scroll would move the page away from the top). Elsewhere the compensating scroll keeps the view.
      const headUp = e.shift < 0 && !reapply && !scrollNeeded.current && y <= 1;
      e.shift = 0;
      // X5: a reader at the very top stays there: the head goes to 0 where it is, without a compensating scroll.
      if ((y <= 1 && e.intent !== null && e.intent.top) || headUp) e.anchorFrom(y + e.inset - e.listTop);
      else normalized = true;
    } else if (!e.masonry && e.rowCount > 0 && e.shift < -0.25 && e.anchoredViewTop() - e.viewH * OVERSCAN_ABOVE <= 0) {
      // E18b: the band above the view reaches the list's start but the head is not drawn: the shift is negative by more than that band (a
      // jump to the page's top while rows above were shifted up), so the head sits above the list's start, where no scroll reaches it. As in
      // masonry: a view top at or above the list's start looks at the head, which goes to 0 where it is (no compensating scroll); otherwise
      // the shift goes back to 0 with one scroll that leaves the view as it is (a held card keeps its distance).
      const atHead = e.anchoredViewTop() <= 0;
      e.shift = 0;
      if (atHead && !reapply) e.anchorFrom(y + e.inset - e.listTop);
      else normalized = true;
    } else if (!e.masonry && e.rowCount > 0 && e.shift < -0.25 && reapply && e.listTop + e.shift < 0) {
      // While the reader's card is held, the rows above it are shifted so far up that the list's first row is drawn above the page's top
      // (it could never be scrolled to, and the page's end clamps the place): the shift goes back to 0 and the page is scrolled instead
      // (the card stays at its distance; only the page position changes).
      e.shift = 0;
      normalized = true;
    } else if (!e.masonry && e.rowCount > 0 && Math.abs(e.shift) > 0.25 && !e.holding && !scrollNeeded.current && (foldShift.current || (e.endDrawn(rr) && y >= (document.scrollingElement || document.documentElement).scrollHeight - window.innerHeight - 1))) {
      // E18: at rest (the hold just ended, or the page is at its end with the list's end drawn) the shift is folded into the scroll position:
      // the rows go back to their own places and the page is scrolled by the same amount, so nothing moves on screen and the list's height
      // is its rows' height again (a column change or a re-cut of the rows leaves the old layout's height in the shift: a blank band). A
      // fold that would need a scroll above the page's top folds only what the page can take (the rest stays until the head is drawn).
      const d = e.shift > 0 ? Math.min(e.shift, Math.max(0, y)) : e.shift;
      // Only from a view the anchor describes (else the scroll would not be the fold alone), and never for a reader at the very top (X5).
      if (Math.abs(d) > 0.25 && y > 1 && Math.abs(e.listTop + e.anchoredViewTop() - e.inset - y) < 1) {
        e.shift -= d;
        normalized = true;
      }
    }
    foldShift.current = false;
    foldCol.current = null;
    {
      // Keep the page's height while the end is not drawn (see `tail`); at the end it is the rows' / columns' own height.
      const raw = e.rawHeight();
      // The tail may also be negative (items measured taller), but the list's bottom stays at least one view below
      // the drawn band, so an item drawn past the bottom can never be seen.
      const minTail = e.anchoredViewTop() + e.viewH * (2 + OVERSCAN_BELOW) - raw;
      // A shift given back at the head (with its compensating scroll) is not a change below the view: the height it took goes with it, it is
      // not kept as a blank band at the list's end (the phantom height after a restore whose layout settled late).
      const kept = heightBefore - (rawPreNorm - raw);
      e.tail = e.endDrawn(e.range()) || e.items.length === 0 ? 0 : Math.max(minTail, kept - raw);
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
    // The new list that replaced the list under a reader who scrolled on after "Home again" (keepPageUntil): the page stays where the reader
    // put it; the rows' real heights shift the cards instead of a compensating scroll (the content is new anyway).
    if (normalized && !scrollNeeded.current && !reapply && keepPageUntil.current > nowMs()) {
      normalized = false;
      e.anchorFrom(y + e.inset - e.listTop);
    }
    let target = y;
    // X5: a reader who has not moved the page and is at its very top (y <= 1) stays at the top when the layout above or around the list
    // changes (a text-size change grows the head line and the pinned row): the anchor is taken from the view again, not held.
    const keepTop = y <= 1 && !userMoved.current && !scrollNeeded.current && !normalized && (followList || holdAnchor);
    if (keepTop) e.anchorFrom(y + e.inset - e.listTop);
    if (keepTop) target = y;
    else if (scrollNeeded.current || normalized || followList || holdAnchor || reapply) target = e.listTop + e.anchoredViewTop() - e.inset;
    let keepEnd = false;
    if (!keepTop && !(scrollNeeded.current || normalized || followList || holdAnchor || reapply) && e.atEnd && Math.abs(e.shownHeight() - totalBefore) > 0.25) {
      target = se.scrollHeight - window.innerHeight;
      keepEnd = true;
    }
    target = Math.max(0, target);
    // While the new list is kept under the reader (keepPageUntil) the page is at the place the reader had (keepY): a move the browser makes
    // while the new rows are laid out (its clamp to a shorter page, its scroll anchoring) is put back; the reader's own input ends the keep.
    if (keepPageUntil.current > nowMs() && keepY.current !== null && !scrollNeeded.current) target = keepY.current;
    // R3: a held card whose place is past the page's end, with the page already at its end: no write (the browser would clamp it again).
    // The anchor then follows the view as it really is (as after a clamp, below): the reader's card stays frozen.
    if (reapply && !scrollNeeded.current && !normalized && !followList && !holdAnchor && target > y && y >= se.scrollHeight - window.innerHeight - 1) {
      target = y;
      e.anchorFrom(y + e.inset - e.listTop);
    }
    scrollNeeded.current = false;
    let yNow = y;
    // RL3: a held HANGING unit's place is put back to the nearest whole px (a scaled offset is rarely whole; the 1 px threshold left up to
    // 1 px, magnified by the scale); every other write keeps the 1 px threshold (tvl3OwnScroll pins the burst's write count).
    if (Math.abs(target - y) >= (reapply && e.intent !== null && e.intent.frac > 0 ? 0.5 : 1)) {
      window.scrollTo(0, Math.round(target));
      yNow = Math.round(target);
      if (e.intent !== null) {
        // R3: the page start or end clamps the place: the anchor follows the view as it really is (so the right rows are drawn); the
        // reader's card stays frozen, and a later resize that makes room puts it back exactly.
        yNow = pageScrollY();
        if (Math.abs(yNow - Math.round(target)) > 1) e.anchorFrom(yNow + e.inset - e.listTop);
      } else if (keepEnd) {
        // The page was kept at its end: the anchor is that view now (its scroll event may come after the next resize, which takes the
        // reader's card from the anchor).
        yNow = pageScrollY();
        e.anchorFrom(yNow + e.inset - e.listTop);
      }
    }
    // A configuration that matches a snapshot whose heights the cells do not have yet (the cards are drawn one render later than the cells at
    // a new width: the Feed's card width follows its list width a render late) is tried again at the next measure of this hold: cfgKey
    // stays the old one. Only while the hold lasts: a restore after it would move cards with no input. Where it acts since the collage follows
    // the cell in CSS (A2): a there-and-back whose card width crosses a gallery batch-size step (400 or 500 px, or the window's short side
    // 600 px with the grid "by device"): at the first measure back a gallery still shows the other width's pictures and arrangement (cardW is
    // one render late), so its height differs from the snapshot's by more than 0.5 px; the next measure has the snapshot's heights.
    if (!(snapWait && e.holding)) {
      e.cfgKey = e.masonry ? cfgNow : "";
      e.cfgCellW = e.cellW;
    }
    e.expectY = yNow;
    if (keepPageUntil.current > nowMs()) keepH.current = se.scrollHeight;
  };

  /** Re-render when the cells to draw changed. */
  const follow = (): void => {
    if (!mounted.current) return; // M4: a delayed call after the list is gone neither renders nor reports
    const e = engRef.current as Engine<T>;
    if (!sameRange(e.range(), renderedRange.current)) setTick((t) => t + 1);
    else reportVisible();
  };

  const handlers = React.useRef({ measure, follow, holdStart, holdEnd, retakeAfterHold });
  handlers.current = { measure, follow, holdStart, holdEnd, retakeAfterHold };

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
      const notOurs = e.expectY === null || Math.abs(pageScrollY() - e.expectY) >= 1;
      // The new list kept under the reader (keepPageUntil) and a scroll the engine did not cause. With another page height than the keep last
      // saw AND ending at the page's end it is the browser's own move while the new rows are laid out (its clamp to a shorter page, or its
      // follow of the end): the page goes back. Any other move is the reader (a scrollbar drag sends no wheel, key or, in some browsers,
      // press; also in the same frame as a height change, K1): the keep ends. (A drag to the very end in that frame is put back: K3, tools/model/home-again.)
      if (r && !scrollNeeded.current && keepPageUntil.current > nowMs() && keepY.current !== null && Math.abs(pageScrollY() - keepY.current) >= 1 && notOurs) {
        const se = document.scrollingElement || document.documentElement;
        if (se.scrollHeight !== keepH.current && pageAtEnd()) {
          window.scrollTo(0, keepY.current);
          e.expectY = pageScrollY();
          keepH.current = se.scrollHeight;
          handlers.current.measure();
          return;
        }
        keepPageUntil.current = 0;
      }
      // Any change of the page's y that the engine did not cause, after the press of Home again (its own landing at 0 is the engine's), is the
      // reader moving the page (a scrollbar drag, a script): a list that arrives later no longer takes the page to the list's start.
      if (topAsked.current > 0 && !userMoved.current && notOurs && nowMs() - lastPopAt >= BROWSER_RESTORE_MS) userMoved.current = true;
      if (!r || scrollNeeded.current) return;
      // A saved place waits for its rows, or is in force (placeTarget: the first draw may be in another column count) and the reader has
      // given no input: a scroll the engine did not cause is the browser's own restore of the page's position at Back (the position of
      // the moment the page was left, which is not this list's place when the panel's layout differed), not the reader. The place stays
      // the list's: this scroll neither cancels it nor takes the anchor, and the next measure puts the page at the place.
      if ((pending.current !== null || placeTarget.current !== null) && !userMoved.current && nowMs() - lastPopAt < BROWSER_RESTORE_MS
        && (e.expectY === null || Math.abs(pageScrollY() - e.expectY) >= 1)) {
        if (placeTarget.current !== null) {
          scrollNeeded.current = true;
          handlers.current.measure();
          handlers.current.follow();
        }
        return;
      }
      retakeAnchor.current = false; // a scroll takes the anchor from the view (below) or keeps a held unit
      let endedHold = false;
      if (e.intent !== null) {
        // R3: a scroll the engine caused (its own write, or the clamp it read back) keeps the reader's card; so does a scroll right after a
        // layout change of the hold (the browser's clamp or adjustment: the card is put back). Any other scroll is the reader's (e.g. a
        // scrollbar drag, which sends no input event): the frozen card is forgotten.
        const y = pageScrollY();
        const ours = e.expectY !== null && Math.abs(y - e.expectY) < 1;
        if (ours) { handlers.current.follow(); return; }
        // A browser's clamp moves the page UP (to the new end), an adjustment by a little; a scroll DOWN by half a view or more in this window
        // is the reader's (a jump or a drag to the end, E18e).
        // J1: a clamp moves the page UP only TO THE PAGE'S END (the new end); a move up that ends elsewhere is a jump (a script, a scrollbar
        // click) and the reader's (it was put back to the held place, which moved every card in view by the jump).
        const se = document.scrollingElement || document.documentElement;
        const atEndNow = y >= se.scrollHeight - window.innerHeight - 1;
        // (An up move that ends at the page's end is the browser's clamp: the branch below takes it, with the same result.)
        const up = e.expectY !== null && y < e.expectY - 0.5;
        if (e.holding && e.fresh && !up && (e.expectY === null || y - e.expectY < 0.5 * e.viewH)) { handlers.current.measure(); handlers.current.follow(); return; }
        // The page got shorter under the engine's place and the browser clamped the scroll to the new end (a late measure, e.g. a burst of
        // resizes): that is not the reader either.
        // So is a small move to the page's end while the card is held (Firefox moves the page to the new end when the end moves under it).
        if (e.expectY !== null && atEndNow && (y < e.expectY - 0.5 || (e.holding && y - e.expectY < 0.5 * e.viewH))) {
          e.expectY = y;
          // The anchor follows the view as it really is (the reader's card stays frozen; a hold puts it back where there is room).
          e.anchorFrom(y + e.inset - e.listTop);
          handlers.current.measure();
          handlers.current.follow();
          return;
        }
        endedHold = e.holding;
        holdEnd();
      }
      // A scroll the engine did not cause is the reader's: a saved place still in force (placeTarget) is not applied again after it.
      if (e.expectY === null || Math.abs(pageScrollY() - e.expectY) >= 1) placeTarget.current = null;
      staleY.current = null;
      e.listTop = r.getBoundingClientRect().top + pageScrollY();
      e.inset = bodyInset() + pinHeight(r, cb.current.pinVar);
      e.anchorFrom(pageScrollY() + e.inset - e.listTop);
      e.atEnd = pageAtEnd();
      if (e.masonry) {
        e.noteScroll(pageScrollY());
        // W2 (review engine 5, must-fix 5): the band above the view reaches the list's top while a column keeps a shift. A scroll inside the
        // drawn cards changes no range, so no render and no measure would follow, and a head kept above the band (a never-measured head
        // paid off later, 3 columns with rough estimates) stayed above the list's top at y 0, where no scroll reaches it. The measure sends
        // every column's head to 0 here (the anchor's column with its compensating scroll; at the view top at or above the list's start
        // without one).
        if (e.mShift.some((s) => Math.abs(s) > 0.25) && e.anchoredViewTop() - e.viewH * OVERSCAN_ABOVE <= 0) handlers.current.measure();
      }
      // E18: the page reached its end (often by the browser's clamp of a scroll past it) with the list's end drawn and a shift left: the
      // measure folds it (it needs the anchor of the view as it really is, taken just above).
      // E18e: also when this scroll ended a hold (the list's end may not be drawn yet: the old layout's rows are): the fold that the hold's
      // timer would have made is made now.
      else if (e.atEnd && Math.abs(e.shift) > 0.25 && (endedHold || e.endDrawn(renderedRange.current))) {
        if (endedHold) foldShift.current = true;
        handlers.current.measure();
      }
      handlers.current.follow();
    };
    const onResize = (): void => {
      // R3: freeze the reader's card from the model before this resize changes anything (inset, view height, widths).
      handlers.current.holdStart();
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
    const onUserInput = (endHold: boolean = true, moved: boolean = true): void => {
      if (moved) {
        userMoved.current = true;
        keepPageUntil.current = 0; // the reader's input ends the keep of the page under a new list
        placeTarget.current = null;
      }
      if (endHold) {
        const wasHolding = e.holding;
        const lead = leaderCol(e);
        const toFold = foldWanted(e, lead);
        handlers.current.holdEnd(); // the reader takes over: the frozen card is forgotten
        // E18d / B1: a hold ended by the reader's input (a key such as End, the wheel) never reaches its timer, where the shift is folded
        // (rows: the shift; masonry: the leading column's): fold it now, before the input's own scroll (the input event comes first), so the
        // list is again as tall as its rows (no blank band under the last row) and the page position is true. Nothing moves on screen (the
        // page is scrolled by the same amount).
        if (wasHolding && toFold && mounted.current) {
          foldShift.current = true;
          foldCol.current = lead;
          handlers.current.measure();
          handlers.current.follow();
        }
        if (wasHolding && mounted.current) handlers.current.retakeAfterHold();
      }
      if (pending.current === null) return;
      pending.current = null;
      try {
        cb.current.onRestored?.();
      } catch (err) {
        console.error("[toasty] VirtualList onRestored failed", err);
      }
    };
    // toTop (the list's handle; see listsToTop): the caller asks for the page's top (Home pressed again). In one step: the hold ends as the
    // reader's input ends it (onUserInput), the model forgets every shift and takes the list's first item as the anchor, and the page is
    // written to 0 here, as an engine write (expectY: the scroll event that follows is ours, never read as a reader's jump). The reader has
    // not moved the page afterwards (userMoved false), so E18c / X5 keep the top through a layout change of the same or the following
    // frames (the panel closing: the hold that change starts takes the page's top as its unit, `top`). A later wheel, key, touch or
    // scrollbar drag is the reader's again and wins at once (onUserInput, onScroll).
    const toTop = (): void => {
      onUserInput(true, true);
      userMoved.current = false;
      topAsked.current = nowMs();
      staleY.current = null;
      retakeAnchor.current = false;
      scrollNeeded.current = false;
      foldShift.current = false;
      foldCol.current = null;
      holdEnd();
      const r = rootRef.current;
      if (!mounted.current || !r) { window.scrollTo(0, 0); return; }
      e.shift = 0;
      for (let c = 0; c < e.mShift.length; c++) e.mShift[c] = 0;
      window.scrollTo(0, 0);
      e.listTop = r.getBoundingClientRect().top + pageScrollY();
      e.inset = bodyInset() + pinHeight(r, cb.current.pinVar);
      e.anchorFrom(pageScrollY() + e.inset - e.listTop);
      e.expectY = pageScrollY();
      e.atEnd = false;
      handlers.current.measure();
      handlers.current.follow();
    };
    TO_TOP.add(toTop);
    // M2: a keydown ends the hold only when it can scroll the page: one of the keys that scroll it, from the page and not from a text field,
    // a control, a dialog, a menu, a list box or a radio group (the Feed's keyboard column toggle is such a control: it ended its own hold).
    // Any other key leaves the hold alone; a scroll that a key does cause still ends it (onScroll).
    const onKeyInput = (ev: KeyboardEvent): void => {
      if ((ev.key === "Enter" || ev.key === " ") && pressOnControl(ev)) topAsked.current = 0; // a control used by key: the reader's own change
      onUserInput(keyScrollsPage(ev));
    };
    const onWheelInput = (): void => onUserInput();
    // M2 for the mouse and touch (review engine 4, must-fix 1): a press on a control (a button, a radio, a field, a dialog, a sheet, a menu:
    // the same KEY_OWNERS as the keys) cannot scroll the page: it is not the reader moving, so it neither ends the hold nor drops the carried
    // unit, and the reader still counts as not having moved (the Feed's column toggle clicked with the mouse kept no card). A press on the
    // page itself (its scrollbar, the list's own background, a card's plain area) still does. A restore still waiting for its rows is
    // cancelled by any press (a touch on a card may begin a swipe; the scroll it makes ends the hold in onScroll).
    const onPressInput = (ev: Event): void => {
      if (pressOnControl(ev)) { topAsked.current = 0; keepPageUntil.current = 0; onUserInput(false, false); } // a control pressed: the reader's own change, no longer the press's refresh
      else onUserInput();
    };
    window.addEventListener("wheel", onWheelInput, { passive: true });
    window.addEventListener("keydown", onKeyInput);
    window.addEventListener("touchstart", onPressInput, { passive: true });
    window.addEventListener("mousedown", onPressInput);
    return () => {
      // M4: the list is gone: nothing delayed may measure it or call its caller (the hold's frames and timer, the visible-range reports).
      mounted.current = false;
      TO_TOP.delete(toTop);
      freshGen.current++;
      snaps.current = []; // FIX 10: no layout is kept after the list is gone
      restoreCheck.current = null;
      if (placeTimer.current !== 0) window.clearTimeout(placeTimer.current);
      if (holdTimer.current !== 0) { window.clearTimeout(holdTimer.current); holdTimer.current = 0; }
      cancelAnimationFrame(f1);
      cancelAnimationFrame(f2);
      window.removeEventListener("wheel", onWheelInput);
      window.removeEventListener("keydown", onKeyInput);
      window.removeEventListener("touchstart", onPressInput);
      window.removeEventListener("mousedown", onPressInput);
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
      requestAnimationFrame(() => { if (mounted.current) setTick((t) => t + 1); }); // too many rounds in one frame: finish next frame
    }
    rounds.current = 0;
    reportVisible();
    // The end call is asked once per drawn end and per row count, and (moreKey given) once more whenever the caller's "more can be loaded"
    // state changed since the last call: a list that painted a saved page as finished and then became loadable keeps its row count.
    const moreNow = cb.current.moreKey;
    // `false` says "cannot load now": no call for it, but it is remembered, so the next loadable value asks once (also when it equals the value
    // of the last call: true -> false -> true asks again).
    if (moreNow === false) moreFiredFor.current = false;
    if (e.endDrawn(renderedRange.current) && (endFiredFor.current !== e.items.length || (moreNow !== undefined && moreNow !== false && moreFiredFor.current !== moreNow))) {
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
      // The reader's unit (the intent: the card the reader was looking at, with its exact offset below the bar) is the place saved while the
      // reader has not moved since the last layout change (the engine drops it at the reader's input and at every scroll it did not cause).
      // Left in the middle of a re-layout (a panel's push-aside, a resize; this list leaves at once when a row of the panel is chosen), or
      // left at rest in the layout that change made, the place is then still the one the reader last saw before the change, not a place
      // read from a layout in motion (the card at the view top there is another one). Back shows it at the same offset in whatever layout it finds.
      const itAt = e.intent !== null && !e.intent.top ? e.find(e.intent.key, e.intent.sub) : undefined;
      const it = itAt !== undefined ? e.intent : null;      if (it === null) {
        if (staleY.current !== null) { e.anchorFrom(staleY.current + e.inset - e.listTop); staleY.current = null; }
        // A held reader's card is the anchor at a negative offset: the place saved is still the row (card) at the view top, as before.
        if (e.anchor.px < 0 && e.anchoredViewTop() > 0) {
          const card = e.anchor.sub;
          e.anchorFrom(e.anchoredViewTop());
          e.anchor.sub = e.subIn(e.anchor.index, card); // the reader's card is kept when it is in that row
        }
      }
      const a: Anchor = it !== null && itAt !== undefined ? { index: itAt, key: it.key, px: it.px, sub: it.sub } : e.anchor;
      cfg.store.save(cfg.listId, { index: a.index, key: a.key });
      // With the reader's unit still held (it) the layout now is one the page around the list made since the reader moved (the panel pushed it
      // aside): the heights kept are those of the layout before it (restMemo), the one Back finds again; none when there are none.
      const memoNow: HeightMemo | null = it !== null ? restMemo.current
        : e.cellW > 0 ? { cellW: e.cellW, cols: e.cols, masonry: e.masonry, gap: e.gap, fontPx: rootFontPx(), itemH: new Map(e.itemH),
          counted: new Set(e.counted), mSum: e.mSum, eSum: e.eSum, ratioUsed: e.ratioUsed } : null;
      if (memoNow !== null) {
        MEMOS.delete(cfg.listId);
        MEMOS.set(cfg.listId, memoNow);
        while (MEMOS.size > MEMO_LISTS) MEMOS.delete(MEMOS.keys().next().value as string);
      }
      const rowH = e.unitH(Math.min(a.index, e.items.length - 1));
      let touch: SavedOffset["touch"] = null;
      const tk = touchKey.current;
      const ts = touchSub.current;
      const ti = e.find(tk, ts);
      if (tk !== null && ti !== undefined) touch = { key: e.keyOf(e.items[ti], ti), sub: ts, off: Math.round(e.unitTop(ti) - e.anchoredViewTop()) };
      const saved: SavedOffset = { key: a.key, sub: a.sub ?? null, px: a.px, frac: it !== null && it.frac > 0 ? it.frac : rowH > 0 ? a.px / rowH : 0, touch,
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
