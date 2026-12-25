/**
 * SH-01 frontPage.ts: Home at Stash's front page "/" (TOASTY_ROUTES.home; plan B2, spike A-02).
 *
 * patch.instead("FrontPage"): the original component arrives as the LAST argument (A-02/A-03). We draw the Home screen
 * module (the same file the registered route /plugins/toasty/home loads, already wrapped in SafeBoundary by the build).
 * Fallbacks, each to Stash's OWN front page (as if the plugin were not installed), with one log line:
 *   - the Home module cannot be loaded (missing, network, evaluation error, no default export);
 *   - something of ours in this file throws while drawing (FallbackBoundary);
 *   - the patch function itself throws (it returns Stash's original element).
 *   - anything of ours fails on this page load (Home's own SafeBoundary included: mount.ts hooks every SafeBoundary).
 * IN-04's crash page (later) catches inside Home first; this is the outer net.
 * Not built: the redirect of "/" to /plugins/toasty/home for a Stash where this patch does not take (B2): on 0.30.0 and
 * 0.31.1 it takes (spike A-02); no version is known where it does not.
 */
import * as React from "react";
import { PLUGIN_ID, onShellFailure, shellFailed } from "./mount";

/** Same address rule as src/loader.ts (which the boot bundle must not import: it belongs to the entry script). */
export function homeModuleUrl(baseHref: string = document.baseURI, build: string = __TOASTY_BUILD__): string {
  const url = new URL(`plugin/${PLUGIN_ID}/assets/app/screens/home.js`, baseHref);
  url.searchParams.set("v", build);
  return url.toString();
}

type Loaded = { kind: "home"; C: React.ComponentType } | { kind: "stash" };

// Stash's own front page is shown at "/" in place of Home (a fallback below): the frame then keeps Stash's own tab title
// (review nav-1 m3).
let showsStash = false;
const showsStashListeners = new Set<() => void>();
function setShowsStash(on: boolean): void {
  if (showsStash === on) return;
  showsStash = on;
  showsStashListeners.forEach((l) => {
    try {
      l();
    } catch {
      /* ignore */
    }
  });
}
/** True while Stash's own front page is drawn at "/" instead of Home. */
export function frontPageShowsStash(): boolean {
  return showsStash;
}
export function onFrontPageShowsStash(listener: () => void): () => void {
  showsStashListeners.add(listener);
  return () => {
    showsStashListeners.delete(listener);
  };
}
/** The patch function's own failure is logged once per page load (it runs more than once per draw: review nav-1 m8). */
let patchFailLogged = false;
let loading: Promise<Loaded> | null = null;
let loaded: Loaded | null = null;

/** The import function (replaceable in tests). */
let importer: (url: string) => Promise<{ default?: unknown }> = (url) => import(/* @vite-ignore */ url);
export function setHomeImporter(f: (url: string) => Promise<{ default?: unknown }>): void {
  importer = f;
  loading = null;
  loaded = null;
}

function loadHome(): Promise<Loaded> {
  if (!loading) {
    loading = Promise.resolve()
      .then(() => importer(homeModuleUrl()))
      .then(
        (m): Loaded => {
          if (m && typeof m.default === "function") return { kind: "home", C: m.default as React.ComponentType };
          console.error("[toasty] Home has no screen component; Stash's front page is shown");
          return { kind: "stash" };
        },
        (e): Loaded => {
          console.error("[toasty] Home could not be loaded; Stash's front page is shown", e);
          return { kind: "stash" };
        },
      )
      .then((r) => (loaded = r));
  }
  return loading;
}

interface FrontProps {
  readonly original: React.ComponentType<any>;
  readonly props: Record<string, unknown>;
}

class FallbackBoundary extends React.Component<FrontProps & { children?: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    setShowsStash(true);
    console.error("[toasty] Home failed at the front page; Stash's front page is shown", error);
  }
  componentWillUnmount() {
    setShowsStash(false);
  }
  render() {
    return this.state.failed ? React.createElement(this.props.original, this.props.props) : this.props.children;
  }
}

function FrontPageHome(p: FrontProps): React.ReactElement | null {
  const [r, setR] = React.useState<Loaded | null>(loaded);
  // The failure is a STATE (shellFailed()), not only an event. Order of events at "/" when our shell throws on its first
  // draw: App's pass renders this component first (failed = false; the shell is App's LAST child), then the shell's
  // SafeBoundary catches in the commit (componentDidCatch, layout phase) and announces the failure, and only after that
  // does this component's passive effect subscribe: the announcement is already gone. So the state is read at every
  // render and read again right after subscribing; the event only triggers the redraw.
  const [failedSeen, setFailed] = React.useState(false);
  const failed = failedSeen || shellFailed();
  React.useEffect(() => {
    const off = onShellFailure(() => setFailed(true));
    if (shellFailed()) setFailed(true);
    return off;
  }, []);
  React.useEffect(() => {
    if (r) return;
    let alive = true;
    loadHome().then((x) => alive && setR(x));
    return () => {
      alive = false;
    };
  }, [r]);
  const stash = failed || r?.kind === "stash";
  React.useEffect(() => {
    if (stash) setShowsStash(true);
  }, [stash]);
  // Anything of ours failed on this page load (Home's own boundary included): Stash's own front page.
  if (failed) return React.createElement(p.original, p.props);
  if (!r) return null; // a moment while the module loads (a cached module skips this)
  if (r.kind === "stash") return React.createElement(p.original, p.props);
  return React.createElement(r.C);
}

/** The patch function for FrontPage (exported for tests): (props, ..., original) -> Home, or Stash's own on failure. */
export function insteadFrontPage(...args: unknown[]): unknown {
  const original = args[args.length - 1] as React.ComponentType<any>;
  const props = (args.length > 1 && args[0] && typeof args[0] === "object" ? args[0] : {}) as Record<string, unknown>;
  try {
    return React.createElement(
      FallbackBoundary,
      { original, props },
      React.createElement(FrontPageHome, { original, props }),
    );
  } catch (e) {
    if (!patchFailLogged) {
      patchFailLogged = true;
      console.error("[toasty] Home not drawn at the front page; Stash's front page is shown", e);
    }
    setTimeout(() => setShowsStash(true), 0); // not during Stash's render
    return React.createElement(original, props);
  }
}

let installed = false;
export function installFrontPage(): void {
  if (installed) return;
  installed = true;
  // The entry script holds the FrontPage patch from the first moment (a gate that draws nothing, so Stash's own front page never mounts behind Home:
  // REFINE-A 6); it is handed Home here. The entry script and the shell are one build, so there is no other way to register the patch (a test sets window._tsf).
  (window as unknown as { _tsf?: (f: (...a: unknown[]) => unknown) => void })._tsf?.(insteadFrontPage);
}
