// FEED PAGER (P1): one video of the pager: loads the scene, plays it with the watch page's shared stage and controls layer, and
// wires play history, the browser tab's title and the hidden-tab pause the way the watch page does (src/watch/index.tsx WatchPage;
// that file's page is not exported, so these small wirings are repeated here, not changed there). The pager keys this component
// on the scene id: a move to another video unmounts it (the final play-history save, the title restored) and mounts the next.
import * as React from "react";
import type { PlayableScene } from "../player/api";
import { playableSceneOf } from "../player/streams";
import type { SceneDetailFields } from "../core/contract";
import type { ToastyError } from "../core/api";
import { createPageVisibility } from "../player/visibility";
import { StateBlock } from "../ui/StateBlock";
import { resolveText, text } from "../ui/text";
import { WatchStage } from "../watch/Stage";
import type { WatchCaptionTrack, WatchStageEvent, WatchStageHandle } from "../watch/Stage";
import { WatchControls } from "../watch/Controls";
import { createWatchBus } from "../watch/bus";
import { createWatchTracking } from "../watch/tracking";
import type { WatchTracking } from "../watch/tracking";
import { watchTitleOf } from "../watch/Facts";
import type { WatchServices } from "../watch/services";
import type { DetailCache } from "./details";
import { OCount } from "../watch/OCount";
import { WatchDetailsPanel } from "../watch/DetailsPanel";
import { routerPathOf } from "../watch/address";
import { stashHref } from "../home/itemOpen";
import { shellOverlayHistory } from "../shell/Drawer";
import { BufferingIndicator } from "../ui/Spinner";
import { useHistory } from "react-router-dom";
import { PagerChrome } from "./Chrome";
import type { PagerNav } from "./Chrome";
import { PagerActions } from "./Actions";
import { PagerChaptersSheet, PagerMoreSheet } from "./Sheets";

/** The longest the page waits for the covering picture before it shows the stage anyway (the watch page's rule). */
const POSTER_WAIT_MS = 500;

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

export function canPlayType(mime: string): "" | "maybe" | "probably" {
  try { return document.createElement("video").canPlayType(mime); } catch { return ""; }
}

function captionTracksOf(detail: SceneDetailFields, mediaUrl: (u: string | null | undefined) => string | null): ReadonlyArray<WatchCaptionTrack> {
  const base = detail.paths && detail.paths.caption ? mediaUrl(detail.paths.caption) : null;
  if (base === null || !detail.captions) return [];
  return detail.captions.map((c) => {
    const u = new URL(base, document.baseURI);
    u.searchParams.set("lang", c.language_code);
    u.searchParams.set("type", c.caption_type);
    return { language: c.language_code, label: c.language_code, url: u.toString() };
  });
}

type Load =
  | { readonly phase: "loading" }
  | { readonly phase: "notFound" }
  | { readonly phase: "error"; readonly error: ToastyError | null }
  | { readonly phase: "ready"; readonly detail: SceneDetailFields; readonly scene: PlayableScene };

export interface PagerVideoProps {
  readonly sceneId: string;
  /** The card's picture (raw path or address): shows at once, then covers the video until its first frame. */
  readonly posterFromCard: string | null;
  /** The title the Feed card had (shown while the scene loads). */
  readonly fallbackTitle: string;
  readonly w: WatchServices;
  readonly details: DetailCache<SceneDetailFields>;
  readonly nav: PagerNav;
  /** The first video of a pager visit: the controls and the chrome are up from the open until 3 s after the first frame (a later video does not flash them). */
  readonly showOnOpen?: boolean;
  /** The page is sliding out (the pager moved on): its video is paused and muted at once and stays so (never two videos playing at once); it is unmounted when the slide ends. */
  readonly frozen?: boolean;
}

/** The pages of the pager that are mounted now, and the tab's title from before the first of them mounted (a leaving page stays mounted for the slide). */
let titleOwners = 0;
let titleBefore = "";

export function PagerVideo(props: PagerVideoProps): React.ReactElement {
  const { sceneId, posterFromCard, fallbackTitle, w, details, nav, showOnOpen = false, frozen = false } = props;
  const [load, setLoad] = React.useState<Load>({ phase: "loading" });
  const [attempt, setAttempt] = React.useState(0);
  const handleRef = React.useRef<WatchStageHandle | null>(null);
  const trackingRef = React.useRef<WatchTracking | null>(null);
  const lastPosRef = React.useRef(0);
  const posterUrl = w.services.stash.mediaUrl(posterFromCard);

  // ---- the scene ----
  React.useEffect(() => {
    let cancelled = false;
    setLoad({ phase: "loading" });
    void details.get(sceneId).then((r) => {
      if (cancelled) return;
      if (!r.ok) { setLoad({ phase: "error", error: r.error }); return; }
      if (r.value === null) { setLoad({ phase: "notFound" }); return; }
      const detail = r.value;
      const scene = playableSceneOf(detail, canPlayType, w.services.stash.mediaUrl);
      void Promise.all([w.soundReady, whenImageReady(posterUrl ?? scene.posterUrl, POSTER_WAIT_MS)]).then(() => {
        if (cancelled) return;
        setLoad({ phase: "ready", detail, scene });
      });
    });
    return () => { cancelled = true; };
  }, [sceneId, attempt, w, details, posterUrl]);

  const ready = load.phase === "ready" ? load : null;

  // ---- the browser tab's title follows the video; the title from before the pager opened comes back when the last page of it unmounts ----
  // (A page that slides out never writes the title, and its unmount restores nothing while the entering page is there: see titleOwners.)
  React.useEffect(() => {
    if (titleOwners === 0) titleBefore = document.title;
    titleOwners += 1;
    return () => { titleOwners -= 1; if (titleOwners === 0) document.title = titleBefore; };
  }, []);
  React.useEffect(() => {
    if (frozen) return;
    const title = ready !== null ? watchTitleOf(ready.detail) : fallbackTitle;
    if (title !== "") document.title = title;
  }, [ready, fallbackTitle, frozen]);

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
      if (handleRef.current !== null && handleRef.current.phase() === "playing") tracking.onEvent({ type: "phase", phase: "playing" });
    });
    return () => {
      cancelled = true;
      trackingRef.current = null;
      if (tracking !== null) tracking.dispose();
    };
  }, [ready, sceneId, w]);

  // ---- a hidden tab pauses the video and a visible one resumes it ----
  React.useEffect(() => {
    const vis = createPageVisibility(document);
    let pausedByUs = false;
    return vis.subscribe((hidden) => {
      const h = handleRef.current;
      if (h === null || frozenRef.current) return;
      if (hidden) {
        if (h.phase() === "playing") { pausedByUs = true; h.pause(); }
      } else if (pausedByUs) {
        pausedByUs = false;
        h.play();
      }
    });
  }, []);

  const frozenRef = React.useRef(frozen);
  frozenRef.current = frozen;
  const freeze = React.useCallback((): void => {
    const h = handleRef.current;
    if (h === null) return;
    h.pause();
    if (h.element !== null) h.element.muted = true;
  }, []);
  React.useEffect(() => { if (frozen) freeze(); }, [frozen, freeze]);
  // A page that left before its stage existed never shows a stage (it would start playing under the next video); the picture stays.
  const stageShownRef = React.useRef(false);
  const bus = React.useMemo(() => createWatchBus(), []);
  // G4: nothing has played yet: the close control stays up (the chrome's head), whatever the controls layer does.
  const [played, setPlayed] = React.useState(false);
  // J2: the retries are used up (or the scene has no stream to play). The app shows no failure text for a video that will not load (D150.3; player_screen_retry.dart
  // _scheduleQuietRetry: past quietRetryLimit it just returns, so the loading look stays and nothing is offered); the stage's own line is hidden in the pager
  // (feedplay.css) and the loading ring stays here instead. Close, Previous and Next keep working (the user is never trapped).
  const [gaveUp, setGaveUp] = React.useState(false);
  // ---- the on-video row's windows: Details (the watch page's panel), Chapters and More (the app pauses the video while one is open and plays it again
  // on close when it was playing: player_screen_settings.dart _details) ----
  const router = useHistory();
  const overlays = React.useMemo(shellOverlayHistory, []);
  const [sheet, setSheet] = React.useState<null | "details" | "chapters" | "more">(null);
  const [sheetPos, setSheetPos] = React.useState(0);
  const sheetRef = React.useRef<null | "details" | "chapters" | "more">(null);
  const pausedForSheet = React.useRef(false);
  const openSheet = React.useCallback((k: "details" | "chapters" | "more"): void => {
    const h = handleRef.current;
    if (sheetRef.current === null) {
      pausedForSheet.current = h !== null && h.phase() === "playing";
      if (pausedForSheet.current && h !== null) h.pause();
    }
    setSheetPos(h !== null ? h.positionSec() : lastPosRef.current);
    sheetRef.current = k;
    setSheet(k);
  }, []);
  const closeSheet = React.useCallback((): void => {
    sheetRef.current = null;
    setSheet(null);
    if (pausedForSheet.current) { pausedForSheet.current = false; const h = handleRef.current; if (h !== null) h.play(); }
  }, []);
  // R2-3: the close for a leave (a link in Details or More): no play() before the push (no sound burst; the play-history tracker sees no "playing"
  // after the click). A cancelled leave leaves the video paused; openSheet measures the phase again on the next open.
  const closeSheetToLeave = React.useCallback((): void => {
    sheetRef.current = null;
    setSheet(null);
    pausedForSheet.current = false;
  }, []);
  const onEvent = React.useCallback((e: WatchStageEvent): void => {
    bus.emit(e);
    if (frozenRef.current && e.type === "phase" && (e.phase === "playing" || e.phase === "buffering")) freeze(); // a video that was still loading when its page left starts no sound under the next one
    if (e.type === "failed" && e.final) setGaveUp(true);
    // T3: setGaveUp(false) is only a guard. After the final failure the stage is stopped and ignores "playing", so it cannot be reached in the pager today;
    // it guards against a later stage that could play again after a final failure (the ring must never stay over playing video).
    if (e.type === "phase" && e.phase === "playing") { setPlayed(true); setGaveUp(false); }
    if (e.type === "position") lastPosRef.current = e.positionSec;
    if (trackingRef.current !== null) trackingRef.current.onEvent(e);
  }, [bus, freeze]);
  const onHandle = React.useCallback((h: WatchStageHandle | null): void => { handleRef.current = h; if (h !== null && frozenRef.current) freeze(); }, [freeze]);
  // The controls of a page that is leaving get no handle: they cannot seek, pause, play or change the speed of the old video.
  const getHandle = React.useCallback((): WatchStageHandle | null => (frozenRef.current ? null : handleRef.current), []);
  // S-24: "Try again" reads the scene again (a fresh read, not the cache: v0.32.0's signed stream addresses expire) before any stream request.
  const refreshScene = React.useCallback((): Promise<PlayableScene | null> => w.services.stash.sceneDetail(sceneId).then(
    (r) => (r.ok && r.value !== null ? playableSceneOf(r.value, canPlayType, w.services.stash.mediaUrl) : null), () => null), [w, sceneId]);

  if (load.phase === "ready" && frozen && !stageShownRef.current) {
    return (
      <div className="ts-feedplay__video is-loading" data-testid="feedplay-loading" data-scene={sceneId}>
        {posterUrl !== null ? <img className="ts-feedplay__poster" src={posterUrl} alt="" draggable={false} data-testid="feedplay-loading-poster" /> : null}
        <PagerChrome title={fallbackTitle} sub="" nav={nav} follow={false} unplayed actions={<PagerActions like={nav.like} oCount={null} />} />
      </div>
    );
  }
  if (load.phase === "ready") {
    stageShownRef.current = true;
    const { detail, scene } = load;
    const captions = captionTracksOf(detail, w.services.stash.mediaUrl);
    const st = w.services.screenSettings.get();
    const markers = detail.scene_markers ?? [];
    const sub = [detail.studio !== null ? detail.studio.name : "", ...detail.performers.map((p) => p.name)].filter((s) => s !== "").join(" · ");
    return (
      <div className="ts-feedplay__video" data-testid="feedplay-video" data-scene={sceneId}>
        <WatchStage key={scene.id} scene={scene} startSec={0} captions={captions} nativeControls={false}
          posterUrl={posterUrl ?? scene.posterUrl} sound={w.sound} onEvent={onEvent} onHandle={onHandle} refreshScene={refreshScene}>
          <WatchControls getHandle={getHandle} bus={bus} sound={w.sound} durationSec={scene.durationSec} hasCaptions={captions.length > 0}
            skipForwardSec={st.skipForwardSeconds} skipBackSec={st.skipBackSeconds} pager showOnOpen={showOnOpen} leaving={frozen} />
          {gaveUp ? <BufferingIndicator shown kind="buffering" /> : null}
          <PagerChrome title={watchTitleOf(detail)} sub={sub} studio={detail.studio !== null ? { id: detail.studio.id, name: detail.studio.name } : null} nav={nav} follow unplayed={!played}
            actions={(
              <PagerActions like={nav.like}
                oCount={<OCount sceneId={sceneId} count={detail.o_counter ?? 0} gql={w.services.gql} toasts={w.services.toasts ?? null}
                  onCount={(n) => { (detail as { o_counter?: number | null }).o_counter = n; /* H5: the detail cache hands this same object to a later visit of the scene */ }} />}
                scene={{ hasChapters: markers.length > 0, onChapters: () => openSheet("chapters"), onDetails: () => openSheet("details"), onMore: () => openSheet("more") }} />
            )} />
        </WatchStage>
        <WatchDetailsPanel open={sheet === "details"} onDismiss={closeSheet} onLeaveDismiss={closeSheetToLeave} overlays={overlays} detail={detail}
          hrefOf={(k, id) => stashHref(k, id)} onOpen={(k, id) => router.push(routerPathOf(stashHref(k, id)))}
          onSeek={(sec) => { const h = handleRef.current; if (h !== null) h.seek(sec); }} />
        <PagerChaptersSheet open={sheet === "chapters"} markers={markers} positionSec={sheetPos} mediaUrl={w.services.stash.mediaUrl} overlays={overlays}
          onSeek={(sec) => { const h = handleRef.current; if (h !== null) h.seek(sec); }} onDismiss={closeSheet} />
        <PagerMoreSheet open={sheet === "more"} markerCount={markers.length} overlays={overlays} onDismiss={closeSheet} onLeaveDismiss={closeSheetToLeave}
          onMarkers={() => openSheet("chapters")} onDetails={() => openSheet("details")}
          scenePage={{ sceneId, getPositionSec: () => (handleRef.current !== null ? handleRef.current.positionSec() : lastPosRef.current), onGo: (path) => router.push(path) }} />
      </div>
    );
  }
  if (load.phase === "loading") {
    return (
      <div className="ts-feedplay__video is-loading" role="status" aria-label={resolveText(text("sceneLoading"))} data-testid="feedplay-loading" data-scene={sceneId}>
        {posterUrl !== null ? <img className="ts-feedplay__poster" src={posterUrl} alt="" draggable={false} data-testid="feedplay-loading-poster" /> : null}
        <PagerChrome title={fallbackTitle} sub="" nav={nav} follow={!showOnOpen} unplayed actions={<PagerActions like={nav.like} oCount={null} />} />
      </div>
    );
  }
  const goBack = (): void => nav.onClose();
  return (
    <div className="ts-feedplay__video is-state" data-testid={load.phase === "notFound" ? "feedplay-not-found" : "feedplay-error"} data-scene={sceneId}>
      {load.phase === "notFound" ? (
        <StateBlock kind="empty" title={text("sceneNotFoundTitle")} body={text("sceneNotFoundBody")} action={{ text: text("scenePlayerClose"), onPress: goBack }} />
      ) : (
        <StateBlock kind="error" title={text("sceneErrorTitle")} body={text("sceneErrorBody")} error={load.error}
          action={{ text: text("playerRetry"), onPress: () => setAttempt((n) => n + 1) }} />
      )}
      <PagerChrome title={fallbackTitle} sub="" nav={nav} follow={!showOnOpen} unplayed actions={<PagerActions like={nav.like} oCount={null} />} />
    </div>
  );
}
