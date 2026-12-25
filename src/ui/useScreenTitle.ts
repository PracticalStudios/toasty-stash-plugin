// REFINE-A 2: the tab title of For you, Search and Gallery ("<screen> · Toasty Stash", like Frame.tsx does for Home, Reels, Feed and Saved). It is set
// here, on the screens side, so the start-up bundle carries none of these words. Stash's own page title (react-helmet) is written a frame later and
// may put its default back: ours is kept while the screen is shown, and the title before is put back when the screen goes away.
import * as React from "react";
import { tw } from "../core/stringsWeb";

export function useScreenTitle(screen: string): void {
  React.useEffect(() => {
    const before = document.title;
    const ours = tw("webPageTitle", { screen });
    document.title = ours;
    const el = document.querySelector("title");
    const keep = typeof MutationObserver !== "undefined" && el ? new MutationObserver(() => {
      if (document.title !== ours) document.title = ours;
    }) : null;
    keep?.observe(el as Element, { childList: true, characterData: true, subtree: true });
    return () => {
      keep?.disconnect();
      if (document.title === ours) document.title = before;
    };
  }, [screen]);
}
