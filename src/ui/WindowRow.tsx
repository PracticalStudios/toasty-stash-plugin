// UI-05: the rows of an anchored window (C-Y14, C-R29 rows, C-RF15, C-RF33) and three small layout helpers. Drawing:
// prototype/components/window.css (block ts-window-row), copied to src/ui/window/ui-05.css. Types: src/ui/props.ts
// (WindowRowProps). A row is the Pressable of UI-01 (press, Enter, Space, the focus ring); the five kinds only change what
// is drawn around the text:
//   choice  text, tick at the end when selected (bold label), role="menuitemradio"  (Sort keys, Orientation, Recently added)
//   cell    a centered cell of a grid of cells; `selected` is the active fill (is-active)  (the For you style cells)
//   nav     lead icon, text, chevron at the end  ("All For you settings")
//   menu    lead icon, text; `danger` draws the danger color  (style menu: Edit, Duplicate, Delete)
//   check   a checkbox mark in front, text, `trailing` text (the kind) at the end, role="checkbox"  (Never show picker)
// `disabled` is the Pressable's (greyed, no action). `trailing` is data (the direction text of the Sort window).
import * as React from "react";
import type { WindowRowProps } from "./props";
import { Pressable, classes } from "./Pressable";
import { Icon } from "./Icon";
import { resolveText } from "./text";

const asString = (v: WindowRowProps["text"]): string => (typeof v === "string" ? v : resolveText(v));

export function WindowRow(props: WindowRowProps): React.ReactElement {
  const { componentId, kind, text, sub, icon, selected, trailing, danger, dot, tall, disabled, onPress, onMenu, href, pin } = props;
  const label = asString(text);
  const attrs: Record<string, string | undefined> = {};
  if (kind === "choice") { attrs.role = "menuitemradio"; attrs["aria-checked"] = selected ? "true" : "false"; }
  else if (kind === "check") { attrs.role = "checkbox"; attrs["aria-checked"] = selected ? "true" : "false"; }
  else if (kind === "menu") attrs.role = "menuitem";
  const cls = classes(
    "ts-window-row",
    kind === "cell" ? "ts-window-row--cell" : "",
    tall ? "ts-window-row--tall" : "",
    danger ? "ts-window-row--danger" : "",
    selected && kind !== "check" ? (kind === "cell" ? "is-active" : "is-selected") : "",
    disabled ? "is-disabled" : "",
  );
  const lead = kind === "check"
    ? <span className={classes("ts-check", selected ? "is-checked" : "", "ts-window-row__lead")} aria-hidden="true"><span className="ts-icon ts-icon--check" aria-hidden="true" /></span>
    : icon && kind !== "cell" ? <span className="ts-window-row__lead"><Icon name={icon} /></span> : null;
  return (
    <Pressable className={cls} componentId={componentId} onPress={onPress} onMenu={onMenu} href={href} pin={pin} disabled={disabled} attrs={attrs}>
      {lead}
      <span className="ts-window-row__text">
        <span className="ts-window-row__label">{label}</span>
        {sub !== undefined ? <span className="ts-window-row__sub">{asString(sub)}</span> : null}
      </span>
      {kind === "choice" ? <span className="ts-icon ts-icon--check ts-window-row__tick" aria-hidden="true" /> : null}
      {kind === "nav" ? <span className="ts-icon ts-icon--chevron-right ts-window-row__end" aria-hidden="true" /> : null}
      {trailing !== undefined && trailing !== "" ? <span className="ts-window-row__end">{trailing}</span> : null}
      {dot ? <span className="ts-window-row__dot" aria-hidden="true" /> : null}
    </Pressable>
  );
}

/** A divider line between groups of rows (ts-window__divider). */
export function WindowDivider(): React.ReactElement {
  return <hr className="ts-window__divider" />;
}
/** The grid of four style cells per line (ts-window__cells, the compact quick window). */
export function WindowCells(props: { readonly children: React.ReactNode }): React.ReactElement {
  return <div className="ts-window__cells">{props.children}</div>;
}
/** Two rows side by side (ts-window__pair: Pause and All settings in the compact quick window). */
export function WindowPair(props: { readonly children: React.ReactNode }): React.ReactElement {
  return <div className="ts-window__pair">{props.children}</div>;
}
