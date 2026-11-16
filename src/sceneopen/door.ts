// SO-06 (piece 1B), the door, and SO-09 (the shell's answer): who shows a scene address, the Home player (taken over) or Stash's own page.
//
// Stash's own page is shown (the shell must answer "Stash's page") when
//   - the door is open: the address carried the mark `#stash-player` when it was read, and the choice is remembered in memory while the user
//     stays on scene addresses (Stash's queue moves REPLACE the address and drop the hash, F8); the door is for ONE visit: a Back / Forward (POP) or a
//     new history entry (PUSH) onto an address without the
//     mark ends it (Back from the door returns to the Home player); leaving the scene addresses forgets it;
//   - the scene is an exception decided at page level (SO-05a: a scene with no file), noted by the takeover page while it draws Stash's page;
//   - the takeover is off for this page load (`markTakeoverOff`: 1A's failure state calls it; the shell's own failure needs nothing, the shell
//     draws nothing then).
// A scene address in none of these cases is taken over: the default, so the shell shows the watch screen from the first frame.
// Module state only; nothing is stored anywhere (SO-39). Pure otherwise: a leaf with address.ts.
import { hasDoorMark, sceneIdOfPath } from "./address";

const state = { open: false, off: false, lastKey: null as string | null, exceptions: new Set<string>() };
const listeners = new Set<() => void>();
// A change counter and the counter the latest reader of the answer saw: a subscriber that arrives after a change nobody redrew for (a cold mount:
// the page notes a scene with no file in a layout effect, the shell subscribes in a later passive one) is told at once (the failure state's pattern).
let version = 0;
let seenVersion = 0;

function notify(): void {
  version++;
  listeners.forEach((l) => { try { l(); } catch { /* a listener never breaks another */ } });
}

/** The shell (and the takeover) redraw when the answer may have changed. Returns the unsubscribe. */
export function onTakeoverChange(listener: () => void): () => void {
  listeners.add(listener);
  if (version !== seenVersion) { seenVersion = version; try { listener(); } catch { /* a listener never breaks the subscriber */ } }
  return () => { listeners.delete(listener); };
}

/** Reads one router location (idempotent: a location already read, by key, changes nothing). `action` is the router's ("PUSH", "REPLACE", "POP").
 *  Never throws. Does not notify: it is called while drawing; a change it makes is seen by the draw that follows it. */
export function noteAddress(loc: { readonly pathname: string; readonly hash?: string; readonly key?: string }, action?: string): void {
  try {
    const id = sceneIdOfPath(loc.pathname);
    if (id === null) { // left the scene addresses: everything of the visit is forgotten
      state.open = false;
      state.lastKey = null;
      state.exceptions.clear();
      return;
    }
    const key = (loc.key ?? "") + "|" + loc.pathname + "|" + (loc.hash ?? "");
    if (key === state.lastKey) return;
    state.lastKey = key;
    if (hasDoorMark(loc.hash)) state.open = true;
    else if (action === "POP" || action === "PUSH") state.open = false; // Back / Forward, or a new history entry without the mark: a new visit
  } catch { /* an address that cannot be read changes nothing */ }
}

/** Stash's own page shows this scene (see the top). */
export function stashShowsScene(id: string): boolean {
  seenVersion = version;
  return state.open || state.off || state.exceptions.has(id);
}

/** SO-05a: the takeover page notes that it draws Stash's page for this scene (on) or no longer does (off). Notifies when the answer changed. */
export function setSceneException(id: string, on: boolean): void {
  if (on === state.exceptions.has(id)) return;
  if (on) state.exceptions.add(id); else state.exceptions.delete(id);
  notify();
}

/** SO-04: the takeover is off for the rest of this page load (the stubs draw Stash's own components). */
export function markTakeoverOff(): void {
  if (state.off) return;
  state.off = true;
  notify();
}

/** The door is open now (tests and the takeover page). */
export function doorIsOpen(): boolean {
  return state.open;
}

/** Tests only: forget the visit. */
export function resetDoorForTests(): void {
  state.open = false;
  state.off = false;
  state.lastKey = null;
  state.exceptions.clear();
  listeners.clear();
  version = 0;
  seenVersion = 0;
}
