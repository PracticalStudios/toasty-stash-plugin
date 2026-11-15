// HM-02: C-H14, the chip switcher. It shows the list of the chosen chip (the children, one list). When `activeKey`
// changes, the old list stays mounted for the length of the fade-out (110 ms, laid over the new one) while the new list
// fades in and slides 28 px in from the chip side (260 ms); then the old one is dropped. It holds no scroll place: each
// list restores its own when it is mounted. Under the reduced-motion setting the lists are swapped at once.
// The leaving list is the element the owner gave last, kept as it was. Styles: src/ui/home/hm-02.css.
import * as React from "react";
import type { ChipSwitcherProps } from "../ui/props";

/** Fade-out of the old list, ms (the prototype types 110 ms in the stylesheet). */
export const SWITCH_OUT_MS = 110;
/** Fade-in and slide of the new list, ms (token --ts-dur-image-fade; kept equal here for the timer). */
export const SWITCH_IN_MS = 260;

/** Gallery only: draws the middle of a switch (the prototype's is-switching picture). */
export interface ChipSwitcherExtras {
  readonly pinSwitching?: { readonly leavingKey: string; readonly leaving: React.ReactNode };
}

function reducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

interface Leaving { readonly key: string; readonly node: React.ReactNode }

export function ChipSwitcher(props: ChipSwitcherProps & ChipSwitcherExtras): React.ReactElement {
  const { activeKey, fromSide, children, pinSwitching } = props;
  const [seen, setSeen] = React.useState<{ key: string; leaving: Leaving | null; animating: boolean }>({ key: activeKey, leaving: null, animating: false });
  const lastNode = React.useRef<React.ReactNode>(children);

  // A new key: keep the list that was shown as the leaving one (derived during render, so both are in the same commit).
  if (seen.key !== activeKey) {
    const motion = !reducedMotion();
    setSeen({ key: activeKey, leaving: motion ? { key: seen.key, node: lastNode.current } : null, animating: motion });
  } else {
    lastNode.current = children;
  }

  React.useEffect(() => {
    if (!seen.animating) return undefined;
    const out = window.setTimeout(() => setSeen((s) => (s.leaving === null ? s : { ...s, leaving: null })), SWITCH_OUT_MS);
    const done = window.setTimeout(() => setSeen((s) => ({ ...s, leaving: null, animating: false })), SWITCH_IN_MS);
    return () => { window.clearTimeout(out); window.clearTimeout(done); };
  }, [seen.key, seen.animating]);

  const leaving = pinSwitching !== undefined ? { key: pinSwitching.leavingKey, node: pinSwitching.leaving } : seen.leaving;
  const state = pinSwitching !== undefined ? "is-switching" : seen.animating ? "" : "is-settled";
  const lists: Array<{ key: string; node: React.ReactNode; leaving: boolean }> = [{ key: activeKey, node: children, leaving: false }];
  if (leaving !== null && leaving.key !== activeKey) lists.push({ key: leaving.key, node: leaving.node, leaving: true });
  lists.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)); // a stable order: a list is never moved in the document
  const cls = ["ts-home-switcher", fromSide === "start" ? "ts-home-switcher--from-start" : "", state].filter(Boolean).join(" ");
  return (
    <div className={cls} data-component="C-H14">
      {lists.map((l) => (
        <div key={l.key} className={"ts-home-switcher__list " + (l.leaving ? "is-leaving" : "is-shown")} aria-hidden={l.leaving ? true : undefined}>{l.node}</div>
      ))}
    </div>
  );
}
