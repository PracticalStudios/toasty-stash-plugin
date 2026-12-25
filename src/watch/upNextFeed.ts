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
/** Pages in a row that may add nothing new before the low-water re-read stops (a long list whose next pages were all listed already). */
export const UP_NEXT_MAX_EMPTY_READS = 5;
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
  /** Asked once after each page that returned: true when that page went on from the first video (a playlist with Loop on), so videos played before
   *  in this visit may come again (up_next_feed.dart:616-633). For you has no such thing. */
  rewound?(): boolean;
  /** True when the next order may start with the video that played last (a playlist with Loop and Shuffle both on): while a move waits for its
   *  re-ranked list, that video stays among the upcoming ones when nothing else is left, so Next always has a target. */
  mayRepeat?(): boolean;
  /** The next reads are for a scene the browser's Back / Forward returned to (true) or for a move of the visit (false): a shuffled playlist keeps
   *  its order (its seed) while true, so Back and Forward never change the address's seed. */
  keepOrder?(on: boolean): void;
  /** True while a move can always find a next video, even when none is known yet (a playlist with Loop on and more than one video): Next stays
   *  usable then and a press waits for the list that is being read (it is kept, not dropped). */
  endless?(): boolean;
  /** True for a list with its own order (a playlist, Watch later, a search list's Play all; the app's "a playlist keeps its own order (no re-rank)",
   *  up_next_feed.dart start()): the next scene is the entry after the scene on screen in that order, whatever the visit played before, so the feed
   *  leaves no scene out of a read except the one on screen. Ranked feeds (For you) leave the played scenes out and hold the scenes ahead after a Back. */
  readonly ordered?: boolean;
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
  /** An ordered list's shown rows may not be the entries after the scene on screen yet (a Back / Forward, a pick past the first card): none of them is a
   *  Next target until the list read for that scene lands. */
  readonly stale?: boolean;
  /** One Next press is kept: it is carried out when a next scene is known (the page does it), or dropped when none comes. */
  readonly queued: boolean;
}

export const UP_NEXT_EMPTY: UpNextState = {
  items: [], history: [], loading: false, failed: false, loadingMore: false, moreFailed: false, exhausted: false,
  gapAt: 0, gap: 0, playingId: null, generation: 0, started: false, queued: false,
};

/** A re-rank that failed (a read that timed out) while no next scene is known is tried again by itself, this many times, after these waits (ms). */
export const UP_NEXT_RERANK_RETRY_MS: ReadonlyArray<number> = [600, 1500, 3500, 7000];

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
/** Called by the watch page's services when the saved state hides or blocks scenes that were listed without it. */
export function hideBlockedInUpNext(ids: ReadonlySet<string>): void {
  for (const f of [...liveFeeds]) f.hideBlocked(ids);
}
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
  /** Low-water re-reads in a row that added no card (reset by a restart read or a read that adds). */
  private emptyReads = 0;
  /** A page that went round to the first video (Loop) added no card: the whole cycle is listed already, so the list is complete until the next
   *  re-rank (`read(true)` clears it). Without it a short Loop list kept asking for "the next page" for ever (a read every ~25 ms). */
  private cycleListed = false;
  private disposed = false;
  /** A Next press kept while no next scene is known (one at most); carried out by the page when the list lands. */
  private queuedNext = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private rerankRetries = 0;
  /** A re-rank failed and no next scene is known (retries may still be under way): the list shows its failed row, and Try again reads the re-rank again. */
  private gaveUp = false;
  /** After a Back / Forward: the cards of the visit's scenes after the entry on screen, in visit order; they head the re-ranked list, and stay until a re-rank succeeds (a retry reads with them too). */
  private ahead: SceneCardFields[] = [];
  /** A queue move was asked for (the scene it leads to, or null when not known): the next scene that arrives is the visit's move, not a new visit. */
  private queueMove: { readonly target: string | null } | null = null;
  /** Every scene listed or played in this visit (so a later page never repeats one). */
  private readonly listed = new Set<string>();
  /** Cards of played scenes, so Previous can put them back in the list. */
  private readonly played = new Map<string, SceneCardFields>();
  /** The scenes of this visit in the order of the browser's history entries (a move pushes one; Previous pushes one), and the place of the entry on screen:
   *  a Back or Forward to a scene of the visit rebuilds `history` from it, so Previous still works there. */
  private trail: string[] = [];
  private trailAt = -1;

  constructor(private readonly source: UpNextSource) { liveFeeds.add(this); }

  state(): UpNextState { return this.st; }
  subscribe(l: () => void): () => void { this.listeners.add(l); return () => { this.listeners.delete(l); }; }
  dispose(): void { this.disposed = true; this.serial += 1; this.clearRetry(); this.listeners.clear(); liveFeeds.delete(this); }
  /** The source says a next scene always comes (Loop on): Next is usable also while the list is being read. */
  endless(): boolean { return this.source.endless?.() === true; }
  private clearRetry(): void { if (this.retryTimer !== null) { clearTimeout(this.retryTimer); this.retryTimer = null; } }
  /** A Next press while no next scene is known: kept (one at most; a second press in the same wait is the same press). When no read is under way
   *  (an earlier one failed for good) the list is read again now. */
  queueNext(): void {
    if (this.disposed || this.queuedNext) return;
    this.queuedNext = true;
    this.set({ queued: true });
    // Before the visit's first scene has started (its loading frame) the press is only kept: `start` reads the list, the page carries the press out once a next scene is known.
    if (this.about !== null && this.arriving === null && this.jumping === null && !this.reading && !this.hasNext() && this.retryTimer === null) { this.rerankRetries = 0; this.replace = this.st.items.length > 0 || this.ahead.length > 0 || this.gaveUp; void this.read(true); }
  }
  /** True once when a press is kept: the caller carries it out now (it clears the keeping, so it cannot be carried out twice). */
  takeQueued(): boolean {
    if (!this.queuedNext) return false;
    this.queuedNext = false;
    this.set({ queued: false });
    return true;
  }
  /** The kept press is dropped when nothing is read or scheduled that could give a next scene. */
  private settleQueue(): void {
    if (this.disposed || !this.queuedNext || this.jumping !== null || this.hasNext() || this.reading || this.retryTimer !== null) return;
    this.queuedNext = false;
    this.set({ queued: false });
  }
  /** A re-rank failed and no next scene is known: read again after a short wait (a few times), so a stall of the server never leaves Next without a target. */
  private scheduleRetry(): void {
    if (this.disposed || this.retryTimer !== null || this.hasNext() || this.rerankRetries >= UP_NEXT_RERANK_RETRY_MS.length) return;
    const wait = UP_NEXT_RERANK_RETRY_MS[this.rerankRetries];
    this.rerankRetries += 1;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.disposed || this.about === null || this.reading || this.hasNext()) { this.settleQueue(); return; }
      this.replace = this.st.items.length > 0 || this.ahead.length > 0 || this.gaveUp;
      void this.read(true);
    }, wait);
  }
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
  /** Play all: a row of the opened list was pressed: the scene that arrives next is the visit's move; an ordered list's shown rows are not its followers yet. */
  jumpTo(id: string): void {
    if (this.disposed) return;
    this.expectQueueMove(id);
    if (!this.ordered) return;
    this.dropQueued(); // a Next kept for an earlier row goes with that row
    // Until that scene starts nothing is upcoming, whatever a read in flight brings: a Next press is only kept.
    this.jumping = this.arriving = id;
    this.clearRetry();
    this.set({ stale: true });
  }
  /** The row pressed by `jumpTo`, until a scene starts. */
  private jumping: string | null = null;
  /** The kept Next press is forgotten (a suggestion was opened, the list is left). */
  dropQueued(): void { if (this.queuedNext) { this.queuedNext = false; this.set({ queued: false }); } }
  /** The saved state (Never show, hidden) came after the suggestions were listed without it: those scenes leave the list and the buffered next ones (the playing scene stays). */
  hideBlocked(ids: ReadonlySet<string>): void {
    if (this.disposed) return;
    this.ahead = this.ahead.filter((c) => !ids.has(c.id));
    const { items, gapAt } = this.st;
    const kept: SceneCardFields[] = [];
    let before = 0;
    items.forEach((c, i) => {
      if (ids.has(c.id) && c.id !== this.st.playingId) { if (i < gapAt) before += 1; } else kept.push(c);
    });
    if (kept.length === items.length) return;
    this.set({ items: kept, gapAt: gapAt - before });
  }
  /** A scene was deleted: it leaves the history (Previous never opens it), the played cards and the list. */
  forget(id: string): void {
    if (this.disposed) return;
    this.played.delete(id);
    this.listed.add(id);
    const at = this.trailAt;
    this.trail = this.trail.filter((t, i) => { if (t === id && i <= at) this.trailAt -= 1; return t !== id; });
    this.set({ history: this.st.history.filter((h) => h !== id), items: this.st.items.filter((c) => c.id !== id || c.id === this.st.playingId) });
  }
  private get ordered(): boolean { return this.source.ordered === true; }
  /** The scene a Back / Forward is bringing the page to, until `start` is called for it (the page's scene is still loading): the shown rows are about the
   *  scene left, so on an ordered list none of them is a Next target meanwhile, and a Next press is only kept (the read for the scene follows its `start`). */
  private arriving: string | null = null;
  arrive(id: string): void {
    if (this.disposed || !this.ordered || this.about === null || this.current === id || !this.trail.includes(id)) return;
    this.arriving = id;
    this.set({ stale: true });
  }
  hasNext(): boolean { return this.st.stale !== true && this.jumping === null && upNextNextOf(this.st.items, this.st.playingId) !== null; }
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
  start(about: UpNextAbout, viaHistory = false): void {
    if (this.disposed) return;
    const wasArriving = this.arriving !== null;
    this.arriving = null;
    // Another scene than the pressed row started (Back before it loaded): the Next kept for that row goes.
    if (this.jumping !== null && this.jumping !== about.id) this.dropQueued();
    this.jumping = null;
    const moved = this.current === about.id;
    const queued = this.queueMove !== null && (this.queueMove.target === null || this.queueMove.target === about.id);
    this.queueMove = null;
    // `viaHistory`: the browser's Back / Forward brought the page here. To a scene of this visit (not a move of ours): the memory stays and Previous works from there (`returnTo`).
    const returned = viaHistory && !moved && !queued && this.about !== null && this.returnTo(about.id);
    this.source.keepOrder?.(returned);
    if (this.about !== null && !moved && !returned) {
      if (queued && this.current !== null) this.moveTo(about, this.current); // a Stash queue move (SO-25 / SO-29): the visit goes on, its memory stays
      else this.reset();
    }
    this.current = about.id;
    this.played.set(about.id, about);
    if (this.about === null) {
      this.trail = [about.id]; this.trailAt = 0;
      this.about = about;
      this.listFor = about.id;
      this.set({ started: true });
      void this.read(true);
      return;
    }
    if (this.listFor === about.id) { if (wasArriving) this.set({ stale: false }); return; }
    this.listFor = about.id;
    this.about = about;
    this.replace = true;
    this.clearRetry(); this.rerankRetries = 0;
    // Only scenes played here are left out; the rest of the old list may be ranked again for the new scene.
    this.listed.clear();
    // An ordered list leaves nothing out of its read but the scene on screen (the entry after it in the list's order is the next scene).
    if (!this.ordered) {
      for (const id of this.played.keys()) this.listed.add(id);
      for (const id of this.st.history) this.listed.add(id);
    } else if (returned) this.set({ stale: true });
    // After a Back / Forward the scenes of the visit after the entry on screen come first, in visit order, as the way Next goes on (the app's Previous
    // puts the scene left back at the head the same way); the ranked suggestions after them never repeat them.
    this.ahead = returned && !this.ordered ? this.aheadOf(about.id) : [];
    void this.read(true);
  }

  /** A Back / Forward arrived at scene `id`: when the visit has it in its trail (nearest to the entry on screen, the one before or after first), the
   *  history becomes the scenes before that entry, so Previous goes to the scene before it. False when the visit does not know the scene. */
  private aheadOf(id: string): SceneCardFields[] {
    const seen = new Set<string>([id, ...this.st.history]);
    const out: SceneCardFields[] = [];
    for (let i = this.trailAt + 1; i < this.trail.length; i++) {
      const c = this.played.get(this.trail[i]);
      if (c !== undefined && !seen.has(c.id)) { seen.add(c.id); out.push(c); }
    }
    return out;
  }

  private returnTo(id: string): boolean {
    const t = this.trail;
    let best = -1;
    for (const d of [-1, 1]) if (t[this.trailAt + d] === id) { best = this.trailAt + d; break; }
    if (best < 0) for (let i = 0; i < t.length; i++) if (t[i] === id && (best < 0 || Math.abs(i - this.trailAt) < Math.abs(best - this.trailAt))) best = i;
    if (best < 0) return false;
    this.trailAt = best;
    const seen = new Set<string>();
    const before: string[] = [];
    for (let i = best - 1; i >= 0; i--) if (t[i] !== id && !seen.has(t[i])) { seen.add(t[i]); before.unshift(t[i]); }
    // The scene on screen is never a Next target: when the shown list holds its card, that card is the marked one.
    this.set({ history: before, playingId: this.st.items.some((c) => c.id === id) ? id : null });
    return true;
  }

  private reset(): void {
    this.trail = []; this.trailAt = -1;
    this.serial += 1;
    this.clearRetry(); this.rerankRetries = 0; this.queuedNext = false; this.arriving = null;
    this.about = null; this.listFor = null; this.current = null;
    this.exhaustedFlag = false; this.reading = false; this.replace = false; this.ahead = []; this.gaveUp = false;
    this.listed.clear(); this.played.clear();
    this.set({ ...UP_NEXT_EMPTY });
  }

  /** The source's order changed (a playlist's Shuffle or Loop toggle, up_next_feed.dart:441-465): the list is read again for the playing scene and
   *  swaps in once; the scenes played in this visit stay left out (a playlist with Loop on lets them come again by itself). */
  reread(): void {
    if (this.disposed || this.about === null) return;
    this.source.keepOrder?.(false);
    this.replace = true;
    this.ahead = [];
    this.listed.clear();
    for (const id of this.played.keys()) this.listed.add(id);
    for (const id of this.st.history) this.listed.add(id);
    this.exhaustedFlag = false;
    void this.read(true);
  }

  retry(): void {
    if (this.disposed || this.about === null || !this.st.failed) return;
    if (this.gaveUp) { this.clearRetry(); this.rerankRetries = 0; this.replace = true; this.set({ moreFailed: false }); }
    void this.read(true);
  }

  loadMore(): void {
    if (this.disposed || this.about === null || this.st.loading || (this.st.failed && !this.gaveUp)) return;
    if (this.gaveUp) { this.clearRetry(); this.rerankRetries = 0; this.replace = this.st.items.length > 0 || this.ahead.length > 0 || this.gaveUp; this.set({ moreFailed: false }); void this.read(true); return; }
    void this.read(false);
  }

  /** A card near the end of the list is on screen: the next page is read (never twice at once; not again after a failure until Retry). */
  nearEnd(): void {
    const s = this.st;
    if (this.disposed || this.exhaustedFlag || this.cycleListed || this.reading || s.moreFailed || s.loading || s.failed || s.items.length === 0) return;
    this.loadMore();
  }

  /** The visit moves on from `fromId` to the first card (end of scene, autoplay, Next). Returns it, or null when there is none. */
  advance(fromId: string): SceneCardFields | null {
    if (this.disposed) return null;
    if (this.st.stale === true || this.jumping !== null) return null;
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
    const first = upNextNextOf(this.st.items, this.st.playingId);
    this.moveTo(c, fromId);
    if (this.ordered && first?.id !== c.id) this.set({ stale: true });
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
    this.ahead = [];
    const items = [...(cur !== null ? [cur] : []), ...this.st.items.filter((c) => c.id !== currentId)];
    this.set({
      ...(dropRead ? { loading: false, loadingMore: false } : {}),
      stale: false,
      history: h.slice(0, h.length - 1),
      items,
      gapAt: this.st.gap === 0 ? 0 : gapAt,
      playingId: null,
    });
    if (cur !== null) this.listed.add(cur.id);
    this.trail = [...this.trail.slice(0, this.trailAt + 1), prev]; this.trailAt = this.trail.length - 1; // the page pushes an entry for it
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
    this.trail = [...this.trail.slice(0, this.trailAt + 1), c.id]; this.trailAt = this.trail.length - 1; // the page pushes (or replaces) an entry for it
    // A For you list is re-ranked for `c` right after the move (`start`): until then it stays as it is, `c` marked as playing, and
    // swaps once (up_next_feed.dart:512-536). Only a card marked by an earlier move (now history) leaves now.
    const drop = this.st.playingId;
    const gapAt = drop === null ? this.st.gapAt : this.gapAfterRemoval(drop);
    let items = drop === null ? this.st.items : this.st.items.filter((i) => i.id !== drop);
    // Loop + Shuffle: the new random order may start with the scene just left, and the read of that order can take longer than the next press.
    // Nothing else left to take: the card left stays at the end until the re-ranked list swaps in (it replaces the whole list), so Next is never
    // without a target (it was unavailable until that read ended).
    // (Also at the first move, when no card is marked yet: the scene left is the card then.)
    if (upNextNextOf(items, c.id) === null && this.source.mayRepeat?.() === true) {
      const left = this.st.items.find((i) => i.id === drop) ?? this.played.get(fromId);
      if (left !== undefined && left.id !== c.id && !items.some((i) => i.id === left.id)) items = [...items, left];
    }
    const ahead = items.slice(0, gapAt).some((i) => i.id !== c.id);
    this.set({
      history: [...this.st.history.filter((id) => id !== fromId), fromId],
      items, gapAt, gap: ahead ? this.st.gap : 0, playingId: c.id,
    });
  }

  private async read(restart: boolean): Promise<void> {
    await this.readOnce(restart);
    this.settleQueue();
  }

  private async readOnce(restart: boolean): Promise<void> {
    const about = this.about;
    if (about === null) return;
    if (!restart && (this.exhaustedFlag || this.cycleListed || this.reading)) return;
    const serial = ++this.serial;
    this.reading = true;
    if (restart) {
      // The row of a failed re-rank is about a list with no next scene: when the list has one again (a Back to an earlier scene), the row goes now,
      // so a failed re-rank that follows shows no row that does not match, and Try again never reads a page for a row about the re-rank.
      const staleRow = this.gaveUp && this.hasNext();
      const keepFailed = this.gaveUp && this.st.items.length === 0; // a list with no rows shows its failed line (the only one it draws) while the retries go on
      this.gaveUp = false;
      this.emptyReads = 0;
      this.cycleListed = false;
      this.exhaustedFlag = false;
      this.set({ loading: this.st.items.length === 0 && !keepFailed, failed: keepFailed, exhausted: false, ...(staleRow ? { moreFailed: false } : {}) });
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
    const ahead = replace && r.ok ? this.ahead : [];
    if (replace && r.ok) this.ahead = [];
    if (r.ok) {
      const value = r.value;
      if (value.length > 0) this.rerankRetries = 0;
      if (replace && value.length === 0) {
        // Nothing came back for the new scene: the rows that are shown stay (like a failed re-rank); nothing more is asked for.
        this.exhaustedFlag = true;
        // (An ordered list answers for itself: nothing after this scene means nothing is shown as upcoming, e.g. after Loop was turned off at the last video.)
        this.set({ loading: false, loadingMore: false, exhausted: true, moreFailed: false, failed: false, ...(ahead.length > 0 || this.st.stale === true || this.ordered ? { items: ahead, gapAt: 0, gap: 0, playingId: null } : {}), stale: false });
        if (this.endless()) this.scheduleRetry();
        return;
      }
      if (value.length === 0) { this.exhaustedFlag = true; if (this.endless()) this.scheduleRetry(); }
      // The re-ranked list takes the old one's place in one swap (the mark goes with the old list).
      const kept = replace ? ahead : this.st.items;
      const rewound = this.source.rewound?.() === true;
      // A playlist on Loop went on from its first video: only the playing scene and the kept cards stay out; the rest may come again.
      const excluded = rewound || this.ordered ? upNextExcluded(this.current, [], [], kept) : upNextExcluded(this.current, [], this.st.history, kept);
      if (rewound) this.listed.clear();
      else if (!this.ordered) for (const id of this.listed) excluded.add(id);
      // SO-29: a scene of the Queue block is not suggested (not remembered as listed: once it leaves the block it may be suggested again).
      const blocked = new Set(currentSeams().queue.excludeIds());
      for (const id of blocked) if (id !== this.current) excluded.add(id);
      const merged = upNextMerge(kept, value, excluded);
      const added = merged.length - kept.length;
      if (replace && merged.length === 0 && !rewound && value.length > 0 && this.source.endless?.() === true) {
        // Every card of the re-ranked page was played in this visit already (a Loop playlist that went round meanwhile): the list that is shown stays, with its
        // cards, so Next keeps its target; the next page (which goes round to the first video) is asked for at once.
        this.emptyReads += 1;
        this.set({ loading: false, loadingMore: false, stale: false });
        if (this.emptyReads < UP_NEXT_MAX_EMPTY_READS) void this.read(false);
        return;
      }
      this.emptyReads = added > 0 ? 0 : this.emptyReads + 1;
      if (rewound && added === 0) this.cycleListed = true;
      for (const id of excluded) if (!blocked.has(id) || this.listed.has(id)) this.listed.add(id);
      const w = upNextWindow(merged, replace ? 0 : this.st.gapAt, replace ? 0 : this.st.gap);
      this.set({
        loading: false, failed: false, loadingMore: false, moreFailed: false, exhausted: this.exhaustedFlag, stale: false,
        items: w.items, gapAt: w.gapAt, gap: w.gap,
        ...(replace ? { playingId: null, generation: this.st.generation + 1 } : {}),
      });
      // Everything on this page was already played or listed: ask for the next page, but only while that can still add a card. A page that went
      // round to the first video (Loop) and added nothing means the whole cycle is listed (a short playlist): reading again would give the same page.
      if (value.length > 0 && this.st.items.length < UP_NEXT_LOW_WATER && (added > 0 || (!rewound && this.emptyReads < UP_NEXT_MAX_EMPTY_READS))) void this.read(false);
    } else if (replace) {
      // A failed re-rank quietly keeps the list that is shown; when that list has no next scene left, the read is tried again by itself.
      this.set({ loading: false, loadingMore: false });
      this.scheduleRetry();
      // No next scene is known: the list's failed row shows at once (also while the retries go on quietly; a read that succeeds clears it), and its
      // Try again reads the re-rank again.
      if (!this.hasNext()) { this.gaveUp = true; this.set(this.st.items.length === 0 ? { moreFailed: true, failed: true } : { moreFailed: true }); }
    } else {
      this.set({ loading: false, loadingMore: false, failed: this.st.items.length === 0, moreFailed: this.st.items.length > 0 });
      if (this.endless()) this.scheduleRetry(); // a Loop playlist always has a next video: a read that failed is tried again by itself (a few times) while none is known
    }
  }
}
