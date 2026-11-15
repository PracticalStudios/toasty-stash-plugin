// PLAYER P2 (WATCH-PLAYER-DESKTOP-DESIGN.md 1.15, 2.7): the text flash, top center of the stage: one short line, 900 ms
// (PlayerTokens.flashDwell), for a change the user cannot see: volume, mute, captions on / off, autoplay. The look is `.ts-wc__tf`
// (watch-controls.css). The element is always in the DOM (a live region), so a screen reader hears the line; the test id
// `watch-autoplay-hint` is the one P1 gave it.
import * as React from "react";
import { resolveText } from "../ui/text";
import type { Text } from "../ui/props";

/** flashDwell, 900 ms. */
export const WATCH_TEXT_FLASH_MS = 900;

export interface WatchTextFlashValue { readonly text: Text; readonly serial: number }

/** The flash's state: `flashText(t)` shows `t` for 900 ms (a new call replaces the line and restarts the time). */
export function useWatchTextFlash(): { readonly flash: WatchTextFlashValue | null; readonly flashText: (t: Text) => void } {
  const [flash, setFlash] = React.useState<WatchTextFlashValue | null>(null);
  const timer = React.useRef<number | null>(null);
  const serial = React.useRef(0);
  React.useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current); }, []);
  const flashText = React.useCallback((t: Text): void => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    serial.current += 1;
    setFlash({ text: t, serial: serial.current });
    timer.current = window.setTimeout(() => { timer.current = null; setFlash(null); }, WATCH_TEXT_FLASH_MS);
  }, []);
  return { flash, flashText };
}

export function WatchTextFlash(props: { readonly flash: WatchTextFlashValue | null }): React.ReactElement {
  const { flash } = props;
  return (
    <div className={"ts-wc__tf" + (flash !== null ? " is-shown" : "")} data-testid="watch-autoplay-hint" role="status" aria-live="polite">
      {flash !== null ? resolveText(flash.text) : ""}
    </div>
  );
}
