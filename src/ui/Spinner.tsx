/**
 * UI-06: the spinner (C-Y22, and the spinner part of C-H01 / C-F01) and the buffering ring (C-F19 on a feed card,
 * C-R31 on a reel: "buffering" and "loading" looks). Styles: src/ui/states/ui-06.css.
 *
 * Delay rule: the spinner is not drawn until the show delay (token --ts-dur-spinner-delay, 300 ms) has passed. The delay
 * uses window.setTimeout, so a test can control it with fake timers. The 0.5 s minimum display time (--ts-dur-spinner-min)
 * is kept only when the caller says the load is over with `active={false}` instead of unmounting the spinner (a component
 * cannot keep itself on screen after its caller unmounts it); `active` is SpinnerProps.active.
 * The buffering ring's delay is CSS (animation-delay from --ts-dur-spinner-delay in the prototype's rules).
 */
import * as React from "react";
import type { BufferingProps, SpinnerProps } from "./props";
import { resolveText, text } from "./text";

/** Reads a millisecond token ("300ms") from the page; falls back to the given value if it cannot be read. */
export function readMsToken(name: string, fallback: number): number {
  try {
    const raw = getComputedStyle(document.querySelector(".ts-root") ?? document.body).getPropertyValue(name).trim();
    const m = /^(\d+(?:\.\d+)?)ms$/.exec(raw);
    return m ? Number(m[1]) : fallback;
  } catch {
    return fallback;
  }
}

/** The spinner's rule: shown after the delay, then kept at least the minimum. Platform timers, so tests control them. */
function useSpinnerVisible(active: boolean, delayMs: number, holdMs: number): boolean {
  const [shown, setShown] = React.useState(false);
  const [holdOver, setHoldOver] = React.useState(false);
  React.useEffect(() => {
    if (!active || shown) return undefined;
    const id = window.setTimeout(() => setShown(true), delayMs);
    return () => window.clearTimeout(id);
  }, [active, shown, delayMs]);
  React.useEffect(() => {
    if (!shown) return undefined;
    setHoldOver(false);
    const id = window.setTimeout(() => setHoldOver(true), holdMs);
    return () => window.clearTimeout(id);
  }, [shown, holdMs]);
  // The load is over and the minimum has passed (or the spinner never showed): start the next load from the delay again.
  React.useEffect(() => {
    if (!active && shown && holdOver) setShown(false);
  }, [active, shown, holdOver]);
  return shown && (active || !holdOver);
}

export function Spinner(props: SpinnerProps): React.ReactElement | null {
  const active = props.active !== false;
  const visible = useSpinnerVisible(active, readMsToken("--ts-dur-spinner-delay", 300), readMsToken("--ts-dur-spinner-min", 500));
  if (!visible) return null;
  const classes = ["ts-spinner"];
  if (props.size === "sm") classes.push("ts-spinner--sm");
  if (props.inRow) classes.push("ts-spinner--row");
  const label = props.label ? resolveText(props.label) : undefined;
  return <div className={classes.join(" ")} data-component="C-Y22" role="status" aria-label={label}>{props.showLabel ? label : null}</div>;
}

/** The buffering ring over a frame. Hidden renders nothing. kind "loading" is the reel's black-ground look. */
export function BufferingIndicator(props: BufferingProps): React.ReactElement | null {
  if (!props.shown) return null;
  const classes = ["ts-buffering"];
  if (props.inline) classes.push("ts-buffering--inline");
  return <span className={classes.join(" ")} data-component={props.inline ? "C-F19" : "C-R31"} role="status" aria-label={resolveText(props.inline ? text("feedPreviewLoading") : props.kind === "loading" ? text("reelsLoadingScene") : text("playerBuffering"))} />;
}
