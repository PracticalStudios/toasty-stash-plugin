// WATCH-03 (G-WATCH-023, the slot only): the "Up next" column of the watch page (360 px beside the video from 1024 px of page
// area, under the information below that, under the video in theater mode). App: player_layout.dart _wide (a 360 px column, 24 px
// gap; PlayerTokens.sidePanelWidth, surroundGap). The heading text is the app's playerUpNext ("Up next"); the empty line is the app's
// playerUpNextNone ("No recommendations yet", the list's own empty state).
// THE BOUNDARY the Up next group fills: `WatchUpNext`. It draws the section, its heading and the body; the group passes `children`
// (the list) and the empty line goes away. Props are in SEAMS.md ("after group 3").
import * as React from "react";
import { resolveText, text } from "../ui/text";
import { isQueueBlock } from "./QueueBlock";

export interface WatchUpNextProps {
  /** The scene that plays (the list re-ranks for it). */
  readonly sceneId: string;
  /** `list` from the address (src/watch/address.ts parseWatchQuery(...).list; null when absent), the source the scene was opened from. */
  readonly list: string | null;
  /** The list itself; absent today (the slot shows the app's empty line). */
  readonly children?: React.ReactNode;
  /** P8b: the playlist header (PlaylistHeader.tsx), drawn between the heading and the list while a playlist plays. */
  readonly header?: React.ReactNode;
  /** Play all: the children draw their own headings (PlayAll.tsx). */
  readonly bare?: boolean;
}

export function WatchUpNext(props: WatchUpNextProps): React.ReactElement {
  const { sceneId, list, children, header } = props;
  // SO-22 (piece 4): the Queue block (QueueBlock.tsx, put in `children` by the page's queue seam) is drawn BEFORE the heading "Up next"; the rest is the list.
  const parts = children === undefined || children === null ? null : React.Children.toArray(children);
  const queueBlock = parts === null ? [] : parts.filter(isQueueBlock);
  const rest = parts === null ? null : parts.filter((c) => !isQueueBlock(c));
  if (props.bare === true) {
    return (
      <section className="ts-watch-upnext" aria-label={resolveText(text("playerUpNext"))} data-testid="watch-upnext" data-scene={sceneId} data-list={list ?? undefined}>
        {queueBlock}
        <div className="ts-watch-upnext__body" data-testid="watch-upnext-body">{rest}</div>
      </section>
    );
  }
  return (
    <section className="ts-watch-upnext" aria-labelledby="ts-watch-upnext-title" data-testid="watch-upnext" data-scene={sceneId} data-list={list ?? undefined}>
      {queueBlock}
      <h2 id="ts-watch-upnext-title" className="ts-watch-upnext__title">{resolveText(text("playerUpNext"))}</h2>
      {header ?? null}
      <div className="ts-watch-upnext__body" data-testid="watch-upnext-body">
        {rest !== null
          ? rest
          : <p className="ts-watch-upnext__empty" data-testid="watch-upnext-empty">{resolveText(text("playerUpNextNone"))}</p>}
      </div>
    </section>
  );
}
