// FD-12: the Feed's state drawings. The first-load skeleton (C-F55), the error block (C-F57),
// the offline placeholder (C-F59) and the empty block (C-F60, also the everything-shown look). Each takes the values to show
// as props and starts no reads and no timers (the spinner's 0.3 s and 0.5 s rule is the kit's Spinner). Texts come from the
// strings tables through text() and resolveText() (src/ui/text.ts). Styles: src/ui/feed-sheets/fd-12.css; the state block, the
// skeleton boxes and the progress line are the kit's (UI-06, src/ui/states/ui-06.css).
import * as React from "react";
import type { StateBlockProps } from "../ui/props";
import { Button } from "../ui/Button";
import { Skeleton } from "../ui/Skeleton";
import { StateBlock } from "../ui/StateBlock";
import { resolveText, text, webText } from "../ui/text";

/** Cards per column in the first-load skeleton (C-F55: six per column). */
const SKELETON_CARDS_PER_COLUMN = 6;

export interface FeedFirstLoadSkeletonProps {
  /** Columns of the list at this window width (C-F10). Values below 1 draw one column. */
  readonly columns: number;
  /** The list has started to fade in over the skeleton (the skeleton thins out, at most 0.5 s). */
  readonly fading?: boolean;
}

/** C-F55: breathing placeholder cards in the card's layout, six per column, in the list's columns. Not scrollable. */
export function FeedFirstLoadSkeleton(props: FeedFirstLoadSkeletonProps): React.ReactElement {
  const label = resolveText(text("feedLoading"));
  const columnCount = Number.isFinite(props.columns) ? Math.max(1, Math.floor(props.columns)) : 1;
  const columns: React.ReactElement[] = [];
  for (let c = 0; c < columnCount; c++) {
    const cards: React.ReactElement[] = [];
    for (let i = 0; i < SKELETON_CARDS_PER_COLUMN; i++) {
      cards.push(
        <div key={i} className="ts-fs-skel__card" aria-hidden="true">
          <div className="ts-fs-skel__head">
            <Skeleton shape="circle" size="var(--ts-avatar-lg)" />
            <div className="ts-fs-skel__lines">
              <Skeleton shape="text" />
              <Skeleton shape="text" />
            </div>
          </div>
          <Skeleton shape="media" />
          <div className="ts-fs-skel__react">
            <Skeleton shape="circle" size="var(--ts-avatar-md)" />
            <Skeleton shape="circle" size="var(--ts-avatar-md)" />
          </div>
        </div>,
      );
    }
    columns.push(<div key={c} className="ts-fs-skel__col">{cards}</div>);
  }
  const classes = props.fading ? "ts-fs-skel is-fading" : "ts-fs-skel";
  return (
    <div className={classes} data-component="C-F55" data-columns={columnCount} role="status" aria-label={label} aria-busy="true">
      <div className="ts-fs-skel__cols">{columns}</div>
    </div>
  );
}

export interface FeedErrorBlockProps {
  /** The failure, passed to the block for logs (the block draws no error text). */
  readonly failure: StateBlockProps["error"];
  /** Reload: retries the first page, or the next page when only that failed. */
  readonly onReload: () => void;
}

/** C-F57: the error block with a Reload action. */
export function FeedErrorBlock(props: FeedErrorBlockProps): React.ReactElement {
  return (
    <StateBlock
      componentId="C-F57"
      kind="error"
      title={text("feedErrorTitle")}
      body={text("feedErrorBody")}
      action={{ text: text("feedReload"), onPress: props.onReload }}
      error={props.failure}
    />
  );
}

export interface FeedSlowBlockProps {
  /** Retry: the same as Refresh (a new try of the first start or the first page). */
  readonly onRetry: () => void;
}

/** The first load has shown only the skeleton for a while: words ("Loading the feed") and a Retry button instead of an endless placeholder.
 *  It is a loading look (the spinner ring with its words, no error mark: the server is slow, not failing; REFINE-D 8). The list replaces it as soon as the first cards arrive. */
export function FeedSlowBlock(props: FeedSlowBlockProps): React.ReactElement {
  return (
    <div className="ts-state" data-component="C-F57" role="status">
      <div className="ts-spinner">{resolveText(text("feedLoading"))}</div>
      <Button className="ts-state__action" variant="outline" text={text("browseRetry")} onPress={props.onRetry} />
    </div>
  );
}

/** C-F59: the offline placeholder. A quiet mark with no visible words; it is spoken as "Offline" (web text webFeedOfflineLabel,
 *  the block's `label`). Pull to refresh still works (the screen's job). */
export function FeedOfflineBlock(): React.ReactElement {
  return <StateBlock componentId="C-F59" kind="offline" look="quiet" label={webText("webFeedOfflineLabel")} />;
}

export interface FeedEmptyBlockProps {
  /** Search or filters are active (feedFiltersConstrained): "No matches" with Clear filters. Otherwise the plain empty
   *  block, which is also the everything-shown look (the library is shown or exhausted, with nothing to add). */
  readonly constrained: boolean;
  /** Clear filters: clears the saved picks and resets the filters to empty (the screen's handler). */
  readonly onClearFilters: () => void;
}

/** C-F60: the empty block. Constrained: the filter glyph, "No matches", and a Clear filters action. Plain: the dynamic-feed
 *  glyph and "Nothing to show yet", with no action. */
export function FeedEmptyBlock(props: FeedEmptyBlockProps): React.ReactElement {
  if (props.constrained) {
    return (
      <StateBlock
        componentId="C-F60"
        kind="empty"
        icon="filter-list"
        title={text("feedNoMatches")}
        body={text("feedNoMatchesBody")}
        action={{ text: text("feedClearFilters"), onPress: props.onClearFilters }}
      />
    );
  }
  return (
    <StateBlock
      componentId="C-F60"
      kind="empty"
      icon="view-agenda"
      title={text("feedEmptyTitle")}
      body={text("feedEmptyBody")}
    />
  );
}
