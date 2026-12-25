/**
 * `ensure`, `createPlaylist`, `restoreTag`, the orphan relink and the Watch later merge: the app's write order, step by step
 * (playlist_repository.dart:513-720, playlist_repository_support.dart `_mergeWatchLaters`, `_relinkOrphans`). Nothing is written before a
 * save: the Save window lists a virtual Watch later until the first save calls `ensureLayout(.., true)`.
 *
 * Order (the layout is read fresh at every step, so a second device that created things a moment earlier is honored):
 *  1. read the layout; no tag: create it (a name conflict re-reads, else the alternative name `Playlist (Stash Champ)`);
 *  2. no root: create it with the tag and the root synopsis; (re)read; the tag missing from the root is put back;
 *  3. only when this call created the root, link the orphans (tagged top-level groups) back into it, page by page;
 *  4. Watch later wanted and missing: create the sub-group with the caption `watch-later`, then move it to the front of the root;
 *  5. merge duplicate Watch laters into the lowest id; read the layout once more and return it.
 */
import type { GqlClient, RequestOptions, Result } from "../core/api";
import { fail, ok } from "../core/errors";
import { discoverLayout, idNum, nextIndex, scenesIn } from "./layout";
import { PLAYLIST_ROOT_NAME, PLAYLIST_ROOT_SYNOPSIS, PLAYLIST_TAG_NAME, PLAYLIST_TAG_NAME_ALT, WATCH_LATER_CAPTION, WATCH_LATER_NAME } from "./names";
import { applyChanges, createGroup, createTag, moveSubGroupBefore, updateGroup } from "./write";
import type { MembershipChange, PlaylistIdStore, PlaylistInfo, PlaylistLayout } from "./types";

/** Everything these functions need: the client, the remembered ids (optional) and the request options. */
export interface EnsureDeps {
  readonly gql: GqlClient;
  readonly store?: PlaylistIdStore;
  readonly opts?: RequestOptions;
}

const read = (d: EnsureDeps): Promise<Result<PlaylistLayout>> => discoverLayout(d.gql, d.store, d.opts);

/** Makes sure the tag, the root and (with `watchLater`) Watch later exist, creating only what is missing; answers the new layout. */
export async function ensureLayout(d: EnsureDeps, watchLater: boolean): Promise<Result<PlaylistLayout>> {
  let r = await read(d);
  if (!r.ok) return fail(r.error);
  let l = r.value;

  let tagId = l.tagId;
  if (tagId === null) {
    const t = await createTag(d.gql, PLAYLIST_TAG_NAME, d.opts);
    if (t.ok) tagId = t.value;
    else {
      // A unique-name conflict: another device (or the owner's own "Playlist" tag) got there first. Read again; if ours exists now use
      // it, else take the distinct name.
      const again = await read(d);
      tagId = again.ok ? again.value.tagId : null;
      if (tagId === null) {
        const alt = await createTag(d.gql, PLAYLIST_TAG_NAME_ALT, d.opts);
        if (!alt.ok) return fail(t.error);
        tagId = alt.value;
      } else if (again.ok) {
        l = again.value;
      }
    }
  }

  // An existing root means a tagged top-level group was moved out by the owner (web UI): never pull it back.
  const hadRoot = l.rootId !== null;
  if (l.rootId === null) {
    const g = await createGroup(d.gql, { name: PLAYLIST_ROOT_NAME, tag_ids: [tagId], synopsis: PLAYLIST_ROOT_SYNOPSIS }, d.opts);
    if (!g.ok) return fail(g.error);
    // The lowest-id root wins if two devices made one at once; the read below sees it.
  }
  r = await read(d);
  if (!r.ok) return fail(r.error);
  l = r.value;
  const rootId = l.rootId;
  if (rootId === null) return fail({ kind: "unknown", message: "The playlists group could not be found", operation: "ensure" });

  if (!l.rootTagIds.includes(tagId)) {
    // The tag was deleted or taken off the root in the web UI: put it back (best effort, like the app).
    await updateGroup(d.gql, { id: rootId, tag_ids: [...l.rootTagIds, tagId] }, d.opts);
  }

  // Restore: only the call that had to create the root links the playlists left without a root back into it.
  if (!hadRoot) {
    const re = await relinkOrphans(d, rootId, l);
    if (!re.ok) return fail(re.error);
    l = re.value;
  }

  if (watchLater && !l.playlists.some((p) => p.isWatchLater)) {
    const g = await createGroup(d.gql, {
      name: WATCH_LATER_NAME, tag_ids: [tagId], containing_groups: [{ group_id: rootId, description: WATCH_LATER_CAPTION }],
    }, d.opts);
    if (!g.ok) return fail(g.error);
    // Watch later is the first sub-group: move it in front of any playlist that was already there.
    const first = l.playlists[0]?.id;
    if (first !== undefined) await moveSubGroupBefore(d.gql, rootId, g.value, first, d.opts);
  }

  // Every ensure re-checks for duplicate Watch laters, so videos saved into a losing list after an earlier merge are moved too.
  await mergeWatchLaters(d, rootId, tagId);
  return read(d);
}

/** A new playlist `name` at the end of the root (creating the tag and the root first when this is the first save of all). Answers the new playlist. */
export async function createPlaylist(d: EnsureDeps, name: string): Promise<Result<PlaylistInfo>> {
  const e = await ensureLayout(d, false);
  if (!e.ok) return fail(e.error);
  const l = e.value;
  if (l.rootId === null || l.tagId === null) return fail({ kind: "unknown", message: "The playlists group is missing", operation: "createPlaylist" });
  const clean = name.trim();
  const g = await createGroup(d.gql, { name: clean, tag_ids: [l.tagId], containing_groups: [{ group_id: l.rootId }] }, d.opts);
  if (!g.ok) return fail(g.error);
  return ok({ id: g.value, name: clean, sceneCount: 0, hasTag: true, isWatchLater: false, tagIds: [l.tagId] });
}

/** Puts the Playlist tag back on a playlist that lost it (best effort: the tag is a helper, the root decides what a playlist is). */
export async function restoreTag(d: EnsureDeps, info: PlaylistInfo, tagId: string): Promise<void> {
  if (info.id === "" || info.tagIds.includes(tagId)) return;
  await updateGroup(d.gql, { id: info.id, tag_ids: [...info.tagIds, tagId] }, d.opts);
}

/** "Restore playlists": links the tagged groups left without a root into a new or existing root. Answers the layout read afterwards. */
export async function restorePlaylists(d: EnsureDeps): Promise<Result<PlaylistLayout>> {
  return ensureLayout(d, false);
}

/**
 * Links `l`'s orphans back into the root, until none are left, and answers the layout read afterwards. Only a call that (re)created the
 * root uses this: a call that found a root never pulls back a playlist the owner moved out in the web UI.
 */
export async function relinkOrphans(d: EnsureDeps, rootId: string, start: PlaylistLayout): Promise<Result<PlaylistLayout>> {
  let l = start;
  for (let guard = 0; guard < 50; guard++) {
    if (l.orphans.length === 0) return ok(l);
    let linked = false;
    for (const o of l.orphans) {
      const w = await updateGroup(d.gql, {
        id: o.id,
        containing_groups: [{ group_id: rootId, ...(o.name.toLowerCase() === WATCH_LATER_NAME.toLowerCase() ? { description: WATCH_LATER_CAPTION } : {}) }],
      }, d.opts);
      if (w.ok) linked = true;
    }
    if (!linked) return ok(l);
    const re = await read(d);
    if (!re.ok) return fail(re.error);
    l = re.value;
  }
  return ok(l);
}

/**
 * Two devices' first saves can each create a Watch later. The lowest captioned id wins: the others' videos are moved into it with one
 * `scenesUpdate` (appended after the winner's highest number, in their old order), the extras stay in place, empty (never deleted; discovery
 * hides an emptied extra), and the remembered id follows. Runs on every ensure.
 */
export async function mergeWatchLaters(d: EnsureDeps, rootId: string, tagId: string | null): Promise<void> {
  const rr = await d.gql.request("PlaylistRoot", { id: rootId }, d.opts);
  if (!rr.ok || !rr.value.findGroup) return;
  const ids = rr.value.findGroup.sub_groups.filter((s) => s.description === WATCH_LATER_CAPTION).map((s) => s.group.id);
  ids.sort((a, b) => idNum(a) - idNum(b));
  if (ids.length < 2) return;
  const champion = ids[0];
  // The moved videos go after the champion's highest number, in the losers' order: their old numbers interleave with the champion's, and a
  // null number would jump to the top.
  const base = await nextIndex(d.gql, champion, d.opts);
  if (!base.ok) return; // a failed read: the next ensure retries
  let at = base.value;
  const moves: MembershipChange[] = [];
  for (const other of ids.slice(1)) {
    const scenes = await scenesIn(d.gql, other, d.opts);
    if (!scenes.ok) continue;
    for (const s of scenes.value) moves.push({ sceneId: s.sceneId, drop: [other], add: { [champion]: at++ } });
  }
  if (moves.length > 0) await applyChanges(d.gql, moves, d.opts);
  const cached = d.store?.read() ?? null;
  d.store?.write({ tagId: cached?.tagId ?? tagId, rootId: cached?.rootId ?? rootId, watchLaterId: champion });
}
