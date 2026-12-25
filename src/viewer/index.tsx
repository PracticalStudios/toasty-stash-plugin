/**
 * IV-19b index.tsx: the image viewer's entry for the rest of the plugin, small on purpose: it is part of the start-up files (the
 * shell frame mounts <ViewerHost layer={LazyViewerLayer}/>), so it holds only
 *   - `ViewerHost`, `registerViewerLayer`, `reportListRestored` (host.tsx, IV-19a: the host and its slot),
 *   - `LazyViewerLayer`: the layer the host draws. It loads Layer.tsx (the pager, pages, overlay, state machine, focus rules and the
 *     logic: everything big) with a dynamic import on the FIRST open, so none of it is in the start-up bundle,
 *   - the covering event (IV-F09): `viewerCovering(true | false)` is called by the layer while it covers the page it was opened over;
 *     the Feed (IV-18) subscribes with `onViewerCovering` to pause and mute its playing card, and `isViewerCovering()` answers now.
 * The opener's own key handlers ask `viewerController().isOpen()` (open.ts) or `isViewerCovering()` and do nothing while one is open (IV-F08).
 *
 * How the viewer is opened: `openViewer(list, index, origin?, grid?)` (open.ts); a reload on `?image=<id>&list=<token>` is opened by the
 * host itself. Both need this layer to be mounted (the host does nothing without a layer).
 */
import * as React from "react";
import { useLocation } from "react-router-dom";
import { matchRoute } from "../shell/routes";
import type { ViewerHost as RealViewerHost, ViewerLayerProps } from "./host";
import { loadOrReload } from "../ui/staleChunk";

export type { ViewerLayerProps } from "./host";

/** Stash's own gallery page on its Images tab (`/galleries/<id>`): the one Stash page the viewer opens over (host.tsx H1, galleryPage.ts). */
export const galleryPageId = (pathname: string): string | null => /^\/galleries\/(\d+)(?:\/images)?\/?$/.exec(pathname)?.[1] ?? null;

// ---- the lazy host: host.tsx, open.ts and imageList.ts (the engine) are not start-up code either ---------------------------
type HostComponent = typeof RealViewerHost;
let hostLoaded: HostComponent | null = null;
let hostLoading: Promise<HostComponent> | null = null;
function loadHost(): Promise<HostComponent> {
  if (hostLoaded !== null) return Promise.resolve(hostLoaded);
  if (hostLoading === null) {
    hostLoading = loadOrReload(() => import("./host")).then((m) => (hostLoaded = m.ViewerHost));
    hostLoading.catch(() => {
      hostLoading = null;
    });
  }
  return hostLoading;
}

/**
 * The one mount in the shell frame. Costs nothing on a Stash page that is not ours: the real host (host.tsx) loads with a dynamic
 * import when the address is one of our screens (the only place a viewer can be, rule H1), then draws the lazy layer.
 */
export function ViewerHost(): React.ReactElement | null {
  const { pathname } = useLocation();
  const wanted = matchRoute(pathname) !== null || galleryPageId(pathname) !== null;
  const [Host, setHost] = React.useState<HostComponent | null>(() => hostLoaded); // lazy form: a component passed bare would be CALLED as the initializer
  React.useEffect(() => {
    if (!wanted || Host !== null) return undefined;
    let live = true;
    loadHost().then((h) => {
      if (live) setHost(() => h);
    }, (e: unknown) => console.error("[toasty] the image viewer host could not load", e));
    return () => {
      live = false;
    };
  }, [wanted, Host]);
  return Host === null ? null : <Host layer={LazyViewerLayer} />;
}

// ---- the covering event (IV-F09) ------------------------------------------------------------------------------------------

let covering = false;
const coveringListeners = new Set<(covering: boolean) => void>();

/** The layer covers the page (true) or no longer does (false). Called by the layer; a repeated value is not announced. */
export function viewerCovering(on: boolean): void {
  if (covering === on) return;
  covering = on;
  for (const l of Array.from(coveringListeners)) {
    try {
      l(on);
    } catch (e) {
      console.error("[toasty] a viewer covering listener threw", e);
    }
  }
}

export function isViewerCovering(): boolean {
  return covering;
}

/** Listen to the covering event; returns the unsubscribe. The Feed pauses and mutes its playing card while it is true. */
export function onViewerCovering(listener: (covering: boolean) => void): () => void {
  coveringListeners.add(listener);
  return () => {
    coveringListeners.delete(listener);
  };
}

// ---- the lazy layer ------------------------------------------------------------------------------------------------------

type LayerComponent = React.ComponentType<ViewerLayerProps>;
let loaded: LayerComponent | null = null;
let loading: Promise<LayerComponent> | null = null;

function loadLayer(): Promise<LayerComponent> {
  if (loaded !== null) return Promise.resolve(loaded);
  if (loading === null) {
    loading = loadOrReload(() => import("./Layer")).then((m) => {
      loaded = m.default;
      return m.default;
    });
    loading.catch(() => {
      loading = null; // a later open tries again
    });
  }
  return loading;
}

/** The layer the host draws for a session: nothing until Layer.tsx has loaded (the first open), then the layer. If it cannot load, the session is closed. */
export function LazyViewerLayer(props: ViewerLayerProps): React.ReactElement | null {
  const [Layer, setLayer] = React.useState<LayerComponent | null>(() => loaded); // lazy form: a component passed bare would be CALLED as the initializer
  const { close, closed } = props;
  React.useEffect(() => {
    if (Layer !== null) return undefined;
    let live = true;
    loadLayer().then(
      (c) => {
        if (live) setLayer(() => c);
      },
      (e: unknown) => {
        console.error("[toasty] the image viewer could not load", e);
        if (live) {
          close();
          closed();
        }
      },
    );
    return () => {
      live = false;
    };
  }, [Layer, close, closed]);
  return Layer === null ? null : <Layer {...props} />;
}

/** Registers the lazy layer with the host's slot (host.tsx registerViewerLayer); returns the unregister. The shell frame's host gets it as the `layer` prop instead. */
export async function installViewerLayer(): Promise<() => void> {
  const { registerViewerLayer } = await loadOrReload(() => import("./host"));
  return registerViewerLayer(LazyViewerLayer);
}
