/**
 * RL-13 pickerState.ts: the paging, search and selection state of the name picker, with NO Reels import, so the Feed's
 * picker (FD-11d) can use it as it is. Port of the app's IdPicker state machine:
 * lib/features/browse/ui/criterion_id_picker.dart (IdPickerState: _search :338, _loadMore :387, _nearEnd :430, _toggle
 * :453, _phase :527, _hasFooter :566, _quietFailure :247) and lib/features/reels/ui/reels_pick_row.dart (initial :56).
 *
 * Two layers. (1) Pure functions over an immutable `PickerList` (no browser, no clock): a test calls them directly.
 * (2) `useNamePicker`, the React hook that runs them: the debounce, the requests, and the request discipline (a late
 * answer never replaces a newer one; a new search aborts the older request; nothing runs after unmount).
 *
 * FD-11d: MOVED here from src/reels/filter/pickerState.ts (which now only re-exports this file). The only addition is the
 * optional `clamp` of NamePickerOptions (the Feed's search box counts graphemes); the default is the old clampQuery.
 *
 * Imports: React, the name types of src/filters/api.ts (types only), the error helpers of src/core/errors.ts (a leaf),
 * and the text builder of the UI kit. Nothing from src/reels or src/feed.
 */
import * as React from "react";
import type { IdLabel, NameKind, NamePage, NameRow } from "../api";
import type { Result, ToastyError } from "../../core/api";
import { errorFromThrown } from "../../core/errors";
import type { NameSearch } from "../../ui/props";
import type { Text } from "../../ui/props";
import { text } from "../../ui/text";

// ---------------------------------------------------------------------------------------------------------------------
// Constants (each with the app's line)
// ---------------------------------------------------------------------------------------------------------------------

/** The wait after the last key before a search is sent: Timer(Duration(milliseconds: 250)), criterion_id_picker.dart:492. */
export const PICKER_DEBOUNCE_MS = 250;
/** Names per page: LookupPage.pageSize = 100 (browse_source.dart:155). */
export const PICKER_PAGE_SIZE = 100;
/** The next page is asked for when a row this close to the end of the loaded rows is shown: IdPicker.loadAheadRows =
 *  LookupPage.pageSize (criterion_id_picker.dart:143). */
export const PICKER_LOAD_AHEAD_ROWS = PICKER_PAGE_SIZE;
/** The search box takes 200 characters: LengthLimitingTextInputFormatter(200) (criterion_id_picker.dart:487). There is no
 *  minimum length: even an empty text is a search (the whole list). */
export const PICKER_MAX_QUERY = 200;

/** The text after the last change, cut to the limit (the formatter). */
export function clampQuery(s: string): string {
  // 200 CHARACTERS as Flutter's LengthLimitingTextInputFormatter counts them (criterion_id_picker.dart:487), for Reels and the
  // Feed alike: it used to cut at 200 UTF-16 units, so 150 emoji lost a third
  return clampQueryGraphemes(s);
}

/** FD-11d: the same limit counted in graphemes (what a person counts: an emoji or an accented letter is one), as Flutter's
 *  LengthLimitingTextInputFormatter counts. The Feed's picker passes this as `clamp`; the Reels one keeps `clampQuery`. */
export function clampQueryGraphemes(s: string): string {
  if (s.length <= PICKER_MAX_QUERY) return s;
  const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment(s: string): Iterable<{ segment: string }> } }).Segmenter;
  const parts: string[] = Seg
    ? Array.from(new Seg(undefined, { granularity: "grapheme" }).segment(s), (x) => x.segment)
    : Array.from(s);
  return parts.length > PICKER_MAX_QUERY ? parts.slice(0, PICKER_MAX_QUERY).join("") : s;
}

// ---------------------------------------------------------------------------------------------------------------------
// The list state (criterion_id_picker.dart IdPickerState fields)
// ---------------------------------------------------------------------------------------------------------------------

export type PickerPhase = "loading" | "error" | "empty" | "content";
/** Null until the first page of the current search answers (`_first`). */
export type PickerFirst = null | { readonly ok: true } | { readonly ok: false; readonly error: ToastyError };

export interface PickerList {
  readonly first: PickerFirst;
  /** The loaded rows of the current search, in server order. */
  readonly rows: ReadonlyArray<NameRow>;
  /** Ids of `rows`: a name the server moved onto a later page while the pages were being read is shown once. */
  readonly rowIds: ReadonlySet<string>;
  /** The search `rows` answer, and the pages of it loaded so far. */
  readonly rowsQuery: string;
  readonly pages: number;
  /** The total of the first page of `rows`, or null (the count line is blank). */
  readonly total: number | null;
  readonly hasMore: boolean;
  readonly loadingMore: boolean;
  readonly moreFailure: ToastyError | null;
  /** The first page of the newest search is on the way: the shown rows stay up and read no further page. */
  readonly firstInFlight: boolean;
}

export const PICKER_LIST_START: PickerList = Object.freeze({
  first: null, rows: Object.freeze([]), rowIds: new Set<string>(), rowsQuery: "", pages: 0, total: null,
  hasMore: false, loadingMore: false, moreFailure: null, firstInFlight: false,
});

/** `supersede` in _search (:346): a new search starts; the rows before it read no further page. */
export function pickerSearching(l: PickerList): PickerList {
  return { ...l, firstInFlight: true, loadingMore: false, moreFailure: null };
}

/** The answer of the first page of search `q`: replaces the rows (Ok) or empties them (an error). */
export function pickerFirstDone(l: PickerList, q: string, r: Result<NamePage>): PickerList {
  if (r.ok) {
    const rows = dedupe([], new Set<string>(), r.value.rows);
    return { ...l, firstInFlight: false, rowsQuery: q, first: { ok: true }, rows: rows.rows, rowIds: rows.ids, pages: 1,
      hasMore: r.value.hasMore, total: r.value.total, loadingMore: false, moreFailure: null };
  }
  return { ...l, firstInFlight: false, rowsQuery: q, first: { ok: false, error: r.error }, rows: PICKER_LIST_START.rows,
    rowIds: new Set<string>(), pages: 0, hasMore: false, total: null, loadingMore: false, moreFailure: null };
}

/** A later page starts (`_loadMore` setState). */
export function pickerMoreStart(l: PickerList): PickerList {
  return { ...l, loadingMore: true, moreFailure: null };
}

/** The answer of a later page: rows already shown are left out (`_rowIds.add`), an error keeps the rows. */
export function pickerMoreDone(l: PickerList, r: Result<NamePage>): PickerList {
  if (r.ok) {
    const merged = dedupe(l.rows, l.rowIds, r.value.rows);
    return { ...l, loadingMore: false, rows: merged.rows, rowIds: merged.ids, pages: l.pages + 1, hasMore: r.value.hasMore };
  }
  return { ...l, loadingMore: false, moreFailure: r.error };
}

function dedupe(rows: ReadonlyArray<NameRow>, ids: ReadonlySet<string>, add: ReadonlyArray<NameRow>):
  { readonly rows: ReadonlyArray<NameRow>; readonly ids: ReadonlySet<string> } {
  const outRows = rows.slice();
  const outIds = new Set(ids);
  for (const r of add) if (!outIds.has(r.id)) { outIds.add(r.id); outRows.push(r); }
  return { rows: outRows, ids: outIds };
}

/** `_phase`: loading until the first page answers; error; empty; content. */
export function pickerPhase(l: PickerList): PickerPhase {
  if (l.first === null) return "loading";
  if (!l.first.ok) return "error";
  return l.rows.length === 0 ? "empty" : "content";
}

/** `_superseded`: a newer search's first page is on the way over shown rows. */
export function pickerSuperseded(l: PickerList): boolean {
  return l.first !== null && l.firstInFlight;
}

/** `_quietFailure`: a later page that failed because the server could not be reached, or was cancelled: no note, the
 *  page is asked for again by the next scroll (D57.7-8). isConnectivityFailure = offline or timeout (here also the
 *  kinds "cancelled"). */
export function pickerQuietFailure(l: PickerList): boolean {
  const f = l.moreFailure;
  return f !== null && (f.kind === "offline" || f.kind === "timeout" || f.kind === "cancelled");
}

/** `_hasFooter`: a row after the last one while the server holds more: loading, or the failure. */
export type PickerFooter = "none" | "loading" | "failed" | "quiet";
export function pickerFooter(l: PickerList): PickerFooter {
  if (pickerSuperseded(l)) return "none";
  if (l.moreFailure !== null) return pickerQuietFailure(l) ? "quiet" : "failed";
  return l.hasMore || l.loadingMore ? "loading" : "none";
}

/** `_loadMore` guard: a next page may be read now. */
export function pickerCanLoadMore(l: PickerList): boolean {
  return l.hasMore && !l.loadingMore && !pickerSuperseded(l) && l.first !== null && l.first.ok;
}

/** `_nearEnd` guard: the near-end signal asks for a page only without a failure waiting (Retry or a new scroll does). */
export function pickerWantsMore(l: PickerList): boolean {
  return l.hasMore && !l.loadingMore && l.moreFailure === null;
}

/** The index of the row that signals "near the end": the row `loadAhead` before the end of the loaded rows (the app asks
 *  when a row at index >= length - loadAhead is built; the first page of 100 therefore asks for page 2 at once). */
export function pickerNearEndIndex(rowCount: number, loadAhead: number = PICKER_LOAD_AHEAD_ROWS): number {
  return Math.max(0, rowCount - loadAhead);
}

// ---------------------------------------------------------------------------------------------------------------------
// The count line, a pick, a row (texts and tiny rules)
// ---------------------------------------------------------------------------------------------------------------------

/** keys of reels_filter_kinds.dart:62-72: "N performers / studios / groups / tags" with no query text, "N matches" with it. */
export function pickerCountText(kind: NameKind, total: number | null, rowsQuery: string): Text | null {
  if (total === null) return null;
  if (rowsQuery.trim() !== "") return text("reelsPickerMatches", { count: total });
  switch (kind) {
    case "performer": return text("reelsPickerPerformers", { count: total });
    case "studio": return text("reelsPickerStudios", { count: total });
    case "group": return text("reelsPickerGroups", { count: total });
    case "tag": return text("reelsPickerTags", { count: total });
  }
}

/** The "N scenes" line under a name (reels_filter_kinds.dart:98-100: only a row that carries a count). */
export function pickerSceneLine(row: NameRow): Text | null {
  return row.sceneCount === null ? null : text("browseScenesCount", { count: row.sceneCount });
}

/** One toggle (`_toggle`): a picked id comes off, any other goes on at the end. `added` is the id just added, or null for a
 *  removal (the Reels window gives the chip key of an added id its ring). The picked list is not changed. */
export function pickerToggle(picked: ReadonlyArray<IdLabel>, row: NameRow):
  { readonly next: ReadonlyArray<IdLabel>; readonly nowPicked: boolean; readonly added: string | null } {
  if (picked.some((p) => p.id === row.id)) {
    return { next: picked.filter((p) => p.id !== row.id), nowPicked: false, added: null };
  }
  return { next: [...picked, { id: row.id, label: row.name }], nowPicked: true, added: row.id };
}

/** ReelsPickRow.initial (reels_pick_row.dart:53): the first character as the reader sees it (an emoji or an accented
 *  letter is one character), upper case where the script has one; "" for an empty (or blank) name. */
export function pickerInitial(name: string): string {
  const t = name.trim();
  if (t === "") return "";
  let first: string;
  const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment(s: string): Iterable<{ segment: string }> } }).Segmenter;
  if (Seg) {
    const it = new Seg(undefined, { granularity: "grapheme" }).segment(t)[Symbol.iterator]();
    first = it.next().value?.segment ?? Array.from(t)[0] ?? "";
  } else {
    first = Array.from(t)[0] ?? "";
  }
  return first.toUpperCase();
}

/** The picture a row shows, or null (the initial alone): null for no URL and for Stash's generated default picture
 *  `default=true` (session_images.dart:361-381, SessionImageLoader.provider and isDefaultImageUrl; D237). Only web
 *  addresses are used (the app: http and https; `file:` is allowed here for the gallery's stand-in pictures). */
export function pickerImageUrl(url: string | null | undefined): string | null {
  if (url === null || url === undefined || url === "") return null;
  let u: URL;
  try {
    u = new URL(url, typeof document !== "undefined" ? document.baseURI : "http://localhost/");
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:" && u.protocol !== "file:") return null;
  if (u.searchParams.get("default") === "true") return null;
  return url;
}

// ---------------------------------------------------------------------------------------------------------------------
// The hook
// ---------------------------------------------------------------------------------------------------------------------

export interface NamePickerOptions {
  /** The wait after the last key; a test passes a shorter one. Default PICKER_DEBOUNCE_MS. */
  readonly debounceMs?: number;
  /** Names per page. Default PICKER_PAGE_SIZE. */
  readonly pageSize?: number;
  /** FD-11d: how the typed text is cut to the limit. Default `clampQuery` (the Reels form, unchanged). */
  readonly clamp?: (s: string) => string;
}

export interface NamePickerView {
  /** The text in the search box (cut to 200 characters). */
  readonly text: string;
  readonly list: PickerList;
  readonly phase: PickerPhase;
  readonly footer: PickerFooter;
  setText(t: string): void;
  /** The near-end signal (a row near the end of the loaded rows is on screen): reads the next page when none is waiting. */
  nearEnd(): void;
  /** A scroll began: one more try for a quietly failed page (at most one per scroll). */
  scrollStarted(): void;
  /** Retry of a failed first page (searches the text in the box again, at once). */
  retry(): void;
  /** Retry of a failed later page. */
  retryMore(): void;
}

/** The picker's state. `search` is read on each request (the latest one), so a new function never restarts the list. The
 *  first search ("" = the whole list) starts on mount. Runs nothing after unmount. */
export function useNamePicker(search: NameSearch, opts?: NamePickerOptions): NamePickerView {
  const debounceMs = opts?.debounceMs ?? PICKER_DEBOUNCE_MS;
  const pageSize = opts?.pageSize ?? PICKER_PAGE_SIZE;
  const clamp = opts?.clamp ?? clampQuery;
  const [value, setValue] = React.useState("");
  const [list, setListState] = React.useState<PickerList>(PICKER_LIST_START);
  const listRef = React.useRef<PickerList>(PICKER_LIST_START);
  const searchRef = React.useRef(search);
  searchRef.current = search;
  const textRef = React.useRef("");
  const seq = React.useRef(0);
  const timer = React.useRef<number | null>(null);
  const abort = React.useRef<AbortController | null>(null);
  const alive = React.useRef(true);

  const setList = React.useCallback((l: PickerList): void => { listRef.current = l; setListState(l); }, []);

  const call = React.useCallback(async (q: string, page: number, signal: AbortSignal): Promise<Result<NamePage>> => {
    try {
      return await searchRef.current({ text: q, page, perPage: pageSize }, { signal });
    } catch (e) {
      return { ok: false, error: errorFromThrown(e, "names") };
    }
  }, [pageSize]);

  const runFirst = React.useCallback(async (q: string): Promise<void> => {
    const id = ++seq.current;
    if (abort.current !== null) abort.current.abort();
    const ac = new AbortController();
    abort.current = ac;
    setList(pickerSearching(listRef.current));
    const r = await call(q, 1, ac.signal);
    if (!alive.current || id !== seq.current) return;
    setList(pickerFirstDone(listRef.current, q, r));
  }, [call, setList]);

  const loadMore = React.useCallback(async (): Promise<void> => {
    const cur = listRef.current;
    const ac = abort.current;
    if (!alive.current || ac === null || !pickerCanLoadMore(cur)) return;
    const id = seq.current;
    setList(pickerMoreStart(cur));
    const r = await call(cur.rowsQuery, cur.pages + 1, ac.signal);
    if (!alive.current || id !== seq.current) return;
    setList(pickerMoreDone(listRef.current, r));
  }, [call, setList]);

  React.useEffect(() => {
    alive.current = true;
    void runFirst("");
    return () => {
      alive.current = false;
      if (timer.current !== null) window.clearTimeout(timer.current);
      if (abort.current !== null) abort.current.abort();
    };
    // The first search runs once, on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setText = React.useCallback((t: string): void => {
    const v = clamp(t);
    textRef.current = v;
    setValue(v);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { timer.current = null; void runFirst(v); }, debounceMs);
  }, [debounceMs, runFirst, clamp]);

  const nearEnd = React.useCallback((): void => {
    if (pickerWantsMore(listRef.current)) void loadMore();
  }, [loadMore]);

  const scrollStarted = React.useCallback((): void => {
    const l = listRef.current;
    if (pickerQuietFailure(l) && !l.loadingMore) void loadMore();
  }, [loadMore]);

  const retry = React.useCallback((): void => {
    if (timer.current !== null) { window.clearTimeout(timer.current); timer.current = null; }
    void runFirst(textRef.current);
  }, [runFirst]);

  const retryMore = React.useCallback((): void => { void loadMore(); }, [loadMore]);

  return { text: value, list, phase: pickerPhase(list), footer: pickerFooter(list), setText, nearEnd, scrollStarted, retry, retryMore };
}
