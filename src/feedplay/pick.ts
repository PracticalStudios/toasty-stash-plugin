// FEED PAGER: the pager's OWN PICK, the pure rules (no React, no controller, no service). App: lib/features/player/upnext/
// feed_pager_up_next.dart (D194: a video opened from a Feed card walks its own For you pick, consumer "pager", a new seed per opened card;
// never the Feed's list) and up_next_feed.dart (the walk: `items` ahead, `history` behind, `_listed` de-duplication, `lowWater`).
// The service call itself (ForYouService.next("pager", ...) with `avoid`, scenes only, up to 3 refills of 20 when a whole page was
// avoided) is src/foryou/service.ts `page()`; this file decides WHAT to ask and how the answers are walked.
import { feedItemKey } from "../engine/models";
import type { PagerEntry } from "./list";

/** Scenes asked for per page (up_next_feed.dart:234 pageSize). */
export const PAGER_PAGE_SIZE = 20;
/** Pages read again when every card of one was avoided (feed_pager_up_next.dart:90 refills; service.ts ForYouServiceConstants.avoidRefills). */
export const PAGER_REFILLS = 3;
/** Fewer upcoming scenes than this reads the next page (up_next_feed.dart:237 lowWater). */
export const PAGER_LOW_WATER = 5;

/** The item key of a scene (the Feed's key: "scene-<id>", engine/models.ts feedItemKey). */
export function pagerKeyOf(sceneId: string): string {
  return feedItemKey("scene", sceneId);
}

/**
 * What the pick never offers: the Feed's cards and shown history at the open (`controller.shownKeys()`, the app's `pagerAvoid`,
 * feed_controller_actions.dart:502-505) plus the opened scene (feed_pager_up_next.dart:114 `s.id != request.sceneId`).
 */
export function pagerAvoidKeys(shownKeys: Iterable<string>, openedId: string): ReadonlyArray<string> {
  const out = new Set<string>(shownKeys);
  out.add(pagerKeyOf(openedId));
  return [...out];
}

export interface PagerWalk {
  /** The video shown now (the address's scene). */
  readonly currentId: string;
  /** Videos seen in this pager visit before the current one, oldest first; Previous pops the last (up_next_feed.dart:186, :529-561). */
  readonly history: ReadonlyArray<string>;
  /** The videos ahead, in the pick's order (up_next_feed.dart `items`). */
  readonly queue: ReadonlyArray<PagerEntry>;
  /** Every scene id listed in this visit (current, history, queue): a later page never repeats one (up_next_feed.dart:267 `_listed`). */
  readonly listed: ReadonlySet<string>;
  /** Cards of the videos known so far (opened, queued, played): Previous and the poster read them (up_next_feed.dart:270 `_played`). */
  readonly known: ReadonlyMap<string, PagerEntry>;
  /** The pick answered with an empty page: nothing more (up_next_feed.dart:726 `_exhausted`). */
  readonly exhausted: boolean;
  /** The first page was asked for (a new seed per opened card: that first read is `restart: true`, the later ones are not). */
  readonly started: boolean;
}

/** A walk that opens on `openedId` (the Feed card's entry when known). Nothing ahead yet. */
export function pagerWalkStart(openedId: string, opened: PagerEntry | null): PagerWalk {
  return {
    currentId: openedId, history: [], queue: [], listed: new Set<string>([openedId]),
    known: opened !== null ? new Map<string, PagerEntry>([[openedId, opened]]) : new Map<string, PagerEntry>(),
    exhausted: false, started: false,
  };
}

/** The request for the next page: the first one starts the pick over with a new seed (`restart`), the rest continue it. */
export function pagerPageRequest(walk: PagerWalk): { readonly pageSize: number; readonly restart: boolean } {
  return { pageSize: PAGER_PAGE_SIZE, restart: !walk.started };
}

/** The walk after a page was asked for (so the next ask is not a restart). */
export function pagerWalkAsked(walk: PagerWalk): PagerWalk {
  return walk.started ? walk : { ...walk, started: true };
}

/**
 * A page arrived (scenes only; the service already dropped the avoided keys and the opened scene). Cards already listed in this
 * visit are left out; an empty page ends the pick (up_next_feed.dart:726, :739-743). The opened scene is never added.
 */
export function pagerWalkAbsorb(walk: PagerWalk, page: ReadonlyArray<PagerEntry>): PagerWalk {
  if (page.length === 0) return { ...walk, exhausted: true };
  const listed = new Set<string>(walk.listed);
  const known = new Map<string, PagerEntry>(walk.known);
  const queue: PagerEntry[] = [...walk.queue];
  for (const e of page) {
    // Not `!listed.add(...)`: a JS Set's add returns the Set (Dart's returns a bool), so that form never skips.
    if (listed.has(e.id)) continue;
    listed.add(e.id);
    queue.push(e);
    known.set(e.id, e);
  }
  return { ...walk, queue, listed, known };
}

/** Whether the pick should be asked for its next page: not exhausted and fewer than PAGER_LOW_WATER videos ahead (up_next_feed.dart:611, :771). */
export function pagerWalkWantsMore(walk: PagerWalk): boolean {
  return !walk.exhausted && walk.queue.length < PAGER_LOW_WATER;
}

/** Previous is possible: a video seen before this one in this visit (up_next_feed.dart:186 hasPrevious). Never on the opened video. */
export function pagerWalkHasPrevious(walk: PagerWalk): boolean {
  return walk.history.length > 0;
}

/**
 * Next is possible: a video is ahead, or the pick may still bring one (a page is being read, failed and can be read again). It is
 * disabled only when the pick is truly exhausted (after its refills) and nothing is ahead (stage `next: upNext.hasNext ? _next : null`).
 */
export function pagerWalkHasNext(walk: PagerWalk): boolean {
  return walk.queue.length > 0 || !walk.exhausted;
}

/** One step forward: the first video ahead (never the current one). `to` is null when nothing is ahead. Moves the current video into the history. */
export function pagerWalkNext(walk: PagerWalk): { readonly walk: PagerWalk; readonly to: PagerEntry | null } {
  const at = walk.queue.findIndex((e) => e.id !== walk.currentId);
  if (at < 0) return { walk, to: null };
  const to = walk.queue[at];
  return {
    to,
    walk: {
      ...walk,
      currentId: to.id,
      history: [...walk.history.filter((id) => id !== walk.currentId), walk.currentId],
      queue: walk.queue.filter((e) => e.id !== to.id),
    },
  };
}

/** One step back through the videos seen in this visit; the video left goes back to the head of the ahead list (up_next_feed.dart:529-561). */
export function pagerWalkPrevious(walk: PagerWalk): { readonly walk: PagerWalk; readonly to: string | null } {
  if (walk.history.length === 0) return { walk, to: null };
  const to = walk.history[walk.history.length - 1];
  const left = walk.known.get(walk.currentId);
  return {
    to,
    walk: {
      ...walk,
      currentId: to,
      history: walk.history.slice(0, -1),
      queue: left !== undefined ? [left, ...walk.queue.filter((e) => e.id !== walk.currentId)] : walk.queue.filter((e) => e.id !== walk.currentId),
    },
  };
}

/** The scenes to warm: the next ahead and the previous one (the app keeps those two warm). */
export function pagerWalkNeighbours(walk: PagerWalk): ReadonlyArray<{ readonly id: string; readonly poster: string | null }> {
  const out: Array<{ readonly id: string; readonly poster: string | null }> = [];
  const n = walk.queue.find((e) => e.id !== walk.currentId);
  if (n !== undefined) out.push({ id: n.id, poster: n.poster });
  if (walk.history.length > 0) {
    const id = walk.history[walk.history.length - 1];
    const e = walk.known.get(id);
    out.push({ id, poster: e !== undefined ? e.poster : null });
  }
  return out;
}
