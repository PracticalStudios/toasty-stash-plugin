// The seam between the watch page's More menu (SceneMenu.tsx) and the windows of the scene actions that are built elsewhere
// (src/watch/actions/): add a marker, generate files, merge, delete. The menu calls these four functions; today each is a no-op stub
// that returns false ("nothing opened"). The builder of the windows replaces the bodies (or assigns the `sceneActions` slots), and the
// menu needs no change.
//
//   ctx = {
//     sceneId:     string,                       the scene on the page
//     positionSec: number,                       the player's position now, seconds (0 when there is no player)
//     anchorEl:    HTMLElement | null,           the More button: the window anchors to it, and focus returns to it on close
//     onDone(changed: boolean): void,            the window calls it once when it closes; `changed` is true when it wrote something
//   }
//   each function: returns true when it opened a window, false when it did nothing.
import { loadOrReload } from "../ui/staleChunk";

export interface SceneActionCtx {
  readonly sceneId: string;
  readonly positionSec: number;
  readonly anchorEl: HTMLElement | null;
  readonly onDone: (changed: boolean) => void;
}

export function openMarker(ctx: SceneActionCtx): boolean { void loadOrReload(() => import("./actions/marker")).then((m) => m.openMarker(ctx), () => ctx.onDone(false)); return true; }
export function openGenerate(ctx: SceneActionCtx): boolean { void loadOrReload(() => import("./actions/generate")).then((m) => m.openGenerate(ctx), () => ctx.onDone(false)); return true; }
export function openMerge(ctx: SceneActionCtx): boolean { void loadOrReload(() => import("./actions/merge")).then((m) => m.openMerge(ctx), () => ctx.onDone(false)); return true; }
export function openDelete(ctx: SceneActionCtx): boolean { void loadOrReload(() => import("./actions/delete")).then((m) => m.openDelete(ctx), () => ctx.onDone(false)); return true; }

// The windows are in src/watch/actions/ (marker.tsx, generate.tsx, merge.tsx, delete.tsx); each is loaded with import() the first time it is opened,
// so none of them is in the start-up bundle. The functions return true at once (the window opens when its chunk has loaded).
