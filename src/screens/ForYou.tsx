// FY-07: the For you screen file. The build registers its three routes (the controls page, the style editor and the Never
// show page: TOASTY_ROUTES forYou, forYouStyle, neverShow) and builds dist/app/screens/foryou.js. The entry script draws
// only the most specific match of the three (src/loader.ts bestRoute), so a nested address draws one screen. The screen is
// src/foryou/index.tsx.
export { default } from "../foryou/index";
export const routes = ["/plugins/toasty/for-you", "/plugins/toasty/for-you/styles/:id", "/plugins/toasty/for-you/never-show"];
