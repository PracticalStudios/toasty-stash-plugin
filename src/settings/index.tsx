// The Toasty settings screen (owner 2026-11-19; ref SETTINGS-SPEC.md). One screen with two forms by the page area's width (a CSS container rule, in
// rem, so 200 % text falls back to one pane): two panes (the category pane and the section beside it) from 55rem (880 px), otherwise the section list is the page
// and a section is its own page with a back button. The routes: /plugins/toasty/settings (the section list, or the first section in two panes) and
// /plugins/toasty/settings/<section>. The values live in the user store through the catalog (prefs.ts); the screen only draws them.
import * as React from "react";
import { useHistory, useLocation } from "react-router-dom";
import { ScreenFrame } from "../shell/ScreenFrame";
import { ScreenToast } from "../shell/ScreenToast";
import { ensureScreensStylesheet, screenServices } from "../shell/screenServices";
import { routeHref, routeUrl } from "../shell/routes";
import { IconButton } from "../ui/IconButton";
import { PaneCrossfade } from "../ui/PaneCrossfade";
import { Spinner } from "../ui/Spinner";
import { resolveText, text, webText } from "../ui/text";
import { ts } from "../core/stringsSettings";
import { CategoryList } from "./CategoryList";
import { SECTIONS, sectionIdOf } from "./catalog";
import { PREFS } from "./prefs";
import { applyChoice, wakeLooks, writeLookHint } from "./applyLook";
import { lookHintOf, LOOK_HINT_KEY, stripUnthemed } from "./lookHint";
import type { LookChoice } from "./lookHint";
import type { SectionId } from "./types";

ensureScreensStylesheet();

/** A history entry pushed by this screen: Back from a section goes to the entry before it (the section list); a section opened any other way
 *  (a typed address, a new tab) is left by replacing it with the list. */
const FROM_SETTINGS = "toasty-settings";

function sectionOfPath(pathname: string): SectionId | null {
  const m = /\/plugins\/toasty\/settings\/([^/?#]+)/.exec(pathname);
  return m ? sectionIdOf(decodeURIComponent(m[1])) : null;
}

export default function Settings(): React.ReactElement {
  const s = React.useMemo(screenServices, []);
  const prefs = s.settingsPrefs;
  const loc = useLocation<{ readonly from?: string } | undefined>();
  const router = useHistory();
  const section = sectionOfPath(loc.pathname);
  const shown: SectionId = section ?? SECTIONS[0].id; // two panes open on the first section (no empty pane)
  const def = SECTIONS.find((d) => d.id === shown) ?? SECTIONS[0];

  const go = React.useCallback((path: string): void => { router.push(path, { from: FROM_SETTINGS }); }, [router]);
  const back = React.useCallback((): void => {
    if (loc.state?.from === FROM_SETTINGS) router.goBack();
    else router.replace(routeHref("settings", {}));
  }, [router, loc.state]);

  // The tab title (Stash's own title would stay, this route is not one of the shell's named screens).
  React.useEffect(() => {
    const before = document.title;
    const ours = resolveText(webText("webPageTitle", { screen: ts("stTitle") }));
    document.title = ours;
    const el = document.querySelector("title");
    const keep = typeof MutationObserver !== "undefined" && el ? new MutationObserver(() => { if (document.title !== ours) document.title = ours; }) : null;
    keep?.observe(el as Element, { childList: true, characterData: true, subtree: true });
    return () => { keep?.disconnect(); if (document.title === ours) document.title = before; };
  }, []);

  // The store wins over the start-up hint: once the user store has been read, the look it holds is put on the page and the hint is corrected when it differs.
  React.useEffect(() => {
    const sync = (): void => {
      if (s.store.status().phase !== "ready") return; // before the first read the values are defaults, never a choice
      const c: LookChoice = { mode: prefs.get(PREFS.mode), dark: prefs.get(PREFS.lookDark), light: prefs.get(PREFS.lookLight), amber: prefs.get(PREFS.buttons) === "amber" };
      let hint: string | null = null;
      try { hint = s.platform.kv.getString(LOOK_HINT_KEY); } catch { /* none */ }
      if (hint !== null && stripUnthemed(hint) === lookHintOf(c)) return;
      applyChoice(c);
      writeLookHint(s.platform.kv, c);
    };
    sync();
    return prefs.subscribe(sync);
  }, [s, prefs]);

  // Until the user store has read its documents the rows would show defaults as if they were the user's: the section is inert (no press, no key) and shows the kit's spinner at full contrast.
  const [ready, setReady] = React.useState<boolean>(() => (typeof prefs.ready === "function" ? prefs.ready() : true));
  React.useEffect(() => {
    const again = (): void => setReady(typeof prefs.ready === "function" ? prefs.ready() : true);
    again();
    const off = prefs.subscribe(again);
    const giveUp = setTimeout(() => setReady(true), 8000); // a store that never answers must not leave the screen dead: the rows then show what they have
    return () => { off(); clearTimeout(giveUp); };
  }, [prefs]);
  const detail = React.useRef<HTMLElement>(null);
  React.useEffect(() => {
    const el = detail.current;
    if (!el) return;
    if (ready) el.removeAttribute("inert"); else el.setAttribute("inert", "");
  }, [ready]);

  const host = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => { if (host.current) wakeLooks(host.current); }, []); // the shell's watcher then loads the looks stylesheet (the swatches use it)

  const route = React.useCallback((name: "forYou" | "neverShow") => ({ path: routeHref(name, {}), url: routeUrl(name, {}) }), []);
  const View = def.View;
  return (
    <ScreenFrame screen="settings" className="ts-settings">
      <div className="ts-st-host" ref={host}>
        <div className="ts-st-frame" data-view={section ? "section" : "list"}>
          <header className="ts-st-head">
            {section ? <IconButton className="ts-st-head__back" icon="arrow-back" label={text("reelsFilterBack")} onPress={back} /> : null}
            <h1 className="ts-st-head__title ts-st-head__title--root">{ts("stTitle")}</h1>
            {section ? <h1 className="ts-st-head__title ts-st-head__title--sec">{def.label()}</h1> : null}
          </header>
          <div className="ts-st-cols">
            <CategoryList current={shown} go={go} />
            <main className="ts-st-detail" ref={detail} aria-label={def.label()} aria-busy={ready ? undefined : true} data-loading={ready ? undefined : ""}>
              <PaneCrossfade contentKey={def.id}>
                <h2 className="ts-st-detail__title">{def.label()}</h2>
                {ready ? null : <div className="ts-st-wait"><Spinner label={text("reelsLoading")} /></div>}
                <React.Suspense fallback={null}>
                  <View s={s} prefs={prefs} go={go} route={route} />
                </React.Suspense>
              </PaneCrossfade>
            </main>
          </div>
        </div>
      </div>
      <ScreenToast host={s.toasts} />
    </ScreenFrame>
  );
}
