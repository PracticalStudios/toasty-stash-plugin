/**
 * First-visit warm of the Feed's first screen (owner goal: users rarely see thumbnails load in). Loaded on demand by Home once its chip
 * warming is done.
 *
 * READ-ONLY by construction. It never starts the Feed or the For you service, so nothing is marked shown or seen, no seed, page counter, cursor or
 * session record moves, and the Feed's own list is exactly what it would have been without this step. It only
 *  (1) reads the device's instant cache of the Feed's last first screen (Platform.kv getString through FeedInstantCache.read: a read that
 *      writes nothing) which is the very list the Feed paints first when it opens, and
 *  (2) asks the server for those scenes' cards by id (StashData.scenesByIds: one read query, the same one the Feed's hydrate step makes), and
 *  (3) warms the pictures (warmImages, low priority, one channel, replaced or emptied on stop).
 * It warms what the Feed's first screen then shows: the cached posts in order (scenes and galleries) from where the Feed opens (its saved place, else the
 * head; feedCachedFirstScreen says which cache and which place), minus hidden and Never-show posts (the Feed's own
 * paint), the posters of the scenes and the first 9 thumbnails of up to 2 galleries (the same read and the same pictures as the Feed's cards).
 * No cache (a first session, a cleared cache, a sort other than the ranked one, a changed signature, no saved state) means nothing is warmed and nothing is asked.
 * Stops on the first reader input (press, key, wheel, touch) and when its owner calls the returned stop (route change); once per session however it ended.
 */
import { FeedConstants } from "../engine/constants";
import { FeedInstantCache } from "../engine/instantCache";
import type { FeedKeyValueStore } from "../engine/instantCache";
import { NeverShowList, hiddenItemsOf } from "../engine/feedback";
import { computeSignature, isColdCacheUsable } from "../engine/signature";
import { FeedAlgorithmState, coldCacheRecordFromJson } from "../engine/state";
import { dartJsonDecode } from "../engine/math";
import type { StashData } from "../core/api";
import { warmImages } from "../ui/warmImages";
import { BACKEND_TIMEOUTS } from "../core/backend";
import { feedPlaceKeyOf } from "../feed/placeKey";
import { FEED_COLD_CACHE_KEY } from "../feed/constants";
import type { FeedPost } from "../engine/api";

export const FEED_PEEK_CHANNEL = "feed-first";
/** Pictures of a gallery's first read (the Feed's read size on a window of 600 px or more: feedGalleryReadSize, collage first). */
export const FEED_PEEK_GALLERY_PICTURES = 9;
/** Galleries whose thumbnails are warmed (the first screen holds about one gallery card; a second covers the card at the fold). */
export const FEED_PEEK_GALLERIES = 2;
/** How long a store that is still loading is waited for (the backend read timeout). */
export const FEED_PEEK_STORE_WAIT_MS = BACKEND_TIMEOUTS.read;

/** Cards of the Feed's first screen: about one card per 260 px of height and one beyond the fold; 3 to 8 (measured: the Feed shows 3 to 4 cards at 900 px). */
export function feedPeekCount(_width: number, height: number): number {
  return Math.min(8, Math.max(3, Math.ceil(height / 260) + 1));
}

/** Cards the Feed paints at the top of its list before it jumps to a saved place (measured in Chromium and Firefox: the head's first cards are drawn for
 *  about 0.1 to 0.4 s, then the list scrolls to the saved card): the window's height over a card's least height (544 px, one column), 1 to 3. Part of
 *  the feedPeekCount budget, never added to it (a place opened with a head takes the head's cards, the card above the saved one, and the rest from the saved card). */
export function feedPeekHead(height: number): number {
  return Math.min(3, Math.max(1, Math.ceil(height / 544)));
}

export interface FeedPeekDeps {
  readonly kv: FeedKeyValueStore;
  readonly clock: { nowMs(): number };
  readonly stash: Pick<StashData, "scenesByIds" | "galleryImages">;
  readonly mediaUrl: (url: string | null | undefined) => string | null;
  /** The saved Feed state as the store holds it (UserStore.feedState: a read; null until the store has a view). */
  readonly feedState: () => FeedAlgorithmState | null;
  /** The store's read failed (status phase "read_failed"): the Feed then runs on the default state, so the peek does too. */
  readonly storeReadFailed: () => boolean;
  /** The store is still loading (status phase "loading"): the peek waits for it, up to FEED_PEEK_STORE_WAIT_MS (absent: it does not wait). */
  readonly storeLoading?: () => boolean;
  /** Calls the listener on every store change; returns the unsubscribe (used while the peek waits for a loading store). */
  readonly onStoreChange?: (listener: () => void) => () => void;
  readonly width: number;
  readonly height: number;
}

export interface FeedPeekPost { readonly type: "scene" | "gallery"; readonly id: string }

const UNRANKED_SORTS: ReadonlyArray<string> = ["created_at", "updated_at", "play_count", "title", "random"];

/** The first `count` cards the Feed will paint when it opens, in order, from the Feed's own rule (feed/controller.ts open(), feed/index.tsx restore):
 *  - WHICH LIST: the instant cache when it is usable (a record 0 to 7 days old whose signature equals the Feed's, read as FeedInstantCache.read) and holds a
 *    card after the hidden and Never-show posts are left out (the Feed's paint); else the cold cache when it is usable (isColdCacheUsable: the same signature
 *    and 0 to 7 days) and holds a card after the recently-shown posts and the hidden and Never-show posts are left out; else nothing (the Feed loads a page
 *    and paints that; nothing is known ahead). The Feed opens with empty filters, so the signature uses none.
 *  - WHERE IT OPENS: the controller's place (toasty.feed.place.<key> = {index, key}, the Feed's only place store) when its index is above 0, and that card at
 *    the top: the saved card when it is still listed, else the saved index when inside the list; the head otherwise.
 *  Hidden and Never-show posts are left out as the Feed's paint does; the place index counts every card the Feed lists (galleries without pictures too).
 *  Null when the Feed would not read a cache (no saved state, a sort other than the ranked one, no usable cache) or it holds nothing to warm. Reads only
 *  (kv.getString and nothing else). */
export function feedCachedFirstScreen(
  kv: FeedKeyValueStore, clock: { nowMs(): number }, state: FeedAlgorithmState | null, count: number, head = 0,
): FeedPeekPost[] | null {
  try {
    if (state === null) return null;
    const s = state.settings;
    if (UNRANKED_SORTS.includes(s.sortValue)) return null;
    const sig = computeSignature(s, { sort: s.sortValue.length === 0 ? "smart" : s.sortValue, filterMode: s.filterMode, sceneFilter: null, galleryFilter: null, search: "" });
    const hidden = new Set<string>(hiddenItemsOf(state));
    const never = NeverShowList.savedIn(state);
    const listedOf = (pages: ReadonlyArray<ReadonlyArray<FeedPost>>, skip: ReadonlySet<string>): FeedPost[] => {
      const out: FeedPost[] = [];
      for (const pg of pages) for (const p of pg) if (!skip.has(p.key) && !hidden.has(p.key) && !never.blocks(p)) out.push(p);
      return out;
    };
    let listed: FeedPost[] = [];
    const rec = new FeedInstantCache(kv, clock).read("smart", s.filterMode, "");
    if (rec !== null && rec.signature === sig) listed = listedOf(rec.pages, new Set<string>());
    if (listed.length === 0) {
      const raw = kv.getString(FEED_COLD_CACHE_KEY);
      const cold = raw === null || raw.length === 0 ? null : coldCacheRecordFromJson(dartJsonDecode(raw));
      if (cold !== null && isColdCacheUsable(cold, sig, clock.nowMs())) listed = listedOf(cold.pages, new Set<string>(state.recentlyShown));
    }
    if (listed.length === 0) return null;
    const out: FeedPeekPost[] = [];
    const at = openIndex(kv, s.sortValue, s.filterMode, listed);
    // `head` above 0 and a saved place below the head: the Feed first draws the head's cards, then scrolls to the saved card, which can sit under the card
    // above it (the list's anchor). So the order is the head's cards (the first thing seen), the card above the saved one, then from the saved card on;
    // all inside one budget of max(count, head + 2) cards. Without `head` (or with the place at the head) only the plain run from `at`.
    const order: number[] = [];
    const total = head > 0 && at > 0 ? Math.max(count, head + 2) : count;
    if (head > 0 && at > 0) {
      for (let i = 0; i < Math.min(head, at); i++) order.push(i);
      if (at - 1 >= head) order.push(at - 1);
    }
    for (let i = at; i < listed.length; i++) order.push(i);
    for (const i of order) {
      const p = listed[i]!;
      if (p.type === "scene") out.push({ type: "scene", id: p.id });
      else if (p.type === "gallery" && p.imageCount !== 0) out.push({ type: "gallery", id: p.id });
      else continue;
      if (out.length >= total) return out;
    }
    return out.length === 0 ? null : out;
  } catch {
    return null;
  }
}

/** Where the Feed's list opens in `listed`: the controller's own place (toasty.feed.place.<key> = {index, key}, the Feed's only place store; the key is built
 *  by feedPlaceKeyOf as the controller's placeKey() does, with empty filters) parsed as the controller's savedPlace() parses it (an integer index of 0 or
 *  more; droppedHead is 0 at open), used only when its index is above 0 (the rule of feed/index.tsx), then the card by key when still listed, else (a place with no card name only) the index
 *  when inside the list, else the head. Reads only (kv.getString: no holdPlace, no take, nothing is removed or written). */
function openIndex(kv: FeedKeyValueStore, sortValue: string, filterMode: string, listed: ReadonlyArray<FeedPost>): number {
  let raw: string | null = null;
  try { raw = kv.getString(feedPlaceKeyOf(sortValue.length === 0 ? "smart" : sortValue, filterMode, "", null, null, [], [])); } catch { raw = null; }
  if (raw === null) return 0;
  let index: number;
  let key: string | null;
  try {
    const p = JSON.parse(raw) as { index?: unknown; key?: unknown };
    if (typeof p.index !== "number" || !Number.isInteger(p.index) || p.index < 0) return 0;
    index = p.index; // minus droppedHead, which is 0 at open
    key = typeof p.key === "string" ? p.key : null;
  } catch {
    return 0;
  }
  if (index <= 0) return 0;
  const at = key !== null ? listed.findIndex((i) => i.key === key) : -1;
  if (at >= 0) return at;
  // A saved card that is not in the list is waited for, never replaced by the card at its old index (controller placeIndex() after the place rework):
  // the Feed opens at the head. Only a place with no card name falls back to its index.
  if (key !== null) return 0;
  return index < listed.length ? index : 0;
}

/** Starts the peek; returns its stop for a screen that goes away (idempotent). `onEnd` is called once when it is over, however it ended (done, nothing to
 *  warm, the reader acted, or the screen was left): the step does not start again in the same session. */
export function startFeedPeek(d: FeedPeekDeps, onEnd: () => void): () => void {
  let live = true;
  let wished = false;
  const ac = new AbortController();
  const cleanups: Array<() => void> = [];
  // The reader's own input ends the peek. A scroll the page makes by itself (a row, a restored place, a jump to the top) is not input and does not;
  // a scroll the page did not write does (a scrollbar drag, which Firefox may not report as a press): every window.scrollTo / scrollBy of the page is
  // noted while the peek runs, and a scroll event that arrives with the position elsewhere than the page's last write left it, outside the two frames
  // after a write (the browser's own clamp), is the reader's.
  const events = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
  const end = (): void => {
    if (!live) return;
    live = false;
    ac.abort();
    for (const c of cleanups.splice(0)) c();
    if (wished) void warmImages(FEED_PEEK_CHANNEL, []);
    onEnd();
  };
  for (const e of events) { window.addEventListener(e, end, { capture: true, passive: true }); cleanups.push(() => window.removeEventListener(e, end, true)); }
  {
    const w = window as unknown as { scrollTo: Window["scrollTo"]; scrollBy: Window["scrollBy"] };
    const to = w.scrollTo, by = w.scrollBy;
    const y = (): number => window.scrollY || 0;
    let expectY = y();
    let wroteAt = -1e9;
    const wrote = (): void => { wroteAt = performance.now(); expectY = y(); };
    const wto = function (this: unknown, ...a: unknown[]): void { (to as (...x: unknown[]) => void).apply(window, a); wrote(); };
    const wby = function (this: unknown, ...a: unknown[]): void { (by as (...x: unknown[]) => void).apply(window, a); wrote(); };
    if (typeof to === "function") w.scrollTo = wto as Window["scrollTo"];
    if (typeof by === "function") w.scrollBy = wby as Window["scrollBy"];
    const onScroll = (): void => {
      if (performance.now() - wroteAt < 100) { expectY = y(); return; }
      if (Math.abs(y() - expectY) >= 1) end();
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    cleanups.push(() => {
      window.removeEventListener("scroll", onScroll);
      if (w.scrollTo === wto) w.scrollTo = to;
      if (w.scrollBy === wby) w.scrollBy = by;
    });
  }
  /** The store is still loading (not failed): wait for its state, bounded by FEED_PEEK_STORE_WAIT_MS; nothing else waits for this (Home has painted). */
  const storeState = (): Promise<FeedAlgorithmState | null> => {
    if (d.storeLoading === undefined || d.onStoreChange === undefined || !d.storeLoading()) return Promise.resolve(null);
    return new Promise<FeedAlgorithmState | null>((resolve) => {
      let off: (() => void) | null = null;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const settle = (): void => {
        if (off !== null) { off(); off = null; }
        if (timer !== null) { clearTimeout(timer); timer = null; }
        resolve(live ? d.feedState() ?? (d.storeReadFailed() ? FeedAlgorithmState.initial : null) : null);
      };
      const check = (): void => { if (!live || d.feedState() !== null || !d.storeLoading!()) settle(); };
      timer = setTimeout(settle, FEED_PEEK_STORE_WAIT_MS);
      off = d.onStoreChange!(check);
      cleanups.push(settle);
      check();
    });
  };
  void (async (): Promise<void> => {
    const state = d.feedState() ?? (d.storeReadFailed() ? FeedAlgorithmState.initial : await storeState());
    if (!live) return;
    const posts = feedCachedFirstScreen(d.kv, d.clock, state, feedPeekCount(d.width, d.height), feedPeekHead(d.height));
    if (posts === null) { end(); return; }
    const sceneIds = posts.filter((p) => p.type === "scene").map((p) => p.id);
    const galleryIds = posts.filter((p) => p.type === "gallery").slice(0, FEED_PEEK_GALLERIES).map((p) => p.id);
    const [sr, gr] = await Promise.all([
      sceneIds.length > 0 ? d.stash.scenesByIds(sceneIds, { signal: ac.signal }) : Promise.resolve(null),
      galleryIds.length > 0 ? d.stash.galleryImages(galleryIds, FEED_PEEK_GALLERY_PICTURES, { signal: ac.signal }) : Promise.resolve(null),
    ]);
    if (!live) return;
    const posters = new Map<string, string | null>();
    if (sr !== null && sr.ok) for (const sc of sr.value.items) posters.set(sc.id, d.mediaUrl(sc.paths.screenshot));
    const urls: Array<string | null> = [];
    for (const p of posts) {
      if (p.type === "scene") { urls.push(posters.get(p.id) ?? null); continue; }
      if (gr === null || !gr.ok || !galleryIds.includes(p.id)) continue;
      // The first pictures by path, as the Feed's cards read them (page 1, sort path ascending); the collage draws the thumbnail of each.
      for (const img of (gr.value.get(p.id) ?? []).slice(0, FEED_PEEK_GALLERY_PICTURES)) urls.push(d.mediaUrl(img.paths.thumbnail));
    }
    wished = true;
    await warmImages(FEED_PEEK_CHANNEL, urls);
    end();
  })().catch(() => end());
  return end;
}
