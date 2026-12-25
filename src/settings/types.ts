// Shared types of the settings screen. A section file gets `SectionProps` and draws its groups; it reads and writes values only through `prefs`
// (src/settings/prefs.ts), never a store of its own.
import type { ScreenServices } from "../shell/screenServices";
import type { SettingsPrefs } from "./prefs";

export type SectionId = "appearance" | "home" | "feed-reels" | "playback" | "for-you" | "search" | "library" | "stash-pages" | "about";

export interface SectionProps {
  readonly s: ScreenServices;
  readonly prefs: SettingsPrefs;
  /** Open an address of the plugin (a router push), e.g. the For you page. */
  readonly go: (path: string) => void;
  /** The address of a page of the plugin a section links to: `path` for the router (go), `url` for the row's real link. Given by the screen, so a
   *  section file never imports shell/routes (a module shared with the start-up bundle would be split into extra start-up chunks). */
  readonly route: (name: "forYou" | "neverShow") => { readonly path: string; readonly url: string };
}
