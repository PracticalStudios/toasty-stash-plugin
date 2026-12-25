/**
 * Playlist reads: discovery of the convention on the server and the scene reads around it. Port of the reading half of the app's
 * playlist_repository.dart (`_discover`, `sceneLinks`, `nextIndex`, `watchedIn`, `sceneFilterOf`) and playlist_repository_support.dart
 * (`_scenesIn`, `_idNum`). Discovery is by relation, never by name alone, so a rename in Stash's web UI never breaks it:
 *   tag   : the remembered id if it still exists, else the tag named EQUALS "Playlist" / "Playlist (Stash Champ)" whose description
 *           starts with the app's marker;
 *   root  : the remembered id if it still exists, else a top-level group carrying the tag with the root marker, else a top-level
 *           group named "Playlists" with the marker; the other tagged top-level groups are orphans;
 *   Watch later: the sub-group whose link caption is "watch-later" (lowest id when two), else the child named "Watch later".
 * Nothing here writes. Documents are in src/core/contract.ts (never written here). Every read touches one playlist's rows or a bounded
 * list of scene ids; the library size never matters.
 */
import type { GqlClient, RequestOptions, Result } from "../core/api";
import type { PlaylistGroupRowFields, PlaylistRootResult, SceneCardFields, SceneFilterType } from "../core/contract";
import { fail, ok, toastyError } from "../core/errors";
import {
  hasMarker, PLAYLIST_ROOT_MARKER, PLAYLIST_ROOT_NAME, PLAYLIST_TAG_MARKER, PLAYLIST_TAG_NAME, PLAYLIST_TAG_NAME_ALT,
  WATCH_LATER_CAPTION, WATCH_LATER_NAME,
} from "./names";
import type { PlaylistIdStore, PlaylistIds, PlaylistInfo, PlaylistLayout, SceneLinks, WatchedScene } from "./types";

/** Scenes per request when links are read or written in one go (the app's `PlaylistRepository.chunk`). */
export const SCENE_CHUNK = 500;
/** Videos per page of a playlist (the playlist page; the app's 40). */
export const PLAYLIST_PAGE_SIZE = 40;

/** The numeric part of an id (ids are text), 0 when there is none. */
export function idNum(id: unknown): number {
  const n = parseInt(String(id).replace(/[^0-9]/g, ""), 10);
  return Number.isNaN(n) ? 0 : n;
}

/** SceneFilterType of the videos of playlist `listId` (this group only, depth 0). */
export function sceneFilterOf(listId: string): SceneFilterType {
  return { groups: { value: [listId], modifier: "INCLUDES", depth: 0 } };
}

function infoOf(g: PlaylistGroupRowFields, tagId: string | null): PlaylistInfo {
  const tags = (g.tags ?? []).map((t) => t.id);
  return {
    id: g.id, name: g.name, sceneCount: g.scene_count ?? 0, hasTag: tagId !== null && tags.includes(tagId), isWatchLater: false, tagIds: tags,
  };
}

/** An answer without the fields the document asks for (a partial or unexpected reply): an error to show or retry, never a throw and never an empty list. */
function malformed(operation: string): Result<never> {
  return fail(toastyError("unknown", "The server answered without the expected fields", { operation }));
}

async function findTags(
  gql: GqlClient, vars: { ids?: string[]; name?: string }, opts?: RequestOptions,
): Promise<Result<Array<{ id: string; name: string; description: string | null }>>> {
  const r = await gql.request("PlaylistFindTags", {
    ...(vars.name === undefined ? {} : { tag_filter: { name: { value: vars.name, modifier: "EQUALS" as const } } }),
    ...(vars.ids ? { ids: vars.ids } : {}),
  }, opts);
  if (!r.ok) return fail(r.error);
  const tags = r.value?.findTags?.tags;
  return Array.isArray(tags) ? ok(tags) : malformed("PlaylistFindTags");
}

async function findGroups(
  gql: GqlClient, vars: { ids?: string[]; filter?: Record<string, unknown> }, opts?: RequestOptions,
): Promise<Result<Array<PlaylistGroupRowFields>>> {
  const r = await gql.request("PlaylistFindGroups", {
    ...(vars.filter ? { group_filter: vars.filter } : {}), ...(vars.ids ? { ids: vars.ids } : {}), per_page: 20,
  }, opts);
  if (!r.ok) return fail(r.error);
  const groups = r.value?.findGroups?.groups;
  return Array.isArray(groups) ? ok(groups) : malformed("PlaylistFindGroups");
}

/** The convention as the server has it now. Failures are returned, never thrown; a screen shows the app's "Couldn't load your playlists" with Retry. */
export async function discoverLayout(gql: GqlClient, store?: PlaylistIdStore, opts?: RequestOptions): Promise<Result<PlaylistLayout>> {
  try {
    return await discover(gql, store, opts);
  } catch (e) {
    return fail(toastyError("unknown", e instanceof Error ? e.message : String(e), { operation: "playlists.discover" }));
  }
}

async function discover(gql: GqlClient, store?: PlaylistIdStore, opts?: RequestOptions): Promise<Result<PlaylistLayout>> {
  const cached = store?.read() ?? null;

  // 1. The tag.
  let tagId: string | null = null;
  if (cached?.tagId) {
    const r = await findTags(gql, { ids: [cached.tagId] }, opts);
    // Stash answers an error ("tag with id N not found") for an id that was deleted: that is "gone", so discover by markers.
    if (!r.ok && r.error.kind !== "not_found") return fail(r.error);
    if (r.ok && r.value.length > 0) tagId = r.value[0].id;
  }
  if (tagId === null) {
    for (const name of [PLAYLIST_TAG_NAME, PLAYLIST_TAG_NAME_ALT]) {
      const r = await findTags(gql, { name }, opts);
      if (!r.ok) return fail(r.error);
      for (const t of r.value) {
        if (hasMarker(t.description, PLAYLIST_TAG_MARKER)) { tagId = t.id; break; }
      }
      if (tagId !== null) break;
    }
  }

  // 2. The root and the orphans.
  let rootId: string | null = null;
  const orphans: PlaylistInfo[] = [];
  if (cached?.rootId) {
    const r = await findGroups(gql, { ids: [cached.rootId] }, opts);
    // Stash 0.31.1 answers an error ("group with id N not found") when the Playlists group was deleted: forget the id, discover by markers.
    if (!r.ok && r.error.kind !== "not_found") return fail(r.error);
    if (r.ok && r.value.length > 0) rootId = cached.rootId;
  }
  if (tagId !== null) {
    const r = await findGroups(gql, {
      filter: {
        tags: { value: [tagId], modifier: "INCLUDES", depth: 0 },
        containing_group_count: { value: 0, modifier: "EQUALS" },
      },
    }, opts);
    if (!r.ok) return fail(r.error);
    if (rootId === null) {
      for (const g of r.value) {
        if (hasMarker(g.synopsis, PLAYLIST_ROOT_MARKER)) { rootId = g.id; break; }
      }
    }
    for (const g of r.value) {
      // A second marked root (a two-device first-save race) is not an orphan playlist: never adopt it.
      if (g.id === rootId || hasMarker(g.synopsis, PLAYLIST_ROOT_MARKER)) continue;
      orphans.push({ id: g.id, name: g.name, sceneCount: g.scene_count ?? 0, hasTag: true, isWatchLater: false, tagIds: [tagId] });
    }
  }
  if (rootId === null) {
    const r = await findGroups(gql, {
      filter: {
        name: { value: PLAYLIST_ROOT_NAME, modifier: "EQUALS" },
        containing_group_count: { value: 0, modifier: "EQUALS" },
      },
    }, opts);
    if (!r.ok) return fail(r.error);
    for (const g of r.value) {
      if (hasMarker(g.synopsis, PLAYLIST_ROOT_MARKER)) { rootId = g.id; break; }
    }
  }
  if (rootId === null) return ok({ tagId, rootId: null, rootTagIds: [], playlists: [], orphans });

  // 3. The playlists: the root's sub-groups in the root's order.
  const rr = await gql.request("PlaylistRoot", { id: rootId }, opts);
  if (!rr.ok) return fail(rr.error);
  if (rr.value === null || typeof rr.value !== "object") return malformed("PlaylistRoot");
  const layout = layoutOfRoot(rr.value, tagId, rootId, orphans, cached);
  const now: PlaylistIds = {
    tagId: layout.tagId, rootId: layout.rootId, watchLaterId: layout.playlists.find((p) => p.isWatchLater)?.id ?? null,
  };
  if (store && (now.tagId !== (cached?.tagId ?? null) || now.rootId !== (cached?.rootId ?? null) || now.watchLaterId !== (cached?.watchLaterId ?? null))) {
    store.write(now);
  }
  return ok(layout);
}

/**
 * The root's answer turned into the layout (the second half of the app's `_discover`): Watch later by remembered id, caption (lowest
 * id when two), then name; an emptied duplicate Watch later is not listed; Watch later first.
 */
export function layoutOfRoot(
  data: PlaylistRootResult, tagId: string | null, rootId: string, orphans: ReadonlyArray<PlaylistInfo>, cached: PlaylistIds | null,
): PlaylistLayout {
  const g = data.findGroup;
  if (g === null || g === undefined) return { tagId, rootId: null, rootTagIds: [], playlists: [], orphans };
  const lists: PlaylistInfo[] = [];
  const captioned = new Set<number>();
  let lowestCaption: number | null = null;
  let byId: number | null = null;
  for (const link of g.sub_groups ?? []) {
    const info = infoOf(link.group, tagId);
    lists.push(info);
    const at = lists.length - 1;
    if (link.description === WATCH_LATER_CAPTION) {
      captioned.add(at);
      if (lowestCaption === null || idNum(info.id) < idNum(lists[lowestCaption].id)) lowestCaption = at;
    }
    if (cached?.watchLaterId === info.id && byId === null) byId = at;
  }
  // Two devices' first saves can leave two captioned Watch laters: the lowest id wins everywhere, whatever a cache says.
  let watchAt: number | null = captioned.size > 1 ? lowestCaption : (byId ?? lowestCaption);
  if (watchAt === null) {
    for (let i = 0; i < lists.length; i++) {
      if (lists[i].name.toLowerCase() === WATCH_LATER_NAME.toLowerCase()) { watchAt = i; break; }
    }
  }
  const ordered: PlaylistInfo[] = [];
  for (let i = 0; i < lists.length; i++) {
    const p = lists[i];
    // An emptied duplicate Watch later (a merge left it behind) is not a playlist the Saved screen lists.
    if (p.sceneCount === 0 && i !== watchAt && captioned.has(i) && captioned.size > 1) continue;
    const fixed: PlaylistInfo = { ...p, isWatchLater: i === watchAt };
    if (i === watchAt) ordered.unshift(fixed);
    else ordered.push(fixed);
  }
  return { tagId, rootId, rootTagIds: (g.tags ?? []).map((t) => t.id), playlists: ordered, orphans };
}

function linksOf(groups: ReadonlyArray<{ scene_index: number | null; group: { id: string } }> | null | undefined): Map<string, number | null> {
  const m = new Map<string, number | null>();
  for (const g of groups ?? []) m.set(g.group.id, typeof g.scene_index === "number" ? g.scene_index : null);
  return m;
}

/** The current group links of `sceneIds` (scene id to group id to number), read in chunks. A scene that no longer exists is missing from the map. */
export async function sceneLinks(gql: GqlClient, sceneIds: ReadonlyArray<string>, opts?: RequestOptions): Promise<Result<SceneLinks>> {
  const out = new Map<string, Map<string, number | null>>();
  for (let i = 0; i < sceneIds.length; i += SCENE_CHUNK) {
    const ids = sceneIds.slice(i, i + SCENE_CHUNK);
    const r = await gql.request("PlaylistSceneGroups", { ids, per_page: ids.length }, opts);
    if (!r.ok) return fail(r.error);
    const scenes = r.value?.findScenes?.scenes;
    if (!Array.isArray(scenes)) return malformed("PlaylistSceneGroups");
    for (const s of scenes) out.set(s.id, linksOf(s.groups));
  }
  return ok(out);
}

/** The number a video added now gets in `listId`: highest + 1, or 1 for an empty playlist. One row is read (DESC puts empty numbers last). */
export async function nextIndex(gql: GqlClient, listId: string, opts?: RequestOptions): Promise<Result<number>> {
  const r = await gql.request("PlaylistLastIndex", { scene_filter: sceneFilterOf(listId) }, opts);
  if (!r.ok) return fail(r.error);
  const f = r.value.findScenes;
  const first = f.scenes[0];
  const last = first ? linksOf(first.groups).get(listId) : undefined;
  if (typeof last === "number") return ok(last + 1);
  // Rows exist but none is numbered: they count as 1..n once written.
  return ok((f.count ?? 0) + 1);
}

/**
 * Every scene of playlist `listId` with its number and play facts, in playlist order, read in pages. `playedOnly` (the default) keeps the
 * videos with a play count above 0 ("Remove watched videos").
 */
export async function watchedIn(gql: GqlClient, listId: string, playedOnly = true, opts?: RequestOptions): Promise<Result<ReadonlyArray<WatchedScene>>> {
  const out: WatchedScene[] = [];
  const filter: SceneFilterType = playedOnly
    ? { ...sceneFilterOf(listId), play_count: { value: 0, modifier: "GREATER_THAN" } }
    : sceneFilterOf(listId);
  for (let page = 1; ; page++) {
    const r = await gql.request("PlaylistWatched", { scene_filter: filter, page, per_page: SCENE_CHUNK }, opts);
    if (!r.ok) return fail(r.error);
    const f = r.value.findScenes;
    for (const s of f.scenes) {
      const n = linksOf(s.groups).get(listId);
      out.push({ sceneId: s.id, sceneIndex: typeof n === "number" ? n : null, playCount: s.play_count ?? 0, resumeSeconds: s.resume_time ?? 0 });
    }
    if (f.scenes.length === 0 || out.length >= (f.count ?? 0)) return ok(out);
  }
}

/** Every scene of playlist `listId` with its number, in playlist order (no play filter): the merge of duplicate Watch laters and the renumber. */
export async function scenesIn(
  gql: GqlClient, listId: string, opts?: RequestOptions,
): Promise<Result<ReadonlyArray<{ sceneId: string; sceneIndex: number | null }>>> {
  const r = await watchedIn(gql, listId, false, opts);
  if (!r.ok) return fail(r.error);
  return ok(r.value.map((w) => ({ sceneId: w.sceneId, sceneIndex: w.sceneIndex })));
}

/** One page (1-based) of the playlist's videos as cards, with the playlist's size. Order = `group_scene_number` ascending, or `random_<seed>` for a shuffle. */
export async function scenesOf(
  gql: GqlClient, listId: string, page: number, perPage: number, seed?: number | null, opts?: RequestOptions,
): Promise<Result<{ count: number; scenes: ReadonlyArray<SceneCardFields> }>> {
  const sort = seed === undefined || seed === null ? "group_scene_number" : "random_" + String(Math.trunc(seed));
  const r = await gql.request("PlaylistScenes", {
    filter: { page, per_page: perPage, sort, direction: "ASC" }, scene_filter: sceneFilterOf(listId),
  }, opts);
  if (!r.ok) return fail(r.error);
  return ok({ count: r.value.findScenes.count, scenes: r.value.findScenes.scenes });
}
