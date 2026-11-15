import * as React from "react";
import manifest from "toasty:manifest";
import { appUrl, bestRoute, screenUrl, screensCssUrl } from "./loader";

// SKELETON-OWNED: never edited by screen pieces. The build generates `toasty:manifest` from src/screens/ (one route
// table entry per screen file) and src/shell/boot.ts (optional, loaded once at start), so adding a screen means adding
// files only. This classic script stays tiny: it holds no state; everything shared lives in the ES-module app folder
// (one copy of each module, see esbuild.config.js). React is Stash's own (PluginApi.React), never bundled.
// Page addresses are /plugins/toasty/... (not /plugin/..., which Stash answers with 404).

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

function Lazy(props: { name: string }): React.ReactElement | null {
  const [C, setC] = React.useState<React.ComponentType<any> | null>(null);
  React.useEffect(() => {
    let alive = true;
    Promise.all([import(/* @vite-ignore */ screenUrl(document.baseURI, props.name, manifest.build)), loadScreensCss()]).then(
      ([m]) => alive && setC(() => m.default),
      (e) => console.error("[toasty] screen failed to load:", props.name, e)
    );
    return () => {
      alive = false;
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
      if (typeof path === "string") mine = bestRoute(path, allRoutes) === route;
    } catch {
      mine = true; // never break Stash's route list over this check: draw as before
    }
    return mine ? React.createElement(Lazy, { name }) : null;
  };
}

// Stash can load this script twice and a second copy has its own module state: the page (window) itself holds the claim, as data-toasty-started does for the mount.
const mark = window as unknown as { _ts?: number };
if (mark._ts) {
  console.warn("[toasty] dup routes");
} else try {
  mark._ts = 1;
  for (const s of manifest.screens) {
    for (const route of s.routes) {
      PluginApi.register.route(route, routeComponent(route, s.name));
    }
  }
  if (manifest.boot) {
    import(/* @vite-ignore */ appUrl(document.baseURI, "boot.js", manifest.build)).then(
      (m) => typeof m.default === "function" && m.default(),
      (e) => console.error("[toasty] boot failed; Stash is unaffected", e)
    );
  }
} catch (e) {
  console.error("[toasty] plugin did not start; Stash is unaffected", e);
}
