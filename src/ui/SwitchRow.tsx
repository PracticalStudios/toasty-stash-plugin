// UI-05: the switch row of an anchored window (C-R30, C-RF24, C-Y11, C-RF22 switch kind). Drawing: prototype/components/
// window.css (block ts-window-switch). One control: the whole row is a native button with role="switch" (Enter and Space
// turn it, one tap target), holding the label (two lines at most), the sub-text (two lines at most) and the Switch of
// UI-13 drawn inert (no second control inside the first). `locked` draws the lock in the thumb and ignores presses.
import * as React from "react";
import type { SwitchRowProps } from "./props";
import { Pressable, classes } from "./Pressable";
import { Switch } from "./Switch";
import { Icon } from "./Icon";
import { resolveText } from "./text";
import { useCutTitle } from "./cutTitle";

/** `form` "row": draws the row the way the prototype draws the C-Y14 switch row (the
 *  ordinary window row: lead icon, one line label, the switch at the end, 48 px) instead of the C-R30 form (56 px, label and
 *  sub-text of two lines each). */
export function SwitchRow(props: SwitchRowProps): React.ReactElement {
  const { componentId, text, sub, icon, on, disabled, locked, onChange, pin, form } = props;
  const rowForm = form === "row";
  const labelRef = React.useRef<HTMLSpanElement>(null);
  useCutTitle(labelRef, "y", "button");
  const attrs: Record<string, string | undefined> = { role: "switch", "aria-checked": on ? "true" : "false" };
  if (locked) attrs["aria-readonly"] = "true";
  return (
    <Pressable
      className={classes(rowForm ? "ts-window-row" : "ts-window-switch", disabled ? "is-disabled" : "")}
      componentId={componentId}
      disabled={disabled}
      pin={pin}
      attrs={attrs}
      onPress={() => { if (!disabled && !locked) onChange(!on); }}
    >
      {icon ? <span className="ts-window-row__lead"><Icon name={icon} /></span> : null}
      <span className={rowForm ? "ts-window-row__text" : "ts-window-switch__text"}>
        <span ref={labelRef} className={rowForm ? "ts-window-row__label" : "ts-window-switch__label"}>{resolveText(text)}</span>
        {sub ? <span className={rowForm ? "ts-window-row__sub" : "ts-window-switch__sub"}>{resolveText(sub)}</span> : null}
      </span>
      <Switch on={on} inert locked={locked} />
    </Pressable>
  );
}
