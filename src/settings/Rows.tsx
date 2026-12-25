// The rows of a group (kit controls inside), one grammar for every section (SETTINGS-DESKTOP-DESIGN 3.2): the label and, under it, the help line
// (`sub`) at the start; the control at the end; 48 px for one line, 64 px with a help line. Row kinds (all texts arrive as plain strings):
//   SwitchLine   a switch; the whole row is the switch                  { label, sub?, on, disabled?, onChange }
//   ChoiceLine   2 to 6 short options as a hug-width Segmented at the end (wraps under the label in a narrow detail column)
//                                                                       { label, sub?, value, options, disabled?, onChange }
//   BlockRow     a label and help line with `children` (a tile grid, any wide control) under them at full width   { label, sub?, children }
//   NavLine      a link row: chevron at the end, a real link when `href` is given (another page of ours, or Stash's own page)  { label, sub?, href?, onPress }
//                With `external` (a page outside Stash) it opens in a new tab and ends with the open-outside arrow  { label, sub?, href, external }
//   ActionLine   does one thing when pressed, label in the link color   { label, sub?, disabled?, onPress }
//   StatusLine   text only, announced when it changes (aria-live)       { label, sub?, alert? }
// Help text is always the `sub` line: never a tooltip, never a key hint. A group heading and its optional one-line note are `Group` (Group.tsx).
import * as React from "react";
import { Pressable, classes } from "../ui/Pressable";
import { Switch } from "../ui/Switch";
import { Segmented } from "../ui/Segmented";
import type { PressInfo } from "../ui/props";

/** A row that is one switch: label, optional sub-line, the switch at the end. The whole row is the control (role="switch"). */
export function SwitchLine(props: { readonly label: string; readonly sub?: string; readonly on: boolean; readonly disabled?: boolean; readonly onChange: (on: boolean) => void }): React.ReactElement {
  return (
    <Pressable className={classes("ts-st-row", "ts-st-row--switch", props.sub ? "ts-st-row--sub" : "", props.disabled ? "is-disabled" : "")}
      disabled={props.disabled} attrs={{ role: "switch", "aria-checked": props.on ? "true" : "false" }}
      onPress={() => { if (!props.disabled) props.onChange(!props.on); }}>
      <span className="ts-st-row__text">
        <span className="ts-st-row__label">{props.label}</span>
        {props.sub ? <span className="ts-st-row__sub">{props.sub}</span> : null}
      </span>
      <Switch on={props.on} inert disabled={props.disabled} />
    </Pressable>
  );
}

let ids = 0;
/** A row with a choice: the label and help line at the start, a hug-width Segmented control of 2 to 6 short choices at the end (under the label in a narrow column). */
export function ChoiceLine<V extends string | number>(props: {
  readonly label: string; readonly sub?: string; readonly value: V; readonly disabled?: boolean;
  readonly options: ReadonlyArray<{ readonly value: V; readonly text: string }>; readonly onChange: (v: V) => void;
}): React.ReactElement {
  const id = React.useMemo(() => "ts-st-c" + ++ids, []);
  return (
    <div className={classes("ts-st-row", "ts-st-row--choice", props.sub ? "ts-st-row--sub" : "")} role="group" aria-labelledby={id}>
      <span className="ts-st-row__text">
        <span id={id} className="ts-st-row__label">{props.label}</span>
        {props.sub ? <span className="ts-st-row__sub">{props.sub}</span> : null}
      </span>
      <Segmented hug value={props.value} options={props.options} disabled={props.disabled} onChange={props.onChange} />
    </div>
  );
}

/** A row that opens another page: label, optional sub-line, a chevron at the end (the For you page's NavRow look). `external`: a plain link to
 *  another site, left to the browser (no onPress), in a new tab, with the open-outside arrow at the end. */
export function NavLine(props: { readonly label: string; readonly sub?: string; readonly href?: string; readonly external?: boolean; readonly onPress?: (i: PressInfo) => void }): React.ReactElement {
  return (
    <Pressable className={classes("ts-st-row", "ts-st-row--nav", props.sub ? "ts-st-row--sub" : "")} href={props.href} onPress={props.onPress}
      attrs={props.external ? { target: "_blank", rel: "noopener noreferrer" } : undefined}>
      <span className="ts-st-row__text">
        <span className="ts-st-row__label">{props.label}</span>
        {props.sub ? <span className="ts-st-row__sub">{props.sub}</span> : null}
      </span>
      <span className="ts-st-row__end"><span className={"ts-icon ts-icon--" + (props.external ? "open-in-new" : "chevron-right")} aria-hidden="true" /></span>
    </Pressable>
  );
}

/** A row that does one thing when pressed (no chevron, the label in the link color), like the app's New theme row. */
export function ActionLine(props: { readonly label: string; readonly sub?: string; readonly disabled?: boolean; readonly onPress: () => void }): React.ReactElement {
  return (
    <Pressable className={classes("ts-st-row", "ts-st-row--action", props.sub ? "ts-st-row--sub" : "", props.disabled ? "is-disabled" : "")} disabled={props.disabled} onPress={() => { if (!props.disabled) props.onPress(); }}>
      <span className="ts-st-row__text">
        <span className="ts-st-row__label">{props.label}</span>
        {props.sub ? <span className="ts-st-row__sub">{props.sub}</span> : null}
      </span>
    </Pressable>
  );
}

/** A row that is a label and help line with a wide control under them at full width (the look tiles): `children` is the control; it brings its own role and keys. */
export function BlockRow(props: { readonly label: string; readonly sub?: string; readonly children?: React.ReactNode }): React.ReactElement {
  const id = React.useMemo(() => "ts-st-b" + ++ids, []);
  return (
    <div className="ts-st-row ts-st-row--block" role="group" aria-labelledby={id}>
      <span className="ts-st-row__text">
        <span id={id} className="ts-st-row__label">{props.label}</span>
        {props.sub ? <span className="ts-st-row__sub">{props.sub}</span> : null}
      </span>
      <div className="ts-st-row__body">{props.children}</div>
    </div>
  );
}

/** A text-only row (Library copy's status, a failure line): not pressable, announced politely when it changes (`alert` for a failure). */
export function StatusLine(props: { readonly label: string; readonly sub?: string; readonly alert?: boolean }): React.ReactElement {
  return (
    <div className={classes("ts-st-row", "ts-st-row--static", props.sub ? "ts-st-row--sub" : "")} aria-live={props.alert ? undefined : "polite"} role={props.alert ? "alert" : undefined}>
      <span className="ts-st-row__text">
        <span className="ts-st-row__label">{props.label}</span>
        {props.sub ? <span className="ts-st-row__sub">{props.sub}</span> : null}
      </span>
    </div>
  );
}
