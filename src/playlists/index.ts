/**
 * The playlists service of this page load: ONE PlaylistActions (with its membership store, covers cache and last-list prefs) shared by every
 * screen, built on first use from the screens' own objects (client, platform). It lives here and not in src/shell/screenServices.ts so that
 * file (and the start-up bundle) stay untouched: this module is only reached from screens, never from src/shell/boot.ts.
 */
import { screenServices } from "../shell/screenServices";
import { createPlaylistActions } from "./actions";
import type { PlaylistActions } from "./actions";
import { createPlaylistPrefs } from "./prefs";

export type { PlaylistActions, SaveResult } from "./actions";
export type { MembershipStore } from "./membership";
export type { CoverCache, PlaylistCover } from "./covers";
export type { MembershipChange, PlaylistInfo, PlaylistLayout } from "./types";

let built: PlaylistActions | null = null;

/** The server origin the per-server keys use (the page's base address without its path). */
function serverOrigin(baseUrl: string): string {
  try {
    return new URL(baseUrl).origin;
  } catch {
    return baseUrl;
  }
}

/** The page's playlist actions (built on the first call). */
export function playlistActions(): PlaylistActions {
  if (built === null) {
    const s = screenServices();
    built = createPlaylistActions({
      gql: s.gql,
      prefs: createPlaylistPrefs(serverOrigin(s.platform.baseUrl)),
      lifecycle: s.platform.lifecycle,
    });
  }
  return built;
}

/** Tests only: forget the built service. */
export function resetPlaylistActionsForTests(): void {
  built?.dispose();
  built = null;
}
