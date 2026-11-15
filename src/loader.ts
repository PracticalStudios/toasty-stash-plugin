// SKELETON-OWNED. Pure helpers for loading plugin files on demand. No browser calls, so it is unit-testable.
// The build writes ES modules to plugin/dist/app/. Stash serves the plugin's `ui.assets` mapping
// ("/app": dist/app in the .yml) at /plugin/<pluginId>/assets/app/. Scripts cannot find their own folder
// (Stash joins all ui.javascript files into one URL), so the fixed path and document.baseURI are used.

export const PLUGIN_ID = "toasty-stash";
export const APP_PREFIX = "app";

/** URL of a file under dist/app, e.g. appUrl(base, "screens/blank.js", build). */
export function appUrl(baseHref: string, relPath: string, build: string): string {
  if (!/^[a-z0-9-]+(\/[a-z0-9-]+)*\.js$/.test(relPath)) throw new Error("bad app path: " + relPath);
  const url = new URL(`plugin/${PLUGIN_ID}/assets/${APP_PREFIX}/${relPath}`, baseHref);
  url.searchParams.set("v", build);
  return url.toString();
}

export function screenUrl(baseHref: string, name: string, build: string): string {
  if (!/^[a-z0-9-]+$/.test(name)) throw new Error("bad screen name: " + name);
  return appUrl(baseHref, `screens/${name}.js`, build);
}

/**
 * Which registered route an address belongs to. Stash 0.31.1 registers a plugin route as a plain react-router v5
 * <Route path component> inside a fragment (no <Switch>, no `exact`), so every route whose path is a PREFIX of the
 * address draws too: "/plugins/toasty/for-you" would also draw at "/plugins/toasty/for-you/styles/abc". The entry script
 * draws a registered route only when it is the most specific match: an exact match first, then the most path segments,
 * then the most fixed (non-":param") segments; on a tie the earlier route. Matching follows react-router v5 (segments,
 * case-insensitive, a trailing slash ignored, a ":param" takes one non-empty segment). Returns null when nothing matches.
 */
export function bestRoute(pathname: string, routes: ReadonlyArray<string>): string | null {
  const segs = (p: string) => p.split(/[?#]/)[0].split("/").filter((s, i, a) => i > 0 && !(s === "" && i === a.length - 1));
  const xs = segs(pathname);
  let best: string | null = null;
  let bestKey: [number, number, number] = [-1, -1, -1];
  for (const r of routes) {
    const ps = segs(r);
    if (xs.length < ps.length) continue;
    let ok = true;
    let statics = 0;
    for (let i = 0; i < ps.length && ok; i++) {
      if (ps[i].startsWith(":")) ok = xs[i] !== "";
      else {
        ok = ps[i].toLowerCase() === xs[i].toLowerCase();
        statics++;
      }
    }
    if (!ok) continue;
    const key: [number, number, number] = [xs.length === ps.length ? 1 : 0, ps.length, statics];
    if (key[0] > bestKey[0] || (key[0] === bestKey[0] && (key[1] > bestKey[1] || (key[1] === bestKey[1] && key[2] > bestKey[2])))) {
      best = r;
      bestKey = key;
    }
  }
  return best;
}

/** URL of the screens stylesheet (dist/app/screens.css): loaded once, when one of our own screens is first shown. */
export function screensCssUrl(baseHref: string, build: string): string {
  const url = new URL(`plugin/${PLUGIN_ID}/assets/${APP_PREFIX}/screens.css`, baseHref);
  url.searchParams.set("v", build);
  return url.toString();
}
