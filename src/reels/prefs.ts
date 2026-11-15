/**
 * RL-02 prefs.ts: the Reels preferences, their defaults, validation and stored form (app:
 * lib/features/reels/domain/reels_prefs.dart and reels_quick_filters.dart; interface: src/reels/types.ts "Preferences"
 * and RS7). The VALUES are stored through the store client (reels_prefs document); this file only reads and writes the
 * document's shape. Also the skip helpers (ReelsSkipAmounts). Pure. Values come from leaf files only (seam rule S18).
 */
import type { PrefsEditEntry, ReelsPrefsDoc } from "../core/api";
import type { SortSpec } from "../filters/api";
import { parseSortSpec } from "../filters/decode";
import type { ReelsPicks, ReelsPrefs, ReelsSkipAmounts } from "./types";
import { REELS_INITIAL_SORT } from "./constants";
import { REELS_LENGTH_PRESETS, REELS_RECENT_CHOICES, reelsPicksFromStored, reelsPicksToStored } from "./picks";

export const REELS_PREFS_DEFAULT_VOLUME = 1;
export const REELS_PREFS_MIN_VOLUME = 0.05;
/** ReelsPrefs.allScenesName. */
export const REELS_PREFS_ALL_SCENES_NAME = "All Scenes";

// ---------------------------------------------------------------------------------------------------------------------
// The D85.2 quick filters (gone since D253): read once to move the toggles that were on into picks.
// ---------------------------------------------------------------------------------------------------------------------

type QuickFilter = "portrait" | "short" | "unwatched" | "favorites" | "recent";
const QUICK_FILTERS: ReadonlyArray<QuickFilter> = ["portrait", "short", "unwatched", "favorites", "recent"];
const DEFAULT_SHORT_SECONDS = 60;
const DEFAULT_RECENT_DAYS = 30;
/** The old keys nothing reads any more; the next write removes them (reelsPrefsEdit writes null). */
const OLD_KEYS: ReadonlyArray<string> = [
  "reels_quick_filters", "reels_quick_hidden", "reels_quick_defaults", "reels_quick_short_seconds",
  "reels_quick_recent_days", "reels_pinned_filters",
];

/** reelsStoredQuickFilters: the stored list (even empty: the server's own choice), or, when the server never chose, its
 *  "On by default" toggles. Unknown names and values of the wrong type are ignored. */
function storedQuickFilters(active: unknown, defaults: unknown): Set<QuickFilter> {
  const set = (raw: unknown): Set<QuickFilter> => {
    const out = new Set<QuickFilter>();
    if (Array.isArray(raw)) {
      for (const v of raw) {
        if (v === null || v === undefined) continue;
        const f = QUICK_FILTERS.find((q) => q === String(v));
        if (f !== undefined) out.add(f);
      }
    }
    return out;
  };
  return Array.isArray(active) ? set(active) : set(defaults);
}

/** reelsMigrateQuickFilters: the toggles in `on` moved into their rows; a row the picks already set is kept. */
function migrateQuickFilters(picks: ReelsPicks, on: ReadonlySet<QuickFilter>, shortSeconds: unknown, recentDays: unknown):
  ReelsPicks {
  if (on.size === 0) return picks;
  const short = typeof shortSeconds === "number" && REELS_LENGTH_PRESETS.includes(shortSeconds)
    ? shortSeconds : DEFAULT_SHORT_SECONDS;
  const recent = typeof recentDays === "number" && REELS_RECENT_CHOICES.includes(recentDays)
    ? recentDays : DEFAULT_RECENT_DAYS;
  let out = picks;
  if (on.has("portrait") && out.orientation === null) out = { ...out, orientation: "PORTRAIT" };
  if (on.has("short") && (out.length === null || (out.length.under == null && out.length.min == null
    && out.length.max == null))) out = { ...out, length: { under: short } };
  if (on.has("recent") && out.recentDays === null) out = { ...out, recentDays: recent };
  if (on.has("unwatched")) out = { ...out, unwatched: true };
  if (on.has("favorites")) out = { ...out, favorites: true };
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// ReelsPrefs
// ---------------------------------------------------------------------------------------------------------------------

/** ReelsPrefs.read on the stored document: defaults for missing keys or values of the wrong type.
 *  - No `reels_sort`: Random ascending (the start default). A key present: an unknown or missing direction is ascending
 *    ("asc" / "desc", the document's form; "ASC" / "DESC" as the app wrote them are read too); `random_<n>` keeps its seed.
 *  - loop and auto-advance default true, fill screen false, muted false; a non-boolean reads as the default.
 *  - volume: a finite number clamped to 0.05..1, else 1. */
export function readReelsPrefs(doc: ReelsPrefsDoc): ReelsPrefs {
  const d = doc as unknown as Readonly<Record<string, unknown>>;
  const sortKey = d.reels_sort;
  const dirRaw = d.reels_sort_dir;
  const dirWire = dirRaw === "asc" || dirRaw === "ASC" ? "ASC" : dirRaw === "desc" || dirRaw === "DESC" ? "DESC" : null;
  const sort: SortSpec = typeof sortKey === "string" ? parseSortSpec(sortKey, dirWire) : REELS_INITIAL_SORT;
  const quickOn = storedQuickFilters(d.reels_quick_filters, d.reels_quick_defaults);
  const picks = migrateQuickFilters(reelsPicksFromStored(d.reels_picks), quickOn, d.reels_quick_short_seconds,
    d.reels_quick_recent_days);
  const volume = d.reels_volume;
  return {
    sort,
    loop: typeof d.reels_loop === "boolean" ? d.reels_loop : true,
    autoAdvance: typeof d.reels_auto_advance === "boolean" ? d.reels_auto_advance : true,
    fillScreen: d.reels_fill_screen === true,
    filterName: typeof d.reels_filter_name === "string" ? d.reels_filter_name : null,
    filterId: typeof d.reels_filter_id === "string" ? d.reels_filter_id : null,
    filterCriteriaJson: typeof d.reels_filter_criteria === "string" ? d.reels_filter_criteria : null,
    picks,
    migratedQuickFilters: quickOn.size > 0 || OLD_KEYS.some((k) => d[k] !== undefined && d[k] !== null),
    volume: typeof volume === "number" && Number.isFinite(volume)
      ? Math.min(1, Math.max(REELS_PREFS_MIN_VOLUME, volume)) : REELS_PREFS_DEFAULT_VOLUME,
    muted: d.reels_muted === true,
  };
}

/** ReelsPrefs.isLegacyNameOnly: a real filter name but no criteria (pre-D17). */
export function reelsPrefsIsLegacyNameOnly(p: ReelsPrefs): boolean {
  return p.filterCriteriaJson === null && p.filterName !== null && p.filterName !== REELS_PREFS_ALL_SCENES_NAME;
}

/** RS7: ReelsPrefs.toStored as one per-key edit of reels_prefs. The sort is stored as its option key (`random`, never
 *  `random_<seed>`) with its direction in the document's form ("asc" / "desc"); a null value removes the key; the old
 *  quick filter and pin keys are written as null. */
export function reelsPrefsEdit(p: ReelsPrefs, id: string, at: number):
  PrefsEditEntry & { readonly doc: "reels_prefs" } {
  return {
    target: "prefs",
    doc: "reels_prefs",
    id,
    at,
    set: {
      reels_sort: p.sort.key,
      reels_sort_dir: p.sort.direction,
      reels_loop: p.loop,
      reels_auto_advance: p.autoAdvance,
      reels_fill_screen: p.fillScreen,
      reels_filter_name: p.filterName,
      reels_filter_id: p.filterId,
      reels_filter_criteria: p.filterCriteriaJson,
      reels_quick_filters: null,
      reels_quick_hidden: null,
      reels_quick_defaults: null,
      reels_quick_short_seconds: null,
      reels_quick_recent_days: null,
      reels_picks: reelsPicksToStored(p.picks),
      reels_pinned_filters: null,
      reels_volume: p.volume,
      reels_muted: p.muted,
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Skip amounts (ReelsSkipAmounts)
// ---------------------------------------------------------------------------------------------------------------------

/** min(position + forward, max(duration, 0)). */
export function reelsSkipForwardFrom(s: ReelsSkipAmounts, positionMs: number, durationMs: number): number {
  const cap = durationMs < 0 ? 0 : durationMs;
  const p = positionMs + s.forwardMs;
  return p > cap ? cap : p;
}

/** max(position - back, 0). */
export function reelsSkipBackFrom(s: ReelsSkipAmounts, positionMs: number): number {
  const p = positionMs - s.backMs;
  return p < 0 ? 0 : p;
}
