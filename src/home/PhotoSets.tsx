// HM-04: the Photo sets shelf (C-H18): an untitled horizontal row of tall 2:3 gallery covers, each a shelf tile (C-H19).
// Drawing only. The row has no visible heading (ruling 2026-11-13: as the app); it is a list whose spoken name is the
// text of key homePhotoSetsTitle. The tiles are real links when the caller gives `hrefOf` (rule H6).
// The row scrolls inside UI's EdgeScroller (C-W15, HM-02), which draws the edge buttons for a mouse where more is hidden.
// Styles: src/ui/card/hm-04.css (the .ts-shelf rules). Performer line: UI-07's PerformerLine, through ShelfTile.
import * as React from "react";
import type { BrowseItem } from "./api";
import type { PerformerLineProps, ShelfProps } from "../ui/props";
import { ShelfTile } from "./ShelfTile";
import { EdgeScroller } from "../ui/EdgeScroller";
import type { EdgeScrollerPin } from "../ui/EdgeScroller";
import { resolveText, text } from "../ui/text";

type GalleryItem = BrowseItem & { readonly kind: "gallery" };

/** Gallery only: draws the edge buttons in a state whatever the pointer (EdgeScroller's pin). Not part of ShelfProps. */
export interface PhotoSetsExtras {
  readonly pin?: EdgeScrollerPin;
}

/** The tile's content for one gallery: title, cover, image count, and the performer line (first performer and date). */
function tileOf(item: GalleryItem, onOpenPerformer: ((id: string) => void) | undefined): {
  title: string; cover: string | null; count: number; line: PerformerLineProps | null;
} {
  const card = item.card;
  const first = card.performers.length > 0 ? card.performers[0] : null;
  const date = card.date ?? null;
  const performer = first === null ? null : { id: first.id, name: first.name, imageUrl: first.image_path ?? null };
  const title = card.title !== null && card.title !== "" ? card.title : (card.files.length > 0 ? card.files[0].basename : "");
  const cover = card.paths.cover !== undefined && card.paths.cover !== "" ? card.paths.cover : null;
  return {
    title,
    cover,
    count: card.image_count,
    line: performer === null && date === null ? null : { performer, date, onOpenPerformer },
  };
}

/** C-H18: the Photo sets shelf. Items are gallery items only (the placement puts galleries on shelves). The first
 *  `droppedBefore` covers are still placeholders (their cards left memory from the head). */
export function PhotoSets(props: ShelfProps & PhotoSetsExtras): React.ReactElement {
  const { items, droppedBefore, hrefOf, onOpenPerformer, first, onOpen, onMenu, pin } = props;
  const dropped: number[] = [];
  for (let i = 0; i < (droppedBefore ?? 0); i++) dropped.push(i);
  return (
    <div className="ts-shelf-frame" data-component="C-H18" data-first={first ? "true" : "false"}>
      <EdgeScroller rowClassName="ts-shelf" rowRole="list" rowLabel={resolveText(text("homePhotoSetsTitle"))} pin={pin}>
        {dropped.map((i) => (
          <div key={"dropped-" + i} role="listitem" aria-hidden="true">
            <ShelfTile title="" imageUrl={null} shape="cover" count={null} performer={null} dropped={true} />
          </div>
        ))}
        {items.map((item) => {
          const t = tileOf(item, onOpenPerformer);
          return (
            <div key={item.kind + "-" + item.id} role="listitem">
              <ShelfTile title={t.title} imageUrl={t.cover} shape="cover" count={t.count} performer={t.line}
                href={hrefOf ? hrefOf(item) : undefined}
                onPress={(info) => onOpen(item, info)} onMenu={(info) => onMenu(item, info)} />
            </div>
          );
        })}
      </EdgeScroller>
    </div>
  );
}
