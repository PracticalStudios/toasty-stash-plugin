/**
 * SH-02 nav.ts: the navigation's data (api.ts "Navigation", rule SH2): Home, Reels, Feed with the app's labels and icons,
 * then Stash's own sections, then Stash's own entries. Loads on every Stash page (boot bundle): no t() here; the labels of
 * Home, Reels and Feed are `Text` values resolved by the component through ui/text.ts.
 *
 * Stash's own items. Their facts (paths, order, icon, behavior) are Stash 0.31.1's, read from its main bundle
 * (MainNavBar: its section list, the menuItems filter, the utility buttons, isLoggedIn = the "session" cookie). Their
 * LABELS are Stash's own messages in Stash's language, read through Stash's own react-intl: our shell is drawn inside
 * Stash's IntlProvider (measured on 7790: the strip's words follow Stash's language), so the frame passes
 * stashMessages(useIntl()). Their ICONS are Stash's own Font Awesome icons, drawn with Stash's own library at run time.
 * An item without its message is not listed (nothing invented), and stashNavReady() then keeps Stash's own bar
 * (review nav-1 B2). Stash's hidden bar is read only for Help's button and the readiness check.
 */
import * as React from "react";
import type { NavItem, StashNavItem, ToastyNavItem } from "./api";
import { webText } from "../ui/text";
import { tws } from "../core/stringsShell";

/** Home, Reels, Feed, Saved, in this order (item 8), with the app's names (navHome, navReels, navFeed) and glyphs. */
export const TOASTY_NAV_ITEMS: ReadonlyArray<ToastyNavItem> = [
  { kind: "toasty", id: "home", label: webText("webNavHome"), icon: { filled: "nav-home-filled", outline: "nav-home-outline" }, route: "home" },
  { kind: "toasty", id: "reels", label: webText("webNavReels"), icon: { filled: "nav-reels-filled", outline: "nav-reels-outline" }, route: "reels" },
  { kind: "toasty", id: "feed", label: webText("webNavFeed"), icon: { filled: "nav-feed-filled", outline: "nav-feed-outline" }, route: "feed" },
  { kind: "toasty", id: "saved", label: webText("webNavSaved"), icon: { filled: "nav-saved-filled", outline: "nav-saved-outline" }, route: "saved" },
];

/** Stash's sections in Stash's own order: menu id (also Stash's message id), page, Stash's own icon (its Font Awesome
 *  solid icon; Stash 0.31.1's bar, read from its bundle; the second name is the same icon's older name). */
const SECTIONS: ReadonlyArray<readonly [string, string, ReadonlyArray<string>]> = [
  ["scenes", "/scenes", ["faCirclePlay", "faPlayCircle"]],
  ["images", "/images", ["faImage"]],
  ["groups", "/groups", ["faFilm"]],
  ["markers", "/scenes/markers", ["faLocationDot", "faMapMarkerAlt"]],
  ["galleries", "/galleries", ["faImages"]],
  ["performers", "/performers", ["faUser"]],
  ["studios", "/studios", ["faVideo"]],
  ["tags", "/tags", ["faTag"]],
];
/** Stash's entries: our id, Stash's message id (its bar's titles), Stash's icon. */
const ENTRY: Readonly<Record<string, readonly [string, ReadonlyArray<string>]>> = {
  stats: ["statistics", ["faChartColumn", "faChartBar"]],
  settings: ["settings", ["faGear", "faCog"]],
  help: ["help", ["faCircleQuestion", "faQuestionCircle"]],
  logout: ["actions.logout", ["faRightFromBracket", "faSignOutAlt"]],
};
const BAR = "#root > nav.navbar";

/** What readStashNav needs of the page; every part is replaceable in tests. */
export interface StashNavEnv {
  readonly doc?: Document;
  /** Stash's own words: the message `id` in Stash's language through Stash's react-intl (the frame passes
   *  stashMessages(intl)), or null when Stash has no such message. Absent: no word is known, so no item is listed. */
  readonly messages?: (id: string) => string | null;
  /** Stash has a login (its "session" cookie is set). Default: read from document.cookie. */
  readonly loggedIn?: boolean;
  /** Open Stash's own Help dialog. Default: press Stash's own Help button (hidden in its bar). */
  readonly openHelp?: () => void;
}

/** The part of react-intl's IntlShape used here. */
export interface StashIntl {
  readonly messages?: Readonly<Record<string, unknown>>;
  readonly formatMessage: (d: { id: string }) => string;
}
/** Stash's own words through Stash's react-intl (the shell is drawn inside Stash's IntlProvider: measured, the strip's
 *  words follow Stash's language). A message Stash does not have gives null (never react-intl's fallback to the id). */
export function stashMessages(intl: StashIntl | null | undefined): (id: string) => string | null {
  return (id) => {
    try {
      if (!intl || !intl.messages || typeof intl.messages[id] !== "string") return null;
      const s = intl.formatMessage({ id });
      return typeof s === "string" && s.trim() ? s.trim() : null;
    } catch {
      return null;
    }
  };
}

function baseOf(doc: Document): string {
  const b = doc.querySelector("base")?.getAttribute("href");
  return b ? (b.endsWith("/") ? b : b + "/") : "/";
}

/** Stash's own icon, drawn at run time with Stash's own Font Awesome (PluginApi.libraries), never copied into the
 *  plugin (review nav-1 B5). A Stash without the library or the icon: an empty box of the same size. */
function glyph(names: ReadonlyArray<string>): { readonly render: () => React.ReactNode } {
  return {
    render: () => {
      let FA: unknown;
      let icon: unknown;
      try {
        const lib = typeof PluginApi !== "undefined" ? (PluginApi as unknown as { libraries?: Record<string, Record<string, unknown> | undefined> }).libraries : undefined;
        FA = lib?.ReactFontAwesome?.FontAwesomeIcon;
        const solid = lib?.FontAwesomeSolid;
        icon = solid ? names.map((n) => solid[n]).find((x) => !!x) : undefined;
      } catch {
        FA = undefined;
      }
      return FA && icon
        ? React.createElement(FA as React.ComponentType<Record<string, unknown>>, { icon, className: "ts-fa", "aria-hidden": "true" })
        : React.createElement("span", { className: "ts-fa", "aria-hidden": "true" });
    },
  };
}

/** True when Stash has a login: Stash's own check is the presence of the "session" cookie. */
export function stashLoggedIn(doc: Document = document): boolean {
  try {
    return /(?:^|;\s*)session=/.test(doc.cookie);
  } catch {
    return false;
  }
}

/** Stash's old menu key "movies" is its "groups". */
function menuKey(k: string): string {
  return k === "movies" ? "groups" : k;
}

/** The sections Stash shows with this Menu items setting (null: all, as in Stash), in Stash's order. */
export function expectedSections(menuItems: ReadonlyArray<string> | null): string[] {
  const shown = menuItems ? menuItems.map(menuKey) : null;
  return SECTIONS.map(([id]) => id).filter((id) => !shown || shown.includes(id));
}

/** Pages of Stash that the side list opens without a reload (Stash's own links are router links). */
export function isRouterEntry(item: StashNavItem): boolean {
  return "href" in item.target && item.id !== "logout";
}

/**
 * Stash's sections and entries in Stash's order, hidden ones left out (interface.menuItems; null means all, as in Stash).
 * `stash` is a StashNavEnv (or nothing). Labels are Stash's own messages (env.messages), never words scraped from its
 * hidden bar; an item without its message is left out (stashNavReady then keeps Stash's bar). Entries keep Stash's
 * order: Statistics, Settings, Help, Log out (only with a login). Hrefs are real links under the page's base.
 * Stash's hidden bar is read only for Help's button.
 */
export function readStashNav(stash: unknown, menuItems: ReadonlyArray<string> | null): ReadonlyArray<StashNavItem> {
  const env = (stash && typeof stash === "object" ? stash : {}) as StashNavEnv;
  const doc = env.doc ?? document;
  const word = env.messages ?? (() => null);
  const base = baseOf(doc);
  const hrefOf = (p: string) => base + p.replace(/^\//, "");
  const shown = expectedSections(menuItems);
  const out: StashNavItem[] = [];
  const add = (id: string, group: "section" | "entry", label: string | null, icon: ReadonlyArray<string>, target: StashNavItem["target"]) => {
    if (label) out.push({ kind: "stash", id, group, label, icon: glyph(icon), target });
  };

  for (const [id, path, icon] of SECTIONS) {
    if (!shown.includes(id)) continue;
    add(id, "section", word(id), icon, { href: hrefOf(path) });
  }
  const entry = (id: string, target: StashNavItem["target"]) => add(id, "entry", word(ENTRY[id][0]), ENTRY[id][1], target);
  entry("stats", { href: hrefOf("/stats") });
  entry("settings", { href: hrefOf("/settings") });
  // The plugin's own settings screen (owner 2026-11-19), right below Stash's Settings; Stash's own gear-with-sliders icon.
  word("settings") && add("tset", "entry", tws("webSettings"), ["faSliders"], { href: hrefOf("plugins/toasty/settings") });
  const helpButton = (): HTMLElement | null => doc.querySelector(BAR + " .navbar-nav > button.nav-utility") as HTMLElement | null;
  // Help opens Stash's own dialog through Stash's own (hidden) Help button: listed only when that button is there.
  if (env.openHelp || helpButton()) entry("help", { onPress: env.openHelp ?? (() => helpButton()?.click()) });
  if (env.loggedIn ?? stashLoggedIn(doc)) {
    // Stash's own Log out is a link to <base>logout (Stash draws it only with a login).
    entry("logout", { href: base + "logout" });
  }
  return out;
}

/** Path of a link of Stash's bar relative to the page's base ("/scenes"), or null. */
function barPathOf(a: Element, doc: Document): string | null {
  try {
    const raw = a.getAttribute("href");
    if (!raw) return null;
    const u = new URL(raw, doc.baseURI);
    const base = new URL(baseOf(doc), doc.baseURI).pathname;
    return u.pathname.startsWith(base) ? "/" + u.pathname.slice(base.length) : u.pathname;
  } catch {
    return null;
  }
}

/**
 * Are Stash's own entries all found (review nav-1 B2)? Settings and every section Stash shows with this Menu items
 * setting have Stash's own word, and every one of those sections is a link in Stash's own bar (the address Stash itself
 * uses, under the page's base). Only then may our navigation take the place of Stash's bar; otherwise Stash's bar stays.
 */
export function stashNavReady(items: ReadonlyArray<StashNavItem>, menuItems: ReadonlyArray<string> | null, doc: Document = document): boolean {
  if (!items.some((i) => i.id === "settings")) return false;
  const want = expectedSections(menuItems);
  if (!want.every((id) => items.some((i) => i.id === id))) return false;
  const inBar = new Set(Array.from(doc.querySelectorAll(BAR + " a[href]")).map((a) => barPathOf(a, doc)));
  return want.every((id) => inBar.has((SECTIONS.find(([s]) => s === id) as readonly [string, string, unknown])[1]));
}

/** Ours first, then Stash's sections, then Stash's entries (SH2). */
export function navModel(stash: ReadonlyArray<StashNavItem>): ReadonlyArray<NavItem> {
  return [...TOASTY_NAV_ITEMS, ...stash.filter((s) => s.group === "section"), ...stash.filter((s) => s.group === "entry")];
}

/** Is `path` the address `at` or under it, on a path-segment boundary ("/scenes" owns "/scenes/12", not "/scenesomething")? */
function underPath(at: string, path: string): boolean {
  return (path + "/").startsWith(at + "/"); // "/scenes/" is the address, its trailing slash and its sub-pages included
}
/** Is a Stash item the page being shown? Its own address or one under it (/scenes/12 is Scenes), unless another of Stash's
 *  sections is the longer match (/scenes/markers is Markers). So at most one item is current. */
export function stashItemCurrent(href: string, pathname: string, base = "/"): boolean {
  const rel = href.startsWith(base) ? "/" + href.slice(base.length) : href;
  return underPath(rel, pathname) && !SECTIONS.some(([, p]) => p.length > rel.length && underPath(p, pathname));
}
