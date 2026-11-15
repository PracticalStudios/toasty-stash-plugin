// FEED PAGER (P2): the pager's keys, pure. Desktop form of the app's vertical swipe (player_screen_pager.dart: up = the next video,
// down = the previous one): Arrow Down / Page Down = next, Arrow Up / Page Up = previous, Escape = close (Back).
export type PagerKeyAction = "next" | "previous" | "close";

export interface PagerKeyInput {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  /** The focused element is a text field. */
  readonly editable: boolean;
  /** The focused element is a slider (the volume's or the seek bar): it takes the arrow keys itself. */
  readonly slider: boolean;
}

export function pagerKeyAction(e: PagerKeyInput): PagerKeyAction | null {
  if (e.ctrlKey || e.altKey || e.metaKey || e.editable) return null;
  if (e.key === "Escape") return e.shiftKey ? null : "close";
  // the watch row's own keys (app: player_screen_keys.dart:80-85; the pager draws no Next / Previous buttons of the row): Shift+N, Shift+P, the media keys (F12)
  if (e.key === "MediaTrackNext" || (e.shiftKey && (e.key === "N" || e.key === "n"))) return "next";
  if (e.key === "MediaTrackPrevious" || (e.shiftKey && (e.key === "P" || e.key === "p"))) return "previous";
  if (e.shiftKey) return null;
  if (e.key === "PageDown") return "next";
  if (e.key === "PageUp") return "previous";
  if (e.slider) return null;
  if (e.key === "ArrowDown") return "next";
  if (e.key === "ArrowUp") return "previous";
  return null;
}

/** A held key moves one video per this many ms at most (the app's slide is 220 ms, player_screen_pager.dart:79). */
export const PAGER_KEY_REPEAT_MS = 220;
