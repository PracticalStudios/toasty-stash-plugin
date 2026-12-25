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
import { resolveText, webText } from "../ui/text";
import type { Text } from "../ui/props";
import type { RouteName, StashNavItem, TopStripProps } from "./api";
import { Logo } from "./Logo";
import { Gear, settingsItemOf, useStashJobsRunning } from "./Gear";
import { SearchField } from "./SearchField";
import type { BuildStatusProps } from "./BuildStatus";
import { loadOrReload } from "../ui/staleChunk";

/** The room the search field must keep in the wide form, in the strip's own text size (prototype shell.js FIELD_MIN_EM:
 *  measured there: the placeholder needs 9.4 em, plus 9.6 em of padding, hint and button). */
export const FIELD_MIN_EM = 20;

let room: boolean | undefined;
/** Decided ONCE per page load, before the first paint (the keys are read synchronously from localStorage, as the index does): the copy is
 *  not done for this server and the backend is not marked unavailable or old. A read that throws counts as absent. */
function buildRoom(): boolean {
  const has = (p: string): boolean => { try { return localStorage.getItem(p + document.baseURI) !== null; } catch { return false; } };
  return room ??= !has("toasty.copydone.") && !has("toasty.buildroomoff.");
}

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
  /** C-N12: draws the build indicator. Called (at the strip's end, drawing nothing in flow) with the slot element
   *  `.ts-strip__status` and the page's path, on pages of ours only (not while `folded`). The connected strip loads it lazily. */
  readonly build?: (slot: HTMLElement | null, path: string | undefined) => React.ReactNode;
}
export type TopStripViewProps = TopStripProps & TopStripExtras;

/** The field's static form (the gallery's strip, which has no router): disabled, as drawn by the prototype. The connected strip
 *  draws the live field (SearchField.tsx, SR-02). */
export function StaticSearchField(props: { readonly placeholder: string }): React.ReactElement {
  return (
    <label className="ts-search__field" data-component="C-SE01">
      <input className="ts-search__input" data-component="C-SE18" type="search" disabled placeholder={props.placeholder} aria-label={props.placeholder} autoComplete="off" />
    </label>
  );
}

function iconSpan(name: string): React.ReactElement {
  return <span className={"ts-icon ts-icon--" + name} aria-hidden="true" />;
}

/** Decides the form by room. Returns the strip's ref; `narrow` and `searching` are state. */
export function useStripFit(onForm?: (f: TopStripProps["form"]) => void, initialSearching = false, folded = false): {
  ref: React.RefObject<HTMLElement>; narrow: boolean; compact: boolean; room: boolean; searching: boolean; setSearching: (on: boolean) => void;
} {
  const ref = React.useRef<HTMLElement>(null);
  // The room exists only while the probe is readable (latched: not readable -> readable, never back), so the code and the sheet never disagree.
  const [probed, setProbed] = React.useState(false);
  const wantRoom = !folded && buildRoom(); // no room on Stash's own pages
  const withRoom = wantRoom && probed;
  const lastR = React.useRef(0); // the room's last readable width in px (a text-size change updates it; an unreadable read keeps it)
  const [narrow, setNarrow] = React.useState(false);
  const [compact, setCompact] = React.useState(false);
  const [searching, setSearchingState] = React.useState(initialSearching);
  const latest = React.useRef({ narrow, compact, searching, folded, withRoom, wantRoom });
  latest.current = { narrow, compact, searching, folded, withRoom, wantRoom };
  const fit = React.useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const start = el.querySelector<HTMLElement>(".ts-strip__start");
    const end = el.querySelector<HTMLElement>(".ts-strip__end");
    if (!start || !end) return;
    const was = latest.current;
    const focusInField = !!el.querySelector(".ts-search")?.contains(document.activeElement); // U3: read before the classes move
    // The decision is a pure function of the strip's width and of widths measured the same way in every form, so a render can never change its own
    // inputs: the wide form is measured with the classes off, including has-build-room (the slot then adds 0 px in whichever group it sits, so no
    // number from elsewhere is ever subtracted from a box that holds the slot). The room's width R, read from the strip's hidden ::after probe
    // (sh-04.shell.css, the same 12.5rem), is only ever ADDED, to ask whether the full or the compact form leaves it.
    //   narrow  = the field would get under 20 em: exactly the strip's rule without the room (the room never costs the field);
    //   compact = the room is kept and the full form with the logo's word and all of R does not fit: the logo's word goes and the room shrinks
    //             to what is left (at most R), never below what the field's minimum leaves.
    el.style.removeProperty("--ts-room");
    el.classList.remove("is-narrow", "is-compact", "is-searching", "is-folded", "has-build-room"); // without the room the slot adds 0 px wherever it sits
    const cs = getComputedStyle(el);
    const gap = parseFloat(cs.columnGap) || 0;
    const em = parseFloat(cs.fontSize) || 16;
    const pad = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0); // a real number (NaN would read every form as fitting)
    const probe = parseFloat(getComputedStyle(el, "::after").width); // the sheet's 12.5rem in px; NaN or 0 when the sheet is not applied
    if (probe > 0 && probe < Infinity) lastR.current = probe;
    const R = was.withRoom ? lastR.current : 0;
    const floor = R > 0 ? Math.min(R, parseFloat(getComputedStyle(el, "::before").width) || 0) : 0; // the least the indicator's words need (the sheet's 7.5rem)
    if (was.wantRoom && !was.withRoom && lastR.current > 0) setProbed(true); // the room begins, once; the next fit measures it
    // CONTENT widths, never the grid's columns: the side columns are stretched (1fr) whenever the middle column is at its 640 px cap, and a stretched column
    // is as wide as the window leaves it, rounded to whole pixels. With the columns at max-content the two groups are exactly as wide as what is in them
    // (the slot adds 0 px), whatever the window is, so the answer cannot flip with the width's rounding.
    el.style.gridTemplateColumns = "max-content minmax(0, 1fr) max-content";
    const sw = start.getBoundingClientRect().width;
    const ew = end.getBoundingClientRect().width;
    const base = ew + 2 * gap + FIELD_MIN_EM * em + pad;
    const room = (w: number): number => el.clientWidth - w - base;
    const isNarrowWide = room(sw) < 0;
    let isNarrow = isNarrowWide;
    let isCompact = false;
    let roomNow = 0;
    if (!isNarrowWide && R > 0 && room(sw) < R) {
      el.classList.add("is-compact"); // the logo's word goes; what is left is the room
      roomNow = room(start.getBoundingClientRect().width);
      el.classList.remove("is-compact");
      if (roomNow < floor) isNarrow = true; // never less room than the shortest words need: the narrow form puts them in the middle
      else isCompact = true;
    }
    el.style.removeProperty("grid-template-columns");
    if (isCompact) el.style.setProperty("--ts-room", Math.min(R, roomNow) + "px");
    el.classList.toggle("has-build-room", was.withRoom);
    el.classList.toggle("is-narrow", was.narrow);
    el.classList.toggle("is-compact", was.compact);
    el.classList.toggle("is-folded", was.folded && !was.narrow);
    el.classList.toggle("is-searching", (was.narrow || was.folded) && was.searching);
    if (isCompact !== was.compact) setCompact(isCompact);
    if (isNarrow !== was.narrow) {
      setNarrow(isNarrow);
      if (!isNarrow && was.searching && !was.folded) setSearchingState(false); // the wide form shows the field itself (not while folded)
      if (isNarrow && !was.searching && focusInField) setSearchingState(true); // U3: the field had the focus: the narrow form opens it, focus and text kept
    }
  }, []);
  // The fit reads what is IN the two groups, so it also watches their children (the logo's mark arriving, a plugin's button, the New button), not only the
  // groups' boxes: a group's box does not move when its column is stretched. Observing an element twice does nothing.
  const watcher = React.useRef<ResizeObserver | null>(null);
  const watch = React.useCallback(() => {
    const el = ref.current, ro = watcher.current;
    if (!el || !ro) return;
    ro.observe(el);
    el.querySelectorAll(".ts-strip__start, .ts-strip__end").forEach((g) => {
      ro.observe(g);
      Array.from(g.children).forEach((c) => { if (!c.classList.contains("ts-strip__status")) ro.observe(c); });
    });
  }, []);
  React.useLayoutEffect(() => {
    fit();
    watch();
  });
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof ResizeObserver !== "undefined") {
      watcher.current = new ResizeObserver(fit);
      watch();
    }
    window.addEventListener("resize", fit);
    const fonts = (document as Document & { fonts?: { ready?: Promise<unknown> } }).fonts;
    void fonts?.ready?.then(fit);
    return () => {
      watcher.current?.disconnect();
      watcher.current = null;
      window.removeEventListener("resize", fit);
    };
  }, [fit, watch]);
  React.useEffect(() => {
    onForm?.(narrow ? "narrow" : "full");
  }, [narrow]);
  return { ref, narrow, compact, room: withRoom, searching, setSearching: setSearchingState };
}

/** C-N06. */
export function TopStrip(props: TopStripViewProps): React.ReactElement {
  const { search, newButton, pluginEntries, utility, onMenu, menu, home, navigate, labels } = props;
  const folded = props.folded === true;
  const { ref, narrow, compact, room: hasRoom, searching, setSearching } = useStripFit(props.onForm, props.initialSearching, folded);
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
  // C-N12: the slot always exists (0 px: its CSS gives it no content size), in the end group, or in the middle group in the narrow form.
  const [slotEl, setSlotEl] = React.useState<HTMLElement | null>(null);
  const slot = <span ref={setSlotEl} className="ts-strip__status" />;
  const menuName = webText("webNavMenuButton");
  return (
    <header ref={ref} className={classes("ts-root", "ts-strip", narrow ? "is-narrow" : "", compact ? "is-compact" : "", hasRoom ? "has-build-room" : "", folded && !narrow ? "is-folded" : "", open ? "is-searching" : "")} data-component="C-N06" data-toasty-strip="">
      <div className="ts-strip__start">
        <Pressable className="ts-icon-btn" onPress={onMenu} ariaLabel={menuName} attrs={{ "aria-expanded": String(menu.expanded), "aria-controls": menu.controls }}>
          {iconSpan("menu")}
        </Pressable>
        <Logo href={home.href} onPress={() => (home.current ? home.onReselect() : navigate(home.href))} label={labels.home} />
      </div>
      <div className="ts-strip__middle">
        {narrow ? slot : null}
        <button ref={findRef} className="ts-icon-btn ts-strip__find" type="button" aria-label={labels.search} aria-expanded={open} onClick={() => { const a = document.activeElement; before.current = a === findRef.current ? null : a; setSearching(true); }}>
          {iconSpan("search")}
        </button>
        <div className={"ts-search" + (open && folded && !narrow ? " is-unfold" : "")} role="search" data-search="" onBlur={folded ? (e) => { if (open && !e.currentTarget.contains(e.relatedTarget as Node | null)) { byBlur.current = true; setSearching(false); } } : undefined}>
          <button className="ts-icon-btn ts-search__back" type="button" aria-label={labels.closeSearch} onClick={() => setSearching(false)}>
            {iconSpan("arrow-back")}
          </button>
          {search({ overlay: open, onLeave: () => setSearching(false) }) ?? <StaticSearchField placeholder={labels.placeholder} />}
        </div>
      </div>
      <div className="ts-strip__end">
        {narrow ? null : slot}
        {newButton ? (
          <Pressable className="ts-btn ts-btn--sm" href={newButton.href} onPress={() => navigate(newButton.href)} labelText={labels.newButton}>
            <span className="ts-icon ts-icon--add ts-btn__icon" aria-hidden="true" />
            <span>{labels.newButton}</span>
          </Pressable>
        ) : null}
        <span className="ts-strip__plugins" data-component="C-N11">{pluginEntries.map((n, i) => <React.Fragment key={i}>{n}</React.Fragment>)}</span>
        {gearItem ? <Gear item={gearItem} jobsRunning={utility.jobsRunning} navigate={navigate} /> : null}
      </div>
      {!folded && props.build ? props.build(slotEl, props.path) : null}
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

/** C-N12 is its own chunk (the start-up files have no room for it): loaded once after the shell is up. A failed load is logged once
 *  and leaves the strip exactly as it is without it. */
let loadFailed = false;
function LazyBuild(p: BuildStatusProps): React.ReactElement | null {
  const [C, setC] = React.useState<React.ComponentType<BuildStatusProps> | null>(null);
  React.useEffect(() => {
    if (!loadFailed) void loadOrReload(() => import("./BuildStatus")).then((m) => setC(() => m.BuildStatus), (e) => { loadFailed = true; console.error("[toasty] the build indicator did not load; the strip stays as it is", e); });
  }, []);
  return C ? <C {...p} /> : null;
}
const connectedBuild: NonNullable<TopStripExtras["build"]> = (slot, path) => <LazyBuild slot={slot} path={path} />;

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
  // SR-02: the live field (a caller's own `search` still wins).
  const liveSearch: TopStripProps["search"] = (mode) => (
    <SearchField placeholder={labels.placeholder} clearLabel={labels.clearText ?? labels.placeholder} overlay={mode.overlay} onLeave={mode.onLeave}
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
      build={connectedBuild}
    />
  );
}

/** C-N12: the tab title of one of our screens ("<screen> · Toasty Stash"); `screen` is the screen's own name, which the caller
 *  has (a screen may use the app's texts; this file may not). null: Stash's own page keeps Stash's title. The signature differs
 *  from api.ts pageTitleOf(route) because the name cannot be looked up here without the app's strings table. */
export function pageTitleFor(route: RouteName | null, screen: string | null): Text | null {
  return route && screen ? webText("webPageTitle", { screen }) : null;
}
