// PLAYER P3 (WATCH-PLAYER-DESKTOP-DESIGN.md 3.4): markers are chapters. Pure rules, no DOM, no timers.
// A marker's name is its title, else its primary tag's name (the rule the description box uses, src/watch/Description.tsx).
// The bar is cut at every marker's second; a chapter runs to the next marker; the part before the first marker has no name;
// a chapter that would be under WATCH_CHAPTER_MIN_PX wide is merged into its neighbor (many markers on a narrow bar).

/** What the bar needs of one marker (a subset of the scene detail's `scene_markers`). */
export interface WatchMarker {
  readonly seconds: number;
  readonly title: string;
  readonly primary_tag: { readonly name: string };
}

export interface WatchChapter {
  readonly startSec: number;
  readonly endSec: number;
  /** null: the part before the first marker. */
  readonly name: string | null;
}

/** A chapter narrower than this (in px) is not drawn as its own piece (design 3.4). */
export const WATCH_CHAPTER_MIN_PX = 6;

/** The marker's name: its title, else its primary tag's name; "" when it has neither. */
export function watchMarkerName(m: WatchMarker): string {
  const title = typeof m.title === "string" ? m.title.trim() : "";
  if (title !== "") return title;
  const tag = m.primary_tag !== null && m.primary_tag !== undefined && typeof m.primary_tag.name === "string" ? m.primary_tag.name.trim() : "";
  return tag;
}

/** The markers that cut the bar: finite seconds inside (0, duration), sorted, one per second. A marker at 0 names the first chapter instead of cutting. */
function usable(markers: ReadonlyArray<WatchMarker>, durationSec: number): WatchMarker[] {
  const sorted = markers.filter((m) => Number.isFinite(m.seconds) && m.seconds >= 0 && m.seconds < durationSec).slice().sort((a, b) => a.seconds - b.seconds);
  const out: WatchMarker[] = [];
  for (const m of sorted) if (out.length === 0 || out[out.length - 1].seconds !== m.seconds) out.push(m);
  return out;
}

/** The chapter name at `sec` (the last marker at or before it), null before the first marker or without markers. Never needs the bar's width. */
export function watchChapterNameAt(markers: ReadonlyArray<WatchMarker> | undefined, sec: number, durationSec: number | null): string | null {
  if (markers === undefined || markers.length === 0 || !Number.isFinite(sec)) return null;
  const list = usable(markers, durationSec !== null && durationSec > 0 ? durationSec : Number.POSITIVE_INFINITY);
  let hit: WatchMarker | null = null;
  for (const m of list) { if (m.seconds <= sec) hit = m; else break; }
  if (hit === null) return null;
  const n = watchMarkerName(hit);
  return n === "" ? null : n;
}

/** The bar's chapters: without markers one unnamed chapter over the whole length (an uncut bar); with markers one per cut. A chapter under
 *  WATCH_CHAPTER_MIN_PX is merged into the previous one (the first one into the next); `barWidthPx` <= 0 (not measured) merges nothing. */
export function watchChapters(markers: ReadonlyArray<WatchMarker> | undefined, durationSec: number, barWidthPx: number): WatchChapter[] {
  if (!(durationSec > 0)) return [];
  const list = markers === undefined ? [] : usable(markers, durationSec);
  if (list.length === 0) return [{ startSec: 0, endSec: durationSec, name: null }];
  const raw: WatchChapter[] = [];
  if (list[0].seconds > 0) raw.push({ startSec: 0, endSec: list[0].seconds, name: null });
  for (let i = 0; i < list.length; i++) {
    const n = watchMarkerName(list[i]);
    raw.push({ startSec: list[i].seconds, endSec: i + 1 < list.length ? list[i + 1].seconds : durationSec, name: n === "" ? null : n });
  }
  if (!(barWidthPx > 0)) return raw;
  const px = (c: WatchChapter): number => ((c.endSec - c.startSec) / durationSec) * barWidthPx;
  const out = raw.slice();
  for (;;) {
    if (out.length <= 1) break;
    const i = out.findIndex((c) => px(c) < WATCH_CHAPTER_MIN_PX);
    if (i < 0) break;
    if (i > 0) out.splice(i - 1, 2, { startSec: out[i - 1].startSec, endSec: out[i].endSec, name: out[i - 1].name });
    else out.splice(0, 2, { startSec: out[0].startSec, endSec: out[1].endSec, name: out[1].name });
  }
  return out;
}

/** The index of the chapter that holds `sec` (the last one for the very end); -1 for none. */
export function watchChapterIndexAt(chapters: ReadonlyArray<WatchChapter>, sec: number): number {
  if (chapters.length === 0 || !Number.isFinite(sec)) return -1;
  for (let i = chapters.length - 1; i >= 0; i--) if (sec >= chapters[i].startSec) return i;
  return 0;
}
