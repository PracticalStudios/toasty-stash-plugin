// HM-03: the row card (C-H21), the Home list card for a saved or premade row: a scene card (16:9), a gallery card (2:3), an
// image card (the "1b" card: 4:3, the whole picture fitted) or an entity card (performer, studio, tag, group, marker).
// Drawing only: the data comes in as props, and nothing is read here. Styles: the card rules are the For you card's
// (src/ui/card/hm-04.css, same class names); this piece adds only the sort-value span (src/ui/card/hm-03.css).
// App: features/home/ui/home_shelf.dart (HomeRowCard), features/browse/ui/browse_card.dart (BrowseItemCard), recent_row_card.dart.
// The line under the title is the app's: up to two performer names, "+N", then the value of the row's sort (BrowseStrings.sortValue).
import * as React from "react";
import type { BrowseItem } from "./api";
import type { HomeCardProps } from "../ui/props";
import { Pressable, classes } from "../ui/Pressable";
import { Picture } from "../ui/Picture";
import { PreviewHover } from "../ui/PreviewHover";
import { galleryDisplayTitle } from "./galleryTitle";
import { IconButton } from "../ui/IconButton";
import { Fold } from "../ui/Fold";
import { Avatar } from "../ui/Performer";
import { Icon } from "../ui/Icon";
import { resolveText, text } from "../ui/text";
import { formatTime } from "../engine/math";
import { StudioLink } from "./StudioLink";

/** What the row card takes beyond HomeCardProps (an interface file; the line is in the hand-back). */
export interface RowCardExtras {
  /** The row's sort key (find.sort.field: "date", "created_at", "play_count" ...): its value ends the card's line. */
  readonly sortKey?: string | null;
  /** WATCH-04: the text that ends the card's line instead of the sort value (the watch page's Up next card says "Now playing"). */
  readonly valueOverride?: string | null;
}

type Shape = "wide" | "portrait" | "image";

/** The fields a row card shows. */
export interface RowView {
  readonly title: string;
  readonly cover: string | null;
  readonly preview: string | null;
  readonly shape: Shape;
  /** The picture is shown whole on the surface colour (image cards, logos), not cropped. */
  readonly fit: boolean;
  readonly studio: string | null;
  /** The studio's id (from the same card read), or null: the name is then plain text. */
  readonly studioId: string | null;
  readonly specs: { readonly res: string | null; readonly dur: string } | null;
  readonly progress: number | null;
  /** Image count of a gallery (its badge). */
  readonly count: number | null;
  readonly performers: ReadonlyArray<{ readonly id: string; readonly name: string; readonly image_path: string | null }>;
  /** The line after the performer names: the sort value, or null. */
  readonly value: string | null;
  /** The line when there are no performer names: what the entity holds ("14 scenes"), or null. */
  readonly lead: string | null;
}

function titleOf(title: string | null, files: ReadonlyArray<{ readonly basename: string }>): string {
  if (title !== null && title !== "") return title;
  return files.length > 0 ? files[0].basename : "";
}

/** A timestamp as the app's card lines show a day: yyyy-mm-dd in local time (BrowseStrings.day). */
export function dayOf(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const p = (n: number): string => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
}

function count(n: unknown): number | null {
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

/** "N images" for a gallery's line (BrowseStrings.browseImagesCount). */
function countOf(n: unknown): string | null {
  const c = count(n);
  return c === null ? null : resolveText(text("browseImagesCount", { count: c }));
}

/** Stash's generated default picture (`default=true`) is no picture: the card draws the name placeholder (D102.3, isDefaultStudioImage). */
function realPicture(url: string | null | undefined): string | null {
  return typeof url === "string" && url !== "" && !url.includes("default=true") ? url : null;
}

/** BrowseStrings.sortValue: the value a card shows at the end of its line for the row's sort key, or null (title, name,
 *  path, random, or no value). Never a rating. Sort keys that need a file-size or resolution wording are not drawn. */
export function sortValueOf(item: BrowseItem, sortKey: string | null | undefined): string | null {
  if (!sortKey) return null;
  const c = item.card as unknown as Record<string, unknown>;
  const str = (k: string): string | null => (typeof c[k] === "string" && c[k] !== "" ? (c[k] as string) : null);
  const num = (k: string): number | null => count(c[k]);
  const when = (k: string, key: "cardAdded" | "cardUpdated" | "cardPlayed"): string | null => {
    const day = dayOf(str(k));
    return day === null ? null : resolveText(text(key, { date: day }));
  };
  const countText = (n: number | null, key: "browseTagsCount" | "browsePerformersCount" | "browseScenesCount" | "browseImagesCount" | "browseGalleriesCount" | "browseGroupsCount" | "browseMarkersCount"): string | null =>
    n === null ? null : resolveText(text(key, { count: n }));
  switch (sortKey) {
    case "date": return str("date");
    case "birthdate": { const d = str("birthdate"); return d === null ? null : resolveText(text("cardBorn", { date: d })); }
    case "play_count": { const n = num("play_count"); return n === null ? null : resolveText(text("cardPlays", { count: n })); }
    case "duration": {
      const files = c["files"];
      const d = Array.isArray(files) && files.length > 0 ? count((files[0] as { duration?: unknown }).duration) : num("duration");
      return d !== null && d > 0 ? formatTime(d) : null;
    }
    case "created_at": return when("created_at", "cardAdded");
    case "updated_at": return when("updated_at", "cardUpdated");
    case "last_played_at": return when("last_played_at", "cardPlayed");
    case "resume_time": { const r = num("resume_time"); return r !== null && r > 0 ? resolveText(text("cardResumeAt", { time: formatTime(r) })) : null; }
    case "o_counter": { const n = num("o_counter"); return n === null ? null : resolveText(text("browseOCount", { count: n })); }
    case "tag_count": return countText(Array.isArray(c["tags"]) ? (c["tags"] as unknown[]).length : num("tag_count"), "browseTagsCount");
    case "performer_count":
    case "performers_count": return countText(num("performer_count"), "browsePerformersCount");
    case "scenes_count": return countText(num("scene_count"), "browseScenesCount");
    case "images_count": return countText(num("image_count"), "browseImagesCount");
    case "galleries_count": return countText(num("gallery_count"), "browseGalleriesCount");
    case "groups_count": return countText(num("group_count"), "browseGroupsCount");
    case "scene_markers_count": return countText(num("scene_marker_count"), "browseMarkersCount");
    case "seconds": { const s = num("seconds"); return s === null ? null : formatTime(s); }
    case "studio": { const s = c["studio"] as { name?: unknown } | null | undefined; return s && typeof s.name === "string" ? s.name : null; }
    default: return null;
  }
}

/** BrowseStrings.cardLead: what leads the line when the item has no performer names. */
function leadOf(item: BrowseItem): string | null {
  switch (item.kind) {
    case "performer": case "studio": case "tag": case "group": {
      const n = count((item.card as unknown as Record<string, unknown>)["scene_count"]);
      return n === null ? null : resolveText(text("browseScenesCount", { count: n }));
    }
    case "marker": {
      const m = item.card;
      const tag = m.primary_tag ? m.primary_tag.name : "";
      return [tag, formatTime(m.seconds)].filter((s) => s !== "").join(" · ");
    }
    default: return null;
  }
}

/** Reads the fields the card draws from an item of any kind. */
export function rowViewOf(item: BrowseItem, sortKey: string | null | undefined): RowView {
  const value = sortValueOf(item, sortKey);
  const empty = { preview: null, fit: false, studio: null, studioId: null, specs: null, progress: null, count: null, performers: [], lead: null };
  switch (item.kind) {
    case "scene": {
      const c = item.card;
      const file = c.files.length > 0 ? c.files[0] : null;
      const dur = file !== null ? file.duration : 0;
      const progress = c.resume_time !== null && c.resume_time > 0 && dur > 0 ? Math.min(1, c.resume_time / dur) : null;
      return {
        ...empty, title: titleOf(c.title, c.files), cover: c.paths.screenshot ? c.paths.screenshot : null, shape: "wide",
        preview: c.paths.preview ? c.paths.preview : null, studio: c.studio ? c.studio.name : null, studioId: c.studio ? c.studio.id : null,
        specs: file === null ? null : { res: file.height > 0 ? file.height + "p" : null, dur: formatTime(file.duration) },
        progress, performers: c.performers, value,
      };
    }
    case "gallery": {
      const c = item.card;
      // The app's portrait gallery card (browse_card.dart:224-278): no performer names or circle, no sort value, no count badge;
      // the line under the title is "N images" (BrowseStrings.cardLead); the studio name is drawn on the cover.
      return {
        ...empty, title: galleryDisplayTitle(c), cover: c.paths.cover ? c.paths.cover : null, shape: "portrait",
        studio: c.studio ? c.studio.name : null, studioId: c.studio ? c.studio.id : null, count: null, performers: [], value: null,
        lead: countOf(c.image_count),
      };
    }
    case "image": {
      const c = item.card;
      const file = c.visual_files.length > 0 ? c.visual_files[0] : null;
      return {
        ...empty, title: titleOf(c.title, file !== null ? [file] : []), cover: c.paths.thumbnail ? c.paths.thumbnail : null,
        shape: "image", fit: true, performers: c.performers, value: value !== null ? value : c.date,
      };
    }
    case "performer":
      return { ...empty, title: item.card.name, cover: realPicture(item.card.image_path), shape: "wide", value, lead: leadOf(item) };
    case "studio": case "tag":
      return { ...empty, title: item.card.name, cover: realPicture(item.card.image_path), shape: "wide", fit: true, value, lead: leadOf(item) };
    case "group":
      return { ...empty, title: item.card.name, cover: realPicture(item.card.front_image_path), shape: "wide", value, lead: leadOf(item) };
    case "marker": {
      const m = item.card;
      return {
        ...empty, title: m.title !== "" ? m.title : (m.primary_tag ? m.primary_tag.name : ""), cover: m.screenshot ? m.screenshot : null,
        preview: m.preview ? m.preview : null, shape: "wide", value, lead: leadOf(item),
        specs: { res: null, dur: formatTime(m.seconds) },
      };
    }
  }
}

/** A card slot whose content was dropped from memory: a still placeholder, nothing spoken (C-H21 "dropped"). The caller
 *  learns that it is on screen through `onNeeded` (a mount effect), so it can read the dropped page again. */
export function DroppedRowCard(props: { readonly componentId: HomeCardProps["componentId"]; readonly shape: Shape; readonly onNeeded?: () => void }): React.ReactElement {
  const { componentId, shape, onNeeded } = props;
  React.useEffect(() => { if (onNeeded) onNeeded(); }, [onNeeded]);
  return (
    <article className="ts-card is-dropped" data-component={componentId} aria-hidden="true">
      <span className="ts-card__media">
        <Picture src={null} alt="" shape={shape} placeholder="still" />
      </span>
      <div className="ts-card__meta">
        <span className="ts-card__text">
          <h3 className="ts-card__title">&nbsp;</h3>
          <p className="ts-card__line"><span>&nbsp;</span></p>
        </span>
      </div>
    </article>
  );
}

/** C-H21: one row card. The thumbnail and the title are the link (`href`); a plain click calls onPress, a right-click or
 *  the Menu key calls onMenu, the "more" button calls onMenu; the performer circle (scene cards) calls onOpenPerformer.
 *  Hover (pin "hover") and press (pin "pressed") sit on the card; focus on the thumbnail. Hover previews are always muted. */
export function RowCard(props: HomeCardProps & RowCardExtras): React.ReactElement {
  const { componentId, item, showPerformer, dropped, folded, previewEnabled, onOpenPerformer, onPress, onMenu, href, pin, disabled,
    ariaLabel, sortKey, valueOverride } = props;
  const v0 = rowViewOf(item, sortKey);
  const v = valueOverride !== undefined && valueOverride !== null ? { ...v0, value: valueOverride } : v0;
  if (dropped) return <DroppedRowCard componentId={componentId} shape={v.shape} />;

  const circle = showPerformer && item.kind === "scene" && v.performers.length > 0 ? v.performers[0] : null;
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
          {organized ? <span className="ts-thumb__organized" role="img" aria-label={resolveText(text("browseOrganized"))}><Icon name="check" /></span> : null}
        </span>
      ) : null}
      {v.progress !== null ? (
        <span className="ts-thumb__progress" aria-hidden="true" style={{ ["--ts-progress" as string]: String(v.progress) } as React.CSSProperties} />
      ) : null}
      {v.count !== null ? <span className="ts-thumb__badge"><Icon name="photo-library" />{v.count}</span> : null}
    </React.Fragment>
  );
  // The scope holds the picture's link and, beside it (never inside it), the studio's link: the studio name lies above the picture
  // and a click on it opens the studio page only (StudioLink); the hover preview goes on while the pointer is on it.
  const media = (
    <PreviewHover previewUrl={v.preview} fallbackUrl={null} enabled={previewEnabled && v.preview !== null}>
      <Pressable className="ts-card__media" href={href} onPress={onPress} onMenu={onMenu} disabled={disabled}
        pin={pin === "focus" ? "focus" : undefined} ariaLabel={ariaLabel}>
        {/* The app fits the whole picture inside the frame, whatever its ratio (MediaImage bestFit, D28.5), the empty sides in the
            page colour; only a portrait gallery cover fills its frame (media_card.dart:318). */}
        <Picture src={v.cover} alt="" shape={v.shape} fit={v.fit || v.shape !== "portrait" ? "contain" : "cover"}
          placeholder={v.cover === null ? "still" : "breathing"} />
        {v.cover === null && v.title !== "" ? <span className="ts-thumb__name" aria-hidden="true">{v.title}</span> : null}
        {overlays}
      </Pressable>
      {v.studio !== null ? <StudioLink id={v.studioId} name={v.studio} className="ts-thumb__studio" /> : null}
    </PreviewHover>
  );

  const avatar = circle === null ? null : (
    <span className="ts-card__avatar">
      <Avatar componentId="C-H32" name={circle.name} imageUrl={circle.image_path}
        onPress={onOpenPerformer ? () => onOpenPerformer(circle.id) : undefined} />
    </span>
  );

  // The line: names (shrink with an ellipsis first), "+N", then the sort value; with no names, what the entity holds
  // (a count) and then the value; an image card's line is "{performer} · {value}" in one piece (recent_row_card.dart).
  let line: React.ReactNode = null;
  if (item.kind === "image") {
    const text1 = [v.performers.length > 0 ? v.performers[0].name : null, v.value].filter((s): s is string => s !== null && s !== "").join(" · ");
    line = text1 !== "" ? <p className="ts-card__line"><span>{text1}</span></p> : null;
  } else if (names !== "") {
    line = (
      <p className="ts-card__line">
        <span>{names}</span>
        {extra > 0 ? <span className="ts-card__extra">{"+" + extra}</span> : null}
        {v.value !== null ? <span className="ts-card__value">{v.value}</span> : null}
      </p>
    );
  } else {
    const first = v.lead !== null ? v.lead : v.value;
    const second = v.lead !== null && v.value !== null && v.value !== v.lead ? v.value : null;
    line = first !== null ? (
      <p className="ts-card__line">
        <span>{first}</span>
        {second !== null ? <span className="ts-card__value">{second}</span> : null}
      </p>
    ) : null;
  }

  const card = (
    <article className={cls} data-component={componentId}>
      {media}
      <div className="ts-card__meta">
        {avatar}
        <Pressable className="ts-card__text" href={href} onPress={onPress} disabled={disabled}>
          <h3 className="ts-card__title">{v.title}</h3>
          {line}
        </Pressable>
        <span className="ts-card__more">
          <IconButton icon="more-vert" label={text("sceneCardMenu", { title: v.title })} variant="muted" size="sm"
            onPress={(info) => { if (onMenu) onMenu(info); }} />
        </span>
      </div>
    </article>
  );
  // The fold (UI-12) replaces the card in its slot after "never show" / "less like this"; the slot keeps its size.
  // C-H43 is the fold's own component (a Home row folds the acted-on card alone: home_chip_list.dart:473-482).
  return <Fold componentId="C-H43" look="slot" fold={folded ?? null}>{card}</Fold>;
}
