/** A playlist row's "..." menu (the app's row menu): Move to top, Move to bottom, Remove from playlist. Opens under the button; also at the pointer on a right-click of the row's link. */
import * as React from "react";
import { IconButton } from "../ui/IconButton";
import { Menu } from "../ui/Menu";
import type { MenuItemSpec } from "../ui/props";
import { text } from "../ui/text";

export interface RowMenuProps {
  readonly index: number;
  /** Rows in the playlist (the bottom row cannot go lower). */
  readonly count: number;
  readonly busy: boolean;
  readonly onTop: () => void;
  readonly onBottom: () => void;
  readonly onRemove: () => void;
}

export function RowMenu(props: RowMenuProps): React.ReactElement {
  const [open, setOpen] = React.useState(false);
  const anchor = React.useRef<HTMLSpanElement | null>(null);
  const items: MenuItemSpec[] = [
    { id: "top", text: text("playlistMoveTop"), icon: "arrow-up", disabled: props.busy || props.index === 0, onSelect: props.onTop },
    { id: "bottom", text: text("playlistMoveBottom"), icon: "expand-more", disabled: props.busy || props.index >= props.count - 1, onSelect: props.onBottom },
    { id: "remove", text: text("playlistRemove"), icon: "playlist-remove", disabled: props.busy, dividerBefore: true, onSelect: props.onRemove },
  ];
  return (
    <span ref={anchor} className="ts-plrow__menu">
      <IconButton icon="more-vert" label={text("playlistRowMenu")} variant="muted" size="sm" onPress={() => setOpen(true)} />
      <Menu open={open} anchor={anchor.current} items={items} onDismiss={() => setOpen(false)} />
    </span>
  );
}
