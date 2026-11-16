// IV-10 OverlayHead.tsx (C-IV07): title, the date line (only when there is one), the star rating and the O pill.
// Port of the app's image_overlay.dart:323-395 (title, quick info, the rating and O-count row). The rating is the kit's StarsInput
// (48 px targets, the glyphs drawn at 24 px by iv-10.css). The O pill is ONE split pill: the drop with the count as a plain number
// (a press adds one) and a small "more" part inside it that opens the O menu (the app's long press; here also right-click, the Menu
// key and Shift + F10 on the pill). Writes: none here. `onRate` and `onAddO` are called once per user action and nowhere else (not on
// open, paging or hover); the assembly passes the controller's setRating / changeO, which go through writes.ts.
import * as React from "react";
import { Icon } from "../ui/Icon";
import { Pressable } from "../ui/Pressable";
import { StarsInput } from "../ui/StarsInput";
import { resolveText, text } from "../ui/text";
import { stashHref } from "../home/itemOpen";
import { routerPathOf } from "../watch/address";

export interface OverlayHeadProps {
  readonly title: string;
  /** The date as Stash sent it ("2026-10-13"); drawn as the app writes a partial date; null: no line. */
  readonly dateText: string | null;
  readonly rating100: number | null;
  readonly oCount: number;
  /** False: the stars and the O pill are inert (the app's writesEnabled). */
  readonly writesEnabled: boolean;
  /** A line under the rating row (the app's writes-paused message). */
  readonly pausedMessage?: string | null;
  /** A star press: 20 to 100, or null for the clear (a press on the set star). */
  readonly onRate: (rating100: number | null) => void;
  /** A press on the drop and count: one more O. */
  readonly onAddO: () => void;
  /** The "more" part, right-click, Menu key, Shift + F10 on the pill: the O menu (IV-12); `anchor` is the pill. */
  readonly onOMenu: (anchor: HTMLElement | null) => void;
  /** GAP-A: the image's id and the link-out (Overlay's `go`: linkOut closes the viewer first, then pushes the router path). Both given: the title is a link to /images/<id>. */
  readonly imageId?: string;
  readonly onOpenTarget?: (routerPath: string) => void;
}

export function OverlayHead(props: OverlayHeadProps): React.ReactElement {
  const { title, dateText, rating100, oCount, writesEnabled, pausedMessage, onRate, onAddO, onOMenu, imageId, onOpenTarget } = props;
  const pill = React.useRef<HTMLSpanElement>(null);
  const count = React.useMemo(() => new Intl.NumberFormat().format(oCount), [oCount]);
  const openMenu = (): void => onOMenu(pill.current);
  return (
    <>
      {title.trim() !== "" ? (
        <h2 className="ts-ivo__title" data-ivo-title="">
          {imageId !== undefined && onOpenTarget !== undefined ? (
            // GAP-A: the title is a real link to Stash's own image page (editing, organized, file actions); it leaves through linkOut (the viewer closes first)
            <Pressable className="ts-ivo__title-link" href={stashHref("image", imageId)} onPress={() => onOpenTarget(routerPathOf(stashHref("image", imageId)))} attrs={{ "data-ivo-title-link": "" }}>{title}</Pressable>
          ) : title}
        </h2>
      ) : null}
      {dateText ? <p className="ts-ivo__date" data-ivo-date="">{dateText}</p> : null}
      <div className="ts-ivo__row" data-ivo-rating-row="" data-component="C-IV07">
        <StarsInput value100={rating100} onChange={onRate} label={text("sceneRating")} disabled={!writesEnabled} />
        <span ref={pill} className="ts-ivo__o" role="group" aria-label={resolveText(text("imageOMenuTitle"))} data-ivo-o="">
          <Pressable
            className="ts-ivo__o-add"
            labelText={resolveText(text("imageOAdd")) + ", " + resolveText(text("sceneOCount", { count: oCount }))}
            disabled={!writesEnabled}
            onPress={onAddO}
            onMenu={writesEnabled ? openMenu : undefined}
          >
            <span className="ts-icon ts-icon--iv-drop" aria-hidden="true" />
            <span data-ivo-o-count="">{count}</span>
          </Pressable>
          <Pressable className="ts-ivo__o-more" labelText={resolveText(text("imageMore"))} disabled={!writesEnabled} onPress={openMenu}>
            <Icon name="more-vert" size="xs" />
          </Pressable>
        </span>
      </div>
      {pausedMessage ? <p className="ts-ivo__paused" data-ivo-paused="">{pausedMessage}</p> : null}
    </>
  );
}
