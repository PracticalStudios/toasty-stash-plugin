/**
 * SG-01 rules.ts: the pure rules of the search suggestions (no React, no PluginApi, no I/O, no timers).
 * App: lib/features/search/ui/search_suggestions.dart (rows, order, bold match, "opened ..." wording), state/search_state.dart:38-54
 * (250 ms, 4 names per kind, 12 in all, 3 earlier searches), state/search_controller.dart:114-129 (typing runs only the name
 * lookup), data/search_history.dart (20 earlier searches, equal text ignoring case replaced, newest first), data/recent_scenes.dart
 * (20 scenes, 2 shown, newest first), domain/search_rank.dart (name rank, stable ranking, bold span).
 *
 * Stored values live in the plugin's own store: the `home_prefs` document's keys `search_history` and `search_recent` (the way
 * `watch_theater` lives in `reels_prefs`; per-key edits; the document is deleted with all plugin data). A damaged value reads as empty.
 */
import { SEARCH_MIN_CHARS, searchNameRank } from "../state";

export const SUGGEST_MIN_CHARS = SEARCH_MIN_CHARS;
/** search_state.dart:38 searchSuggestionDebounce. */
export const SUGGEST_WAIT_MS = 250;
/** search_state.dart:48 searchSuggestionSize: names read per kind. */
export const SUGGEST_PER_KIND = 4;
/** search_state.dart:51 searchSuggestionLimit: names kept across every kind. */
export const SUGGEST_LIMIT = 12;
/** search_state.dart:54 searchHistorySuggestions. */
export const SUGGEST_HISTORY_SHOWN = 3;
/** recent_scenes.dart:37 recentSceneSuggestions. */
export const SUGGEST_RECENT_SHOWN = 2;
/** search_history.dart:19 searchHistoryMax. */
export const HISTORY_MAX = 20;
/** recent_scenes.dart:34 recentScenesMax. */
export const RECENT_MAX = 20;
/** A stored text longer than this is treated as damaged (the field holds far less in practice). */
export const STORED_TEXT_MAX = 200;
/** A stored scene title longer than this is cut when stored and dropped when read. */
export const STORED_TITLE_MAX = 400;
/** search_state.dart:92 searchSuggestionKinds: performers, tags, studios, in this order. */
export const SUGGEST_KINDS = ["performer", "tag", "studio"] as const;
export type SuggestKind = (typeof SUGGEST_KINDS)[number];

/** The keys of the `home_prefs` document. */
export const SEARCH_HISTORY_KEY = "search_history";
export const SEARCH_RECENT_KEY = "search_recent";

export interface NameRow {
  readonly kind: SuggestKind;
  readonly id: string;
  readonly name: string;
  readonly image: string | null;
  readonly sceneCount: number;
}
export interface RecentScene {
  readonly id: string;
  readonly title: string;
  /** Opened at, UTC ms. */
  readonly at: number;
  readonly img: string | null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Matching (search_rank.dart, search_suggestions.dart:198, recent_scenes.dart:115)
// ---------------------------------------------------------------------------------------------------------------------

function wordsOf(q: string): string[] {
  return q.toLowerCase().split(/\s+/).filter((w) => w !== "");
}

/** search_suggestions.dart:198 searchSuggestionStillMatches: every word of the text is in the title (any case), or the title ranks. */
export function stillMatches(title: string, q: string): boolean {
  const t = title.toLowerCase();
  const words = wordsOf(q);
  return (words.length > 0 && words.every((w) => t.includes(w))) || searchNameRank(title, q) !== null;
}

/** search_rank.dart searchRanked: names matching the text first (exact, prefix, later word's prefix), the rest after them; the order
 *  the server gave (most scenes first) is kept inside each band. */
export function rankNames(rows: ReadonlyArray<NameRow>, q: string): NameRow[] {
  return rows
    .map((r, i) => ({ r, i, k: searchNameRank(r.name, q) ?? 3 }))
    .sort((a, b) => (a.k !== b.k ? a.k - b.k : a.i - b.i))
    .map((x) => x.r);
}

/** The names to show for `q` from the last answer: rows that no longer match drop out at once (review r1 #2), cut to the limit. */
export function namesToShow(rows: ReadonlyArray<NameRow>, q: string): NameRow[] {
  return rows.filter((r) => stillMatches(r.name, q)).slice(0, SUGGEST_LIMIT);
}

/** search_suggestions.dart:233-236: earlier searches that START with the text (any case) and are not the text itself; 3 at most. */
export function matchingHistory(history: ReadonlyArray<string>, q: string): string[] {
  const lower = q.trim().toLowerCase();
  return history.filter((h) => h.toLowerCase().startsWith(lower) && h.toLowerCase() !== lower).slice(0, SUGGEST_HISTORY_SHOWN);
}

/** recent_scenes.dart:115 matchingRecentScenes: every word in the title, or the title ranks; newest first, 2 at most. */
export function matchingRecent(list: ReadonlyArray<RecentScene>, q: string): RecentScene[] {
  if (wordsOf(q).length === 0) return [];
  return list.filter((r) => stillMatches(r.title, q)).slice(0, SUGGEST_RECENT_SHOWN);
}

/** search_rank.dart searchMatchSpan: (before, match, after) around the first place the text is in the name; null when it is not.
 *  Null too when lower-casing changes the length of the name (the positions would not line up). */
export function matchSpan(name: string, q: string): readonly [string, string, string] | null {
  const t = q.trim().toLowerCase();
  if (t === "") return null;
  const lower = name.toLowerCase();
  if (lower.length !== name.length) return null;
  const at = lower.indexOf(t);
  if (at < 0) return null;
  return [name.slice(0, at), name.slice(at, at + t.length), name.slice(at + t.length)];
}

// ---------------------------------------------------------------------------------------------------------------------
// The kind line (search_suggestions.dart:53, 36)
// ---------------------------------------------------------------------------------------------------------------------

export type OpenedWhen =
  | { readonly key: "searchOpenedToday" | "searchOpenedYesterday" | "searchOpenedLastWeek" | "searchOpenedEarlier" }
  | { readonly key: "searchOpenedDaysAgo"; readonly days: number }
  | { readonly key: "searchOpenedWeeksAgo"; readonly weeks: number };

/** search_suggestions.dart:39 searchOpenedWhen: from the whole days since the scene was opened. */
export function openedWhen(openedAtMs: number, nowMs: number): OpenedWhen {
  const days = Math.floor((nowMs - openedAtMs) / 86_400_000);
  if (!(days > 0)) return { key: "searchOpenedToday" }; // today, and a clock that ran backwards
  if (days === 1) return { key: "searchOpenedYesterday" };
  if (days < 7) return { key: "searchOpenedDaysAgo", days };
  if (days < 14) return { key: "searchOpenedLastWeek" };
  if (days <= 60) return { key: "searchOpenedWeeksAgo", weeks: Math.floor(days / 7) };
  return { key: "searchOpenedEarlier" };
}

// ---------------------------------------------------------------------------------------------------------------------
// The stored lists (search_history.dart, recent_scenes.dart): reading, adding
// ---------------------------------------------------------------------------------------------------------------------

/** The earlier searches in a stored value; anything damaged (not a list, a huge or blank entry) is left out; 20 at most. */
export function readHistory(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const e of raw) {
    if (typeof e !== "string" || e.trim() === "" || e.length > STORED_TEXT_MAX) continue;
    out.push(e);
    if (out.length >= HISTORY_MAX) break;
  }
  return out;
}

/** search_history.dart:24 withSearch: the text (trimmed) at the front, an earlier equal one (any case) removed, cut to 20. A blank text
 *  or one longer than the stored limit changes nothing. */
export function withSearch(history: ReadonlyArray<string>, query: string): string[] {
  const q = query.trim();
  if (q === "" || q.length > STORED_TEXT_MAX) return history.slice();
  const lower = q.toLowerCase();
  return [q, ...history.filter((h) => h.toLowerCase() !== lower)].slice(0, HISTORY_MAX);
}

/** The recent scenes in a stored value (recent_scenes.dart fromJson: id and title are text and not empty); damaged entries are left out. */
export function readRecent(raw: unknown): RecentScene[] {
  if (!Array.isArray(raw)) return [];
  const out: RecentScene[] = [];
  for (const e of raw) {
    if (typeof e !== "object" || e === null || Array.isArray(e)) continue;
    const o = e as Record<string, unknown>;
    const id = o.id;
    const title = o.title;
    if (typeof id !== "string" || id === "" || id.length > 64 || typeof title !== "string" || title.trim() === "" || title.length > STORED_TITLE_MAX) continue;
    const at = typeof o.at === "number" && Number.isFinite(o.at) ? o.at : 0;
    const img = typeof o.img === "string" && o.img !== "" && o.img.length <= 2000 ? o.img : null;
    out.push({ id, title, at, img });
    if (out.length >= RECENT_MAX) break;
  }
  return out;
}

/** recent_scenes.dart:106 withRecentScene: the scene at the front (an earlier entry of the same id removed), cut to 20. A scene without a
 *  title is ignored (the app ignores it too). */
export function withRecentScene(list: ReadonlyArray<RecentScene>, scene: RecentScene): RecentScene[] {
  if (scene.id === "" || scene.title.trim() === "") return list.slice();
  const title = scene.title.length > STORED_TITLE_MAX ? scene.title.slice(0, STORED_TITLE_MAX) : scene.title;
  return [{ ...scene, title }, ...list.filter((r) => r.id !== scene.id)].slice(0, RECENT_MAX);
}

/** What goes into the document for the list (only the stored keys, so nothing else leaks into the store). */
export function recentForStore(list: ReadonlyArray<RecentScene>): Array<Record<string, unknown>> {
  return list.map((r) => (r.img === null ? { id: r.id, title: r.title, at: r.at } : { id: r.id, title: r.title, at: r.at, img: r.img }));
}

// ---------------------------------------------------------------------------------------------------------------------
// The rows of the panel, in the app's order (search_suggestions.dart:256-333)
// ---------------------------------------------------------------------------------------------------------------------

export type SuggestRow =
  | { readonly type: "search"; readonly text: string }
  | { readonly type: "history"; readonly text: string }
  | { readonly type: "recent"; readonly scene: RecentScene }
  | { readonly type: "name"; readonly name: NameRow };

/** search_discover_view.dart searchRecentShown: the earlier searches shown on an empty field. */
export const SUGGEST_EMPTY_SHOWN = 5;

/** An empty field: the newest earlier searches alone (no "Search" row, no names). */
export function buildEmptyRows(history: ReadonlyArray<string>): SuggestRow[] {
  return history.slice(0, SUGGEST_EMPTY_SHOWN).map((text): SuggestRow => ({ type: "history", text }));
}

/** "Search q", then up to 3 earlier searches, up to 2 recent scenes, then the names (up to 12). `q` is the trimmed text. */
export function buildRows(q: string, history: ReadonlyArray<string>, recent: ReadonlyArray<RecentScene>, names: ReadonlyArray<NameRow>): SuggestRow[] {
  return [
    { type: "search", text: q },
    ...matchingHistory(history, q).map((text): SuggestRow => ({ type: "history", text })),
    ...matchingRecent(recent, q).map((scene): SuggestRow => ({ type: "recent", scene })),
    ...namesToShow(names, q).map((name): SuggestRow => ({ type: "name", name })),
  ];
}

const graphemes: { segment(s: string): Iterable<{ segment: string }> } | null = (() => {
  try {
    const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment(s: string): Iterable<{ segment: string }> } }).Segmenter;
    return Seg ? new Seg(undefined, { granularity: "grapheme" }) : null;
  } catch { return null; }
})();
/** The first `n` user-visible characters of `s` (Dart `characters.take(n)`: an accent or an emoji stays whole). */
function takeChars(s: string, n: number): string[] {
  const out: string[] = [];
  if (graphemes !== null) {
    for (const p of graphemes.segment(s)) { out.push(p.segment); if (out.length >= n) break; }
    return out;
  }
  return Array.from(s).slice(0, n);
}

/** The app's avatar initials (ui/media/card_avatar.dart:40-52 CardAvatar.initialsOf), at most two characters, upper case:
 *  the name is trimmed and split at white space, empty pieces dropped. No word: "". ONE word: its first TWO characters ("Madonna" -> "MA",
 *  "X" -> "X"). Two or more words: the first character of each of the first two words ("Bea Cortland" -> "BC", "Ann performer 0" -> "AP",
 *  "a b c" -> "AB"). Characters are not checked for being letters ("#tag" -> "#T", "5 6" -> "56"). Different from the For you "never
 *  show" page's initialsOf (src/foryou/NeverShow.tsx: a single word gives one letter there). */
export function avatarInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter((w) => w !== "");
  if (words.length === 0) return "";
  if (words.length === 1) return takeChars(words[0] as string, 2).join("").toUpperCase();
  return words.slice(0, 2).map((w) => takeChars(w, 1).join("").toUpperCase()).join("");
}

/** A Stash picture address the panel may draw: web addresses and path-absolute ones; never Stash's generated default
 *  (`default=true`, session_images.dart isDefaultImageUrl). */
export function pictureOf(url: string | null | undefined): string | null {
  if (typeof url !== "string" || url === "" || url.length > 2000) return null;
  let u: URL;
  try { u = new URL(url, "http://localhost/"); } catch { return null; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  if (u.searchParams.get("default") === "true") return null;
  return url;
}
