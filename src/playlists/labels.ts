/** How a scene's playlist links read where a group chip would be (port of the app's playlist_labels.dart): "In Watch later", "In Road trips", "In 3 playlists". Playlist groups are never shown as groups. */
import { resolveText, text } from "../ui/text";
import { playlistById, playlistGroupIds, type PlaylistInfo, type PlaylistLayout } from "./types";

/** The name shown for a playlist: Watch later is the localized text, the rest is the owner's own name. */
export function displayNameOf(p: PlaylistInfo): string {
  return p.isWatchLater ? resolveText(text("playlistWatchLater")) : p.name;
}

/** The links of `groups` that are ordinary groups (not the root, not a playlist). */
export function ordinaryGroups<G extends { readonly group: { readonly id: string } }>(
  groups: ReadonlyArray<G>, layout: PlaylistLayout): ReadonlyArray<G> {
  const hidden = playlistGroupIds(layout);
  return groups.filter((g) => !hidden.has(g.group.id));
}

/** The playlists (of the layout) among the group ids a scene is linked to, in the order given. */
export function playlistsOfScene(groupIds: ReadonlyArray<string>, layout: PlaylistLayout): ReadonlyArray<PlaylistInfo> {
  const out: PlaylistInfo[] = [];
  for (const id of groupIds) {
    const p = playlistById(layout, id);
    if (p !== null && !out.includes(p)) out.push(p);
  }
  return out;
}

/** The line for the playlists among `groupIds` as a string (the name is part of the sentence, so it is resolved here), or null when the scene is in none. */
export function playlistLineOf(groupIds: ReadonlyArray<string>, layout: PlaylistLayout): string | null {
  const found = playlistsOfScene(groupIds, layout);
  if (found.length === 0) return null;
  if (found.length > 1) return resolveText(text("playlistInLists", { count: found.length }));
  const p = found[0] as PlaylistInfo;
  return resolveText(text("playlistInList", { name: displayNameOf(p) }));
}
