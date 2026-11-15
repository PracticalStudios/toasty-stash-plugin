// UI-13: C-Check (the checkbox and the radio of the prototype's forms.css). A real `input` (type checkbox or radio), visually
// hidden, in front of the drawn mark: Space checks it, a radio group (inputs with the same `name`) moves with the arrow keys,
// a disabled one cannot be focused or changed. The focus ring is drawn round the mark. `decorative` draws only the mark, for a
// row or card that is itself the control (the style radio card C-Y04, the saved-filter row C-RF28, the never-show rows C-Y39): then the row carries the
// role and the state, and the mark is hidden from speech. Texts: the label is the caller's Text.
import * as React from "react";
import type { CheckProps } from "./props";
import { classes } from "./Pressable";
import { resolveText } from "./text";

export function Check(props: CheckProps): React.ReactElement {
  const { checked, kind, disabled, label, onChange, pin, decorative, name, value } = props;
  // a pinned focus is drawn on the mark (the plugin's focus ring is an outline on `.is-focus`), hover and pressed on the wrapper
  const markFocus = pin === "focus" ? "is-focus" : "";
  const wrapPin = pin && pin !== "focus" ? "is-" + pin : "";
  const mark = kind === "radio"
    ? <span className={classes("ts-radio", checked ? "is-checked" : "", markFocus)} aria-hidden="true" />
    : <span className={classes("ts-check", checked ? "is-checked" : "", markFocus)} aria-hidden="true"><span className="ts-icon ts-icon--check" aria-hidden="true" /></span>;
  if (decorative) {
    return <span className={classes("ts-check-wrap", disabled ? "is-disabled" : "", wrapPin)} aria-hidden="true">{mark}</span>;
  }
  return (
    <label className={classes("ts-check-wrap", disabled ? "is-disabled" : "", wrapPin)}>
      <input
        className="ts-check-wrap__input"
        type={kind}
        name={name}
        value={value}
        checked={checked}
        disabled={disabled}
        aria-label={label ? resolveText(label) : undefined}
        onChange={(e) => { if (!disabled) onChange(e.currentTarget.checked); }}
      />
      {mark}
      {label ? <span className="ts-check-wrap__label">{resolveText(label)}</span> : null}
    </label>
  );
}

/** The checkbox form of C-Check (C-Y39). `kind` is fixed. */
export function Checkbox(props: Omit<CheckProps, "kind">): React.ReactElement {
  return <Check {...props} kind="checkbox" />;
}
