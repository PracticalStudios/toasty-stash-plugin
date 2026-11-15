/**
 * RL-11 SortWindow.tsx: the Reels Sort window (C-R29, C-RF33) and the window switch row (C-R30).
 * App: lib/features/reels/ui/reels_windows.dart (reelsSortName :40, reelsOrderText :48, reelsDirectionText :68,
 * ReelsWindowSwitch :123, ReelsSortWindow :180); rows and rules lib/features/reels/domain/reels_sort.dart (overlayOptions :74,
 * directionLabel, onTap); the switch use lib/features/reels/ui/reels_filter_window.dart :600-617.
 *
 * What the window is: an anchored window under the Sort pill (the same AnchoredWindow, history entry, Escape and focus
 * return as the Filter window RL-12). Top: ONE order row (swap icon + the plain-language order of the chosen sort:
 * "A-Z", "Newest first" ...; it flips the direction) shown only when the chosen sort has a direction (not For you, not
 * Random). Under a divider: one row per sort in the app's order (For you, Random, Created, Updated, Title, Rating, Duration,
 * File size, Bitrate, Path, Play count, Date, Last played), a tick and bold label on the chosen one. A tap sends the
 * option to onSelect and the window STAYS OPEN (D57.14): this file never calls onDismiss for a pick. The chosen sort is a
 * radio group (rows role="radio" with aria-checked; the chosen row is the one tab stop; arrows move between rows).
 *
 * The window draws and calls back only: it reads and saves nothing. The rules (which row is chosen, the direction label,
 * what a tap does) are the Reels machine's (src/reels/sort.ts) and arrive through ReelsSortWindowProps.
 */
import * as React from "react";
import type { OverlayHistory } from "../shell/api";
import type { PinnedState, ReelsSortWindowProps, Text } from "../ui/props";
import type { ReelsSortOption } from "./types";
import type { StringKey } from "../core/strings";
import { AnchoredWindow, WindowFrame } from "../ui/AnchoredWindow";
import { Pressable, classes } from "../ui/Pressable";
import { Icon } from "../ui/Icon";
import { OptionGroup } from "../ui/OptionRow";
import { WindowDivider } from "../ui/WindowRow";
import { SwitchRow } from "../ui/SwitchRow";
import { resolveText, text, webText } from "../ui/text";

// ---------------------------------------------------------------------------------------------------------------------
// Pure logic (no browser)
// ---------------------------------------------------------------------------------------------------------------------

/** reelsSortName: the name of a sort row. For you is the For you label; a random key (with a seed) is Random; the other
 *  keys are the scene sort labels of the browse strings; an unknown key shows as itself (SortOption.kt:41,203). */
export function reelsSortLabelOf(option: ReelsSortOption): Text | string {
  const key = option.key.startsWith("random") ? "random" : option.key;
  switch (key) {
    case "for_you": return text("forYouLabel");
    case "random": return text("browseSortRandom");
    case "created_at": return text("browseSortCreatedAt");
    case "updated_at": return text("browseSortUpdatedAt");
    case "title": return text("browseSortTitle");
    case "rating": return text("browseSortRating");
    case "duration": return text("browseSortDuration");
    case "filesize": return text("browseSortFileSize");
    case "bitrate": return text("browseSortBitRate");
    case "path": return text("browseSortPath");
    case "play_count": return text("browseSortPlayCount");
    case "date": return text("browseSortDate");
    case "last_played_at": return text("browseSortLastPlayedAt");
    default: return option.key;
  }
}

/** reelsDirectionText: what ascending or descending means for a sort key (dates Oldest/Newest first, lengths
 *  Shortest/Longest, sizes Smallest/Largest, counts Least/Most played, everything else Lowest/Highest first). The result is
 *  the strings-table key. */
export function reelsDirectionTextKey(key: string, ascending: boolean): StringKey {
  switch (key) {
    case "created_at": case "updated_at": case "date": case "last_played_at":
      return ascending ? "reelsSortOldestFirst" : "reelsSortNewestFirst";
    case "duration": return ascending ? "reelsSortShortestFirst" : "reelsSortLongestFirst";
    case "filesize": return ascending ? "reelsSortSmallestFirst" : "reelsSortLargestFirst";
    case "play_count": return ascending ? "reelsSortLeastPlayedFirst" : "reelsSortMostPlayedFirst";
    default: return ascending ? "reelsSortLowestFirst" : "reelsSortHighestFirst";
  }
}

/** reelsOrderText: the order row's text for the chosen option and its direction label ("A-Z", "Z-A", "ASC", "DESC", "--"),
 *  or null when the sort has no order (For you, Random: the label is "--"). Anything else than the four labels is null. */
export function reelsSortOrderText(option: ReelsSortOption | null, directionLabel: string): Text | null {
  if (option === null) return null;
  switch (directionLabel) {
    case "A-Z": return text("reelsSortAz");
    case "Z-A": return text("reelsSortZa");
    case "ASC": return text(reelsDirectionTextKey(option.key, true) as "reelsSortOldestFirst");
    case "DESC": return text(reelsDirectionTextKey(option.key, false) as "reelsSortOldestFirst");
    default: return null;
  }
}

/** THE one rule for "this sort has no direction" (Z12), used by the column's Sort by disc and the phone form's pill: `sortDirection` is the order text
 *  when the sort has one and the sort's own name when it has none (Random, For you), so equal means "no direction". The accessible name and the
 *  tooltip are then the single word "Sort by: Random", never "Sort by: Random, Random". */
export function reelsSortA11yText(sortShown: string, sortDirection: string): Text {
  return sortDirection === sortShown
    ? webText("webSortA11yNoOrder", { sort: sortShown })
    : text("reelsSortA11y", { sort: sortShown, order: sortDirection });
}

/** One row of the window. */
export interface ReelsSortRow {
  readonly option: ReelsSortOption;
  readonly label: Text | string;
  readonly selected: boolean;
  /** The group's one tab stop: the chosen row; the first row when none is chosen (an unknown saved key). */
  readonly tabStop: boolean;
}

/** The view the window draws from its props: the rows in the given order and the header's order text (null: no header). */
export interface ReelsSortView {
  readonly rows: ReadonlyArray<ReelsSortRow>;
  readonly selected: ReelsSortOption | null;
  readonly order: Text | null;
}

/** reelsSortWindowView: the list of rows for a view, no browser needed. Order = the given options (the machine's
 *  REELS_OVERLAY_SORT_OPTIONS: For you first, then Random and the 11 others). */
export function reelsSortWindowView(
  props: Pick<ReelsSortWindowProps, "options" | "isSelected" | "directionLabel" | "labelOf">,
): ReelsSortView {
  const chosen = props.options.filter((o) => props.isSelected(o));
  // reels_windows.dart: the last matching row is the selected one
  const selected = chosen.length > 0 ? chosen[chosen.length - 1] : null;
  const rows = props.options.map((option, i): ReelsSortRow => {
    const isSel = props.isSelected(option);
    return { option, label: props.labelOf(option), selected: isSel, tabStop: selected === null ? i === 0 : isSel };
  });
  return { rows, selected, order: selected === null ? null : reelsSortOrderText(selected, props.directionLabel(selected)) };
}

// ---------------------------------------------------------------------------------------------------------------------
// The panel (the drawn content) and the window
// ---------------------------------------------------------------------------------------------------------------------

/** Gallery-only forced looks: `order` pins the order row, `rows` pins rows by sort key. */
export interface ReelsSortPins {
  readonly order?: PinnedState;
  readonly rows?: Readonly<Record<string, PinnedState>>;
}

/** What the window adds to ReelsSortWindowProps (local extras; the interface file is not edited). */
export interface ReelsSortWindowExtras {
  /** C-R29 (default) or C-RF33: the same window; the data-component id only. */
  readonly componentId?: "C-R29" | "C-RF33";
  /** The screen's one OverlayHistory (as AnchoredWindowProps.overlays). */
  readonly overlays?: OverlayHistory;
  /** Where focus goes when the window closes (RL-fix2: the pill's own control; the anchor is the box around it, which cannot hold focus). */
  readonly focusReturn?: HTMLElement | null;
  /** Gallery only. */
  readonly pins?: ReelsSortPins;
}
export type ReelsSortWindowOwnProps = ReelsSortWindowProps & ReelsSortWindowExtras;

export function ReelsSortPanel(props: ReelsSortWindowOwnProps): React.ReactElement {
  const { onSelect, pins } = props;
  const view = reelsSortWindowView(props);
  const flip = view.order !== null && view.selected !== null ? view : null;
  const orderLabel = view.order !== null ? resolveText(view.order) : "";
  return (
    <>
      {flip !== null && flip.selected !== null && flip.order !== null ? (
        <>
          <Pressable
            className="ts-window-row ts-reels-sort__order"
            pin={pins ? pins.order : undefined}
            labelText={resolveText(text("reelsSortOrderFlip", { order: orderLabel }))}
            onPress={() => onSelect(flip.selected as ReelsSortOption)}
          >
            <span className="ts-window-row__lead"><Icon name="swap-vert" /></span>
            <span className="ts-window-row__text"><span className="ts-window-row__label">{orderLabel}</span></span>
          </Pressable>
          <WindowDivider />
        </>
      ) : null}
      <OptionGroup label={text("reelsSortBy")}>
        {view.rows.map((row) => {
          const label = typeof row.label === "string" ? row.label : resolveText(row.label);
          return (
            <Pressable
              key={row.option.key}
              className={classes("ts-window-row", row.selected && "is-selected")}
              pin={pins && pins.rows ? pins.rows[row.option.key] : undefined}
              attrs={{ role: "radio", "aria-checked": row.selected ? "true" : "false", tabIndex: row.tabStop ? undefined : "-1", "data-sort": row.option.key }}
              onPress={() => onSelect(row.option)}
            >
              <span className="ts-window-row__text"><span className="ts-window-row__label">{label}</span></span>
              <span className="ts-icon ts-icon--check ts-window-row__tick" aria-hidden="true" />
            </Pressable>
          );
        })}
      </OptionGroup>
    </>
  );
}

/** C-R29 / C-RF33: the Sort window from the Sort button. A pick calls onSelect and leaves the window open; Escape, a click
 *  outside and the browser's Back call onDismiss (focus returns to the button). Design 3 decision 3b: in the desktop form the anchor is the
 *  1 px box glued to the column's disc (rl-04b.css), so the window opens toward the start, level with the disc, 8 px from it, and follows
 *  the disc on every resize through the kit's own placement; the old box-bounds stand-in (review 5 W1, W2) is gone with the box. */
export function ReelsSortWindow(props: ReelsSortWindowOwnProps): React.ReactElement | null {
  const { open, anchor, onDismiss, overlays, componentId, focusReturn } = props;
  const id = componentId ?? "C-R29";
  return (
    <AnchoredWindow componentId={id} open={open} anchor={anchor} align="end" overlays={overlays} focusReturn={focusReturn}
      ariaLabel={text("reelsSortBy")} onDismiss={onDismiss}>
      <ReelsSortPanel {...props} />
    </AnchoredWindow>
  );
}

/** The drawn box only, for the gallery (WindowFrame beside a stand-in pill, as the other windows are drawn there). */
export function ReelsSortFrame(props: ReelsSortWindowOwnProps & { readonly style?: React.CSSProperties }): React.ReactElement {
  return (
    <WindowFrame componentId={props.componentId ?? "C-R29"} open ariaLabel={text("reelsSortBy")} style={props.style}>
      <ReelsSortPanel {...props} />
    </WindowFrame>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// C-R30: the window switch row (Loop, Auto-advance)
// ---------------------------------------------------------------------------------------------------------------------

export interface ReelsWindowSwitchProps {
  readonly label: Text;
  readonly sub: Text;
  readonly value: boolean;
  /** false: greyed, a tap does nothing (Auto-advance while Loop is on). */
  readonly enabled?: boolean;
  readonly onToggle: () => void;
  readonly pin?: PinnedState;
}

/** ReelsWindowSwitch: one control (label, sub-text, switch); the whole row is the tap target. */
export function ReelsWindowSwitch(props: ReelsWindowSwitchProps): React.ReactElement {
  return (
    <SwitchRow componentId="C-R30" text={props.label} sub={props.sub} on={props.value} disabled={props.enabled === false}
      pin={props.pin} onChange={() => props.onToggle()} />
  );
}

/** What the two playback rows show for the saved Loop and Auto-advance values (reels_filter_window.dart :600-617): Loop as
 *  saved; Auto-advance acts only while Loop is off (ReelsPage.kt:364-372), so with Loop on it reads off, is disabled and its
 *  sub-text says "Only while Loop is off". */
export function reelsPlaybackSwitches(loop: boolean, autoAdvance: boolean): {
  readonly loop: { readonly label: Text; readonly sub: Text; readonly value: boolean; readonly enabled: boolean };
  readonly autoAdvance: { readonly label: Text; readonly sub: Text; readonly value: boolean; readonly enabled: boolean };
} {
  return {
    loop: { label: text("reelsLoop"), sub: text("reelsLoopSub"), value: loop, enabled: true },
    autoAdvance: {
      label: text("reelsAutoAdvance"),
      sub: loop ? text("reelsAutoAdvanceLoopOn") : text("reelsAutoAdvanceSub"),
      value: autoAdvance && !loop,
      enabled: !loop,
    },
  };
}
