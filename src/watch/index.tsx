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
import { createPageVisibility } from "../player/visibility";
import { ensureScreensStylesheet } from "../shell/screenServices";
import { ScreenFrame } from "../shell/ScreenFrame";
import { StateBlock } from "../ui/StateBlock";
import { Skeleton } from "../ui/Skeleton";
import { resolveText, text } from "../ui/text";
import { matchRoute } from "../shell/routes";
import { parseWatchQuery, routerPathOf, watchHref, WATCH_LIST, WATCH_POSTER_STATE } from "./address";
import { sceneIdOfPath } from "../sceneopen/address";
import { DEFAULT_SEAMS } from "../sceneopen/seams";
import type { Seams } from "../sceneopen/seams";
import type { SceneCardFields } from "../core/contract";
import { UpNextFeed, upNextNextOf } from "./upNextFeed";
import { forYouUpNextSource } from "./upNextSource";
import { UpNextList, useUpNextState } from "./UpNextList";
import { stashHref } from "../home/itemOpen";
import { ScreenToast } from "../shell/ScreenToast";
import { WatchShell } from "./Shell";
import { WatchUpNext } from "./UpNext";
import { WatchPerformerRow } from "./PerformerRow";
import { WatchActionRow, WatchLike } from "./ActionRow";
import { OCount } from "./OCount";
import { WatchTopBar, watchTopSubtitleOf } from "./TopBar";
import { resetWatchVisitRate } from "./speed";
import { resetWatchVisitLoop, watchVisitLoop } from "./loop";
import { WatchDescription, WatchDescriptionContext } from "./Description";
import type { WatchDescriptionProps } from "./Description";
import { WatchDetailsPanel } from "./DetailsPanel";
import { shellOverlayHistory } from "../shell/Drawer";
import type { WatchQuery } from "./address";
import { decideStart, setTInSearch } from "./startPosition";
import { WatchStage } from "./Stage";
import type { WatchStageEvent, WatchStageHandle } from "./Stage";
import { WatchFacts, WatchFactsSkeleton, watchFactTailOf, watchTitleOf } from "./Facts";
import { createWatchTracking } from "./tracking";
import type { WatchTracking } from "./tracking";
import { watchServices } from "./services";
import { watchCardSize, watchLoadingSize, watchOpenState, watchSceneSize, watchSizeOfState } from "./shape";
import type { WatchSize } from "./shape";
import { createWatchBus } from "./bus";
import { WatchControls } from "./Controls";
import type { WatchUpNextControl } from "./Controls";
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

function WatchPage(props: { readonly sceneId: string; readonly query: WatchQuery; readonly posterFromCard: string | null; readonly feed: UpNextFeed; readonly openerSize: WatchSize | null; readonly leftSize: { current: WatchSize | null }; readonly seams: Seams }): React.ReactElement {
  const { sceneId, query, posterFromCard, feed, openerSize, leftSize, seams } = props;
  const router = useHistory();
  const w = React.useMemo(() => watchServices(), []);
  const [load, setLoad] = React.useState<Load>({ phase: "loading" });
  const [attempt, setAttempt] = React.useState(0);
  // m2 (W-01): the video's own size, once it reports one (loadedmetadata); the page is keyed per scene, so it starts empty for each scene.
  const [videoSize, setVideoSize] = React.useState<WatchSize | null>(null);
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
      void import("../search/suggest/session").then((m) => m.noteSceneOpened(detail), () => undefined); // SG-01: hands the loaded scene to the recent-scenes list (no read)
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

  // ---- m2 (W-01): "then the video's own size". At loadedmetadata the video's size is compared with the file's; the page takes the video's shape only when it
  // differs by more than 1 % (and then in this same task, before playback starts). Equal shapes: no state change at all, so no extra layout pass. ----
  React.useEffect(() => {
    if (ready === null) return undefined;
    const el = handleRef.current !== null ? handleRef.current.element : null;
    if (el === null) return undefined;
    const check = (): void => {
      const vw = el.videoWidth, vh = el.videoHeight;
      if (!(vw > 0 && vh > 0)) return;
      const file: WatchSize = { width: ready.scene.width, height: ready.scene.height };
      if (watchSceneSize(file, { width: vw, height: vh }) === file) return; // the shapes agree: nothing happens
      setVideoSize((old) => (old !== null && old.width === vw && old.height === vh ? old : { width: vw, height: vh }));
    };
    el.addEventListener("loadedmetadata", check);
    check(); // metadata that arrived before this effect ran
    return () => { el.removeEventListener("loadedmetadata", check); };
  }, [ready]);
  // The bridge seam (SO-15 to SO-18, piece 3): attached to the stage of a ready scene, detached when the scene changes or the page goes.
  React.useEffect(() => {
    if (ready === null || handleRef.current === null) return undefined;
    const off = seams.bridge.attach(handleRef.current, { id: sceneId });
    return typeof off === "function" ? off : undefined;
  }, [ready, sceneId, seams]);
  // the size this scene's page is drawn with, for the loading shell of the NEXT scene (MF1: a form never changes when the scene lands)
  const shownSize: WatchSize | null = ready !== null ? watchSceneSize({ width: ready.scene.width, height: ready.scene.height }, videoSize) : null;
  React.useEffect(() => { if (shownSize !== null && shownSize.width !== null && shownSize.height !== null) leftSize.current = { width: shownSize.width, height: shownSize.height }; });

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
        tracker: w.makeTracker(sceneId, ready.scene.durationSec),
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
  }, [ready, sceneId, w]);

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
  const [autoplay, setAutoplay] = React.useState(() => w.autoplay.get());
  React.useEffect(() => { setAutoplay(w.autoplay.get()); return w.autoplay.subscribe(setAutoplay); }, [w]);
  // The scene's own list: read once its detail is here (a scene the visit moved to was started at the move: nothing happens then).
  React.useEffect(() => { if (load.phase === "ready") feed.start(load.detail); }, [load, feed]);
  /** Opens another video in this page: the entry is REPLACED (the app replaces the player's location, player_screen_controls.dart
   *  _showPlayingLocation), the poster of the card goes along in the location state, the page scrolls to the top. */
  const openScene = React.useCallback((id: string, opts: { readonly poster: string | null; readonly ask: boolean; readonly size?: WatchSize | null }): void => {
    router.replace(routerPathOf(watchHref(id, { list: WATCH_LIST.upNext, askResume: opts.ask })), watchOpenState(opts.poster, opts.size));
    try { window.scrollTo(0, 0); } catch { /* no scrolling in this environment */ }
  }, [router]);
  const posterOf = (c: SceneCardFields | null): string | null => (c !== null && c.paths && c.paths.screenshot ? c.paths.screenshot : null);
  /** A pick (G-WATCH-037): the card plays now; the resume prompt may ask, as for any card. */
  const pickCard = React.useCallback((card: SceneCardFields): void => {
    const c = feed.take(card.id, sceneId);
    if (c === null) return;
    feed.start(c); // the list moves now, with the card in hand
    openScene(c.id, { poster: posterOf(c), ask: true, size: watchCardSize(c) });
  }, [feed, sceneId, openScene]);
  /** Next (G-WATCH-036) and the end of a scene with autoplay on: the first Up next scene; never the resume prompt. */
  const playNext = React.useCallback((): boolean => {
    if (seams.queue.next()) return true; // the queue seam (SO-23, piece 4) leads while it has a next scene
    const c = feed.advance(sceneId);
    if (c === null) return false;
    feed.start(c);
    openScene(c.id, { poster: posterOf(c), ask: false, size: watchCardSize(c) });
    return true;
  }, [feed, sceneId, openScene, seams]);
  const playPrevious = React.useCallback((): void => {
    const id = feed.back(sceneId);
    if (id !== null) openScene(id, { poster: posterOf(feed.cardOf(id)), ask: false, size: watchCardSize(feed.cardOf(id)) });
    else seams.queue.previous(); // SO-25: nothing before in this visit: the queue's previous scene (piece 4)
  }, [feed, sceneId, openScene, seams]);
  const advanceRef = React.useRef<() => void>(() => undefined);
  advanceRef.current = (): void => { if (w.autoplay.get()) playNext(); };
  const nextUp = upNextNextOf(upState.items, upState.playingId);
  const nextCardOf = seams.queue.nextCard() ?? nextUp;
  const upNextControl: WatchUpNextControl = {
    hasNext: nextUp !== null || seams.queue.hasNext(), hasPrevious: upState.history.length > 0 || seams.queue.hasPrevious(),
    // Next's tooltip card (design 2.12): the first Up next scene's picture and title (the queue's first card leads, SO-22)
    nextCard: nextCardOf !== null ? { title: nextCardOf.title !== null && nextCardOf.title.trim() !== "" ? nextCardOf.title : nextCardOf.files.length > 0 ? nextCardOf.files[0].basename : "", pictureUrl: w.services.stash.mediaUrl(posterOf(nextCardOf)) } : undefined,
    autoplayAvailable: nextUp !== null || seams.queue.hasNext() || upState.loading, autoplay,
    onToggleAutoplay: () => w.autoplay.set(!w.autoplay.get()), onNext: () => { playNext(); }, onPrevious: playPrevious,
    onSkipEnds: () => {
      if (trackingRef.current !== null) trackingRef.current.onEvent({ type: "ended" });
      playNext();
    },
  };

  // P5: theater (T and the button), remembered in the plugin's store
  const [theaterOn, setTheaterOn] = React.useState(() => (w.theater !== undefined ? w.theater.get() : false));
  React.useEffect(() => { if (w.theater === undefined) return undefined; setTheaterOn(w.theater.get()); return w.theater.subscribe(setTheaterOn); }, [w]);
  const theaterControl = w.theater !== undefined ? { on: theaterOn, onToggle: () => { if (w.theater !== undefined) w.theater.set(!w.theater.get()); } } : undefined;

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
    if (e.type === "ended" && !watchVisitLoop() && !(seams.bridge.loopHandlesEnd?.() ?? false)) advanceRef.current(); // SO-18: a marker loop that reaches the end takes it (the bridge seeks back), before autoplay
  }, [bus, seams]);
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
  const upNext = (
    <WatchUpNext sceneId={sceneId} list={query.list}>
      {seams.queue.block({ sceneId })}
      <UpNextList feed={feed} hrefOf={(c) => watchHref(c.id, { askResume: true, list: WATCH_LIST.upNext })} onPick={pickCard} split={true}
        onOpenPerformer={(id) => router.push(routerPathOf(stashHref("performer", id)))} />
    </WatchUpNext>
  );

  if (load.phase === "loading") {
    // The card's picture shows at once when the opener passed it; else the stage's skeleton. The title block, the performer row and the
    // Up next column keep the sizes of the real ones, so nothing jumps when the detail lands (the performer row only when the last
    // scene seen had performers: a first scene assumes them).
    const cardPoster = w.services.stash.mediaUrl(posterFromCard);
    // MF1 (W-12): the loading shell has the form and box the loaded page will have: the next scene's file size from its card when the feed has the card,
    // else the size of the scene being left (the CURRENT form stays), else 16:9; and the theater choice. The same function (computeWatchLayout) decides.
    const card = feed.cardOf(sceneId);
    const loadingSize = watchLoadingSize(watchCardSize(card), leftSize.current, openerSize);
    return (
      <WatchShell width={loadingSize.width} height={loadingSize.height} attrs={theaterOn
        ? { role: "status", "aria-label": resolveText(text("sceneLoading")), "data-testid": "watch-loading", "data-theater": "true" }
        : { role: "status", "aria-label": resolveText(text("sceneLoading")), "data-testid": "watch-loading" }}
        main={(
          <React.Fragment>
            <div className="ts-watch-stage-wrap"><div className="ts-watch-stage">
              {cardPoster !== null ? <img className="ts-watch-video" src={cardPoster} alt="" data-testid="watch-loading-poster" /> : <Skeleton shape="block" />}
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
        <StateBlock kind="error" title={text("sceneErrorTitle")} body={text("sceneErrorBody")} error={load.error}
          action={{ text: text("playerRetry"), onPress: () => setAttempt((n) => n + 1) }} />
      </div>
    );
  }
  const start = decideStart(query, load.scene);
  const captions = watchCaptionTracks(load.detail, w.services.stash.mediaUrl);
  const st = w.services.screenSettings.get();
  const detail = load.detail;
  const performers = detail.performers ?? [];
  performersLast = performers.length > 0;
  return (
    <React.Fragment>
      <WatchShell width={shownSize !== null ? shownSize.width : load.scene.width} height={shownSize !== null ? shownSize.height : load.scene.height} attrs={theaterOn ? { "data-testid": "watch-page", "data-theater": "true" } : { "data-testid": "watch-page" }}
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
                upNextPanel={(
                  <UpNextList feed={feed} hrefOf={(c) => watchHref(c.id, { askResume: true, list: WATCH_LIST.upNext })} onPick={pickCard}
                    onOpenPerformer={(id) => router.push(routerPathOf(stashHref("performer", id)))} />
                )}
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
                hrefOf={hrefOfEntity("performer")} onOpen={openEntity("performer")}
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
    </React.Fragment>
  );
}

/** What an opener hands over in the router's location state: the card's picture and the file size for the loading shape. */
export function watchOpenerOf(state: unknown): { readonly poster: string | null; readonly size: WatchSize | null } {
  const st = state as { [WATCH_POSTER_STATE]?: string } | undefined | null;
  return { poster: st && typeof st[WATCH_POSTER_STATE] === "string" ? st[WATCH_POSTER_STATE] as string : null, size: watchSizeOfState(state) };
}

export interface WatchSceneProps {
  readonly sceneId: string;
  /** The address's query as the page reads it (once per scene: the caller memoizes it per scene id). */
  readonly query: WatchQuery;
  readonly poster: string | null;
  readonly openerSize: WatchSize | null;
  readonly seams: Seams;
}

/** The page of one visit: the frame, the Up next feed that lives for the visit (the page remounts for each scene, the list and the played scenes
 *  stay) and the page of the scene. Fed by its caller (the route's screen below, or the takeover of Stash's scene route). */
export function WatchScene(props: WatchSceneProps): React.ReactElement {
  const { sceneId, query, poster, openerSize, seams } = props;
  const feed = React.useMemo(() => new UpNextFeed(forYouUpNextSource(watchServices().services.forYou)), []);
  // the size of the scene the visit just left (MF1): lives with the visit, so the next scene's loading shell keeps the current form while its own size is not known
  const leftSize = React.useRef<WatchSize | null>(null);
  React.useEffect(() => () => feed.dispose(), [feed]);
  React.useEffect(() => () => { resetWatchVisitRate(); resetWatchVisitLoop(); }, []); // W2-6: the speed (and P7's loop choice) is kept for the visit; leaving the page ends it
  return (
    <ScreenFrame screen="watch" className="ts-watch">
      {sceneId !== "" ? <WatchPage key={sceneId} sceneId={sceneId} query={query} posterFromCard={poster} feed={feed} openerSize={openerSize} leftSize={leftSize} seams={seams} /> : null}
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
  return <WatchScene sceneId={sceneId} query={query} poster={opener.poster} openerSize={opener.size} seams={DEFAULT_SEAMS} />;
}
