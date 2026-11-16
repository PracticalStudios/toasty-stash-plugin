// HM-03: where a click on an item leads (rule H6 of src/home/api.ts; app: features/home/ui/item_open.dart) and the real link
// of a card. Pure: no React, no PluginApi, no strings table. The declarations (itemOpenTarget, stashHref) are in api.ts,
// whose bodies throw "not built: HM-03" until the interface file re-exports these.
//
//  - scene: the plugin's watch page /plugins/toasty/watch/<id> (a real link; a plain click moves inside Stash's single-page
//    app, a middle or Ctrl click opens a new tab). From the Feed (origin "feed") the pager's own address instead.
//  - gallery and image: Stash's lightbox in place (the card's href is still Stash's page of it, for the new-tab click).
//  - performer, studio, tag, group: Stash's page of it. A marker: the watch page at the marker's start second.
//
// Addresses are built under the page's base (DATA-CONTRACT rule 1): "scenes/12" resolved against `document.baseURI`, so a
// Stash served under a sub-path keeps its prefix. The result is path, query and hash only (same origin).
import type { BrowseItem, BrowseKind, ItemOpenTarget, OpenOrigin } from "./api";
import { WATCH_LIST, feedPlayHref, watchHref } from "../watch/address";
import { watchCardSize } from "../watch/shape";

/** Stash's route segment of each kind (App.tsx routes of v0.31.1). A marker has no page of its own. */
const SEGMENT: Readonly<Record<BrowseKind, string>> = {
  scene: "scenes", gallery: "galleries", image: "images", performer: "performers", studio: "studios", tag: "tags",
  group: "groups", marker: "scenes",
};

function baseOf(baseHref?: string): string {
  if (baseHref !== undefined) return baseHref;
  return typeof document !== "undefined" && document.baseURI ? document.baseURI : "http://localhost/";
}

/** `relative` ("scenes/12?t=3") under the base, as path + query + hash. */
function underBase(relative: string, baseHref?: string): string {
  const u = new URL(relative, baseOf(baseHref));
  return u.pathname + u.search + u.hash;
}

/** Stash's page address of an entity (api.ts `stashHref`). A marker id has no page: it gives Stash's markers list. */
export function stashHref(kind: BrowseKind, id: string, baseHref?: string): string {
  if (kind === "marker") return underBase("scenes/markers", baseHref);
  return underBase(SEGMENT[kind] + "/" + encodeURIComponent(id), baseHref);
}

/** The real link of a card. A scene: the plugin's watch page (WATCH-01, src/watch/address.ts; `resume=ask` as the app's Home,
 *  search and shelves open it; `list` says where the card was, one of WATCH_LIST). A marker: the watch page at the marker's
 *  start second (`t`). Everything else: Stash's page of the item. */
export function itemHref(item: BrowseItem, baseHref?: string, list?: string | null): string {
  if (item.kind === "marker") {
    const t = Number.isFinite(item.card.seconds) && item.card.seconds > 0 ? Math.floor(item.card.seconds) : 0;
    // Always "marker", whatever list the card sits in, so the link and the click agree.
    return watchHref(item.card.scene.id, { t, list: WATCH_LIST.marker }, baseHref);
  }
  if (item.kind === "scene") return watchHref(item.id, { askResume: true, list }, baseHref);
  return stashHref(item.kind, item.id, baseHref);
}

/** The card's picture, handed to the watch page so its poster shows at once (a scene's screenshot, a marker's own). */
function posterOf(item: BrowseItem): string | null {
  if (item.kind === "scene") return item.card.paths?.screenshot ?? null;
  if (item.kind === "marker") return item.card.screenshot || null;
  return null;
}

/**
 * THE SEAM: where a click on a Feed VIDEO card (its picture, header block or title) leads. The one place that decides it.
 * The Feed's full-screen pager (src/feedplay, `/plugins/toasty/feed/play/<id>`) with the card's picture as the poster. The pager
 * pages through its OWN For you pick (consumer "pager", D194), not the Feed's list, so the address carries only the scene. No `resume=ask`: the app's
 * Feed never asks to resume (routes.dart playerScene). `startSec` is kept in the opts for the hand-over group (the preview's
 * second) and is not written to the address today: the Feed passes none because its preview is a short clip, not the video,
 * so its position is no second of the video.
 */
export function feedVideoTarget(sceneId: string, opts?: { readonly poster?: string | null; readonly startSec?: number | null }, baseHref?: string):
  Extract<ItemOpenTarget, { readonly kind: "watch_page" | "plugin_pager" }> & { readonly poster: string | null } {
  return {
    kind: "plugin_pager",
    href: feedPlayHref(sceneId, baseHref),
    poster: opts?.poster ?? null,
  };
}

/** Where a click on `item` leads when it was shown in `origin` (api.ts `itemOpenTarget`, rule H6). */
export function itemOpenTarget(item: BrowseItem, origin: OpenOrigin, baseHref?: string, list?: string | null): ItemOpenTarget {
  switch (item.kind) {
    case "scene":
      // The Feed's full-screen pager has its own address (TOASTY_ROUTES.feedPlay, built: src/feedplay).
      if (origin === "feed") return { kind: "plugin_pager", href: feedPlayHref(item.id, baseHref) };
      // Every other scene card of ours opens the watch page. Reels' "Open in player" does not ask to resume (`t` is the position).
      if (origin === "reels_details") return { kind: "watch_page", href: watchHref(item.id, { list: list ?? WATCH_LIST.reels }, baseHref), poster: posterOf(item), size: watchCardSize(item.card) };
      return { kind: "watch_page", href: itemHref(item, baseHref, list), poster: posterOf(item), size: watchCardSize(item.card) };
    case "marker":
      return { kind: "watch_page", href: itemHref(item, baseHref, list), poster: posterOf(item) };
    case "gallery":
      return { kind: "lightbox", galleryId: item.id, imageId: null };
    case "image":
      return { kind: "lightbox", galleryId: null, imageId: item.id };
    default:
      return { kind: "stash_page", href: itemHref(item, baseHref) };
  }
}
