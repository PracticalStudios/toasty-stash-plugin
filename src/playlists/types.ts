/** Plain data of the playlist convention (port of the app's playlist_models.dart): the layout found on the server and the changes a write applies. */
import { WATCH_LATER_NAME } from "./names";

/** One playlist: a sub-group of the root. An empty `id` is the virtual Watch later (nothing exists on the server yet). */
export interface PlaylistInfo {
  readonly id: string;
  readonly name: string;
  readonly sceneCount: number;
  /** The group carries the Playlist tag. */
  readonly hasTag: boolean;
  readonly isWatchLater: boolean;
  readonly tagIds: ReadonlyArray<string>;
}

/** The ids found once and remembered per server (a rename never loses them). */
export interface PlaylistIds {
  readonly tagId: string | null;
  readonly rootId: string | null;
  readonly watchLaterId: string | null;
}

/** Where the ids are kept (per server, in the browser). Read and write never throw. */
export interface PlaylistIdStore {
  read(): PlaylistIds | null;
  write(ids: PlaylistIds): void;
}

/** What the server holds of the convention: the tag, the root and the playlists in order (Watch later first). All null or empty before the first save. */
export interface PlaylistLayout {
  readonly tagId: string | null;
  readonly rootId: string | null;
  /** Tags on the root group (the Playlist tag is put back when missing). */
  readonly rootTagIds: ReadonlyArray<string>;
  readonly playlists: ReadonlyArray<PlaylistInfo>;
  /** Tagged groups that sit in no group while the root is gone: "Restore playlists" links them back. */
  readonly orphans: ReadonlyArray<PlaylistInfo>;
}

export const NO_LAYOUT: PlaylistLayout = { tagId: null, rootId: null, rootTagIds: [], playlists: [], orphans: [] };

/** The virtual Watch later that exists before the first save. */
export const VIRTUAL_WATCH_LATER: PlaylistInfo = {
  id: "", name: WATCH_LATER_NAME, sceneCount: 0, hasTag: true, isWatchLater: true, tagIds: [],
};

export function isVirtual(p: PlaylistInfo): boolean {
  return p.id === "";
}

export function canRestore(l: PlaylistLayout): boolean {
  return l.rootId === null && l.orphans.length > 0;
}

/** The real Watch later, or null when it does not exist yet. */
export function watchLaterOf(l: PlaylistLayout): PlaylistInfo | null {
  return l.playlists.find((p) => p.isWatchLater) ?? null;
}

/** Ids of every playlist group and the root: what our screens hide from a scene's group chips and group picker. */
export function playlistGroupIds(l: PlaylistLayout): ReadonlySet<string> {
  const out = new Set<string>();
  if (l.rootId !== null) out.add(l.rootId);
  for (const p of l.playlists) out.add(p.id);
  return out;
}

export function playlistById(l: PlaylistLayout, id: string): PlaylistInfo | null {
  return l.playlists.find((p) => p.id === id) ?? null;
}

/** One scene's change of playlist links. `add` sets a number only where the scene is NOT in the playlist yet (a save never renumbers a video already there); `put` sets a number (adds when absent); `drop` removes the link. */
export interface MembershipChange {
  readonly sceneId: string;
  readonly add?: Readonly<Record<string, number>>;
  readonly put?: Readonly<Record<string, number>>;
  readonly drop?: ReadonlyArray<string>;
}

/** A scene's group links: group id to its number (null = unnumbered). */
export type SceneLinks = ReadonlyMap<string, ReadonlyMap<string, number | null>>;

/** A played scene of Watch later ("Remove watched videos"). */
export interface WatchedScene {
  readonly sceneId: string;
  readonly sceneIndex: number | null;
  readonly playCount: number;
  readonly resumeSeconds: number;
}
