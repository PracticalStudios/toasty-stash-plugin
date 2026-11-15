// FD-gA: the sorted-by value that ends a Feed card's line (app: features/feed/ui/feed_card_parts.dart feedSortValue, lines 53-66;
// inv-feed.md F-058). Pure apart from the strings table. The texts are the app's (strings cardAdded, cardUpdated, cardPlays).
//   Recently added   "Added <yyyy-mm-dd>"    scene or gallery created_at (the app: item.scene?.createdAt ?? item.gallery?.createdAt)
//   Recently updated "Updated <yyyy-mm-dd>"  scene or gallery updated_at
//   Most viewed      "<n> plays"             scenes only (a missing count is 0: "0 plays"); a gallery has none
//   For you, Title, Random                   none
import type { FeedItem } from "../core/api";
import { dayOf } from "../home/RowCard";
import { resolveText, text } from "../ui/text";
import type { FeedSort } from "./api";

export function feedSortValue(item: FeedItem, sort: FeedSort): string | null {
  switch (sort) {
    case "created_at": {
      // A card without its detail read yet (light item of a cached page) has the post's own created time.
      const day = dayOf(item.scene?.created_at ?? item.gallery?.created_at ?? item.post.createdAt);
      return day === null ? null : resolveText(text("cardAdded", { date: day }));
    }
    case "updated_at": {
      const day = dayOf(item.scene?.updated_at ?? item.gallery?.updated_at);
      return day === null ? null : resolveText(text("cardUpdated", { date: day }));
    }
    case "play_count":
      return item.post.type === "scene" ? resolveText(text("cardPlays", { count: item.post.playCount ?? 0 })) : null;
    default:
      return null;
  }
}
