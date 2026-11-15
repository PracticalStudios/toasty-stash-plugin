// UI-01: C-W02 tooltip. Wraps one element (a Pressable or a native button) and adds the bubble inside it, as the
// prototype draws it: the host gets ts-tooltip-host, so :focus-visible (keyboard) and :hover (pointer, never touch) show it.
// Placement: when a bubble is shown, it is shifted (the CSS `translate`, from --ts-tip-dx / --ts-tip-dy) until it lies inside
// the window on every side, so it never widens or lengthens the page (G5); it is not laid out while hidden (display: none).
// One delegated listener pair on the document does it for every host (a Pressable does not pass event props through).
import * as React from "react";
import type { TooltipProps, Text } from "./props";
import { classes } from "./Pressable";
import { resolveText } from "./text";

const EDGE_PX = 8;
const HOST = ".ts-tooltip-host";

function placementClass(placement: TooltipProps["placement"]): string {
  switch (placement) {
    case "above": return "ts-tooltip--above";
    case "end": return "ts-tooltip--end";
    case "start": return "ts-tooltip--start";
    case "belowStart": return "ts-tooltip--below-start";
    case "belowEnd": return "ts-tooltip--below-end";
    default: return "";
  }
}

/** Shifts a shown bubble inside the window (the root element's client box: scrollbars excluded). Never throws. */
export function keepTooltipInside(host: Element | null): void {
  try {
    const bubble = host?.querySelector(":scope > .ts-tooltip") as HTMLElement | null;
    if (!bubble) return;
    bubble.style.removeProperty("--ts-tip-dx");
    bubble.style.removeProperty("--ts-tip-dy");
    const r = bubble.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return; // hidden: not laid out
    const w = document.documentElement.clientWidth || window.innerWidth;
    const h = document.documentElement.clientHeight || window.innerHeight;
    let dx = 0;
    let dy = 0;
    if (r.right > w - EDGE_PX) dx = w - EDGE_PX - r.right;
    if (r.left + dx < EDGE_PX) dx = EDGE_PX - r.left;
    if (r.bottom > h - EDGE_PX) dy = h - EDGE_PX - r.bottom;
    if (r.top + dy < EDGE_PX) dy = EDGE_PX - r.top;
    if (dx) bubble.style.setProperty("--ts-tip-dx", Math.round(dx * 100) / 100 + "px");
    if (dy) bubble.style.setProperty("--ts-tip-dy", Math.round(dy * 100) / 100 + "px");
  } catch {
    /* the bubble stays where the style put it */
  }
}

function onShow(e: Event): void {
  const t = e.target as Element | null;
  const host = t && typeof t.closest === "function" ? t.closest(HOST) : null;
  if (!host) return;
  // The style that shows the bubble (:hover, :focus-visible) is in effect once the event has been handled; look again a frame
  // later too (focus-visible can settle after the focus event).
  keepTooltipInside(host);
  requestAnimationFrame(() => keepTooltipInside(host));
}

function onResize(): void {
  const shown = document.querySelector(`${HOST}:hover, ${HOST}:focus-visible`);
  if (shown) keepTooltipInside(shown);
}

if (typeof document !== "undefined" && !(document as unknown as { __tsTipPlaced?: boolean }).__tsTipPlaced) {
  (document as unknown as { __tsTipPlaced?: boolean }).__tsTipPlaced = true;
  document.addEventListener("mouseover", onShow, true);
  document.addEventListener("focusin", onShow, true);
  window.addEventListener("resize", onResize);
}

export function Tooltip(props: TooltipProps): React.ReactElement {
  const { text, placement, children } = props;
  const child = React.Children.only(children) as React.ReactElement<{ className?: string; children?: React.ReactNode }>;
  const bubble = (
    <span className={classes("ts-tooltip", placementClass(placement))} data-component="C-W02" role="tooltip">
      {resolveText(text as Text)}
    </span>
  );
  const kids = React.Children.toArray(child.props.children);
  return React.cloneElement(child, { className: classes(child.props.className, "ts-tooltip-host") }, ...kids, bubble);
}
