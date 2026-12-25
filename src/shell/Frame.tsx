/**
 * SH-INT Frame.tsx: the navigation as the mount's chrome (provideShellChrome, boot.ts). It puts the pieces together:
 *   - the top strip (SH-04: menu button, logo, search slot, Stash's New, other plugins' buttons, the gear) and the side panel
 *     (SH-02: the docked list from 1312 px, the drawer below it) with ONE panel state (Drawer.tsx sidePanel()) and one overlay
 *     history (Drawer.tsx shellOverlayHistory()); the menu button drives the panel (useSidePanel);
 *   - the drawer's top (menu button and logo again) is given to the panel as its header;
 *   - Stash's own entries (readStashNav, group "entry") go to the strip's gear;
 *   - the tab icon (the mark) and, on our own screens, the tab title: both put back when this frame goes away (the plugin
 *     turns off: the mount's safety net unmounts it), also when one of them fails halfway.
 * Nothing is caught here except to undo the tab icon / title before rethrowing: a throw reaches the mount's SafeBoundary,
 * which gives Stash's own top bar back (src/shell/mount.ts).
 */
import * as React from "react";
import { useHistory } from "react-router-dom";
import { Pressable } from "../ui/Pressable";
import { loadOrReload, resolveText, webText } from "../ui/text";
import type { RouteName, ShellFrameProps, StashNavItem } from "./api";
import type { ShellChromeProps } from "./mount";
import { holdShell, stashMarkup, useShellActive } from "./mount";
import { SIDE_PANEL_ID, disposeSidePanel, sidePanel, useSidePanel } from "./Drawer";
import { SideNav, baseHref, useStashNav } from "./SideNav";
import { frontPageShowsStash, onFrontPageShowsStash } from "./frontPage";
import { navModel, stashItemCurrent } from "./nav";
import { TopStripConnected, pageTitleFor } from "./TopStrip";
import { Logo, installTabIcon } from "./Logo";
import { ViewerHost } from "../viewer";

const ICON_LINK_ID = "toasty-tab-icon";

/** The tab icon of the mark; the returned function puts Stash's own icon back. If the install throws halfway, what it
 *  did is undone here before the error goes on. */
export function installTabIconSafely(doc: Document = document): () => void {
  const prior = Array.from(doc.querySelectorAll<HTMLLinkElement>("link[rel~='icon']"));
  const was = prior.map((l) => l.disabled);
  try {
    return installTabIcon(doc);
  } catch (e) {
    doc.getElementById(ICON_LINK_ID)?.remove();
    prior.forEach((l, i) => {
      l.disabled = was[i];
    });
    throw e;
  }
}

/** The name of one of our screens for the tab title (Home, Reels, Feed); other routes keep Stash's own title. */
function screenNameOf(route: ShellChromeProps["route"]): string | null {
  switch (route?.name as RouteName | undefined) {
    case "home": case "homePage": return resolveText(webText("webNavHome"));
    case "reels": return resolveText(webText("webNavReels"));
    case "feed": return resolveText(webText("webNavFeed"));
    case "saved": case "savedList": return resolveText(webText("webNavSaved"));
    default: return null;
  }
}

/** The tab title on our screens ("<screen> · Toasty Stash"); undone when the route or the frame goes away. */
function useTabTitle(route: ShellChromeProps["route"]): void {
  const name = route?.name ?? null;
  React.useEffect(() => {
    const screen = screenNameOf(route);
    const title = screen ? pageTitleFor(route?.name ?? null, screen) : null;
    if (!title) return;
    const before = document.title;
    const ours = resolveText(title);
    document.title = ours;
    // Stash's own page title (react-helmet) is written a frame later and may put its default back: keep ours while we are here.
    const el = document.querySelector("title");
    const keep = typeof MutationObserver !== "undefined" && el ? new MutationObserver(() => {
      if (document.title !== ours) document.title = ours;
    }) : null;
    keep?.observe(el as Element, { childList: true, characterData: true, subtree: true });
    return () => {
      keep?.disconnect();
      // Stash's own page may have set its title since: only our own is put back.
      if (document.title === ours) document.title = before;
    };
  }, [name]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** The tab icon only while the plugin is on (the mount's class set by us); put back when it turns off (review nav-1 B3). */
function useTabIcon(active: boolean): void {
  React.useEffect(() => (active ? installTabIconSafely() : undefined), [active]);
}

/** True while Stash's own front page is shown at "/" in place of Home (frontPage.ts fell back): Stash's title stays. */
function useFrontPageShowsStash(): boolean {
  const [, setTick] = React.useState(0);
  React.useEffect(() => {
    const off = onFrontPageShowsStash(() => setTick((n) => n + 1));
    setTick((n) => n + 1);
    return off;
  }, []);
  return frontPageShowsStash();
}

/** How long Stash's own entries may be missing on a page Stash has laid out before ONE line is logged. */
export const NAV_READY_WAIT_MS = 3000;
/** Stash's own entries could not be found (review nav-1 B2): our navigation is not marked ready, so the mount keeps
 *  Stash's bar (for now, never for the page load). While not ready, Stash's bar is read again every second (`recheck`
 *  redraws the frame, and useStashNav reads after every commit): a link that is back turns our navigation on again by
 *  itself. From NAV_READY_WAIT_MS on, on a page Stash has laid out: one line (holdShell logs once). */
function useNotReadyTurnsOff(ready: boolean, recheck: () => void): void {
  React.useEffect(() => {
    if (ready) return;
    let n = 0;
    const t = setInterval(() => {
      // from NAV_READY_WAIT_MS (3 s) on a page Stash has laid out: one line (holdShell logs once)
      if (++n > 2 && stashMarkup() === "ok") holdShell("Stash's own entries could not be read");
      recheck();
    }, 1000);
    return () => clearInterval(t);
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Home pressed while Home is shown (the logo, the Home row of the panel, the Home item of the rail; mouse or Enter; no navigation, no
 *  history entry): Home is asked to refresh and go to its top (owner 2026-11-16: "pressing 'home' when the user is already in home
 *  refreshes it"). Home listens for this event; the shell does not scroll for it. */
export const HOME_AGAIN_EVENT = "toasty:home-again";
function homeAgain(): void {
  window.dispatchEvent(new CustomEvent(HOME_AGAIN_EVENT));
}

/** A side-list row of the screen already shown, pressed again: straight to the top, no animation (the app's tab re-tap, D73:
 *  home_chip_list.dart _jumpToTop "A Home re-tap: straight to the top, no animation"). */
function reselectTop(id?: string): void {
  if (id === "home") homeAgain();
  else window.scrollTo({ top: 0 });
}

/** ShellFrameProps.currentId: Home, Reels or Feed on our routes, else the Stash item whose page is shown (exact match), else
 *  null. */
function currentIdOf(route: ShellChromeProps["route"], pathname: string, stash: ReadonlyArray<StashNavItem>): string | null {
  const name = route?.name;
  if (name === "home" || name === "homePage") return "home";
  if (name === "reels" || name === "feed") return name;
  if (name === "saved" || name === "savedList") return "saved";
  // Nested addresses too (at most one entry: stashItemCurrent leaves out a shorter section).
  const ours = /^\/plugins\/toasty\/(reels|feed|saved)(\/|$)/.exec(pathname);
  if (ours) return ours[1];
  const base = baseHref();
  const hit = stash.find((i) => "href" in i.target && stashItemCurrent(i.target.href, pathname, base));
  return hit ? hit.id : null;
}

/** An address under /plugins/toasty/ that no route of ours matches (REFINE-A 3): the not-found block, loaded on first need (never at start-up). */
const LazyNotFound = React.lazy(() => loadOrReload(() => import("./NotFound")));

export function ShellFrame(props: ShellChromeProps): React.ReactElement {
  const { route, pathname } = props;
  const panel = sidePanel();
  const side = useSidePanel(panel);
  // S2: a viewing page has no rail; read the form again whenever the address changes (before paint; the router's changes, Stash's included).
  React.useLayoutEffect(() => { panel.refresh(); panel.closeDrawer({ restoreFocus: false }); }, [panel, pathname]); // a page change (Back too) closes the drawer
  const router = useHistory();
  const { items: stash, ready } = useStashNav(pathname);
  const active = useShellActive();
  const frontIsStash = useFrontPageShowsStash();
  const [, bump] = React.useState(0);
  useNotReadyTurnsOff(ready, () => bump((n) => n + 1));
  useTabIcon(active);
  // Our tab title only while the plugin is on, and not while Stash's own front page stands in for Home (m3).
  const homeIsStash = frontIsStash && pathname === "/" && (route?.name === "home" || route?.name === "homePage" || route === null);
  useTabTitle(active && !homeIsStash ? route : null);
  // The frame goes away when the plugin turns off: the drawer's Escape listener and history entry go with it (m7).
  React.useEffect(() => () => disposeSidePanel(), []);

  const utilityItems = React.useMemo(() => stash.filter((i) => i.group === "entry"), [stash]);
  const onMenu = React.useCallback(() => {
    const opener = document.querySelector<HTMLElement>(`[data-toasty-strip] [aria-controls="${SIDE_PANEL_ID}"]`);
    panel.toggle(opener);
  }, [panel]);

  const atHome = pathname === "/" || route?.name === "home" || route?.name === "homePage";
  const homeHref = new URL("./", document.baseURI).pathname;
  const goHome = React.useCallback((): void => {
    if (atHome) homeAgain();
    else if (panel.view().drawerOpen) router.replace("/"); // the drawer's own entry becomes the page (B6)
    else router.push("/");
    panel.closeDrawer({ restoreFocus: false });
  }, [atHome, router, panel]);

  // The drawer's top repeats the start of the strip (the menu button stays under the pointer).
  const header = (
    <>
      <Pressable className="ts-icon-btn" onPress={() => panel.closeDrawer()} ariaLabel={webText("webNavMenuButton")}
        attrs={{ "aria-expanded": String(side.drawerOpen), "aria-controls": SIDE_PANEL_ID }}>
        <span className="ts-icon ts-icon--menu" aria-hidden="true" />
      </Pressable>
      <Logo href={homeHref} onPress={goHome} label={resolveText(webText("webNavHomeLink"))} />
    </>
  );

  const items = React.useMemo(() => navModel(stash), [stash]);
  // C-N01 as ShellFrameProps; its children are the top strip (Stash's own page is not a child: the frame sits beside it).
  const frame: ShellFrameProps = {
    side: side.side, docked: side.docked, drawerOpen: side.drawerOpen, items, currentId: currentIdOf(route, pathname, stash),
    onMenu, onCloseDrawer: panel.closeDrawer, onReselect: reselectTop,
    children: (
      <TopStripConnected route={route} pathname={pathname} menu={{ expanded: side.open, controls: SIDE_PANEL_ID }} onMenu={onMenu}
        utilityItems={utilityItems} onHomeAgain={homeAgain} stashPage={route === null || (frontIsStash && pathname === "/")} />
    ),
  };
  const { children, ...nav } = frame;
  return (
    <>
      {children}
      <SideNav {...nav} onCloseDrawer={panel.closeDrawer} header={header} ready={ready} form={side.form} />
      <ViewerHost />
      {route === null && pathname.startsWith("/plugins/toasty/") ? <React.Suspense fallback={null}><LazyNotFound onHome={() => router.push("/")} /></React.Suspense> : null}
    </>
  );
}
