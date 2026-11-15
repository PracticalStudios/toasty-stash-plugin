/**
 * FD-11c ValueFields.tsx: the value fields of the text, number, duration and date editors (C-F72). App:
 * criterion_editor.dart:408-432 (_field: a TextField with a label and a hint; changing it clears the message and re-checks the
 * value) and :434-496 (the four editors: Value; From and To for a range; hints h:mm:ss and YYYY-MM-DD; numeric keyboard).
 * Drawing: prototype specimens/feed3.html C-F72 (outline fields, hover and focus).
 *
 * Rules:
 *  - Text: one field "Value". Number: "Value", or "From" and "To" for a range; the field takes digits, minus, plus and the
 *    decimal point only: a change with anything else (a paste of other text) leaves the old text. Duration and date: the same
 *    fields with a hint (h:mm:ss, YYYY-MM-DD); they take any text and the editor judges it.
 *  - Controlled: the text comes in, every edit goes out (`onChange(which, text)`); the editor keeps nothing else. The editor
 *    above decides what is valid (build.ts); `invalid` draws the danger outline on every field, and the fields point to the
 *    message (`describedBy`) with aria-invalid.
 *  - Keyboard: Enter leaves the field (the draft is already up); Escape is not taken here, so it reaches the panel, which closes
 *    the card.
 *  - Hidden (not drawn) for null checks: the editor above does not draw this component then.
 */
import * as React from "react";
import { TextField } from "../../../ui/TextField";
import { classes } from "../../../ui/Pressable";
import { text } from "../../../ui/text";
import type { PinnedState } from "../../../ui/props";
import { numberFieldAccepts } from "./build";

export type ValueFieldKind = "text" | "number" | "duration" | "date";

export interface ValueFieldsProps {
  readonly kind: ValueFieldKind;
  /** A range (BETWEEN, NOT_BETWEEN): From and To. */
  readonly two: boolean;
  readonly v1: string;
  readonly v2: string;
  readonly onChange: (which: 1 | 2, value: string) => void;
  /** The editor has a message to show: danger outline, aria-invalid. */
  readonly invalid?: boolean;
  /** The element id of the message (aria-describedby while invalid). */
  readonly describedBy?: string;
  /** Gallery only: forced looks of the first and second field. */
  readonly pins?: { readonly first?: PinnedState; readonly second?: PinnedState };
}

/** C-F72. */
export function ValueFields(props: ValueFieldsProps): React.ReactElement {
  const { kind, two, v1, v2, onChange, invalid, describedBy, pins } = props;
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  // aria-invalid and aria-describedby for the fields: the kit's field draws them only with its own message, and this editor has
  // one message under all the fields (C-F78).
  React.useLayoutEffect(() => {
    const root = rootRef.current;
    if (root === null) return;
    root.querySelectorAll<HTMLInputElement>("input.ts-field__input").forEach((el) => {
      if (invalid === true) {
        el.setAttribute("aria-invalid", "true");
        if (describedBy !== undefined) el.setAttribute("aria-describedby", describedBy);
      } else {
        el.removeAttribute("aria-invalid");
        el.removeAttribute("aria-describedby");
      }
    });
  });
  const hint = kind === "duration" ? text("browseEditorDurationHint") : kind === "date" ? text("browseEditorDateHint") : undefined;
  const edit = (which: 1 | 2) => (v: string): void => {
    if (kind === "number" && !numberFieldAccepts(v)) return;
    onChange(which, v);
  };
  const leave = (): void => {
    const el = document.activeElement;
    if (el instanceof HTMLElement) el.blur();
  };
  const field = (which: 1 | 2): React.ReactElement => (
    <TextField look="outline" label={two ? text(which === 1 ? "browseEditorFrom" : "browseEditorTo") : text("browseEditorValue")}
      placeholder={hint} value={which === 1 ? v1 : v2} inputMode={kind === "number" ? "decimal" : "text"}
      pin={which === 1 ? pins?.first : pins?.second} onChange={edit(which)} onSubmit={leave} />
  );
  return (
    <div ref={rootRef} className={classes("ts-ff-fields", invalid === true && "ts-ff-fields--invalid")} data-component="C-F72">
      {field(1)}
      {two ? field(2) : null}
    </div>
  );
}
