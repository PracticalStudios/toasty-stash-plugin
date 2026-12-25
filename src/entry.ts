import * as React from "react";
import manifest from "toasty:manifest";
import { appUrl, bestRoute, screenUrl, screensCssUrl } from "./loader";
import type { Stub } from "./sceneopen/stub";

// SKELETON-OWNED: never edited by screen pieces. The build generates `toasty:manifest` from src/screens/ (one route
// table entry per screen file) and src/shell/boot.ts (optional, loaded once at start), so adding a screen means adding
// files only. This classic script stays tiny: it holds no state; everything shared lives in the ES-module app folder
// (one copy of each module, see esbuild.config.js). React is Stash's own (PluginApi.React), never bundled.
// Page addresses are /plugins/toasty/... (not /plugin/..., which Stash answers with 404).

// "Is this address one of our screens" ("/" is Home; the address is read without Stash's base path), read at the moment of asking; false when it cannot be read.
function ours(): boolean {
  try {
    const b = new URL(document.baseURI).pathname.replace(/\/?$/, "/"), w = location.pathname, p = w.startsWith(b) ? "/" + w.slice(b.length) : w;
    return p === "/" || p.startsWith("/plugins/toasty/");
  } catch {
    return false;
  }
}

// The screens stylesheet (dist/app/screens.css) loads once, together with the first screen, and stays. A failed load is
// not remembered, so the next time a screen is shown it is tried again.
let screensCss: Promise<void> | null = null;
function loadScreensCss(): Promise<void> {
  if (!manifest.screensCss) return Promise.resolve();
  if (!screensCss) {
    const p = new Promise<void>((resolve, reject) => {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = screensCssUrl(document.baseURI, manifest.build);
      link.setAttribute("data-toasty", "screens-css");
      link.onload = () => resolve();
      link.onerror = () => {
        link.remove();
        reject(new Error("screens stylesheet failed to load"));
      };
      document.head.appendChild(link);
    });
    p.catch(() => {
      if (screensCss === p) screensCss = null;
    });
    screensCss = p;
  }
  return screensCss;
}

// A file of ours that Stash serves can fail to arrive for a moment (a navigation in the middle of a request, a busy server). The import is tried again a few
// times with a growing pause (0.3 s, 0.9 s, 2.7 s), each time under a new query so a remembered failure is not reused; the last failure is the caller's, as before.
// A module that arrived and then threw in its own code throws again (the browser keeps its error), so that failure still ends in the caller's safe path.
function importWithRetry(url: string, tries = 3): Promise<any> {
  const attempt = (n: number): Promise<any> => {
    let u = url;
    if (n > 0) { const x = new URL(url); x.searchParams.set("r", String(n)); u = x.toString(); }
    return import(/* @vite-ignore */ u).catch((e) => {
      if (n >= tries) throw e;
      return new Promise((go) => setTimeout(go, 300 * 3 ** n)).then(() => attempt(n + 1));
    });
  };
  return attempt(0);
}

// The Feed and Reels code is fetched once, on idle time, after one of our own screens has painted its first content (armed at start on "/" and
// /plugins/toasty/*, and from Lazy; it fetches only once our screen is shown, so never on a Stash page that is not ours; never in the start-up bundle). A module preload fetches the file and what it imports without running it, under the
// same address the router imports, so the first visit reuses it. A failed preload is silent: the real import has its own retry.
let screensPrefetched = false;
function prefetchScreens(): void {
  if (screensPrefetched) return;
  screensPrefetched = true;
  // The route is read at the moment of each fetch step: toasty-shown is sticky and also set on Stash's own pages, so it cannot say "ours".
  let done = false;
  let shownAt = 0;
  let mo: MutationObserver | null = null;
  // The reader left our screens before anything was fetched: everything pending ends, and a later visit to one of our screens arms it again (Lazy).
  const cancel = (): void => {
    if (done) return;
    done = true;
    if (mo) mo.disconnect();
    screensPrefetched = false;
  };
  const run = (): void => {
    if (!ours()) { screensPrefetched = false; return; }
    try {
      for (const name of ["feed", "reels"]) {
        if (!manifest.screens.some((s) => s.name === name)) continue;
        const link = document.createElement("link");
        link.rel = "modulepreload";
        link.href = screenUrl(document.baseURI, name, manifest.build);
        link.setAttribute("data-toasty", "prefetch");
        link.onload = () => link.remove();
        link.onerror = () => link.remove();
        document.head.appendChild(link);
      }
    } catch {
      /* the screens load on their first visit as before */
    }
  };
  const idle = (): void => {
    const ric = (window as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    if (typeof ric === "function") ric.call(window, run, { timeout: 4000 });
    else setTimeout(run, 2000);
  };
  const afterPaint = (): void => {
    try {
      requestAnimationFrame(() => requestAnimationFrame(idle)); // after the content's paint
    } catch {
      setTimeout(idle, 500);
    }
  };
  // Starts only once the screen's first real content is on the page (a list cell, a Home card, a ready reel), so it never competes with the first paint.
  // It watches only while our screen is shown (body.toasty-shown) and gives the content 15 s; an empty screen (no cell ever) then gets the prefetch 5 s
  // after it was shown. On a Stash page that is not ours the shown class never comes and nothing is fetched.
  const content = 'body.toasty-shown :is(.ts-vlist__cell, .ts-card__media, [data-component="C-R02"][data-ready="true"])';
  const go = (): void => {
    if (done) return;
    if (!ours()) { cancel(); return; }
    done = true;
    if (mo) mo.disconnect();
    afterPaint();
  };
  const check = (): void => {
    if (done) return;
    try {
      if (!ours()) { cancel(); return; }
      if (!document.body || !document.body.classList.contains("toasty-shown")) return;
      if (document.querySelector(content)) { go(); return; }
      if (!shownAt) { shownAt = Date.now(); setTimeout(() => { if (!done) go(); }, 5000); }
    } catch {
      /* no prefetch; the screens load on their first visit */
    }
  };
  try {
    mo = new MutationObserver(check);
    mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "data-ready"] });
    setTimeout(() => { if (!done && mo && !shownAt) mo.disconnect(); }, 15000);
    check();
  } catch {
    setTimeout(() => { if (document.body && document.body.classList.contains("toasty-shown")) go(); else cancel(); }, 6000);
  }
}

function Lazy(props: { name: string }): React.ReactElement | null {
  const [C, setC] = React.useState<React.ComponentType<any> | null>(null);
  React.useEffect(() => {
    let alive = true;
    // The files did not arrive (offline, a busy server): the app's words and Retry instead of a blank page (the shared strings may be the missing file, so plain words here);
    // Retry, or the browser coming back online, is one more try.
    const bad = (): React.ReactElement => React.createElement("center", { style: { padding: "2rem 1rem" } }, "Check your connection and try again. ", React.createElement("button", { className: "ts-btn", onClick: go }, "Try again"));
    const go = (): void => {
      Promise.all([importWithRetry(screenUrl(document.baseURI, props.name, manifest.build)), loadScreensCss()]).then(
        ([m]) => { if (alive) { setC(() => m.default); prefetchScreens(); } },
        (e) => { console.error("[toasty] screen failed to load:", props.name, e); if (alive) { setC(() => (window as any)._tsg || bad); addEventListener("online", go); } }
      );
    };
    go();
    return () => {
      alive = false;
      removeEventListener("online", go);
    };
  }, [props.name]);
  return C ? React.createElement(C) : null; // C is already wrapped in SafeBoundary by the build (esbuild.config.js)
}

// Stash draws every registered route whose path is a prefix of the address (no <Switch>, see bestRoute in loader.ts):
// a route draws its screen only when it is the most specific match, so an address shows exactly one screen.
const allRoutes: string[] = manifest.screens.reduce((a: string[], s) => a.concat(s.routes), []);
function routeComponent(route: string, name: string): React.FC<{ location?: { pathname?: unknown } }> {
  return (p) => {
    let mine = true;
    try {
      const path = p && p.location && p.location.pathname;
      if (typeof path === "string") {
        const best = bestRoute(path, allRoutes);
        // Settings has a bare route and a section route; Stash draws each in its own Route, so a move between them would remount the screen
        // (no leaving pane on the first click). The bare route's Route draws the screen for both addresses, the section route draws nothing.
        const own = manifest.screens.find((s) => s.name === name);
        mine = name === "settings" && best !== null && own !== undefined ? own.routes.indexOf(best) >= 0 && own.routes[0] === route : best === route;
      }
    } catch {
      mine = true; // never break Stash's route list over this check: draw as before
    }
    return mine ? React.createElement(Lazy, { name }) : null;
  };
}

// Scene open (SO-03, SO-04). The two patches below are registered while this script runs, so they are in place before Stash
// draws any page and Stash's own player never mounts on a taken-over scene. They stay tiny: the logic is in
// dist/app/sceneopen/stub.js (src/sceneopen/stub.ts), loaded on the first scene draw. Until it is there they draw nothing; if
// it cannot be used they draw Stash's own component with Stash's own props, both of them together (never both players, never none).
let sceneMod: { Stub: typeof Stub; markFailed: (why: string, e?: unknown, quiet?: boolean) => void } | null = null;
let sceneDead = false; // the takeover cannot be used on this page load: Stash's own components
let sceneLoad: Promise<void> | null = null;
const sceneWaiting = new Set<() => void>();
const sceneRedraw = () => sceneWaiting.forEach((f) => f());
// Falling back at glue level: the shell (if alive) must answer "Stash's page" too (src/sceneopen/off.ts holds the one door of
// door.ts; it is a module of its own so that it loads even when stub.js did not).
function sceneOff(why: string, e?: unknown, quiet?: boolean): void {
  if (sceneDead) return;
  if (sceneMod) {
    sceneMod.markFailed(why, e, quiet); // already showing: its failure state flips page and player in ONE pass, logs, and tells the shell
    return;
  }
  if (!quiet) console.error(`[toasty] scene takeover failed (${why}); Stash's own scene page and player are shown`, e);
  sceneDead = true;
  sceneRedraw();
  import(/* @vite-ignore */ appUrl(document.baseURI, "sceneopen/off.js", manifest.build)).then(
    (m) => typeof m.default === "function" && m.default(),
    () => {} // the shell then keeps its own answer; Stash's components are drawn all the same
  );
}
function loadSceneStub(): void {
  if (sceneLoad) return;
  sceneLoad = importWithRetry(appUrl(document.baseURI, "sceneopen/stub.js", manifest.build)).then(
    (m) => {
      if (sceneDead) return;
      if (typeof m.Stub === "function" && typeof m.markFailed === "function") sceneMod = m;
      else sceneOff("no stub");
    },
    (e) => sceneOff("the stub could not be loaded", e)
  ).then(sceneRedraw);
}
function SceneGlue(p: { kind: "Page" | "Player"; original: React.ComponentType<any>; props: Record<string, unknown> }): React.ReactElement | null {
  const [, tick] = React.useState(0);
  React.useEffect(() => {
    const f = () => tick((n) => n + 1);
    sceneWaiting.add(f);
    loadSceneStub();
    if (sceneMod || sceneDead) f();
    return () => {
      sceneWaiting.delete(f);
    };
  }, []);
  if (sceneDead) return React.createElement(p.original, p.props);
  return sceneMod ? React.createElement(sceneMod.Stub, p) : null;
}
function sceneComponent(kind: "Page" | "Player") {
  return (...a: unknown[]): React.ReactElement => {
    const original = a[a.length - 1] as React.ComponentType<any>;
    const props = (a.length > 1 && a[0] && typeof a[0] === "object" ? a[0] : {}) as Record<string, unknown>;
    return React.createElement(SceneGlue, { kind, original, props });
  };
}

// Stash can load this script twice and a second copy has its own module state: the page (window) itself holds the claim, as data-toasty-started does for the mount.
const mark = window as unknown as { _ts?: number };
if (mark._ts) {
  console.warn("[toasty] dup routes");
} else try {
  mark._ts = 1;
  // REFINE-A 6: Stash's own front page must not mount (and ask for its six lists) while Home's code is still arriving. This gate is the FrontPage
  // patch from the first moment: it draws nothing until the shell (frontPage.ts, through window._tsf) hands it Home, or, when the shell does not
  // start, Stash's own page (`own`). Not skeleton-neutral: SKELETON-OWNED file edited on the owner's brief (round 3).
  let front: ((...a: unknown[]) => unknown) | null = null;
  const hand = (f: (...a: unknown[]) => unknown): void => { front = f; window.dispatchEvent(new PopStateEvent("popstate", { state: history.state })); }; // the same redraw as mount.ts nudgeIfNotDrawn
  (window as unknown as { _tsf?: typeof hand })._tsf = hand;
  PluginApi.patch.instead("FrontPage", (...a: unknown[]) => (front ? front(...a) : null));
  // `own`: Stash's own front page, drawn when the shell failed, or has not come after 10 s (the veil's release): never an empty page under Stash's bar. A late shell still takes over.
  const own = (...a: unknown[]): unknown => React.createElement(a[a.length - 1] as React.ComponentType<any>, (typeof a[0] === "object" ? a[0] : {}) as object);
  setTimeout(() => { document.body?.classList.add("ts-r"); front || hand(own); }, 1e4);
  // The start-up hint (localStorage toasty.look, src/settings/lookHint.ts): the look goes on <html> now, before the first paint, and its ";u" says "leave Stash's own pages
  // unthemed" (the shell keeps it in step with the setting), so such a page never shows our ground first. `own` = not one of our screens ("/" and /plugins/toasty/).
  let wall = "171614";
  try {
    const h = localStorage.getItem("toasty.look") || "", q = h.replace(/;[au]/g, "").split(":"), e = document.documentElement;
    const n = q[0] === "s" ? (matchMedia("(prefers-color-scheme: dark)").matches ? q[1] : q[2]) : q[1];
    if (/^[dls]$/.test(q[0]) && /^[a-zA-Z]{1,16}$/.test(n)) {
      if (n !== "toasty") e.setAttribute("data-ts-look", n);
      wall = ({ light: "fff5e8", naturalLight: "fff", soft: "f1f1ef", paper: "faf3e9", naturalDark: "0f0f0f", naturalDim: "15202b", classic: "1a242c", graphite: "1f1f1f", black: "000" } as Record<string, string>)[n] || wall;
      if (q[0] === "l" || (q[0] === "s" && n === q[2])) e.setAttribute("data-ts-light", ""); // the one "light look" signal for CSS (set again by src/settings/applyLook.ts when a look is applied)
    }
    if (/;a/.test(h)) e.setAttribute("data-ts-buttons", "amber");
    if (/;u/.test(h) && !ours()) {
      const off = (): void => document.body.classList.add("toasty-theme-off");
      if (document.body) off(); else new MutationObserver((_, o) => { if (document.body) { o.disconnect(); off(); } }).observe(e, { childList: true });
    }
  } catch {
    /* Toasty, themed */
  }
  // The first-load veil (same rules as ld-01.shell.css: only with Stash's bar, until body.toasty-shown, never under toasty-theme-off, released after 10 s)
  // stands the moment this script runs, so it does not wait for the stylesheet to arrive. The ground colour is the dark theme's wall until the sheet's tokens apply; each look has its own wall at once (the looks' tokens arrive later, with looks.css; the walls are src/core/tokens.css --ts-wall).
  try {
    const g = "body:not(.toasty-theme-off):not(.toasty-shown):has(#root>nav.navbar)";
    const v = document.createElement("style");
    v.setAttribute("data-toasty", "veil");
    v.textContent = g + "{background:#" + wall + "}" + g + ":not(.ts-r) :is(#root>nav.navbar,#root>.main,.toasty-shell){opacity:0;pointer-events:none}";
    document.head.appendChild(v);
  } catch {
    /* the sheet's own rules still apply */
  }
  // A cold load at Home ("/") or one of our screens: the screens stylesheet is asked for now, in parallel with the shell's files, not after
  // the screen's module has run (the shell holds the page until it is in: mount.ts revealWhenDrawn).
  if (ours()) {
    loadScreensCss().catch(() => {});
    if (manifest.early) import(/* @vite-ignore */ appUrl(document.baseURI, "early.js", manifest.build)).then((m) => m.default(), () => {}); // the screen's files and Version, asked for before Stash has drawn the route (src/early.ts)
    prefetchScreens(); // Home at "/" imports home.js itself (frontPage.ts), not through Lazy: armed here too; it waits for our screen's content
  }
  for (const s of manifest.screens) {
    for (const route of s.routes) {
      PluginApi.register.route(route, routeComponent(route, s.name));
    }
  }
  // Both or none: Stash has no "unpatch", so a failure on the second registration is shown by the first one's glue (no stub).
  if (manifest.takeover) {
    try {
      PluginApi.patch.instead("ScenePage", sceneComponent("Page"));
      PluginApi.patch.instead("ScenePlayer", sceneComponent("Player"));
    } catch (e) {
      sceneOff("the patches could not be registered", e);
    }
  }
  if (manifest.boot) {
    // The shell (boot.js) failing to load or to start leaves the takeover without its frame: Stash's own page and player then.
    importWithRetry(appUrl(document.baseURI, "boot.js", manifest.build)).then(
      (m) => typeof m.default === "function" && m.default(),
      (e) => {
        hand(own);
        console.error("[toasty] boot failed; Stash is unaffected", e);
        // The plugin gave up: Stash's own page shows at once (the veil and the theme match nothing under this class, as when the
        // stylesheet fails: mount.ts markShellFailed), not after the veil's 10 s release.
        try { document.body.classList.add("toasty-theme-off"); } catch { /* the veil's own release still comes */ }
        if (manifest.takeover) sceneOff("the shell could not be loaded", e, true); // quiet: the boot line above is its one line (the shell is the takeover's frame)
      }
    );
  }
} catch (e) {
  console.error("[toasty] plugin did not start; Stash is unaffected", e);
}
