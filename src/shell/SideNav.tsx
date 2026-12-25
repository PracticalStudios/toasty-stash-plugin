/**
 * SH-02 SideNav.tsx: the side list (C-N02 rows, C-N03 Stash's sections) docked in the "wide" form, and the same element as
 * the drawer otherwise (C-N05). Home, Reels, Feed (ours), a divider, Stash's sections, a divider, Stash's entries.
 * The minimized rail (C-N04, scope correction 2): a layer INSIDE the same element (div.ts-rail in nav#toasty-side; one panel, owner
 * 2026-11-24), three fixed entries: Home, Reels and Feed (Stash's sections show only in the open panel); shown in the "rail" form and
 * in the "wide" form while minimized (Drawer.tsx navFormFor). Opening the panel grows that element out of the rail (clip-path).
 * Called by the frame (SH-INT) inside provideShellChrome's component; the menu button and the logo (SH-04) are given
 * as `header` (the drawer repeats them at its top). Sets --toasty-side-w on <body>: the width the navigation takes from
 * the page NOW (the open panel's, the rail's, or 0px) for mount.ts, which moves Stash's page by it, and for every rule
 * that reads it. The navigation carries data-toasty-nav (mount.ts needs it).
 * Pressables are the kit's Pressable; texts: Home, Reels, Feed through resolveText; Stash's own words as read by nav.ts.
 * Nothing is caught here: a throw reaches the mount's safety net.
 */
import * as React from "react";
import { useHistory } from "react-router-dom";
import type { PinnedState } from "../ui/props";
import type { NavItem, ShellFrameProps, StashNavItem, ToastyNavId, ToastyNavItem } from "./api";
import { routeHref } from "./routes";
import { isRouterEntry, readStashNav, stashMessages, stashNavReady } from "./nav";
import type { StashIntl } from "./nav";
import { SIDE_PANEL_ID, useDrawerKeys } from "./Drawer";
import type { NavForm } from "./Drawer";
import { Pressable } from "../ui/Pressable";
import { resolveText, webText } from "../ui/text";
import type { Text } from "../ui/props";

/** The frame's props (ShellFrameProps, C-N01) without its children, which the frame draws itself. */
export interface SideNavProps extends Omit<ShellFrameProps, "children" | "onCloseDrawer"> {
  /** ShellFrameProps.onCloseDrawer; the frame passes the panel's closeDrawer, which also takes `restoreFocus: false` when
   *  something else takes focus (Help opens Stash's own dialog). */
  readonly onCloseDrawer: (opts?: { restoreFocus?: boolean }) => void;
  /** The menu button and the logo (SH-04), repeated at the top of the drawer (a slot ShellFrameProps has no field for). */
  readonly header?: React.ReactNode;
  /** Stash's own entries were all found (stashNavReady): only then is the list marked as our navigation (data-toasty-nav),
   *  which lets the mount hide Stash's bar (review nav-1 B2). Default true (the component gallery). */
  readonly ready?: boolean;
  /** The width form (Drawer.tsx navFormFor). Absent: "wide" when docked, else "none" (no rail). */
  readonly form?: NavForm;
}

type UseConfig = () => { data?: { configuration?: { interface?: { menuItems?: ReadonlyArray<string> | null; language?: string | null } } } };
const useConfigOrNone: UseConfig = (() => {
  try {
    const f = (PluginApi as unknown as { utils?: { StashService?: { useConfiguration?: unknown } } }).utils?.StashService?.useConfiguration;
    if (typeof f === "function") return f as UseConfig;
  } catch {
    /* Stash without it: every section shows, as Stash does when the setting is empty */
  }
  return () => ({});
})();

/** Stash's own items with Stash's own words (its react-intl), read after every commit (Stash's bar, which the readiness
 *  check and Help's button use, is drawn by the same commit); `ready`: Stash's entries were all found (stashNavReady). */
export function useStashNav(pathname: string): { readonly items: ReadonlyArray<StashNavItem>; readonly ready: boolean } {
  const conf = useConfigOrNone();
  const intl = PluginApi.libraries.Intl.useIntl() as unknown as StashIntl;
  const menuItems = conf?.data?.configuration?.interface?.menuItems ?? null;
  const [nav, setNav] = React.useState<{ items: ReadonlyArray<StashNavItem>; ready: boolean }>({ items: [], ready: false });
  const key = React.useRef("");
  React.useEffect(() => {
    const items = readStashNav({ messages: stashMessages(intl) }, menuItems);
    const ready = stashNavReady(items, menuItems);
    const k = (ready ? "1" : "0") + items.map((i) => i.id + "\u0001" + i.label + "\u0001" + ("href" in i.target ? i.target.href : "")).join("\u0002");
    if (k !== key.current) {
      key.current = k;
      setNav({ items, ready });
    }
  }); // after every commit: cheap (a few lookups), and the key keeps it from redrawing for nothing
  void pathname;
  return nav;
}

/** Stash's own items (useStashNav without the readiness). */
export function useStashItems(pathname: string): ReadonlyArray<StashNavItem> {
  return useStashNav(pathname).items;
}

let labelLogged = false;
/** The label of Home, Reels or Feed. They are the app's texts (navHome, navReels, navFeed); the app's table is not in the
 *  boot bundle, so until a screen registers the resolver (setAppTextResolver) the resolver is missing: one log line, and the
 *  item's own id stands in. Web keys for these three words are requested (hand-back). */
function toastyLabel(value: Text, id: string): string {
  try {
    return resolveText(value);
  } catch (e) {
    if (!labelLogged) {
      labelLogged = true;
      console.warn("[toasty] the names of Home, Reels and Feed have no web text yet; the ids are shown", e);
    }
    return id;
  }
}

export function baseHref(): string {
  const b = document.querySelector("base")?.getAttribute("href");
  return b ? (b.endsWith("/") ? b : b + "/") : "/";
}

interface RowProps {
  readonly item: NavItem;
  readonly current: boolean;
  readonly onDone: (opts?: { restoreFocus?: boolean }) => void;
  /** Go to an address under the page's base without a reload (Stash's router). */
  readonly go: (path: string) => void;
  /** Re-press of the current item of ours (ShellFrameProps.onReselect); absent: back to the top of the page. */
  readonly onReselect?: (id: ToastyNavId) => void;
  /** A pinned state for the component gallery (hover, pressed, focus). */
  readonly pin?: PinnedState;
  /** The rail's form of the row (C-N04): the icon over its label. */
  readonly rail?: boolean;
}

function Row(props: RowProps): React.ReactElement {
  const { item, current, onDone, go, onReselect, pin } = props;
  const rowClass = props.rail ? "ts-nav-item ts-nav-item--rail" : "ts-nav-item";
  const attrs: Record<string, string | undefined> = { "aria-current": current ? "page" : undefined };

  if (item.kind === "toasty") {
    const it: ToastyNavItem = item;
    const href = routeHref(it.route, {}); // Home is one address, "/" (the logo goes there too); /plugins/toasty/home still works and is shown as Home
    return (
      <Pressable
        className={rowClass}
        pin={pin}
        componentId="C-N02"
        href={href}
        attrs={attrs}
        onPress={() => {
          if (current) (onReselect ?? (() => window.scrollTo({ top: 0 })))(it.id); // re-pressing the current item: back to the top (C-N02)
          else go(href);
          onDone();
        }}
      >
        <span className="ts-nav-item__icon">
          <span className={"ts-icon ts-icon--" + it.icon.filled + " ts-nav-item__on"} aria-hidden="true" />
          <span className={"ts-icon ts-icon--" + it.icon.outline + " ts-nav-item__off"} aria-hidden="true" />
        </span>
        <span className="ts-nav-item__label">{toastyLabel(it.label, it.id)}</span>
      </Pressable>
    );
  }

  const target = item.target;
  const body = (
    <>
      <span className="ts-nav-item__icon">{item.icon.render()}</span>
      <span className="ts-nav-item__label">{item.label}</span>
    </>
  );
  if ("onPress" in target) {
    // Help: Stash's own dialog opens; the drawer closes without taking focus back from it.
    return (
      <Pressable
        className={rowClass}
        pin={pin}
        componentId="C-N02"
        attrs={{ ...attrs, "aria-haspopup": "dialog" }}
        onPress={() => {
          target.onPress();
          onDone({ restoreFocus: false });
        }}
      >
        {body}
      </Pressable>
    );
  }
  if (isRouterEntry(item)) {
    const base = baseHref();
    const path = "/" + target.href.slice(target.href.startsWith(base) ? base.length : 0).replace(/^\//, "");
    return (
      <Pressable
        className={rowClass}
        pin={pin}
        componentId="C-N02"
        href={target.href}
        attrs={attrs}
        onPress={() => {
          if (current) window.scrollTo({ top: 0 });
          else go(path);
          onDone();
        }}
      >
        {body}
      </Pressable>
    );
  }
  // Log out is Stash's own link: a plain link with no handler of ours.
  return (
    <Pressable
      className={rowClass}
        pin={pin}
      componentId="C-N02"
      href={target.href}
      attrs={attrs}
    >
      {body}
    </Pressable>
  );
}

export interface SideListViewProps {
  readonly items: ReadonlyArray<NavItem>;
  readonly currentOf: (item: NavItem) => boolean;
  readonly go: (path: string) => void;
  readonly onDone: (opts?: { restoreFocus?: boolean }) => void;
  readonly header?: React.ReactNode;
  readonly open: boolean;
  readonly minimized: boolean;
  readonly drawerOpen: boolean;
  /** A click on the scrim behind the open drawer (below 1312 px the drawer floats over the page, owner 2026-11-19). */
  readonly onScrim?: () => void;
  /** Re-press of the current item of ours (ShellFrameProps.onReselect). */
  readonly onReselect?: (id: ToastyNavId) => void;
  readonly navRef?: React.Ref<HTMLElement>;
  /** Component gallery only: pinned state of every row, and a style that keeps the list inside its frame. */
  readonly pin?: PinnedState;
  readonly style?: React.CSSProperties;
  /** See SideNavProps.ready. Default true. */
  readonly ready?: boolean;
  /** The panel is the drawer although the window is 1312 px or wider (the width form is not "wide": large text). Absent
   *  (the gallery): the stylesheet's width rule alone decides. */
  readonly drawerForm?: boolean;
  /** The rail layer (RailView) drawn inside the panel's element, and whether the panel is the rail now (its list hidden, clipped to the rail's width). */
  readonly rail?: React.ReactNode;
  readonly railed?: boolean;
  /** A click inside other plugins' entries (C-N11), in the capture phase (the open drawer closes and replaces). */
  readonly onPluginClick?: (e: React.MouseEvent<HTMLDivElement>) => void;
}

/** Menu entries that other plugins add to Stash's bar (Stash's own slot "MainNavBar.MenuItems", drawn with nothing in it,
 *  so only what plugins add shows), at the end of the sections list (review nav-1 B4; C-N11). The same entries stay in
 *  Stash's hidden bar. A Stash without the slot: nothing. */
export function StashPluginMenuEntries(props: { readonly onClickCapture?: (e: React.MouseEvent<HTMLDivElement>) => void } = {}): React.ReactElement | null {
  const comps = typeof PluginApi !== "undefined" ? (PluginApi as unknown as { components?: Record<string, React.ComponentType<unknown> | undefined> }).components : undefined;
  const M = comps ? comps["MainNavBar.MenuItems"] : undefined;
  return M ? <div className="ts-side__plugins" data-component="C-N11" onClickCapture={props.onClickCapture}><M /></div> : null;
}

/** The side list's markup, free of router, Stash and page state (the gallery draws it with fixed data). */
export function SideListView(props: SideListViewProps): React.ReactElement {
  const { items, currentOf, go, onDone, header, open, minimized, drawerOpen, pin } = props;
  const list = (rows: ReadonlyArray<NavItem>) => (
    <ul className="ts-side__group">
      {rows.map((i) => (
        <li key={i.kind + ":" + i.id}>
          <Row item={i} current={currentOf(i)} onDone={onDone} go={go} onReselect={props.onReselect} pin={pin} />
        </li>
      ))}
    </ul>
  );
  const ours = items.filter((i) => i.kind === "toasty");
  const sections = items.filter((i) => i.kind === "stash" && i.group === "section");
  const entries = items.filter((i) => i.kind === "stash" && i.group === "entry");
  const form = props.drawerForm ? " is-drawer-form" : "";
  const cls = "ts-root ts-side" + (open ? " is-open" : "") + (props.railed ? " is-railed" : "") + (minimized ? " is-min" : "") + form;
  return (
    <>
      {props.drawerForm ? <div className={drawerOpen ? "ts-side-scrim is-open" : "ts-side-scrim"} onClick={drawerOpen ? props.onScrim : undefined} /> : null}
      <nav ref={props.navRef} id={SIDE_PANEL_ID} className={cls} style={props.style} data-component="C-N05"
        data-toasty-nav={props.ready === false ? undefined : ""} aria-label={resolveText(webText("webNavMenuButton"))}>
        <div className="ts-side__top">{header}</div>
        <div className="ts-side__scroll">
          {list(ours)}
          {sections.length > 0 ? <hr className="ts-side__rule" /> : null}
          {sections.length > 0 ? list(sections) : null}
          {props.ready === false ? null : <StashPluginMenuEntries onClickCapture={props.onPluginClick} />}
          {entries.length > 0 ? <hr className="ts-side__rule" /> : null}
          {entries.length > 0 ? list(entries) : null}
        </div>
        {props.rail}
      </nav>
    </>
  );
}

/** The rail's three entries (C-N04, scope correction 2, owner 2026-11-17): Home, Reels and Feed. Stash's sections (Scenes,
 *  Studios, Performers and the rest) show only in the open panel, all alike; the rail has no fourth entry. */
export function railItems(items: ReadonlyArray<NavItem>): ReadonlyArray<NavItem> {
  return items.filter((i) => i.kind === "toasty");
}

export interface RailViewProps {
  readonly items: ReadonlyArray<NavItem>;
  readonly currentOf: (item: NavItem) => boolean;
  readonly go: (path: string) => void;
  readonly onDone: (opts?: { restoreFocus?: boolean }) => void;
  readonly onReselect?: (id: ToastyNavId) => void;
  /** The rail is laid out (the "rail" form, or the "wide" form: there it waits over the open panel for the cross-fade). */
  readonly shown: boolean;
  /** The rail is the navigation now (its entries show and take clicks). */
  readonly on: boolean;
  /** The "wide" form. */
  readonly docked: boolean;
  readonly railRef?: React.Ref<HTMLElement>;
  readonly pin?: PinnedState;
  readonly style?: React.CSSProperties;
}

/** The rail's markup (a layer inside the panel's nav element, not a navigation of its own; free of router and page state, like SideListView). Entries are the list's rows in their rail form:
 *  real links with the list's own behavior (Ctrl-click and middle click open a tab, a plain click moves without a reload,
 *  the current one is marked and pressed again goes to the top). No divider, no scrolling, nothing below the entries. */
export function RailView(props: RailViewProps): React.ReactElement {
  const cls = "ts-root ts-rail" + (props.shown ? " is-shown" : "") + (props.on ? " is-on" : "") + (props.docked ? " is-docked" : "");
  return (
    <div ref={props.railRef as React.Ref<HTMLDivElement>} className={cls} style={props.style} data-component="C-N04">
      <ul className="ts-rail__list">
        {props.items.map((i) => (
          <li key={i.kind + ":" + i.id}>
            <Row item={i} rail current={props.currentOf(i)} onDone={props.onDone} go={props.go} onReselect={props.onReselect} pin={props.pin} />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function SideNav(props: SideNavProps): React.ReactElement {
  const { items, currentId, side, docked, drawerOpen, onCloseDrawer, onReselect, header } = props;
  const form: NavForm = props.form ?? (docked ? "wide" : "none");
  const history = useHistory();
  const root = React.useRef<HTMLElement>(null);
  const railRef = React.useRef<HTMLElement>(null);
  const closeDrawer = React.useCallback(() => onCloseDrawer(), [onCloseDrawer]);
  const drawerRef = React.useRef(drawerOpen);
  drawerRef.current = drawerOpen;
  // The drawer has no history entry of its own (owner 2026-11-16), so a row always pushes a page: one Back goes back one page.
  // From the open drawer the panel closes and the page is pushed at once (no delay): the list keeps the place it last had at rest as the
  // place it saves on leaving (VirtualList: restPlace), so the panel's closing re-layout is not saved as the reader's place.
  const go = React.useCallback((path: string) => {
    const b = baseHref();
    const target = b !== "/" && path.startsWith(b) ? "/" + path.slice(b.length) : path;
    if (drawerRef.current) onCloseDrawer({ restoreFocus: false });
    history.push(target);
  }, [history, onCloseDrawer]);
  const shown = docked && side === "open"; // the panel pushes the page only when docked and open; the drawer floats over it (YouTube, owner 2026-11-19)
  const railShown = form === "rail" || (docked && side === "minimized");

  // Other plugins' entries (C-N11) chosen in the OPEN drawer behave as our rows (findings N1, N2): a plain click on a link of
  // this site moves with `replace` and closes the drawer, so the page costs one Back. The entry's own router link sees a
  // handled click (React Router skips a click whose default is prevented). Ctrl, Shift, middle click, another tab or site:
  // the link's own behavior. Anything else (a button of the plugin's): its own handler, then the drawer closes.
  const onPluginClick = React.useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (!drawerRef.current || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const t = e.target as Element | null;
    const a = t && typeof t.closest === "function" ? (t.closest("a[href]") as HTMLAnchorElement | null) : null;
    if (a && e.currentTarget.contains(a)) {
      const tgt = a.getAttribute("target");
      let u: URL | null = null;
      try {
        u = new URL(a.href, document.baseURI);
      } catch {
        u = null;
      }
      if ((tgt && tgt !== "_self") || a.hasAttribute("download") || !u || u.origin !== window.location.origin) return;
      e.preventDefault();
      go(u.pathname + u.search + u.hash);
      onCloseDrawer();
      return;
    }
    setTimeout(() => onCloseDrawer({ restoreFocus: false }), 0);
  }, [go, onCloseDrawer]);

  useDrawerKeys(root, drawerOpen, closeDrawer);

  // The room the navigation takes from Stash's page NOW (mount.ts moves .main by it; Stash's fixed elements and our screens
  // read it): the open panel's width (a transform moves it, never its width), the rail's, or 0px. When the user
  // switches the docked panel between open and the rail, body[data-toasty-side] ("opening" / "closing") is on for the length
  // of the move, so the panel's edge (transform) and the page's offset (margin-left) change together on one duration and curve
  // (sh-02.shell.css, M-046). Never on the first render, a resize, or a change of the width form.
  const prevSide = React.useRef<{ docked: boolean; side: string; drawer: boolean } | null>(null);
  const moveTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  // The attribute is set while rendering, BEFORE the commit changes the panel's class: another component's layout read between the
  // commit and a layout effect would otherwise compute the new style first, and the panel would jump (measured).
  const wasSide = prevSide.current;
  const dockMoves = !!wasSide && wasSide.docked && docked && wasSide.side !== side;
  const drawerMoves = !!wasSide && !wasSide.docked && !docked && wasSide.drawer !== drawerOpen; // the drawer's own toggle (menu button, scrim, Escape, a link)
  const sideMoves = dockMoves || drawerMoves;
  if (wasSide && wasSide.docked !== docked) document.body.removeAttribute("data-toasty-side"); // a form change (resize, text size) ends any move at once
  if (sideMoves) document.body.setAttribute("data-toasty-side", dockMoves ? (side === "open" ? "opening" : "closing") : drawerOpen ? "opening" : "closing");
  React.useLayoutEffect(() => {
    const b = document.body;
    prevSide.current = { docked, side, drawer: drawerOpen };
    if (sideMoves) {
      if (moveTimer.current !== null) clearTimeout(moveTimer.current);
      let ms = 140;
      try {
        const m = /^(\d+(?:\.\d+)?)ms$/.exec(getComputedStyle(b).getPropertyValue("--ts-dur-side").trim());
        if (m) ms = Number(m[1]);
      } catch { /* the default stands */ }
      moveTimer.current = setTimeout(() => { moveTimer.current = null; b.removeAttribute("data-toasty-side"); }, ms + 60);
    }
    const measured = (): HTMLElement | null => (shown ? root.current : railShown ? railRef.current : null);
    const set = () => {
      const el = measured();
      const px = el ? Math.round(el.getBoundingClientRect().width * 1000) / 1000 : 0; // fractional at large text: the page meets the edge exactly
      // Nothing measurable yet and never measured (no panel, or the shell not on yet, so it has no width): leave it unset, so the room
      // the mount kept from the first frame (--toasty-pre-w) stands until the panel measures.
      if (px === 0 && !b.style.getPropertyValue("--toasty-side-w")) return;
      b.style.setProperty("--toasty-side-w", px + "px");
    };
    set();
    const el = measured();
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, [docked, side, form, drawerOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => () => {
    if (moveTimer.current !== null) clearTimeout(moveTimer.current);
    document.body.removeAttribute("data-toasty-side");
    document.body.style.removeProperty("--toasty-side-w"); // nothing of ours stays on <body>
  }, []);

  const currentOf = (item: NavItem): boolean => currentId !== null && item.id === currentId;
  const rail = React.useMemo(() => railItems(items), [items]);
  const railed = railShown && !drawerOpen; // the one panel is the rail now (clipped to its width)
  return (
    <SideListView items={items} currentOf={currentOf} go={go} onDone={onCloseDrawer} header={header}
      open={docked ? side === "open" : drawerOpen} minimized={docked && side === "minimized"} drawerOpen={drawerOpen}
      onScrim={closeDrawer} onReselect={onReselect} navRef={root} ready={props.ready}
      drawerForm={!docked} onPluginClick={onPluginClick} railed={railed}
      rail={form !== "none" ? (
        <RailView items={rail} currentOf={currentOf} go={go} onDone={onCloseDrawer} onReselect={onReselect}
          shown on={railed} docked={docked} railRef={railRef} />
      ) : null} />
  );
}
