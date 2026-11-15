/**
 * SG-01 session.ts: the page load's objects of the suggestions, made on the first use (the field's first focus or key, a results page, or
 * the first watch page): the name lookup, the stored lists, and the two ways something is recorded. The panel and the field reach it
 * through `import()`, so a Stash page that is not ours never loads it (start-up budget, ref/CONVENTIONS.md).
 */
import { screenServices } from "../../shell/screenServices";
import { createLookup } from "./lookup";
import type { Lookup } from "./lookup";
import { createSuggestSource } from "./source";
import { createStoredSearch } from "./stored";
import type { StoredSearch } from "./stored";
import { BROWSER_TIMERS } from "./timers";
import { clearUserSearch, pendingUserSearch } from "./intent";
import { SUGGEST_MIN_CHARS, pictureOf } from "./rules";

export interface SuggestSession {
  readonly lookup: Lookup;
  readonly stored: StoredSearch;
}

let built: SuggestSession | null = null;
let nowMs: () => number = () => Date.now();
let mediaUrl: (url: string | null | undefined) => string | null = (u) => u ?? null;

export function suggestSession(): SuggestSession {
  if (built !== null) return built;
  const s = screenServices();
  nowMs = () => s.platform.clock.nowMs();
  mediaUrl = (u) => s.stash.mediaUrl(u);
  built = {
    lookup: createLookup(createSuggestSource(s.stash), BROWSER_TIMERS),
    stored: createStoredSearch(s.store, nowMs),
  };
  return built;
}

/** An earlier search: the text of a search that found something, or of a suggestion that was opened
 *  (search_controller.dart:154 remember, :162 openedSuggestion). Texts shorter than the search minimum are not kept. */
export function recordSearch(text: string): void {
  if (text.trim().length < SUGGEST_MIN_CHARS) return;
  try { suggestSession().stored.addSearch(text); } catch { /* nothing is lost but one entry */ }
}

interface WatchedState { query: string; phase: string; items: ReadonlyArray<unknown>; top?: unknown }

/** The app stores a search the USER started once it found something of any kind (search_controller.dart:144, :452-455 `anyFound`).
 *  Reads the results page's state (read only): the search the user started (intent.ts) and that is ready with a scene or a matched name
 *  is stored once; a search with no results or a failed one stores nothing; a results page reached by Back / Forward, a reload or a
 *  pasted link was not started by the user and stores nothing. Called once by the page (src/search/SearchPage.tsx) with its controller. */
export function watchSearchState(controller: { state(): WatchedState; subscribe(l: (s: WatchedState) => void): () => void }): () => void {
  const look = (s: WatchedState): void => {
    const want = pendingUserSearch();
    if (want === null || s.query !== want) return;
    if (s.phase === "ready" && (s.items.length > 0 || (s.top !== undefined && s.top !== null))) {
      clearUserSearch();
      recordSearch(s.query);
    } else if (s.phase === "empty" || s.phase === "error") {
      clearUserSearch();
    }
  };
  return controller.subscribe(look); // the unsubscribe: the owner may end the watch
}

/** What the watch page hands over about the scene it has loaded (no read of ours): its id, title, file names and screenshot address. */
export interface OpenedScene {
  readonly id: string;
  readonly title: string | null;
  readonly files: ReadonlyArray<{ readonly basename: string }>;
  readonly paths: { readonly screenshot: string | null };
}

/** The recording of an opened scene (recent_scenes.dart: "every open"). The scene that is already the newest and was opened under a
 *  minute ago is not recorded again. One store write per newly opened scene; no read. */
export function noteSceneOpened(scene: OpenedScene): void {
  try {
    const s = suggestSession();
    const id = String(scene.id);
    const top = s.stored.recent()[0];
    if (top !== undefined && top.id === id && nowMs() - top.at < 60_000) return;
    const title = scene.title !== null && scene.title.trim() !== "" ? scene.title : scene.files.length > 0 ? scene.files[0]!.basename : "";
    if (title.trim() === "") return;
    s.stored.addScene({ id, title, at: nowMs(), img: pictureOf(mediaUrl(scene.paths.screenshot)) });
  } catch { /* nothing is lost but one entry */ }
}
