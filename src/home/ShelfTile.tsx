// HM-04: the shelf tile (C-H19). Drawing only: the data comes in as props. The performer line under its title (C-H20) is
// UI-07's PerformerLine (src/ui/Performer.tsx); its styles (ts-person-line, ts-avatar) are UI-07's, copied nowhere here.
// Styles of the tile: src/ui/card/hm-04.css.
import * as React from "react";
import type { ShelfTileProps } from "../ui/props";
import { Pressable, classes } from "../ui/Pressable";
import { Picture } from "../ui/Picture";
import { IconButton } from "../ui/IconButton";
import { Icon } from "../ui/Icon";
import { PerformerLine } from "../ui/Performer";
import { text } from "../ui/text";

/** C-H19: one tile of the Photo sets shelf or an image row. The picture (2:3 cover filled, or 4:3 whole cover fitted),
 *  the image-count badge at the top left, the title in up to 2 lines, the "more" button, then the performer line.
 *  Whole tile pressable: the thumbnail and the title are the link; the "more" button calls onMenu. */
export function ShelfTile(props: ShelfTileProps): React.ReactElement {
  const { title, imageUrl, shape, count, performer, dropped, href, onPress, onMenu, pin, ariaLabel } = props;
  const cls = classes("ts-tile", pin === "hover" && "is-hover", pin === "pressed" && "is-pressed", dropped && "is-dropped");
  const picture = (
    <Picture src={dropped ? null : imageUrl} alt="" shape={shape === "cover" ? "portrait" : "image"}
      fit={shape === "cover" ? "cover" : "contain"} placeholder={dropped ? "still" : "breathing"} />
  );
  // The app draws the count only when it is above 0 (shelf_tile.dart:195), grouped by the locale's number format.
  const badge = count !== null && count > 0 && !dropped
    ? <span className="ts-thumb__badge"><Icon name="photo-library" />{count.toLocaleString()}</span>
    : null;
  const media = dropped
    ? <span className="ts-tile__media">{picture}{badge}</span>
    : (
      <Pressable className="ts-tile__media" href={href} onPress={onPress} onMenu={onMenu}
        pin={pin === "focus" ? "focus" : undefined} ariaLabel={ariaLabel}>
        {picture}{badge}
      </Pressable>
    );
  return (
    <article className={cls} data-component="C-H19" aria-hidden={dropped ? true : undefined}>
      {media}
      <div className="ts-tile__meta">
        {dropped
          ? <span className="ts-tile__title">&nbsp;</span>
          : (
            <Pressable className="ts-tile__title" href={href} onPress={onPress}>{title}</Pressable>
          )}
        {dropped ? null : (
          <span className="ts-tile__more">
            <IconButton icon="more-vert" label={text("sceneCardMenu", { title })} variant="muted" size="sm"
              onPress={(info) => { if (onMenu) onMenu(info); }} />
          </span>
        )}
      </div>
      {dropped ? null : (
        performer !== null ? (
          <div className="ts-tile__line">
            <PerformerLine performer={performer.performer} date={performer.date} onOpenPerformer={performer.onOpenPerformer} />
          </div>
        ) : null
      )}
    </article>
  );
}
