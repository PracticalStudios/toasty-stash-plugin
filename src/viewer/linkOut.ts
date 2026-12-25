/**
 * IV-19a linkOut.ts: leaving the viewer for another page (PLAN-GALLERY IV-F04; the app's _leaveTo,
 * image_viewer_actions.dart:500-507: the viewer closes FIRST, then the page opens).
 *
 * RULES (binding):
 *  L1 `close(); await whenSettled(); router.push(target)`. RT-01's backs are asynchronous: a push in the same tick would
 *     land first and the queued back would then pop the new page; `subscribe(depth)` fires before the backs run, so
 *     whenSettled() is the only signal that they are done. After a link-out no viewer entry is left behind: a pushed
 *     viewer's entries are popped, an adopted viewer's entry is stripped (open.ts O3) before the push.
 *  L2 An open during the close cancels the close (IV-F05) and so cancels the link-out: if a viewer is open again when
 *     the backs are done, nothing is pushed.
 *     THE RULE (ruling i, G21): after a link-out, no entry from the link-out's base entry up carries `image=`; an older
 *     entry with `image=` is stripped when reached on a mounted screen and opens its own photo on a fresh mount (host.tsx
 *     H3). Older entries with `image=` exist only below an entry a reload left or under a foreign push.
 *  L3 `target` is a router path (Stash's page "/performers/12/images", the plugin's "/plugins/toasty/gallery/5"); the
 *     targets themselves are IV-10's and GV-04/GV-05's.
 *  L5 When the router is already on `target` once the viewer is closed (a viewer opened over the very page it links to), nothing is pushed:
 *     a push would leave two entries with one address (a dead Back step). The promise resolves true.
 *  L4 Without an attached host (no router) nothing happens; the returned promise resolves false.
 */

import type { ViewerController } from "./open";
import { viewerController } from "./open";

/** Close the viewer, wait for RT-01's backs, then push `target` with Stash's router. True when the push was made. */
export async function linkOut(target: string, controller: ViewerController = viewerController()): Promise<boolean> {
  const env = controller.env();
  if (!env) return false;
  controller.close();
  await env.overlays.whenSettled();
  if (controller.isOpen()) return false; // L2: a new open cancelled this close
  const here = env.router.location;
  if (here.pathname + here.search === target) return true; // L5: already there (the viewer was opened over that very page): no second entry
  env.router.push(target);
  return true;
}
