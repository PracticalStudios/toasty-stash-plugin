// UI-04: C-H37, the option row of a sheet's list (icon, label, a check when selected, an optional bookmark mark) and the
// section label above a group of rows. Styles: src/ui/sheet/ui-04.css. The row is the Pressable of UI-01 (a native button;
// press, Enter and Space, the focus ring); `pin` forces a look for the gallery (rule U3).
import * as React from "react";
import type { OptionRowProps, SectionLabelProps, Text } from "./props";
import { Pressable, classes } from "./Pressable";
import { resolveText } from "./text";

export function OptionRow(props: OptionRowProps): React.ReactElement {
  const { componentId, icon, text, selected, bookmark, sub, chevron, onPress, onMenu, disabled, href, ariaLabel, pin } = props;
  const label = typeof text === "string" ? text : resolveText(text);
  // A row with a selected flag is a choice of a single-choice list in a sheet: a radio inside the sheet's radiogroup
  // (OptionGroup below), as the prototype's rows are. Only the selected one is a tab stop; the arrow keys move between them.
  const choice = selected !== undefined;
  return (
    <Pressable
      className={classes("ts-option-row", selected === true && "is-selected")}
      componentId={componentId ?? "C-H37"}
      onPress={onPress}
      onMenu={onMenu}
      disabled={disabled}
      href={href}
      ariaLabel={ariaLabel}
      pin={pin}
      attrs={choice ? { role: "radio", "aria-checked": selected ? "true" : "false", tabIndex: selected ? undefined : "-1" } : undefined}
    >
      {icon ? <span className={"ts-icon ts-icon--" + icon + " ts-option-row__icon"} aria-hidden="true" /> : null}
      <span className="ts-option-row__text">
        {label}
        {sub ? <span className="ts-option-row__sub">{resolveText(sub)}</span> : null}
      </span>
      {choice ? <span className="ts-icon ts-icon--check ts-option-row__check" aria-hidden="true" /> : null}
      {bookmark ? <span className="ts-icon ts-icon--bookmark ts-option-row__end ts-icon--sm" aria-hidden="true" /> : null}
      {chevron ? <span className="ts-icon ts-icon--chevron-right ts-option-row__end" aria-hidden="true" /> : null}
    </Pressable>
  );
}

/** The body of a single-choice list in a sheet (C-F41): `role="radiogroup"` with a spoken name. Its rows are OptionRows
 *  with a `selected` flag (`radio`); the selected one is the group's one tab stop. The arrow keys (and Home and End) move
 *  the focus to the next or previous row, wrapping, as a browser's radio group does; a row is chosen by Enter or Space
 *  (the sheet applies the order and closes, so the arrows do not choose). */
export function OptionGroup(props: { readonly label: Text; readonly children: React.ReactNode }): React.ReactElement {
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    const keys = ["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft", "Home", "End"];
    if (!keys.includes(e.key) || e.altKey || e.ctrlKey || e.metaKey) return;
    const rows = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]:not(:disabled)'));
    const at = rows.indexOf(e.target as HTMLElement);
    if (rows.length === 0 || at < 0) return;
    e.preventDefault();
    const next = e.key === "Home" ? 0 : e.key === "End" ? rows.length - 1
      : (at + (e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : -1) + rows.length) % rows.length;
    rows[next].focus();
  };
  return <div role="radiogroup" aria-label={resolveText(props.label)} onKeyDown={onKeyDown}>{props.children}</div>;
}

/** The section label (an upper-case small heading) above a group of rows. */
export function SectionLabel(props: SectionLabelProps): React.ReactElement {
  return <h3 className="ts-section-label" data-component="C-H37">{resolveText(props.text)}</h3>;
}
