// IV-10 Overlay.tsx (C-IV06): the image viewer's glass overlay. A dim over the photo (a 5 px frost under a top-to-bottom tint; from 840 px
// wide a sideways dim in a 440 px pane at the END edge, LAID OVER the full-window photo, which does not move or shrink), the
// scrolling text (title, date, rating and O pill, the actions slot, chips and studio, details text, facts, file info), and the pinned
// round buttons: close (top start) and grid (top end, only when `onGrid` is given). It rises 24 px and fades in over 320 ms, out over
// 240 ms; reduced motion shows and hides it at once.
// Port of the app's image_overlay_glass.dart (_GlassFrame, _GlassDim, _GlassPane) and image_overlay.dart (the body). The overlay draws
// from props only: no reads, no writes of its own. What it can cause on the user's own Stash, on the user's explicit action only:
// a star press (`onRate`), a press on the O pill (`onAddO`), and, when the assembly passes them, the chip "x" (`onRemoveChip`).
// Escape is the assembly's: this file handles no key but Tab.
// Mount: <ViewerOverlay open=... card detail index total .../> inside the viewer layer (position: relative), and ONE <CounterPill/>
// beside it (CounterPill.tsx). Keep the overlay mounted while `open` is false until `onExited` fires (the close motion), then unmount.
import * as React from "react";
import type { OverlayHistory } from "../shell/api";
import { Dialog } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { Pressable, classes } from "../ui/Pressable";
import type { AppText } from "../ui/props";
import { resolveText, text } from "../ui/text";
import { formatBytes, formatDimensions, formatDurationLong } from "../feed/infoFormat";
import { reelsPartialDateText } from "../reels/dateText";
import { Chips, Section, chipTarget } from "./Chips";
import type { ChipEntity, ChipKind } from "./Chips";
import { Facts } from "./Facts";
import type { Fact } from "./Facts";
import { FileInfo } from "./FileInfo";
import { OverlayHead } from "./OverlayHead";
import { linkOut } from "./linkOut";
import type { ImageDetailView } from "./source";
import type { ImageCard } from "./pagedList";

export const OVERLAY_OPEN_MS = 320;
export const OVERLAY_CLOSE_MS = 240;
/** The wide-window rule of the prototype and the app's expanded window: the side pane from 840 px wide (and 480 px tall). */
export const OVERLAY_SIDE_PANE_QUERY = "(min-width: 840px) and (min-height: 480px)";

export interface ViewerOverlayProps {
  /** True: shown. False: plays the close motion, then calls `onExited` (at once under reduced motion). */
  readonly open: boolean;
  /** The current image's card (the list's) and, once read, its detail (date, code, details text, photographer, files, galleries). */
  readonly card: ImageCard;
  readonly detail: ImageDetailView | null;
  /** 0-based position and the list's size. */
  readonly index: number;
  readonly total: number;
  /** Force the layout; absent: the side pane when the window is 840 px wide and 480 px tall. */
  readonly sidePane?: boolean;
  /** False: stars and O pill are inert. Default true. */
  readonly writesEnabled?: boolean;
  readonly pausedMessage?: string | null;
  /** The counter pill is shown (default: total > 1): the text then scrolls clear of its zone. */
  readonly hasCounter?: boolean;
  /** The counter's zone height in px (default: the pill's height + 24 from iv-10.css; IV-13's line makes it taller). */
  readonly zoneHeight?: number;
  /** The action row of IV-12 (Rotate, Slideshow, Sort, More, Like), drawn under the rating row. */
  readonly actions?: React.ReactNode;
  /** The screen's one OverlayHistory, for the details window (rule B-BACK); absent only in the gallery. */
  readonly overlays?: OverlayHistory;
  /** The pinned close button (the back arrow): hide the overlay. */
  readonly onClose: () => void;
  /** A click on empty space: default `onClose`. */
  readonly onDismiss?: () => void;
  /** The pinned grid button; no button when absent (not a gallery's photo). */
  readonly onGrid?: () => void;
  /** Owner 2026-11-19 (items 2, 3): false draws neither pinned round button: the viewer's top bar holds the close button and the view
   *  chips and stays over the overlay. Default true (the overlay on its own, as the component gallery and its tests draw it). */
  readonly pins?: boolean;
  readonly onRate: (rating100: number | null) => void;
  readonly onAddO: () => void;
  readonly onOMenu: (anchor: HTMLElement | null) => void;
  /** The chip "x" (performers and tags): none shown when absent. The write is the assembly's (controller.setTags / setPerformers). */
  readonly onRemoveChip?: (kind: ChipKind, entity: ChipEntity) => void;
  /** The chip menu (Open, Remove) of IV-12. */
  readonly onChipMenu?: (kind: ChipKind, entity: ChipEntity, anchor: HTMLElement | null) => void;
  /** Leaving for another page. Default: linkOut(target) (close, wait for the backs, router.push). */
  readonly onOpenTarget?: (target: string) => void;
  /** Stash's address of "images by this photographer" (A25, still open): null or absent shows the name without a link. */
  readonly photographerTarget?: (name: string) => string | null;
  /** The close motion has played: unmount now. */
  readonly onExited?: () => void;
}

function reducedMotion(): boolean {
  try {
    return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/** The window's layout class, kept up to date with the window size. */
export function useSidePane(force?: boolean): boolean {
  const [wide, setWide] = React.useState<boolean>(() => {
    try { return typeof window !== "undefined" && window.matchMedia(OVERLAY_SIDE_PANE_QUERY).matches; } catch { return false; }
  });
  React.useEffect(() => {
    if (force !== undefined) return undefined;
    let mq: MediaQueryList;
    try { mq = window.matchMedia(OVERLAY_SIDE_PANE_QUERY); } catch { return undefined; }
    const on = (): void => setWide(mq.matches);
    on();
    if (mq.addEventListener) mq.addEventListener("change", on); else mq.addListener(on);
    return () => { if (mq.removeEventListener) mq.removeEventListener("change", on); else mq.removeListener(on); };
  }, [force]);
  return force !== undefined ? force : wide;
}

function dateTimeText(raw: string): string | null {
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  try {
    return new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(d).replace(/[  ]/g, " ");
  } catch {
    return null;
  }
}

type AppKey = Parameters<typeof text>[0];
/** An app text as a string; the table's own parameter types are checked where the text is built elsewhere. */
const t = (key: AppKey, params?: Record<string, string | number>): string =>
  resolveText(params === undefined ? (text as (k: AppKey) => AppText)(key) : (text as (k: AppKey, p: unknown) => AppText)(key, params));

export function ViewerOverlay(props: ViewerOverlayProps): React.ReactElement {
  const { open, card, detail, index, total, writesEnabled = true, onClose, onGrid, onExited } = props;
  const side = useSidePane(props.sidePane);
  const hasCounter = props.hasCounter ?? total > 1;
  const rootRef = React.useRef<HTMLDivElement>(null);
  const [entered, setEntered] = React.useState(false);
  const [detailsOpen, setDetailsOpen] = React.useState(false);
  const exitedRef = React.useRef(onExited);
  exitedRef.current = onExited;

  // The motion: `is-in` is added one frame after mounting so the transition plays; under reduced motion at once.
  React.useEffect(() => {
    if (open) {
      if (reducedMotion()) { setEntered(true); return undefined; }
      let f2 = 0;
      const f1 = window.requestAnimationFrame(() => { f2 = window.requestAnimationFrame(() => setEntered(true)); });
      return () => { window.cancelAnimationFrame(f1); window.cancelAnimationFrame(f2); };
    }
    setEntered(false);
    const timer = window.setTimeout(() => exitedRef.current?.(), reducedMotion() ? 0 : OVERLAY_CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, [open]);

  // Focus moves to the overlay when it opens, so the first Tab lands on the close button.
  React.useEffect(() => {
    if (open) rootRef.current?.focus({ preventScroll: true });
  }, [open]);

  const go = props.onOpenTarget ?? ((target: string): void => { void linkOut(target); });
  const onOpen = (kind: ChipKind, e: ChipEntity): void => go(chipTarget(kind, e.id));

  const df = detail?.files[0] ?? null;
  const title = (card.title ?? "").trim() !== "" ? (card.title as string) : (card.basename ?? "");
  const dateText = detail?.date ? reelsPartialDateText(detail.date) : null;
  const details = (detail?.details ?? "").trim();
  const photographer = (detail?.photographer ?? "").trim();
  const code = (detail?.code ?? "").trim();
  const photographerHref = photographer !== "" ? props.photographerTarget?.(photographer) ?? null : null;

  const facts: Fact[] = [];
  if (card.studio) { const s = card.studio; facts.push({ label: t("sceneFieldStudio"), value: s.name, onPress: () => go(chipTarget("studio", s.id)) }); }
  if (code !== "") facts.push({ label: t("sceneFieldCode"), value: code });
  if (photographer !== "") facts.push({ label: t("imageFieldPhotographer"), value: photographer, onPress: photographerHref ? () => go(photographerHref) : undefined });
  facts.push({ label: t("imageFieldPosition"), value: total > 0 ? t("imagePosition", { position: index + 1, total }) : String(index + 1), ltr: true });

  const w = df && df.width > 0 ? df.width : card.width ?? 0;
  const h = df && df.height > 0 ? df.height : card.height ?? 0;
  const seconds = df?.duration ?? card.duration;
  const size = df && df.size > 0 ? df.size : null;
  const sizeText = formatBytes(size);
  const resolution = formatDimensions(w, h);
  const duration = formatDurationLong(seconds);
  const added = dateTimeText(card.createdAt);
  const updated = dateTimeText(card.updatedAt);
  const rows: Fact[] = [];
  if (resolution) rows.push({ label: t("sceneFileResolution"), value: resolution });
  if (duration) rows.push({ label: t("sceneFileDuration"), value: duration });
  if (df) {
    if (df.format !== "") rows.push({ label: t("sceneFileFormat"), value: df.format });
    if (df.videoCodec) rows.push({ label: t("sceneFileVideoCodec"), value: df.videoCodec });
    if (df.audioCodec) rows.push({ label: t("sceneFileAudioCodec"), value: df.audioCodec });
    if (sizeText) rows.push({ label: t("sceneFileSize"), value: sizeText });
  }
  if (added) rows.push({ label: t("sceneFieldAdded"), value: added });
  if (updated) rows.push({ label: t("sceneFieldUpdated"), value: updated });
  rows.push({ label: t("entityId"), value: card.id });
  if (df && df.path !== "") rows.push({ label: t("sceneFilePath"), value: df.path });
  const summary = [t("sceneSectionFiles"), df && df.format !== "" ? df.format : "", sizeText ?? ""].filter((x) => x !== "").join(" · ");

  const galleries: ChipEntity[] = (detail?.galleries ?? []).map((g) => ({ id: g.id, name: (g.title ?? "").trim() !== "" ? (g.title as string) : g.fallbackName ?? g.id }));

  // A click on empty space dismisses (the app's outermost tap: the innermost tap wins, so a control keeps its own); a drag that selected text does not.
  const onRootClick = (e: React.MouseEvent<HTMLDivElement>): void => {
    if (!open) return;
    const target = e.target as Element | null;
    if (target && target.closest("button, a, input, [role=\"radio\"], [role=\"radiogroup\"], [data-ivo-keep]")) return;
    let selected = "";
    try { selected = window.getSelection()?.toString() ?? ""; } catch { /* no selection API */ }
    if (selected !== "") return;
    (props.onDismiss ?? onClose)();
  };

  const style = props.zoneHeight !== undefined ? ({ "--iv-zone": String(props.zoneHeight) + "px" } as React.CSSProperties) : undefined;
  return (
    <>
      <div
        ref={rootRef}
        className={classes("ts-ivo", "ts-on-media", side ? "is-side" : "is-full", hasCounter ? "has-counter" : "", entered && open ? "is-in" : "", open ? "" : "is-out is-leaving")}
        data-component="C-IV06"
        data-open={open ? "true" : "false"}
        style={style}
        tabIndex={-1}
        role="region"
        aria-label={t("sceneSectionDetails")}
        onClick={onRootClick}
      >
        <div className="ts-ivo__dim" data-ivo-dim="" />
        {props.pins === false ? null : (
          <Pressable className="ts-ivo__pin is-close" labelText={t("imageDetailsClose")} onPress={onClose} attrs={{ "data-ivo-close": "" }}>
            <Icon name="arrow-back" />
          </Pressable>
        )}
        {onGrid && props.pins !== false ? (
          <Pressable className="ts-ivo__pin is-grid" labelText={t("imageShowGrid")} onPress={onGrid} attrs={{ "data-ivo-grid": "" }}>
            <span className="ts-icon ts-icon--iv-grid" aria-hidden="true" />
          </Pressable>
        ) : null}
        <div className="ts-ivo__sheet" data-ivo-sheet="">
          <div className="ts-ivo__content" data-ivo-content="">
            <OverlayHead
              title={title}
              dateText={dateText}
              rating100={card.rating100}
              oCount={card.oCounter}
              writesEnabled={writesEnabled}
              pausedMessage={props.pausedMessage}
              onRate={props.onRate}
              onAddO={props.onAddO}
              onOMenu={props.onOMenu}
              imageId={card.id}
              onOpenTarget={go}
            />
            {props.actions ? <div className="ts-ivo__slot" data-ivo-actions-slot="">{props.actions}</div> : null}
            <Chips
              performers={card.performers.map((p) => ({ id: p.id, name: p.name, imageUrl: p.imageUrl }))}
              studio={card.studio ? { id: card.studio.id, name: card.studio.name, imageUrl: card.studio.imageUrl } : null}
              tags={card.tags.map((x) => ({ id: x.id, name: x.name, imageUrl: x.imageUrl }))}
              galleries={galleries}
              onOpen={onOpen}
              onRemove={writesEnabled ? props.onRemoveChip : undefined}
              onMenu={props.onChipMenu}
            />
            {details !== "" ? (
              <Section title={t("sceneSectionAbout")} id="about">
                <button type="button" className="ts-ivo__about" data-ivo-about="" onClick={() => setDetailsOpen(true)}>
                  <span className="ts-ivo__about-text">{details}</span>
                </button>
              </Section>
            ) : null}
            <Section title={t("sceneSectionDetails")} id="details">
              <Facts facts={facts} id="details" />
            </Section>
            <FileInfo key={card.id} summary={summary} rows={rows} />
          </div>
        </div>
      </div>
      {details !== "" ? (
        <Dialog
          open={detailsOpen}
          title={text("sceneSectionAbout")}
          body={<p className="ts-ivo__window-text" data-ivo-details-window="">{details}</p>}
          confirm={{ text: text("imageGridClose"), onConfirm: () => setDetailsOpen(false) }}
          overlays={props.overlays}
          onDismiss={() => setDetailsOpen(false)}
        />
      ) : null}
    </>
  );
}
