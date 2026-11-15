/**
 * RL-02 pool.ts: the Reels 3-player pool policy (app: lib/features/reels/domain/reels_pool_policy.dart; interface:
 * src/reels/types.ts "Pool policy"). Pure: which page goes to which slot, which pages to prepare, which slots to stop.
 * Imports no value from the interface file (seam rule S18).
 */

import type { ReelsPreloadStep } from "./types";

export const REELS_POOL_SIZE = 3;

/** reels_pool_policy.dart slotFor: Dart `page.remainder(3)` keeps the sign of the page (page -1 gives -1: no slot).
 *  `+ 0` turns JavaScript's -0 (from -3 % 3) into 0, as an integer remainder is in Dart. */
export function reelsSlotFor(page: number): number {
  return (page % REELS_POOL_SIZE) + 0;
}

/** keptSlots: the slots of current, current-1 and current+1. With a listSize, the last page keeps no "next" slot. */
export function reelsKeptSlots(current: number, listSize: number | null): ReadonlySet<number> {
  const kept = new Set<number>([reelsSlotFor(current), reelsSlotFor(current - 1)]);
  if (listSize === null || current + 1 < listSize) kept.add(reelsSlotFor(current + 1));
  return kept;
}

/** distantSlots: the slots (among 0..2, ascending) to stop on settling at `current`. */
export function reelsDistantSlots(current: number, listSize: number | null): ReadonlyArray<number> {
  const kept = reelsKeptSlots(current, listSize);
  const out: number[] = [];
  for (let s = 0; s < REELS_POOL_SIZE; s++) if (!kept.has(s)) out.push(s);
  return out;
}

/** preloadPlan: the target (unless it is the settled page), then target-1 and target+1 when inside the list and not the
 *  target or the settled page (those two are pre-cached). A target outside the list does nothing. */
export function reelsPreloadPlan(args: { target: number; settled: number; listSize: number }):
  ReadonlyArray<ReelsPreloadStep> {
  const { target, settled, listSize } = args;
  if (target < 0 || target >= listSize) return [];
  const out: ReelsPreloadStep[] = [];
  if (target !== settled) out.push({ page: target, preCache: false });
  for (const adj of [target - 1, target + 1]) {
    if (adj >= 0 && adj < listSize && adj !== target && adj !== settled) out.push({ page: adj, preCache: true });
  }
  return out;
}

/** showsSurface: a video element is shown for the page (|page - settled| <= 1, inside the list). */
export function reelsShowsSurface(args: { page: number; settled: number; listSize: number }): boolean {
  return args.listSize > 0 && args.page < args.listSize && Math.abs(args.page - args.settled) <= 1;
}

/** pagerPageCount: pages the swipe list reports (at least 1). */
export function reelsPagerPageCount(listSize: number): number {
  return listSize < 1 ? 1 : listSize;
}

/** initialPage: savedIndex clamped to 0..max(listSize - 1, 0). */
export function reelsInitialPage(savedIndex: number, listSize: number): number {
  const hi = listSize - 1 < 0 ? 0 : listSize - 1;
  return Math.min(Math.max(savedIndex, 0), hi);
}
