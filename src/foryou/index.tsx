/**
 * FY-07: the For you screen (PLAN row FY-07). Glue only: the controls page (FY-02) with the styles list (FY-04: cards, menu, name
 * dialog), the style editor page (FY-04) and the Never show page (FY-05) with its search window, joined on the per-page-load objects
 * of src/shell/screenServices.ts (the settings, the feedback, the data layer, the one toast host). The address says which page is
 * drawn: /plugins/toasty/for-you (controls), /plugins/toasty/for-you/styles/<id> (editor), /plugins/toasty/for-you/never-show.
 * Each page is a real address: the controls page's Customize / style edit and Never show row push the address (Back returns to the
 * controls page at its scroll place); a reload on any of the three draws that page.
 *
 * Adapters (a piece lacks something; the smallest stand-in, listed in the hand-back):
 *  - The title bars of the controls page and the Never show page (with its + button) are drawn here from the kit's sheet header
 *    classes, as the editor draws its own (the kit's Sheet has no slot for the +).
 *  - The editor's `auto` inputs (ForYouAutoInputs): the backend's db_state (rating and play coverage) through forYouAutoOf; the
 *    favorites count and Popular's O-count share from the service's additive reader (service.ts autoReads: favorites by the three id
 *    reads, the O-count share by two count reads: the app's foryou_settings.dart:273-309), the known count from the store's state
 *    (likedItems + feedInteractions); a value that could not be read stays 0. `indexed` is the library copy's `complete`.
 *  - The scroll place of the controls page on Back (a module variable restored after the page has drawn).
 *  - Focus (B-KEYS, review foryou-1 B7): a page that arrives focuses its h1; Back or Close to the controls page focuses the element that
 *    opened the sub-page (a module variable next to the scroll place), else the h1; Escape on the editor and the Never show page does
 *    what their Close does when no layer is open above the page.
 *  - The Feed's shortcut opens the controls page as `/plugins/toasty/for-you?from=feed` (kept by a reload): the page then also shows the
 *    Feed mix (Scenes / Galleries) and writes it as the Feed's own "set" edit (foryou_settings_panel.dart:38-41, 62-63, 144-164).
 *  - No backend: while the plugin's backend is unavailable and the saved values cannot be read, each page shows the kit's error state
 *    with the backend notice's words and a Retry that asks the backend again, instead of loading forever.
 */
import * as React from "react";
import { useHistory, useLocation } from "react-router-dom";
import { DbState, forYouAutoOf } from "../engine/api";
import type { ForYouAutoInputs } from "../engine/api";
import { createNameSource } from "../filters/names";
import { autoReadsOf } from "./service";
import { IconButton } from "../ui/IconButton";
import { resolveText, text, webText } from "../ui/text";
import { SlowBackendContext } from "./SlowNote";
import { PaneCrossfade } from "../ui/PaneCrossfade";
import { StateBlock } from "../ui/StateBlock";
import { topLayer } from "../ui/focusLayers";
import { feedEditEntry } from "../feed/pipeline";
import { ensureScreensStylesheet, screenServices } from "../shell/screenServices";
import type { ScreenServices } from "../shell/screenServices";
import { ScreenFrame } from "../shell/ScreenFrame";
import { ScreenToast } from "../shell/ScreenToast";
import { shellOverlayHistory } from "../shell/Drawer";
import { TOASTY_ROUTES } from "../shell/routeTable";
import { ForYouControls } from "./Controls";
import { ForYouStyleList, styleEditorPath, styleIdOfPath, styleIds } from "./Styles";
import { StyleEditor } from "./StyleEditor";
import { NeverShowAddButton, NeverShowPage, neverCounts, useNeverShowView } from "./NeverShow";
import { NeverShowSearch } from "./NeverSearch";
import type { ForYouSettingsViewFull } from "./settings";

ensureScreensStylesheet();

const r = resolveText;

/** Marks a history entry pushed by this screen: Back from the editor / Never show page goes to the entry before it (the controls
 *  page); an entry reached any other way (a typed address) is left by replacing it with the controls page. The mark is kept in the
 *  browser's entry, so it also serves after a reload (the entry before it is still the controls page). */
const FROM_FOR_YOU = "toasty-for-you";

type Page = { readonly kind: "controls" } | { readonly kind: "editor"; readonly id: string } | { readonly kind: "never" };

function pageOf(pathname: string): Page {
  const p = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (p === TOASTY_ROUTES.neverShow.path) return { kind: "never" };
  const id = styleIdOfPath(p);
  return id !== null ? { kind: "editor", id } : { kind: "controls" };
}

// ---- the controls page's place (Back) ----------------------------------------------------------------------------------

let controlsScrollY = 0;

/** Scrolls to `y` once the page is tall enough (the controls load first): tries on every frame for about two seconds. */
function restoreScroll(y: number): () => void {
  let frame = 0;
  let n = 0;
  const step = (): void => {
    window.scrollTo(0, y);
    const reached = Math.abs(window.scrollY - y) < 2 || y <= 0;
    if (!reached && ++n < 120) frame = window.requestAnimationFrame(step);
  };
  frame = window.requestAnimationFrame(step);
  return () => window.cancelAnimationFrame(frame);
}

// ---- the editor's Auto inputs ------------------------------------------------------------------------------------------------

function useAutoInputs(s: ScreenServices): { readonly auto: ForYouAutoInputs | null; readonly indexed: boolean } {
  const [auto, setAuto] = React.useState<ForYouAutoInputs | null>(null);
  const [indexed, setIndexed] = React.useState(() => s.index.view().status?.complete === true);
  React.useEffect(() => {
    let live = true;
    const ctl = new AbortController();
    s.index.refresh("page_open"); // B3: this screen asks for the library copy's status itself (a direct load or a reload never passed Home)
    let have = false;
    let db: DbState | null = null;
    // The rest of Auto's inputs (FU1): favorites and Popular's O-count share from the service's additive reader, `known` from the store's
    // state (foryou_settings.dart:226 `s.likedItems.length + s.feedInteractions`); a value that could not be read stays 0 (the app's start value).
    let extra: { readonly favorites: number; readonly oCountShare: number } | null = null;
    const known = (): number => {
      const st = s.store.feedState();
      return st === null ? 0 : st.likedItems.length + st.feedInteractions;
    };
    const publish = (): void => {
      if (db === null) return;
      setAuto(forYouAutoOf(db, extra?.favorites ?? 0, extra?.oCountShare ?? 0, known()));
    };
    const load = (): void => {
      if (have) return;
      void s.backend.dbState({ signal: ctl.signal }).then((res) => {
        if (!live || have || !res.ok) return;
        const d = DbState.fromJson(res.value);
        if (d === null) return;
        have = true;
        db = d;
        publish();
      }).catch((e: unknown) => s.platform.log.warn("[toasty] for you: the Auto inputs could not be read", e));
    };
    load();
    const reads = autoReadsOf(s.forYou);
    if (reads !== null) {
      void reads().then((r) => {
        if (!live) return;
        extra = { favorites: r.favorites, oCountShare: r.oCountShare ?? 0 };
        publish();
      }).catch((e: unknown) => s.platform.log.warn("[toasty] for you: favorites and O-counts could not be read", e));
    }
    const offBackend = s.backend.subscribe(() => load());
    const offIndex = s.index.subscribe((v) => setIndexed(v.status?.complete === true));
    const offStore = s.store.subscribe((c) => { if (c.kind === "state") publish(); });
    return () => {
      live = false;
      ctl.abort();
      offBackend();
      offIndex();
      offStore();
    };
  }, [s]);
  return { auto, indexed };
}

// ---- focus between the pages (B7) ------------------------------------------------------------------------------------------------

/** What opened a sub-page, so Back or Close can give focus back: a control by its `data-component` and its place among those, or a style
 *  card by the style's id (its "more" button opened the menu whose Edit row opened the editor). */
type Opener = { readonly kind: "dc"; readonly c: string; readonly i: number } | { readonly kind: "style"; readonly id: string } | null;
let controlsOpener: Opener = null;

function openerOf(styleId: string | undefined): Opener {
  if (styleId !== undefined) return { kind: "style", id: styleId };
  const a = document.activeElement;
  const frame = document.querySelector(".ts-foryou");
  if (!(a instanceof HTMLElement) || frame === null || !frame.contains(a)) return null;
  const host = a.closest<HTMLElement>("[data-component]");
  const c = host !== null ? host.getAttribute("data-component") : null;
  if (host === null || c === null) return null;
  return { kind: "dc", c, i: Array.from(frame.querySelectorAll('[data-component="' + c + '"]')).indexOf(host) };
}

function openerElement(o: Opener, ids: ReadonlyArray<string>): HTMLElement | null {
  const frame = document.querySelector(".ts-foryou");
  if (o === null || frame === null) return null;
  if (o.kind === "style") {
    const card = frame.querySelectorAll<HTMLElement>('[data-component="C-Y04"]')[ids.indexOf(o.id)];
    return card ? card.querySelector<HTMLElement>(".ts-icon-btn") ?? card.querySelector<HTMLElement>("button, [tabindex]") : null;
  }
  const host = frame.querySelectorAll<HTMLElement>('[data-component="' + o.c + '"]')[o.i];
  return host ?? null;
}

/** After a page has arrived: gives focus to `pick()` (its h1, or the control that opened the sub-page) unless the user is already inside
 *  the page, has focused anything else, or has pressed or typed anywhere; tries on every frame for about two seconds (the controls load first). Returns the cleanup. */
function focusOnArrival(pick: () => HTMLElement | null, fallbackToH1: boolean): () => void {
  let frame = 0;
  let n = 0;
  let touched = false; // the user pressed or typed somewhere: the page never takes focus after that
  const onUser = (): void => { touched = true; };
  document.addEventListener("pointerdown", onUser, true);
  document.addEventListener("keydown", onUser, true);
  const stop = (): void => { document.removeEventListener("pointerdown", onUser, true); document.removeEventListener("keydown", onUser, true); };
  const step = (): void => {
    const frameEl = document.querySelector(".ts-foryou");
    const a = document.activeElement;
    // the user is already in the page, or has put the focus somewhere else (the top bar's search field): never take it
    if (touched || (a instanceof HTMLElement && a !== document.body && a !== document.documentElement)) { stop(); return; }
    let el = pick();
    if (el === null && (fallbackToH1 || n >= 30)) el = frameEl !== null ? frameEl.querySelector<HTMLElement>("h1") : null;
    if (el !== null) {
      if (!el.hasAttribute("tabindex") && el.tagName === "H1") el.setAttribute("tabindex", "-1");
      el.focus({ preventScroll: true });
      if (document.activeElement === el) { stop(); return; }
    }
    if (++n < 120) frame = window.requestAnimationFrame(step);
    else stop();
  };
  frame = window.requestAnimationFrame(step);
  return () => { window.cancelAnimationFrame(frame); stop(); };
}

// ---- no backend ------------------------------------------------------------------------------------------------------------------

/** True while the backend client says "unavailable", or its first ping failed with an error answer (an absent program; a first ping that only timed out
 *  is not a failure yet: a slow healthy backend keeps the loading look until the second ping has also failed, then this is "unavailable"), and the saved values have not been read: the pages would load forever. Until one of those the loading look stays (a healthy backend
 *  can take seconds to start under load); the state flips to the content the moment the backend answers. */
function useBackendDown(s: ScreenServices): boolean {
  const calc = (): boolean => {
    const st = s.backend.state();
    return (st === "unavailable" || (st === "unknown" && s.backend.firstPingFailed?.() === true)) && s.forYouSettings.view().loading;
  };
  const [down, setDown] = React.useState(calc);
  React.useEffect(() => {
    const check = (): void => setDown(calc());
    check();
    const offBackend = s.backend.subscribe(check);
    const offSettings = s.forYouSettings.subscribe((_v: ForYouSettingsViewFull) => check());
    return () => { offBackend(); offSettings(); };
  }, [s]); // eslint-disable-line react-hooks/exhaustive-deps
  return down;
}

/** True while the first ping ran out of time (about 5 s) and the saved values are still unread: the loading look carries one calm line. Never an error. */
function useBackendSlow(s: ScreenServices): boolean {
  const calc = (): boolean => s.backend.state() === "unknown" && s.backend.firstPingTimedOut?.() === true && s.forYouSettings.view().loading;
  const [slow, setSlow] = React.useState(calc);
  React.useEffect(() => {
    const check = (): void => setSlow(calc());
    check();
    const offBackend = s.backend.subscribe(check);
    const offSettings = s.forYouSettings.subscribe((_v: ForYouSettingsViewFull) => check());
    return () => { offBackend(); offSettings(); };
  }, [s]); // eslint-disable-line react-hooks/exhaustive-deps
  return slow;
}

/** The kit's error state: the title the Home For you list uses for a list that would not load, the backend notice's own wording, Retry. */
function BackendDown(props: { readonly s: ScreenServices }): React.ReactElement {
  return (
    <div className="ts-fys-page">
      <StateBlock
        componentId="C-H26"
        kind="error"
        title={text("homeForYouErrorTitle")}
        body={webText("webNoticeBackendDownNotSaved")}
        action={{ text: text("browseRetry"), onPress: () => { void props.s.backend.detect(); }, icon: "refresh" }}
      />
    </div>
  );
}

// ---- the title bar of a page ---------------------------------------------------------------------------------------------------

function TitleBar(props: { readonly title: string; readonly children?: React.ReactNode }): React.ReactElement {
  return (
    <div className="ts-fys-page ts-foryou__bar">
      <header className="ts-sheet__header">
        <div className="ts-sheet__titles"><h1 className="ts-sheet__title">{props.title}</h1></div>
        {props.children}
      </header>
    </div>
  );
}

/** DL-07: the controls page's header: the back arrow at the start (named with the app's "Back" text, strings key reelsFilterBack, the one
 *  the same arrow carries in the Reels filter window), then the title. Back does what the Close did (the page it was opened from). */
function ControlsHeader(props: { readonly onBack: () => void }): React.ReactElement {
  return (
    <div className="ts-fy-frame ts-foryou__bar">
      <header className="ts-fy-head">
        <IconButton icon="arrow-back" label={text("reelsFilterBack")} onPress={props.onBack} />
        <h1 className="ts-fy-head__title">{r(text("forYouSettingsTitle"))}</h1>
      </header>
    </div>
  );
}

// ---- the screen ----------------------------------------------------------------------------------------------------------------

type Overlays = ReturnType<typeof shellOverlayHistory>;

export default function ForYou(): React.ReactElement {
  const s = React.useMemo(screenServices, []);
  const loc = useLocation<{ readonly from?: string } | undefined>();
  const router = useHistory();
  const overlays = React.useMemo(shellOverlayHistory, []);
  const page = pageOf(loc.pathname);
  const kind = page.kind;
  const pageKey = page.kind === "editor" ? "editor:" + page.id : kind;
  const fromFeed = new URLSearchParams(loc.search).get("from") === "feed";
  const down = useBackendDown(s);
  const slow = useBackendSlow(s);

  // A page opens at its top, except the controls page reached by Back, which returns to where it was.
  React.useEffect(() => {
    if (kind === "controls" && router.action === "POP" && controlsScrollY > 0) return restoreScroll(controlsScrollY);
    window.scrollTo(0, 0);
    return undefined;
  }, [pageKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // B7: a page that arrives focuses its h1; the controls page reached by Back or Close focuses what opened the sub-page (else the h1).
  React.useEffect(() => {
    if (kind === "controls" && router.action === "POP" && controlsOpener !== null) {
      const opener = controlsOpener;
      return focusOnArrival(() => openerElement(opener, styleIds(s.forYouSettings.view().knobs)), false);
    }
    return focusOnArrival(() => document.querySelector<HTMLElement>(".ts-foryou h1"), true);
  }, [pageKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = React.useCallback((path: string, styleId?: string) => {
    if (kind === "controls") { controlsScrollY = window.scrollY; controlsOpener = openerOf(styleId); }
    router.push(path, { from: FROM_FOR_YOU });
  }, [router, kind]);
  const leave = React.useCallback(() => {
    if (loc.state && loc.state.from === FROM_FOR_YOU) router.goBack();
    else router.replace(TOASTY_ROUTES.forYou.path + (fromFeed ? "?from=feed" : ""));
  }, [router, loc.state, fromFeed]);
  // The controls page's own Close (the app's page has a back control: stash_windows.dart:604-613): back to the page it was opened from.
  const leaveControls = React.useCallback(() => {
    if (router.length > 1) router.goBack();
    else router.replace(TOASTY_ROUTES.home.path);
  }, [router]);

  // B7: Escape on the editor and the Never show page does what their Close does, when no layer (window, menu, dialog, sheet) is open above.
  React.useEffect(() => {
    if (kind === "controls") return undefined;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== "Escape" || e.defaultPrevented || topLayer() !== null) return;
      const t = e.target;
      if (t instanceof HTMLElement && (t.isContentEditable || t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT")) return;
      e.preventDefault();
      leave();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [kind, leave]);

  const closeButton = <IconButton icon="close" label={text("reelsClose")} onPress={kind === "controls" ? leaveControls : leave} />;
  const downTitle = r(text(kind === "never" ? "forYouNeverShow" : kind === "editor" ? "forYouEditStyleTitle" : "forYouSettingsTitle"));
  const body = down ? (
    <>
      {kind === "controls" ? <ControlsHeader onBack={leaveControls} /> : <TitleBar title={downTitle}>{closeButton}</TitleBar>}
      <BackendDown s={s} />
    </>
  ) : page.kind === "editor" ? <EditorPage s={s} id={page.id} onClose={leave} />
    : page.kind === "never" ? <NeverPage s={s} overlays={overlays} onClose={leave} />
      : <ControlsPage s={s} overlays={overlays} go={go} fromFeed={fromFeed} onClose={leaveControls} />;
  return (
    <ScreenFrame screen="forYou" className="ts-foryou">
      <SlowBackendContext.Provider value={slow}><PaneCrossfade contentKey={down ? "down" : "content"}>{body}</PaneCrossfade></SlowBackendContext.Provider>
      <ScreenToast host={s.toasts} />
    </ScreenFrame>
  );
}

function ControlsPage(props: {
  readonly s: ScreenServices; readonly overlays: Overlays; readonly go: (path: string, styleId?: string) => void;
  readonly fromFeed: boolean; readonly onClose: () => void;
}): React.ReactElement {
  const { s, overlays, go, fromFeed } = props;
  const never = useNeverShowView(s.feedback);
  // B2: the Feed's own mix is the Feed's setting: written as the Feed's "set" edit (what its controller's applySettings stores), on release.
  const onFeedMix = React.useCallback((key: "sceneMix" | "galleryMix", value: number): void => {
    s.store.edit(feedEditEntry({ k: "set", p: { [key]: value } }, { id: s.store.newEditId(), at: s.platform.clock.nowMs() }), { immediate: true });
  }, [s]);
  return (
    <>
      <ControlsHeader onBack={props.onClose} />
      <ForYouControls
        settings={s.forYouSettings}
        form="page"
        showFeedMix={fromFeed}
        onFeedMix={fromFeed ? onFeedMix : undefined}
        neverShowCounts={never.loading ? null : neverCounts(never.list)}
        toasts={s.toasts}
        overlays={overlays}
        onNeverShow={() => go(TOASTY_ROUTES.neverShow.path)}
        onCustomize={(id) => go(styleEditorPath(id))}
        styleList={<ForYouStyleList settings={s.forYouSettings} toasts={s.toasts} overlays={overlays} onEdit={(id) => go(styleEditorPath(id), id)} />}
      />
    </>
  );
}

function EditorPage(props: { readonly s: ScreenServices; readonly id: string; readonly onClose: () => void }): React.ReactElement {
  const { s } = props;
  const a = useAutoInputs(s);
  return <StyleEditor settings={s.forYouSettings} styleId={props.id} auto={a.auto} indexed={a.indexed} toasts={s.toasts} onClose={props.onClose} />;
}

function NeverPage(props: { readonly s: ScreenServices; readonly overlays: Overlays; readonly onClose: () => void }): React.ReactElement {
  const { s, overlays } = props;
  const [searching, setSearching] = React.useState(false);
  const search = React.useMemo(() => createNameSource(s.gql).search, [s]);
  return (
    <>
      <TitleBar title={r(text("forYouNeverShow"))}>
        <NeverShowAddButton onPress={() => setSearching(true)} />
        <IconButton icon="close" label={text("reelsClose")} onPress={props.onClose} />
      </TitleBar>
      <NeverShowPage feedback={s.feedback} toasts={s.toasts} form="page" />
      <NeverShowSearch open={searching} search={search} feedback={s.feedback} toasts={s.toasts} overlays={overlays} onDismiss={() => setSearching(false)} />
    </>
  );
}
