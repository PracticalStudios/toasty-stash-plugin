// FD-05: the media frame of a Feed scene card (C-F17), the picture-to-video hand-over (C-F18) and the buffering ring
// (C-F19); the overlays are in Overlays.tsx. Styles: src/ui/feed/fd-05.css.
//
// Hand-over (rule M1..M6):
//  M1 The picture (the kit's Picture, lazy, placeholder, no failure text) fills the frame and STAYS under the video for the
//     card's whole life; the frame's box comes from its ratio, never from the picture or the video, so nothing below it moves.
//  M2 The pool puts its video element into `containerRef`'s element (div.ts-feed-media__live). That element is always
//     mounted, the same node for the card's whole mount, and fills the frame (FD-06 measures it as the card's media box).
//  M3 The video is drawn only when its element has a real frame (readyState >= 2 and a size, read from the element's events
//     and from the pool moving elements in and out) AND the card is playing (state playing / paused / handedOff). Until
//     then the container is transparent (opacity 0): the picture shows through, never black.
//  M4 It fades in over the picture in --ts-dur-poster-fade with --ts-ease-sheet (the token is 1 ms with reduced motion).
//  M5 Loading, retrying and paused draw the buffering ring (it shows after its own delay); a failed preview is the loading
//     look: no text anywhere.
//  M6 handedOff: no overlays, no ring; the card keeps the player's picture.
// A sibling does the same for Reels (src/reels/ReelPage.tsx useElementFrame).
import * as React from "react";
import { Pressable } from "../ui/Pressable";
import { Picture } from "../ui/Picture";
import { BufferingIndicator } from "../ui/Spinner";
import { text } from "../ui/text";
import type { SceneMediaProps } from "../ui/props";
import type { FeedPreviewCardState } from "./api";
import { MuteToggle, PlayingStrip, SpecsOverlay, StudioOverlay } from "./Overlays";

const HAVE_CURRENT_DATA = 2;
const ELEMENT_EVENTS = ["loadeddata", "canplay", "playing", "seeked", "timeupdate", "emptied", "loadstart", "resize", "abort"] as const;

/** True while the element the pool put in `ref` shows a real frame. Follows the pool moving elements in and out. */
function useElementFrame(ref: React.RefObject<HTMLElement>): boolean {
  const [has, setHas] = React.useState(false);
  React.useEffect(() => {
    const box = ref.current;
    if (!box) return undefined;
    let el: HTMLVideoElement | null = null;
    // Latch (app: _Surface with FirstFrameGate, feed_scene_overlays.dart 143-162): once the element has shown a real frame it stays shown while the
    // element keeps its source, however its readyState dips (a seek or a loop makes it 1 for a moment, which restarted the 220 ms fade). It un-shows
    // only when the element is gone or emptied, or a new source loads into it.
    let latched = false;
    const read = (e?: Event): void => {
      const hasSrc = el !== null && (el.currentSrc !== "" || el.getAttribute("src") !== null);
      if (e !== undefined && (e.type === "emptied" || e.type === "loadstart" || e.type === "abort")) latched = false;
      const real = el !== null && el.readyState >= HAVE_CURRENT_DATA && el.videoWidth > 0 && el.videoHeight > 0 && hasSrc;
      if (real) latched = true;
      else if (el === null || !hasSrc) latched = false;
      const ok = latched;
      setHas((prev) => (prev === ok ? prev : ok));
    };
    const unbind = (): void => { if (el) for (const n of ELEMENT_EVENTS) el.removeEventListener(n, read); el = null; };
    const bind = (): void => {
      const next = box.querySelector("video");
      if (next === el) return;
      unbind();
      el = next;
      latched = false;
      if (el) for (const n of ELEMENT_EVENTS) el.addEventListener(n, read);
      read();
    };
    bind();
    const mo = typeof MutationObserver === "undefined" ? null : new MutationObserver(bind);
    if (mo) mo.observe(box, { childList: true });
    return () => { if (mo) mo.disconnect(); unbind(); };
  }, [ref]);
  return has;
}

/** The frame's shape: the first file's width over its height, never below 0.8; 16:9 when either size is unknown (C-F12). */
export function mediaAspect(width: number | null | undefined, height: number | null | undefined): number {
  if (typeof width !== "number" || typeof height !== "number" || !(width > 0) || !(height > 0)) return 16 / 9;
  return Math.max(0.8, width / height);
}

/** The assembly's mapping from FD-06's `stateOf(key)` to the frame's state. null = the card holds no element. */
export function sceneMediaState(card: FeedPreviewCardState | null): SceneMediaProps["state"] {
  if (card === null || !card.playing) return "idle";
  if (card.retrying || card.phase === "failed") return "retrying";
  if (card.phase === "playing") return "playing";
  if (card.phase === "paused") return "paused";
  return "loading";
}

/** Local extras on SceneMediaProps (interface lines wanted, see the hand-back): the frame's ratio (width over height, from
 *  `mediaAspect`; absent = 16:9) and how the picture fits (the prototype: cover). Pins are for the component gallery only. */
export type SceneMediaViewProps = SceneMediaProps & {
  readonly aspect?: number | null;
  /** The studio's id (the same post read): the name on the frame is then a link to Stash's studio page. */
  readonly studioId?: string | null;
  /** Where the picture leads (a real link: a plain click calls onOpen, a middle or Ctrl click opens a new tab). Absent: a button. */
  readonly href?: string;
  readonly pins?: { readonly hit?: "hover" | "focus"; readonly mute?: "hover" | "focus" };
};

function assign<T>(ref: React.Ref<T> | undefined, value: T | null): void {
  if (typeof ref === "function") ref(value);
  else if (ref !== null && ref !== undefined) (ref as React.MutableRefObject<T | null>).current = value;
}

export function SceneMedia(props: SceneMediaViewProps): React.ReactElement {
  const { state, posterUrl, studio, resolution, durationSec, progress, muted, soundBlocked, containerRef, onOpen, onToggleMute, aspect, href, pins, studioId } = props;
  const box = React.useRef<HTMLDivElement | null>(null);
  // One stable callback per containerRef: React calls it with the node once (and with null when the card unmounts).
  const setBox = React.useCallback((el: HTMLDivElement | null) => { box.current = el; assign(containerRef, el); }, [containerRef]);
  const hasFrame = useElementFrame(box);

  const handedOff = state === "handedOff";
  const live = hasFrame && (state === "playing" || state === "paused" || handedOff);
  const ring = state === "loading" || state === "retrying" || state === "paused";
  // The overlay text stays readable by its own shadow, as in the app (no scrim is drawn: fd-05.css). The class is only a marker that text sits on the frame.
  const hasText = (studio !== null && studio.trim() !== "") || (resolution !== null && resolution.trim() !== "") || (durationSec !== null && durationSec > 0)
    || (state === "playing" && progress !== null);
  const cls = ["ts-feed-media", "ts-on-media", live ? (handedOff ? "is-handed-off" : "is-playing") : "", hasText && !handedOff ? "has-scrim" : ""].filter(Boolean).join(" ");
  const ratio = aspect === null || aspect === undefined ? undefined : Math.max(0.8, aspect);
  const style = ratio === undefined || !Number.isFinite(ratio) ? undefined : ({ "--ts-feed-aspect": String(ratio) } as React.CSSProperties);

  return (
    <div className={cls} style={style} data-component="C-F17" data-state={state} data-live={live ? "true" : "false"}>
      <span className="ts-feed-media__pic"><Picture src={posterUrl} alt="" shape="wide" fit="contain" /></span>
      <div ref={setBox} className="ts-feed-media__live" data-component="C-F18" />
      <Pressable className="ts-feed-media__hit" ariaLabel={text("feedPlay")} href={href} pin={pins?.hit} onPress={onOpen} />
      {handedOff ? null : <StudioOverlay studio={studio} studioId={studioId} />}
      {handedOff ? null : <SpecsOverlay resolution={resolution} durationSec={durationSec} faded={live} />}
      {!handedOff && state === "playing" && progress !== null ? <PlayingStrip progress={progress} durationSec={durationSec} hidden={!live} /> : null}
      {!handedOff && ring ? <BufferingIndicator shown inline kind="buffering" /> : null}
      {!handedOff && state === "playing" ? <MuteToggle muted={muted} blockedHint={soundBlocked} pin={pins?.mute} onToggle={onToggleMute} /> : null}
    </div>
  );
}
