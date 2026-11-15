/**
 * FD-11e NameDialog.tsx: the three questions of the Feed's saved filters, each a dialog of the kit (Dialog.tsx):
 *   C-F113 the name dialog for Save and for Rename (title, the line "Saves for {kind}." on Save, the Name field with the
 *          error line under it, Cancel and Save / Rename),
 *   C-F114 the replace question ("Replace saved filter?", the name, Cancel and Replace, danger),
 *   C-F115 the delete question ("Delete saved filter?", the name, Cancel and Delete, danger).
 * App: features/browse/ui/browse_sheets.dart (_SaveNameDialog :432-628; the replace question inline in promptSaveCurrent
 * :330-353; the delete question inline in confirmDeleteSaved :629-669).
 *
 * Behavior this file owns (the kit's Dialog does the rest: one confirm per opening, Escape and Back close through the
 * page's OverlayHistory, Tab stays inside, focus goes to the field (text selected) / to Cancel when the confirm is
 * destructive, and returns to the opener):
 *  - Enter in the field confirms (Dialog's rule); the name field has NO length limit (the app sets none); a blank name shows
 *    "Enter a name." under the field and the dialog stays open and usable (a refused confirm returns at once).
 *  - Both buttons wait while a write runs (`busy`: the confirm shows its spinner and takes no second press).
 *  - Compact form (BS-029): under 340 dp times the text scale of window height the dialog sits near the top with a 40 dp inset
 *    (`ts-fsv-dialog--compact`): `useCompactDialog` reads the window and the root text size; the gallery passes `compact`.
 * Texts only from the app's keys.
 */
import * as React from "react";
import type { PinnedState, Text } from "../../ui/props";
import type { OverlayHistory } from "../../shell/api";
import { Dialog } from "../../ui/Dialog";
import { TextField } from "../../ui/TextField";
import { resolveText, text } from "../../ui/text";
import type { PanelKind } from "../../filters/ui/panelState";
import { savedDialogCompact, savedKindText } from "./savedHost";

/** The window's room and the root text scale as the app reads them (MediaQuery size minus keyboard; textScaler clamped 1..2).
 *  The root text size is 14 px at 100 %; the gallery's 200 % is a 28 px root. Recomputed on resize. */
export function useCompactDialog(force?: boolean): boolean {
  const read = (): boolean => {
    if (force !== undefined) return force;
    try {
      const px = parseFloat(getComputedStyle(document.documentElement).fontSize);
      return savedDialogCompact(window.innerHeight, isFinite(px) && px > 0 ? px / 14 : 1);
    } catch { return false; }
  };
  const [compact, setCompact] = React.useState(read);
  React.useEffect(() => {
    if (force !== undefined) { setCompact(force); return undefined; }
    const on = (): void => setCompact(read());
    window.addEventListener("resize", on);
    on();
    return () => window.removeEventListener("resize", on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [force]);
  return compact;
}

/** Gallery-only inputs of every dialog here. */
export interface FeedSavedDialogExtras {
  readonly staticView?: boolean;
  readonly cancelPin?: PinnedState;
  readonly confirmPin?: PinnedState;
  readonly fieldPin?: PinnedState;
  /** Gallery only: forces the compact form on or off. */
  readonly compact?: boolean;
}

export interface FeedSavedNameDialogProps extends FeedSavedDialogExtras {
  readonly open: boolean;
  /** "save": title "Save filter" and the line "Saves for {kind}."; "rename": title "Rename saved filter", no line. */
  readonly mode: "save" | "rename";
  readonly kind: PanelKind;
  readonly name: string;
  readonly onName: (v: string) => void;
  /** "Enter a name." or "Name already used" under the field. */
  readonly error: Text | null;
  readonly busy: boolean;
  /** The confirm (Enter in the field or the button). May return a promise (a write): the dialog takes no second confirm
   *  meanwhile. */
  readonly onConfirm: () => void | PromiseLike<unknown>;
  readonly onCancel: () => void;
  readonly onDismiss: () => void;
  readonly overlays?: OverlayHistory;
}

/** C-F113. */
export function FeedSavedNameDialog(props: FeedSavedNameDialogProps): React.ReactElement | null {
  const { open, mode, kind, name, onName, error, busy, onConfirm, onCancel, onDismiss, overlays, staticView, cancelPin, confirmPin, fieldPin } = props;
  const compact = useCompactDialog(props.compact);
  const rename = mode === "rename";
  return (
    <Dialog
      componentId="C-F113"
      open={open}
      staticView={staticView}
      compact={compact}
      title={rename ? text("browseSavedRenameTitle") : text("browseSavedSaveTitle")}
      body={
        <>
          {rename ? null : <p className="ts-dialog__body ts-fsv-for">{resolveText(text("browseSavedFor", { kind: resolveText(savedKindText(kind)) }))}</p>}
          <TextField label={text("browseSavedNameLabel")} value={name} onChange={onName} error={error} pin={fieldPin} />
        </>
      }
      confirm={{ text: rename ? text("browseSavedRenameAction") : text("browseSavedSaveAction"), busy, onConfirm }}
      cancel={{ text: text("browseCancel"), onCancel }}
      onDismiss={onDismiss}
      overlays={overlays}
      cancelPin={cancelPin}
      confirmPin={confirmPin}
    />
  );
}

export interface FeedSavedAskProps extends FeedSavedDialogExtras {
  readonly open: boolean;
  /** The name of the filter asked about. */
  readonly name: string;
  readonly busy: boolean;
  readonly onConfirm: () => void | PromiseLike<unknown>;
  readonly onCancel: () => void;
  readonly onDismiss: () => void;
  readonly overlays?: OverlayHistory;
}

/** C-F114: "Replace saved filter?" with its line; the body is a plain text, so the dialog is an alertdialog. */
export function FeedSavedReplaceDialog(props: FeedSavedAskProps): React.ReactElement | null {
  const { open, name, busy, onConfirm, onCancel, onDismiss, overlays, staticView, cancelPin, confirmPin } = props;
  return (
    <Dialog
      componentId="C-F114"
      open={open}
      staticView={staticView}
      title={text("browseSavedReplaceTitle")}
      body={resolveText(text("browseSavedReplaceBody", { name }))}
      confirm={{ text: text("browseSavedReplace"), danger: true, busy, onConfirm }}
      cancel={{ text: text("browseCancel"), onCancel }}
      onDismiss={onDismiss}
      overlays={overlays}
      cancelPin={cancelPin}
      confirmPin={confirmPin}
    />
  );
}

/** C-F115: "Delete saved filter?" with its line. */
export function FeedSavedDeleteDialog(props: FeedSavedAskProps): React.ReactElement | null {
  const { open, name, busy, onConfirm, onCancel, onDismiss, overlays, staticView, cancelPin, confirmPin } = props;
  return (
    <Dialog
      componentId="C-F115"
      open={open}
      staticView={staticView}
      title={text("browseSavedDeleteTitle")}
      body={resolveText(text("browseSavedDeleteBody", { name }))}
      confirm={{ text: text("browseSavedDeleteConfirm"), danger: true, busy, onConfirm }}
      cancel={{ text: text("browseCancel"), onCancel }}
      onDismiss={onDismiss}
      overlays={overlays}
      cancelPin={cancelPin}
      confirmPin={confirmPin}
    />
  );
}
