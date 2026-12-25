// Stage 1 of the search results page (owner 2026-11-19): "Play all". The watch address of a search list and Up next for it.
//
//   /plugins/toasty/watch/<id>?list=search:<words>&pos=<0-based place>[&sort=<key>&dir=<asc|desc>[&seed=<n>]][&top=<kind>:<id>]
//
//  - `list=search:<words>`: the address pattern of src/watch/address.ts WATCH_LIST.search. `pos` is what makes it a list to play: a card
//    opened from the results keeps its old address (`list=search:<words>` only) and its For you Up next.
//  - `sort`, `dir`, `seed`: the results' Sort pick (src/search/sort.ts); absent = newest first (the app's search order).
//  - `top`: the name whose own scenes are the list ("Scenes with X", the app's top.scenesQuery: only that name's scenes, not the title matches); the
//    page that started the list knew it, so the watch page reads the SAME query without the four name reads.
// Up next is the results in that order from the playing video on, paged by PlaylistUpNext (src/watch/playlistSource.ts) with a reader of the same
// scene query. Plain TypeScript: no React, no PluginApi.
import type { GqlClient, Result } from "../core/api";
import type { SceneCardFields } from "../core/contract";
import { ok } from "../core/errors";
import { searchScenesWithFilter, searchTextFind, searchUnionFind } from "../search/finds";
import { readSceneIds, WATCH_STATE_RE } from "./listIds";
import { watchServices } from "./services";
import type { SearchEntity, SearchEntityKind } from "../search/api";
import { createSearchSource } from "../search/source";
import type { SearchSortPick } from "../search/sort";
import { SEARCH_DEFAULT_SORT, searchSortOfQuery, setSearchSortParams } from "../search/sort";
import { parseWatchList, watchHref, WATCH_LIST } from "./address";
import { PlaylistUpNext } from "./playlistSource";
import type { PlaylistPageReader } from "./playlistSource";

export interface SearchListAddress {
  readonly q: string;
  readonly sort: SearchSortPick;
  /** The name whose scenes are in the list, or null (the title matches only). */
  readonly top: { readonly kind: SearchEntityKind; readonly id: string; /** The name as the results showed it (the list's title on the watch page). */ readonly name?: string } | null;
  /** Videos the list leaves out: those the "Scenes" section does not show because "Scenes with X" shows them above. */
  readonly skip?: ReadonlyArray<string>;
  /** The playing video's 0-based place in the order. */
  readonly pos: number;
}

type SearchListQuery = Pick<SearchListAddress, "q" | "sort" | "top" | "skip">;

const TOP_RE = /^(performer|studio|tag|group):(.+)$/;

/** Reads a watch address's query (`location.search`); null unless it is a search list to play (`list=search:<words>` with `pos`). Never throws. */
export function parseSearchListAddress(search: string): SearchListAddress | null {
  let p: URLSearchParams;
  try {
    p = new URLSearchParams(search);
  } catch {
    return null;
  }
  const l = parseWatchList(p.get("list"));
  if (l === null || l.source !== "search") return null;
  const q = l.detail.trim();
  const rawPos = p.get("pos");
  const pos = rawPos === null || rawPos.trim() === "" ? NaN : Number(rawPos);
  if (q === "" || !Number.isInteger(pos) || pos < 0) return null;
  const m = TOP_RE.exec(p.get("top") ?? "");
  return { q, sort: searchSortOfQuery(p) ?? SEARCH_DEFAULT_SORT, top: m === null ? null : { kind: m[1] as SearchEntityKind, id: m[2]!, ...(p.get("topn") ? { name: p.get("topn")! } : {}) }, pos, ...(p.get("skip") ? { skip: p.get("skip")!.split(",") } : {}) };
}

/** The watch address of scene `id` at place `pos` of a search list (path + query, under the page's base). */
export function searchListHref(id: string, a: SearchListQuery, pos: number, askResume: boolean): string {
  const u = new URL(watchHref(id, { list: WATCH_LIST.search(a.q), pos, askResume }), "http://toasty.invalid");
  setSearchSortParams(u.searchParams, a.sort);
  if (a.top !== null) u.searchParams.set("top", a.top.kind + ":" + a.top.id);
  if (a.top?.name) u.searchParams.set("topn", a.top.name);
  if (a.skip?.length) u.searchParams.set("skip", a.skip.join(","));
  return u.pathname + u.search + u.hash;
}

/** `href` (a watch address) turned into the address of a search list at place `pos`: what Play all (place 0) and Play from here open. The video
 *  starts at the beginning, so the address never asks to resume. */
export function searchListHrefOf(href: string, a: SearchListQuery, pos: number = 0): string {
  const u = new URL(href, "http://toasty.invalid");
  u.searchParams.delete("resume");
  u.searchParams.set("list", WATCH_LIST.search(a.q));
  u.searchParams.set("pos", String(pos));
  setSearchSortParams(u.searchParams, a.sort);
  if (a.top !== null) u.searchParams.set("top", a.top.kind + ":" + a.top.id);
  if (a.top?.name) u.searchParams.set("topn", a.top.name);
  if (a.skip?.length) u.searchParams.set("skip", a.skip.join(","));
  return u.pathname + u.search + u.hash;
}

/** Where a list sorted by watch state keeps the ids it had at the click, over a reload; Play all drops it. */
export function searchIdsKey(a: SearchListQuery): string {
  return "toasty.ids:" + JSON.stringify([a.q, a.sort.key, a.sort.direction, a.top === null ? "" : a.top.kind + ":" + a.top.id, ...(a.skip ?? [])]);
}

/** Every id of the list, in its order. A list sorted by watch state, or one that leaves videos out, keeps the ids it had at the click (over a reload too). */
export async function searchListIds(gql: GqlClient, a: SearchListQuery): Promise<Result<ReadonlyArray<string>>> {
  const kept = WATCH_STATE_RE.test(a.sort.key) || !!a.skip?.length;
  const key = searchIdsKey(a);
  if (kept) try { const ids = JSON.parse(sessionStorage.getItem(key) ?? "null") as string[] | null; if (ids !== null) return ok(ids); } catch { /* read again */ }
  // A list paged from the server counts the scenes with no file, so its places must too; a list paged from these ids leaves them out of both.
  const r = await (a.top === null ? readSceneIds(gql, searchTextFind(a.q, 1, a.sort), null, !kept)
    : readSceneIds(gql, searchUnionFind(1, a.sort), searchScenesWithFilter({ kind: a.top.kind, id: a.top.id, name: "" }), !kept));
  if (!r.ok) return r;
  const ids = a.skip?.length ? r.value.filter((s) => !a.skip!.includes(s)) : r.value;
  if (kept) try { sessionStorage.setItem(key, JSON.stringify(ids)); } catch { /* a reload reads again */ }
  return ok(ids);
}

/** A list sorted by watch state, or one that leaves videos out: all its ids once, then the cards of each page from them (paging the sort itself would skip videos as they play). */
function idsPageReader(gql: GqlClient, a: SearchListQuery): PlaylistPageReader {
  let ids: ReadonlyArray<string> | null = null;
  return async (_listId, page, perPage) => {
    if (ids === null) {
      const r = await searchListIds(gql, a);
      if (!r.ok) return r;
      ids = r.value;
    }
    const r = await watchServices().services.stash.scenesByIds(ids.slice((page - 1) * perPage, page * perPage));
    return r.ok ? ok({ count: ids.length, scenes: r.value.items }) : r;
  };
}

/** The page reader of the search's scene query (the text read, or the union with the top name), `perPage` at a time. */
export function searchPageReader(gql: GqlClient, a: SearchListQuery): PlaylistPageReader {
  const source = createSearchSource({ gql });
  const entity: SearchEntity | null = a.top === null ? null : { kind: a.top.kind, id: a.top.id, name: "" };
  let total: number | null = null;
  return async (_listId, page, perPage): Promise<Result<{ readonly count: number; readonly scenes: ReadonlyArray<SceneCardFields> }>> => {
    const opts = { sort: a.sort, perPage, withTotal: total === null };
    const r = entity === null ? await source.scenes(a.q, page, opts) : await source.scenesOf(a.q, entity, page, opts);
    if (!r.ok) return r;
    if (r.value.total !== null) total = r.value.total;
    const scenes = r.value.items.map((i) => i.card);
    // A count that could not be read: one more than what was seen when the page was full, so the list goes on until a short page.
    const count = total ?? (page - 1) * perPage + scenes.length + (scenes.length === perPage ? 1 : 0);
    return ok({ count, scenes });
  };
}

/** The search list a watch address (`location.search`) plays, or null when it is not one (the page then keeps For you or the playlist). */
export function searchListUpNextOf(gql: GqlClient, search: string): SearchListUpNext | null {
  const a = parseSearchListAddress(search);
  return a === null ? null : new SearchListUpNext(gql, a);
}

/** Up next of a search list: the results in the shown order after the playing video, and the address every move keeps. */
export class SearchListUpNext {
  readonly source: PlaylistUpNext;
  constructor(gql: GqlClient, readonly address: SearchListAddress) {
    this.source = new PlaylistUpNext((WATCH_STATE_RE.test(address.sort.key) || address.skip?.length ? idsPageReader : searchPageReader)(gql, address), address.q, { pos: address.pos, seed: null, loop: false });
  }
  /** The address of scene `id` while this list plays: the list, its place in the order, the sort and the top name. */
  hrefOf(id: string, askResume: boolean): string {
    return searchListHref(id, this.address, this.source.rawIndexOf(id) ?? 0, askResume);
  }
}
