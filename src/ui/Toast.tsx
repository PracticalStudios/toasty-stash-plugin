// UI-03: the toast (C-H38, C-F37, C-RF31, C-Y43). Drawn from the prototype's toast.css (src/ui/toast/toast.css).
// One toast at a time (the host in toasts.ts replaces it). Timing: the dwell is read from the tokens
// --ts-dur-toast-dwell (2800 ms) and --ts-dur-toast-dwell-action (5000 ms) on the toast element; the numbers
// below are the fallback when the token cannot be read (no layout, e.g. in tests). The scheduler is the browser's
// window.setTimeout, so a test controls time with fake timers. The pointer resting on the toast holds it; leaving
// it restarts the full dwell. Escape and a click on the words dismiss it; the action runs its callback, then dismisses.
import * as React from "react";
import type { ToastProps } from "./props";
import { resolveText } from "./text";
import { Pressable } from "./Pressable";

const FALLBACK_DWELL_MS = 2800;
const FALLBACK_DWELL_ACTION_MS = 5000;

function readTokenMs(el: HTMLElement | null, name: string, fallback: number): number {
  try {
    if (!el || typeof window === "undefined" || typeof window.getComputedStyle !== "function") return fallback;
    const raw = window.getComputedStyle(el).getPropertyValue(name).trim();
    const n = parseFloat(raw);
    return raw.endsWith("ms") && isFinite(n) && n > 0 ? n : fallback;
  } catch {
    return fallback;
  }
}

export function Toast(props: ToastProps): React.ReactElement {
  const { toast, shown, onDismiss } = props;
  const componentId = props.componentId ?? "C-H38"; // U7: the id it is drawn as
  const rootRef = React.useRef<HTMLDivElement>(null);
  const [held, setHeld] = React.useState(false);
  // The latest handler, read at fire time, so a new onDismiss does not restart the timer.
  const dismissRef = React.useRef(onDismiss);
  dismissRef.current = onDismiss;
  const hasAction = !!toast.action;

  // Dwell timer: runs while shown and not held by the pointer. Restarts when the toast object changes.
  React.useEffect(() => {
    if (!shown || held) return undefined;
    const dwell = toast.durationMs ?? readTokenMs(rootRef.current,
      hasAction ? "--ts-dur-toast-dwell-action" : "--ts-dur-toast-dwell",
      hasAction ? FALLBACK_DWELL_ACTION_MS : FALLBACK_DWELL_MS);
    const id = window.setTimeout(() => dismissRef.current("timeout"), dwell);
    return () => window.clearTimeout(id);
  }, [shown, held, toast, hasAction]);

  // Escape dismisses while the toast is shown.
  React.useEffect(() => {
    if (!shown) return undefined;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== "Escape" || e.defaultPrevented || (e.target as Element | null)?.closest?.("input, textarea, select, [contenteditable]")) return;
      dismissRef.current("escape");
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [shown]);

  return (
    <div ref={rootRef} className={"ts-toast" + (shown ? " is-shown" : "")} data-component={componentId} role="status"
      onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}>
      <span className="ts-toast__art" aria-hidden="true" />
      <span className="ts-toast__words" onClick={() => dismissRef.current("click")}>{resolveText(toast.text)}</span>
      {toast.action ? (
        <Pressable className="ts-toast__action" pin={props.actionPin} onPress={() => {
          toast.action?.onAction();
          dismissRef.current("action");
        }}>{resolveText(toast.action.label)}</Pressable>
      ) : null}
    </div>
  );
}
