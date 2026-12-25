// FEED PAGER: the one small module the Feed screen and the Feed's full-screen pager (src/feedplay, route feedPlay) share.
// It holds NOTHING but a pointer: the Feed screen (src/feed/index.tsx) registers its session's controller, actions and list
// rules here when it makes its session; the pager reads them. Importing this file costs a few lines, so the pager never pulls
// the Feed screen's code into its chunk on the normal path (a click from a Feed card). On a direct load of the pager's address
// no session exists yet: the pager then loads the Feed screen's module once (dynamic import) and asks it for `feedPagerSource`.
import type { FeedActions, FeedController, FeedViewState } from "./api";
import type { ListRestore } from "../shell/api";
import type { ForYouService } from "../foryou/api";
import { loadOrReload } from "../ui/staleChunk";

export interface FeedPagerSource {
  readonly controller: FeedController;
  readonly actions: FeedActions;
  /** The place store the Feed's windowed list saves to on leaving and reads on return (Back). */
  readonly restore: ListRestore;
  /** The shared For you service: the pager's own pick is `forYou.avoid("pager", ...)` + `forYou.next("pager", ...)`. */
  readonly forYou: ForYouService;
  /** The Feed's list id for its place (sort and mode, the Feed screen's one definition). */
  listIdOf(view: FeedViewState): string;
  /** Starts the controller when no Feed screen did (a direct load of the pager's address); does nothing otherwise. */
  startOnce(): void;
}

/** Location state the Feed's open writes: this pager entry was pushed by the Feed, so closing it is one Back (a direct load closes to the Feed's address instead). */
export const PAGER_FROM_FEED_STATE = "toastyFromFeed";

/** Location state the Feed's open writes: the middle of the card's picture in window pixels ({ x, y }): the open motion grows from it. */
export const PAGER_FROM_POINT_STATE = "toastyFromPoint";

let current: FeedPagerSource | null = null;

export function registerFeedPagerSource(src: FeedPagerSource): void {
  current = src;
}

export function currentFeedPagerSource(): FeedPagerSource | null {
  return current;
}

/** The pager's source: the registered one, else the Feed screen's module makes its session first. */
export async function ensureFeedPagerSource(): Promise<FeedPagerSource> {
  if (current !== null) return current;
  const m = await loadOrReload(() => import("./index"));
  return m.feedPagerSource();
}

// ---- the focus return (F6, G8): the card the pager was opened from gets keyboard focus back, once, on the return from the pager ----
let openedKey: string | null = null;
let leftAt = -1e9;
const clock = (): number => (typeof performance !== "undefined" ? performance.now() : Date.now());
/** The Feed opened the pager from the card with this key. */
export function noteFeedPagerOpened(key: string): void { openedKey = key; leftAt = -1e9; }
/** The pager closed (any way: unmount). */
export function noteFeedPagerLeft(): void { if (openedKey !== null) leftAt = clock(); }
/** The Feed was mounted: the key to focus when this is the return from the pager (it left less than `maxAgeMs` ago), else null. Always forgets the key: one use. */
export function takeFeedFocusBack(maxAgeMs: number): string | null {
  const k = openedKey;
  const fresh = k !== null && clock() - leftAt < maxAgeMs;
  openedKey = null;
  leftAt = -1e9;
  return fresh ? k : null;
}
