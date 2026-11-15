/**
 * FD-11c Condition.tsx: the condition chooser (C-F71): the full-width field labelled "Condition" that opens a menu of the
 * editor's conditions. App: criterion_editor.dart:355-378 (DropdownButtonFormField, labelText browseEditorModifier, items
 * BrowseStrings.modifier; a pick sets the condition, clears the message and re-checks the value).
 *
 * Rules:
 *  - The field is the kit's select-look TextField (a button: aria-haspopup, aria-expanded). A press opens the menu; the menu is
 *    the kit's AnchoredWindow in its menu form, anchored under the field, with one row per condition (the kit's WindowRow, kind
 *    "choice": the current one bold with a tick, role menuitemradio). A pick closes the menu and calls `onChange` with the
 *    condition (the app calls it for the current one too: it re-checks the value).
 *  - Keyboard: Up / Down / Home / End move between the rows; Enter and Space pick; Escape closes the menu first (AnchoredWindow:
 *    one key, it does not reach the card), Back closes it first too (the window holds its own entry on `overlays`, above the
 *    panel's entry for the card); focus goes back to the field.
 *  - Draws nothing when there is one condition or none (yes / no, flag, orientation have none: BF-052).
 */
import * as React from "react";
import { AnchoredWindow } from "../../../ui/AnchoredWindow";
import { WindowRow } from "../../../ui/WindowRow";
import { TextField } from "../../../ui/TextField";
import { text } from "../../../ui/text";
import type { PinnedState } from "../../../ui/props";
import type { OverlayHistory } from "../../../shell/api";
import type { CriterionModifier } from "../../api";
import { modifierKey, modifierWords } from "../summary";

export interface ConditionFieldProps {
  readonly value: CriterionModifier;
  readonly values: ReadonlyArray<CriterionModifier>;
  readonly onChange: (m: CriterionModifier) => void;
  /** The screen's one OverlayHistory (the panel's): the open menu holds one entry on it. Absent: the shell's. */
  readonly overlays?: OverlayHistory;
  /** Gallery only: forced look of the field. */
  readonly pin?: PinnedState;
}

/** The rows of the condition menu (the kit's rows, arrow keys between them). Used by the field and by the gallery. */
export function ConditionRows(props: {
  readonly value: CriterionModifier;
  readonly values: ReadonlyArray<CriterionModifier>;
  readonly onPick: (m: CriterionModifier) => void;
  readonly pins?: Readonly<Record<number, PinnedState>>;
}): React.ReactElement {
  const { value, values, onPick, pins } = props;
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    const rows = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("button.ts-window-row:not(:disabled)"));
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
    <div className="ts-menu-list ts-ff-condition-rows" onKeyDown={onKeyDown}>
      {values.map((m, i) => (
        <WindowRow key={m} kind="choice" text={text(modifierKey(m) as "browseModEquals")} selected={m === value} pin={pins?.[i]} onPress={() => onPick(m)} />
      ))}
    </div>
  );
}

/** C-F71. */
export function ConditionField(props: ConditionFieldProps): React.ReactElement | null {
  const { value, values, onChange, overlays, pin } = props;
  const [open, setOpen] = React.useState(false);
  const [anchor, setAnchor] = React.useState<HTMLElement | null>(null);
  const rootRef = React.useRef<HTMLDivElement | null>(null);

  if (values.length === 0) return null;
  const toggle = (): void => {
    if (open) { setOpen(false); return; }
    const el = rootRef.current === null ? null : rootRef.current.querySelector<HTMLElement>(".ts-field--select");
    setAnchor(el);
    setOpen(el !== null);
  };
  const pick = (m: CriterionModifier): void => {
    setOpen(false);
    onChange(m);
  };
  return (
    <div ref={rootRef} className="ts-ff-condition" data-component="C-F71">
      <TextField look="select" label={text("browseEditorModifier")} value={value} valueText={modifierWords(value)} open={open} pin={pin} onChange={() => undefined} onOpen={toggle} />
      <AnchoredWindow open={open} anchor={anchor} align="start" variant="menu" overlays={overlays} ariaLabel={text("browseEditorModifier")} onDismiss={() => setOpen(false)}>
        <ConditionRows value={value} values={values} onPick={pick} />
      </AnchoredWindow>
    </div>
  );
}
