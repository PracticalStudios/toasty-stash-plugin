// WATCH-02A (G-WATCH-010) + PLAYER P3 (WATCH-PLAYER-DESKTOP-DESIGN.md decision 3): the watch page's seek bar. App: PlayerSeekBar
// (player_seek_bar.dart) used as the embedded video's edge bar (_edgeBar, player_stage_controls.dart:288-368, D173): always on the video's
// bottom edge, ONE bar. Sizes 2 px at rest (PlayerTokens.seekRestTrack), 4 px with the controls shown (StashTokens.seekTrack), 6 px for the
// chapter under the pointer (new, design 1.11), 8 px while dragging (seekTrackActive); the knob is a 12 px accent dot (18 px dragging),
// absent at rest, always a WHOLE circle (the stage lets it hang 4 px below its edge: watch-seekbar.css) and never closer to the stage's sides
// than its radius; the pointer zone is 24 px always.
// P3: markers are chapters (chapters.ts: the bar is cut at every marker by a 2 px gap, the chapter under the pointer is thicker); a lighter
// stretch from the played end to the pointer; the buffered stretch (while the controls show, never at rest); the hover card (SeekBubble.tsx:
// time, chapter name, and the picture from Stash's sprite sheet); drag and click seek ON RELEASE; Escape cancels a drag; Left / Right 5 s,
// Home / End when the bar has keyboard focus (design 3.8). Page-wide keys and Ctrl+Left / Right are the keys group's (P4).
import * as React from "react";
import { resolveText, text } from "../ui/text";
import { loadSpriteCues, previewPictureStyle, sortedCues, spriteCueAtMs } from "../reels/sprites";
import type { SpriteCue } from "../reels/sprites";
import { formatClock } from "./format";
import { watchChapterNameAt, watchChapterIndexAt, watchChapters } from "./chapters";
import type { WatchMarker } from "./chapters";
import { WatchSeekBubble } from "./SeekBubble";
import type { WatchBubblePicture } from "./SeekBubble";

/** THE OWNER'S QUESTION (design 13, question 2; D173 said "time bubble only, no preview frame"; unanswered): the hover card shows a picture from
 *  Stash's sprite sheet when true. Shipped false: the card shows the time and the chapter name only, and no sprite file is requested. One line flips it. */
export const WATCH_SEEK_PICTURE: boolean = false;

/** The keys' step on the bar, seconds (design 3.8, 1.9: Left / Right 5 s). */
export const WATCH_BAR_STEP_SEC = 5;
/** The picture's longest sides in the card (design 3.1: 160 x 90). */
const PIC_W = 160;
const PIC_H = 90;

export interface WatchSeekBarProps {
  /** Scene length from server data; null: unknown, the bar draws its rail and takes no input. */
  readonly durationSec: number | null;
  readonly positionSec: number;
  /** The arrow keys' step, seconds. Default WATCH_BAR_STEP_SEC (5): the design's step; the skip setting does not apply on the bar. */
  readonly stepSec?: number;
  /** The controls are shown (a thicker rail, the knob, the buffered stretch). */
  readonly controlsShown: boolean;
  /** The video is ready to seek (Controls' shared check). false: the bar is disabled (no drag, hover card or keys). Default true. */
  readonly ready?: boolean;
  readonly onScrubStart: () => void;
  /** While dragging: the second under the pointer. */
  readonly onScrub: (sec: number) => void;
  /** The drag ended (commit true) or was cancelled. */
  readonly onScrubEnd: (sec: number, commit: boolean) => void;
  /** A key step or jump: seek here now. `repeat`: the key is held (the controls layer spaces the seeks of a hold). */
  readonly onSeek: (sec: number, repeat?: boolean) => void;
  /** Extras drawn inside the track / over the bar (kept from the first group's slots). */
  readonly segments?: React.ReactNode;
  readonly bubble?: React.ReactNode;
  /** The scene's markers (the already loaded scene detail): the bar's chapters and the names. Absent / empty: an uncut bar. */
  readonly markers?: ReadonlyArray<WatchMarker>;
  /** Stash's sprite sheet and its VTT map (paths.sprite, paths.vtt as full URLs); used only while WATCH_SEEK_PICTURE is true. */
  readonly sprite?: { readonly vttUrl: string; readonly spriteUrl: string } | null;
  /** The end (scene clock, seconds) of the buffered range that holds the play position; absent: no buffered stretch. */
  readonly getBufferedEndSec?: () => number;
}

type PicState =
  | { readonly kind: "idle" }
  | { readonly kind: "loading"; readonly key: string }
  | { readonly kind: "ready"; readonly key: string; readonly cues: ReadonlyArray<SpriteCue>; readonly sheet: string }
  | { readonly kind: "missing"; readonly key: string };

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

export function WatchSeekBar(props: WatchSeekBarProps): React.ReactElement {
  const { durationSec, positionSec, controlsShown, markers, sprite, getBufferedEndSec } = props;
  const stepSec = props.stepSec !== undefined ? props.stepSec : WATCH_BAR_STEP_SEC;
  const [live, setLive] = React.useState<number | null>(null); // the fraction while dragging
  const [hover, setHover] = React.useState<number | null>(null); // the fraction under the pointer (no button down)
  const [width, setWidth] = React.useState(0);
  const [rtl, setRtl] = React.useState(false);
  const [bufEnd, setBufEnd] = React.useState(0);
  const [pic, setPic] = React.useState<PicState>({ kind: "idle" });
  const [mouseFocus, setMouseFocus] = React.useState(false);
  const liveRef = React.useRef<number | null>(null);
  const ref = React.useRef<HTMLDivElement>(null);
  const known = durationSec !== null && durationSec > 0;
  const total = known ? durationSec : 0;
  // R3-2 (the app's player_seek_bar.dart `_enabled`, player_screen_controls.dart:261 `_scrubReady`): the bar takes no input until the video is ready
  // (the one ready state comes from Controls): no drag, no hover card, no keys, aria-disabled.
  const enabled = known && props.ready !== false;
  const frac = live !== null ? live : known ? clamp01(positionSec / total) : 0;
  const shownSec = live !== null ? live * total : positionSec;
  const posRef = React.useRef(positionSec);
  posRef.current = shownSec;

  // the bar's width: the chapter rule (no piece under 6 px) and the card's clamp need it
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return undefined;
    const read = (): void => {
      const w = el.getBoundingClientRect().width || el.clientWidth; // fractional: the card's 8 px clamp is exact
      setWidth((p) => (Math.abs(p - w) < 0.01 ? p : w));
      setRtl(getComputedStyle(el).direction === "rtl");
    };
    read();
    if (typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // the buffered stretch: read while the controls show (the position moves and the browser keeps loading while paused)
  React.useEffect(() => {
    if (!controlsShown || getBufferedEndSec === undefined) return undefined;
    const read = (): void => {
      let v = 0;
      try { v = getBufferedEndSec(); } catch { v = 0; }
      if (!Number.isFinite(v)) v = 0;
      setBufEnd((p) => (Math.abs(p - v) < 0.05 ? p : v));
    };
    read();
    const id = window.setInterval(read, 500);
    return () => window.clearInterval(id);
  }, [controlsShown, getBufferedEndSec]);

  // the picture (only with WATCH_SEEK_PICTURE): the sheet and its VTT map load once per scene, at the first hover or press; a failure is silent
  const spriteKey = sprite !== undefined && sprite !== null && sprite.vttUrl !== "" ? sprite.vttUrl : "";
  const wantPicture = (): void => {
    if (!WATCH_SEEK_PICTURE || spriteKey === "" || sprite === undefined || sprite === null) return;
    if (pic.kind !== "idle" && pic.key === spriteKey) return;
    setPic({ kind: "loading", key: spriteKey });
    // a late answer for another scene is kept apart by its key (the render checks it)
    void loadSpriteCues(sprite.vttUrl).then((list) => {
      if (list.length === 0) { setPic({ kind: "missing", key: spriteKey }); return; }
      const cues = sortedCues(list);
      let sheet = sprite.spriteUrl;
      if (sheet === "") { try { sheet = new URL(cues[0].file, new URL(sprite.vttUrl, document.baseURI)).href; } catch { sheet = ""; } }
      if (sheet === "") { setPic({ kind: "missing", key: spriteKey }); return; }
      const img = new Image(); // the sheet must be there too, else the card has no picture (silent)
      img.onload = (): void => setPic({ kind: "ready", key: spriteKey, cues, sheet });
      img.onerror = (): void => setPic({ kind: "missing", key: spriteKey });
      img.src = sheet;
    });
  };
  React.useEffect(() => { setPic({ kind: "idle" }); }, [spriteKey]);

  const fractionAt = (clientX: number): number => {
    const el = ref.current;
    if (el === null) return 0;
    const r = el.getBoundingClientRect();
    if (r.width <= 0) return 0;
    const f = (clientX - r.left) / r.width;
    return Math.min(1, Math.max(0, getComputedStyle(el).direction === "rtl" ? 1 - f : f));
  };
  const down = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (!enabled || (e.pointerType === "mouse" && e.button !== 0)) return;
    e.preventDefault();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* a pointer that is gone */ }
    setMouseFocus(true); // a press gives the bar focus for its keys, but no keyboard ring (design 2.14); leaving the bar clears this
    e.currentTarget.focus({ preventScroll: true });
    const f = fractionAt(e.clientX);
    liveRef.current = f;
    setLive(f);
    wantPicture();
    props.onScrubStart();
    props.onScrub(f * total);
  };
  const move = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (!enabled) return;
    const f = fractionAt(e.clientX);
    const dirRtl = getComputedStyle(e.currentTarget).direction === "rtl";
    setRtl((p) => (p === dirRtl ? p : dirRtl)); // the page's direction may change after the bar was drawn
    if (liveRef.current !== null) {
      liveRef.current = f;
      setLive(f);
      props.onScrub(f * total);
      return;
    }
    if (e.pointerType === "touch") return; // no hover for a finger
    setHover(f);
    wantPicture();
  };
  const leave = (): void => { if (liveRef.current === null) setHover(null); };
  // A drag whose video stopped being ready is dropped: no seek (the app's _dropScrubUnlessReady).
  React.useEffect(() => {
    if (enabled) return;
    setHover(null);
    if (liveRef.current !== null) { liveRef.current = null; setLive(null); props.onScrubEnd(0, false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);
  const finish = (commit: boolean): void => {
    const f = liveRef.current;
    if (f === null) return;
    liveRef.current = null;
    setLive(null);
    props.onScrubEnd(f * total, commit);
  };
  const up = (e: React.PointerEvent<HTMLDivElement>): void => {
    finish(true);
    let over = true;
    try { over = e.currentTarget.matches(":hover"); } catch { over = true; }
    if (!over || e.pointerType === "touch") setHover(null);
  };
  const keyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === "Escape" && liveRef.current !== null) { // Escape cancels a drag: no seek, the position stays (design 3.6)
      e.preventDefault();
      e.stopPropagation();
      finish(false);
      return;
    }
    if (!enabled || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    let to: number | null = null;
    const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
    if (e.key === "ArrowRight") to = posRef.current + (rtl ? -stepSec : stepSec);
    else if (e.key === "ArrowLeft") to = posRef.current - (rtl ? -stepSec : stepSec);
    else if (e.key === "Home") to = 0;
    else if (e.key === "End") to = total;
    if (to === null) return;
    e.preventDefault();
    e.stopPropagation();
    const clamped = Math.min(total, Math.max(0, to));
    posRef.current = clamped;
    props.onSeek(clamped, e.repeat);
  };

  const chapters = React.useMemo(() => (known ? watchChapters(markers, total, width) : []), [known, markers, total, width]);
  const pointerFrac = live !== null ? live : hover;
  const pointerSec = pointerFrac !== null && known ? pointerFrac * total : null;
  const hot = pointerSec !== null ? watchChapterIndexAt(chapters, pointerSec) : -1;
  const ghostSec = live === null && pointerSec !== null && pointerSec > shownSec ? pointerSec : null; // the lighter stretch: played end to the pointer
  const bufSec = controlsShown && known ? Math.max(bufEnd, shownSec) : 0;

  const valueText = known
    ? resolveText(text("playerPositionOf", { position: formatClock(shownSec), duration: formatClock(total) }))
    : formatClock(positionSec);

  let bubble: React.ReactNode = props.bubble;
  if (enabled && pointerFrac !== null && width > 0) {
    let picture: WatchBubblePicture | undefined;
    if (WATCH_SEEK_PICTURE && spriteKey !== "" && pic.kind !== "missing" && pic.kind !== "idle" && pic.key === spriteKey) {
      if (pic.kind === "ready" && pointerSec !== null) {
        const cue = spriteCueAtMs(pic.cues, pointerSec * 1000);
        if (cue !== null) {
          const aspect = cue.w / cue.h;
          const w = aspect >= PIC_W / PIC_H ? PIC_W : Math.round(PIC_H * aspect);
          const h = aspect >= PIC_W / PIC_H ? Math.round(PIC_W / aspect) : PIC_H;
          picture = { kind: "ready", width: w, height: h, style: previewPictureStyle(cue, pic.cues, pic.sheet) };
        } else picture = { kind: "loading" };
      } else picture = { kind: "loading" };
    }
    bubble = (
      <WatchSeekBubble x={(rtl ? 1 - pointerFrac : pointerFrac) * width} barWidth={width} timeText={formatClock(pointerSec !== null ? pointerSec : 0)}
        chapterName={watchChapterNameAt(markers, pointerSec !== null ? pointerSec : 0, total)} picture={picture} />
    );
  }

  const segF = (x: number, a: number, b: number): number => (b > a ? clamp01((x - a) / (b - a)) : 0);
  return (
    <div ref={ref} className={"ts-wc-bar" + (live !== null ? " is-dragging" : "") + (controlsShown ? " is-shown" : "") + (known ? "" : " is-unknown") + (known && !enabled ? " is-disabled" : "")
      + (hover !== null && live === null ? " is-hover" : "") + (mouseFocus ? " is-mouse-focus" : "")}
      role="slider" tabIndex={0} aria-label={resolveText(text("playerSeek"))} aria-orientation="horizontal"
      aria-valuemin={0} aria-valuemax={Math.round(total)} aria-valuenow={Math.round(shownSec)} aria-valuetext={valueText}
      aria-disabled={enabled ? undefined : true} data-testid="watch-seek" data-chapters={chapters.length > 1 ? String(chapters.length) : undefined}
      style={{ "--ts-wc-frac": String(frac) } as React.CSSProperties}
      onBlur={() => setMouseFocus(false)} onPointerDown={down} onPointerMove={move} onPointerLeave={leave} onPointerUp={up} onPointerCancel={() => finish(false)}
      onKeyDown={keyDown}>
      <div className="ts-wc-bar__track">
        {known ? chapters.map((c, i) => {
          const cut = i > 0 ? 1 : 0, last = i === chapters.length - 1 ? 0 : 1;
          return (
            <div key={i} className={"ts-wc-seg" + (i === hot ? " is-hot" : "")} data-testid="watch-seek-seg"
              style={{ left: "calc(" + (c.startSec / total) * 100 + "% + " + cut + "px)", width: "calc(" + ((c.endSec - c.startSec) / total) * 100 + "% - " + (cut + last) + "px)",
                "--ts-wc-buf": String(segF(bufSec, c.startSec, c.endSec)), "--ts-wc-ghost": String(ghostSec !== null ? segF(ghostSec, c.startSec, c.endSec) : 0),
                "--ts-wc-played": String(segF(shownSec, c.startSec, c.endSec)) } as React.CSSProperties}>
              <i className="ts-wc-seg__buf" data-testid="watch-seek-buffered" />
              <i className="ts-wc-seg__ghost" data-testid="watch-seek-ghost" />
              <i className="ts-wc-bar__fill" />
            </div>
          );
        }) : <div className="ts-wc-seg" style={{ left: 0, width: "100%" }}><i className="ts-wc-bar__fill" /></div>}
        {props.segments}
      </div>
      <span className="ts-wc-bar__thumbpos"><span className="ts-wc-bar__thumb" /></span>
      {bubble}
    </div>
  );
}
