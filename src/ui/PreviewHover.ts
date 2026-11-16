/**
 * UI-10: the hover preview (C-H31, decision D68) and the card thumbnail scrub (C-W16, EX-013, D54.1 kept by D68.3).
 * Styles: src/ui/card/ui-10.css. No JSX in this file (its name is .ts), so elements are made with React.createElement.
 *
 * Both components wrap a card (or a thumbnail) and find the picture inside it by the prototype's class `ts-thumb`.
 * They work on the DOM the caller rendered (listeners on the wrapper, one extra element inside the picture while
 * active) and never change what the caller renders. Mouse only: touch and pen pointers are ignored.
 *
 * Preview rule (D68, web form): the pointer rests 0.5 s on the card's picture, or the picture's link takes keyboard
 * focus; then a MUTED preview video plays over the cover, with a thin progress line along the foot; it stops when the
 * pointer leaves or focus moves away. The video is always muted (D68, the app's rule): there is no sound option and
 * nothing reads any Stash sound setting. A preview file that answers 404 (experiment A-28) falls back to `fallbackUrl`
 * (the start of the stream); if that fails too, or is null, the cover stays and nothing is drawn or said.
 *
 * Scrub rule (C-W16): once the pointer has rested 0.4 s on a scene card's picture, moving it sideways shows the sprite
 * frame at the pointer's place across the width, with the bar at the foot; the preview yields to it (a "ts-thumb-scrub"
 * event on the picture tells it); leaving ends the scrub. No sprite (null VTT, a failed read, no cues): nothing happens.
 * There is no keyboard way: it only shows frames.
 */
import * as React from "react";
import type { PreviewHoverProps, ThumbScrubProps } from "./props";

/** The pointer rests this long on a card's picture before its preview starts (D68). */
export const PREVIEW_REST_MS = 500;
/** The pointer rests this long before sideways moves scrub (prototype proto.js, C-W16). */
export const SCRUB_REST_MS = 400;
/** Fired (bubbles) on the picture when a scrub starts or ends: detail.active. */
export const SCRUB_EVENT = "ts-thumb-scrub";

const THUMB = ".ts-thumb";

// ---------------------------------------------------------------------------------------------------------------------
// Pure helpers (tested without a browser)
// ---------------------------------------------------------------------------------------------------------------------

/** The sources a preview tries, in order: the preview file, then the fallback. Nulls and empty strings are skipped. */
export function previewSources(previewUrl: string | null, fallbackUrl: string | null): string[] {
  return [previewUrl, fallbackUrl].filter((u): u is string => typeof u === "string" && u.length > 0)
    .filter((u, i, all) => all.indexOf(u) === i);
}

export interface SpriteCue { readonly start: number; readonly end: number; readonly file: string; readonly x: number; readonly y: number; readonly w: number; readonly h: number }

function timeOf(s: string): number {
  const parts = s.trim().split(":").map(Number);
  if (parts.length < 2 || parts.length > 3 || parts.some((p) => !Number.isFinite(p))) return NaN;
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}

/** Reads Stash's sprite map (WebVTT): "start --> end" then "<file>#xywh=x,y,w,h". Lines that do not fit are skipped. */
export function parseSpriteVtt(vtt: string): SpriteCue[] {
  const lines = vtt.replace(/\r/g, "").split("\n");
  const cues: SpriteCue[] = [];
  for (let i = 0; i < lines.length - 1; i++) {
    const m = /^\s*([\d:.]+)\s*-->\s*([\d:.]+)/.exec(lines[i]);
    if (!m) continue;
    const start = timeOf(m[1]), end = timeOf(m[2]);
    const t = /^\s*(\S+?)#xywh=(\d+),(\d+),(\d+),(\d+)\s*$/.exec(lines[i + 1]);
    if (!t || Number.isNaN(start) || Number.isNaN(end)) continue;
    const w = Number(t[4]), h = Number(t[5]);
    if (w <= 0 || h <= 0) continue;
    cues.push({ start, end, file: t[1], x: Number(t[2]), y: Number(t[3]), w, h });
  }
  return cues;
}

/** The fraction (0 to just under 1) of the pointer's place across a box. */
export function scrubFraction(clientX: number, left: number, width: number): number {
  if (!(width > 0)) return 0;
  return Math.min(0.999, Math.max(0, (clientX - left) / width));
}

/** The cue for a place `f` (0..1) across the thumbnail: by time when the length is known, else by position in the list. */
export function cueAt(cues: ReadonlyArray<SpriteCue>, f: number, durationSec: number | null): SpriteCue | null {
  if (cues.length === 0) return null;
  const clamped = Math.min(0.999, Math.max(0, f));
  if (durationSec !== null && durationSec > 0) {
    const t = clamped * durationSec;
    let hit: SpriteCue | null = null;
    for (const c of cues) { if (c.start <= t) hit = c; else break; }
    return hit ?? cues[0];
  }
  return cues[Math.floor(clamped * cues.length)];
}

/** CSS for one frame of the sprite sheet: size and position as percentages so the frame fills the thumbnail. */
export function frameStyle(cue: SpriteCue, cues: ReadonlyArray<SpriteCue>): { size: string; position: string } {
  let sheetW = 0, sheetH = 0;
  for (const c of cues) { sheetW = Math.max(sheetW, c.x + c.w); sheetH = Math.max(sheetH, c.y + c.h); }
  const px = sheetW > cue.w ? (cue.x / (sheetW - cue.w)) * 100 : 0;
  const py = sheetH > cue.h ? (cue.y / (sheetH - cue.h)) * 100 : 0;
  return { size: `${(sheetW / cue.w) * 100}% ${(sheetH / cue.h) * 100}%`, position: `${px}% ${py}%` };
}

// ---------------------------------------------------------------------------------------------------------------------
// DOM helpers
// ---------------------------------------------------------------------------------------------------------------------

function isMouse(e: PointerEvent): boolean {
  return e.pointerType !== "touch" && e.pointerType !== "pen"; // Firefox's synthetic mouse moves carry an empty pointerType
}

/** A link that lies above the picture without being inside it (a studio name, src/home/StudioLink.tsx): the pointer on it is still on the picture. */
const ABOVE = "[data-ts-thumb-link]";

function thumbOf(target: EventTarget | null, root: Element): Element | null {
  if (!(target instanceof Element)) return null;
  const t = target.closest(THUMB);
  if (t) return root.contains(t) ? t : null;
  return root.contains(target) && target.closest(ABOVE) ? root.querySelector(THUMB) : null;
}

/** Inserts an element just above the cover (so the overlays that follow it, like the specs line, stay on top). */
function insertAboveCover(thumb: Element, el: Element): void {
  const img = thumb.querySelector(":scope > img");
  if (img && img.nextSibling) thumb.insertBefore(el, img.nextSibling); else thumb.appendChild(el);
}

// ---------------------------------------------------------------------------------------------------------------------
// PreviewHover (C-H31)
// ---------------------------------------------------------------------------------------------------------------------

interface Running { stop: () => void; yieldTo: (active: boolean) => void }

/** Starts the muted preview in `thumb`. Returns null when there is nothing to play. */
export function startPreview(thumb: Element, sources: ReadonlyArray<string>): Running | null {
  if (sources.length === 0) return null;
  const video = document.createElement("video");
  video.className = "ts-thumb__preview";
  video.muted = true; video.defaultMuted = true; video.volume = 0;
  video.setAttribute("muted", "");
  video.setAttribute("playsinline", "");
  video.setAttribute("aria-hidden", "true");
  video.tabIndex = -1;
  video.loop = true; video.preload = "auto"; video.disablePictureInPicture = true;
  video.controls = false;
  const line = document.createElement("span");
  line.className = "ts-thumb__progress";
  line.setAttribute("aria-hidden", "true");
  line.style.setProperty("--ts-progress", "0");
  let index = 0, stopped = false;
  const load = (): void => { video.src = sources[index]; video.load(); const p = video.play(); if (p) p.catch(() => undefined); };
  video.addEventListener("playing", () => { if (!stopped) video.classList.add("is-playing"); });
  video.addEventListener("timeupdate", () => {
    if (video.duration > 0) line.style.setProperty("--ts-progress", String(Math.min(1, video.currentTime / video.duration)));
  });
  video.addEventListener("error", () => {
    if (stopped) return;
    video.classList.remove("is-playing");
    index += 1;
    if (index < sources.length) load(); else { video.removeAttribute("src"); line.style.setProperty("--ts-progress", "0"); }
  });
  insertAboveCover(thumb, video);
  thumb.appendChild(line);
  load();
  return {
    stop: () => {
      stopped = true;
      video.pause(); video.removeAttribute("src"); video.load();
      video.remove(); line.remove();
    },
    yieldTo: (active) => {
      if (stopped) return;
      if (active) { video.pause(); video.classList.remove("is-playing"); line.style.visibility = "hidden"; }
    },
  };
}

export function PreviewHover(props: PreviewHoverProps): React.ReactElement {
  const { previewUrl, fallbackUrl, enabled, children } = props;
  const ref = React.useRef<HTMLSpanElement>(null);
  React.useEffect(() => {
    const root = ref.current;
    const sources = previewSources(previewUrl, fallbackUrl);
    if (!root || !enabled || sources.length === 0) return undefined;
    let current: Element | null = null;
    let timer = 0;
    let running: Running | null = null;
    let yielded = false;
    const stop = (): void => {
      window.clearTimeout(timer); timer = 0;
      if (running) { running.stop(); running = null; }
      current = null; yielded = false;
    };
    const begin = (thumb: Element, afterMs: number): void => {
      if (current === thumb) return;
      stop();
      current = thumb;
      const go = (): void => { if (current === thumb && !yielded) running = startPreview(thumb, sources); };
      if (afterMs <= 0) go(); else timer = window.setTimeout(go, afterMs);
    };
    const onOver = (e: PointerEvent): void => {
      if (!isMouse(e)) return;
      const t = thumbOf(e.target, root);
      if (t) begin(t, PREVIEW_REST_MS);
    };
    const onOut = (e: PointerEvent): void => {
      if (!isMouse(e) || !current) return;
      const to = thumbOf(e.relatedTarget, root);
      if (to !== current) stop();
    };
    const onFocusIn = (e: FocusEvent): void => {
      const el = e.target;
      if (!(el instanceof Element)) return;
      let keyboard = true;
      try { keyboard = el.matches(":focus-visible"); } catch { keyboard = true; }
      if (!keyboard) return; // a click focuses the link too; only keyboard focus starts the preview
      const t = el.closest(THUMB) ?? el.querySelector(THUMB);
      if (t && root.contains(t)) begin(t, 0);
    };
    const onFocusOut = (): void => stop();
    const onScrub = (e: Event): void => {
      const active = Boolean((e as CustomEvent<{ active: boolean }>).detail?.active);
      if (active) { yielded = true; window.clearTimeout(timer); timer = 0; if (running) running.yieldTo(true); }
    };
    root.addEventListener("pointerover", onOver as EventListener);
    root.addEventListener("pointerout", onOut as EventListener);
    root.addEventListener("focusin", onFocusIn as EventListener);
    root.addEventListener("focusout", onFocusOut);
    root.addEventListener(SCRUB_EVENT, onScrub);
    return () => {
      root.removeEventListener("pointerover", onOver as EventListener);
      root.removeEventListener("pointerout", onOut as EventListener);
      root.removeEventListener("focusin", onFocusIn as EventListener);
      root.removeEventListener("focusout", onFocusOut);
      root.removeEventListener(SCRUB_EVENT, onScrub);
      stop();
    };
  }, [enabled, previewUrl, fallbackUrl]);
  return React.createElement("span", { ref, className: "ts-preview-scope", "data-component": "C-H31" }, children);
}

// ---------------------------------------------------------------------------------------------------------------------
// ThumbScrub (C-W16)
// ---------------------------------------------------------------------------------------------------------------------

const vttCache = new Map<string, Promise<SpriteCue[]>>();
const VTT_CACHE_MAX = 200;

/** Reads and parses a scene's sprite map once; a failed read gives an empty list (nothing happens), never an error. */
export function loadSpriteCues(vttUrl: string): Promise<SpriteCue[]> {
  let p = vttCache.get(vttUrl);
  if (!p) {
    p = fetch(vttUrl, { credentials: "same-origin" })
      .then((r) => (r.ok ? r.text() : ""))
      .then((txt) => parseSpriteVtt(txt))
      .catch(() => [] as SpriteCue[]);
    if (vttCache.size >= VTT_CACHE_MAX) { const first = vttCache.keys().next().value; if (first !== undefined) vttCache.delete(first); }
    vttCache.set(vttUrl, p);
  }
  return p;
}

export function ThumbScrub(props: ThumbScrubProps): React.ReactElement {
  const { vttUrl, spriteUrl, durationSec, children } = props;
  const ref = React.useRef<HTMLSpanElement>(null);
  React.useEffect(() => {
    const root = ref.current;
    if (!root || !vttUrl) return undefined;
    let thumb: Element | null = null;
    let enteredAt = 0;
    let cues: SpriteCue[] = [];
    let bar: HTMLElement | null = null;
    let frame: HTMLElement | null = null;
    let scrubbing = false;
    let token = 0;
    const end = (): void => {
      if (thumb && scrubbing) {
        thumb.classList.remove("is-scrubbing");
        thumb.dispatchEvent(new CustomEvent(SCRUB_EVENT, { bubbles: true, detail: { active: false } }));
      }
      scrubbing = false;
      if (bar) { bar.remove(); bar = null; }
      if (frame) { frame.remove(); frame = null; }
      thumb = null; enteredAt = 0; token++;
    };
    const onOver = (e: PointerEvent): void => {
      if (!isMouse(e)) return;
      const t = thumbOf(e.target, root);
      if (!t || t === thumb) return;
      end();
      thumb = t; enteredAt = Date.now();
      const mine = ++token;
      loadSpriteCues(vttUrl).then((list) => { if (token === mine) cues = list; });
    };
    const onMove = (e: PointerEvent): void => {
      if (!isMouse(e) || !thumb || cues.length === 0 || Date.now() - enteredAt < SCRUB_REST_MS) return;
      const r = thumb.getBoundingClientRect();
      const f = scrubFraction(e.clientX, r.left, r.width);
      const cue = cueAt(cues, f, durationSec);
      if (!cue) return;
      if (!bar) { bar = document.createElement("span"); bar.className = "ts-thumb__scrub"; bar.setAttribute("aria-hidden", "true"); thumb.appendChild(bar); }
      if (!frame) { frame = document.createElement("span"); frame.className = "ts-thumb__frame"; frame.setAttribute("aria-hidden", "true"); insertAboveCover(thumb, frame); }
      let sheet = spriteUrl;
      if (!sheet) { try { sheet = new URL(cue.file, new URL(vttUrl, document.baseURI)).href; } catch { sheet = null; } }
      if (!sheet) return;
      const fs = frameStyle(cue, cues);
      frame.style.backgroundImage = `url("${sheet.replace(/"/g, "%22")}")`;
      frame.style.backgroundSize = fs.size;
      frame.style.backgroundPosition = fs.position;
      (thumb as HTMLElement).style.setProperty("--ts-scrub-x", f.toFixed(3));
      if (!scrubbing) {
        scrubbing = true;
        thumb.classList.add("is-scrubbing");
        thumb.dispatchEvent(new CustomEvent(SCRUB_EVENT, { bubbles: true, detail: { active: true } }));
      }
    };
    const onOut = (e: PointerEvent): void => {
      if (!isMouse(e) || !thumb) return;
      const to = thumbOf(e.relatedTarget, root);
      if (to !== thumb) end();
    };
    root.addEventListener("pointerover", onOver as EventListener);
    root.addEventListener("pointermove", onMove as EventListener);
    root.addEventListener("pointerout", onOut as EventListener);
    return () => {
      root.removeEventListener("pointerover", onOver as EventListener);
      root.removeEventListener("pointermove", onMove as EventListener);
      root.removeEventListener("pointerout", onOut as EventListener);
      end();
    };
  }, [vttUrl, spriteUrl, durationSec]);
  return React.createElement("span", { ref, className: "ts-scrub-scope", "data-component": "C-W16" }, children);
}
