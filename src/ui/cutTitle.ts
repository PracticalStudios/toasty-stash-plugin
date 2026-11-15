// A label the kit cuts by its own rule (an ellipsis on one line, or a line clamp) must still be readable by a mouse user: the full
// text becomes the native `title` of the host element, but ONLY while the text is actually cut. The check is made when the pointer
// enters the host or it takes keyboard focus (never earlier: no layout work while nothing is hovered). Not cut: the title is removed,
// so a tooltip never repeats what is already readable. Where the host has a title for another purpose, pass the label itself as the
// host (the title then sits on the label part only). The accessible name is not touched: text that is only visually cut (CSS) is
// still the accessible name of its button or link.
import * as React from "react";

/** "x": a one-line ellipsis (compare widths); "y": a line clamp (compare heights). One pixel of slack for rounding. */
export type CutAxis = "x" | "y";

/** True when `label` shows less than its full text (its scroll size is more than 1 px larger than its client size). */
export function isCut(label: HTMLElement, axis: CutAxis): boolean {
  return axis === "x" ? label.scrollWidth > label.clientWidth + 1 : label.scrollHeight > label.clientHeight + 1;
}

/** Sets `host.title` to the label's full text while it is cut, removes it otherwise. */
export function syncCutTitle(host: HTMLElement, label: HTMLElement, axis: CutAxis): void {
  const full = (label.textContent ?? "").trim();
  if (full !== "" && isCut(label, axis)) {
    if (host.getAttribute("title") !== full) host.setAttribute("title", full);
  } else if (host.hasAttribute("title")) {
    host.removeAttribute("title");
  }
}

/**
 * Wires the rule to a label. `hostSelector`: the closest ancestor of the label that gets the title (a button, a link); "self" puts
 * the title on the label itself. `active` false (or no label in the page) wires nothing.
 */
export function useCutTitle(labelRef: React.RefObject<HTMLElement>, axis: CutAxis, hostSelector: string, active: boolean = true): void {
  React.useEffect(() => {
    const label = labelRef.current;
    if (!active || !label) return undefined;
    const host = hostSelector === "self" ? label : (label.closest(hostSelector) as HTMLElement | null);
    if (!host) return undefined;
    const check = (): void => syncCutTitle(host, label, axis);
    host.addEventListener("mouseenter", check);
    host.addEventListener("focus", check);
    return () => {
      host.removeEventListener("mouseenter", check);
      host.removeEventListener("focus", check);
    };
  }); // every render: the label element can be replaced (a chip turned icon-only, a performer arriving); two listeners are cheap
}
