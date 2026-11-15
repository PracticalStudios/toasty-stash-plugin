// UI-13: C-Switch (the 44 x 26 switch of the prototype's forms.css). A native button with role="switch": Space and Enter
// turn it (the browser's own button handling), the focus ring is the plugin's (`.ts-root :focus-visible`), a disabled switch is
// a disabled button (no focus, no change). `inert` draws the switch inside a row that is itself the control: a span, hidden
// from speech, never focusable. The label is the caller's text (a Text); there is no text typed here.
import * as React from "react";
import type { SwitchProps } from "./props";
import { classes } from "./Pressable";
import { resolveText } from "./text";

export function Switch(props: SwitchProps): React.ReactElement {
  const { on, disabled, inert, label, onChange, pin, locked } = props;
  const cls = classes("ts-switch", inert ? "ts-switch--inert" : "", disabled ? "is-disabled" : "", pin ? "is-" + pin : "");
  const thumb = <span className="ts-switch__thumb">{locked ? <span className="ts-icon ts-icon--lock" aria-hidden="true" /> : null}</span>;
  if (inert) return <span className={cls} aria-checked={on} aria-hidden="true">{thumb}</span>;
  return (
    <button
      type="button"
      role="switch"
      className={cls}
      aria-checked={on}
      aria-label={label ? resolveText(label) : undefined}
      disabled={disabled}
      aria-disabled={locked && on ? true : undefined}
      onClick={() => { if (!disabled && !(locked && on) && onChange) onChange(!on); }}
    >{thumb}</button>
  );
}
