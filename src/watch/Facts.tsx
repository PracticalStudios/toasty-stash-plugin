// WATCH-03 (G-WATCH-005): the title block under the video: the title (the page's h1, three lines then an ellipsis, the full title
// reachable through the kit's cut-title helper) and the facts line "Studio · date · resolution · length" (the studio a real link to
// Stash's own studio page). App: lib/features/player/ui/player_panels.dart 46-190 (maxLines 3, ellipsis; facts in bodySmall muted),
// factsOf at 163-175. The skeleton while the detail loads is `WatchFactsSkeleton` (the same block sizes; player_panels.dart 178-250).
import * as React from "react";
import type { SceneDetailFields } from "../core/contract";
import { resolveText, text } from "../ui/text";
import { Pressable } from "../ui/Pressable";
import { Skeleton } from "../ui/Skeleton";
import { useCutTitle } from "../ui/cutTitle";
import { reelsPartialDateText } from "../reels/dateText";
import { formatClock } from "./format";

/** displayTitle: the title, else the first file's name (as Reels' titleOf). */
export function watchTitleOf(d: Pick<SceneDetailFields, "title" | "files">): string {
  if (d.title !== null && d.title.trim() !== "") return d.title;
  return d.files.length > 0 ? d.files[0].basename : "";
}

/** The facts after the studio, in the app's order: "date · 1080p · 24:18" (the parts that exist). */
export function watchFactTailOf(d: Pick<SceneDetailFields, "date" | "files">): string[] {
  const file = d.files.length > 0 ? d.files[0] : null;
  const parts: string[] = [];
  if (d.date !== null && d.date !== "") parts.push(reelsPartialDateText(d.date));
  if (file !== null && file.height > 0) parts.push(resolveText(text("reelsHeight", { height: file.height })));
  if (file !== null && Number.isFinite(file.duration) && file.duration > 0) parts.push(formatClock(file.duration));
  return parts;
}

/** "Studio · date · 1080p · 24:18": the parts that exist, in the app's order. */
export function watchFactsOf(d: Pick<SceneDetailFields, "studio" | "date" | "files">): string {
  const parts: string[] = [];
  if (d.studio !== null) parts.push(d.studio.name);
  return parts.concat(watchFactTailOf(d)).join(" · ");
}

export interface WatchFactsProps {
  readonly title: string;
  readonly studio: { readonly id: string; readonly name: string } | null;
  /** The facts after the studio (watchFactTailOf). */
  readonly tail: ReadonlyArray<string>;
  /** Stash's own page of the studio (a real link: middle and Ctrl-click work). */
  readonly studioHref: (id: string) => string;
  readonly onOpenStudio: (id: string) => void;
}

export function WatchFacts(props: WatchFactsProps): React.ReactElement {
  const { title, studio, tail, studioHref, onOpenStudio } = props;
  const titleRef = React.useRef<HTMLHeadingElement>(null);
  useCutTitle(titleRef, "y", "self");
  const hasFacts = studio !== null || tail.length > 0;
  return (
    <div className="ts-watch-facts" data-component="C-WATCH-FACTS">
      <h1 ref={titleRef} className="ts-watch-title" data-testid="watch-title">{title}</h1>
      {hasFacts ? (
        <p className="ts-watch-facts__line" data-testid="watch-facts">
          {studio !== null ? (
            <Pressable className="ts-watch-studio" href={studioHref(studio.id)} onPress={() => onOpenStudio(studio.id)} attrs={{ "data-testid": "watch-studio" }}>
              {studio.name}
            </Pressable>
          ) : null}
          {studio !== null && tail.length > 0 ? " · " : null}
          {tail.join(" · ")}
        </p>
      ) : null}
    </div>
  );
}

/** The loading look of the title block: one title line and the facts line at the real styles' line heights (the app's skeleton). */
export function WatchFactsSkeleton(): React.ReactElement {
  return (
    <div className="ts-watch-facts ts-watch__skeleton-text" data-testid="watch-facts-skeleton">
      <Skeleton shape="text" count={2} />
    </div>
  );
}
