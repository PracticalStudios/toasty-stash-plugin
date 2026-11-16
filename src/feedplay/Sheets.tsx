// FEED PAGER: the Chapters list and the More window of the on-video row. The Details panel is the watch page's (src/watch/DetailsPanel.tsx), reused.
//  - Chapters: app lib/features/player/ui/player_chapters.dart showChapterList (a player panel: a side panel on a wide window, a full page on a phone;
//    one ChapterRow per marker sorted by start: the marker's frame 96 wide, 16:9, rounded; its title over its time; the playing chapter in the action
//    colour with "Now playing" spoken; a tap seeks and closes). Here the kit's tall Sheet is that panel (the same one the Details panel uses).
//  - More: app player_screen_pickers.dart _more (showPlayerOptions titled "More options"): "N markers" (only with markers) and "Details". The app's
//    other rows (Add tag, Add marker here, Set cover from the current frame) are editors the plugin does not have (GAP-WATCH-022: not now).
import * as React from "react";
import type { SceneDetailFields } from "../core/contract";
import type { OverlayHistory } from "../shell/api";
import { OptionRow } from "../ui/OptionRow";
import { Sheet } from "../ui/Sheet";
import { Pressable } from "../ui/Pressable";
import { resolveText, text } from "../ui/text";
import { formatClock } from "../watch/format";
import { watchMarkerName } from "../watch/chapters";
import { ScenePageLink } from "../watch/scenePageLink";
import { useLeaveAfterClose } from "../watch/leaveAfterClose";

type Marker = SceneDetailFields["scene_markers"][number];

/** The app's marker time (scene_format.dart markerTime): the start, or "start - end" when the marker has an end. */
export function markerTimeText(m: Pick<Marker, "seconds" | "end_seconds">): string {
  const end = m.end_seconds;
  return end === null || end === undefined || !(end > m.seconds) ? formatClock(m.seconds) : formatClock(m.seconds) + " – " + formatClock(end);
}

/** The markers sorted by start (the app's PlayerChapters). */
export function sortedMarkers(markers: ReadonlyArray<Marker>): Marker[] {
  return markers.slice().sort((a, b) => a.seconds - b.seconds);
}

/** The chapter playing at `sec`: the last marker at or before it (player_chapters.dart PlayerChapters.at). */
export function markerAt(sorted: ReadonlyArray<Marker>, sec: number): Marker | null {
  let hit: Marker | null = null;
  for (const m of sorted) { if (m.seconds <= sec) hit = m; else break; }
  return hit;
}

export function PagerChaptersSheet(props: { readonly open: boolean; readonly markers: ReadonlyArray<Marker>; readonly positionSec: number;
  readonly mediaUrl: (u: string | null | undefined) => string | null; readonly overlays: OverlayHistory;
  readonly onSeek: (sec: number) => void; readonly onDismiss: () => void }): React.ReactElement | null {
  const sorted = React.useMemo(() => sortedMarkers(props.markers), [props.markers]);
  const current = markerAt(sorted, props.positionSec);
  return (
    <Sheet open={props.open} tall title={text("playerChapters")} onDismiss={props.onDismiss} overlays={props.overlays}>
      <ul className="ts-feedplay__chapters" data-testid="feedplay-chapter-list">
        {sorted.map((m) => {
          const title = watchMarkerName(m) !== "" ? watchMarkerName(m) : formatClock(m.seconds);
          const now = current !== null && current.id === m.id;
          const pic = props.mediaUrl(m.screenshot);
          return (
            <li key={m.id}>
              <Pressable className={"ts-feedplay__chapter" + (now ? " is-current" : "")} labelText={title + ", " + markerTimeText(m) + (now ? ", " + resolveText(text("playerNowPlaying")) : "")}
                attrs={{ "data-testid": "feedplay-chapter", "data-seconds": String(m.seconds), "aria-current": now ? "true" : undefined }}
                onPress={() => { props.onSeek(m.seconds); props.onDismiss(); }}>
                <span className="ts-feedplay__chapter-pic" aria-hidden="true">{pic !== null ? <img src={pic} alt="" draggable={false} loading="lazy" /> : null}</span>
                <span className="ts-feedplay__chapter-text">
                  <span className="ts-feedplay__chapter-title">{title}</span>
                  <span className="ts-feedplay__chapter-time">{markerTimeText(m)}</span>
                </span>
              </Pressable>
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
}

export function PagerMoreSheet(props: { readonly open: boolean; readonly markerCount: number; readonly overlays: OverlayHistory;
  readonly onMarkers: () => void; readonly onDetails: () => void; readonly onDismiss: () => void;
  /** R2-3: the close used when "Open scene page" leaves: like `onDismiss` but it must NOT resume a video the window paused. Absent: `onDismiss`. */
  readonly onLeaveDismiss?: () => void;
  /** GAP-A: "Open scene page" (a link to Stash's own scene page at the player's position). Absent: no row. */
  readonly scenePage?: { readonly sceneId: string; readonly getPositionSec: () => number | null; readonly onGo: (routerPath: string) => void } }): React.ReactElement | null {
  // Open scene page leaves the way the viewer's linkOut does: the window closes, its history entry is gone, then the page is pushed (review L1)
  const leave = useLeaveAfterClose(props.open, props.overlays, props.onLeaveDismiss ?? props.onDismiss);
  return (
    <Sheet open={props.open} title={text("playerMore")} onDismiss={props.onDismiss} overlays={props.overlays} flush>
      <div data-testid="feedplay-more-list">
        {props.markerCount > 0 ? <div data-testid="feedplay-more-markers"><OptionRow text={text("playerMarkersCount", { count: props.markerCount })} onPress={props.onMarkers} /></div> : null}
        <div data-testid="feedplay-more-details"><OptionRow text={text("playerSceneDetails")} onPress={props.onDetails} /></div>
        {props.scenePage !== undefined ? <ScenePageLink form="row" testId="feedplay-more-scene-page" sceneId={props.scenePage.sceneId} getPositionSec={props.scenePage.getPositionSec} onGo={(path) => leave(() => props.scenePage?.onGo(path))} /> : null}
      </div>
    </Sheet>
  );
}
