// HM-03: the grids of Home's row lists (C-H22 image-row grid, C-H23 media grid and gallery grid): the column rules per
// width, the slots (cards and dropped places), and the windowed grid that draws the row cards.
// Column rules (app: ui/media/media_grid.dart MediaGridLayout, home/ui/recent_row_card.dart, translated for a desktop
// window: the width of the grid alone decides, as HM-04A's gridColumnsFor does for the For you cards):
//   media grid    320 px minimum card (token --ts-grid-min-card), gap 12 px, 1 to 5 columns       (gridColumnsFor, shelfLayout.ts)
//   gallery grid  230 px minimum card (the app's galleryMinCardWidth), gap 12 px, 2 to 5 columns
//   image grid    200 px minimum tile (RecentRowCard.minWidth), gap 12 px (the app's tablet gap), 2 to 5 columns
// The cap of 5 is the card grid's (token --ts-grid-max-cols, the owner-approved round 4 ruling): a wide window gets bigger cards.
import * as React from "react";
import type { BrowseItem, BrowseKind } from "./api";
import type { PressInfo } from "../ui/props";
import type { FoldProps } from "../ui/props";
import { VirtualList } from "../ui/VirtualList";
import type { VirtualListExtras } from "../ui/VirtualList";
import { gridColumnsFor } from "./shelfLayout";
import { RowCard, DroppedRowCard } from "./RowCard";
import { cardPrefs } from "../core/cardPrefs";

export type RowGridKind = "media" | "gallery" | "image";

/** The card grid's gap on desktop (token --ts-card-gap) and its most columns (--ts-grid-max-cols). */
export const ROW_GRID_GAP_PX = 12;
export const ROW_GRID_MAX_COLUMNS = 5;
/** Narrowest gallery cover and image tile, in px (media_grid.dart galleryMinCardWidth; recent_row_card.dart minWidth). */
export const GALLERY_MIN_CARD_PX = 230;
export const IMAGE_MIN_TILE_PX = 200;

/** Which grid a row of this kind uses: galleries the 2:3 grid (D97.1), images the 1b grid (D51.3), the rest the media grid. */
export function rowGridOf(kind: BrowseKind): RowGridKind {
  if (kind === "gallery") return "gallery";
  if (kind === "image") return "image";
  return "media";
}

function fit(innerWidthPx: number, minCard: number, atLeast: number): number {
  if (!Number.isFinite(innerWidthPx) || innerWidthPx <= 0) return atLeast;
  const n = Math.floor((innerWidthPx + ROW_GRID_GAP_PX) / (minCard + ROW_GRID_GAP_PX));
  return Math.max(atLeast, Math.min(ROW_GRID_MAX_COLUMNS, n));
}

/** Columns of a grid `innerWidthPx` wide (the width between the gutters). */
export function rowGridColumns(grid: RowGridKind, innerWidthPx: number): number {
  if (grid === "gallery") return fit(innerWidthPx, GALLERY_MIN_CARD_PX, 2);
  if (grid === "image") return fit(innerWidthPx, IMAGE_MIN_TILE_PX, 2);
  return Number.isFinite(innerWidthPx) && innerWidthPx > 0 ? gridColumnsFor(innerWidthPx) : 1;
}

/** The height a card of `colWidth` px is expected to have before the list measures it (the list corrects it): the picture
 *  at its shape plus the title (two lines at most) and the line. */
export function rowCardEstimate(grid: RowGridKind, colWidth: number): number {
  const picture = grid === "gallery" ? colWidth * 1.5 : grid === "image" ? colWidth * 0.75 : colWidth * 0.5625;
  return Math.round(picture + 84);
}

/** One place of the list: a card, or a place whose card was dropped from memory (item null). */
export interface RowSlot {
  readonly pos: number;
  readonly item: BrowseItem | null;
}

/** The list's places: positions 0 .. head - 1 are dropped places, then the cards in memory. */
export function rowSlotsOf(head: number, items: ReadonlyArray<BrowseItem>): ReadonlyArray<RowSlot> {
  const slots: RowSlot[] = [];
  for (let p = 0; p < head; p++) slots.push({ pos: p, item: null });
  for (let i = 0; i < items.length; i++) slots.push({ pos: head + i, item: items[i] });
  return slots;
}

/** The key of a place: the card's own key (a column change moves a card, never remounts it), or "dropped-<position>". */
export function rowSlotKey(slot: RowSlot): string {
  return slot.item === null ? "dropped-" + slot.pos : slot.item.kind + "-" + slot.item.id;
}

export interface RowGridProps {
  readonly grid: RowGridKind;
  readonly slots: ReadonlyArray<RowSlot>;
  readonly columns: number;
  /** Width of one column in px, for the height estimate. */
  readonly columnWidth: number;
  readonly sortKey: string | null;
  readonly folds: (key: string) => FoldProps["fold"];
  readonly generation: number | undefined;
  readonly restoreIndex: number | null;
  readonly onRestored: (() => void) | undefined;
  readonly restore: VirtualListExtras["restore"];
  /** The custom property holding the height of the bar pinned under the strip (VirtualListExtras.pinVar). */
  readonly pinVar: string | null;
  readonly onEndReached: () => void;
  readonly onVisibleItems: ((indexes: ReadonlyArray<number>) => void) | undefined;
  readonly onVisibleRange: ((first: number, last: number) => void) | undefined;
  readonly hrefOf: ((item: BrowseItem) => string) | undefined;
  readonly onOpen: (item: BrowseItem, info: PressInfo) => void;
  readonly onMenu: (item: BrowseItem, info: PressInfo) => void;
  readonly onOpenPerformer: ((id: string) => void) | undefined;
  /** A dropped place came on screen: the page is read again. */
  readonly onNeedHead: (() => void) | undefined;
}

/** C-H22 / C-H23: the windowed grid. Only the rows near the view exist; a card is keyed by its item. */
function RowGridBase(props: RowGridProps): React.ReactElement {
  const { grid, slots, columns, columnWidth, sortKey, folds, hrefOf, onOpen, onMenu, onOpenPerformer, onNeedHead } = props;
  const shape = grid === "gallery" ? "portrait" : grid === "image" ? "image" : "wide";
  const estimate = rowCardEstimate(grid, columnWidth);
  return (
    <VirtualList<RowSlot>
      componentId={grid === "image" ? "C-H22" : "C-H23"}
      items={slots}
      keyOf={rowSlotKey}
      estimateHeight={() => estimate}
      columns={columns}
      generation={props.generation}
      restoreIndex={props.restoreIndex}
      onRestored={props.onRestored}
      restore={props.restore}
      pinVar={props.pinVar}
      onEndReached={props.onEndReached}
      onVisibleItems={props.onVisibleItems}
      onVisibleRange={props.onVisibleRange}
      renderItem={(slot) => {
        const item = slot.item;
        if (item === null) return <DroppedRowCard componentId="C-H21" shape={shape} onNeeded={onNeedHead} />;
        return (
          <RowCard componentId="C-H21" item={item} variant={item.kind === "gallery" ? "gallery" : item.kind === "image" ? "image" : item.kind === "scene" ? "scene" : "entity"}
            showPerformer={true} organizedBadge={cardPrefs().showOrganizedBadge} previewEnabled={cardPrefs().homePreviews} folded={folds(item.kind + "-" + item.id)}
            href={hrefOf ? hrefOf(item) : undefined} sortKey={sortKey} onOpenPerformer={onOpenPerformer}
            onPress={(info) => onOpen(item, info)} onMenu={(info) => onMenu(item, info)} />
        );
      }}
    />
  );
}

export const RowGrid = React.memo(RowGridBase);
