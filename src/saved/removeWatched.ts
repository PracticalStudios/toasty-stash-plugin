/**
 * "Remove watched videos" of Watch later (the app's PlaylistPageController.watched / removeMany / restoreMany, state/playlist_page.dart:396-520):
 * the videos with a play count above 0 and no resume point are taken out in ONE `scenesUpdate`, and Undo puts them back at their old numbers in
 * one write. The loaded rows change in memory (no full reload); rows that were never loaded come with the next page.
 */
import type { GqlClient, Result } from "../core/api";
import { fail, ok } from "../core/errors";
import type { SceneCardFields } from "../core/contract";
import type { PlaylistActions } from "../playlists/actions";
import { nextIndex, watchedIn } from "../playlists/layout";
import type { WatchedScene } from "../playlists/types";
import { indexIn } from "./rowMeta";
import type { PlaylistRows } from "./usePlaylistRows";

/** The videos "Remove watched videos" would take out (played and not stopped partway), with their numbers. */
export async function watchedToRemove(gql: GqlClient, listId: string): Promise<Result<ReadonlyArray<WatchedScene>>> {
  const r = await watchedIn(gql, listId, true);
  if (!r.ok) return fail(r.error);
  return ok(r.value.filter((w) => w.playCount > 0 && w.resumeSeconds <= 0));
}

/** A loaded row that went out, with its place and number (for Undo). */
export interface KeptRow { readonly card: SceneCardFields; readonly position: number; readonly number: number | null }

function withNumber(c: SceneCardFields, listId: string, n: number): SceneCardFields {
  return { ...c, groups: c.groups.map((g) => (g.group.id === listId ? { ...g, scene_index: n } : g)) };
}

/** Takes `scenes` out in one write; the loaded rows that go are returned (with their places) for Undo. */
export async function removeMany(
  rows: PlaylistRows, actions: PlaylistActions, listId: string, scenes: ReadonlyArray<WatchedScene>,
): Promise<Result<ReadonlyArray<KeptRow>>> {
  const w = await actions.changeMany(scenes.map((s) => ({ sceneId: s.sceneId, drop: [listId] })));
  if (!w.ok) return fail(w.error);
  for (const s of scenes) actions.membership.remove(s.sceneId, listId);
  const gone = new Set(scenes.map((s) => s.sceneId));
  const cur = rows.current();
  const kept: KeptRow[] = [];
  cur.rows.forEach((c, i) => { if (gone.has(c.id)) kept.push({ card: c, position: i, number: indexIn(c, listId) }); });
  rows.setRows(cur.rows.filter((c) => !gone.has(c.id)), Math.max(0, cur.count - gone.size));
  return ok(kept);
}

/** Puts `scenes` back at their old numbers in one write (Undo); a video that had no number takes the next free ones, in this order. */
export async function restoreMany(
  rows: PlaylistRows, actions: PlaylistActions, gql: GqlClient, listId: string, scenes: ReadonlyArray<WatchedScene>, kept: ReadonlyArray<KeptRow>,
): Promise<Result<true>> {
  const next = await nextIndex(gql, listId);
  if (!next.ok) return fail(next.error);
  let fresh = next.value;
  const numbers = scenes.map((s) => (s.sceneIndex !== null ? s.sceneIndex : fresh++));
  const w = await actions.changeMany(scenes.map((s, k) => ({ sceneId: s.sceneId, put: { [listId]: numbers[k] } })));
  if (!w.ok) return fail(w.error);
  for (const s of scenes) actions.membership.add(s.sceneId, listId);
  const saved = new Map(kept.map((k) => [k.card.id, k]));
  const cur = rows.current();
  const have = new Set(cur.rows.map((c) => c.id));
  const items = cur.rows.slice();
  let back = 0;
  const back1: KeptRow[] = [];
  const atEnd: Array<{ k: KeptRow; n: number }> = [];
  scenes.forEach((s, k) => {
    if (have.has(s.sceneId)) return;
    back++;
    const v = saved.get(s.sceneId);
    if (!v) return; // never loaded: the next page brings it
    if (s.sceneIndex === null) atEnd.push({ k: v, n: numbers[k] }); else back1.push(v);
  });
  // Saved places, ascending, so each index is true when inserted; a place past the loaded rows is left to the next page.
  back1.sort((a, b) => a.position - b.position);
  for (const v of back1) if (v.position <= items.length) items.splice(v.position, 0, v.card);
  // Videos that got a new number go where the server puts them: after the last numbered row.
  for (const e of atEnd) {
    let last = -1;
    items.forEach((c, i) => { if (indexIn(c, listId) !== null) last = i; });
    items.splice(last + 1, 0, withNumber(e.k.card, listId, e.n));
  }
  rows.setRows(items, cur.count + back);
  return ok(true);
}
