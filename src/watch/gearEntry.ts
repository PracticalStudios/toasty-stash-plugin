// The history entry of the player's settings window (the browser's Back closes it, B-BACK). It is not an RT-01 entry: that window leaves the page
// usable, so a link, another window or a scene change can push while it is up, and a back() for the window would then take THEIR entry.
// Here the next push REPLACES the window's entry instead (window.history.pushState is stood in for while the entry is the current one), so they
// cost the same number of Back steps as with the window closed; and the entry is taken back only while it is still the current one.
// A router REPLACE made on the window's entry (the Feed player's Next / Previous) is meant for the entry below: the window's entry is given up
// first, then the replace is written again on the page's own.
const MARK = "toastyGear";

/** Settles when the back() a release made has arrived. */
let going: Promise<void> | null = null;

function arrival(h: () => void): void {
  going = new Promise<void>((resolve) => {
    const done = (): void => {
      window.removeEventListener("popstate", done);
      window.clearTimeout(timer);
      going = null;
      h();
      resolve();
    };
    const timer = window.setTimeout(done, 1000);
    window.addEventListener("popstate", done);
  });
}

/** The replace landed on the window's entry: go back and write it on the entry below (the last one, if more come meanwhile). The pop of that
 *  back() is kept from Stash's router, which already shows the new address (a capture listener on window runs before its own). */
function carryDown(h: History, state: unknown, title: string, url?: string | URL | null): void {
  const own = Object.prototype.hasOwnProperty.call(h, "replaceState");
  const before = h.replaceState;
  // The address is kept as it reads after each write: a later one without an address (queue.ts keeps its list in the state) must not lose it.
  let last: [unknown, string, string] = [state, title, ""];
  const stand = (s: unknown, n: string, u?: string | URL | null): void => {
    before.call(h, s, n, u);
    last = [s, n, window.location.href];
  };
  stand(state, title, url);
  h.replaceState = stand;
  going = new Promise<void>((resolve) => {
    const done = (e?: Event): void => {
      window.removeEventListener("popstate", done, true);
      window.clearTimeout(timer);
      if (h.replaceState === stand) {
        if (own) h.replaceState = before;
        else delete (h as { replaceState?: unknown }).replaceState;
      }
      going = null;
      if (e !== undefined) { e.stopImmediatePropagation(); before.call(h, ...last); }
      resolve();
    };
    const timer = window.setTimeout(done, 1000);
    window.addEventListener("popstate", done, true);
  });
  h.back();
}

/** Makes the entry. `onBack` runs when the user's Back leaves it. The returned function gives the entry up (the window was closed by code). */
export function holdGearEntry(onBack: () => void): () => void {
  const h = window.history;
  const id = Math.random().toString(36).slice(2);
  const own = Object.prototype.hasOwnProperty.call(h, "pushState");
  let before = h.pushState;
  const ownReplace = Object.prototype.hasOwnProperty.call(h, "replaceState");
  let beforeReplace = h.replaceState;
  let over = false;
  let placed = false;
  let x = window.scrollX;
  let y = window.scrollY;
  const ours = (): boolean => (h.state as Record<string, unknown> | null)?.[MARK] === id;
  // The entry we return to keeps its own scroll place; the page stays where the user has it.
  const stay = (): void => {
    const left = x;
    const top = y;
    window.scrollTo(left, top);
    window.requestAnimationFrame(() => window.scrollTo(left, top));
  };
  const scrolled = (): void => { x = window.scrollX; y = window.scrollY; };
  const end = (): void => {
    over = true;
    window.removeEventListener("popstate", popped);
    window.removeEventListener("scroll", scrolled);
    if (h.replaceState === standReplace) {
      if (ownReplace) h.replaceState = beforeReplace;
      else delete (h as { replaceState?: unknown }).replaceState;
    }
    if (h.pushState !== stand) return; // someone stood in after us: ours passes through from now on
    if (own) h.pushState = before;
    else delete (h as { pushState?: unknown }).pushState;
  };
  function popped(): void {
    if (ours()) return;
    end();
    stay();
    onBack();
  }
  function stand(state: unknown, title: string, url?: string | URL | null): void {
    const take = !over && ours();
    if (!over) end();
    if (!take) { before.call(h, state, title, url); return; }
    const next: Record<string, unknown> = { ...(state as Record<string, unknown> | null) };
    delete next[MARK];
    h.replaceState(next, title, url);
  }
  function standReplace(state: unknown, title: string, url?: string | URL | null): void {
    // a replace that keeps our mark only rewrites our own entry (the address's time)
    if (over || !ours() || (state as Record<string, unknown> | null)?.[MARK] === id) { beforeReplace.call(h, state, title, url); return; }
    end();
    carryDown(h, state, title, url);
  }
  const place = (): void => {
    if (over) return;
    before = h.pushState;
    before.call(h, { ...(h.state as object | null), [MARK]: id }, "");
    placed = true;
    h.pushState = stand;
    beforeReplace = h.replaceState;
    h.replaceState = standReplace;
    window.addEventListener("popstate", popped);
    window.addEventListener("scroll", scrolled);
  };
  if (going === null) place();
  else void going.then(place);
  return () => {
    if (over) return;
    const take = placed && ours();
    scrolled();
    end();
    if (!take) return;
    arrival(stay);
    h.back();
  };
}
