// HM-07: Home's card "⋮" menus (C-H39), the For you quick window's opener on the For you chip (C-H42) and the card menus'
// toast keys (C-H38; the toasts are shown by the For you feedback actions, see the table in the hand-back).
//
// Wiring only: the rows come from the shared kit (src/ui/cardMenus.ts) with the app's texts and icon names. The order is
// the app's (features/browse/ui/card_menu.dart showCardMenu): the For you rows, then the kind's own rows, Details last.
// Right-click (C-W03) uses withOpenInNewTab. No module state, no data reads: everything comes in through the parameters.
// Type-only imports are erased, so this file adds nothing to the bundle of a page that is not ours.
import type { ForYouQuickWindowConnectedProps } from "../foryou/QuickWindow";
import type { FavoriteState } from "../ui/cardMenus";
import { entityCardMenuItems, galleryCardMenuItems, imageCardMenuItems, sceneCardMenuItems, withOpenInNewTab } from "../ui/cardMenus";
import { oPlusRow } from "./oPlus";
import type { MenuItemSpec, ToastHost } from "../ui/props";
import { text, webText } from "../ui/text";
import type { BrowseItem, ItemOpenTarget } from "./api";
import { itemHref, itemOpenTarget, stashHref } from "./itemOpen";
import { routeUrl } from "../shell/routes";
import { PLUGIN_GALLERY_PAGE } from "../viewer/flag";

/** The For you card actions, from src/foryou/cardFeedback.ts (another agent writes it; this file does not import it).
 *  Each may be absent: its row is then not in the menu. */
export interface HomeCardFeedback {
  readonly more?: (item: BrowseItem) => void;
  readonly less?: (item: BrowseItem) => void;
  readonly never?: (item: BrowseItem) => void;
}

/** The Favorite state of an entity card (performer, studio, tag), or undefined when the card has no favorite to show.
 *  Local type: no interface file has a favorite yet (cardMenus.ts FavoriteState is the row's shape). */
export type HomeFavorite = (item: BrowseItem) => FavoriteState | undefined;

/** Everything a Home card menu needs. */
export interface HomeMenuDeps {
  /** Opens a target: Details and Open (itemOpenTarget with origin "home"), Go to gallery (a gallery lightbox). */
  readonly navigate: (target: ItemOpenTarget) => void;
  /** The For you actions. Without it no For you row shows. */
  readonly feedback?: HomeCardFeedback;
  /** For you on: the For you rows of scene and gallery cards show (and the Never row of entity cards). */
  readonly forYou: boolean;
  /** The Favorite row of performer, studio and tag cards. Without it that row does not show. */
  readonly favorite?: HomeFavorite;
  /** An entity card (performer, studio, tag) already on the Never show list: its row then reads "Show in For you again"
   *  (card_menu_kinds.dart:152-167, `hidden ? forYouShowAgainMenu : forYouNeverWindowTitle`). Absent: never hidden. */
  readonly neverHidden?: (item: BrowseItem) => boolean;
  /** Where the card sits (a WATCH_LIST value of src/watch/address.ts). The right-click "Open in new tab" link of a scene
   *  carries it, as the card's own link does. Absent = the link has no list. */
  readonly watchList?: string | null;
  /** True while the plugin is offline: the "Save to" row is then drawn greyed (the app's card_menu.dart). Absent = online. */
  readonly offline?: () => boolean;
  /** A video of a list to play (the search results): the first row of its menu, "Play from here". Absent = no row. */
  readonly playFromHere?: () => void;
}

/** A card has a "Never show" row only when it has a performer, a studio or a tag (ForYouCardFeedback.choicesOf). */
function canNever(item: BrowseItem): boolean {
  if (item.kind !== "scene" && item.kind !== "gallery") return false;
  const c = item.card;
  return c.performers.length > 0 || c.studio !== null || c.tags.length > 0;
}

/** Joins groups of rows with a divider before the first row of each later non-empty group (the app's group dividers). */
function joinGroups(groups: ReadonlyArray<ReadonlyArray<MenuItemSpec>>): MenuItemSpec[] {
  const out: MenuItemSpec[] = [];
  for (const g of groups) {
    g.forEach((row, i) => out.push(i === 0 && out.length > 0 ? { ...row, dividerBefore: true } : row));
  }
  return out;
}

/** The For you rows of a scene or gallery card, in the app's order: More like this, Less like this, Never show. */
function forYouRows(item: BrowseItem, d: HomeMenuDeps): MenuItemSpec[] {
  const more = d.feedback?.more;
  const less = d.feedback?.less;
  const never = d.feedback?.never;
  const rows: MenuItemSpec[] = [];
  if (more) rows.push({ id: "more", text: text("forYouMoreLikeThis"), icon: "thumb-up", onSelect: () => more(item) });
  if (less) rows.push({ id: "less", text: text("forYouLessLikeThis"), icon: "thumb-down", onSelect: () => less(item) });
  if (never && canNever(item)) {
    rows.push({ id: "never", text: text("forYouNeverShowMenu"), icon: "block", onSelect: () => never(item) });
  }
  return rows;
}

/** The menu rows of one card on Home, in the app's order; [] for a kind with no menu (group, marker: app cardHasMenu). */
export function homeCardMenuItems(item: BrowseItem, d: HomeMenuDeps): MenuItemSpec[] {
  const details = (): void => d.navigate(itemOpenTarget(item, "home"));
  switch (item.kind) {
    case "scene": {
      // Home has no Like (D45.1, home_shelf.dart likes: false). No Rate or Add tag (not built). Save to and O-counter +1 are built (the latter on
      // Home too by owner 2026-11-19; the app leaves it off Home, card_menu.dart:224).
      const fy = d.forYou ? forYouRows(item, d) : [];
      const off = d.offline?.() === true;
      const from: MenuItemSpec[] = d.playFromHere ? [{ id: "play-from", text: webText("webPlayFromHere"), icon: "play-rounded", onSelect: d.playFromHere }] : [];
      return joinGroups([from, fy, sceneCardMenuItems({ onDetails: details, saveTo: { sceneId: item.id, disabled: off }, oPlus: oPlusRow(item.id, off) })]);
    }
    case "gallery": {
      // The app gives the For you rows only to a gallery with an id (gallery_card_actions.dart forYou: id.isNotEmpty).
      const fy = d.forYou && item.id !== "" ? forYouRows(item, d) : [];
      // GV-005: "Details" is the gallery's PAGE, never the viewer or the lightbox: the plugin's page when PLUGIN_GALLERY_PAGE (not built yet), else Stash's own.
      const galleryDetails = (): void => d.navigate(item.id !== ""
        ? { kind: "stash_page", href: PLUGIN_GALLERY_PAGE ? routeUrl("gallery", { galleryId: item.id }) : stashHref("gallery", item.id) }
        : itemOpenTarget(item, "home"));
      return joinGroups([fy, galleryCardMenuItems({ onDetails: galleryDetails })]);
    }
    case "performer":
    case "studio":
    case "tag": {
      // entity menu (card_menu_kinds.dart showEntityCardMenu): Favorite, then Never show, then Details.
      const built = entityCardMenuItems({ onDetails: details, favorite: d.favorite?.(item) });
      const fav = built.filter((r) => r.id !== "details");
      const detailsRow = built.filter((r) => r.id === "details");
      // The app does not gate this row by For you (card_menu_kinds.dart:152: `if (never != null)`, a kind test only), so
      // `d.forYou` is not read here; it is "Show in For you again" when the entity is already on the list (:159-161).
      const never = d.feedback?.never;
      const hidden = d.neverHidden !== undefined && d.neverHidden(item);
      const neverRow: MenuItemSpec[] = never
        ? [{ id: "never", text: hidden ? text("forYouShowAgainMenu") : text("forYouNeverWindowTitle"),
          icon: hidden ? "visibility" : "block", onSelect: () => never(item) }]
        : [];
      return joinGroups([fav, neverRow, detailsRow]);
    }
    case "image": {
      // image menu (card_menu_kinds.dart showImageCardMenu): Open, then Go to gallery when the image has a gallery.
      const galleryId = item.card.galleries[0]?.id;
      return imageCardMenuItems({
        onOpen: () => d.navigate(itemOpenTarget(item, "home")),
        onGoGallery: galleryId ? () => d.navigate({ kind: "stash_page", href: PLUGIN_GALLERY_PAGE ? routeUrl("gallery", { galleryId }) : stashHref("gallery", galleryId) }) : undefined,
      });
    }
    case "group":
    case "marker":
      return [];
  }
}

/** C-W03, right-click form: the card's rows, a divider, then "Open in new tab" with the card's real link. [] stays []. */
export function homeCardMenuForRightClick(item: BrowseItem, d: HomeMenuDeps): MenuItemSpec[] {
  const rows = homeCardMenuItems(item, d);
  return rows.length === 0 ? rows : withOpenInNewTab(rows, itemHref(item, undefined, d.watchList));
}

// ---- C-H42: the For you quick window, opened from the For you chip ----

/** What the Home assembly gives the window: its settings (the For you settings ops) and the shell's one toast host. */
export interface HomeQuickWindowDeps {
  readonly settings: ForYouQuickWindowConnectedProps["settings"];
  readonly toasts: ToastHost;
  /** The window's "All" row: the For you page. */
  readonly onAll: () => void;
}

/** Open state of the window, held by the Home assembly (no state here). */
export interface HomeQuickWindowState {
  readonly open: boolean;
  readonly anchor: HTMLElement | null;
}

export const HOME_QUICK_WINDOW_CLOSED: HomeQuickWindowState = { open: false, anchor: null };

/** The For you chip's long press: the window opens anchored under the chip. */
export function quickWindowOpenedAt(chip: HTMLElement): HomeQuickWindowState {
  return { open: true, anchor: chip };
}

/** The props of ForYouQuickWindow (src/foryou/QuickWindow.tsx) for the Home assembly to render. */
export function homeQuickWindowProps(
  d: HomeQuickWindowDeps,
  s: HomeQuickWindowState,
  onDismiss: () => void,
): ForYouQuickWindowConnectedProps {
  return { settings: d.settings, toasts: d.toasts, open: s.open, anchor: s.anchor, onAll: d.onAll, onDismiss };
}
