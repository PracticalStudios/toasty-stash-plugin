// UI-01: C-Y45 Stash button (ui kit). Text, tonal, filled and danger variants; optional icon; expand; loading; disabled.
// Markup and classes follow the prototype's kit specimen (prototype/specimens/kit.html, components/buttons.css).
import * as React from "react";
import type { ButtonProps } from "./props";
import { Pressable, classes } from "./Pressable";
import { resolveText } from "./text";

const VARIANT_CLASS: Record<ButtonProps["variant"], string> = {
  filled: "ts-btn--filled",
  tonal: "",
  text: "ts-btn--text",
  outline: "ts-btn--outline",
  danger: "ts-btn--danger",
  dangerFilled: "ts-btn--danger-filled",
};

export function Button(props: ButtonProps): React.ReactElement {
  const { className, componentId, text, variant, size, expand, icon, loading, onPress, onMenu, disabled, href, pin, ariaLabel } = props;
  const sizeClass = size === "sm" ? "ts-btn--sm" : size === "lg" ? "ts-btn--lg" : "";
  return (
    <Pressable
      className={classes("ts-btn", VARIANT_CLASS[variant], sizeClass, expand ? "ts-btn--expand" : "", loading ? "is-loading" : "", className)}
      componentId={componentId}
      // a spoken name that says more than the visible words (PressableProps.ariaLabel); absent: the visible text is the name
      ariaLabel={ariaLabel}
      ariaBusy={loading}
      // a loading button ignores presses (the prototype's is-loading has pointer-events: none)
      onPress={loading ? undefined : onPress}
      onMenu={onMenu}
      disabled={disabled}
      href={href}
      pin={pin}
    >
      {icon ? <span className={`ts-icon ts-icon--${icon} ts-btn__icon`} aria-hidden="true" /> : null}
      <span className="ts-btn__spinner" aria-hidden="true" />
      {resolveText(text)}
    </Pressable>
  );
}
