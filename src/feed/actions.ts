/**
 * FD-13 actions.ts: the Feed's card ACTIONS. Pure logic plus one thin object the screen holds; nothing here draws.
 * Port of StashTV-Flutter lib/features/feed/state/feed_controller_actions.dart (toggleLike 320-341, toggleMeh 342-350,
 * _react 352-396, hide 397-425), feed_likes.dart (shared likes), feed_state_edits.dart (feedMehStep),
 * feed_pending_queues.dart (feedLikeEdit / _describedLike), foryou/ui/foryou_card_feedback.dart (more, less, never show,
 * the fold keys and the fold lookup) and feed/ui/feed_card_parts.dart 424-466 (the card menu and the Hide toast).
 *
 * What is here:
 *  - feedEditKinds: the Feed's whole table of edit appliers, `{ ...feedOwnEditKinds, like, meh }` (FE1, FE3).
 *  - feedEdit: the StateEditEntry builder of the interface; it IS pipeline.ts feedEditEntry (one rule, FE3).
 *  - createSharedLikes: the ONE like document of every screen (D36.6): the `likedItems` of the saved Feed state in the
 *    UserStore (the store's "likes" document), written only by the "like" edit kind. Home's cards, Reels, the pager and
 *    the Feed read it through SharedLikes (src/core/api.ts); nothing else writes a like.
 *  - createFeedActions: what a card's buttons and menu do, with the toasts and the folds.
 *  - feedCardMenu: the Feed's menu rows (kit rows from ui/cardMenus.ts) with their handlers.
 *  - feedNeverFoldKeys / feedFoldStateOf: the fold lookup a card uses (foryou_card_feedback.dart forYouFoldsFor).
 *
 * REPLAY SAFETY (BACKEND-CONTRACT 7: the store replays queued edits, in order, on a newer base):
 *  - "like" {add, strength}: carries the ABSOLUTE choice (add or not), never a toggle. On a base that already has the
 *    choice the applier returns the state untouched, so a like that was already made stays one like and learns once; an
 *    unlike on a base without the like changes nothing. An unlike made here and replayed after another device liked the
 *    item removes it, because this edit is the newer choice of the user at its own time (the store replays in order and
 *    the item's steps collapse to the last one, app FS-078); it never touches any other key.
 *  - "meh" {add}: the same, with the engine's fixed meh strength.
 *  - A malformed edit (bad post, no boolean) leaves the state as it is: the applier is pure and cannot log.
 */
import type { FeedItem, Platform, SharedLikes, StateEditEntry } from "../core/api";
import { ForYouLearning, learningOf } from "../engine/api";
import type { FeedPost } from "../engine/api";
import type { NamedRef, NeverShowKind } from "../engine/api";
import type { ForYouFeedback, CardFold, ForYouFolds, FeedbackToken, FoldSurface } from "../foryou/api";
import { stashHref } from "../home/itemOpen";
import { routeUrl } from "../shell/routes";
import { PLUGIN_GALLERY_PAGE } from "../viewer/flag";
import { feedCardMenuItems, oPlusItem, saveToItem } from "../ui/cardMenus";
import { oPlusRow } from "../home/oPlus";
import type { AppText, MenuItemSpec, ToastHost } from "../ui/props";
import { text } from "../ui/text";
import type { FeedActions, FeedController, FeedEditData } from "./api";
import { feedEditKinds } from "./editKinds";
import { feedEditEntry } from "./pipeline";

export { feedEditKinds };

// =====================================================================================================================
// Edit kinds: "like" and "meh"
// =====================================================================================================================

/** The interface's feedEdit: the same builder the controller uses (rule FE3: tags, `i` of like / meh, `o` of own). */
export function feedEdit(d: FeedEditData, ids: { readonly id: string; readonly at: number }): StateEditEntry {
  return feedEditEntry(d, ids);
}

// =====================================================================================================================
// Shared likes (feed_likes.dart; D36.6)
// =====================================================================================================================

// =====================================================================================================================
// Folds: keys and the lookup a card does (foryou_card_feedback.dart)
// =====================================================================================================================

/** forYouNeverFoldKey: the fold key of a performer, studio or tag just put on Never show. */
export function feedNeverFoldKey(kind: NeverShowKind, id: string): string {
  return "never-" + kind + "-" + id;
}

/** forYouNeverFoldKeysOfPost: the keys a Feed post folds under when one of its performers, studio or tags is put on
 *  Never show (dd-r3 N8). */
export function feedNeverFoldKeys(post: FeedPost): string[] {
  const out: string[] = post.performers.map((p) => feedNeverFoldKey("performer", p.id));
  if (post.studio !== null) out.push(feedNeverFoldKey("studio", post.studio.id));
  for (const t of post.tags) out.push(feedNeverFoldKey("tag", t.id));
  return out;
}

/** choicesOf: the card's performers, studio and tags as Never show choices (in that order). */
export interface NeverChoice {
  readonly kind: NeverShowKind;
  readonly ref: NamedRef;
}
export function feedNeverChoices(post: FeedPost): NeverChoice[] {
  const out: NeverChoice[] = post.performers.map((ref) => ({ kind: "performer" as const, ref }));
  if (post.studio !== null) out.push({ kind: "studio", ref: post.studio });
  for (const ref of post.tags) out.push({ kind: "tag", ref });
  return out;
}

/** The fold the Feed writes: a CardFold with the parameters of its text (a wanted interface line: CardFold has none). */
export interface FeedCardFold extends CardFold {
  readonly textParams?: Readonly<Record<string, string | number>>;
}

/** What a card draws for its fold (FoldProps.fold / .collapsing). */
export interface FeedFoldState {
  /** The card's own fold: its text and Undo. */
  readonly fold: { readonly text: AppText; readonly onUndo: (() => void) | null } | null;
  /** A card of an entity just put on Never show (not the acted card): it collapses to nothing (D85.6, N11). */
  readonly collapsing: boolean;
}
const NO_FOLD: FeedFoldState = { fold: null, collapsing: false };

export function foldText(f: FeedCardFold): AppText {
  const p = f.textParams;
  switch (f.textKey) {
    case "forYouNeverShowing":
      return text("forYouNeverShowing", { name: String(p?.["name"] ?? "") });
    case "forYouNeverShowingMore":
      return text("forYouNeverShowingMore", { name: String(p?.["name"] ?? ""), count: Number(p?.["count"] ?? 0) });
    case "forYouSavedPaused":
      return text("forYouSavedPaused");
    default:
      // Only the four texts above are written by this file (FY-06's other folds are its own); anything else reads as
      // the Less like this text, the nearest meaning of a folded card.
      return text("forYouLessDone");
  }
}

/** forYouFoldsFor (foryou_card_feedback.dart:277-293): the card's own fold wins; else one of its Never show keys
 *  collapses it; else nothing. Pure read of ForYouFolds (the card subscribes to `folds` itself). */
export function feedFoldStateOf(folds: ForYouFolds, post: FeedPost): FeedFoldState {
  const own = folds.foldOf(post.key) as FeedCardFold | null;
  if (own !== null) return { fold: { text: foldText(own), onUndo: own.undo }, collapsing: false };
  for (const k of feedNeverFoldKeys(post)) if (folds.foldOf(k) !== null) return { fold: null, collapsing: true };
  return NO_FOLD;
}

// =====================================================================================================================
// The actions
// =====================================================================================================================

/** createFeedActions' dependencies: the interface's five and the pieces it needs from outside (all optional so the
 *  interface signature still fits; a missing one is logged where it is needed, never silent). */
export interface FeedActionsDeps {
  readonly controller: FeedController;
  readonly likes: SharedLikes;
  readonly feedback: ForYouFeedback;
  readonly folds: ForYouFolds;
  readonly platform: Platform;
  /** The shell's one toast host (UI-03). Without it Hide and More like this still act, with no toast. */
  readonly toasts?: ToastHost;
  /** Learning paused -> Resume: ForYouSettings.setPaused (the toast of More like this while paused, YS / D77). */
  readonly settings?: { setPaused(paused: boolean): void };
  /** The Never show window (FY-06): resolves with the picked choices, or null when closed. */
  readonly chooseNever?: (post: FeedPost, choices: ReadonlyArray<NeverChoice>) => Promise<ReadonlyArray<NeverChoice> | null>;
  /** The Info sheet (FD-10 InfoSheet). */
  readonly showInfo?: (item: FeedItem) => void;
  /** Moves to a Stash address (the shell's router); default: a normal page load. */
  readonly navigate?: (href: string) => void;
}

/** Wraps `fn` so it runs at most once (a second click on a toast's Undo, or on a fold's, does nothing). */
function once(fn: () => void): () => void {
  let used = false;
  return () => {
    if (used) return;
    used = true;
    fn();
  };
}

class Actions implements FeedActions {
  constructor(private readonly d: FeedActionsDeps, private readonly surface: FoldSurface) {}

  private paused(): boolean {
    return learningOf(this.d.controller.view().settings) === ForYouLearning.paused;
  }

  private toast(text_: AppText, action: { label: AppText; onAction: () => void } | null): void {
    if (this.d.toasts === undefined) {
      this.d.platform.log.warn("feed: no toast host; the toast was not shown");
      return;
    }
    this.d.toasts.show({ text: text_, action });
  }

  /** feed_controller_actions.dart:320-341. A repeat press is the opposite choice again (no debounce in the app). */
  toggleLike(item: FeedItem, watchedFraction: number | null): void {
    const post = item.post;
    this.d.likes.setLiked(post, !this.d.likes.isLiked(post.key), {
      watchedFraction: post.type === "scene" ? watchedFraction : null,
    });
  }

  /** feed_controller_actions.dart:342-350, done by the controller (its own list, learning and write). */
  toggleMeh(item: FeedItem): void {
    this.d.controller.toggleMeh(item);
  }

  /** feed_card_parts.dart:449-462. */
  hide(item: FeedItem, index: number): void {
    const c = this.d.controller;
    c.hide(item, index);
    this.toast(text("feedHidden"), { label: text("feedUndo"), onAction: once(() => c.unhide(item, index)) });
  }

  /** foryou_card_feedback.dart:neverShow. The picking window is the screen's (deps.chooseNever). */
  neverShowFrom(item: FeedItem): void {
    const post = item.post;
    const choices = feedNeverChoices(post);
    if (choices.length === 0) return;
    const choose = this.d.chooseNever;
    if (choose === undefined) {
      this.d.platform.log.warn("feed: Never show has no window to choose from");
      return;
    }
    void choose(post, choices).then(
      (picked) => {
        if (picked !== null && picked.length > 0) this.neverShowPicked(post, picked);
      },
      (e) => this.d.platform.log.error("feed: the Never show window failed", String(e)),
    );
  }

  /** The part after the window: the picked cards fold (the acted card with the message and Undo, the other cards of the
   *  same performers, studio and tags collapse), then the edit. Folded first so a list that drops hidden cards keeps
   *  this one in place. Exposed for the window's own confirm and for tests. */
  neverShowPicked(post: FeedPost, picked: ReadonlyArray<NeverChoice>): void {
    const { folds, feedback, platform } = this.d;
    const keys = [post.key, ...picked.map((p) => feedNeverFoldKey(p.kind, p.ref.id))];
    const first = picked[0]!.ref.name;
    let undone = false; // as lessLikeThis below: a refused Undo stays available
    const undo = (): void => {
      if (undone) return;
      try {
        feedback.showAgain(picked.map((p) => ({ kind: p.kind, id: p.ref.id })));
      } catch (e) {
        platform.log.error("feed: the store did not take the Undo", String(e));
        return;
      }
      undone = true;
      folds.unfoldAll(keys);
    };
    const one = picked.length === 1;
    const make = (key: string): FeedCardFold => ({
      key,
      textKey: one ? "forYouNeverShowing" : "forYouNeverShowingMore",
      textParams: one ? { name: first } : { name: first, count: picked.length - 1 },
      undo,
      surface: this.surface,
    });
    folds.foldAll(keys.map(make));
    try {
      feedback.neverShow(picked.map((p) => ({ kind: p.kind, ref: p.ref })));
    } catch (e) {
      platform.log.error("feed: the store did not take Never show", String(e));
      folds.unfoldAll(keys);
    }
  }

  /** foryou_card_feedback.dart:more: a toast with Undo, or (learning paused) Resume. */
  moreLikeThis(item: FeedItem): void {
    let token: FeedbackToken;
    try {
      token = this.d.feedback.moreLikeThis(item.post);
    } catch (e) {
      this.d.platform.log.error("feed: the store did not take More like this", String(e));
      return;
    }
    const settings = this.d.settings;
    if (this.paused()) {
      this.toast(text("forYouSavedPaused"), settings === undefined ? null
        : { label: text("forYouResume"), onAction: once(() => settings.setPaused(false)) });
      return;
    }
    this.toast(text("forYouMoreDone"), { label: text("feedUndo"), onAction: once(() => this.d.feedback.undo(token)) });
  }

  /** foryou_card_feedback.dart:less: the card folds in place with an Undo of its own (no toast). */
  lessLikeThis(item: FeedItem): void {
    const { folds, feedback, platform } = this.d;
    const post = item.post;
    let token: FeedbackToken | null = null;
    // Not `once`: an Undo the store refuses leaves the card folded with its Undo still working, and throws nothing at the fold.
    let undone = false;
    const undo = (): void => {
      if (undone) return;
      try {
        if (token !== null) feedback.undo(token);
      } catch (e) {
        platform.log.error("feed: the store did not take the Undo", String(e));
        return;
      }
      undone = true;
      folds.unfold(post.key);
    };
    const fold: FeedCardFold = {
      key: post.key,
      textKey: this.paused() ? "forYouSavedPaused" : "forYouLessDone",
      undo,
      surface: this.surface,
    };
    folds.fold(fold);
    try {
      token = feedback.lessLikeThis(post);
    } catch (e) {
      platform.log.error("feed: the store did not take Less like this", String(e));
      folds.unfold(post.key);
    }
  }

  /** "Open page" (C-F36, A5): Stash's own page of the item. */
  openPage(item: FeedItem): void {
    // F-081, GV-007: a gallery's "Details" is the gallery's page: the plugin's when PLUGIN_GALLERY_PAGE (not built yet), else Stash's own.
    const href = item.post.type !== "scene" && PLUGIN_GALLERY_PAGE ? routeUrl("gallery", { galleryId: item.post.id })
      : stashHref(item.post.type === "scene" ? "scene" : "gallery", item.post.id);
    if (this.d.navigate !== undefined) this.d.navigate(href);
    else if (typeof window !== "undefined") window.location.assign(href);
    else this.d.platform.log.warn("feed: no way to open " + href);
  }

  info(item: FeedItem): void {
    if (this.d.showInfo === undefined) {
      this.d.platform.log.warn("feed: no Info sheet to show");
      return;
    }
    this.d.showInfo(item);
  }
}

/** The thin object the Feed screen holds (replaces the interface stub). `surface` is the fold surface the folds are made on
 *  (Home and Reels pass their own; default "feed"). */
export function createFeedActions(deps: FeedActionsDeps, surface: FoldSurface = "feed"): FeedActions {
  return new Actions(deps, surface);
}

// =====================================================================================================================
// The card menu (C-F36; feed_card_parts.dart:424-466 with card_menu.dart's For you group)
// =====================================================================================================================

/** The Feed's menu rows, in the app's order: More like this, Less like this, Never show (only when the card has a
 *  performer, studio or tag), a divider, Details, Open scene page (a gallery: Open page), Hide from feed. Right-click: pass the result to
 *  withOpenInNewTab(items, href). Save to and "O-counter +1" (video posts) are built; the rows the app also has (Go to,
 *  Rate, Add tag) are Stash's own actions or on hold (scope correction 1) and are not built. */
export function feedCardMenu(actions: FeedActions, item: FeedItem, index: number, offline = false): MenuItemSpec[] {
  const rows: MenuItemSpec[] = [
    { id: "more", text: text("forYouMoreLikeThis"), icon: "thumb-up", onSelect: () => actions.moreLikeThis(item) },
    { id: "less", text: text("forYouLessLikeThis"), icon: "thumb-down", onSelect: () => actions.lessLikeThis(item) },
  ];
  if (feedNeverChoices(item.post).length > 0) {
    rows.push({ id: "never", text: text("forYouNeverShowMenu"), icon: "block", onSelect: () => actions.neverShowFrom(item) });
  }
  // P5b: "Save to" for a video post (the app's card menu row; a gallery cannot be saved), first of the card's own rows.
  const saveTo = item.post.type === "scene" ? saveToItem({ sceneId: item.post.id, disabled: offline }) : [];
  // The O-counter +1 row (card_menu.dart:224): a video post only, greyed offline, after Save to.
  const oPlus = item.post.type === "scene" ? oPlusItem(oPlusRow(item.post.id, offline)) : [];
  const own = feedCardMenuItems({
    onInfo: () => actions.info(item),
    onDetails: () => actions.openPage(item),
    onHide: () => actions.hide(item, index),
    gallery: item.post.type !== "scene",
  });
  return [...rows, ...[...saveTo, ...oPlus, ...own].map((r, i) => (i === 0 ? { ...r, dividerBefore: true } : r))];
}
