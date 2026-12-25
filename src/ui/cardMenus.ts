// UI-09: the item lists of the card menus (C-H39 by card type, C-F36 for the Feed, C-W03 on right-click uses the same
// lists). The caller decides which actions a card has (the flags and callbacks below); this file only turns them into
// the MenuItemSpec rows of the menu, with the app's texts and icon names. Actions the plugin does not have are not
// here: "Play next" and "Add to queue" are not built (see the component rows C-H39 and the owner's decision). "Save to" is built (owner request
// 2026-11-19, lifting scope correction 1 item 12): `saveToItem`.
import type { MenuItemSpec } from "./props";
import { topLayer } from "./focusLayers";
import { text, webText } from "./text";
import { loadOrReload } from "./staleChunk";

/** The Like row: shown only when the caller passes it (not on Home). `liked` picks "Unlike" and the filled state. */
export interface LikeState {
  readonly liked: boolean;
  readonly onToggle: () => void;
}
/** The Favorite row of an entity card (performer, studio, tag, group): shown only for kinds that have a favorite. */
export interface FavoriteState {
  readonly on: boolean;
  readonly onToggle: () => void;
}

function likeItem(like: LikeState | undefined): MenuItemSpec[] {
  if (!like) return [];
  return [{
    id: "like",
    text: like.liked ? text("feedUnlike") : text("feedLike"),
    icon: "thumb-up",
    onSelect: like.onToggle,
  }];
}

/** The "Save to" row of a video's card menu (the app's card_menu.dart:200-207: shown for a scene with an id, after Add tag and before Like; disabled
 *  offline). It opens the Save to window beside the control the menu was opened from. The window's code is loaded on the first press. */
export interface SaveToRow {
  readonly sceneId: string;
  /** True while the plugin is offline: the row is drawn greyed. */
  readonly disabled?: boolean;
}

export function saveToItem(row: SaveToRow | undefined): MenuItemSpec[] {
  if (!row || row.sceneId === "") return [];
  const sceneId = row.sceneId;
  return [{
    id: "save-to",
    text: text("playlistSaveTo"),
    icon: "playlist-add",
    disabled: row.disabled === true,
    onSelect: () => {
      // The menu is still open when a row is chosen: its opener (the card's more button, or the card for a right-click) is where the window hangs.
      const opener = topLayer()?.opener ?? null;
      void loadOrReload(() => import("./SaveToWindow")).then((m) => { m.saveFlow().open(sceneId, opener); }, () => undefined);
    },
  }];
}

/** The "O-counter +1" row of a video's card menu (the app's card_menu.dart:224-230: last of the card's own rows, after Like; owner 2026-11-19: also on
 *  Home and For you). The caller's `onPress` does the write and shows the toast with Undo (src/home/oPlus.ts). */
export interface OPlusRow {
  readonly sceneId: string;
  readonly onPress: () => void;
  /** True while the plugin is offline: the row is drawn greyed. */
  readonly disabled?: boolean;
}

export function oPlusItem(row: OPlusRow | undefined): MenuItemSpec[] {
  if (!row || row.sceneId === "") return [];
  return [{ id: "o-plus", text: text("cardMenuOPlus"), icon: "water-drop", disabled: row.disabled === true, onSelect: row.onPress }];
}

/** Scene card menu (C-H39, scene): Details, Save to (when the caller passes it), Like (not on Home), then O-counter +1 (when the caller passes it), in the order of the approved drawing. */
export function sceneCardMenuItems(p: { readonly onDetails: () => void; readonly like?: LikeState; readonly saveTo?: SaveToRow; readonly oPlus?: OPlusRow }): MenuItemSpec[] {
  return [{ id: "details", text: text("sceneCardDetails"), icon: "info", onSelect: p.onDetails }, ...saveToItem(p.saveTo), ...likeItem(p.like), ...oPlusItem(p.oPlus)];
}

/** Gallery card menu (C-H39, gallery): the same rows as the scene menu (Details, then Like). */
export function galleryCardMenuItems(p: { readonly onDetails: () => void; readonly like?: LikeState }): MenuItemSpec[] {
  return sceneCardMenuItems(p);
}

/** Entity card menu (C-H39, entity): Favorite for the kinds that have one, then Details. */
export function entityCardMenuItems(p: { readonly onDetails: () => void; readonly favorite?: FavoriteState }): MenuItemSpec[] {
  const fav: MenuItemSpec[] = p.favorite
    ? [{
      id: "favorite",
      text: p.favorite.on ? text("cardMenuUnfavorite") : text("entityFavorite"),
      icon: p.favorite.on ? "heart" : "heart-outline",
      onSelect: p.favorite.onToggle,
    }]
    : [];
  return [{ id: "details", text: text("sceneCardDetails"), icon: "info", onSelect: p.onDetails }, ...fav];
}

/** Image card menu (C-H39, image): Open, and Go to gallery when the image has a gallery. */
export function imageCardMenuItems(p: { readonly onOpen: () => void; readonly onGoGallery?: () => void }): MenuItemSpec[] {
  const gallery: MenuItemSpec[] = p.onGoGallery
    ? [{ id: "gallery", text: text("cardMenuGoGallery"), icon: "photo-library", onSelect: p.onGoGallery }]
    : [];
  return [{ id: "open", text: text("imageOpenItem"), icon: "image", onSelect: p.onOpen }, ...gallery];
}

/** Feed card menu (C-F36, the Feed's own menu): Details (the info sheet), Open scene page ("Open page" on a gallery), Hide from feed. */
export function feedCardMenuItems(p: { readonly onInfo: () => void; readonly onDetails: () => void; readonly onHide: () => void; readonly gallery?: boolean }): MenuItemSpec[] {
  return [
    { id: "info", text: text("feedMenuInfo"), icon: "notes", onSelect: p.onInfo },
    { id: "details", text: p.gallery ? text("feedMenuDetails") : text("playerOpenScenePage"), icon: "open-full", onSelect: p.onDetails },
    { id: "hide", text: text("feedMenuHide"), icon: "visibility-off", onSelect: p.onHide },
  ];
}

/** C-W03: the right-click form of a card menu: the card's own rows, a divider, then "Open in new tab" (cards are real links). */
export function withOpenInNewTab(items: MenuItemSpec[], href: string): MenuItemSpec[] {
  return [...items, { id: "new-tab", text: webText("webMenuOpenNewTab"), icon: "open-in-new", dividerBefore: true,
    onSelect: () => { window.open(href, "_blank", "noopener"); } }];
}
