/**
 * RL-12 Window.tsx: the Reels Filter window (C-RF01): the anchored window under the Filter pill holding a stack of views
 * (the main view and the sub-views it opens), the sub-view header with the back arrow and the view's Clear (C-RF02),
 * and the main view: the search pill (C-RF03) and its suggestions (C-RF04), the "Filter by" block (C-RF05..C-RF11,
 * Chips.tsx) and the list of filter rows. App: lib/features/reels/ui/reels_filter_window.dart (ReelsFilterWindowState
 * :84, back :145, _open :171, _home :180, _picks :213, _suggested :225, _title :235, _submitted :248, _clearOf :357,
 * _mainBody :481, _ViewHeader :625). Owner rule (2026-10-21): everything happens inside this one window; no page,
 * panel or bar of its own.
 *
 * The window shows the Reels state machine's state (picks, saved filter, loop) and sends intents
 * (ReelsPicksChanged, ReelsClearFilterBy, ReelsOpenSavedList). It keeps only what is its own while it is open: the
 * stack of views, the search text, each view's scroll place, the chips' "+N more" fold and the chip added last.
 *
 * The editors are other pieces' (RL-13 the name picker, RL-14 the other editors and More filters, RL-15 the saved
 * filters and the Playback rows): they plug in through `ReelsFilterSlots`, each given a `ReelsFilterSlotContext`.
 *
 * View stack (D253, D47): opening a row or a chip goes one view in; the back arrow, Escape and the browser's Back go
 * one view out (first asking the open view's back handler: an open menu or question closes first, then the view
 * steps back); Escape and Back at the main view close the window. History (rule B-BACK): the window holds one entry
 * on the shared OverlayHistory (AnchoredWindow) and each open sub-view one more, pushed when the view opens and
 * consumed when it closes by any means (arrow, Escape, Back, home(), the window closing), so the entries always equal
 * what is on screen and the browser's Forward never reopens a closed view. Going in, focus lands on the
 * sub-view's first control (its back arrow); going out it returns to the row or chip that opened the view. Each view
 * keeps its scroll place while the window is open.
 */
import * as React from "react";
import type { OverlayHandle, OverlayHistory } from "../../shell/api";
import { shellOverlayHistory } from "../../shell/Drawer";
import type { ReelsFlag, ReelsIntent, ReelsPickKind, ReelsPicks, ReelsState } from "../types";
import {
  REELS_FLAGS, REELS_PICK_KINDS, reelsPicksAdding, reelsPicksAddingTitle, reelsPicksHas, reelsPicksHasMore,
  reelsPicksHasTitle, reelsPicksIsEmpty, reelsPicksOf, reelsPicksWithFlag, reelsPicksWithKind, reelsPicksWithout,
  reelsPicksWithoutTitle,
} from "../picks";
import { reelsFilterIsSaved } from "../state";
import { AnchoredWindow } from "../../ui/AnchoredWindow";
import { IconButton } from "../../ui/IconButton";
import { Button } from "../../ui/Button";
import { WindowRow } from "../../ui/WindowRow";
import { SwitchRow } from "../../ui/SwitchRow";
import { resolveText, text, webText } from "../../ui/text";
import type { Text, ReelsEditorViewId, ReelsFilterSlotContext, ReelsFilterSlots, ReelsFilterWindowProps } from "../../ui/props";
import {
  REELS_FILTER_ICONS, ReelsFilterBySection, reelsActiveChips, reelsFlagLabel, reelsPickChipKey, reelsPickKindLabel,
  reelsTitleChipKey,
} from "./Chips";
import type { ReelsActiveChip, ReelsFilterViewId } from "./Chips";
import { ReelsSearchPill, ReelsSuggestionList, useReelsSuggestions } from "./Search";
import type { ReelsFindNames, ReelsSuggestionRow } from "./Search";

export type { ReelsFilterViewId } from "./Chips";

// ---------------------------------------------------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------------------------------------------------

/** The editor views of RL-14: declared in src/ui/props.ts (interface batch 6 item 25). */
export type { ReelsEditorViewId } from "../../ui/props";

/** reels_filter_labels.dart ReelsFilterView.moreRows: the rows under More filters, in the window's order. */
export const REELS_MORE_ROWS: ReadonlyArray<ReelsFilterViewId> =
  Object.freeze(["favoritePerformer", "hasMarkers", "interactive", "organized", "rating", "resolution"]);

function isKind(v: ReelsFilterViewId): v is ReelsPickKind {
  return (REELS_PICK_KINDS as ReadonlyArray<string>).includes(v);
}
function isFlag(v: ReelsFilterViewId): v is ReelsFlag {
  return (REELS_FLAGS as ReadonlyArray<string>).includes(v);
}

/** reelsFilterViewTitle: the heading of a view (its row's name). */
export function reelsFilterViewTitle(v: ReelsFilterViewId): Text {
  if (isKind(v)) return reelsPickKindLabel(v);
  if (isFlag(v)) return reelsFlagLabel(v);
  switch (v) {
    case "main": return text("reelsFilterTitle");
    case "saved": return text("reelsFilterSavedTitle");
    case "title": return text("browseCritTitle");
    case "length": return text("reelsFilterLength");
    case "orientation": return text("browseCritOrientation");
    case "recent": return text("reelsQuickRecentName");
    case "more": return text("reelsFilterMore");
    case "rating": return text("browseCritRating");
    case "resolution": return text("browseCritResolution");
  }
  return text("reelsFilterTitle");
}

/** _clearOf: the picks with the view's own filter cleared, or null while it is not set (the header's Clear hides).
 *  Main, More filters and Saved have no Clear. */
export function reelsViewCleared(v: ReelsFilterViewId, p: ReelsPicks): ReelsPicks | null {
  if (isKind(v)) return reelsPicksOf(p, v).length > 0 ? reelsPicksWithKind(p, v, []) : null;
  if (isFlag(v)) return p.flags[v] !== undefined ? reelsPicksWithFlag(p, v, null) : null;
  switch (v) {
    case "title": return p.titles.length > 0 ? { ...p, titles: [] } : null;
    case "length": return p.length !== null ? { ...p, length: null } : null;
    case "orientation": return p.orientation !== null ? { ...p, orientation: null } : null;
    case "recent": return p.recentDays !== null ? { ...p, recentDays: null } : null;
    case "rating": return p.rating !== null ? { ...p, rating: null } : null;
    case "resolution": return p.resolution !== null ? { ...p, resolution: null } : null;
    default: return null;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Slots (RL-13, RL-14, RL-15)
// ---------------------------------------------------------------------------------------------------------------------

/** The slot contract (ReelsFilterSlotContext, ReelsFilterSlots): declared in src/ui/props.ts (interface batch 6 item 25),
 *  where RL-13, RL-14 and RL-15 read it; re-exported here for the gallery. */
export type { ReelsFilterSlotContext, ReelsFilterSlots } from "../../ui/props";

// ---------------------------------------------------------------------------------------------------------------------
// C-RF02: the sub-view header
// ---------------------------------------------------------------------------------------------------------------------

export interface ReelsFilterViewHeaderProps {
  readonly title: Text;
  readonly onBack: () => void;
  /** The view's Clear; null while that filter is not set (hidden). */
  readonly onClear: (() => void) | null;
  /** Gallery only: the prototype's hover and focus pictures. */
  readonly pin?: "hover" | "focus";
}

/** C-RF02: back arrow, the view's name on one line (ellipsis, a heading), and its Clear while its filter is set. */
export function ReelsFilterViewHeader(props: ReelsFilterViewHeaderProps): React.ReactElement {
  const { title, onBack, onClear, pin } = props;
  return (
    <div className="ts-window__head ts-window__head--back ts-rf-header" data-component="C-RF02">
      <IconButton icon="arrow-back" label={text("reelsFilterBack")} pin={pin} onPress={onBack} />
      <h3 className="ts-window__title">{resolveText(title)}</h3>
      {onClear !== null ? <Button className="ts-rf-header__clear" variant="text" size="sm" text={text("reelsQuickClear")} onPress={onClear} /> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The panel: the view stack inside the window
// ---------------------------------------------------------------------------------------------------------------------

/** Gallery and test seeds of the window's own state (never needed in the screen). */
export interface ReelsFilterPanelSeed {
  readonly stack?: ReadonlyArray<ReelsFilterViewId>;
  readonly query?: string;
  readonly suggestions?: { readonly rows: ReadonlyArray<ReelsSuggestionRow>; readonly rowsFor: string };
  readonly expanded?: boolean;
  readonly lastAdded?: string | null;
  readonly ring?: boolean;
}

/** The window's props without the window around them (ReelsFilterWindowProps, src/ui/props.ts) plus the gallery-only seed. */
export type ReelsFilterPanelProps = Omit<ReelsFilterWindowProps, "open" | "anchor" | "overlays" | "onDismiss"> & {
  readonly seed?: ReelsFilterPanelSeed;
  /** The history the window lives on (the window passes the one it pushes its own entry on). Each sub-view pushes one
   *  entry on it. Absent (the gallery's bare panel): a sub-view has no history entry. */
  readonly history?: OverlayHistory;
};

interface Level {
  readonly view: ReelsFilterViewId;
  /** The control that opened the view (focus returns to it). */
  readonly opener: HTMLElement | null;
  /** The view's history entry (null: none, or already consumed). Mutable: pushed again when a Back only closed a menu. */
  handle: OverlayHandle | null;
  /** Entries below this view's entry when it was pushed (the window's own included): the history's depth then. */
  readonly depthBefore: number;
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function firstFocusable(el: HTMLElement | null): HTMLElement | null {
  if (el === null) return null;
  return Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE)).find((n) => n.getClientRects().length > 0) ?? null;
}

/** The view stack and the main view, without the window around it (the gallery draws it in WindowFrame). */
export function ReelsFilterPanel(props: ReelsFilterPanelProps): React.ReactElement {
  const { state, dispatch, findNames, slots, seed, history } = props;
  const picks = state.picks;
  const [stack, setStack] = React.useState<ReadonlyArray<Level>>(() =>
    (seed?.stack && seed.stack.length > 0 ? seed.stack : ["main" as const]).map((view): Level => ({ view, opener: null, handle: null, depthBefore: 0 })));
  const [query, setQuery] = React.useState(seed?.query ?? "");
  const [expanded, setExpanded] = React.useState(seed?.expanded ?? false);
  const [lastAdded, setLastAdded] = React.useState<string | null>(seed?.lastAdded ?? null);
  const [ring, setRing] = React.useState(seed?.ring ?? false);
  const suggestions = useReelsSuggestions(query, findNames, seed?.suggestions);

  const picksRef = React.useRef(picks);
  picksRef.current = picks;
  const stackRef = React.useRef(stack);
  stackRef.current = stack;
  const bodies = React.useRef(new Map<number, HTMLDivElement>()); // stack depth -> its scrolling body
  const views = React.useRef(new Map<number, HTMLDivElement>()); // stack depth -> its view element
  const scrolls = React.useRef(new Map<string, number>()); // view id (main: "main" or "main:suggest") -> scrollTop
  const backHandlers = React.useRef(new Map<ReelsFilterViewId, () => boolean>());
  const lastPressed = React.useRef<HTMLElement | null>(null);
  const focusAfter = React.useRef<{ readonly to: "in" | HTMLElement | null } | null>(null);
  const submitting = React.useRef(false);

  const top = stack[stack.length - 1];
  const scrollKey = (v: ReelsFilterViewId): string => (v === "main" && query.trim() !== "" ? "main:suggest" : v);

  const saveScroll = (): void => {
    const depth = stackRef.current.length - 1;
    const body = bodies.current.get(depth);
    if (body) scrolls.current.set(scrollKey(stackRef.current[depth].view), body.scrollTop);
  };

  // ---- changes (window _picks): the ring and "never folded" for the chip just added
  const changePicks = React.useCallback((next: ReelsPicks, added?: string | null): void => {
    if (added) { setLastAdded(added); setRing(true); }
    dispatch({ type: "ReelsPicksChanged", picks: next });
  }, [dispatch]);

  // ---- the stack
  /** Every change of the stack goes through here, so stackRef is right at once (history callbacks read it). */
  const commit = (next: ReadonlyArray<Level>): void => {
    stackRef.current = next;
    setStack(next);
  };
  const historyRef = React.useRef(history);
  historyRef.current = history;

  /** A view's entry was used up from outside (the browser's Back, or the key layer's closeTop). */
  const onEntryPopped = (level: Level): void => {
    level.handle = null;
    const s = stackRef.current;
    const idx = s.indexOf(level);
    if (idx < 1) return; // we closed it ourselves, or it went with a lower one
    const h = historyRef.current;
    // The window itself closed (outside click, Escape at the main view, the pill leaving): every entry is gone at once
    // and the window unmounts after its fade. Nothing to step back, no handler to ask, and above all no entry to push.
    if (h && h.depth() < s[1].depthBefore) return;
    // a menu or question inside the view closes first (D47: menu, question, then the view); this Back used the
    // view's entry up, so the view takes a new one and the history stays equal to what is on screen
    if (idx === s.length - 1) {
      const handler = backHandlers.current.get(level.view);
      if (handler && handler()) {
        if (h) level.handle = h.push(() => onEntryPopped(level), { returnFocus: null });
        return;
      }
    }
    saveScroll();
    focusAfter.current = { to: level.opener };
    for (const l of s.slice(idx)) {
      backHandlers.current.delete(l.view);
      if (l !== level && l.handle) { const hd = l.handle; l.handle = null; hd.close(); } // views above it (several popped at once)
    }
    commit(s.slice(0, idx));
  };

  const open =(view: ReelsFilterViewId): void => {
    if (view === "main") return;
    saveScroll();
    const active = document.activeElement as HTMLElement | null;
    const rootEl = views.current.get(stackRef.current.length - 1) ?? null;
    const opener = active && rootEl && rootEl.contains(active) && active !== document.body ? active : lastPressed.current;
    setQuery("");
    focusAfter.current = { to: "in" };
    const h = historyRef.current;
    const level: Level = { view, opener, handle: null, depthBefore: h ? h.depth() : 0 };
    if (h) level.handle = h.push(() => onEntryPopped(level), { returnFocus: null });
    commit([...stackRef.current, level]);
    if (view === "saved") dispatch({ type: "ReelsOpenSavedList" });
  };

  /** One view back (true), or nothing left to go back to (false: the window closes). */
  const back = (): boolean => {
    const s = stackRef.current;
    const handler = backHandlers.current.get(s[s.length - 1].view);
    if (handler && handler()) return true;
    if (s.length <= 1) return false;
    const level = s[s.length - 1];
    saveScroll();
    focusAfter.current = { to: level.opener };
    backHandlers.current.delete(level.view);
    commit(s.slice(0, -1));
    if (level.handle) { const hd = level.handle; level.handle = null; hd.close(); } // consumes its entry (one history.back)
    return true;
  };

  const home = (): void => {
    const s = stackRef.current;
    if (s.length <= 1) return;
    saveScroll();
    focusAfter.current = { to: s[1].opener };
    for (const l of s.slice(1)) backHandlers.current.delete(l.view);
    commit(s.slice(0, 1));
    // closing the lowest entry closes the ones above it too (their callbacks find their views gone and do nothing)
    const first = s[1].handle;
    for (const l of s.slice(1)) l.handle = null;
    if (first) first.close();
  };

  // the panel leaves (the window closed, or the gallery): no entry of a view is left behind
  React.useEffect(() => () => {
    for (const l of stackRef.current) if (l.handle) { const hd = l.handle; l.handle = null; hd.close(); }
  }, []);

  // scroll place of the view now on top (it was display: none, which loses the scroll)
  const topKey = scrollKey(top.view);
  React.useLayoutEffect(() => {
    const body = bodies.current.get(stack.length - 1);
    if (body) body.scrollTop = scrolls.current.get(topKey) ?? 0;
  }, [stack.length, topKey]);

  // focus: into a new view, back to its opener
  React.useEffect(() => {
    const pending = focusAfter.current;
    if (pending === null) return;
    focusAfter.current = null;
    const f = pending.to;
    const view = views.current.get(stack.length - 1) ?? null;
    if (f === "in") { const first = firstFocusable(view); if (first) first.focus({ preventScroll: true }); return; }
    if (f && f.isConnected && view && view.contains(f) && f.getClientRects().length > 0) { f.focus({ preventScroll: true }); return; }
    const first = firstFocusable(view);
    if (first) first.focus({ preventScroll: true });
  }, [stack]);

  // ---- search (window _suggested, _title, _submitted)
  const focusSearch = (): void => {
    const main = views.current.get(0);
    const input = main ? main.querySelector<HTMLInputElement>(".ts-rf-search input") : null;
    if (input) input.focus({ preventScroll: true });
  };
  const toggleName = (s: ReelsSuggestionRow): void => {
    const p = picksRef.current;
    if (reelsPicksHas(p, s.kind, s.row.id)) changePicks(reelsPicksWithout(p, s.kind, s.row.id));
    else changePicks(reelsPicksAdding(p, s.kind, { id: s.row.id, label: s.row.name }), reelsPickChipKey(s.kind, s.row.id));
    setQuery("");
    focusSearch();
  };
  const toggleTitle = (t: string): void => {
    const p = picksRef.current;
    if (reelsPicksHasTitle(p, t)) changePicks(reelsPicksWithoutTitle(p, t));
    else changePicks(reelsPicksAddingTitle(p, t), reelsTitleChipKey(t));
    setQuery("");
    focusSearch();
  };
  const submit = async (raw: string): Promise<void> => {
    const q = raw.trim();
    if (q === "") return; // the app only closes the phone keyboard here; a desktop field has none
    if (submitting.current) return; // a second Enter while the first waits for the names does nothing
    submitting.current = true;
    try {
      const hit = await suggestions.submit(q);
      const p = picksRef.current;
      if (hit !== null) {
        if (!reelsPicksHas(p, hit.kind, hit.row.id)) {
          changePicks(reelsPicksAdding(p, hit.kind, { id: hit.row.id, label: hit.row.name }), reelsPickChipKey(hit.kind, hit.row.id));
        }
      } else if (!reelsPicksHasTitle(p, q)) {
        changePicks(reelsPicksAddingTitle(p, q), reelsTitleChipKey(q));
      }
    } finally {
      submitting.current = false;
    }
    setQuery("");
    focusSearch();
  };
  const changeQuery = (v: string): void => {
    const wasEmpty = query.trim() === "";
    if (wasEmpty !== (v.trim() === "")) saveScroll();
    setQuery(v);
  };

  // ---- keys and pointer
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    if (!(e.target instanceof Node) || !e.currentTarget.contains(e.target)) return; // a portal's key is not ours
    if (back()) { e.preventDefault(); }
  };
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (ring) setRing(false); // the ring lasts until the next tap in the window
    const t = e.target as Element | null;
    const pressable = t && t.closest ? t.closest<HTMLElement>("button, [role=\"button\"], a[href]") : null;
    lastPressed.current = pressable;
  };

  const ctxOf = (view: ReelsFilterViewId): ReelsFilterSlotContext => ({
    view, state, picks, onPicks: changePicks, open, home, dispatch,
    setBackHandler: (fn) => { if (fn) backHandlers.current.set(view, fn); else backHandlers.current.delete(view); },
  });

  const bodyRef = (depth: number) => (el: HTMLDivElement | null): void => {
    if (el) bodies.current.set(depth, el); else bodies.current.delete(depth);
  };
  const viewRef = (depth: number) => (el: HTMLDivElement | null): void => {
    if (el) views.current.set(depth, el); else views.current.delete(depth);
  };

  return (
    <>
      {stack.map((level, depth) => {
        const hidden = depth !== stack.length - 1;
        const cls = "ts-rf-view" + (depth > 0 ? " ts-rf-view--sub" : "") + (hidden ? " is-hidden" : "");
        if (level.view === "main") {
          return (
            <div key={depth + ":main"} ref={viewRef(depth)} className={cls} onKeyDown={onKeyDown} onPointerDown={onPointerDown}>
              <ReelsSearchPill value={query} onChange={changeQuery} onSubmit={(v) => { void submit(v); }}
                onEscape={query !== "" ? () => changeQuery("") : undefined} />
              <div ref={bodyRef(depth)} className="ts-rf-view__body">
                {query.trim() !== ""
                  ? <ReelsSuggestionList query={query} rows={suggestions.rows} picks={picks} onTitle={toggleTitle} onPick={toggleName} />
                  : <ReelsMainList state={state} expanded={expanded} lastAdded={lastAdded} ring={ring}
                      onOpen={open} onPicks={changePicks}
                      onExpand={setExpanded}
                      onClearAll={() => { setLastAdded(null); setExpanded(false); dispatch({ type: "ReelsClearFilterBy" }); }}
                      playback={slots.playback ? slots.playback(ctxOf("main")) : null} />}
              </div>
            </div>
          );
        }
        const v = level.view;
        const cleared = reelsViewCleared(v, picks);
        const ctx = ctxOf(v);
        const content = isKind(v) ? (slots.kind ? slots.kind(v, ctx) : null)
          : v === "saved" ? (slots.saved ? slots.saved(ctx) : null)
            : slots.editor ? slots.editor(v, ctx) : null;
        return (
          <div key={depth + ":" + v} ref={viewRef(depth)} className={cls} onKeyDown={onKeyDown} onPointerDown={onPointerDown}>
            <ReelsFilterViewHeader title={reelsFilterViewTitle(v)} onBack={() => { back(); }}
              onClear={cleared !== null ? () => changePicks(cleared) : null} />
            <div ref={bodyRef(depth)} className="ts-rf-view__body">{content}</div>
          </div>
        );
      })}
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The main list (window _mainBody)
// ---------------------------------------------------------------------------------------------------------------------

export interface ReelsMainListProps {
  readonly state: ReelsState;
  readonly expanded: boolean;
  readonly lastAdded: string | null;
  readonly ring: boolean;
  readonly onOpen: (view: ReelsFilterViewId) => void;
  readonly onPicks: (next: ReelsPicks, added?: string | null) => void;
  readonly onExpand: (expanded: boolean) => void;
  readonly onClearAll: () => void;
  /** The Playback section (RL-15's slot), drawn last. */
  readonly playback?: React.ReactNode;
}

/** The "Filter by" block, then the rows: Title; Performers, Studios, Tags, Groups; Length; Orientation; Favorites;
 *  Unwatched; Recently added; More filters (each row with a dot while its filter is set). */
export function ReelsMainList(props: ReelsMainListProps): React.ReactElement {
  const { state, expanded, lastAdded, ring, onOpen, onPicks, onExpand, onClearAll, playback } = props;
  const p = state.picks;
  const saved = reelsFilterIsSaved(state.filter);
  const savedName = saved ? (state.filter.name ?? resolveText(text("reelsKindSaved"))) : null;
  const any = !reelsPicksIsEmpty(p) || saved;
  const chips = reelsActiveChips(p);
  const row = (view: ReelsFilterViewId, icon: Parameters<typeof WindowRow>[0]["icon"], label: Text, dot: boolean, sub?: Text): React.ReactElement => (
    <WindowRow key={view} componentId="C-RF22" kind="nav" icon={icon} text={label} sub={sub} dot={dot} onPress={() => onOpen(view)} />
  );
  return (
    <>
      <ReelsFilterBySection
        picks={p} chips={chips} savedName={savedName} showHeading expanded={expanded} lastAdded={lastAdded} ring={ring}
        onClearAll={any ? onClearAll : null}
        onOpenSaved={() => onOpen("saved")}
        onOpen={onOpen}
        onRemove={(c: ReelsActiveChip) => onPicks(c.remove(p))}
        onExpand={onExpand}
      />
      <nav className="ts-rf-nav" aria-label={resolveText(webText("webReelsFilterNavLabel"))}>
        {row("title", REELS_FILTER_ICONS.title, text("browseCritTitle"), p.titles.length > 0)}
        {REELS_PICK_KINDS.map((k) => row(k, REELS_FILTER_ICONS[k], reelsPickKindLabel(k), reelsPicksOf(p, k).length > 0))}
        {row("length", REELS_FILTER_ICONS.length, text("reelsFilterLength"),
          p.length !== null && !(p.length.under == null && p.length.min == null && p.length.max == null))}
        {row("orientation", REELS_FILTER_ICONS.orientation, text("browseCritOrientation"), p.orientation !== null)}
        <SwitchRow form="row" componentId="C-RF22" icon={REELS_FILTER_ICONS.favorites} text={text("reelsQuickFavorites")}
          sub={text("reelsFilterFavoritesSub")} on={p.favorites} onChange={(on) => onPicks({ ...p, favorites: on })} />
        <SwitchRow form="row" componentId="C-RF22" icon={REELS_FILTER_ICONS.unwatched} text={text("reelsQuickUnwatched")}
          on={p.unwatched} onChange={(on) => onPicks({ ...p, unwatched: on })} />
        {row("recent", REELS_FILTER_ICONS.recent, text("reelsQuickRecentName"), p.recentDays !== null)}
        {row("more", REELS_FILTER_ICONS.more, text("reelsFilterMore"), reelsPicksHasMore(p),
          text("reelsFilterMoreSub", { count: REELS_MORE_ROWS.length - 2 }))}
      </nav>
      {playback ?? null}
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// C-RF01: the window
// ---------------------------------------------------------------------------------------------------------------------

/** ReelsFilterWindowProps (src/ui/props.ts; interface batch 6 item 25) plus the gallery-only seed. */
export type ReelsFilterWindowOwnProps = ReelsFilterWindowProps & {
  readonly seed?: ReelsFilterPanelSeed;
  /** Where focus goes when the window closes (RL-fix2: the pill's own control; the anchor is the box around it, which cannot hold focus). */
  readonly focusReturn?: HTMLElement | null;
};

/** C-RF01: the anchored window under the Filter pill (tall form; it scrolls inside, never past the viewport). */
export function ReelsFilterWindow(props: ReelsFilterWindowOwnProps): React.ReactElement | null {
  const { open, anchor, overlays, onDismiss, focusReturn, ...panel } = props;
  const history = overlays ?? shellOverlayHistory(); // the same history the AnchoredWindow pushes its entry on
  // a window opened again gets a fresh panel (the closing one stays on screen only for its fade): the views a closed
  // window had open never come back, and none of them holds a history entry any more
  const opened = React.useRef(0);
  const wasOpen = React.useRef(open);
  if (open && !wasOpen.current) opened.current++;
  wasOpen.current = open;
  return (
    <AnchoredWindow componentId="C-RF01" open={open} anchor={anchor} align="end" variant="tall" overlays={overlays} focusReturn={focusReturn}
      ariaLabel={text("reelsFilterTitle")} onDismiss={onDismiss}>
      <ReelsFilterPanel key={opened.current} {...panel} history={history} />
    </AnchoredWindow>
  );
}
