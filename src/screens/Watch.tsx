// WATCH-01: the video watch page's screen file. The build registers its route (/plugins/toasty/watch/:sceneId,
// TOASTY_ROUTES.watch) and builds dist/app/screens/watch.js, loaded on first visit like Home and Reels (not in the start-up
// bundle). The screen is src/watch/index.tsx.
export { default } from "../watch/index";
export const routes = ["/plugins/toasty/watch/:sceneId"];
