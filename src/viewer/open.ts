/**
 * IV-19a open.ts: opening and closing the plugin's image viewer, and its address (PLAN-GALLERY A22, IV-F01, IV-F02,
 * IV-F04, IV-F05; rows IV-001, IV-017, IV-018, IV-026). No drawing: the visible layer is a slot (host.tsx) that IV-19b
 * fills; this file holds the ONE viewer session of the page and writes its history entries and its address.
 *
 * RULES (binding):
 *  O1 The viewer's address is the OPENER's path AND ITS OWN QUERY plus `image=<id>&list=<token>` (IV-F01). The opener's
 *     query is read from Stash's router at the open (`image` and `list` removed) and kept for the whole session; a strip
 *     writes exactly it back. The viewer never pushes an address with another path.
 *  O2 A viewer opened by `openViewer` (a card, a cell) PUSHES one RT-01 entry: `overlays.push(onClose, { query })`,
 *     same path. The entry is pushed at once when no back() of RT-01 is pending, else after `whenSettled()` (IV-F05: the
 *     pending Back of a close finishes before the new entry is pushed). No viewer code calls window.history.
 *  O3 A viewer opened by the host from an address (a reload, Back from a Stash page, a pasted address) ADOPTS the
 *     current entry: it pushes nothing (IV-F02). Its close strips `image` and `list` through Stash's router
 *     (`replace(samePath + openerQuery)`), after RT-01 has popped the windows opened over it; a pop onto an entry without
 *     `image=` dismisses it without a back() (the host's call).
 *  O4 Paging: `settled(index, imageId)` rewrites BOTH `image=` and `list=` of the current entry from
 *     `listAt(list, index, imageId)` and `viewerQueryValues` (the token records the index and the id), through the
 *     router's replace inside `overlays.replaceCurrent` (no new entry; RT-01's marker kept). While a back is pending the
 *     rewrite waits for whenSettled. An unchanged address is not written again.
 *  O5 One viewer at a time: `open` while a viewer is open (phase "open") is refused (false). An open while the viewer is
 *     CLOSING cancels the close (IV-F05): the closing session is replaced by the new one at once.
 *  O6 Close: `close()` is the viewer's own close (X, Escape at the viewer's level, the first step of a link-out). A
 *     pushed viewer closes through its RT-01 handle (one back per entry, the windows over it included); a pushed viewer
 *     whose entry is still waiting (O2) pushes nothing. The session goes to phase "closing"; the layer runs its close
 *     flight and calls `closed(id)`, which ends the session. Back (RT-01's onClose) also moves it to "closing".
 *  O7 The flight: a card rectangle (`origin`) gives the card pop open; without one the plain 400 ms open and the plain
 *     240 ms close (IV-F02; VIEWER_OPEN_PLAIN_MS, VIEWER_CLOSE_PLAIN_MS). A host-opened viewer has no origin.
 *  O9 THE ADDRESS NAMES THE PHOTO ON SCREEN once RT-01 is settled (IV-F01, G18): a pop (Back, Forward, a window's close)
 *     can leave the viewer open on an entry whose `image=` is older; the host then calls `syncAddress`, which rewrites
 *     that entry (one replace, no new entry, the opener not re-mounted). A paging settle while a window is open rewrites
 *     the WINDOW's entry (the current one); the viewer's own entry underneath is rewritten by that Back.
 *     An adopted viewer that pages onto an image whose address cannot be written is dismissed (its own rewrite lands
 *     without `image=`); accepted, because Stash's image ids are decimal integers and the case needs an id of about
 *     49,000 characters.
 *  O10 AFTER A LINK-OUT NO ENTRY FROM THE LINK-OUT'S BASE ENTRY UP CARRIES `image=` (linkOut.ts): the viewer's entry, the
 *     windows over it and an adopted entry are popped or stripped first. An OLDER entry with `image=` (below an entry a
 *     reload left, or under a foreign push) is stripped when reached on a mounted screen and opens its own photo on a
 *     fresh mount (host.tsx H3).
 *  O8 Before the host is attached (no router, no RT-01) `open` refuses (false) and logs one line.
 *
 * Cost: O(size of the list reference) per open and per settle (one token encode); no timers here.
 */

import type { Unsubscribe } from "../core/api";
import type { AddressOverlayHistory } from "../core/history";
import type { OverlayHandle } from "../shell/api";
import type { ImageListRef, ImageListSort } from "./imageList";
import { VIEWER_QUERY_IMAGE, VIEWER_QUERY_LIST, listAt, parseImageList, viewerQueryValues } from "./imageList";

/** The plain open without a card rectangle (IV-F02, A22 item 2). */
export const VIEWER_OPEN_PLAIN_MS = 400;
/** The plain close of a viewer opened without a card rectangle (IV-F02). */
export const VIEWER_CLOSE_PLAIN_MS = 240;

/** A card's rectangle in viewport pixels (getBoundingClientRect), the source of the card pop open. */
export interface ViewerOrigin {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** Stash's router as the viewer uses it (react-router 5's history 4 object, `useHistory()`). Router paths. */
export interface ViewerRouter {
  readonly location: { readonly pathname: string; readonly search: string };
  push(path: string): void;
  replace(path: string): void;
  listen(listener: (location: { readonly pathname: string; readonly search: string }, action: string) => void): () => void;
}

export interface ViewerEnv {
  readonly router: ViewerRouter;
  readonly overlays: AddressOverlayHistory;
}

/** One opening of the viewer, as the layer draws it. A new object on every change; `id` is stable per opening. */
export interface ViewerSession {
  readonly id: number;
  /** The list at the opened position (`imageId` the opened image when known). */
  readonly list: ImageListRef;
  /** The card rectangle (card pop) or null (plain flights, O7). */
  readonly origin: ViewerOrigin | null;
  /** Opened in grid mode (a Feed gallery post set to Grid). */
  readonly grid: boolean;
  readonly flight: "card" | "plain";
  /** "pushed": opened by openViewer (has its RT-01 entry); "adopted": opened by the host from the address (O3). */
  readonly entry: "pushed" | "adopted";
  readonly phase: "open" | "closing";
  /** The opener's router path (the viewer never leaves it). */
  readonly pathname: string;
}

export interface ViewerController {
  current(): ViewerSession | null;
  /** True while a session is in phase "open". */
  isOpen(): boolean;
  subscribe(listener: (s: ViewerSession | null) => void): Unsubscribe;
  /** O2, O5, O7, O8. `list.imageId` is the id of the image at `index` when the caller knows it (an id list knows it
   *  from its ids); else the address gets `image=` on the layer's first `settled`. */
  open(list: ImageListRef, index: number, origin?: ViewerOrigin | null, grid?: boolean): boolean;
  /** O6 (and O3 for an adopted viewer). */
  close(): void;
  /** O4: the photo shown after paging settled (also once for the first photo when its id was not known at the open). */
  settled(index: number, imageId: string): void;
  /** IV-15: the layer moved between the single view and the grid (the grid flag rides in the address's list token, IV-001). With `at`
   *  the photo the view now stands on is written too (grid to single: the photo chosen; single to grid: the photo shown), so the two
   *  changes are ONE rewrite of the current entry (no new entry, RT-01's marker kept). Ignored when the viewer is not open. */
  setGrid(grid: boolean, at?: { readonly index: number; readonly imageId: string }): void;
  /** Owner 2026-11-19 (item 5): the list was put in another order (the Sort window, the remembered pick): the session's list takes the
   *  new sort and starts at the first photo again. The address is not written here: the photo the view lands on (`settled`, `setGrid`)
   *  writes it, under the new sort, so an adopted viewer never loses its `image=`. Ignored when the viewer is not open. */
  setSort(sort: ImageListSort): void;
  /** The layer's close flight ended: the session ends (ignored for another or an older session). */
  closed(sessionId: number): void;
  /** G18 (host only, rule H2): the router's entry carries `image=` `routerImage`. When it names another photo than the
   *  one shown, the address is rewritten to the photo shown (replace of the current entry through RT-01's
   *  replaceCurrent, no new entry); once, then the address agrees. No-op when the viewer is not open, its entry is not
   *  pushed yet, or the entry already names the photo shown. */
  syncAddress(routerImage: string | null): void;
  /** The router and RT-01 of the attached host, or null. */
  env(): ViewerEnv | null;
  // ---- host only (host.tsx) ----
  /** The host attaches Stash's router and RT-01; returns the detach. A second attach replaces the first. */
  attach(env: ViewerEnv): () => void;
  /** O3: open over the current entry without pushing; writes the canonical address (replace) when it differs. */
  adopt(list: ImageListRef): boolean;
  /** Close without a back() and without a strip (a pop onto an entry without `image=`, the screen was left). */
  dismiss(): void;
}

function keyOf(part: string): string {
  const k = part.split("=")[0];
  try {
    return decodeURIComponent(k.replace(/\+/g, " "));
  } catch {
    return k;
  }
}

/** The opener's own query: `search` without `image` and `list` ("" or "?..."). The other parts are kept as written
 *  (not re-encoded), so a strip gives back the opener's address byte for byte. */
export function openerQuery(search: string): string {
  const raw = search.startsWith("?") ? search.slice(1) : search;
  const kept = raw.split("&").filter((p) => p !== "" && keyOf(p) !== VIEWER_QUERY_IMAGE && keyOf(p) !== VIEWER_QUERY_LIST);
  return kept.length ? "?" + kept.join("&") : "";
}

/** The viewer's query: the opener's own query (as written) with `image` and `list` added last (or the opener's alone
 *  without values). */
export function viewerQuery(opener: string, values: { readonly image: string; readonly list: string } | null): string {
  const base = openerQuery(opener);
  if (!values) return base;
  const add = (values.image === "" ? "" : VIEWER_QUERY_IMAGE + "=" + encodeURIComponent(values.image) + "&") + VIEWER_QUERY_LIST + "=" +
    encodeURIComponent(values.list);
  return (base ? base + "&" : "?") + add;
}

/** True when the query is a viewer address: a non-empty `image=`, or the `list=` token alone of a theater (grid) opened on a gallery before
 *  its first photo's id was known (what the viewer writes at that open, so Back then Forward can reopen it). */
export function hasViewerImage(search: string): boolean {
  const p = new URLSearchParams(search);
  const v = p.get(VIEWER_QUERY_IMAGE);
  if (v !== null && v.length > 0) return true;
  const l = parseImageList(p.get(VIEWER_QUERY_LIST));
  return l !== null && l.grid && l.imageId === null && l.galleryId !== null;
}

interface Live {
  session: ViewerSession;
  /** The list at the photo shown (moves with `settled`). */
  shown: ImageListRef;
  /** The opener's own query (O1). */
  opener: string;
  /** Pushed viewer: its RT-01 handle once the entry is pushed. */
  handle: OverlayHandle | null;
  /** RT-01 depth when an adopted viewer opened: the windows above it are its own. */
  baseDepth: number;
  /** The query last written to the address by this session. */
  written: string | null;
  /** A rewrite is waiting for whenSettled. */
  rewriteWaiting: boolean;
  /** The list as written to the address while the shown photo's id was still unknown when the sort changed (setSort resets `shown` to
   *  index 0): the address keeps this token until the id lands. */
  pendingBase: ImageListRef | null;
  returnFocus: HTMLElement | null;
}

function idAt(list: ImageListRef, index: number): string | null {
  if (list.ids !== null) return list.ids[index] ?? null;
  // A gallery list: the caller's `imageId` names the image at `list.index` only; for another index it is not known (G19).
  return list.index === index ? list.imageId : null;
}

function activeElement(): HTMLElement | null {
  try {
    if (typeof document === "undefined") return null;
    const a = document.activeElement;
    return a && a !== document.body ? (a as HTMLElement) : null;
  } catch {
    return null;
  }
}

export function createViewerController(): ViewerController {
  let env: ViewerEnv | null = null;
  let live: Live | null = null;
  let nextId = 1;
  const listeners = new Set<(s: ViewerSession | null) => void>();

  function emit(): void {
    const s = live ? live.session : null;
    for (const l of Array.from(listeners)) {
      try {
        l(s);
      } catch (e) {
        console.error("[toasty] viewer listener failed", e);
      }
    }
  }

  function toClosing(l: Live): void {
    if (live !== l || l.session.phase === "closing") return;
    l.session = { ...l.session, phase: "closing" };
    emit();
  }

  function pushEntry(l: Live): void {
    if (!env || live !== l || l.session.phase !== "open" || l.handle) return;
    const query = viewerQuery(l.opener, viewerQueryValues(l.shown));
    l.written = query;
    l.handle = env.overlays.push(() => toClosing(l), { query, returnFocus: l.returnFocus });
  }

  /** O4 / O3: write `query` on the current entry through the router's replace, keeping RT-01's marker. */
  function writeAddress(l: Live, query: string): void {
    if (!env || live !== l) return;
    const e = env;
    if (l.written === query) return;
    if (e.overlays.pending()) {
      if (l.rewriteWaiting) return;
      l.rewriteWaiting = true;
      void e.overlays.whenSettled().then(() => {
        l.rewriteWaiting = false;
        if (live !== l || l.session.phase !== "open") return;
        writeAddress(l, currentQuery(l));
      });
      return;
    }
    // Only on the opener's own path: if the router is elsewhere, this session is not the page's any more.
    if (e.router.location.pathname !== l.session.pathname) return;
    if (e.overlays.replaceCurrent(() => e.router.replace(l.session.pathname + query))) l.written = query;
  }

  function currentQuery(l: Live): string {
    // While the photo's position is still being located the address keeps the token as written, not the pending order.
    const s = l.shown.imageId === null && l.pendingBase ? { ...l.pendingBase, grid: l.shown.grid } : l.shown;
    return viewerQuery(l.opener, viewerQueryValues(s));
  }

  /** O3: strip `image` and `list` of an adopted viewer's entry, once RT-01's backs are done. */
  function stripAdopted(l: Live): void {
    if (!env) return;
    const e = env;
    const run = (): void => {
      if (e.overlays.pending()) {
        void e.overlays.whenSettled().then(run);
        return;
      }
      const loc = e.router.location;
      if (loc.pathname !== l.session.pathname || !hasViewerImage(loc.search)) return;
      const opener = openerQuery(loc.search);
      if (!e.overlays.replaceCurrent(() => e.router.replace(l.session.pathname + opener))) void e.overlays.whenSettled().then(run);
    };
    run();
  }

  const controller: ViewerController = {
    current() {
      return live ? live.session : null;
    },
    isOpen() {
      return !!live && live.session.phase === "open";
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    open(list, index, origin, grid) {
      if (!env) {
        console.warn("[toasty] the image viewer is not ready (no host attached)");
        return false;
      }
      if (live && live.session.phase === "open") return false;
      if (!Number.isSafeInteger(index) || index < 0) return false;
      const e = env;
      let ref = listAt(list, index, idAt(list, index));
      if (grid !== undefined) ref = { ...ref, grid };
      const pathname = e.router.location.pathname;
      const l: Live = {
        session: {
          id: nextId++, list: ref, origin: origin ?? null, grid: ref.grid, flight: origin ? "card" : "plain",
          entry: "pushed", phase: "open", pathname,
        },
        shown: ref,
        opener: openerQuery(e.router.location.search),
        handle: null,
        baseDepth: 0,
        written: null,
        rewriteWaiting: false,
        pendingBase: null,
        returnFocus: activeElement(),
      };
      // O5: a closing session is replaced (its close is cancelled; its RT-01 backs still run first, O2).
      live = l;
      emit();
      if (!e.overlays.pending()) pushEntry(l);
      else void e.overlays.whenSettled().then(() => pushEntry(l));
      return true;
    },
    close() {
      const l = live;
      if (!l || l.session.phase !== "open") return;
      if (l.session.entry === "pushed") {
        toClosing(l);
        if (l.handle) l.handle.close();
        return;
      }
      // Adopted (O3): the windows opened over it first (RT-01, one back each), then the strip through the router.
      toClosing(l);
      if (env) {
        while (env.overlays.depth() > l.baseDepth) {
          if (!env.overlays.closeTop()) break;
        }
      }
      stripAdopted(l);
    },
    settled(index, imageId) {
      const l = live;
      if (!l || l.session.phase !== "open" || !Number.isSafeInteger(index) || index < 0 || !imageId) return;
      // The grid flag is the view's (setGrid moves it); the session's list keeps the mode the viewer opened in, so taking it here wrote
      // gr:true over a photo opened from the grid, and a reload came back to the grid instead of the photo the address names.
      l.shown = { ...listAt(l.session.list, index, imageId), grid: l.shown.grid };
      // A pushed entry still waiting (O2) takes the newest values when it is pushed.
      if (l.session.entry === "pushed" && !l.handle) return;
      writeAddress(l, currentQuery(l));
    },
    setGrid(grid, at) {
      const l = live;
      if (!l || l.session.phase !== "open") return;
      l.shown = at !== undefined && Number.isSafeInteger(at.index) && at.index >= 0 && at.imageId ? { ...listAt(l.shown, at.index, at.imageId), grid } : { ...l.shown, grid };
      if (l.session.entry === "pushed" && !l.handle) return; // its entry is not pushed yet: it takes the newest values when it is pushed
      writeAddress(l, currentQuery(l));
    },
    setSort(sort) {
      const l = live;
      if (!l || l.session.phase !== "open") return;
      l.pendingBase = l.shown.imageId === null ? l.pendingBase ?? l.shown : null;
      l.session = { ...l.session, list: { ...l.session.list, sort, index: 0, imageId: null } };
      l.shown = { ...l.shown, sort, index: 0, imageId: null };
      emit();
    },
    closed(sessionId) {
      if (!live || live.session.id !== sessionId || live.session.phase !== "closing") return;
      live = null;
      emit();
    },
    syncAddress(routerImage) {
      const l = live;
      if (!env || !l || l.session.phase !== "open") return;
      if (l.shown.imageId === null && viewerQueryValues(l.shown) === null) return; // no id and not a token-only theater: nothing to write
      if (l.session.entry === "pushed" && !l.handle) return; // its entry is not pushed yet: it takes the newest values then
      // A token-only theater (no id yet) names null too: it counts as agreeing only while the router's address still is a viewer address.
      if (routerImage === l.shown.imageId && (routerImage !== null || hasViewerImage(env.router.location.search))) return;
      l.written = null; // what was written no longer stands on the current entry (a pop moved to another one)
      l.opener = openerQuery(env.router.location.search); // the entry the router is on is the opener's now (Stash may have rewritten its query, host.tsx H6)
      writeAddress(l, currentQuery(l));
    },
    env() {
      return env;
    },
    attach(next) {
      env = next;
      return () => {
        if (env === next) env = null;
      };
    },
    adopt(list) {
      if (!env || (live && live.session.phase === "open")) return false;
      const e = env;
      const pathname = e.router.location.pathname;
      const search = e.router.location.search;
      const l: Live = {
        session: {
          id: nextId++, list, origin: null, grid: list.grid, flight: "plain", entry: "adopted", phase: "open", pathname,
        },
        shown: list,
        opener: openerQuery(search),
        handle: null,
        baseDepth: e.overlays.depth(),
        written: search,
        rewriteWaiting: false,
        pendingBase: null,
        returnFocus: null,
      };
      live = l;
      emit();
      // The address names this list exactly (a rejected token was replaced by the host's list): canonical form.
      if (list.imageId !== null) writeAddress(l, currentQuery(l));
      return true;
    },
    dismiss() {
      const l = live;
      if (!l || l.session.phase !== "open") return;
      toClosing(l);
    },
  };
  return controller;
}

let shared: ViewerController | null = null;
/** The one viewer of this page load (the host, the openers and the link-outs share it). */
export function viewerController(): ViewerController {
  if (!shared) shared = createViewerController();
  return shared;
}

/** Open the plugin's image viewer (O2, O5, O7, O8): image `index` of `list`, from the card rectangle `origin` (the card
 *  pop) or without one (the plain 400 ms open), in grid mode when `grid` is true. False when refused. */
export function openViewer(list: ImageListRef, index: number, origin?: ViewerOrigin | null, grid?: boolean): boolean {
  return viewerController().open(list, index, origin, grid);
}
