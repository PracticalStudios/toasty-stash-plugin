// FD-04 scene card (C-F12): the card stack of a Feed scene post. Order: header row (C-F13, title on top, D36.4), the media
// frame (`media`: FD-05's slot, a React node the caller draws; the caller puts the frame's container ref on it), then the
// footer row (C-F24). The card only draws and calls back: no reads, no saving, no outer margin and no max-width (the
// Feed frame owns the width: FOR-LATER-PIECES, FD-03). A right-click, or the keyboard's menu key, on the card calls onMenu.
import * as React from "react";
import { CardHeaderRow, CardFooter } from "./CardParts";
import type { CardPins, SceneHeaderProps } from "./CardParts";
import type { PressInfo, SaveSlot } from "../ui/props";

export interface SceneCardProps {
  /** Title, link address, performers, studio, avatar and the callbacks of the header row (kind is always a scene here). */
  readonly header: SceneHeaderProps;
  /** The media frame (FD-05). Put the frame's container ref on the node the caller passes. */
  readonly media: React.ReactNode;
  readonly liked: boolean;
  readonly meh: boolean;
  readonly onLike: (liked: boolean) => void;
  readonly onMeh: (on: boolean) => void;
  /** The Save button (P5b): absent = not drawn. */
  readonly save?: SaveSlot | null;
  /** Forced looks for the component gallery only; the live card leaves it out. */
  readonly pins?: CardPins;
}

export function SceneCard(props: SceneCardProps): React.ReactElement {
  const { header, media, liked, meh, onLike, onMeh, pins, save } = props;
  const onContextMenu = (e: React.MouseEvent<HTMLElement>): void => {
    // The Save button answers its own right-click (the Save to window): the card's menu does not open with it.
    if (e.target instanceof Element && e.target.closest(".ts-save") !== null) return;
    e.preventDefault();
    // A keyboard menu key (or Shift + F10) gives no pointer position: the menu opens at the card, not at a point.
    const keyboard = e.clientX === 0 && e.clientY === 0;
    const info: PressInfo = keyboard
      ? { at: null, shift: e.shiftKey, source: "keyboard" }
      : { at: { x: e.clientX, y: e.clientY }, shift: e.shiftKey, source: "pointer" };
    header.onMenu(info);
  };
  return (
    <article className="ts-feed-card" data-component="C-F12" onContextMenu={onContextMenu}>
      <CardHeaderRow header={header} pins={pins} />
      {media}
      <CardFooter liked={liked} meh={meh} onLike={onLike} onMeh={onMeh} pins={pins} save={save} />
    </article>
  );
}
