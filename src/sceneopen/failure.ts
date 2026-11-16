/**
 * Scene open, piece 1A (SO-04): "failed for this page load".
 *
 * Both stubs (stub.ts) read this at every draw. Once it says failed, BOTH of Stash's originals (ScenePage and
 * ScenePlayer) are drawn together, with Stash's own props, until the next full page load. Always exactly one player:
 * the takeover's page (which holds the Home player) or Stash's own, never none and never two.
 *
 * It is failed when any of these holds:
 *   - the takeover module could not be loaded or has no Page / Player (markFailed, from stub.ts);
 *   - the takeover threw while drawing (markFailed, from the stub's boundary);
 *   - the plugin's shell is marked failed (src/shell/mount.ts shellFailed(), read at every draw; onShellFailure redraws).
 *
 * A failure also tells the shell (door.ts markTakeoverOff) so that `matchRoute("/scenes/<id>")` answers "Stash's page" and the frame,
 * strip and tab title agree with the page Stash now draws. door.ts has ONE copy at run time: the build splits it into a chunk shared by
 * boot.js (the shell, through routes.ts) and stub.js (this file), and its single-copy check fails the build otherwise.
 *
 * This file is NOT part of the entry script (it imports mount.ts): it ships in dist/app/sceneopen/stub.js, which the
 * entry's tiny glue loads on the first scene draw (src/entry.ts). A failure to load that module is handled there.
 */
import { onShellFailure, shellFailed } from "../shell/mount";
import { markTakeoverOff } from "./door";

let failed = false;
let logged = false;
const listeners = new Set<() => void>();
let offShell: (() => void) | null = null;

/** True when both stubs must draw Stash's originals. Read at every draw. */
export function sceneOpenFailed(): boolean {
  return failed || shellFailed();
}

function batched(run: () => void): void {
  // Both stubs change in ONE pass, so no frame shows the page of one kind with the player of the other.
  try {
    const dom = (typeof PluginApi !== "undefined" ? PluginApi.ReactDOM : undefined) as unknown as
      | { unstable_batchedUpdates?: (f: () => void) => void }
      | undefined;
    if (dom && typeof dom.unstable_batchedUpdates === "function") {
      dom.unstable_batchedUpdates(run);
      return;
    }
  } catch {
    /* fall through to a plain run */
  }
  run();
}

function notify(): void {
  batched(() => {
    listeners.forEach((l) => {
      try {
        l();
      } catch {
        /* a listener of ours never breaks Stash */
      }
    });
  });
}

/**
 * The takeover failed on this page load: Stash's own page and player from now on, one `[toasty]` line (the first call
 * only; the shell's own failure writes its own line). `quiet`: the cause already wrote its own line (a boot failure): none here. Never throws.
 */
export function markFailed(why: string, error?: unknown, quiet?: boolean): void {
  if (!failed) {
    failed = true;
    try {
      markTakeoverOff();
    } catch {
      /* the shell's answer is best effort; the stubs read the state below */
    }
    if (!logged) {
      logged = true;
      if (!quiet) {
      try {
        console.error(`[toasty] scene takeover failed (${why}); Stash's own scene page and player are shown`, error);
      } catch {
        /* ignore */
      }
      }
    }
  }
  notify();
}

/** A stub's redraw hook. The state is read at every render AND right after subscribing (an event before it is gone). */
export function onSceneOpenFailure(listener: () => void): () => void {
  listeners.add(listener);
  if (!offShell) offShell = onShellFailure(notify);
  return () => {
    listeners.delete(listener);
  };
}

/** For tests: back to a fresh page load. */
export function resetSceneOpenFailure(): void {
  failed = false;
  logged = false;
  listeners.clear();
  if (offShell) {
    offShell();
    offShell = null;
  }
}
