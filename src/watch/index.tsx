/**
 * WATCH-01: the video watch page, group 1 (G-WATCH-001, 003 plain, 027, 048; the openers are G-WATCH-002, elsewhere).
 * Address: /plugins/toasty/watch/:sceneId?t=&resume=&list= (src/watch/address.ts). Built here: the route's screen, loading
 * (skeleton), not found and error states, the browser tab's title, the stage (Stage.tsx) with the app's controls layer,
 * play history (tracking.ts) and the start position (startPosition.ts). WATCH-03 (group 3): the layout (Shell.tsx: two columns
 * from 1024 px of page area, stacked under it), the title block (Facts.tsx), the performer row (PerformerRow.tsx), the action
 * row (ActionRow.tsx) and the Up next slot (UpNext.tsx).
 * Not built (other groups): the Up next list, the details panel, the resume prompt, menus, theater and full screen.
 * `list` is kept in the address and handed to the Up next slot.
 *
 * Two callers, one page: this file's default export is the route's screen (the address above); `WatchScene` is the same page fed by its caller
 * with the scene id, the address's query, the opener's state and the seams (src/sceneopen/seams.ts), which is how the takeover of Stash's scene
 * route (src/sceneopen/Takeover.tsx, address /scenes/<id>) draws it (SO-01).
 *
 * Reload: the address carries the scene and, while it plays, the second (`t` is rewritten every 2 s with
 * history.replaceState, row G-WATCH-066), so a reload starts at the address's second.
 */
import * as React from "react";
import { useHistory, useLocation } from "react-router-dom";
import type { PlayableScene } from "../player/api";
import { playableSceneOf } from "../player/streams";
import type { SceneDetailFields } from "../core/contract";
import type { ToastyError } from "../core/api";
import { isConnectivityError } from "../core/errors";
import { createPageVisibility } from "../player/visibility";
import { ensureScreensStylesheet } from "../shell/screenServices";
import { ScreenFrame } from "../shell/ScreenFrame";
import { StateBlock } from "../ui/StateBlock";
import { Skeleton } from "../ui/Skeleton";
import { loadOrReload, resolveText, text, webText } from "../ui/text";
import { matchRoute } from "../shell/routes";
import { parsePlaylistQuery, parseWatchQuery, routerPathOf, watchHref, WATCH_LIST, WATCH_POSTER_STATE } from "./address";
import { sceneIdOfPath } from "../sceneopen/address";
import { DEFAULT_SEAMS } from "../sceneopen/seams";
import type { Seams } from "../sceneopen/seams";
import type { SceneCardFields } from "../core/contract";
import { UpNextFeed, upNextNextOf } from "./upNextFeed";
import { WatchLoadingNext, loadingNextQuiet, useLoadingNextKey } from "./loadingNext";
import { useWatchBurst } from "./burst";
import { forYouUpNextSource } from "./upNextSource";
import { playlistIdOfList, playlistUpNextSource } from "./playlistSource";
import type { PlaylistUpNext } from "./playlistSource";
import { searchListUpNextOf } from "./searchList";
import type { SearchListUpNext } from "./searchList";
import { PlayAllList, PlayAllUpNext, suggestionsSource } from "./PlayAll";
import type { PlayAllEntry } from "./PlayAll";
import { readSceneIds } from "./listIds";
import { searchListHref, searchListIds } from "./searchList";
import { sceneFilterOf } from "../playlists/layout";
import { topLineKey } from "../search/pageRules";
import { playlistActions } from "../playlists/index";
import { displayNameOf } from "../playlists/labels";
import { playlistById } from "../playlists/types";
import { hiddenGroupIdsNow } from "./playlistGroups";
import { UpNextList, useUpNextState } from "./UpNextList";
import { stashHref } from "../home/itemOpen";
import { ScreenToast } from "../shell/ScreenToast";
import { WatchShell } from "./Shell";
import { WatchUpNext } from "./UpNext";
import { WatchPerformerRow } from "./PerformerRow";
import { WatchActionRow, WatchLike } from "./ActionRow";
import { SceneAddChip } from "./SceneMore";
import { SceneEditor, WatchEditContext, useSceneEditorVersion } from "./sceneEditor";
import { OCount } from "./OCount";
import { WatchTopBar, watchTopSubtitleOf } from "./TopBar";
import { resetWatchVisitRate } from "./speed";
import { resetWatchVisitLoop, watchVisitLoop } from "./loop";
import { WatchDescription, WatchDescriptionContext } from "./Description";
import type { WatchDescriptionProps } from "./Description";
import { WatchDetailsPanel } from "./DetailsPanel";
import { shellOverlayHistory } from "../shell/Drawer";
import { forgetQueueScene } from "../sceneopen/queue";
import { sceneGone } from "../sceneopen/queue";
import { addressHistoryOf } from "../core/history";
import type { WatchQuery } from "./address";
import { decideStart, setTInSearch } from "./startPosition";
import { WatchStage } from "./Stage";
import type { WatchStageEvent, WatchStageHandle } from "./Stage";
import { WatchFacts, WatchFactsSkeleton, watchFactTailOf, watchTitleOf } from "./Facts";
import { createWatchTracking } from "./tracking";
import type { WatchTracking } from "./tracking";
import { watchServices } from "./services";
import { watchOpenState } from "./shape";
import { createWatchBus } from "./bus";
import { WatchBurstContext, newWatchBurst } from "./burst";
import { WatchControls } from "./Controls";
import type { WatchUpNextControl } from "./Controls";
import { flipBegin } from "../ui/flip";
import type { WatchCaptionTrack } from "./Stage";

ensureScreensStylesheet();

/** DL-18: the description box, only where the page shows it (two columns from 1024 px of page area, theater). Everywhere else (W5) the
 *  Details pill opens the same content as a panel (DetailsPanel.tsx). */
function DescriptionSlot(props: WatchDescriptionProps & { readonly panelOpen: boolean; readonly onPanelDismiss: () => void; readonly onPanelLeaveDismiss?: () => void }): React.ReactElement | null {
  const inPage = React.useContext(WatchDescriptionContext);
  const { panelOpen, onPanelDismiss, onPanelLeaveDismiss, ...box } = props;
  const overlays = React.useMemo(shellOverlayHistory, []);
  // The page grew to two columns (or theater) with the panel open: the box is on the page now; the panel's state is closed (and the video plays again).
  React.useEffect(() => { if (inPage && panelOpen) onPanelDismiss(); }, [inPage, panelOpen, onPanelDismiss]);
  return inPage ? <WatchDescription {...box} /> : <WatchDetailsPanel {...box} open={panelOpen} onDismiss={onPanelDismiss} onLeaveDismiss={onPanelLeaveDismiss} overlays={overlays} />;
}

/** The longest the page waits for the covering picture before it shows the stage anyway. */
const POSTER_WAIT_MS = 500;

/** Resolves when the picture is decoded (so the cover paints it on its first frame) or after `maxMs`; never rejects. */
function whenImageReady(url: string | null, maxMs: number): Promise<void> {
  if (url === null || url === "" || typeof Image === "undefined") return Promise.resolve();
  return new Promise<void>((resolve) => {
    const timer = window.setTimeout(resolve, maxMs);
    const done = (): void => { window.clearTimeout(timer); resolve(); };
    try {
      const img = new Image();
      img.src = url;
      if (typeof img.decode === "function") img.decode().then(done, done);
      else { img.onload = done; img.onerror = done; }
    } catch { done(); }
  });
}

/** The scene's caption files as tracks: Stash serves them as WebVTT at `paths.caption` + `?lang=<code>&type=<type>`. */
function watchCaptionTracks(detail: SceneDetailFields, mediaUrl: (u: string | null | undefined) => string | null): ReadonlyArray<WatchCaptionTrack> {
  const base = detail.paths && detail.paths.caption ? mediaUrl(detail.paths.caption) : null;
  if (base === null || !detail.captions) return [];
  return detail.captions.map((c) => {
    const u = new URL(base, document.baseURI);
    u.searchParams.set("lang", c.language_code);
    u.searchParams.set("type", c.caption_type);
    return { language: c.language_code, label: c.language_code, url: u.toString() };
  });
}

/** The performer row's shape of the last scene seen (the skeleton draws the row only when it had performers; a first scene assumes them). */
let performersLast = true;

/** How far the playing position must move before `t` in the address is rewritten, seconds. */
export const WATCH_ADDRESS_STEP_SEC = 2;

function canPlayType(mime: string): "" | "maybe" | "probably" {
  try {
    return document.createElement("video").canPlayType(mime);
  } catch {
    return "";
  }
}

type Load =
  | { readonly phase: "loading" }
  | { readonly phase: "notFound" }
  | { readonly phase: "error"; readonly error: ToastyError | null }
  | { readonly phase: "ready"; readonly detail: SceneDetailFields; readonly scene: PlayableScene };

/** Rewrites `t` in the address (and drops `resume`: an explicit `t` never asks) without touching history or the router.
 *  SO-02: at Stash's own scene address (/scenes/<id>) only `t` is written: every other parameter and the hash stay byte for byte. */
function writeSecondToAddress(sec: number): void {
  try {
    const u = new URL(window.location.href);
    if (sceneIdOfPath(routerPathOf(window.location.href)) !== null) {
      window.history.replaceState(window.history.state, "", u.pathname + setTInSearch(u.search, sec) + u.hash);
      return;
    }
    u.searchParams.set("t", String(Math.floor(sec)));
    u.searchParams.delete("resume");
    window.history.replaceState(window.history.state, "", u.pathname + u.search + u.hash);
  } catch { /* an address that cannot be rewritten stays as it is */ }
}

/** P8b: writes the playlist fields of the playing video into the address (the shuffle seed, Loop, the place) without touching history or the router,
 *  so a reload or a second tab keeps the playlist mode. */
function writePlaylistToAddress(playlist: PlaylistUpNext, sceneId: string): void {
  try {
    const u = new URL(window.location.href);
    const seed = playlist.seed();
    const pos = playlist.rawIndexOf(sceneId);
    if (seed !== null) u.searchParams.set("seed", String(seed)); else u.searchParams.delete("seed");
    if (playlist.loop()) u.searchParams.set("loop", "1"); else u.searchParams.delete("loop");
    if (pos !== null) u.searchParams.set("pos", String(pos)); else u.searchParams.delete("pos");
    window.history.replaceState(window.history.state, "", u.pathname + u.search + u.hash);
  } catch { /* an address that cannot be rewritten stays as it is */ }
}

/** Waits (ms) before each automatic new read of a scene whose read timed out or found no connection. */
const SCENE_AUTO_RETRY_MS: ReadonlyArray<number> = [1000, 2500, 5000];

/** What Play all keeps for a visit: the list's ids, the suggestions' feed, and whether the list is open. */
interface PlayAllState { readonly list: PlayAllList; readonly suggestions: UpNextFeed; readonly open: boolean; readonly toggle: () => void }

function WatchPage(props: { readonly sceneId: string; readonly query: WatchQuery; readonly posterFromCard: string | null; readonly feed: UpNextFeed; readonly seams: Seams; readonly playlist?: PlaylistUpNext | null; readonly searchList?: SearchListUpNext | null; readonly listed?: boolean; readonly playAll?: PlayAllState | null }): React.ReactElement {
  const { sceneId, query, posterFromCard, feed, seams } = props;
  const playlist = props.playlist ?? null;
  const listed = props.listed === true;
  const searchList = props.searchList ?? null;
  const playAll = props.playAll ?? null;
  const router = useHistory();
  const arrivedByHistory = React.useRef(router.action === "POP"); // the browser's Back / Forward (or a load) brought the page here: a scene left at its end starts again
  const w = React.useMemo(() => watchServices(), []);
  const [load, setLoad] = React.useState<Load>({ phase: "loading" });
  const [attempt, setAttempt] = React.useState(0);
  // The scene could not be read because the connection is gone (the end of a video moved on to the next scene while offline): the browser coming back online tries again by itself (REFINE-D 7).
  const offlineFail = load.phase === "error" && load.error !== null && isConnectivityError(load.error);
  React.useEffect(() => {
    if (!offlineFail) return undefined;
    const again = (): void => setAttempt((n) => n + 1);
    window.addEventListener("online", again);
    return () => window.removeEventListener("online", again);
  }, [offlineFail]);
  // A scene read that timed out (a server that stalls) is tried again by itself, a few times, after a short wait: the page never stays on the error for a
  // read that a moment later would have answered (Next also stays on that page, below).
  const autoTries = React.useRef(0);
  React.useEffect(() => {
    if (!offlineFail || autoTries.current >= SCENE_AUTO_RETRY_MS.length) return undefined;
    const t = window.setTimeout(() => { autoTries.current += 1; setAttempt((n) => n + 1); }, SCENE_AUTO_RETRY_MS[autoTries.current]);
    return () => window.clearTimeout(t);
  }, [offlineFail, attempt]);
  const handleRef = React.useRef<WatchStageHandle | null>(null);
  const trackingRef = React.useRef<WatchTracking | null>(null);
  const lastPosRef = React.useRef(0);
  const lastWrittenRef = React.useRef(query.t ?? 0);

  // ---- the scene ----
  React.useEffect(() => {
    let cancelled = false;
    setLoad({ phase: "loading" });
    void w.services.stash.sceneDetail(sceneId).then((r) => {
      if (cancelled) return;
      if (!r.ok) { setLoad({ phase: "error", error: r.error }); return; }
      if (r.value === null) { setLoad({ phase: "notFound" }); return; }
      const detail = r.value;
      void loadOrReload(() => import("../search/suggest/session")).then((m) => m.noteSceneOpened(detail), () => undefined); // SG-01: hands the loaded scene to the recent-scenes list (no read)
      const scene = playableSceneOf(detail, canPlayType, w.services.stash.mediaUrl);
      // The stage starts with the sound the user chose: wait for the store's first read (at most 1.5 s; at once when it is done), and
      // for the picture that will cover the video (decoded, at most 0.5 s), so the cover never shows its black ground (never black).
      void Promise.all([w.soundReady, whenImageReady(w.services.stash.mediaUrl(posterFromCard) ?? scene.posterUrl, POSTER_WAIT_MS)]).then(() => {
        if (cancelled) return;
        w.refreshSoundChoice(); // [desktop] the level may have been changed in Reels since the last visit: read it again, save nothing
        setLoad({ phase: "ready", detail, scene });
      });
    });
    return () => { cancelled = true; };
  }, [sceneId, attempt, w, posterFromCard]);

  const ready = load.phase === "ready" ? load : null;
  const deletedRef = React.useRef<() => boolean>(() => false);

  // The scene editor (More menu, stars, + chips): what the user changed lies over the loaded scene (`editor.apply`), so a change shows without a reload.
  const baseRef = React.useRef<SceneDetailFields | null>(null);
  baseRef.current = load.phase === "ready" ? load.detail : null;
  const editor = React.useMemo(() => new SceneEditor({
    sceneId, gql: w.services.gql, hiddenGroupIds: hiddenGroupIdsNow, mediaUrl: (u) => w.services.stash.mediaUrl(u), toasts: w.services.toasts ?? null, getBase: () => baseRef.current,
    getPositionSec: () => (handleRef.current !== null ? handleRef.current.positionSec() : lastPosRef.current),
    // A marker added or removed, a merge: read the scene again and replace only its detail (never the loading phase: the video must not remount).
    onSceneChanged: () => { void w.services.stash.sceneDetail(sceneId).then((r) => { if (r.ok && r.value !== null) { const d = r.value; setLoad((l) => (l.phase === "ready" ? { ...l, detail: d } : l)); } }); },
    // The scene is gone: the next Up next scene plays, else back.
    // The window's own history entry goes first (whenSettled), else it would be popped after the move and bring the deleted scene back.
    onSceneDeleted: () => {
      const leave = (): void => { const moved = deletedRef.current(); feed.forget(sceneId); forgetQueueScene(sceneId); playAll?.suggestions.forget(sceneId); if (!moved) router.goBack(); };
      window.setTimeout(() => {
        const h = addressHistoryOf(shellOverlayHistory());
        if (h === null) { leave(); return; }
        let p: Promise<void>;
        try { p = h.whenSettled(); } catch { leave(); return; }
        void p.then(leave, leave);
      }, 0);
    },
  }), [sceneId, w, router, feed]);
  React.useEffect(() => () => editor.dispose(), [editor]);
  useSceneEditorVersion(editor);

  // The bridge seam (SO-15 to SO-18, piece 3): attached to the stage of a ready scene, detached when the scene changes or the page goes.
  React.useEffect(() => {
    if (ready === null || handleRef.current === null) return undefined;
    const off = seams.bridge.attach(handleRef.current, { id: sceneId });
    return typeof off === "function" ? off : undefined;
  }, [ready, sceneId, seams]);

  // ---- the browser tab's title: the video's title, restored on leaving ----
  React.useEffect(() => {
    if (ready === null) return undefined;
    const before = document.title;
    const title = watchTitleOf(ready.detail);
    if (title !== "") document.title = title;
    return () => { document.title = before; };
  }, [ready]);

  // ---- play history: made once the scene is here and Stash's settings are read (the gate decides at every send) ----
  React.useEffect(() => {
    if (ready === null) return undefined;
    let cancelled = false;
    let tracking: WatchTracking | null = null;
    void w.services.screenSettings.load().then(() => {
      if (cancelled) return;
      tracking = createWatchTracking({
        // A list plays every video from the beginning: the stored resume point stays until the video plays past it.
        tracker: w.makeTracker(sceneId, ready.scene.durationSec, listed || playlist !== null || searchList !== null ? ready.scene.resumeTimeSec : null),
        positionSec: () => (handleRef.current !== null ? handleRef.current.positionSec() : lastPosRef.current),
        lifecycle: w.platform.lifecycle,
      });
      trackingRef.current = tracking;
      // A video that began playing before the settings arrived is told to the tracker now.
      if (handleRef.current !== null && handleRef.current.phase() === "playing") tracking.onEvent({ type: "phase", phase: "playing" });
    });
    return () => {
      cancelled = true;
      trackingRef.current = null;
      if (tracking !== null) tracking.dispose();
    };
  }, [ready, sceneId, w]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- a hidden tab pauses the video and a visible one resumes it (as the Reels do) ----
  React.useEffect(() => {
    const vis = createPageVisibility(document);
    let pausedByUs = false;
    return vis.subscribe((hidden) => {
      const h = handleRef.current;
      if (h === null) return;
      if (hidden) {
        if (h.phase() === "playing") { pausedByUs = true; h.pause(); }
      } else if (pausedByUs) {
        pausedByUs = false;
        h.play();
      }
    });
  }, []);

  // ---- Up next (WATCH-04): the feed lives in `Watch` (one per visit); the page reads it ----
  const upState = useUpNextState(feed);
  // P8b: the playlist header's data: the playlist's name (read once), its place and size (they change as pages are read), the toggles.
  const [, plTick] = React.useReducer((n: number) => n + 1, 0);
  const [plName, setPlName] = React.useState<string | null>(null);
  React.useEffect(() => (playlist === null ? undefined : playlist.subscribe(plTick)), [playlist]);
  React.useEffect(() => {
    if (playlist === null) return undefined;
    let off = false;
    void playlistActions().layout().then((r) => {
      if (off || !r.ok) return;
      const p = playlistById(r.value, playlist.listId);
      if (p !== null) setPlName(displayNameOf(p));
    });
    return () => { off = true; };
  }, [playlist]);
  const lastPlace = React.useRef<number | null>(null);
  const plPlace = playlist === null ? null : (playlist.positionOf(sceneId) ?? lastPlace.current);
  if (plPlace !== null) lastPlace.current = plPlace;
  const [autoplay, setAutoplay] = React.useState(() => w.autoplay.get());
  React.useEffect(() => { setAutoplay(w.autoplay.get()); return w.autoplay.subscribe(setAutoplay); }, [w]);
  // The scene's own list: read once its detail is here (a scene the visit moved to was started at the move: nothing happens then).
  // A Back / Forward brought this page: until its scene has loaded and the feed has started it, the feed's rows are about the scene left (ordered lists: no Next target).
  React.useLayoutEffect(() => { if (arrivedByHistory.current) feed.arrive(sceneId); }, [feed, sceneId]);
  React.useEffect(() => { if (load.phase === "ready") feed.start(load.detail, arrivedByHistory.current); }, [load, feed]);
  // Play all: the suggestions follow the video that plays; a move along the list keeps the shown ones until the new ones are read.
  React.useEffect(() => {
    if (load.phase !== "ready" || playAll === null) return;
    playAll.suggestions.expectQueueMove(load.detail.id);
    playAll.suggestions.start(load.detail);
  }, [load, playAll?.suggestions]); // eslint-disable-line react-hooks/exhaustive-deps
  // Back / Forward to an entry written before a Shuffle or Loop toggle: the playlist's state (the source) wins, so the address follows it (reload, second tab).
  // The place (`pos`) is written too: after a Shuffle it is not known until the new order's first page is read, so the source's change notice writes it.
  React.useEffect(() => {
    if (load.phase !== "ready" || playlist === null) return undefined;
    const sync = (): void => {
      const shown = /\/(?:watch|scenes)\/([^/?#]+)/.exec(window.location.pathname);
      if (shown !== null && shown[1] !== sceneId) return; // another scene's address is on screen: not this page's to write
      const at = parsePlaylistQuery(window.location.search);
      const pos = playlist.rawIndexOf(sceneId);
      if (at.seed !== playlist.seed() || at.loop !== playlist.loop() || (pos !== null && at.pos !== pos)) writePlaylistToAddress(playlist, sceneId);
    };
    sync();
    return playlist.subscribe(sync);
  }, [load, playlist, sceneId]);
  /** Opens another video in this page: a new history entry is PUSHED (as YouTube does for Next, Shift+N, an Up next pick and an autoplay advance:
   *  owner 2026-11-19, Back returns to the previous scene and Forward goes on), or the entry is REPLACED when the scene being left is gone
   *  (`replace`: a deleted scene must not come back with Back). The poster of the card goes along in the location state, the page scrolls to the top. */
  const sceneHref = React.useCallback((id: string, askResume: boolean): string => {
    // P8b: while a playlist plays, every address the page writes keeps the playlist, the place, the shuffle seed and Loop.
    if (playlist !== null) return watchHref(id, { list: WATCH_LIST.playlist(playlist.listId), askResume, pos: playlist.rawIndexOf(id), seed: playlist.seed(), loop: playlist.loop() });
    if (searchList !== null) return searchList.hrefOf(id, askResume); // a search list: the words, the place, the sort and the top name stay in the address
    if (listed) return seams.queue.hrefOf?.(id) ?? ""; // Play all of a Stash list: Stash's own queue address
    return watchHref(id, { list: WATCH_LIST.upNext, askResume });
  }, [playlist, searchList, listed, seams]);
  const openScene = React.useCallback((id: string, opts: { readonly poster: string | null; readonly ask: boolean; readonly replace?: boolean }): void => {
    if (listed) seams.queue.pick?.(id); // Stash moves its queue, so the list stays in the address
    else if (opts.replace === true) router.replace(routerPathOf(sceneHref(id, opts.ask)), watchOpenState(opts.poster));
    else router.push(routerPathOf(sceneHref(id, opts.ask)), watchOpenState(opts.poster));
    try { window.scrollTo(0, 0); } catch { /* no scrolling in this environment */ }
  }, [router, sceneHref, listed, seams]);
  const posterOf = (c: SceneCardFields | null): string | null => (c !== null && c.paths && c.paths.screenshot ? c.paths.screenshot : null);
  /** A pick (G-WATCH-037): the card plays now; the resume prompt may ask, as for any card (a list: every video from the beginning). */
  const pickCard = React.useCallback((card: SceneCardFields): void => {
    const c = feed.take(card.id, sceneId);
    if (c === null) return;
    feed.start(c); // the list moves now, with the card in hand
    openScene(c.id, { poster: posterOf(c), ask: !listed && playlist === null && searchList === null });
  }, [feed, sceneId, openScene, playlist, searchList, listed]);
  /** Next (G-WATCH-036) and the end of a scene with autoplay on: the first Up next scene; never the resume prompt. */
  const playNext = React.useCallback((replace = false): boolean => {
    if (seams.queue.next()) return true; // the queue seam (SO-23, piece 4) leads while it has a next scene
    const c = feed.advance(sceneId);
    if (c === null) return false;
    feed.start(c);
    openScene(c.id, { poster: posterOf(c), ask: false, replace });
    return true;
  }, [feed, sceneId, openScene, seams]);
  deletedRef.current = () => playNext(true); // the scene being left is deleted: its entry is replaced
  const playPrevious = React.useCallback((): void => {
    const id = feed.back(sceneId);
    if (id !== null) openScene(id, { poster: posterOf(feed.cardOf(id)), ask: false });
    else seams.queue.previous(); // SO-25: nothing before in this visit: the queue's previous scene (piece 4)
  }, [feed, sceneId, openScene, seams]);
  /** A Next press (button, Shift+N): the first Up next scene plays at once when it is known; else the press is kept (one) and carried out when the list lands. */
  const pressNext = React.useCallback((): void => {
    if (feed.hasNext() || seams.queue.hasNext()) { playNext(); return; }
    feed.queueNext();
  }, [feed, seams, playNext]);
  // The kept press: carried out as soon as a next scene is known (also on the page that mounts for the scene a move led to); never twice.
  React.useEffect(() => {
    if (!upState.queued) return;
    if (feed.hasNext() && feed.takeQueued()) playNext();
  }, [upState, feed, playNext]);
  // A press kept on the first scene's loading frame is dropped when that scene fails to load: nothing may jump past an error the user has not seen.
  React.useEffect(() => {
    if ((load.phase === "error" || load.phase === "notFound") && upState.queued && !upState.started) feed.takeQueued();
  }, [load, upState, feed]);
  // While the page is only a loading frame or an error, Next is this page's own button and key (the controls layer is not there yet).
  const burstStamps = useWatchBurst();
  const pressNextOnFrame = React.useCallback((): void => { if (!loadingNextQuiet(burstStamps)) pressNext(); }, [burstStamps, pressNext]);
  useLoadingNextKey(load.phase !== "ready", pressNextOnFrame);
  const frameNext = (place: "stage" | "state"): React.ReactElement | null => {
    const canNext = feed.hasNext() || seams.queue.hasNext() || feed.endless();
    return canNext ? <WatchLoadingNext place={place} enabled={true} onPress={pressNextOnFrame} /> : null;
  };
  const advanceRef = React.useRef<() => void>(() => undefined);
  advanceRef.current = (): void => { if (w.autoplay.get()) playNext(); };
  const nextUp = upState.stale === true ? null : upNextNextOf(upState.items, upState.playingId);
  const upNextControl: WatchUpNextControl = {
    hasNext: nextUp !== null || seams.queue.hasNext(), hasPrevious: upState.history.length > 0 || seams.queue.hasPrevious(),
    autoplayAvailable: nextUp !== null || seams.queue.hasNext() || upState.loading, autoplay,
    canQueue: nextUp === null && !seams.queue.hasNext() && feed.endless(),
    onToggleAutoplay: () => w.autoplay.set(!w.autoplay.get()), onNext: () => { pressNext(); }, onPrevious: playPrevious,
    onSkipEnds: () => {
      if (trackingRef.current !== null) trackingRef.current.onEvent({ type: "ended" });
      playNext();
    },
  };

  // P5: theater (T and the button), remembered in the plugin's store
  const [theaterOn, setTheaterOn] = React.useState(() => (w.theater !== undefined ? w.theater.get() : false));
  React.useEffect(() => { if (w.theater === undefined) return undefined; setTheaterOn(w.theater.get()); return w.theater.subscribe(setTheaterOn); }, [w]);
  // P1: the stage's rect is remembered just before the choice flips, so the shell can morph the stage from it (not in full screen: the page is frozen there)
  const theaterControl = w.theater !== undefined ? { on: theaterOn, onToggle: () => {
    if (w.theater === undefined) return;
    flipBegin(document.fullscreenElement === null ? document.querySelector<HTMLElement>(".ts-watch__page .ts-watch-stage") : null);
    w.theater.set(!w.theater.get());
  } } : undefined;

  const bus = React.useMemo(() => createWatchBus(), []);
  const onEvent = React.useCallback((e: WatchStageEvent): void => {
    bus.emit(e);
    if (e.type === "position") {
      lastPosRef.current = e.positionSec;
      if (Math.abs(e.positionSec - lastWrittenRef.current) >= WATCH_ADDRESS_STEP_SEC) {
        lastWrittenRef.current = e.positionSec;
        writeSecondToAddress(e.positionSec);
      }
    } else if (e.type === "phase" && e.phase === "paused") {
      const h = handleRef.current;
      if (h !== null && h.positionSec() > 0) { lastWrittenRef.current = h.positionSec(); writeSecondToAddress(h.positionSec()); }
    }
    if (trackingRef.current !== null) trackingRef.current.onEvent(e);
    // The end of the scene (player_screen_upnext.dart:_onEnded): the end writes went out above; with autoplay on the first Up next scene
    // plays at once (no countdown card, no resume prompt); with autoplay off, or nothing next, the scene stays ended ("Play again").
    // P2-F1 (ruling: Loop wins): with Loop on, "ended" (a converted stream reports it before its restart) never moves to the next scene.
    // The address already names another scene (a move to it was made and Stash is still reading it): this video's end moves nothing on, or the list
    // would pass over that scene.
    if (e.type === "ended" && !watchVisitLoop() && !(seams.bridge.loopHandlesEnd?.() ?? false) && (sceneIdOfPath(routerPathOf(window.location.href)) ?? sceneId) === sceneId) advanceRef.current(); // SO-18: a marker loop that reaches the end takes it (the bridge seeks back), before autoplay
  }, [bus, seams, sceneId]);
  const onHandle = React.useCallback((h: WatchStageHandle | null): void => { handleRef.current = h; }, []);
  const getHandle = React.useCallback((): WatchStageHandle | null => handleRef.current, []);

  // W5: the Details panel (the app pauses the video while it is open and plays it again on close if it was playing: player_screen_settings.dart _details)
  const [detailsOpen, setDetailsOpen] = React.useState(false);
  const pausedForDetails = React.useRef(false);
  const openDetails = React.useCallback((): void => {
    const h = handleRef.current;
    // W2-8: the app pauses when `state.playing` is true, which includes buffering (player_screen_settings.dart:80): a buffering video must not play on behind the sheet
    pausedForDetails.current = h !== null && (h.phase() === "playing" || h.phase() === "buffering");
    if (pausedForDetails.current && h !== null) h.pause();
    setDetailsOpen(true);
  }, []);
  const closeDetails = React.useCallback((): void => {
    setDetailsOpen(false);
    if (pausedForDetails.current) { pausedForDetails.current = false; const h = handleRef.current; if (h !== null) h.play(); }
  }, []);
  // R2-3: leaving the page through a link in the panel closes it WITHOUT resuming: the push waits for the panel's history entry to go, and a play() in
  // that gap would sound and show the play-history tracker a "playing" phase for the scene being left. The tracker sees no "playing" after the click.
  // If the leave is cancelled (the panel reopens), openDetails measures the phase again (paused), so the video stays paused and a later normal close does not resume.
  const closeDetailsToLeave = React.useCallback((): void => {
    pausedForDetails.current = false;
    setDetailsOpen(false);
  }, []);

  const goHome = (): void => router.push("/");

  const hrefOfEntity = (kind: "performer" | "studio") => (id: string): string => stashHref(kind, id);
  const openEntity = (kind: "performer" | "studio") => (id: string): void => router.push(routerPathOf(stashHref(kind, id)));
  const openPerformer = (id: string): void => router.push(routerPathOf(stashHref("performer", id)));
  /** Up next while a list plays (PlayAll.tsx): in the page, and in the full screen panel. */
  const playAllUpNext = (state: PlayAllState, panel: boolean): React.ReactElement => {
    const list = state.list;
    const seed = playlist === null ? null : playlist.seed();
    const top = searchList === null ? null : searchList.address.top;
    const name = playlist !== null ? plName ?? ""
      : top !== null && top.name ? resolveText(text(topLineKey(top.kind), { name: top.name }))
        : (listed ? seams.queue.listName?.() : "") || resolveText(webText("webPlayAllScenes"));
    const head = playlist !== null ? {
      name, position: plPlace, total: playlist.total(),
      toggles: {
        loop: playlist.loop(), shuffle: seed !== null,
        onLoop: () => { playlist.setLoop(!playlist.loop()); feed.reread(); writePlaylistToAddress(playlist, sceneId); },
        onShuffle: () => { playlist.setShuffle(playlist.seed() === null, sceneId); feed.reread(); writePlaylistToAddress(playlist, sceneId); },
      },
    } : { name, position: null, total: null, toggles: null }; // a search or Stash list: PlayAll.tsx counts its ids
    const hrefOfRow = (e: PlayAllEntry): string => {
      if (playlist !== null) return watchHref(e.id, { list: WATCH_LIST.playlist(playlist.listId), askResume: false, pos: e.pos, seed: playlist.seed(), loop: playlist.loop() });
      if (searchList !== null) return searchListHref(e.id, searchList.address, e.pos, false);
      return sceneHref(e.id, false);
    };
    const onRow = (e: PlayAllEntry, shown: number, poster: string | null): void => {
      (playlist !== null ? playlist : searchList !== null ? searchList.source : null)?.jump(e.id, e.pos, shown);
      feed.jumpTo(e.id);
      openScene(e.id, { poster, ask: false });
    };
    const suggestionHref = (c: SceneCardFields): string => watchHref(c.id, { list: WATCH_LIST.upNext, askResume: true });
    // A suggestion opens like any other video: a new entry without the list (Back returns to the list's video and its list).
    const pickSuggestion = (c: SceneCardFields): void => {
      feed.dropQueued(); // a Next kept while a pressed row loads belongs to the list
      router.push(routerPathOf(suggestionHref(c)), watchOpenState(posterOf(c)));
      try { window.scrollTo(0, 0); } catch { /* no scrolling in this environment */ }
    };
    return (
      <PlayAllUpNext panel={panel} split={!panel} list={list} seed={seed} first={playlist === null ? null : playlist.firstId()} gone={sceneGone} head={head}
        playingId={sceneId} state={upState} onRetryNext={() => feed.retry()} hrefOfNext={(c) => sceneHref(c.id, true)} onPickNext={pickCard}
        suggestions={state.suggestions} hrefOfSuggestion={suggestionHref} onPickSuggestion={pickSuggestion}
        hrefOfRow={hrefOfRow} onRow={onRow} onOpenPerformer={openPerformer} open={state.open} onToggle={state.toggle} />
    );
  };
  const upNext = (
    <WatchUpNext sceneId={sceneId} list={query.list} bare={playAll !== null}>
      {seams.queue.block({ sceneId })}
      {playAll !== null ? playAllUpNext(playAll, false) : <UpNextList feed={feed} hrefOf={(c) => sceneHref(c.id, true)} onPick={pickCard} split={true} onOpenPerformer={openPerformer} />}
    </WatchUpNext>
  );

  if (load.phase === "loading") {
    // The card's picture shows at once when the opener passed it; else the stage's skeleton. The title block, the performer row and the
    // Up next column keep the sizes of the real ones, so nothing jumps when the detail lands (the performer row only when the last
    // scene seen had performers: a first scene assumes them).
    const cardPoster = w.services.stash.mediaUrl(posterFromCard);
    // MF1 (W-12): the loading shell has the form and box the loaded page will have: the same function (computeWatchLayout) decides, from the window and the
    // theater choice only (every video gets the 16:9 box, owner 2026-11-16), so the form never changes when the scene lands.
    return (
      <WatchShell attrs={theaterOn
        ? { role: "status", "aria-label": resolveText(text("sceneLoading")), "data-testid": "watch-loading", "data-theater": "true" }
        : { role: "status", "aria-label": resolveText(text("sceneLoading")), "data-testid": "watch-loading" }}
        main={(
          <React.Fragment>
            <div className="ts-watch-stage-wrap"><div className="ts-watch-stage">
              {cardPoster !== null ? <img className="ts-watch-video" src={cardPoster} alt="" data-testid="watch-loading-poster" /> : <Skeleton shape="block" />}
              {frameNext("stage")}
            </div></div>
            <div className="ts-watch__info">
              <WatchFactsSkeleton />
              {performersLast ? (
                <div className="ts-watch__row ts-watch__row--skeleton" data-testid="watch-row-skeleton">
                  <Skeleton shape="circle" size="var(--ts-avatar-md)" /><Skeleton shape="text" />
                </div>
              ) : null}
            </div>
          </React.Fragment>
        )}
        side={upNext} />
    );
  }
  if (load.phase === "notFound") {
    return (
      <div className="ts-watch__state" data-testid="watch-not-found">
        <StateBlock kind="empty" title={text("sceneNotFoundTitle")} body={text("sceneNotFoundBody")}
          action={{ text: text("navHome"), onPress: goHome }} />
      </div>
    );
  }
  if (load.phase === "error") {
    return (
      <div className="ts-watch__state" data-testid="watch-error">
        <StateBlock kind={offlineFail ? "offline" : "error"} title={text("sceneErrorTitle")} body={text(offlineFail ? "homeErrorBody" : "sceneErrorBody")} error={load.error}
          action={{ text: text("playerRetry"), onPress: () => setAttempt((n) => n + 1) }} />
        {frameNext("state")}
      </div>
    );
  }
  const start = decideStart(query, load.scene, undefined, undefined, arrivedByHistory.current);
  const captions = watchCaptionTracks(load.detail, w.services.stash.mediaUrl);
  const st = w.services.screenSettings.get();
  const detail = editor.apply(load.detail);
  const performers = detail.performers ?? [];
  performersLast = performers.length > 0;
  return (
    <WatchEditContext.Provider value={editor}>
      <WatchShell attrs={theaterOn ? { "data-testid": "watch-page", "data-theater": "true" } : { "data-testid": "watch-page" }}
        main={(
          <React.Fragment>
            <WatchStage key={load.scene.id} scene={load.scene} startSec={start.startSec} captions={captions} nativeControls={false}
              posterUrl={w.services.stash.mediaUrl(posterFromCard) ?? load.scene.posterUrl} sound={w.sound} onEvent={onEvent} onHandle={onHandle}
              refreshScene={() => w.services.stash.sceneDetail(sceneId).then((r) => (r.ok && r.value !== null ? playableSceneOf(r.value, canPlayType, w.services.stash.mediaUrl) : null), () => null)}>
              <WatchControls getHandle={getHandle} bus={bus} sound={w.sound} durationSec={load.scene.durationSec} hasCaptions={captions.length > 0}
                skipForwardSec={st.skipForwardSeconds} skipBackSec={st.skipBackSeconds} upNext={upNextControl} theater={theaterControl} markers={detail.scene_markers}
                frameRate={detail.files.length > 0 ? detail.files[0].frame_rate : null} toasts={w.services.toasts}
                captionLanguage={captions.length > 0 ? captions[0].language : undefined}
                rowExtra={seams.controlRowExtra()}
                upNextPanel={playAll !== null ? playAllUpNext(playAll, true) : <UpNextList feed={feed} hrefOf={(c) => sceneHref(c.id, true)} onPick={pickCard} onOpenPerformer={openPerformer} />}
                topBar={(
                  <WatchTopBar title={watchTitleOf(detail)} subtitle={watchTopSubtitleOf(detail)} studio={detail.studio ? { id: detail.studio.id, name: detail.studio.name } : null} actions={(
                    <React.Fragment>
                      <WatchLike key={detail.id} detail={detail} likes={w.services.likes ?? null} testId="watch-top-like" />
                      <OCount sceneId={detail.id} count={detail.o_counter ?? 0} gql={w.services.gql} toasts={w.services.toasts ?? null} />
                    </React.Fragment>
                  )} />
                )}
                sprite={detail.paths && detail.paths.vtt && detail.paths.sprite ? { vttUrl: w.services.stash.mediaUrl(detail.paths.vtt) ?? "", spriteUrl: w.services.stash.mediaUrl(detail.paths.sprite) ?? "" } : null} />
            </WatchStage>
            <div className="ts-watch__info">
              <WatchFacts title={watchTitleOf(detail)} studio={detail.studio !== null ? { id: detail.studio.id, name: detail.studio.name } : null}
                tail={watchFactTailOf(detail)} studioHref={hrefOfEntity("studio")} onOpenStudio={openEntity("studio")} />
              <WatchPerformerRow performers={performers} imageOf={(p) => w.services.stash.mediaUrl(p.image_path)}
                hrefOf={hrefOfEntity("performer")} onOpen={openEntity("performer")} addSlot={<SceneAddChip kind="performer" />}
                actions={<WatchActionRow key={detail.id} detail={detail} likes={w.services.likes ?? null} gql={w.services.gql} toasts={w.services.toasts ?? null} onDetails={openDetails}
                  scenePage={{ getPositionSec: () => (handleRef.current !== null ? handleRef.current.positionSec() : null), onGo: (path) => router.push(path) }} />} />
              <DescriptionSlot panelOpen={detailsOpen} onPanelDismiss={closeDetails} onPanelLeaveDismiss={closeDetailsToLeave} detail={detail} hrefOf={(k, id) => stashHref(k, id)} onOpen={(k, id) => router.push(routerPathOf(stashHref(k, id)))}
                onSeek={(sec) => { const h = handleRef.current; if (h !== null) h.seek(sec); }} />
              {seams.panel.slot({ sceneId })}
            </div>
          </React.Fragment>
        )}
        side={upNext} />
      {w.services.toasts !== undefined ? <ScreenToast host={w.services.toasts} /> : null}
    </WatchEditContext.Provider>
  );
}

/** What an opener hands over in the router's location state: the card's picture. */
export function watchOpenerOf(state: unknown): { readonly poster: string | null } {
  const st = state as { [WATCH_POSTER_STATE]?: string } | undefined | null;
  return { poster: st && typeof st[WATCH_POSTER_STATE] === "string" ? st[WATCH_POSTER_STATE] as string : null };
}

export interface WatchSceneProps {
  readonly sceneId: string;
  /** The address's query as the page reads it (once per scene: the caller memoizes it per scene id). */
  readonly query: WatchQuery;
  readonly poster: string | null;
  readonly seams: Seams;
}

/** The page of one visit: the frame, the Up next feed that lives for the visit (the page remounts for each scene, the list and the played scenes
 *  stay) and the page of the scene. Fed by its caller (the route's screen below, or the takeover of Stash's scene route). */
export function WatchScene(props: WatchSceneProps): React.ReactElement {
  const { sceneId, query, poster, seams } = props;
  // P8b: a playlist address (list=playlist:<id>, with pos, seed, loop) makes Up next the playlist; any other address keeps For you. The source is made
  // once per playlist: a move inside the playlist keeps the same id, so the visit goes on; another playlist (or none) starts a new feed.
  const listId = playlistIdOfList(query.list);
  const playlist = React.useMemo(
    () => (listId === null ? null : playlistUpNextSource(watchServices().services.gql, listId, parsePlaylistQuery(window.location.search))),
    [listId]);
  // Stage 1 of the search results page: `list=search:<words>` with `pos` (Play all) makes Up next the search results in the shown order.
  const searchList = React.useMemo(
    () => (playlist !== null ? null : searchListUpNextOf(watchServices().services.gql, window.location.search)),
    [playlist, query.list]); // eslint-disable-line react-hooks/exhaustive-deps
  // Play all of a Stash list: the list itself (src/sceneopen/queue.ts).
  const fromStash = seams.queue.listed?.() === true;
  const stashList = React.useMemo(() => (playlist !== null || searchList !== null || !fromStash ? null : seams.queue.listSource?.() ?? null), [playlist, searchList, seams, fromStash]);
  const feed = React.useMemo(() => new UpNextFeed(playlist !== null ? playlist : searchList !== null ? searchList.source : stashList ?? forYouUpNextSource(watchServices().services.forYou)), [playlist, searchList, stashList]);
  React.useEffect(() => () => feed.dispose(), [feed]);
  // Play all with suggestions: only while a list plays (a saved playlist, a search list, Stash's Play).
  const listSource = React.useMemo(() => {
    const gql = watchServices().services.gql;
    if (playlist !== null) {
      return new PlayAllList((seed) => readSceneIds(gql, { sort: seed === null ? "group_scene_number" : "random_" + String(Math.trunc(seed)), direction: "ASC" }, sceneFilterOf(playlist.listId), true));
    }
    if (searchList !== null) return new PlayAllList(() => searchListIds(gql, searchList.address));
    const read = stashList === null ? null : seams.queue.listRead?.() ?? null;
    return read === null ? null : new PlayAllList(read);
  }, [playlist, searchList, stashList, seams]);
  const suggestions = React.useMemo(() => {
    if (listSource === null) return null;
    const count = (): Promise<number | null> => watchServices().services.gql.request("CountScenes", { filter: { page: 1, per_page: 1 }, scene_filter: {} })
      .then((r) => (r.ok ? r.value.findScenes.count : null));
    return new UpNextFeed(suggestionsSource(forYouUpNextSource(watchServices().services.forYou), () => listSource.read(null), count));
  }, [listSource]);
  React.useEffect(() => () => suggestions?.dispose(), [suggestions]);
  const [openFor, setOpenFor] = React.useState<PlayAllList | null>(null); // closed at the start of every list
  const playAll = listSource === null || suggestions === null ? null
    : { list: listSource, suggestions, open: openFor === listSource, toggle: () => setOpenFor((o) => (o === listSource ? null : listSource)) };
  const burst = React.useMemo(() => newWatchBurst(), []); // the Next / Previous / Up next burst stamps outlive the page's remount for each scene
  React.useEffect(() => () => { resetWatchVisitRate(); resetWatchVisitLoop(); }, []); // W2-6: the speed (and P7's loop choice) is kept for the visit; leaving the page ends it
  return (
    <ScreenFrame screen="watch" className="ts-watch">
      <WatchBurstContext.Provider value={burst}>
        {sceneId !== "" ? <WatchPage key={sceneId} sceneId={sceneId} query={query} posterFromCard={poster} feed={feed} seams={seams} playlist={playlist} searchList={searchList} listed={stashList !== null} playAll={playAll} /> : null}
      </WatchBurstContext.Provider>
    </ScreenFrame>
  );
}

export default function Watch(): React.ReactElement {
  const location = useLocation<{ [WATCH_POSTER_STATE]?: string } | undefined>();
  const route = matchRoute(location.pathname);
  const sceneId = route !== null && route.name === "watch" ? route.params.sceneId : "";
  // The address is read once per scene (the page rewrites `t` itself while it plays; that must not reload the video).
  const query = React.useMemo(() => parseWatchQuery(location.search), [sceneId]); // eslint-disable-line react-hooks/exhaustive-deps
  const opener = watchOpenerOf(location.state);
  return <WatchScene sceneId={sceneId} query={query} poster={opener.poster} seams={DEFAULT_SEAMS} />;
}
