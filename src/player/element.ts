/**
 * PL-02: one pooled <video> element and the few things every pool does with it (rule B-PLAYER).
 *
 * - An element is made once (the injected `createVideo`), set up for inline, silent-by-default playback, and reused for
 *   every scene its slot holds. It is never re-created while its pool lives.
 * - `setSource` points it at a new URL. The browser's load algorithm aborts the previous request (the HTTP connection
 *   is closed, so a Stash live transcode stops: its ffmpeg gets a broken pipe) and drops every queued event of the old
 *   source (HTML: "the media element load algorithm", step "remove all tasks queued by the media element event task
 *   source").
 * - `empty` releases a source: pause, remove `src` and every <source> child, call `load()`. This is the only way a
 *   browser drops the buffered data and closes the connection (MDN "Unloading media"; the add-on's PlayerPool.ts
 *   releaseSlot and suspend). Plan row PL-02: "a left page releases its element (src removed, load called)".
 * - Events of a source are delivered to the owner together with the source's token, so a late event or a late play()
 *   promise of an earlier source can be recognized and ignored.
 *
 * Memory: one element, one fixed listener table (14 entries), O(1) state. Nothing here keeps a reference to a scene.
 */

/** The media events a pool reacts to. */
export type MediaSignal =
  | "loadedmetadata" | "loadeddata" | "canplay" | "canplaythrough" | "playing" | "pause" | "waiting" | "stalled"
  | "timeupdate" | "ended" | "error" | "seeked" | "seeking" | "progress";

const SIGNALS: ReadonlyArray<MediaSignal> = [
  "loadedmetadata", "loadeddata", "canplay", "canplaythrough", "playing", "pause", "waiting", "stalled",
  "timeupdate", "ended", "error", "seeked", "seeking", "progress",
];

/** HTMLMediaElement.readyState HAVE_CURRENT_DATA: a frame for the current position is available (it is drawn). */
export const HAVE_CURRENT_DATA = 2;
/** HTMLMediaElement.readyState HAVE_FUTURE_DATA. */
export const HAVE_FUTURE_DATA = 3;

/** MediaError codes (HTML). */
export const MEDIA_ERR_ABORTED = 1;
export const MEDIA_ERR_NETWORK = 2;
export const MEDIA_ERR_DECODE = 3;
export const MEDIA_ERR_SRC_NOT_SUPPORTED = 4;

export type PreloadHint = "none" | "metadata" | "auto";

/** Sets the fixed attributes once: inline, no remote playback, no controls, muted, nothing loaded. */
export function setUpVideoElement(el: HTMLVideoElement, role: string): HTMLVideoElement {
  el.playsInline = true;
  el.setAttribute("playsinline", "");
  el.setAttribute("disableremoteplayback", "");
  el.setAttribute("disablepictureinpicture", "");
  el.controls = false;
  el.muted = true;
  el.defaultMuted = true;
  el.autoplay = false;
  el.preload = "none";
  el.setAttribute("data-toasty-pool", role);
  return el;
}

/** Release the element's source: pause, src removed, <source> children removed, load() called. Never throws. */
export function emptyVideoElement(el: HTMLVideoElement): void {
  try {
    el.pause();
  } catch {
    /* a fake element in a test may not implement pause */
  }
  el.muted = true;
  el.removeAttribute("src");
  while (el.firstChild) el.removeChild(el.firstChild);
  el.preload = "none";
  try {
    el.load();
  } catch {
    /* same */
  }
}

/** Seconds buffered ahead of the element's own clock (0 when the position is outside every range). */
export function bufferedAheadSec(el: HTMLVideoElement): number {
  const b = el.buffered;
  const t = el.currentTime;
  if (!b || typeof b.length !== "number") return 0;
  for (let i = 0; i < b.length; i++) {
    if (b.start(i) <= t + 0.05 && t <= b.end(i)) return b.end(i) - t;
  }
  return 0;
}

/** Whether a position of the element's own clock (seconds) is inside a buffered range. */
export function isBuffered(el: HTMLVideoElement, sec: number): boolean {
  const b = el.buffered;
  if (!b || typeof b.length !== "number") return false;
  for (let i = 0; i < b.length; i++) {
    if (b.start(i) <= sec && sec <= b.end(i) - 0.25) return true;
  }
  return false;
}

/**
 * One element with a source token. `onSignal(signal, token)`: `token` is the value `token()` had when the source that
 * produced the event was set. Listeners are attached once and removed by `dispose`.
 */
export class PooledVideo {
  readonly el: HTMLVideoElement;
  private tok = 0;
  private url: string | null = null;
  private readonly handlers: Array<[MediaSignal, () => void]> = [];
  private disposed = false;

  constructor(el: HTMLVideoElement, role: string, onSignal: (signal: MediaSignal, token: number) => void) {
    this.el = setUpVideoElement(el, role);
    for (const s of SIGNALS) {
      const h = (): void => {
        if (!this.disposed && this.url !== null) onSignal(s, this.tok);
      };
      this.handlers.push([s, h]);
      el.addEventListener(s, h);
    }
  }

  /** The token of the source now set (changes with every setSource and empty). */
  token(): number {
    return this.tok;
  }

  source(): string | null {
    return this.url;
  }

  /** Loads `url` with the preload hint. The element stays muted and paused until its owner plays it. */
  setSource(url: string, preload: PreloadHint): number {
    this.tok++;
    this.url = url;
    const el = this.el;
    try {
      el.pause();
    } catch {
      /* fake element */
    }
    el.muted = true;
    el.preload = preload;
    el.src = url; // runs the load algorithm: the old request is aborted
    return this.tok;
  }

  /** Changes the preload hint of the loaded source (held neighbour: "metadata"; settled: "auto"). */
  setPreload(preload: PreloadHint): void {
    if (this.url !== null && this.el.preload !== preload) this.el.preload = preload;
  }

  empty(): void {
    this.tok++;
    if (this.url === null && !this.el.hasAttribute("src")) return;
    this.url = null;
    emptyVideoElement(this.el);
  }

  /** Removes the element from the page (it keeps no source). */
  detach(): void {
    const p = this.el.parentNode;
    if (p) p.removeChild(this.el);
  }

  dispose(): void {
    if (this.disposed) return;
    this.empty();
    this.detach();
    for (const [s, h] of this.handlers) this.el.removeEventListener(s, h);
    this.handlers.length = 0;
    this.disposed = true;
  }
}
