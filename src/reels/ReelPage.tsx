/**
 * RL-05 ReelPage.tsx: what is inside one reel's page (C-R02, with the ring C-R31): the video's FRAME (design 3 decision 1: the video is
 * never put in a box; its frame is its own shape, as large as the room allows, square corners, on the wall), the poster, the pool's video
 * element, fit against fill. The pager (Pager.tsx) draws the `section.ts-reel-page`; this draws only its inside, never a second
 * `.ts-reel-page`.
 *
 * The frame's size and place are CSS (src/ui/reels-desktop/rl-04.css): this file gives it the video's shape as the number `--rl-a` and
 * nothing else about the layout. The shape is the server's file size; where the server has none, the poster picture's own size once it has
 * loaded; then the video's own size once the browser has read it; the browser's shape also replaces a shape more than 1 % apart
 * (fit.ts reelsShapeOf), and the frame then goes to the new size around its middle in 240 ms (class is-reshape). While no shape is
 * known the frame is not drawn: the stage shows the wall and the loading ring at the room's middle (decision 1f).
 *
 * Hand-over from poster to video (R-051): the poster (a plain <img>) stays in the frame UNDER the video for the page's whole life,
 * at the frame's exact size. The video layer has opacity 0 and fades in (the poster fade token, instant under reduced motion) only once
 * the element has a frame: the pool's `first_frame` event (through `firstFrame`) or the element's own state (readyState >=
 * HAVE_CURRENT_DATA with a size, read from events on the element the pool attached; nothing on the element is changed). When the
 * element is emptied (a stream restart after a seek, a slot reused) the layer returns to opacity 0 and the poster shows through.
 *
 * The page never creates a video element, never sets src, never calls play or pause (the Reels runtime does).
 * `attach` (ReelsPlayerPool.attach bound to this page) is called from an effect; its result is called on unmount.
 *
 * ConnectedReelPage reads the runtime's view and the pool's events and feeds ReelPage; the screen's `renderPage`
 * returns it for every page index the pager asks for.
 */
import * as React from "react";
import type { ReelPageProps } from "../ui/props";
import type { ReelsPlayerPool, PlayerEvent } from "../player/api";
import type { ReelsRuntime } from "./types";
import { BufferingIndicator } from "../ui/Spinner";
import { backoffMs } from "../ui/Picture";
import { resolveText, text } from "../ui/text";
import { aspectOfSize, reelsShapeOf } from "./fit";
import { reelsEffectiveVolume } from "./state";

/** Local extras on ReelPageProps (interface line wanted): the video's shape, for the frame. */
export type ReelPageViewProps = ReelPageProps & {
  /** The shape the server gives (the file's width / height); null/absent = the server has none. */
  readonly aspect?: number | null;
  /** What the room shows when no shape has come within SHAPE_WAIT_MS (the title and its line, drawn on the wall, Z6); null/absent = nothing. */
  readonly lateNode?: React.ReactNode;
  /** Called when a frame that was held back (no shape yet, its sound held muted) is shown: the screen then lets the pool apply the sound again. */
  readonly onShapeShown?: () => void;
  /** The panel's state this page keeps for itself while pages slide (decision 5f: the leaving page keeps the frame it had, the arriving one is
   *  drawn for the new room from its first frame): true = the room as it is with the panel open and pushing. */
  readonly roomOpen?: boolean;
};

const HAVE_CURRENT_DATA = 2;
const ELEMENT_EVENTS = ["loadeddata", "canplay", "playing", "seeked", "timeupdate", "emptied", "loadstart", "resize", "abort", "loadedmetadata", "volumechange"] as const;
/** --ts-dur-state: how long the frame takes to its new shape (decision 1h); the class stays this long plus a little. */
const RESHAPE_MS = 300;
/** How long the settled page waits for a shape (server size, poster size or video size, in that order) before the room shows the title and its
 *  line on the wall instead of only the ring (Z6). The server's size is known before the page is drawn in almost every case and the video's own
 *  size arrives with its first metadata (well under a second on the local network), so 3 s is a real failure, not a slow start. */
export const SHAPE_WAIT_MS = 3000;

/** The element the pool put in `ref`, followed while the pool moves elements in and out of the container (MutationObserver). */
function useElementReader(ref: React.RefObject<HTMLElement>, read: (el: HTMLVideoElement | null) => void): void {
  const readRef = React.useRef(read);
  readRef.current = read;
  React.useEffect(() => {
    const box = ref.current;
    if (!box) return undefined;
    let el: HTMLVideoElement | null = null;
    const run = (): void => readRef.current(el);
    const unbind = (): void => { if (el) for (const n of ELEMENT_EVENTS) el.removeEventListener(n, run); el = null; };
    const bind = (): void => {
      const next = box.querySelector("video");
      if (next === el) return;
      unbind();
      el = next;
      if (el) for (const n of ELEMENT_EVENTS) el.addEventListener(n, run);
      run();
    };
    bind();
    const mo = typeof MutationObserver === "undefined" ? null : new MutationObserver(bind);
    if (mo) mo.observe(box, { childList: true });
    return () => { if (mo) mo.disconnect(); unbind(); };
  }, [ref]);
}

/** True while the element the pool put in `ref` shows a real frame; and the shape of the picture it reports (null until it has one). */
function useElementFrame(ref: React.RefObject<HTMLElement>): { readonly has: boolean; readonly shape: number | null } {
  const [state, setState] = React.useState<{ has: boolean; shape: number | null }>({ has: false, shape: null });
  useElementReader(ref, (el) => {
    const sized = el !== null && el.videoWidth > 0 && el.videoHeight > 0;
    const ok = el !== null && el.readyState >= HAVE_CURRENT_DATA && sized && (el.currentSrc !== "" || el.getAttribute("src") !== null);
    const shape = el !== null && sized ? aspectOfSize(el.videoWidth, el.videoHeight) : null;
    setState((prev) => (prev.has === ok && prev.shape === shape ? prev : { has: ok, shape }));
  });
  return state;
}

/** The poster: a plain image under the video, at the frame's exact size. Nothing drawn while it loads and after a failure (the frame's
 *  placeholder color shows); a failed picture is asked for again quietly with the kit's back-off. No text. It reports its own size. */
function Poster(props: { readonly src: string | null; readonly onShape: (shape: number | null) => void }): React.ReactElement | null {
  const { src, onShape } = props;
  const [attempt, setAttempt] = React.useState(0);
  const [failed, setFailed] = React.useState(false);
  const tries = React.useRef(0);
  React.useEffect(() => { setAttempt(0); setFailed(false); tries.current = 0; onShape(null); }, [src]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => {
    if (!failed || !src) return undefined;
    const id = window.setTimeout(() => { tries.current += 1; setFailed(false); setAttempt((a) => a + 1); }, backoffMs(tries.current));
    return () => window.clearTimeout(id);
  }, [failed, src, attempt]);
  if (src === null || src === "" || failed) return null;
  return <img key={`${src}#${attempt}`} className="ts-reel-page__poster" src={src} alt="" decoding="async" draggable={false}
    onLoad={(e) => onShape(aspectOfSize(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight))}
    onError={() => setFailed(true)} />;
}

export function ReelPage(props: ReelPageViewProps): React.ReactElement {
  const { page, posterUrl, fill, firstFrame, buffering, paused, attach, aspect, roomOpen, lateNode, onShapeShown } = props;
  const media = React.useRef<HTMLDivElement>(null);
  const attachRef = React.useRef(attach);
  attachRef.current = attach;
  const [posterShape, setPosterShape] = React.useState<number | null>(null);

  // The pool puts its element in the container; the returned function removes it. Attach again when the page index
  // changes. `attach` itself is read through a ref so a new function identity each render does not re-attach.
  React.useEffect(() => {
    const box = media.current;
    if (!box) return undefined;
    return attachRef.current(box);
  }, [page]);

  const element = useElementFrame(media);
  const ready = firstFrame || element.has;
  const shape = reelsShapeOf(aspect ?? null, posterShape, element.shape);

  // Decision 1h: a frame that changes from one known shape to another goes there in 240 ms (never on its first drawing).
  const lastShape = React.useRef<number | null>(null);
  const [reshaping, setReshaping] = React.useState(false);
  React.useLayoutEffect(() => {
    const before = lastShape.current;
    lastShape.current = shape;
    if (before === null || shape === null || before === shape) return undefined;
    setReshaping(true);
    const id = window.setTimeout(() => setReshaping(false), RESHAPE_MS);
    return () => window.clearTimeout(id);
  }, [shape]);

  // Decision 1f: no frame until a shape is known, also with Fill on (then the frame is the room and the picture covers it, but only once the shape is known,
  // so nothing room-sized flashes before the first shape).
  const known = shape !== null;

  // No sound from a reel that is not shown (review fault i): while the frame is held back (no shape) the pool's element is kept MUTED (not paused: the
  // start stays smooth, the picture and the sound arrive together). The pool sets `muted` when it starts the reel; this re-mutes it on the element's own
  // events (loadstart, loadedmetadata, canplay, playing ... all come before audio is heard) and, when the frame shows, hands the sound back to the pool.
  const holdRef = React.useRef(!known);
  holdRef.current = !known;
  const heldRef = React.useRef(false);
  useElementReader(media, (el) => {
    if (el !== null && holdRef.current) { el.muted = true; heldRef.current = true; }
  });
  const shownRef = React.useRef(onShapeShown);
  shownRef.current = onShapeShown;
  React.useEffect(() => {
    if (known && heldRef.current) {
      heldRef.current = false;
      if (shownRef.current) shownRef.current();
    }
  }, [known]);

  // Z6: the page waited SHAPE_WAIT_MS for a shape and has none: the room shows the title (and a way forward: the column's Next, the keys, the wheel).
  const [late, setLate] = React.useState(false);
  const waiting = !known && buffering !== null;
  React.useEffect(() => {
    if (!waiting) { setLate(false); return undefined; }
    const id = window.setTimeout(() => setLate(true), SHAPE_WAIT_MS);
    return () => window.clearTimeout(id);
  }, [waiting]);
  const cls = ["ts-reel-page__body", paused ? "is-paused" : ""].filter(Boolean).join(" ");
  const frameCls = ["ts-reel-frame", known ? "" : "is-unknown", fill ? "is-cover" : "", reshaping ? "is-reshape" : "", ready ? "is-ready" : ""].filter(Boolean).join(" ");
  const style = { ["--rl-pp" as string]: roomOpen ? "1" : "0" } as React.CSSProperties;
  const frameStyle = shape !== null ? ({ ["--rl-a" as string]: String(shape) } as React.CSSProperties) : undefined;
  return (
    <div className={cls} data-component="C-R02" data-fit={fill ? "cover" : "contain"} data-ready={ready ? "true" : "false"}
      data-paused={paused ? "true" : undefined} data-known={known ? "true" : "false"}
      role={paused ? "group" : undefined} aria-label={paused ? resolveText(text("reelsPaused")) : undefined} style={style}>
      <div className={frameCls} style={frameStyle}>
        <Poster src={posterUrl} onShape={setPosterShape} />
        <div ref={media} className={ready ? "ts-reel-page__media is-ready" : "ts-reel-page__media"} />
        {known && buffering !== null ? <BufferingIndicator shown kind={buffering} /> : null}
        {props.children}
      </div>
      {!known && buffering !== null ? (
        <div className="ts-reel-room">
          <BufferingIndicator shown kind={buffering} />
          {late && lateNode !== undefined && lateNode !== null ? lateNode : null}
        </div>
      ) : null}
    </div>
  );
}

export interface ConnectedReelPageProps {
  readonly runtime: ReelsRuntime;
  readonly pool: ReelsPlayerPool;
  readonly page: number;
  /** The poster address of a scene card; default: the card's screenshot path. */
  readonly posterOf?: (card: NonNullable<ReturnType<ReturnType<ReelsRuntime["view"]>["card"]>>) => string | null;
  /** What lies on this reel's own frame (the title and the line under it, decision 3c), drawn for the page's own card. */
  readonly onFrame?: (card: NonNullable<ReturnType<ReturnType<ReelsRuntime["view"]>["card"]>>, settled: boolean) => React.ReactNode;
  /** The room this page keeps while pages slide (ReelPageViewProps.roomOpen). */
  readonly roomOpen?: boolean;
  /** What the room shows when this page has no shape after SHAPE_WAIT_MS: the title and its line on the wall (Z6). */
  readonly onLate?: (card: NonNullable<ReturnType<ReturnType<ReelsRuntime["view"]>["card"]>>) => React.ReactNode;
}

/** Reads the runtime and the pool for one page index. On a list reload (another scene at this index) the pool is
 *  attached again and the first-frame / phase memory starts over. */
export function ConnectedReelPage(props: ConnectedReelPageProps): React.ReactElement {
  const { runtime, pool, page, posterOf, onFrame, roomOpen, onLate } = props;
  const [, tick] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => runtime.subscribe(() => tick()), [runtime]);

  const v = runtime.view();
  const sceneId = v.state.sceneIds[page] ?? null;
  const card = sceneId !== null ? v.card(sceneId) : null;
  const screen = v.state.screen;
  const settled = screen !== null && screen.settledPage === page;

  // The pool's word for this page and scene: first frame drawn, and the phase (buffering, failed).
  const [seen, setSeen] = React.useState<{ scene: string | null; frame: boolean; phase: string }>({ scene: sceneId, frame: false, phase: "idle" });
  const cur = seen.scene === sceneId ? seen : { scene: sceneId, frame: false, phase: "idle" };
  React.useEffect(() => {
    setSeen({ scene: sceneId, frame: false, phase: "idle" });
    return pool.subscribe((e: PlayerEvent) => {
      if (e.type !== "first_frame" && e.type !== "phase" && e.type !== "failed") return;
      if (e.page !== page || e.sceneId !== sceneId) return;
      if (e.type === "first_frame") setSeen((s) => (s.frame ? s : { ...s, frame: true }));
      else if (e.type === "phase") {
        // A phase that means the element holds nothing yet starts the poster-only look again.
        setSeen((s) => ({ ...s, phase: e.phase, frame: e.phase === "idle" || e.phase === "failed" ? false : s.frame }));
      } else setSeen((s) => ({ ...s, phase: "failed", frame: false }));
    });
  }, [pool, page, sceneId]);

  const attach = React.useCallback((c: HTMLElement) => pool.attach(page, c), [pool, page, sceneId]);
  const file = card !== null && card.files.length > 0 ? card.files[0] : null;
  const poster = card !== null ? (posterOf ? posterOf(card) : card.paths.screenshot) : null;
  const failed = cur.phase === "failed";
  // The ring shows on the settled page only: while the reel has no frame yet (loading, also after a failure: the
  // loading look, no failure text) or while the player buffers.
  const buffering = !settled ? null : (!cur.frame || failed) ? "loading" : cur.phase === "buffering" ? "buffering" : null;
  return (
    <ReelPage
      key={sceneId ?? `empty-${page}`}
      page={page}
      posterUrl={poster}
      fill={v.state.fillScreen}
      firstFrame={cur.frame && !failed}
      buffering={buffering}
      paused={settled && screen !== null && screen.isPaused}
      attach={attach}
      aspect={aspectOfSize(file?.width, file?.height)}
      roomOpen={roomOpen}
      lateNode={card !== null && onLate ? onLate(card) : null}
      onShapeShown={() => { if (typeof pool.applyVolume === "function") pool.applyVolume(reelsEffectiveVolume(runtime.view().state)); }}
    >
      {card !== null && onFrame ? onFrame(card, settled) : null}
    </ReelPage>
  );
}
