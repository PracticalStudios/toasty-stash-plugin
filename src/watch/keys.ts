// The watch page's keys as a pure function (WATCH-PLAYER-DESKTOP-DESIGN.md 4, the keyboard map; WATCH-02A G-WATCH-034 first part, P4).
// App (player_screen_keys.dart): Space and K play / pause, M mute, 0 to 9 jump to 0 to 90 percent, Home / End start / end, Shift+N / Shift+P.
// Desktop (YouTube's): J / L back / forward by the skip setting (10 s by default), Left / Right 5 s, Up / Down volume 1 % and Home / End
// only with the focus in the player (elsewhere they scroll the page: the browser's), F full screen, T theater, C captions, , and . one
// frame while paused, Shift+, and Shift+. (the < and > keys) speed, Ctrl+Left / Ctrl+Right the previous / next chapter, Z zoom to fill.
// N is the Up next panel in full screen (not in the pager). NOT bound here: I (mini player, not built), Escape (the layers' own; the browser leaves full screen).
/** What has keyboard focus: the stage or the page body, the seek bar (it takes Left, Right, Home, End itself), another slider (the
 *  volume's: it takes every arrow, Home and End), a button or link (it takes Space and Enter), a text field, anything else. */
export type WatchKeyTarget = "stage" | "seek" | "slider" | "button" | "editable" | "other";

export type WatchKeyAction =
  | { readonly kind: "toggle" }
  /** `big`: J / L (the skip setting); otherwise Left / Right (WATCH_SKIP_SMALL_SEC). */
  | { readonly kind: "skip"; readonly forward: boolean; readonly big: boolean }
  | { readonly kind: "volume"; readonly delta: number }
  | { readonly kind: "mute" }
  | { readonly kind: "next" }
  | { readonly kind: "previous" }
  | { readonly kind: "jump"; readonly percent: number }
  | { readonly kind: "fullscreen" }
  | { readonly kind: "theater" }
  | { readonly kind: "captions" }
  | { readonly kind: "frame"; readonly forward: boolean }
  | { readonly kind: "speed"; readonly delta: number }
  | { readonly kind: "chapter"; readonly forward: boolean }
  | { readonly kind: "zoom" }
  /** N: the Up next panel, in full screen only (the watch page; not in the Feed pager). */
  | { readonly kind: "upnext" };

export interface WatchKeyInput {
  readonly key: string;
  readonly shiftKey: boolean;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly metaKey: boolean;
  readonly target: WatchKeyTarget;
  /** Keyboard focus is on the stage or inside it (the row, the bar). Up / Down / Home / End are ours only then, or in full screen. */
  readonly inPlayer?: boolean;
  /** The browser's full screen is on: the arrows and Home / End are always ours. */
  readonly fullscreen?: boolean;
  /** The Feed's pager: no Home / End (its own keys), no theater. */
  readonly pager?: boolean;
}

/** The volume step of an arrow key (1 percent; owner 2026-11-22; row G-WATCH-034). */
export const WATCH_VOLUME_KEY_STEP = 0.01;
/** Left / Right on the page (design 1.9). */
export const WATCH_SKIP_SMALL_SEC = 5;
/** The speed keys' step and range (design 4). */
export const WATCH_SPEED_STEP = 0.25;
export const WATCH_SPEED_MIN = 0.25;
export const WATCH_SPEED_MAX = 2;

export function watchKeyAction(e: WatchKeyInput): WatchKeyAction | null {
  if (e.target === "editable") return null;
  const k = e.key;
  // The two chapter keys are the only ones with Ctrl (design 4); nothing here for Alt (Back / Forward) or the Windows / Command key.
  if (e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && (k === "ArrowLeft" || k === "ArrowRight")) {
    return e.target === "seek" || e.target === "slider" ? null : { kind: "chapter", forward: k === "ArrowRight" };
  }
  if (e.ctrlKey || e.altKey || e.metaKey) return null;
  if (k === " " || k === "Spacebar") {
    // A button, link or slider that has focus takes Space itself (native press); the stage and the page do not.
    return e.target === "stage" || e.target === "other" ? { kind: "toggle" } : null;
  }
  // WATCH-04 (player_screen_keys.dart:80-85): Shift+N / MediaTrackNext = Next, Shift+P / MediaTrackPrevious = Previous (restart or the scene before).
  if (k === "MediaTrackNext" || (e.shiftKey && (k === "N" || k === "n"))) return { kind: "next" };
  if (k === "MediaTrackPrevious" || (e.shiftKey && (k === "P" || k === "p"))) return { kind: "previous" };
  // Speed: Shift+, and Shift+. arrive as "<" and ">" on most layouts (and as "," "." with Shift on others).
  if (k === "<" || (e.shiftKey && k === ",")) return { kind: "speed", delta: -WATCH_SPEED_STEP };
  if (k === ">" || (e.shiftKey && k === ".")) return { kind: "speed", delta: WATCH_SPEED_STEP };
  if (e.shiftKey) return null;
  if (k === "k" || k === "K") return { kind: "toggle" };
  if (k === "m" || k === "M") return { kind: "mute" };
  if (k === "f" || k === "F") return { kind: "fullscreen" };
  if (k === "t" || k === "T") return e.pager === true ? null : { kind: "theater" };
  if (k === "c" || k === "C") return { kind: "captions" };
  if (k === "z" || k === "Z") return { kind: "zoom" };
  if (k === "n" || k === "N") return e.fullscreen === true && e.pager !== true ? { kind: "upnext" } : null; // plain N (Shift+N was Next above); Stash's "n = New" lives on its list pages
  if (k === "j" || k === "J") return { kind: "skip", forward: false, big: true };
  if (k === "l" || k === "L") return { kind: "skip", forward: true, big: true };
  if (k === ",") return { kind: "frame", forward: false };
  if (k === ".") return { kind: "frame", forward: true };
  const mine = e.inPlayer === true || e.fullscreen === true;
  if (k === "Home") return e.target === "seek" || e.target === "slider" || e.pager === true || !mine ? null : { kind: "jump", percent: 0 };
  if (k === "End") return e.target === "seek" || e.target === "slider" || e.pager === true || !mine ? null : { kind: "jump", percent: 100 };
  if (k.length === 1 && k >= "0" && k <= "9") return { kind: "jump", percent: Number(k) * 10 };
  if (k === "ArrowLeft" || k === "ArrowRight") {
    return e.target === "seek" || e.target === "slider" ? null : { kind: "skip", forward: k === "ArrowRight", big: false };
  }
  if (k === "ArrowUp" || k === "ArrowDown") {
    return e.target === "slider" || !mine ? null : { kind: "volume", delta: k === "ArrowUp" ? WATCH_VOLUME_KEY_STEP : -WATCH_VOLUME_KEY_STEP };
  }
  return null;
}
