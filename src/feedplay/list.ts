// FEED PAGER: the pager's entries. The pager does NOT page through the Feed's list: it walks its OWN For you pick (the app, D194:
// features/player/upnext/feed_pager_up_next.dart; the rules are in ./pick.ts). This file only turns a page of the pick (FeedItems) into
// entries. Pure: no React, no controller.
import type { FeedItem } from "../core/api";

/** The scene details kept for a swipe back and for the warm neighbours (player_pager.dart:124 detailCache). */
export const PAGER_DETAIL_CACHE = 8;

export interface PagerEntry {
  readonly id: string;
  readonly key: string;
  /** The card's picture (poster at once). */
  readonly poster: string | null;
  readonly item: FeedItem;
}

/** The scenes of a page of the pick, in order; galleries are skipped (feed_pager_up_next.dart:16, :113 `if (item.scene case final SceneCard s)`),
 *  and so are the cards the reader hid (`hidden`). */
export function pagerEntriesOf(items: ReadonlyArray<FeedItem>, hidden: ReadonlySet<string>): ReadonlyArray<PagerEntry> {
  const out: PagerEntry[] = [];
  for (const item of items) {
    if (item.post.type !== "scene" || hidden.has(item.post.key)) continue;
    out.push({
      id: item.post.id, key: item.post.key,
      poster: item.scene !== null ? item.scene.paths.screenshot : item.post.screenshotUrl,
      item,
    });
  }
  return out;
}
