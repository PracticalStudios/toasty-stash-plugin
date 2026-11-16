/**
 * SH-02 Drawer.tsx: the side panel's state (C-N05) and the drawer's keyboard behavior. Two states (scope correction 2,
 * owner 2026-11-14, superseding scope correction 1 item 17): OPEN, or MINIMIZED to the rail (C-N04, SideNav.tsx).
 * Three width forms (navForm below), decided from the window's width AND the text size:
 *   "wide"  open by default, docked beside the content; the menu button switches it between open and the rail (the choice
 *           is kept for the page session, sessionStorage "toasty-side-min").
 *   "rail"  the rail is always there; the menu button opens the full panel as a drawer over the page and the rail.
 *   "none"  no rail; the menu button opens the drawer.
 *   The drawer has a scrim; Back (the history helper, SH5), Escape, the scrim and a choice close it; focus moves in, stays
 *   in, returns to the opener.
 *
 * What SH-04 (the menu button, the top strip) uses, and nothing else of this file:
 *   SIDE_PANEL_ID                 the id of the side panel: the button's aria-controls.
 *   useSidePanel()                { open, ... }: `open` is the button's aria-expanded; `toggle(opener)` is its onPress.
 *                                 Pass the button element as `opener` (event.currentTarget or a ref) so focus returns to it
 *                                 when the drawer closes; without it the focused element at that moment is used.
 *   The drawer repeats the menu button and the logo at its top: SH-04 gives them to <SideNav header={...}>.
 * No text here (boot bundle). A failure is not caught: the mount's safety net does that.
 */
import * as React from "react";
import type { OverlayHandle, OverlayHistory, SideListState } from "./api";
import { createBrowserHistoryPort, createOverlayHistory } from "../core/history";

export const SIDE_PANEL_ID = "toasty-side";
/** The window width from which the side list is docked (C-N05: 1312 px). */
export const WIDE_MIN_PX = 1312;
export const WIDE_QUERY = `(min-width: ${WIDE_MIN_PX}px)`;
export const SIDE_MIN_KEY = "toasty-side-min";
/** The window width from which the rail is shown (scope correction 2: 792 px). */
export const RAIL_MIN_PX = 792;

/** The three width forms (scope correction 2): "wide" (open panel or rail, the menu button switches), "rail" (the rail
 *  rests, the menu button opens the drawer), "none" (no rail, the drawer). */
export type NavForm = "wide" | "rail" | "none";

/** Our stylesheets are written for a 16 px root and the build scales every rem by 16 / 14 for Stash's 14 px root
 *  (tools/stashRoot.cjs REM_FACTOR), so an authored `n rem` is `n * 16 / 14` of the page's root size. */
const AUTHORED_REM = 16 / 14;
/** The sizes the form rule uses, the same as the shell stylesheet's (src/core/tokens.css, src/ui/nav/sh-02.shell.css):
 *  the open panel min(max(240 px, 15 rem), 28 vw); the rail max(72 px, 4.5 rem); the content Stash's own layout needs
 *  beside our navigation 33 rem (528 px at 100 % text; measured round navfix2: about 1160 px of Stash's Settings at 200 %). */
export const NAV_SIZES = { sidePx: 240, sideRem: 15, sideVw: 0.28, railPx: 72, railRem: 4.5, contentRem: 33 } as const;

/**
 * THE form rule (one rule for both text sizes): the open panel is a fixed panel only when the window is at least 1312 px
 * AND the content left beside it is at least the width Stash's layout needs; else the rail rests (792 px and up) when the
 * content left beside the RAIL is at least that width; else no rail. `rootPx` is the page's root text size (14 at 100 %).
 */
export function navFormFor(widthPx: number, rootPx: number): NavForm {
  const rem = (n: number) => n * AUTHORED_REM * (rootPx > 0 ? rootPx : 14);
  const content = rem(NAV_SIZES.contentRem);
  const open = Math.min(Math.max(NAV_SIZES.sidePx, rem(NAV_SIZES.sideRem)), NAV_SIZES.sideVw * widthPx);
  const rail = Math.max(NAV_SIZES.railPx, rem(NAV_SIZES.railRem));
  if (widthPx >= WIDE_MIN_PX && widthPx - open >= content) return "wide";
  if (widthPx >= RAIL_MIN_PX && widthPx - rail >= content) return "rail";
  return "none";
}

/** The room the navigation takes from the page for a form (what SideNav measures later): the open panel's width, the rail's
 *  width (also when minimized in the wide form), or 0 (the drawer covers the page). Same sizes as navFormFor. */
export function sideRoomFor(widthPx: number, rootPx: number, minimized: boolean): number {
  const form = navFormFor(widthPx, rootPx);
  const rem = (n: number) => n * AUTHORED_REM * (rootPx > 0 ? rootPx : 14);
  if (form === "none") return 0;
  if (form === "wide" && !minimized) return Math.min(Math.max(NAV_SIZES.sidePx, rem(NAV_SIZES.sideRem)), NAV_SIZES.sideVw * widthPx);
  return Math.max(NAV_SIZES.railPx, rem(NAV_SIZES.railRem));
}

/** S2 (scope correction 2, amendment S2): the addresses where the user is viewing a video, a gallery or an image, under the page's base:
 *  the plugin's watch page, the Feed's player window (its own address), the Reels screen, the plugin's gallery page; Stash's own scene,
 *  image and gallery page (one item, numeric id; /scenes/new and /scenes/markers and the lists are not). */
const VIEWING_ADDRESS = /^\/(?:plugins\/toasty\/(?:watch|feed\/play|reels|gallery)(?:\/|$)|(?:scenes|images|galleries)\/\d+(?:\/|$))/;

/** The address is a viewing page. Under a base only an address inside the base counts. Never throws. */
export function onViewingAddress(): boolean {
  try {
    const base = new URL(document.baseURI).pathname.replace(/\/?$/, "/");
    const p = window.location.pathname;
    if (!p.startsWith(base)) return false;
    return VIEWING_ADDRESS.test("/" + p.slice(base.length));
  } catch {
    return false;
  }
}

/** S2: the user is viewing media: a viewing address. There the side panel has no rail at any width: only the menu button (and the
 *  logo) stay, and the menu opens the full panel as a drawer. The plugin's image viewer LAYER is not part of the form: it covers the whole
 *  window itself, and a changed form would re-lay the page under it and lose the reader's place. Never throws. */
export function onViewingPage(): boolean {
  return onViewingAddress();
}

/** S1 name kept: the same answer as onViewingPage (the watch page is one of the viewing pages). */
export function onWatchPage(): boolean {
  return onViewingPage();
}

/** The page's form now: the window's width (the media-query width, scrollbar included) and the root text size; "none" on a viewing page (S2). */
export function currentNavForm(): NavForm {
  if (onViewingPage()) return "none";
  let root = 14;
  try {
    root = parseFloat(getComputedStyle(document.documentElement).fontSize) || 14;
  } catch {
    /* the default stands */
  }
  return navFormFor(window.innerWidth, root);
}

/** The panel's state as ShellFrameProps (C-N01) carries it: `docked`, `side`, `drawerOpen`; `open` is the menu button's
 *  aria-expanded (`docked ? side === "open" : drawerOpen`). */
export interface SidePanelView {
  /** The width form is "wide" (ShellFrameProps `docked`): the list is docked, not a drawer. */
  readonly docked: boolean;
  /** The docked choice (ShellFrameProps `side`), kept across a resize and for the page session. */
  readonly side: SideListState;
  /** The list is open (docked and shown, or the drawer is out): the menu button's aria-expanded. */
  readonly open: boolean;
  /** The drawer is out (never true when wide). */
  readonly drawerOpen: boolean;
}
export interface SidePanel {
  view(): SidePanelView;
  /** The width form (navFormFor): the rail is shown in "rail", and in "wide" while minimized. */
  form(): NavForm;
  toggle(opener?: HTMLElement | null): void;
  /** Read the width form again (the route changed: the watch page has none, S1). */
  refresh(): void;
  /** Close the drawer (no effect when docked or already closed). `restoreFocus: false` when something else takes focus. */
  closeDrawer(opts?: { restoreFocus?: boolean }): void;
  subscribe(listener: () => void): () => void;
  dispose(): void;
}
export interface SidePanelDeps {
  /** The form is "wide" (the panel docks). */
  readonly isWide: () => boolean;
  /** The form may have changed (the window's width or the text size). */
  readonly onWideChange: (listener: () => void) => () => void;
  /** The width form; absent: "wide" when isWide(), else "none" (no rail). */
  readonly form?: () => NavForm;
  readonly storage: Pick<Storage, "getItem" | "setItem"> | null;
  readonly history: OverlayHistory;
}

function focusEl(el: HTMLElement | null | undefined): void {
  try {
    if (el && el.isConnected) el.focus({ preventScroll: true });
  } catch {
    /* focus is a courtesy */
  }
}

export function createSidePanel(deps: SidePanelDeps): SidePanel {
  let minimized = false; // the wide-window choice
  try {
    minimized = deps.storage?.getItem(SIDE_MIN_KEY) === "1";
  } catch {
    /* storage can throw (private window): the default stands */
  }
  const formNow = (): NavForm => (deps.form ? deps.form() : deps.isWide() ? "wide" : "none");
  let form = formNow();
  let wide = form === "wide";
  let drawerOpen = false;
  let handle: OverlayHandle | null = null;
  let opener: HTMLElement | null = null;
  const listeners = new Set<() => void>();
  // Escape is live from the same step that opens the drawer (before it can take focus), not from a later effect.
  let offKey = (): void => undefined;
  const notify = () => listeners.forEach((l) => l());

  function view(): SidePanelView {
    return { docked: wide, side: minimized ? "minimized" : "open", open: wide ? !minimized : drawerOpen, drawerOpen };
  }
  function closeDrawer(opts?: { restoreFocus?: boolean }): void {
    if (!drawerOpen) return;
    drawerOpen = false;
    offKey();
    const h = handle;
    handle = null;
    const back = opener;
    opener = null;
    notify();
    h?.close(); // our own close: pops the history entry without calling onClose again
    if (opts?.restoreFocus !== false) focusEl(back);
  }
  function openDrawer(from: HTMLElement | null): void {
    opener = from;
    drawerOpen = true;
    const onEsc = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeDrawer();
      }
    };
    document.addEventListener("keydown", onEsc, true);
    offKey = () => document.removeEventListener("keydown", onEsc, true);
    handle = deps.history.push(
      () => {
        // Back (or Escape through the history layer) closed it: the entry is already gone.
        drawerOpen = false;
        offKey();
        handle = null;
        opener = null;
        notify();
      },
      { returnFocus: from },
    );
    notify();
  }
  const recheck = (): void => {
    const now = formNow();
    if (now === form) return;
    form = now;
    wide = now === "wide";
    if (wide && drawerOpen) closeDrawer();
    else notify();
  };
  const offWide = deps.onWideChange(recheck);
  return {
    view,
    refresh: recheck,
    form: () => form,
    toggle(from) {
      const el = from ?? (typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null);
      if (wide) {
        minimized = !minimized;
        try {
          deps.storage?.setItem(SIDE_MIN_KEY, minimized ? "1" : "0");
        } catch {
          /* the choice is kept for this page only */
        }
        notify();
      } else if (drawerOpen) closeDrawer();
      else openDrawer(el && el !== document.body ? el : null);
    },
    closeDrawer,
    subscribe(l) {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    dispose() {
      offWide();
      if (drawerOpen) closeDrawer({ restoreFocus: false });
      listeners.clear();
    },
  };
}

let sharedHistory: OverlayHistory | null = null;
/** The one overlay history of this page load (rule SH5): the drawer and every overlay of the screens push onto the same stack. */
export function shellOverlayHistory(): OverlayHistory {
  if (!sharedHistory) sharedHistory = createOverlayHistory(createBrowserHistoryPort());
  return sharedHistory;
}

let shared: SidePanel | null = null;
/** The one side panel of this page load (SideNav and the menu button share it). */
export function sidePanel(): SidePanel {
  if (!shared) {
    let storage: Storage | null = null;
    try {
      storage = window.sessionStorage;
    } catch {
      storage = null;
    }
    shared = createSidePanel({
      isWide: () => currentNavForm() === "wide",
      form: currentNavForm,
      // The form follows the window's width (resize) and the root text size (on Stash only a style or class on <html>
      // changes it: Stash fixes the root at 14 px, so the browser's own text-size preference does not reach the page).
      onWideChange: (l) => {
        window.addEventListener("resize", l);
        // S2: Back / Forward change the address (the frame also re-reads on every router change of the path or the query).
        window.addEventListener("popstate", l);
        const mo = typeof MutationObserver !== "undefined" ? new MutationObserver(l) : null;
        mo?.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "class"] });
        return () => {
          window.removeEventListener("resize", l);
          window.removeEventListener("popstate", l);
          mo?.disconnect();
        };
      },
      storage,
      history: shellOverlayHistory(),
    });
  }
  return shared;
}

/** Releases the side panel of this page load (the frame's unmount: the plugin turned off): its wide-window listener,
 *  an open drawer's Escape listener and history entry, its subscribers. A later sidePanel() makes a fresh one. */
export function disposeSidePanel(): void {
  const p = shared;
  shared = null;
  p?.dispose();
}

/** The side panel's state for a component, and the function the menu button calls. */
export function useSidePanel(panel: SidePanel = sidePanel()): SidePanelView & {
  readonly form: NavForm;
  readonly id: string;
  readonly toggle: (opener?: HTMLElement | null) => void;
  readonly closeDrawer: (opts?: { restoreFocus?: boolean }) => void;
} {
  const [, setTick] = React.useState(0);
  React.useEffect(() => {
    const off = panel.subscribe(() => setTick((n) => n + 1));
    setTick((n) => n + 1); // a change between the first render and this effect
    return off;
  }, [panel]);
  return { ...panel.view(), form: panel.form(), id: SIDE_PANEL_ID, toggle: panel.toggle, closeDrawer: panel.closeDrawer };
}

const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * The drawer's keyboard behavior while it is out: focus moves into it, Tab and Shift + Tab stay inside it (Escape closes it:
 * the panel does that, and focus returns to the opener). `root` is the side panel's element.
 */
export function useDrawerKeys(root: React.RefObject<HTMLElement>, active: boolean, close: () => void): void {
  React.useEffect(() => {
    if (!active) return;
    const el = root.current;
    if (!el) return;
    const items = () => Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE));
    if (!el.contains(document.activeElement)) focusEl(items()[0]);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return; // Escape is handled by the panel itself, from the step that opens the drawer
      const list = items();
      if (list.length === 0) return;
      const first = list[0];
      const last = list[list.length - 1];
      const at = document.activeElement as HTMLElement | null;
      if (!at || !el.contains(at)) {
        e.preventDefault();
        focusEl(e.shiftKey ? last : first);
      } else if (e.shiftKey && at === first) {
        e.preventDefault();
        focusEl(last);
      } else if (!e.shiftKey && at === last) {
        e.preventDefault();
        focusEl(first);
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [active, root, close]);
}
