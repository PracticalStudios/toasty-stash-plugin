/** What a playlist row shows besides the picture: title, subtitle, "resolution · duration". Ports of the app's BrowseStrings.resolution / subtitle / duration (browse_strings.dart:218-263). Pure. */
import type { SceneCardFields } from "../core/contract";

/** The resolution label from the file's SHORTER side (BrowseStrings.resolution); null when unknown. */
export function resolutionLabel(shortSide: number | null | undefined): string | null {
  const n = shortSide;
  if (typeof n !== "number" || !(n > 0)) return null;
  if (n >= 6144) return "HUGE";
  if (n >= 3840) return "8K";
  if (n >= 3584) return "7K";
  if (n >= 3000) return "6K";
  if (n >= 2560) return "5K";
  if (n >= 1920) return "4K";
  if (n >= 1440) return "1440p";
  if (n >= 1080) return "1080p";
  if (n >= 720) return "720p";
  if (n >= 540) return "540p";
  if (n >= 480) return "480p";
  if (n >= 360) return "360p";
  if (n >= 240) return "240p";
  return "144p";
}

/** "m:ss" under an hour, "h:mm:ss" from an hour (BrowseStrings.duration). */
export function durationText(seconds: number): string {
  const total = Math.round(Number.isFinite(seconds) && seconds > 0 ? seconds : 0);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const two = (n: number): string => (n < 10 ? "0" + n : String(n));
  return h > 0 ? h + ":" + two(m) + ":" + two(s) : m + ":" + two(s);
}

/** The scene's title; a scene with none shows its first file's name. */
export function sceneTitle(c: SceneCardFields): string {
  const t = c.title;
  if (typeof t === "string" && t.trim() !== "") return t;
  const f = c.files.length > 0 ? c.files[0].basename : "";
  return f;
}

export interface RowMeta {
  readonly title: string;
  /** Studio name, else the date, else null. */
  readonly subtitle: string | null;
  /** "1080p · 24:10", or null when there is nothing to show. */
  readonly line: string | null;
}

export function rowMetaOf(c: SceneCardFields): RowMeta {
  const file = c.files.length > 0 ? c.files[0] : null;
  const parts: string[] = [];
  const res = file ? resolutionLabel(Math.min(file.width, file.height)) : null;
  if (res !== null) parts.push(res);
  if (file && file.duration > 0) parts.push(durationText(file.duration));
  return {
    title: sceneTitle(c),
    subtitle: c.studio ? c.studio.name : (c.date ? c.date : null),
    line: parts.length > 0 ? parts.join(" · ") : null,
  };
}

/** The number of a scene's link to playlist `listId` (null when unnumbered or not linked). */
export function indexIn(c: SceneCardFields, listId: string): number | null {
  for (const g of c.groups) if (g.group.id === listId) return typeof g.scene_index === "number" ? g.scene_index : null;
  return null;
}
