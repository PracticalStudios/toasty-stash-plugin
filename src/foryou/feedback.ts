/**
 * E-07 feedback.ts: More / Less like this (with Undo), Never show and Show again, as state edits with ids through the
 * UserStore, and the For you state revision (D231). Port of StashTV-Flutter
 * lib/features/foryou/state/foryou_feedback.dart:378-481 (ForYouFeedbackController, ForYouFeedbackToken,
 * forYouStateRevisionProvider) with the edit data of foryou_state_edits.dart (forYouFeedbackEdit, forYouUndoEdit,
 * forYouNeverShowEdit, forYouShowAgainEdit: kinds fyFeedback, fyUndo, fyNever, fyShowAgain).
 *
 * Interface: src/foryou/api.ts (ForYouFeedback, FeedbackToken, NeverShowView, createForYouFeedback).
 *
 * What the app's serial writer (ForYouStateWriter, the sink of a running Feed) did is the UserStore's job in the
 * plugin (ST-01: edits applied locally at once, queued, saved, replayed by id). How an edit kind changes the state is
 * FY-01's (forYouEditKinds); this file only builds the edit data the app builds, so a replay gives the same result.
 *
 * Undo (D242): the app's Undo slot is filled when the More / Less edit runs. Here the record is computed when the
 * action is made, from the store's local state (the state the store applies the edit to at once), and travels inside
 * the fyUndo edit as `undo` (the app's `kept` record), so the Undo needs nothing from memory after a reload.
 */
import type { SharedLikes, StateEditEntry, Unsubscribe, UserStore, Platform } from "../core/api";
import { applyForYouFeedback, NeverShowList } from "../engine/feedback";
import type { ForYouFeedbackUndo } from "../engine/feedback";
import type { NeverShowKind } from "../engine/api";
import type { FeedPost, NamedRef } from "../engine/models";
import { FeedAlgorithmState } from "../engine/state";
import type { FeedbackToken, ForYouFeedback, NeverShowView } from "./api";

interface TokenRecord {
  undo: ForYouFeedbackUndo | null;
  undone: boolean;
}

export function createForYouFeedback(store: UserStore, likes: SharedLikes, platform: Platform): ForYouFeedback {
  return new ForYouFeedbackImpl(store, likes, platform);
}

class ForYouFeedbackImpl implements ForYouFeedback {
  private revision = 0;
  private slotCount = 0;
  // Never pruned: the app's tokens are objects held by the callers and never pruned either (foryou_feedback.dart:430-447,
  // 478-480); here one small record per More / Less action lives for the page load, as the Undo needs it by id.
  private readonly tokens = new Map<string, TokenRecord>();
  private readonly listeners = new Set<(view: NeverShowView) => void>();
  private view: NeverShowView;

  constructor(
    private readonly store: UserStore,
    likes: SharedLikes,
    private readonly platform: Platform,
  ) {
    this.view = this.viewFromStore();
    // D231: each saved like or unlike bumps the revision (the next For you page reads the saved state again).
    likes.subscribe(() => {
      this.revision++;
    });
    store.subscribe((change) => {
      if (change.kind === "state" || change.kind === "status") this.setView(this.viewFromStore());
    });
  }

  /** The list as the store holds it; loading while there is no local copy or the read failed (YS-099: never the
   *  defaults of a state that could not be read). */
  private viewFromStore(): NeverShowView {
    const state = this.store.feedState();
    if (state === null || this.store.status().phase === "read_failed") {
      return { list: NeverShowList.empty as unknown as NeverShowView["list"], loading: true };
    }
    return { list: NeverShowList.savedIn(state as unknown as FeedAlgorithmState) as unknown as NeverShowView["list"], loading: false };
  }

  private setView(view: NeverShowView): void {
    this.view = view;
    for (const l of [...this.listeners]) l(view);
  }

  private edit(d: StateEditEntry["d"]): void {
    this.store.edit(
      { target: "state", d, id: this.store.newEditId(), at: this.platform.clock.nowMs() },
      { immediate: true },
    );
  }

  private feedback(post: FeedPost, kind: "more" | "less"): FeedbackToken {
    // The slot id ties the action and its Undo together on the device (the app's ForYouUndoSlot id).
    const id = `${this.platform.clock.nowMs()}-${this.slotCount++}`;
    const before = (this.store.feedState() as unknown as FeedAlgorithmState | null) ?? FeedAlgorithmState.initial;
    let undo: ForYouFeedbackUndo | null = null;
    try {
      undo = applyForYouFeedback(before, post, kind).undo;
    } catch (e) {
      this.platform.log.warn("foryou feedback: undo record not made", e);
    }
    this.tokens.set(id, { undo, undone: false });
    this.edit({ k: "fyFeedback", post: post.light().toJson(), kind, slot: id });
    this.revision++;
    return { id, kind, key: post.key };
  }

  moreLikeThis(post: FeedPost): FeedbackToken {
    return this.feedback(post, "more");
  }

  lessLikeThis(post: FeedPost): FeedbackToken {
    return this.feedback(post, "less");
  }

  /** Once per token (YS-096). */
  undo(token: FeedbackToken): void {
    let rec = this.tokens.get(token.id);
    if (rec === undefined) {
      rec = { undo: null, undone: false };
      this.tokens.set(token.id, rec);
    }
    if (rec.undone) return;
    const d: StateEditEntry["d"] =
      rec.undo === null ? { k: "fyUndo", slot: token.id } : { k: "fyUndo", slot: token.id, undo: rec.undo.toJson() };
    this.edit(d);
    rec.undone = true; // only once the store took it: a refused Undo can be tried again
    this.revision++;
  }

  neverShow(refs: ReadonlyArray<{ readonly kind: NeverShowKind; readonly ref: NamedRef }>): void {
    if (refs.length === 0) return;
    let l = this.view.list as unknown as NeverShowList;
    for (const r of refs) l = l.add(r.kind, r.ref);
    this.edit({ k: "fyNever", refs: refs.map((r) => ({ kind: r.kind, ref: r.ref.toJson() })) });
    this.revision++;
    this.setView({ list: l as unknown as NeverShowView["list"], loading: this.view.loading });
  }

  showAgain(refs: ReadonlyArray<{ readonly kind: NeverShowKind; readonly id: string }>): void {
    if (refs.length === 0) return;
    let l = this.view.list as unknown as NeverShowList;
    for (const r of refs) l = l.remove(r.kind, r.id);
    this.edit({ k: "fyShowAgain", refs: refs.map((r) => ({ kind: r.kind, id: r.id })) });
    this.revision++;
    this.setView({ list: l as unknown as NeverShowView["list"], loading: this.view.loading });
  }

  neverShowView(): NeverShowView {
    return this.view;
  }

  subscribeNeverShow(listener: (view: NeverShowView) => void): Unsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  stateRevision(): number {
    return this.revision;
  }
}
