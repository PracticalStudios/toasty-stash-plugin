// WATCH-02A (G-WATCH-010) + PLAYER P1 (WATCH-PLAYER-DESKTOP-DESIGN.md decisions 1, 9): the watch page's controls layer over the video.
//  - NO full dim: no shading behind the row (owner 2026-12-08): every glyph and text carries the media shadow, and so does the bar's rail;
//  - NOTHING at the top (the text flash, top center, carries the autoplay hint) and nothing in the center while the video runs or is
//    paused: one 72 px disc only before the first play of a video that did not start, and at the end ("Play again");
//  - ONE bottom row (48 px, buttons 40, glyphs 24), 24 px above the stage's bottom edge: Previous, Play / Pause, Next, the sound control
//    (the shared src/ui/SoundControl.tsx, layout "inline"), the time (a click switches to time left), the chapter name (optional prop;
//    P3 feeds it), then the flexible space and the end group: autoplay switch, captions (only with caption files, D109), gear (disabled),
//    theater (two-column form only), full screen (its glyph flips to "exit full screen" while on). The mini player button is NOT rendered until the mini player is built (P9).
//    The row folds by rowFold.ts (chapter name, mini player, theater, autoplay, in that order) and writes data-fold on the row;
//  - the seek bar on the video's bottom edge (SeekBar.tsx, always visible, D173).
// Shows and hides by controlsVisibility.ts (PLAYER P2, design 2.1 to 2.3: a pointer move over the STAGE shows them, 3 s still hides them and the
// cursor, the pointer leaving hides them after 0.5 s, a pointer on the row or the bar keeps them, keys do not show them while playing).
// Pointer rules (clicks.ts): a click on the video plays / pauses AT ONCE with the flash (Reels' ReelsFlash, reused as it is); a double click
// undoes that, cancels the flash and toggles full screen (`toggleFullscreen`; `onRequestFullscreen` is an override a page may pass); a press held
// 0.5 s is 2x while held (the release is not a click); the wheel is the browser's (the page scrolls); the right click is the browser's.
// The row has no hover bubbles (owner 2026-11-16); the text flash (TextFlash.tsx) says volume, mute, captions and
// autoplay. The gear is disabled until its window is built (P7). Keys: keys.ts (the pure map), run here. A HELD key acts once (the app's
// player_screen_keys.dart:47) except the seek keys (one request per HOLD_SEEK_MS) and the volume arrows. FULL SCREEN (P6): the stage goes full screen;
// this layer then shows the top bar, the bigger row (watch-controls.css `:fullscreen`), hides at once (D179), takes the wheel as volume, draws the toasts.
import * as React from "react";
import type { SoundState, SoundStateView } from "../player/api";
import { Pressable } from "../ui/Pressable";
import { SoundControl } from "../ui/SoundControl";
import { skipToggleAfterUnlock } from "../ui/soundLevel";
import { stampAtMount, useWatchBurst } from "./burst";
import { resolveText, text, webText } from "../ui/text";
import type { Text } from "../ui/props";
import { ReelsFlash } from "../reels/Flash";
import { ReelsSeekFeedback } from "../reels/SeekFeedback";
import { ScreenToast } from "../shell/ScreenToast";
import { holdGearEntry } from "./gearEntry";
import type { ToastHostStore } from "../ui/toasts";
import { applyWatchVisitRate, setWatchVisitRate } from "./speed";
import { watchCaptionsDefault } from "./defaults";
import { applyWatchVisitLoop, setWatchVisitLoop } from "./loop";
import type { WatchBus } from "./bus";
import type { WatchStageHandle, WatchStagePhase } from "./Stage";
import { useWatchControlsVisibility } from "./controlsVisibility";
import { WATCH_CLICK_FRESH, WATCH_HOLD_MS, WATCH_HOLD_RATE, watchClickPlan, watchHoldMoved } from "./clicks";
import type { WatchClickMemory } from "./clicks";
import { WatchTextFlash, useWatchTextFlash } from "./TextFlash";
import { WatchSeekBar } from "./SeekBar";
import { watchChapterNameAt, watchChapters } from "./chapters";
import { WatchLayoutContext } from "./Shell";
import { WATCH_SKIP_SMALL_SEC, WATCH_SPEED_MAX, WATCH_SPEED_MIN } from "./keys";
import type { WatchMarker } from "./chapters";
import { formatClock } from "./format";
import { watchRowFold } from "./rowFold";
import type { WatchRowFold } from "./rowFold";
import { watchKeyAction } from "./keys";
import { previousAction } from "./upNextFeed";
import type { WatchKeyTarget } from "./keys";
import { loadOrReload } from "../ui/staleChunk";

export interface WatchControlsProps {
  readonly getHandle: () => WatchStageHandle | null;
  readonly bus: WatchBus;
  readonly sound: SoundState;
  /** Scene length from server data (never the element's duration); null when unknown. */
  readonly durationSec: number | null;
  readonly hasCaptions: boolean;
  /** The skip settings, seconds (Stash settings: skipForwardSeconds / skipBackSeconds, 10 by default). */
  readonly skipForwardSec: number;
  readonly skipBackSec: number;
  /** WATCH-04: Up next's part of the layer (Next, Previous, the autoplay switch). Absent: Next is disabled and Previous only restarts. */
  readonly upNext?: WatchUpNextControl;
  /** The chapter under the playhead (the scene's markers; the bar group feeds it). Absent / empty: no chapter name in the row. */
  readonly chapterName?: string | null;
  /** P3: the scene's markers (chapters on the bar, the chapter name in the row and the card). Absent: an uncut bar; `chapterName` still wins when given. */
  readonly markers?: ReadonlyArray<WatchMarker>;
  /** P3: Stash's sprite sheet and VTT map for the hover card's picture (used only while WATCH_SEEK_PICTURE is true in SeekBar.tsx). */
  readonly sprite?: { readonly vttUrl: string; readonly spriteUrl: string } | null;
  /** An override of the full-screen toggle (a page that draws its own). Absent: the stage (in the pager: the pager root) goes full screen through the browser. */
  readonly onRequestFullscreen?: () => void;
  /** The Feed pager's use: Previous, Next, theater and the autoplay switch are not in the row (the pager has its own rail), so they are not drawn and not counted by the fold. */
  readonly pager?: boolean;
  /** The Feed pager's FIRST video of a visit only: the controls are up from the open, through loading, until 3 s after the first frame (the app's pager shows them on open; a Next does not re-show them). The watch page never passes it and keeps "no controls on open". */
  readonly showOnOpen?: boolean;
  /** P5: the theater switch (T and the button); the button shows only in the two-column form and never in the pager. Absent: the button is disabled. */
  readonly theater?: { readonly on: boolean; readonly onToggle: () => void };
  /** The file's frame rate (`files[0].frame_rate`): `,` and `.` step one frame of it. Absent or not above 0: 1/30 s. */
  readonly frameRate?: number | null;
  /** P6: the top bar drawn in full screen (WatchTopBar: title, studio, performers, Like, O-count). Absent (and in the pager): none. */
  readonly topBar?: React.ReactNode;
  /** P6: the page's toast host; in full screen its toasts are drawn inside the stage (a toast outside the full-screen element is invisible). */
  readonly toasts?: ToastHostStore;
  /** P7: the first caption file's language code (the gear window's Captions row names it). Absent: the row says "Captions on". */
  readonly captionLanguage?: string;
  /** The Up next panel in full screen (N and its button): the page's own Up next list. Absent (and in the pager): no button, N does nothing. */
  readonly upNextPanel?: React.ReactNode;
  /** SO-06 (scene open, piece 6): one extra entry before the gear (the cast button, through the page's `controlRowExtra` seam). Absent or null: none. */
  readonly rowExtra?: React.ReactNode;
  /** The Feed pager's page that is sliding out (the pager moved on to another video): from the first frame it handles no key, shows no label, starts no hold and cannot act on the video; every key goes to the entering page. */
  readonly leaving?: boolean;
}

// P7: the gear window and the Up next panel load on their first open (their code is not in the page's first load).
const LazyGearWindow = React.lazy(() => loadOrReload(() => import("./GearWindow")));
const LazyUpNextPanel = React.lazy(() => loadOrReload(() => import("./UpNextPanel")));

/** What the page tells the controls layer about Up next (player_stage_model.dart autoplayAvailable / autoplayNext; actions next / previous). */
export interface WatchUpNextControl {
  /** The first Up next scene exists (Next is enabled). */
  readonly hasNext: boolean;
  /** No next scene is known yet but one will come (a Loop playlist whose list is being read): Next stays usable and its press is kept until the list lands. */
  readonly canQueue?: boolean;
  /** A scene was played before this one in this visit. */
  readonly hasPrevious: boolean;
  /** The autoplay switch shows: there is an Up next, or one is loading (player_screen_stage.dart:81). */
  readonly autoplayAvailable: boolean;
  readonly autoplay: boolean;
  readonly onToggleAutoplay: () => void;
  /** Plays the first Up next scene (Next). */
  readonly onNext: () => void;
  /** Plays the scene played before (Previous when the rule says so). */
  readonly onPrevious: () => void;
  /** A skip forward that reaches the end with autoplay on ends the scene now and plays the next one (player_screen_upnext.dart:41-49). */
  readonly onSkipEnds: () => void;
}

/** The autoplay switch (player_stage_autoplay.dart): a 36 x 20 track with a 16 px play / pause thumb; a tap flips it at once. Its hint
 *  ("Autoplay is on / off", 900 ms) is the text flash at the top center of the stage (design 1.15), set by the caller. */
function AutoplaySwitch(props: { readonly on: boolean; readonly onToggle: () => void }): React.ReactElement {
  return (
    <Pressable className={"ts-wc-autoplay" + (props.on ? " is-on" : "")} ariaLabel={text("playerAutoplay")} ariaPressed={props.on}
      attrs={{ "data-testid": "watch-autoplay", "data-on": props.on ? "true" : "false" }} onPress={props.onToggle}>
      <span className="ts-wc-autoplay__track"><span className="ts-wc-autoplay__thumb"><span className={"ts-icon ts-icon--" + (props.on ? "play" : "pause")} aria-hidden="true" /></span></span>
    </Pressable>
  );
}

/** A row button (no hover bubble; its label is its accessible name). */
function Btn(props: { readonly icon: string; readonly label: Text; readonly circle?: "transport" | "play";
  readonly disabled?: boolean; readonly toggled?: boolean; readonly expanded?: boolean; readonly testId: string; readonly onPress?: () => void }): React.ReactElement {
  // W2-10: a swapped glyph (play / pause, captions on / off, full screen / exit) fades and scales in over durMicro, as the app's AnimatedSwitcher.
  const swaps = React.useRef({ icon: props.icon, n: 0 });
  if (swaps.current.icon !== props.icon) swaps.current = { icon: props.icon, n: swaps.current.n + 1 };
  // L1: Previous / Play / Next keep the app's dark circle (player_stage_preview.dart _CircleButton, not `plain`), Play larger; the others are plain.
  return (
    <Pressable className={"ts-wc-btn ts-wc-btn--plain" + (props.circle === "transport" ? " ts-wc-btn--circle" : props.circle === "play" ? " ts-wc-btn--circle ts-wc-btn--play" : "")} ariaLabel={props.label}
      ariaPressed={props.toggled} disabled={props.disabled}
      attrs={props.expanded === undefined ? { "data-testid": props.testId } : { "data-testid": props.testId, "aria-haspopup": "dialog", "aria-expanded": props.expanded ? "true" : "false" }}
      onPress={props.onPress ? () => props.onPress!() : undefined}>
      <span key={swaps.current.n} className={"ts-icon ts-icon--" + props.icon + (swaps.current.n > 0 ? " is-swap" : "")} aria-hidden="true" />
    </Pressable>
  );
}

/** The parts the pointer rests on that keep the controls shown (the row's parts that take the pointer, the center disc, the bar, the top bar's actions). */
const CHROME_SELECTOR = ".ts-wc__row > *:not(.ts-wc__spacer), .ts-wc__disc, .ts-wc-bar, .ts-wc__top-acts, .ts-wc__win, .ts-wc__up";
/** How long a toggle's intent outranks the stage's phase (the stage reports a play / pause a few frames later; fast clicks must not read the old phase). */
const INTENT_MS = 400;
/** A held skip key seeks at most once per this long (and once more when the key is released). */
const HOLD_SEEK_MS = 500;
/** The "+10" / "-10" text hides this long after the last key skip (the app's doubleTapOverlayHide). */
const SKIP_TEXT_MS = 800;
/** After entering or leaving full screen the controls change without a fade for this long (D179). */
const INSTANT_MS = 200;
/** Full screen's wheel step: 1 % a notch (the volume keys' step). */
const WHEEL_VOLUME_STEP = 0.01;

function targetKindOf(t: EventTarget | null): WatchKeyTarget | "outside" {
  const el = t instanceof HTMLElement ? t : null;
  if (el === null || el === document.body || el === document.documentElement) return "other";
  if (el.isContentEditable || el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT") return "editable";
  if (el.closest(".ts-watch, .ts-feedplay") === null) return "outside";
  if (el.closest("[role=\"dialog\"]") !== null) return "outside"; // a window of ours is open (the Details panel, a sheet): the watch keys wait
  if (el.classList.contains("ts-wc-bar")) return "seek";
  if (el.getAttribute("role") === "slider") return "slider";
  if (el.closest("button, a[href], [role=\"button\"]") !== null) return "button";
  if (el.classList.contains("ts-watch-stage")) return "stage";
  return "other";
}

/** The player of the key press that started the key's hold (W2-4): a scene change mounts a new player, and the old hold must not go on in it. */
let holdOwner: object | null = null;

/** A Next / Previous press this soon (ms) after the last one starts no second scene change. */
const SCENE_MOVE_QUIET_MS = 600;
const now = (): number => (typeof performance !== "undefined" ? performance.now() : Date.now());
const volumeFlash = (volume: number): Text => webText("webWatchFlashVolume", { percent: String(Math.round(volume * 100)) });

/** Called during a press: the returned function runs `fn` once the press is over and its click has been handled. */
function afterRelease(): (fn: () => void) => void {
  let over = false;
  let waiting: (() => void) | null = null;
  const up = (): void => {
    window.removeEventListener("pointerup", up, true);
    window.removeEventListener("pointercancel", up, true);
    window.setTimeout(() => { over = true; waiting?.(); }, 100);
  };
  window.addEventListener("pointerup", up, true);
  window.addEventListener("pointercancel", up, true);
  return (fn) => { if (over) fn(); else waiting = fn; };
}

export function WatchControls(props: WatchControlsProps): React.ReactElement {
  const { getHandle, bus, sound, durationSec, hasCaptions, skipForwardSec, skipBackSec, upNext, onRequestFullscreen, markers, sprite } = props;
  const [phase, setPhase] = React.useState<WatchStagePhase>("loading");
  // true once the video has played (the center disc shows only before that, when the browser refused to start it, and at the end)
  const [hasPlayed, setHasPlayed] = React.useState(false);
  const { flash: textFlash, flashText } = useWatchTextFlash();
  const [fast, setFast] = React.useState(false);              // the 2x hold is running (the badge shows)
  const quiet = React.useRef(false);                          // true while a KEY acts: keys do not show the controls (design 2.8)
  const intentRef = React.useRef<{ readonly willPlay: boolean; readonly at: number } | null>(null);
  const clickMem = React.useRef<WatchClickMemory>(WATCH_CLICK_FRESH);
  const holdRef = React.useRef<{ timer: number | null; readonly x: number; readonly y: number; before: number | null } | null>(null);
  const heldRef = React.useRef(false);                        // a 2x hold ran: the click that ends it does nothing
  const leavingRef = React.useRef(props.leaving === true);
  leavingRef.current = props.leaving === true;
  const [fold, setFold] = React.useState<WatchRowFold>({ chapter: false, mini: false, theater: false, autoplay: false, captions: false, upnext: false, skip: false, stack: false });
  const foldRef = React.useRef<WatchRowFold>(fold); // the fold as last drawn
  const [sliderOpen, setSliderOpen] = React.useState(false);  const rowRef = React.useRef<HTMLDivElement>(null);
  const [pos, setPos] = React.useState(0);
  const [scrubSec, setScrubSec] = React.useState<number | null>(null);
  const [remaining, setRemaining] = React.useState(false);
  const [captionIdx, setCaptionIdx] = React.useState<number | null>(null); // the caption file shown (the gear window's Captions list); null: off
  const captionsOn = captionIdx !== null;
  const [isFull, setIsFull] = React.useState(false);              // the browser's full screen is on for this player
  const { layout } = React.useContext(WatchLayoutContext);
  const streamRef = React.useRef<{ readonly seekByRestart: boolean } | null>(null); // the stream now loaded: a live transcode cannot step frames
  const zoomRef = React.useRef(false);                       // Z: the picture fills the stage (cropped) instead of fitting
  const [soundView, setSoundView] = React.useState<SoundStateView>(() => sound.view());
  const [flash, setFlash] = React.useState<{ readonly glyph: "play" | "pause"; readonly serial: number } | null>(null);
  const flashSerial = React.useRef(0);
  const unlockedAt = React.useRef<number | null>(null);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const posRef = React.useRef(0);
  const phaseRef = React.useRef<WatchStagePhase>("loading");
  // A held skip key (Left / Right on the page or on the bar): the first press seeks at once; the repeats move the shown second only and seek at most
  // once per HOLD_SEEK_MS; the release sends the last one. A seek on a converted stream (a "transcode") starts a conversion on the server, so a hold must not cost one per repeat.
  const holdSeek = React.useRef<{ pending: number | null; sentAt: number; active: boolean; send: ((sec: number) => void) | null }>({ pending: null, sentAt: -1e9, active: false, send: null });
  const [skipFb, setSkipFb] = React.useState<{ readonly forward: boolean; readonly seconds: number } | null>(null); // W2-2: the "+10" / "-10" text, adding up
  const skipFbRef = React.useRef<{ fb: { readonly forward: boolean; readonly seconds: number } | null; timer: number | null }>({ fb: null, timer: null });
  const [instant, setInstant] = React.useState(false);            // D179: full screen was just entered or left: no fade
  const ownerRef = React.useRef<object>({});                 // this player's identity for holdOwner (W2-4)
  const skipEnded = React.useRef(false);                     // a skip already ended this scene for the next one: no second skip ends it again (W2-4)

  // P7: the gear window and the Up next panel (one open at a time; either one keeps the controls up while it is open, as the app's `_sheetOpen` does)
  const [gearOpen, setGearOpen] = React.useState(false);
  const [, setStreamsTick] = React.useState(0); // E4: a render when the stage's source list, its current source or its failed marks change
  const [upOpen, setUpOpen] = React.useState(false);
  const gearOpenRef = React.useRef(false);
  const upOpenRef = React.useRef(false);
  const upOpener = React.useRef<HTMLElement | null>(null);
  const swallowClick = React.useRef(false);                   // a click that closed a window must not also play / pause the video
  const [rate, setRate] = React.useState(1);
  const [loop, setLoop] = React.useState(false);
  const loopWish = React.useRef(false); // S-14: the Loop row's choice; the element's own `loop` carries it only on the Direct stream (a live transcode restarts at 0 at its end instead)
  const [fill, setFill] = React.useState(false);

  const running = phase === "playing" || phase === "buffering";
  const visRaw = useWatchControlsVisibility({ playing: running, scrubbing: scrubSec !== null, menuOpen: gearOpen || upOpen, loading: phase === "loading", showOnOpen: props.showOnOpen === true, firstFrame: hasPlayed });
  // An action by KEY does not show the controls (design 2.8: the flash and the always-visible bar answer): `poke` is silent while `quiet` is set.
  const vis = { ...visRaw, poke: (): void => { if (!quiet.current) visRaw.poke(); } };
  const visRef = React.useRef(visRaw);
  visRef.current = visRaw;
  const shown = vis.shown;

  // ---- follow the stage ----
  React.useEffect(() => {
    const h = getHandle();
    if (h !== null) { phaseRef.current = h.phase(); setPhase(h.phase()); if (h.phase() === "playing" || h.phase() === "ended") setHasPlayed(true); const p = h.positionSec(); posRef.current = p; setPos(p); }
    return bus.subscribe((e) => {
      if (e.type === "stream") {
        streamRef.current = { seekByRestart: e.choice.seekByRestart === true };
        const g = getHandle();
        if (g !== null && g.element !== null && (loopWish.current || g.element.loop)) g.element.loop = loopWish.current && !streamRef.current.seekByRestart; // S-14
      }
      if (e.type === "phase" && e.phase === "ended" && loopWish.current && streamRef.current !== null && streamRef.current.seekByRestart) {
        const g = getHandle();
        // S-14: one restart at 0 per pass of a live transcode, and only when the pass ended at the scene's END (R2-B1, rule `convertedPassEndedAtEnd`; or the user asked for the end).
        // R5-N4: the stage now fails an early or lying pass ITSELF (the failed line, phase "failed": this "ended" never comes for it), so a failed pass never reaches this
        // line. What does reach it without a verdict is a scene whose length is unknown (R5-N3): it shows "ended" and nothing restarts. (Before this round this line called
        // failPass() for it: a video that played to its natural end got the error line.) A stage without passPlayed (a hand-made handle) restarts as before.
        if (g !== null && (g.passPlayed === undefined || g.passPlayed())) { g.seek(0); g.play(); }
      }
      if (e.type === "stream" || e.type === "streams") setStreamsTick((n) => n + 1); // E4: the Quality row and list read the stage's sources again (current, failed marks)
      if (e.type === "phase") {
        phaseRef.current = e.phase; setPhase(e.phase); if (e.phase === "playing" || e.phase === "ended") setHasPlayed(true);
        const it = intentRef.current; // the stage caught up with what a toggle asked for: the phase speaks again
        if (it !== null && (e.phase === "ended" || it.willPlay === (e.phase === "playing" || e.phase === "buffering"))) intentRef.current = null;
      }
      else if (e.type === "position") { if (holdSeek.current.active) return; posRef.current = e.positionSec; setPos(e.positionSec); } // a held skip key owns the shown second
    });
  }, [bus, getHandle]);
  // ---- follow the sound ----
  React.useEffect(() => {
    let prev = sound.view();
    setSoundView(prev);
    return sound.subscribe((v) => {
      if ((v.unlocked && !prev.unlocked) || (prev.blocked && !v.blocked)) unlockedAt.current = now();
      prev = v;
      setSoundView(v);
    });
  }, [sound]);

  const showSkip = (forward: boolean, seconds: number): void => {
    if (leavingRef.current) return;
    const m = skipFbRef.current;
    const prev = m.fb;
    const next = prev !== null && prev.forward === forward ? { forward, seconds: prev.seconds + seconds } : { forward, seconds };
    m.fb = next;
    setSkipFb(next);
    if (m.timer !== null) window.clearTimeout(m.timer);
    m.timer = window.setTimeout(() => { m.timer = null; m.fb = null; setSkipFb(null); }, SKIP_TEXT_MS);
  };
  React.useEffect(() => () => { const t = skipFbRef.current.timer; if (t !== null) window.clearTimeout(t); }, []);
  // The page starts to slide out: no label, no pending seek, no 2x hold, no key hold of its own (the entering page takes the key).
  const leaving = props.leaving === true;
  React.useEffect(() => {
    if (!leaving) return;
    const m = skipFbRef.current;
    if (m.timer !== null) { window.clearTimeout(m.timer); m.timer = null; }
    m.fb = null;
    setSkipFb(null);
    const hs = holdSeek.current;
    hs.pending = null; hs.active = false; hs.send = null;
    if (holdOwner === ownerRef.current) holdOwner = null;
    endHoldRef.current();
  }, [leaving]);
  const flashNow = (glyph: "play" | "pause"): void => { flashSerial.current += 1; setFlash({ glyph, serial: flashSerial.current }); };
  const cancelFlash = (): void => { flashSerial.current += 1; setFlash(null); };

  const toggle = React.useCallback((withFlash: boolean): void => {
    const h = getHandle();
    if (h === null) return;
    // A click answers in the same task: the intent of the last toggle (for 400 ms) outranks the phase the stage has not reported yet.
    const it = intentRef.current !== null && now() - intentRef.current.at < INTENT_MS ? intentRef.current : null;
    const p = phaseRef.current;
    const playingNow = it !== null ? it.willPlay : p === "playing" || p === "buffering";
    if (it === null && p === "ended") { h.seek(0); h.play(); intentRef.current = { willPlay: true, at: now() }; if (withFlash) flashNow("play"); }
    else if (playingNow) { h.pause(); intentRef.current = { willPlay: false, at: now() }; if (withFlash) flashNow("pause"); }
    else { h.play(); intentRef.current = { willPlay: true, at: now() }; if (withFlash) flashNow("play"); }
    vis.poke();
  }, [getHandle, vis]);

  /** The one "ready" check for every seek (the app's PlayerStatus.ready: player_screen_controls.dart:223 _seekBy, :261 _scrubReady, player_screen_keys.dart:132
   *  _jumpToPercent): playing, paused, buffering or ended. While loading (or failed) no seek is sent. */
  const isReady = (): boolean => { const ph = phaseRef.current; return ph === "playing" || ph === "paused" || ph === "buffering" || ph === "ended"; };
  const seekTo = React.useCallback((sec: number): void => {
    const h = getHandle();
    if (h === null || !isReady()) return;
    const total = h.durationSec();
    const to = Math.max(0, total !== null ? Math.min(total, sec) : sec);
    h.seek(to);
    posRef.current = to;
    setPos(to);
    vis.poke();
  }, [getHandle, vis]);

  const toggleMute = React.useCallback((): void => {
    const v = sound.view();
    // The click that unlocked the page's sound (the first gesture) only unlocks: the sound is on after it (src/player/sound.ts S4, S7).
    if (skipToggleAfterUnlock(v.muted, unlockedAt.current, now())) { unlockedAt.current = null; vis.poke(); return; }
    sound.setMuted(!v.muted);
    flashText(!v.muted ? text("playerMuted") : volumeFlash(v.volume));
    vis.poke();
  }, [sound, vis, flashText]);
  // The sound control's choice: "live" is heard at once on the element (no save); "commit" is kept (volume first, then mute: this order
  // never plays a moment at the old level).
  const onLevel = React.useCallback((next: { readonly muted: boolean; readonly volume: number }, phase: "live" | "commit"): void => {
    if (phase === "live") {
      const h = getHandle();
      if (h !== null && h.element !== null) { h.element.volume = next.volume; h.element.muted = next.muted; }
      return;
    }
    sound.setVolume(next.volume);
    sound.setMuted(next.muted);
    vis.poke();
  }, [getHandle, sound, vis]);

  // ---- Previous / Next (G-WATCH-036): Next plays the first Up next scene; Previous restarts past 3 s or when nothing was played before in
  // this visit, else goes to the scene played before (player_screen_controls.dart:315-327) ----
  // One scene change per burst: a Next or Previous press within SCENE_MOVE_QUIET_MS of the last such press (kept or ignored) asks for
  // nothing, so a burst moves once and never chains changes that read the same scene prop.
  // (Next and Previous count separately: one Next then one Previous are two different moves.)
  // The stamps live in the visit (burst.ts): the watch page remounts on every scene change (key={sceneId}), which would reset a ref.
  const burst = useWatchBurst();
  React.useEffect(() => { // the page that mounts for the scene a burst moved to is still part of that burst
    const t = now();
    burst.move.next = stampAtMount(burst.move.next, t);
    burst.move.previous = stampAtMount(burst.move.previous, t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const moveQuiet = (dir: "next" | "previous"): boolean => {
    const t = now();
    const prev = burst.move[dir];
    burst.move[dir] = t;
    return prev !== null && t - prev >= 0 && t - prev < SCENE_MOVE_QUIET_MS;
  };
  const goNext = React.useCallback((): void => {
    if (upNext !== undefined && (upNext.hasNext || upNext.canQueue === true) && !moveQuiet("next")) upNext.onNext();
    vis.poke();
  }, [upNext, vis]);
  const goPrevious = React.useCallback((): void => {
    const h = getHandle();
    const ph = phaseRef.current;
    const act = previousAction({ ready: ph === "playing" || ph === "paused" || ph === "buffering" || ph === "ended",
      positionSec: posRef.current, hasPrevious: upNext !== undefined && upNext.hasPrevious });
    if (act === "restart") { if (h !== null) { h.seek(0); posRef.current = 0; setPos(0); } }
    else if (act === "previous" && upNext !== undefined && !moveQuiet("previous")) upNext.onPrevious();
    vis.poke();
  }, [getHandle, upNext, vis]);
  const skipTo = React.useCallback((target: number, forward: boolean): void => {
    if (skipEnded.current) return;
    if (forward && upNext !== undefined && upNext.autoplay && upNext.hasNext && durationSec !== null && durationSec > 0 && target >= durationSec) {
      skipEnded.current = true; // the next scene is on its way: a repeat of the same hold must not end it again
      upNext.onSkipEnds();
      return;
    }
    seekTo(target);
  }, [upNext, durationSec, seekTo]);

  const seekHeld = React.useCallback((sec: number, repeat: boolean, send: (sec: number) => void): void => {
    // W2-4 (the app's player_screen_controls.dart:223 `_seekBy`): a skip is ignored while the video is not ready (loading or failed), so a hold
    // cannot ask a stream that is not there, and cannot walk through the scenes of the list while each one loads.
    if (!isReady()) return;
    const hs = holdSeek.current;
    if (!repeat) { hs.pending = null; hs.active = false; hs.sentAt = now(); send(sec); return; } // a single press: as it always was
    const to = Math.max(0, durationSec !== null ? Math.min(durationSec, sec) : sec);
    hs.active = true;
    posRef.current = to;
    setPos(to);
    if (now() - hs.sentAt >= HOLD_SEEK_MS) { hs.pending = null; hs.sentAt = now(); send(to); }
    else { hs.pending = to; hs.send = send; }
  }, [durationSec]);
  // The release of the key (or the page losing focus) sends the last second of a hold.
  React.useEffect(() => {
    const flush = (): void => {
      if (leavingRef.current) return;
      const hs = holdSeek.current;
      const p = hs.pending;
      const send = hs.send;
      hs.active = false;
      hs.pending = null;
      hs.send = null;
      if (p === null || send === null) return;
      // The app's _seekBy / _scrubEnd (player_screen_controls.dart:223, :316): no seek while the video is not ready, so a hold released after the
      // phase became loading or failed sends nothing (it cannot end the scene or ask a stream that is not there).
      if (!isReady()) return;
      hs.sentAt = now();
      quiet.current = true;
      try { send(p); } finally { quiet.current = false; }
    };
    document.addEventListener("keyup", flush);
    window.addEventListener("blur", flush);
    return () => { document.removeEventListener("keyup", flush); window.removeEventListener("blur", flush); };
  }, []);

  // ---- the player's modes and the keys that need the page: full screen, theater, zoom, frame and speed steps, chapters ----
  /** The element the browser's full screen goes to: the watch page's frame (`.ts-watch`, which outlives a scene change, so Next, a pick and autoplay stay in
   *  full screen; watch.css shows only the stage in it); in the Feed's pager the pager itself; the stage where neither exists. */
  const fullscreenTarget = (): HTMLElement | null => {
    const root = rootRef.current;
    if (root === null) return null;
    return root.closest<HTMLElement>(".ts-feedplay") ?? root.closest<HTMLElement>(".ts-watch") ?? root.closest<HTMLElement>(".ts-watch-stage") ?? root.parentElement;
  };
  const toggleFullscreen = (): void => {
    if (onRequestFullscreen !== undefined) { onRequestFullscreen(); return; } // an override a page may pass
    try {
      if (document.fullscreenElement !== null && document.fullscreenElement !== undefined) { void document.exitFullscreen(); return; }
      const t = fullscreenTarget();
      if (t !== null && typeof t.requestFullscreen === "function") void t.requestFullscreen().catch(() => undefined);
    } catch { /* a browser that refuses full screen: nothing changes */ }
  };
  React.useEffect(() => {
    let timer: number | null = null;
    const onChange = (): void => {
      if (leavingRef.current) return;
      // "full screen" = the full-screen element holds this player's stage (it is the page frame, which holds whichever scene's stage is there now)
      const fs = document.fullscreenElement;
      const st = stageEl();
      const on = fs !== null && fs !== undefined && (fs === fullscreenTarget() || (st !== null && fs.contains(st)));
      // D179 (the app's _hideControlsAtOnce, player_screen_fullscreen.dart:103, :113): entering or leaving full screen, by any way (the button, F, a double click,
      // Escape, the browser's own exit), hides the controls at once and keeps them hidden, even paused, until the next pointer move, action, focus or key.
      setIsFull((was) => { if (was !== on) { closeRef.current("stage"); visRef.current.hideNow(); setInstant(true); if (timer !== null) window.clearTimeout(timer); timer = window.setTimeout(() => { timer = null; setInstant(false); }, INSTANT_MS); } return on; });
    };
    document.addEventListener("fullscreenchange", onChange);
    onChange();
    return () => { document.removeEventListener("fullscreenchange", onChange); if (timer !== null) window.clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const theaterAvailable = props.pager !== true && layout === "two";
  const toggleTheater = (): void => { if (theaterAvailable && props.theater !== undefined) props.theater.onToggle(); };
  const toggleZoom = (): void => {
    const root = rootRef.current;
    const s = root === null ? null : root.closest<HTMLElement>(".ts-watch-stage");
    if (s === null) return;
    zoomRef.current = !zoomRef.current;
    if (zoomRef.current) s.setAttribute("data-fill", ""); else s.removeAttribute("data-fill");
    setFill(zoomRef.current);
    flashText(webText(zoomRef.current ? "webWatchFlashFill" : "webWatchFlashFit"));
  };
  /** , and . : one frame back / forward while paused, on a stream the browser seeks directly (never a live transcode). One frame of the file's frame rate (1/30 s when unknown, W2-5). */
  const frameStep = (): number => { const r = props.frameRate; return typeof r === "number" && Number.isFinite(r) && r > 0 ? r : 30; };
  const stepFrame = (forward: boolean): void => {
    const h = getHandle();
    if (h === null || h.element === null || phaseRef.current !== "paused") return;
    if (streamRef.current !== null && streamRef.current.seekByRestart) return;
    const to = Math.max(0, Math.min(durationSec !== null ? durationSec : Infinity, h.element.currentTime + (forward ? 1 : -1) / frameStep()));
    try { h.element.currentTime = to; } catch { /* no metadata yet */ }
  };
  /** Sets the playback rate (the speed keys and the gear window's speed rows share this one path; the visit keeps it through speed.ts). */
  const applyRate = (next: number): void => {
    const h = getHandle();
    if (h === null || h.element === null) return;
    h.element.playbackRate = next;
    if (props.pager !== true) { h.element.defaultPlaybackRate = next; setWatchVisitRate(next); } // W2-6: kept for the visit (index.tsx applies it to each new scene)
    setRate(next);
  };
  const stepSpeed = (delta: number): void => {
    const h = getHandle();
    if (h === null || h.element === null) return;
    const next = Math.min(WATCH_SPEED_MAX, Math.max(WATCH_SPEED_MIN, Math.round((h.element.playbackRate + delta) * 100) / 100));
    applyRate(next);
    flashText(webText("webWatchFlashSpeed", { rate: String(next) }));
  };
  const applyLoop = (on: boolean): void => {
    const h = getHandle();
    loopWish.current = on;
    if (h !== null && h.element !== null) h.element.loop = on && !(streamRef.current !== null && streamRef.current.seekByRestart); // S-14: never the element's own loop on a transcode
    if (props.pager !== true) setWatchVisitLoop(on);
    setLoop(on);
  };

  // ---- the gear window and the Up next panel: one open at a time, each closed by Escape (the window or the panel first, then full screen), a click outside, and any
  // full-screen change (D179 hides the controls at once; an open window or panel goes with them). Focus goes back to the button that opened it. ----
  const gearButton = (): HTMLElement | null => (rowRef.current === null ? null : rowRef.current.querySelector<HTMLElement>("[data-testid=\"watch-settings\"]"));
  const closeOverlays = (focus: "opener" | "stage" | "none"): void => {
    const wasGear = gearOpenRef.current;
    const wasUp = upOpenRef.current;
    if (!wasGear && !wasUp) return;
    gearOpenRef.current = false; upOpenRef.current = false;
    setGearOpen(false); setUpOpen(false);
    if (focus === "stage") focusStage();
    else if (focus === "opener") {
      const el = wasGear ? gearButton() : upOpener.current;
      if (el !== null && el.isConnected) { try { el.focus({ preventScroll: true }); } catch { /* none */ } } else focusStage();
    }
  };
  const openGear = (): void => {
    const h = getHandle();
    if (h !== null && h.element !== null) { setRate(h.element.playbackRate); setLoop(loopWish.current); }
    upOpenRef.current = false; setUpOpen(false);
    gearOpenRef.current = true; setGearOpen(true);
    visRaw.poke();
  };
  const toggleGear = (): void => { if (gearOpenRef.current) closeOverlays("opener"); else openGear(); };
  const toggleUpNext = (): void => {
    if (!isFull || props.upNextPanel === undefined || props.pager === true) return;
    if (upOpenRef.current) { closeOverlays("opener"); return; }
    const a = document.activeElement;
    upOpener.current = a instanceof HTMLElement && a.getAttribute("data-testid") === "watch-upnext" ? a : null;
    gearOpenRef.current = false; setGearOpen(false);
    upOpenRef.current = true; setUpOpen(true);
    visRaw.poke();
  };
  const closeRef = React.useRef(closeOverlays);
  closeRef.current = closeOverlays;
  // one history entry while the gear window is open, as for every other window (B-BACK): the browser's Back closes it (gearEntry.ts).
  // A press outside may be on a link or open a window: the entry is given up only after that click. A push that click makes takes the
  // entry's place, and there is then nothing to take back.
  const afterPressRef = React.useRef<((fn: () => void) => void) | null>(null);
  React.useEffect(() => {
    if (!gearOpen) return undefined;
    afterPressRef.current = null;
    const release = holdGearEntry(() => closeRef.current("opener"));
    return () => {
      const wait = afterPressRef.current;
      afterPressRef.current = null;
      if (wait === null) release();
      else wait(release);
    };
  }, [gearOpen]);
  React.useEffect(() => {
    if (!gearOpen && !upOpen) return undefined;
    // a press outside the window (and its button) closes it; a press on the bare video only closes it (it does not also play / pause)
    const onDown = (e: PointerEvent): void => {
      if (leavingRef.current) return;
      const t = e.target instanceof Element ? e.target : null;
      if (t !== null && (t.closest(gearOpen ? ".ts-wc__win" : ".ts-wc__up") !== null || t.closest(gearOpen ? "[data-testid=\"watch-settings\"]" : "[data-testid=\"watch-upnext\"]") !== null)) return;
      if (t !== null && t.closest(".ts-session") !== null) return; // the signed-out notice: its Sign in leaves the page, a back() here could undo that
      const bare = t !== null && t.classList.contains("ts-wc");
      if (gearOpen) afterPressRef.current = afterRelease();
      closeRef.current(bare ? "stage" : "none");
      if (bare) { swallowClick.current = true; window.setTimeout(() => { swallowClick.current = false; }, 400); }
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [gearOpen, upOpen]);
  const jumpChapter = (forward: boolean): void => {
    if (durationSec === null || markers === undefined || markers.length === 0) return;
    const starts = watchChapters(markers, durationSec, 100000).map((c) => c.startSec);
    const p = posRef.current;
    const to = forward ? starts.find((s) => s > p + 0.01) : [...starts].reverse().find((s) => s < p - 1);
    if (forward && to === undefined) return;
    seekTo(to === undefined ? 0 : to);
  };
  const captionsRef = React.useRef<() => void>(() => undefined);
  const lastG = React.useRef(-1e9);                          // Stash's `g` then a letter jumps to a section: a letter right after `g` is not ours

  // ---- keys (the keyboard map of WATCH-PLAYER-DESKTOP-DESIGN.md 4) ----
  const keyCtx = React.useRef({ toggle, seekTo, toggleMute, durationSec, skipForwardSec, skipBackSec, goNext, goPrevious, skipTo, seekHeld, flashText, showSkip,
    toggleFullscreen, toggleTheater, toggleZoom, stepFrame, stepSpeed, jumpChapter, toggleUpNext, pager: props.pager === true, fullscreen: isFull });
  keyCtx.current = { toggle, seekTo, toggleMute, durationSec, skipForwardSec, skipBackSec, goNext, goPrevious, skipTo, seekHeld, flashText, showSkip,
    toggleFullscreen, toggleTheater, toggleZoom, stepFrame, stepSpeed, jumpChapter, toggleUpNext, pager: props.pager === true, fullscreen: isFull };
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (leavingRef.current) return; // a page sliding out handles no key (its listener is older than the entering page's and would take it first)
      if (e.key === "Tab") { const s = stageEl(); if (s !== null) s.removeAttribute("data-ts-quiet"); } // the ring shows again for keyboard focus (design 2.14)
      if (e.defaultPrevented) return;
      const kind = targetKindOf(e.target);
      if (kind === "outside") return;
      const c = keyCtx.current;
      // Escape closes the top-most thing of ours first: the gear window or the Up next panel (typed inside them, their own handler took it), then full screen, then nothing
      if (e.key === "Escape" && (gearOpenRef.current || upOpenRef.current)) { e.preventDefault(); closeRef.current("opener"); return; }
      if (e.key === "Escape") { // the browser leaves full screen itself; a browser that hands us the key leaves it here
        if (document.fullscreenElement !== null && document.fullscreenElement !== undefined && c.fullscreen) { try { void document.exitFullscreen(); } catch { /* none */ } }
        return;
      }
      const stamp = now();
      if (kind !== "editable" && !e.ctrlKey && !e.altKey && !e.metaKey && (e.key === "g" || e.key === "G")) { lastG.current = stamp; return; }
      if (stamp - lastG.current < 1000 && /^[a-zA-Z]$/.test(e.key)) return;
      const inPlayer = e.target instanceof Element && e.target.closest(".ts-watch-stage") !== null;
      const a = watchKeyAction({ key: e.key, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, altKey: e.altKey, metaKey: e.metaKey, target: kind, inPlayer, fullscreen: c.fullscreen, pager: c.pager });
      // The app's navigation keys while the controls are hidden bring them back (player_screen_keys.dart:48-54: Enter, Select, Arrow Up, Arrow Down).
      if (e.key === "Enter" || e.key === "ArrowUp" || e.key === "ArrowDown") visRef.current.release();
      if (a === null) return;
      visRef.current.release(); // D179: a key press ends the hide-at-once after a full screen change (the controls then follow the usual rules)
      e.preventDefault();
      // A HELD key acts once (W2-1, the app's player_screen_keys.dart:47): only the seek keys repeat (their requests are limited by seekHeld) and the
      // volume arrows (the app has none; YouTube steps while held).
      if (e.repeat && a.kind !== "skip" && a.kind !== "volume") return;
      // W2-4: a repeat belongs to the player that saw the key's first press; a scene change mounts a new player and the hold ends there.
      if (!e.repeat) holdOwner = ownerRef.current;
      else if (holdOwner === null) holdOwner = ownerRef.current; // the page that held the key left (the slide): the hold goes on in the page that entered
      else if (holdOwner !== ownerRef.current) return;
      // Keys do not show the controls while the video plays (design 2.8): every poke inside is silent. (A paused video shows them anyway.)
      quiet.current = true;
      try {
        if (a.kind === "toggle") c.toggle(true);
        else if (a.kind === "mute") c.toggleMute();
        else if (a.kind === "skip") { const fwd = a.forward; const step = a.big ? (fwd ? c.skipForwardSec : c.skipBackSec) : WATCH_SKIP_SMALL_SEC; c.showSkip(fwd, step); /* the label shows in every phase, as the app's _skipWithIndicator does; the seek itself is passed on only when the video is ready (seekHeld) */ c.seekHeld(posRef.current + (fwd ? step : -step), e.repeat, (s) => c.skipTo(s, fwd)); }
        else if (a.kind === "next") { if (!e.repeat) c.goNext(); }          // a held key acts once: a repeat would start a new stream conversion each time
        else if (a.kind === "previous") { if (!e.repeat) c.goPrevious(); }
        else if (a.kind === "jump") { if (!e.repeat && c.durationSec !== null) c.seekTo(c.durationSec * a.percent / 100); } // digits, Home, End
        else if (a.kind === "fullscreen") c.toggleFullscreen();
        else if (a.kind === "theater") c.toggleTheater();
        else if (a.kind === "captions") captionsRef.current();
        else if (a.kind === "zoom") c.toggleZoom();
        else if (a.kind === "upnext") c.toggleUpNext();
        else if (a.kind === "frame") c.stepFrame(a.forward);
        else if (a.kind === "speed") c.stepSpeed(a.delta);
        else if (a.kind === "chapter") { if (!e.repeat) c.jumpChapter(a.forward); }
        else {
          const v = sound.view();
          if (v.muted && a.delta > 0) sound.setMuted(false);
          sound.setVolume(Math.round((v.volume + a.delta) * 100) / 100);
          c.flashText(volumeFlash(sound.view().volume));
        }
      } finally { quiet.current = false; }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [sound]);

  // ---- the stage's focus (design 2.14): on open and after every click on the video, so Space and the arrows work at once ----
  const stageEl = (): HTMLElement | null => {
    const root = rootRef.current;
    return root === null ? null : root.closest<HTMLElement>(".ts-watch-stage") ?? root.parentElement;
  };
  const focusStage = (): void => {
    const s = stageEl();
    if (s === null) return;
    // The ring shows only for KEYBOARD focus (design 2.14): a focus we give (on open, after a click) is marked quiet; the Tab key clears the mark.
    s.setAttribute("data-ts-quiet", "");
    try { s.focus({ preventScroll: true }); } catch { /* a stage that cannot take focus */ }
  };
  React.useEffect(() => {
    // Firefox draws its own "Pop out this video" toggle over the picture (W6): our controls are the only ones on the stage. (The page's own
    // picture-in-picture, design 2.13, is a later group with its own button; it takes this line out.)
    const v = stageEl()?.querySelector("video");
    if (v instanceof HTMLVideoElement) { v.disablePictureInPicture = true; if (props.pager !== true) { applyWatchVisitRate(v); applyWatchVisitLoop(v); loopWish.current = v.loop; } } // W2-6: the visit's speed on this scene's element
    if (props.pager !== true && hasCaptions && watchCaptionsDefault()) { try { getHandle()?.setCaptions(true); } catch { /* a stage that cannot show captions */ } } // Settings > Playback > Captions on: the first caption file, when the scene has one
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  React.useEffect(() => {
    const a = document.activeElement;
    // a text field (the plugin's search) keeps its focus; anything else yields to the stage
    if (a instanceof HTMLElement && (a.isContentEditable || a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.tagName === "SELECT")) return;
    focusStage();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- the pointer (design 2.1 to 2.3): over the STAGE, not only over this layer (the Feed pager draws its own parts beside it) ----
  React.useEffect(() => {
    const stage = stageEl();
    if (stage === null) return undefined;
    const onMove = (e: PointerEvent): void => {
      visRef.current.pointerMove(e.target instanceof Element && e.target.closest(CHROME_SELECTOR) !== null);
    };
    const onLeave = (): void => { visRef.current.pointerLeave(); };
    stage.addEventListener("pointermove", onMove);
    stage.addEventListener("pointerdown", onMove);
    stage.addEventListener("pointerleave", onLeave);
    return () => {
      stage.removeEventListener("pointermove", onMove);
      stage.removeEventListener("pointerdown", onMove);
      stage.removeEventListener("pointerleave", onLeave);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- hold = 2x (design 2.6): a press on the bare video held 0.5 s without moving; the release restores the rate and is not a click ----
  const endHoldRef = React.useRef<() => void>(() => undefined);
  const endHold = React.useCallback((): void => {
    const rec = holdRef.current;
    if (rec === null) return;
    if (rec.timer !== null) window.clearTimeout(rec.timer);
    holdRef.current = null;
    if (rec.before !== null) {
      const h = getHandle();
      if (h !== null && h.element !== null) h.element.playbackRate = rec.before;
      setFast(false);
      // the click that follows this release (if the pointer is still on the video) must not toggle; if none follows, the flag clears itself
      window.setTimeout(() => { heldRef.current = false; }, 60);
    }
  }, [getHandle]);
  endHoldRef.current = endHold;
  React.useEffect(() => {
    const onMove = (e: PointerEvent): void => {
      const rec = holdRef.current;
      if (leavingRef.current) return;
      if (rec !== null && rec.timer !== null && watchHoldMoved(e.clientX - rec.x, e.clientY - rec.y)) { window.clearTimeout(rec.timer); holdRef.current = null; }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", endHold);
    window.addEventListener("pointercancel", endHold);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", endHold);
      window.removeEventListener("pointercancel", endHold);
      endHold();
    };
  }, [endHold]);
  const onRootPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (leavingRef.current || e.target !== e.currentTarget || e.button !== 0 || phaseRef.current !== "playing") return;
    endHold();
    const rec = { timer: null as number | null, x: e.clientX, y: e.clientY, before: null as number | null };
    rec.timer = window.setTimeout(() => {
      rec.timer = null;
      const h = getHandle();
      if (leavingRef.current || h === null || h.element === null || phaseRef.current !== "playing") { holdRef.current = null; return; }
      rec.before = h.element.playbackRate;
      h.element.playbackRate = WATCH_HOLD_RATE;
      heldRef.current = true;
      setFast(true);
    }, WATCH_HOLD_MS);
    holdRef.current = rec;
  };

  const onRootClick = (e: React.MouseEvent<HTMLDivElement>): void => {
    // Only a click on the bare video (the layer itself; the idle parts let clicks through) plays or pauses;
    // every control handles its own. The first click acts AT ONCE; a second one within the double-click time undoes it and asks for full screen.
    if (leavingRef.current || e.target !== e.currentTarget) return;
    if (swallowClick.current) { swallowClick.current = false; return; } // this press closed the gear window / Up next panel: it only closes it
    const r = watchClickPlan(clickMem.current, { at: now(), endsHold: heldRef.current });
    clickMem.current = r.memory;
    focusStage();
    if (r.plan.kind === "toggle") toggle(true);
    else if (r.plan.kind === "double") {
      toggle(false);
      cancelFlash();
      toggleFullscreen();
    }
  };
  // Full screen (design 2.9): the wheel is the volume, 1 % a notch, with the text flash; elsewhere the page scrolls (the browser's).
  const onRootWheel = (e: React.WheelEvent<HTMLDivElement>): void => {
    if (leavingRef.current || !isFull || e.deltaY === 0) return;
    const v = sound.view();
    const d = e.deltaY < 0 ? WHEEL_VOLUME_STEP : -WHEEL_VOLUME_STEP;
    if (v.muted && d > 0) sound.setMuted(false);
    sound.setVolume(Math.round((v.volume + d) * 100) / 100);
    flashText(volumeFlash(sound.view().volume));
  };
  const onFocusCapture = (e: React.FocusEvent<HTMLDivElement>): void => {
    try { if ((e.target as HTMLElement).matches(":focus-visible")) vis.setKeyboardFocusInside(true); } catch { /* no :focus-visible */ }
  };
  const onBlurCapture = (e: React.FocusEvent<HTMLDivElement>): void => {
    const next = e.relatedTarget as Node | null;
    if (next === null || rootRef.current === null || !rootRef.current.contains(next)) vis.setKeyboardFocusInside(false);
  };

  // A stable function (not an inline arrow): the seek bar's buffered poll depends on it and must not be rebuilt on every render (W11).
  const getBufferedEndSec = React.useCallback((): number => { const h = getHandle(); return h !== null && h.bufferedEndSec !== undefined ? h.bufferedEndSec() : 0; }, [getHandle]);
  const total = durationSec !== null ? durationSec : 0;
  const shownSec = scrubSec !== null ? scrubSec : pos;
  const chapterName = props.chapterName !== undefined ? props.chapterName : watchChapterNameAt(markers, shownSec, durationSec); // P3: the chapter at the shown second
  const ended = phase === "ended";
  const timeText = remaining ? resolveText(text("playerRemaining", { time: formatClock(Math.max(0, total - shownSec)) })) : formatClock(shownSec);
  // The text flash (TextFlash.tsx: top center, 900 ms): one short line for a change the user cannot see (design 1.15, 2.7).
  const toggleAutoplay = (): void => {
    if (upNext === undefined) return;
    upNext.onToggleAutoplay();
    flashText(text(upNext.autoplay ? "playerAutoplayOff" : "playerAutoplayOn"));
    vis.poke();
  };

  // ---- the row folds when it is too narrow (rowFold.ts); the row and the time button are measured ----
  const inPager = props.pager === true;
  const hasAutoplay = upNext !== undefined && upNext.autoplayAvailable;
  const hasRowExtra = props.rowExtra !== undefined && props.rowExtra !== null && props.rowExtra !== false; // the cast button (piece 6): one more button that never folds
  const hasUpNextButton = isFull && !inPager && props.upNextPanel !== undefined;
  const hasChapter = chapterName !== undefined && chapterName !== null && chapterName !== "";
  const measureRow = React.useCallback((): void => {
    const row = rowRef.current;
    if (row === null || row.clientWidth <= 0) return;
    const t = row.querySelector<HTMLElement>(".ts-wc__time");
    // the time's two parts measure the same in one line or two (inline spans, or grid items shrunk to their content), so the answer does not flip with the stack
    const tn = t !== null ? t.querySelector<HTMLElement>(".ts-wc__time-now") : null;
    const tt = t !== null ? t.querySelector<HTMLElement>(".ts-wc__time-total") : null;
    // the leading space of " / total" is in the one-line width and collapses in the two-line form (a grid item), so the stack's own state is taken into account; the two-line padding is 4 px a side
    const spaceW = tt !== null ? Math.ceil(0.3 * (parseFloat(getComputedStyle(tt).fontSize) || 12)) : 0;
    const ttOne = tt !== null ? tt.offsetWidth + ((row.getAttribute("data-fold") ?? "").split(" ").includes("stack") ? spaceW : 0) : 0;
    const parts2 = tn !== null && tt !== null && tn.offsetWidth + tt.offsetWidth > 0 ? { one: tn.offsetWidth + ttOne + 16, two: Math.max(tn.offsetWidth, ttOne - spaceW) + 8 } : null;
    // MF8: the sound hint's own width (it stays measurable when folded: the CSS hides it out of the flow, see watch-controls.css)
    const hintEl = row.querySelector<HTMLElement>(".ts-wc-hint");
    const hintWidthNow = hintEl !== null ? Math.ceil(hintEl.getBoundingClientRect().width) : 0;
    const next = watchRowFold({ room: row.clientWidth, timeWidth: parts2 !== null ? parts2.one : t !== null ? t.offsetWidth : 0, timeStackedWidth: parts2 !== null ? parts2.two : undefined, sliderOpen, hintWidth: hintWidthNow, hasChapter, hasMini: false,
      hasTheater: !inPager && layout === "two", hasAutoplay: hasAutoplay && !inPager, hasCaptions, hasUpNext: hasUpNextButton, noSkipButtons: inPager, hasExtra: hasRowExtra });
    // A plain value, and only when it differs from what was last drawn: an updater function called after every render makes React queue a nested render
    // while an update is pending (the "Maximum update depth exceeded" loop).
    const prev = foldRef.current;
    if (prev.hint === next.hint && prev.chapter === next.chapter && prev.mini === next.mini && prev.theater === next.theater && prev.autoplay === next.autoplay
      && prev.captions === next.captions && prev.upnext === next.upnext && prev.skip === next.skip && prev.stack === next.stack) return;
    foldRef.current = next;
    setFold(next);
  }, [sliderOpen, hasChapter, hasAutoplay, hasCaptions, hasUpNextButton, hasRowExtra, inPager, layout]);
  React.useLayoutEffect(() => { measureRow(); });
  React.useEffect(() => {
    if (typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(() => measureRow());
    if (rowRef.current !== null) {
      ro.observe(rowRef.current);
      const t = rowRef.current.querySelector(".ts-wc__time");
      if (t !== null) ro.observe(t);
    }
    return () => ro.disconnect();
  }, [measureRow]);
  const foldedList = (["hint", "chapter", "mini", "theater", "autoplay", "captions", "upnext", "skip", "stack"] as const).filter((k) => fold[k]).join(" ");

  const toggleCaptions = (): void => {
    const h = getHandle();
    if (h === null) return;
    const next = !captionsOn;
    if (h.setCaptions(next)) { setCaptionIdx(next ? 0 : null); flashText(webText(next ? "webWatchFlashCaptionsOn" : "webWatchFlashCaptionsOff")); }
    vis.poke();
  };
  /** The gear window's Captions list: shows the file at `index` (null: Off). A file that cannot be loaded says so (the app's toast, `playerCaptionsFailed`) and the
   *  choice goes back to what worked. */
  const chooseCaption = (index: number | null): void => {
    const h = getHandle();
    if (h === null) return;
    if (h.setCaption === undefined) { if ((index !== null) !== captionsOn) toggleCaptions(); return; } // a stage with one file only
    const failed = (): void => {
      setCaptionIdx(h.captionIndex !== undefined ? h.captionIndex() : null);
      if (props.toasts !== undefined) props.toasts.show({ text: text("playerCaptionsFailed") }); else flashText(text("playerCaptionsFailed"));
    };
    if (h.setCaption(index, failed)) { setCaptionIdx(index); flashText(webText(index !== null ? "webWatchFlashCaptionsOn" : "webWatchFlashCaptionsOff")); }
    else failed();
    vis.poke();
  };
  /** E4: the gear window's Quality row: the stage's sources in the server's order (null: a stage without the stream handle, or fewer than two sources). */
  const qualityNow = (): { entries: ReadonlyArray<{ label: string; playable: boolean; failed: boolean }>; current: number; onPick: (i: number) => void } | null => {
    const h = getHandle();
    if (h === null || h.streams === undefined || h.streamIndex === undefined || h.chooseStream === undefined) return null;
    const list = h.streams();
    if (list.length < 2) return null;
    const failed = new Set<number>(h.failedStreams !== undefined ? h.failedStreams() : []);
    return {
      entries: list.map((c, i) => ({ label: [c.label, c.mime].find((v) => typeof v === "string" && v.trim() !== "") ??resolveText(text("playerSettingsQuality")) + " " + (i + 1), playable: c.playable !== false, failed: failed.has(i) })),
      current: h.streamIndex(),
      onPick: (i) => { const g = getHandle(); if (g !== null && g.chooseStream !== undefined) g.chooseStream(i); vis.poke(); },
    };
  };
  captionsRef.current = (): void => { if (hasCaptions) toggleCaptions(); }; // the C key: nothing without caption files; with some, the first file on / the shown one off
  /** The scene's caption files for the window's list: the stage's own; a stage that does not list them gives one file named by the page's language code. */
  const captionFilesNow = (): ReadonlyArray<{ readonly language: string; readonly type: string }> => {
    const h = getHandle();
    const files = h !== null && h.captionFiles !== undefined ? h.captionFiles() : [];
    return files.length > 0 ? files : [{ language: props.captionLanguage ?? "", type: "" }];
  };

  return (
    <div ref={rootRef} className={"ts-watch-controls-slot ts-wc" + (shown ? " is-shown" : " is-hidden") + (scrubSec !== null ? " is-scrubbing" : "")
      + (!shown ? " is-idle" : "") + (instant ? " is-instant" : "") + (isFull ? " is-full" : "")} data-component="C-WATCH-CONTROLS" data-testid="watch-controls" data-shown={shown ? "true" : "false"}
      onPointerDown={onRootPointerDown} onClick={onRootClick} onWheel={onRootWheel}
      onFocusCapture={onFocusCapture} onBlurCapture={onBlurCapture}>
      {isFull && props.topBar !== undefined && !inPager ? props.topBar : null}
      <ReelsSeekFeedback seek={leaving ? null : skipFb} rtl={typeof document !== "undefined" && document.dir === "rtl"} />
      {isFull && props.toasts !== undefined ? <ScreenToast host={props.toasts} /> : null}
      <ReelsFlash flash={flash === null ? null : flash.glyph} serial={flash === null ? undefined : flash.serial} />
      {/* The only things in the middle of the picture: one disc before the first play of a video that did not start, and at the end. */}
      {(phase === "paused" && !hasPlayed) || ended ? (
        <div className="ts-wc__center ts-wc__fade">
          <Pressable className="ts-wc__disc" ariaLabel={ended ? text("playerPlayAgain") : text("playerPlay")} attrs={{ "data-testid": "watch-disc" }}
            onPress={() => toggle(false)}>
            <span className={"ts-icon ts-icon--" + (ended ? "restart" : "play")} aria-hidden="true" />
          </Pressable>
        </div>
      ) : null}
      <WatchTextFlash flash={textFlash} />
      {/* the 2x badge while a hold runs (the app's "2x" label, C-R09's look) */}
      <div className={"ts-reel-speed" + (fast ? " is-shown" : "")} role="status" data-component="C-R09" data-testid="watch-hold-badge">
        {fast ? resolveText(text("reelsSpeedLabel")) : ""}
      </div>
      <div className="ts-wc__panel">
        <div ref={rowRef} className="ts-wc__row" data-testid="watch-row-controls" data-fold={foldedList === "" ? undefined : foldedList}>
          {/* Previous is always enabled (restart or the scene before); Next only when Up next has a first scene (player_stage_controls.dart:90-127). */}
          {inPager ? null : <Btn icon="w-skip-previous" label={text("playerPrevious")} circle="transport" testId="watch-previous" onPress={goPrevious} />}
          {/* Loading: the button waits (disabled) and the ring in the stage speaks for it; it never leaves the row, so nothing jumps. */}
          <Btn icon={ended ? "restart" : running ? "pause" : "play"} circle="play" testId="watch-play" disabled={phase === "loading"}
            label={ended ? text("playerPlayAgain") : running ? text("playerPause") : text("playerPlay")} onPress={() => toggle(false)} />
          {inPager ? null : <Btn icon="w-skip-next" label={text("playerNext")} circle="transport" disabled={upNext === undefined || !(upNext.hasNext || upNext.canQueue === true)} testId="watch-next" onPress={goNext} />}
          <div className="ts-wc-volume" data-testid="watch-volume" onMouseEnter={() => setSliderOpen(true)} onMouseLeave={() => setSliderOpen(false)}
            onFocus={() => setSliderOpen(true)} onBlur={() => setSliderOpen(false)}>
            {/* The shared sound control (src/ui/SoundControl.tsx, layout "inline"): the button, three icons, the slider 0..100 % (0 mutes), the wheel. */}
            <SoundControl layout="inline" testIds={{ button: "watch-mute" }} buttonClassName="ts-wc-btn ts-wc-btn--plain"
              pressed={soundView.muted} muted={soundView.muted} level={soundView.volume} audible={soundView.unlocked && !soundView.blocked}
              onToggleMute={toggleMute} onLevel={onLevel} />
          </div>
          <Pressable className="ts-wc__time" attrs={{ "data-testid": "watch-time" }}
            ariaLabel={text("playerPositionOf", { position: formatClock(shownSec), duration: formatClock(total) })}
            onPress={() => setRemaining((r) => !r)}>
            <span><span className="ts-wc__time-now">{timeText}</span><span className="ts-wc__time-total">{" / " + formatClock(total)}</span></span>
          </Pressable>
          {hasChapter ? <span className="ts-wc__chapter" data-testid="watch-chapter">{"· " + chapterName + " ›"}</span> : null}
          <span className="ts-wc__spacer" />
          {hasAutoplay && !inPager && upNext !== undefined ? <AutoplaySwitch on={upNext.autoplay} onToggle={toggleAutoplay} /> : null}
          {hasCaptions ? (
            <Btn icon={captionsOn ? "w-closed-caption" : "w-closed-caption-off"} label={text("playerCaptions")} toggled={captionsOn}
              testId="watch-captions" onPress={toggleCaptions} />
          ) : null}
          {/* Full screen only: the Up next panel (N); the page's own list is out of sight there. */}
          {isFull && !inPager && props.upNextPanel !== undefined ? (
            <Btn icon="w-queue" label={text("playerUpNext")} expanded={upOpen} testId="watch-upnext" onPress={toggleUpNext} />
          ) : null}
          {props.rowExtra}
          {/* The settings window (P7, GearWindow.tsx) opens above this button. */}
          <Btn icon="w-settings" label={text("playerSettings")} expanded={gearOpen} testId="watch-settings" onPress={toggleGear} />
          {/* Theater: the two-column form only; the mini player button is not drawn until the mini player exists (P9). */}
          {inPager || layout !== "two" ? null : (
            <Btn icon="w-theater" label={props.theater !== undefined && props.theater.on ? webText("webWatchDefaultView") : webText("webWatchTheater")}
              toggled={props.theater !== undefined ? props.theater.on : undefined} disabled={props.theater === undefined} testId="watch-theater" onPress={toggleTheater} />
          )}
          {/* Full screen: the glyph flips to "exit full screen" while on. */}
          <Btn icon={isFull ? "w-fullscreen-exit" : "w-fullscreen"} label={isFull ? text("playerExitFullscreen") : text("playerFullscreen")} testId="watch-fullscreen" onPress={toggleFullscreen} />
        </div>
      </div>
      {gearOpen ? (
        <React.Suspense fallback={null}>
          <LazyGearWindow layer={rootRef.current} anchor={gearButton()} full={isFull}
            speed={rate} onSpeed={applyRate} loop={loop} onLoop={applyLoop} fill={fill} onFill={toggleZoom}
            quality={qualityNow()}
            captions={hasCaptions ? { files: captionFilesNow(), current: captionIdx, onSet: chooseCaption } : null}
            autoplay={fold.autoplay && hasAutoplay && !inPager && upNext !== undefined ? { on: upNext.autoplay, onToggle: toggleAutoplay } : null}
            theater={fold.theater && theaterAvailable && props.theater !== undefined ? { on: props.theater.on, onToggle: toggleTheater } : null}
            onClose={() => closeOverlays("opener")} />
        </React.Suspense>
      ) : null}
      {upOpen && isFull && props.upNextPanel !== undefined ? (
        <React.Suspense fallback={null}>
          <LazyUpNextPanel onClose={() => closeOverlays("opener")}>{props.upNextPanel}</LazyUpNextPanel>
        </React.Suspense>
      ) : null}
      <WatchSeekBar ready={isReady()} durationSec={durationSec} positionSec={shownSec} controlsShown={shown} markers={markers} sprite={sprite}
        getBufferedEndSec={getBufferedEndSec}
        onScrubStart={() => { if (isReady()) setScrubSec(pos); }}
        onScrub={(s) => { if (isReady()) setScrubSec(s); }}
        onScrubEnd={(s, commit) => { setScrubSec(null); if (commit) seekTo(s); }}
        onSeek={(s, repeat) => seekHeld(s, repeat === true, seekTo)} />
    </div>
  );
}
