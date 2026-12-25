/**
 * The "..." of a playlist page, on the cover. Watch later: one row, "Remove watched videos" (asks first, then Undo). Another playlist that
 * carries the app's tag: "Delete playlist" (guarded delete). Any other playlist (no tag): no menu at all (the app offers nothing then).
 */
import * as React from "react";
import { useHistory } from "react-router-dom";
import type { GqlClient } from "../core/api";
import type { PlaylistActions } from "../playlists/actions";
import type { PlaylistInfo } from "../playlists/types";
import { Dialog } from "../ui/Dialog";
import { IconButton } from "../ui/IconButton";
import { Menu } from "../ui/Menu";
import type { MenuItemSpec, ToastHost } from "../ui/props";
import { resolveText, text, webText } from "../ui/text";
import { shellOverlayHistory } from "../shell/Drawer";
import { DeleteDialog } from "./DeleteDialog";
import { removeMany, restoreMany, watchedToRemove } from "./removeWatched";
import type { KeptRow } from "./removeWatched";
import type { PlaylistRows } from "./usePlaylistRows";
import type { WatchedScene } from "../playlists/types";

export interface PageMenuProps {
  readonly list: PlaylistInfo;
  /** The name as shown (Watch later is localized). */
  readonly name: string;
  readonly rows: PlaylistRows;
  readonly actions: PlaylistActions;
  readonly gql: GqlClient;
  readonly toasts: ToastHost;
  /** Where the Saved screen lives (after a delete the page goes there). */
  readonly savedPath: string;
}

export function PageMenu(props: PageMenuProps): React.ReactElement | null {
  const { list, name, rows, actions, gql, toasts } = props;
  const history = useHistory();
  const [open, setOpen] = React.useState(false);
  const [asking, setAsking] = React.useState<ReadonlyArray<WatchedScene> | null>(null);
  const [deleting, setDeleting] = React.useState(false);
  const [busyWatched, setBusyWatched] = React.useState(false);
  const anchor = React.useRef<HTMLSpanElement | null>(null);
  const failed = (): void => toasts.show({ text: text("playlistChangeFailed") });

  if (!list.isWatchLater && !list.hasTag) return null;

  const startRemoveWatched = async (): Promise<void> => {
    const w = await watchedToRemove(gql, list.id);
    if (!w.ok) { failed(); return; }
    if (w.value.length === 0) { toasts.show({ text: text("playlistRemoveWatchedNone") }); return; }
    setAsking(w.value);
  };
  const confirmRemoveWatched = async (): Promise<void> => {
    const scenes = asking;
    if (scenes === null) return;
    setBusyWatched(true);
    const r = await removeMany(rows, actions, list.id, scenes);
    setBusyWatched(false);
    setAsking(null);
    if (!r.ok) { failed(); return; }
    const kept: ReadonlyArray<KeptRow> = r.value;
    toasts.show({
      text: text("playlistRemoveWatchedDone", { count: scenes.length }),
      action: {
        label: text("sceneUndo"),
        onAction: () => {
          void restoreMany(rows, actions, gql, list.id, scenes, kept).then((u) => {
            if (!u.ok) failed(); else toasts.show({ text: text("playlistPutBack") });
          });
        },
      },
    });
  };
  const confirmDelete = async (): Promise<void> => {
    const r = await actions.deletePlaylist(list);
    if (!r.ok) { toasts.show({ text: webText("webPlaylistDeleteFailed") }); return; }
    toasts.show({ text: webText("webPlaylistDeleted", { name }) });
    history.replace(props.savedPath);
  };

  const items: MenuItemSpec[] = list.isWatchLater
    ? [{ id: "removeWatched", text: text("playlistRemoveWatched"), icon: "done-all", onSelect: () => { void startRemoveWatched(); } }]
    : [{ id: "delete", text: webText("webPlaylistDeleteAction"), icon: "delete", danger: true, onSelect: () => setDeleting(true) }];

  return (
    <span ref={anchor} className="ts-pl__menu">
      <IconButton icon="more-vert" label={text("playlistMenu")} variant="onMedia" onPress={() => setOpen(true)} />
      <Menu open={open} anchor={anchor.current} items={items} onDismiss={() => setOpen(false)} />
      <Dialog
        open={asking !== null}
        title={text("playlistRemoveWatchedTitle")}
        body={asking === null ? undefined : resolveText(text("playlistRemoveWatchedBody", { count: asking.length }))}
        confirm={{ text: text("playlistRemoveWatchedConfirm"), busy: busyWatched, onConfirm: confirmRemoveWatched }}
        cancel={{ text: text("commonCancel"), onCancel: () => setAsking(null) }}
        overlays={shellOverlayHistory()}
        onDismiss={() => setAsking(null)}
      />
      <DeleteDialog open={deleting} name={name} onDelete={confirmDelete} onClose={() => setDeleting(false)} />
    </span>
  );
}
