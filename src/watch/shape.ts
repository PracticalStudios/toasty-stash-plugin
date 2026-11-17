// Pure helpers, no DOM: the router state an opener (Home, Search, Reels details) hands to the watch page. Only the card's poster travels;
// no file size (owner 2026-11-16: every video gets the 16:9 box).
import { WATCH_POSTER_STATE } from "./address";

/** The router state an opener gives the watch page: the card's poster. Nothing to hand over: undefined. `extra` keys are kept. ONE builder for every opener. */
export function watchOpenState(poster: string | null | undefined, extra?: Readonly<Record<string, unknown>>): Record<string, unknown> | undefined {
  const st: Record<string, unknown> = { ...(extra ?? {}) };
  if (typeof poster === "string" && poster !== "") st[WATCH_POSTER_STATE] = poster;
  return Object.keys(st).length > 0 ? st : undefined;
}
