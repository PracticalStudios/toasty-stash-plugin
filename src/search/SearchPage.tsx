/**
 * SR-03 / SR-04: the search results page (G-SHELL-002, 007, 008, 009, 010, 011, 016, 017, 020, 023). Scope correction 1 item 10:
 * the scenes whose title (or whose matched name) has the words, as Home's scene cards in Home's grid, and a row of links to
 * Stash's own list pages of the other kinds with the words. No chips, sections, top-result row, suggestions or recent searches.
 *
 * Glue only: the query is src/search/controller.ts (SR-01), the cards, the grid with its footer-spinner paging and its place
 * are Home's (src/home/ChipList.tsx -> Grid.tsx -> RowCard.tsx), the card's address and click are src/home/itemOpen.ts, the
 * menus are src/home/menus.ts. This file adds the frame (heading, links row, top line), the waiting / empty / error looks and
 * the reveal.
 *
 * The words come from the ADDRESS (/plugins/toasty/search?q=...): the page calls applyRoute on mount and on every address
 * change. ONE controller lives for the page load, but only a RETURN uses what it kept: an arrival by Back / Forward (history
 * action POP) finds the same list and the list's own saved place (createListRestore, id "search:<words>") puts the scroll
 * back (G-SHELL-016); an arrival by a NEW navigation (PUSH: Enter in the field, a link; REPLACE: the same words entered again)
 * is a new search: it reads again, drops the saved place and starts at the top (the app's new search screen starts empty).
 * Leaving the page pauses the controller (reads aborted, Online subscription dropped). A reload reads (the controller is new).
 *
 * Reveal (search_state.dart:22,26; search_results.dart:537-600): nothing of the answer is drawn until the controller has the
 * deciding reads (it holds all of them back, so there is no flash of text results that then change); then the data region
 * fades in over 200 ms (instant under reduced motion). The skeleton before it has the final shape: the heading and the links
 * row are real (they need no data), the cards are placeholders.
 */
import * as React from "react";
import { useHistory, useLocation } from "react-router-dom";
import type { SearchController, SearchEntity, SearchReadKind, SearchState } from "./api";
import { createSearchController, createSearchSource, SEARCH_LINK_KINDS, SEARCH_MIN_CHARS, searchRouteOf, stashListHref } from "./api";
import type { PageView } from "./pageRules";
import { failedKindKey, isPlainClick, linkKindKey, pageViewOf, routerPathOf, topLineKey } from "./pageRules";
import { isConnectivityError } from "../core/errors";
import { watchSearchState } from "./suggest/session";
import type { BrowseItem, ItemOpenTarget } from "../home/api";
import { Center, ChipList } from "../home/ChipList";
import type { IconName, ListEndProps, MenuItemSpec, PressInfo, Text } from "../ui/props";
import type { StringKey } from "../core/strings";
import { itemHref, itemOpenTarget, stashHref } from "../home/itemOpen";
import { homeCardMenuForRightClick, homeCardMenuItems } from "../home/menus";
import type { HomeMenuDeps } from "../home/menus";
import { WATCH_LIST, WATCH_POSTER_STATE } from "../watch/address";
import { Menu } from "../ui/Menu";
import { keepFocusClear } from "../ui/keepFocusClear";
import { QuietLine } from "../ui/QuietLine";
import { Skeleton } from "../ui/Skeleton";
import { StateBlock } from "../ui/StateBlock";
import { resolveText, text, webText } from "../ui/text";
import { ensureScreensStylesheet, screenServices } from "../shell/screenServices";
import type { ScreenServices } from "../shell/screenServices";
import { ScreenFrame } from "../shell/ScreenFrame";

// ---------------------------------------------------------------------------------------------------------------------
// The page load's one controller
// ---------------------------------------------------------------------------------------------------------------------

interface SearchSession {
  readonly services: ScreenServices;
  readonly controller: SearchController;
}

let session: SearchSession | null = null;
const UNSEEN: unique symbol = Symbol("unseen");

ensureScreensStylesheet();

function searchSession(): SearchSession {
  if (session !== null) return session;
  const s = screenServices();
  // `navigate` is the field's Enter (submit); this page never submits, so it has nothing to do here.
  const controller = createSearchController({ platform: s.platform, source: createSearchSource(s.stash), online: s.online,
    navigate: () => undefined });
  session = { services: s, controller };
  watchSearchState(controller); // SG-01: stores a search that found something (reads the state only)
  return session;
}

function useSearchState(c: SearchController): SearchState {
  const [st, setSt] = React.useState<SearchState>(() => c.state());
  React.useEffect(() => {
    setSt(c.state());
    return c.subscribe(setSt);
  }, [c]);
  return st;
}

// ---------------------------------------------------------------------------------------------------------------------
// Small drawings
// ---------------------------------------------------------------------------------------------------------------------

const noop = (): void => undefined;
/** The no-results icon (the app's search_off): the kit's "search-off". */
const SEARCH_OFF: IconName = "search-off";

/** A strings key held as plain text (a key with no parameters) as a Text (Home's textOfKey). */
function textOfKey(key: StringKey): Text {
  return (text as unknown as (k: string) => Text)(key);
}

function footerOf(st: SearchState): ListEndProps["state"] {
  if (st.loadingMore) return "loadingMore";
  if (st.moreFailure !== null) return "moreFailed";
  return st.exhausted ? "exhausted" : "idle";
}

/** A link of Stash's (or our) page: a real anchor; a plain click moves inside the single-page app, a middle or Ctrl click is
 *  the browser's (a new tab). */
function PageLink(props: { readonly href: string; readonly className?: string; readonly onGo: (href: string) => void;
  readonly title?: string; readonly ariaLabel?: string; readonly children: React.ReactNode }): React.ReactElement {
  const { href, onGo } = props;
  return (
    <a className={props.className} href={href} title={props.title} aria-label={props.ariaLabel}
      onClick={(e) => { if (!isPlainClick(e)) return; e.preventDefault(); onGo(href); }}>
      {props.children}
    </a>
  );
}

/** C-W18: one plain text link per kind to Stash's own list page with the words (G-SHELL-010, 011). */
function LinksRow(props: { readonly q: string; readonly onGo: (href: string) => void }): React.ReactElement {
  return (
    <div className="ts-search-links" data-component="C-W18">
      <span className="ts-search-links__lead">{resolveText(text("searchInTitle"))}</span>
      <ul className="ts-search-links__list">
        {SEARCH_LINK_KINDS.map((kind) => {
          const label = resolveText(textOfKey(linkKindKey(kind)));
          const sentence = resolveText(webText("webSearchSeeAllInStash", { kind: label.toLowerCase() }));
          return (
            <li key={kind} className="ts-search-links__item">
              <PageLink className="ts-search-links__link" href={stashListHref(kind, props.q)} onGo={props.onGo}
                title={sentence} ariaLabel={sentence}>
                {label}
              </PageLink>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The one quiet line that names the entity the scenes belong to ("Scenes with <name>", the app's header of a name's scenes,
 *  search_top_result.dart searchScenesOfTitle); the name is a link to Stash's page of it. */
function TopLine(props: { readonly top: SearchEntity; readonly onGo: (href: string) => void }): React.ReactElement {
  const { top } = props;
  const MARK = "\u0001";
  const sentence = resolveText(text(topLineKey(top.kind), { name: MARK }));
  const at = sentence.indexOf(MARK);
  const before = at < 0 ? sentence : sentence.slice(0, at);
  const after = at < 0 ? "" : sentence.slice(at + 1);
  return (
    <p className="ts-search-top" data-component="C-SE03" data-top-kind={top.kind}>
      {before}
      <PageLink className="ts-search-top__name" href={stashHref(top.kind, top.id)} onGo={props.onGo}>{top.name}</PageLink>
      {after}
    </p>
  );
}

/** A name read that failed keeps its own quiet retry line (G-SHELL-009, search_results.dart:98-125, 400). */
function FailedLine(props: { readonly kind: SearchReadKind; readonly onRetry: () => void }): React.ReactElement {
  return (
    <QuietLine componentId="C-SE40" icon="error" text={text("searchGroupFailed", { kind: resolveText(textOfKey(failedKindKey(props.kind))) })}
      action={{ text: text("browseRetry"), onPress: props.onRetry }} />
  );
}

/** C-SE38: the skeleton's cards (Home's card skeleton rules: .ts-grid, .ts-card); announced as "Searching". */
function SearchLoading(props: { readonly dim: boolean }): React.ReactElement {
  const cards: React.ReactElement[] = [];
  for (let i = 0; i < 6; i++) {
    cards.push(
      <div key={i} className="ts-card" aria-hidden="true">
        <Skeleton shape="media" />
        <div className="ts-card__meta">
          <span className="ts-card__avatar"><Skeleton shape="circle" /></span>
          <div className="ts-card__text">
            <div className="ts-home-skel-title"><Skeleton shape="text" /></div>
            <div className="ts-home-skel-sub"><Skeleton shape="text" /></div>
          </div>
        </div>
      </div>,
    );
  }
  return (
    <div className={props.dim ? "ts-grid ts-search-loading is-dim" : "ts-grid ts-search-loading"} data-component="C-SE38"
      role="status" aria-label={resolveText(text("searchLoading"))} aria-busy="true">
      {cards}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------------------------------------------------

export default function Search(): React.ReactElement {
  const h = React.useMemo(searchSession, []);
  const s = h.services;
  const c = h.controller;
  const router = useHistory();
  const location = useLocation();
  const route = searchRouteOf(location.search);
  const q = route.q;
  const st = useSearchState(c);

  // The address is the truth: every change of the words starts (or keeps) that search. An arrival that is not Back / Forward is
  // a NEW search (`fresh`): it reads again, forgets the saved place and starts at the top. `arrived` is the navigation (its
  // key) already handled; until then the page waits (never a flash of the old list at its old place).
  const arrived = React.useRef<unknown>(UNSEEN);
  const freshArrival = arrived.current !== location.key && router.action !== "POP";
  React.useEffect(() => {
    const fresh = arrived.current !== location.key && router.action !== "POP";
    arrived.current = location.key;
    if (fresh) {
      s.restore.take("search:" + q);
      window.scrollTo(0, 0);
    }
    void c.applyRoute({ q }, { fresh });
  }, [c, s, router, q, location.key]);
  // Leaving the page: abort the reads still running and drop the Online subscription (the shown list stays for Back).
  React.useEffect(() => () => c.pause(), [c]);

  const read = pageViewOf(q, st, (x) => x.failure !== null && isConnectivityError(x.failure));
  const view: PageView = freshArrival && read.kind !== "idle" && read.kind !== "tooShort" ? { kind: "waiting", stalled: false } : read;

  // One reveal: only a page that was waiting in this mount fades in (a Back to a list already there appears at once).
  const waited = React.useRef(false);
  if (view.kind === "waiting") waited.current = true;

  // ---- opening (rule H6, as Home does it) ----
  const go = React.useCallback((href: string) => router.push(routerPathOf(href, document.baseURI)), [router]);
  const watchList = WATCH_LIST.search(q);
  const openTarget = React.useCallback((target: ItemOpenTarget, _item: BrowseItem) => {
    if (target.kind === "watch_page") {
      const href = target.href.includes("list=") ? target.href
        : target.href + (target.href.includes("?") ? "&" : "?") + "list=" + encodeURIComponent(watchList);
      router.push(routerPathOf(href, document.baseURI), target.poster !== null ? { [WATCH_POSTER_STATE]: target.poster } : undefined);
      return;
    }
    if ("href" in target) go(target.href);
  }, [go, router, watchList]);
  const open = React.useCallback((item: BrowseItem, _info: PressInfo) => openTarget(itemOpenTarget(item, "search"), item), [openTarget]);
  const hrefOf = React.useCallback((item: BrowseItem) => itemHref(item, undefined, watchList), [watchList]);

  // ---- the card menu (row 017): the button, the Menu key and a right click (which also offers "Open in new tab") ----
  const [menu, setMenu] = React.useState<{ readonly item: BrowseItem; readonly anchor: HTMLElement | { x: number; y: number } | null;
    readonly rightClick: boolean } | null>(null);
  const rightClick = React.useRef(false);
  const onMenu = React.useCallback((item: BrowseItem, info: PressInfo) => {
    const rc = rightClick.current;
    rightClick.current = false;
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setMenu({ item, anchor: info.at ?? active, rightClick: rc });
  }, []);
  const onBodyContextMenu = React.useCallback((e: React.MouseEvent<HTMLElement>) => {
    const target = e.target instanceof Element ? e.target : null;
    rightClick.current = target !== null && target.closest(".ts-card, .ts-tile") !== null;
    window.setTimeout(() => { rightClick.current = false; }, 0);
  }, []);
  const menuItems = React.useMemo<MenuItemSpec[]>(() => {
    if (menu === null) return [];
    // Search has no For you rows (the app's search card menu is Details only): forYou false, no feedback.
    const deps: HomeMenuDeps = { navigate: (t) => openTarget(t, menu.item), forYou: false, watchList };
    return menu.rightClick ? homeCardMenuForRightClick(menu.item, deps) : homeCardMenuItems(menu.item, deps);
  }, [menu, openTarget, watchList]);
  React.useEffect(() => {
    if (menu !== null && menuItems.length === 0) setMenu(null);
  }, [menu, menuItems]);

  // ---- retry: the first page again, a failed name's read, the stalled line's Retry (search_controller.dart retryAll) ----
  // retry() works in every phase: the first page again (error), the running reads again (loading), a failed load-more.
  const retryAll = React.useCallback(() => { void c.retry(); }, [c]);

  const folds = React.useCallback(() => null, []);
  const browseAllScenes = React.useCallback(() => go(new URL("scenes", document.baseURI).pathname), [go]);

  // ---- the data region ----
  let region: React.ReactNode = null;
  const fadeClass = waited.current ? "ts-search-page__data is-reveal" : "ts-search-page__data";
  if (view.kind === "waiting") {
    region = (
      <div key="waiting" className="ts-search-page__data">
        {view.stalled ? (
          <QuietLine componentId="C-SE39" icon="error" text={text("searchStalled")}
            action={{ text: text("browseRetry"), onPress: retryAll }} />
        ) : null}
        <SearchLoading dim={view.stalled} />
      </div>
    );
  } else if (view.kind === "error") {
    region = (
      <div key={"error:" + q} className={fadeClass}>
        <Center>
          <StateBlock componentId="C-SE40" kind="error" title={text("searchFailed")}
            action={{ text: text("browseRetry"), onPress: retryAll, icon: "refresh" }} />
        </Center>
      </div>
    );
  } else if (view.kind === "empty" || view.kind === "ready") {
    const failed = st.failedKinds.map((k) => <FailedLine key={k} kind={k} onRetry={() => void c.retry(k)} />);
    region = (
      <div key={"data:" + q} className={fadeClass}>
        {view.kind === "ready" && st.top !== null ? <TopLine top={st.top} onGo={go} /> : null}
        {failed}
        {view.kind === "empty" ? (
          <div className="ts-search-page__block">
            <StateBlock componentId="C-SE41" kind="empty" icon={SEARCH_OFF} title={text("searchNoResults", { query: q })}
              action={{ text: text("searchBrowseAllScenes"), onPress: browseAllScenes }} />
          </div>
        ) : (
          <div onContextMenuCapture={onBodyContextMenu}>
            <ChipList key={q} componentId="C-H23" phase="ready" items={st.items} layout={null} head={0} columns={4} grid="media"
              total={null} footer={footerOf(st)} refreshing={false} restoreIndex={null} empty={null} failure={null} folds={folds}
              onEndReached={() => void c.loadMore()} onRetry={retryAll} onRetryMore={() => void c.loadMore()} onOpen={open}
              onMenu={onMenu} onScrollIndex={noop} hrefOf={hrefOf} generation={undefined}
              restore={{ store: s.restore, listId: "search:" + q }} pinVar="--ts-search-pin-h" />
          </div>
        )}
      </div>
    );
  } else {
    // idle: nothing searched; tooShort: the words are shorter than the minimum (the app's own sentence for it).
    region = (
      <div key={view.kind} className="ts-search-page__block">
        <StateBlock componentId="C-SE15" kind="empty" icon="search"
          title={view.kind === "tooShort" ? text("searchMinChars", { count: SEARCH_MIN_CHARS }) : webText("webSearchEmpty")} />
      </div>
    );
  }

  const showFrame = view.kind !== "idle" && view.kind !== "tooShort";
  // The "Search in" row stays under the top strip while the results scroll (the app keeps its row above the list,
  // search_screen.dart 230-247). Its height goes to the screen as --ts-search-pin-h (the error block centres in the room under
  // it); the cards' scroll-margin-top (sr-03.css) reads it too, so a card, or a link or button inside a card, focused by Tab is
  // never left under the row.
  const pinRef = React.useRef<HTMLElement>(null);
  React.useLayoutEffect(() => {
    const pin = pinRef.current;
    const root = pin === null ? null : pin.parentElement;
    if (pin === null || root === null) return undefined;
    // U10 (the Feed's rule, G1; DL-09's guard): a row that would take more than a quarter of the window's height, or that with the strip
    // takes more than a third of it, or a window under 480 px high, does not pin the row: it scrolls with the list.
    const write = (): void => {
      const h = Math.ceil(pin.getBoundingClientRect().height);
      // X7 / U10: the strip and the row TOGETHER may cover about a third of the window (at 1024x600 and 200 % text they covered 40 %).
      const strip = parseFloat(getComputedStyle(document.body).paddingTop) || 0;
      const off = h > window.innerHeight * 0.25 || strip + h > window.innerHeight * 0.33 || window.innerHeight < 480;
      if (off) root.setAttribute("data-search-pin", "off"); else root.removeAttribute("data-search-pin");
      root.style.setProperty("--ts-search-pin-h", (off ? 0 : h) + "px");
    };
    const clear = (): void => { root.style.removeProperty("--ts-search-pin-h"); root.removeAttribute("data-search-pin"); };
    write();
    // U2: Firefox leaves a keyboard-focused control that is inside the window but under the strip or the pinned row where it is:
    // scroll it clear (src/ui/keepFocusClear.ts; keyboard focus only, never a mouse press).
    const stopFocus = keepFocusClear(root, () => {
      const strip = parseFloat(getComputedStyle(document.body).paddingTop) || 0;
      return root.hasAttribute("data-search-pin") ? strip : Math.max(strip, pin.getBoundingClientRect().bottom);
    }, (el) => pin.contains(el));
    window.addEventListener("resize", write);
    if (typeof ResizeObserver !== "function") return () => { stopFocus(); window.removeEventListener("resize", write); clear(); };
    const ro = new ResizeObserver(write);
    ro.observe(pin);
    return () => {
      stopFocus();
      window.removeEventListener("resize", write);
      clear();
      ro.disconnect();
    };
  }, [showFrame]);
  return (
    <ScreenFrame screen="search" className="ts-search-page">
      {showFrame ? (
        <header ref={pinRef} className="ts-search-page__head">
          <h1 className="ts-search-page__title ts-search-page__hidden" data-component="C-SE03">{resolveText(text("searchFor", { query: q }))}</h1>
          <LinksRow q={q} onGo={go} />
        </header>
      ) : null}
      {region}
      <Menu open={menu !== null && menuItems.length > 0} anchor={menu !== null ? menu.anchor : null} items={menuItems}
        onDismiss={() => setMenu(null)} />
    </ScreenFrame>
  );
}
