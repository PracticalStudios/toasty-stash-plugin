// Next while the scene on screen is still being read (or its read failed): the page of a scene is only its loading frame then, and the controls
// layer (with its own Next button and Shift+N) is not there. The Next button and the key stay: a press plays the first Up next scene at once when
// it is known, else it is kept (one press, in the feed) and carried out when the list lands (index.tsx). The same button id as the controls' own.
import * as React from "react";
import { Pressable } from "../ui/Pressable";
import { text } from "../ui/text";
import { WATCH_BURST_QUIET_MS } from "./burst";
import type { WatchBurst } from "./burst";

const now = (): number => (typeof performance !== "undefined" ? performance.now() : Date.now());

/** A Next press this soon after the last one starts no second move (the same quiet time as the controls layer's; the stamp is the visit's). */
export function loadingNextQuiet(burst: WatchBurst): boolean {
  const t = now();
  const prev = burst.move.next;
  burst.move.next = t;
  return prev !== null && t - prev >= 0 && t - prev < WATCH_BURST_QUIET_MS;
}

/** The button: drawn when a next scene is known or may still come (`enabled`). */
export function WatchLoadingNext(props: { readonly enabled: boolean; readonly onPress: () => void; readonly place: "stage" | "state" }): React.ReactElement {
  return (
    <div className={"ts-wln ts-wln--" + props.place}>
      <Pressable className="ts-wln__btn" ariaLabel={text("playerNext")} disabled={!props.enabled} attrs={{ "data-testid": "watch-next" }} onPress={() => props.onPress()}>
        <span className="ts-icon ts-icon--w-skip-next" aria-hidden="true" />
      </Pressable>
    </div>
  );
}

/** Shift+N (and the media Next key) while the page is only a loading frame or an error: the same press as the button. A held key acts once. */
export function useLoadingNextKey(active: boolean, onPress: () => void): void {
  const ref = React.useRef(onPress);
  ref.current = onPress;
  React.useEffect(() => {
    if (!active) return undefined;
    const onKey = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return;
      if (!(e.key === "MediaTrackNext" || (e.shiftKey && (e.key === "N" || e.key === "n")))) return;
      const t = e.target instanceof HTMLElement ? e.target : null;
      if (t !== null && (t.isContentEditable || t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.closest("[role=\"dialog\"]") !== null)) return;
      e.preventDefault();
      if (!e.repeat) ref.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [active]);
}
