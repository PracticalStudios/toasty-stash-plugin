// A studio name drawn over a picture or a video, as a real link to Stash's own studio page (owner 2026-11-16).
// The name sits in a slot that keeps the place and look of the text it replaces (`className`: the surface's own rule, no box);
// the link inside is the kit's Pressable with `href`: middle click, Ctrl click and "copy link" work; a plain click goes
// through the router (no page reload). The slot is a SIBLING of the frame's own link or button (never inside it): its own
// click and right-click stop here, so they never reach the card's menu or a frame handler above. No id known: plain text.
import * as React from "react";
import { useHistory } from "react-router-dom";
import { Pressable, classes } from "../ui/Pressable";
import { routerPathOf } from "../watch/address";
import { stashHref } from "./itemOpen";

export interface StudioLinkProps {
  readonly id: string | null | undefined;
  readonly name: string;
  /** The surface's class: the place, size, weight, colour and shadow of the name (it is put on the slot). */
  readonly className: string;
  readonly tag?: "span" | "p";
  readonly component?: string;
  /** Part of one line of text (the name keeps its place in the run, no block of its own). */
  readonly inline?: boolean;
}

const stop = (e: React.SyntheticEvent): void => { e.stopPropagation(); };

export function StudioLink(props: StudioLinkProps): React.ReactElement {
  const { id, name, className, tag = "span", component, inline = false } = props;
  const router = useHistory() as ReturnType<typeof useHistory> | undefined;
  const Tag = tag;
  if (id === null || id === undefined || id === "") return <Tag className={className} data-component={component}>{name}</Tag>;
  const href = stashHref("studio", id);
  return (
    <Tag className={classes(className, "ts-studio-slot", inline && "ts-studio-slot--inline")} data-component={component} onClick={stop} onContextMenu={stop}>
      <Pressable className="ts-studio-link" href={href} labelText={name} onPress={router ? () => router.push(routerPathOf(href)) : undefined}
        attrs={{ "data-ts-thumb-link": "" }}>{name}</Pressable>
    </Tag>
  );
}

/** A line of text that starts with the studio's name ("Studio · Performer A, Performer B"): only the name is the link, the rest is the same text. */
export function StudioSubLine(props: { readonly sub: string; readonly studio: { readonly id: string; readonly name: string } | null | undefined }): React.ReactElement {
  const { sub, studio } = props;
  if (!studio || studio.name === "" || !sub.startsWith(studio.name)) return <React.Fragment>{sub}</React.Fragment>;
  return <React.Fragment><StudioLink inline id={studio.id} name={studio.name} className="" />{sub.slice(studio.name.length)}</React.Fragment>;
}
