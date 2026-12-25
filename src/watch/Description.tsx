// DL-18 (desktop look, group 3): the description box under the video on the watch page. Blueprint: YouTube's description box.
// Closed: a facts line (plays, the rating as stars, the group), the scene's text clamped to 3 lines with the opener at its end,
// one line of tag links ("+N" for the rest). The whole closed box is one pointer target. Open: the full text, Director, Links,
// Galleries, all tags, Markers (a click seeks the video), then the file facts (the Feed Info panel's rows, labels and formats),
// and the closer at the bottom. It draws only what the scene's loaded detail holds: no request, no store, no write.
// Drawn only from 1024 px of page area and in theater mode (WatchDescriptionContext, set by Shell.tsx); under it the planned
// "Details" pill stays (ActionRow.tsx). Words: the app's sceneShowMore / sceneShowLess and the labels of the Info panel.
// Opening and closing animate the box's height (--ts-dur-accordion-open / -close on --ts-ease-emphasized); reduced motion: at once.
import * as React from "react";
import type { SceneDetailFields } from "../core/contract";
import { formatBitrate, formatBytes, formatDimensions, formatDurationLong, formatFps, formatModified } from "../feed/infoFormat";
import type { InfoWording } from "../feed/infoFormat";
import { Pressable } from "../ui/Pressable";
import { Rating } from "../ui/Rating";
import { StarsInput } from "../ui/StarsInput";
import { RemovableChip, SceneAddChip } from "./SceneMore";
import { WatchEditContext } from "./sceneEditor";
import { resolveText, text } from "../ui/text";
import { formatClock } from "./format";
import { Icon } from "../ui/Icon";
import { playlistLineOf } from "../playlists/labels";
import { playlistGroupIds } from "../playlists/types";
import { usePlaylistLayout } from "./playlistGroups";

const WORDING: InfoWording = {
  mbps: (value) => resolveText(text("sceneFileBitRateValue", { mbps: value })),
  fps: (value) => resolveText(text("sceneFileFrameRateValue", { fps: value })),
};

/** True where the page itself shows the description box (two-column layout or theater): set by WatchShell. */
export const WatchDescriptionContext = React.createContext<boolean>(false);

export interface WatchDescriptionProps {
  readonly detail: SceneDetailFields;
  /** Stash's own page of a tag / gallery / group (a real link: Ctrl-click opens a new tab). */
  readonly hrefOf: (kind: "tag" | "gallery" | "group", id: string) => string;
  readonly onOpen: (kind: "tag" | "gallery" | "group", id: string) => void;
  /** Seeks the video to a second of the scene. */
  readonly onSeek: (sec: number) => void;
  /** The Details panel's form (under 1024 px of page area, WatchDetailsPanel): the box is always open, without its "Show less", and has no box look of its own. */
  readonly panel?: boolean;
}

/** A marker's primary tag name; a malformed answer (no primary tag) gives "" and the marker still shows (W2: never throw into the page). */
function markerTagName(m: { readonly primary_tag?: { readonly name?: string | null } | null }): string {
  const n = m.primary_tag !== null && m.primary_tag !== undefined ? m.primary_tag.name : null;
  return typeof n === "string" ? n : "";
}

interface FileRow { readonly label: string; readonly value: string | null }

/** The Feed Info panel's rows (src/feed/index.tsx showInfo): the same labels, order and formats, from the first file. A scene with no file has NO rows
 *  (W2-7: the app's Details show no file facts, and its Feed Info shows no table of "None" for a scene without a file). */
export function watchFileRowsOf(detail: Pick<SceneDetailFields, "files">): ReadonlyArray<FileRow> {
  if (!Array.isArray(detail.files) || detail.files.length === 0) return [];
  const f = detail.files[0];
  const label = (k: "feedInfoPath" | "feedInfoSize" | "feedInfoDuration" | "feedInfoResolution" | "feedInfoFrameRate" | "feedInfoBitRate" | "feedInfoVideoCodec" | "feedInfoAudioCodec" | "feedInfoModified"): string => resolveText(text(k));
  return [
    { label: label("feedInfoPath"), value: f && f.path ? f.path : null },
    { label: label("feedInfoSize"), value: f ? formatBytes(f.size) : null },
    { label: label("feedInfoDuration"), value: f ? formatDurationLong(f.duration) : null },
    { label: label("feedInfoResolution"), value: f ? formatDimensions(f.width, f.height) : null },
    { label: label("feedInfoFrameRate"), value: f ? formatFps(f.frame_rate, WORDING) : null },
    { label: label("feedInfoBitRate"), value: f ? formatBitrate(f.bit_rate, WORDING) : null },
    { label: label("feedInfoVideoCodec"), value: f && f.video_codec ? f.video_codec : null },
    { label: label("feedInfoAudioCodec"), value: f && f.audio_codec ? f.audio_codec : null },
    { label: label("feedInfoModified"), value: f && f.mod_time ? formatModified(new Date(f.mod_time)) : null },
  ];
}

/** "{group name} · #{scene_index}" for each group the scene is in. */
export function watchGroupLinesOf(detail: Pick<SceneDetailFields, "groups">): string[] {
  return (detail.groups ?? []).map((g) => (g.scene_index !== null && g.scene_index !== undefined ? g.group.name + " · #" + String(g.scene_index) : g.group.name));
}

function reducedMotion(): boolean {
  try { return typeof window !== "undefined" && !!window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
}

function tokenMs(el: HTMLElement, name: string, fallback: number): number {
  try {
    const raw = window.getComputedStyle(el).getPropertyValue(name).trim();
    const n = parseFloat(raw);
    return raw.endsWith("ms") && Number.isFinite(n) && n > 0 ? n : fallback;
  } catch { return fallback; }
}

/** How many of the tags fit in `room` px on one line, leaving `reserve` px for the "+N" when some are left out. */
export function tagsThatFit(widths: ReadonlyArray<number>, gap: number, room: number, reserve: number): number {
  const total = widths.reduce((s, w, i) => s + w + (i > 0 ? gap : 0), 0);
  if (total <= room) return widths.length;
  let used = 0;
  let n = 0;
  for (let i = 0; i < widths.length; i++) {
    const next = used + (i > 0 ? gap : 0) + widths[i];
    if (next + gap + reserve > room) break;
    used = next;
    n = i + 1;
  }
  return Math.max(1, n);
}

function TagLinks(props: { readonly tags: SceneDetailFields["tags"]; readonly hrefOf: WatchDescriptionProps["hrefOf"]; readonly onOpen: WatchDescriptionProps["onOpen"]; readonly limit: number }): React.ReactElement {
  const { tags, hrefOf, onOpen, limit } = props;
  const shown = tags.slice(0, limit);
  return (
    <React.Fragment>
      {shown.map((t) => (
        <RemovableChip key={t.id} kind="tag" id={t.id}><Pressable className="ts-wd__link" href={hrefOf("tag", t.id)} onPress={() => onOpen("tag", t.id)} attrs={{ "data-testid": "watch-desc-tag" }}>{t.name}</Pressable></RemovableChip>
      ))}
      {limit < tags.length ? (
        <span className="ts-wd__more" aria-label={resolveText(text("sceneMoreTagsSemantic", { count: tags.length - limit }))} data-testid="watch-desc-tags-more">
          {resolveText(text("sceneMoreTags", { count: tags.length - limit }))}
        </span>
      ) : null}
    </React.Fragment>
  );
}

export function WatchDescription(props: WatchDescriptionProps): React.ReactElement {
  const { detail, hrefOf, onOpen, onSeek } = props;
  const editor = React.useContext(WatchEditContext);
  /** The last input on the stars was a key (arrow keys write after a short settle; a click writes at once). */
  const viaKey = React.useRef(false);
  const panel = props.panel === true;
  const [open, setOpen] = React.useState(panel);
  const boxRef = React.useRef<HTMLDivElement>(null);
  const heightBefore = React.useRef<number | null>(null);

  const details = detail.details !== null && detail.details !== undefined ? detail.details.trim() : "";
  const tags = detail.tags ?? [];
  const plays = detail.play_count ?? 0;
  // D104 8: playlists are not groups: their links read "In Watch later" / "In {name}" / "In {n} playlists" (the app's identity-strip chip).
  const layout = usePlaylistLayout();
  const hiddenGroups = playlistGroupIds(layout);
  const inLine = playlistLineOf((detail.groups ?? []).map((g) => g.group.id), layout);
  const groupRefs = (detail.groups ?? []).filter((g) => !hiddenGroups.has(g.group.id)).map((g) => ({ id: typeof g.group.id === "string" && g.group.id !== "" ? g.group.id : null, name: g.group.name, index: g.scene_index !== null && g.scene_index !== undefined ? g.scene_index : null }));
  const director = detail.director !== null && detail.director !== undefined ? detail.director.trim() : "";
  const urls = (detail.urls ?? []).filter((u) => typeof u === "string" && u.trim() !== "");
  const galleries = detail.galleries ?? [];
  const markers = detail.scene_markers ?? [];
  const fileRows = watchFileRowsOf(detail);

  /** Opens or closes in place: the box's height goes from what it was to what it is (a CSS transition set here). */
  const refocus = React.useRef(false);
  const toggle = (next: boolean, fromButton: boolean): void => {
    const el = boxRef.current;
    heightBefore.current = el !== null ? el.getBoundingClientRect().height : null;
    refocus.current = fromButton;
    setOpen(next);
  };
  React.useLayoutEffect(() => {
    const el = boxRef.current;
    const from = heightBefore.current;
    heightBefore.current = null;
    if (refocus.current && el !== null) {
      refocus.current = false;
      const b = el.querySelector<HTMLElement>(open ? "[data-testid=\"watch-desc-close\"]" : "[data-testid=\"watch-desc-open\"]");
      if (b !== null) b.focus({ preventScroll: true }); // the word that was pressed is gone: its other word takes the focus
    }
    if (el === null || from === null || reducedMotion()) return undefined;
    const to = el.getBoundingClientRect().height;
    if (Math.abs(to - from) < 1) return undefined;
    const ms = tokenMs(el, open ? "--ts-dur-accordion-open" : "--ts-dur-accordion-close", open ? 340 : 200);
    el.style.height = from + "px";
    el.style.overflow = "hidden";
    void el.offsetHeight; // commit the start height
    el.style.transition = "height " + ms + "ms var(--ts-ease-emphasized)";
    el.style.height = to + "px";
    let done = false;
    const end = (): void => { if (done) return; done = true; el.style.height = ""; el.style.overflow = ""; el.style.transition = ""; };
    const timer = window.setTimeout(end, ms + 60);
    el.addEventListener("transitionend", end, { once: true });
    return () => { window.clearTimeout(timer); end(); };
  }, [open]);

  // The closed tag line: how many tags fit one line (the rest is "+N"). Measured from a hidden copy of the links.
  const tagRowRef = React.useRef<HTMLDivElement>(null);
  const measureRef = React.useRef<HTMLDivElement>(null);
  const [limit, setLimit] = React.useState<number>(tags.length);
  React.useLayoutEffect(() => {
    const row = tagRowRef.current;
    const meas = measureRef.current;
    if (open || row === null || meas === null || tags.length === 0) return undefined;
    const compute = (): void => {
      const widths = Array.from(meas.querySelectorAll<HTMLElement>("[data-measure-tag]")).map((e) => e.getBoundingClientRect().width);
      const gap = parseFloat(window.getComputedStyle(row).columnGap) || 0;
      const more = meas.querySelector<HTMLElement>("[data-measure-more]");
      const reserve = more !== null ? more.getBoundingClientRect().width : 40;
      const n = row.clientWidth > 0 ? tagsThatFit(widths, gap, row.clientWidth, reserve) : tags.length;
      setLimit((cur) => (cur === n ? cur : n));
    };
    compute();
    if (typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(compute);
    ro.observe(row);
    return () => ro.disconnect();
  }, [open, tags]);

  const onBoxClick = (e: React.MouseEvent<HTMLDivElement>): void => {
    if (open) return;
    const t = e.target as Element | null;
    if (t !== null && t.closest && t.closest("a[href], button")) return; // a link or the opener answers itself
    toggle(true, false);
  };

  const factsLine = (
    <p className="ts-wd__facts" data-testid="watch-desc-facts">
      <span data-testid="watch-desc-plays">{resolveText(text("playerPlays", { count: plays }))}</span>
      {editor !== null
        ? <span className="ts-wd__rating ts-wd__rating--edit" data-testid="watch-desc-rating" onKeyDownCapture={() => { viaKey.current = true; }} onPointerDownCapture={() => { viaKey.current = false; }}
          onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) void editor.flushRating(); }}><StarsInput componentId="C-F73" value100={detail.rating100 !== null && detail.rating100 !== undefined ? detail.rating100 : null} label={text("cardMenuRate")} onChange={(v) => { if (viaKey.current) editor.rateSettled(v); else void editor.rate(v); }} /></span>
        : detail.rating100 !== null && detail.rating100 !== undefined && detail.rating100 >= 5 ? <span className="ts-wd__rating"><Rating value100={detail.rating100} /></span> : null}
      {groupRefs.length > 0 ? (
        <span data-testid="watch-desc-group">
          {groupRefs.map((g, i) => (
            <React.Fragment key={String(g.id) + ":" + i}>
              {i > 0 ? " · " : null}
              {g.id !== null
                ? <Pressable className="ts-wd__link" href={hrefOf("group", g.id)} onPress={() => onOpen("group", g.id as string)} attrs={{ "data-testid": "watch-desc-group-link" }}>{g.name}</Pressable>
                : g.name}
              {g.index !== null ? " · #" + String(g.index) : null}
            </React.Fragment>
          ))}
        </span>
      ) : null}
      {inLine !== null ? <span className="ts-wd__inlist" data-testid="watch-desc-playlists"><Icon name="playlist-play" size="xs" /><span>{inLine}</span></span> : null}
    </p>
  );
  const opener = (
    <Pressable className="ts-wd__toggle" onPress={() => toggle(true, true)} attrs={{ "data-testid": "watch-desc-open", "aria-expanded": "false" }}>
      {resolveText(text("sceneShowMore"))}
    </Pressable>
  );

  return (
    <div ref={boxRef} className={"ts-wd" + (open ? " is-open" : "") + (panel ? " ts-wd--panel" : "")} data-testid={panel ? "watch-details-panel" : "watch-description"} data-open={open ? "true" : "false"} onClick={onBoxClick}>
      {factsLine}
      {!open ? (
        <React.Fragment>
          {details !== "" ? (
            <div className="ts-wd__textrow">
              <p className="ts-wd__text ts-wd__text--clamp" data-testid="watch-desc-text">{details}</p>
              {opener}
            </div>
          ) : (
            <div className="ts-wd__textrow ts-wd__textrow--bare">{opener}</div>
          )}
          {tags.length > 0 || editor !== null ? (
            <div className="ts-wd__tagsrow">
              {tags.length > 0 ? (
                <div ref={tagRowRef} className="ts-wd__tags ts-wd__tags--line" data-testid="watch-desc-tagline">
                  <TagLinks tags={tags} hrefOf={hrefOf} onOpen={onOpen} limit={limit} />
                </div>
              ) : null}
              {editor !== null ? <SceneAddChip kind="tag" /> : null}
            </div>
          ) : null}
          {tags.length > 0 ? (
            <div ref={measureRef} className="ts-wd__measure" aria-hidden="true">
              {tags.map((t) => <span key={t.id} data-measure-tag="" className="ts-wd__link">{t.name}</span>)}
              <span data-measure-more="" className="ts-wd__more">{resolveText(text("sceneMoreTags", { count: 88 }))}</span>
            </div>
          ) : null}
        </React.Fragment>
      ) : (
        <div className="ts-wd__body" data-testid="watch-desc-body">
          {details !== "" ? <p className="ts-wd__text" data-testid="watch-desc-text">{details}</p> : null}
          {director !== "" ? (
            <div className="ts-wd__field"><h3 className="ts-wd__label">{resolveText(text("sceneFieldDirector"))}</h3><p className="ts-wd__value">{director}</p></div>
          ) : null}
          {urls.length > 0 ? (
            <div className="ts-wd__field" data-testid="watch-desc-links">
              <h3 className="ts-wd__label">{resolveText(text("sceneSectionLinks"))}</h3>
              <div className="ts-wd__stack">
                {urls.map((u, i) => <a key={i} className="ts-wd__link ts-wd__link--url" href={u} target="_blank" rel="noopener noreferrer">{u}</a>)}
              </div>
            </div>
          ) : null}
          {galleries.length > 0 ? (
            <div className="ts-wd__field" data-testid="watch-desc-galleries">
              <h3 className="ts-wd__label">{resolveText(text("sceneSectionGalleries"))}</h3>
              <div className="ts-wd__tags">
                {galleries.map((g) => (
                  <Pressable key={g.id} className="ts-wd__link" href={hrefOf("gallery", g.id)} onPress={() => onOpen("gallery", g.id)}>
                    {g.title !== null && g.title.trim() !== "" ? g.title : (g.files.length > 0 ? g.files[0].basename : (g.folder !== null ? g.folder.path : g.id))}
                  </Pressable>
                ))}
              </div>
            </div>
          ) : null}
          {tags.length === 0 && editor !== null ? <div className="ts-wd__field"><div className="ts-wd__tags"><SceneAddChip kind="tag" /></div></div> : null}
          {tags.length > 0 ? (
            <div className="ts-wd__field" data-testid="watch-desc-tags">
              <h3 className="ts-wd__label">{resolveText(text("sceneSectionTags"))}</h3>
              <div className="ts-wd__tags"><TagLinks tags={tags} hrefOf={hrefOf} onOpen={onOpen} limit={tags.length} />{editor !== null ? <SceneAddChip kind="tag" /> : null}</div>
            </div>
          ) : null}
          {markers.length > 0 ? (
            <div className="ts-wd__field" data-testid="watch-desc-markers">
              <h3 className="ts-wd__label">{resolveText(text("sceneSectionMarkers"))}</h3>
              <ul className="ts-wd__markers">
                {markers.map((m) => (
                  <li key={m.id}>
                    <Pressable className="ts-wd__marker" onPress={() => onSeek(m.seconds)} attrs={{ "data-testid": "watch-desc-marker", "data-seconds": String(m.seconds) }}>
                      <span className="ts-wd__marker-time">{formatClock(m.seconds)}</span>
                      <span className="ts-wd__marker-title">{typeof m.title === "string" && m.title !== "" ? m.title : markerTagName(m)}</span>
                      {typeof m.title === "string" && m.title !== "" && markerTagName(m) !== "" ? <span className="ts-wd__marker-tag">{markerTagName(m)}</span> : null}
                    </Pressable>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {fileRows.length === 0 ? null : <dl className="ts-wd__files" data-testid="watch-desc-files">
            {fileRows.map((r, i) => (
              <div className="ts-wd__file" key={i}>
                <dt className="ts-wd__file-label">{r.label}</dt>
                <dd className={"ts-wd__file-value" + (r.value === null ? " is-missing" : "")}>{r.value === null ? resolveText(text("sceneNone")) : r.value}</dd>
              </div>
            ))}
          </dl>}
          {panel ? null : (
            <Pressable className="ts-wd__toggle ts-wd__toggle--close" onPress={() => toggle(false, true)} attrs={{ "data-testid": "watch-desc-close", "aria-expanded": "true" }}>
              {resolveText(text("sceneShowLess"))}
            </Pressable>
          )}
        </div>
      )}
    </div>
  );
}
