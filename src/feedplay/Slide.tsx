// FEED PAGER: the page slide. The app (features/player/ui/player_pager_slide.dart, player_screen_pager.dart): the whole stage (its controls with it) and the
// neighbour page move vertically by one screen height; a drag that passes the commit settles the slide in `_pagerSettle` = 220 ms on Curves.easeOutCubic, and a
// slide that is running ends at once when the next one starts (`_pg.finish()`). The app slides for a DRAG only; its Next / Previous / autoplay / keys swap at once.
// The desktop's drag is the wheel, and the owner asked for the same slide on every input (2026-12-08), so the wheel, the keys and the rail's buttons all slide here.
// Reduced motion: no slide (the pager does not make a leaving page; the app: `MediaQuery.disableAnimationsOf` -> done at once).
//
// A page is one video's whole layer (the stage, the controls, the chrome). The page that comes in starts one screen away on the side of the move (a Next comes from
// below) and ends at rest; the page that goes out ends one screen away on the other side. A move made while a page is still sliding in turns that page into the
// leaving one, from where it is, so nothing jumps; the page that was already leaving is dropped at once (at most two pages exist).
import * as React from "react";

/** The app's `_pagerSettle` (220 ms): the token --ts-dur-fade is the same 220 ms (the page slide has no token of its own). */
const SLIDE_MS_FALLBACK = 220;
/** Curves.easeOutCubic (the token --ts-ease-out-cubic, tokens-unused.css). */
const SLIDE_EASE_FALLBACK = "cubic-bezier(0.215, 0.61, 0.355, 1)";

function slideTimes(el: HTMLElement): { ms: number; ease: string } {
  let ms = SLIDE_MS_FALLBACK;
  let ease = SLIDE_EASE_FALLBACK;
  try {
    const cs = getComputedStyle(el);
    const d = cs.getPropertyValue("--ts-dur-fade").trim();
    const n = d.endsWith("ms") ? parseFloat(d) : d.endsWith("s") ? parseFloat(d) * 1000 : NaN;
    if (Number.isFinite(n) && n >= 0) ms = n;
    const e = cs.getPropertyValue("--ts-ease-out-cubic").trim();
    if (e !== "") ease = e;
  } catch { /* the fallbacks */ }
  return { ms, ease };
}

/** The page's current vertical offset in px (a running slide's), 0 when it cannot be read. */
function offsetOf(el: HTMLElement): number {
  try {
    const t = getComputedStyle(el).transform;
    if (t === "" || t === "none") return 0;
    const m = /matrix\(([^)]+)\)/.exec(t);
    if (m === null) return 0;
    const v = m[1].split(",").map((x) => parseFloat(x));
    return Number.isFinite(v[5]) ? v[5] : 0;
  } catch { return 0; }
}

export interface SlidePageProps {
  /** "initial": at rest from the start; "enter": slides in; "leave": slides out, then `onLeft`. */
  readonly mode: "initial" | "enter" | "leave";
  /** The direction of the move that made this page enter or leave: 1 = Next (the new page comes from below), -1 = Previous. */
  readonly dir: 1 | -1;
  readonly onLeft: () => void;
  readonly children: React.ReactNode;
}

export function SlidePage(props: SlidePageProps): React.ReactElement {
  const { mode, dir } = props;
  const ref = React.useRef<HTMLDivElement | null>(null);
  const anim = React.useRef<Animation | null>(null);
  const onLeftRef = React.useRef(props.onLeft);
  onLeftRef.current = props.onLeft;
  const timer = React.useRef<number | null>(null);

  React.useLayoutEffect(() => {
    const el = ref.current;
    if (el === null || mode === "initial") return undefined;
    const from = mode === "enter" ? dir * (el.offsetHeight || window.innerHeight) : offsetOf(el);
    if (anim.current !== null) { anim.current.cancel(); anim.current = null; }
    if (timer.current !== null) { window.clearTimeout(timer.current); timer.current = null; }
    const { ms, ease } = slideTimes(el);
    if (typeof el.animate !== "function") {
      if (mode === "leave") onLeftRef.current();
      return undefined;
    }
    const to = mode === "enter" ? 0 : -dir * (el.offsetHeight || window.innerHeight);
    const a = el.animate([{ transform: "translateY(" + from + "px)" }, { transform: "translateY(" + to + "px)" }], { duration: ms, easing: ease, fill: "both" });
    anim.current = a;
    void a.finished.catch(() => undefined); // a cancelled slide (another move began) rejects `finished`; nothing waits for it
    a.onfinish = () => {
      if (mode === "leave") onLeftRef.current();
      else { a.cancel(); if (anim.current === a) anim.current = null; } // at rest: no transform is left on the page
    };
    // A tab in the background may not finish the animation: the leaving page goes anyway.
    if (mode === "leave") timer.current = window.setTimeout(() => onLeftRef.current(), ms + 250);
    return undefined;
  }, [mode, dir]);
  React.useEffect(() => () => {
    if (anim.current !== null) anim.current.cancel();
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);

  React.useLayoutEffect(() => {
    const el = ref.current as (HTMLDivElement & { inert?: boolean }) | null;
    if (el !== null) el.inert = mode === "leave";
  }, [mode]);

  return (
    <div ref={ref} className={"ts-feedplay__page" + (mode === "leave" ? " is-leaving" : "")} data-testid="feedplay-page" data-mode={mode}
      aria-hidden={mode === "leave" ? true : undefined}>
      {props.children}
    </div>
  );
}
