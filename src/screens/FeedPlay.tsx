// The Feed's full-screen pager (TOASTY_ROUTES.feedPlay, /plugins/toasty/feed/play/:sceneId). A screen of its own, loaded on first
// visit like Home, Reels and the watch page (dist/app/screens/feedplay.js, never in the start-up bundle). The screen is
// src/feedplay/index.tsx.
export { default } from "../feedplay/index";
export const routes = ["/plugins/toasty/feed/play/:sceneId"];
