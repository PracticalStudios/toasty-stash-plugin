// HM-06: Home's "Customize rows" editor (C-H33 the sheet, C-H34 one editor row, C-H35 "Add a row"). A port of the app's
// lib/features/home/ui/front_page_editor.dart. It edits Stash's OWN front-page setting (configuration.ui.frontPageContent):
// a change made here shows on Stash's stock front page, and the other way round, because the rows are written back as
// Stash's editor would write them (rows.ts uiWithFrontPageContent; the whole ui map is read, changed and written whole).
//
// What is saved and when (front_page_editor.dart:197, :243): the edits (add, remove, reorder) stay in the open sheet; a click on
// Save writes the whole list (a list equal to the one the sheet opened with closes the sheet and writes nothing); Cancel, the X,
// the scrim, Escape and Back discard them. Success: the sheet closes and a toast "Rows saved" offers Undo (Undo writes the rows
// from before and says "Rows restored", or "Couldn't save rows"). Failure: the sheet stays open with the user's edits, the
// server still has the old rows, and a toast says "Couldn't save rows".
//
// Layers: the sheet is the kit's Sheet (tall: a side panel); "Add a row" is a SECOND Sheet that is a sibling of the first (never a
// child: a sheet is position: fixed), so focusLayers.ts and the page's one OverlayHistory stack them.
//
// Reordering (rule B18, C-H34): by pointer (mouse, touch, pen; pointer events and pointer capture on the handle, no HTML5 drag and
// drop) or by keyboard (the handle is a button: Space or Enter picks the row up, Arrow Up / Down move it, Space or Enter drops it,
// Escape puts it back). The pure parts (dragTarget, shiftDirection, edgeScrollSpeed, the save queue, the titles, the
// candidates of "Add a row") are exported functions that need no browser.
import * as React from "react";
import type { CustomizeSheetProps, EditorRowProps, AddRowSheetProps, PinnedState, Text, ToastHost } from "../ui/props";
import type { OverlayHistory } from "../shell/api";
import type { Result } from "../core/api";
import type { JsonMap } from "../core/contract";
import type { SavedFilter } from "../filters/api";
import type { BrowseKind, EditorRowView, HomeController, PremadeRow } from "./api";
import { fail, toastyError } from "../core/errors";
import { Sheet } from "../ui/Sheet";
import { Button } from "../ui/Button";
import { IconButton } from "../ui/IconButton";
import { OptionRow, SectionLabel } from "../ui/OptionRow";
import { classes } from "../ui/Pressable";
import { resolveText, text } from "../ui/text";
import {
  DEFAULT_HOME_FILTER_KIT, PREMADE_ROWS, appendRow, editableContent, editorRowsOf, kindOfEntity, moveRow, premadeRowJson,
  removeRow, sameContent, savedFilterIdOfRow, savedFilterRowJson,
} from "./rows";

// =====================================================================================================================
// Pure part (no browser): titles, the order rule, the drag arithmetic, the candidates of "Add a row", the save queue
// =====================================================================================================================

const KIND_PLURAL: Readonly<Record<BrowseKind, () => Text>> = {
  scene: () => text("browseKindScenes"), gallery: () => text("browseKindGalleries"), image: () => text("browseKindImages"),
  performer: () => text("browseKindPerformers"), studio: () => text("browseKindStudios"), tag: () => text("browseKindTags"),
  group: () => text("browseKindGroups"), marker: () => text("browseKindMarkers"),
};
const kindPlural = (kind: BrowseKind): string => resolveText(KIND_PLURAL[kind]());

/** home_strings.dart contentTitle / _title: the title of an editor row. A built-in row in sentence case ("Recently added
 *  scenes"), a custom row its own title, a saved filter "{kind}: {name}" (the name alone when its kind is unknown),
 *  anything else "Unsupported row". Needs the app's text resolver (registerAppText). */
export function editorRowTitle(view: EditorRowView): string {
  switch (view.variant) {
    case "builtIn": {
      const objects = kindPlural(view.kind as BrowseKind).toLowerCase();
      return resolveText(view.message === "recentlyReleased" ? text("homeRowRecentlyReleased", { objects })
        : text("homeRowRecentlyAdded", { objects }));
    }
    case "customTitle":
      return view.name ?? kindPlural(view.kind as BrowseKind);
    case "savedFilter":
      return view.kind === null ? (view.name ?? "") : resolveText(text("homeEditorSavedFilterRow", { kind: kindPlural(view.kind), name: view.name ?? "" }));
    default:
      return resolveText(text("homeEditorUnsupported"));
  }
}

/** home_strings.dart premadeTitle: the title of a built-in row of "Add a row". */
export function premadeRowTitle(row: PremadeRow): string {
  return editorRowTitle({ index: 0, variant: "builtIn", kind: row.kind, name: null, message: row.message });
}

/** home_strings.dart savedFilterTitle: "Scenes: Favorites"; the name alone when the filter's mode is unknown. */
export function savedFilterTitle(f: SavedFilter): string {
  const kind = kindOfEntity(f.entity ?? DEFAULT_HOME_FILTER_KIT.filterEntityOfMode(f.modeWire));
  return kind === null ? f.name : resolveText(text("homeEditorSavedFilterRow", { kind: kindPlural(kind), name: f.name }));
}

/** front_page_editor.dart:_showAddRowSheet: the saved filters that can still be added (they have an id and are not on
 *  Home yet), sorted by their title, case folded. `current` is the editor's list. Returns the filter and its title. */
export function addRowCandidates(filters: ReadonlyArray<SavedFilter>, current: ReadonlyArray<JsonMap>):
  ReadonlyArray<{ readonly id: string; readonly title: string; readonly filter: SavedFilter }> {
  const present = new Set<string>();
  for (const r of current) {
    const id = savedFilterIdOfRow(r);
    if (id !== null) present.add(id);
  }
  const out: Array<{ id: string; title: string; filter: SavedFilter }> = [];
  for (const f of filters) if (f.id !== null && !present.has(f.id)) out.push({ id: f.id, title: savedFilterTitle(f), filter: f });
  out.sort((a, b) => { const x = a.title.toLowerCase(), y = b.title.toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; });
  return out;
}

/** The list the editor writes: copies of the rows in the editor's order (what Stash's own editor writes for the same list;
 *  uiWithFrontPageContent then puts it into a copy of the whole ui map). Unknown row types are kept unchanged. */
export function rowsToSave(rows: ReadonlyArray<JsonMap>): ReadonlyArray<JsonMap> {
  return rows.map((r) => JSON.parse(JSON.stringify(r)) as JsonMap);
}

/** The order rule (SliverReorderableList.onReorderItem + moveRow): the row at `from` ends at index `to` of the new list. */
export function reorder(rows: ReadonlyArray<JsonMap>, from: number, to: number): ReadonlyArray<JsonMap> {
  return moveRow(rows, from, to);
}

/** Where a dragged row lands. `centers` are the vertical centers of all rows in the resting layout, `draggedCenter` the
 *  center of the dragged row (its resting center plus the pointer's movement). The new index is the number of OTHER rows
 *  whose center is above the dragged row's center; a row from BELOW the dragged one also counts when the centers meet, so a
 *  row dragged to the list's end (where the clamp stops its center on the last row's) takes the last place. */
export function dragTarget(centers: ReadonlyArray<number>, from: number, draggedCenter: number): number {
  let to = 0;
  for (let i = 0; i < centers.length; i += 1) if (i !== from && (i < from ? centers[i] < draggedCenter : centers[i] <= draggedCenter)) to += 1;
  return to;
}

/** Which way row `i` makes room while row `from` is over index `to`: -1 moves up one slot, 1 down one slot, 0 stays. */
export function shiftDirection(i: number, from: number, to: number): -1 | 0 | 1 {
  if (i === from) return 0;
  if (from < to && i > from && i <= to) return -1;
  if (from > to && i >= to && i < from) return 1;
  return 0;
}

/** Pixels per frame to scroll the list while a row is dragged: negative within `edge` px of the top, positive within
 *  `edge` px of the bottom, faster the nearer the pointer is to (or beyond) the edge; 0 elsewhere. */
export function edgeScrollSpeed(pointerY: number, top: number, bottom: number, edge: number, max: number): number {
  if (!(bottom > top) || edge <= 0) return 0;
  const e = Math.min(edge, (bottom - top) / 2);
  if (pointerY < top + e) return -Math.round(max * Math.min(1, (top + e - pointerY) / e));
  if (pointerY > bottom - e) return Math.round(max * Math.min(1, (pointerY - (bottom - e)) / e));
  return 0;
}

/** A queue for writes: one runs at a time (never two writes racing), and while one is in flight only the LAST change asked
 *  for waits behind it (the last order wins). Everyone who asked for a change that was replaced gets the result of the
 *  change that took its place. `run` should resolve with a Result; a rejection reaches every waiter of that write. */
export function createSaveQueue<T>(run: (rows: ReadonlyArray<JsonMap>) => Promise<T>): (rows: ReadonlyArray<JsonMap>) => Promise<T> {
  interface Waiter { resolve: (v: T) => void; reject: (e: unknown) => void }
  let running = false;
  let waiting: { rows: ReadonlyArray<JsonMap>; waiters: Waiter[] } | null = null;
  const pump = async (rows: ReadonlyArray<JsonMap>, waiters: Waiter[]): Promise<void> => {
    running = true;
    try {
      const v = await run(rows);
      waiters.forEach((w) => w.resolve(v));
    } catch (e) {
      waiters.forEach((w) => w.reject(e));
    }
    running = false;
    const next = waiting;
    waiting = null;
    if (next) void pump(next.rows, next.waiters);
  };
  return (rows) => new Promise<T>((resolve, reject) => {
    const me: Waiter = { resolve, reject };
    if (!running) { void pump(rows, [me]); return; }
    waiting = { rows, waiters: waiting ? [...waiting.waiters, me] : [me] };
  });
}

// =====================================================================================================================
// C-H34 one editor row
// =====================================================================================================================

/** The events a handle gives the list for a pointer drag. */
export interface HandlePointer {
  readonly down: (e: React.PointerEvent<HTMLButtonElement>) => void;
  readonly move: (e: React.PointerEvent<HTMLButtonElement>) => void;
  readonly up: (e: React.PointerEvent<HTMLButtonElement>) => void;
  readonly cancel: (e: React.PointerEvent<HTMLButtonElement>) => void;
}
/** Extra inputs of the row (not in EditorRowProps). */
export interface EditorRowExtras {
  /** The row was picked up with the keyboard (aria-pressed on the handle; drawn lifted). */
  readonly pickedUp?: boolean;
  /** A pointer is dragging the row: it follows the pointer at once (no easing of the move). */
  readonly pointerDrag?: boolean;
  readonly style?: React.CSSProperties;
  readonly rowRef?: (el: HTMLLIElement | null) => void;
  readonly handlePointer?: HandlePointer;
  readonly handleKey?: string;
  /** Gallery only: the prototype's hover and focus pictures. */
  readonly handlePin?: PinnedState;
  readonly removePin?: PinnedState;
}

const asString = (v: Text | string): string => (typeof v === "string" ? v : resolveText(v));

/** C-H34. A `<li>`: put it inside the list (`<ul className="ts-editor">`). */
export function EditorRow(props: EditorRowProps & EditorRowExtras): React.ReactElement {
  const { title, state, onLift, onMoveBy, onDrop, onCancelDrag, onRemove, pickedUp, pointerDrag, style, rowRef, handlePointer,
    handleKey, handlePin, removePin } = props;
  const name = asString(title);
  const lifted = state === "dragging" || pickedUp === true;
  const onKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>): void => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      if (pickedUp) onDrop(); else onLift();
    } else if (pickedUp && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      onMoveBy(e.key === "ArrowUp" ? -1 : 1);
    } else if (pickedUp && e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation(); // the sheet must not close: Escape puts the row back first
      onCancelDrag();
    }
  };
  return (
    <li ref={rowRef} className={classes("ts-editor__row", lifted && "is-dragging", state === "removing" && "is-removing")}
      data-component="C-H34" data-key={handleKey} data-pointer={pointerDrag ? "" : undefined} style={style}>
      <button type="button" className={classes("ts-icon-btn", "ts-editor__handle", handlePin === "hover" && "is-hover", handlePin === "focus" && "is-focus", handlePin === "pressed" && "is-pressed")}
        aria-label={resolveText(text("homeEditorDrag", { row: name }))} aria-pressed={pickedUp === true}
        data-handle={handleKey}
        onKeyDown={onKeyDown} onKeyUp={(e) => { if (e.key === " ") e.preventDefault(); }}
        onClick={(e) => e.preventDefault()}
        onBlur={() => { if (pickedUp) onDrop(); }}
        onPointerDown={handlePointer?.down} onPointerMove={handlePointer?.move} onPointerUp={handlePointer?.up}
        onPointerCancel={handlePointer?.cancel}>
        <span className="ts-icon ts-icon--drag-handle" aria-hidden="true" />
      </button>
      <span className="ts-editor__title">{name}</span>
      <IconButton icon="close" variant="muted" className="ts-editor__remove" label={text("homeEditorRemove", { row: name })}
        pin={removePin} onPress={onRemove} />
    </li>
  );
}

// =====================================================================================================================
// C-H33 the sheet and its list
// =====================================================================================================================

/** What a keyboard step says, for the live region. */
export interface EditorAnnouncement {
  readonly kind: "lift" | "move" | "drop" | "cancel";
  readonly title: string;
  /** 1-based position now and the number of rows. */
  readonly position: number;
  readonly count: number;
}
/** A frozen drag (gallery only): row `from` is at `dy` px from its place and over index `to`. */
export interface FrozenDrag {
  readonly from: number;
  readonly to: number;
  readonly dy: number;
}

/** Extra inputs of the sheet (not in CustomizeSheetProps). */
export interface CustomizeSheetExtras {
  readonly overlays?: OverlayHistory;
  /** Drawn as it is, without focus handling, scroll lock or history entry (the gallery's pictures only). */
  readonly staticView?: boolean;
  /** Stable ids of the rows (one per row, same order): the rows then slide to their new places and keep focus. Without
   *  them a row is known by its index. */
  readonly keys?: ReadonlyArray<string>;
  /** The text read out for a keyboard step. The app has no such texts (listed as missing): without it nothing is announced. */
  readonly announce?: (e: EditorAnnouncement) => string | null;
  /** Gallery only. */
  readonly frozenDrag?: FrozenDrag;
  readonly pinned?: { readonly handle?: ReadonlyArray<PinnedState | undefined>; readonly remove?: ReadonlyArray<PinnedState | undefined>;
    readonly add?: PinnedState; readonly pickedUp?: number; readonly removing?: number };
}

const DRAG_THRESHOLD_PX = 4; // typed: a press that moves less than this is a click, not a drag
const EDGE_PX = 48; // typed: the list scrolls when the pointer is within this of its edge
const EDGE_MAX_SPEED = 18; // typed: px per frame at the very edge
const REMOVE_MS = 160; // typed: how long the leaving row fades before it is removed (the token --ts-dur-fold is a CSS value)

function reducedMotion(): boolean {
  try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
}

interface DragRun {
  readonly from: number;
  readonly pointerId: number;
  readonly startY: number;
  lastY: number;
  readonly scroller: HTMLElement | null;
  readonly startScroll: number;
  readonly tops: number[];
  readonly heights: number[];
  readonly gap: number;
  active: boolean;
  raf: number;
  to: number;
  onKey: (e: KeyboardEvent) => void;
}
interface DragView { readonly from: number; readonly to: number; readonly dy: number; readonly slot: number }

const SLOT_GAP_FALLBACK = 0;

/** The list, the empty text, the Add row button and the live region (the body of the sheet). */
function EditorBody(props: CustomizeSheetProps & CustomizeSheetExtras): React.ReactElement {
  const { rows, onMove, onRemove, onAdd, keys, announce, frozenDrag, pinned } = props;
  const n = rows.length;
  const stable = keys !== undefined && keys.length === n;
  const keyOf = (i: number): string => (stable ? (keys as ReadonlyArray<string>)[i] : "r" + i);
  const titles = React.useMemo(() => rows.map(editorRowTitle), [rows]);

  const listRef = React.useRef<HTMLUListElement>(null);
  const addRef = React.useRef<HTMLSpanElement>(null);
  const els = React.useRef(new Map<string, HTMLLIElement>());
  const run = React.useRef<DragRun | null>(null);
  const snap = React.useRef<Map<string, number> | null>(null);
  const refocus = React.useRef<{ readonly key: string } | { readonly index: number } | null>(null);
  const [drag, setDrag] = React.useState<DragView | null>(null);
  const [lift, setLift] = React.useState<{ readonly key: string; readonly from: number } | null>(null);
  const [leaving, setLeaving] = React.useState<string | null>(null);
  const [live, setLive] = React.useState("");

  // Latest props for handlers that outlive a render (the window key listener, the frame loop).
  const latest = React.useRef({ onMove, titles, keyOf, n, announce });
  latest.current = { onMove, titles, keyOf, n, announce };

  const say = (kind: EditorAnnouncement["kind"], index: number): void => {
    const f = latest.current.announce;
    if (!f) return;
    const words = f({ kind, title: latest.current.titles[index] ?? "", position: index + 1, count: latest.current.n });
    setLive(words ?? "");
  };

  const takeSnapshot = (): void => {
    const m = new Map<string, number>();
    for (let i = 0; i < n; i += 1) { const el = els.current.get(keyOf(i)); if (el) m.set(keyOf(i), el.getBoundingClientRect().top); }
    snap.current = stable ? m : null;
  };

  // After the order changed: rows slide from where they were (unless reduced motion); focus goes back to the moved row.
  React.useLayoutEffect(() => {
    const before = snap.current;
    snap.current = null;
    if (before && !reducedMotion()) {
      for (let i = 0; i < n; i += 1) {
        const el = els.current.get(keyOf(i));
        const was = before.get(keyOf(i));
        if (!el || was === undefined) continue;
        const delta = was - el.getBoundingClientRect().top;
        if (Math.abs(delta) < 1) continue;
        el.style.transition = "none";
        el.style.transform = "translateY(" + delta + "px)";
        void el.offsetHeight; // the starting place is painted before the move is released
        el.style.transition = "";
        el.style.transform = "";
      }
    }
    const f = refocus.current;
    refocus.current = null;
    if (f) {
      let target: HTMLElement | null = null;
      if ("key" in f) target = els.current.get(f.key)?.querySelector<HTMLElement>("[data-handle]") ?? null;
      else target = n > 0 ? els.current.get(keyOf(Math.min(f.index, n - 1)))?.querySelector<HTMLElement>("[data-handle]") ?? null
        : addRef.current?.querySelector<HTMLElement>("button") ?? null;
      try { target?.focus({ preventScroll: false }); } catch { /* focus is a courtesy */ }
    }
  });

  // ---- pointer drag ----
  const drawDrag = (d: DragRun): void => {
    const dyRaw = d.lastY - d.startY + ((d.scroller?.scrollTop ?? 0) - d.startScroll);
    if (!d.active && Math.abs(dyRaw) < DRAG_THRESHOLD_PX) return;
    d.active = true;
    const last = d.tops.length - 1;
    const dy = Math.min(Math.max(dyRaw, d.tops[0] - d.tops[d.from]), d.tops[last] + d.heights[last] - d.tops[d.from] - d.heights[d.from]);
    const centers = d.tops.map((t, i) => t + d.heights[i] / 2);
    d.to = dragTarget(centers, d.from, centers[d.from] + dy);
    setDrag({ from: d.from, to: d.to, dy, slot: d.heights[d.from] + d.gap });
  };
  const frame = (): void => {
    const d = run.current;
    if (!d) return;
    if (d.active && d.scroller) {
      const r = d.scroller.getBoundingClientRect();
      const v = edgeScrollSpeed(d.lastY, r.top, r.bottom, EDGE_PX, EDGE_MAX_SPEED);
      if (v !== 0) { d.scroller.scrollTop += v; drawDrag(d); }
    }
    d.raf = window.requestAnimationFrame(frame);
  };
  const endDrag = (commit: boolean, handle: HTMLElement | null): void => {
    const d = run.current;
    if (!d) return;
    run.current = null;
    window.cancelAnimationFrame(d.raf);
    window.removeEventListener("keydown", d.onKey, true);
    try { handle?.releasePointerCapture(d.pointerId); } catch { /* not captured any more */ }
    setDrag(null);
    if (commit && d.active && d.to !== d.from) {
      takeSnapshot();
      refocus.current = { key: keyOf(d.from) };
      latest.current.onMove(d.from, d.to);
      say("drop", d.to);
    }
  };
  const pointer = (i: number): HandlePointer => ({
    down: (e) => {
      if (run.current || n < 2) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      const scroller = listRef.current?.closest<HTMLElement>(".ts-sheet__body") ?? null;
      const base = scroller ? scroller.getBoundingClientRect().top - scroller.scrollTop : 0;
      const rects: DOMRect[] = [];
      for (let k = 0; k < n; k += 1) { const el = els.current.get(keyOf(k)); if (!el) return; rects.push(el.getBoundingClientRect()); }
      const gap = n > 1 ? Math.max(0, rects[1].top - rects[0].bottom) : SLOT_GAP_FALLBACK;
      const handle = e.currentTarget;
      try { handle.setPointerCapture(e.pointerId); } catch { /* a pen or a test pointer may not be capturable */ }
      const d: DragRun = {
        from: i, pointerId: e.pointerId, startY: e.clientY, lastY: e.clientY, scroller, startScroll: scroller?.scrollTop ?? 0,
        tops: rects.map((r) => r.top - base), heights: rects.map((r) => r.height), gap, active: false, raf: 0, to: i,
        // Escape during a drag puts the row back; the sheet must not see it
        onKey: (ev) => { if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); endDrag(false, handle); say("cancel", i); } },
      };
      run.current = d;
      window.addEventListener("keydown", d.onKey, true);
      d.raf = window.requestAnimationFrame(frame);
    },
    move: (e) => {
      const d = run.current;
      if (!d || d.pointerId !== e.pointerId) return;
      d.lastY = e.clientY;
      drawDrag(d);
    },
    up: (e) => { if (run.current && run.current.pointerId === e.pointerId) endDrag(true, e.currentTarget); },
    cancel: (e) => { if (run.current && run.current.pointerId === e.pointerId) endDrag(false, e.currentTarget); },
  });
  React.useEffect(() => () => {
    const d = run.current;
    if (!d) return;
    window.cancelAnimationFrame(d.raf);
    window.removeEventListener("keydown", d.onKey, true);
    run.current = null;
  }, []);

  // ---- keyboard way ----
  const pendingSay = React.useRef<number | null>(null);
  const liftAt = (i: number): void => { setLift({ key: keyOf(i), from: i }); say("lift", i); };
  const at = (): number => { const l = lift; if (!l) return -1; for (let i = 0; i < n; i += 1) if (keyOf(i) === l.key) return i; return -1; };
  const moveBy = (delta: -1 | 1): void => {
    const i = at();
    if (i < 0) return;
    const to = i + delta;
    if (to < 0 || to >= n) return;
    takeSnapshot();
    refocus.current = { key: keyOf(i) };
    onMove(i, to);
    pendingSay.current = to; // said once the new order is on the page (below)
  };
  React.useEffect(() => {
    const p = pendingSay.current;
    pendingSay.current = null;
    if (p !== null) say("move", p);
  });
  const drop = (): void => {
    if (refocus.current) return; // the handle lost focus only because its row was moved in the page; it gets focus back
    const i = at(); if (i >= 0) say("drop", i);
    setLift(null);
  };
  const cancelLift = (): void => {
    const l = lift;
    const i = at();
    setLift(null);
    if (!l || i < 0) return;
    if (i !== l.from) { takeSnapshot(); refocus.current = { key: l.key }; onMove(i, l.from); }
    say("cancel", l.from);
  };
  // a lifted row that is gone (removed elsewhere) ends the lift
  React.useEffect(() => { if (lift && at() < 0) setLift(null); });

  // ---- remove ----
  const removeTimer = React.useRef<number | null>(null);
  React.useEffect(() => () => { if (removeTimer.current !== null) window.clearTimeout(removeTimer.current); }, []); // no update after the editor is gone
  const remove = (i: number): void => {
    const done = (): void => { removeTimer.current = null; setLeaving(null); refocus.current = { index: i }; onRemove(i); };
    if (reducedMotion()) { done(); return; }
    setLeaving(keyOf(i));
    removeTimer.current = window.setTimeout(done, REMOVE_MS);
  };

  const view: DragView | null = frozenDrag ? { ...frozenDrag, slot: 48 } : drag;
  const slot = view ? view.slot : 0;
  return (
    <>
      {n === 0 ? <p className="ts-editor__empty" data-testid="home-editor-empty">{resolveText(text("homeEditorEmpty"))}</p> : null}
      {n > 0 ? (
        <ul ref={listRef} className={classes("ts-editor", view && "is-reordering")} role="list">
          {rows.map((r, i) => {
            const k = keyOf(i);
            const dragging = view !== null && view.from === i;
            const picked = (lift !== null && lift.key === k) || pinned?.pickedUp === i;
            const dir = view ? shiftDirection(i, view.from, view.to) : 0;
            const style: React.CSSProperties | undefined = dragging ? { transform: "translateY(" + view.dy + "px) scale(1.03)", zIndex: 1 }
              : dir !== 0 ? { transform: "translateY(" + dir * slot + "px)" } : undefined;
            const state: EditorRowProps["state"] = dragging || picked ? "dragging" : leaving === k || pinned?.removing === i ? "removing" : "default";
            return (
              <EditorRow key={k} row={r} title={titles[i]} state={state} pickedUp={picked && !dragging} pointerDrag={dragging} style={style}
                handleKey={k} handlePointer={pointer(i)} handlePin={pinned?.handle?.[i]} removePin={pinned?.remove?.[i]}
                rowRef={(el) => { if (el) els.current.set(k, el); else els.current.delete(k); }}
                onLift={() => liftAt(i)} onMoveBy={moveBy} onDrop={drop} onCancelDrag={cancelLift} onRemove={() => remove(i)} />
            );
          })}
        </ul>
      ) : null}
      <span ref={addRef} style={{ display: "contents" }}>
        <Button componentId="C-H33" variant="outline" icon="add" className="ts-editor__add" text={text("homeEditorAdd")} pin={pinned?.add} onPress={onAdd} />
      </span>
      <div className="ts-editor__live" role="status" aria-live="polite" aria-atomic="true">{live}</div>
    </>
  );
}

/** C-H33. Cancel and Save are off while saving; Save shows its spinner (read out as "Saving rows"). Save is on while the
 *  list is unchanged too (the app: a Save with no change closes the sheet and sends nothing), so `canSave` is true then. */
export function CustomizeSheet(props: CustomizeSheetProps & CustomizeSheetExtras): React.ReactElement {
  const { open, state, canSave, onSave, onCancel, overlays, staticView } = props;
  const saving = state === "saving";
  const footer = (
    <>
      <Button variant="text" text={text("homeEditorCancel")} disabled={saving} onPress={onCancel} />
      <Button variant="filled" text={text("homeEditorSave")} loading={saving} disabled={saving || !canSave}
        ariaLabel={saving ? text("homeEditorSaving") : undefined} onPress={onSave} />
    </>
  );
  return (
    <Sheet componentId="C-H33" open={open} tall title={text("homeEditorTitle")} footer={footer} onDismiss={onCancel}
      overlays={overlays} staticView={staticView}>
      <EditorBody {...props} />
    </Sheet>
  );
}

// =====================================================================================================================
// C-H35 "Add a row"
// =====================================================================================================================

/** Extra inputs of the add sheet (not in AddRowSheetProps). */
export interface AddRowSheetExtras {
  readonly overlays?: OverlayHistory;
  readonly staticView?: boolean;
  /** Gallery only: forces hover / focus on the built-in row at that index. */
  readonly pinnedPremade?: ReadonlyArray<PinnedState | undefined>;
}

/** C-H35. `savedFilters` are the filters that may still be added (the caller leaves out those already on Home: see
 *  addRowCandidates); this sheet sorts them by title. */
export function AddRowSheet(props: AddRowSheetProps & AddRowSheetExtras): React.ReactElement {
  const { open, premade, savedFilters, onAddPremade, onAddSaved, onDismiss, overlays, staticView, pinnedPremade } = props;
  const candidates = addRowCandidates(savedFilters, []);
  return (
    <Sheet componentId="C-H35" open={open} flush title={text("homeEditorAddTitle")} onDismiss={onDismiss} overlays={overlays} staticView={staticView}>
      <SectionLabel text={text("homeEditorBuiltIn")} />
      {premade.map((p, i) => (
        <OptionRow key={p.kind + p.message} componentId="C-H35" icon="sparkle" text={premadeRowTitle(p)} pin={pinnedPremade?.[i]}
          onPress={() => onAddPremade(p)} />
      ))}
      <SectionLabel text={text("homeEditorSavedFilters")} />
      {candidates.length === 0 ? <p className="ts-option-row__sub ts-editor__none">{resolveText(text("homeEditorNoSavedFilters"))}</p> : null}
      {candidates.map((c) => (
        <OptionRow key={c.id} componentId="C-H35" icon="bookmark" text={c.title} onPress={() => onAddSaved(c.id)} />
      ))}
    </Sheet>
  );
}

// =====================================================================================================================
// The editor: rows, available rows and `save` as props (the gallery and tests need no Stash)
// =====================================================================================================================

type SaveFn = (rows: ReadonlyArray<JsonMap>) => Promise<Result<ReadonlyArray<JsonMap>>>;

export interface FrontPageEditorProps {
  readonly open: boolean;
  /** The rows the server holds (HomeState.content); the editor opens with editableContent of them. */
  readonly stored: ReadonlyArray<JsonMap>;
  readonly savedFilters: ReadonlyArray<SavedFilter>;
  /** Writes the whole list (HomeController.saveRows); resolves a Result. Never called for an unchanged list. */
  readonly save: (rows: ReadonlyArray<JsonMap>) => Promise<Result<ReadonlyArray<JsonMap>>>;
  /** The page's one toast host: the toasts outlive the sheet. */
  readonly toast: ToastHost;
  readonly overlays?: OverlayHistory;
  /** The sheet closed (Cancel, the X, Escape, Back, or a finished save). */
  readonly onClose: () => void;
  readonly announce?: (e: EditorAnnouncement) => string | null;
  readonly staticView?: boolean;
}

/** The whole editor (C-H33 with C-H34 rows and the C-H35 sheet over it). Keep it mounted while Home is shown: a save that
 *  is still running when the sheet closes finishes, and its toast appears. */
export function FrontPageEditor(props: FrontPageEditorProps): React.ReactElement {
  const { open, stored, savedFilters, toast, overlays, onClose, announce, staticView } = props;
  const [rows, setRows] = React.useState<ReadonlyArray<JsonMap>>(() => editableContent(stored, savedFilters));
  const [saving, setSaving] = React.useState(false);
  const [adding, setAdding] = React.useState(false);
  const session = React.useRef(0);
  const start = React.useRef<ReadonlyArray<JsonMap>>(rows);
  const before = React.useRef<ReadonlyArray<JsonMap>>(stored);
  const mounted = React.useRef(true);
  const ids = React.useRef({ map: new WeakMap<object, string>(), next: 1 });
  const latest = React.useRef(props);
  latest.current = props;
  const queue = React.useRef<SaveFn | null>(null);
  if (queue.current === null) queue.current = createSaveQueue((r) => latest.current.save(r));
  React.useEffect(() => () => { mounted.current = false; }, []);

  // Each opening starts from the rows the server holds now (the app captures them once, when the sheet opens).
  React.useLayoutEffect(() => {
    if (!open) return;
    session.current += 1;
    const s = editableContent(stored, savedFilters);
    start.current = s;
    before.current = stored;
    setRows(s);
    setAdding(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only an opening starts a new edit
  }, [open]);

  const keyOf = (r: JsonMap): string => {
    let k = ids.current.map.get(r);
    if (!k) { k = "row" + ids.current.next++; ids.current.map.set(r, k); }
    return k;
  };
  const views = React.useMemo(() => editorRowsOf(rows, savedFilters), [rows, savedFilters]);

  const undo = async (old: ReadonlyArray<JsonMap>): Promise<void> => {
    const r = await (queue.current as SaveFn)(old);
    toast.show({ text: text(r.ok ? "homeEditorRestored" : "homeEditorSaveFailed") });
  };
  const doSave = async (): Promise<void> => {
    if (saving) return;
    if (sameContent(rows, start.current)) { onClose(); return; } // nothing changed: close, send nothing
    const mine = session.current;
    const old = before.current;
    setSaving(true);
    let r: Result<ReadonlyArray<JsonMap>>;
    try {
      r = await (queue.current as SaveFn)(rowsToSave(rows));
    } catch {
      r = fail(toastyError("unknown", "home: the rows were not saved (the write threw)"));
    }
    if (mounted.current) setSaving(false);
    if (r.ok) {
      if (mine === session.current) latest.current.onClose(); // not a newer opening of the sheet
      toast.show({ text: text("homeEditorSaved"), action: { label: text("sceneUndo"), onAction: () => { void undo(old); } } });
    } else {
      toast.show({ text: text("homeEditorSaveFailed") });
    }
  };

  const candidates = React.useMemo(() => addRowCandidates(savedFilters, rows), [savedFilters, rows]);
  const addPremade = (p: PremadeRow): void => { setRows((cur) => appendRow(cur, premadeRowJson(p))); setAdding(false); };
  const addSaved = (id: string): void => { setRows((cur) => appendRow(cur, savedFilterRowJson(id))); setAdding(false); };

  return (
    <>
      <CustomizeSheet open={open} rows={views} state={saving ? "saving" : "idle"} canSave
        keys={rows.map(keyOf)} announce={announce} overlays={overlays} staticView={staticView}
        onMove={(a, b) => setRows((cur) => moveRow(cur, a, b))} onRemove={(i) => setRows((cur) => removeRow(cur, i))}
        onAdd={() => setAdding(true)} onSave={() => { void doSave(); }} onCancel={onClose} />
      <AddRowSheet open={open && adding} premade={PREMADE_ROWS} savedFilters={candidates.map((c) => c.filter)}
        onAddPremade={addPremade} onAddSaved={addSaved} onDismiss={() => setAdding(false)} overlays={overlays} staticView={staticView} />
    </>
  );
}

/** The editor wired to Home's controller: the rows and saved filters it holds, and its saveRows. */
export function ConnectedFrontPageEditor(props: {
  readonly controller: HomeController;
  readonly toast: ToastHost;
  readonly overlays?: OverlayHistory;
  readonly open: boolean;
  readonly onClose: () => void;
  readonly announce?: (e: EditorAnnouncement) => string | null;
}): React.ReactElement {
  const { controller, toast, overlays, open, onClose, announce } = props;
  const [st, setSt] = React.useState(() => controller.state());
  React.useEffect(() => { setSt(controller.state()); return controller.subscribe(setSt); }, [controller]);
  return (
    <FrontPageEditor open={open} stored={st.content} savedFilters={st.savedFilters} toast={toast} overlays={overlays}
      onClose={onClose} announce={announce} save={(rows) => controller.saveRows(rows)} />
  );
}
