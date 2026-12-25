/**
 * Warms pictures the reader is about to need (the next reels' posters, the first screen of a chip's list read in advance), so the
 * <img> that is drawn later finds its bytes already in the browser's memory.
 *
 * Costs are bounded: at most MAX_FLIGHT pictures are asked for at a time (across all channels), and MAX_FLIGHT more for the channel
 * URGENT_CHANNEL (the Home chip pointed at); a picture still open after STUCK_MS no longer counts, so it holds up no other.
 * A call REPLACES its channel's wait list (a fast reader leaves the old wish behind, nothing queues up) and stops its channel's loads in
 * flight that the new list does not name; the returned promise settles when the wish is done (or replaced, or after 4 s); a picture that
 * fails is not asked for again. Low fetch priority. Held loaded pictures (oldest dropped first): at most MAX_KEEP, and apart from them at most
 * HOME_KEEP for Home's chips (channels "home-...": 6 chips and the pointed one, of at most 24 pictures). A group of channels can be held back (holdImages).
 * Home's chip channels are served in the order of their latest wish.
 */
const MAX_FLIGHT = 3;
const MAX_KEEP = 64;
export const HOME_KEEP = 168;
const URGENT_CHANNEL = "home-point";
const STUCK_MS = 8000;

const waiting = new Map<string, string[]>();
const flight = new Map<string, { readonly img: HTMLImageElement; readonly channel: string; timer: number; stuck: boolean }>();
const kept = new Map<string, HTMLImageElement>();
/** The kept pictures that are Home's, oldest wish first. */
const homeKept = new Set<string>();
/** Channel groups (the part before ":") that start nothing new for now. */
const held = new Set<string>();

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
/** Callers waiting for Home-like groups of channels to be done (imagesSettled). */
const settlers = new Set<() => void>();
const busy = (prefix: string): boolean =>
  Array.from(waiting).some(([c, l]) => c.startsWith(prefix) && l.length > 0) || Array.from(flight.values()).some((f) => !f.stuck && f.channel.startsWith(prefix));

/** Settles once no channel starting with `prefix` waits for a picture or loads one (a stuck one aside), or after `capMs`. */
export function imagesSettled(prefix: string, capMs: number): Promise<void> {
  return new Promise<void>((resolve) => {
    const done = (): void => {
      window.clearTimeout(timer);
      settlers.delete(check);
      resolve();
    };
    const check = (): void => { if (!busy(prefix)) done(); };
    const timer = window.setTimeout(done, capMs);
    settlers.add(check);
    check();
  });
}

function releaseDrained(): void {
  for (const check of Array.from(settlers)) check();
  for (const c of Array.from(waiters.keys())) {
    const queued = waiting.get(c);
    if ((queued === undefined || queued.length === 0) && !Array.from(flight.values()).some((f) => f.channel === c)) release(c);
  }
}

function stop(img: HTMLImageElement): void {
  img.onload = null;
  img.onerror = null;
  // an empty src stops the download; removeAttribute("src") on an element that is not in the page leaves it held by the browser for the life of the tab (a leak)
  img.src = "";
}

/** Drops a kept picture and releases it (handlers cleared first, then an empty src: no request, no error event reaches us). Only an element that is not in
 *  the page is released: one a caller has put on screen is left alone. */
function dropKept(url: string): void {
  const img = kept.get(url);
  kept.delete(url);
  homeKept.delete(url);
  if (img !== undefined && !img.isConnected) stop(img);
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

/** A picture that loaded is held, within its group's cap. */
function keep(url: string, img: HTMLImageElement, home: boolean): void {
  dropKept(url);
  kept.set(url, img);
  if (home) homeKept.add(url);
  while (homeKept.size > HOME_KEEP) dropKept(homeKept.values().next().value as string);
  while (kept.size - homeKept.size > MAX_KEEP) {
    for (const k of kept.keys()) if (!homeKept.has(k)) { dropKept(k); break; }
  }
}

/** True while another picture may be asked for on the urgent channel (or on the others). */
function room(urgent: boolean): boolean {
  let open = 0;
  for (const f of flight.values()) if (!f.stuck && (f.channel === URGENT_CHANNEL) === urgent) open += 1;
  return open < MAX_FLIGHT;
}

/** The next picture to ask for: the urgent channel's first, then the channels in their order. */
function take(): { readonly channel: string; readonly url: string } | null {
  const urgent = waiting.get(URGENT_CHANNEL);
  if (urgent !== undefined && urgent.length > 0 && room(true)) return { channel: URGENT_CHANNEL, url: urgent.shift() as string };
  if (!room(false)) return null;
  for (const [channel, list] of waiting) {
    if (channel === URGENT_CHANNEL || list.length === 0 || held.has(channel.split(":")[0])) continue;
    return { channel, url: list.shift() as string };
  }
  return null;
}

function pump(): void {
  while (!paused) {
    const next = take();
    if (next === null) break;
    const { channel, url } = next;
    if (kept.has(url) || flight.has(url)) continue;
    const img = new Image();
    const entry = { img, channel, timer: 0, stuck: false };
    const done = (ok: boolean): void => {
      window.clearTimeout(entry.timer);
      flight.delete(url);
      if (ok) keep(url, img, channel.startsWith("home-"));
      pump();
    };
    img.onload = () => done(true);
    img.onerror = () => done(false);
    img.decoding = "async";
    img.setAttribute("fetchpriority", "low");
    flight.set(url, entry);
    entry.timer = window.setTimeout(() => { entry.stuck = true; pump(); }, STUCK_MS);
    img.src = url;
  }
  releaseDrained();
}

/** Holds back (or lets go) the channels of a group: nothing new is asked for them; what is in flight finishes. */
export function holdImages(group: string, hold: boolean): void {
  if (hold) held.add(group);
  else if (held.delete(group)) pump();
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
  const home = channel.startsWith("home-");
  if (home) {
    waiting.delete(channel); // Home's chips are served in the order of their latest wish
    for (const u of want) if (homeKept.delete(u)) homeKept.add(u); // wished again: the newest
  }
  waiting.set(channel, want.filter((u) => !kept.has(u) && !flight.has(u)));
  for (const [u, f] of Array.from(flight)) {
    if (f.channel === channel && !want.includes(u)) { window.clearTimeout(f.timer); stop(f.img); flight.delete(u); }
  }
  pump();
  return result;
}
