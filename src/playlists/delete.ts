/**
 * The guarded playlist delete (port of playlist_repository_delete.dart). Cached ids and names never authorize a delete: the tag and the
 * root are re-read here with their markers, the child must carry the app's tag, and Watch later (by caption, by name, by the remembered id) is
 * refused. The single group is destroyed with `groupDestroy`, never detached first, so a refused delete leaves everything intact. The shared tag,
 * the root, other groups, the scenes and their files are never touched.
 */
import type { GqlClient, RequestOptions, Result } from "../core/api";
import { fail, ok } from "../core/errors";
import { discoverLayout } from "./layout";
import { hasMarker, PLAYLIST_ROOT_MARKER, PLAYLIST_TAG_MARKER, WATCH_LATER_CAPTION } from "./names";
import { destroyGroup } from "./write";
import type { PlaylistIdStore, PlaylistInfo } from "./types";

/** The "not allowed" error of the guard (the app's ForbiddenFailure). */
export const FORBIDDEN = { kind: "unknown", message: "Deleting this playlist is not allowed", operation: "deletePlaylist" } as const;
/** The server did not confirm the delete (the app shows "Playlist deletion was not confirmed."). */
export const NOT_CONFIRMED = { kind: "unknown", message: "Playlist deletion was not confirmed", operation: "deletePlaylist" } as const;

export async function deletePlaylist(
  gql: GqlClient, info: PlaylistInfo, store?: PlaylistIdStore, opts?: RequestOptions,
): Promise<Result<true>> {
  if (info.id === "" || info.isWatchLater) return fail(FORBIDDEN);
  const read = await discoverLayout(gql, store, opts);
  if (!read.ok) return fail(read.error);
  const current = read.value;
  const rootId = current.rootId;
  const tagId = current.tagId;
  const target = current.playlists.find((p) => p.id === info.id) ?? null;
  if (rootId === null || tagId === null || info.id === rootId || target === null || target.isWatchLater) return fail(FORBIDDEN);

  // Re-read both markers even when discovery used remembered ids: editing a marker may be safe for reads and saves, never for a destructive write.
  const tags = await gql.request("PlaylistFindTags", { ids: [tagId] }, opts);
  if (!tags.ok) return fail(tags.error);
  const t = tags.value.findTags.tags;
  if (t.length !== 1 || t[0].id !== tagId || !hasMarker(t[0].description, PLAYLIST_TAG_MARKER)) return fail(FORBIDDEN);
  const root = await gql.request("PlaylistRoot", { id: rootId }, opts);
  if (!root.ok) return fail(root.error);
  const group = root.value.findGroup;
  if (!group || group.id !== rootId || !hasMarker(group.synopsis, PLAYLIST_ROOT_MARKER)) return fail(FORBIDDEN);
  if ((store?.read() ?? null)?.watchLaterId === info.id) return fail(FORBIDDEN);

  let child: (typeof group.sub_groups)[number]["group"] | null = null;
  for (const link of group.sub_groups ?? []) {
    if (link.group.id !== info.id) continue;
    // Protect every captioned Watch later, including a duplicate from a two-device first-save race, even when discovery chose another one.
    if (link.description === WATCH_LATER_CAPTION || hasMarker(link.group.synopsis, PLAYLIST_ROOT_MARKER)) return fail(FORBIDDEN);
    child = link.group;
  }
  // The app tag on the child is the only authorization.
  if (child === null || !(child.tags ?? []).some((x) => x.id === tagId)) return fail(FORBIDDEN);

  const del = await destroyGroup(gql, info.id, opts);
  if (!del.ok) return fail(del.error);
  return del.value ? ok(true) : fail(NOT_CONFIRMED);
}
