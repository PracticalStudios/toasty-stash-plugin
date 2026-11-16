// SO-02 (piece 1B): Stash's scene address. Pure: no React, no PluginApi, no strings, no module state. A leaf (routes.ts imports it).
//
//   /scenes/<digits>[/<anything>]?<Stash's own parameters>#<hash>
//
// The address is Stash's: the takeover never rewrites a Stash parameter. The plugin writes only `t` (setTInSearch in watch/startPosition.ts, which keeps every
// other pair byte for byte; kept out of this file because routes.ts, in the boot bundle, imports it) and, in later pieces, a hash. `/scenes/<id>/<anything>` is the same scene, as in Stash's non-exact route.

/** A router path (the page's base already removed) that is a scene's address; the id is the first group. `/scenes/markers`, `/scenes/new` and
 *  `/scenes` are not (no digits). */
const SCENE_PATH = /^\/scenes\/(\d+)(?:\/.*)?$/;

/** The scene id of a router path (a query or hash after it is ignored); null for any other address. Never throws. */
export function sceneIdOfPath(pathname: string): string | null {
  if (typeof pathname !== "string") return null;
  const p = pathname.split(/[?#]/)[0];
  const m = SCENE_PATH.exec(p);
  return m === null ? null : m[1];
}

/** SO-06: the mark that opens one scene in Stash's own page for the visit (the door). */
export const DOOR_HASH = "#stash-player";

/** The hash is the door's mark. */
export function hasDoorMark(hash: string | null | undefined): boolean {
  return hash === DOOR_HASH;
}
