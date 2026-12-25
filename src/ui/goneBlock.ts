// The block of a screen whose file did not arrive (src/entry.ts takes it as window._tsg, so it is here and ready before anything goes wrong; the start-up
// bundle has no room for it). Until Stash says otherwise it is entry.ts's own block, word for word. Stash is asked for one of the plugin's files
// when the block appears and on every "online" (its own Retry) and window focus: 400 (plugin disabled, seen on Stash 0.31.1) or 404 (removed) means
// only a reload helps; 401 means the login ended, and the block says that, once, with the way to sign in (the signed-out notice is hidden here).
import * as React from "react";
import { tw } from "../core/stringsWeb";
import { signIn } from "./sessionNotice";

function ScreenGone(): React.ReactElement {
  const [why, setWhy] = React.useState<"net" | "reload" | "signedout">("net");
  React.useEffect(() => {
    let alive = true;
    let was = "net";
    const look = (): void => {
      fetch(new URL("plugin/toasty-stash/assets/app/screens.css", document.baseURI).toString(), { cache: "no-store" }).then((r) => {
        if (!alive) return;
        const now = r.status === 401 ? "signedout" : r.status === 400 || r.status === 404 ? "reload" : "net";
        const back = was === "signedout" && now === "net";
        was = now;
        setWhy(now);
        if (back) dispatchEvent(new Event("online")); // signed in again elsewhere: the screen is read once more
      }, () => {});
    };
    look();
    addEventListener("online", look);
    addEventListener("focus", look);
    return () => { alive = false; removeEventListener("online", look); removeEventListener("focus", look); };
  }, []);
  const words = why === "signedout" ? tw("webSessionEnded") + " " : why === "reload" ? "This page needs a reload " : "Check your connection and try again. ";
  const label = why === "signedout" ? tw("webSessionSignIn") : why === "reload" ? "Reload" : "Retry";
  const press = why === "signedout" ? signIn : why === "reload" ? () => location.reload() : () => { dispatchEvent(new Event("online")); };
  return React.createElement("center", { style: { padding: "2rem 1rem" } }, words, React.createElement("button", { className: "ts-btn", onClick: press }, label),
    why === "signedout" ? React.createElement("style", null, ".ts-session{display:none}") : null);
}

if (typeof window !== "undefined") (window as unknown as { _tsg?: React.ComponentType })._tsg = ScreenGone;
