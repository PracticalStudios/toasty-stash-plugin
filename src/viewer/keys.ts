/**
 * IV-07 keys.ts: the image viewer's key map (pure; no React, no timers). Port of the app's
 * lib/features/image/ui/viewer_keys.dart (ViewerKeys.handle, lines 41-111) onto the web's keydown / keyup, plus the focus
 * rules of the plugin's key map (PLAN.md B18, five rules) and PLAN-GALLERY IV-F06, IV-F11, IV-202 to IV-211.
 *
 * The app's rules, kept:
 *   overlay open (IV-202)        Escape (a fresh press) hides it; every other key is the overlay's own: no action here.
 *   Up / Down held (IV-208)      a key repeat zooms in (Up) or out (Down) in hold steps and marks "holding"; the release after
 *                                a hold does nothing else.
 *   Up / Down short (IV-209)     acts on KEY RELEASE, only when no repeat came, not zoomed: shows the overlay. Zoomed, the
 *                                FIRST press pans (panUp / panDown) and the repeats zoom (IV-F11).
 *   zoomed (IV-205, IV-206)      Left / Right / Up / Down pan (Left and Right also on a repeat, as the app: its pan check has no
 *                                key-down test); Escape returns to fit.
 *   not zoomed (REFINE-C 8)     Home / End: the first / last photo (the grid: the first / last page), ONE move per press.
 *   not zoomed (IV-203, IV-204)  Left / Right: previous / next, ONE move per press (a key repeat is not a key-down event in the
 *                                app, so a held arrow pages once); Escape closes the viewer.
 *   Enter, Space, Select (IV-210) show the overlay (a fresh press), zoomed or not.
 *   + / = and - (IV-207)         zoom in / out by the button step (a fresh press).
 * Added for the web (each one stated):
 *   - A short Up / Down is only acted on at release when its key-down was SEEN here (`pendingVertical`): on the web focus can
 *     move between the key-down and the key-up (the key went down on a control that kept it), and a lone key-up must not
 *     open the overlay. The app has one focus owner and needs no such guard.
 *   - A key with Ctrl, Alt or Meta is not ours (the browser's own keys keep working, IV-211).
 *   - Right-to-left: the app's keys do not mirror (viewer_keys.dart maps ArrowLeft to previous in every language) but its pages
 *     do (a PageView lays the next page to the left in right-to-left). The plugin mirrors the two paging keys so that the key
 *     points where the page comes from; one constant switches it off (VIEWER_KEYS_MIRROR_IN_RTL).
 *
 * Who gets a key (B18 rule 1, 4, 5 and IV-F06) is `viewerKeyGate`: a text field and an open window / menu / sheet take every
 * key; a focused button or link keeps Enter and Space; a focused slider, radio group, tab or menu item keeps its own arrow keys;
 * everything else still acts. Left and Right page while one of the viewer's own chrome buttons has focus (IV-F06).
 */

/** Rule IV-034 / IV-203: a move by key or button slides 420 ms (the app's StashTokens.durPush, token --ts-dur-push). */
export const VIEWER_SLIDE_MS = 420;

/** Mirror Left / Right in right-to-left (see the file comment). false = the app's literal map. */
export const VIEWER_KEYS_MIRROR_IN_RTL = true;

/** What a key does in the viewer (the app's ViewerKeyAction, same names). */
export type ViewerKeyAction =
  | "none"
  | "previous"
  | "next"
  | "first"
  | "last"
  | "panLeft"
  | "panRight"
  | "panUp"
  | "panDown"
  | "zoomIn"
  | "zoomOut"
  | "holdZoomIn"
  | "holdZoomOut"
  | "resetZoom"
  | "showOverlay"
  | "hideOverlay"
  | "close";

/** The part of a KeyboardEvent the map reads. */
export interface ViewerKeySample {
  readonly type: "down" | "up";
  readonly key: string;
  readonly repeat: boolean;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly metaKey: boolean;
}

export interface ViewerKeyContext {
  readonly zoomed: boolean;
  /** The details overlay is open. */
  readonly overlay: boolean;
}

export function sampleOf(e: KeyboardEvent): ViewerKeySample {
  return { type: e.type === "keyup" ? "up" : "down", key: e.key, repeat: e.repeat, ctrlKey: e.ctrlKey, altKey: e.altKey, metaKey: e.metaKey };
}

/** Escape, and the Back keys some keyboards and remotes send (the app's _isBack). */
export function isBackKey(key: string): boolean {
  return key === "Escape" || key === "GoBack" || key === "BrowserBack";
}

/** Enter, numpad Enter (also "Enter" on the web), Space, Select (the app's _isActivate; a gamepad A has no keyboard event). */
export function isActivateKey(key: string): boolean {
  return key === "Enter" || key === " " || key === "Spacebar" || key === "Select";
}

export interface ViewerKeys {
  handle(e: ViewerKeySample, ctx: ViewerKeyContext): ViewerKeyAction;
  /** Forget a hold (the viewer closed, focus left, the window lost focus). */
  reset(): void;
}

/** One map per open viewer: it holds the hold flag and the pending short press (O(1) per event). */
export function createViewerKeys(): ViewerKeys {
  let holding = false;
  let pendingVertical: string | null = null;
  return {
    reset() {
      holding = false;
      pendingVertical = null;
    },
    handle(e, ctx) {
      const k = e.key;
      const vertical = k === "ArrowUp" || k === "ArrowDown";
      const down = e.type === "down";
      const fresh = down && !e.repeat; // the app's KeyDownEvent (a repeat is its KeyRepeatEvent)
      if (down && (e.ctrlKey || e.altKey || e.metaKey)) return "none";
      if (ctx.overlay) {
        holding = false;
        pendingVertical = null;
        return fresh && isBackKey(k) ? "hideOverlay" : "none";
      }
      if (vertical && down && e.repeat) {
        holding = true;
        return k === "ArrowUp" ? "holdZoomIn" : "holdZoomOut";
      }
      if (vertical && !down) {
        const seen = pendingVertical === k;
        pendingVertical = null;
        if (holding) {
          holding = false;
          return "none";
        }
        if (!seen || ctx.zoomed) return "none";
        return "showOverlay";
      }
      if (!down) return "none";
      if (ctx.zoomed) {
        if (k === "ArrowLeft") return "panLeft";
        if (k === "ArrowRight") return "panRight";
        if (k === "ArrowUp" && fresh) return "panUp";
        if (k === "ArrowDown" && fresh) return "panDown";
        if (fresh && isBackKey(k)) return "resetZoom";
      } else if (fresh) {
        if (k === "ArrowLeft") return "previous";
        if (k === "ArrowRight") return "next";
        if (k === "Home") return "first"; // the first / last photo (single view), the first / last page (the grid keys in Layer.tsx)
        if (k === "End") return "last";
        if (vertical) {
          pendingVertical = k; // acted on at the key-up, when no repeat came
          return "none";
        }
        if (isBackKey(k)) return "close";
      }
      if (!fresh) return "none";
      if (isActivateKey(k)) return "showOverlay";
      if (k === "=" || k === "+") return "zoomIn";
      if (k === "-") return "zoomOut";
      return "none";
    },
  };
}

/** Left / Right are previous / next; in right-to-left they swap (VIEWER_KEYS_MIRROR_IN_RTL). Other actions are unchanged
 *  (the pan keys keep their physical direction, as in the app). */
export function mirrorForDirection(action: ViewerKeyAction, rtl: boolean, mirror: boolean = VIEWER_KEYS_MIRROR_IN_RTL): ViewerKeyAction {
  if (!rtl || !mirror) return action;
  if (action === "previous") return "next";
  if (action === "next") return "previous";
  return action;
}

// ---- who gets a key (B18, IV-F06) ---------------------------------------------------------------------------------------

/**
 * Where keyboard focus is, as the viewer reads it:
 *   "text"    a text field, select or editable element: no key is ours.
 *   "layer"   inside an open window, menu, sheet or dialog that is NOT the viewer itself: it takes every key.
 *   "chrome"  one of the viewer's own chrome buttons (edge buttons, close, zoom cluster; VIEWER_CHROME_SELECTOR).
 *   "button"  any other button, link or role=button.
 *   "arrows"  a slider, radio, tab, menu item or listbox option: it keeps its own arrow keys.
 *   "control" any other focusable thing.
 *   "stage"   the stage itself.   "none"  nothing interactive (the page body), or focus outside the viewer.
 */
export type ViewerFocus = "text" | "layer" | "chrome" | "button" | "arrows" | "control" | "stage" | "none";

/** The viewer's own chrome buttons. Another piece that draws a chrome button gives it `data-iv-chrome`. */
export const VIEWER_CHROME_SELECTOR = "[data-iv-chrome], .ts-iv-pager__prev, .ts-iv-pager__next, .ts-iv__ctl, .ts-iv__zoom button";
/** The viewer layer's root: the piece that draws the layer gives it `data-iv-layer`; without it the pager's root counts. */
export const VIEWER_LAYER_ATTR = "data-iv-layer";

const TEXT_SELECTOR = "input, textarea, select, [contenteditable=''], [contenteditable='true']";
/** A window, menu, sheet or dialog (the Reels pager's LAYER_SELECTOR). */
const LAYER_SELECTOR = ".ts-sheet, .ts-window, .ts-menu, .ts-dialog, [role='dialog'], [role='menu'], [role='listbox']";
const ARROWS_SELECTOR = "[role='slider'], [role='radio'], [role='radiogroup'], [role='tab'], [role='tablist'], [role='menuitem'], [role='option'], [role='spinbutton']";
const BUTTON_SELECTOR = "button, a[href], [role='button'], summary";

/**
 * Reads document.activeElement against the viewer: `stage` is the pager's root, `layerRoot` the viewer layer's root (default
 * the stage). A window opened from the viewer is portaled outside `layerRoot`, so it counts as "layer"; the viewer's own
 * overlay (inside `layerRoot`) does not.
 */
export function viewerFocusOf(stage: HTMLElement | null, layerRoot: HTMLElement | null, active: Element | null = typeof document === "undefined" ? null : document.activeElement): ViewerFocus {
  if (active === null || active === document.body || active === document.documentElement) return "none";
  const root = layerRoot ?? stage;
  if (stage !== null && active === stage) return "stage";
  if (active.closest(TEXT_SELECTOR) !== null || (active as HTMLElement).isContentEditable) return "text";
  const layer = active.closest(LAYER_SELECTOR);
  // an open window / menu / sheet outside the viewer's own root (the root itself may be a role=dialog; so may its overlay)
  if (layer !== null && (root === null || !root.contains(layer))) return "layer";
  if (root !== null && !root.contains(active)) return "none";
  if (active.closest(VIEWER_CHROME_SELECTOR) !== null) return "chrome";
  if (active.closest(ARROWS_SELECTOR) !== null) return "arrows";
  if (active.closest(BUTTON_SELECTOR) !== null) return "button";
  return active === root ? "stage" : "control";
}

const OWN_ARROWS: ReadonlySet<string> = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"]);

/**
 * B18: does the viewer act on this key for this focus? (rules 1, 4 and 5, and IV-F06)
 *   text, layer   no key.
 *   chrome        everything except Enter and Space (the button's own); Left and Right page (IV-F06).
 *   button        everything except Enter and Space.
 *   arrows        everything except Enter, Space and the arrow / Home / End / Page keys (the control's own).
 *   control       everything except Enter and Space.
 *   stage, none   every key.
 */
export function viewerKeyGate(focus: ViewerFocus, key: string): boolean {
  switch (focus) {
    case "text":
    case "layer":
      return false;
    case "stage":
    case "none":
      return true;
    case "arrows":
      return !(key === " " || key === "Spacebar" || key === "Enter" || OWN_ARROWS.has(key));
    default:
      return !(key === " " || key === "Spacebar" || key === "Enter");
  }
}

// ---- Stash's own key bindings (A-38: MousetrapPause) -------------------------------------------------------------------

interface MousetrapLike {
  pause?: () => void;
  unpause?: () => void;
}
interface PluginKeyLibraries {
  readonly Mousetrap?: MousetrapLike;
  readonly MousetrapPause?: (m: MousetrapLike) => MousetrapLike;
}

function stashLibraries(): PluginKeyLibraries | null {
  try {
    const api = (globalThis as unknown as { PluginApi?: { libraries?: PluginKeyLibraries } }).PluginApi;
    return api?.libraries ?? null;
  } catch {
    return null;
  }
}

export interface StashKeyPause {
  /** Pauses Stash's own bindings (its "g" shortcuts, "?", "/", "n" ...) and returns the resume. Counted: the first pause
   *  pauses, the last resume resumes; calling a resume twice does nothing the second time. Never throws. */
  pause(): () => void;
  readonly depth: number;
}

/** `lib` is read at each pause / resume (default: PluginApi.libraries). Without Stash's Mousetrap it does nothing. */
export function createStashKeyPause(lib: () => PluginKeyLibraries | null = stashLibraries): StashKeyPause {
  let depth = 0;
  const mousetrap = (): MousetrapLike | null => {
    const l = lib();
    const m = l?.Mousetrap ?? null;
    if (m === null) return null;
    if (typeof m.pause !== "function" && typeof l?.MousetrapPause === "function") {
      try {
        l.MousetrapPause(m);
      } catch {
        /* the library stays as it is */
      }
    }
    return m;
  };
  return {
    get depth() {
      return depth;
    },
    pause() {
      depth++;
      if (depth === 1) {
        try {
          mousetrap()?.pause?.();
        } catch {
          /* Stash's bindings stay on; the viewer's own keys still work */
        }
      }
      let done = false;
      return () => {
        if (done) return;
        done = true;
        depth--;
        if (depth === 0) {
          try {
            mousetrap()?.unpause?.();
          } catch {
            /* nothing to resume */
          }
        }
      };
    },
  };
}

/** The one shared pause of this page (Reels and the viewer count on it together). */
export const stashKeyPause: StashKeyPause = createStashKeyPause();

// ---- the page under the viewer must not see the viewer's keys (Stash's gallery paging is a plain document listener) -------

/** Keys the viewer acts on or reserves while open (arrows, Home / End, Page keys, the Back keys, zoom). Enter and Space are
 *  left to the control that has focus, so they are not here. */
export function viewerKeyReserved(key: string): boolean {
  return OWN_ARROWS.has(key) || isBackKey(key) || key === "=" || key === "+" || key === "-";
}

export interface ViewerKeyShield {
  /** While held, a reserved key (and no Ctrl / Alt / Meta) the viewer takes by the focus rules (viewerKeyGate) stops at the
   *  window's capture phase, so no page listener (Stash's own paging, the shell's) sees it. Counted; resume once. Never throws.
   *  The viewer's own key handlers must listen on window with capture: they still run (stopPropagation, not immediate). */
  hold(layerRoot: () => HTMLElement | null): () => void;
  readonly depth: number;
}

export function createViewerKeyShield(win: Window | null = typeof window === "undefined" ? null : window): ViewerKeyShield {
  const roots: Array<() => HTMLElement | null> = [];
  const onKey = (e: KeyboardEvent): void => {
    try {
      if (e.ctrlKey || e.altKey || e.metaKey || e.isComposing || !viewerKeyReserved(e.key)) return;
      const root = roots.length > 0 ? roots[roots.length - 1]() : null;
      if (root === null || !root.isConnected || viewerLayerOpen(root)) return;
      if (!viewerKeyGate(viewerFocusOf(null, root), e.key)) return;
      e.stopPropagation();
    } catch {
      /* the key goes on to the page */
    }
  };
  const types = ["keydown", "keypress", "keyup"] as const;
  return {
    get depth() {
      return roots.length;
    },
    hold(layerRoot) {
      if (win === null) return () => undefined;
      roots.push(layerRoot);
      if (roots.length === 1) for (const t of types) win.addEventListener(t, onKey, true);
      let done = false;
      return () => {
        if (done) return;
        done = true;
        const i = roots.indexOf(layerRoot);
        if (i >= 0) roots.splice(i, 1);
        if (roots.length === 0) for (const t of types) win.removeEventListener(t, onKey, true);
      };
    },
  };
}

/** The one shield of this page: the viewer layer holds it while it is open. */
export const viewerKeyShield: ViewerKeyShield = createViewerKeyShield();

/** An open window, menu, sheet or dialog outside the viewer layer's root (it takes the keys, wherever focus is). */
export function viewerLayerOpen(root: HTMLElement): boolean {
  const all = root.ownerDocument.querySelectorAll(LAYER_SELECTOR);
  for (let i = 0; i < all.length; i++) if (all[i] !== root && !root.contains(all[i])) return true;
  return false;
}
