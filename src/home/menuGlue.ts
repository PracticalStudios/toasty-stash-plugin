// HM-08L: the glue between Home's cards and the pieces behind their menus (HM-07 menus.ts, FY-06 cardFeedback.ts). No logic of a
// piece is written again here; what no piece has is the smallest adapter, each marked "Adapter":
//  - feedItemOfBrowse: a scene or gallery card as the FeedItem the For you card actions take (feedPostOfScene / feedPostOfGallery).
//  - homeFeedbackFor: the For you card actions (createForYouCardActions with the surface "home") as menus.ts's `feedback`
//    (More, Less, and for an entity card the app's toggleNeverShow, card_menu_kinds.dart:246-296).
//  - favorite (createHomeActions): the Favorite row of a performer, studio or tag card (card_menu_kinds.dart:140-145, _setFavorite 289-322).
//  - homeFoldLookup: the fold of one Home card key (the card's own fold; an entity card also folds under its Never show key).
// Type-only imports from core/api (seam S18); values from leaf files.
import type { FeedItem, GqlClient, Platform, SharedLikes } from "../core/api";
import { setEntityFavorite } from "../core/queries";
import { NamedRef } from "../engine/api";
import type { FeedPost, NeverShowKind } from "../engine/api";
import { feedPostOfGallery, feedPostOfScene } from "../foryou/pool";
import type { ForYouFeedback, ForYouFolds } from "../foryou/api";
import type { ForYouSettingsOps } from "../foryou/settings";
import type { ChooseNever } from "../foryou/NeverPicker";
import { createForYouCardActions } from "../foryou/cardFeedback";
import type { ForYouCardActions } from "../foryou/cardFeedback";
import { feedNeverFoldKey, foldText } from "../feed/actions";
import type { FeedCardFold } from "../feed/actions";
import type { FeedController } from "../feed/api";
import type { FoldProps, ToastHost } from "../ui/props";
import { text } from "../ui/text";
import type { BrowseItem } from "./api";
import type { HomeCardFeedback, HomeFavorite } from "./menus";

/** The Never show kind of an entity card (card_menu_kinds.dart neverShowKindOf); null for every other kind. */
export function neverKindOf(item: BrowseItem): NeverShowKind | null {
  return item.kind === "performer" || item.kind === "studio" || item.kind === "tag" ? item.kind : null;
}

/** Adapter: a scene or gallery card as a FeedItem (the For you card actions work on posts); null for the other kinds. */
export function feedItemOfBrowse(item: BrowseItem): FeedItem | null {
  if (item.kind === "scene") return { post: feedPostOfScene(item.card), scene: item.card, gallery: null };
  if (item.kind === "gallery") return { post: feedPostOfGallery(item.card), scene: null, gallery: item.card };
  return null;
}

export interface HomeActionsDeps {
  readonly platform: Platform;
  readonly likes: SharedLikes;
  readonly feedback: ForYouFeedback;
  readonly folds: ForYouFolds;
  /** The Favorite row's write (setEntityFavorite): only `gql` is used. */
  readonly stash: { readonly gql: GqlClient };
  readonly toasts: ToastHost;
  readonly settings: ForYouSettingsOps;
  /** The Never show window, set by the screen once its chooser exists. */
  readonly chooseNever: () => ChooseNever;
}

export interface HomeActions {
  /** menus.ts's `feedback`. */
  readonly feedback: HomeCardFeedback;
  /** The entity card's Never show row: already on the list: Show again, else Never show (the app's toggleNeverShow). */
  readonly neverHidden: (item: BrowseItem) => boolean;
  /** menus.ts's `favorite`: the Favorite row of a performer, studio or tag card (undefined for the other kinds). */
  readonly favorite: HomeFavorite;
}

/** Everything is held by the page load (one per Home), as the Feed holds its action object. */
export function createHomeActions(d: HomeActionsDeps): HomeActions {
  // Adapter: the Feed's actions read only `controller.view().settings` (is learning paused?): the For you settings hold it.
  const controller = { view: () => ({ settings: d.settings.view().feed }) } as unknown as FeedController;
  const cards: ForYouCardActions = createForYouCardActions({
    controller, likes: d.likes, feedback: d.feedback, folds: d.folds, platform: d.platform, toasts: d.toasts,
    settings: d.settings, chooseNever: (post: FeedPost, choices) => d.chooseNever()(post, choices),
  }, "home");
  const hidden = (kind: NeverShowKind, id: string): boolean => d.feedback.neverShowView().list.contains(kind, id);

  /** card_menu_kinds.dart:246-296 toggleNeverShow: the entity goes on the list (or comes off), its cards fold with Undo, a toast
   *  with Undo says so. */
  function toggleEntity(item: BrowseItem): void {
    const kind = neverKindOf(item);
    if (kind === null) return;
    const name = (item.card as { readonly name?: string }).name ?? "";
    const foldKey = feedNeverFoldKey(kind, item.id);
    const wasHidden = hidden(kind, item.id);
    const remove = (): void => {
      d.feedback.showAgain([{ kind, id: item.id }]);
      d.folds.unfold(foldKey);
    };
    const add = (): void => {
      d.feedback.neverShow([{ kind, ref: new NamedRef(item.id, name) }]);
      const fold: FeedCardFold = { key: foldKey, textKey: "forYouNeverShowing", textParams: { name }, undo: remove, surface: "home" };
      d.folds.fold(fold);
    };
    try {
      if (wasHidden) remove(); else add();
    } catch (e) {
      d.platform.log.error("[toasty] home: Never show of an entity failed", String(e));
      return;
    }
    d.toasts.show({
      text: wasHidden ? text("forYouNeverCanShow", { name }) : text("forYouNeverAddedToast", { name }),
      action: { label: text("sceneUndo"), onAction: wasHidden ? add : remove },
    });
  }

  // card_favorites.dart: the latest favorite flag known this run, by card key; a card shows it when there is one, else its list's value.
  const knownFavorite = new Map<string, boolean>();
  const favoriteOf = (item: BrowseItem): boolean => {
    const k = item.kind + "-" + item.id;
    const v = knownFavorite.get(k);
    return v !== undefined ? v : (item.card as { readonly favorite?: boolean }).favorite === true;
  };
  /** card_menu_kinds.dart:289-322 _setFavorite: the write; on success the flag is kept and a toast with Undo says so (Undo writes the
   *  previous value); on failure a toast says it failed. */
  async function setFavorite(item: BrowseItem, kind: NeverShowKind, value: boolean): Promise<void> {
    const key = item.kind + "-" + item.id;
    const write = async (v: boolean): Promise<boolean | null> => {
      try {
        const r = await setEntityFavorite(d.stash.gql, kind, item.id, v);
        if (!r.ok) return null;
        knownFavorite.set(key, r.value);
        return r.value;
      } catch (e) {
        d.platform.log.error("[toasty] home: Favorite write failed", String(e));
        return null;
      }
    };
    const saved = await write(value);
    if (saved === null) {
      d.toasts.show({ text: text("entityFavoriteFailed") });
      return;
    }
    d.toasts.show({
      text: saved ? text("entityFavoriteAdded") : text("entityFavoriteRemoved"),
      action: { label: text("sceneUndo"), onAction: () => { void write(!saved); } },
    });
  }
  const favorite: HomeFavorite = (item) => {
    const kind = neverKindOf(item);
    if (kind === null) return undefined;
    const on = favoriteOf(item);
    return { on, onToggle: () => { void setFavorite(item, kind, !on); } };
  };

  const feedback: HomeCardFeedback = {
    more: (item) => { const f = feedItemOfBrowse(item); if (f !== null) cards.more(f); },
    less: (item) => { const f = feedItemOfBrowse(item); if (f !== null) cards.less(f); },
    never: (item) => {
      const f = feedItemOfBrowse(item);
      if (f !== null) cards.never(f);
      else toggleEntity(item);
    },
  };
  return {
    feedback,
    favorite,
    neverHidden: (item) => {
      const kind = neverKindOf(item);
      return kind !== null && hidden(kind, item.id);
    },
  };
}

/** The fold one Home card draws: its own (More/Less/Never made on it) or, for an entity card, the fold of its Never show key.
 *  A card of a just-blocked performer, studio or tag does not collapse here (ChipListProps.folds has no collapsing form). */
export function homeFoldLookup(folds: ForYouFolds, key: string): FoldProps["fold"] {
  let f = folds.foldOf(key);
  if (f === null) {
    const dash = key.indexOf("-");
    const kind = dash > 0 ? key.slice(0, dash) : "";
    if (kind === "performer" || kind === "studio" || kind === "tag") f = folds.foldOf(feedNeverFoldKey(kind, key.slice(dash + 1)));
  }
  return f === null ? null : { text: foldText(f as FeedCardFold), onUndo: f.undo };
}
