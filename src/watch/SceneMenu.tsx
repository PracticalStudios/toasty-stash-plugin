// The watch page's More (...) menu (owner picks 2026-11-18, scene-controls-v2 Q2 C and Q4 C): the kit's menu window with four groups.
//   This scene:    Organized (a check row), Add tag..., Add performer..., Change studio..., Add to gallery..., Add to group...
//   This moment:   Add marker at m:ss, Cover from this frame
//   Maintenance:   Rescan, Generate..., Merge...
//   last, apart:   Delete scene... (in the warning color)
// The add rows open the search picker (ScenePicker.tsx) under the same button; Cover and Rescan write through the scene editor; the marker,
// Generate, Merge and Delete windows are built elsewhere and reached through the seam (sceneActionsSeam.ts). Keyboard: the window takes focus on the
// first row; Arrow Up / Down, Home and End move between the rows; Escape closes and focus goes back to the More button.
import * as React from "react";
import { AnchoredWindow } from "../ui/AnchoredWindow";
import { WindowRow } from "../ui/WindowRow";
import { resolveText, text, webText } from "../ui/text";
import type { IconName, Text } from "../ui/props";
import { formatClock } from "./format";
import { useSceneEditorVersion } from "./sceneEditor";
import type { PickKind, SceneEditor } from "./sceneEditor";
import { openDelete, openGenerate, openMarker, openMerge } from "./sceneActionsSeam";
import type { SceneActionCtx } from "./sceneActionsSeam";

export interface SceneMenuProps {
  readonly editor: SceneEditor;
  readonly open: boolean;
  /** The More button's wrapper: the window hangs from it; focus returns to the button inside it. */
  readonly anchor: HTMLElement | null;
  readonly onPick: (kind: PickKind) => void;
  readonly onClose: () => void;
  /** A window of the seam closed with a change (a marker added, the scene merged or deleted): the page reads the scene again. */
  readonly onChanged: () => void;
}

export function SceneMenu(props: SceneMenuProps): React.ReactElement {
  const { editor, open, anchor, onPick, onClose, onChanged } = props;
  useSceneEditorVersion(editor);
  // The marker row names the second the video is at; it follows the video while the menu is open, and the press reads the position again (D9).
  const [, tick] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => {
    if (!open) return undefined;
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [open]);
  const organized = editor.organized();
  const returnTo = anchor !== null ? anchor.querySelector<HTMLElement>("button, a[href]") : null;
  const ctx = (deleting?: boolean): SceneActionCtx => ({ sceneId: editor.sceneId, positionSec: editor.positionSec(), anchorEl: returnTo, onDone: (changed) => { if (!changed) return; if (deleting === true) editor.sceneDeleted(); else onChanged(); } });

  const row = (id: string, label: string, icon: IconName | undefined, run: () => void, extra?: { readonly danger?: boolean; readonly check?: boolean; readonly checked?: boolean }): React.ReactElement => (
    <WindowRow key={id} kind={extra !== undefined && extra.check === true ? "check" : "menu"} text={label} icon={icon} danger={extra?.danger} selected={extra?.checked}
      onPress={() => { onClose(); run(); }} />
  );
  const head = (id: string, label: string): React.ReactElement => <div key={id} className="ts-scene-menu__head" role="presentation">{label}</div>;
  const w = (t: Text): string => resolveText(t);

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    const host = e.currentTarget.closest(".ts-window");
    const rows = Array.from((host !== null ? host : e.currentTarget).querySelectorAll<HTMLElement>("button.ts-window-row:not(:disabled)"));
    if (rows.length === 0) return;
    const at = rows.indexOf(document.activeElement as HTMLElement);
    let next = -1;
    if (e.key === "ArrowDown") next = at < 0 ? 0 : (at + 1) % rows.length;
    else if (e.key === "ArrowUp") next = at < 0 ? rows.length - 1 : (at - 1 + rows.length) % rows.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = rows.length - 1;
    else return;
    e.preventDefault();
    e.stopPropagation();
    rows[next].focus();
  };

  return (
    <AnchoredWindow open={open} anchor={anchor} align="end" variant="menu" ariaLabel={text("playerMore")} focusReturn={returnTo} onDismiss={onClose}
      footer={(
        // Delete stays in view whatever the room (the rows above scroll); set apart, in the warning color.
        <div className="ts-scene-menu__foot" onKeyDown={onKeyDown}>
          {row("delete", w(webText("webSceneMenuDelete")), "delete", () => { openDelete(ctx(true)); }, { danger: true })}
        </div>
      )}>
      <div className="ts-scene-menu" data-testid="scene-menu" onKeyDown={onKeyDown}>
        {head("h-scene", w(webText("webSceneMenuThisScene")))}
        {row("organized", resolveText(text("sceneOrganized")), undefined, () => { void editor.setOrganized(!organized); }, { check: true, checked: organized })}
        {row("add-tag", w(webText("webSceneMenuAddTag")), "tag", () => onPick("tag"))}
        {row("add-performer", w(webText("webSceneMenuAddPerformer")), "person", () => onPick("performer"))}
        {row("change-studio", w(webText("webSceneMenuChangeStudio")), "studio", () => onPick("studio"))}
        {row("add-gallery", w(webText("webSceneMenuAddGallery")), "photo-library", () => onPick("gallery"))}
        {row("add-group", w(webText("webSceneMenuAddGroup")), "movie", () => onPick("group"))}
        <hr className="ts-window__divider" />
        {head("h-moment", w(webText("webSceneMenuThisMoment")))}
        {row("add-marker", w(webText("webSceneMenuAddMarker", { time: formatClock(editor.positionSec()) })), "marker", () => { openMarker(ctx()); })}
        {row("cover", w(webText("webSceneMenuCover")), "image", () => { void editor.coverHere(); })}
        <hr className="ts-window__divider" />
        {head("h-maint", w(webText("webSceneMenuMaintenance")))}
        {row("rescan", w(webText("webSceneMenuRescan")), "refresh", () => { void editor.rescan(); })}
        {row("generate", w(webText("webSceneMenuGenerate")), "tune", () => { openGenerate(ctx()); })}
        {row("merge", w(webText("webSceneMenuMerge")), "swap-vert", () => { openMerge(ctx()); })}
      </div>
    </AnchoredWindow>
  );
}
