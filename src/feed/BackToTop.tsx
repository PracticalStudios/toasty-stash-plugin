// FD-03: C-F35, the Feed's back-to-top button, and the motion of "scroll to the top" (durPush, easeSheet; instant under
// reduced motion). The button is drawn by the kit's icon button (variant "float": scales in with the spring, out with the
// ease-out); this file adds its fixed holder in the bottom-end corner (the prototype's .ts-feed-fab), keeps the hidden
// button out of the tab order and out of the pointer's reach, and owns the animation. Styles: src/ui/feed/fd-03.css.
import * as React from "react";
import type { BackToTopProps, Pinnable } from "../ui/props";
import { IconButton } from "../ui/IconButton";
import { readMsToken } from "../ui/Spinner";
import { text } from "../ui/text";

/** Offset of the list (px) above which the button is shown (C-F35: "more than 600 px"). */
export const BACK_TO_TOP_AFTER_PX = 600;

/** C-F35. `shown` false draws the hidden form (scaled to nothing, not focusable, not clickable). */
export function BackToTop(props: BackToTopProps & Pinnable): React.ReactElement {
  return (
    <div className={props.shown ? "ts-feed-fab is-on" : "ts-feed-fab"} aria-hidden={props.shown ? undefined : true}>
      <IconButton
        componentId="C-F35"
        icon="arrow-up"
        label={text("feedBackToTop")}
        variant="float"
        shown={props.shown}
        tooltipPlacement="start"
        pin={props.pin}
        onPress={props.onPress}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The motion
// ---------------------------------------------------------------------------------------------------------------------

/** A CSS cubic-bezier(x1, y1, x2, y2) as a function of time (0..1) giving progress (0..1). */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): (t: number) => number {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const sx = (u: number): number => ((ax * u + bx) * u + cx) * u;
  const sy = (u: number): number => ((ay * u + by) * u + cy) * u;
  return (t: number): number => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    let lo = 0, hi = 1, u = t;
    for (let i = 0; i < 24; i++) {
      const x = sx(u);
      if (Math.abs(x - t) < 1e-5) break;
      if (x < t) lo = u; else hi = u;
      u = (lo + hi) / 2;
    }
    return sy(u);
  };
}

export function easeOfToken(name: string): (t: number) => number {
  try {
    const raw = getComputedStyle(document.querySelector(".ts-root") ?? document.body).getPropertyValue(name).trim();
    const m = /^cubic-bezier\(\s*([-\d.]+)\s*,\s*([-\d.]+)\s*,\s*([-\d.]+)\s*,\s*([-\d.]+)\s*\)$/.exec(raw);
    if (m) return cubicBezier(Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]));
  } catch { /* fall through */ }
  return cubicBezier(0.32, 0.72, 0, 1);
}

function reducedMotion(): boolean {
  try {
    return !!window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/**
 * Scrolls the page to `top` (default 0, the top of the page: the toolbar above the list shows again). Duration is the
 * token --ts-dur-push, easing --ts-ease-sheet. Instant under reduced motion (the media query, or the token at 1 ms).
 * The user's own wheel, touch, key or mouse press stops it. Returns a stop function; `done` is called when it ends
 * (finished or stopped by the user). Not called when stopped by the returned function.
 */
export function scrollPageToTop(done?: () => void, top = 0): () => void {
  const from = window.scrollY;
  const dur = readMsToken("--ts-dur-push", 420);
  if (reducedMotion() || dur <= 1 || Math.abs(from - top) < 1) {
    window.scrollTo(0, top);
    done?.();
    return () => undefined;
  }
  const ease = easeOfToken("--ts-ease-sheet");
  const t0 = performance.now();
  let raf = 0;
  let stopped = false;
  const userEvents = ["wheel", "touchstart", "keydown", "mousedown"] as const;
  const cleanup = (): void => {
    stopped = true;
    if (raf) cancelAnimationFrame(raf);
    for (const e of userEvents) window.removeEventListener(e, onUser, true);
  };
  const onUser = (): void => {
    cleanup();
    done?.();
  };
  const step = (now: number): void => {
    if (stopped) return;
    const p = Math.min(1, (now - t0) / dur);
    window.scrollTo(0, from + (top - from) * ease(p));
    if (p >= 1) {
      cleanup();
      done?.();
      return;
    }
    raf = requestAnimationFrame(step);
  };
  for (const e of userEvents) window.addEventListener(e, onUser, { capture: true, passive: true });
  raf = requestAnimationFrame(step);
  return cleanup;
}
