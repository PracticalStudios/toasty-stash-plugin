/**
 * PL-01: choose the stream a browser can play (rule B-STREAM, decision G-2). Implements `chooseStreams`,
 * `playableSceneOf` and `sourceAt` of `src/player/api.ts`. Pure: the browser's `canPlayType` and the media URL rule are
 * injected, nothing touches the DOM, the network or a clock.
 *
 * The decision table (one pass over `scene.sceneStreams`, in the server's order):
 *   1. The original ("Direct stream", URL path ending `/stream`) comes first, but only when the browser accepts the
 *      primary file. The server labels every direct stream `video/mp4`, even for an MKV or HEVC file, so the
 *      probe is built from the file's own container and codecs (`files[0]`), e.g. `video/mp4; codecs="hvc1.1.6.L93.B0"`.
 *      When the file's container or codec is not known, the probe falls back to the stream's own MIME type.
 *   2. Every other entry follows in the server's order, kept only when the browser accepts its MIME type
 *      (`canPlayType` is non-empty): Stash's live transcodes (`stream.mp4`, `stream.webm`, the MKV rewrap) and
 *      HLS where the browser plays it natively (Safari). DASH is dropped unless the browser says it plays it
 *      (none does without a helper library; the plan uses the MP4 transcode and no helper library, decision G-2).
 *   3. An entry of an unknown kind follows the same rule: kept only if `canPlayType` accepts its MIME type.
 *   Nothing playable (a scene without a file, or without streams) returns [], which the page shows as a failure.
 * Seeking: a byte-range stream (the original, HLS) is seeked by the element; a live transcode (mp4, webm, mkv) is
 * restarted with `start=<seconds>` and the element's clock is behind the scene's clock by that offset (A-13b).
 * The length is ALWAYS `files[0].duration` (never `video.duration`, which is wrong for transcodes, A-13b).
 *
 * Sources: ref/DATA-CONTRACT.md rule 6 (media URLs), research/07-stream-endpoints.md (list order, labels, mimes,
 * `start`), app features/player/domain/stream_selection.dart `classifyStream` (kind from label, mime and path) and
 * stream_fallback.dart (the app's no-fallback rule, which decision G-2 reverses for the plugin only).
 */

import type { SceneDetailFields } from "../core/contract";
import type { PlayableScene, StreamChoice, StreamKind } from "./api";

type CanPlayType = (mime: string) => "" | "maybe" | "probably";
type MediaUrl = (u: string | null | undefined) => string | null;
type RawStream = SceneDetailFields["sceneStreams"][number];
type PrimaryFile = SceneDetailFields["files"][number];

/** Stash's label of the original file. */
const DIRECT_LABEL = "Direct stream";

function pathOf(url: string): string {
  const cut = url.search(/[?#]/);
  return (cut < 0 ? url : url.slice(0, cut)).toLowerCase();
}

/** Kind of one `sceneStreams` entry: label, then MIME type, then URL path (the app's `classifyStream`, with the
 *  Direct entry also recognized by its path, as Stash's own player does). */
export function classifyStream(s: { url: string; mime_type: string | null; label: string | null }): StreamKind {
  const label = (s.label ?? "").trim();
  const mime = (s.mime_type ?? "").toLowerCase();
  const path = pathOf(s.url);
  if (label === DIRECT_LABEL || /\/stream$/.test(path)) return "original";
  const family = label.split(" ")[0].toUpperCase();
  if (family === "MKV" || mime === "video/x-matroska" || path.endsWith(".mkv")) return "other";
  if (family === "HLS" || mime.includes("mpegurl") || path.endsWith(".m3u8")) return "hls";
  if (family === "DASH" || mime === "application/dash+xml" || path.endsWith(".mpd")) return "dash";
  if (family === "WEBM" || mime === "video/webm" || path.endsWith(".webm")) return "webm";
  if (family === "MP4" || mime === "video/mp4" || path.endsWith(".mp4")) return "mp4";
  return "other";
}

function isMkvEntry(s: RawStream): boolean {
  const family = (s.label ?? "").trim().split(" ")[0].toUpperCase();
  return family === "MKV" || (s.mime_type ?? "").toLowerCase() === "video/x-matroska" || pathOf(s.url).endsWith(".mkv");
}

function accepts(canPlayType: CanPlayType, mime: string): boolean {
  try {
    return canPlayType(mime) !== "";
  } catch {
    return false;
  }
}

// --- the primary file's probe -----------------------------------------------------------------------------------

type Container = "mp4" | "webm" | "mkv" | "unsupported" | "unknown";

function containerOf(file: PrimaryFile): Container {
  const fmt = (file.format ?? "").toLowerCase();
  const base = (file.basename ?? "").toLowerCase();
  const ext = base.includes(".") ? base.slice(base.lastIndexOf(".") + 1) : "";
  if (fmt.includes("matroska") || ext === "mkv") return "mkv";
  if (fmt.includes("webm") || ext === "webm") return "webm";
  if (fmt.includes("mp4") || fmt.includes("mov") || fmt === "m4v" || ["mp4", "m4v", "mov"].includes(ext)) return "mp4";
  if (fmt === "" && ext === "") return "unknown";
  // avi, wmv, flv, mpegts and the like: no browser plays these directly.
  return "unsupported";
}

function videoCodecString(codec: string): string | null {
  switch (codec.toLowerCase()) {
    case "h264":
    case "avc":
    case "avc1":
      return "avc1.640028";
    case "h265":
    case "hevc":
      return "hvc1.1.6.L93.B0";
    case "vp8":
      return "vp8";
    case "vp9":
      return "vp09.00.10.08";
    case "av1":
      return "av01.0.05M.08";
    default:
      return null;
  }
}

function audioCodecString(codec: string, container: Container): string | null {
  switch (codec.toLowerCase()) {
    case "aac":
      return "mp4a.40.2";
    case "mp3":
      return container === "mp4" ? "mp4a.6B" : "mp3";
    case "opus":
      return "opus";
    case "vorbis":
      return "vorbis";
    default:
      return null;
  }
}

/** Can the browser play the original (primary) file? `null`: not enough known about the file, use the stream's MIME. */
function originalPlayable(file: PrimaryFile | undefined, canPlayType: CanPlayType): boolean | null {
  if (!file) return null;
  const container = containerOf(file);
  if (container === "unsupported") return false;
  if (container === "unknown") return null;
  const mime = container === "mp4" ? "video/mp4" : container === "webm" ? "video/webm" : "video/x-matroska";
  const v = videoCodecString(file.video_codec ?? "");
  if (v === null) return (file.video_codec ?? "") === "" ? accepts(canPlayType, mime) : false;
  const a = audioCodecString(file.audio_codec ?? "", container);
  const codecs = a ? v + ", " + a : v;
  return accepts(canPlayType, mime + '; codecs="' + codecs + '"');
}

// --- choose -----------------------------------------------------------------------------------------------------

export function chooseStreams(scene: SceneDetailFields, canPlayType: CanPlayType, mediaUrl: MediaUrl): StreamChoice[] {
  const out: StreamChoice[] = [];
  const seen = new Set<string>();
  const file: PrimaryFile | undefined = scene.files?.[0];
  // A scene without a file (deleted or not scanned) has nothing to play, whatever the server lists.
  if (!file) return out;
  for (const raw of scene.sceneStreams ?? []) {
    if (!raw || typeof raw.url !== "string" || raw.url === "") continue;
    const url = mediaUrl(raw.url);
    if (url === null || url === "" || seen.has(url)) continue;
    const kind = classifyStream(raw);
    const mime = raw.mime_type && raw.mime_type !== "" ? raw.mime_type : null;
    let ok: boolean;
    if (kind === "original") {
      const byFile = originalPlayable(file, canPlayType);
      ok = byFile !== null ? byFile : mime !== null && accepts(canPlayType, mime);
    } else if (isMkvEntry(raw)) {
      // The rewrap carries the original codecs inside Matroska; the server labels it video/mp4 ("to trick the client"),
      // so the browser is asked about Matroska, with the file's codecs when known.
      const v = file ? videoCodecString(file.video_codec ?? "") : null;
      const a = file && v ? audioCodecString(file.audio_codec ?? "", "mkv") : null;
      ok = accepts(canPlayType, v ? 'video/x-matroska; codecs="' + (a ? v + ", " + a : v) + '"' : "video/x-matroska");
    } else if (kind === "hls") {
      ok = accepts(canPlayType, "application/vnd.apple.mpegurl") || accepts(canPlayType, "application/x-mpegURL");
    } else if (kind === "dash") {
      ok = accepts(canPlayType, "application/dash+xml");
    } else {
      // A live transcode (mp4, webm) is re-encoded by the server: the browser only has to accept its container.
      ok = mime !== null && accepts(canPlayType, mime);
    }
    if (!ok) continue;
    seen.add(url);
    out.push({
      url,
      mime,
      label: raw.label && raw.label !== "" ? raw.label : null,
      kind,
      seekByRestart: kind === "mp4" || kind === "webm" || (kind === "other" && isMkvEntry(raw)),
    });
  }
  // The original comes first when it is playable, whatever its place in the server's list.
  const i = out.findIndex((c) => c.kind === "original");
  if (i > 0) out.unshift(out.splice(i, 1)[0]);
  return out;
}

function finitePositive(n: number | null | undefined): number | null {
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null;
}

export function playableSceneOf(scene: SceneDetailFields, canPlayType: CanPlayType, mediaUrl: MediaUrl): PlayableScene {
  const file = scene.files?.[0];
  const resume = scene.resume_time;
  return {
    id: scene.id,
    durationSec: finitePositive(file?.duration),
    width: finitePositive(file?.width),
    height: finitePositive(file?.height),
    posterUrl: mediaUrl(scene.paths?.screenshot),
    vttUrl: mediaUrl(scene.paths?.vtt),
    spriteUrl: mediaUrl(scene.paths?.sprite),
    streams: chooseStreams(scene, canPlayType, mediaUrl),
    resumeTimeSec: finitePositive(resume),
  };
}

/** Round to milliseconds, as a plain decimal (no exponent) for the `start` query value. */
function startText(sec: number): string {
  return String(Math.round(sec * 1000) / 1000);
}

export function sourceAt(choice: StreamChoice, startSec: number): { url: string; clockOffsetSec: number } {
  const start = typeof startSec === "number" && Number.isFinite(startSec) && startSec > 0 ? startSec : 0;
  if (!choice.seekByRestart || start === 0) {
    // A byte-range stream is seeked by the element; a transcode at 0 needs no start (and loses any earlier one).
    return { url: choice.seekByRestart ? withoutStart(choice.url) : choice.url, clockOffsetSec: 0 };
  }
  const text = startText(start);
  const bare = withoutStart(choice.url);
  return { url: bare + (bare.includes("?") ? "&" : "?") + "start=" + text, clockOffsetSec: Number(text) };
}

/** The URL with any `start` parameter removed and any #fragment (raw pair edit: signatures and other parameters stay byte for byte). */
function withoutStart(url: string): string {
  const hash = url.indexOf("#");
  const head = hash < 0 ? url : url.slice(0, hash);
  const q = head.indexOf("?");
  if (q < 0) return head;
  const base = head.slice(0, q);
  const pairs = head.slice(q + 1).split("&").filter((p) => p !== "" && p.split("=")[0] !== "start");
  return base + (pairs.length ? "?" + pairs.join("&") : "");
}
