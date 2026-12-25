// The notice of a login that ended (SessionWatch, HTTP 401): said once, in the toast's look, with the way to Stash's own login page and back.
// It stays until it is dismissed or the login is back (signed in in another tab). Plain DOM on <body> (inside the full-screen element while there
// is one), so it needs no file that only a signed-in page can fetch. Nothing navigates by itself: a playing video goes on.
import type { GqlClient, SessionWatch } from "../core/api";
import { tw } from "../core/stringsWeb";

/** While the notice's login is still out and the tab is shown, this often one Version read asks whether it is back. */
export const SESSION_PROBE_MS = 5000;

/** A dismissed notice asks this much less often (a window focus still asks at once). */
export const SESSION_PROBE_DISMISSED_MS = 60000;

/** To Stash's own login page, which comes back to this address. */
export function signIn(): void {
  location.assign(new URL("login", document.baseURI).toString() + "?returnURL=" + encodeURIComponent(location.href));
}

export function installSessionNotice(session: SessionWatch, gql: Pick<GqlClient, "request">): void {
  let box: HTMLElement | null = null;
  let timer: number | undefined;
  const probe = (): void => {
    if (document.visibilityState === "hidden") return;
    void gql.request("Version", {}).then((r) => { if (r.ok) session.restore(); }, () => {});
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === "Escape" && !e.defaultPrevented && !(e.target as Element | null)?.closest?.("input, textarea, select, [contenteditable]")) wave();
  };
  const place = (): void => { if (box) (document.fullscreenElement ?? document.body).append(box); };
  const dismiss = (): void => {
    box?.remove();
    box = null;
    document.removeEventListener("keydown", onKey);
    document.removeEventListener("fullscreenchange", place);
  };
  // Dismissed by the user: the words go, the question of whether the login is back goes on, slowly.
  const wave = (): void => {
    dismiss();
    window.clearInterval(timer);
    timer = window.setInterval(probe, SESSION_PROBE_DISMISSED_MS);
  };
  const el = (tag: string, cls: string, words?: string): HTMLElement => {
    const n = document.createElement(tag);
    n.className = cls;
    if (words !== undefined) n.textContent = words;
    return n;
  };
  const show = (): void => {
    box = el("div", "ts-root ts-session");
    const toast = el("div", "ts-toast is-shown");
    toast.setAttribute("role", "status");
    const art = el("span", "ts-toast__art");
    art.setAttribute("aria-hidden", "true");
    const words = el("span", "ts-toast__words", tw("webSessionEnded"));
    words.onclick = wave;
    const go = el("button", "ts-toast__action", tw("webSessionSignIn")) as HTMLButtonElement;
    go.type = "button";
    go.onclick = signIn;
    toast.append(art, words, go);
    box.append(toast);
    place();
    document.addEventListener("keydown", onKey);
    document.addEventListener("fullscreenchange", place);
  };
  session.subscribe(() => {
    if (session.lost()) {
      show();
      timer = window.setInterval(probe, SESSION_PROBE_MS);
      window.addEventListener("focus", probe);
    } else {
      dismiss();
      window.clearInterval(timer);
      window.removeEventListener("focus", probe);
    }
  });
}
