// SH-04 C-N06, C-N08, C-N10, C-N11, C-N12: the top strip. From the start: the menu button in the corner, the logo right after it
// (a click goes to Home), the search field in the middle, then Stash's own "New" button on list pages, the buttons other plugins
// add to Stash's bar, and Stash's Settings gear (spinning while Stash has jobs). There is no "More" menu and no rail. Stash's own
// bar is hidden by the mount (CSS only), not removed, so its keyboard shortcuts keep working.
//
// Narrow form (prototype shell.js fitStrip, FIELD_MIN_EM): when the room left for the search field would be under 20 em, the strip
// takes class `is-narrow`: the logo shows its mark only and the field becomes an icon button that opens the field across the strip
// (`is-searching`; Escape or the back arrow closes it). The switch is decided by measuring the WIDE form (the classes are taken
// off for the measurement and put back before anything is drawn), so it depends only on room and not on the current form: no flicker
// at the boundary. A resize observer covers window, text-size and content changes (plugin buttons arriving).
//
// Failures: nothing is caught here; the mount's SafeBoundary catches a throw and gives Stash's own bar back.
import * as React from "react";
import { Pressable, classes } from "../ui/Pressable";
import { Tooltip } from "../ui/Tooltip";
import { resolveText, webText } from "../ui/text";
import type { Text } from "../ui/props";
import type { RouteName, StashNavItem, TopStripProps } from "./api";
import { Logo } from "./Logo";
import { Gear, settingsItemOf, useStashJobsRunning } from "./Gear";
import { SearchField } from "./SearchField";

/** The room the search field must keep in the wide form, in the strip's own text size (prototype shell.js FIELD_MIN_EM:
 *  measured there: the placeholder needs 9.4 em, plus 9.6 em of padding, hint and button). */
export const FIELD_MIN_EM = 20;

/** Words of the field and its buttons that Stash itself has (read from Stash's language strings at run time by the connected
 *  strip; the gallery gives fixed ones). */
export interface TopStripLabels {
  readonly search: string;
  readonly closeSearch: string;
  readonly placeholder: string;
  /** Stash's own "New". */
  readonly newButton: string;
  /** The logo link's spoken name; default: the product name. */
  readonly home?: string;
  /** The search field's clear button (Stash's "Clear"); the live field only. */
  readonly clearText?: string;
}

/** What TopStripProps does not say (the menu button, the logo and the search mode are TopStripProps' `menu`, `home` and
 *  `search`; review r2 B3 lets these four stay here). */
export interface TopStripExtras {
  /** A plain click on a link of Stash's page (New, the gear, the logo when Home is not shown): hands it to the router. */
  readonly navigate: (href: string) => void;
  readonly labels: TopStripLabels;
  /** Gallery only: draw the narrow form with the field open. */
  readonly initialSearching?: boolean;
  /** Called when the form changes (for a frame that wants to know). */
  readonly onForm?: (form: TopStripProps["form"]) => void;
  /** The page is Stash's own: the search shows folded (a magnifier button that opens the field in place) unless the strip is
   *  already in the narrow form. The frame decides it from the address alone. */
  readonly folded?: boolean;
  /** The page's path: a move to another page folds an open field (folded strip only). */
  readonly path?: string;
}
export type TopStripViewProps = TopStripProps & TopStripExtras;

/** The field's static form (the gallery's strip, which has no router): disabled, as drawn by the prototype. The connected strip
 *  draws the live field (SearchField.tsx, SR-02). */
export function StaticSearchField(props: { readonly placeholder: string; readonly hint: string }): React.ReactElement {
  return (
    <label className="ts-search__field" data-component="C-SE01">
      <input className="ts-search__input" data-component="C-SE18" type="search" disabled placeholder={props.placeholder} aria-label={props.placeholder} autoComplete="off" />
      <span className="ts-search__key" aria-hidden="true" title={props.hint}>/</span>
    </label>
  );
}

function iconSpan(name: string): React.ReactElement {
  return <span className={"ts-icon ts-icon--" + name} aria-hidden="true" />;
}

/** A tooltip bubble whose words are a string Stash gave (the kit's Tooltip takes only a Text of ours). */
function Bubble(props: { readonly text: string; readonly placement: "below-start" | "below-end" }): React.ReactElement {
  return <span className={"ts-tooltip ts-tooltip--" + props.placement} role="tooltip" data-component="C-W02">{props.text}</span>;
}

/** Decides the form by room. Returns the strip's ref; `narrow` and `searching` are state. */
export function useStripFit(onForm?: (f: TopStripProps["form"]) => void, initialSearching = false, folded = false): {
  ref: React.RefObject<HTMLElement>; narrow: boolean; searching: boolean; setSearching: (on: boolean) => void;
} {
  const ref = React.useRef<HTMLElement>(null);
  const [narrow, setNarrow] = React.useState(false);
  const [searching, setSearchingState] = React.useState(initialSearching);
  const latest = React.useRef({ narrow, searching, folded });
  latest.current = { narrow, searching, folded };
  const fit = React.useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const start = el.querySelector<HTMLElement>(".ts-strip__start");
    const end = el.querySelector<HTMLElement>(".ts-strip__end");
    if (!start || !end) return;
    const was = latest.current;
    const focusInField = !!el.querySelector(".ts-search")?.contains(document.activeElement); // U3: read before the classes move
    // Measure the wide form: take both classes off, read, put them back to what React drew.
    el.classList.remove("is-narrow", "is-searching", "is-folded");
    const cs = getComputedStyle(el);
    const gap = parseFloat(cs.columnGap) || 0;
    const em = parseFloat(cs.fontSize) || 16;
    const pad = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
    const need = start.scrollWidth + end.scrollWidth + 2 * gap + FIELD_MIN_EM * em + pad;
    const isNarrow = el.clientWidth < need;
    el.classList.toggle("is-narrow", was.narrow);
    el.classList.toggle("is-folded", was.folded && !was.narrow);
    el.classList.toggle("is-searching", (was.narrow || was.folded) && was.searching);
    if (isNarrow !== was.narrow) {
      setNarrow(isNarrow);
      if (!isNarrow && was.searching && !was.folded) setSearchingState(false); // the wide form shows the field itself (not while folded)
      if (isNarrow && !was.searching && focusInField) setSearchingState(true); // U3: the field had the focus: the narrow form opens it, focus and text kept
    }
  }, []);
  React.useLayoutEffect(() => {
    fit();
  });
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const targets = [el, el.querySelector(".ts-strip__start"), el.querySelector(".ts-strip__end")].filter((x): x is Element => !!x);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(fit);
      targets.forEach((t) => ro?.observe(t));
    }
    window.addEventListener("resize", fit);
    const fonts = (document as Document & { fonts?: { ready?: Promise<unknown> } }).fonts;
    void fonts?.ready?.then(fit);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, [fit]);
  React.useEffect(() => {
    onForm?.(narrow ? "narrow" : "full");
  }, [narrow]);
  return { ref, narrow, searching, setSearching: setSearchingState };
}

/** C-N06. */
export function TopStrip(props: TopStripViewProps): React.ReactElement {
  const { search, newButton, pluginEntries, utility, onMenu, menu, home, navigate, labels } = props;
  const folded = props.folded === true;
  const { ref, narrow, searching, setSearching } = useStripFit(props.onForm, props.initialSearching, folded);
  const findRef = React.useRef<HTMLButtonElement>(null);
  const wasSearching = React.useRef(searching);
  // The field is shown across the strip (narrow form) or in place of the magnifier (folded, on Stash's own pages).
  const open = (narrow || folded) && searching;
  // Where the focus was when the field opened ("/" from the page): Escape gives it back there, else to the magnifier.
  const before = React.useRef<Element | null>(null);
  const byEscape = React.useRef(false);
  // U1: the field closed because the focus (or a press) went elsewhere: the focus stays where it went.
  const byBlur = React.useRef(false);
  const wasFolded = React.useRef(folded);
  React.useEffect(() => {
    const el = ref.current;
    if (searching && !wasSearching.current) {
      // The field takes focus; while it is still the static, disabled one (before SR-02) the back arrow does.
      const input = el?.querySelector<HTMLInputElement>(".ts-search__input");
      if (!(input && input === document.activeElement)) { // U3: a field that already has the focus keeps it and its selection
        (input && !input.disabled ? input : el?.querySelector<HTMLElement>(".ts-search__back"))?.focus();
        if (input && !input.disabled) input.select();
      }
    }
    if (!searching && wasSearching.current) {
      const a = document.activeElement;
      const back = byEscape.current ? before.current : null;
      if (byBlur.current) { /* leave the focus where it went */ }
      else if (back instanceof HTMLElement && back.isConnected && back !== document.body && !el?.contains(back)) back.focus();
      else if (!a || a === document.body || el?.contains(a)) findRef.current?.focus();
      byEscape.current = false;
      byBlur.current = false;
    }
    wasSearching.current = searching;
  }, [searching]);
  // Escape closes the open field (narrow form, or folded on Stash's pages), wherever the focus is.
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== "Escape") return;
      // SG-01: an open suggestion panel takes this Escape first (the field's key handler closes the panel); the next one closes the field
      if (document.querySelector(".ts-suggest") !== null) return;
      e.preventDefault();
      e.stopPropagation();
      byEscape.current = true;
      setSearching(false);
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [open]);
  // U8: a press anywhere outside the open folded field closes it (Stash's own widgets, such as the scene scrubber, stop the
  // default of a press, so no blur comes).
  React.useEffect(() => {
    if (!open || !folded) return;
    const onDown = (e: PointerEvent): void => {
      const t = e.target;
      if (t instanceof Node && ref.current?.querySelector(".ts-search")?.contains(t)) return;
      byBlur.current = true;
      setSearching(false);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [open, folded]);
  // A move to another page (or the page turning from Stash's to ours) folds the open field.
  React.useEffect(() => {
    if (folded) setSearching(false);
    else if (wasFolded.current && searching) { byBlur.current = true; setSearching(false); } // U9: a Stash page's open field does not follow Back to ours
    wasFolded.current = folded;
  }, [folded, props.path]);
  const gearItem = settingsItemOf(utility);
  const menuName = webText("webNavMenuButton");
  return (
    <header ref={ref} className={classes("ts-root", "ts-strip", narrow ? "is-narrow" : "", folded && !narrow ? "is-folded" : "", open ? "is-searching" : "")} data-component="C-N06" data-toasty-strip="">
      <div className="ts-strip__start">
        <Tooltip text={menu.expanded ? webText("webNavCloseMenu") : webText("webNavMenuOpen")} placement="belowStart">
          <Pressable className="ts-icon-btn" onPress={onMenu} ariaLabel={menuName} attrs={{ "aria-expanded": String(menu.expanded), "aria-controls": menu.controls }}>
            {iconSpan("menu")}
          </Pressable>
        </Tooltip>
        <Logo href={home.href} onPress={() => (home.current ? home.onReselect() : navigate(home.href))} label={labels.home} />
      </div>
      <div className="ts-strip__middle">
        <button ref={findRef} className="ts-icon-btn ts-tooltip-host ts-strip__find" type="button" aria-label={labels.search} aria-expanded={open} onClick={() => { const a = document.activeElement; before.current = a === findRef.current ? null : a; setSearching(true); }}>
          {iconSpan("search")}
          <Bubble text={labels.search} placement="below-end" />
        </button>
        <div className="ts-search" role="search" data-search="" onBlur={folded ? (e) => { if (open && !e.currentTarget.contains(e.relatedTarget as Node | null)) { byBlur.current = true; setSearching(false); } } : undefined}>
          <button className="ts-icon-btn ts-search__back" type="button" aria-label={labels.closeSearch} onClick={() => setSearching(false)}>
            {iconSpan("arrow-back")}
          </button>
          {search({ overlay: open, onLeave: () => setSearching(false) }) ?? <StaticSearchField placeholder={labels.placeholder} hint={resolveText(webText("webSearchKeyHint"))} />}
        </div>
      </div>
      <div className="ts-strip__end">
        {newButton ? (
          <Pressable className="ts-btn ts-btn--sm" href={newButton.href} onPress={() => navigate(newButton.href)} labelText={labels.newButton}>
            <span className="ts-icon ts-icon--add ts-btn__icon" aria-hidden="true" />
            <span>{labels.newButton}</span>
          </Pressable>
        ) : null}
        <span className="ts-strip__plugins" data-component="C-N11">{pluginEntries.map((n, i) => <React.Fragment key={i}>{n}</React.Fragment>)}</span>
        {gearItem ? <Gear item={gearItem} jobsRunning={utility.jobsRunning} navigate={navigate} /> : null}
      </div>
    </header>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The connected strip: reads what only Stash knows. (SH-INT draws it inside the frame.)
// ---------------------------------------------------------------------------------------------------------------------

/** Stash's own "New" on a list page, read from Stash's own (hidden) bar: Stash decides which pages get one and keeps the
 *  search text in the address, so we read its link instead of copying its list of pages. null: no New on this page. */
export function stashNewHref(doc: Document = document): string | null {
  const a = doc.querySelector<HTMLAnchorElement>("#root > nav.navbar .navbar-buttons a[href$='/new'], #root > nav.navbar .navbar-buttons a[href*='/new?']");
  return a ? a.getAttribute("href") : null;
}

/** The router path of a link of Stash's page (Stash's links carry the page's base path). */
export function toRouterPath(href: string, baseURI: string = document.baseURI): string {
  const u = new URL(href, baseURI);
  const base = new URL(baseURI).pathname.replace(/\/$/, "");
  const path = base && u.pathname.startsWith(base + "/") ? u.pathname.slice(base.length) : u.pathname;
  return path + u.search + u.hash;
}

/** Other plugins' buttons: Stash's own slot "MainNavBar.UtilityItems" drawn with nothing in it, so only what plugins add shows
 *  (a plugin adds its button by patching that component; the same buttons also stay in Stash's hidden bar). */
export function StashPluginEntries(): React.ReactElement | null {
  // A Stash without `components` keeps the plugin on, without other plugins' buttons (review nav-1 m10).
  const comps = typeof PluginApi !== "undefined" ? (PluginApi as unknown as { components?: Record<string, React.ComponentType<unknown> | undefined> }).components : undefined;
  const C = comps ? comps["MainNavBar.UtilityItems"] : undefined;
  return C ? <C /> : null;
}

export interface TopStripConnectedProps {
  readonly route: { readonly name: RouteName } | null;
  readonly pathname: string;
  /** The menu button's state (TopStripProps `menu`). */
  readonly menu: TopStripProps["menu"];
  readonly onMenu: () => void;
  /** Stash's entries (SH-02 readStashNav, group "entry"): the gear is the one with id "settings". */
  readonly utilityItems: ReadonlyArray<StashNavItem>;
  /** The search field of SR-02; absent until it exists (the static field is drawn). */
  readonly search?: TopStripProps["search"];
  /** Home was pressed while already on Home: its list goes to its top (H-006). */
  readonly onHomeAgain?: () => void;
  /** The page is Stash's own (the address matches none of our routes, or Stash's own front page stands in for Home): the search
   *  shows folded. */
  readonly stashPage?: boolean;
}

/** The strip as the frame draws it. Reads Stash's labels (react-intl), its job queue, its New link and the plugin slot. */
export function TopStripConnected(props: TopStripConnectedProps): React.ReactElement {
  const intl = PluginApi.libraries.Intl.useIntl();
  const router = PluginApi.libraries.ReactRouterDOM.useHistory();
  const location = PluginApi.libraries.ReactRouterDOM.useLocation();
  const jobsRunning = useStashJobsRunning();
  // New is read after Stash drew its bar for this address.
  const [newHref, setNewHref] = React.useState<string | null>(null);
  React.useEffect(() => {
    setNewHref(stashNewHref());
  });
  const navigate = React.useCallback((href: string) => router.push(toRouterPath(href)), [router]);
  const replaceTo = React.useCallback((href: string) => router.replace(toRouterPath(href)), [router]);
  const homeHref = new URL("./", document.baseURI).pathname;
  const atHome = props.pathname === "/" || props.route?.name === "home" || props.route?.name === "homePage";
  const onHomeAgain = React.useCallback((): void => {
    props.onHomeAgain?.();
  }, [props.onHomeAgain]);
  const library = resolveText(webText("webSearchLibrary")); // the app's searchHintLibrary
  const labels: TopStripLabels = {
    search: library,
    closeSearch: intl.formatMessage({ id: "actions.close" }),
    placeholder: library,
    newButton: intl.formatMessage({ id: "new" }),
    clearText: intl.formatMessage({ id: "actions.clear" }),
  };
  const onSearchPage = props.route?.name === "search" || /(^|\/)plugins\/toasty\/search\/?$/.test(props.pathname);
  const hint = resolveText(webText("webSearchKeyHint"));
  // SR-02: the live field (a caller's own `search` still wins).
  const liveSearch: TopStripProps["search"] = (mode) => (
    <SearchField placeholder={labels.placeholder} hint={hint} clearLabel={labels.clearText ?? labels.placeholder} overlay={mode.overlay} onLeave={mode.onLeave}
      navigate={navigate} replace={replaceTo} onSearchPage={onSearchPage} search={location.search} locationKey={location.key ?? ""}
      stashPage={props.stashPage === true} path={props.pathname} />
  );
  return (
    <TopStrip
      form="full"
      search={props.search ?? liveSearch}
      newButton={newHref ? { href: newHref } : null}
      pluginEntries={[<StashPluginEntries key="plugins" />]}
      utility={{ items: props.utilityItems, jobsRunning, form: "full" }}
      onMenu={props.onMenu}
      menu={props.menu}
      home={{ href: homeHref, current: atHome, onReselect: onHomeAgain }}
      navigate={navigate}
      labels={labels}
      folded={props.stashPage === true}
      path={props.pathname}
    />
  );
}

/** C-N12: the tab title of one of our screens ("<screen> · Toasty Stash"); `screen` is the screen's own name, which the caller
 *  has (a screen may use the app's texts; this file may not). null: Stash's own page keeps Stash's title. The signature differs
 *  from api.ts pageTitleOf(route) because the name cannot be looked up here without the app's strings table. */
export function pageTitleFor(route: RouteName | null, screen: string | null): Text | null {
  return route && screen ? webText("webPageTitle", { screen }) : null;
}
