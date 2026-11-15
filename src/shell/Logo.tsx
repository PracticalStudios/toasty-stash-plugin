// SH-04 C-N08 / C-N12: the logo lockup and the tab icon. The mark is the approved full-color art (prototype
// assets/logo-mark.svg, 2417 B minified: the original Stash box with golden toast and an inset cardboard toaster lever;
// branding/toaster/), inline as a data address so it needs no served file; the same address is the tab icon (an SVG reads on
// light and dark tab strips). The words "Toasty Stash" are the product name drawn as part of the lockup, not a wording.
import * as React from "react";
import { Pressable, classes } from "../ui/Pressable";
import type { PinnedState, PressInfo } from "../ui/props";

export const TOASTY_BRAND = "Toasty Stash";
const MARK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="48 124 416 334"><title>Toasty Stash</title><desc>The original Stash box with golden toast and an inset cardboard toaster lever.</desc><defs><mask id="lever"><rect width="512" height="512" fill="white"/><path d="M382 332v43" stroke="black" stroke-width="9" stroke-linecap="round"/></mask><clipPath id="toast-top"><path d="M0 0H512V230.625H374.875L256.9375 264.3125 136.5625 229.875H0Z"/></clipPath><clipPath id="box-front"><path d="M0 226.875H136.5625L256.9375 261.3125 374.875 227.625H512V512H0Z"/></clipPath></defs><g mask="url(#lever)"><g fill="#B48455" transform="translate(56 180) scale(2) translate(-180.90625 -335.34375)"><path d="m 281.375,335.34375 -84.3125,24.53125 -16.15625,20.4375 73.375,25.59375 21.28125,-25.8125 5.59375,2.375 5.59375,-2.375 22.15625,26.46875 72.71875,-25.8125 -17,-22.15625 -83.25,-23.25 z m 0,6.6875 58.96875,17.40625 L 281.375,376 l -59.59375,-17.21875 59.59375,-16.75 z m 4.625,51.1875 -0.21875,77.875 78.3125,-32.0625 0.21875,-43.65625 -58.71875,19.34375 -17.21875,-21.5 -2.375,0 z M 274.71875,393.4375 257.5,414.9375 198.78125,395.59375 199,439.25 l 78.3125,32.0625 -0.21875,-77.875 -2.375,0 z"/></g></g><g clip-path="url(#toast-top)"><g transform="translate(242 240) skewY(16.4) scale(1.15 .82)"><path d="M6 60V-84C-2-91-3-104 5-112C14-121 27-121 37-112C49-122 62-121 72-112C81-102 82-89 73-84V60Z" fill="#FFE1A3" stroke="#B48455" stroke-width="12" stroke-linejoin="round"/></g><g transform="translate(182 257) skewY(16.4) scale(1.15 .82)"><path d="M6 60V-84C-2-91-3-104 5-112C14-121 27-121 37-112C49-122 62-121 72-112C81-102 82-89 73-84V60Z" fill="#FFE1A3" stroke="#B48455" stroke-width="12" stroke-linejoin="round"/></g></g><g clip-path="url(#box-front)" mask="url(#lever)"><path fill="#B48455" transform="translate(56 180) scale(2) translate(-180.90625 -335.34375)" d="m 281.375,335.34375 -84.3125,24.53125 -16.15625,20.4375 73.375,25.59375 21.28125,-25.8125 5.59375,2.375 5.59375,-2.375 22.15625,26.46875 72.71875,-25.8125 -17,-22.15625 -83.25,-23.25 z m 0,6.6875 58.96875,17.40625 L 281.375,376 l -59.59375,-17.21875 59.59375,-16.75 z m 4.625,51.1875 -0.21875,77.875 78.3125,-32.0625 0.21875,-43.65625 -58.71875,19.34375 -17.21875,-21.5 -2.375,0 z M 274.71875,393.4375 257.5,414.9375 198.78125,395.59375 199,439.25 l 78.3125,32.0625 -0.21875,-77.875 -2.375,0 z"/></g><path d="m373 351 27-10v13l-27 10Z" fill="#FFE1A3"/></svg>`;
export const LOGO_MARK_URL = "data:image/svg+xml," + encodeURIComponent(MARK_SVG);

export interface LogoProps {
  /** Where a click goes (Home); a real link, so middle click and a new tab work. */
  readonly href: string;
  /** Called on a plain click (the router changes the page; or, already on Home, the list goes to its top). */
  readonly onPress?: (info: PressInfo) => void;
  /** The link's spoken name (default: the product name). */
  readonly label?: string;
  readonly pin?: PinnedState;
}

/** C-N08. The name hides in the strip's narrow form (CSS `.ts-strip.is-narrow .ts-logo__name`). */
export function Logo(props: LogoProps): React.ReactElement {
  return (
    <Pressable className={classes("ts-logo")} componentId="C-N08" href={props.href} onPress={props.onPress} labelText={props.label ?? TOASTY_BRAND} pin={props.pin}>
      <img className="ts-logo__mark" src={LOGO_MARK_URL} alt="" />
      <span className="ts-logo__name">{TOASTY_BRAND}</span>
    </Pressable>
  );
}

const ICON_ID = "toasty-tab-icon";
/** C-N12: sets the tab icon to the mark while our navigation is on; the returned function puts Stash's own icon back. */
export function installTabIcon(doc: Document = document): () => void {
  const prior = Array.from(doc.querySelectorAll<HTMLLinkElement>("link[rel~='icon']"));
  const was = prior.map((l) => l.disabled);
  prior.forEach((l) => {
    l.disabled = true;
  });
  let link = doc.getElementById(ICON_ID) as HTMLLinkElement | null;
  if (!link) {
    link = doc.createElement("link");
    link.id = ICON_ID;
    link.rel = "icon";
    link.type = "image/svg+xml";
    doc.head.appendChild(link);
  }
  link.href = LOGO_MARK_URL;
  return () => {
    link?.remove();
    prior.forEach((l, i) => {
      l.disabled = was[i];
    });
  };
}
