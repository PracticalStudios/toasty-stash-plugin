// UI-BASE: the icon of props.ts (IconProps). A decorative glyph: a span that draws one mask of icons.css
// (class ts-icon and ts-icon--<name>, styles in src/ui/icons/ui-base.shell.css and ui-base.css). Hidden from speech:
// the label belongs to the button or row that holds the icon.
import * as React from "react";
import type { IconProps } from "./props";

export function Icon(props: IconProps): React.ReactElement {
  const { name, size } = props;
  const cls = ["ts-icon", "ts-icon--" + name, size && size !== "md" ? "ts-icon--" + size : ""].filter((c) => c.length > 0).join(" ");
  return <span className={cls} aria-hidden="true" />;
}
