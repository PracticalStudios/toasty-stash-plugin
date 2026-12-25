/**
 * One video of a playlist (the app's _PlaylistRow, playlist_screen.dart:676-800): a YouTube-style row, a 16:9 picture (210 px wide here; the
 * desktop has the app's medium window width) with the title (2 lines), the studio or date, and "resolution . duration". The picture and the
 * text are ONE real link to the watch page with the playlist address (so Ctrl-click opens a new tab and the playlist rides along). The drag
 * handle and the "..." menu are separate controls beside the link, handed in as `handle` and `menu` (P7b).
 */
import * as React from "react";
import type { SceneCardFields } from "../core/contract";
import { Picture } from "../ui/Picture";
import { Pressable } from "../ui/Pressable";
import { IconButton } from "../ui/IconButton";
import { Icon } from "../ui/Icon";
import { text } from "../ui/text";
import { rowMetaOf } from "./rowMeta";

export interface PlaylistRowProps {
  readonly card: SceneCardFields;
  /** The watch address of this row (with the playlist, the place and the seed). */
  readonly href: string;
  /** A plain click on the link: go there through the router. */
  readonly onOpen: () => void;
  /** The drag handle (P7b); null while the order cannot be changed. */
  readonly handle?: React.ReactNode;
  /** The "..." button (P7b). */
  readonly menu?: React.ReactNode;
  /** Set by the list while this row is being dragged or has just moved. */
  readonly className?: string;
  /** Extra attributes of the row element (data-*, the drag events of P7b). */
  readonly attrs?: Readonly<Record<string, string | undefined>>;
  readonly rowRef?: React.Ref<HTMLDivElement>;
  /** Keys pressed inside the row (Alt+Arrow moves it, P7b). */
  readonly onKeyDown?: React.KeyboardEventHandler<HTMLDivElement>;
  /** A row that is closing after a remove (TRANSITIONS.md L1): drawn exactly as the row was (the same picture from the cache, the menu button and the handle) but inert: nothing to focus or press, not a row of the list. */
  readonly ghost?: boolean;
  /** For a ghost: the height (px) the row had, so the slot starts from it whatever the text does. */
  readonly ghostHeight?: number;
}

/** The ghost of a removed row takes no focus and no press while it closes. */
function inertOn(el: HTMLDivElement | null): void { if (el !== null) el.setAttribute("inert", ""); }

export function PlaylistRow(props: PlaylistRowProps): React.ReactElement {
  const { card, href, onOpen } = props;
  const m = rowMetaOf(card);
  const spoken = [m.title, m.subtitle, m.line].filter((x): x is string => typeof x === "string" && x !== "").join(", ");
  if (props.ghost === true) {
    return (
      <div ref={inertOn} className="ts-plrow ts-plrow--ghost" aria-hidden="true" style={props.ghostHeight !== undefined && props.ghostHeight > 0 ? { height: props.ghostHeight, boxSizing: "border-box" } : undefined}>
        <div className="ts-plrow__link">
          <span className="ts-plrow__media">
            <Picture src={card.paths.screenshot ? card.paths.screenshot : null} alt="" shape="wide" eager />
          </span>
          <span className="ts-plrow__text">
            <span className="ts-plrow__title">{m.title}</span>
            {m.subtitle !== null ? <span className="ts-plrow__sub">{m.subtitle}</span> : null}
            {m.line !== null ? <span className="ts-plrow__meta">{m.line}</span> : null}
          </span>
        </div>
        <span className="ts-plrow__menu"><IconButton icon="more-vert" label={text("playlistRowMenu")} variant="muted" size="sm" onPress={() => undefined} /></span>
        <span className="ts-plrow__handle"><Icon name="drag-handle" /></span>
      </div>
    );
  }
  return (
    <div ref={props.rowRef} className={"ts-plrow" + (props.className ? " " + props.className : "")} data-scene-id={card.id} onKeyDown={props.onKeyDown} {...props.attrs}>
      <Pressable className="ts-plrow__link" href={href} labelText={spoken} onPress={onOpen}>
        <span className="ts-plrow__media" aria-hidden="true">
          <Picture src={card.paths.screenshot ? card.paths.screenshot : null} alt="" shape="wide" />
        </span>
        <span className="ts-plrow__text" aria-hidden="true">
          <span className="ts-plrow__title">{m.title}</span>
          {m.subtitle !== null ? <span className="ts-plrow__sub">{m.subtitle}</span> : null}
          {m.line !== null ? <span className="ts-plrow__meta">{m.line}</span> : null}
        </span>
      </Pressable>
      {props.menu ?? null}
      {props.handle ?? null}
    </div>
  );
}
