// RL-10: the Reels details sheet (C-R20 to C-R27): header, action row, rating, performers, studio, tags and the markers
// list of the reel that is playing. Two forms (ReelsDetailsProps.form):
//  - "panel": the desktop form's panel on the column's inner side (design 3 decision 5; it pushes the room or covers it, stageFit.ts). Not modal: no scrim, no
//    focus trap, a visible close button (X); Escape inside it closes it. It is drawn only while open and while it slides out.
//  - "overlay": in the phone form (a window under 792 px wide or a room under 348 px high), the kit's tall Sheet (src/ui/Sheet.tsx): scrim, Escape, the X, a click on the scrim,
//    Back through the page's OverlayHistory (given as `overlays`), focus in when it opens and back to the opener when it closes.
// Data and handlers come in as props (ReelsDetailsProps, src/ui/props.ts). The inputs the interface lacks are the local
// extras below (ReelsDetailsExtras): the link addresses, the "Open in player" click, the gallery's pictures.
// Behavior and order: features/reels/ui/reels_details_sheet.dart (line numbers in the comments).
// Styles: src/ui/reels/rl-10.css (a screens style; the prototype's components/reel-details.css, with the page form left out).
import * as React from "react";
import type { PinnedState, ReelsDetailsProps, SheetProps } from "../ui/props";
import { Sheet } from "../ui/Sheet";
import { IconButton } from "../ui/IconButton";
import { Icon } from "../ui/Icon";
import { Pressable, classes } from "../ui/Pressable";
import { LikeButton } from "../ui/LikeButton";
import { Rating } from "../ui/Rating";
import { Chip } from "../ui/Chip";
import { resolveText, text } from "../ui/text";
import { stashHref } from "../home/itemOpen";
import { useHistory } from "react-router-dom";
import { WATCH_LIST, routerPathOf, watchHrefOfSceneHref } from "../watch/address";
import { watchOpenState } from "../watch/shape";
import type { WatchSize } from "../watch/shape";
import { formatReelsTime } from "./progress";

/** The three kinds of link the details carry (performers, the studio, tags). */
export type DetailsLinkKind = "performer" | "studio" | "tag";

/** Inputs the interface file (ReelsDetailsProps) does not have. All optional: without them the component still works. */
export interface ReelsDetailsExtras {
  /** A plain click on "Open in player" (app: reels_details_sheet.dart _actions calls onOpenPlayer). The assembly closes the
   *  panel or overlay and opens the full player at the current position. Absent: the link's address is followed. */
  readonly onOpenInPlayer?: () => void;
  /** The scene's file size, handed to the watch page in the router state so it loads in the right form at once (W-12); absent: unknown. */
  readonly openSize?: WatchSize | null;
  /** The address of a performer, studio or tag (Stash's own page). Absent: stashHref, the Feed's rule (src/feed/index.tsx). */
  readonly hrefOf?: (kind: DetailsLinkKind, id: string) => string;
  /** The screen's one OverlayHistory (overlay form): Back and Escape close the top one (rule B-BACK). Absent in the gallery. */
  readonly overlays?: SheetProps["overlays"];
  /** Gallery only: draw the overlay as a static picture (no focus handling, scroll lock or history entry). */
  readonly staticView?: boolean;
  /** Gallery only: pins the look of the X (hover, focus). */
  readonly closePin?: PinnedState;
  /** Gallery only: pins the look of the rows, chips and markers (hover, focus, pressed). */
  readonly rowPin?: PinnedState;
}

/** The rating shown beside the stars (scene_rating.dart: the number sits next to the stars). The server's value / 20. */
function ratingNumber(rating100: number): string {
  return String(Math.round((rating100 / 20) * 100) / 100);
}

/** The sheet title and subtitle: the scene's (content), else the app's "Scene details" (reels_details_sheet.dart 59-80). */
export interface DetailsHeaderProps {
  readonly title: string;
  readonly subtitle?: string;
  readonly onClose: () => void;
  readonly closePin?: PinnedState;
}

/** C-R21: display title, the "duration · height · plays · date" line, and the X (reels_details_sheet.dart 86-93, 141). */
export function DetailsHeader(props: DetailsHeaderProps): React.ReactElement {
  const { title, subtitle, onClose, closePin } = props;
  return (
    <header className="ts-sheet__header" data-component="C-R21">
      <div className="ts-sheet__titles">
        <div className="ts-sheet__title" role="heading" aria-level={2}>{title}</div>
        {subtitle ? <p className="ts-sheet__subtitle">{subtitle}</p> : null}
      </div>
      <IconButton icon="close" label={text("reelsClose")} onPress={onClose} pin={closePin} />
    </header>
  );
}

export interface DetailsActionsProps {
  readonly liked: boolean;
  readonly openHref: string;
  readonly openSize?: WatchSize | null;
  readonly onLike: (liked: boolean) => void;
  readonly onOpenInPlayer?: () => void;
  readonly pin?: PinnedState;
}

/** C-R22: the Like pill ("Like" / "Liked", a heart) and the "Open in player" pill (reels_details_sheet.dart 153-183). */
export function DetailsActions(props: DetailsActionsProps): React.ReactElement {
  const { liked, openHref, openSize, onLike, onOpenInPlayer, pin } = props;
  // WATCH-01: the pill opens the plugin's watch page (the scene's address the host gives is turned into it; `t` stays).
  const history = useHistory();
  const watch = watchHrefOfSceneHref(openHref, WATCH_LIST.reels);
  const press = watch !== null && history ? () => history.push(routerPathOf(watch), watchOpenState(null, openSize)) : onOpenInPlayer ? () => onOpenInPlayer() : undefined;
  return (
    <div className="ts-rd-actions">
      <LikeButton look="pill" componentId="C-R22" liked={liked} onToggle={onLike} pin={pin} />
      <Pressable className="ts-like--pill" componentId="C-R22" href={watch ?? openHref} onPress={press} pin={pin}>
        <Icon name="open-full" />
        <span>{resolveText(text("feedOpenPlayer"))}</span>
      </Pressable>
    </div>
  );
}

/** C-R23: the read-only stars and the number beside them. Draws nothing for a rating of 0 or less (line 192-196 and the
 *  "Fork: only a positive rating" rule at line 127 of ReelsInfoOverlay.kt, as the app's _content). */
export function DetailsRating(props: { readonly rating100: number | null }): React.ReactElement | null {
  const { rating100 } = props;
  if (rating100 === null || rating100 <= 0) return null;
  return (
    <div className="ts-rd-rating">
      <Rating value100={rating100} />
      <span className="ts-rd-rating__value">{ratingNumber(rating100)}</span>
    </div>
  );
}

/** An upper-case section label with its rows under it (ReelsSheetSection, reels_sheets.dart 360-380). */
export function DetailsSection(props: { readonly label: string; readonly children: React.ReactNode }): React.ReactElement {
  return (
    <div className="ts-rd-section">
      <h3 className="ts-section-label">{props.label}</h3>
      {props.children}
    </div>
  );
}

export interface DetailsLinkRowsProps {
  readonly rows: ReadonlyArray<{ readonly id: string; readonly name: string }>;
  readonly kind: "performer" | "studio";
  readonly hrefOf: (kind: DetailsLinkKind, id: string) => string;
  readonly onNavigate: (kind: DetailsLinkKind, id: string) => void;
  readonly rowPin?: PinnedState;
}

/** C-R24 (performers, with the 32 dp avatar) and C-R25 (the studio, no avatar): a link row with "View" and a chevron.
 *  App: reels_details_sheet.dart _linkRow (276-310) and _Avatar (358-373): the avatar is a 32 dp circle with a person icon
 *  for every performer (the app never draws a picture here). */
export function DetailsLinkRows(props: DetailsLinkRowsProps): React.ReactElement {
  const { rows, kind, hrefOf, onNavigate, rowPin } = props;
  const componentId = kind === "performer" ? "C-R24" : "C-R25";
  const view = resolveText(text("reelsView"));
  return (
    <React.Fragment>
      {rows.map((r) => (
        <Pressable key={r.id} className="ts-rd-row" componentId={componentId} href={hrefOf(kind, r.id)} onPress={() => onNavigate(kind, r.id)} pin={rowPin}>
          {kind === "performer" ? (
            <span className="ts-avatar ts-avatar--md ts-rd-avatar" aria-hidden="true">
              <Icon name="person" />
            </span>
          ) : null}
          <span className="ts-rd-row__name">{r.name}</span>
          <span className="ts-rd-row__view">{view}</span>
          <Icon name="chevron-right" />
        </Pressable>
      ))}
    </React.Fragment>
  );
}

export interface DetailsTagsProps {
  readonly tags: ReadonlyArray<{ readonly id: string; readonly name: string }>;
  readonly hrefOf: (kind: DetailsLinkKind, id: string) => string;
  readonly onNavigate: (kind: DetailsLinkKind, id: string) => void;
  readonly rowPin?: PinnedState;
}

/** C-R26: the tag chips (square, 6 dp corners; reels_details_sheet.dart 221-238, reels_sheets.dart 438). */
export function DetailsTags(props: DetailsTagsProps): React.ReactElement {
  const { tags, hrefOf, onNavigate, rowPin } = props;
  return (
    <div className="ts-rd-chips ts-chip-row ts-chip-row--wrap">
      {tags.map((t) => (
        <Chip key={t.id} componentId="C-R26" label={t.name} href={hrefOf("tag", t.id)} onPress={() => onNavigate("tag", t.id)} pin={rowPin} />
      ))}
    </div>
  );
}

export interface DetailsMarkerItem {
  readonly seconds: number;
  /** The marker's name as the assembly gives it: the title, or the primary tag's name when the title is empty (app line 311-313). */
  readonly title: string;
}

export interface DetailsMarkersProps {
  readonly markers: ReadonlyArray<DetailsMarkerItem>;
  readonly expanded: boolean;
  readonly onToggle: (expanded: boolean) => void;
  readonly onSeekToMarker: (seconds: number) => void;
  readonly rowPin?: PinnedState;
}

/** C-R27: "Markers (n)" with a chevron; open, one row per marker (time in tabular figures, then the name). A marker click
 *  seeks; the closing is the controller's (reels_screen_chrome.dart 508-509). App: reels_details_sheet.dart 239-271, 311-335. */
export function DetailsMarkers(props: DetailsMarkersProps): React.ReactElement | null {
  const { markers, expanded, onToggle, onSeekToMarker, rowPin } = props;
  if (markers.length === 0) return null;
  return (
    <div className={classes("ts-rd-markers", expanded && "is-open")} data-component="C-R27">
      <Pressable className="ts-rd-markers__toggle" pin={rowPin} attrs={{ "aria-expanded": String(expanded) }} onPress={() => onToggle(!expanded)}>
        <span className="ts-rd-markers__label">{resolveText(text("reelsMarkers", { count: markers.length }))}</span>
        <span className="ts-rd-markers__chev">
          <Icon name="expand-more" />
        </span>
      </Pressable>
      {expanded ? (
        <div className="ts-rd-markers__list">
          {markers.map((m, i) => {
            const time = formatReelsTime(Math.round(m.seconds * 1000));
            return (
              <Pressable
                key={String(m.seconds) + ":" + String(i)}
                className="ts-rd-marker"
                pin={rowPin}
                labelText={resolveText(text("reelsMarkerRow", { time, title: m.title }))}
                onPress={() => onSeekToMarker(m.seconds)}
              >
                <span className="ts-rd-marker__time">{time}</span>
                <span className="ts-rd-marker__name">{m.title}</span>
              </Pressable>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

/** C-R20 loading: the skeleton in its final shape, 3 action pills and two sections of two rows (reels_details_sheet.dart 99-133). */
export function DetailsSkeleton(): React.ReactElement {
  const row = (
    <div className="ts-rd-skel__row">
      <i className="ts-skeleton ts-skeleton--circle ts-rd-skel__dot" />
      <i className="ts-skeleton ts-rd-skel__line" />
    </div>
  );
  return (
    <div className="ts-rd-skel" aria-busy="true" role="status" aria-label={resolveText(text("reelsLoading"))}>
      <div className="ts-rd-skel__pills">
        <i className="ts-skeleton ts-rd-skel__pill" />
        <i className="ts-skeleton ts-rd-skel__pill" />
        <i className="ts-skeleton ts-rd-skel__pill" />
      </div>
      {[0, 1].map((s) => (
        <React.Fragment key={s}>
          <i className="ts-skeleton ts-rd-skel__label" />
          {row}
          {row}
        </React.Fragment>
      ))}
    </div>
  );
}

/** C-R20 "info missing": the app's message in place of the rows (reels_details_sheet.dart 71-80). */
export function DetailsMissing(): React.ReactElement {
  return <p className="ts-rd-empty">{resolveText(text("reelsInfoMissing"))}</p>;
}

export interface DetailsContentProps {
  readonly liked: boolean;
  readonly rating100: number | null;
  readonly performers: ReelsDetailsProps["performers"];
  readonly studio: ReelsDetailsProps["studio"];
  readonly tags: ReelsDetailsProps["tags"];
  readonly markers: ReelsDetailsProps["markers"];
  readonly markersExpanded: boolean;
  readonly openInPlayerHref: string;
  readonly openSize?: WatchSize | null;
  readonly onLike: (liked: boolean) => void;
  readonly onNavigate: (kind: DetailsLinkKind, id: string) => void;
  readonly onSeekToMarker: (seconds: number) => void;
  readonly onToggleMarkers: (expanded: boolean) => void;
  readonly onOpenInPlayer?: () => void;
  readonly hrefOf: (kind: DetailsLinkKind, id: string) => string;
  readonly rowPin?: PinnedState;
}

/** The content of a loaded reel, in the app's order: actions, rating (only above 0), performers, studio, tags, markers. */
export function DetailsContent(props: DetailsContentProps): React.ReactElement {
  const p = props;
  const labels = {
    rating: resolveText(text("reelsRatingSection")),
    performers: resolveText(text("reelsPerformers")),
    studio: resolveText(text("reelsStudio")),
    tags: resolveText(text("reelsTags")),
  };
  return (
    <React.Fragment>
      <DetailsActions liked={p.liked} openHref={p.openInPlayerHref} openSize={p.openSize} onLike={p.onLike} onOpenInPlayer={p.onOpenInPlayer} pin={p.rowPin} />
      {p.rating100 !== null && p.rating100 > 0 ? (
        <DetailsSection label={labels.rating}>
          <DetailsRating rating100={p.rating100} />
        </DetailsSection>
      ) : null}
      {p.performers.length > 0 ? (
        <DetailsSection label={labels.performers}>
          <DetailsLinkRows rows={p.performers} kind="performer" hrefOf={p.hrefOf} onNavigate={p.onNavigate} rowPin={p.rowPin} />
        </DetailsSection>
      ) : null}
      {p.studio !== null ? (
        <DetailsSection label={labels.studio}>
          <DetailsLinkRows rows={[p.studio]} kind="studio" hrefOf={p.hrefOf} onNavigate={p.onNavigate} rowPin={p.rowPin} />
        </DetailsSection>
      ) : null}
      {p.tags.length > 0 ? (
        <DetailsSection label={labels.tags}>
          <DetailsTags tags={p.tags} hrefOf={p.hrefOf} onNavigate={p.onNavigate} rowPin={p.rowPin} />
        </DetailsSection>
      ) : null}
      <DetailsMarkers markers={p.markers} expanded={p.markersExpanded} onToggle={p.onToggleMarkers} onSeekToMarker={p.onSeekToMarker} rowPin={p.rowPin} />
    </React.Fragment>
  );
}

/** The body under the header: skeleton, message, or content, by `state`. */
function DetailsBody(props: ReelsDetailsProps & ReelsDetailsExtras & { readonly hrefOf: (kind: DetailsLinkKind, id: string) => string }): React.ReactElement {
  if (props.state === "loading") return <DetailsSkeleton />;
  if (props.state === "missing") return <DetailsMissing />;
  return (
    <DetailsContent
      liked={props.liked}
      rating100={props.rating100}
      performers={props.performers}
      studio={props.studio}
      tags={props.tags}
      markers={props.markers}
      markersExpanded={props.markersExpanded}
      openInPlayerHref={props.openInPlayerHref}
      openSize={props.openSize}
      onLike={props.onLike}
      onNavigate={props.onNavigate}
      onSeekToMarker={props.onSeekToMarker}
      onToggleMarkers={props.onToggleMarkers}
      onOpenInPlayer={props.onOpenInPlayer}
      hrefOf={props.hrefOf}
      rowPin={props.rowPin}
    />
  );
}

/** The beside panel's element id: the rail's details button points at it (aria-controls). */
export const REELS_DETAILS_PANEL_ID = "ts-reels-details";

/** How long a closed panel stays drawn so it can slide out: the longest the CSS uses (the page slide's 400 ms, --ts-dur-pop,
 *  while pages are sliding; else 280 ms, --ts-dur-sheet) plus a little. Reduced motion: it goes at once. */
const PANEL_LEAVE_MS = 450;

function reducedMotionNow(): boolean {
  try {
    return typeof window !== "undefined" && !!window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/** The beside panel's shell (B2): the section slides in and out by its width (CSS, rl-10.css: width, margin and opacity over
 *  --ts-dur-sheet on --ts-ease-sheet) while the frame, a flex neighbour, narrows and widens with it in the same frames. The
 *  section is drawn while open and while it slides out ("leaving"); a panel that is open when drawn first is not animated.
 *  Escape inside it closes it (B18 point 4; the layers above it, a window or a menu, take their own Escape first: their key
 *  events do not pass through this section). */
function DetailsPanel(props: { readonly open: boolean; readonly heading: string; readonly onClose: () => void; readonly children: React.ReactNode }): React.ReactElement | null {
  const { open, heading, onClose, children } = props;
  // (the slide is one animated value on the stage, --rl-p; see rl-10.css and reels-desktop/rl-04.css)
  // "shown": drawn open; "arriving": drawn closed for one frame so the opening slides; "leaving": sliding out; "gone": not drawn
  const [phase, setPhase] = React.useState<"shown" | "arriving" | "leaving" | "gone">(open ? "shown" : "gone");
  const ref = React.useRef<HTMLElement | null>(null);
  React.useLayoutEffect(() => {
    if (open) {
      if (phase === "gone" || phase === "leaving") setPhase(reducedMotionNow() ? "shown" : "arriving");
    } else if (phase === "shown" || phase === "arriving") {
      setPhase(reducedMotionNow() ? "gone" : "leaving");
    }
  }, [open, phase]);
  React.useLayoutEffect(() => {
    if (phase !== "arriving") return;
    if (ref.current !== null) void ref.current.getBoundingClientRect(); // style flush: the closed look is computed before is-open arrives
    setPhase("shown");
  }, [phase]);
  React.useEffect(() => {
    if (phase !== "leaving") return undefined;
    const id = window.setTimeout(() => setPhase("gone"), PANEL_LEAVE_MS);
    return () => window.clearTimeout(id);
  }, [phase]);
  if (phase === "gone") return null;
  const isOpen = open && phase === "shown";
  return (
    <section
      ref={ref}
      className={classes("ts-sheet ts-sheet--tall", isOpen && "is-open")}
      id={REELS_DETAILS_PANEL_ID}
      data-component="C-R20"
      role="dialog"
      aria-label={heading}
      aria-hidden={isOpen ? undefined : true}
      {...(isOpen ? {} : ({ inert: "" } as Record<string, string>))}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented && isOpen) {
          e.preventDefault();
          onClose();
        }
      }}
    >
      {children}
    </section>
  );
}

const defaultHrefOf = (kind: DetailsLinkKind, id: string): string => stashHref(kind, id);

/** C-R20: the details sheet. `form` "panel" draws the beside panel (nothing while closed); "overlay" draws the kit's Sheet. */
export function ReelsDetails(props: ReelsDetailsProps & ReelsDetailsExtras): React.ReactElement | null {
  const { form, open, state, closePin, staticView, overlays, onClose } = props;
  const content = state === "content";
  // Loading and "info missing" show the app's title, with no subtitle (reels_details_sheet.dart 59-80).
  const heading = content ? props.title : resolveText(text("reelsDetails"));
  const subtitle = content ? props.subtitle : undefined;
  const hrefOf = props.hrefOf ?? defaultHrefOf;
  const body = <DetailsBody {...props} hrefOf={hrefOf} />;
  if (form === "panel") {
    return (
      <DetailsPanel open={open} heading={heading} onClose={onClose}>
        <DetailsHeader title={heading} subtitle={subtitle} onClose={onClose} closePin={closePin} />
        <div className="ts-sheet__body">{body}</div>
      </DetailsPanel>
    );
  }
  return (
    <Sheet open={open} title={heading} subtitle={subtitle} tall componentId="C-R20" onDismiss={onClose} overlays={overlays} staticView={staticView} closePin={closePin}>
      {body}
    </Sheet>
  );
}
