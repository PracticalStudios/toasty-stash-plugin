/**
 * The small part of search/state.ts that the start-up script needs (the top strip's search field and the search intent): the
 * minimum length and the search page's address rules. state.ts re-exports all of it, so every other importer is unchanged.
 * Kept apart so that the rest of state.ts (name ranking, the scene filters) is not part of the start-up files: the build puts
 * a whole module into one output file, and a module used by the start-up script and by the lazily loaded search code would
 * ship with the start-up script (src/shell/boot.ts must stay small: CONVENTIONS "Size of a Stash page that is not ours").
 */
import { TOASTY_ROUTES } from "../shell/routeTable";
import type { SearchRoute } from "./api";

/** Fewest characters (after trimming) that run a search: Settings > Advanced default, settings_catalog_app.dart:294. */
export const SEARCH_MIN_CHARS = 2;

function baseOf(baseHref?: string): string {
  if (baseHref !== undefined) return baseHref;
  return typeof document !== "undefined" && document.baseURI ? document.baseURI : "http://localhost/";
}

export function underBase(relative: string, baseHref?: string): string {
  const u = new URL(relative, baseOf(baseHref));
  return u.pathname + u.search + u.hash;
}

/** Reads the query string of an address. Takes `location.search` ("?q=a%20b"), a bare query ("q=a"), or a whole href. Trimmed;
 *  a missing or unreadable `q` is "". */
export function searchRouteOf(search: string): SearchRoute {
  let s = search;
  const hash = s.indexOf("#");
  if (hash >= 0) s = s.slice(0, hash);
  const mark = s.indexOf("?");
  if (mark >= 0) s = s.slice(mark + 1);
  let q = "";
  try {
    q = new URLSearchParams(s).get("q") ?? "";
  } catch {
    q = "";
  }
  return { q: q.trim() };
}

/** The page's address for a route: `<base>plugins/toasty/search` with `?q=<encodeURIComponent(q)>` when q is not empty. */
export function searchHref(route: SearchRoute, baseHref?: string): string {
  const q = route.q.trim();
  const path = TOASTY_ROUTES.search.path.replace(/^\//, "");
  return underBase(path + (q === "" ? "" : "?q=" + encodeURIComponent(q)), baseHref);
}
