// P5a: the playlists as the watch page sees them (D104 8): the playlist groups and the Playlists root are never shown as groups (the facts line's group
// links, the group picker); the scene's links to them read "In Watch later" / "In {name}" / "In {n} playlists" instead (src/playlists/labels.ts).
// One shared read: the playlists service keeps the layout in memory, so each scene's page reuses it.
import * as React from "react";
import { playlistActions } from "../playlists/index";
import { NO_LAYOUT, playlistGroupIds } from "../playlists/types";
import type { PlaylistLayout } from "../playlists/types";

/** The layout the playlists service holds, read once and followed (a save or a delete in this tab changes it). NO_LAYOUT until the first read answers. */
export function usePlaylistLayout(): PlaylistLayout {
  const actions = playlistActions();
  const [, tick] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => {
    const off = actions.subscribe(tick);
    void actions.layout();
    return off;
  }, [actions]);
  return actions.current() ?? NO_LAYOUT;
}

/** The ids the group picker and the group chips leave out, read NOW from the service (for the scene editor). */
export function hiddenGroupIdsNow(): ReadonlySet<string> {
  const l = playlistActions().current();
  return l === null ? new Set<string>() : playlistGroupIds(l);
}
