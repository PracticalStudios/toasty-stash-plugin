/**
 * FY-06 cardFeedback.ts: the For you card feedback (foryou_card_feedback.dart, foryou_folds.dart; D76.4, D77, D85.5,
 * D85.6). Three parts, all wiring of parts that exist:
 *  - createForYouFolds(): the real ForYouFolds object (interface: src/foryou/api.ts). Folds live per key in memory, have
 *    no timer, and are dropped by surfaceReset(surface) when the surface is left and entered again, or refreshed.
 *  - createForYouCardActions(deps): the three menu actions (more, less, never) as functions of a FeedItem. They are the
 *    Feed's own actions (src/feed/actions.ts createFeedActions), so the logic of each action is written once.
 *  - forYouCardMenuRows(actions, item): the three menu rows (MenuItemSpec, as src/ui/cardMenus.ts builds them) for the
 *    Home and Reels card menus. The Feed's menu already has the same three rows inside feedCardMenu.
 *
 * Draws nothing. The fold strip and the toast are the kit's (src/ui/Fold.tsx, src/ui/Toast.tsx); the picker is
 * src/foryou/NeverPicker.tsx (passed in as deps.chooseNever). Not imported by the navigation.
 */
import type { FeedItem, Unsubscribe } from "../core/api";
import type { FeedActions } from "../feed/api";
import { createFeedActions, feedNeverChoices } from "../feed/actions";
import type { FeedActionsDeps } from "../feed/actions";
import type { MenuItemSpec } from "../ui/props";
import { text } from "../ui/text";
import type { CardFold, FoldSurface, ForYouFolds } from "./api";

// =====================================================================================================================
// The folds object
// =====================================================================================================================

/** The real ForYouFolds (api.ts). Replaces the stand-in memoryFolds() in src/shell/screenServices.ts. */
export function createForYouFolds(): ForYouFolds {
  const folds = new Map<string, CardFold>();
  const listeners = new Set<() => void>();
  const tell = (): void => {
    for (const l of Array.from(listeners)) l();
  };
  return {
    foldOf: (key: string): CardFold | null => folds.get(key) ?? null,
    fold(f: CardFold): void {
      folds.set(f.key, f);
      tell();
    },
    unfold(key: string): void {
      if (folds.delete(key)) tell();
    },
    foldAll(list: ReadonlyArray<CardFold>): void {
      for (const f of list) folds.set(f.key, f);
      if (list.length > 0) tell();
    },
    unfoldAll(keys: ReadonlyArray<string>): void {
      let changed = false;
      for (const k of keys) changed = folds.delete(k) || changed;
      if (changed) tell();
    },
    surfaceReset(surface: FoldSurface): void {
      // D85.5: the folds the surface made go; a fold made with no surface (surface null) lasts the app run.
      let changed = false;
      for (const [k, f] of Array.from(folds.entries())) {
        if (f.surface === surface) {
          folds.delete(k);
          changed = true;
        }
      }
      if (changed) tell();
    },
    subscribe(listener: () => void): Unsubscribe {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

// =====================================================================================================================
// The three menu actions
// =====================================================================================================================

/** More like this, Less like this, Never show, each taking the card's item. */
export interface ForYouCardActions {
  more(item: FeedItem): void;
  less(item: FeedItem): void;
  never(item: FeedItem): void;
}

/** The three actions, built on the Feed's action object (src/feed/actions.ts). `deps` is the Feed's FeedActionsDeps:
 *  it must carry `folds` (the object above), `feedback`, `platform`, and for the toasts `toasts`, for Resume `settings`,
 *  for Never show `chooseNever` (src/foryou/NeverPicker.tsx useNeverChooser). An action on a card whose item is gone does
 *  nothing and throws nothing: a missing item returns, and any throw is logged through deps.platform.log. */
export function createForYouCardActions(deps: FeedActionsDeps, surface: FoldSurface = "feed"): ForYouCardActions {
  const actions: FeedActions = createFeedActions(deps, surface);
  const guarded = (what: string, item: FeedItem | null | undefined, run: (i: FeedItem) => void): void => {
    if (!item || !item.post) return;
    try {
      run(item);
    } catch (e) {
      deps.platform.log.error("foryou: " + what + " failed", String(e));
    }
  };
  return {
    more: (item) => guarded("more like this", item, (i) => actions.moreLikeThis(i)),
    less: (item) => guarded("less like this", item, (i) => actions.lessLikeThis(i)),
    never: (item) => guarded("never show", item, (i) => actions.neverShowFrom(i)),
  };
}

/** The For you rows of a card menu, in the app's order: More like this, Less like this, and Never show only when the
 *  card has a performer, studio or tag (foryou_card_feedback.dart choicesOf). Same shape as src/ui/cardMenus.ts rows.
 *  Assembly: Home's and Reels' card menus put these rows first (before their own rows, with dividerBefore on the first
 *  own row); the Feed's feedCardMenu already has them. */
export function forYouCardMenuRows(actions: ForYouCardActions, item: FeedItem | null | undefined): MenuItemSpec[] {
  if (!item || !item.post) return [];
  const rows: MenuItemSpec[] = [
    { id: "more", text: text("forYouMoreLikeThis"), icon: "thumb-up", onSelect: () => actions.more(item) },
    { id: "less", text: text("forYouLessLikeThis"), icon: "thumb-down", onSelect: () => actions.less(item) },
  ];
  if (feedNeverChoices(item.post).length > 0) {
    rows.push({ id: "never", text: text("forYouNeverShowMenu"), icon: "block", onSelect: () => actions.never(item) });
  }
  return rows;
}
