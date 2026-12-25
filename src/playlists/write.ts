/**
 * Playlist writes, one function per document of src/core/contract.ts (port of the writing half of the app's playlist_repository.dart:
 * `_createTag`, `_createGroup`, `restoreTag`, `apply`). Every function resolves with a Result and sends ONE request (the client never retries a
 * write). The queue that keeps two writes from overlapping is the actions layer (src/playlists/actions.ts, one per tab).
 * Order and failure rules of a whole save are in src/playlists/ensure.ts.
 */
import type { GqlClient, RequestOptions, Result } from "../core/api";
import { fail, ok } from "../core/errors";
import { PLAYLIST_TAG_DESCRIPTION } from "./names";
import { sceneLinks } from "./layout";
import type { MembershipChange } from "./types";

/** Create a tag by name with the app's description (the marker). `ignore_auto_tag` keeps Stash's auto-tagging off it. */
export async function createTag(gql: GqlClient, name: string, opts?: RequestOptions): Promise<Result<string>> {
  const r = await gql.request("PlaylistTagCreate", { input: { name, ignore_auto_tag: true, description: PLAYLIST_TAG_DESCRIPTION } }, opts);
  if (!r.ok) return fail(r.error);
  const t = r.value.tagCreate;
  return t ? ok(t.id) : noAnswer("PlaylistTagCreate");
}

/** Create a group (the root, Watch later or a playlist); the answer is its id. */
export async function createGroup(
  gql: GqlClient,
  input: { name: string; synopsis?: string; tag_ids?: string[]; containing_groups?: Array<{ group_id: string; description?: string }> },
  opts?: RequestOptions,
): Promise<Result<string>> {
  const r = await gql.request("PlaylistGroupCreate", { input }, opts);
  if (!r.ok) return fail(r.error);
  const g = r.value.groupCreate;
  return g ? ok(g.id) : noAnswer("PlaylistGroupCreate");
}

/** Put the tag back on a group, or link a group into the root. */
export async function updateGroup(
  gql: GqlClient,
  input: { id: string; tag_ids?: string[]; containing_groups?: Array<{ group_id: string; description?: string }> },
  opts?: RequestOptions,
): Promise<Result<true>> {
  const r = await gql.request("PlaylistGroupUpdate", { input }, opts);
  return r.ok ? ok(true) : fail(r.error);
}

/** Move `subGroupId` in front of `beforeId` inside the root (Watch later goes first). */
export async function moveSubGroupBefore(gql: GqlClient, rootId: string, subGroupId: string, beforeId: string, opts?: RequestOptions): Promise<Result<boolean>> {
  const r = await gql.request("PlaylistReorderSubGroups", {
    input: { group_id: rootId, sub_group_ids: [subGroupId], insert_at_id: beforeId, insert_after: false },
  }, opts);
  return r.ok ? ok(r.value.reorderSubGroups === true) : fail(r.error);
}

/** Delete one group only (no scene or file option). True when the server said so. */
export async function destroyGroup(gql: GqlClient, id: string, opts?: RequestOptions): Promise<Result<boolean>> {
  const r = await gql.request("EditDestroyGroup", { input: { id } }, opts);
  return r.ok ? ok(r.value.groupDestroy === true) : fail(r.error);
}

/**
 * Applies `changes` to the scenes' playlist links in ONE `scenesUpdate` (one transaction): each scene is written with the group list the
 * server has right now, changed only where the MembershipChange says so, so its other groups (and their numbers) stay. Scenes whose links do
 * not change are not written, a scene that no longer exists is skipped. Answers the ids written. (`apply` of the app.)
 */
export async function applyChanges(gql: GqlClient, changes: ReadonlyArray<MembershipChange>, opts?: RequestOptions): Promise<Result<ReadonlyArray<string>>> {
  if (changes.length === 0) return ok([]);
  const read = await sceneLinks(gql, changes.map((c) => c.sceneId), opts);
  if (!read.ok) return fail(read.error);
  const input: Array<{ id: string; groups: Array<{ group_id: string; scene_index: number | null }> }> = [];
  for (const c of changes) {
    const before = read.value.get(c.sceneId);
    if (before === undefined) continue; // the scene is gone
    const after = new Map<string, number | null>(before);
    for (const g of c.drop ?? []) after.delete(g);
    for (const [g, n] of Object.entries(c.add ?? {})) if (!after.has(g)) after.set(g, n);
    for (const [g, n] of Object.entries(c.put ?? {})) after.set(g, n);
    if (sameLinks(before, after)) continue;
    input.push({ id: c.sceneId, groups: Array.from(after, ([group_id, scene_index]) => ({ group_id, scene_index })) });
  }
  if (input.length === 0) return ok([]);
  const w = await gql.request("PlaylistScenesUpdate", { input }, opts);
  if (!w.ok) return fail(w.error);
  const ids: string[] = [];
  for (const s of w.value.scenesUpdate ?? []) if (s) ids.push(s.id);
  return ok(ids);
}

function sameLinks(a: ReadonlyMap<string, number | null>, b: ReadonlyMap<string, number | null>): boolean {
  if (a.size !== b.size) return false;
  for (const [k, v] of a) if (!b.has(k) || b.get(k) !== v) return false;
  return true;
}

function noAnswer(op: string): Result<never> {
  return fail({ kind: "unknown", message: op + " answered nothing", operation: op });
}
