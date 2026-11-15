// The frame every one of our screens sits in (Home, Feed, Reels, For you). It is the `ts-root` element of the screen and
// gives the screen its page ground and its gutters (src/ui/base/ts-screen.css: the rules only apply while a `.ts-screen`
// is in the page, so Stash's own pages are untouched). A screen draws <ScreenFrame screen="feed" className="ts-feed"> and
// puts its content, its ScreenToast and its overlays inside; it never styles the ground or the page gutters itself.
import * as React from "react";

export interface ScreenFrameProps {
  /** The screen's name for `data-screen` ("home", "feed", "reels", "forYou"). */
  readonly screen: string;
  /** The screen's own class (for its own rules; the ground and gutters are not its business). */
  readonly className?: string;
  readonly children?: React.ReactNode;
}

export function ScreenFrame(props: ScreenFrameProps): React.ReactElement {
  return (
    <div className={"ts-root ts-screen" + (props.className ? " " + props.className : "")} data-screen={props.screen}>
      {props.children}
    </div>
  );
}
