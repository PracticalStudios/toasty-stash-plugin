// UI-08 (P4b): a one-field name dialog: a title, a text field with a label (at most `maxLength` characters) and Cancel / the confirm button.
// The app's "New playlist" dialog (save_flow.dart _NameDialog): label "Playlist name", 100 characters, Enter submits, an empty name does not.
// The caller owns the closing: `onConfirm` gets the trimmed name; `onCancel` is Cancel, Escape, Back and a click outside.
import * as React from "react";
import type { OverlayHistory } from "../shell/api";
import type { Text } from "./props";
import { Dialog } from "./Dialog";
import { TextField } from "./TextField";

export interface NameDialogProps {
  readonly open: boolean;
  readonly title: Text;
  readonly label: Text;
  readonly confirmText: Text;
  readonly cancelText: Text;
  readonly maxLength?: number;
  readonly busy?: boolean;
  readonly overlays?: OverlayHistory;
  /** The trimmed, non-empty name. */
  readonly onConfirm: (name: string) => void | PromiseLike<unknown>;
  readonly onCancel: () => void;
}

export function NameDialog(props: NameDialogProps): React.ReactElement {
  const { open, title, label, confirmText, cancelText, maxLength = 100, busy = false, overlays, onConfirm, onCancel } = props;
  const [name, setName] = React.useState("");
  // A new opening starts with an empty field.
  React.useEffect(() => { if (open) setName(""); }, [open]);
  const trimmed = name.trim();
  return (
    <Dialog
      open={open}
      title={title}
      body={<TextField label={label} value={name} onChange={setName} maxLength={maxLength} autoFocus={true} />}
      confirm={{ text: confirmText, busy, disabled: trimmed === "", onConfirm: () => onConfirm(trimmed) }}
      cancel={{ text: cancelText, onCancel }}
      overlays={overlays}
      onDismiss={onCancel}
    />
  );
}
