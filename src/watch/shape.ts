// WINDOW-SPACE W-01 / W-12 (pure helpers, no DOM): which size the watch page's shell takes its SHAPE from. r is the scene's file width / height from Stash,
// then the video's own size once it reports one; the loading shell (the scene's data is not there yet) takes the card's file size, else the size of the scene
// it replaced (so a form never changes after playback starts), else null (16:9).
import { WATCH_POSTER_STATE, WATCH_SIZE_STATE } from "./address";

export interface WatchSize { readonly width: number | null; readonly height: number | null }

/** A usable size: both sides finite and positive. */
export function watchSizeKnown(s: WatchSize | null | undefined): s is { readonly width: number; readonly height: number } {
  return s !== null && s !== undefined && typeof s.width === "number" && typeof s.height === "number"
    && Number.isFinite(s.width) && Number.isFinite(s.height) && s.width > 0 && s.height > 0;
}

/** m2 (W-01): the shape the page takes. The file's size (Stash) decides; when the video reports its own size and its shape differs from the file's by more
 *  than 1 %, or the file has no usable size, the video's shape wins. When they agree (or the video has not reported) the answer is the very same object as `file`,
 *  so a caller can see that nothing changed. */
export function watchSceneSize<F extends WatchSize>(file: F, video: WatchSize | null): F | WatchSize {
  if (!watchSizeKnown(video)) return file;
  if (!watchSizeKnown(file)) return video;
  const rf = file.width / file.height, rv = video.width / video.height;
  return Math.abs(rv / rf - 1) > 0.01 ? { width: video.width, height: video.height } : file;
}

/** MF4: the router state an opener gives the watch page: the card's poster and the scene's file size (two numbers: no object that could keep a card alive).
 *  A size of 0, negative, NaN or missing is left out. Nothing to hand over: undefined. `extra` keys (the Feed's own) are kept. ONE builder for every opener. */
export function watchOpenState(poster: string | null | undefined, size: WatchSize | null | undefined, extra?: Readonly<Record<string, unknown>>): Record<string, unknown> | undefined {
  const st: Record<string, unknown> = { ...(extra ?? {}) };
  if (typeof poster === "string" && poster !== "") st[WATCH_POSTER_STATE] = poster;
  if (watchSizeKnown(size)) st[WATCH_SIZE_STATE] = [size.width, size.height];
  return Object.keys(st).length > 0 ? st : undefined;
}

/** The size an opener handed over in the router state (null: none, or not two usable numbers). */
export function watchSizeOfState(state: unknown): WatchSize | null {
  if (typeof state !== "object" || state === null) return null;
  const v = (state as Record<string, unknown>)[WATCH_SIZE_STATE];
  if (!Array.isArray(v) || v.length !== 2) return null;
  const s: WatchSize = { width: typeof v[0] === "number" ? v[0] : null, height: typeof v[1] === "number" ? v[1] : null };
  return watchSizeKnown(s) ? { width: s.width, height: s.height } : null;
}

/** The first file's size of a scene card (null when it has none or an unusable one). */
export function watchCardSize(card: { readonly files?: ReadonlyArray<{ readonly width: number; readonly height: number }> } | null | undefined): WatchSize | null {
  if (card === null || card === undefined || card.files === undefined || card.files.length === 0) return null;
  const s: WatchSize = { width: card.files[0].width, height: card.files[0].height };
  return watchSizeKnown(s) ? s : null;
}

/** MF1 / MF4 (W-12): the size the LOADING shell takes its shape from, in this order: the opener's size (router state), the next scene's card from the Up next
 *  feed, the size of the scene being left, else unknown (16:9). */
export function watchLoadingSize(card: WatchSize | null | undefined, left: WatchSize | null | undefined, opener?: WatchSize | null): WatchSize {
  if (watchSizeKnown(opener)) return { width: opener.width, height: opener.height };
  if (watchSizeKnown(card)) return { width: card.width, height: card.height };
  if (watchSizeKnown(left)) return { width: left.width, height: left.height };
  return { width: null, height: null };
}
