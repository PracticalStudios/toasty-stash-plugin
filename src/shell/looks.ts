/**
 * The looks other than Toasty, loaded on demand (review nav-1, the budget: about 14 KB that every Stash page loaded for
 * nothing). The shell stylesheet carries only the default look (Toasty, no attribute); the light look, the eight named looks
 * and amber buttons are in dist/app/looks.css (the build cuts them out of src/core/tokens.css), loaded here:
 *   - applyLook(name): the way a look switch (a later settings choice) changes the look. It loads looks.css FIRST and only
 *     then sets data-ts-look; a missing or failed load leaves the attribute, so the current look stays (one log line).
 *   - watchLooks(): anything that sets data-ts-look or data-ts-buttons directly (a screen, the gallery, a test) gets the
 *     file loaded as soon as the attribute appears; until it arrives the Toasty colors show.
 * One <link data-toasty="looks-css"> per page; a failed load is not remembered, so the next request tries again.
 */
import { PLUGIN_ID } from "./mount";

export const LOOK_ATTR = "data-ts-look";
export const BUTTONS_ATTR = "data-ts-buttons";

export function looksCssUrl(baseHref: string = document.baseURI, build: string = __TOASTY_BUILD__): string {
  const url = new URL(`plugin/${PLUGIN_ID}/assets/app/looks.css`, baseHref);
  url.searchParams.set("v", build);
  return url.toString();
}

let loading: Promise<boolean> | null = null;
let failLogged = false;

/** Loads dist/app/looks.css once. Resolves true when its rules are in effect, false when it could not be loaded. */
export function loadLooks(): Promise<boolean> {
  if (loading) return loading;
  const p = new Promise<boolean>((resolve) => {
    try {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = looksCssUrl();
      link.setAttribute("data-toasty", "looks-css");
      link.onload = () => resolve(true);
      link.onerror = () => {
        link.remove();
        resolve(false);
      };
      document.head.appendChild(link);
    } catch {
      resolve(false);
    }
  }).then((ok) => {
    if (!ok) {
      if (loading === p) loading = null; // try again next time
      if (!failLogged) {
        failLogged = true;
        console.warn("[toasty] the plugin's looks could not be loaded; the current look stays");
      }
    }
    return ok;
  });
  loading = p;
  return p;
}

/** Switches the look on `el` (default <html>): null or "toasty" = the default look. Loads the looks first; on a failed
 *  load nothing changes (the current look stays) and the result is false. */
export async function applyLook(name: string | null, el: Element = document.documentElement): Promise<boolean> {
  if (!name || name === "toasty") {
    el.removeAttribute(LOOK_ATTR);
    return true;
  }
  if (!(await loadLooks())) return false;
  el.setAttribute(LOOK_ATTR, name);
  return true;
}

function anyLookSet(): boolean {
  return document.querySelector(`[${LOOK_ATTR}]:not([${LOOK_ATTR}="toasty"]), [${BUTTONS_ATTR}]`) !== null;
}

let watching = false;
/** Loads the looks as soon as any element of the page carries a look or button-color attribute. Never throws. */
export function watchLooks(): void {
  if (watching) return;
  watching = true;
  try {
    if (anyLookSet()) {
      void loadLooks();
      return;
    }
    if (typeof MutationObserver === "undefined") return;
    const mo = new MutationObserver(() => {
      if (!anyLookSet()) return;
      mo.disconnect();
      void loadLooks().then((ok) => {
        if (!ok) watchAgain();
      });
    });
    const watchAgain = () => mo.observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: [LOOK_ATTR, BUTTONS_ATTR] });
    watchAgain();
  } catch {
    /* the looks are a courtesy: Toasty stays */
  }
}
