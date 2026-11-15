// WATCH-03 (G-WATCH-023, the slot only): the "Up next" column of the watch page (360 px beside the video from 1024 px of page
// area, under the information below that, under the video in theater mode). App: player_layout.dart _wide (a 360 px column, 24 px
// gap; PlayerTokens.sidePanelWidth, surroundGap). The heading text is the app's playerUpNext ("Up next"); the empty line is the app's
// playerUpNextNone ("No recommendations yet", the list's own empty state).
// THE BOUNDARY the Up next group fills: `WatchUpNext`. It draws the section, its heading and the body; the group passes `children`
// (the list) and the empty line goes away. Props are in SEAMS.md ("after group 3").
import * as React from "react";
import { resolveText, text } from "../ui/text";

export interface WatchUpNextProps {
  /** The scene that plays (the list re-ranks for it). */
  readonly sceneId: string;
  /** `list` from the address (src/watch/address.ts parseWatchQuery(...).list; null when absent), the source the scene was opened from. */
  readonly list: string | null;
  /** Opens another video in this page (the page replaces its history entry and the poster travels in location state). */
  readonly onOpenScene: (sceneId: string, opts?: { readonly poster?: string | null }) => void;
  /** The list itself; absent today (the slot shows the app's empty line). */
  readonly children?: React.ReactNode;
}

export function WatchUpNext(props: WatchUpNextProps): React.ReactElement {
  const { sceneId, list, children } = props;
  return (
    <section className="ts-watch-upnext" aria-labelledby="ts-watch-upnext-title" data-testid="watch-upnext" data-scene={sceneId} data-list={list ?? undefined}>
      <h2 id="ts-watch-upnext-title" className="ts-watch-upnext__title">{resolveText(text("playerUpNext"))}</h2>
      <div className="ts-watch-upnext__body" data-testid="watch-upnext-body">
        {children !== undefined && children !== null
          ? children
          : <p className="ts-watch-upnext__empty" data-testid="watch-upnext-empty">{resolveText(text("playerUpNextNone"))}</p>}
      </div>
    </section>
  );
}
