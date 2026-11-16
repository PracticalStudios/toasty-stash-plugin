/**
 * Scene open, piece 1A (SO-03, SO-04): the two stubs.
 *
 * The entry script registers both with Stash's plugin hook while it runs (a glue function per component), so they are in place
 * before Stash draws any page (Stash draws nothing until every plugin script has loaded): Stash's own player never
 * mounts on a taken-over scene. A stub decides per draw, and only:
 *   - failed (failure.ts):        draw Stash's original (ScenePage / ScenePlayer) with Stash's props, unchanged;
 *   - module not loaded yet:      draw nothing (never Stash's player);
 *   - ready:                      draw the takeover's Page / Player (module default export `{ Page, Player }`, 1B).
 * Both stubs read the same failure state, so they always change together: exactly one player, never none, never two.
 * A draw error inside the takeover is caught here (one boundary per stub) and marks the failure for the page load.
 * Every prop Stash passes (Stash 0.32.0 adds `onRefreshScene`) goes through unchanged, as `stash`.
 *
 * This file is the app module dist/app/sceneopen/stub.js (esbuild.config.js), loaded by the entry script's tiny glue on the
 * first scene draw (src/entry.ts: the entry itself only registers the two patches and draws Stash's originals if this
 * module cannot be loaded). It exports `Stub`, which the glue draws; the takeover module is loaded from here, on its first draw.
 */
import * as React from "react";
import { PLUGIN_ID } from "../shell/mount";
import { markFailed, onSceneOpenFailure, sceneOpenFailed } from "./failure";

/** For the entry script's glue (a failure it learns of after this module has loaded): flips both stubs together. */
export { markFailed };

/** What the takeover's Page and Player each get (the contract with piece 1B). */
export interface TakeoverProps {
  /** Stash's props for the component, exactly as received. */
  readonly stash: Record<string, unknown>;
  /** Stash's own component (draw it, with `stash`, to show Stash's page / player). */
  readonly Original: React.ComponentType<any>;
}
/** The takeover module's default export (src/sceneopen/Takeover.tsx, piece 1B). */
export interface TakeoverModule {
  readonly Page: React.ComponentType<TakeoverProps>;
  readonly Player: React.ComponentType<TakeoverProps>;
}
export type StubKind = "Page" | "Player";

/** The build writes the takeover to dist/app/sceneopen/takeover.js (esbuild.config.js). Same address rule as src/loader.ts
 *  (which belongs to the entry script and must not be imported here: it would exist twice at run time). */
export function takeoverModuleUrl(baseHref: string = document.baseURI, build: string = __TOASTY_BUILD__): string {
  const url = new URL(`plugin/${PLUGIN_ID}/assets/app/sceneopen/takeover.js`, baseHref);
  url.searchParams.set("v", build);
  return url.toString();
}

let importer: (url: string) => Promise<{ default?: unknown }> = (url) => import(/* @vite-ignore */ url);
let loading: Promise<void> | null = null;
let loaded: TakeoverModule | null = null;

/** The import function (replaceable in tests). Forgets a loaded module. */
export function setTakeoverImporter(f: (url: string) => Promise<{ default?: unknown }>): void {
  importer = f;
  loading = null;
  loaded = null;
}

function isComponent(x: unknown): boolean {
  return typeof x === "function" || (typeof x === "object" && x !== null && "$$typeof" in (x as object));
}

/** Loads the takeover module once per page load. Never rejects: a failure marks the page load failed. */
export function loadTakeover(): Promise<void> {
  if (!loading) {
    loading = Promise.resolve()
      .then(() => importer(takeoverModuleUrl()))
      .then(
        (m) => {
          const d = (m && m.default) as Partial<TakeoverModule> | undefined;
          if (d && isComponent(d.Page) && isComponent(d.Player)) loaded = d as TakeoverModule;
          else markFailed("the takeover module has no Page and Player");
        },
        (e) => markFailed("the takeover module could not be loaded", e),
      );
  }
  return loading;
}

export interface OriginalProps {
  readonly original: React.ComponentType<any>;
  readonly props: Record<string, unknown>;
}

/**
 * A draw error inside the takeover. The boundary that catches draws NOTHING for that commit (never Stash's original by itself: the
 * other stub could still hold the takeover, and two players would load the video), and `markFailed` (componentDidCatch, a commit-phase
 * lifecycle) flips BOTH stubs to Stash's originals in one batched update, which React flushes synchronously at the end of this same
 * commit, before the browser can paint. Sequence: takeover / takeover -> nothing / nothing (never painted) -> original / original.
 * The boundary is not re-rendered by its child's own redraw, so it subscribes once, when it catches, to be redrawn by that same flip.
 */
class TakeoverBoundary extends React.Component<OriginalProps & { children?: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  private off: (() => void) | null = null;
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    if (!this.off) this.off = onSceneOpenFailure(() => this.forceUpdate());
    markFailed("a draw error", error);
  }
  componentWillUnmount() {
    if (this.off) this.off();
    this.off = null;
  }
  render() {
    if (this.state.failed) return sceneOpenFailed() ? React.createElement(this.props.original, this.props.props) : null;
    return this.props.children;
  }
}

function StubInner(p: OriginalProps & { kind: StubKind }): React.ReactElement | null {
  const [, setTick] = React.useState(0);
  // The failure is a STATE read at every render; the event only triggers the redraw (as src/shell/frontPage.ts does).
  const failed = sceneOpenFailed();
  React.useEffect(() => {
    const redraw = () => setTick((n) => n + 1);
    const off = onSceneOpenFailure(redraw);
    if (sceneOpenFailed()) redraw(); // a failure between the first render and this effect
    return off;
  }, []);
  const ready = loaded;
  React.useEffect(() => {
    if (ready || failed) return;
    let alive = true;
    loadTakeover().then(() => alive && setTick((n) => n + 1));
    return () => {
      alive = false;
    };
  }, [ready, failed]);
  if (failed) return React.createElement(p.original, p.props);
  if (!ready) return null; // a moment while the module loads: never Stash's player
  return React.createElement(
    TakeoverBoundary,
    { original: p.original, props: p.props },
    React.createElement(ready[p.kind], { stash: p.props, Original: p.original }),
  );
}

/** What the glue draws. The stub's own render code gets the same protection as the takeover's components: one more boundary around it. */
export function Stub(p: OriginalProps & { kind: StubKind }): React.ReactElement {
  return React.createElement(TakeoverBoundary, { original: p.original, props: p.props }, React.createElement(StubInner, p));
}

/** For tests: the loaded module forgotten. */
export function resetSceneOpenStubs(): void {
  loading = null;
  loaded = null;
}
