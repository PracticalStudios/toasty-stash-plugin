// HM-04: the For you list (C-H16), its scene and gallery card (C-H17), and the card's folded and dropped forms.
// Drawing only: the rows come in as `layout` (the screen calls layoutForYou from ./shelfLayout, which decides where
// each shelf goes); this file draws the rows and the cards and starts no reads.
// Styles: the card and grid rules are in src/ui/card/hm-04.css. The card's performer circle (ts-avatar) is UI-07's Avatar;
// the folded card is UI-12's Fold.
import * as React from "react";
import type { BrowseItem, ForYouRow } from "./api";
import type { ChipListProps, ComponentId, HomeCardProps } from "../ui/props";
import { Pressable, classes } from "../ui/Pressable";
import { Picture } from "../ui/Picture";
import { PreviewHover } from "../ui/PreviewHover";
import { IconButton } from "../ui/IconButton";
import { Fold } from "../ui/Fold";
import { Avatar } from "../ui/Performer";
import { StateBlock } from "../ui/StateBlock";
import { VirtualList } from "../ui/VirtualList";
import { resolveText, text } from "../ui/text";
import { Spinner } from "../ui/Spinner";
import { formatTime } from "../engine/math";
import { feedNeverFoldKey } from "../feed/actions";
import { PhotoSets } from "./PhotoSets";
import { galleryDisplayTitle } from "./galleryTitle";
import { StudioLink } from "./StudioLink";
import { ListEnd } from "./ChipList";
import { cardPrefs } from "../core/cardPrefs";
import { useGuardedPlace } from "./placeGuard";
import type { VirtualListExtras } from "../ui/VirtualList";

/** Row heights before the list measures them (the list measures the real ones): a card row, a shelf. */
const CARD_ROW_ESTIMATE = 300;
const SHELF_ESTIMATE = 330;

/** The fields a card shows, read from a For you item (scene or gallery). */
interface CardView {
  readonly title: string;
  readonly cover: string | null;
  readonly preview: string | null;
  readonly studio: string | null;
  /** The studio's id (the same card read), or null: the name is then plain text. */
  readonly studioId: string | null;
  /** Resolution label ("720p") and duration ("0:09") of the first file; null when the item has no file. */
  readonly specs: { readonly res: string | null; readonly dur: string } | null;
  /** Share of the scene watched (0 to 1), or null for none. */
  readonly progress: number | null;
  /** Image count of a gallery (its badge), or null. */
  readonly count: number | null;
  readonly performers: ReadonlyArray<{ readonly id: string; readonly name: string; readonly image_path: string | null }>;
  readonly date: string | null;
}

function titleOf(title: string | null, files: ReadonlyArray<{ readonly basename: string }>): string {
  if (title !== null && title !== "") return title;
  return files.length > 0 ? files[0].basename : "";
}

function viewOf(item: BrowseItem): CardView {
  if (item.kind === "gallery") {
    const c = item.card;
    return {
      title: galleryDisplayTitle(c),
      cover: c.paths.cover ? c.paths.cover : null,
      preview: null,
      studio: c.studio ? c.studio.name : null,
      studioId: c.studio ? c.studio.id : null,
      specs: null,
      progress: null,
      count: c.image_count,
      // The app's portrait gallery card has no performer names or circle; its line is "N images" (browse_card.dart:224-278)
      performers: [],
      date: c.date,
    };
  }
  if (item.kind === "scene") {
    const c = item.card;
    const file = c.files.length > 0 ? c.files[0] : null;
    const dur = file !== null ? file.duration : 0;
    const progress = c.resume_time !== null && c.resume_time > 0 && dur > 0 ? Math.min(1, c.resume_time / dur) : null;
    return {
      title: titleOf(c.title, c.files),
      cover: c.paths.screenshot ? c.paths.screenshot : null,
      preview: c.paths.preview ? c.paths.preview : null,
      studio: c.studio ? c.studio.name : null,
      studioId: c.studio ? c.studio.id : null,
      specs: file === null ? null : { res: file.height > 0 ? file.height + "p" : null, dur: formatTime(file.duration) },
      progress,
      count: null,
      performers: c.performers,
      date: c.date,
    };
  }
  return { title: "", cover: null, preview: null, studio: null, studioId: null, specs: null, progress: null, count: null, performers: [], date: null };
}

/** Shape of the card's picture: 16:9 for a scene, 2:3 for a gallery (C-H17), 4:3 for an image. */
function shapeOf(variant: HomeCardProps["variant"]): "wide" | "portrait" | "image" {
  if (variant === "gallery") return "portrait";
  if (variant === "image") return "image";
  return "wide";
}

/** A card slot whose content was dropped from memory: still placeholder, nothing spoken (is-dropped). */
function DroppedCard(props: { readonly componentId: ComponentId; readonly shape: "wide" | "portrait" | "image" }): React.ReactElement {
  return (
    <article className="ts-card is-dropped" data-component={props.componentId} aria-hidden="true">
      <span className="ts-card__media">
        <Picture src={null} alt="" shape={props.shape} placeholder="still" />
      </span>
      <div className="ts-card__meta">
        <span className="ts-avatar ts-card__avatar" />
        <span className="ts-card__text">
          <h3 className="ts-card__title">&nbsp;</h3>
          <p className="ts-card__line"><span>&nbsp;</span></p>
        </span>
      </div>
    </article>
  );
}

/** C-H17: one For you card. A scene (16:9) or a gallery (2:3). The thumbnail and the title are the link (`href`;
 *  a click calls onPress, a right-click or the Menu key calls onMenu); the "more" button calls onMenu; the performer
 *  circle calls onOpenPerformer. Hover (pin "hover") and press (pin "pressed") sit on the card; focus on the thumbnail. */
export function HomeCard(props: HomeCardProps & HomeCardExtras): React.ReactElement {
  const { componentId, item, variant, showPerformer, dropped, folded, previewEnabled, onOpenPerformer, onPress, onMenu,
    href, pin, disabled, ariaLabel, foldLook, collapsing, touchKey } = props;
  const shape = shapeOf(variant);
  if (dropped) return <DroppedCard componentId={componentId} shape={shape} />;

  const v = viewOf(item);
  const performer = showPerformer && v.performers.length > 0 ? v.performers[0] : null;
  const names = v.performers.slice(0, 2).map((p) => p.name).join(", ");
  const extra = v.performers.length > 2 ? v.performers.length - 2 : 0;
  const cls = classes("ts-card", pin === "hover" && "is-hover", pin === "pressed" && "is-pressed");

  // The Organized mark sits beside the specs at the bottom end of the picture (the app's mediaBadge in the bottom-end group).
  const organized = props.organizedBadge && (item.card as { readonly organized?: boolean | null }).organized === true;
  const overlays = (
    <React.Fragment>
      {v.specs !== null || organized ? (
        <span className="ts-thumb__specs">
          {v.specs !== null ? <React.Fragment>{v.specs.res !== null ? <b>{v.specs.res}</b> : null}{" " + v.specs.dur}</React.Fragment> : null}
          {organized ? <span className="ts-thumb__organized" role="img" aria-label={resolveText(text("browseOrganized"))}><span className="ts-icon ts-icon--check" aria-hidden="true" /></span> : null}
        </span>
      ) : null}
      {v.progress !== null ? (
        <span className="ts-thumb__progress" aria-hidden="true" style={{ ["--ts-progress" as string]: String(v.progress) } as React.CSSProperties} />
      ) : null}
    </React.Fragment>
  );

  // The app fits the whole picture inside the frame, whatever its ratio (MediaImage bestFit, D28.5); only a portrait gallery
  // cover fills its frame. A card with no picture draws its name on the grey placeholder (D102.3).
  const picture = (
    <React.Fragment>
      <Picture src={v.cover} alt="" shape={shape} fit={shape === "portrait" ? "cover" : "contain"} placeholder={v.cover === null ? "still" : "breathing"} />
      {v.cover === null && v.title !== "" ? <span className="ts-thumb__name" aria-hidden="true">{v.title}</span> : null}
    </React.Fragment>
  );
  // The scope holds the picture's link and, beside it (never inside it), the studio's link (StudioLink): a click on the name opens
  // the studio page only, and the hover preview goes on while the pointer is on it.
  const media = (
    <PreviewHover previewUrl={v.preview} fallbackUrl={null} enabled={previewEnabled}>
      <Pressable className="ts-card__media" href={href} onPress={onPress} onMenu={onMenu} disabled={disabled}
        pin={pin === "focus" ? "focus" : undefined} ariaLabel={ariaLabel}>
        {picture}
        {overlays}
      </Pressable>
      {v.studio !== null ? <StudioLink id={v.studioId} name={v.studio} className="ts-thumb__studio" /> : null}
    </PreviewHover>
  );

  // The performer circle: UI-07's Avatar (C-H32, "performer tap on a card"); a press target only with a callback.
  const avatar = performer === null ? null : (
    <span className="ts-card__avatar">
      <Avatar componentId="C-H32" name={performer.name} imageUrl={performer.image_path}
        onPress={onOpenPerformer ? () => onOpenPerformer(performer.id) : undefined} />
    </span>
  );

  const card = (
    <article className={cls} data-component={componentId} data-vl-touch={touchKey}>
      {media}
      <div className="ts-card__meta">
        {avatar}
        <Pressable className="ts-card__text" href={href} onPress={onPress} disabled={disabled}>
          <h3 className="ts-card__title">{v.title}</h3>
          {showPerformer && names !== "" ? (
            <p className="ts-card__line">
              <span>{names}</span>
              {extra > 0 ? <span className="ts-card__extra">{"+" + extra}</span> : null}
            </p>
          ) : v.count !== null && item.kind === "gallery" ? (
            <p className="ts-card__line"><span>{resolveText(text("browseImagesCount", { count: v.count }))}</span></p>
          ) : null}
        </Pressable>
        <span className="ts-card__more">
          <IconButton icon="more-vert" label={text("sceneCardMenu", { title: v.title })} variant="muted" size="sm"
            onPress={(info) => { if (onMenu) onMenu(info); }} />
        </span>
      </div>
    </article>
  );
  // The fold (UI-12; C-H43) replaces the card in its slot after "never show" / "less like this"; the slot keeps its size, or,
  // where the card's row is all folds or the list has one column, the fold is one compact row (foryou_card_feedback.dart:340-344,
  // foryou_list.dart:197-227). A card of a name just put on Never show (not the acted card) collapses to nothing (:328-330).
  const inner = <Fold componentId="C-H43" look={foldLook ?? "slot"} fold={folded ?? null}>{card}</Fold>;
  return collapsing === true && (folded ?? null) === null ? <CollapseOut>{inner}</CollapseOut> : inner;
}

/** Local extras of HomeCard (not in HomeCardProps; no interface file is edited). */
export interface HomeCardExtras {
  /** The fold's look: "compact" in a row of folds or a one-column list; default "slot". */
  readonly foldLook?: "slot" | "compact";
  /** A card of an entity just put on Never show (not the acted card): collapses to nothing, 180 ms (UI-12 collapse form). */
  readonly collapsing?: boolean;
  /** X2: the card's own key for the list (data-vl-touch): the list remembers the card the reader opened through a column-count change. */
  readonly touchKey?: string;
}

/** foryou_card_feedback.dart:354-431 _CollapsingCard: the card is shown first, then collapses (size and fade, 180 ms; at once under
 *  reduced motion, which the style handles). */
function CollapseOut(props: { readonly children: React.ReactNode }): React.ReactElement {
  const [on, setOn] = React.useState(false);
  React.useEffect(() => {
    const id = window.requestAnimationFrame(() => setOn(true));
    return () => window.cancelAnimationFrame(id);
  }, []);
  return <Fold componentId="C-H43" fold={null} collapsing={on}>{props.children}</Fold>;
}

/** forYouNeverFoldKeysOf (foryou_card_feedback.dart:238-251): the keys a scene or gallery card folds under when one of its
 *  performers, studio or tags is put on Never show; none for other kinds. */
function neverKeysOf(item: BrowseItem): string[] {
  if (item.kind !== "scene" && item.kind !== "gallery") return [];
  const c = item.card;
  const out: string[] = c.performers.map((p) => feedNeverFoldKey("performer", p.id));
  if (c.studio !== null) out.push(feedNeverFoldKey("studio", c.studio.id));
  for (const t of c.tags) out.push(feedNeverFoldKey("tag", t.id));
  return out;
}

/** The card row's item at a position: positions before `head` were dropped, and positions past the items are not loaded. */
function itemAt(items: ChipListProps["items"], head: number, pos: number): BrowseItem | null {
  const i = pos - head;
  return i >= 0 && i < items.length ? items[i] : null;
}

/** The key of an item in the folds map and the lists (the same form as the Home logic's item key). */
function keyOfItem(item: BrowseItem): string {
  return item.kind + "-" + item.id;
}

/** The two props the list held as local extras, now declared in ChipListProps (interface batch 6 item 31); the name stays
 *  for the gallery (src/ui/gallery/HM-04.tsx). */
export type ForYouListExtras = Pick<ChipListProps, "hrefOf" | "onOpenPerformer"> & {
  /** Save the place on leaving and restore it on return (createListRestore's store and the list's id, e.g. "home:<chip id>"),
   *  as the row lists do (ChipListExtras.restore). */
  readonly restore?: VirtualListExtras["restore"];
  /** Called once the list has returned to restoreIndex (ChipListExtras.onRestored). */
  readonly onRestored?: () => void;
};

/** C-H16: the For you body. Rows (from `layout`) of 16:9 scene cards or 2:3 gallery cards, interleaved with the Photo
 *  sets shelves. Lazy: only the rows near the view exist (VirtualList). Other phases draw their state (empty, error,
 *  offline); loading draws nothing here (the first-load line and the skeleton are HM-05's). */
export function ForYouList(props: ChipListProps & Pick<ForYouListExtras, "restore" | "onRestored">): React.ReactElement | null {
  const { hrefOf, onOpenPerformer, generation, phase, items, layout, head, columns, empty, failure, folds, onEndReached, onRetry, onRetryMore, onOpen, onMenu, onScrollIndex,
    restoreIndex, restore, onRestored, footer, refreshing } = props;
  // The saved place at the list's start is no place (src/home/placeGuard.ts; the row lists use the same guard).
  const placeRestore = useGuardedPlace(restore);
  // The row-based `restoreIndex` is the fallback for a list that has no saved place, and it is read once: VirtualList takes every
  // CHANGED value as a new restore request, so after the first restore (the saved place or this row) the screen stops passing it. Left
  // in, a later change of the column count changes the row number, and the page goes back to that row's top, undoing the place that was
  // just restored (Y8: the opened card came back 112-128 px lower) and, on a resize, the reader's place (Y6).
  const restoredOnce = React.useRef(false);
  if (phase === "loading") return null;
  if (phase === "empty" && empty !== null) {
    return <StateBlock kind="empty" title={empty.title} body={empty.body} />;
  }
  if (phase === "error" || phase === "offline") {
    return (
      <StateBlock kind={phase === "offline" ? "offline" : "error"} title={text("homeForYouErrorTitle")} body={text("homeErrorBody")}
        action={{ text: text("connectionActionRetry"), onPress: onRetry, variant: "outline" }} />
    );
  }
  if (phase !== "ready") return null;

  // The rows: the layout the screen made; with no layout, the positions go into rows of `columns` cards.
  const rows: ReadonlyArray<ForYouRow> = layout !== null ? layout : chunkRows(head + items.length, columns);
  const cardCols = Math.max(1, columns);

  const rowOfPosition = (pos: number): number => {
    for (let r = 0; r < rows.length; r++) if (rows[r].positions.indexOf(pos) >= 0) return r;
    return -1;
  };
  const restoreRow = restoreIndex !== null && restoreIndex !== undefined ? rowOfPosition(restoreIndex) : -1;

  // forYouFoldsFor (foryou_card_feedback.dart:283-295): the card's own fold wins; else a fold under one of its Never show keys
  // collapses it (the lookup `folds` also answers for those keys).
  const stateOf = (item: BrowseItem): { readonly own: ReturnType<typeof folds>; readonly collapsing: boolean } => {
    const own = folds(keyOfItem(item));
    return { own, collapsing: own === null && neverKeysOf(item).some((k) => folds(k) !== null) };
  };
  // dd-r1 F15 (foryou_list.dart:197-227): a row whose every card is folded or collapsed shrinks to compact fold rows.
  const rowAllFolded = (positions: ReadonlyArray<number>): boolean => positions.length > 0 && positions.every((pos) => {
    const item = itemAt(items, head, pos);
    if (item === null) return false;
    const st = stateOf(item);
    return st.own !== null || st.collapsing;
  });
  const renderCard = (pos: number, key: string, rowFolded: boolean): React.ReactElement => {
    const item = itemAt(items, head, pos);
    if (item === null) return <DroppedCard key={key} componentId="C-H17" shape="wide" />;
    const st = stateOf(item);
    return (
      <HomeCard key={key} componentId="C-H17" item={item} variant={item.kind === "gallery" ? "gallery" : item.kind === "image" ? "image" : "scene"}
        showPerformer={true} organizedBadge={cardPrefs().showOrganizedBadge} previewEnabled={cardPrefs().homePreviews} folded={st.own}
        foldLook={rowFolded || cardCols === 1 ? "compact" : "slot"} collapsing={st.collapsing} touchKey={key}
        href={hrefOf ? hrefOf(item) : undefined} onOpenPerformer={onOpenPerformer}
        onPress={(info) => onOpen(item, info)} onMenu={(info) => onMenu(item, info)} />
    );
  };

  // The end slot after the last row (C-H27): the spinner while more loads, Retry when it failed. A failed read is asked again
  // only by that Retry, never by the list reaching its end again (as ChipList does). The list's own "ask again" input (moreKey) is
  // the whole footer state plus the list's generation, so every change that could allow a new ask (a failed footer cleared by Retry or
  // by the connection coming back, a saved page's fresh read landing with the same row count, a refresh) is a new key and the list asks
  // again when its end is drawn: the app's level check (home_chip_list.dart 139-145, 190-208: ask after every build while the end is
  // near). onEndReached -> loadMore refuses while busy, finished or failed, so the asks stay one per state change.
  const endReached = (): void => { if (footer !== "moreFailed") onEndReached(); };

  return (
    <React.Fragment>
    {refreshing ? <div className="ts-home-list__pull"><Spinner size="sm" label={text("homeLoading")} /></div> : null}
    <VirtualList<ForYouRow>
      componentId="C-H16"
      items={rows}
      keyOf={(row, i) => row.type + "-" + (row.positions.length > 0 ? row.positions[0] : i)}
      subKeysOf={(row) => row.positions.map((pos) => "p" + pos)}
      estimateHeight={(row) => (row.type === "shelf" ? SHELF_ESTIMATE : CARD_ROW_ESTIMATE)}
      columns={1}
      generation={generation}
      restoreIndex={!restoredOnce.current && restoreRow > 0 ? restoreRow : null}
      restore={placeRestore}
      pinVar="--ts-home-pin-h"
      onRestored={() => { restoredOnce.current = true; if (onRestored) onRestored(); }}
      onEndReached={endReached}
      moreKey={footer === "loadingMore" ? false : footer + ":" + (generation ?? 0)}
      onVisibleRange={(first) => {
        const row = rows[first];
        if (row && row.positions.length > 0) onScrollIndex(row.positions[0]);
      }}
      renderItem={(row) => {
        if (row.type === "shelf") {
          const shelfItems: Array<BrowseItem & { readonly kind: "gallery" }> = [];
          let droppedBefore = 0; // covers whose cards left memory from the head: positions before `head`
          for (const pos of row.positions) {
            if (pos < head) { droppedBefore++; continue; }
            const item = itemAt(items, head, pos);
            if (item !== null && item.kind === "gallery") shelfItems.push(item);
          }
          return (
            <PhotoSets items={shelfItems} droppedBefore={droppedBefore} first={row.first} onOpen={onOpen} onMenu={onMenu}
              hrefOf={hrefOf} onOpenPerformer={onOpenPerformer} />
          );
        }
        return (
          <div className="ts-grid ts-grid--foryou" style={{ gridTemplateColumns: "repeat(" + cardCols + ", minmax(0, 1fr))", boxSizing: "border-box", width: "100%" }}>
            {row.positions.map((pos) => renderCard(pos, "p" + pos, rowAllFolded(row.positions)))}
          </div>
        );
      }}
    />
    <ListEnd state={footer} onRetry={onRetryMore} />
    </React.Fragment>
  );
}

/** Rows of `columns` positions, for a list with no layout. */
function chunkRows(count: number, columns: number): ReadonlyArray<ForYouRow> {
  const per = Math.max(1, columns);
  const rows: ForYouRow[] = [];
  for (let p = 0; p < count; p += per) {
    const positions: number[] = [];
    for (let q = p; q < Math.min(count, p + per); q++) positions.push(q);
    rows.push({ type: "cards", positions });
  }
  return rows;
}

