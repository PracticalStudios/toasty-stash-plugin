/**
 * The numbers a reorder writes (port of the app's features/playlists/domain/playlist_order.dart, D104 7 A). A playlist's order is each video's
 * `scene_index` in the group; the server has no "move" call, so a move rewrites the numbers of the rows between the old and the new place in ONE
 * `scenesUpdate` (rows outside are not touched). Pure: no React, no requests.
 */

/** One row's new number after a move: `place` is the row's position in the NEW order. */
export interface NumberAt { readonly place: number; readonly number: number }

/** Whether `numbers` from `lo` to `hi` are all set and strictly rising: the rows in that range can swap numbers among themselves. */
export function rangeIsClean(numbers: ReadonlyArray<number | null>, lo: number, hi: number): boolean {
  // The rows just outside must be strictly on their side of the range, or a repeated number at the edge would leave two rows tied after the
  // swap (the server's tie order decides, the move would not stick). An empty number above sorts first, so it is fine there.
  if (lo > 0) {
    const above = numbers[lo - 1];
    const first = numbers[lo];
    if (above !== null && first !== null && above >= first) return false;
  }
  if (hi + 1 < numbers.length) {
    const below = numbers[hi + 1];
    const last = numbers[hi];
    if (below === null || (last !== null && below <= last)) return false;
  }
  let last: number | null = null;
  for (let i = lo; i <= hi; i++) {
    const n = numbers[i];
    if (n === null) return false;
    if (last !== null && n <= last) return false;
    last = n;
  }
  return true;
}

/**
 * Moves item `from` to `to` (indexes in the current order) in a list numbered `numbers`. Returns the rows (by new position) whose number changes,
 * or null when the range has empty, repeated or unordered numbers (a video added in the web UI has none): then the whole list has to be
 * renumbered (`renumberAll`). The range keeps the same set of numbers, handed out again in the new order, so the rows above and below keep theirs.
 */
export function planMove(numbers: ReadonlyArray<number | null>, from: number, to: number): NumberAt[] | null {
  if (from === to || from < 0 || to < 0 || from >= numbers.length || to >= numbers.length) return [];
  const lo = Math.min(from, to);
  const hi = Math.max(from, to);
  if (!rangeIsClean(numbers, lo, hi)) return null;
  // Old position of the row at each new position of the range.
  const order: number[] = [];
  for (let i = lo; i <= hi; i++) order.push(i);
  const [moved] = order.splice(from - lo, 1);
  order.splice(to - lo, 0, moved);
  const out: NumberAt[] = [];
  for (let k = 0; k < order.length; k++) {
    if (numbers[order[k]] !== numbers[lo + k]) out.push({ place: lo + k, number: numbers[lo + k] as number });
  }
  return out;
}

/** Every row numbered 1..n in the new order after moving `from` to `to`; only rows whose number differs from what they have are returned. Needs the whole list. */
export function renumberAll(numbers: ReadonlyArray<number | null>, from: number, to: number): NumberAt[] {
  const order: number[] = numbers.map((_, i) => i);
  if (from >= 0 && from < order.length && to >= 0 && to < order.length) {
    const [moved] = order.splice(from, 1);
    order.splice(to, 0, moved);
  }
  const out: NumberAt[] = [];
  for (let k = 0; k < order.length; k++) if (numbers[order[k]] !== k + 1) out.push({ place: k, number: k + 1 });
  return out;
}

/**
 * Where a drag-reorder drop goes, in the controller's own list. `ids` is the list now, `dragged` the dragged row's id, `drawn` the row ids as drawn
 * at drag start (so `dropAt` means the same place), `dropAt` the drop index in `drawn` without the dragged row (the place the row would be
 * inserted at). Returns the from / to places for a move in `ids`, or null when the dragged row is gone or the drop changes nothing.
 * Target: the row that was right after the drop place in the list as drawn (first one still in `ids`), else right after the nearest earlier drawn
 * row that is still there.
 */
export function dropTarget(ids: ReadonlyArray<string>, dragged: string, drawn: ReadonlyArray<string>, dropAt: number): { from: number; to: number } | null {
  const a = ids.indexOf(dragged);
  if (a < 0) return null;
  const rest = drawn.filter((k) => k !== dragged);
  const present = new Set(ids);
  let b = ids.length - 1;
  let found = false;
  for (let i = dropAt < 0 ? 0 : dropAt; i < rest.length; i++) {
    if (present.has(rest[i])) {
      b = ids.indexOf(rest[i]);
      if (b > a) b--; // the list without the dragged row
      found = true;
      break;
    }
  }
  if (!found) {
    // Nothing drawn after the drop place is left: go right after the nearest earlier row that is.
    for (let i = (dropAt < rest.length ? dropAt : rest.length) - 1; i >= 0; i--) {
      if (present.has(rest[i])) {
        const p = ids.indexOf(rest[i]);
        b = (p > a ? p - 1 : p) + 1;
        break;
      }
    }
  }
  return b === a ? null : { from: a, to: b };
}
