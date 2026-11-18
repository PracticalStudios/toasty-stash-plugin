// WATCH-04 (G-WATCH-023, 025, 036, 037, 061): the watch page's Up next list, a port of the app's UpNextFeed
// (lib/features/player/upnext/up_next_feed.dart; the playlist and Feed-pager parts are not ported: playlists are ruled out, G-WATCH-024,
// and the Feed's full-screen pager is not this page). Plain TypeScript: no React, no PluginApi; the page owns one feed per visit.
//
// What Up next IS (up_next_feed.dart:1-14): For you recommendations for the scene that plays, from the shared For you engine
// (consumer "player", nudged towards that scene's performers, studio and tags). It is NOT the list the scene was opened from.
// Nothing is added by hand. The list is read for the scene that plays and re-ranked for each new one; it is walked in order: the end
// of the scene (autoplay) and Next take its first item, a pick plays that item, Previous goes back through the scenes played in this
// visit. Endless (D52.2): paged, `UP_NEXT_PAGE_SIZE` per page, at most `UP_NEXT_WINDOW_ITEMS` cards in memory.
import type { Result } from "../core/api";
import { toastyError } from "../core/errors";
import type { SceneCardFields } from "../core/contract";
import { currentSeams } from "../sceneopen/seams";

/** Scenes read per page (UpNextFeed.pageSize). */
export const UP_NEXT_PAGE_SIZE = 20;
/** Fewer upcoming scenes than this reads the next page after a move that does not re-rank (UpNextFeed.lowWater). */
export const UP_NEXT_LOW_WATER = 5;
/** Most cards kept in memory: 8 pages (UpNextFeed.windowItems). */
export const UP_NEXT_WINDOW_ITEMS = UP_NEXT_PAGE_SIZE * 8;
/** The list reads the next page when a card this close to its end is on screen (UpNextFeed.loadAhead). */
export const UP_NEXT_LOAD_AHEAD = 5;
/** Previous restarts the scene past this many seconds of play (playerRestartThreshold, player_screen_controls.dart:13). */
export const UP_NEXT_RESTART_SEC = 3;

/** What the source needs of the playing scene: its performers, studio and tags (ForYouRelated.ofScene). */
export type UpNextAbout = SceneCardFields;

export interface UpNextSource {
  /** The next `count` recommendations for a player on `about`; `restart` starts a new list. An empty list means no more. */
  page(about: UpNextAbout, opts: { readonly restart: boolean; readonly count: number }): Promise<Result<ReadonlyArray<SceneCardFields>>>;
}

export interface UpNextState {
  /** Scenes to play next that are in memory, in For you order. */
  readonly items: ReadonlyArray<SceneCardFields>;
  /** Scenes played before the current one in this visit, oldest first. */
  readonly history: ReadonlyArray<string>;
  /** The first page is being read (nothing to show yet). */
  readonly loading: boolean;
  readonly failed: boolean;
  readonly loadingMore: boolean;
  readonly moreFailed: boolean;
  readonly exhausted: boolean;
  /** Index in `items` before which `gap` dropped positions sit (shown as still placeholders). */
  readonly gapAt: number;
  readonly gap: number;
  /** The card in `items` that plays now (after a move the old list stays, this card marked, until the re-ranked list swaps in). */
  readonly playingId: string | null;
  /** Bumped each time a re-ranked list replaces the shown one (the list cross-fades once). */
  readonly generation: number;
  /** Up next knows which scene it is about. */
  readonly started: boolean;
}

export const UP_NEXT_EMPTY: UpNextState = {
  items: [], history: [], loading: false, failed: false, loadingMore: false, moreFailed: false, exhausted: false,
  gapAt: 0, gap: 0, playingId: null, generation: 0, started: false,
};

// ---------------------------------------------------------------------------------------------------------------------
// Pure rules
// ---------------------------------------------------------------------------------------------------------------------

/** UpNextState.next: the first card that is not the marked one (Next and autoplay never land on the playing card). */
export function upNextNextOf(items: ReadonlyArray<SceneCardFields>, playingId: string | null): SceneCardFields | null {
  for (const c of items) if (c.id !== playingId) return c;
  return null;
}

/** The ids a read must not return again: the playing scene, the scenes played in this visit and the cards that stay in the list
 *  (up_next_feed.dart:689-692, :336-341). */
export function upNextExcluded(current: string | null, played: Iterable<string>, history: Iterable<string>, kept: ReadonlyArray<SceneCardFields>): Set<string> {
  const s = new Set<string>();
  if (current !== null) s.add(current);
  for (const id of played) s.add(id);
  for (const id of history) s.add(id);
  for (const c of kept) s.add(c.id);
  return s;
}

/** The merge rule (up_next_feed.dart:693-699): the kept cards, then the page's cards in the page's order, a card already excluded or
 *  already on the page left out. `excluded` is updated with what was added. */
export function upNextMerge(kept: ReadonlyArray<SceneCardFields>, page: ReadonlyArray<SceneCardFields>, excluded: Set<string>): SceneCardFields[] {
  const out: SceneCardFields[] = [...kept];
  for (const c of page) {
    if (excluded.has(c.id)) continue;
    excluded.add(c.id);
    out.push(c);
  }
  return out;
}

/** The memory window (up_next_feed.dart:700-713): past `UP_NEXT_WINDOW_ITEMS` the oldest page after the first `UP_NEXT_LOW_WATER`
 *  cards (the ones autoplay and Next take) is dropped; its positions stay as still placeholders so the list never jumps. */
export function upNextWindow(items: ReadonlyArray<SceneCardFields>, gapAt: number, gap: number):
  { readonly items: ReadonlyArray<SceneCardFields>; readonly gapAt: number; readonly gap: number } {
  let list = items;
  let at = gapAt;
  let dropped = gap;
  while (list.length > UP_NEXT_WINDOW_ITEMS) {
    if (dropped === 0) at = Math.min(UP_NEXT_LOW_WATER, list.length);
    const drop = Math.min(UP_NEXT_PAGE_SIZE, list.length - at);
    if (drop <= 0) break;
    list = [...list.slice(0, at), ...list.slice(at + drop)];
    dropped += drop;
  }
  return { items: list, gapAt: at, gap: dropped };
}

/** Previous (player_screen_controls.dart:315-327, fork `seekToPrevious`): restart when the video is ready and past 3 s or when nothing was
 *  played before in this visit, else the scene played before. While the video is not ready there is nothing to restart: the scene
 *  before when there is one, else nothing. */
export function previousAction(args: { readonly ready: boolean; readonly positionSec: number; readonly hasPrevious: boolean }): "restart" | "previous" | "none" {
  if (!args.ready) return args.hasPrevious ? "previous" : "none";
  if (args.positionSec > UP_NEXT_RESTART_SEC || !args.hasPrevious) return "restart";
  return "previous";
}

// ---------------------------------------------------------------------------------------------------------------------
// The feed
// ---------------------------------------------------------------------------------------------------------------------

/** The feeds alive (one per visit). The queue seam (SO-22, SO-29) tells them when the ids of its block change, so a scene of the block that an earlier
 *  read already put among the suggestions leaves them. */
const liveFeeds = new Set<UpNextFeed>();
export function notifyExcludeChanged(): void {
  for (const f of [...liveFeeds]) f.excludeChanged();
}
/** SO-25 / SO-29: the queue seam is about to move Stash's queue to `target` (null: a scene it does not know yet, Stash's own next / previous page). The
 *  feeds treat the scene that arrives next as a move of the visit (the played scenes and the history stay), not as a new visit. */
export function notifyQueueMove(target: string | null): void {
  for (const f of [...liveFeeds]) f.expectQueueMove(target);
}

export class UpNextFeed {
  private st: UpNextState = UP_NEXT_EMPTY;
  private readonly listeners = new Set<() => void>();
  private about: UpNextAbout | null = null;
  private current: string | null = null;
  private listFor: string | null = null;
  private exhaustedFlag = false;
  private reading = false;
  private serial = 0;
  private replace = false;
  private disposed = false;
  /** A queue move was asked for (the scene it leads to, or null when not known): the next scene that arrives is the visit's move, not a new visit. */
  private queueMove: { readonly target: string | null } | null = null;
  /** Every scene listed or played in this visit (so a later page never repeats one). */
  private readonly listed = new Set<string>();
  /** Cards of played scenes, so Previous can put them back in the list. */
  private readonly played = new Map<string, SceneCardFields>();

  constructor(private readonly source: UpNextSource) { liveFeeds.add(this); }

  state(): UpNextState { return this.st; }
  subscribe(l: () => void): () => void { this.listeners.add(l); return () => { this.listeners.delete(l); }; }
  dispose(): void { this.disposed = true; this.serial += 1; this.listeners.clear(); liveFeeds.delete(this); }
  expectQueueMove(target: string | null): void { if (!this.disposed) this.queueMove = { target }; }
  /** SO-29: the scenes of the Queue block never stay among the suggestions (the playing card, marked, stays: it is the scene on screen). */
  excludeChanged(): void {
    if (this.disposed) return;
    const ban = new Set(currentSeams().queue.excludeIds());
    if (ban.size === 0) return;
    const { items, gapAt } = this.st;
    const kept: SceneCardFields[] = [];
    let before = 0;
    items.forEach((c, i) => {
      if (ban.has(c.id) && c.id !== this.st.playingId) { if (i < gapAt) before += 1; } else kept.push(c);
    });
    if (kept.length === items.length) return;
    this.set({ items: kept, gapAt: gapAt - before });
  }
  /** A scene was deleted: it leaves the history (Previous never opens it), the played cards and the list. */
  forget(id: string): void {
    if (this.disposed) return;
    this.played.delete(id);
    this.listed.add(id);
    this.set({ history: this.st.history.filter((h) => h !== id), items: this.st.items.filter((c) => c.id !== id || c.id === this.st.playingId) });
  }
  hasNext(): boolean { return upNextNextOf(this.st.items, this.st.playingId) !== null; }
  hasPrevious(): boolean { return this.st.history.length > 0; }
  /** The card of a scene played in this visit (or listed), if known. */
  cardOf(id: string): SceneCardFields | null {
    const p = this.played.get(id);
    if (p !== undefined) return p;
    return this.st.items.find((c) => c.id === id) ?? null;
  }

  private set(patch: Partial<UpNextState>): void {
    this.st = { ...this.st, ...patch };
    for (const l of [...this.listeners]) { try { l(); } catch { /* a listener never breaks the others */ } }
  }

  /** A scene starts playing: reads its recommendations (up_next_feed.dart:318-348).
   *  First call: the list for that scene. The same scene again: nothing. A scene the visit moved to (advance, take): the list is
   *  re-ranked for it, the old list stays until the new one is read, then swaps once; scenes played here never come back.
   *  A scene after `back`: the list stays. A scene the Stash queue moved to (`notifyQueueMove`) counts as a move of the visit. A scene the visit did not move to: its own list from scratch. */
  start(about: UpNextAbout): void {
    if (this.disposed) return;
    const moved = this.current === about.id;
    const queued = this.queueMove !== null && (this.queueMove.target === null || this.queueMove.target === about.id);
    this.queueMove = null;
    if (this.about !== null && !moved) {
      if (queued && this.current !== null) this.moveTo(about, this.current); // a Stash queue move (SO-25 / SO-29): the visit goes on, its memory stays
      else this.reset();
    }
    this.current = about.id;
    this.played.set(about.id, about);
    if (this.about === null) {
      this.about = about;
      this.listFor = about.id;
      this.set({ started: true });
      void this.read(true);
      return;
    }
    if (this.listFor === about.id) return;
    this.listFor = about.id;
    this.about = about;
    this.replace = true;
    // Only scenes played here are left out; the rest of the old list may be ranked again for the new scene.
    this.listed.clear();
    for (const id of this.played.keys()) this.listed.add(id);
    for (const id of this.st.history) this.listed.add(id);
    void this.read(true);
  }

  private reset(): void {
    this.serial += 1;
    this.about = null; this.listFor = null; this.current = null;
    this.exhaustedFlag = false; this.reading = false; this.replace = false;
    this.listed.clear(); this.played.clear();
    this.set({ ...UP_NEXT_EMPTY });
  }

  retry(): void {
    if (this.disposed || this.about === null || !this.st.failed) return;
    void this.read(true);
  }

  loadMore(): void {
    if (this.disposed || this.about === null || this.st.loading || this.st.failed) return;
    void this.read(false);
  }

  /** A card near the end of the list is on screen: the next page is read (never twice at once; not again after a failure until Retry). */
  nearEnd(): void {
    const s = this.st;
    if (this.disposed || this.exhaustedFlag || this.reading || s.moreFailed || s.loading || s.failed || s.items.length === 0) return;
    this.loadMore();
  }

  /** The visit moves on from `fromId` to the first card (end of scene, autoplay, Next). Returns it, or null when there is none. */
  advance(fromId: string): SceneCardFields | null {
    if (this.disposed) return null;
    const n = upNextNextOf(this.st.items, this.st.playingId);
    if (n === null) return null;
    this.moveTo(n, fromId);
    return n;
  }

  /** The visit moves on from `fromId` to the card `id` (a pick). A tap on the marked card does nothing. */
  take(id: string, fromId: string): SceneCardFields | null {
    if (this.disposed || id === this.st.playingId) return null;
    const c = this.st.items.find((i) => i.id === id);
    if (c === undefined) return null;
    this.moveTo(c, fromId);
    return c;
  }

  /** Previous: back to the scene played before `currentId`; the current scene goes back to the head of the list. Returns the id or null. */
  back(currentId: string): string | null {
    const h = this.st.history;
    if (this.disposed || h.length === 0) return null;
    const prev = h[h.length - 1];
    const cur = this.played.get(currentId) ?? null;
    const gapAt = this.gapAfterRemoval(currentId) + (cur === null ? 0 : 1);
    // A re-rank in flight is about the scene being left: drop it, so it cannot replace the list once the scene is back at the head.
    const dropRead = this.replace;
    if (dropRead) { this.serial += 1; this.reading = false; }
    this.replace = false;
    const items = [...(cur !== null ? [cur] : []), ...this.st.items.filter((c) => c.id !== currentId)];
    this.set({
      ...(dropRead ? { loading: false, loadingMore: false } : {}),
      history: h.slice(0, h.length - 1),
      items,
      gapAt: this.st.gap === 0 ? 0 : gapAt,
      playingId: null,
    });
    if (cur !== null) this.listed.add(cur.id);
    this.current = prev;
    this.listFor = prev;
    return prev;
  }

  private gapAfterRemoval(id: string): number {
    const s = this.st;
    for (let i = 0; i < s.gapAt && i < s.items.length; i++) if (s.items[i].id === id) return s.gapAt - 1;
    return s.gapAt;
  }

  private moveTo(c: SceneCardFields, fromId: string): void {
    this.played.set(c.id, c);
    this.current = c.id;
    // A For you list is re-ranked for `c` right after the move (`start`): until then it stays as it is, `c` marked as playing, and
    // swaps once (up_next_feed.dart:512-536). Only a card marked by an earlier move (now history) leaves now.
    const drop = this.st.playingId;
    const gapAt = drop === null ? this.st.gapAt : this.gapAfterRemoval(drop);
    const items = drop === null ? this.st.items : this.st.items.filter((i) => i.id !== drop);
    const ahead = items.slice(0, gapAt).some((i) => i.id !== c.id);
    this.set({
      history: [...this.st.history.filter((id) => id !== fromId), fromId],
      items, gapAt, gap: ahead ? this.st.gap : 0, playingId: c.id,
    });
  }

  private async read(restart: boolean): Promise<void> {
    const about = this.about;
    if (about === null) return;
    if (!restart && (this.exhaustedFlag || this.reading)) return;
    const serial = ++this.serial;
    this.reading = true;
    if (restart) {
      this.exhaustedFlag = false;
      this.set({ loading: this.st.items.length === 0, failed: false, exhausted: false });
    } else {
      this.set({ loadingMore: true, moreFailed: false });
    }
    let r: Result<ReadonlyArray<SceneCardFields>>;
    try {
      r = await this.source.page(about, { restart, count: UP_NEXT_PAGE_SIZE });
    } catch (e) {
      r = { ok: false, error: toastyError("unknown", e instanceof Error ? e.message : String(e), { operation: "watch.upNext" }) };
    }
    if (this.disposed || serial !== this.serial) return;
    this.reading = false;
    const replace = this.replace;
    this.replace = false;
    if (r.ok) {
      const value = r.value;
      if (replace && value.length === 0) {
        // Nothing came back for the new scene: the rows that are shown stay (like a failed re-rank); nothing more is asked for.
        this.exhaustedFlag = true;
        this.set({ loading: false, loadingMore: false, exhausted: true });
        return;
      }
      if (value.length === 0) this.exhaustedFlag = true;
      // The re-ranked list takes the old one's place in one swap (the mark goes with the old list).
      const kept = replace ? [] : this.st.items;
      const excluded = upNextExcluded(this.current, [], this.st.history, kept);
      for (const id of this.listed) excluded.add(id);
      // SO-29: a scene of the Queue block is not suggested (not remembered as listed: once it leaves the block it may be suggested again).
      const blocked = new Set(currentSeams().queue.excludeIds());
      for (const id of blocked) if (id !== this.current) excluded.add(id);
      const merged = upNextMerge(kept, value, excluded);
      for (const id of excluded) if (!blocked.has(id) || this.listed.has(id)) this.listed.add(id);
      const w = upNextWindow(merged, replace ? 0 : this.st.gapAt, replace ? 0 : this.st.gap);
      this.set({
        loading: false, failed: false, loadingMore: false, moreFailed: false, exhausted: this.exhaustedFlag,
        items: w.items, gapAt: w.gapAt, gap: w.gap,
        ...(replace ? { playingId: null, generation: this.st.generation + 1 } : {}),
      });
      // Everything on this page was already played or listed.
      if (value.length > 0 && this.st.items.length < UP_NEXT_LOW_WATER) void this.read(false);
    } else if (replace) {
      // A failed re-rank quietly keeps the list that is shown.
      this.set({ loading: false, loadingMore: false });
    } else {
      this.set({ loading: false, loadingMore: false, failed: this.st.items.length === 0, moreFailed: this.st.items.length > 0 });
    }
  }
}
