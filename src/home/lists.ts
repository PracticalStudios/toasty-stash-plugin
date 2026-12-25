/**
 * HM-01 lists.ts: one list per Home chip (H7; app lib/features/home/state/home_lists.dart, followed state by state).
 * "For you" pages come from the shared ForYouService (consumer "home"); a front-page row lists its query, 20 per page.
 * Both grow by one page when asked (loadMore); a refresh keeps the shown list until the new one arrives (H-114).
 * Interface: src/home/api.ts (HomeList, HomeListState, createHomeRowList, createHomeForYouList, browseItemKey,
 * browseItemOfFeedItem); this file imports only types from it.
 *
 * No timers and no globals: the only asynchrony is the injected services' promises; the connection-back rule listens
 * to the injected `Online`. Every method resolves; a failure goes into the state (H7, core S2), a promise that rejects
 * anyway (a bug in a dependency) is logged through platform.log and leaves the state as it was.
 *
 * Memory is windowed (B2-4): at most HOME_WINDOW_ITEMS cards in memory; past that the oldest page is dropped from the
 * head, its positions stay (`head`, `kinds`) and a row reads it again when asked (reviveHead). For you pages are
 * one-off rankings and are not read again; a row sorted by For you never trims its head: it ends at the window instead.
 */

import type { FeedItem, Platform, Result, ToastyError, Unsubscribe } from "../core/api";
import type { GalleryCardFields, ImageCardFields, PerformerCardFields, SceneCardFields, SceneMarkerCardFields,
  StudioCardFields, TagCardFields, GroupCardFields, FindFilterType } from "../core/contract";
import { fail, isConnectivityError, ok, toastyError } from "../core/errors";
import type { BrowseItem, BrowseKind, HomeControllerDeps, HomeList, HomeListState, HomeRowQuery, HomeRowSpec,
  HomeSnapshotStore } from "./api";
import { DEFAULT_HOME_FILTER_KIT, DEFAULT_SORT_OF_KIND, HOME_ROW_WINDOW, isRandomSort } from "./rows";
import type { HomeFilterKit } from "./rows";
import type { ForYouScope } from "../foryou/api";

// =====================================================================================================================
// Items
// =====================================================================================================================

/** homeCardIdentity: "scene-12" (a scene and a gallery with the same id are two cards; H-125). */
export function browseItemKey(item: BrowseItem): string {
  return item.kind + "-" + item.id;
}

/** homeItemOf: a For you item as a Home card; null when the item carries neither card (the app skips it). */
export function browseItemOfFeedItemOrNull(item: FeedItem): BrowseItem | null {
  if (item.scene !== null) return { kind: "scene", id: item.scene.id, card: item.scene };
  if (item.gallery !== null) return { kind: "gallery", id: item.gallery.id, card: item.gallery };
  return null;
}

/** Interface form: an item without a card is a programming error (FeedItem: exactly one card is set). */
export function browseItemOfFeedItem(item: FeedItem): BrowseItem {
  const b = browseItemOfFeedItemOrNull(item);
  if (b === null) throw new Error("home: a For you item without a scene or gallery card");
  return b;
}

// =====================================================================================================================
// Constants (home_lists.dart)
// =====================================================================================================================

/** homePageSize (api.ts HOME_PAGE_SIZE). */
export const HOME_LIST_PAGE_SIZE = HOME_ROW_WINDOW;

/** Pauses (ms) before the 1st, 2nd, 3rd ... automatic re-read that the connection coming back starts; the last one repeats. A recovery
 *  after a real outage reads at once (the pause counts from the last automatic read); when lists keep failing while some other request
 *  (a Count) keeps flipping the connection to online, the re-reads slow down to one per 8 s instead of a loop. */
export const HOME_AUTO_RETRY_BACKOFF_MS: ReadonlyArray<number> = [0, 1000, 2000, 4000, 8000];
/** After this long without an automatic re-read the count starts again. */
const AUTO_RETRY_FORGET_MS = 20000;

/** Spaces out the re-reads that "the connection is back" starts (reviewed storm: a failing list read plus a succeeding Count made
 *  online flip on and off and every flip started a new read). request(run): run now when the pause is over, else once when it is. */
export class AutoRetryGate {
  private fails = 0;
  private last = -Infinity;
  private timer: number | null = null;
  private off = false;
  constructor(private readonly platform: Platform) {}

  /** `run` re-checks the need and returns true when it started a read (only a started read counts). */
  request(run: () => boolean): void {
    if (this.off || this.timer !== null) return;
    const now = this.platform.clock.nowMs();
    if (now - this.last > AUTO_RETRY_FORGET_MS) this.fails = 0;
    const wait = HOME_AUTO_RETRY_BACKOFF_MS[Math.min(this.fails, HOME_AUTO_RETRY_BACKOFF_MS.length - 1)] as number;
    const due = this.last + wait;
    if (now >= due) {
      if (run()) { this.fails++; this.last = this.platform.clock.nowMs(); }
      return;
    }
    try {
      this.timer = this.platform.scheduler.setTimeout(() => {
        this.timer = null;
        if (this.off) return;
        if (run()) { this.fails++; this.last = this.platform.clock.nowMs(); }
      }, due - now);
    } catch { /* no timer here: the next flip asks again */ }
  }

  /** A read answered: the back-off starts over (only re-reads that FAILED slow the next one down, so a real outage after a burst of
   *  flips recovers at once). */
  succeeded(): void {
    this.fails = 0;
  }

  dispose(): void {
    this.off = true;
    if (this.timer !== null) { this.platform.scheduler.clearTimeout(this.timer); this.timer = null; }
  }
}
/** homeWindowItems: most cards a list keeps in memory (8 pages). */
export const HOME_WINDOW_ITEMS = HOME_LIST_PAGE_SIZE * 8;

/** The state with the two fields the interface does not carry yet (hand-back: lines wanted in api.ts). */
export interface HomeListStateFull extends HomeListState {
  /** D145: the buffered ranking can append fewer cards than a page; its size is frozen so later pages cannot regroup
   *  the saved prefix's shelves (home_lists.dart:94-97). The For you shelf layout's `firstPage` for the tail. */
  readonly savedAppendPageSize: number;
  /** For you, still loading: the device was checked and holds no saved page (the cold-start loading look). */
  readonly savedChecked: boolean;
  /** For you: the saved page is on screen and its fresh read is in flight (the footer shows the loading state). */
  readonly freshReading?: boolean;
}

function freshState(over: Partial<HomeListStateFull>): HomeListStateFull {
  return {
    phase: "loading", items: [], head: 0, kinds: [], savedPrefix: 0, total: null, query: null, failure: null,
    loadingMore: false, moreFailure: null, exhausted: false, generation: 0, keepScroll: false, plain: false,
    savedAppendPageSize: HOME_LIST_PAGE_SIZE, savedChecked: false,
    ...over,
  };
}

interface Page {
  readonly items: ReadonlyArray<BrowseItem>;
  /** Rows: the server's total. For you: null. */
  readonly total: number | null;
  readonly exhausted: boolean;
}

/** isCancelledRead: a read dropped on purpose (aborted, superseded); it proves nothing about the server (D57.7-8). */
function isCancelled(e: ToastyError): boolean {
  return e.kind === "cancelled";
}

// =====================================================================================================================
// The shared paging (HomeListNotifier)
// =====================================================================================================================

export abstract class HomeListBase implements HomeList {
  protected st: HomeListStateFull;
  private readonly listeners = new Set<(s: HomeListState) => void>();
  private run = 0;
  private busy = false;
  /** A saved page is on screen and its first automatic read is pending (D145). */
  protected cached = false;
  /** The recorded failure came from a refresh (D57.7-8). */
  private refreshRead = false;
  private page = 0;
  /** Next pages in a row that answered without adding one new card (all repeats): the flood guard of loadMore. */
  private fruitless = 0;
  private started = false;
  protected disposed = false;
  private wasOnline: boolean;
  private offOnline: Unsubscribe | null = null;
  private readonly gate: AutoRetryGate;

  protected constructor(protected readonly deps: HomeControllerDeps, initial: HomeListStateFull) {
    this.st = initial;
    this.wasOnline = deps.online.isOnline();
    this.gate = new AutoRetryGate(deps.platform);
  }

  /** D145: For you keeps a painted saved order on automatic reads. */
  protected get retainSavedOrder(): boolean {
    return false;
  }
  /** Keys used to reject repeats (For you: the live set of shown keys, dropped cards included). */
  protected repeatKeys(): Set<string> {
    return new Set(this.st.items.map(browseItemKey));
  }
  /** Called only after the current first read was accepted. */
  protected firstPageShown(_retainedRanking: ReadonlyArray<BrowseItem> | null): void {}
  /** Before the first read of start() (For you paints its saved page here). */
  protected beforeFirstRead(): void {}
  /** Reads page `page` (0-based); `restart` starts the list over. `continueRun` (only a Retry of a failed first read passes it): a list whose
   *  source keeps a run (a For you row) continues it instead of starting a new one. It is an argument of the one call, never list state, so a refresh landing meanwhile always restarts. */
  protected abstract read(page: number, restart: boolean, continueRun?: boolean): Promise<Result<Page>>;
  /** Whether the list may drop its oldest pages past HOME_WINDOW_ITEMS (a dropped position is read again by reviveHead). A row list that
   *  cannot revive (the For you row) ends at the window instead, so it never shows a position it cannot fill. */
  protected get trimsHead(): boolean {
    return true;
  }
  /** Whether a dropped head page can be read again (rows). */
  protected get canRevive(): boolean {
    return false;
  }

  state(): HomeListStateFull {
    return this.st;
  }

  subscribe(listener: (s: HomeListState) => void): Unsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  protected set(next: HomeListStateFull): void {
    if (this.disposed) return;
    this.st = next;
    for (const l of Array.from(this.listeners)) {
      try {
        l(next);
      } catch (e) {
        this.deps.platform.log.error("[toasty] home: a list listener threw", e);
      }
    }
  }
  protected patch(p: Partial<HomeListStateFull>): void {
    this.set({ ...this.st, ...p });
  }

  /** Runs a read; a promise that rejects (a bug below) becomes an "unknown" failure and is logged. */
  private async safeRead(page: number, restart: boolean, continueRun = false): Promise<Result<Page>> {
    try {
      return await this.read(page, restart, continueRun);
    } catch (e) {
      this.deps.platform.log.error("[toasty] home: a list read threw", e);
      return fail(toastyError("unknown", "home: list read threw", { cause: e }));
    }
  }
  protected isStarted(): boolean {
    return this.started;
  }
  protected floatingRefresh(): void {
    this.floating(this.refreshWithFailure());
  }
  private floating(p: Promise<unknown>): void {
    p.catch((e: unknown) => this.deps.platform.log.error("[toasty] home: list work failed", e));
  }

  /** First page (idempotent: a second call does nothing). For you paints its saved page first (H4). */
  start(): void {
    if (this.started || this.disposed) return;
    this.started = true;
    const run = ++this.run;
    this.page = 0;
    this.busy = false;
    this.cached = false;
    this.refreshRead = false;
    // CAP-2 / H8: a list that failed while the server was unreachable reads again once the connection is back.
    this.offOnline = this.deps.online.subscribe((online) => this.onOnline(online));
    this.beforeFirstRead();
    this.floating(this.first(run, false, false));
  }

  private onOnline(online: boolean): void {
    const back = online && !this.wasOnline;
    this.wasOnline = online;
    if (!back || this.disposed) return;
    this.gate.request(() => this.autoRetryNow());
  }

  /** The re-read the connection's return asks for, when the list still needs one. True when a read was started. */
  private autoRetryNow(): boolean {
    if (this.disposed) return false;
    const s = this.st;
    const more = s.moreFailure;
    if (s.phase === "error" && isConnectivityError(s.failure ?? toastyError("unknown", ""))) {
      this.floating(this.retry());
    } else if (this.cached && more !== null && isConnectivityError(more)) {
      // The saved page was kept for lack of a server: read it now.
      if (this.retainSavedOrder && !this.refreshRead) this.floating(this.first(++this.run, false, false));
      else this.floating(this.refreshWithFailure({ keepPosition: true }));
    } else if (this.refreshRead && s.items.length > 0 && more !== null && isConnectivityError(more)) {
      // A refresh that could not reach the server reloads by itself, quietly, keeping the scroll place (D57.7-8, D170).
      this.floating(this.refreshWithFailure({ keepPosition: true }));
    } else return false;
    return true;
  }

  /** Reads page 0 and puts the list up. Returns the failure this read recorded, or null (a dropped or superseded read
   *  records and reports nothing; nothing shown: the error state is the report). home_lists.dart:258-333. */
  private async first(run: number, refresh: boolean, keepPosition: boolean, continueRun = false): Promise<ToastyError | null> {
    this.busy = true;
    // A saved page on screen while the fresh read runs: the footer shows the loading state, not an empty end slot.
    if (this.cached && this.st.items.length > 0) this.patch({ freshReading: true });
    const r = await this.safeRead(0, true, continueRun);
    if (this.disposed || run !== this.run) return null;
    this.busy = false;
    if (r.ok) {
      const v = r.value;
      this.gate.succeeded();
      this.refreshRead = false;
      this.page = 1;
      if (this.cached && this.retainSavedOrder && !refresh) {
        // D145: the painted order stays; matching cards take the fresh data in place.
        const fresh = new Map<string, BrowseItem>();
        for (const i of v.items) fresh.set(browseItemKey(i), i);
        const items = this.st.items.map((i) => fresh.get(browseItemKey(i)) ?? i);
        this.cached = false;
        this.fruitless = 0;
        // The new state is set without telling the screen, the first-page bookkeeping (the cards the next ask serves from the fresh
        // page) is done, and only then the screen is told: the list asks for more as soon as it draws the new state, and that ask
        // must find the pending page (a screen told first asked the service, got nothing back and ended the list for good).
        // An EMPTY fresh page does not end the list: only a failed or empty NEXT-page ask does (the Result tells a failed read, which
        // is never empty, from an answer with no cards; "the server has nothing more" is a next page that comes back empty).
        this.st = { ...this.st, items, exhausted: v.exhausted && v.items.length > 0, moreFailure: null, freshReading: undefined };
        this.firstPageShown(v.items);
        this.set(this.st);
        return null;
      }
      this.cached = false;
      this.fruitless = 0;
      this.st = freshState({
        phase: v.items.length === 0 ? "empty" : "ready",
        items: v.items,
        kinds: v.items.map((i) => i.kind),
        total: v.total,
        query: this.st.query,
        exhausted: v.exhausted || v.items.length === 0,
        generation: refresh ? this.st.generation + 1 : this.st.generation,
        keepScroll: refresh && keepPosition,
        plain: this.st.plain,
      });
      this.firstPageShown(null);
      this.set(this.st);
      return null;
    }
    const failure = r.error;
    if (isCancelled(failure) && !(this.cached && this.st.items.length > 0)) {
      // Dropped on purpose: what is shown stays, untouched. (A saved page whose own fresh read was dropped is not left silent:
      // it takes the failed footer below, with its Retry.)
      if (this.st.loadingMore) this.patch({ loadingMore: false });
      return null;
    }
    this.refreshRead = refresh;
    if (this.cached && this.st.items.length > 0) {
      // Offline start: the saved page stays; a refresh retries (H-117).
      this.patch({ moreFailure: failure, exhausted: true, freshReading: undefined });
    } else if (refresh && this.st.items.length > 0) {
      this.patch({ loadingMore: false, moreFailure: failure });
    } else {
      this.set(freshState({ phase: "error", failure, query: this.st.query, generation: this.st.generation,
        plain: this.st.plain }));
      return null;
    }
    return failure;
  }

  /** The next page, when the end of the list comes near (home_lists.dart:336-389). */
  async loadMore(): Promise<void> {
    if (this.disposed || this.busy || this.st.exhausted || this.st.phase !== "ready") return;
    this.refreshRead = false;
    const run = this.run;
    this.busy = true;
    this.patch({ loadingMore: true, moreFailure: null });
    const r = await this.safeRead(this.page, false);
    if (this.disposed || run !== this.run) return;
    this.busy = false;
    if (r.ok) {
      const v = r.value;
      this.page++;
      const have = this.repeatKeys();
      const added: BrowseItem[] = [];
      for (const i of v.items) {
        const k = browseItemKey(i);
        if (!have.has(k)) {
          have.add(k);
          added.push(i);
        }
      }
      let items = [...this.st.items, ...added];
      let head = this.st.head;
      // A list that cannot revive its head ends at the window: no dropped (blank) positions, memory stays at HOME_WINDOW_ITEMS cards.
      let atWindow = false;
      if (!this.trimsHead && items.length >= HOME_WINDOW_ITEMS) {
        items = items.slice(0, HOME_WINDOW_ITEMS);
        atWindow = true;
      }
      // B2-4: keep at most HOME_WINDOW_ITEMS; drop the oldest pages.
      while (this.trimsHead && items.length > HOME_WINDOW_ITEMS) {
        const drop = Math.min(HOME_LIST_PAGE_SIZE, items.length);
        items = items.slice(drop);
        head += drop;
      }
      // Flood guard: pages that answer but add nothing new ask again at once (the list asks after every draw while its end is
      // near), so three in a row end the list instead of reading forever.
      this.fruitless = added.length === 0 ? this.fruitless + 1 : 0;
      this.patch({
        items, head, kinds: atWindow ? [...this.st.kinds, ...added.map((i) => i.kind)].slice(0, head + items.length)
          : [...this.st.kinds, ...added.map((i) => i.kind)],
        total: v.total ?? this.st.total, loadingMore: false,
        exhausted: atWindow || v.exhausted || v.items.length === 0 || this.fruitless >= 3,
      });
    } else if (isCancelled(r.error)) {
      // Not a "couldn't load more" the user has to answer: no Retry block (D57.7-8).
      this.patch({ loadingMore: false });
    } else {
      this.patch({ loadingMore: false, moreFailure: r.error });
    }
  }

  /** The list scrolled back into dropped positions: reads the page just before the cards in memory again and drops
   *  the far end instead (rows only; home_lists.dart:397-441). NOT on the interface yet (hand-back). */
  async reviveHead(): Promise<void> {
    if (this.disposed || !this.canRevive || this.busy || this.st.head === 0 || this.st.phase !== "ready") return;
    const run = this.run;
    this.busy = true;
    const page = Math.floor(this.st.head / HOME_LIST_PAGE_SIZE) - 1;
    const r = await this.safeRead(page, false);
    if (this.disposed || run !== this.run) return;
    this.busy = false;
    if (!r.ok) return; // The placeholder stays and asks again when shown again (the app's rule).
    const page0 = r.value.items.slice(0, HOME_LIST_PAGE_SIZE);
    if (page0.length === 0) return;
    let items = [...page0, ...this.st.items];
    const head = Math.max(0, this.st.head - page0.length);
    let trimmed = false;
    while (items.length > HOME_WINDOW_ITEMS) {
      items = items.slice(0, items.length - HOME_LIST_PAGE_SIZE);
      this.page--;
      trimmed = true;
    }
    this.patch({
      items, head,
      kinds: trimmed ? this.st.kinds.slice(0, Math.min(this.st.kinds.length, head + items.length)) : this.st.kinds,
      exhausted: trimmed ? false : this.st.exhausted,
    });
  }

  /** Retry after a failed first page or next page (home_lists.dart:443-456). */
  async retry(): Promise<void> {
    // One press = one read: a press while a read is in flight starts none.
    if (this.disposed || this.busy) return;
    if (this.cached && this.retainSavedOrder) {
      await this.first(++this.run, this.refreshRead, false);
      return;
    }
    if (this.st.phase === "error") {
      const run = ++this.run;
      this.set(freshState({ query: this.st.query, generation: this.st.generation, plain: this.st.plain }));
      await this.first(run, false, false, true);
      return;
    }
    await this.loadMore();
  }

  /** H7 form of refreshWithFailure. */
  async refresh(opts?: { keepPosition?: boolean }): Promise<void> {
    await this.refreshWithFailure(opts);
  }

  /** A new list; the shown one stays until it arrives (H-114). Returns the failure this refresh recorded (never one
   *  left over from an earlier page, never a dropped read). keepPosition (D170): a refresh nobody asked for. */
  async refreshWithFailure(opts?: { keepPosition?: boolean }): Promise<ToastyError | null> {
    if (this.disposed) return null;
    const run = ++this.run;
    this.page = 0;
    // A page read still in flight belongs to the list being replaced; its spinner must not outlive it.
    if (this.st.loadingMore) this.patch({ loadingMore: false });
    return this.first(run, true, opts?.keepPosition === true);
  }

  shownKeys(): ReadonlySet<string> {
    return this.repeatKeys();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.run++;
    this.offOnline?.();
    this.offOnline = null;
    this.gate.dispose();
    this.listeners.clear();
  }
}

// =====================================================================================================================
// For you (HomeForYouList)
// =====================================================================================================================

export class HomeForYouListImpl extends HomeListBase {
  private readonly shown = new Set<string>();
  private pendingPage: ReadonlyArray<BrowseItem> | null = null;
  private offPlain: Unsubscribe | null = null;
  private offSettings: Unsubscribe | null = null;
  private offBlocked: Unsubscribe | null = null;

  constructor(deps: HomeControllerDeps, private readonly snapshot: HomeSnapshotStore) {
    super(deps, freshState({ plain: deps.forYou.homePlain() }));
    // The saved state (Never show, hidden cards) came after cards were served without it: those cards leave the list at once, and the
    // buffered next page and the saved snapshot lose them too.
    this.offBlocked = deps.forYou.subscribeBlocked?.((keys) => this.dropBlocked(keys)) ?? null;
    // C-H08: "not personalized yet" while Home's latest For you page is a plain pick.
    this.offPlain = deps.forYou.subscribeHomePlain((plain) => {
      if (plain !== this.st.plain) this.patch({ plain });
    });
    // H-121 (home_lists.dart:495-504, O-F22): a For you settings edit re-reads the first page, like a refresh (the shown
    // list stays until it arrives). Only a changed `revision` counts; the same view again does nothing. Like the app's
    // listener, it lives as long as the list (also while Home is not shown). Absent `settings`: nothing is wired.
    const settings = deps.settings;
    if (settings !== undefined) {
      let seen = settings.view().revision;
      this.offSettings = settings.subscribe((view) => {
        if (view.revision === seen) return;
        seen = view.revision;
        // Before start() the first read has not begun: it will read with the new settings anyway.
        if (this.disposed || !this.isStarted()) return;
        this.floatingRefresh();
      });
    }
  }

  /** Removes the cards whose keys the saved state blocks: from the shown list (its kinds and saved prefix follow), the buffered page and the snapshot. */
  private dropBlocked(keys: ReadonlySet<string>): void {
    if (this.disposed) return;
    if (this.pendingPage !== null) {
      const left = this.pendingPage.filter((i) => !keys.has(browseItemKey(i)));
      this.pendingPage = left.length === 0 ? null : left;
    }
    const items = this.st.items;
    if (!items.some((i) => keys.has(browseItemKey(i)))) return;
    const kinds = [...this.st.kinds];
    let savedPrefix = this.st.savedPrefix;
    const kept: BrowseItem[] = [];
    let removed = 0;
    items.forEach((i, at) => {
      if (!keys.has(browseItemKey(i))) { kept.push(i); return; }
      kinds.splice(this.st.head + at - removed, 1);
      if (at < this.st.savedPrefix) savedPrefix--;
      removed++;
    });
    this.patch({ items: kept, kinds, savedPrefix });
    if (kept.length > 0) this.snapshot.write(kept);
  }

  protected override get retainSavedOrder(): boolean {
    return true;
  }
  protected override repeatKeys(): Set<string> {
    return this.shown;
  }

  /** D145: paint the saved page while the ranking runs; keep its order until a refresh (home_lists.dart:518-543). */
  protected override beforeFirstRead(): void {
    if (this.st.phase !== "loading" || this.st.items.length > 0) return;
    const saved = this.snapshot.read();
    if (saved === null) {
      // Nothing saved: the loading look stays until the server answers.
      this.patch({ savedChecked: true });
      return;
    }
    for (const i of saved.items) this.shown.add(browseItemKey(i));
    this.deps.forYou.noteShownCards?.(saved.items);
    this.cached = true;
    this.set(freshState({
      phase: "ready", items: saved.items, kinds: saved.items.map((i) => i.kind), exhausted: true,
      savedPrefix: saved.items.length, plain: this.st.plain,
    }));
  }

  protected override firstPageShown(retainedRanking: ReadonlyArray<BrowseItem> | null): void {
    if (retainedRanking === null) this.shown.clear();
    for (const i of this.st.items) this.shown.add(browseItemKey(i));
    // Newcomers of the first ranked page wait for the next append instead of moving a saved card.
    const pendingKeys = new Set(this.shown);
    const pending: BrowseItem[] = [];
    for (const i of retainedRanking ?? []) {
      const k = browseItemKey(i);
      if (!pendingKeys.has(k)) {
        pendingKeys.add(k);
        pending.push(i);
      }
    }
    this.pendingPage = pending.length === 0 ? null : pending;
    if (retainedRanking !== null && pending.length > 0) this.patch({ savedAppendPageSize: pending.length });
    // H-124: save what was actually shown, only after the run guard accepted it (first 24 in order).
    if (this.st.items.length > 0) this.snapshot.write(this.st.items);
  }

  protected async read(page: number, restart: boolean): Promise<Result<Page>> {
    void page;
    if (restart) this.pendingPage = null;
    const pending = this.pendingPage;
    if (!restart && pending !== null) {
      this.pendingPage = null;
      return ok({ items: pending, total: null, exhausted: false });
    }
    const r = await this.deps.forYou.next("home", { pageSize: HOME_LIST_PAGE_SIZE, restart });
    if (!r.ok) return r;
    const cards: BrowseItem[] = [];
    for (const i of r.value) {
      const b = browseItemOfFeedItemOrNull(i);
      if (b !== null) cards.push(b);
    }
    if (!this.disposed) {
      const plain = this.deps.forYou.homePlain();
      if (plain !== this.st.plain) this.patch({ plain });
    }
    return ok({ items: cards, total: null, exhausted: r.value.length === 0 });
  }

  override dispose(): void {
    this.offPlain?.();
    this.offPlain = null;
    this.offSettings?.();
    this.offSettings = null;
    this.offBlocked?.();
    this.offBlocked = null;
    super.dispose();
  }
}

export function createHomeForYouList(deps: HomeControllerDeps, snapshot: HomeSnapshotStore): HomeForYouListImpl {
  return new HomeForYouListImpl(deps, snapshot);
}

// =====================================================================================================================
// A front-page row (HomeRowList)
// =====================================================================================================================

type CardOf = SceneCardFields | GalleryCardFields | ImageCardFields | PerformerCardFields | StudioCardFields
  | TagCardFields | GroupCardFields | SceneMarkerCardFields;

/** One list and one count operation per kind (DATA-CONTRACT: Find*Cards and Count*, Home). */
async function readKindPage(deps: HomeControllerDeps, kind: BrowseKind, find: FindFilterType,
  filter: Record<string, unknown> | null): Promise<Result<ReadonlyArray<CardOf>>> {
  const gql = deps.stash.gql;
  switch (kind) {
    case "scene": {
      const r = await gql.request("FindScenesCards", { filter: find, scene_filter: filter });
      return r.ok ? ok(r.value.findScenes.scenes) : r;
    }
    case "gallery": {
      const r = await gql.request("FindGalleriesCards", { filter: find, gallery_filter: filter });
      return r.ok ? ok(r.value.findGalleries.galleries) : r;
    }
    case "image": {
      const r = await gql.request("FindImagesCards", { filter: find, image_filter: filter });
      return r.ok ? ok(r.value.findImages.images) : r;
    }
    case "performer": {
      const r = await gql.request("FindPerformersCards", { filter: find, performer_filter: filter });
      return r.ok ? ok(r.value.findPerformers.performers) : r;
    }
    case "studio": {
      const r = await gql.request("FindStudiosCards", { filter: find, studio_filter: filter });
      return r.ok ? ok(r.value.findStudios.studios) : r;
    }
    case "tag": {
      const r = await gql.request("FindTagsCards", { filter: find, tag_filter: filter });
      return r.ok ? ok(r.value.findTags.tags) : r;
    }
    case "group": {
      const r = await gql.request("FindGroupsCards", { filter: find, group_filter: filter });
      return r.ok ? ok(r.value.findGroups.groups) : r;
    }
    case "marker": {
      const r = await gql.request("FindSceneMarkersCards", { filter: find, scene_marker_filter: filter });
      return r.ok ? ok(r.value.findSceneMarkers.scene_markers) : r;
    }
  }
}

async function readKindCount(deps: HomeControllerDeps, kind: BrowseKind, q: string | null,
  filter: Record<string, unknown> | null): Promise<Result<number>> {
  const gql = deps.stash.gql;
  const find: FindFilterType = q === null ? {} : { q };
  switch (kind) {
    case "scene": {
      const r = await gql.request("CountScenes", { filter: find, scene_filter: filter });
      return r.ok ? ok(r.value.findScenes.count) : r;
    }
    case "gallery": {
      const r = await gql.request("CountGalleries", { filter: find, gallery_filter: filter });
      return r.ok ? ok(r.value.findGalleries.count) : r;
    }
    case "image": {
      const r = await gql.request("CountImages", { filter: find, image_filter: filter });
      return r.ok ? ok(r.value.findImages.count) : r;
    }
    case "performer": {
      const r = await gql.request("CountPerformers", { filter: find, performer_filter: filter });
      return r.ok ? ok(r.value.findPerformers.count) : r;
    }
    case "studio": {
      const r = await gql.request("CountStudios", { filter: find, studio_filter: filter });
      return r.ok ? ok(r.value.findStudios.count) : r;
    }
    case "tag": {
      const r = await gql.request("CountTags", { filter: find, tag_filter: filter });
      return r.ok ? ok(r.value.findTags.count) : r;
    }
    case "group": {
      const r = await gql.request("CountGroups", { filter: find, group_filter: filter });
      return r.ok ? ok(r.value.findGroups.count) : r;
    }
    case "marker": {
      const r = await gql.request("CountSceneMarkers", { filter: find, scene_marker_filter: filter });
      return r.ok ? ok(r.value.findSceneMarkers.count) : r;
    }
  }
}

export class HomeRowListImpl extends HomeListBase {
  /** The row's total, memoized for this list until dropCounts() (the app memoizes per query shape; a user refresh
   *  drops it, D210 / review B1). */
  private countMemo: { readonly shape: string; readonly count: number } | null = null;

  constructor(readonly spec: HomeRowSpec, deps: HomeControllerDeps, private readonly kit: HomeFilterKit) {
    super(deps, freshState({ query: spec.query }));
  }

  protected override get canRevive(): boolean {
    return true;
  }

  /** A user refresh: the total is read again (H-042). */
  dropCounts(): void {
    this.countMemo = null;
  }

  protected async read(page: number, restart: boolean): Promise<Result<Page>> {
    let q: HomeRowQuery = this.st.query ?? this.spec.query;
    if (restart && page === 0 && this.st.phase !== "loading") {
      // A refresh: random rows draw a new order (H-111, Reshuffle).
      const sort = q.find.sort ?? DEFAULT_SORT_OF_KIND[q.kind];
      if (isRandomSort(sort)) {
        q = { ...q, find: { ...q.find, sort: this.kit.reshuffled(sort, (limit) => this.deps.platform.random.nextInt(limit)) } };
      }
      this.patch({ query: q });
    }
    const sort = q.find.sort ?? DEFAULT_SORT_OF_KIND[q.kind];
    const text = q.find.q === null || q.find.q.trim() === "" ? null : q.find.q.trim();
    const graph = q.filter === null ? {} : this.kit.objectFilterToGraphQL(q.filter);
    const filter = Object.keys(graph).length === 0 ? null : graph;
    const find: FindFilterType = {
      ...(text === null ? {} : { q: text }),
      page: page + 1,
      per_page: HOME_LIST_PAGE_SIZE,
      sort: this.kit.sortKeyWire(sort),
      direction: this.kit.sortDirectionWire(sort.direction),
    };
    // The count is read alongside the page; a failed count fails the page (entity_repository.dart:410-449).
    const shape = JSON.stringify({ q: text, filter });
    const memo = this.countMemo;
    const countPromise: Promise<Result<number>> = memo !== null && memo.shape === shape
      ? Promise.resolve(ok(memo.count))
      : readKindCount(this.deps, q.kind, text, filter);
    const [items, count] = await Promise.all([readKindPage(this.deps, q.kind, find, filter), countPromise]);
    if (!items.ok) return items;
    if (!count.ok) return count;
    this.countMemo = { shape, count: count.value };
    const cards: BrowseItem[] = items.value.map((c) => ({ kind: q.kind, id: c.id, card: c }) as BrowseItem);
    return ok({
      items: cards,
      total: count.value,
      exhausted: (page + 1) * HOME_LIST_PAGE_SIZE >= count.value || cards.length === 0,
    });
  }
}

export function createHomeRowList(row: HomeRowSpec, deps: HomeControllerDeps,
  kit: HomeFilterKit = DEFAULT_HOME_FILTER_KIT): HomeRowListImpl {
  return new HomeRowListImpl(row, deps, kit);
}

// =====================================================================================================================
// A front-page row sorted by For you (owner 2026-12-01; plan HOME-PARITY-AND-FORYOU-SORT.md 2.3-2.4)
// =====================================================================================================================

/** The same row, ranked by the shared For you engine (consumer "homeRow") instead of read page by page from the server: the pool is
 *  a window of up to 240 matches of the row's own filter and text (so nothing outside the filter can appear), drawn and ranked on the
 *  device. No saved page, no total (like the For you chip), nothing to read again at the head. Built only after the pick (no extra
 *  request before it). `spec.query` stays the row's own (stored sort), so a hold opens Stash's list with that sort. */
export class HomeRowForYouListImpl extends HomeRowListImpl {
  private offBlocked: Unsubscribe | null = null;
  private offSettings: Unsubscribe | null = null;
  private visible = true;
  private staleSettings = false;
  private readonly rowKit: HomeFilterKit;

  constructor(spec: HomeRowSpec, deps: HomeControllerDeps, kit: HomeFilterKit) {
    super(spec, deps, kit);
    this.rowKit = kit;
    this.offBlocked = deps.forYou.subscribeBlocked?.((keys) => this.dropBlockedRow(keys)) ?? null;
    // A For you settings edit re-reads the first page, like the For you chip (H-121); only a changed `revision` counts.
    const settings = deps.settings;
    if (settings !== undefined) {
      let seen = settings.view().revision;
      this.offSettings = settings.subscribe((view) => {
        if (view.revision === seen) return;
        seen = view.revision;
        if (this.disposed || !this.isStarted()) return;
        // A parked list (its chip is not shown) waits: reading it now would multiply requests and replace runs under the shown list.
        if (!this.visible) { this.staleSettings = true; return; }
        this.floatingRefresh();
      });
    }
  }

  /** The controller tells whether this list's chip is the shown one. A settings edit made while parked is applied when it is shown again. */
  setVisible(visible: boolean): void {
    if (this.disposed || this.visible === visible) return;
    this.visible = visible;
    if (visible && this.staleSettings) {
      this.staleSettings = false;
      if (this.isStarted()) this.floatingRefresh();
    }
  }

  protected override get canRevive(): boolean {
    return false;
  }

  /** No head to revive: this list ends at the window rather than show blank dropped cards (the plain row and the For you chip list are unchanged). */
  protected override get trimsHead(): boolean {
    return false;
  }

  override dropCounts(): void {}

  /** The row's criteria as the scope the engine reads with (the kind's own filter; null when it has none). */
  private scope(): ForYouScope {
    const q = this.spec.query;
    const graph = q.filter === null ? {} : this.rowKit.objectFilterToGraphQL(q.filter);
    const filter = Object.keys(graph).length === 0 ? null : graph;
    const text = q.find.q === null || q.find.q.trim() === "" ? null : q.find.q.trim();
    const gallery = q.kind === "gallery";
    return {
      sceneFilter: gallery ? null : (filter as ForYouScope["sceneFilter"]),
      ids: null,
      kind: gallery ? "gallery" : "scene",
      galleryFilter: gallery ? (filter as ForYouScope["galleryFilter"]) : null,
      q: text,
      rowKey: this.spec.index + "|" + this.spec.key,
    };
  }

  private dropBlockedRow(keys: ReadonlySet<string>): void {
    if (this.disposed) return;
    const items = this.st.items;
    if (!items.some((i) => keys.has(browseItemKey(i)))) return;
    const kinds = [...this.st.kinds];
    const kept: BrowseItem[] = [];
    let removed = 0;
    items.forEach((i, at) => {
      if (!keys.has(browseItemKey(i))) { kept.push(i); return; }
      kinds.splice(this.st.head + at - removed, 1);
      removed++;
    });
    this.patch({ items: kept, kinds });
  }

  protected override async read(page: number, restart: boolean, continueRun?: boolean): Promise<Result<Page>> {
    void page;
    // A Retry of a failed first read continues the run (restart false): only the failed page is asked again, the session inputs and the
    // card cache are kept. A start or a refresh restarts it (new draw), and so does a Retry after the run was evicted (service.ts keeps the
    // 32 most recently used row runs): that Retry starts a new draw with the two-page window.
    const r = await this.deps.forYou.nextScoped("homeRow",
      { pageSize: HOME_LIST_PAGE_SIZE, restart: restart && continueRun !== true, scope: this.scope() });
    if (!r.ok) return r;
    const cards: BrowseItem[] = [];
    for (const i of r.value) {
      const b = browseItemOfFeedItemOrNull(i);
      if (b !== null) cards.push(b);
    }
    return ok({ items: cards, total: null, exhausted: r.value.length === 0 });
  }

  override dispose(): void {
    this.offBlocked?.();
    this.offBlocked = null;
    this.offSettings?.();
    this.offSettings = null;
    super.dispose();
  }
}

export function createHomeRowForYouList(row: HomeRowSpec, deps: HomeControllerDeps,
  kit: HomeFilterKit = DEFAULT_HOME_FILTER_KIT): HomeRowForYouListImpl {
  return new HomeRowForYouListImpl(row, deps, kit);
}
