/**
 * The changes a playlist page makes to its list: move (to a place, to top, to bottom), remove with Undo, and the drag and keyboard forms of a
 * move. Port of the app's PlaylistPage controller (state/playlist_page.dart:215-345): a move rewrites only the `scene_index` numbers between the
 * old and the new place in ONE `scenesUpdate` (planMove; renumberAll when numbers are missing or repeated, which needs every page); the list
 * changes at once and goes back when the write fails; remove shows "Removed from {name}" with Undo, and Undo puts the video back at its old
 * number ("Put back"). One change at a time (`busy`).
 * Desktop forms: pointer drag on the handle (auto-scroll near the window's top and bottom edge) and, with the focus on a row, Alt+ArrowUp /
 * Alt+ArrowDown (one place), Alt+Home / Alt+End (top / bottom): the same writes as the menu rows.
 */
import * as React from "react";
import type { SceneCardFields } from "../core/contract";
import type { PlaylistActions } from "../playlists/actions";
import { nextIndex } from "../playlists/layout";
import type { MembershipChange } from "../playlists/types";
import type { ToastHost } from "../ui/props";
import { text } from "../ui/text";
import { indexIn } from "./rowMeta";
import { dropTarget, planMove, renumberAll } from "./reorder";
import type { PlaylistRows, RowGhost } from "./usePlaylistRows";
import { motionAllowed, rectsOf, flipList } from "../ui/flip";

/** The row positions read just before a reorder (visual rects by scene id) and when; the list's layout effect plays the flight from them. */
let reorderFrom: { readonly rects: Map<string, DOMRect>; readonly at: number } | null = null;
const REORDER_MAX_MS = 400;

/** The list the rows are in (set by the page); the queries below stay inside it, never in a leaving copy of an older state. */
let rowsRoot: HTMLElement | null = null;
export function setRowsRoot(el: HTMLElement | null): void { rowsRoot = el; }
const rowEls = (): HTMLElement[] => Array.from((rowsRoot ?? document).querySelectorAll<HTMLElement>(".ts-plrow[data-scene-id]"));

function snapRows(): void {
  reorderFrom = null;
  if (!motionAllowed()) return;
  const els = rowEls();
  reorderFrom = { rects: rectsOf(els.map((el) => [el.dataset.sceneId ?? "", el] as const)), at: Date.now() };
}

/**
 * Call from a layout effect of the list after its rows changed: when a reorder was just made (snapRows), every row that moved lands with one
 * 160 ms transform (the dragged row and the rows it passed alike); anything else plays nothing.
 */
export function playRowFlip(root: HTMLElement | null): void {
  const f = reorderFrom;
  reorderFrom = null;
  if (f === null || root === null || Date.now() - f.at > REORDER_MAX_MS) return;
  const els = rowEls();
  flipList(root, els.map((el) => [el.dataset.sceneId ?? "", el] as const), f.rects);
}

/** What Undo needs of a removed video. */
interface Removed { readonly card: SceneCardFields; readonly position: number; readonly number: number | null }

export interface DragState {
  /** The id of the row being dragged. */
  readonly id: string;
  /** The place (in the list without the dragged row) the row would be dropped at; null before the pointer moved. */
  readonly dropAt: number | null;
}

export interface PlaylistOps {
  readonly busy: boolean;
  readonly drag: DragState | null;
  move(from: number, to: number): Promise<boolean>;
  moveToTop(i: number): Promise<boolean>;
  moveToBottom(i: number): Promise<boolean>;
  remove(i: number): Promise<boolean>;
  /** Props of the drag handle of the row at index `i`. */
  handleProps(card: SceneCardFields, i: number): {
    readonly onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
    readonly onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => void;
  };
  /** The keyboard form for a row's own key events (the focus is on the link, the handle or the menu button). */
  onRowKeyDown(i: number): (e: React.KeyboardEvent<HTMLElement>) => void;
}

function withNumber(c: SceneCardFields, listId: string, n: number): SceneCardFields {
  return { ...c, groups: c.groups.map((g) => (g.group.id === listId ? { ...g, scene_index: n } : g)) };
}

const SCROLL_EDGE = 80;
const SCROLL_MAX = 24;

export function usePlaylistOps(
  rows: PlaylistRows, actions: PlaylistActions, gql: Parameters<typeof nextIndex>[0], listId: string, listName: string, toasts: ToastHost,
): PlaylistOps {
  const [busy, setBusy] = React.useState(false);
  const busyRef = React.useRef(false);
  const [drag, setDrag] = React.useState<DragState | null>(null);
  const failed = (): void => toasts.show({ text: text("playlistChangeFailed") });

  const guard = async (job: () => Promise<boolean>): Promise<boolean> => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    try { return await job(); } finally { busyRef.current = false; setBusy(false); }
  };

  /** One move, inside the guard. */
  const doMove = async (from: number, to: number): Promise<boolean> => {
    if (from === to) return true;
    let items = rows.current().rows;
    let numbers = items.map((c) => indexIn(c, listId));
    let plan = planMove(numbers, from, to);
    if (plan === null) {
      // Unnumbered or repeated numbers in the way: number the whole list (needs every page).
      const all = await rows.loadAll();
      if (all === null) { failed(); return false; }
      items = all;
      numbers = items.map((c) => indexIn(c, listId));
      plan = renumberAll(numbers, from, to);
    }
    const moved = items.slice();
    moved.splice(to, 0, moved.splice(from, 1)[0]);
    const next = moved.slice();
    const changes: MembershipChange[] = [];
    for (const n of plan) {
      changes.push({ sceneId: moved[n.place].id, put: { [listId]: n.number } });
      next[n.place] = withNumber(moved[n.place], listId, n.number);
    }
    const before = rows.current().rows;
    snapRows();
    rows.setRows(next);
    const r = await actions.changeMany(changes);
    if (!r.ok) { snapRows(); rows.setRows(before); failed(); return false; }
    return true;
  };

  const move = (from: number, to: number): Promise<boolean> => guard(() => doMove(from, to));
  const moveToTop = (i: number): Promise<boolean> => move(i, 0);
  const moveToBottom = (i: number): Promise<boolean> => guard(async () => {
    const all = rows.current().rows.length < rows.current().count ? await rows.loadAll() : rows.current().rows;
    if (all === null) { failed(); return false; }
    return doMove(i, all.length - 1);
  });

  const restore = async (v: Removed): Promise<void> => {
    let number = v.number;
    if (number === null) {
      const next = await nextIndex(gql, listId);
      if (!next.ok) { failed(); return; }
      number = next.value;
    }
    const w = await actions.changeMany([{ sceneId: v.card.id, put: { [listId]: number } }]);
    if (!w.ok) { failed(); return; }
    actions.membership.add(v.card.id, listId);
    const cur = rows.current();
    if (cur.rows.some((c) => c.id === v.card.id)) return;
    // A saved place past the loaded rows is left to the next page (it brings the row).
    const items = cur.rows.slice();
    if (v.position <= items.length) items.splice(v.position, 0, withNumber(v.card, listId, number));
    if (motionAllowed() && v.position <= items.length) rows.markEntering(v.card.id);
    rows.setRows(items, cur.count + 1);
    toasts.show({ text: text("playlistPutBack") });
  };

  const remove = (i: number): Promise<boolean> => guard(async () => {
    const cur = rows.current();
    const card = cur.rows[i];
    if (!card) return false;
    const removed: Removed = { card, position: i, number: indexIn(card, listId) };
    const r = await actions.removeFrom(card.id, listId);
    if (!r.ok) { failed(); return false; }
    const now = rows.current();
    let ghost: RowGhost | undefined;
    if (motionAllowed() && now.rows.length > 1) {
      // (a removal that empties the list draws no ghost: the crossfade to the empty state is the motion)
      // visual only: the row stays drawn as a ghost that fades 150 ms and then closes its slot 150 ms (TRANSITIONS.md L1)
      const at = now.rows.findIndex((c) => c.id === card.id);
      const el = rowEls().find((e) => e.dataset.sceneId === card.id) ?? null;
      if (at >= 0 && el !== null) ghost = { card, beforeId: now.rows[at + 1]?.id ?? null, height: el.getBoundingClientRect().height };
    }
    rows.setRows(now.rows.filter((c) => c.id !== card.id), Math.max(0, now.count - 1), ghost);
    toasts.show({ text: text("playlistRemovedFrom", { name: listName }), action: { label: text("sceneUndo"), onAction: () => { void restore(removed); } } });
    return true;
  });

  // ---- keyboard: Alt+Arrow moves one place, Alt+Home / Alt+End to the top / bottom ---------------------------------------------------------
  const keyMove = (i: number, e: React.KeyboardEvent<HTMLElement>): void => {
    if (!e.altKey || e.ctrlKey || e.metaKey) return;
    const last = rows.current().rows.length - 1;
    let to = -1;
    if (e.key === "ArrowUp") to = Math.max(0, i - 1);
    else if (e.key === "ArrowDown") to = Math.min(last, i + 1);
    else if (e.key === "Home") to = 0;
    else if (e.key === "End") { e.preventDefault(); void moveToBottom(i); return; }
    else return;
    e.preventDefault();
    void move(i, to);
  };

  // ---- pointer drag ------------------------------------------------------------------------------------------------------------------------
  const scrollTimer = React.useRef<number | null>(null);
  const stopScroll = (): void => { if (scrollTimer.current !== null) { window.cancelAnimationFrame(scrollTimer.current); scrollTimer.current = null; } };
  React.useEffect(() => stopScroll, []);

  const startDrag = (card: SceneCardFields, e: React.PointerEvent<HTMLElement>): void => {
    if (busyRef.current || e.button !== 0) return;
    const handle = e.currentTarget;
    e.preventDefault();
    const drawn = rows.current().rows.map((c) => c.id);
    let dropAt: number | null = null;
    let lastY = e.clientY;
    setDrag({ id: card.id, dropAt: null });
    try { handle.setPointerCapture(e.pointerId); } catch { /* a synthetic pointer: no capture */ }

    const place = (y: number): number => {
      const els = rowEls().filter((el) => el.dataset.sceneId !== card.id);
      for (let k = 0; k < els.length; k++) {
        const b = els[k].getBoundingClientRect();
        if (y < b.top + b.height / 2) return k;
      }
      return els.length;
    };
    const update = (): void => {
      const at = place(lastY);
      if (at !== dropAt) { dropAt = at; setDrag({ id: card.id, dropAt: at }); }
    };
    const tick = (): void => {
      const h = window.innerHeight;
      let dy = 0;
      if (lastY < SCROLL_EDGE) dy = -Math.ceil(SCROLL_MAX * (1 - Math.max(0, lastY) / SCROLL_EDGE));
      else if (lastY > h - SCROLL_EDGE) dy = Math.ceil(SCROLL_MAX * (1 - Math.max(0, h - lastY) / SCROLL_EDGE));
      if (dy !== 0) { window.scrollBy(0, dy); update(); }
      scrollTimer.current = window.requestAnimationFrame(tick);
    };
    scrollTimer.current = window.requestAnimationFrame(tick);

    const onMove = (ev: PointerEvent): void => { lastY = ev.clientY; update(); };
    const finish = (commit: boolean): void => {
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onUp);
      handle.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey, true);
      stopScroll();
      setDrag(null);
      if (!commit || dropAt === null) return;
      const t = dropTarget(rows.current().rows.map((c) => c.id), card.id, drawn, dropAt);
      if (t !== null) void move(t.from, t.to);
    };
    const onUp = (): void => finish(true);
    const onCancel = (): void => finish(false);
    const onKey = (ev: KeyboardEvent): void => { if (ev.key === "Escape") { ev.stopPropagation(); finish(false); } };
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onUp);
    handle.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey, true);
  };

  return {
    busy, drag, move, moveToTop, moveToBottom, remove,
    handleProps: (card, i) => ({ onPointerDown: (e) => startDrag(card, e), onKeyDown: (e) => keyMove(i, e) }),
    onRowKeyDown: (i) => (e) => keyMove(i, e),
  };
}
