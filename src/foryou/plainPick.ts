/**
 * E-07 plainPick.ts: Home's plain pick while the first library copy is built (D195 Q3 A). A one-to-one port of
 * StashTV-Flutter lib/features/foryou/state/foryou_plain_pick.dart lines 51-97 (forYouPlainPick, forYouIndexLanded,
 * forYouPlainPage). Pure functions: no clock, no generator.
 *
 * Interface: src/foryou/api.ts (forYouPlainPick, forYouPlainPage). forYouIndexLanded is not in the interface file; it
 * is exported here for the service (and for the test writer).
 *
 * The app's forYouPlainPick takes the Home hook `homePlain(indexed)` (forYouHomePlainHook: plain = !indexed &&
 * !copyDone). The interface folds the hook into its two inputs: plain = consumer is Home && !indexed && !firstCopyDone.
 * The app's "no hook" case (always false) has no form here: the plugin always has the hook.
 */
import type { FeedItemType, FeedPost, ForYouConsumer } from "../engine/api";

/** Whether consumer's page is plain: Home only, no complete index read by the service, first copy not done. */
export function forYouPlainPick(args: { indexed: boolean; firstCopyDone: boolean; consumer: ForYouConsumer }): boolean {
  return args.consumer === "home" && !args.indexed && !args.firstCopyDone;
}

/** The build's progress as forYouIndexLanded reads it (FeedIndexProgress: indexed rows and complete). */
export interface ForYouBuiltProgress {
  readonly indexed: number;
  readonly complete: boolean;
}

/** The build finished since the session's inputs were read without a complete index: read them again. */
export function forYouIndexLanded(indexed: boolean, built: ForYouBuiltProgress | null): boolean {
  return !indexed && built !== null && built.complete && built.indexed > 0;
}

/**
 * A plain page of pageSize: each kind in the server's order, the kinds spread evenly by their share of candidates
 * (the kind furthest behind its share of the page so far goes next; on a tie the kind seen first in candidates).
 * No scores, no profile. O(C).
 */
export function forYouPlainPage(candidates: ReadonlyArray<FeedPost>, pageSize: number): FeedPost[] {
  // Dart Map: insertion order (the first kind seen first), as the tie rule depends on it.
  const byKind = new Map<FeedItemType, FeedPost[]>();
  for (const p of candidates) {
    let list = byKind.get(p.type);
    if (list === undefined) {
      list = [];
      byKind.set(p.type, list);
    }
    list.push(p);
  }
  const all = candidates.length;
  const taken = new Map<FeedItemType, number>();
  for (const t of byKind.keys()) taken.set(t, 0);
  const out: FeedPost[] = [];
  while (out.length < pageSize && out.length < all) {
    let next: FeedItemType | null = null;
    let behind = Infinity;
    for (const [kind, list] of byKind) {
      const t = taken.get(kind) as number;
      if (t >= list.length) continue;
      const at = t / list.length;
      if (at < behind) {
        behind = at;
        next = kind;
      }
    }
    if (next === null) break;
    const t = taken.get(next) as number;
    out.push((byKind.get(next) as FeedPost[])[t]);
    taken.set(next, t + 1);
  }
  return out;
}
