/**
 * RL-11 StatePages.tsx: the Reels list state pages (C-R32): what the pager shows while the list has no video.
 * App: lib/features/reels/ui/reels_page.dart (ReelsListState :509, reelsListStateOf :511, ReelsListStatePage :531; D57.7-8,
 * D182 Q2 A); the choice is made at reels_screen_chrome.dart :96-106 and :178-190.
 *
 * The five states, chosen in this order (reelsListStateOf):
 *   no server  : no source at all. Plain text "Connect a server to watch Reels." (reelsNoServer).
 *   offline    : a failure that is a connectivity failure (offline, timeout) and no load running. An empty black page, no
 *                message, no button: it waits for the server (the Refresh button of the top row is the way out). It is
 *                spoken as "Offline" (the web text webFeedOfflineLabel).
 *   error      : any other failure and no load running. Error block: title "Couldn't load Reels" (reelsErrorTitle) and a
 *                "Try again" button (reelsRetry) that re-runs the full load. No body line.
 *   loading    : not started, or a load running. The buffering ring (C-R31), black ground, labelled "Loading scene".
 *   empty      : otherwise. Plain text "No results found" (reelsNoResults). No action (the fork has none).
 * A change of state crossfades over 150 ms (--ts-dur-pane-fade): the new state is at full strength under the old one, which
 * fades off on top (never a blank frame); the leaving layer takes no touches and is hidden from assistive technology.
 * Reduced motion swaps in one frame.
 *
 * The page is drawn inside the pager (`.ts-reel-pager`); it fills it. It reads nothing: the screen passes the state.
 */
import * as React from "react";
import type { PinnedState, ReelsStatePageProps } from "../ui/props";
import type { ToastyError } from "../core/api";
import { isConnectivityError } from "../core/errors";
import { StateBlock } from "../ui/StateBlock";
import { BufferingIndicator } from "../ui/Spinner";
import { resolveText, text, webText } from "../ui/text";

/** The five states (ReelsListState). The interface's ReelsStatePageProps.state lacks "noServer"; the page takes it as an extra. */
export type ReelsListStateName = ReelsStatePageProps["state"] | "noServer";

/** reelsListStateOf: the state from what the screen knows. Pure. */
export function reelsListStateOf(input: {
  readonly hasSource: boolean;
  readonly started: boolean;
  readonly loading: boolean;
  readonly failure: ToastyError | null;
}): ReelsListStateName {
  if (!input.hasSource) return "noServer";
  if (input.failure !== null && !input.loading) return isConnectivityError(input.failure) ? "offline" : "error";
  if (!input.started || input.loading) return "loading";
  return "empty";
}

/** The pieces a state draws: for tests and the gallery's checks, no browser needed. */
export function reelsListStateParts(state: ReelsListStateName): {
  readonly textKey: "reelsNoServer" | "reelsNoResults" | null;
  readonly title: "reelsErrorTitle" | null;
  readonly action: "reelsRetry" | null;
  readonly ring: boolean;
  readonly quiet: boolean;
} {
  switch (state) {
    case "noServer": return { textKey: "reelsNoServer", title: null, action: null, ring: false, quiet: false };
    case "empty": return { textKey: "reelsNoResults", title: null, action: null, ring: false, quiet: false };
    case "error": return { textKey: null, title: "reelsErrorTitle", action: "reelsRetry", ring: false, quiet: false };
    case "loading": return { textKey: null, title: null, action: null, ring: true, quiet: false };
    default: return { textKey: null, title: null, action: null, ring: false, quiet: true };
  }
}

/** What the page adds to ReelsStatePageProps (local extras). */
export interface ReelsStatePageExtras {
  /** Gallery only: draws this state as the leaving layer at half strength over the current one (the prototype's pinned
   *  `is-fading` picture of the crossfade). */
  readonly fadingFrom?: ReelsListStateName;
  /** Gallery only: forces the hover or keyboard-focus look on the error block's Try again button. */
  readonly retryPin?: PinnedState;
}
export type ReelsStatePageOwnProps = Omit<ReelsStatePageProps, "state"> & { readonly state: ReelsListStateName } & ReelsStatePageExtras;

function fadeMs(): number {
  try {
    const raw = getComputedStyle(document.querySelector(".ts-root") ?? document.body).getPropertyValue("--ts-dur-pane-fade").trim();
    const m = /^(\d+(?:\.\d+)?)ms$/.exec(raw);
    return m ? Number(m[1]) : 150;
  } catch {
    return 150;
  }
}

function reducedMotion(): boolean {
  try {
    return typeof window !== "undefined" && !!window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

function Layer(props: { readonly state: ReelsListStateName; readonly onRetry: () => void; readonly leaving?: "fading" | "fade-out"; readonly retryPin?: PinnedState }): React.ReactElement {
  const { state, onRetry, leaving, retryPin } = props;
  let body: React.ReactNode;
  switch (state) {
    case "loading": body = <BufferingIndicator shown kind="loading" />; break;
    case "noServer": body = <p className="ts-reel-state__text" data-state-text="no-server">{resolveText(text("reelsNoServer"))}</p>; break;
    case "empty": body = <p className="ts-reel-state__text" data-state-text="empty">{resolveText(text("reelsNoResults"))}</p>; break;
    case "error":
      body = (
        <StateBlock kind="error" title={text("reelsErrorTitle")} action={{ text: text("reelsRetry"), onPress: onRetry }} actionPin={retryPin} />
      );
      break;
    default: body = null; // offline: empty black page; spoken below
  }
  const cls = "ts-reel-state" + (leaving === "fading" ? " is-fading" : leaving === "fade-out" ? " is-leaving" : "");
  const inert = leaving ? ({ inert: "" } as Record<string, string>) : undefined;
  return (
    <div className={cls} data-component="C-R32" data-state={state}
      role={state === "offline" ? "status" : undefined}
      aria-label={state === "offline" ? resolveText(webText("webFeedOfflineLabel")) : undefined}
      aria-hidden={leaving ? true : undefined} {...inert}>
      {body}
    </div>
  );
}

/** C-R32: the list state page. */
export function ReelsStatePage(props: ReelsStatePageOwnProps): React.ReactElement {
  const { state, onRetry, fadingFrom, retryPin } = props;
  const [leaving, setLeaving] = React.useState<ReelsListStateName | null>(null);
  const prev = React.useRef<ReelsListStateName>(state);
  React.useLayoutEffect(() => {
    if (prev.current === state) return undefined;
    const was = prev.current;
    prev.current = state;
    if (reducedMotion()) { setLeaving(null); return undefined; }
    setLeaving(was);
    const id = window.setTimeout(() => setLeaving(null), fadeMs());
    return () => window.clearTimeout(id);
  }, [state]);
  const out = fadingFrom !== undefined ? fadingFrom : leaving;
  return (
    <div className="ts-reel-state-swap">
      <Layer state={state} onRetry={onRetry} retryPin={retryPin} />
      {out !== null && out !== state ? <Layer state={out} onRetry={onRetry} leaving={fadingFrom !== undefined ? "fading" : "fade-out"} /> : null}
    </div>
  );
}
