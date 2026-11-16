/**
 * SH-01 routes.ts: the typed route table of PLAN B11 at work (interface: src/shell/api.ts, "Routes").
 *
 * The table itself is TOASTY_ROUTES in api.ts. No route is registered here: the build registers one route per screen
 * file (src/screens/<Name>.tsx and its `export const routes`), and a unit test compares the build's manifest with the
 * registered rows of TOASTY_ROUTES. Home is also Stash's front page "/" (frontPage.ts), which is not a registered route.
 *
 * Paths here are ROUTER paths: what react-router's location.pathname, <Link to> and history.push use. Stash's router
 * has the page's <base> as its basename, so a Stash served under a sub-path needs nothing extra for those. For a plain
 * link outside the router (window.open, a copied address) use routeUrl, which puts the page's base in front.
 *
 * Pure: no React, no PluginApi; safe in the boot bundle (no strings table).
 */
import { TOASTY_ROUTES } from "./routeTable";
import type { RouteName, RouteParams, RouteQuery } from "./api";
import { sceneIdOfPath } from "../sceneopen/address";
import { stashShowsScene } from "../sceneopen/door";

const NAMES = Object.keys(TOASTY_ROUTES) as RouteName[];

function trimSlash(p: string): string {
  return p.length > 1 && p.endsWith("/") ? p.replace(/\/+$/, "") || "/" : p;
}

function fill(pattern: string, params: Readonly<Record<string, string>>): string {
  return pattern.replace(/:([A-Za-z][A-Za-z0-9]*)/g, (_m, key: string) => {
    const v = params[key];
    if (typeof v !== "string" || v === "") throw new Error(`routeHref: missing parameter "${key}" for ${pattern}`);
    return encodeURIComponent(v);
  });
}

function queryString(query: object | undefined): string {
  if (!query) return "";
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null || v === "") continue;
    q.set(k, String(v));
  }
  const s = q.toString();
  return s ? "?" + s : "";
}

/** The router path of a route, with its parameters filled in (encoded) and its query (empty values left out).
 *  Throws on a missing parameter (a programming error, never user input). */
export function routeHref<R extends RouteName>(name: R, params: RouteParams[R], query?: RouteQuery[R]): string {
  const row = TOASTY_ROUTES[name];
  if (!row) throw new Error("routeHref: unknown route " + String(name));
  return fill(row.path, (params ?? {}) as Readonly<Record<string, string>>) + queryString(query);
}

/** The full address of a route under the page's base (for links outside the router). `baseHref` defaults to
 *  document.baseURI (Stash's <base href>). */
export function routeUrl<R extends RouteName>(name: R, params: RouteParams[R], query?: RouteQuery[R],
  baseHref: string = document.baseURI): string {
  return new URL(routeHref(name, params, query).replace(/^\//, ""), baseHref).toString();
}

interface Compiled {
  readonly name: RouteName;
  readonly re: RegExp;
  readonly keys: ReadonlyArray<string>;
}

const COMPILED: ReadonlyArray<Compiled> = NAMES.map((name) => {
  const keys: string[] = [];
  const src = TOASTY_ROUTES[name].path
    .split("/")
    .map((seg) => {
      if (seg.startsWith(":")) {
        keys.push(seg.slice(1));
        return "([^/]+)";
      }
      return seg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    })
    .join("/");
  return { name, re: new RegExp("^" + (src || "/") + "$"), keys };
});

/** Which route a router pathname is; null for a page of Stash (or an unknown /plugins/toasty/ address). A trailing
 *  slash is ignored; parameters are decoded. Never throws.
 *  SO-09: a scene address of Stash (`/scenes/<id>`) that the takeover shows in the Home player is the "watch" route, so the shell's frame, top
 *  strip, tab title, theme classes and viewer checks agree with the page; one Stash shows itself (the door, a scene with no file, the takeover
 *  off: sceneopen/door.ts) is null, a page of Stash. */
export function matchRoute(pathname: string): { readonly name: RouteName; readonly params: Readonly<Record<string, string>> } | null {
  if (typeof pathname !== "string") return null;
  const p = trimSlash(pathname.split(/[?#]/)[0] || "/");
  for (const c of COMPILED) {
    const m = c.re.exec(p);
    if (!m) continue;
    const params: Record<string, string> = {};
    let ok = true;
    c.keys.forEach((k, i) => {
      try {
        params[k] = decodeURIComponent(m[i + 1]);
      } catch {
        ok = false;
      }
    });
    if (ok) return { name: c.name, params };
  }
  const sceneId = sceneIdOfPath(p);
  if (sceneId !== null && !stashShowsScene(sceneId)) return { name: "watch", params: { sceneId } };
  return null;
}

/** The registered paths of the table (what the screen files must declare, no more, no less). */
export function registeredPaths(): ReadonlyArray<string> {
  return NAMES.filter((n) => TOASTY_ROUTES[n].registered).map((n) => TOASTY_ROUTES[n].path);
}

/** The registered paths of one screen file (src/screens/<screen>.tsx). */
export function pathsOfScreen(screen: string): ReadonlyArray<string> {
  return NAMES.filter((n) => TOASTY_ROUTES[n].registered && TOASTY_ROUTES[n].screen === screen)
    .map((n) => TOASTY_ROUTES[n].path);
}
