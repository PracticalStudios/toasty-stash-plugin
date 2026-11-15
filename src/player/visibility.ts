/**
 * PL-03: page visibility (interface: api.ts PageVisibility; rule B-LIFECYCLE: a hidden tab pauses).
 * The one page-level listener of this file is `visibilitychange` on the Document passed in (a test passes a fake).
 *
 * Rules:
 *  V1  hidden() is true when document.visibilityState === "hidden" (or, when that is missing, document.hidden), read
 *      at call time.
 *  V2  subscribe(listener): the listener hears true/false on every visibilitychange where the value really changed
 *      since the last report; it is not called at subscribe time.
 *  V3  the document listener exists only while at least one subscriber exists (added at the first, removed after the
 *      last unsubscribe); unsubscribing twice is harmless.
 *  V4  a throwing listener does not stop the others (there is no logger here; the holders guard themselves).
 * Pausing and the final watch save are done by the holders (RL-03, IN-01) on this event and on Platform.lifecycle.
 */
import type { Unsubscribe } from "../core/api";
import type { PageVisibility } from "./api";

export function createPageVisibility(doc: Document): PageVisibility {
  const listeners = new Set<(hidden: boolean) => void>();
  const read = (): boolean => {
    const s = (doc as { visibilityState?: string }).visibilityState;
    return s !== undefined ? s === "hidden" : doc.hidden === true;
  };
  let last = read();
  const onChange = (): void => {
    const now = read();
    if (now === last) return;
    last = now;
    for (const l of [...listeners]) {
      try {
        l(now);
      } catch {
        /* V4 */
      }
    }
  };
  return {
    hidden: read,
    subscribe(listener): Unsubscribe {
      if (listeners.size === 0) {
        last = read();
        doc.addEventListener("visibilitychange", onChange);
      }
      listeners.add(listener);
      return () => {
        if (!listeners.delete(listener)) return;
        if (listeners.size === 0) doc.removeEventListener("visibilitychange", onChange);
      };
    },
  };
}
