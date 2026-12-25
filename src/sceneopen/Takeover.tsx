// SO-01 / SO-05a / SO-06 (piece 1B): the takeover of Stash's scene route. The default export is the contract with the wiring (piece 1A):
//   { Page, Player }, each given { stash, Original }: Stash's props as received and Stash's own component. The stubs decide only loading
//   (draw nothing), failed (draw Original with stash) and ready (draw Page / Player here).
// Page replaces Stash's ScenePage: the Home player's page (src/watch/index.tsx WatchScene) for the scene, at Stash's own address (SO-02),
//   fed by the address's query (SO-27) and the opener's state. Player replaces ScenePlayer: it draws no player (Stash's player is never created
//   on a taken-over scene: no stream request, SO-38).
// Stash's own page and player are drawn instead (both together, the same answer for both) when the door is open (SO-06) or the scene has no
// file (SO-05a, decided here from `scene.files`: Stash 0.32 never mounts ScenePlayer for such a scene). Every other props pass through unchanged (A6).
import * as React from "react";
import "../ui/registerAppText";
import { useHistory, useLocation } from "react-router-dom";
import { WatchScene, watchOpenerOf } from "../watch/index";
import { queryOfSceneAddress } from "../watch/startPosition";
import { routerPathOf } from "../watch/address";
import { currentSeams } from "./seams";
import { registerStashSeek } from "./bridge"; // piece 3: loading it fills the bridge seam (SO-15 to SO-18); SO-16: Stash's seek function
import { useStashList, useStashQueue } from "./queue"; // piece 4: loading it fills the queue seam (SO-22 to SO-26); Stash's queue props go in below
import { noteAddress, setSceneException, stashShowsScene } from "./door";
import "./castButton"; // piece 6: loading it fills the control row seam (the cast button, SO-06)
import { handoverReason, useStashHandoverConfig } from "./handover";
import type { HandoverScene } from "./handover";

/** What the takeover needs of Stash's props: the scene (its id and files) and nothing else; the rest passes through. */
interface StashSceneProps { readonly scene?: (HandoverScene & { readonly id?: string | number; readonly files?: ReadonlyArray<unknown> | null }) | null; readonly sendSetTimestamp?: (fn: (value: number) => void) => void }

export interface TakeoverProps<P> {
  /** Stash's props for the component, as received. */
  readonly stash: P;
  /** Stash's own component. */
  readonly Original: React.ComponentType<P>;
}

function sceneIdOf(stash: StashSceneProps): string {
  const id = stash.scene?.id;
  return id === undefined || id === null ? "" : String(id);
}

/** SO-05a: a scene with no file is not taken over (nothing to play; Stash's page is used to edit it). `files` missing counts as no file: when the
 *  plugin cannot tell, Stash's page is the safe side. */
function hasNoFile(stash: StashSceneProps): boolean {
  const f = stash.scene?.files;
  return !Array.isArray(f) || f.length === 0;
}

/** SO-05b / SO-05c (piece 6): the scene carries Stash's VR tag, or has a device script while a device key is set. Both components ask it with the same
 *  data (Stash's scene and Stash's cached settings), so they always agree. A hook: called at the top of each component. */
function useHandedOver(stash: StashSceneProps): boolean {
  const cfg = useStashHandoverConfig();
  return handoverReason(stash.scene, cfg) !== null;
}

/** Ids whose exception Page set itself (see stashShows). */
const ownExceptions = new Set<string>();

/** The one answer for both components: Stash's own page and player show this scene. */
function stashShows(stash: StashSceneProps, handedOver: boolean): boolean {
  if (hasNoFile(stash) || handedOver) return true;
  // The door's per-scene exception that Page itself set is the shell's copy of this very answer (set in a layout effect, after the commit): read back
  // here it would be stale after a setting is removed and the pair would never switch back. So the exceptions Page set are ignored; an exception set by
  // anyone else counts, and so do the door and the failure state (the id "" matches no exception).
  const id = sceneIdOf(stash);
  return stashShowsScene("") || (stashShowsScene(id) && !ownExceptions.has(id));
}

export function Page<P extends StashSceneProps>(props: TakeoverProps<P>): React.ReactElement {
  const { stash, Original } = props;
  const location = useLocation();
  const history = useHistory();
  noteAddress(location, history.action);
  const id = sceneIdOf(stash);
  const handedOver = useHandedOver(stash);
  const noFile = hasNoFile(stash) || handedOver; // the shell's "exception" for this scene: Stash's page is shown (SO-05a, b, c)
  // The shell reads the exception when it draws; this tells it (before paint) that Stash's page is what is shown for this scene.
  React.useLayoutEffect(() => {
    if (id === "") return undefined;
    if (noFile) ownExceptions.add(id); else ownExceptions.delete(id);
    setSceneException(id, noFile);
    return () => { ownExceptions.delete(id); setSceneException(id, false); };
  }, [id, noFile]);
  // Leaving the scene addresses ends the visit's memory (the door): read where the user went when this page goes.
  React.useEffect(() => () => {
    try { noteAddress({ pathname: routerPathOf(window.location.href).split(/[?#]/)[0], hash: window.location.hash }); } catch { /* nothing to read */ }
  }, []);
  const seams = React.useMemo(() => currentSeams(), []);
  const taken = !(id === "" || stashShows(stash, handedOver));
  const listed = useStashList(location, history.action, id, taken); // Play all (D260): Stash's play button opened this queue
  // SO-27: the address's query is read once per scene (the page rewrites `t` itself while it plays; that must not reload the video).
  const query = React.useMemo(() => queryOfSceneAddress(location.search, listed), [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useStashQueue(stash, taken); // SO-22 to SO-26 (piece 4): Stash's queue props, read by the queue seam; while the Home player's page shows the scene
  if (!taken) return <Original {...stash} />;
  const opener = watchOpenerOf(location.state);
  return (
    <div className="ts-sceneopen" data-testid="sceneopen-page">
      <WatchScene sceneId={id} query={query} poster={opener.poster} seams={seams} />
    </div>
  );
}

export function Player<P extends StashSceneProps>(props: TakeoverProps<P>): React.ReactElement | null {
  const { stash, Original } = props;
  const location = useLocation();
  const history = useHistory();
  noteAddress(location, history.action);
  const handedOver = useHandedOver(stash);
  const shows = sceneIdOf(stash) === "" || stashShows(stash, handedOver);
  const send = stash.sendSetTimestamp;
  // SO-16: a taken-over scene hands Stash's panel the Home player's seek (a marker click jumps the video); Stash's own player does it itself when it shows.
  React.useEffect(() => (shows ? undefined : registerStashSeek(send)), [shows, send]);
  if (shows) return <Original {...stash} />;
  return null;
}

const takeover = { Page, Player };
export default takeover;
