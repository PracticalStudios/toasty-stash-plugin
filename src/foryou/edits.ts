/**
 * FY-01 edits.ts: the For you state edit kinds (port of StashTV-Flutter lib/features/foryou/state/foryou_state_edits.dart,
 * forYouEditFromData and everything it builds) as pure appliers for the UserStore, and the ranking rule of
 * foryou_settings.dart (forYouRankingChanged).
 *
 * An applier is a pure function of (latest state, the edit's data): it closes over nothing, so a queued edit replays to
 * the same result after a reload or on a newer base (BACKEND-CONTRACT 7.2). Each kind says below why it is safe on a
 * newer base. The store applies an edit id once, so "not idempotent" below means only "must not be applied twice by
 * mistake", which the ids guarantee.
 *
 * Kinds (the keys of forYouEditKinds; none overlaps the Feed's: set, hide, reset, unhideAll, like, meh, passive):
 *   fyApply     { p: {settingsKey: value} }      merge fixed settings keys.
 *   fyHome      { videos?, galleries?, mix? }    Home's For you content, only the fields given.
 *   fyKnobs     { op: {op: ...}, disc?: false }  one change of the knobs (the ops of forYouKnobsOp).
 *   fyResume    {}                               paused -> the last learning speed.
 *   fyFeedback  { post, kind, slot }             More / Less like this (built by feedback.ts).
 *   fyUndo      { slot, undo? }                  its Undo.
 *   fyNever     { refs: [{kind, ref}] }          add to Never show.
 *   fyShowAgain { refs: [{kind, id}] }           remove from Never show.
 */
import type { StateEditApplier, StateEditKinds } from "../core/api";
import { clampNum, FormatException, jsJsonEncode } from "../engine/math";
import { FeedPost, isJsonObject, jget, NamedRef } from "../engine/models";
import {
  applyForYouFeedback,
  ForYouFeedbackUndo,
  NeverShowList,
  undoForYouFeedback,
  withNeverShow,
} from "../engine/feedback";
import type { NeverShowKind } from "../engine/feedback";
import { ForYouLearning, ForYouSlider, ForYouStyle, HomeForYouContent } from "../engine/knobs";
import type { ForYouKnobs } from "../engine/knobs";
import type { ForYouPreset, ForYouSliderValues } from "../engine/knobs";
import {
  activeValues,
  addOwn,
  ForYouOwnStyle,
  hasStyle,
  removeOwn,
  renameOwn,
  resetBuiltIn,
  restoreOwn,
  select,
  valuesOf,
  withValues,
} from "../engine/styles";
import { persistSettings } from "../engine/state";
import type { FeedAlgorithmState } from "../engine/state";
import type { FeedSettings } from "../engine/settings";

type Data = Readonly<Record<string, unknown>>;
type Partial2 = Record<string, unknown>;

// ---------------------------------------------------------------------------------------------------------------------
// The knobs ops (foryou_state_edits.dart forYouKnobsOp)
// ---------------------------------------------------------------------------------------------------------------------

function need(op: Data, key: string): string {
  const v = op[key];
  if (typeof v !== "string") throw new FormatException("knobs op needs " + key);
  return v;
}
function needInt(op: Data, key: string): number {
  const v = op[key];
  // Dart `(op[key] as num).toInt()`: truncation toward zero.
  if (typeof v !== "number" || !Number.isFinite(v)) throw new FormatException("knobs op needs " + key);
  return Math.trunc(v);
}

/**
 * The knobs change `op` as a function of the knobs it applies to. Throws FormatException on an op it does not know.
 * Replay on a newer base: every op names styles by id and carries absolute values; an id that is gone leaves the knobs
 * unchanged (select, rename, delete, restore, values), so nothing another tab did is overwritten except the very value
 * this op sets (the later edit wins for that one value).
 */
export function forYouKnobsOp(op: unknown): (k: ForYouKnobs) => ForYouKnobs {
  if (!isJsonObject(op)) throw new FormatException("knobs op");
  const o = op as unknown as Data;
  let values: (v: ForYouPreset) => ForYouPreset;
  switch (o.op) {
    case "select": {
      const id = need(o, "id");
      return (k) => (hasStyle(k, id) ? select(k, id) : k);
    }
    case "slider": {
      const name = need(o, "s");
      const slider = ForYouSlider.values.find((s) => s.name === name);
      if (slider === undefined) throw new FormatException("knobs op needs a slider");
      const stop = o.stop === null || o.stop === undefined ? null : needInt(o, "stop");
      values = (v) => {
        const next: ForYouSliderValues = new Map(v.sliders);
        if (stop === null) next.delete(slider);
        else next.set(slider, clampNum(stop, 0, 4));
        return { discover: v.discover, sliders: next };
      };
      break;
    }
    case "discover": {
      const d = o.v;
      if (typeof d !== "number" || !Number.isFinite(d)) throw new FormatException("knobs op needs v");
      values = (v) => ({ discover: d, sliders: v.sliders });
      break;
    }
    case "resetSliders":
      values = (v) => ({ discover: v.discover, sliders: new Map() });
      break;
    case "resetStyle": {
      const name = need(o, "style");
      const st = ForYouStyle.builtIns.find((s) => s.name === name);
      if (st === undefined) throw new FormatException("not a built-in style");
      return (k) => resetBuiltIn(k, st);
    }
    case "new": {
      const name = need(o, "name");
      return (k) => addOwn(k, name, activeValues(k), { select: true });
    }
    case "duplicate": {
      const id = need(o, "id");
      const name = need(o, "name");
      return (k) => {
        const at = k.own.findIndex((s) => s.id === id);
        return addOwn(k, name, valuesOf(k, id), { at: at < 0 ? k.own.length : at + 1 });
      };
    }
    case "rename": {
      const id = need(o, "id");
      const name = need(o, "name");
      return (k) => renameOwn(k, id, name);
    }
    case "delete": {
      const id = need(o, "id");
      return (k) => removeOwn(k, id);
    }
    case "restore": {
      const style = ForYouOwnStyle.fromJson(o.style);
      if (style === null) throw new FormatException("knobs op needs style");
      const at = needInt(o, "at");
      const active = o.active === true;
      return (k) => restoreOwn(k, style, at, { select: active });
    }
    case "learning": {
      const v = needInt(o, "v");
      return (k) =>
        k.copyWith({
          learning: v,
          resumeLearning: v === ForYouLearning.paused ? undefined : v,
        });
    }
    default:
      throw new FormatException("unknown knobs op");
  }
  const id = o.id;
  if (id !== undefined && id !== null && typeof id !== "string") throw new FormatException("knobs id");
  return (k) => {
    const sid = typeof id === "string" ? id : k.activeId;
    return withValues(k, sid, values(valuesOf(k, sid)));
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// The settings change as keys to merge (foryou_state_edits.dart forYouPartialOf, forYouKnobsPartial, forYouHomePartial)
// ---------------------------------------------------------------------------------------------------------------------

/** The saved settings keys of knobs `k`; Discover follows the active style unless `discover` is false. */
export function forYouKnobsPartial(k: ForYouKnobs, discover: boolean): Partial2 {
  const out: Partial2 = { forYou: k.toJson() };
  if (discover) out.discoverVsFamiliar = activeValues(k).discover;
  return out;
}

/** Home's For you content with the given fields changed (at least one kind stays on: else nothing changes). */
export function forYouHomePartial(
  st: FeedSettings,
  change: { videos?: boolean | null; galleries?: boolean | null; mix?: number | null },
): Partial2 {
  const c = st.homeForYou;
  const v = change.videos ?? c.videos;
  const g = change.galleries ?? c.galleries;
  if (!v && !g) return {};
  const mix = change.mix ?? c.mix;
  return { homeForYou: new HomeForYouContent({ videos: v, galleries: g, mix }).toJson() };
}

/**
 * The settings change `data` (`fyApply`, `fyHome`, `fyKnobs`) as the keys to merge into the settings it runs on.
 * Throws FormatException on data it does not know.
 */
export function forYouPartialOf(data: Data): (st: FeedSettings) => Partial2 {
  switch (data.k) {
    case "fyApply": {
      const p = data.p;
      if (!isJsonObject(p)) throw new FormatException("fyApply needs keys");
      const partial: Partial2 = { ...(p as Record<string, unknown>) };
      return () => partial;
    }
    case "fyHome": {
      const { videos, galleries, mix } = data;
      if (
        (videos != null && typeof videos !== "boolean") ||
        (galleries != null && typeof galleries !== "boolean") ||
        (mix != null && (typeof mix !== "number" || !Number.isFinite(mix)))
      ) {
        throw new FormatException("fyHome values");
      }
      return (st) =>
        forYouHomePartial(st, {
          videos: videos as boolean | null | undefined,
          galleries: galleries as boolean | null | undefined,
          mix: mix as number | null | undefined,
        });
    }
    case "fyKnobs": {
      const f = forYouKnobsOp(data.op);
      const discover = data.disc !== false;
      return (st) => forYouKnobsPartial(f(st.forYou), discover);
    }
  }
  throw new FormatException("not a For you settings change");
}

function asState(s: unknown): FeedAlgorithmState {
  return s as FeedAlgorithmState;
}

/** A settings change as an edit of a saved state: the same transform wherever it runs. A change that changes nothing
 *  leaves the state as it is. */
function settingsApplier(state: FeedAlgorithmState, d: Data): FeedAlgorithmState {
  const p = forYouPartialOf(d)(state.settings);
  if (Object.keys(p).length === 0) return state;
  return asState(persistSettings(state, p)?.state ?? state);
}

// ---------------------------------------------------------------------------------------------------------------------
// The appliers
// ---------------------------------------------------------------------------------------------------------------------

function refsOf(d: Data): Array<Record<string, unknown>> {
  const refs = d.refs;
  if (!Array.isArray(refs)) return [];
  return refs.map((e) => {
    if (!isJsonObject(e)) throw new FormatException("bad ref");
    return e as unknown as Record<string, unknown>;
  });
}
function kindOf(v: unknown): NeverShowKind {
  if (v === "performer" || v === "studio" || v === "tag") return v;
  throw new FormatException("bad kind");
}

const fyApply: StateEditApplier = (s, d) => settingsApplier(asState(s), d);
const fyHome: StateEditApplier = fyApply;
const fyKnobs: StateEditApplier = fyApply;

/** "Resume": back to the last learning speed; a no-op when not paused. persistSettings drains what was saved while
 *  paused (D77). Replay on a newer base: it reads the base's own resumeLearning and does nothing if the base is not
 *  paused (another tab resumed first). */
const fyResume: StateEditApplier = (s) => {
  const state = asState(s);
  const k = state.settings.forYou as unknown as ForYouKnobs;
  if (!k.paused) return state;
  return asState(persistSettings(state, { forYou: k.copyWith({ learning: k.resumeLearning }).toJson() })?.state ?? state);
};

/** More / Less like this. Replay: the record lists are sets of keys (a key already there stays once); the overlay
 *  nudge is applied once per edit id by the store. */
const fyFeedback: StateEditApplier = (s, d) => {
  const kind = d.kind;
  if (kind !== "more" && kind !== "less") throw new FormatException("bad feedback kind");
  return asState(applyForYouFeedback(asState(s), FeedPost.fromJson(d.post), kind).state);
};

/** The Undo of a More / Less like this. The record travels in the edit (`undo`), so it needs nothing from memory; with
 *  no record it leaves the state as it is (the app's `kept == null`, foryou_state_edits.dart:65). */
const fyUndo: StateEditApplier = (s, d) => {
  const undo = ForYouFeedbackUndo.fromJson(d.undo);
  return undo === null ? s : asState(undoForYouFeedback(asState(s), undo));
};

/** Never show add. Replay: adding an id that is there changes nothing (NeverShowList.add skips it). */
const fyNever: StateEditApplier = (s, d) => {
  const state = asState(s);
  let list = NeverShowList.savedIn(state);
  for (const r of refsOf(d)) {
    const ref = NamedRef.fromJson(r.ref);
    if (ref === null) throw new FormatException("bad ref");
    list = list.add(kindOf(r.kind), ref);
  }
  return withNeverShow(state, list);
};

/** Never show remove. Replay: removing an id that is gone changes nothing. */
const fyShowAgain: StateEditApplier = (s, d) => {
  const state = asState(s);
  let list = NeverShowList.savedIn(state);
  for (const r of refsOf(d)) {
    if (typeof r.id !== "string") throw new FormatException("bad id");
    list = list.remove(kindOf(r.kind), r.id);
  }
  return withNeverShow(state, list);
};

/** The For you state edit kinds, passed to createUserStore together with feedEditKinds. */
export const forYouEditKinds: StateEditKinds = {
  fyApply,
  fyHome,
  fyKnobs,
  fyResume,
  fyFeedback,
  fyUndo,
  fyNever,
  fyShowAgain,
};

// ---------------------------------------------------------------------------------------------------------------------
// Which changes re-rank (foryou_settings.dart forYouRankingChanged / feedOnlySettingKeys)
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Settings keys that rank. The app counts every key except its feed-only list and the learning speed
 * (foryou_settings.dart:53-65, 543-560); the plugin lists the ranking keys instead, so a Feed-only or view-only key
 * written by another piece (zoom, volume, playback, theater, sort, content mix) never moves the revision. Difference
 * from the app: it would also have counted zoom, sortValue, galleryMinImages, playbackSpeed and theater* (nothing in
 * the app edits them through this controller, so nothing changes for it).
 */
export const FOR_YOU_RANKING_SETTING_KEYS: ReadonlyArray<string> = [
  "discoverVsFamiliar",
  "advancedWeights",
  "maxRecentlyShown",
  "homeForYou",
];

/** Whether before -> after changes how Home, Reels or the Feed rank: a ranking key, or the ranking part of the knobs
 *  (active style identity and the active sliders; the learning speed, names and other styles re-rank nothing). */
export function forYouRankingChanged(before: FeedSettings, after: FeedSettings): boolean {
  if (before === after) return false;
  const a = before.toJson();
  const b = after.toJson();
  for (const k of FOR_YOU_RANKING_SETTING_KEYS) {
    if (jsJsonEncode(jget(a, k)) !== jsJsonEncode(jget(b, k))) return true;
  }
  return jsJsonEncode(before.forYou.rankingJson()) !== jsJsonEncode(after.forYou.rankingJson());
}
