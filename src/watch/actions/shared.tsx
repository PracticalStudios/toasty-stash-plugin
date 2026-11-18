// The pieces the four scene-action windows share (Add marker, Generate, Merge, Delete): the context the watch page hands over, the
// GraphQL calls (documents of ours, sent through the data layer's requestDocument, so the same adaptation, errors and online tracking
// as every other write; the client never retries a root that is not a Find), the toast, the host a window is drawn into, and the small
// stylesheet of these windows (injected on the first open: src/watch/actions/ cannot add a file to the built stylesheets).
// Nothing here is imported by the start-up bundle: the seam loads these windows with import() when one is opened.
import * as React from "react";
import * as ReactDOM from "react-dom";
import type { Result, ToastyError } from "../../core/api";
import type { GqlClientInternal } from "../../core/gql";
import { screenServices } from "../../shell/screenServices";
import type { ToastRequest } from "../../ui/props";
import { act } from "./strings";
import type { ActionKey } from "./strings";

/** What the watch page gives a window. `onDone(true)`: the scene (or the markers, or the library) changed; the page should read it again. */
export interface SceneActionCtx {
  readonly sceneId: string;
  /** The player's position when the control was pressed (seconds), null when unknown. */
  readonly positionSec: number | null;
  /** The control that opened the window: the window is placed beside it and focus returns to it. */
  readonly anchorEl: HTMLElement | null;
  readonly onDone: (changed: boolean) => void;
}

export const WRITE_TIMEOUT_MS = 30_000;

export function gqlClient(): GqlClientInternal {
  return screenServices().gql;
}

/** One document of ours. `data` is the answer's data object. A write is sent exactly once (the client does not retry roots that are not a Find). */
export async function send(name: string, document: string, variables: Record<string, unknown>, write: boolean): Promise<Result<Record<string, unknown>>> {
  const r = await gqlClient().requestDocument(name, document, variables, write ? { timeoutMs: WRITE_TIMEOUT_MS } : undefined);
  if (!r.ok) return r;
  return { ok: true, value: (r.value.data ?? {}) as Record<string, unknown> };
}

export type { ToastyError };

/** The page's one toast host (the watch page draws it: ScreenToast). */
export function toast(key: ActionKey, params?: Record<string, string | number>, action?: { readonly label: ActionKey; readonly onAction: () => void }): void {
  const req: ToastRequest = { text: act(key, params), action: action ? { label: act(action.label), onAction: action.onAction } : null };
  screenServices().toasts.show(req);
}

/** m:ss, or h:mm:ss from one hour. */
export function clock(sec: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  const p = (n: number): string => (n < 10 ? "0" + n : String(n));
  return h > 0 ? h + ":" + p(m) + ":" + p(ss) : m + ":" + p(ss);
}

/** A control to anchor a window to: the given one, else the action row, else the page body (so a window never opens on a detached anchor). */
export function anchorOf(ctx: SceneActionCtx): HTMLElement {
  if (ctx.anchorEl !== null && ctx.anchorEl.isConnected) return ctx.anchorEl;
  return document.querySelector<HTMLElement>("[data-testid=\"watch-actions\"]") ?? document.body;
}

/** Focus returns to the anchor after a close that left it on the page body (the layers' own return covers the other cases). */
export function refocus(anchor: HTMLElement | null): void {
  window.setTimeout(() => {
    try {
      const a = document.activeElement;
      if (anchor !== null && anchor.isConnected && (a === null || a === document.body)) anchor.focus({ preventScroll: true });
    } catch { /* focus is a courtesy */ }
  }, 0);
}

// ---- the host: one div at the end of <body>, drawn with ReactDOM.render (React 17), removed after the window's fade ----
const REMOVE_AFTER_MS = 400;
const opening = new Set<string>();

/** True while a window of this kind is open. */
export function isOpen(kind: string): boolean { return opening.has(kind); }

interface WindowApi {
  readonly open: boolean;
  /** Closes the window and tells the page once (ctx.onDone): `changed` true when something was written. */
  readonly close: (changed?: boolean) => void;
}

/** Draws `render(api)` in its own host. One window of a kind at a time (a second press while one is open does nothing: returns false). */
export function mountAction(kind: string, ctx: SceneActionCtx, anchor: HTMLElement | null, render: (api: WindowApi) => React.ReactElement): boolean {
  if (opening.has(kind)) return false;
  opening.add(kind);
  const host = document.createElement("div");
  host.className = "ts-root ts-wa-host";
  host.setAttribute("data-testid", "watch-action-" + kind);
  document.body.appendChild(host);
  let gone = false;
  let told = false;
  const Holder = (): React.ReactElement => {
    const [open, setOpen] = React.useState(true);
    const close = React.useCallback((changed?: boolean) => {
      if (told) return;
      told = true;
      setOpen(false);
      opening.delete(kind); // a new window of this kind may open while this one fades out (it has its own host)
      try { ctx.onDone(changed === true); } catch { /* the page's callback never breaks the window */ }
      refocus(anchor);
      window.setTimeout(() => {
        if (gone) return;
        gone = true;
        ReactDOM.unmountComponentAtNode(host);
        host.remove();
      }, REMOVE_AFTER_MS);
    }, []);
    return render({ open, close });
  };
  ReactDOM.render(<Holder />, host);
  return true;
}

