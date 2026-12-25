// The section list of the settings screen (SETTINGS-SPEC 4.2, 4.4): id, icon and name (the app's words where the app's
// table has the same, else the settings table), and the lazy import of the section file, so the screen's own chunk stays small and a section's code
// loads only when it is shown.
import * as React from "react";
import { resolveText, text } from "../ui/text";
import type { IconName } from "../ui/props";
import { ts } from "../core/stringsSettings";
import type { SectionId, SectionProps } from "./types";
import { loadOrReload } from "../ui/staleChunk";

export interface SectionDef {
  readonly id: SectionId;
  readonly icon: IconName;
  readonly label: () => string;
  readonly View: React.LazyExoticComponent<React.ComponentType<SectionProps>>;
}

export const SECTIONS: ReadonlyArray<SectionDef> = [
  { id: "appearance", icon: "dark-mode", label: () => resolveText(text("setSectionAppearanceLabel")),
    View: React.lazy(() => loadOrReload(() => import("./sections/AppearanceSection"))) },
  { id: "home", icon: "nav-home-outline", label: () => ts("stSecHome"),
    View: React.lazy(() => loadOrReload(() => import("./sections/HomeSection"))) },
  { id: "feed-reels", icon: "view-agenda", label: () => ts("stSecFeedReels"),
    View: React.lazy(() => loadOrReload(() => import("./sections/FeedReelsSection"))) },
  { id: "playback", icon: "play", label: () => resolveText(text("setSectionPlaybackLabel")),
    View: React.lazy(() => loadOrReload(() => import("./sections/PlaybackSection"))) },
  { id: "for-you", icon: "sparkle", label: () => resolveText(text("setSectionForYouLabel")),
    View: React.lazy(() => loadOrReload(() => import("./sections/ForYouSection"))) },
  { id: "search", icon: "search", label: () => ts("stSecSearch"),
    View: React.lazy(() => loadOrReload(() => import("./sections/SearchSection"))) },
  { id: "library", icon: "refresh", label: () => ts("stSecLibrary"),
    View: React.lazy(() => loadOrReload(() => import("./sections/LibrarySection"))) },
  { id: "stash-pages", icon: "open-in-new", label: () => ts("stSecStashPages"),
    View: React.lazy(() => loadOrReload(() => import("./sections/StashPagesSection"))) },
  { id: "about", icon: "info", label: () => ts("stSecAbout"),
    View: React.lazy(() => loadOrReload(() => import("./sections/AboutSection"))) },
];

export function sectionIdOf(raw: string | null | undefined): SectionId | null {
  return SECTIONS.find((d) => d.id === raw)?.id ?? null;
}
