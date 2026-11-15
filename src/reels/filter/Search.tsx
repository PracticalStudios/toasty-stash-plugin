/**
 * RL-12 Search.tsx: the search pill on top of the Reels Filter window (C-RF03) and its suggestion list (C-RF04).
 * App: lib/features/reels/ui/reels_filter_search.dart (ReelsFilterSearchPill :50, ReelsFilterSuggestions :143, submit
 * :310, rows :343-418); the matching rules come from lib/features/search/domain/search_rank.dart (searchNameRank,
 * searchRanked) and lib/features/search/ui/search_suggestions.dart:198 (searchSuggestionStillMatches), the numbers from
 * lib/features/search/state/search_state.dart:38-51 (250 ms wait, 4 names per kind, 12 in all).
 *
 * What it does (D253 Q1 A, Q6 A):
 *  - While the field has text the suggestions take the window's main list: "Title contains" first, then up to 4 names of
 *    each kind (performers, studios, tags, groups, in that order), 12 in all, each kind's names ranked by name (exact,
 *    then the name's start, then a later word's start; the server's order inside each band).
 *  - One small name read per kind 250 ms after the last key; every key drops the reads of older text (abort). Rows for
 *    older text stay while the new reads run, minus the rows that no longer match the new text.
 *  - Enter: the performer, studio, tag or group named exactly the text (any case) once its names are known, else
 *    "Title contains". A second Enter while the first waits does nothing.
 * The name read itself is not here: the window is given a bound read (`ReelsFindNames`, rule U2). Drawing: prototype
 * components/filter.css (ts-rf-search, ts-rf-suggest), copied to src/ui/reels/rl-12.css.
 */
import * as React from "react";
import type { Result } from "../../core/api";
import type { NamePage, NameRow } from "../../filters/api";
import type { ReelsMatch, ReelsPickKind, ReelsPicks } from "../types";
import { REELS_PICK_KINDS, reelsPicksHas, reelsPicksHasTitle, reelsPicksMatchOf, reelsPicksTitleMatch } from "../picks";
import { TextField } from "../../ui/TextField";
import { Pressable } from "../../ui/Pressable";
import { Icon } from "../../ui/Icon";
import { resolveText, text } from "../../ui/text";
import type { ReelsFindNames, Text } from "../../ui/props";

// ---------------------------------------------------------------------------------------------------------------------
// The app's numbers and matching rules
// ---------------------------------------------------------------------------------------------------------------------

/** search_state.dart:38 searchSuggestionDebounce. */
export const REELS_SUGGEST_WAIT_MS = 250;
/** search_state.dart:48 searchSuggestionSize: names read per kind. */
export const REELS_SUGGEST_PER_KIND = 4;
/** search_state.dart:51 searchSuggestionLimit: names kept across every kind. */
export const REELS_SUGGEST_LIMIT = 12;

/** search_rank.dart searchNameRank: 0 the same name, 1 the name starts with the text, 2 a later word of the name starts
 *  with it (words split on spaces, - _ . , & /), null otherwise. Case is ignored; both sides are trimmed. */
export function reelsNameRank(name: string, q: string): number | null {
  const n = name.trim().toLowerCase();
  const t = q.trim().toLowerCase();
  if (t === "" || n === "") return null;
  if (n === t) return 0;
  if (n.startsWith(t)) return 1;
  const words = n.split(/[\s\-_.,&/]+/);
  for (let i = 1; i < words.length; i++) if (words[i].startsWith(t)) return 2;
  return null;
}

/** search_rank.dart searchRanked: matching names first (exact, prefix, word prefix), the rest after them; the server's
 *  order is kept inside each band (stable). */
export function reelsRanked<T extends { readonly name: string }>(items: ReadonlyArray<T>, q: string): T[] {
  return items
    .map((it, i) => ({ it, i, r: reelsNameRank(it.name, q) ?? 3 }))
    .sort((a, b) => (a.r !== b.r ? a.r - b.r : a.i - b.i))
    .map((x) => x.it);
}

/** search_suggestions.dart:198 searchSuggestionStillMatches: every word of the text is in the name (any case), or the
 *  name ranks for the text. */
export function reelsSuggestionStillMatches(name: string, q: string): boolean {
  const t = name.toLowerCase();
  const words = q.toLowerCase().split(/\s+/).filter((w) => w !== "");
  return (words.length > 0 && words.every((w) => t.includes(w))) || reelsNameRank(name, q) !== null;
}

// ---------------------------------------------------------------------------------------------------------------------
// The suggestion reads
// ---------------------------------------------------------------------------------------------------------------------

/** The bound name read (rule U2). The app reads each kind sorted by scene count, most first (search_rank.dart
 *  searchSortFor: scenes_count DESC), `perPage` rows, with the text as Stash's own name search; the binder must send
 *  that order (FL-01's NameSource sorts by name: see the hand-back of RL-12). */
export type { ReelsFindNames } from "../../ui/props";

/** One suggested name with its kind. */
export interface ReelsSuggestionRow {
  readonly kind: ReelsPickKind;
  readonly row: NameRow;
}

export interface ReelsSuggestions {
  /** The rows to draw for `query` (older rows that still match while new reads run). */
  readonly rows: ReadonlyArray<ReelsSuggestionRow>;
  /** Enter: the name that is exactly the text (any case), once its names are known; null when none is. */
  readonly submit: (text: string) => Promise<ReelsSuggestionRow | null>;
}

/** The app's ReelsFilterSuggestionsState as a hook: reads for the field's text, older reads aborted on every key. */
export function useReelsSuggestions(query: string, findNames: ReelsFindNames | null,
  seed?: { readonly rows: ReadonlyArray<ReelsSuggestionRow>; readonly rowsFor: string }): ReelsSuggestions {
  const [held, setHeld] = React.useState<{ rows: ReadonlyArray<ReelsSuggestionRow>; rowsFor: string }>(
    () => (seed ? { rows: seed.rows, rowsFor: seed.rowsFor } : { rows: [], rowsFor: "" }));
  const heldRef = React.useRef(held);
  heldRef.current = held;
  const q = query.trim();
  const qRef = React.useRef(q);
  qRef.current = q;
  const findRef = React.useRef(findNames);
  findRef.current = findNames;
  const live = React.useRef({
    last: seed ? seed.rowsFor : "",
    timer: null as ReturnType<typeof setTimeout> | null,
    abort: null as AbortController | null,
    generation: 0,
    pending: null as Promise<void> | null,
    pendingFor: "",
    mounted: true,
  });

  const lookup = React.useCallback(async (text: string, gen: number): Promise<void> => {
    const find = findRef.current;
    if (find === null) return; // no session: only "Title contains"
    const L = live.current;
    const cancel = new AbortController();
    L.abort = cancel;
    const lists = await Promise.all(REELS_PICK_KINDS.map(async (kind): Promise<ReelsSuggestionRow[]> => {
      let r: Result<NamePage>;
      try {
        r = await find(kind, text, REELS_SUGGEST_PER_KIND, { signal: cancel.signal });
      } catch {
        return []; // a read that throws counts as no names (the app's valueOrNull)
      }
      if (!r.ok) return [];
      return reelsRanked(r.value.rows, text).map((row) => ({ kind, row }));
    }));
    if (!L.mounted || gen !== L.generation || cancel.signal.aborted) return;
    if (qRef.current !== text) return;
    const rows: ReelsSuggestionRow[] = [];
    for (const l of lists) rows.push(...l);
    const next = { rows: rows.slice(0, REELS_SUGGEST_LIMIT), rowsFor: text };
    heldRef.current = next; // Enter reads it before the next render
    setHeld(next);
  }, []);

  const start = React.useCallback((text: string, gen: number): Promise<void> => {
    const L = live.current;
    L.pendingFor = text;
    const p = lookup(text, gen);
    L.pending = p;
    return p;
  }, [lookup]);

  // a new text: drop the older reads, wait, read
  React.useEffect(() => {
    const L = live.current;
    if (q === L.last) return;
    L.last = q;
    if (L.timer !== null) { clearTimeout(L.timer); L.timer = null; }
    if (L.abort !== null) L.abort.abort();
    L.generation++;
    L.pending = null;
    if (q === "") { heldRef.current = { rows: [], rowsFor: "" }; setHeld(heldRef.current); return; }
    const gen = L.generation;
    L.timer = setTimeout(() => { L.timer = null; void start(q, gen); }, REELS_SUGGEST_WAIT_MS);
  }, [q, start]);

  React.useEffect(() => {
    const L = live.current;
    L.mounted = true;
    return () => {
      L.mounted = false;
      if (L.timer !== null) clearTimeout(L.timer);
      if (L.abort !== null) L.abort.abort();
    };
  }, []);

  const submit = React.useCallback(async (raw: string): Promise<ReelsSuggestionRow | null> => {
    const text = raw.trim();
    if (text === "") return null;
    const L = live.current;
    if (heldRef.current.rowsFor !== text) {
      if (L.timer !== null) { clearTimeout(L.timer); L.timer = null; }
      if (L.pendingFor !== text || L.pending === null) {
        if (L.abort !== null) L.abort.abort();
        L.generation++;
        L.last = text;
        await start(text, L.generation);
      } else {
        await L.pending;
      }
    }
    if (!L.mounted) return null;
    const h = heldRef.current.rowsFor === text ? heldRef.current.rows : [];
    const key = text.toLowerCase();
    for (const s of h) if (s.row.name.trim().toLowerCase() === key) return s;
    return null;
  }, [start]);

  // Rows for older text stay up while the new ones are read, minus any that no longer match (search review r1 #2).
  const rows = q === "" ? [] : held.rowsFor === q ? held.rows : held.rows.filter((s) => reelsSuggestionStillMatches(s.row.name, q));
  return { rows, submit };
}

// ---------------------------------------------------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------------------------------------------------

export interface ReelsSearchPillProps {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onSubmit: (value: string) => void;
  /** Escape in the field; absent: Escape goes on to the window (which closes at the top level). */
  readonly onEscape?: () => void;
  readonly onFocusChange?: (focused: boolean) => void;
  /** Gallery only: the prototype's hover and focus pictures. */
  readonly pin?: "hover" | "focus";
}

/** C-RF03: the filled pill with the search icon, the hint "Search" and the clear cross while it has text. */
export function ReelsSearchPill(props: ReelsSearchPillProps): React.ReactElement {
  const { value, onChange, onSubmit, onEscape, onFocusChange, pin } = props;
  return (
    <div
      className="ts-rf-search"
      data-component="C-RF03"
      onFocus={onFocusChange ? () => onFocusChange(true) : undefined}
      onBlur={onFocusChange ? (e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onFocusChange(false); } : undefined}
    >
      <TextField
        look="pill"
        icon="search"
        inputMode="search"
        clearable
        value={value}
        placeholder={text("reelsFilterSearchHint")}
        pin={pin}
        onChange={onChange}
        onSubmit={onSubmit}
        onEscape={onEscape}
      />
    </div>
  );
}

/** " · <condition>" after a kind's line while its condition is not "includes" (reels_filter_search.dart:339). */
function conditionSuffix(m: ReelsMatch): string {
  if (m === "includes") return "";
  return " · " + resolveText(m === "excludes" ? text("browseModExcludes") : text("browseModIncludesAll"));
}

const KIND_ONE: Readonly<Record<ReelsPickKind, Text>> = {
  performer: text("browseKindPerformer"),
  studio: text("browseKindStudio"),
  tag: text("browseKindTag"),
  group: text("browseKindGroup"),
};

/** search_suggestions.dart:53 searchKindLine: the kind, and " · N scenes" when the read had a count above 0. */
function kindLine(s: ReelsSuggestionRow): string {
  const kind = resolveText(KIND_ONE[s.kind]);
  const n = s.row.sceneCount;
  return n !== null && n > 0 ? kind + " · " + resolveText(text("browseScenesCount", { count: n })) : kind;
}

export interface ReelsSuggestionListProps {
  /** The field's text, trimmed by the list. */
  readonly query: string;
  readonly rows: ReadonlyArray<ReelsSuggestionRow>;
  readonly picks: ReelsPicks;
  /** "Title contains" tapped: the window adds the title or takes it off. */
  readonly onTitle: (title: string) => void;
  /** A name tapped: the window adds it or takes it off. */
  readonly onPick: (s: ReelsSuggestionRow) => void;
  /** Gallery only: forces the look of one row (index; -1 is the Title row). */
  readonly pin?: { readonly index: number; readonly state: "hover" | "focus" } | null;
}

function Mark(props: { readonly on: boolean }): React.ReactElement {
  return props.on
    ? <span className="ts-rf-suggest__tick" aria-hidden="true"><Icon name="check" /></span>
    : <span className="ts-rf-suggest__spacer" aria-hidden="true" />;
}

/** C-RF04: the rows that replace the main list while the field has text. */
export function ReelsSuggestionList(props: ReelsSuggestionListProps): React.ReactElement | null {
  const { rows, picks, onTitle, onPick, pin } = props;
  const q = props.query.trim();
  if (q === "") return null;
  const titleOn = reelsPicksHasTitle(picks, q);
  const titleLabel = resolveText(text("reelsFilterTitleContains", { text: q }));
  const titleLine = resolveText(text("browseCritTitle")) + conditionSuffix(reelsPicksTitleMatch(picks));
  const spoken = (label: string, on: boolean): string =>
    on ? resolveText(text("reelsFilterPickedA11y", { label })) : label;
  const pinOf = (i: number) => (pin && pin.index === i ? pin.state : undefined);
  return (
    <div className="ts-rf-suggest" data-component="C-RF04" role="listbox" aria-label={resolveText(text("reelsFilterSearchHint"))}>
      <Pressable className="ts-window-row" labelText={spoken(titleLabel + ", " + titleLine, titleOn)}
        attrs={{ role: "option", "aria-selected": titleOn ? "true" : "false" }} pin={pinOf(-1)} onPress={() => onTitle(q)}>
        <Mark on={titleOn} />
        <span className="ts-window-row__text">
          <span className="ts-window-row__label">{titleLabel}</span>
          <span className="ts-rf-suggest__kind">{titleLine}</span>
        </span>
      </Pressable>
      {rows.map((s, i) => {
        const on = reelsPicksHas(picks, s.kind, s.row.id);
        const line = kindLine(s) + conditionSuffix(reelsPicksMatchOf(picks, s.kind));
        return (
          <Pressable key={s.kind + ":" + s.row.id} className="ts-window-row" labelText={spoken(s.row.name + ", " + line, on)}
            attrs={{ role: "option", "aria-selected": on ? "true" : "false" }} pin={pinOf(i)} onPress={() => onPick(s)}>
            <Mark on={on} />
            <span className="ts-window-row__text">
              <span className="ts-window-row__label">{s.row.name}</span>
              <span className="ts-rf-suggest__kind">{line}</span>
            </span>
          </Pressable>
        );
      })}
    </div>
  );
}
