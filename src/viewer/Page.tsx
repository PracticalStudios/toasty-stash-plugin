/**
 * IV-08 Page.tsx: ONE page of the image viewer (component C-IV02), drawn from one image entry.
 *
 * Port of the app's lib/features/image/ui/viewer_page.dart (ViewerPage, 1-383), viewer_image.dart (ViewerImage, 1-303) and
 * viewer_open_stand_in.dart (ViewerOpenStandIn), with PLAN-GALLERY IV-019..IV-052 as the plugin changed them. Styles:
 * src/ui/viewer/iv-08.css (prefix ts-iv8). The page has NO ground of its own: the viewer's layer paints the look's own wall.
 *
 * WHAT IT DRAWS, in this order (each layer is its own <img>, so each claims its own picture):
 *   1. the STAND-IN (`standIn`, only the first page of a card-opened viewer): the tapped card's picture, same URL, already in
 *      the browser's cache, drawn in the photo's fitted rectangle (the photo's own ratio; cover inside that rectangle, as the
 *      app) so the layer's first frame is never the bare ground (IV-019). Dropped when the full photo has faded in (260 ms +
 *      50 ms), the page stops being the current one, the photo is zoomed (`zoomed`) or a clip reports an event (IV-020);
 *   2. the placeholder while there is no thumbnail and no full photo (a card with no file shows its thumbnail, or this
 *      placeholder, and no text: IV-050);
 *   3. the THUMBNAIL (no fade), then 4. the FULL picture fading in over it, --ts-dur-image-fade (260 ms) on the sheet
 *      curve; a picture already decoded when its element is made (the preloader's work) shows at once with no fade; reduced
 *      motion: instant (IV-048, the app's `sync` frame);
 *   5. the SPINNER gate: shown only once nothing has painted for 0.3 s, then kept at least 0.5 s (the kit's Spinner, IV-051),
 *      never over a photo that lands, and never for a card with no file.
 * A page whose card is not read yet (`entry` null) and a page whose read failed (`pageFailed`) show the spinner only.
 *
 * NO FAILURE LOOK (D144 / D150; IV-050..IV-052; the app draws no failure text, no Retry and no toast): a picture that cannot
 * be loaded keeps the loading look and is asked for again quietly, 1, 2, 4, 8, 16, 30 s, the last wait repeating (the card
 * picture's own back-off, src/ui/Picture.tsx backoffMs). `onFail` tells the owner once per failure streak. A click on a page
 * that is failing (a picture or a list page) asks again AT ONCE (IV-055; the click still reaches whatever listens above).
 *
 * ROTATION (IV-048): the photo is fitted as the turned photo (odd quarter turns fit the turned size) and turned about the
 * window's centre, --ts-dur-state (240 ms) on the emphasized curve, always forward; a different entry starts at its turns with
 * no animation. The page applies the optional `transform` (the zoom layer's translate + scale, IV-09; the active page only).
 *
 * A VIDEO card (`entry.isVideo`) shows its thumbnail as the poster; the current page plays through Clip.tsx (needs `sound` and
 * `platform`; without them the poster stays). Neighbours never get a video element.
 *
 * REPORTS (props): onLoad(id) the full picture (or the clip's poster-less first frame) is shown; onFail(id) it could not be
 * loaded (once per streak); onSettled(id) the page's picture is final (the full picture has faded in and the stand-in is
 * gone); onFit(fit, viewport) the turned photo's fitted size and the window size (the zoom layer's inputs), active page only.
 *
 * Cost: 2 <img> (+1 stand-in on the first page), one ResizeObserver, no per-frame work; the decode of a picture is the browser's.
 */
import * as React from "react";
import type { Platform } from "../core/api";
import type { GalleryImageItem } from "../gallery/types";
import type { SoundState } from "../player/api";
import { backoffMs } from "../ui/Picture";
import { Spinner } from "../ui/Spinner";
import { text } from "../ui/text";
import { Clip } from "./Clip";
import type { ViewerClipEvent } from "./Clip";
import { fitted } from "./zoomMath";
import { PUSH_MEASURE_EVENT } from "./pushFlight";
import type { Size, Transform } from "./zoomMath";

/** The full picture's fade (--ts-dur-image-fade) and the extra wait before the stand-in goes (IV-019). */
export const PAGE_FADE_MS = 260;
export const PAGE_STAND_IN_EXTRA_MS = 50;

export interface ViewerPageProps {
  /** The page's image, or null while its page of the list is being read. */
  readonly entry: GalleryImageItem | null;
  /** True for the page on screen: only it zooms, plays a clip, asks at high priority and reports `onFit`. */
  readonly active: boolean;
  /** Quarter turns clockwise (any integer; reduced modulo 4). Default 0. */
  readonly turns?: number;
  /** The zoom layer's transform (scale about the window's centre, then offset), applied to the active page only. */
  readonly transform?: Transform;
  /** The read of this page's list page failed: the spinner stays and a click reads again at once (`onRetryPage`). */
  readonly pageFailed?: boolean;
  readonly onRetryPage?: () => void;
  /** The tapped card's picture URL (first page of a card-opened viewer only; null / absent: no stand-in). */
  readonly standIn?: string | null;
  /** The photo is zoomed: the stand-in goes. */
  readonly zoomed?: boolean;
  /** The picture's accessible name (the pager's "Image n of total: title"); default: the title or the file name. */
  readonly alt?: string;
  readonly onLoad?: (id: string) => void;
  readonly onFail?: (id: string) => void;
  readonly onSettled?: (id: string) => void;
  readonly onFit?: (fit: Size, viewport: Size) => void;
  /** A video card plays (active page only): needs the plugin's sound state and platform. */
  readonly loop?: boolean;
  readonly onClip?: (id: string, e: ViewerClipEvent) => void;
  readonly sound?: SoundState;
  readonly platform?: Platform;
}

function prefersReducedMotion(): boolean {
  try {
    return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/** The window size of the page's element, kept up to date (null until measured). */
function useViewport(ref: React.RefObject<HTMLElement>): Size | null {
  const [size, setSize] = React.useState<Size | null>(null);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return undefined;
    const read = (): void => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      setSize((s) => (s !== null && s.width === w && s.height === h ? s : { width: w, height: h }));
    };
    read();
    // L2: the layer asks for an at-once read (PUSH_MEASURE_EVENT) when the details pane changes the stage's width, so the photo has its new size in the
    // same frame as the stage (the ResizeObserver below would deliver it a frame later and the push flight could not start from a true rect).
    el.addEventListener(PUSH_MEASURE_EVENT, read);
    if (typeof ResizeObserver === "undefined") return () => el.removeEventListener(PUSH_MEASURE_EVENT, read);
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => { ro.disconnect(); el.removeEventListener(PUSH_MEASURE_EVENT, read); };
  }, [ref]);
  return size;
}

type LayerRole = "thumb" | "full";

interface LayerProps {
  readonly url: string;
  readonly role: LayerRole;
  readonly alt: string;
  readonly priority: "high" | "auto";
  /** The first frame: `sync` true when the picture was already complete (no fade). */
  readonly onShown: (sync: boolean) => void;
  /** The layer failed (true) or loaded again (false). */
  readonly onFailing: (failing: boolean) => void;
  /** Bumps to ask again at once (a click on a failing page). */
  readonly retryNow: number;
  /** False: this page is not the active one; its quiet retries stop (and run once at once when it is active again). */
  readonly active: boolean;
}

/** One picture layer: asks again quietly after a failure, tells the page when it shows. Keyed by URL by its caller. */
function Layer(props: LayerProps): React.ReactElement {
  const { url, role, onShown, onFailing } = props;
  const [attempt, setAttempt] = React.useState(0);
  const [failing, setFailing] = React.useState(false);
  const [shown, setShown] = React.useState(false);
  const [sync, setSync] = React.useState(false);
  const tries = React.useRef(0);
  const shownRef = React.useRef(false);
  const onShownRef = React.useRef(onShown);
  onShownRef.current = onShown;
  const onFailingRef = React.useRef(onFailing);
  onFailingRef.current = onFailing;

  React.useEffect(() => {
    if (!failing || !props.active) return undefined;
    const id = window.setTimeout(() => { tries.current += 1; setFailing(false); setAttempt((a) => a + 1); }, backoffMs(tries.current));
    return () => window.clearTimeout(id);
  }, [failing, attempt, props.active]);

  const wasActive = React.useRef(props.active);
  React.useEffect(() => {
    const was = wasActive.current;
    wasActive.current = props.active;
    if (!was && props.active && failing) { setFailing(false); setAttempt((a) => a + 1); }
  }, [props.active, failing]);

  const seen = React.useRef(props.retryNow);
  React.useEffect(() => {
    if (seen.current === props.retryNow) return;
    seen.current = props.retryNow;
    if (failing) { setFailing(false); setAttempt((a) => a + 1); }
  }, [props.retryNow, failing]);

  const show = React.useCallback((isSync: boolean): void => {
    if (shownRef.current) return;
    shownRef.current = true;
    tries.current = 0;
    setSync(isSync);
    setShown(true);
    onFailingRef.current(false);
    onShownRef.current(isSync);
  }, []);

  const imgRef = React.useCallback((el: HTMLImageElement | null) => {
    // Already in the browser's cache (the preloader's decode-ahead, the card's own picture): the first frame, no fade.
    if (el !== null && el.complete && el.naturalWidth > 0) show(true);
  }, [show]);

  const onLoad = (e: React.SyntheticEvent<HTMLImageElement>): void => {
    const el = e.currentTarget;
    // The fade starts when the picture is decoded, so it never stutters on the decode.
    if (typeof el.decode === "function") el.decode().then(() => show(false), () => show(false));
    else show(false);
  };
  const onError = (): void => {
    shownRef.current = false;
    setShown(false);
    setFailing(true);
    onFailingRef.current(true);
  };

  const extra: Record<string, string> = props.priority === "high" ? { fetchpriority: "high" } : {};
  if (failing) return <React.Fragment />;
  return (
    <img
      key={attempt}
      ref={imgRef}
      className={"ts-iv8__" + role}
      src={url}
      alt={role === "full" ? props.alt : ""}
      aria-hidden={role === "full" ? undefined : true}
      draggable={false}
      decoding="async"
      data-shown={shown ? "true" : "false"}
      data-sync={sync ? "true" : "false"}
      onLoad={onLoad}
      onError={onError}
      {...extra}
    />
  );
}

/** The loading page: its card is not read yet (or the read failed): the spinner only. */
function PendingPage(props: ViewerPageProps): React.ReactElement {
  const failed = props.pageFailed === true;
  return (
    <div
      className="ts-iv8"
      data-component="C-IV02"
      data-active={props.active ? "true" : "false"}
      data-state={failed ? "failing" : "loading"}
      onClick={failed && props.onRetryPage ? props.onRetryPage : undefined}
    >
      <div className="ts-iv8__spin"><Spinner label={text("imageLoadingSemantic")} /></div>
    </div>
  );
}

/** Quarter turns as the angle drawn: always forward; a new entry starts at its own turns (no animation). */
function useAngle(turns: number, id: string, measured: boolean): { readonly angle: number; readonly instant: boolean } {
  const norm = ((Math.trunc(turns) % 4) + 4) % 4;
  const st = React.useRef({ id, turns: norm, angle: norm * 90, instant: true });
  const s = st.current;
  if (s.id !== id) {
    s.id = id; s.turns = norm; s.angle = norm * 90; s.instant = true;
  } else if (norm !== s.turns) {
    s.angle += ((norm - s.turns + 4) % 4) * 90;
    s.turns = norm;
    s.instant = false;
  }
  const instant = s.instant;
  // cleared only once the window size is known: the render that measures it must still read the flag as instant
  React.useEffect(() => { if (measured) st.current.instant = false; });
  return { angle: s.angle, instant };
}

function PageBody(props: ViewerPageProps & { readonly entry: GalleryImageItem }): React.ReactElement {
  const { entry, active } = props;
  const root = React.useRef<HTMLDivElement>(null);
  const viewport = useViewport(root);
  const reduced = prefersReducedMotion();
  const turns = props.turns ?? 0;
  const { angle, instant } = useAngle(turns, entry.id, viewport !== null);
  const odd = (((Math.trunc(turns) % 4) + 4) % 4) % 2 === 1;

  const thumbUrl = entry.thumbnailUrl !== null && entry.thumbnailUrl !== "" ? entry.thumbnailUrl : null;
  const fullUrl = !entry.isVideo && entry.imageUrl !== null && entry.imageUrl !== "" ? entry.imageUrl : null;

  const [thumbShown, setThumbShown] = React.useState(false);
  const [fullShown, setFullShown] = React.useState(false);
  const [thumbFailing, setThumbFailing] = React.useState(false);
  const [fullFailing, setFullFailing] = React.useState(false);
  const [standGone, setStandGone] = React.useState(false);
  const [retryNow, setRetryNow] = React.useState(0);
  const failedTold = React.useRef(false);
  const settleTimer = React.useRef<number | null>(null);

  const cbs = React.useRef(props);
  cbs.current = props;

  const onFullShown = React.useCallback((sync: boolean): void => {
    setFullShown(true);
    failedTold.current = false;
    cbs.current.onLoad?.(entry.id);
    const wait = sync || prefersReducedMotion() ? 0 : PAGE_FADE_MS + PAGE_STAND_IN_EXTRA_MS;
    settleTimer.current = window.setTimeout(() => {
      settleTimer.current = null;
      setStandGone(true);
      cbs.current.onSettled?.(entry.id);
    }, wait);
  }, [entry.id]);
  React.useEffect(() => () => { if (settleTimer.current !== null) window.clearTimeout(settleTimer.current); }, []);
  const onFullFailing = React.useCallback((failing: boolean): void => {
    setFullFailing(failing);
    if (failing && !failedTold.current) {
      failedTold.current = true;
      cbs.current.onFail?.(entry.id);
    }
  }, [entry.id]);

  // A card with no file (and a clip, whose poster is the thumbnail) settles on its thumbnail or the placeholder.
  const standIn = props.standIn !== undefined && props.standIn !== null && props.standIn !== "" ? props.standIn : null;
  const showStand = standIn !== null && active && !standGone && props.zoomed !== true;

  const failing = fullFailing || thumbFailing;
  const nothingShown = !thumbShown && !fullShown && !showStand && (thumbUrl === null || thumbFailing || fullFailing);
  const spin = fullUrl !== null ? nothingShown : entry.isVideo ? !thumbShown && !showStand : false;

  const sized = entry.width !== null && entry.height !== null && entry.width > 0 && entry.height > 0;
  const flipped: Size | null = viewport === null ? null : odd ? { width: viewport.height, height: viewport.width } : viewport;
  const fit: Size | null = flipped === null ? null : sized ? fitted({ width: entry.width as number, height: entry.height as number }, flipped) : flipped;
  const screenFit: Size | null = viewport === null || fit === null ? null : odd ? { width: fit.height, height: fit.width } : fit;

  React.useEffect(() => {
    if (active && screenFit !== null && viewport !== null) cbs.current.onFit?.(screenFit, viewport);
  }, [active, screenFit?.width, screenFit?.height, viewport?.width, viewport?.height]); // eslint-disable-line react-hooks/exhaustive-deps

  const t = active ? props.transform : undefined;
  const zoomStyle: React.CSSProperties | undefined = t === undefined ? undefined
    : { transform: "translate(" + t.offset.x + "px, " + t.offset.y + "px) scale(" + t.scale + ")" };
  const boxStyle: React.CSSProperties = {
    width: fit === null ? "100%" : fit.width + "px",
    height: fit === null ? "100%" : fit.height + "px",
    transform: "translate(-50%, -50%) rotate(" + angle + "deg)",
  };

  const poster = thumbUrl === null ? null : (
    <Layer
      key={thumbUrl}
      url={thumbUrl}
      role="thumb"
      alt=""
      priority="high"
      active={active}
      retryNow={retryNow}
      onShown={() => setThumbShown(true)}
      onFailing={setThumbFailing}
    />
  );
  const alt = props.alt ?? entry.title ?? entry.basename ?? "";
  const playing = entry.isVideo && active && fullUrlOfClip(entry) !== null && props.sound !== undefined && props.platform !== undefined;

  const body = (
    <>
      {showStand ? <img className="ts-iv8__stand" src={standIn} alt="" aria-hidden="true" draggable={false} data-fit={sized ? "cover" : "contain"} /> : null}
      {thumbUrl === null && !fullShown ? <span className="ts-placeholder ts-iv8__placeholder" aria-hidden="true" /> : null}
      {playing ? (
        <Clip
          id={entry.id}
          url={fullUrlOfClip(entry)}
          poster={poster}
          loop={props.loop}
          sound={props.sound as SoundState}
          platform={props.platform as Platform}
          onEvent={(e) => {
            if (e === "playing") { setStandGone(true); cbs.current.onLoad?.(entry.id); }
            if (e === "failed") cbs.current.onFail?.(entry.id);
            cbs.current.onClip?.(entry.id, e);
          }}
        />
      ) : poster}
      {fullUrl !== null ? (
        <Layer
          key={fullUrl}
          url={fullUrl}
          role="full"
          alt={alt}
          priority={active ? "high" : "auto"}
          active={active}
          retryNow={retryNow}
          onShown={onFullShown}
          onFailing={onFullFailing}
        />
      ) : null}
    </>
  );

  return (
    <div
      ref={root}
      className="ts-iv8"
      data-component="C-IV02"
      data-active={active ? "true" : "false"}
      data-state={failing ? "failing" : fullShown ? "shown" : "loading"}
      data-reduced={reduced ? "true" : "false"}
      onClick={failing ? () => setRetryNow((n) => n + 1) : undefined}
    >
      <div className="ts-iv8__zoom" style={zoomStyle}>
        <div className="ts-iv8__turn" data-instant={instant || reduced ? "true" : "false"} style={boxStyle}>{body}</div>
      </div>
      <div className="ts-iv8__spin"><Spinner active={spin} label={text("imageLoadingSemantic")} /></div>
    </div>
  );
}

/** A clip's file URL: a video card's `imageUrl` (paths.image), or null. */
function fullUrlOfClip(entry: GalleryImageItem): string | null {
  return entry.imageUrl !== null && entry.imageUrl !== "" ? entry.imageUrl : null;
}

export function Page(props: ViewerPageProps): React.ReactElement {
  if (props.entry === null) return <PendingPage {...props} />;
  // Keyed by the entry: a different photo starts with fresh state (nothing of the old photo's loading or failure carries over).
  return <PageBody key={props.entry.id} {...props} entry={props.entry} />;
}

export type { ViewerClipEvent };
