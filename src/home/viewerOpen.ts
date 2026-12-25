/**
 * IV-18: the openers of Home and the Feed for the plugin's own image viewer (src/viewer). One shared helper so both screens open
 * the viewer the same way. No React.
 *
 *  - The FIRST click always opens: the host (src/viewer/host.tsx) is mounted by the shell frame and loads on demand; a click
 *    before it has attached to Stash's router would be refused by the controller. `openGalleryInViewer` therefore waits (at most
 *    VIEWER_READY_WAIT_MS, polling every VIEWER_READY_POLL_MS) until `viewerController().env()` is attached, then opens. The
 *    layer (Layer.tsx) loads lazily on the first session and draws nothing until it has loaded (index.tsx LazyViewerLayer).
 *  - One open request at a time: a second request while one waits is refused.
 *  - The card's rectangle goes as the origin (the card pop flight). The viewer's session has no stand-in picture, so none is passed.
 *  - Browsing: after an open, `onClosed(browsed)` is called once when the session ends; `browsed` starts at 1 and grows by 1 for
 *    each change of the address's `image=` (paging), the meaning of InteractionSignals.lightboxClosed.
 *  - Nothing is written to Stash.
 */
import { openViewer, viewerController } from "../viewer/open";
import type { ViewerOrigin } from "../viewer/open";
import { galleryList } from "../viewer/imageList";
import { t } from "../core/strings";
export { reportListRestored } from "../viewer/host";

/** Longest wait for the host to attach before the open is given up (the caller then falls back). */
export const VIEWER_READY_WAIT_MS = 5000;
export const VIEWER_READY_POLL_MS = 40;

export interface OpenGalleryRequest {
  readonly galleryId: string;
  /** The position to open at (0-based). */
  readonly index: number;
  /** The image's id at `index` when known (a Feed cell), else null (the address gets it on the first settle). */
  readonly imageId: string | null;
  /** The card's rectangle, or null (the plain flight). */
  readonly origin: ViewerOrigin | null;
  /** Grid mode (a Feed post). The viewer opens in its grid (IV-15) for a gallery's photos; any other list shows the single photo. */
  readonly grid: boolean;
  readonly title: string | null;
  /** Called once, when the viewer accepted the open. */
  readonly onOpened?: () => void;
  /** Called once, when the session ends, with the browsed count. */
  readonly onClosed?: (browsed: number) => void;
}

/** "opened"; "busy" (another open is waiting, or a viewer is open: nothing to do); "unavailable" (the host never attached). */
export type OpenGalleryResult = "opened" | "busy" | "unavailable";

let waiting = false;

/**
 * The viewer's layer (src/viewer/Layer.tsx) is a file fetched on the first open. When it cannot arrive and the browser is offline, the
 * click would do nothing visible (the layer's own failure path closes the session quietly): the same words and Retry as a screen that
 * could not load (src/entry.ts Lazy) stand at the top, and Retry, or the browser coming back online, opens the gallery again. Online
 * with the file gone (a rebuild) keeps the reload toast of src/ui/staleToast.ts (the layer's own import raises it; the toast stays silent offline). Plain DOM, one at a time, 15 s.
 */
function connectionBlock(retry: () => void): void {
  try {
    if (document.querySelector(".ts-gal-off")) return;
    const r = document.createElement("div");
    const b = document.createElement("button");
    r.className = "ts-gal-off";
    r.setAttribute("role", "status");
    r.style.cssText = "position:fixed;z-index:2000;top:calc(var(--toasty-strip-h,0px) + 1rem);left:50%;transform:translateX(-50%);display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:.5rem 1rem;max-width:calc(100vw - 2rem);padding:.5rem;border:1px solid var(--ts-border);border-radius:.5rem;background:var(--ts-raised);color:var(--ts-text);font:var(--ts-body-md)";
    b.style.cssText = "font:inherit;color:inherit;background:var(--ts-fill-strong);border:0;border-radius:.5rem;padding:.5rem 1rem;cursor:pointer";
    b.textContent = t("playerRetry");
    r.append(document.createTextNode(t("homeErrorBody")), b);
    const timer = setTimeout(() => done(), 15000);
    const done = (): void => { r.remove(); clearTimeout(timer); removeEventListener("online", again); };
    const again = (): void => { done(); retry(); };
    b.onclick = again;
    addEventListener("online", again);
    document.body.append(r);
  } catch {
    /* no block */
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => { setTimeout(resolve, ms); });
}

async function untilReady(): Promise<boolean> {
  const c = viewerController();
  const t0 = Date.now();
  while (c.env() === null) {
    if (Date.now() - t0 >= VIEWER_READY_WAIT_MS) return false;
    await sleep(VIEWER_READY_POLL_MS);
  }
  return true;
}

export async function openGalleryInViewer(req: OpenGalleryRequest): Promise<OpenGalleryResult> {
  const c = viewerController();
  if (waiting || c.isOpen()) return "busy";
  waiting = true;
  try {
    if (!(await untilReady())) return "unavailable";
    // Asked for here too (the layer asks for the same file; the browser holds one answer): a click never waits for it, a failure is shown below.
    import("../viewer/Layer").catch(() => {
      if (!navigator.onLine) connectionBlock(() => { void openGalleryInViewer(req); });
    });
    if (c.isOpen()) return "busy";
    const list = galleryList(req.galleryId, { index: req.index, imageId: req.imageId, grid: req.grid, title: req.title });
    if (!openViewer(list, req.index, req.origin, req.grid)) return "busy";
  } finally {
    waiting = false;
  }
  req.onOpened?.();
  const session = c.current();
  const id = session !== null ? session.id : -1;
  let browsed = 1;
  let last: string | null = req.imageId;
  const env = c.env();
  const offRouter = env !== null ? env.router.listen((loc) => {
    const img = new URLSearchParams(loc.search).get("image");
    if (img !== null && img !== "" && img !== last) {
      if (last !== null) browsed += 1;
      last = img;
    }
  }) : null;
  let ended = false;
  const end = (): void => {
    if (ended) return;
    ended = true;
    off();
    if (offRouter !== null) offRouter();
    req.onClosed?.(browsed);
  };
  const off = c.subscribe((s) => {
    if (s === null || s.id !== id) end();
  });
  if (c.current() === null || c.current()?.id !== id) end();
  return "opened";
}

/** The element a press came from: the card (`selector`) under the pointer, else the focused one. */
export function pressedCard(at: { readonly x: number; readonly y: number } | null, selector: string): HTMLElement | null {
  let el: Element | null = null;
  try {
    if (at !== null) el = document.elementFromPoint(at.x, at.y);
    if (el === null || el.closest(selector) === null) el = document.activeElement;
    const card = el !== null ? el.closest(selector) : null;
    return card instanceof HTMLElement ? card : null;
  } catch {
    return null;
  }
}

/** A card's rectangle in viewport pixels, or null when it has no size (the plain flight then). */
export function rectOf(el: Element | null): ViewerOrigin | null {
  if (el === null) return null;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? { left: r.left, top: r.top, width: r.width, height: r.height } : null;
}
