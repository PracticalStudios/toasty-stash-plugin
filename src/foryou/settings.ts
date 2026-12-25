/**
 * FY-01 settings.ts: the For you settings logic with no drawing (port of StashTV-Flutter
 * lib/features/foryou/state/foryou_settings.dart: ForYouSettingsController, ForYouPaused, forYouSettingsChangesProvider).
 *
 * Interface: src/foryou/api.ts (ForYouSettings, ForYouSettingsView, createForYouSettings). The edit kinds are edits.ts.
 *
 * Where the settings live: every For you setting is part of the Feed state the UserStore holds (BACKEND-CONTRACT 6.0):
 *   document feed_settings: discoverVsFamiliar, forYou (style, ownId, sliders, edited, own, nextOwn, learning,
 *     resumeLearning), homeForYou (Home's own content);
 *   document hidden_items: the hidden card keys; document learning: forYouPaused (actions saved while paused).
 * All of forYou and discoverVsFamiliar are SHARED by Home, Reels, the Feed and Up next (one set for all screens);
 * homeForYou is Home's alone (a per-screen setting: forYouSettings(consumer) puts it into the settings only Home ranks
 * with); sceneMix, galleryMix and the other Feed keys are the Feed's and are not touched here.
 *
 * Nothing here writes a document: every change is an EDIT (edits.ts) given to UserStore.edit, applied by the store to
 * the latest state, queued while the backend does not answer and replayed after a conflict. The view is read from the
 * store (`feedState()` with every queued edit applied), so "a save that has not landed yet still ranks" (YS-010).
 *
 * `revision` (YS-009): goes up when a ranking setting changes in the store's state (this tab or another), by the rule of
 * edits.ts forYouRankingChanged, and on reset() and showHidden() (the app bumps on both, always). It does not move for
 * a learning-speed change, a rename, another style's values, a Feed-only or view-only key, or any other change of the
 * state (a like, a page shown).
 */
import type { Platform, StateEditEntry, Unsubscribe, UserStore } from "../core/api";
import { forYouSettings } from "../engine/foryou";
import type { ForYouConsumer } from "../engine/foryou";
import { feedHiddenItemsKey, pausedSignalsKey } from "../engine/feedback";
import { jsJsonEncode } from "../engine/math";
import {
  feedKnobsCodec,
  ForYouLearning,
  ForYouSlider,
  ForYouStyle,
} from "../engine/knobs";
import type { HomeForYouContent } from "../engine/knobs";
import type { ForYouKnobs } from "../engine/knobs";
import { FeedFilterMode, FeedSettings } from "../engine/settings";
import type { FeedAlgorithmState } from "../engine/state";
import { ForYouOwnStyle, hasStyle, nextOwnId, valuesOf } from "../engine/styles";
import type { ForYouSettings, ForYouSettingsView } from "./api";
import { forYouKnobsOp, forYouRankingChanged } from "./edits";

/** The settings a Home row sorted by For you ranks with (consumer "homeRow"): Home's saved settings, with the mode and the scene / gallery
 *  mix forced to the row's one kind (the list holds nothing else, so the mix must not starve it). */
export function homeRowSettings(feed: FeedSettings, kind: "scene" | "gallery"): FeedSettings {
  return feed.copyWith({
    filterMode: kind === "scene" ? FeedFilterMode.scenes : FeedFilterMode.galleries,
    sceneMix: kind === "scene" ? 100 : 0,
    galleryMix: kind === "scene" ? 0 : 100,
  });
}

/** The view plus `loading`: true while the store has no state yet or its last read failed (YS-099, D150: the page waits
 *  and shows no defaults as if they were the user's). The interface's view has no such field (see the hand-back). */
export interface ForYouSettingsViewFull extends ForYouSettingsView {
  readonly loading: boolean;
}

/** What undoDelete needs: the deleted own style, where it was and whether it was active (ForYouDeletedStyle). */
export interface ForYouDeletedStyle {
  readonly style: ForYouOwnStyle;
  readonly at: number;
  readonly wasActive: boolean;
}

/** The settings object with the app's named operations (the interface has only setKnobs, which takes a function). */
export interface ForYouSettingsOps extends ForYouSettings {
  view(): ForYouSettingsViewFull;
  subscribe(listener: (view: ForYouSettingsViewFull) => void): Unsubscribe;
  /** Make style `id` (a built-in's key or an own style's id) the active one; the active one again does nothing (D170). */
  selectStyle(id: string): void;
  /** Slider `s` of style `id` (default: the active one) to `stop` 0..4, or Auto (null). */
  setSlider(s: ForYouSlider, stop: number | null, id?: string): void;
  /** Discover (0 = familiar .. 100 = discover) of style `id` (default: the active one). */
  setDiscover(value: number, id?: string): void;
  /** "Reset to auto": every slider of style `id` (default: the active one) back on Auto. */
  resetSliders(id?: string): void;
  /** "Reset to default": built-in `s` back to its preset values. */
  resetStyle(s: ForYouStyle): void;
  /** "New style": an own style from the active style's values, made active. Returns its id. */
  newStyle(name: string): string;
  /** "Duplicate": an own style with style `id`'s values (after it, or last). Returns its id. */
  duplicateStyle(id: string, name: string): string;
  /** Own style `id` is called `name` (blank is ignored). */
  renameStyle(id: string, name: string): void;
  /** Deletes own style `id` (the active one falls back to Balanced); null when there is no such own style. */
  deleteStyle(id: string): ForYouDeletedStyle | null;
  /** Undo of deleteStyle: the style is back where it was, active again if it was. */
  undoDelete(d: ForYouDeletedStyle): void;
  /** Learning speed 0 (paused) .. 4; a non-paused speed is also the speed "resume" returns to. */
  setLearning(stop: number): void;
}

export function createForYouSettings(store: UserStore, platform: Platform): ForYouSettingsOps {
  return new ForYouSettingsImpl(store, platform);
}

/** Cheap content compare of two string lists. */
function sameList(a: ReadonlyArray<string>, b: ReadonlyArray<string>): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function listOfRaw(raw: unknown): string[] {
  // foryou state: hiddenItemsOf semantics (engine/feedback.ts _keys): a list, each non-null element as text.
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const e of raw) if (e !== null && e !== undefined) out.push(String(e));
  return out;
}

interface Source {
  readonly settings: FeedSettings;
  readonly rawHidden: unknown;
  readonly rawPaused: unknown;
}

class ForYouSettingsImpl implements ForYouSettingsOps {
  private readonly defaults: FeedSettings = FeedSettings.defaults(feedKnobsCodec);
  private readonly listeners = new Set<(view: ForYouSettingsViewFull) => void>();
  private revision = 0;
  private lastSettings: FeedSettings = this.defaults;
  private depth = 0;
  private cached: ForYouSettingsViewFull | null = null;
  private src: Source | null = null;

  constructor(
    private readonly store: UserStore,
    private readonly platform: Platform,
  ) {
    // The state the store already holds is the starting point, not a change.
    const first = store.feedState();
    if (first !== null) this.lastSettings = (first as FeedAlgorithmState).settings;
    this.refresh(false);
    store.subscribe((change) => {
      // Inside a batch the end of the batch reads the store once (one bump, one notice).
      if ((change.kind === "state" || change.kind === "status") && this.depth === 0) this.refresh(false);
    });
  }

  // -------------------------------------------------------------------------------------------------------------------
  // The view
  // -------------------------------------------------------------------------------------------------------------------

  view(): ForYouSettingsViewFull {
    if (this.depth === 0) this.refresh(false);
    return this.cached as ForYouSettingsViewFull;
  }

  subscribe(listener: (view: ForYouSettingsViewFull) => void): Unsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  settingsFor(consumer: ForYouConsumer): FeedSettings {
    return forYouSettings(consumer, this.view().feed);
  }

  /** Reads the store, moves `revision` if a ranking setting changed (or `forceBump`), and tells the listeners when the
   *  view changed. Returns whether it did. Never runs inside a batch (the batch's end does it once). */
  private refresh(forceBump: boolean): boolean {
    const state = this.store.feedState() as FeedAlgorithmState | null;
    const settings = state === null ? this.defaults : state.settings;
    let bump = forceBump;
    if (settings !== this.lastSettings) {
      if (forYouRankingChanged(this.lastSettings, settings)) bump = true;
      this.lastSettings = settings;
    }
    if (bump) this.revision++;
    const loading = state === null || this.store.status().phase === "read_failed";
    const rawHidden = state === null ? undefined : state.extras.get(feedHiddenItemsKey);
    const rawPaused = state === null ? undefined : state.extras.get(pausedSignalsKey);
    const prev = this.cached;
    const src = this.src;
    if (
      prev !== null &&
      src !== null &&
      prev.revision === this.revision &&
      prev.loading === loading &&
      src.settings === settings &&
      src.rawHidden === rawHidden &&
      src.rawPaused === rawPaused
    ) {
      return false;
    }
    let hidden: ReadonlyArray<string> = rawHidden === src?.rawHidden && prev !== null ? prev.hidden : listOfRaw(rawHidden);
    if (prev !== null && sameList(prev.hidden, hidden)) hidden = prev.hidden;
    const pausedCount = Array.isArray(rawPaused) ? rawPaused.length : 0;
    this.src = { settings, rawHidden, rawPaused };
    if (
      prev !== null &&
      prev.revision === this.revision &&
      prev.loading === loading &&
      prev.pausedCount === pausedCount &&
      sameList(prev.hidden, hidden) &&
      (prev.feed === settings || jsJsonEncode(prev.feed.toJson()) === jsJsonEncode(settings.toJson()))
    ) {
      return false; // same content under new references: keep the object
    }
    const knobs = settings.forYou;
    this.cached = {
      feed: settings,
      knobs,
      home: settings.homeForYou,
      paused: knobs.paused,
      pausedCount,
      hidden,
      revision: this.revision,
      loading,
    };
    if (this.depth === 0) for (const l of [...this.listeners]) l(this.cached);
    return true;
  }

  /** Runs `fn` (which makes several edits) so the listeners hear one change and `revision` moves once. */
  private batch(fn: () => void, forceBump = false): void {
    this.depth++;
    try {
      fn();
    } catch (e) {
      this.platform.log.error("foryou settings: a change failed", e);
    } finally {
      this.depth--;
    }
    if (this.depth === 0) this.refresh(forceBump);
  }

  private edit(d: StateEditEntry["d"]): void {
    try {
      this.store.edit(
        { target: "state", d, id: this.store.newEditId(), at: this.platform.clock.nowMs() },
        { immediate: true },
      );
    } catch (e) {
      this.platform.log.error("foryou settings: an edit could not be given to the store", e);
    }
  }

  /** The knobs as loaded, or null while the store has no state (changes made then are queued and checked when they
   *  are applied: edits.ts). */
  private loadedKnobs(): ForYouKnobs | null {
    const state = this.store.feedState();
    return state === null ? null : (state.settings.forYou as ForYouKnobs);
  }

  private knobsEdit(op: Record<string, unknown>, discover = true): void {
    this.edit(discover ? { k: "fyKnobs", op } : { k: "fyKnobs", op, disc: false });
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Interface
  // -------------------------------------------------------------------------------------------------------------------

  /**
   * A generic change of the knobs, turned into the app's ops by comparing before and after (the interface's form takes a
   * function; an edit must be data that replays on a newer base). Handled: active style, any style's Discover and slider
   * stops, own style add / rename / delete, learning speed. Anything else the function changed is logged and dropped.
   * Prefer the named operations below.
   */
  setKnobs(change: (k: ForYouKnobs) => ForYouKnobs): void {
    const before = this.view().knobs;
    let after: ForYouKnobs;
    try {
      after = change(before);
    } catch (e) {
      this.platform.log.error("foryou settings: setKnobs function threw", e);
      return;
    }
    if (after === before) return;
    const ops = knobsDiffOps(before, after);
    // Check: the ops, applied to `before`, give the ranking identity and learning of `after`.
    let check = before;
    try {
      for (const o of ops) check = forYouKnobsOp(o)(check);
    } catch (e) {
      this.platform.log.error("foryou settings: setKnobs produced an invalid op", e);
      return;
    }
    if (jsJsonEncode(check.rankingJson()) !== jsJsonEncode(after.rankingJson()) || check.learning !== after.learning) {
      this.platform.log.warn("foryou settings: setKnobs changed something the ops cannot express; part is not saved");
    }
    this.batch(() => {
      for (const o of ops) this.knobsEdit(o, o.op !== "learning");
    });
  }

  setHome(content: HomeForYouContent): void {
    const cur = this.view().home;
    const videos = content.videos;
    const galleries = content.galleries;
    if (!videos && !galleries) {
      this.platform.log.warn("foryou settings: Home needs at least one kind on; change refused");
      return;
    }
    const mix = Number.isFinite(content.mix) ? Math.min(100, Math.max(0, content.mix)) : cur.mix;
    const d: Record<string, unknown> = { k: "fyHome" };
    if (videos !== cur.videos) d.videos = videos;
    if (galleries !== cur.galleries) d.galleries = galleries;
    if (mix !== cur.mix) d.mix = mix;
    if (Object.keys(d).length === 1) return;
    this.edit(d as StateEditEntry["d"]);
  }

  setPaused(paused: boolean): void {
    const cur = this.view();
    if (paused === cur.paused) return;
    if (paused) this.setLearning(ForYouLearning.paused);
    else this.edit({ k: "fyResume" });
  }

  reset(): void {
    this.batch(() => this.edit({ k: "reset" }), true);
  }

  showHidden(keys: ReadonlyArray<string> | "all"): void {
    const hidden = this.view().hidden;
    if (keys === "all") {
      if (hidden.length === 0) return;
      this.batch(() => this.edit({ k: "unhideAll" }), true);
      return;
    }
    const wanted = keys.filter((k) => hidden.includes(k));
    if (wanted.length === 0) return;
    this.batch(() => {
      for (const key of wanted) this.edit({ k: "hide", key, hidden: false });
    }, true);
  }

  selectStyle(id: string): void {
    const k = this.loadedKnobs();
    if (k !== null) {
      if (!hasStyle(k, id)) return;
      if (k.activeId === id) return; // D170: no save, no re-rank
    }
    this.knobsEdit({ op: "select", id });
  }

  setSlider(s: ForYouSlider, stop: number | null, id?: string): void {
    if (stop !== null && !Number.isFinite(stop)) return;
    const op: Record<string, unknown> = { op: "slider", s: s.name, stop: stop === null ? null : Math.min(4, Math.max(0, Math.round(stop))) };
    if (id !== undefined) op.id = id;
    this.knobsEdit(op);
  }

  setDiscover(value: number, id?: string): void {
    if (!Number.isFinite(value)) return;
    const op: Record<string, unknown> = { op: "discover", v: Math.min(100, Math.max(0, value)) };
    if (id !== undefined) op.id = id;
    this.knobsEdit(op);
  }

  resetSliders(id?: string): void {
    this.knobsEdit(id === undefined ? { op: "resetSliders" } : { op: "resetSliders", id });
  }

  resetStyle(s: ForYouStyle): void {
    if (!ForYouStyle.builtIns.includes(s)) return;
    this.knobsEdit({ op: "resetStyle", style: s.name });
  }

  newStyle(name: string): string {
    const before = this.view().knobs;
    const predicted = nextOwnId(before);
    this.knobsEdit({ op: "new", name });
    return this.newOwnIdSince(before) ?? predicted;
  }

  duplicateStyle(id: string, name: string): string {
    const before = this.view().knobs;
    const predicted = nextOwnId(before);
    this.knobsEdit({ op: "duplicate", id, name });
    return this.newOwnIdSince(before) ?? predicted;
  }

  /** The id of the own style that exists now and did not in `before` (the store applied the edit to its state at once),
   *  or null when the state is not loaded or no style was added. */
  private newOwnIdSince(before: ForYouKnobs): string | null {
    const now = this.loadedKnobs();
    if (now === null) return null;
    const had = new Set(before.own.map((o) => o.id));
    const added = now.own.filter((o) => !had.has(o.id));
    return added.length > 0 ? (added[added.length - 1] as ForYouOwnStyle).id : null;
  }

  renameStyle(id: string, name: string): void {
    const n = name.trim();
    if (n === "") return;
    this.knobsEdit({ op: "rename", id, name: n });
  }

  deleteStyle(id: string): ForYouDeletedStyle | null {
    const k = this.loadedKnobs();
    if (k === null) return null;
    const at = k.own.findIndex((o) => o.id === id);
    if (at < 0) return null;
    const d: ForYouDeletedStyle = { style: k.own[at] as ForYouOwnStyle, at, wasActive: k.activeId === id };
    this.knobsEdit({ op: "delete", id });
    return d;
  }

  undoDelete(d: ForYouDeletedStyle): void {
    this.knobsEdit({ op: "restore", style: d.style.toJson(), at: d.at, active: d.wasActive });
  }

  setLearning(stop: number): void {
    if (!Number.isFinite(stop)) return;
    const v = Math.min(4, Math.max(0, Math.round(stop)));
    const k = this.loadedKnobs();
    if (k !== null && k.learning === v) return;
    // The learning speed only: Discover stays as saved.
    this.knobsEdit({ op: "learning", v }, false);
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// setKnobs: before / after -> the app's ops
// ---------------------------------------------------------------------------------------------------------------------

/** The ops that turn `before` into `after`, in an order that works: deletes, adds, values, renames, active style,
 *  learning speed. */
export function knobsDiffOps(before: ForYouKnobs, after: ForYouKnobs): Array<Record<string, unknown>> {
  const ops: Array<Record<string, unknown>> = [];
  const beforeIds = new Set(before.own.map((o) => o.id));
  const afterIds = new Set(after.own.map((o) => o.id));
  for (const o of before.own) if (!afterIds.has(o.id)) ops.push({ op: "delete", id: o.id });
  after.own.forEach((o, at) => {
    if (!beforeIds.has(o.id)) ops.push({ op: "restore", style: o.toJson(), at, active: false });
  });
  const ids = [...ForYouStyle.builtIns.map((s) => s.key), ...after.own.filter((o) => beforeIds.has(o.id)).map((o) => o.id)];
  for (const id of ids) {
    const a = valuesOf(before, id);
    const b = valuesOf(after, id);
    if (a.discover !== b.discover) ops.push({ op: "discover", id, v: b.discover });
    for (const s of ForYouSlider.values) {
      const x = a.sliders.get(s) ?? null;
      const y = b.sliders.get(s) ?? null;
      if (x !== y) ops.push({ op: "slider", id, s: s.name, stop: y });
    }
  }
  for (const o of after.own) {
    const was = before.own.find((p) => p.id === o.id);
    if (was !== undefined && was.name !== o.name) ops.push({ op: "rename", id: o.id, name: o.name });
  }
  if (after.activeId !== before.activeId) {
    ops.push({ op: "select", id: after.activeId });
  }
  if (after.learning !== before.learning) ops.push({ op: "learning", v: after.learning });
  return ops;
}
