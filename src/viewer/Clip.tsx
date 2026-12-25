/**
 * IV-08 Clip.tsx: the clip page of the image viewer (a card with isVideo: a short video shown as a page).
 *
 * Port of the app's lib/features/image/ui/viewer_clip.dart (ViewerClip, 1-230; PLAN-GALLERY IV-041, IV-042):
 *  - the clip starts by itself and loops (`loop` true; the slideshow turns it off and the clip reports its end);
 *  - the poster (the page's thumbnail layer, `poster`) shows until the first frame, then fades out over
 *    --ts-dur-poster-fade (220 ms); the shared buffering ring shows after 300 ms (BufferingIndicator; the delay is its CSS);
 *  - a clip that cannot play NEVER shows a failure: it keeps the loading look and opens again quietly after 5, 15, 30, 60 s,
 *    then every 60 s, at most 10 times (the player's quiet retry, src/player/retry.ts, reused); `failed` is reported once per
 *    failure streak (again after a `playing`), so a slideshow holding for the clip moves on.
 *
 * Mounted only while the clip is the page on screen (the Page does that): a neighbour shows the poster and has no video
 * element, so a clip makes no sound and loads nothing before it is the current page. The element is made when the clip
 * mounts and emptied (src removed, load() called: the only way a browser drops the buffer and closes the connection) when it
 * leaves.
 *
 * SOUND follows the plugin's sound setting, reused from the player (src/player/sound.ts SoundState): the element's volume is the
 * setting's volume, it is audible only when the setting is not muted AND a user gesture unlocked sound on this page (the
 * pool's rule, pool.ts applySoundToCurrent); the start goes through `sound.tryPlay`, so a refused sound start is the
 * "blocked" state of the sound control and never an error. The element starts muted.
 *
 * Cost: one <video> element and one timer while failing; 5 listeners.
 */
import { CLIP_CLASS, CLIP_VIDEO_CLASS } from "./clipClasses";
import * as React from "react";
import type { Platform } from "../core/api";
import type { SoundState } from "../player/api";
import { emptyVideoElement, setUpVideoElement } from "../player/element";
import { createQuietRetry } from "../player/retry";
import { BufferingIndicator } from "../ui/Spinner";

export type ViewerClipEvent = "playing" | "ended" | "failed";

export interface ViewerClipProps {
  /** The card's id (for the element's data attribute only). */
  readonly id: string;
  /** The clip's file URL (paths.image of a video card), or null: the clip cannot play and keeps the loading look. */
  readonly url: string | null;
  /** Shown until the first frame (the thumbnail layer). */
  readonly poster: React.ReactNode;
  /** A clip loops (no slideshow running); false: it reports "ended". */
  readonly loop?: boolean;
  readonly onEvent?: (e: ViewerClipEvent) => void;
  readonly sound: SoundState;
  readonly platform: Platform;
}

/** Applies the sound setting to the element: audible only when not muted and unlocked (pool.ts applySoundToCurrent). */
function applySound(el: HTMLVideoElement, sound: SoundState): void {
  const v = sound.view();
  const out = v.muted ? 0 : v.volume;
  const audible = out > 0 && v.unlocked;
  if (audible) el.volume = Math.min(1, Math.max(0, out));
  el.muted = !audible;
}

export function Clip(props: ViewerClipProps): React.ReactElement {
  const { id, url, poster, sound, platform } = props;
  const host = React.useRef<HTMLDivElement>(null);
  const [started, setStarted] = React.useState(false);
  const [buffering, setBuffering] = React.useState(false);
  const [attempt, setAttempt] = React.useState(0);
  const loopRef = React.useRef(props.loop !== false);
  loopRef.current = props.loop !== false;
  const onEventRef = React.useRef(props.onEvent);
  onEventRef.current = props.onEvent;
  const retry = React.useMemo(() => createQuietRetry(platform), [platform]);
  const failedReported = React.useRef(false);

  React.useEffect(() => () => retry.cancelAll(), [retry]);

  React.useEffect(() => {
    const container = host.current;
    setStarted(false);
    setBuffering(false);
    let live = true;
    let el: HTMLVideoElement | null = null;
    let off: (() => void) | null = null;

    const fail = (): void => {
      if (!live) return;
      if (el !== null) emptyVideoElement(el);
      setStarted(false);
      if (!failedReported.current) {
        failedReported.current = true;
        onEventRef.current?.("failed");
      }
      retry.schedule(0, () => { if (live) setAttempt((a) => a + 1); });
    };

    if (url === null || url === "" || container === null) {
      fail();
      return () => { live = false; };
    }

    el = setUpVideoElement(document.createElement("video"), "viewer-clip");
    el.className = CLIP_VIDEO_CLASS;
    el.setAttribute("data-viewer-clip", id);
    el.loop = loopRef.current;
    el.preload = "auto";
    applySound(el, sound);
    const video = el;
    const on = (type: string, fn: () => void): void => video.addEventListener(type, fn);
    on("playing", () => {
      if (!live) return;
      retry.reset(0);
      setStarted(true);
      setBuffering(false);
      failedReported.current = false;
      onEventRef.current?.("playing");
    });
    on("waiting", () => { if (live) setBuffering(true); });
    on("canplay", () => { if (live) setBuffering(false); });
    on("ended", () => { if (live && !video.loop) onEventRef.current?.("ended"); });
    on("error", fail);
    // The sound setting changed (volume, mute, unlock by the first gesture): the element follows.
    off = sound.subscribe(() => { if (live) applySound(video, sound); });
    container.appendChild(video);
    video.src = url;
    void sound.tryPlay(video).then((r) => { if (r === "failed") fail(); });

    return () => {
      live = false;
      if (off !== null) off();
      retry.cancel(0);
      emptyVideoElement(video);
      if (video.parentNode !== null) video.parentNode.removeChild(video);
    };
    // `attempt` re-runs the effect: a fresh element after each quiet retry.
  }, [id, url, attempt, sound, retry]);

  // Looping switched on again at the end (the slideshow stopped): play again.
  React.useEffect(() => {
    const el = host.current?.querySelector("video") ?? null;
    if (el === null) return;
    el.loop = props.loop !== false;
    if (props.loop !== false && el.ended) void sound.tryPlay(el);
  }, [props.loop, sound]);

  return (
    <div className={CLIP_CLASS} data-clip-state={started ? "playing" : "loading"}>
      <div ref={host} className="ts-iv8__clipvideo" />
      <div className="ts-iv8__poster" data-hidden={started ? "true" : "false"}>{poster}</div>
      <BufferingIndicator shown={!started || buffering} />
    </div>
  );
}
