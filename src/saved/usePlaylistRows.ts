/**
 * The state of one playlist page: the playlist as the layout holds it, its videos in playlist order (paged 40 at a time, the app's
 * state/playlist_page.dart:101) and the phase. Rows change locally for a move or a remove (P7b) through `setRows`; `reload` reads page 1 again.
 * A read is cancelled by a newer one (a counter), and nothing is set after `dispose`.
 */
import * as React from "react";
import type { SceneCardFields } from "../core/contract";
import type { ToastyError } from "../core/api";
import { PLAYLIST_PAGE_SIZE, scenesOf } from "../playlists/layout";
import type { PlaylistActions } from "../playlists/actions";
import type { PlaylistInfo } from "../playlists/types";

export type RowsPhase = "loading" | "ready" | "error" | "missing";

export interface PlaylistRowsState {
  readonly phase: RowsPhase;
  readonly list: PlaylistInfo | null;
  readonly rows: ReadonlyArray<SceneCardFields>;
  /** The playlist's size as the server last said. */
  readonly count: number;
  readonly loadingMore: boolean;
  readonly moreFailed: boolean;
  readonly error: ToastyError | null;
  /** Rows that were just removed and are still closing (TRANSITIONS.md L1), in display order; each sits before the real row `beforeId` (null = at the end). Part of the same state as the rows, so a remove changes both in ONE render and no ghost is ever moved in the DOM (a moved node restarts its animation). */
  readonly ghosts: ReadonlyArray<RowGhost>;
}

export interface PlaylistRows extends PlaylistRowsState {
  reload(): void;
  loadMore(): void;
  /** Replaces the rows (an optimistic move or remove) and, when given, the count. */
  setRows(rows: ReadonlyArray<SceneCardFields>, count?: number, ghost?: RowGhost): void;
  /** True when every video of the playlist is in `rows`. */
  readonly complete: boolean;
  /** The state right now (a callback that outlives a render reads it here, not from a stale closure). */
  current(): PlaylistRowsState;
  dropGhost(id: string): void;
  /** Ids of rows that were just put back and are opening (Undo). */
  readonly entering: ReadonlySet<string>;
  markEntering(id: string): void;
  clearEntering(id: string): void;
  /** Reads every page that is not loaded yet (before a move that needs the whole list); the rows then, or null when a read failed. */
  loadAll(): Promise<ReadonlyArray<SceneCardFields> | null>;
}

/** A removed row that is still closing: drawn from `card` only, never a row of the list. */
export interface RowGhost { readonly card: SceneCardFields; readonly beforeId: string | null; readonly height: number }

/** A closing ghost that never got its animationend (hidden tab, no styles) is dropped after this long. */
const GHOST_MAX_MS = 2000;

/** `g` plus a new ghost: ghosts that sat before its row now sit before its next real row, ahead of it (two removals in a row close side by side). */
function withGhost(g: ReadonlyArray<RowGhost>, n: RowGhost): ReadonlyArray<RowGhost> {
  const card = n.card, beforeId = n.beforeId;
  const moved = g.map((x) => (x.beforeId === card.id ? { ...x, beforeId } : x));
  let at = -1;
  for (let k = 0; k < g.length; k++) if (g[k].beforeId === card.id) at = k;
  if (at >= 0) at += 1;
  else { at = moved.findIndex((x) => x.beforeId === beforeId); if (at < 0) at = moved.length; }
  const out = moved.slice();
  out.splice(at, 0, n);
  return out;
}

const INITIAL: PlaylistRowsState = { phase: "loading", list: null, rows: [], count: 0, loadingMore: false, moreFailed: false, error: null, ghosts: [] };

export function usePlaylistRows(actions: PlaylistActions, gql: Parameters<typeof scenesOf>[0], listId: string): PlaylistRows {
  const [st, setSt] = React.useState<PlaylistRowsState>(INITIAL);
  const [entering, setEntering] = React.useState<ReadonlySet<string>>(() => new Set<string>());
  const gen = React.useRef(0);
  const timers = React.useRef(new Set<number>());
  React.useEffect(() => { const t = timers.current; return () => { for (const id of t) window.clearTimeout(id); t.clear(); }; }, []);
  const later = React.useCallback((fn: () => void): void => {
    const id = window.setTimeout(() => { timers.current.delete(id); fn(); }, GHOST_MAX_MS);
    timers.current.add(id);
  }, []);
  const ref = React.useRef(st);
  ref.current = st;

  const reload = React.useCallback((): void => {
    const my = ++gen.current;
    setEntering(new Set<string>());
    setSt({ ...INITIAL });
    void (async () => {
      const lay = await actions.freshLayout();
      if (my !== gen.current) return;
      if (!lay.ok) { setSt({ ...INITIAL, phase: "error", error: lay.error }); return; }
      const list = lay.value.playlists.find((p) => p.id === listId) ?? null;
      if (list === null) { setSt({ ...INITIAL, phase: "missing" }); return; }
      const page = await scenesOf(gql, listId, 1, PLAYLIST_PAGE_SIZE);
      if (my !== gen.current) return;
      if (!page.ok) { setSt({ ...INITIAL, phase: "error", list, error: page.error }); return; }
      setSt({ ...INITIAL, phase: "ready", list, rows: page.value.scenes, count: page.value.count });
    })();
  }, [actions, gql, listId]);

  React.useEffect(() => {
    reload();
    return () => { gen.current++; };
  }, [reload]);

  const loadMore = React.useCallback((): void => {
    const cur = ref.current;
    if (cur.phase !== "ready" || cur.loadingMore || cur.rows.length >= cur.count) return;
    const my = gen.current;
    const page = Math.floor(cur.rows.length / PLAYLIST_PAGE_SIZE) + 1;
    setSt((s) => ({ ...s, loadingMore: true, moreFailed: false }));
    void scenesOf(gql, listId, page, PLAYLIST_PAGE_SIZE).then((r) => {
      if (my !== gen.current) return;
      setSt((s) => {
        if (!r.ok) return { ...s, loadingMore: false, moreFailed: true };
        const have = new Set(s.rows.map((x) => x.id));
        return { ...s, loadingMore: false, rows: [...s.rows, ...r.value.scenes.filter((x) => !have.has(x.id))], count: r.value.count };
      });
    });
  }, [gql, listId]);

  const dropGhost = React.useCallback((id: string): void => { setSt((s) => (s.ghosts.some((x) => x.card.id === id) ? { ...s, ghosts: s.ghosts.filter((x) => x.card.id !== id) } : s)); }, []);
  const setRows = React.useCallback((rows: ReadonlyArray<SceneCardFields>, count?: number, ghost?: RowGhost): void => {
    ref.current = { ...ref.current, rows, count: count ?? ref.current.count };
    setSt((s) => ({ ...s, rows, count: count ?? s.count, ghosts: ghost === undefined ? s.ghosts : withGhost(s.ghosts, ghost) }));
    if (ghost !== undefined) later(() => dropGhost(ghost.card.id));
  }, [later, dropGhost]);

  const clearEntering = React.useCallback((id: string): void => { setEntering((s) => { if (!s.has(id)) return s; const n = new Set(s); n.delete(id); return n; }); }, []);
  const markEntering = React.useCallback((id: string): void => {
    dropGhost(id); // an Undo while the row is still closing: the real row takes its place
    setEntering((s) => { const n = new Set(s); n.add(id); return n; });
    later(() => clearEntering(id));
  }, [dropGhost, clearEntering, later]);

  const current = React.useCallback((): PlaylistRowsState => ref.current, []);
  const loadAll = React.useCallback(async (): Promise<ReadonlyArray<SceneCardFields> | null> => {
    const my = gen.current;
    let rows = ref.current.rows;
    let count = ref.current.count;
    while (rows.length < count) {
      const page = await scenesOf(gql, listId, Math.floor(rows.length / PLAYLIST_PAGE_SIZE) + 1, PLAYLIST_PAGE_SIZE);
      if (my !== gen.current || !page.ok) return null;
      const have = new Set(rows.map((x) => x.id));
      const add = page.value.scenes.filter((x) => !have.has(x.id));
      count = page.value.count;
      if (add.length === 0) break;
      rows = [...rows, ...add];
    }
    ref.current = { ...ref.current, rows, count };
    setSt((s) => ({ ...s, rows, count }));
    return rows;
  }, [gql, listId]);

  return { ...st, reload, loadMore, setRows, complete: st.rows.length >= st.count, current, loadAll, dropGhost, entering, markEntering, clearEntering };
}
