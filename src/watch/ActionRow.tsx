// WATCH-03 (G-WATCH-021): the action row under the video: Like, the O-count, Details and More, in the app's order. App:
// lib/features/player/ui/player_action_row.dart (playerPillOrder: like, save, oCount, chapters, details, more; pills 32 high, 12 side
// padding, 18 glyphs, 8 apart) and player_screen_controls.dart _addO (a tap adds one O; the count shows what the server answers;
// the toast "O-count is now n"; a failure shows "Couldn't save O-count" and the number stays as it was).
//  - Like: the shared like store, the same key as Reels and the Feed ("scene-<id>"), the kit's pill look.
//  - O-count: +1 on a click. The number goes up at once, is set to the server's answer, and goes back to what it was when the write
//    fails (the kit's toast shows the app's words). A second click is ignored while one write is out.
//  - Details: DL-18: not drawn where the description box is on the page (two columns from 1024 px of page area, theater: Description.tsx);
//    under it (W5) the pill opens the Details panel (DetailsPanel.tsx; the app's showPlayerPanel). More: a pill like its neighbours (the app's
//    pill row): opens the scene menu (SceneMore.tsx); disabled only where the page has no scene editor.
//  - NOT built (not ruled in yet; where each sits is in SEAMS.md): Save, Chapters (only with markers), share, download, add tag,
//    add marker, set cover.
import * as React from "react";
import type { GqlClient, SharedLikes } from "../core/api";
import type { SceneCardFields } from "../core/contract";
import { OCount } from "./OCount";
import { feedPostOfScene } from "../foryou/pool";
import { WatchDescriptionContext } from "./Description";
import { ScenePageLink } from "./scenePageLink";
import { Chip } from "../ui/Chip";
import { SceneMoreButton } from "./SceneMore";
import { LikeButton } from "../ui/LikeButton";
import { SaveButton } from "../ui/SaveButton";
import { useSaveSlot } from "../ui/useSaveSlot";
import { text } from "../ui/text";
import type { ToastHost } from "../ui/props";

export interface WatchActionRowProps {
  readonly detail: SceneCardFields;
  /** The shared like store (null: the like pill is not drawn). */
  readonly likes: SharedLikes | null;
  /** The data layer's client, for the O write. */
  readonly gql: GqlClient;
  readonly toasts: ToastHost | null;
  /** W5: opens the Details panel (the pill shows where the description box is not on the page). Absent: the pill is disabled. */
  readonly onDetails?: () => void;
  /** GAP-A: "Open scene page", the last quiet action: a link to Stash's own scene page at the player's position. Absent: not drawn. */
  readonly scenePage?: { readonly getPositionSec: () => number | null; readonly onGo: (routerPath: string) => void };
}

/** The key the like store holds a scene under (Reels' SCENE_KEY_PREFIX + id; the Feed's item key). */
export function watchLikeKeyOf(sceneId: string): string {
  return "scene-" + sceneId;
}

/** The Like pill with its store state (one piece for the action row and the full-screen top bar, P6). Draws nothing without a like store. */
export function WatchLike(props: { readonly detail: SceneCardFields; readonly likes: SharedLikes | null; readonly testId?: string }): React.ReactElement | null {
  const { detail, likes } = props;
  const id = detail.id;
  const [liked, setLiked] = React.useState<boolean>(() => (likes !== null ? likes.isLiked(watchLikeKeyOf(id)) : false));
  React.useEffect(() => {
    if (likes === null) return undefined;
    setLiked(likes.isLiked(watchLikeKeyOf(id)));
    return likes.subscribe((set) => setLiked(set.has(watchLikeKeyOf(id))));
  }, [likes, id]);
  if (likes === null) return null;
  return (
    <span data-testid={props.testId !== undefined ? props.testId : "watch-like"}>
      <LikeButton componentId="C-R22" look="pill" liked={liked}
        onToggle={(v) => {
          setLiked(v);
          likes.setLiked(feedPostOfScene(detail), v, { watchedFraction: null });
          // A store that refused the like does not tell its subscribers (the set did not change): read it back so the pill shows the truth.
          setLiked(likes.isLiked(watchLikeKeyOf(id)));
        }} />
    </span>
  );
}

/** P5a: the Save pill (the app's second pill: like, save, oCount): "Save" / "Saved" with playlist_add / playlist_add_check. A click saves to the last list used and
 *  shows "Saved to ... Change"; right-click (or Change, or a click on a video that is already in a list) opens the Save to window. */
export function WatchSave(props: { readonly detail: SceneCardFields }): React.ReactElement | null {
  const { detail } = props;
  const groups = React.useMemo(() => (detail as { groups?: ReadonlyArray<{ group: { id: string } }> }).groups?.map((g) => g.group.id) ?? [], [detail]);
  const slot = useSaveSlot(detail.id, groups);
  if (slot === null) return null;
  return (
    <span data-testid="watch-save">
      <SaveButton look="pill" saved={slot.saved} busy={slot.busy} onSave={slot.onSave} onSaveTo={slot.onSaveTo} />
    </span>
  );
}

export function WatchActionRow(props: WatchActionRowProps): React.ReactElement {
  const { detail, likes, gql, toasts } = props;
  const id = detail.id;
  /** DL-18: where the description box is on the page (two columns, theater) its content is there, so the "Details" pill is not drawn. */
  const inPage = React.useContext(WatchDescriptionContext);

  return (
    <div className="ts-wa" data-testid="watch-actions">
      <WatchLike detail={detail} likes={likes} />
      <WatchSave detail={detail} />
      <OCount sceneId={id} count={detail.o_counter ?? 0} gql={gql} toasts={toasts} />
      {/* Chapters (only with markers) sits here, between the O-count and Details. Not built. */}
      {inPage ? null : <Chip icon="info" label={text("playerSceneDetails")} onPress={props.onDetails} disabled={props.onDetails === undefined} />}
      {/* L5: More is a pill like its neighbours, icon only (player_action_row.dart PlayerAction.more: _PlayerActionButton, icon more_horiz, no label). */}
      <SceneMoreButton />
      {props.scenePage !== undefined ? <ScenePageLink form="chip" sceneId={id} getPositionSec={props.scenePage.getPositionSec} onGo={props.scenePage.onGo} testId="watch-scene-page" /> : null}
    </div>
  );
}
