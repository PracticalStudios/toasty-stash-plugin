/**
 * Core likes (FD-13): the ONE like document of every screen (D36.6; app feed_likes.dart). SharedLikes over the UserStore:
 * the liked set is feedState().likedItems (the store's likes data), written only by the state edit kind "like"
 * ({post, add, strength}); the "meh" kind shares the applier below. Used by Home, Reels, the pager and the Feed.
 *
 * REPLAY SAFETY: the edit carries the ABSOLUTE choice (add), never a toggle. A base that already has the choice returns
 * the same state object (no second learning); an unlike on a base without the like changes nothing. An unlike replayed
 * after another device liked the item removes it: it is the user's newer choice at its own time (the store replays in
 * order, one item's steps collapse to the last, app FS-078); no other key is touched. A malformed edit leaves the state.
 */
import type { ItemKey, Platform, SharedLikes, StateEditApplier, StateEditEntry, Unsubscribe, UserStore } from "./api";
import { FeedInteractionRecorder, InteractionSignals } from "../engine/interactions";
import { FeedPost } from "../engine/models";

type Data = StateEditEntry["d"];

function postOf(d: Data): FeedPost | null {
  try {
    return FeedPost.fromJson(d["post"]);
  } catch {
    return null;
  }
}

/** feedLikeEdit / _describedLike (feed_pending_queues.dart:162-196) and feedMehStep (feed_state_edits.dart:99-117):
 *  a state that already has the choice is left as it is; otherwise the deliberate reaction (learning included). */
export function reactionApplier(list: "liked" | "meh"): StateEditApplier {
  return (state, d) => {
    const add = d["add"];
    if (typeof add !== "boolean") return state;
    const post = postOf(d);
    if (post === null) return state;
    const key = post.key;
    const current = list === "liked" ? state.likedItems : state.mehItems;
    if (current.includes(key) === add) return state;
    let strength: number;
    if (!add) strength = 0;
    else if (list === "meh") strength = InteractionSignals.mehStrength;
    else {
      const s = d["strength"];
      strength = typeof s === "number" && Number.isFinite(s) && s >= 0 ? s : InteractionSignals.likeStrength(null);
    }
    return new FeedInteractionRecorder().applyDeliberateReaction(state, { itemKey: key, item: post, strength, list, add }).state;
  };
}

/** The "like" edit kind. */
export const likeApplier: StateEditApplier = reactionApplier("liked");
/** The "meh" edit kind. */
export const mehApplier: StateEditApplier = reactionApplier("meh");

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const k of a) if (!b.has(k)) return false;
  return true;
}

/** SharedLikes over the UserStore. The liked set is read from `feedState().likedItems` (the store's likes document with
 *  every queued edit applied); every change of the store (this tab's edit, another tab, a read) is re-read and the
 *  listeners hear it only when the set differs. While the store has no view (feedState() null, nothing read yet) the
 *  store applies an edit to nothing, so likes made meanwhile are kept in `pending` and shown on top until the store has
 *  a view (it then holds them itself: it replays its queue). */
class StoreSharedLikes implements SharedLikes {
  private readonly pending = new Map<ItemKey, boolean>();
  private shown: ReadonlySet<ItemKey>;
  private lastArray: ReadonlyArray<string> | null = null;
  private readonly listeners = new Set<(liked: ReadonlySet<ItemKey>) => void>();

  constructor(private readonly store: UserStore, private readonly platform: Platform) {
    this.shown = this.read();
    store.subscribe((c) => {
      if (c.kind === "state" || c.kind === "status") this.refresh();
    });
  }

  private read(): ReadonlySet<ItemKey> {
    const st = this.store.feedState();
    if (st === null) {
      const out = new Set<ItemKey>();
      for (const [k, v] of this.pending) if (v) out.add(k);
      return out;
    }
    this.pending.clear();
    if (st.likedItems === this.lastArray && this.shown !== undefined) return this.shown;
    this.lastArray = st.likedItems;
    return new Set(st.likedItems);
  }

  private refresh(): void {
    const next = this.read();
    if (this.shown !== undefined && sameSet(next, this.shown)) return;
    this.shown = next;
    for (const l of [...this.listeners]) {
      try {
        l(next);
      } catch (e) {
        this.platform.log.error("likes: a listener threw", String(e));
      }
    }
  }

  liked(): ReadonlySet<ItemKey> {
    return this.shown;
  }
  isLiked(key: ItemKey): boolean {
    return this.shown.has(key);
  }
  subscribe(listener: (liked: ReadonlySet<ItemKey>) => void): Unsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** feed_likes.dart set(): a like that is already the shown choice does nothing (no edit, no learning). */
  setLiked(post: FeedPost, liked: boolean, opts?: { watchedFraction?: number | null }): void {
    const key = post.key;
    if (this.shown.has(key) === liked) return;
    // feed_controller_actions.dart:320-332 and FS-117: scenes weigh the watched share, galleries do not; unlike = 0.
    const engagement = post.type === "scene" ? (opts?.watchedFraction ?? null) : null;
    const strength = liked ? InteractionSignals.likeStrength(engagement) : 0;
    const viewless = this.store.feedState() === null;
    try {
      const entry: StateEditEntry = {
        target: "state", d: { k: "like", post: post.light().toJson(), add: liked, strength }, id: this.store.newEditId(),
        at: this.platform.clock.nowMs(), i: key,
      };
      this.store.edit(entry, { immediate: true });
    } catch (e) {
      // UserStore.edit is declared non-failing; if it refuses anyway the shown set stays as it was.
      this.platform.log.error("likes: the store did not take a like (" + key + ")", String(e));
      this.refresh();
      return;
    }
    if (viewless && this.store.feedState() === null) this.pending.set(key, liked);
    this.refresh();
  }
}

/** createSharedLikes(store, platform): see StoreSharedLikes. One per page load, made by the assembly. */
export function createSharedLikes(store: UserStore, platform: Platform): SharedLikes {
  return new StoreSharedLikes(store, platform);
}

