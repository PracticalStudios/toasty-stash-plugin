/**
 * Stage 2 of the app's search results page: the top result card and the names band (app: lib/features/search/ui/search_top_result.dart).
 *
 *   - The card (SearchTopResult): a 72 px picture (round for a performer), the name (two lines at most), the sub line "Performer · 4 scenes"
 *     and two pills, Play all (the primary pill) and Open (the name's page). The picture opens the page too.
 *   - The band (SearchEntityBand): the other matching performers as 64 px round pictures with the name under each (header "Performers", and
 *     "All" to Stash's list when the read came back full), then the studios, groups and tags as one sideways row of chips.
 *   - The heading of the scenes under them ("Scenes with X", searchScenesOfTitle), plain text.
 *
 * Drawing only: the choice of the top result and the band's names are the controller's (src/search/controller.ts); the page hands in the
 * actions. A picture that is missing, Stash's generated default, or fails to load draws the app's placeholder (MediaPlaceholder): the whole name on the
 * neutral fill, clipped with an ellipsis; a performer circle under 64 px shows initials instead (none of ours is that small). No hover bubbles. Layout: src/ui/search/sr-03.css.
 */
import * as React from "react";
import type { SearchEntity, SearchNames } from "./api";
import { kindOneKey, topLineKey } from "./pageRules";
import { Button } from "../ui/Button";
import { Pressable } from "../ui/Pressable";
import { resolveText, text } from "../ui/text";
import type { IconName, Text } from "../ui/props";
import { initialOf } from "../ui/Performer";

/** The picture's address for an entity: null when it has none. */
export type PictureOf = (e: SearchEntity) => string | null;

const KIND_ICON: Readonly<Record<SearchEntity["kind"], IconName>> = { performer: "person", studio: "studio", tag: "tag", group: "group" };

/** The app's MediaPlaceholder.initialsThreshold (media_image.dart:494): a performer circle under this size (px) shows initials, from it up the name;
 *  squares always show the name. The pictures' sizes (sr-03.css): the band's 64, the card's 72 (96 from 1024 px). */
export const PLACEHOLDER_INITIALS_BELOW = 64;
const PICTURE_PX: Readonly<Record<"top" | "band", number>> = { top: 72, band: 64 };

/** An entity's picture: round for a performer, a rounded square for the rest. Without a picture (none, Stash's generated default, or one that fails
 *  to load) the app's placeholder: the whole name on the neutral fill, clipped with an ellipsis; initials only in a performer circle under 64 px. */
function Picture(props: { readonly e: SearchEntity; readonly url: string | null; readonly size: "top" | "band" }): React.ReactElement {
  const { e, url, size } = props;
  const [failed, setFailed] = React.useState<string | null>(null);
  const broken = url === null || failed === url;
  const round = e.kind === "performer";
  const cls = "ts-search-pic ts-search-pic--" + size + (round ? " ts-search-pic--round" : "");
  const name = e.name.trim();
  const initials = round && PICTURE_PX[size] < PLACEHOLDER_INITIALS_BELOW;
  const picRef = React.useRef<HTMLSpanElement>(null);
  const nameRef = React.useRef<HTMLSpanElement>(null);
  const showName = broken && name !== "" && !initials;
  // The name's lines follow the room (the app's _PlaceholderName: maxLines from the slot's height and the line height, 1 to 6), so the last
  // visible line always ends in the ellipsis, at 100 % and 200 % text. Measured from the square and the name's own padding and line height.
  React.useLayoutEffect(() => {
    const pic = picRef.current;
    const el = nameRef.current;
    if (pic === null || el === null) return undefined;
    const fit = (): void => {
      const cs = window.getComputedStyle(el);
      const fontPx = parseFloat(cs.fontSize) || 16;
      const linePx = parseFloat(cs.lineHeight) || fontPx * 1.43; // "normal" has no number
      const room = pic.getBoundingClientRect().height - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0);
      el.style.setProperty("-webkit-line-clamp", String(placeholderLines(room, linePx)));
    };
    fit();
    window.addEventListener("resize", fit);
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(fit) : null;
    ro?.observe(pic);
    return () => { window.removeEventListener("resize", fit); ro?.disconnect(); };
  }, [showName, name]);
  return (
    <span ref={picRef} className={cls} aria-hidden="true">
      {url !== null ? <img src={url} alt="" style={broken ? { display: "none" } : undefined} onError={() => setFailed(url)} /> : null}
      {broken && name !== "" ? <span ref={nameRef} className="ts-search-pic__name">{initials ? initialOf(name) : name}</span> : null}
    </span>
  );
}

/** The lines a placeholder name may take in `room` px of height at `linePx` per line: whole lines only, at least one, at most the app's six
 *  (media_image.dart maxPlaceholderNameLines), so the last visible line is the one that ends in the ellipsis. */
export function placeholderLines(room: number, linePx: number): number {
  if (!(linePx > 0) || !(room > 0)) return 1;
  return Math.max(1, Math.min(6, Math.floor(room / linePx + 1e-6)));
}

/** "Performer · 4 scenes": the kind in words, then its scenes when it has any (searchKindLine). */
export function entityLineOf(e: SearchEntity): string {
  const kind = resolveText((text as unknown as (k: string) => Text)(kindOneKey(e.kind))); // a key with no parameters (as SearchPage's textOfKey)
  return e.sceneCount !== undefined && e.sceneCount > 0 ? kind + " · " + resolveText(text("browseScenesCount", { count: e.sceneCount })) : kind;
}

export interface TopCardProps {
  readonly top: SearchEntity;
  readonly pictureOf: PictureOf;
  /** The address of the name's page (a real link). */
  readonly href: string;
  readonly onOpen: () => void;
  /** Null while the name has no scenes: Play all is drawn disabled (the app: `onPlayAll: topScenes.isEmpty ? null`); Open still works. */
  readonly onPlayAll: (() => void) | null;
}

/** The top result card (search_top_result.dart SearchTopResult). */
export function TopCard(props: TopCardProps): React.ReactElement {
  const { top, href, onOpen, onPlayAll } = props;
  return (
    <div className="ts-search-top-card" data-top-kind={top.kind}>
      <Pressable className="ts-search-top-card__pic" href={href} onPress={onOpen} ariaLabel={text("searchTopResultSemantic", { name: top.name })}>
        <Picture e={top} url={props.pictureOf(top)} size="top" />
      </Pressable>
      <div className="ts-search-top-card__body">
        <h2 className="ts-search-top-card__name">{top.name}</h2>
        <p className="ts-search-top-card__sub">{entityLineOf(top)}</p>
        <div className="ts-search-top-card__actions">
          <Button variant="filled" size="sm" icon="play-rounded" text={text("browsePlayAll")} onPress={onPlayAll ?? undefined} disabled={onPlayAll === null}
            ariaLabel={text("searchPlayAllSemantic", { name: top.name })} />
          <Button variant="tonal" size="sm" text={text("searchTopOpen")} href={href} onPress={onOpen}
            ariaLabel={text("searchTopResultSemantic", { name: top.name })} />
        </div>
      </div>
    </div>
  );
}

export interface BandProps {
  readonly names: SearchNames;
  readonly pictureOf: PictureOf;
  readonly hrefOf: (e: SearchEntity) => string;
  readonly onOpen: (e: SearchEntity) => void;
  /** Stash's list of performers with the words ("All"), shown when the read came back full. */
  readonly allHref: string;
  readonly onAll: () => void;
}

/** The names band (search_top_result.dart SearchEntityBand). Draws nothing when there are no other names. */
export function NamesBand(props: BandProps): React.ReactElement | null {
  const { names, pictureOf, hrefOf, onOpen } = props;
  if (names.performers.length === 0 && names.others.length === 0) return null;
  const kindWord = resolveText(text("browseKindPerformers"));
  return (
    <div className="ts-search-band">
      {names.performers.length > 0 ? (
        <section className="ts-search-band__people">
          <div className="ts-search-band__head">
            <h2 className="ts-search-band__title">{kindWord}</h2>
            {names.performersFull ? (
              <Button variant="text" size="sm" text={text("searchChipAll")} ariaLabel={text("searchAllSemantic", { kind: kindWord })}
                href={props.allHref} onPress={props.onAll} />
            ) : null}
          </div>
          <ul className="ts-search-band__row">
            {names.performers.map((e) => (
              <li key={e.id} className="ts-search-band__person">
                <Pressable className="ts-search-band__person-main" labelText={e.name} href={hrefOf(e)} onPress={() => onOpen(e)}>
                  <Picture e={e} url={pictureOf(e)} size="band" />
                  <span className="ts-search-band__person-name">{e.name}</span>
                </Pressable>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {names.others.length > 0 ? (
        <ul className="ts-search-band__chips">
          {names.others.map((e) => {
            const count = e.sceneCount !== undefined && e.sceneCount > 0 ? e.sceneCount.toLocaleString() : null;
            return (
              <li key={e.kind + ":" + e.id} className="ts-search-band__chip-item">
                <Pressable className="ts-chip ts-search-band__chip" labelText={count === null ? e.name : e.name + ", " + entityLineOf(e)} href={hrefOf(e)}
                  onPress={() => onOpen(e)}>
                  <span className={"ts-icon ts-icon--" + KIND_ICON[e.kind] + " ts-chip__icon"} aria-hidden="true" />
                  <span className="ts-chip__label">{e.name}</span>
                  {count !== null ? <span className="ts-search-band__count">{count}</span> : null}
                </Pressable>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

/** The heading of the text matches under a top result ("Scenes": the app's scenes section, BrowseStrings.kindPlural). */
export function TextScenesHeading(): React.ReactElement {
  return <h2 className="ts-search-scenes-title">{resolveText(text("browseKindScenes"))}</h2>;
}

/** The heading of the top name's own scenes: "Scenes with X" (plain text; the name has its own link in the card). */
export function ScenesHeading(props: { readonly top: SearchEntity }): React.ReactElement {
  return <h2 className="ts-search-scenes-title" data-top-kind={props.top.kind}>{resolveText(text(topLineKey(props.top.kind), { name: props.top.name }))}</h2>;
}
