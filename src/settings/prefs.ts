// P1: the typed catalog of every setting the settings screen edits (SETTINGS-SPEC 4.4) and the one module that reads and writes them, so no screen
// picks its own default (the rule src/core/api.ts already follows). Each entry knows where its value lives:
//   - `prefs`: a key of a user-store preferences document (`home_prefs` for the new `ui_*` keys, `reels_prefs` for the existing ones), written as a
//     per-key PrefsEditEntry (the path of watch_autoplay), so it syncs across browsers and tabs and queues when the backend is slow;
//   - `kv`: Platform.kv, this browser only (the two Feed layout keys).
// Existing stores are reused as they are: nothing moves and nothing migrates, and the controls on the screens keep writing the same keys. A missing,
// wrong-typed or out-of-range stored value reads as the default (rule V). Defaults equal today's constants (APP_DEFAULTS and the screens' own).
// Not here (the Feed's own state document, P4b): gridSize and filterMode of feed_settings.
import type { PrefsEditEntry, StoreChange, UserStore } from "../core/api";
import type { ScreenPrefsSource } from "../core/settings";
import { APP_DEFAULTS } from "../core/constants";
import { DARK_LOOKS, DEFAULT_LOOK_CHOICE, LIGHT_LOOKS } from "./lookHint";
import type { DarkLook, LightLook, LookMode } from "./lookHint";

export type PrefsDocName = "home_prefs" | "reels_prefs";
export type PrefWhere =
  | { readonly kind: "prefs"; readonly doc: PrefsDocName; readonly key: string }
  | { readonly kind: "kv"; readonly key: string };

export interface PrefDef<T> {
  /** The catalog name. */
  readonly id: string;
  readonly where: PrefWhere;
  /** Today's constant / the screen's own default. */
  readonly def: T;
  /** A stored raw value (any type; undefined when absent) to a valid value, or the default. */
  readonly read: (raw: unknown) => T;
  /** The value as stored (default: as is). */
  readonly write?: (v: T) => unknown;
}

function oneOf<T extends string | number>(list: ReadonlyArray<T>, fallback: T): (raw: unknown) => T {
  return (raw) => ((list as ReadonlyArray<unknown>).includes(raw) ? (raw as T) : fallback);
}
const bool = (fallback: boolean) => (raw: unknown): boolean => (typeof raw === "boolean" ? raw : fallback);
/** A number in [min, max] on a step grid of `step` from `min`; anything else is the default. */
function stepped(min: number, max: number, step: number, fallback: number): (raw: unknown) => number {
  return (raw) => {
    if (typeof raw !== "number" || !Number.isFinite(raw) || raw < min || raw > max) return fallback;
    const k = Math.round((raw - min) / step);
    return Math.min(max, min + k * step);
  };
}
function def<T>(id: string, where: PrefWhere, value: T, read: (raw: unknown) => T, write?: (v: T) => unknown): PrefDef<T> {
  return { id, where, def: value, read, write };
}
const home = (key: string): PrefWhere => ({ kind: "prefs", doc: "home_prefs", key });
const reels = (key: string): PrefWhere => ({ kind: "prefs", doc: "reels_prefs", key });

export const PAGE_SIZES = [24, 40, 60, 100] as const;
export const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
export const SKIP_FORWARD = { min: 10, max: 300, step: 5 } as const;
export const SKIP_BACK = { min: 5, max: 300, step: 5 } as const;
export type ResumeChoice = "continue" | "restart";
export type FeedWidthStep = 1 | 2 | 3 | 4;
export type WheelModeChoice = "page" | "zoom";
export type ButtonsChoice = "cream" | "amber";

export const PREFS = {
  // Appearance
  mode: def<LookMode>("mode", home("ui_mode"), DEFAULT_LOOK_CHOICE.mode, oneOf<LookMode>(["dark", "light", "system"], DEFAULT_LOOK_CHOICE.mode)),
  lookDark: def<DarkLook>("lookDark", home("ui_look_dark"), DEFAULT_LOOK_CHOICE.dark, oneOf<DarkLook>(DARK_LOOKS, DEFAULT_LOOK_CHOICE.dark)),
  lookLight: def<LightLook>("lookLight", home("ui_look_light"), DEFAULT_LOOK_CHOICE.light, oneOf<LightLook>(LIGHT_LOOKS, DEFAULT_LOOK_CHOICE.light)),
  buttons: def<ButtonsChoice>("buttons", home("ui_buttons"), "cream", oneOf<ButtonsChoice>(["cream", "amber"], "cream")),
  organizedBadge: def<boolean>("organizedBadge", home("ui_organized_badge"), APP_DEFAULTS.showOrganizedBadge, bool(APP_DEFAULTS.showOrganizedBadge)),
  // Home
  previews: def<boolean>("previews", home("ui_previews"), APP_DEFAULTS.homePreviews, bool(APP_DEFAULTS.homePreviews)),
  pageSize: def<number>("pageSize", home("ui_page_size"), APP_DEFAULTS.pageSize, oneOf<number>(PAGE_SIZES, APP_DEFAULTS.pageSize)),
  // Feed and Reels
  feedColumns: def<1 | 2>("feedColumns", { kind: "kv", key: "toasty.feed.columns" }, 1, (raw) => (raw === "2" || raw === 2 ? 2 : 1), (v) => String(v)),
  feedWidth: def<FeedWidthStep>("feedWidth", { kind: "kv", key: "toasty.feed.width" }, 2,
    (raw) => { const n = Number(raw); return n === 1 || n === 3 || n === 4 ? n : 2; }, (v) => String(v)),
  reelsLoop: def<boolean>("reelsLoop", reels("reels_loop"), true, bool(true)),
  reelsAutoAdvance: def<boolean>("reelsAutoAdvance", reels("reels_auto_advance"), true, bool(true)),
  skipForward: def<number>("skipForward", home("ui_skip_fwd"), APP_DEFAULTS.skipForwardSeconds, stepped(SKIP_FORWARD.min, SKIP_FORWARD.max, SKIP_FORWARD.step, APP_DEFAULTS.skipForwardSeconds)),
  skipBack: def<number>("skipBack", home("ui_skip_back"), APP_DEFAULTS.skipBackSeconds, stepped(SKIP_BACK.min, SKIP_BACK.max, SKIP_BACK.step, APP_DEFAULTS.skipBackSeconds)),
  preloadNext: def<0 | 1 | 2>("preloadNext", home("ui_preload_next"), APP_DEFAULTS.preloadNext, oneOf<0 | 1 | 2>([0, 1, 2], APP_DEFAULTS.preloadNext)),
  // Playback (watch page)
  watchAutoplay: def<boolean>("watchAutoplay", reels("watch_autoplay"), true, (raw) => raw !== false), // as autoplayPrefs.ts: only an explicit false is off
  watchTheater: def<boolean>("watchTheater", reels("watch_theater"), false, (raw) => raw === true),
  resume: def<ResumeChoice>("resume", home("ui_resume"), "continue", oneOf<ResumeChoice>(["continue", "restart"], "continue")),
  speed: def<number>("speed", home("ui_speed"), 1, oneOf<number>(SPEEDS, 1)),
  captions: def<boolean>("captions", home("ui_captions"), false, bool(false)),
  // Image viewer: what the wheel does (Shift + wheel does the other); read by viewer/wheelMode.ts through settings/consumers.ts
  wheelMode: def<WheelModeChoice>("wheelMode", home("ui_wheel_mode"), "page", oneOf<WheelModeChoice>(["page", "zoom"], "page")),
  // Search
  searchHistory: def<boolean>("searchHistory", home("ui_search_history"), true, bool(true)),
} as const;
export type PrefName = keyof typeof PREFS;

/** What the catalog needs of the platform's key-value store (Platform.kv has these two). */
export interface PrefsKv {
  getString(key: string): string | null;
  setString(key: string, value: string): unknown;
}
export interface SettingsPrefsDeps {
  readonly store: Pick<UserStore, "prefs" | "status" | "subscribe" | "edit" | "newEditId"> & Partial<Pick<UserStore, "dismissDropped">>;
  readonly kv: PrefsKv;
  readonly nowMs: () => number;
  /** Called when a value this page set was dropped by the store (a refusal that never succeeds): the value then reverts; the page may tell the user. */
  readonly onDropped?: () => void;
}
export interface SettingsPrefs {
  /** False while the user store has not read its documents yet: the values are then defaults, not the user's (a screen shows a loading state). */
  ready(): boolean;
  /** The value now: valid, or the default (also when the store cannot be read). Synchronous. */
  get<T>(d: PrefDef<T>): T;
  /** Applies at once (subscribers hear it synchronously) and saves (a prefs key as a per-key edit saved now; kv in this browser). */
  set<T>(d: PrefDef<T>, value: T): void;
  /** Called after any catalog value may have changed: a local set, the store's first read, another tab's change. Returns unsubscribe. */
  subscribe(listener: () => void): () => void;
}

export function createSettingsPrefs(deps: SettingsPrefsDeps): SettingsPrefs {
  // What this page set, by "<doc>.<key>": the store applies an edit to its own copy only once it has read its documents, so while it has not (the backend is
  // slow or down) a value set here would not show. The edit is queued by the store either way and saved later; this page shows the choice meanwhile. Once the
  // store is ready its own view (the stored copy with every queued edit applied) stands: any change to the document, from this tab or another, ends the
  // overlay. A value the store did not take (dropped after a refusal) reverts and `onDropped` is told.
  const mine = new Map<string, unknown>();
  const listeners = new Set<() => void>();
  const tell = (): void => { for (const l of [...listeners]) { try { l(); } catch { /* one listener's error must not stop the others */ } } };
  let off: (() => void) | null = null;
  const isReady = (): boolean => { try { return deps.store.status().phase !== "loading"; } catch { return false; } };
  // The overlay ends only once the store has READ its documents ("ready"). After a failed read ("read_failed": the backend is down) the store shows defaults
  // and keeps every edit queued, so ending the overlay then would turn a control back to the default while the look it already applied stayed (the Mode snap-back).
  const isRead = (): boolean => { try { return deps.store.status().phase === "ready"; } catch { return false; } };
  const settle = (): void => {
    // The store has read its documents: it shows every queued edit applied. A value that differs with nothing waiting was dropped.
    let dropped = false;
    let pending = 1;
    try { pending = deps.store.status().pending; } catch { /* unknown: not a drop */ }
    for (const [at, raw] of [...mine]) {
      const i = at.indexOf(".");
      try {
        const doc = deps.store.prefs(at.slice(0, i) as PrefsDocName) as unknown as Readonly<Record<string, unknown>>;
        if (pending === 0 && doc[at.slice(i + 1)] !== raw) dropped = true;
      } catch { /* unreadable */ }
      mine.delete(at);
    }
    if (dropped) { try { deps.onDropped?.(); } catch { /* a toast must not break the page */ } }
  };
  // The ids of the edits this page issued, by "<doc>.<key>" (the newest 50): the store lists the id of an edit it dropped in its status.
  const issued = new Map<string, string>();
  const droppedMine = (): boolean => {
    if (issued.size === 0) return false;
    let list: ReadonlyArray<string> = [];
    try { list = deps.store.status().dropped ?? []; } catch { /* unknown: not a drop */ }
    let any = false;
    for (const id of list) {
      const at = issued.get(id);
      if (at === undefined) continue;
      issued.delete(id);
      mine.delete(at); // the value reverts to the stored one
      try { deps.store.dismissDropped?.(id); } catch { /* the notice stays listed: harmless */ }
      any = true;
    }
    if (any) { try { deps.onDropped?.(); } catch { /* a toast must not break the page */ } }
    return any;
  };
  const hook = (): void => {
    if (off) return;
    try {
      off = deps.store.subscribe((ch: StoreChange) => {
        if (ch.kind === "prefs") {
          if (ch.fromOtherTab || isRead()) for (const k of [...mine.keys()]) if (k.startsWith(ch.doc + ".")) mine.delete(k);
        } else if (ch.kind === "status") {
          // A drop is told by the store's own list of dropped edit ids (StoreStatus.dropped), so it does not matter whether the store emitted the reverted
          // document before or after the status change, nor whether the overlay was already gone (a ready store ends it at the first change, the edit's own).
          if (!droppedMine() && mine.size > 0 && isRead()) settle();
        }
        if (ch.kind === "prefs" || ch.kind === "status") tell();
      });
    } catch { /* a store that cannot be subscribed to: only local sets are heard */ }
  };
  return {
    ready: isReady,
    get(d) {
      try {
        if (d.where.kind === "kv") return d.read(deps.kv.getString(d.where.key) ?? undefined);
        const at = d.where.doc + "." + d.where.key;
        if (mine.has(at)) return d.read(mine.get(at));
        const doc = deps.store.prefs(d.where.doc) as unknown as Readonly<Record<string, unknown>>;
        return d.read(doc[d.where.key]);
      } catch {
        return d.def;
      }
    },
    set(d, value) {
      const raw = d.write ? d.write(value) : value;
      if (d.where.kind === "kv") {
        try { deps.kv.setString(d.where.key, String(raw)); } catch { /* the choice then lasts until reload */ }
      } else {
        mine.set(d.where.doc + "." + d.where.key, raw);
        const e: PrefsEditEntry = { target: "prefs", doc: d.where.doc, id: deps.store.newEditId(), at: deps.nowMs(), set: { [d.where.key]: raw } };
        issued.set(e.id, d.where.doc + "." + d.where.key);
        if (issued.size > 50) issued.delete(issued.keys().next().value as string);
        try { deps.store.edit(e, { immediate: true }); } catch { /* the choice holds for this page */ }
      }
      tell();
    },
    subscribe(l) {
      listeners.add(l);
      hook();
      return () => { listeners.delete(l); };
    },
  };
}

/** The snapshot's view of the catalog (core/settings.ts ScreenSettings: previews, organized badge, page size, preload next, skip seconds). */
export function screenPrefsSource(p: SettingsPrefs): ScreenPrefsSource {
  return {
    read: () => ({
      homePreviews: p.get(PREFS.previews),
      showOrganizedBadge: p.get(PREFS.organizedBadge),
      pageSize: p.get(PREFS.pageSize),
      preloadNext: p.get(PREFS.preloadNext),
      skipForwardSeconds: p.get(PREFS.skipForward),
      skipBackSeconds: p.get(PREFS.skipBack),
    }),
    subscribe: (l) => p.subscribe(l),
  };
}
