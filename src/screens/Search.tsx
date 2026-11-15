// SR-03: the search results page's screen file. The build registers its route (/plugins/toasty/search, TOASTY_ROUTES.search)
// and builds dist/app/screens/search.js, loaded on first visit like Home and Reels. The screen is src/search/SearchPage.tsx.
export { default } from "../search/SearchPage";
export const routes = ["/plugins/toasty/search"];
