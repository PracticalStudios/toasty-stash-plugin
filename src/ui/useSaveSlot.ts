// UI-08 (P4b): the Save button's state for one video, for any screen that draws a SaveButton (Feed card, Reels, Watch page, card menus).
// `saved` follows the tab's membership store first (so a save made anywhere changes every button at once), else the card's own group links
// against the playlists read so far (the app's `sceneListsProvider`: PlaylistMembership first, else the card's groups). A click is
// `saveFlow().tap`, a right-click `saveFlow().open`. Nothing is written here. Answers null where the playlists service cannot be built (no
// page services: the button is then simply not drawn, never an error in the card).
import * as React from "react";
import type { PlaylistActions } from "../playlists/actions";
import { playlistActions } from "../playlists/index";
import { cardPlaylistIds } from "../playlists/saveFlow";
import type { SaveSlot } from "./props";
import { saveFlow } from "./SaveToWindow";

function actionsOrNull(): PlaylistActions | null {
  try { return playlistActions(); } catch { return null; }
}

export function useSaveSlot(sceneId: string, cardGroups: ReadonlyArray<string> = []): SaveSlot | null {
  const actions = React.useMemo(actionsOrNull, []);
  const [, tick] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => {
    if (actions === null) return undefined;
    const a = actions.membership.subscribe(tick);
    const b = actions.subscribe(tick);
    // The button shows that a click's save is still working (aria-busy): the flow tells when one starts and ends.
    let c: () => void = () => undefined;
    try { c = saveFlow().subscribe(tick); } catch { /* no page services: the button just never shows busy */ }
    void actions.layout(); // one shared read: the card's group links are only meaningful against the playlists
    return () => { a(); b(); c(); };
  }, [actions]);
  const known = actions === null ? null : actions.membership.get(sceneId);
  const groupsKey = cardGroups.join(",");
  const saved = actions === null ? false : known !== null ? known.size > 0 : cardPlaylistIds(cardGroups, actions.current()).size > 0;
  let busy = false;
  try { busy = actions !== null && saveFlow().busy(sceneId); } catch { /* no page services */ }
  return React.useMemo<SaveSlot | null>(() => (actions === null || sceneId === "" ? null : {
    saved, busy,
    onSave: (_info, anchor) => { void saveFlow().tap(sceneId, anchor, groupsKey === "" ? [] : groupsKey.split(",")); },
    onSaveTo: (_info, anchor) => { saveFlow().open(sceneId, anchor); },
  }), [actions, saved, busy, sceneId, groupsKey]);
}
