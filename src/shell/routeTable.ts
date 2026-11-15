/** The route table (SH-01). A leaf module (no imports): shell/api.ts re-exports it and routes.ts reads it, so neither
 *  imports the other at run time (seam S1's leaf rule; review r2 B4).
 *  The plugin's addresses. Home is Stash's front page "/" (replaced by a patch, SH-01 frontPage.ts, not a registered
 *  route) AND the registered /plugins/toasty/home (the same screen). Every other path is under /plugins/toasty/
 *  (Stash answers /plugin/... with 404). No settings route (scope correction 1). */
export const TOASTY_ROUTES = {
  home: { path: "/", screen: null, registered: false },
  homePage: { path: "/plugins/toasty/home", screen: "Home", registered: true },
  feed: { path: "/plugins/toasty/feed", screen: "Feed", registered: true },
  reels: { path: "/plugins/toasty/reels", screen: "Reels", registered: true },
  watch: { path: "/plugins/toasty/watch/:sceneId", screen: "Watch", registered: true },
  feedPlay: { path: "/plugins/toasty/feed/play/:sceneId", screen: "FeedPlay", registered: true },
  forYou: { path: "/plugins/toasty/for-you", screen: "ForYou", registered: true },
  forYouStyle: { path: "/plugins/toasty/for-you/styles/:id", screen: "ForYou", registered: true },
  neverShow: { path: "/plugins/toasty/for-you/never-show", screen: "ForYou", registered: true },
  search: { path: "/plugins/toasty/search", screen: "Search", registered: true },
  gallery: { path: "/plugins/toasty/gallery/:galleryId", screen: "Gallery", registered: true },
} as const;
