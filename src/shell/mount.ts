/**
 * SH-01 mount.ts: puts the plugin's shell on every page of Stash, with the safety net (FAST-START "Not lighter":
 * a failure of our code never blanks Stash). Interface: src/shell/api.ts ("Error boundary"); plan B2, spike A-03/A-04.
 *
 * How it hangs together
 *  - patch.after("App"): Stash's App element arrives as the LAST argument (A-03). We return a fragment
 *    [ <SafeBoundary><ShellRoot/></SafeBoundary>, <Stash's App element> ]. Stash's element keeps its place (second child)
 *    on every render, so it is never remounted, and our part fails alone: SafeBoundary draws nothing and removes
 *    body.toasty-active. If the patch function itself throws, it returns Stash's element unchanged.
 *  - ShellRoot draws <div class="toasty-shell"> and, inside it, the chrome a later piece provides
 *    (provideShellChrome: SH-INT's frame with SH-02's side panel and SH-04's top strip). Until a chrome is provided,
 *    nothing of ours shows and Stash's bar stays.
 *  - Stash's top bar is hidden by CSS only under body.toasty-active (+ not .toasty-keep-bar), and that class is set
 *    only when ALL of these hold after a commit:
 *      1. our chrome has an element marked [data-toasty-nav] in the page (our navigation is on screen);
 *      2. Stash's markup is what this code knows (exactly one `#root > nav.navbar`, and `#root > .main`);
 *      3. nothing of ours has failed on this page load.
 *    Otherwise the class is off: Stash's bar shows, our shell is display:none, the page is Stash's own.
 *  - Failure is NOT sticky (owner 2026-12-08: a resize must never take the plugin down): a boundary that trips, a check
 *    that throws, Stash's markup or entries not as we know them, our body class removed by someone else: the part hides
 *    FOR NOW (Stash's bar back, the theme stays) and comes back by itself (retryLater: the next navigation, resize or
 *    2 s, bounded; evaluate on every commit and on changes of #root's children). Only a start-up failure (boot.ts, our
 *    stylesheet not loading) turns the plugin off for the page load (markShellFailed).
 *  - The plugin setting keepStashTopBar (Stash's Settings > Plugins) keeps Stash's bar: body.toasty-keep-bar, and
 *    --toasty-top-offset is set to the bar's height so our top strip can sit below it.
 *
 * CSS variables for the later pieces (on <body>; all default to 0px):
 *   --toasty-top-offset  set HERE: Stash's bar height in keep mode, else 0px. The top strip uses `top: var(...)`.
 *   --toasty-strip-h     the top strip's height (SH-04 sets it under body.toasty-active).
 *   --toasty-side-w      the width the side panel takes from the page: 240px open, 0px fully minimized (SH-02;
 *                        scope correction 1 item 17: no rail).
 * Size: no strings table here (boot bundle budget, CONVENTIONS); only literal log lines.
 */
import * as React from "react";
import { useHistory, useLocation } from "react-router-dom";
import { SafeBoundary } from "../stash/SafeBoundary";
import { matchRoute } from "./routes";
import { noteAddress, onTakeoverChange } from "../sceneopen/door";
import type { RouteName } from "./api";
import { SIDE_MIN_KEY, onViewingPage, sideRoomFor } from "./Drawer";

export const PLUGIN_ID = "toasty-stash";
export const ACTIVE_CLASS = "toasty-active";
/** On <body>: leave Stash's own pages unthemed. The theme (src/ui/theme/th-01.shell.css) applies by default, from our stylesheet
 *  alone; the turn-off path (markShellFailed, a start-up failure only) and the setting leaveStashPagesUnthemed set it. */
export const THEME_OFF_CLASS = "toasty-theme-off";
export const KEEP_BAR_CLASS = "toasty-keep-bar";
export const SHELL_CLASS = "toasty-shell";
/** The attribute a chrome puts on its navigation (for example the menu button) once it is usable. */
export const NAV_READY_ATTR = "data-toasty-nav";
/** Stash 0.31.1 (also 0.30.0, spike A-01..A-05): the bar we hide and the page area we move. */
export const STASH_BAR_SELECTOR = "#root > nav.navbar";
export const STASH_MAIN_SELECTOR = "#root > .main";
/** How long Stash may show something else (its own loading screen) before an unknown markup is logged. */
export const MARKUP_LOG_DELAY_MS = 5000;
const STYLE_ID = "toasty-shell-style";
/** On <body> from the start of the page load on one of our screens until the shell is on (or failed): Stash's page area
 *  already leaves the room the side panel will take, so the screen's column does not jump when the panel mounts. */
const RESERVE_CLASS = "toasty-reserve";
/** On <body> once the shell is on AND our first screen is drawn with its stylesheet (or the address is Stash's own page, or 4 s passed):
 *  until then the first-load look (src/ui/nav/ld-01.shell.css) holds Stash's bar, page area and our shell invisible. Sticky for the page load. */
export const SHOWN_CLASS = "toasty-shown";
const SHOWN_WAIT_MS = 4000;

/** The shell is on: show the page once our screen is in it (see SHOWN_CLASS). Never throws. */
function revealWhenDrawn(): void {
  const b = body();
  if (!b || b.classList.contains(SHOWN_CLASS)) return;
  const t0 = Date.now();
  const look = (): void => {
    try {
      if (state.failed || b.classList.contains(SHOWN_CLASS)) return;
      const base = new URL(document.baseURI).pathname.replace(/\/?$/, "/");
      const p = window.location.pathname;
      const ours = !!matchRoute(p.startsWith(base) ? "/" + p.slice(base.length) : p);
      const css = document.querySelector('link[data-toasty="screens-css"]') as HTMLLinkElement | null;
      const lk = document.querySelector('link[data-toasty="looks-css"]') as HTMLLinkElement | null; // a chosen look's sheet still arriving holds the page
      if (!(lk && !lk.sheet) && (!ours || (document.querySelector("#root > .main .ts-root") && css && css.sheet)) || Date.now() - t0 > SHOWN_WAIT_MS) {
        b.classList.add(SHOWN_CLASS);
        return;
      }
    } catch {
      b.classList.add(SHOWN_CLASS);
      return;
    }
    setTimeout(look, 16);
  };
  look();
}

const SHELL_CSS = [
  `body:not(.${ACTIVE_CLASS}) .${SHELL_CLASS}{display:none}`,
  `body.${ACTIVE_CLASS}:not(.${KEEP_BAR_CLASS}) ${STASH_BAR_SELECTOR}{display:none}`,
  `body.${ACTIVE_CLASS}{padding-top:calc(var(--toasty-top-offset,0px) + var(--toasty-strip-h,0px))}`,
  `body.${ACTIVE_CLASS} ${STASH_MAIN_SELECTOR}{margin-left:var(--toasty-side-w,var(--toasty-pre-w,0px))}`,
  // The panel's room kept from the first frame of one of our screens, until the shell is on (reserveSideRoom).
  `body.${RESERVE_CLASS}:not(.${ACTIVE_CLASS}) ${STASH_MAIN_SELECTOR}{margin-left:var(--toasty-pre-w,0px);width:auto}`,
].join("\n");

// ---------------------------------------------------------------------------------------------------------------------
// The chrome slot (SH-INT provides the frame; until then nothing is drawn and Stash's bar stays)
// ---------------------------------------------------------------------------------------------------------------------

export interface ShellChromeProps {
  /** The route of ours being shown, or null on a page of Stash. */
  readonly route: { readonly name: RouteName; readonly params: Readonly<Record<string, string>> } | null;
  /** The router pathname (for the current-item highlight of Stash's sections). */
  readonly pathname: string;
  /** The plugin setting keepStashTopBar: Stash's bar stays visible above ours. */
  readonly keepStashTopBar: boolean;
}
export type ShellChrome = React.ComponentType<ShellChromeProps>;

let chrome: ShellChrome | null = null;
const chromeListeners = new Set<() => void>();

/** Called once at boot by the piece that draws the navigation (SH-INT). A second call replaces the first. */
export function provideShellChrome(c: ShellChrome | null): void {
  chrome = c;
  chromeListeners.forEach((l) => {
    try {
      l();
    } catch {
      /* a listener of ours never breaks Stash */
    }
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// State of this page load (module level: one copy, see CONVENTIONS "One copy")
// ---------------------------------------------------------------------------------------------------------------------

const state = {
  /** We set body.toasty-active and have not removed it ourselves. */
  active: false,
  /** Something of ours failed on this page load: stay off until a full reload. */
  failed: false,
  markupTimer: 0 as ReturnType<typeof setTimeout> | 0,
  markupLogged: false,
};

// Self-recovery (owner 2026-12-08: a resize must never take the plugin down). No failure after start-up turns the plugin
// off for the page load: a failing part is hidden FOR NOW and comes back by itself. Module-level lets (start-up size budget).
/** Hidden for now by a check or a failure of ours: the next "on" (setActive) logs the recovery once. */
let held = false;
/** The boundaries of ours that are down and wait for the retry below (one that unmounted meanwhile ignores the retry). */
const down = new Set<SafeBoundary>();
/** Retries since `triesAt` (at most 3 per 30 s, reset by a navigation: afterApp); re-adds of our body class (at most 5 per page load: after that a removal hides until our next commit). */
let tries = 0;
let triesAt = 0;
let fights = 0;
let lastPath = "";
let retryTimer: ReturnType<typeof setTimeout> | undefined;

/** Hidden for now (never for the page load): one log line per switch-off. */
export function holdShell(why: string, e?: unknown): void {
  if (!held) console.warn("[toasty] " + why + "; hidden for now", e ?? "");
  held = true;
}

/** A boundary of ours is down: every SafeBoundary draws again after `ms` (2 s; a resize or a navigation comes sooner).
 *  Bounded: at most 3 retries in 30 s, then only a navigation tries again (a part that throws on every draw costs nothing). */
function retryLater(ms = 2000): void {
  clearTimeout(retryTimer);
  retryTimer = setTimeout(() => {
    if (Date.now() - triesAt > 30000) {
      triesAt = Date.now();
      tries = 0;
    }
    if (!down.size || tries++ > 2) return;
    console.info("[toasty] retry");
    const now = [...down]; // cleared first: a boundary that trips again during its redraw (React 17 draws at once) stays in the set
    down.clear();
    now.forEach((c) => c.setState({ failed: false }));
  }, ms);
}

const failureListeners = new Set<() => void>();
/** Listeners of the on/off state (useShellActive: the tab icon and title of the frame follow it). */
const activeListeners = new Set<() => void>();
/** Re-runs of evaluate() for a change that no commit announces (our stylesheet finishing its load). */
const reevaluators = new Set<() => void>();
function reevaluateAll(): void {
  reevaluators.forEach((r) => {
    try {
      r();
    } catch {
      /* evaluate never throws; a listener of ours never breaks Stash */
    }
  });
}

/** The custom property only our shell stylesheet sets on .toasty-shell (src/ui/nav/sh-02.shell.css): "1" = loaded. */
export const CSS_OK_PROP = "--toasty-css-ok";
/** Our stylesheet is in effect: its marker property is on the shell element. */
export function shellCssOk(root: Element | null): boolean {
  return !!root && getComputedStyle(root).getPropertyValue(CSS_OK_PROP).trim() === "1";
}

/** True while the plugin is on (body.toasty-active set by us). Redraws on every change. */
export function useShellActive(): boolean {
  const [, setTick] = React.useState(0);
  React.useEffect(() => {
    const l = () => setTick((n) => n + 1);
    activeListeners.add(l);
    l(); // a change between the first render and this effect
    return () => {
      activeListeners.delete(l);
    };
  }, []);
  return state.active && !state.failed;
}
function notifyActive(): void {
  activeListeners.forEach((l) => {
    try {
      l();
    } catch {
      /* ignore */
    }
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// The page marker: one running copy per page. Module state is per copy (a second copy of boot.js under another address
// has its own), so the claim lives on the page itself: an attribute on <html>, claimed before anything is mounted,
// released only by the turn-off path (markShellFailed).
// ---------------------------------------------------------------------------------------------------------------------

export const STARTED_ATTR = "data-toasty-started";
/** Set by the turn-off path and never removed: a copy loaded after a failed start must not start a fresh shell. */
export const FAILED_ATTR = "data-toasty-failed";
let ownsPage = false;

/** Claims the page for this copy. False when another copy already holds it (then this copy must change nothing). */
export function claimPage(): boolean {
  const html = document.documentElement;
  if (html.hasAttribute(STARTED_ATTR) || html.hasAttribute(FAILED_ATTR)) return false;
  html.setAttribute(STARTED_ATTR, "");
  ownsPage = true;
  return true;
}

function releasePage(): void {
  if (!ownsPage) return;
  ownsPage = false;
  try {
    document.documentElement.removeAttribute(STARTED_ATTR);
  } catch {
    /* ignore */
  }
}

/** Something of ours failed on this page load (any SafeBoundary tripped, a shell check threw, or a step of starting
 *  failed): Stash's bar back, our navigation taken out of the page (ShellRoot draws no chrome), Stash's own front page,
 *  our shell off until the next full load, the page marker released. This is THE turn-off path. Never throws. */
export function markShellFailed(): void {
  if (state.failed) return;
  state.failed = true;
  try {
    // First, so it holds even if a later step throws: Stash's pages lose the theme too ("the plugin failed, Stash is as it was").
    body()?.classList.add(THEME_OFF_CLASS);
  } catch {
    /* ignore */
  }
  try {
    document.documentElement.setAttribute(FAILED_ATTR, "");
    setActive(false, false);
    // Nothing of ours stays: the hiding rules (inert without the class, but ours) and the page offsets we wrote on <body>.
    document.getElementById(STYLE_ID)?.remove();
    // The screens stylesheet goes too, unless one of our own screens' addresses is shown (its registered route still draws it,
    // as Stash draws every registered route): at "/" Stash's own front page takes Home's place (finding S1).
    if (!onOurScreen()) document.querySelectorAll('link[data-toasty="screens-css"]').forEach((l) => l.remove());
    const b = body();
    b?.style.removeProperty("--toasty-top-offset");
    b?.style.removeProperty("--toasty-side-w");
    clearReserve(b);
  } catch {
    /* ignore */
  }
  releasePage();
  failureListeners.forEach((l) => {
    try {
      l();
    } catch {
      /* ignore */
    }
  });
}

/** The page shown is one of our registered screens' addresses (/plugins/toasty/..., under the page's base). */
export function onOurScreen(): boolean {
  try {
    const base = new URL(document.baseURI).pathname.replace(/\/?$/, "/");
    const p = window.location.pathname;
    return (p.startsWith(base) ? "/" + p.slice(base.length) : p).startsWith("/plugins/toasty/");
  } catch {
    return false;
  }
}

/** For the front page (frontPage.ts): show Stash's own front page once anything of ours failed. */
export function onShellFailure(listener: () => void): () => void {
  failureListeners.add(listener);
  return () => {
    failureListeners.delete(listener);
  };
}

export function shellFailed(): boolean {
  return state.failed;
}

/**
 * Every SafeBoundary of ours (shell, every screen: the build wraps them in the SAME shared module, CONVENTIONS "One
 * copy") reports here when it trips (SafeBoundary.caught), also before our shell is on screen; the boundary writes its
 * own one log line. Hidden for now, never for the page load: the shell's own boundary takes our navigation out (Stash's
 * bar back, the theme stays); a screen's boundary blanks only that screen. Both are drawn again by retryLater.
 */
function hookBoundaries(): void {
  SafeBoundary.caught = (c) => {
    if (c.props.shell) {
      setActive(false, false);
      held = true;
    }
    down.add(c);
    retryLater();
  };
}

/** For tests: the state of this page load. */
export function shellState(): Readonly<{ active: boolean; failed: boolean }> {
  return { active: state.active, failed: state.failed };
}

function body(): HTMLElement | null {
  return typeof document !== "undefined" ? document.body : null;
}

function clearReserve(b: HTMLElement | null): void {
  if (!b || !b.classList.contains(RESERVE_CLASS)) return;
  b.classList.remove(RESERVE_CLASS);
  b.style.removeProperty("--toasty-pre-w");
}

/** Cold load on one of our screens (the address is a route of ours, under the page's base): the side panel's width is kept
 *  free in Stash's page area from now on, by the user's stored choice (sessionStorage toasty-side-min) and the window's
 *  width, the same rule the panel uses. The panel's measured width (--toasty-side-w) takes over once it is set; the kept
 *  value is the fallback until then (the shell turns on a moment before the panel measures itself); it ends on a failure.
 *  Never throws. */
function reserveSideRoom(): void {
  try {
    const b = body();
    if (!b || state.failed || state.active) return;
    const base = new URL(document.baseURI).pathname.replace(/\/?$/, "/");
    const p = window.location.pathname;
    const routerPath = p.startsWith(base) ? "/" + p.slice(base.length) : p;
    noteAddress({ pathname: routerPath, hash: window.location.hash }, "POP"); // SO-06 / SO-09: a cold load at a scene address with the door's mark is Stash's page
    if (!matchRoute(routerPath)) return;
    let min = false;
    try {
      min = window.sessionStorage.getItem(SIDE_MIN_KEY) === "1";
    } catch {
      /* no storage: open */
    }
    const root = parseFloat(getComputedStyle(document.documentElement).fontSize) || 14;
    // S2: a viewing page (watch, Feed player, Reels, a gallery, the image viewer) has no rail, so no room is kept for one from the first frame.
    b.style.setProperty("--toasty-pre-w", onViewingPage() ? "0px" : Math.round(sideRoomFor(window.innerWidth, root, min) * 1000) / 1000 + "px");
    b.classList.add(RESERVE_CLASS);
  } catch {
    /* the screen simply jumps once, as before */
  }
}

function setActive(on: boolean, keep: boolean): void {
  const b = body();
  if (!b) return;
  if (on) {
    let offset = "0px";
    if (keep) {
      const bar = document.querySelector(STASH_BAR_SELECTOR) as HTMLElement | null;
      offset = (bar ? bar.offsetHeight : 0) + "px";
    }
    if (b.style.getPropertyValue("--toasty-top-offset") !== offset) b.style.setProperty("--toasty-top-offset", offset);
    if (b.classList.contains(KEEP_BAR_CLASS) !== keep) b.classList.toggle(KEEP_BAR_CLASS, keep);
    const was = state.active;
    state.active = true;
    if (held) {
      held = false;
      console.info("[toasty] back");
    }
    if (!b.classList.contains(ACTIVE_CLASS)) b.classList.add(ACTIVE_CLASS);
    if (!was) {
      notifyActive();
      revealWhenDrawn();
      // The panel's measured width has taken over by now (or there is no panel to measure, the drawer form: 0): the kept room ends.
      setTimeout(() => clearReserve(body()), 400);
    }
  } else if (state.active || b.classList.contains(ACTIVE_CLASS) || b.classList.contains(KEEP_BAR_CLASS)) {
    const was = state.active;
    state.active = false;
    b.classList.remove(ACTIVE_CLASS);
    b.classList.remove(KEEP_BAR_CLASS);
    if (was) notifyActive();
  }
}

/** Is Stash's page what this code knows? "ok", "loading" (Stash's own loading screen: no page area yet) or "unknown". */
export function stashMarkup(doc: Document = document): "ok" | "loading" | "unknown" {
  const bars = doc.querySelectorAll(STASH_BAR_SELECTOR).length;
  const main = doc.querySelector(STASH_MAIN_SELECTOR) !== null;
  if (bars > 0 && main) return "ok"; // an extra bar (another plugin's) is not an unknown layout: the first is Stash's
  return bars === 0 && !main ? "loading" : "unknown";
}

function noteMarkup(m: "ok" | "loading" | "unknown"): void {
  if (m === "ok") {
    if (state.markupTimer) clearTimeout(state.markupTimer);
    state.markupTimer = 0;
    state.markupLogged = false;
    return;
  }
  if (state.markupLogged || state.markupTimer) return;
  state.markupTimer = setTimeout(() => {
    state.markupTimer = 0;
    if (state.markupLogged || stashMarkup() === "ok") return;
    state.markupLogged = true;
    // A layout this code does not know (not Stash's own loading screen, which may simply be slow): our navigation stays
    // out (evaluate keeps the class off) until Stash's page is as we know it again (#root's children are watched).
    holdShell(
      `Stash's page is not laid out as this plugin expects (${STASH_BAR_SELECTOR} x` +
        `${document.querySelectorAll(STASH_BAR_SELECTOR).length}, ${STASH_MAIN_SELECTOR} ` +
        `${document.querySelector(STASH_MAIN_SELECTOR) ? "found" : "missing"})`,
    );
  }, MARKUP_LOG_DELAY_MS);
}

/** Decide the classes after a commit or a change in our subtree. Never throws. */
function evaluate(root: HTMLElement | null, keep: boolean): void {
  try {
    if (state.failed) {
      if (state.active) setActive(false, false);
      return;
    }
    const navReady = !!root && root.querySelector(`[${NAV_READY_ATTR}]`) !== null;
    const cssOk = shellCssOk(root);
    const markup = stashMarkup();
    noteMarkup(markup);
    setActive(navReady && cssOk && markup === "ok", keep);
  } catch (e) {
    holdShell("shell check failed", e);
    setActive(false, false); // hidden for now: the next commit or change checks again (a throw here reaches a boundary, which retries)
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The plugin setting keepStashTopBar (read from Stash's own configuration query; Stash already has it in its cache)
// ---------------------------------------------------------------------------------------------------------------------

type UseConfiguration = () => { data?: { configuration?: { plugins?: Record<string, Record<string, unknown> | undefined> } } };
const useConfigurationOrNone: UseConfiguration = (() => {
  try {
    const f = (PluginApi as unknown as { utils?: { StashService?: { useConfiguration?: unknown } } }).utils?.StashService
      ?.useConfiguration;
    if (typeof f === "function") return f as UseConfiguration;
  } catch {
    /* an older or newer Stash without it: the setting reads as off */
  }
  return () => ({});
})();

function pluginSwitchOf(plugins: unknown, key: string): boolean {
  if (!plugins || typeof plugins !== "object") return false;
  const mine = (plugins as Record<string, unknown>)[PLUGIN_ID];
  if (!mine || typeof mine !== "object") return false;
  const v = (mine as Record<string, unknown>)[key];
  return v === true || v === "true";
}
export function keepStashTopBarOf(plugins: unknown): boolean {
  return pluginSwitchOf(plugins, "keepStashTopBar");
}

/** The plugin setting leaveStashPagesUnthemed: on Stash's own pages (not ours) the theme is off, as after a failure. Only this switch adds and removes the class. */
let leaveApplied = false;
try { leaveApplied = document.body.classList.contains(THEME_OFF_CLASS); } catch { /* no page yet */ } // the entry script puts it on a cold load of a Stash page, from the start-up hint

// ---------------------------------------------------------------------------------------------------------------------
// ShellRoot: drawn next to Stash's App element on every page
// ---------------------------------------------------------------------------------------------------------------------

function ShellRoot(): React.ReactElement | null {
  const location = useLocation();
  const routerHistory = useHistory();
  const drawnRoute = React.useRef<string>(""); // the route this render answered, to see a change that came before the subscription below
  const pathRef = React.useRef<string>(location.pathname);
  pathRef.current = location.pathname;
  const conf = useConfigurationOrNone();
  const keep = keepStashTopBarOf(conf?.data?.configuration?.plugins);
  const leave = pluginSwitchOf(conf?.data?.configuration?.plugins, "leaveStashPagesUnthemed");
  const [, setTick] = React.useState(0);
  const ref = React.useRef<HTMLDivElement>(null);
  const keepRef = React.useRef(keep);
  keepRef.current = keep;

  // The chrome slot; a failure (read as a state at render, the event only redraws) takes the chrome out.
  React.useEffect(() => {
    shellSeen = true;
    const l = () => setTick((n) => n + 1);
    chromeListeners.add(l);
    const offFailure = onShellFailure(l);
    const offTakeover = onTakeoverChange(l); // SO-09: a scene Stash shows itself (a scene with no file, the takeover off) changes the frame
    // Our stylesheet arriving after the first commits (watchShellStylesheet) turns the shell on without a commit.
    const again = () => evaluate(ref.current, keepRef.current);
    reevaluators.add(again);
    if (state.failed) l();
    // A change between the first render and this subscription is not lost (the pattern of the failure state): read the answer again now.
    const r0 = matchRoute(pathRef.current);
    if ((r0 ? r0.name + ":" + JSON.stringify(r0.params) : "") !== drawnRoute.current) l();
    return () => {
      chromeListeners.delete(l);
      reevaluators.delete(again);
      offFailure();
      offTakeover();
    };
  }, []);

  // After every commit: decide the classes.
  React.useEffect(() => {
    evaluate(ref.current, keep);
    const want = leave && !route; // Stash's own pages only: our screens keep their look
    if (want !== leaveApplied && !state.failed) { leaveApplied = want; body()?.classList.toggle(THEME_OFF_CLASS, want); }
    // The start-up hint (toasty.look) carries the switch as ";u" so the next cold load starts right; kept in step once the configuration is known.
    if (conf?.data?.configuration) try { const k = "toasty.look", h = localStorage.getItem(k) || "d:toasty"; if (/;u/.test(h) !== leave) localStorage.setItem(k, h.replace(";u", "") + (leave ? ";u" : "")); } catch { /* a courtesy */ }
  });

  // Our subtree changing (a chrome drawing its navigation later) and someone else removing the class (a boundary).
  React.useEffect(() => {
    const root = ref.current;
    const b = body();
    if (!root || !b || typeof MutationObserver === "undefined") return;
    const sub = new MutationObserver(() => evaluate(ref.current, keepRef.current));
    sub.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: [NAV_READY_ATTR] });
    const sr = document.getElementById("root"); // Stash's bar or page area coming back after an unknown layout
    if (sr) sub.observe(sr, { childList: true });
    const cls = new MutationObserver(() => {
      if (state.active && !b.classList.contains(ACTIVE_CLASS)) {
        // Our class removed by someone else: put it back (one line); after 5 in a row (until a navigation) hide for now.
        // Put back with one line each time; after 5 it is left off until our next commit puts it back (setActive): no fight loop.
        if (fights++ < 5) {
          b.classList.add(ACTIVE_CLASS);
          console.warn("[toasty] body class restored");
        }
      }
    });
    cls.observe(b, { attributes: true, attributeFilter: ["class"] });
    return () => {
      sub.disconnect();
      cls.disconnect();
      if (state.active) setActive(false, false);
    };
  }, []);

  noteAddress(location, routerHistory.action); // SO-06: the door's memory follows the address (the mark, Back, leaving the scene addresses)
  const route = matchRoute(location.pathname);
  drawnRoute.current = route ? route.name + ":" + JSON.stringify(route.params) : "";
  // Off for this page load: nothing of ours stays in the page, not even the empty shell element (the frame, unmounted
  // with it, puts the tab icon back).
  if (state.failed) return null;
  const C = chrome;
  return React.createElement(
    "div",
    { className: SHELL_CLASS, ref, "data-toasty-shell": "" },
    C ? React.createElement(C, { route, pathname: location.pathname, keepStashTopBar: keep }) : null,
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Mounting
// ---------------------------------------------------------------------------------------------------------------------

function injectStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement("style");
  s.id = STYLE_ID;
  s.textContent = SHELL_CSS;
  document.head.appendChild(s);
}

/** The patch function for App (exported for tests): (...args, stashElement) -> Stash's element with our shell appended. */
export function afterApp(...args: unknown[]): unknown {
  const stashElement = args[args.length - 1];
  if (state.failed) return stashElement; // off for this page load (a start-up failure only): Stash's own element, no line (m1)
  try {
    // A navigation: the retries start over, and a boundary of ours that is down is drawn again.
    if (location.pathname !== lastPath) {
      lastPath = location.pathname;
      tries = 0;
      if (down.size) retryLater(0);
    }
    // Our part is APPENDED as the last child of Stash's own root element, so every child of Stash keeps its type and
    // index and is updated in place, never remounted, also when App was first drawn before this patch existed (boot.js
    // arrives after the entry script). Measured on 7790 (0.31.1, App's root is a fragment): wrapping Stash's element
    // in a fragment of ours, before or after it, remounted Stash's tree on a direct load of /scenes and the scene list
    // stayed empty. After a failure our part draws nothing (SafeBoundary); the shape never changes.
    const ours = React.createElement(SafeBoundary, { key: "toasty-shell", shell: true }, React.createElement(ShellRoot));
    if (React.isValidElement(stashElement)) {
      const el = stashElement as React.ReactElement<{ children?: React.ReactNode }>;
      const c = el.props.children;
      const kids: React.ReactNode[] = Array.isArray(c) ? [...c, ours] : c === undefined ? [ours] : [c, ours];
      return React.cloneElement(el, undefined, ...kids);
    }
    return React.createElement(React.Fragment, null, stashElement as React.ReactNode, ours);
  } catch (e) {
    holdShell("shell not drawn", e); // Stash's App draws again on its next render, and so do we
    return stashElement;
  }
}

let mounted = false;
let shellSeen = false;

/** How long the nudge below waits for Stash's first page, and how often it looks. */
export const NUDGE_WAIT_MS = 10000;
const NUDGE_STEP_MS = 100;

/**
 * boot.js arrives by import() AFTER the entry script, so Stash may already have drawn App once without our patch
 * (measured on 7790, 0.31.1: at "/" the shell did not appear until the next navigation; on /scenes and /performers
 * Stash drew App again by itself). If no ShellRoot has mounted once Stash's page is up, send the router one popstate
 * for the SAME address and state: react-router reads the unchanged location and App draws again, with our patch.
 * Nothing navigates; at most once per page load.
 */
function nudgeIfNotDrawn(): void {
  const t0 = Date.now();
  const look = () => {
    try {
      if (shellSeen || state.failed) return;
      if (stashMarkup() === "loading" && Date.now() - t0 < NUDGE_WAIT_MS) {
        setTimeout(look, NUDGE_STEP_MS);
        return;
      }
      if (document.getElementById("root")) {
        window.dispatchEvent(new PopStateEvent("popstate", { state: window.history.state }));
      }
    } catch (e) {
      console.error("[toasty] shell not drawn", e);
    }
  };
  setTimeout(look, NUDGE_STEP_MS);
}

/** Registers the App patch once. Throws only if PluginApi itself is missing (boot catches it). */
export function mountShell(): void {
  if (mounted) return;
  mounted = true;
  hookBoundaries();
  injectStyle();
  reserveSideRoom();
  PluginApi.patch.after("App", afterApp);
  addEventListener("resize", () => down.size && retryLater(300)); // a boundary of ours that is down is drawn again after a resize
  nudgeIfNotDrawn();
  watchShellStylesheet();
}

function stackIsOurs(err: unknown, filename?: unknown): boolean {
  const r = err as { stack?: unknown } | null | undefined;
  const stack = r && typeof r.stack === "string" ? r.stack : "";
  const ours = `/plugin/${PLUGIN_ID}/`;
  return stack.includes(ours) || (!stack && typeof filename === "string" && filename.includes(ours));
}

/** Our own rejected promises are logged once each, never left as uncaught errors in Stash's console. Ours = the
 *  stack names a file served from /plugin/toasty-stash/.
 *  Its sibling, the error guard: an uncaught error of ours that no boundary sees (a throw inside an event handler of
 *  ours, such as a click: React rethrows it to the window) is logged once with our prefix. It is NOT swallowed (no
 *  preventDefault: the browser still reports it) and does not turn the plugin off: Stash and our navigation keep
 *  working after it (render errors go through the SafeBoundaries instead). Errors that are not ours are left alone. */
export function installRejectionGuard(): void {
  window.addEventListener("unhandledrejection", (ev: PromiseRejectionEvent) => {
    try {
      if (stackIsOurs(ev.reason)) {
        ev.preventDefault();
        console.error("[toasty] a background task failed", ev.reason);
      }
    } catch {
      /* never throw from here */
    }
  });
  const seen = typeof WeakSet !== "undefined" ? new WeakSet<object>() : null;
  window.addEventListener("error", (ev: ErrorEvent) => {
    try {
      const err = ev.error as unknown;
      if (!stackIsOurs(err, ev.filename)) return;
      if (err && typeof err === "object" && seen) {
        if (seen.has(err)) return;
        seen.add(err);
      }
      console.error("[toasty] an action of ours failed", err);
    } catch {
      /* never throw from here */
    }
  });
}

/** The shell stylesheet (dist/toasty-stash.css, added by Stash as a <link> to /plugin/toasty-stash/css). The shell is on
 *  only while the stylesheet's marker property is in effect (evaluate: shellCssOk), so until it arrives Stash's bar stays;
 *  its late arrival turns the shell on (reevaluateAll on the link's load). A failed load turns the plugin off for the page
 *  load (markShellFailed: Stash's bar back, nothing of ours left) with one log line (review nav-1 B1). */
export const SHELL_CSS_LINK_SELECTOR = `link[rel="stylesheet"][href*="/plugin/${PLUGIN_ID}/css"]`;
export const SHELL_CSS_WAIT_MS = 15000;
export function watchShellStylesheet(): void {
  try {
    const found = document.querySelector(SHELL_CSS_LINK_SELECTOR) as HTMLLinkElement | null;
    if (!found) {
      // Stash did not add it as this code knows: nothing to judge; the marker property alone decides (look again once the
      // page has loaded, in case the stylesheet came by another way after the first commits).
      if (document.readyState !== "complete") window.addEventListener("load", reevaluateAll, { once: true });
      return;
    }
    let link: HTMLLinkElement = found;
    link.addEventListener("load", reevaluateAll);
    let retries = 0; // a stylesheet that failed to arrive is asked for again (0.3 s, 0.9 s, 2.7 s) before the plugin turns off
    let waiting = false;
    const hasRules = (): boolean => {
      try {
        const s = link.sheet as CSSStyleSheet | null;
        return !!s && s.cssRules.length > 0;
      } catch {
        // Unreadable: from another origin it may have loaded; from Stash's own origin it failed (measured: Chromium gives a
        // failed request an unreadable sheet).
        try {
          return new URL(link.href).origin !== location.origin;
        } catch {
          return true;
        }
      }
    };
    const finished = (): boolean => {
      try {
        const e = performance.getEntriesByName(link.href)[0] as PerformanceResourceTiming | undefined;
        return !!e && e.responseEnd > 0;
      } catch {
        return false;
      }
    };
    let done = false;
    let finishedLooks = 0; // the download ended and still no rules on two looks 500 ms apart (parsing can lag the download)
    let t0 = Date.now();
    const judge = (failedEvent: boolean): void => {
      if (done || waiting) return;
      if (hasRules()) {
        done = true;
        reevaluateAll(); // loaded (perhaps before this watch began): decide again
        return;
      }
      if (!link.isConnected) {
        done = true; // Stash took its link out (its plugin list changed): not ours to judge
        return;
      }
      if (finished()) finishedLooks++;
      if ((failedEvent || finishedLooks >= 2) && retries < 3) {
        waiting = true;
        const n = retries++;
        setTimeout(() => {
          waiting = false;
          if (done || !link.isConnected) return;
          try {
            const next = document.createElement("link");
            next.rel = "stylesheet";
            const u = new URL(link.href);
            u.searchParams.set("r", String(n + 1));
            next.href = u.toString();
            next.addEventListener("load", reevaluateAll);
            next.addEventListener("error", () => judge(true));
            link.after(next);
            link = next;
            finishedLooks = 0;
            t0 = Date.now();
            setTimeout(() => judge(false), 500);
          } catch {
            done = true;
            if (!state.failed) markShellFailed();
          }
        }, 300 * 3 ** n);
        return;
      }
      if (failedEvent || finishedLooks >= 2 || Date.now() - t0 >= SHELL_CSS_WAIT_MS) {
        done = true;
        if (state.failed) return; // already off, and its line written
        markShellFailed();
        console.error("[toasty] stylesheet did not load", link.href);
        return;
      }
      setTimeout(() => judge(false), 500);
    };
    link.addEventListener("error", () => judge(true));
    setTimeout(() => judge(false), 0);
  } catch {
    /* never throw from here */
  }
}
