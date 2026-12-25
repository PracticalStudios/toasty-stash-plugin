/**
 * UI-10: the picture (C-H29), the card reveal (C-H29) and the gallery waiting placeholder (C-F32).
 * Styles: src/ui/card/ui-10.css (frame, placeholder, reveal), src/ui/feed/ui-10.css (gallery wait).
 *
 * Rules (decisions D150, D172, D211; rule B-IMAGES):
 *  - Lazy: the <img> is not created until the frame is near the viewport (IntersectionObserver, one screen of margin above and below; with no
 *    observer the picture loads at once). Once created it stays.
 *  - No layout shift: the frame's size comes from its ratio (aspect-ratio of the shape), never from the picture.
 *  - Placeholder: a grey box that breathes (or sits still); the picture fades in over it when decoded.
 *  - No failure text, no glyph: a picture that fails keeps its placeholder and asks again quietly (1, 2, 4, 8, 16, 30 s,
 *    the last wait repeating, the app's own back-off) for as long as the picture is mounted.
 *  - Nothing is spoken or drawn for a missing picture: the only text is the caller's `alt` of a picture that arrived.
 */
import * as React from "react";
import type { PictureProps } from "./props";

/** The waits before a failed picture is asked for again (the app's StashPicture.ownBackoff). */
export const PICTURE_BACKOFF_MS: ReadonlyArray<number> = [1000, 2000, 4000, 8000, 16000, 30000];
/** How far outside the viewport a picture starts loading: one screen height above and below, none sideways (about the band the list draws cards in). */
export const PICTURE_LAZY_MARGIN = "100% 0px 100% 0px";
/** How long a held card waits for its pictures before it appears anyway (the app's LoadReveal cap, D172 Q2 B). */
export const CARD_REVEAL_CAP_MS = 500;
/** How long a gallery card waits for its pictures before the collage shows anyway (D211: 3 s). */
export const GALLERY_REVEAL_CAP_MS = 3000;

const SHAPE_CLASS: Record<NonNullable<PictureProps["shape"]>, string> = {
  wide: "", portrait: "ts-thumb--portrait", image: "ts-thumb--image", square: "ts-thumb--square", circle: "ts-thumb--circle",
};

/** The wait before attempt number `attempt` (0 = the first re-request). */
export function backoffMs(attempt: number): number {
  const i = Math.max(0, Math.min(PICTURE_BACKOFF_MS.length - 1, Math.floor(attempt)));
  return PICTURE_BACKOFF_MS[i];
}

/** 0 = not near yet, 1 = near (within a screen of the viewport), 2 = near and in the viewport itself (its picture is asked for at high priority). */
type Nearness = 0 | 1 | 2;
function nearnessOf(top: number, bottom: number, left: number, right: number, w: number, h: number): Nearness {
  if (right <= 0 || left >= w) return 0;
  if (bottom > 0 && top < h) return 2;
  return bottom > -h && top < 2 * h ? 1 : 0;
}

/** Once the element has come near the viewport (or at once when the platform has no observer). A frame that is already near when it is
 *  drawn is found at once, before the first paint (the observer's first answer comes a frame or two later). */
function useNearViewport(ref: React.RefObject<HTMLElement>, eager = false): Nearness {
  const [near, setNear] = React.useState<Nearness>(eager || typeof IntersectionObserver === "undefined" ? 1 : 0);
  React.useLayoutEffect(() => {
    if (eager) return undefined;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") { setNear(1); return undefined; }
    const r = el.getBoundingClientRect();
    if (r.width > 0 || r.height > 0) {
      const n = nearnessOf(r.top, r.bottom, r.left, r.right, window.innerWidth, window.innerHeight);
      if (n > 0) { setNear(n); return undefined; }
    }
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const b = e.boundingClientRect;
        setNear(b !== undefined && nearnessOf(b.top, b.bottom, b.left, b.right, window.innerWidth, window.innerHeight) === 2 ? 2 : 1);
        io.disconnect();
        return;
      }
    }, { rootMargin: PICTURE_LAZY_MARGIN });
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);
  return near;
}

export function Picture(props: PictureProps): React.ReactElement {
  const { src, alt, shape = "wide", fit = "cover", placeholder = "breathing", onLoaded } = props;
  const frame = React.useRef<HTMLSpanElement>(null);
  const seen = useNearViewport(frame, props.eager === true);
  const near = props.urgent === true ? 2 : seen;
  const [loaded, setLoaded] = React.useState(false);
  const [attempt, setAttempt] = React.useState(0);
  const [failed, setFailed] = React.useState(false);
  // The address whose picture was already in the browser when its <img> was made: it shows at once, with no fade (a fade over a picture that
  // is already there reads as the picture loading in).
  const [instantFor, setInstantFor] = React.useState<string | null>(null);
  const onLoadedRef = React.useRef(onLoaded);
  onLoadedRef.current = onLoaded;

  // Another picture: start over (the frame keeps its size, so nothing moves).
  React.useEffect(() => { setLoaded(false); setFailed(false); setAttempt(0); }, [src]);

  // A failed picture asks again quietly, with the app's back-off.
  const tries = React.useRef(0);
  React.useEffect(() => { tries.current = 0; }, [src]);
  React.useEffect(() => {
    if (!failed || !src) return undefined;
    const id = window.setTimeout(() => { tries.current += 1; setFailed(false); setAttempt((a) => a + 1); }, backoffMs(tries.current));
    return () => window.clearTimeout(id);
  }, [failed, src, attempt]);

  const done = React.useCallback(() => { setLoaded(true); setFailed(false); if (onLoadedRef.current) onLoadedRef.current(); }, []);
  // A picture that was already in the browser's cache can finish before React hears of it.
  // A picture whose card goes away (scrolled far off, or another picture) before it arrived stops asking: a fast scroll must not leave a
  // queue of pictures nobody will see ahead of the ones that are on screen.
  const imgEl = React.useRef<HTMLImageElement | null>(null);
  const imgRef = React.useCallback((el: HTMLImageElement | null) => {
    if (el === null) {
      const gone = imgEl.current;
      imgEl.current = null;
      if (gone !== null && !gone.complete) {
        gone.removeAttribute("src"); // no src attribute: the request is dropped and no error event fires, and the picture stays as it is while it is still in the page
        // Chromium keeps an image alive for good when the attribute is removed AFTER it left the page (measured); an empty src never does. Done only for one already out of the page, so it never shows a broken picture.
        if (!gone.isConnected) gone.src = "";
      }
      return;
    }
    imgEl.current = el;
    if (el.complete && el.naturalWidth > 0) { if (src !== null) setInstantFor(src); done(); }
  }, [done, src]);

  const cls = ["ts-thumb", SHAPE_CLASS[shape], fit === "contain" ? "ts-thumb--fit" : ""]
    .filter(Boolean).join(" ");
  const showImg = near > 0 && src !== null && src !== "" && !failed;
  return (
    <span ref={frame} className={cls} data-component="C-H29" data-loaded={loaded ? "true" : "false"} data-failed={failed ? "true" : "false"}>
      <span className={placeholder === "still" ? "ts-placeholder ts-placeholder--still" : "ts-placeholder"} aria-hidden="true" />
      {showImg ? (
        <img
          key={`${src}#${attempt}`}
          ref={imgRef}
          className={loaded ? (instantFor === src ? "ts-thumb__img is-loaded is-instant" : "ts-thumb__img is-loaded") : "ts-thumb__img"}
          src={src as string}
          alt={alt}
          decoding="async"
          {...(near === 2 ? ({ fetchpriority: "high" } as Record<string, string>) : {})}
          draggable={false}
          onLoad={done}
          onError={() => { setLoaded(false); setFailed(true); }}
        />
      ) : null}
    </span>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Card reveal (C-H29): the visible cards appear together, words with pictures, over the caller's skeleton.
// ---------------------------------------------------------------------------------------------------------------------

export interface CardRevealState {
  /** True once every key has reported its picture, or the cap has passed. */
  readonly revealed: boolean;
  /** Pass to a card's Picture as onLoaded (call with the card's key). */
  readonly onPictureLoaded: (key: string) => void;
  /** "is-holding" until revealed (the card is invisible but mounted so its pictures load), then "is-revealing". */
  readonly className: "is-holding" | "is-revealing";
}

/** Holds the cards named by `keys` until all their pictures are in or `capMs` has passed, then shows them all at once. */
export function useCardReveal(keys: ReadonlyArray<string>, capMs: number = CARD_REVEAL_CAP_MS): CardRevealState {
  const [loadedKeys, setLoadedKeys] = React.useState<ReadonlySet<string>>(new Set());
  const [capped, setCapped] = React.useState(keys.length === 0);
  React.useEffect(() => {
    if (keys.length === 0) { setCapped(true); return undefined; }
    const id = window.setTimeout(() => setCapped(true), capMs);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [capMs, keys.join("\u0000")]);
  const onPictureLoaded = React.useCallback((key: string) => {
    setLoadedKeys((prev) => (prev.has(key) ? prev : new Set(prev).add(key)));
  }, []);
  const revealed = capped || keys.every((k) => loadedKeys.has(k));
  return { revealed, onPictureLoaded, className: revealed ? "is-revealing" : "is-holding" };
}

// ---------------------------------------------------------------------------------------------------------------------
// Gallery waiting placeholder (C-F32): no words, holds the exact final box, the collage fades in under it.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * The placeholder element. The collage's root (FD-08, class `ts-feed-collage`) takes the class `is-<state>` and holds
 * this as a child; its box is the collage's own (heightPx), so the placeholder fills exactly the final box.
 */
export function GalleryWait(): React.ReactElement {
  return <span className="ts-feed-collage__wait" data-component="C-F32" aria-hidden="true" />;
}

export type GalleryRevealState = "waiting" | "revealing" | "revealed";

export interface GalleryReveal {
  readonly state: GalleryRevealState;
  /** Call once per cell when its picture is decoded (calling again for the same id does nothing). */
  readonly onCellDecoded: (imageId: string) => void;
}

/**
 * The reveal rule of C-F32: waiting until every cell is decoded or `capMs` (3 s) has passed; then "revealing" (the
 * placeholder fades out) and, after the fade, "revealed". `instant` (all pictures decoded on first build, or reduced
 * motion) goes straight to revealed. A late call after the cap changes nothing.
 */
export function useGalleryReveal(cellIds: ReadonlyArray<string>, opts?: { capMs?: number; fadeMs?: number; instant?: boolean }): GalleryReveal {
  const capMs = opts?.capMs ?? GALLERY_REVEAL_CAP_MS;
  const fadeMs = opts?.fadeMs ?? 260;
  const [state, setState] = React.useState<GalleryRevealState>(opts?.instant || cellIds.length === 0 ? "revealed" : "waiting");
  const decoded = React.useRef<Set<string>>(new Set());
  const ids = React.useRef(cellIds);
  ids.current = cellIds;
  const begin = React.useCallback(() => {
    setState((s) => (s === "waiting" ? "revealing" : s));
  }, []);
  React.useEffect(() => {
    if (state !== "waiting") return undefined;
    const id = window.setTimeout(begin, capMs);
    return () => window.clearTimeout(id);
  }, [state, capMs, begin]);
  React.useEffect(() => {
    if (state !== "revealing") return undefined;
    const id = window.setTimeout(() => setState("revealed"), fadeMs);
    return () => window.clearTimeout(id);
  }, [state, fadeMs]);
  const onCellDecoded = React.useCallback((imageId: string) => {
    decoded.current.add(imageId);
    if (ids.current.every((i) => decoded.current.has(i))) begin();
  }, [begin]);
  return { state, onCellDecoded };
}
