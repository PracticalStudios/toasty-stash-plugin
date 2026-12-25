/**
 * SR-01 controller.ts: the state of search (app: lib/features/search/state/search_controller.dart, submit and paging only).
 * Interface: src/search/api.ts (SearchController, SearchState). No React, no PluginApi; timers only through the injected
 * platform.scheduler; reads only through the injected SearchSource.
 *
 * One search (G-SHELL-003, 004, 005, 006, 009):
 *   - runs on submit only: the field navigates to the address, the page calls applyRoute(route), which reads;
 *   - fewer than SEARCH_MIN_CHARS characters run nothing and clear the results (search_controller.dart:123-127, 279-282);
 *   - the text read of scenes (Stash's `q`, newest first) and one name read per kind (performer, studio, tag, group) start
 *     together; when the four name reads have answered, the best name match is the top result and its scenes are read by id
 *     and unioned with the text (search_controller.dart:430-447); the union REPLACES the text read, and the page shows
 *     neither until the deciding reads answered (no flash of text results that then change);
 *   - a newer search aborts the older reads (one AbortController per search) and drops a late answer by generation;
 *   - a read that failed keeps its own retry (failedKinds, retry(kind)); a first page that failed on both reads is the
 *     "error" phase; reads that failed because the server was unreachable reload once when `online` turns true again.
 */
import type { Online, Platform, Result, ToastyError } from "../core/api";
import { fail, isConnectivityError, toastyError } from "../core/errors";
import type { SearchController, SearchEntity, SearchEntityKind, SearchNames, SearchPage, SearchReadKind, SearchSource, SearchState } from "./api";
import { SEARCH_ENTITY_KINDS, SEARCH_MIN_CHARS, SEARCH_NAME_READ_SIZE, SEARCH_PAGE_SIZE, SEARCH_STALL_MS, SEARCH_TOP_SCENES_SHOWN, searchBandNames, searchHref,
  searchTopPick } from "./state";
import type { SearchSortPick } from "./sort";
import { SEARCH_DEFAULT_SORT, sameSearchSort } from "./sort";

/** An Enter on the same words this soon after the last one (ms) starts no new search. */
export const SEARCH_REPEAT_MS = 1000;

export const SEARCH_IDLE_STATE: SearchState = {
  query: "", phase: "idle", items: [], total: null, loadingMore: false, stalled: false, exhausted: false, failure: null,
  moreFailure: null, top: null, failedKinds: [], tooShort: false, sort: SEARCH_DEFAULT_SORT, reordering: false,
  names: { performers: [], others: [], performersFull: false }, topScenes: [], topTotal: null,
};

function finished(page: SearchPage, count: number): boolean {
  return page.items.length < SEARCH_PAGE_SIZE || (page.total !== null && count >= page.total);
}

export function createSearchController(deps: {
  readonly platform: Platform; readonly source: SearchSource; readonly online: Online; readonly navigate: (href: string) => void;
}): SearchController {
  const { platform, source, online, navigate } = deps;
  let st: SearchState = SEARCH_IDLE_STATE;
  const listeners = new Set<(s: SearchState) => void>();
  let disposed = false;
  /** The Online subscription; null while no results page is shown (pause()), so nothing reads in the background. */
  let off: (() => void) | null = null;

  // One search's private state; replaced as a whole when a newer search starts.
  let gen = 0;
  let abort: AbortController | null = null;
  let stallTimer: number | null = null;
  let resolveRun: (() => void) | null = null;
  let text: Result<SearchPage> | null = null;
  const answers: Partial<Record<SearchEntityKind, ReadonlyArray<SearchEntity>>> = {};
  const nameErrors = new Map<SearchEntityKind, ToastyError>();
  let namePending = new Set<SearchEntityKind>();
  let unionErr: ToastyError | null = null;
  let unionResult: Result<SearchPage> | null = null;
  let unionBusy = false;
  let decided = false;
  let entity: SearchEntity | null = null;
  let nextPage = 2;
  let reloading = false;
  /** The order the reads ask for (the address's Sort pick; newest first until a route names another). */
  let sortPick: SearchSortPick = SEARCH_DEFAULT_SORT;

  /** The words of the last search that was started and the window in which a repeat of them starts nothing. */
  let repeatQ: string | null = null;
  let repeatTimer: number | null = null;
  function clearRepeat(): void {
    if (repeatTimer !== null) { platform.scheduler.clearTimeout(repeatTimer); repeatTimer = null; }
    repeatQ = null;
  }
  function armRepeat(q: string): void {
    if (repeatTimer !== null) platform.scheduler.clearTimeout(repeatTimer);
    repeatQ = q;
    repeatTimer = platform.scheduler.setTimeout(() => { repeatTimer = null; }, SEARCH_REPEAT_MS);
  }

  function patch(p: Partial<SearchState>): void {
    st = { ...st, ...p };
    for (const l of [...listeners]) {
      try { l(st); } catch (e) { platform.log.error("search listener failed", e instanceof Error ? e.message : String(e)); }
    }
  }

  function clearStall(): void {
    if (stallTimer !== null) { platform.scheduler.clearTimeout(stallTimer); stallTimer = null; }
  }

  /** Stops the running search: aborts its reads and makes every answer that is still on its way stale. */
  function stopRun(): void {
    gen++;
    abort?.abort();
    abort = null;
    clearStall();
    unionBusy = false;
    if (resolveRun !== null) { const r = resolveRun; resolveRun = null; r(); }
  }

  /** The names band of the answers read so far (stage 2), without the top result `top`. */
  function bandOf(q: string, top: SearchEntity | null): SearchNames {
    const b = searchBandNames(answers, q, top);
    return { performers: b.performers, others: b.others, performersFull: (answers.performer?.length ?? 0) >= SEARCH_NAME_READ_SIZE };
  }

  function failedList(): SearchReadKind[] {
    const out: SearchReadKind[] = SEARCH_ENTITY_KINDS.filter((k) => nameErrors.has(k));
    if (unionErr !== null) out.push("union");
    if (text !== null && !text.ok) out.push("text");
    return out;
  }

  async function guard<T>(p: Promise<Result<T>>, operation: string): Promise<Result<T>> {
    try {
      return await p;
    } catch (e) {
      return fail(toastyError("unknown", e instanceof Error ? e.message : String(e), { operation }));
    }
  }

  /** The deciding reads (the four names, then the union when a name matched) and the text read have answered: show the answer. */
  function settle(my: number, q: string): void {
    if (my !== gen || disposed) return;
    if (namePending.size > 0) return;
    if (!decided) {
      decided = true;
      entity = searchTopPick(answers, q);
      if (entity !== null) startUnion(my, q, entity);
    }
    if (unionBusy || text === null) return;
    finish();
  }

  function startUnion(my: number, q: string, e: SearchEntity): void {
    unionBusy = true;
    unionErr = null;
    const signal = abort?.signal;
    void guard(source.scenesOf(q, e, 1, { signal, withTotal: true, sort: sortPick, perPage: SEARCH_TOP_SCENES_SHOWN }), "FindScenesCards").then((r) => {
      if (my !== gen || disposed) return;
      unionBusy = false;
      unionResult = r;
      if (!r.ok) unionErr = r.error;
      settle(my, q);
    });
  }

  /** The app's `anyFound` (search_state.dart): any scene, or any name (the top result or a name of the band). "No results" only when it is false. */
  function phaseOf(scenes: number, top: SearchEntity | null, names: SearchNames): "ready" | "empty" {
    return scenes > 0 || top !== null || names.performers.length > 0 || names.others.length > 0 ? "ready" : "empty";
  }

  /** The answer: the text matches (`textPage`, null when that read failed but the name's scenes came) and the top name's own scenes
   *  (`unionPage`, null without a top name or when its read failed). Paging goes on in the text matches. */
  function show(textPage: SearchPage | null, unionPage: SearchPage | null): void {
    const top = unionPage !== null ? entity : null;
    const items = textPage?.items ?? [];
    const topScenes = unionPage === null ? [] : unionPage.items.slice(0, SEARCH_TOP_SCENES_SHOWN);
    const names = bandOf(st.query, top);
    nextPage = textPage === null ? 1 : 2; // a failed text read: the first page is read as the list's "more"
    clearStall();
    patch({
      phase: phaseOf(items.length + topScenes.length, top, names), items, total: textPage?.total ?? null,
      loadingMore: false, stalled: false, exhausted: textPage !== null && finished(textPage, items.length), failure: null,
      moreFailure: null, top, failedKinds: failedList(), tooShort: false, sort: sortPick, reordering: false, names,
      topScenes, topTotal: unionPage === null ? null : unionPage.total,
    });
  }

  function finish(): void {
    const union = unionResult !== null && unionResult.ok && entity !== null ? unionResult.value : null;
    const textPage = text !== null && text.ok ? text.value : null;
    // The app's `anyFound`: names alone keep the page (the band and the failed line); the error block only when nothing at all was found.
    const namesFound = textPage === null && union === null && (() => { const b = bandOf(st.query, null); return b.performers.length > 0 || b.others.length > 0; })();
    if (textPage === null && union === null && !namesFound) {
      // Neither read gave a first page and no name matched: the error block with the text read's failure (or the union's).
      const failure = (text !== null && !text.ok ? text.error : null) ?? unionErr ?? toastyError("unknown", "search failed");
      clearStall();
      patch({ phase: "error", items: [], total: null, loadingMore: false, stalled: false, exhausted: false, failure,
        moreFailure: null, top: null, failedKinds: failedList(), tooShort: false, sort: sortPick, reordering: false, names: SEARCH_IDLE_STATE.names,
        topScenes: [], topTotal: null });
    } else {
      show(textPage, union);
    }
    if (resolveRun !== null) { const r = resolveRun; resolveRun = null; r(); }
  }

  /** A retried union read answered while the results were already shown. */
  function applyUnionAfterRetry(): void {
    if (unionResult !== null && unionResult.ok && entity !== null) {
      // The name's own scenes arrive; the text matches already shown (and their paging) stay.
      const names = bandOf(st.query, entity);
      const topScenes = unionResult.value.items.slice(0, SEARCH_TOP_SCENES_SHOWN);
      patch({ top: entity, topScenes, topTotal: unionResult.value.total, names, failedKinds: failedList(),
        phase: phaseOf(st.items.length + topScenes.length, entity, names) });
    } else {
      patch({ failedKinds: failedList() });
    }
  }

  function run(q: string): Promise<void> {
    stopRun();
    const my = gen;
    abort = new AbortController();
    const signal = abort.signal;
    text = null;
    unionResult = null;
    unionErr = null;
    unionBusy = false;
    decided = false;
    entity = null;
    nextPage = 2;
    for (const k of SEARCH_ENTITY_KINDS) { delete answers[k]; }
    nameErrors.clear();
    namePending = new Set(SEARCH_ENTITY_KINDS);
    patch({ ...SEARCH_IDLE_STATE, query: q, phase: "loading", sort: sortPick });
    stallTimer = platform.scheduler.setTimeout(() => {
      stallTimer = null;
      if (my === gen && !disposed && st.phase === "loading") patch({ stalled: true });
    }, SEARCH_STALL_MS);
    const done = new Promise<void>((res) => { resolveRun = res; });
    void guard(source.scenes(q, 1, { signal, withTotal: true, sort: sortPick }), "FindScenesCards").then((r) => {
      if (my !== gen || disposed) return;
      text = r;
      settle(my, q);
    });
    for (const k of SEARCH_ENTITY_KINDS) readName(my, q, k, signal);
    return done;
  }

  function readName(my: number, q: string, k: SearchEntityKind, signal: AbortSignal | undefined): void {
    void guard(source.entities(k, q, { signal }), "Find" + k + "Cards").then((r) => {
      if (my !== gen || disposed) return;
      namePending.delete(k);
      if (r.ok) { answers[k] = r.value; nameErrors.delete(k); } else { nameErrors.set(k, r.error); }
      settle(my, q);
    });
  }

  async function retryKind(k: SearchReadKind): Promise<void> {
    const q = st.query;
    if (q === "" || disposed) return;
    const my = gen;
    if (k === "union") {
      const e = entity ?? searchTopPick(answers, q);
      if (e === null) return;
      entity = e;
      unionErr = null;
      patch({ failedKinds: failedList() });
      const r = await guard(source.scenesOf(q, e, 1, { signal: abort?.signal, withTotal: true, sort: sortPick, perPage: SEARCH_TOP_SCENES_SHOWN }), "FindScenesCards");
      if (my !== gen || disposed) return;
      unionResult = r;
      if (!r.ok) unionErr = r.error;
      applyUnionAfterRetry();
      return;
    }
    if (k === "text") {
      // The text matches' first page again (the list's paging goes on from page 2).
      text = null;
      patch({ failedKinds: failedList() });
      const t = await guard(source.scenes(q, 1, { signal: abort?.signal, withTotal: true, sort: sortPick }), "FindScenesCards");
      if (my !== gen || disposed) return;
      text = t;
      if (!t.ok) { patch({ failedKinds: failedList() }); return; }
      nextPage = 2;
      const names = bandOf(q, st.top);
      patch({ items: t.value.items, total: t.value.total, exhausted: finished(t.value, t.value.items.length), moreFailure: null, loadingMore: false,
        failedKinds: failedList(), names, phase: phaseOf(t.value.items.length + st.topScenes.length, st.top, names) });
      return;
    }
    nameErrors.delete(k);
    patch({ failedKinds: failedList() });
    const r = await guard(source.entities(k, q, { signal: abort?.signal }), "Find" + k + "Cards");
    if (my !== gen || disposed) return;
    if (r.ok) answers[k] = r.value; else nameErrors.set(k, r.error);
    if (st.phase === "ready" || st.phase === "empty") {
      const names = bandOf(q, st.top);
      patch({ failedKinds: failedList(), names, phase: phaseOf(st.items.length + st.topScenes.length, st.top, names) });
    } else {
      patch({ failedKinds: failedList() });
    }
    // A name that now matches and no top result yet: its scenes are read now and replace the text read.
    if (r.ok && entity === null && st.phase !== "loading") {
      const e = searchTopPick(answers, q);
      if (e !== null) { entity = e; await retryKind("union"); }
    }
  }

  async function loadMore(): Promise<void> {
    if (disposed || st.phase !== "ready" || st.exhausted || st.loadingMore) return;
    const my = gen;
    const q = st.query;
    const page = nextPage;
    patch({ loadingMore: true, moreFailure: null });
    const signal = abort?.signal;
    const r = await guard(source.scenes(q, page, { signal, sort: sortPick }), "FindScenesCards");
    if (my !== gen || disposed) return;
    if (!r.ok) { patch({ loadingMore: false, moreFailure: r.error }); return; }
    const have = new Set(st.items.map((i) => i.id));
    const items = [...st.items, ...r.value.items.filter((i) => !have.has(i.id))];
    nextPage = page + 1;
    patch({ items, loadingMore: false, exhausted: r.value.items.length === 0 || finished(r.value, items.length) });
  }

  async function retry(kind?: SearchReadKind): Promise<void> {
    if (disposed) return;
    if (kind !== undefined) { await retryKind(kind); return; }
    // The error block's Retry, or the stalled line's Retry while loading: abort the running reads (run() stops them and starts a
    // new generation) and read the same words again.
    if (st.phase === "error" || (st.phase === "loading" && st.query !== "")) { await run(st.query); return; }
    if (st.moreFailure !== null) await loadMore();
    for (const k of st.failedKinds) await retryKind(k);
  }

  /** The Sort pick changed on shown results: page 1 of the same scene query (text or union) in the new order replaces the list; the list stays
   *  as it is, marked `reordering`, until the answer. A read that fails gives the error block (its Retry reads everything in the new order). */
  async function reorder(want: SearchSortPick): Promise<void> {
    const q = st.query;
    const e = st.top !== null ? entity : null; // the name's own scenes are read again only when they are shown
    stopRun();
    const my = gen;
    abort = new AbortController();
    const signal = abort.signal;
    sortPick = want;
    patch({ reordering: true, loadingMore: false, moreFailure: null });
    const [r, u] = await Promise.all([
      guard(source.scenes(q, 1, { signal, withTotal: true, sort: want }), "FindScenesCards"),
      e === null ? Promise.resolve(null) : guard(source.scenesOf(q, e, 1, { signal, withTotal: true, sort: want, perPage: SEARCH_TOP_SCENES_SHOWN }), "FindScenesCards"),
    ]);
    if (my !== gen || disposed) return;
    const failure = !r.ok ? r.error : u !== null && !u.ok ? u.error : null;
    if (failure !== null || !r.ok) {
      patch({ phase: "error", items: [], total: null, loadingMore: false, stalled: false, exhausted: false, failure: failure ?? toastyError("unknown", "search failed"),
        moreFailure: null, top: null, sort: want, reordering: false, names: SEARCH_IDLE_STATE.names, topScenes: [], topTotal: null });
      return;
    }
    show(r.value, u !== null && u.ok ? u.value : null);
  }

  /** R9: when the server answers again, what failed because it was unreachable reloads once. */
  function listenOnline(): void {
    if (off !== null || disposed) return;
    off = online.subscribe((on) => {
    if (!on || disposed || reloading || st.query === "") return;
    const unreachable = (e: ToastyError | null): boolean => e !== null && isConnectivityError(e);
    const kinds = st.failedKinds.filter((k) => unreachable(k === "union" ? unionErr : k === "text" ? (text !== null && !text.ok ? text.error : null) : nameErrors.get(k) ?? null));
    const again = (st.phase === "error" && unreachable(st.failure)) || unreachable(st.moreFailure) || kinds.length > 0;
    if (!again) return;
    reloading = true;
    const go = async (): Promise<void> => {
      if (st.phase === "error" && unreachable(st.failure)) { await run(st.query); return; }
      if (unreachable(st.moreFailure)) await loadMore();
      for (const k of kinds) await retryKind(k);
    };
    void go().finally(() => { reloading = false; });
    });
  }
  listenOnline();

  return {
    state: () => st,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    submit(value: string): void {
      const q = value.trim();
      if (q === "") return;
      navigate(searchHref({ q }));
    },
    applyRoute(route, opts): Promise<void> {
      if (disposed) return Promise.resolve();
      listenOnline();
      const q = route.q.trim();
      if (q.length < SEARCH_MIN_CHARS) {
        stopRun();
        patch({ ...SEARCH_IDLE_STATE, tooShort: q.length > 0 });
        return Promise.resolve();
      }
      const want = route.sort ?? SEARCH_DEFAULT_SORT;
      const sortChanged = !sameSearchSort(want, sortPick);
      // The same words in another order: only the scenes are read again (the names stay), the shown list is held until the answer.
      if (opts?.fresh !== true && sortChanged && q === st.query && (st.phase === "ready" || st.phase === "empty") && st.failedKinds.length === 0) {
        return reorder(want);
      }
      // The same words again keep the results that are there or on their way (search_controller.dart:285).
      // A NEW arrival (`fresh`: Enter, a link) is a new search and reads again; only a return (Back / Forward) keeps.
      if (opts?.fresh !== true && q === st.query && st.phase !== "error" && st.failedKinds.length === 0 && !sortChanged) return Promise.resolve();
      // Enter on the same words refreshes, but a quick repeat does not: while those words' search runs, or within
      // SEARCH_REPEAT_MS of the last Enter on them, a repeat starts nothing (each press keeps the window open).
      if (opts?.fresh === true && q === repeatQ && st.phase !== "error" && (repeatTimer !== null || (st.phase === "loading" && q === st.query))) {
        armRepeat(q);
        return Promise.resolve();
      }
      if (opts?.fresh === true) armRepeat(q);
      else clearRepeat();
      sortPick = want;
      return run(q);
    },
    loadMore,
    retry,
    pause(): void {
      if (disposed) return;
      stopRun();
      clearRepeat();
      if (off !== null) { off(); off = null; }
      // A read that was aborted can never finish: its words are not "kept" (a return reads them again); a shown list stays for Back.
      if (st.phase === "loading") patch({ ...SEARCH_IDLE_STATE });
      else if (st.reordering) { sortPick = st.sort; patch({ reordering: false, loadingMore: false }); } // the shown list keeps its order; a return asks again
      else if (st.loadingMore) patch({ loadingMore: false });
    },
    dispose(): void {
      if (disposed) return;
      stopRun();
      clearRepeat();
      disposed = true;
      if (off !== null) { off(); off = null; }
      listeners.clear();
    },
  };
}
