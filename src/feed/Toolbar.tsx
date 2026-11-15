// FD-02: the Feed's header toolbar (C-F03) with its mode control (C-F04), sort control (C-F05), filter button with its
// count (C-F06), settings button (C-F07), and the For you paused line (C-F08). It draws and calls back only: every value
// arrives as a prop from the Feed logic (FeedToolbarProps), and nothing here reads, saves or starts anything. The sheets
// and windows that the buttons open are other pieces. Each control is also exported on its own (with an optional `pin`,
// the kit's forced hover or focus look) so the component gallery can draw every state; the toolbar uses the same parts.
import * as React from "react";
import type { FeedFilterMode } from "../engine/api";
import type { FeedSort } from "./api";
import type { FeedToolbarProps, PinnedState, Text } from "../ui/props";
import { Button } from "../ui/Button";
import { IconButton } from "../ui/IconButton";
import { QuietLine } from "../ui/QuietLine";
import { Segmented } from "../ui/Segmented";
import { resolveText, text, webText } from "../ui/text";

/** The mode control's segments (C-F04): All, Scenes, Galleries, in the app's order. */
const MODE_OPTIONS: ReadonlyArray<{ readonly value: FeedFilterMode; readonly text: Text }> = [
  { value: "all", text: text("feedModeAll") },
  { value: "scenes", text: text("feedModeScenes") },
  { value: "galleries", text: text("feedModeGalleries") },
];

/** The name of a sort order (the app's feedSortLabel): For you is the default ("smart"). */
export function sortName(sort: FeedSort): Text {
  switch (sort) {
    case "smart": return text("feedSortForYou");
    case "created_at": return text("feedSortRecentlyAdded");
    case "updated_at": return text("feedSortRecentlyUpdated");
    case "play_count": return text("feedSortMostViewed");
    case "title": return text("feedSortTitle");
    case "random": return text("feedSortRandom");
  }
}

/** C-F04: the mode control. The group is named "Show" (web text webFeedModeGroup; the app has no name for it). */
export function ModeControl(props: {
  readonly mode: FeedFilterMode;
  readonly disabled?: boolean;
  readonly pin?: PinnedState;
  readonly onMode: (mode: FeedFilterMode) => void;
}): React.ReactElement {
  return (
    <Segmented<FeedFilterMode> componentId="C-F04" label={webText("webFeedModeGroup")} options={MODE_OPTIONS} value={props.mode} hug disabled={props.disabled}
      pin={props.pin} onChange={props.onMode} />
  );
}

/** C-F05: the sort control. "labelled" is a button with the order's name (from the medium width, in the strip); "icon"
 *  is an icon with an accent dot when the order is not For you (below it, in the fixed group). Both speak "Sort: <order>". */
export function SortControl(props: {
  readonly sort: FeedSort;
  readonly form: "labelled" | "icon";
  readonly disabled?: boolean;
  readonly pin?: PinnedState;
  readonly onSort: () => void;
}): React.ReactElement {
  const name = sortName(props.sort);
  const spoken = text("feedSortSemantic", { sort: resolveText(name) });
  if (props.form === "labelled") {
    return (
      <Button componentId="C-F05" className="ts-feed-toolbar__sort--labelled" variant="tonal" size="sm" icon="sort"
        text={name} ariaLabel={spoken} disabled={props.disabled} pin={props.pin} onPress={() => props.onSort()} />
    );
  }
  return (
    <IconButton componentId="C-F05" className="ts-feed-toolbar__sort--icon" icon="sort" label={spoken}
      badge={props.sort === "smart" ? undefined : "dot"} disabled={props.disabled} pin={props.pin} onPress={() => props.onSort()} />
  );
}

/** C-F06: the filter button. The count (criteria plus typed search plus chips) is its badge; the spoken name and the tooltip carry
 *  the count too once it is above zero (web text webFeedFilterWithCount, "Filter feed, 3 filters applied"). */
export function FilterControl(props: {
  readonly badge: number;
  readonly disabled?: boolean;
  readonly pin?: PinnedState;
  readonly onFilter: () => void;
}): React.ReactElement {
  const label = props.badge > 0 ? webText("webFeedFilterWithCount", { filters: props.badge }) : text("feedFilter");
  return (
    <IconButton componentId="C-F06" icon="filter-list" label={label} badge={props.badge} disabled={props.disabled}
      pin={props.pin} onPress={() => props.onFilter()} />
  );
}

/** C-F07: the settings button. It opens the Feed settings sheet (another piece). */
export function SettingsControl(props: {
  readonly disabled?: boolean;
  readonly pin?: PinnedState;
  readonly onSettings: () => void;
}): React.ReactElement {
  return (
    <IconButton componentId="C-F07" icon="tune" label={text("feedSettingsTitle")} disabled={props.disabled}
      pin={props.pin} onPress={() => props.onSettings()} />
  );
}

/** C-F08: the quiet line above the list, shown only in the For you order while learning is paused. It is the shared quiet
 *  line (src/ui/QuietLine.tsx) with the pause icon and the Resume button. */
export function PausedLine(props: {
  readonly paused: boolean;
  readonly pin?: PinnedState;
  readonly onResume: () => void;
}): React.ReactElement {
  return (
    <QuietLine componentId="C-F08" hidden={!props.paused} icon="pause" text={text("forYouLearningPaused")}
      action={{ text: text("forYouResume"), onPress: props.onResume }} pin={props.pin} />
  );
}

/** The whole FD-02 piece: the toolbar row and the paused line below it. */
export function FeedToolbar(props: FeedToolbarProps): React.ReactElement {
  const toolbarClass = ["ts-feed-toolbar", props.sortForm === "labelled" ? "ts-feed-toolbar--sort-labelled" : "ts-feed-toolbar--sort-icon",
    props.disabled ? "is-idle" : ""].filter((c) => c.length > 0).join(" ");
  return (
    <>
      <header className={toolbarClass} data-component="C-F03">
        <div className="ts-feed-toolbar__inner">
        <div className="ts-feed-toolbar__strip">
          <ModeControl mode={props.mode} disabled={props.disabled} onMode={props.onMode} />
          {props.sortForm === "labelled" ? <SortControl sort={props.sort} form="labelled" disabled={props.disabled} onSort={props.onSort} /> : null}
        </div>
        <div className="ts-feed-toolbar__end">
          <IconButton componentId="C-W11" className="ts-feed-toolbar__refresh" icon="refresh" label={text("browseMenuRefresh")}
            refreshing={props.refreshing} disabled={props.disabled} onPress={() => { if (!props.refreshing) props.onRefresh(); }} />
          {props.sortForm === "icon" ? <SortControl sort={props.sort} form="icon" disabled={props.disabled} onSort={props.onSort} /> : null}
          <FilterControl badge={props.badge} disabled={props.disabled} onFilter={props.onFilter} />
          <SettingsControl disabled={props.disabled} onSettings={props.onSettings} />
        </div>
        </div>
      </header>
      <div className="ts-feed-toolbar__lane"><PausedLine paused={props.paused} onResume={props.onResume} /></div>
    </>
  );
}
