/**
 * The names and markers of the playlist convention (app decision D104). These strings are the storage format shared with the
 * Android app: the app adopts a tag or a root group only when its marker text matches, so a different character here would make
 * the app create a second "Playlists" root. Copied byte for byte from
 * StashTV-Flutter/lib/data/repos/entities/playlist_models.dart (`PlaylistNames`); tests/unit compares them to that file.
 * No wording for the user lives here (that is src/core/strings.ts): these are data written to the server.
 */

/** The tag every playlist group and the root carry. */
export const PLAYLIST_TAG_NAME = "Playlist";
/** Used when the owner already has an unrelated tag called "Playlist". */
export const PLAYLIST_TAG_NAME_ALT = "Playlist (Stash Champ)";
/** The top-level group whose sub-groups are the playlists. */
export const PLAYLIST_ROOT_NAME = "Playlists";
/** The name Watch later is created with. */
export const WATCH_LATER_NAME = "Watch later";
/** The caption (the `description` of the root-to-child group link) that marks Watch later, so a rename never loses it. */
export const WATCH_LATER_CAPTION = "watch-later";

/** A tag whose description starts with this is the playlist tag. */
export const PLAYLIST_TAG_MARKER = "Used by Stash Champ for playlists.";
/** A group whose synopsis starts with this is the playlists root. */
export const PLAYLIST_ROOT_MARKER = "Playlists made in Stash Champ.";
/** Written by older builds of the app only; nothing writes it any more. */
export const PLAYLIST_LEGACY_MARKER = "Playlist created by Toasty Stash.";

/** The description the tag is created with (marker plus a note). */
export const PLAYLIST_TAG_DESCRIPTION = PLAYLIST_TAG_MARKER + " Safe to rename; deleting it un-hides the playlists.";
/** The synopsis the root is created with (marker plus a note). */
export const PLAYLIST_ROOT_SYNOPSIS = PLAYLIST_ROOT_MARKER + " Each sub-group is one playlist.";

/** The same names as one object (the shape of the app's `PlaylistNames`). */
export const PlaylistNames = {
  tag: PLAYLIST_TAG_NAME,
  tagAlt: PLAYLIST_TAG_NAME_ALT,
  root: PLAYLIST_ROOT_NAME,
  watchLater: WATCH_LATER_NAME,
  watchLaterCaption: WATCH_LATER_CAPTION,
  tagMarker: PLAYLIST_TAG_MARKER,
  rootMarker: PLAYLIST_ROOT_MARKER,
  playlistMarker: PLAYLIST_LEGACY_MARKER,
  tagDescription: PLAYLIST_TAG_DESCRIPTION,
  rootSynopsis: PLAYLIST_ROOT_SYNOPSIS,
} as const;

/** True when `text` starts with `marker` (the adoption rule for the tag and the root). */
export function hasMarker(text: unknown, marker: string): boolean {
  return typeof text === "string" && text.startsWith(marker);
}
