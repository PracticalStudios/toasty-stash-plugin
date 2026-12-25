/**
 * ST-03 (rule B-SETTING): where the values the three screens read come from. The plugin's settings screen (owner 2026-11-19,
 * src/settings/) edits six of them through src/settings/prefs.ts and passes them in as a ScreenPrefsSource; this module draws nothing,
 * stores nothing and shows no notice.
 *
 * Source of truth: ref/DATA-CONTRACT.md table "Where each setting comes from" and PLAN.md B14. Three kinds of value:
 *  1. Stash's own settings: read through `StashData.playPolicy()` (trackActivity, missing = on; minimumPlayPercent,
 *     missing or null = 0). A failed read is logged through the optional log.
 *  2. Constants with the Android app's default (APP_DEFAULTS in ./api, plus the few below that APP_DEFAULTS lacks).
 *  3. Switches inside the screens (what the Feed shows, loop, auto-advance, fill the screen): the user store, owned by
 *     the screens' pieces and ST-01. NOT here.
 * Preview videos are always muted (the app's rule D68): there is no sound setting; Stash's "sound on preview" is never read.
 * The app's image cache and video start cache sizes are not built (they mean nothing in a browser).
 *
 * Rule: a failure never turns play reporting on. Stash's two values are read with `StashData.playPolicy()` (it returns a
 * Result, so a failed read is told from a real one; "missing means on" applies only to a successful answer that lacks
 * the field). Until a read has succeeded, `stashSettingsKnown` and `playActivityOn` are false; a failed refresh keeps the
 * last good values and notifies nobody; a failed read is retried by the next load() or refresh() (nothing polls).
 *
 * Refresh: the values are a frozen snapshot, stable for the page session. They change when the first `load()`
 * succeeds (Stash's two values become known) and when a caller runs `refresh()`; every subscriber is then told, and
 * only if a value really changed. Nothing polls and nothing refreshes
 * on its own. `load()` reads Stash once per page load and shares that read between callers.
 */
import { APP_DEFAULTS, STASH_SETTING_DEFAULTS } from "./constants";
import { errorFacts } from "./errors";
import type { RequestOptions, StashData, StashSettings } from "./api";

/** Where a failed read is logged (the platform logger has this shape). */
export interface SettingsLog { warn(message: string, detail?: unknown): void }

/** The Feed's ranked page size, K = 40. App: lib/features/feed/state/feed_pipeline.dart lines 6-7 and 140-146 (row FS-003). */
export const FEED_PAGE_SIZE = 40;
/** Reels' first page and page size, 20. App: lib/features/reels/domain/reels_state.dart line 371 (row RD-001). */
export const REELS_PAGE_SIZE = 20;
/** Gallery images per page in the Feed: 9, the app's value from 600 px wide (the plugin's windows are wider than that).
 *  App: lib/features/feed/domain/feed_album_layout.dart lines 113-116 (feedGridSizeTablet 9, feedGridSizePhone 6). */
export const GALLERY_IMAGES_PER_PAGE = 9;
/** Resume point cleared at this percent. No Stash setting is read (DATA-CONTRACT table, last row). */
export const RESUME_CLEAR_PERCENT = 98;

/**
 * Every value the screens read, in one object. Sources, by field:
 *  trackActivity, minimumPlayPercent   Stash (configuration.ui)
 *  playActivityOn                      derived: savePlayHistory AND trackActivity (the first two conditions of the play
 *                                      gate, DATA-CONTRACT play reporting 6; the third, "not a marker queue", is the caller's)
 *  everything else                     constants with the app's default; app files in the comments of ./api APP_DEFAULTS
 *                                      (lib/features/settings/catalog/settings_catalog_app.dart: skipForwardSeconds lines
 *                                      88-98, skipBackSeconds 99-109, savePlayHistory 156-161, preloadNext 205-212,
 *                                      homePreviews 232-239, showOrganizedBadge 47-52, pageSize 284-291)
 */
export interface ScreenSettings {
  readonly trackActivity: boolean;
  readonly minimumPlayPercent: number;
  /** True once a read of Stash's settings has succeeded in this page load. False: plays are not reported (playActivityOn false). */
  readonly stashSettingsKnown: boolean;
  readonly savePlayHistory: boolean;
  readonly playActivityOn: boolean;
  readonly homePreviews: boolean;
  readonly showOrganizedBadge: boolean;
  /** Lists the plugin builds other than the Feed and Reels (24). A Home row made from a saved filter uses that filter's own per_page. */
  readonly pageSize: number;
  readonly feedPageSize: number;
  readonly reelsPageSize: number;
  readonly galleryImagesPerPage: number;
  /** 0 off, 1 Normal, 2 More. */
  readonly preloadNext: 0 | 1 | 2;
  readonly skipForwardSeconds: number;
  readonly skipBackSeconds: number;
  readonly resumeClearPercent: number;
}

/** The values the settings screen can change (settings/prefs.ts; owner 2026-11-19): read from the user store at the moment of the call. */
export type ScreenPrefValues = Pick<ScreenSettings, "homePreviews" | "showOrganizedBadge" | "pageSize" | "preloadNext" | "skipForwardSeconds" | "skipBackSeconds">;
/** Where those values come from (settings/prefs.ts screenPrefsSource); absent = the app's constants. */
export interface ScreenPrefsSource {
  read(): ScreenPrefValues;
  /** Told after any of them may have changed. Returns the unsubscribe function. */
  subscribe(listener: () => void): () => void;
}

/** The constants only (no Stash read): what get() returns before the first load and what a failed read leaves. `prefs` are the settings
 *  screen's values; without them the app's defaults. */
export function defaultScreenSettings(stash: StashSettings = STASH_SETTING_DEFAULTS, known = false, prefs?: ScreenPrefValues): ScreenSettings {
  return Object.freeze({
    // a failure never turns play reporting on: until a read has succeeded, trackActivity is false as well (review B5)
    trackActivity: known ? stash.trackActivity : false,
    minimumPlayPercent: stash.minimumPlayPercent,
    stashSettingsKnown: known,
    savePlayHistory: APP_DEFAULTS.savePlayHistory,
    playActivityOn: known && APP_DEFAULTS.savePlayHistory && stash.trackActivity,
    homePreviews: prefs ? prefs.homePreviews : APP_DEFAULTS.homePreviews,
    showOrganizedBadge: prefs ? prefs.showOrganizedBadge : APP_DEFAULTS.showOrganizedBadge,
    pageSize: prefs ? prefs.pageSize : APP_DEFAULTS.pageSize,
    feedPageSize: FEED_PAGE_SIZE,
    reelsPageSize: REELS_PAGE_SIZE,
    galleryImagesPerPage: GALLERY_IMAGES_PER_PAGE,
    preloadNext: prefs ? prefs.preloadNext : APP_DEFAULTS.preloadNext,
    skipForwardSeconds: prefs ? prefs.skipForwardSeconds : APP_DEFAULTS.skipForwardSeconds,
    skipBackSeconds: prefs ? prefs.skipBackSeconds : APP_DEFAULTS.skipBackSeconds,
    resumeClearPercent: RESUME_CLEAR_PERCENT,
  });
}

export interface SettingsSource {
  /** The current snapshot; synchronous; always complete (defaults until the first load finishes). Same object until a refresh changes a value. */
  get(): ScreenSettings;
  /** Reads Stash's settings once per page load (later calls return the same promise's result). Never rejects. */
  load(opts?: RequestOptions): Promise<ScreenSettings>;
  /** Reads Stash's settings again; replaces the snapshot and tells subscribers only if a value changed. Never rejects. */
  refresh(opts?: RequestOptions): Promise<ScreenSettings>;
  /** Called after a refresh that changed a value, with the new snapshot. Returns the unsubscribe function. */
  subscribe(listener: (settings: ScreenSettings) => void): () => void;
}

export function createSettingsSource(data: Pick<StashData, "playPolicy">, log?: SettingsLog, prefs?: ScreenPrefsSource): SettingsSource {
  let facts: { stash: StashSettings; known: boolean } = { stash: STASH_SETTING_DEFAULTS, known: false }; // what Stash's last good read said
  const compose = (): ScreenSettings => defaultScreenSettings(facts.stash, facts.known, prefs?.read());
  let current = compose();
  let loading: Promise<ScreenSettings> | null = null;
  let issued = 0;    // numbers each read
  let applied = 0;   // the number of the read whose answer `current` holds: an older answer never replaces a newer one
  const listeners = new Set<(s: ScreenSettings) => void>();

  const same = (a: ScreenSettings, b: ScreenSettings): boolean =>
    (Object.keys(a) as Array<keyof ScreenSettings>).every((k) => a[k] === b[k]);

  /** Returns the snapshot and whether the read succeeded. A failure changes nothing and notifies nobody. */
  async function read(my: number, opts?: RequestOptions): Promise<{ value: ScreenSettings; ok: boolean }> {
    try {
      const r = await data.playPolicy(opts);
      if (!r.ok) {
        log?.warn("stash settings not read, last known values kept", errorFacts(r.error));
        return { value: current, ok: false };
      }
      // A newer read has already ANSWERED: this older answer is not applied.
      if (my < applied) return { value: current, ok: true };
      // A newer read was issued but has not answered (or failed): this older answer may only CLOSE the gate, never open it.
      // An older "on" is stale and is dropped; an older "off" is the last value read successfully (DATA-CONTRACT, play
      // reporting 6) and is applied, so a failed newer read cannot leave reporting on after Stash said off.
      if (my < issued && r.value.trackActivity === true) return { value: current, ok: true };
      applied = my;
      facts = { stash: { trackActivity: r.value.trackActivity, minimumPlayPercent: r.value.minimumPlayPercent }, known: true };
      const next = compose();
      if (same(current, next)) return { value: current, ok: true };
      current = next;
      for (const l of [...listeners]) {
        // One subscriber's error must not stop the others; it is logged, never swallowed silently.
        try { l(next); } catch (e) { log?.warn("a settings subscriber threw", e instanceof Error ? e.message : String(e)); }
      }
      return { value: current, ok: true };
    } catch (e) {
      log?.warn("stash settings not read, last known values kept", e instanceof Error ? e.message : String(e));
      return { value: current, ok: false };
    }
  }

  function start(opts?: RequestOptions): Promise<ScreenSettings> {
    const my = ++issued;
    const p: Promise<ScreenSettings> = read(my, opts).then(({ value, ok }) => {
      if (!ok && loading === p) loading = null; // a failed read is not kept: the next call retries
      return value;
    });
    loading = p;
    return p;
  }

  // A value of the settings screen changed (or the store's first read landed): the snapshot follows, and subscribers hear it only if a value really changed.
  prefs?.subscribe(() => {
    const next = compose();
    if (same(current, next)) return;
    current = next;
    for (const l of [...listeners]) {
      try { l(next); } catch (e) { log?.warn("a settings subscriber threw", e instanceof Error ? e.message : String(e)); }
    }
  });

  return {
    get: () => current,
    load: (opts) => loading ?? start(opts),
    refresh: (opts) => start(opts),
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
