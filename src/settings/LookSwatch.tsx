// A look's tile (SETTINGS-DESKTOP-DESIGN 3.4): a 148 x 92 px radio drawn with the look's real tokens. The preview (data-ts-look="<name>", the color roles are
// scoped to that attribute, src/core/tokens.css) shows the look's wall, one surface bar and one accent dot; the look's name is under it; the chosen tile has an
// accent border and a check mark. The default look (Toasty) has no rule of its own, so its colors are set in st-01.css. No image. Tiles sit in an
// OptionGroup (radiogroup: one tab stop, arrow keys, Home and End move).
import * as React from "react";
import { Pressable, classes } from "../ui/Pressable";

export function LookSwatch(props: { readonly look: string }): React.ReactElement {
  return (
    <span className="ts-st-tile__preview" data-ts-look={props.look} aria-hidden="true">
      <span className="ts-st-tile__bar" />
      <span className="ts-st-tile__dot" />
    </span>
  );
}

export function LookTile(props: { readonly look: string; readonly name: string; readonly on: boolean; readonly onChoose: () => void }): React.ReactElement {
  return (
    <Pressable className={classes("ts-st-tile", props.on ? "is-selected" : "")}
      attrs={{ role: "radio", "aria-checked": props.on ? "true" : "false", tabIndex: props.on ? undefined : "-1" }}
      onPress={props.onChoose}>
      <LookSwatch look={props.look} />
      <span className="ts-st-tile__name">{props.name}</span>
      {props.on ? <span className="ts-icon ts-icon--check ts-icon--sm ts-st-tile__check" aria-hidden="true" /> : null}
    </Pressable>
  );
}
