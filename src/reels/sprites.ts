/**
 * RL-09 sprites.ts: the scrub bar bubble's preview picture. Pure rules over the cue list that src/ui/PreviewHover.ts
 * already reads (parseSpriteVtt, loadSpriteCues, SpriteCue, frameStyle); this file adds the app's cue lookup by time
 * (sprite_scrubber.dart `spriteCueAt`, binary search) and the picture's CSS. No timers.
 */
import { frameStyle, type SpriteCue } from "../ui/PreviewHover";

export type { SpriteCue };
export { loadSpriteCues, parseSpriteVtt } from "../ui/PreviewHover";

/** The cue that covers `ms` (start <= t < end) by binary search; past the last cue the last cue; before the first, or an
 *  empty list, null (sprite_scrubber.dart:`spriteCueAt`). The list must be sorted by start (Stash writes it so; callers
 *  that are not sure sort with `sortedCues`). */
export function spriteCueAtMs(cues: ReadonlyArray<SpriteCue>, ms: number): SpriteCue | null {
  if (cues.length === 0 || !Number.isFinite(ms)) return null;
  const t = ms / 1000;
  let lo = 0, hi = cues.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const c = cues[mid];
    if (t < c.start) hi = mid - 1;
    else if (t >= c.end) lo = mid + 1;
    else return c;
  }
  const last = cues[cues.length - 1];
  return t >= last.end ? last : null;
}

/** A copy sorted by start time (the app sorts after reading). */
export function sortedCues(cues: ReadonlyArray<SpriteCue>): SpriteCue[] {
  return cues.slice().sort((a, b) => a.start - b.start);
}

/** The inline style of the preview picture for a cue: the sheet, and size and position that show only that tile. */
export function previewPictureStyle(cue: SpriteCue, cues: ReadonlyArray<SpriteCue>, sheetUrl: string): { backgroundImage: string; backgroundSize: string; backgroundPosition: string } {
  const f = frameStyle(cue, cues);
  return { backgroundImage: `url("${sheetUrl.replace(/[\r\n]/g, "").replace(/\\/g, "%5C").replace(/"/g, "%22")}")`, backgroundSize: f.size, backgroundPosition: f.position };
}
