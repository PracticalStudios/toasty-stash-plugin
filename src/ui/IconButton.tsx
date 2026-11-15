// UI-01: C-Y46 icon button (round, 48 px target with a 24 px glyph) and the icon-only buttons of the other rows.
// Every icon-only button is named (label) and shows that name as its tooltip (C-W02).
import * as React from "react";
import type { IconButtonProps } from "./props";
import { Pressable, classes } from "./Pressable";
import { Tooltip } from "./Tooltip";

const VARIANT_CLASS: Record<NonNullable<IconButtonProps["variant"]>, string> = {
  plain: "",
  muted: "ts-icon-btn--muted",
  filled: "ts-icon-btn--filled",
  tonal: "ts-icon-btn--tonal",
  float: "ts-icon-btn--float",
  onMedia: "ts-icon-btn--on-media",
  onMediaSoft: "ts-icon-btn--on-media-soft",
  chip: "ts-icon-btn--chip ts-icon-btn--muted",
  danger: "ts-icon-btn--danger",
};

export function IconButton(props: IconButtonProps): React.ReactElement {
  const { className, componentId, icon, label, variant = "plain", size, badge, toggled, refreshing, tooltipPlacement, onPress, onMenu, disabled, href, pin, shown } = props;
  const chip = variant === "chip";
  const badgeNode = typeof badge === "number" && badge > 0 ? <span className="ts-icon-btn__badge">{badge}</span>
    : badge === "dot" ? <span className="ts-icon-btn__dot" aria-hidden="true" /> : null;
  return (
    <Tooltip text={label} placement={tooltipPlacement}>
      <Pressable
        className={classes("ts-icon-btn", VARIANT_CLASS[variant], size === "sm" ? "ts-icon-btn--sm" : "", variant === "float" && shown !== false ? "is-shown" : "", refreshing ? "is-refreshing" : "", className)}
        componentId={componentId}
        ariaLabel={label}
        ariaPressed={toggled}
        ariaBusy={refreshing}
        onPress={onPress}
        onMenu={onMenu}
        disabled={disabled}
        href={href}
        pin={pin}
      >
        <span className={classes("ts-icon", `ts-icon--${icon}`, chip ? "ts-icon--xs" : "")} aria-hidden="true" />
        {badgeNode}
      </Pressable>
    </Tooltip>
  );
}
