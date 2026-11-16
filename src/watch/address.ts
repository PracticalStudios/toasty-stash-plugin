// WATCH-01: the addresses of the video watch page and the values its openers pass. Pure: no React, no PluginApi, no strings.
// (App: lib/app/router/routes.dart AppRoutes.playerScene, `/player/scene/:id?t=<s>&resume=ask`.)
//
//   /plugins/toasty/watch/<sceneId>?t=<start second>&resume=ask&list=<where the card was>
//
//  - `t`: start second. An explicit `t` never asks to resume (routes.dart: "an explicit startSeconds never prompts either").
//  - `resume=ask`: the opener is one that may ask to continue where it stopped (Home, For you, search: routes.dart 38-40).
//  - `list`: where the card was. NOT used by the watch page yet: the Up next group reads it with `parseWatchList`. Keep it
//    in the address untouched. The values are defined HERE and nowhere else (see WATCH_LIST below).
//
// The addresses are built under the page's base ("plugins/toasty/..." resolved against document.baseURI), like
// src/home/itemOpen.ts, so a Stash served under a sub-path keeps its prefix.

/** The router path pattern of the watch page (the same as TOASTY_ROUTES.watch.path: this file is a leaf and does not import it). */
export const WATCH_PATH = "plugins/toasty/watch/";
/** The Feed's full-screen pager (TOASTY_ROUTES.feedPlay, src/feedplay). */
export const FEED_PLAY_PATH = "plugins/toasty/feed/play/";

/** The value of `resume` that lets the watch page continue from Stash's saved second. */
export const WATCH_RESUME_ASK = "ask";
/** The location state key an opener uses to hand over the card's picture (a same-origin address), so the poster shows at once. */
export const WATCH_POSTER_STATE = "toastyPoster";
/** The location state key an opener uses to hand over the scene's file size, [width, height] in px (two numbers only), so the loading page already has the right form (W-12). Built by shape.ts `watchOpenState`. */
export const WATCH_SIZE_STATE = "toastySize";

/**
 * The values of `list`: where the user came from. The Up next group (G-WATCH-023) CONSUMES them: this module is the one
 * place that defines them. A value is `<source>` or `<source>:<detail>`; the detail is free text (it may contain ":").
 *   home:<chip id>   a Home row or chip (the chip id of the Home chip bar, e.g. "row:3", "saved:7")
 *   foryou           Home's For you chip or the For you screen
 *   search:<query>   the plugin's search results for <query>
 *   reels            Reels' "Open in player"
 *   marker           a marker card (the marker's second is `t`)
 *   feed             a video card of the Feed (no `t`, no `resume`: the app's Feed never asks to resume)
 * An unknown source parses to null: the consumer treats it as "no list".
 */
export const WATCH_LIST = {
  home: (chipId: string): string => "home:" + chipId,
  forYou: "foryou",
  search: (query: string): string => "search:" + query,
  reels: "reels",
  marker: "marker",
  /** A video opened from the Feed (until the Feed's full-screen pager exists: src/home/itemOpen.ts feedVideoTarget). */
  feed: "feed",
  /** A card of the watch page's own Up next (WATCH-04). The app's Up next is For you for the playing scene, not a list of its own, so
   *  nothing reads this to build a list: it only says where the address was opened from (a new tab, a copied address). */
  upNext: "upnext",
} as const;

export interface WatchListSource {
  readonly source: "home" | "foryou" | "search" | "reels" | "marker" | "feed" | "upnext";
  /** The chip id (home), the query (search), else "". */
  readonly detail: string;
}

/** Reads a `list` value back; null for an absent or unknown one. */
export function parseWatchList(value: string | null | undefined): WatchListSource | null {
  if (typeof value !== "string" || value === "") return null;
  const at = value.indexOf(":");
  const source = at < 0 ? value : value.slice(0, at);
  const detail = at < 0 ? "" : value.slice(at + 1);
  switch (source) {
    case "home": case "search": return { source, detail };
    case "foryou": case "reels": case "marker": case "feed": case "upnext": return { source, detail: "" };
    default: return null;
  }
}

export interface WatchQuery {
  /** Start second; null when absent or not a number of 0 or more. */
  readonly t: number | null;
  /** The raw `resume` value, or null. */
  readonly resume: string | null;
  /** The raw `list` value, or null (parseWatchList reads it). */
  readonly list: string | null;
}

/** Reads the watch address's query (`location.search`). Never throws. */
export function parseWatchQuery(search: string): WatchQuery {
  let q: URLSearchParams;
  try {
    q = new URLSearchParams(search);
  } catch {
    return { t: null, resume: null, list: null };
  }
  const rawT = q.get("t");
  const n = rawT === null || rawT.trim() === "" ? NaN : Number(rawT);
  return {
    t: Number.isFinite(n) && n >= 0 ? n : null,
    resume: q.get("resume") || null,
    list: q.get("list") || null,
  };
}

export interface WatchAddressOptions {
  /** Start second (a number of 0 or more is written, whole seconds; the rest is left out). */
  readonly t?: number | null;
  /** True: `resume=ask`. Left out when `t` is given (an explicit `t` never asks). */
  readonly askResume?: boolean;
  /** One of the WATCH_LIST values. */
  readonly list?: string | null;
}

function baseOf(baseHref?: string): string {
  if (baseHref !== undefined) return baseHref;
  return typeof document !== "undefined" && document.baseURI ? document.baseURI : "http://localhost/";
}

/** The address of the watch page for a scene, as path + query (same origin), under the page's base. */
export function watchHref(sceneId: string, opts?: WatchAddressOptions, baseHref?: string): string {
  const q = new URLSearchParams();
  const t = opts?.t;
  const hasT = typeof t === "number" && Number.isFinite(t) && t >= 0;
  if (hasT) q.set("t", String(Math.floor(t as number)));
  if (opts?.askResume === true && !hasT) q.set("resume", WATCH_RESUME_ASK);
  if (opts?.list) q.set("list", opts.list);
  const s = q.toString();
  const u = new URL(WATCH_PATH + encodeURIComponent(sceneId) + (s ? "?" + s : ""), baseOf(baseHref));
  return u.pathname + u.search + u.hash;
}

/** The address of the Feed's full-screen pager for a scene (src/feedplay). */
export function feedPlayHref(sceneId: string, baseHref?: string): string {
  const u = new URL(FEED_PLAY_PATH + encodeURIComponent(sceneId), baseOf(baseHref));
  return u.pathname + u.search + u.hash;
}

/** The watch address of a Stash scene address (`/scenes/12` or `/scenes/12?t=30`): Reels' "Open in player" builds the
 *  first and the pill turns it into the second. null for any other address (nothing changes then). */
export function watchHrefOfSceneHref(sceneHref: string, list: string | null, baseHref?: string): string | null {
  let u: URL;
  try {
    u = new URL(sceneHref, baseOf(baseHref));
  } catch {
    return null;
  }
  const m = /\/scenes\/([^/?#]+)\/?$/.exec(u.pathname);
  if (m === null) return null;
  let id: string;
  try {
    id = decodeURIComponent(m[1]);
  } catch {
    return null;
  }
  if (id === "" || id === "markers") return null;
  const t = u.searchParams.get("t");
  const n = t === null || t === "" ? NaN : Number(t);
  return watchHref(id, { t: Number.isFinite(n) ? n : null, list }, baseHref);
}

/** The router path of an address built above (the page's base removed: react-router's paths do not carry it). */
export function routerPathOf(href: string): string {
  const u = new URL(href, baseOf());
  const base = new URL(baseOf()).pathname.replace(/\/$/, "");
  const path = base && u.pathname.startsWith(base + "/") ? u.pathname.slice(base.length) : u.pathname;
  return path + u.search + u.hash;
}
