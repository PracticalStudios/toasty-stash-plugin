/**
 * PL-01: the list of sources a scene offers (rule B-STREAM; STREAMS-SPEC rules S-01 to S-04, piece E1). Implements
 * `chooseStreams`, `playableSceneOf` and `sourceAt` of `src/player/api.ts`. Pure: the media URL rule is injected, nothing
 * touches the DOM, the network or a clock.
 *
 * The list is the server's `scene.sceneStreams`, as Stash's own player takes it (ScenePlayer.tsx, source-selector.ts):
 *   - S-01 the same entries in the SAME ORDER with the server's labels (a missing label shows the MIME type); nothing is
 *     reordered, and nothing is dropped because of what the browser says about codecs. Only an entry without an address,
 *     a repeated address, and (S-03) a live file transcode in Safari are left out.
 *   - S-02 the Direct stream is not filtered by a codec check: it is tried first (when the server lists it first, as it
 *     does) and found out by playing it. The old probe of the file's container and codecs against `canPlayType` is gone
 *     from the decision (it dropped a file Chrome plays and then started a transcode on the server). `canPlayType` stays
 *     in the signatures because the callers pass it; it is not read.
 *   - S-03 Safari (desktop and iOS) gets no live file transcode (`.mp4`, `.webm`, `.mkv` stream paths); Direct, HLS and
 *     DASH stay.
 *   - S-04 HLS and DASH entries stay in the list (a menu shows them) but are `playable: false` until their libraries are
 *     built (pieces E5 and E6): the automatic walk skips them. `NOT_PLAYABLE_YET` below is the ONE place; E5 / E6 remove
 *     their kind from it.
 * Kinds and seek modes come from the URL PATH first (Stash's `isDirect`): `/stream` = the Direct stream, `.m3u8` / `.mpd`
 * = segmented (HLS / DASH, the element or its library seeks), `.mp4` / `.webm` / `.mkv` = a live transcode, seeked by a
 * restart with `start=<seconds>` and an element clock that is behind the scene's clock by that offset (A-13b, A5).
 * The length is ALWAYS `files[0].duration` (never `video.duration`, which is wrong for transcodes, A-13b).
 *
 * Sources: ref/DATA-CONTRACT.md rule 6 (media URLs), research/07-stream-endpoints.md (list order, labels, mimes,
 * `start`), app features/player/domain/stream_selection.dart `classifyStream` (kind from label, mime and path),
 * .planning/plugin/ref/STREAMS-SPEC.md.
 */

import type { SceneDetailFields } from "../core/contract";
import type { PlayableScene, SeekMode, StreamChoice, StreamKind } from "./api";

type CanPlayType = (mime: string) => "" | "maybe" | "probably";
type MediaUrl = (u: string | null | undefined) => string | null;
type RawStream = SceneDetailFields["sceneStreams"][number];

/** Stash's label of the original file. */
const DIRECT_LABEL = "Direct stream";

/** S-04: the kinds of source the plugin cannot play yet. The ONE place: E5 (HLS) and E6 (DASH) take their kind out. */
export const NOT_PLAYABLE_YET: ReadonlySet<StreamKind> = new Set<StreamKind>(["hls", "dash"]);

function pathOf(url: string): string {
  const cut = url.search(/[?#]/);
  return (cut < 0 ? url : url.slice(0, cut)).toLowerCase();
}

/** S-03: is this user agent Safari (desktop, or any browser on iOS, which is WebKit)? Chrome, Chromium, Edge, Opera,
 *  Firefox desktop and Android browsers all carry "Safari/" in their string too, so they are excluded by name. */
// DEVIATION from Stash (N3): every iOS browser counts as Safari here (all are WebKit); Stash's UAParser names Chrome / Firefox on iOS by their own name and so serves them converted streams. Safer for the server.
export function isSafariUserAgent(ua: string): boolean {
  if (/\b(iPhone|iPad|iPod)\b/.test(ua)) return true;
  if (!/\bSafari\//.test(ua)) return false;
  // "Chrome" has no leading word boundary on purpose: headless Chromium says "HeadlessChrome/<v> Safari/537.36".
  return !/(Chrome|Chromium|CriOS|FxiOS)|\b(Edg|EdgA|Edge|OPR|Opera|Android|SamsungBrowser)\b/.test(ua);
}

function browserIsSafari(): boolean {
  try {
    return typeof navigator !== "undefined" && typeof navigator.userAgent === "string" && isSafariUserAgent(navigator.userAgent);
  } catch {
    return false;
  }
}

/** Kind of one `sceneStreams` entry: label, then MIME type, then URL path (the app's `classifyStream`, with the
 *  Direct entry also recognized by its path, as Stash's own player does). */
export function classifyStream(s: { url: string; mime_type: string | null; label: string | null }): StreamKind {
  const label = (s.label ?? "").trim();
  const mime = (s.mime_type ?? "").toLowerCase();
  const path = pathOf(s.url);
  // F3: "original" only when the one decision says native: a `.mp4` / `.webm` / `.mkv` path is converted whatever the label says, so it can never be retried quietly or probed.
  if ((label === DIRECT_LABEL || /\/stream$/.test(path)) && isNativeByOrder(s.url, s.label, s.mime_type)) return "original";
  // The order's step 2: a file-extension path is converted whatever its label or MIME type says, so its kind comes from the extension alone and can never be hls / dash (the two answers cannot disagree).
  if (/\.mp4$/.test(path)) return "mp4";
  if (/\.webm$/.test(path)) return "webm";
  if (/\.mkv$/.test(path)) return "other";
  const family = label.split(" ")[0].toUpperCase();
  // the order's step 3: an exact HLS / DASH label or MIME type wins over an MKV MIME type on a path that is not a file extension
  if (!/\.(mp4|webm|mkv)$/.test(path) && labelOrMimeSaysNative(label, mime)) return label === "DASH" || mime.includes("dash+xml") ? "dash" : "hls";
  if (family === "MKV" || mime === "video/x-matroska" || path.endsWith(".mkv")) return "other";
  if (family === "HLS" || mime.includes("mpegurl") || path.endsWith(".m3u8")) return "hls";
  if (family === "DASH" || mime === "application/dash+xml" || path.endsWith(".mpd")) return "dash";
  if (family === "WEBM" || mime === "video/webm" || path.endsWith(".webm")) return "webm";
  if (family === "MP4" || mime === "video/mp4" || path.endsWith(".mp4")) return "mp4";
  return "other";
}

/** The label or MIME type says Direct stream, HLS or DASH (label exact, trimmed, case-sensitive; MIME mpegurl / dash+xml). */
function labelOrMimeSaysNative(label: string | null | undefined, mime: string | null | undefined): boolean {
  const t = typeof label === "string" ? label.trim() : "";
  const m = typeof mime === "string" ? mime.toLowerCase() : "";
  return t === DIRECT_LABEL || t === "HLS" || t === "DASH" || m.includes("mpegurl") || m.includes("dash+xml");
}

/** THE ONE DECISION (STREAMS-SPEC S-03 "The exact order"): true = native (seeked by the element, never `start=`, kept in Safari); false = a file transcode
 *  (offset seek, removed in Safari). (1) path ends /stream, /stream.mpd, /stream.m3u8 = native; (2) path ends .mp4, .webm, .mkv = transcode, whatever the
 *  label or MIME type says; (3) otherwise native only by an exact Direct stream / HLS / DASH label or an HLS / DASH MIME type. The Safari filter and the seek
 *  mode both call this, so they cannot disagree. */
export function isNativeByOrder(url: string, label: string | null | undefined, mime: string | null | undefined): boolean {
  const path = pathOf(url);
  if (/\/stream(\.mpd|\.m3u8)?$/.test(path)) return true;
  if (/\.(mp4|webm|mkv)$/.test(path)) return false;
  return labelOrMimeSaysNative(label, mime);
}

/** How the source is seeked: see `isNativeByOrder`. */
export function seekModeOf(url: string, label: string | null | undefined, mime: string | null | undefined): SeekMode {
  return isNativeByOrder(url, label, mime) ? "native" : "offset";
}

// --- choose -----------------------------------------------------------------------------------------------------

/** `safari`: forced by a test; absent = the browser's own user agent. `canPlayType` is not read (S-02). */
export function chooseStreams(
  scene: SceneDetailFields,
  _canPlayType: CanPlayType,
  mediaUrl: MediaUrl,
  env?: { readonly safari?: boolean },
): StreamChoice[] {
  const out: StreamChoice[] = [];
  const seen = new Set<string>();
  // A scene without a file (deleted or not scanned) has nothing to play, whatever the server lists.
  if (!scene.files?.[0]) return out;
  const safari = env !== undefined && env.safari !== undefined ? env.safari : browserIsSafari();
  for (const raw of scene.sceneStreams ?? []) {
    if (!raw || typeof raw.url !== "string" || raw.url === "") continue;
    const url = mediaUrl(raw.url);
    if (url === null || url === "" || seen.has(url)) continue;
    const kind = classifyStream(raw);
    const seekMode = seekModeOf(url, raw.label, raw.mime_type);
    if (safari && seekMode === "offset") continue; // S-03: Safari never gets a live file transcode
    seen.add(url);
    const mime = raw.mime_type && raw.mime_type !== "" ? raw.mime_type : null;
    out.push({
      url,
      mime,
      label: raw.label && raw.label !== "" ? raw.label : mime, // S-01: the server's label; the MIME type when it has none
      kind,
      seekByRestart: seekMode === "offset",
      seekMode,
      playable: !NOT_PLAYABLE_YET.has(kind), // S-04
    });
  }
  return out;
}

function finitePositive(n: number | null | undefined): number | null {
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null;
}

export function playableSceneOf(
  scene: SceneDetailFields,
  canPlayType: CanPlayType,
  mediaUrl: MediaUrl,
  env?: { readonly safari?: boolean },
): PlayableScene {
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
    streams: chooseStreams(scene, canPlayType, mediaUrl, env),
    resumeTimeSec: finitePositive(resume),
  };
}

/** Round to milliseconds, as a plain decimal (no exponent) for the `start` query value. */
function startText(sec: number): string {
  return String(Math.round(sec * 1000) / 1000);
}

export function sourceAt(choice: StreamChoice, startSec: number): { url: string; clockOffsetSec: number } {
  const start = typeof startSec === "number" && Number.isFinite(startSec) && startSec > 0 ? startSec : 0;
  if (!choice.seekByRestart || start === 0 || isNativeByOrder(choice.url, choice.label, choice.mime)) {
    if (isNativeByOrder(choice.url, choice.label, choice.mime)) return { url: choice.url, clockOffsetSec: 0 };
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

/**
 * The Direct stream (the original file) of a scene, from any media address of the same scene (`.../scene/<id>/screenshot?t=...`,
 * `.../preview`, ...): the same address with its last path part replaced by `stream`, keeping only an `apikey` parameter. For the
 * places that hold a scene card's addresses but not its `sceneStreams` list (the Feed's cards): Stash's `paths.stream` is exactly
 * this address. The answer must be the "original" kind by `classifyStream` (the one decision above), else null.
 */
export function directStreamUrlOf(sceneMediaUrl: string | null | undefined): string | null {
  if (typeof sceneMediaUrl !== "string" || sceneMediaUrl === "") return null;
  const cut = sceneMediaUrl.search(/[?#]/);
  const head = cut < 0 ? sceneMediaUrl : sceneMediaUrl.slice(0, cut);
  const m = /^(.*\/scene\/[^/]+)\/[^/]+$/.exec(head);
  if (m === null) return null;
  let query = "";
  if (cut >= 0 && sceneMediaUrl[cut] === "?") {
    const end = sceneMediaUrl.indexOf("#", cut);
    const key = sceneMediaUrl.slice(cut + 1, end < 0 ? undefined : end).split("&").filter((p) => p.split("=")[0] === "apikey");
    if (key.length > 0) query = "?" + key.join("&");
  }
  const url = m[1] + "/stream" + query;
  return classifyStream({ url, mime_type: null, label: DIRECT_LABEL }) === "original" ? url : null;
}
