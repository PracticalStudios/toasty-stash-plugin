// P6 (WATCH-PLAYER-DESKTOP-DESIGN.md 5, "Full screen"; acceptance 45): the top bar the stage shows in full screen. App: player_stage_timeline.dart `_topBar`
// (`if (full)`): the title (titleMedium, weight 500, the media shadow) with "studio · performers" under it (bodySmall; player_screen_stage.dart
// `_studioAndPerformers`: the studio, then the first three performers). The desktop adds what the app's Like / O-count buttons need here: the page's own
// Like and O-count sit under the video, out of reach in full screen, so they are at the end of this bar (the on-video form of the Feed pager's actions:
// bare glyph and label, no fill, the media shadow). It has no shading behind it (owner 2026-12-08) and fades with the controls (watch-controls.css `.ts-wc__top`).
import * as React from "react";
import type { SceneDetailFields } from "../core/contract";
import { StudioSubLine } from "../home/StudioLink";

/** "Studio · Performer A, Performer B, Performer C" (the first three performers), the parts that exist; "" when none. */
export function watchTopSubtitleOf(d: Pick<SceneDetailFields, "studio" | "performers">): string {
  const parts: string[] = [];
  if (d.studio !== null && d.studio !== undefined && d.studio.name !== "") parts.push(d.studio.name);
  const names = (d.performers ?? []).map((p) => p.name).filter((n) => typeof n === "string" && n !== "").slice(0, 3);
  if (names.length > 0) parts.push(names.join(", "));
  return parts.join(" · ");
}

export interface WatchTopBarProps {
  readonly title: string;
  readonly subtitle: string;
  /** The studio (id and name): its name at the start of the subtitle is a link to Stash's studio page. */
  readonly studio?: { readonly id: string; readonly name: string } | null;
  /** Like and the O-count (the page's own controls, placed at the end of the bar). */
  readonly actions: React.ReactNode;
}

export function WatchTopBar(props: WatchTopBarProps): React.ReactElement {
  return (
    <div className="ts-wc__top" data-testid="watch-top-bar">
      <div className="ts-wc__top-titles">
        <div className="ts-wc__top-title" data-testid="watch-top-title">{props.title}</div>
        {props.subtitle !== "" ? <div className="ts-wc__top-sub" data-testid="watch-top-sub"><StudioSubLine sub={props.subtitle} studio={props.studio} /></div> : null}
      </div>
      <div className="ts-wc__top-acts" data-testid="watch-top-actions">{props.actions}</div>
    </div>
  );
}
