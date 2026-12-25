/**
 * A playlist card of the Saved page (the app's "Library-shaped" card, saved_screen.dart): a 16:9 cover (the newest video's picture) with two
 * plain plates stacked behind it, the name (title) and the count ("No videos", "1 video", "{n} videos") under it. The card is one real link to
 * the playlist's page; a right-click (or the Menu key) calls `onMenu` (the delete menu, for a playlist that may be deleted). Watch later is the
 * same card, full width (`wide`).
 */
import * as React from "react";
import { Picture } from "../ui/Picture";
import { Pressable } from "../ui/Pressable";
import { resolveText, text } from "../ui/text";

export interface PlaylistCardProps {
  readonly name: string;
  readonly count: number;
  readonly picture: string | null;
  /** The playlist page's address; null = the virtual Watch later (nothing exists on the server yet): the card is not a link. */
  readonly href: string | null;
  readonly onOpen: () => void;
  /** Right-click or the Menu key: the point (null for a key). Absent = the card has no menu. */
  readonly onMenu?: (at: { readonly x: number; readonly y: number } | null) => void;
  /** Watch later: the full-width card. */
  readonly wide?: boolean;
}

export function PlaylistCard(props: PlaylistCardProps): React.ReactElement {
  const count = resolveText(text("playlistVideoCount", { count: props.count }));
  const body = (
    <>
      <span className="ts-plcard__stack" aria-hidden="true">
        <span className="ts-plcard__plate ts-plcard__plate--b" />
        <span className="ts-plcard__plate ts-plcard__plate--a" />
        <span className="ts-plcard__cover"><Picture src={props.picture} alt="" shape="wide" fit="contain" placeholder="still" /></span>
      </span>
      <span className="ts-plcard__text">
        <span className="ts-plcard__name">{props.name}</span>
        <span className="ts-plcard__count">{count}</span>
      </span>
    </>
  );
  const cls = "ts-plcard" + (props.wide ? " ts-plcard--wide" : "");
  if (props.href === null) return <div className={cls + " is-virtual"} role="group" aria-label={props.name + ", " + count}>{body}</div>;
  return (
    <Pressable
      className={cls}
      href={props.href}
      labelText={props.name + ", " + count}
      onPress={props.onOpen}
      onMenu={props.onMenu ? (info) => props.onMenu?.(info.at) : undefined}
    >
      {body}
    </Pressable>
  );
}
