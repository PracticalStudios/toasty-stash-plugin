/**
 * Plugin start (SH-01). The build runs this file's default export once per page load (src/entry.ts loads
 * dist/app/boot.js with import()); it plays the part the plan's row calls src/index.ts.
 *
 * Everything here must stay small (it loads on every Stash page: CONVENTIONS "Size of a Stash page that is not ours"):
 * no t(), no screen code. SH-INT: provideShellChrome(ShellFrame) from ./mount.
 *
 * Starting is all-or-nothing:
 *   1. every member of PluginApi the shell needs is checked FIRST (REQUIRED_PLUGIN_API, the one list), before anything on
 *      the page changes; one missing = one log line and nothing else happens;
 *   2. the page is claimed (an attribute on <html>, mount.ts claimPage): a second copy of this file (another address, so
 *      its own module state) logs one line and changes nothing;
 *   3. the steps run; if one throws, the earlier ones are undone through the safety net's own turn-off path
 *      (markShellFailed: class off, Stash's bar back, our navigation out, Stash's front page, page marker released).
 *      Stash has no "unpatch": a patch already registered stays, inert (it draws nothing of ours once failed).
 */
import { claimPage, installRejectionGuard, markShellFailed, mountShell, provideShellChrome } from "./mount";
import { ShellFrame } from "./Frame";
import { installFrontPage } from "./frontPage";
import { watchLooks } from "./looks";

/** What the shell uses from PluginApi without a guard of its own (the boot bundle's static imports, measured from the
 *  built boot.js). Members used with their own fallback (utils.StashService.useConfiguration, GQL.useJobQueueQuery,
 *  components["MainNavBar.UtilityItems"] and ["MainNavBar.MenuItems"], libraries.ReactFontAwesome and FontAwesomeSolid
 *  for Stash's own icons) are not here: the plugin works without them. register.route is the entry
 *  script's (checked there by its own guard). */
export const REQUIRED_PLUGIN_API: ReadonlyArray<string> = [
  "patch.after",
  "patch.instead",
  "React.createElement",
  "React.cloneElement",
  "React.isValidElement",
  "React.Component",
  "React.Fragment",
  "React.useState",
  "React.useEffect",
  "React.useRef",
  "React.useMemo",
  "React.useCallback",
  "React.useLayoutEffect",
  "React.Children",
  "libraries.ReactRouterDOM.useLocation",
  "libraries.ReactRouterDOM.useHistory",
  "libraries.Intl.useIntl",
];

/** The members of REQUIRED_PLUGIN_API that `api` lacks (all of them when `api` is not an object). Never throws. */
export function missingPluginApi(api: unknown = typeof PluginApi !== "undefined" ? PluginApi : undefined): string[] {
  return REQUIRED_PLUGIN_API.filter((p) => {
    try {
      let v: unknown = api;
      for (const k of p.split(".")) {
        if (v === null || (typeof v !== "object" && typeof v !== "function")) return true;
        v = (v as Record<string, unknown>)[k];
      }
      return v === undefined || v === null;
    } catch {
      return true;
    }
  });
}

// The start-up look (the hint `toasty.look` on <html>, before the first paint) is applied by src/entry.ts, the first code that runs; the look styles load through watchLooks.

let started = false;

export default function boot(): void {
  if (started) return; // the same copy run again (the entry script loaded twice): nothing, no line
  started = true;
  try {
    const missing = missingPluginApi();
    if (missing.length > 0) {
      console.error("[toasty] plugin did not start (this Stash lacks PluginApi." + missing.join(", PluginApi.") + ")");
      return;
    }
    if (!claimPage()) {
      console.warn("[toasty] the plugin is already running on this page");
      return;
    }
  } catch (e) {
    console.error("[toasty] plugin did not start", e);
    return;
  }
  try {
    installRejectionGuard();
    mountShell();
    provideShellChrome(ShellFrame);
    installFrontPage();
    watchLooks(); // the looks other than Toasty load when one is chosen (src/shell/looks.ts)
    // Play all (D260): the list query that is live when Stash's Play is pressed (the button; the menu's Play in a narrow window). queue.ts reads it.
    document.addEventListener("click", (e) => {
      if (!(e.target as Element).closest(".play-button,.play-item")) return;
      for (const q of (PluginApi as unknown as { utils: { StashService: { getClient(): { getObservableQueries(): Map<string, { queryName?: string; variables?: unknown }> } } } }).utils.StashService.getClient().getObservableQueries().values()) {
        if (q.queryName !== "FindScenes") continue;
        const press: { v: unknown; title: string; to?: string } = { v: q.variables, title: document.title }; // the title names the page Play was pressed on
        (window as unknown as { __toastyPlayed?: object }).__toastyPlayed = press;
        setTimeout(() => { press.to = location.search; }); // where the press led: another later opening never takes it
      }
    }, true);
  } catch (e) {
    markShellFailed(); // undo: the safety net's turn-off path (also releases the page marker)
    console.error("[toasty] plugin did not start", e);
  }
}
