// IV-10 Chips.tsx (C-IV08): the overlay's performer, tag and gallery chips and the studio line, with their section labels.
// Port of the app's image_overlay.dart:183-243 (chips and the studio line) and image_overlay_identity.dart:27-180 (the person chip with a
// 24 px portrait inside the same 34 px glass pill, the studio line with its 24 px logo on a light tile or the studio icon).
// A press on a chip or the studio calls `onOpen(kind, entity)`; the overlay turns it into a link-out through linkOut.ts (the viewer
// closes first, then Stash's page opens: IV-F04). The "x" of a performer or tag chip (shown on hover and focus) and the chip menu
// (right-click, Menu key, Shift + F10) call `onRemove` / `onMenu`: they only ask; the write (setTags / setPerformers) is the assembly's.
// No dark box behind text: the glass pill is the app's chip, the text carries the app's shadow (iv-10.css).
import * as React from "react";
import { Pressable, classes } from "../ui/Pressable";
import { Icon } from "../ui/Icon";
import { resolveText, text } from "../ui/text";
import { PLUGIN_GALLERY_PAGE } from "./flag";

export type ChipKind = "performer" | "tag" | "gallery" | "studio";

/** What a chip shows: the id and name Stash sent, and the picture address when it has one. */
export interface ChipEntity {
  readonly id: string;
  readonly name: string;
  readonly imageUrl?: string | null;
}

/** Stash's page (or the plugin's) for an entity: the router path linkOut() pushes. A performer opens on the Images tab (IV-F04). */
export function chipTarget(kind: ChipKind, id: string): string {
  const e = encodeURIComponent(id);
  switch (kind) {
    case "performer": return "/performers/" + e + "/images";
    case "tag": return "/tags/" + e;
    case "studio": return "/studios/" + e;
    default: return (PLUGIN_GALLERY_PAGE ? "/plugins/toasty/gallery/" : "/galleries/") + e;
  }
}

/** The real link of a chip: its chipTarget under the page's base (a middle or Ctrl click opens a new tab; a plain click is linkOut's, the viewer closes first). */
export function chipHref(kind: ChipKind, id: string): string {
  const u = new URL(chipTarget(kind, id).replace(/^\//, ""), document.baseURI);
  return u.pathname + u.search + u.hash;
}

/** A heading over a group, as the app's `label` (muted, 600, letter-spaced). */
export function Section(props: { readonly title: string; readonly id?: string; readonly children?: React.ReactNode }): React.ReactElement {
  return (
    <section className="ts-ivo__sec" aria-label={props.title} data-ivo-section={props.id}>
      <h3 className="ts-ivo__label">{props.title}</h3>
      {props.children}
    </section>
  );
}

export interface ChipHandlers {
  readonly onOpen: (kind: ChipKind, entity: ChipEntity) => void;
  /** Shows the "x" on performer and tag chips; absent (writes off) shows none. */
  readonly onRemove?: (kind: ChipKind, entity: ChipEntity) => void;
  /** Right-click, Menu key and Shift + F10 (the chip menu, C-IV13: Open, Remove): the opener is the anchor. */
  readonly onMenu?: (kind: ChipKind, entity: ChipEntity, anchor: HTMLElement | null) => void;
}

const ICON = { performer: "person", tag: "tag", gallery: "photo-library", studio: "studio" } as const;

function Portrait(props: { readonly url: string }): React.ReactElement {
  const [failed, setFailed] = React.useState(false);
  // The loading look stays while it loads and after any failure: never initials, never a glyph (D150).
  return (
    <span className="ts-ivo__portrait" data-ivo-portrait="">
      {failed ? null : <img src={props.url} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />}
    </span>
  );
}

export function Chip(props: { readonly kind: ChipKind; readonly entity: ChipEntity } & ChipHandlers): React.ReactElement {
  const { kind, entity, onOpen, onRemove, onMenu } = props;
  const ref = React.useRef<HTMLSpanElement>(null);
  const portrait = kind === "performer" && typeof entity.imageUrl === "string" && entity.imageUrl !== "";
  const removable = onRemove !== undefined && (kind === "performer" || kind === "tag");
  return (
    <span ref={ref} className={classes("ts-ivo__chip", portrait ? "has-portrait" : "", removable ? "has-x" : "")} data-ivo-chip={kind}>
      <Pressable
        className="ts-ivo__chip-main"
        labelText={entity.name}
        href={chipHref(kind, entity.id)}
        onPress={() => onOpen(kind, entity)}
        onMenu={onMenu ? () => onMenu(kind, entity, ref.current) : undefined}
      >
        {portrait ? <Portrait url={entity.imageUrl as string} /> : <Icon name={ICON[kind]} size="xs" />}
        <span className="ts-ivo__chip-name">{entity.name}</span>
      </Pressable>
      {removable ? (
        <Pressable className="ts-ivo__chip-x" labelText={resolveText(text("imageRemove")) + " " + entity.name} onPress={() => onRemove?.(kind, entity)}>
          <Icon name="close" size="xs" />
        </Pressable>
      ) : null}
    </span>
  );
}

/** The studio under the performers: its 24 px logo on a light tile (the studio icon when it has none) and the name. */
export function StudioLine(props: { readonly studio: ChipEntity; readonly onOpen: (kind: ChipKind, entity: ChipEntity) => void }): React.ReactElement {
  const { studio, onOpen } = props;
  const [failed, setFailed] = React.useState(false);
  const logo = typeof studio.imageUrl === "string" && studio.imageUrl !== "" && !failed ? studio.imageUrl : null;
  return (
    <Pressable className="ts-ivo__studio" labelText={studio.name} href={chipHref("studio", studio.id)} onPress={() => onOpen("studio", studio)} attrs={{ "data-ivo-studio": "" }}>
      <span className={classes("ts-ivo__logo", logo ? "has-img" : "")}>
        {logo ? <img src={logo} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} /> : <Icon name="studio" size="xs" />}
      </span>
      <span className="ts-ivo__chip-name">{studio.name}</span>
    </Pressable>
  );
}

export interface ChipsProps extends ChipHandlers {
  readonly performers: ReadonlyArray<ChipEntity>;
  readonly studio: ChipEntity | null;
  readonly tags: ReadonlyArray<ChipEntity>;
  readonly galleries: ReadonlyArray<ChipEntity>;
}

/** Performers, the studio line, tags, galleries: each group only when it has something (image_overlay.dart:358-385). */
export function Chips(props: ChipsProps): React.ReactElement {
  const { performers, studio, tags, galleries, ...handlers } = props;
  const group = (id: string, title: string, kind: ChipKind, items: ReadonlyArray<ChipEntity>): React.ReactNode =>
    items.length === 0 ? null : (
      <Section title={title} id={id}>
        <div className="ts-ivo__chips" data-ivo-chips={id}>
          {items.map((e) => <Chip key={kind + ":" + e.id} kind={kind} entity={e} {...handlers} />)}
        </div>
      </Section>
    );
  return (
    <>
      {group("performers", resolveText(text("sceneSectionPerformers")), "performer", performers)}
      {studio ? <div className="ts-ivo__studio-row" data-ivo-section="studio"><StudioLine studio={studio} onOpen={handlers.onOpen} /></div> : null}
      {group("tags", resolveText(text("sceneSectionTags")), "tag", tags)}
      {group("galleries", resolveText(text("sceneSectionGalleries")), "gallery", galleries)}
    </>
  );
}
