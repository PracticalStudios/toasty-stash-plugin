/**
 * The delete-playlist question (the app's showDeletePlaylistFlow, delete_playlist_flow.dart:72-118): title "Delete playlist '{name}'?", body
 * "The videos stay in your library.", Cancel / Delete. The dialog stays up while the write runs (busy) and the caller announces success only for
 * a server-confirmed delete. Used by the playlist page menu (P7c) and by the Saved page's right-click menu (P6).
 */
import * as React from "react";
import { Dialog } from "../ui/Dialog";
import { shellOverlayHistory } from "../shell/Drawer";
import { resolveText, text, webText } from "../ui/text";

export interface DeleteDialogProps {
  readonly open: boolean;
  /** The playlist's name as shown. */
  readonly name: string;
  /** Runs the delete (resolves when the server answered); the dialog closes itself after. */
  readonly onDelete: () => Promise<unknown>;
  readonly onClose: () => void;
}

export function DeleteDialog(props: DeleteDialogProps): React.ReactElement {
  const [busy, setBusy] = React.useState(false);
  const live = React.useRef(true);
  React.useEffect(() => () => { live.current = false; }, []);
  return (
    <Dialog
      open={props.open}
      title={webText("webPlaylistDeleteTitle", { name: props.name })}
      body={resolveText(webText("webPlaylistDeleteBody"))}
      confirm={{
        text: webText("webPlaylistDeleteConfirm"),
        danger: true,
        busy,
        onConfirm: async () => {
          setBusy(true);
          try { await props.onDelete(); } finally {
            if (live.current) { setBusy(false); props.onClose(); }
          }
        },
      }}
      cancel={{ text: text("commonCancel"), onCancel: props.onClose }}
      overlays={shellOverlayHistory()}
      onDismiss={() => { if (!busy) props.onClose(); }}
    />
  );
}
