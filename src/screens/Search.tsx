// SR-03: the search results page's screen file. The build registers its route (/plugins/toasty/search, TOASTY_ROUTES.search)
// and builds dist/app/screens/search.js, loaded on first visit like Home and Reels. The screen is src/search/SearchPage.tsx;
// this file adds the tab title (REFINE-A 2).
import * as React from "react";
import SearchPage from "../search/SearchPage";
import { tw } from "../core/stringsWeb";
import { useScreenTitle } from "../ui/useScreenTitle";

export default function Search(): React.ReactElement {
  useScreenTitle(tw("webSearchLibrary"));
  return <SearchPage />;
}
export const routes = ["/plugins/toasty/search"];
