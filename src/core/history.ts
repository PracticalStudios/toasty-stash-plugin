/**
 * RT-01: one browser-history entry per overlay (rule B-BACK, SH5 of src/shell/api.ts).
 *
 * How it works with Stash's own router (react-router 5 / history 4, which Stash owns):
 *  - The only history calls made are `history.pushState(state, "")` (no address: the current one stays), `history.back()`,
 *    and, to neutralize a dead marker, `history.replaceState(state, "")` on the CURRENT entry with the same address.
 *    Never `history.go(n)`, never a push with another PATH (only `push(onClose, { query })` changes the address, and only
 *    its query: below), never a call while the user is on a Stash page.
 *  - The pushed state is a copy of the current state (so react-router's `key` and `state` are kept) plus one property,
 *    `toastyOverlay`. history 4 reads only `key` and `state` from an entry, so on a pop onto one of our entries the Router
 *    sets a location equal to the page's own; nothing remounts.
 *  - Stash's router pushing or replacing an address is invisible to us (pushState raises no event). So every entry is
 *    stamped with a random per-page-load id, an overlay id and its depth, and before each action we compare the current
 *    entry with our top overlay (`reconcile`): if they differ the user was taken elsewhere, the abandoned overlays are
 *    dropped (their onClose runs, `back()` is NOT called) and nothing of ours is touched on the page the user is on.
 *  - Entries cannot be removed. A closed overlay's entry stays in the forward list; it is never reopened: arriving on a
 *    marker that is not a live overlay only strips the marker (replaceState of the same address), leaving a plain
 *    duplicate entry; when overlays are still open, a Forward onto such an entry is undone with one back() instead. A reload keeps the marker in `history.state`; it carries another page-load id and is stripped at start.
 *  - Closing by code (X, click outside, a choice, Escape) calls `history.back()` once per popped entry, one at a time
 *    (each next call waits for the previous popstate), and a push made in the same tick waits until they finished.
 *
 * Additions of IV-19a (PLAN-GALLERY IV-F01, IV-F02; the image viewer's address):
 *  - THE VIEWER NEVER PUSHES AN ADDRESS WITH ANOTHER PATH. Every history entry the viewer and the windows it opens push
 *    (the viewer itself, the details overlay, More, Rotate, Sort, Grid options, the colour filter, the picker) keeps the
 *    OPENER's path AND ITS OWN QUERY (Home `chip`, Feed `mode`, `sort`, `filter`, the gallery page's sort), with
 *    `image=<id>&list=<token>` added; a strip removes only those two keys. Screens that read their query ignore `image`
 *    and `list`. Paging rewrites `image=` (and `list=`, whose token records the index and the id) of the current entry
 *    on settle (router `replace`, same path, no new entry), so a reload reopens the photo shown. With history 4 every
 *    pop then matches the opener's own route and nothing remounts. The viewer's own entry is an RT-01 entry; no viewer
 *    code calls window.history.
 *  - `push(onClose, { query })` pushes the entry with the SAME path and the given query ("" or "?..."); anything else
 *    (a path, a full address, a hash) is refused with a throw and nothing is pushed. A plain `push(onClose)` keeps the
 *    current address as before, so a window opened over the viewer keeps the viewer's address. A port without `pushAt`
 *    (a test fake) keeps the address.
 *  - `whenSettled(): Promise<void>` resolves when no back() of RT-01 is pending (at once when none is; after the last
 *    pending back's popstate otherwise, after the pushes that waited for it). `subscribe(depth)` fires BEFORE the backs
 *    run, so it is not that signal. Waiters resolve in the order they asked. `pending()` says whether a back is pending.
 *  - `replaceCurrent(replace)`: Stash's router `replace` of the current entry (same path) writes a new state and drops
 *    RT-01's marker, which the next reconcile would read as "the user was taken elsewhere". So every router replace
 *    made while an overlay may be open (a paging rewrite, an address strip) runs through it: it answers false, and does
 *    NOT run `replace`, ONLY while a back is pending (wait for whenSettled and try again); otherwise it runs `replace`
 *    and puts the top overlay's marker back on the current entry (replaceState of the same address) and answers true.
 *    It does not ask whether the current entry is RT-01's: an adopted viewer has no RT-01 entry and still needs its
 *    rewrites and its strip, and a strip of a stale entry has no live overlay.
 *  - A SCREEN'S OWN router `replace` WHILE A VIEWER (or any overlay) IS OPEN MUST GO THROUGH `replaceCurrent`. A bare
 *    router replace drops the marker of the current entry; the next reconcile then reads it as "the user was taken
 *    elsewhere" and closes every open overlay (the viewer included) without a back(). The screens are suspended while
 *    the viewer covers them (IV-F08), so this only binds a screen that must rewrite its own address in that time.
 *  - The photo on screen and the address agree once RT-01 is settled (IV-F01): after any Back, Forward, paging settle or
 *    window close, the host (host.tsx, rule H2) has the viewer rewrite the current entry when its `image=` names another
 *    photo than the one shown.
 *  - whenSettled() cannot wait for ever: if a back() of ours raises no popstate within HISTORY_BACK_TIMEOUT_MS (the page
 *    is being left, a browser drops it) the history is settled exactly as if the last pop had arrived: pending is
 *    cleared, the pushes queued meanwhile run once, in order (never dropped: no reconcile runs before them), and the
 *    waiters resolve after them. Pop at 500 ms: handlePop disarms the timer, nothing runs at 1000 ms. Pop LATE (after
 *    the give-up): `expected` is 0, so it is read as a user Back to the entry it lands on, by the usual rule: no back()
 *    is called, nothing is popped twice, and only overlays above that entry are closed (onClose once). That can close an
 *    overlay pushed after the give-up, which is correct: the browser really is on an older entry, so the stack must match it.
 *  - One SHELL-LEVEL host (src/viewer/host.tsx, not each screen) watches the router's `location.search` for `image=`.
 *    While a viewer is open the host ignores every change of `image=`; it acts only when no viewer is open: on a fresh
 *    mount it opens, on a mounted screen it strips. On a fresh mount of any plugin screen (reload, Back from a Stash
 *    page, a pasted address) it opens the viewer over that screen AFTER the screen's own list restore with the plain
 *    400 ms open and, on close, the plain 240 ms close. A host-opened viewer adopts the current entry: it pushes nothing;
 *    X and Escape strip the query (through the router); a pop onto an entry without `image=` closes it without a
 *    back(); a pop onto an entry that still has `image=` (an old nested window's) keeps it open, and RT-01 strips that
 *    entry's old marker as it already does. The host acts only when the path is a plugin screen (`matchRoute` not null,
 *    and `/` only while the front page draws Home). Forward after a close lands on a stale `?image=` entry of a mounted
 *    screen: the host strips the query and shows no layer (nothing remounts); only a fresh mount reopens. Every address
 *    strip (Forward onto a stale entry, the close of a host-opened viewer, a paging rewrite) uses Stash's router
 *    `history.replace(samePath + query)`, so the router's location and window.location agree; same route, so nothing
 *    remounts. Link-outs: `close(); await whenSettled(); router.push(target)`.
 */

import type { Unsubscribe } from "../core/api";
import type { HistoryPort, OverlayHandle, OverlayHistory } from "../shell/api";

const MARK = "toastyOverlay";

/** G22: longest wait for the popstate of a back() of ours before the pending count is given up (see the rule above). */
export const HISTORY_BACK_TIMEOUT_MS = 1000;

/** Options of the address-aware push (IV-19a). `query`: the new entry's query ("" or "?..."), same path. */
export interface AddressPushOptions {
  readonly returnFocus?: HTMLElement | null;
  readonly query?: string;
}

/** RT-01 with the additions of IV-19a (rules above). createOverlayHistory returns this; OverlayHistory stays its view. */
export interface AddressOverlayHistory extends OverlayHistory {
  push(onClose: () => void, opts?: AddressPushOptions): OverlayHandle;
  /** Resolved when no back() of RT-01 is pending. */
  whenSettled(): Promise<void>;
  /** True while a back() of RT-01 is pending (whenSettled would wait). */
  pending(): boolean;
  /** Runs Stash's router replace of the current entry (same path) and keeps RT-01's marker on it; false (and `replace`
   *  not run) while a back is pending. */
  replaceCurrent(replace: () => void): boolean;
}

/** The address additions of an OverlayHistory, or null when it is not RT-01's (a test double of the plain interface). */
export function addressHistoryOf(h: OverlayHistory | null | undefined): AddressOverlayHistory | null {
  const a = h as Partial<AddressOverlayHistory> | null | undefined;
  return a && typeof a.whenSettled === "function" && typeof a.replaceCurrent === "function" &&
    typeof a.pending === "function" ? (a as AddressOverlayHistory) : null;
}

/** The query an address push may carry: "" or "?..." without a hash. Anything else names another address: refused. */
function checkQuery(query: unknown): string {
  if (typeof query !== "string" || (query !== "" && (query[0] !== "?" || query.includes("#")))) {
    throw new Error("RT-01 push: only a query of the same path (\"\" or \"?...\") is allowed; another path is refused");
  }
  return query;
}

interface Mark {
  readonly sid: string;
  readonly id: number;
  readonly n: number;
}

/** What the browser port adds to HistoryPort; a test fake may leave both out (then foreign moves are not detected). */
export interface OverlayHistoryPort extends HistoryPort {
  /** The state of the current history entry. */
  current?(): unknown;
  /** Remove the overlay marker from the current entry (same address, same other state). */
  unmark?(): void;
  /** IV-19a: push `state` (merged over the current state) at the SAME path with the query `search` ("" or "?..."). */
  pushAt?(state: unknown, search: string): void;
  /** IV-19a: merge `state` into the current entry's state (same address): puts a marker back after a router replace. */
  mark?(state: unknown): void;
  /** While an overlay is open the browser must not restore a scroll place when a pop lands on the page's entry (Chromium restores the entry's
   *  OLD place on the history.back() that closes a Dialog: the page jumped from 0 to 300). true: the current entry (and the entries pushed
   *  from it) keep the page where it is; false: the browser's own setting comes back, so a later Back to this entry restores as before. */
  scrollManual?(on: boolean): void;
  /** The page was loaded onto an entry that still carries an overlay marker of a former page (a reload with an overlay open): that page had set "manual" and
   *  the entry kept it; the browser's default "auto" comes back. */
  scrollReset?(): void;
}

function getMark(state: unknown): Mark | null {
  if (!state || typeof state !== "object") return null;
  const m = (state as Record<string, unknown>)[MARK];
  if (!m || typeof m !== "object") return null;
  const r = m as Record<string, unknown>;
  if (typeof r.sid === "string" && typeof r.id === "number" && typeof r.n === "number") {
    return { sid: r.sid, id: r.id, n: r.n };
  }
  return null;
}

/** window.history as an OverlayHistoryPort. */
export function createBrowserHistoryPort(win: Window = window): OverlayHistoryPort {
  // The setting belongs to the history ENTRY: an overlay that ends on another entry (a route change under it, a Back past it, a Forward onto its dead
  // entry) left the entry it had set to "manual" for good. `was` is the browser's own value, kept for the page's life: every time an overlay is not open
  // and the entry we land on reads "manual", the browser's value comes back.
  let was: ScrollRestoration | null = null;
  return {
    scrollManual(on) {
      try {
        const cur = win.history.scrollRestoration;
        if (on) {
          if (cur !== "manual") was = cur;
          win.history.scrollRestoration = "manual";
        } else if (was !== null && cur === "manual") {
          win.history.scrollRestoration = was;
        }
      } catch { /* a browser without the setting restores as it does */ }
    },
    scrollReset() {
      try {
        if (win.history.scrollRestoration === "manual") win.history.scrollRestoration = "auto";
      } catch { /* a browser without the setting restores as it does */ }
    },
    push(state) {
      const cur = win.history.state;
      const base = cur && typeof cur === "object" ? (cur as object) : {};
      win.history.pushState({ ...base, ...(state as object) }, "");
    },
    back() {
      win.history.back();
    },
    onPop(listener) {
      const f = (e: PopStateEvent) => listener(e.state);
      win.addEventListener("popstate", f);
      return () => win.removeEventListener("popstate", f);
    },
    current() {
      return win.history.state;
    },
    unmark() {
      const cur = win.history.state;
      if (cur && typeof cur === "object" && MARK in cur) {
        const rest: Record<string, unknown> = { ...(cur as Record<string, unknown>) };
        delete rest[MARK];
        win.history.replaceState(Object.keys(rest).length ? rest : null, "");
      }
    },
    pushAt(state, search) {
      const cur = win.history.state;
      const base = cur && typeof cur === "object" ? (cur as object) : {};
      const loc = win.location;
      win.history.pushState({ ...base, ...(state as object) }, "", loc.pathname + checkQuery(search) + loc.hash);
    },
    mark(state) {
      const cur = win.history.state;
      const base = cur && typeof cur === "object" ? (cur as object) : {};
      win.history.replaceState({ ...base, ...(state as object) }, "");
    },
  };
}

interface Entry {
  readonly id: number;
  readonly onClose: () => void;
  readonly focus: HTMLElement | null;
  open: boolean;
  pushed: boolean;
  /** IV-19a: the query of an address push (same path), or null for a plain push (address kept). */
  readonly search: string | null;
}

export function createOverlayHistory(history: HistoryPort): AddressOverlayHistory {
  const port = history as OverlayHistoryPort;
  const sid = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const stack: Entry[] = [];
  const listeners = new Set<(depth: number) => void>();
  let nextId = 1;
  /** Pops we caused ourselves and must ignore (one per back() call still to come). */
  let expected = 0;
  /** IV-19a whenSettled(): resolved, in the order they asked, when `expected` is back to 0. */
  let settledWaiters: Array<() => void> = [];
  /** G22: the timer that gives up a back() whose popstate never comes (armed while `expected` > 0). */
  let watchdog: ReturnType<typeof setTimeout> | null = null;

  function disarm(): void {
    if (watchdog !== null) {
      clearTimeout(watchdog);
      watchdog = null;
    }
  }

  function arm(): void {
    disarm();
    watchdog = setTimeout(() => {
      watchdog = null;
      if (expected === 0) return;
      // G22 rule: settled exactly as if the pop had arrived (handlePop's last-pop branch): no reconcile here, because the
      // top entry may be a queued, unpushed one and reconcile would drop it; the next action's reconcile still runs.
      expected = 0;
      flush();
      scrollAuto();
      resolveSettled();
    }, HISTORY_BACK_TIMEOUT_MS);
    // Never keep a node process (a test run) alive for this timer.
    const t = watchdog as unknown as { unref?: () => void };
    if (t && typeof t.unref === "function") t.unref();
  }

  function resolveSettled(): void {
    if (expected > 0 || !settledWaiters.length) return;
    const ws = settledWaiters;
    settledWaiters = [];
    for (const w of ws) w();
  }

  function notify(): void {
    const d = stack.length;
    for (const l of Array.from(listeners)) {
      try {
        l(d);
      } catch (e) {
        console.error("[toasty] history listener failed", e);
      }
    }
  }

  /** No overlay is open and no back() is pending: the browser restores places by itself again. */
  function scrollAuto(): void {
    if (!stack.length && expected === 0 && port.scrollManual) port.scrollManual(false);
  }

  function pushEntry(e: Entry): void {
    if (port.scrollManual) port.scrollManual(true);
    const mark = { [MARK]: { sid, id: e.id, n: stack.indexOf(e) + 1 } };
    if (e.search !== null && port.pushAt) port.pushAt(mark, e.search);
    else port.push(mark);
    e.pushed = true;
  }

  function flush(): void {
    for (const e of stack) if (!e.pushed) pushEntry(e);
  }

  function returnFocus(el: HTMLElement | null): void {
    try {
      if (el && el.isConnected) el.focus({ preventScroll: true });
    } catch {
      /* focus is a courtesy; never throw into history handling */
    }
  }

  /** Remove stack[index..] (top first for onClose). `skip`: that entry's onClose is not called (its own close()). */
  function removeFrom(index: number, opts: { skip?: Entry; focus: boolean }): number {
    const removed = stack.splice(index);
    for (const e of removed) e.open = false;
    notify();
    for (let i = removed.length - 1; i >= 0; i--) {
      const e = removed[i];
      if (e === opts.skip) continue;
      try {
        e.onClose();
      } catch (err) {
        console.error("[toasty] overlay onClose failed", err);
      }
    }
    if (opts.focus && removed.length) returnFocus(removed[0].focus);
    return removed.filter((e) => e.pushed).length;
  }

  /** The user was taken to another entry without a pop we saw (Stash's router pushed or replaced): drop, never back(). */
  function reconcile(): void {
    if (!stack.length || expected > 0 || !port.current) return;
    const top = stack[stack.length - 1];
    const m = getMark(port.current());
    if (top.pushed && m && m.sid === sid && m.id === top.id) return;
    removeFrom(0, { focus: false });
    scrollAuto();
  }

  function popBack(count: number): void {
    if (count <= 0) return;
    // `expected` is the one owner of the pops still to make; handlePop runs the chain. Start it only if none runs.
    const idle = expected === 0;
    expected += count;
    if (idle) {
      arm();
      port.back();
    }
  }

  function closeFrom(index: number, skip?: Entry): void {
    const backs = removeFrom(index, { skip, focus: true });
    popBack(backs);
    scrollAuto();
  }

  function handlePop(state: unknown): void {
    if (expected > 0) {
      expected--;
      if (expected > 0) {
        arm();
        port.back();
      } else {
        disarm();
        flush();
        scrollAuto();
        resolveSettled();
      }
      return;
    }
    const m = getMark(state);
    let target = 0;
    let strip = false;
    if (m && m.sid === sid) {
      const e = stack[m.n - 1];
      if (e && e.id === m.id) target = m.n;
      else if (m.n > stack.length && stack.length > 0) {
        // Forward onto the dead entry of a closed layer while others stay open: undo it, the live top keeps its entry (nothing closes)
        expected++;
        arm();
        port.back();
        return;
      } else {
        strip = true;
        target = Math.min(stack.length, Math.max(0, m.n - 1));
      }
    } else if (m) {
      strip = true;
    }
    if (target < stack.length) removeFrom(target, { focus: true });
    if (strip && port.unmark) port.unmark();
    scrollAuto();
  }

  // Reload with an overlay open: the entry still carries the old page's marker. It never reopens; remove the marker.
  if (port.current && getMark(port.current())) {
    if (port.unmark) port.unmark();
    if (port.scrollReset) port.scrollReset();
  }
  port.onPop(handlePop);

  return {
    push(onClose, opts) {
      // IV-19a: an address push carries a query of the same path only; anything else throws before anything changes.
      const search = opts && opts.query !== undefined ? checkQuery(opts.query) : null;
      reconcile();
      let focus: HTMLElement | null = null;
      if (opts && opts.returnFocus !== undefined) focus = opts.returnFocus;
      else if (typeof document !== "undefined" && document.activeElement && document.activeElement !== document.body) {
        focus = document.activeElement as HTMLElement;
      }
      const entry: Entry = { id: nextId++, onClose, focus, open: true, pushed: false, search };
      stack.push(entry);
      notify();
      if (expected === 0) pushEntry(entry);
      const handle: OverlayHandle = {
        close() {
          if (!entry.open) return;
          reconcile();
          const idx = stack.indexOf(entry);
          if (idx < 0) return;
          closeFrom(idx, entry);
        },
        get open() {
          return entry.open;
        },
      };
      return handle;
    },
    closeTop() {
      reconcile();
      if (!stack.length) return false;
      closeFrom(stack.length - 1);
      return true;
    },
    depth() {
      reconcile();
      return stack.length;
    },
    subscribe(listener): Unsubscribe {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    whenSettled() {
      if (expected === 0) return Promise.resolve();
      return new Promise<void>((resolve) => {
        settledWaiters.push(resolve);
      });
    },
    pending() {
      return expected > 0;
    },
    replaceCurrent(replace) {
      if (expected > 0) return false;
      reconcile();
      replace();
      // The router's replace wrote {key, state} without our marker: put the top overlay's marker back (same address).
      const top = stack[stack.length - 1];
      if (top && top.pushed && port.mark) port.mark({ [MARK]: { sid, id: top.id, n: stack.length } });
      return true;
    },
  };
}
