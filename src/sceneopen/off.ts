/**
 * Scene open, piece 1A: the entry script's glue loads this (dist/app/sceneopen/off.js) when it falls back to Stash's own scene page and
 * player because stub.js could not be used (load failure, no `Stub`): it tells the shell, if it is alive, that Stash shows the scene
 * (door.ts markTakeoverOff; the one shared copy of the door, see failure.ts). Tiny on purpose: it must load even when stub.js did not.
 */
import { markTakeoverOff } from "./door";

export default function takeoverOff(): void {
  markTakeoverOff();
}
