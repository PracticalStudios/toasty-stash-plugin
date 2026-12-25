// P8a: Up next while a playlist plays (app: up_next_feed.dart playlist mode :332-337, :376-396, :441-481, :616-633;
// features/playlists/data/playlist_source.dart; state/playlist_playback.dart). A source for UpNextFeed (upNextFeed.ts) that reads ONE playlist in
// its order (`group_scene_number` ascending) or a shuffle of it (`random_<seed>`), `UP_NEXT_PAGE_SIZE` at a time, from the place after the
// playing video. Plain TypeScript: no React, no PluginApi; the reader is handed in (src/playlists/layout.ts scenesOf over the page's gql client).
//
//  - The feed asks `page(about, { restart: true })` whenever a video starts (a move of the visit, Previous, a pick): the list is the videos after
//    `about`; `restart: false` continues after the last video returned.
//  - The end: a page that reaches the end returns what is left and the list stops (the feed marks it exhausted: Up next ends after the last
//    video) UNLESS Loop is on: then a page that finds nothing after the playing video goes on from the first video (a NEW random order when
//    shuffled) and `rewound()` says so, so the feed lets the played videos come again (a page that found videos is answered as it is: the
//    feed's low-water read goes round next, so a move never waits for two reads in a row).
//  - Shuffle on (`setShuffle(true, playingId)`): a new random order after the playing video; its position resets to 1. Shuffle off: the
//    playlist's own order from the playing video's place. Call `feed.reread()` after either toggle (and after `setLoop`).
//  - Places: `positionOf(id)` is the 1-based number the header shows ("3 / 8"); `rawIndexOf(id)` is the 0-based place in the order read, which
//    the address keeps (`pos`) so a reload continues from there.
import type { GqlClient, Result } from "../core/api";
import type { SceneCardFields } from "../core/contract";
import { toastyError } from "../core/errors";
import { scenesOf } from "../playlists/layout";
import { parseWatchList } from "./address";
import type { PlaylistQuery } from "./address";
import type { UpNextAbout, UpNextSource } from "./upNextFeed";
import { UP_NEXT_PAGE_SIZE } from "./upNextFeed";

/** One page (1-based) of a playlist's videos, with the playlist's size (src/playlists/layout.ts scenesOf, bound to a client). */
export type PlaylistPageReader = (listId: string, page: number, perPage: number, seed: number | null) =>
  Promise<Result<{ readonly count: number; readonly scenes: ReadonlyArray<SceneCardFields> }>>;

/** Pages scanned at most to find a video whose place is not known (a playlist address without `pos`). */
const MAX_SCAN_PAGES = 100;

export interface PlaylistUpNextOptions {
  /** A number for a new shuffle seed (default: a whole number from Math.random). */
  readonly newSeed?: () => number;
}

export class PlaylistUpNext implements UpNextSource {
  /** A playlist (and a search list) has its own order: Next is the entry after the playing video in it (UpNextSource.ordered). */
  readonly ordered = true;
  private seedValue: number | null;
  private loopOn: boolean;
  private totalCount: number | null = null;
  private cursor = 0;
  private rewind = false;
  /** A wrap drew (or kept) the order for the video that plays: no further read for that video wraps again (cleared by the next restart). */
  private wrapped = false;
  /** The last restart read found no place for the playing video in the order (a fresh shuffle): its place read later is not where it played. */
  private virtualAt = false;
  /** The video that played when Shuffle was turned on: it is the first of the new cycle, so its place in the fresh order is skipped until that cycle ends; a wrap sets it to the video that ended the cycle. */
  private skipId: string | null = null;
  /** Place in the order being read (0-based), by scene id. */
  private readonly raw = new Map<string, number>();
  /** Shuffle only: the number shown ("n / total"): the playing video at the toggle is 1, the videos read after it 2, 3, ... */
  private readonly ordinal = new Map<string, number>();
  private nextOrdinal = 1;
  /** True after a Shuffle toggle: the numbers count from the playing video (1) as videos are met; else a shuffle's number is its place + 1. */
  private counterMode = false;
  private readonly pages = new Map<number, ReadonlyArray<SceneCardFields>>();
  private startPos: number | null;
  /** Counts `page` calls: a call that finds a newer one started leaves the order, the cursor and the page cache alone (the feed drops its answer). */
  private epoch = 0;
  /** Counts new orders (`newOrder`): a page read under an older order is not kept. */
  private orderGen = 0;
  private readonly listeners = new Set<() => void>();
  private readonly newSeed: () => number;

  constructor(private readonly read: PlaylistPageReader, readonly listId: string, init: PlaylistQuery, opts?: PlaylistUpNextOptions) {
    this.seedValue = init.seed;
    this.loopOn = init.loop;
    this.startPos = init.pos;
    this.newSeed = opts?.newSeed ?? (() => 1 + Math.floor(Math.random() * 999_999_998));
  }

  // ---- what the header and the address read ----
  seed(): number | null { return this.seedValue; }
  loop(): boolean { return this.loopOn; }
  /** The playlist's size, once a page was read. */
  total(): number | null { return this.totalCount; }
  /** The 1-based place the header shows, or null when the video was not met in this order yet. */
  positionOf(id: string): number | null {
    if (this.seedValue !== null) return this.ordinal.get(id) ?? null;
    const i = this.raw.get(id);
    return i === undefined ? null : i + 1;
  }
  /** The 0-based place in the order read (the address's `pos`), or null when not known. */
  rawIndexOf(id: string): number | null { return this.raw.get(id) ?? null; }
  subscribe(l: () => void): () => void { this.listeners.add(l); return () => { this.listeners.delete(l); }; }
  private changed(): void { for (const l of [...this.listeners]) { try { l(); } catch { /* a listener never breaks the others */ } } }

  // ---- the toggles (the caller calls feed.reread() after) ----
  setLoop(on: boolean): void {
    if (this.loopOn === on) return;
    this.loopOn = on;
    this.changed();
  }
  /** A row of the opened list was pressed: its place is known before any page holding it is read. `shown` is the row's number. */
  jump(id: string, index: number, shown: number): void {
    this.raw.set(id, index);
    if (this.seedValue === null) return;
    this.ordinal.set(id, shown);
    if (this.counterMode) this.nextOrdinal = shown + 1;
  }
  /** After a Shuffle toggle: the video that played then, the first of the new order. */
  firstId(): string | null { return this.counterMode ? this.skipId : null; }
  /** Shuffle on: a new random order after the playing video (it is number 1). Off: the playlist's order from the playing video's place. */
  setShuffle(on: boolean, playingId: string | null): void {
    if (on === (this.seedValue !== null)) return;
    this.newOrder(on ? this.newSeed() : null);
    this.skipId = on ? playingId : null;
    this.startPos = null;
    if (on && playingId !== null) { this.counterMode = true; this.ordinal.set(playingId, 1); this.nextOrdinal = 2; }
    this.changed();
  }

  /** True while the next order is random and Loop goes round again: the video played last may be the first of it (UpNextSource.mayRepeat). */
  mayRepeat(): boolean { return this.loopOn && this.seedValue !== null; }

  /** True while Loop is on and the playlist has more than one video (its size is not known before the first page: then it counts as more): a next
   *  video always comes, so Next stays usable while the list is read (UpNextSource.endless). */
  endless(): boolean { return this.loopOn && (this.totalCount === null || this.totalCount > 1); }

  /** True while the scene on screen was reached by the browser's Back / Forward: Loop going round again then keeps the shuffle order (the seed in the
   *  address stays) instead of drawing a new one (UpNextSource.keepOrder). */
  private hold = false;
  keepOrder(on: boolean): void { this.hold = on; }

  /** True once after a page that went on from the first video (Loop): the feed lets played videos come again. */
  rewound(): boolean {
    const r = this.rewind;
    this.rewind = false;
    return r;
  }

  private newOrder(seed: number | null): void {
    this.seedValue = seed;
    this.orderGen += 1;
    this.raw.clear();
    this.ordinal.clear();
    this.nextOrdinal = 1;
    this.counterMode = false;
    this.pages.clear();
    this.cursor = 0;
  }

  private async pageAt(num: number): Promise<Result<ReadonlyArray<SceneCardFields>>> {
    const hit = this.pages.get(num);
    if (hit !== undefined) return { ok: true, value: hit };
    const gen = this.orderGen;
    const r = await this.read(this.listId, num, UP_NEXT_PAGE_SIZE, this.seedValue);
    if (!r.ok) return r;
    // The order changed while this page was being read (a newer call went round to the first video): it belongs to the old order, so it is
    // handed back to its own call and kept nowhere (else the new order's cache, places and numbers would hold the old order's page).
    if (gen !== this.orderGen) return { ok: true, value: r.value.scenes };
    this.totalCount = r.value.count;
    this.pages.set(num, r.value.scenes);
    r.value.scenes.forEach((s, i) => { this.noteSeen(s.id, (num - 1) * UP_NEXT_PAGE_SIZE + i); });
    return { ok: true, value: r.value.scenes };
  }

  private noteSeen(id: string, index: number): void {
    this.raw.set(id, index);
    if (this.seedValue !== null && !this.ordinal.has(id)) this.ordinal.set(id, this.counterMode ? this.nextOrdinal++ : index + 1);
  }

  /** Up to `want` videos from place `from` of the order, with the end reached or not. */
  private async span(from: number, want: number): Promise<Result<{ readonly scenes: SceneCardFields[]; readonly end: boolean }>> {
    const out: SceneCardFields[] = [];
    let i = from;
    while (out.length < want) {
      const num = Math.floor(i / UP_NEXT_PAGE_SIZE) + 1;
      const r = await this.pageAt(num);
      if (!r.ok) return r;
      const rows = r.value;
      const within = i - (num - 1) * UP_NEXT_PAGE_SIZE;
      if (within >= rows.length) return { ok: true, value: { scenes: out, end: true } };
      for (let k = within; k < rows.length && out.length < want; k++) { out.push(rows[k]); i += 1; }
      if (rows.length < UP_NEXT_PAGE_SIZE && out.length < want) return { ok: true, value: { scenes: out, end: true } };
    }
    const total = this.totalCount;
    return { ok: true, value: { scenes: out, end: total !== null && i >= total } };
  }

  /** Finds the place of `about` in the order being read (the address's `pos` first, then a scan); null when it is not in the playlist. */
  private async locate(about: UpNextAbout): Promise<Result<number | null>> {
    const known = this.raw.get(about.id);
    if (known !== undefined) return { ok: true, value: known };
    if (this.startPos !== null) {
      const at = this.startPos;
      this.startPos = null;
      const r = await this.pageAt(Math.floor(at / UP_NEXT_PAGE_SIZE) + 1);
      if (!r.ok) return r;
      const hit = this.raw.get(about.id);
      if (hit !== undefined) return { ok: true, value: hit };
    }
    if (this.seedValue !== null) return { ok: true, value: null }; // a shuffle: the playing video is left out as it is met
    for (let num = 1; num <= MAX_SCAN_PAGES; num++) {
      const r = await this.pageAt(num);
      if (!r.ok) return r;
      const hit = this.raw.get(about.id);
      if (hit !== undefined) return { ok: true, value: hit };
      if (r.value.length < UP_NEXT_PAGE_SIZE) break;
    }
    return { ok: true, value: null };
  }

  async page(about: UpNextAbout, opts: { readonly restart: boolean; readonly count: number }): Promise<Result<ReadonlyArray<SceneCardFields>>> {
    const mine = ++this.epoch;
    // A newer call started while this one waited for the server: its answer is dropped by the feed, so it must not move the cursor or start a new
    // order under the newer call (two calls on one source used to read the playlist twice for one move).
    const superseded = (): boolean => mine !== this.epoch;
    try {
      if (opts.restart) {
        this.wrapped = false;
        const at = await this.locate(about);
        if (!at.ok) return at;
        this.virtualAt = at.value === null; // a fresh shuffled order (a toggle): the playing video has no place in it yet, so its place at the order's end is not a wrap point
        if (superseded()) return { ok: true, value: [] };
        this.cursor = at.value === null ? 0 : at.value + 1;
        if (this.counterMode && !this.ordinal.has(about.id)) this.ordinal.set(about.id, this.nextOrdinal++);
      }
      const first = await this.span(this.cursor, opts.count);
      if (!first.ok) return first;
      if (superseded()) return { ok: true, value: [] };
      this.cursor += first.value.scenes.length;
      let scenes = first.value.scenes.filter((s) => s.id !== about.id && s.id !== this.skipId);
      // A shuffled order is not left before its last video plays: only a read for the last video draws the next cycle's order, and once per video. A low-water read for a
      // video that is not the last must not (it would draw it early, and the shown list and the later reads would follow two orders), nor one that follows a wrap.
      const at = this.raw.get(about.id);
      const atEnd = this.seedValue === null || opts.restart || (!this.wrapped && !this.virtualAt && (at === undefined || at >= (this.totalCount ?? 0) - 1));
      if (first.value.end && scenes.length === 0 && atEnd && this.loopOn && this.totalCount !== null && this.totalCount > 0) {
        // Loop: on from the first video (a new random order when shuffled); the rest of the page is filled from there. Only when this page found
        // nothing after the playing video: a page with videos in it is answered at once (one read), and the list's next low-water read goes round.
        // (Going round in the same call made every move of a short Loop + Shuffle list wait for two reads in a row.)
        // The video that ends the cycle counts as the first of the next one (as at a Shuffle toggle): its place in the fresh order is skipped, so every cycle is the other
        // videos once and nothing plays back to back.
        this.skipId = this.seedValue !== null ? about.id : null;
        if (this.seedValue !== null && !this.hold) this.newOrder(this.newSeed());
        const again = await this.span(0, Math.max(opts.count - scenes.length, 1));
        if (!again.ok) return again;
        if (superseded()) return { ok: true, value: [] };
        this.cursor = again.value.scenes.length;
        scenes = scenes.concat(again.value.scenes.filter((s) => s.id !== about.id));
        this.rewind = true;
        this.wrapped = true;
      }
      this.changed();
      return { ok: true, value: scenes };
    } catch (e) {
      return { ok: false, error: toastyError("unknown", e instanceof Error ? e.message : String(e), { operation: "watch.playlistUpNext" }) };
    }
  }
}

/** The page reader of a playlist over the page's gql client (src/playlists/layout.ts scenesOf). */
export function playlistPageReader(gql: GqlClient): PlaylistPageReader {
  return (listId, page, perPage, seed) => scenesOf(gql, listId, page, perPage, seed);
}

/** Up next for a playlist address (`list=playlist:<id>` with `pos`, `seed`, `loop`): the playlist in its order or a shuffle of it, not For you. */
export function playlistUpNextSource(gql: GqlClient, listId: string, query: PlaylistQuery): PlaylistUpNext {
  return new PlaylistUpNext(playlistPageReader(gql), listId, query);
}

/** The playlist's group id when the address's `list` is a playlist, else null (the feed then uses For you). */
export function playlistIdOfList(list: string | null): string | null {
  const l = parseWatchList(list);
  return l !== null && l.source === "playlist" ? l.detail : null;
}
