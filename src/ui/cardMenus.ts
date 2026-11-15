// UI-09: the item lists of the card menus (C-H39 by card type, C-F36 for the Feed, C-W03 on right-click uses the same
// lists). The caller decides which actions a card has (the flags and callbacks below); this file only turns them into
// the MenuItemSpec rows of the menu, with the app's texts and icon names. Actions the plugin does not have are not
// here: "Play next", "Add to queue" and "Save to" are not built (see the component rows C-H39 and the owner's decision).
import type { MenuItemSpec } from "./props";
import { text, webText } from "./text";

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

/** Scene card menu (C-H39, scene): Details, then Like (not on Home), in the order of the approved drawing. */
export function sceneCardMenuItems(p: { readonly onDetails: () => void; readonly like?: LikeState }): MenuItemSpec[] {
  return [{ id: "details", text: text("sceneCardDetails"), icon: "info", onSelect: p.onDetails }, ...likeItem(p.like)];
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

/** Feed card menu (C-F36, the Feed's own menu): Info, Details (its text is "Open page"), Hide from feed. */
export function feedCardMenuItems(p: { readonly onInfo: () => void; readonly onDetails: () => void; readonly onHide: () => void }): MenuItemSpec[] {
  return [
    { id: "info", text: text("feedMenuInfo"), icon: "notes", onSelect: p.onInfo },
    { id: "details", text: text("feedMenuDetails"), icon: "open-full", onSelect: p.onDetails },
    { id: "hide", text: text("feedMenuHide"), icon: "visibility-off", onSelect: p.onHide },
  ];
}

/** C-W03: the right-click form of a card menu: the card's own rows, a divider, then "Open in new tab" (cards are real links). */
export function withOpenInNewTab(items: MenuItemSpec[], href: string): MenuItemSpec[] {
  return [...items, { id: "new-tab", text: webText("webMenuOpenNewTab"), icon: "open-in-new", dividerBefore: true,
    onSelect: () => { window.open(href, "_blank", "noopener"); } }];
}
