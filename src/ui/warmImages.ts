/**
 * Warms pictures the reader is about to need (the next reels' posters, the first screen of a chip's list read in advance), so the
 * <img> that is drawn later finds its bytes already in the browser's memory.
 *
 * Costs are bounded: at most MAX_FLIGHT pictures are asked for at a time (across all channels); a call REPLACES its channel's wait list
 * (a fast reader leaves the old wish behind, nothing queues up) and stops its channel's loads in flight that the new list does not name;
 * the returned promise settles when the wish is done (or replaced, or after 4 s), so a caller can pace its next wish on it;
 * at most MAX_KEEP loaded pictures are held (oldest dropped first); a picture that fails is not asked for again. Low fetch priority.
 */
const MAX_FLIGHT = 3;
const MAX_KEEP = 64;

const waiting = new Map<string, string[]>();
const flight = new Map<string, { readonly img: HTMLImageElement; readonly channel: string }>();
const kept = new Map<string, HTMLImageElement>();

/** Per channel: the caller waiting for the wish to be done, and the cap on that wait (a stuck or hidden tab never holds a caller for long). */
const waiters = new Map<string, { readonly resolve: () => void; readonly timer: number }>();
const WAIT_CAP_MS = 4000;
function release(channel: string): void {
  const w = waiters.get(channel);
  if (w === undefined) return;
  waiters.delete(channel);
  window.clearTimeout(w.timer);
  w.resolve();
}
function releaseDrained(): void {
  for (const c of Array.from(waiters.keys())) {
    const queued = waiting.get(c);
    if ((queued === undefined || queued.length === 0) && !Array.from(flight.values()).some((f) => f.channel === c)) release(c);
  }
}

function stop(img: HTMLImageElement): void {
  img.onload = null;
  img.onerror = null;
  img.removeAttribute("src");
}

/** A hidden tab starts nothing new (loads already in flight finish); it goes on when the tab is shown again. */
let paused = typeof document !== "undefined" && document.visibilityState === "hidden";
let listening = false;
function listen(): void {
  if (listening || typeof document === "undefined") return;
  listening = true;
  document.addEventListener("visibilitychange", () => {
    paused = document.visibilityState === "hidden";
    if (!paused) pump();
  });
}

function pump(): void {
  while (!paused && flight.size < MAX_FLIGHT) {
    let channel: string | null = null;
    let url: string | undefined;
    for (const [c, list] of waiting) {
      if (list.length > 0) { channel = c; url = list.shift(); break; }
    }
    if (channel === null || url === undefined) { releaseDrained(); return; }
    if (kept.has(url) || flight.has(url)) continue;
    const img = new Image();
    const done = (ok: boolean): void => {
      flight.delete(url as string);
      if (ok) {
        kept.delete(url as string);
        kept.set(url as string, img);
        while (kept.size > MAX_KEEP) { const first = kept.keys().next().value as string; kept.delete(first); }
      }
      pump();
    };
    img.onload = () => done(true);
    img.onerror = () => done(false);
    img.decoding = "async";
    img.setAttribute("fetchpriority", "low");
    flight.set(url, { img, channel });
    img.src = url;
  }
}

/** Warms `urls` (null and empty ones are skipped) for `channel`, in the order given; replaces what that channel still waited to ask for. */
export function warmImages(channel: string, urls: ReadonlyArray<string | null | undefined>): Promise<void> {
  if (typeof Image === "undefined") return Promise.resolve();
  listen();
  release(channel); // an older wish of this channel is replaced: its waiter goes on
  const result = new Promise<void>((resolve) => {
    waiters.set(channel, { resolve, timer: window.setTimeout(() => release(channel), WAIT_CAP_MS) });
  });
  const want = urls.filter((u): u is string => typeof u === "string" && u !== "");
  waiting.set(channel, want.filter((u) => !kept.has(u) && !flight.has(u)));
  for (const [u, f] of Array.from(flight)) {
    if (f.channel === channel && !want.includes(u)) { stop(f.img); flight.delete(u); }
  }
  pump();
  releaseDrained();
  return result;
}
