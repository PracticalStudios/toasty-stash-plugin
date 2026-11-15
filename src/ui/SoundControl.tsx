// The shared sound control [desktop]: the sound button with a level slider. Reels (layout "drop": the button's disc grows downward into
// ONE capsule with a vertical slider, see src/ui/sound/sound.css and REELS-STAGE-SOUND-DESIGN.md B) and the watch page (layout "inline": the slider opens beside the button) draw this one
// component. It draws and calls back; it knows no store and no player. The rules are the pure functions of soundLevel.ts.
//  - The button mutes / unmutes and keeps the level; the icon shows the HEARD level (off, down below 50 %, up).
//  - The slider runs 0..1 in steps of 0.05; 0 mutes (the stored level is kept); a muted control stands at 0.
//  - Opens by mouse / pen hover or keyboard focus (focus-visible), stays for a drag, closes 300 ms after the pointer left.
//  - The wheel over the control changes the level (one notch = one step) and never pages: a direct, non-passive listener that
//    stops the event before it reaches the pager's listener on an ancestor.
//  - onLevel(next, "live") on every new value (heard at once, no save); onLevel(next, "commit") once: on release of a drag, or 400 ms
//    after the last key / wheel step, or at once on blur, unmount, hidden tab and before a mute toggle.
import * as React from "react";
import type { SoundControlProps } from "./props";
import { Pressable, classes } from "./Pressable";
import { Tooltip } from "./Tooltip";
import { Slider } from "./Slider";
import { text, webText } from "./text";
import {
  SOUND_CLOSE_DELAY_MS, SOUND_COMMIT_DELAY_MS, choiceAfterSteps, choiceAtSlider, heardLevel, levelText, soundControlOpen,
  SOUND_LEVEL_STEP, snapLevel, soundIconOf, wheelLevelSteps,
} from "./soundLevel";
import type { SoundChoice } from "./soundLevel";

export function SoundControl(props: SoundControlProps): React.ReactElement {
  const { layout, muted, level, audible, suppressOpen = false, buttonClassName, className, componentId, tooltip = false, pressed,
    testIds, pin, pinOpen = false, onToggleMute } = props;
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const [hovered, setHovered] = React.useState(false);
  const [focusVisibleInside, setFocusVisibleInside] = React.useState(false);
  const [dragging, setDragging] = React.useState(false);
  const [trackFocus, setTrackFocus] = React.useState(false); // the keyboard focus is on the track (the capsule gets the ring)
  const [lingering, setLingering] = React.useState(false);
  const [pending, setPendingState] = React.useState<SoundChoice | null>(null);
  const pendingRef = React.useRef<SoundChoice | null>(null);
  const dragRef = React.useRef(false);
  const dragBaseRef = React.useRef<SoundChoice | null>(null);
  const liveInDragRef = React.useRef(false);
  const closeTimer = React.useRef<number | null>(null);
  const commitTimer = React.useRef<number | null>(null);
  const carryRef = React.useRef(0);

  // [desktop] Reels' capsule (layout "drop") does not open while the page's sound is not audible (locked or refused): a crossed speaker that does
  // not open, and no drawn level over a stored one (design REELS-STAGE-SOUND-DESIGN B3). The watch page (inline) keeps its own rule.
  const capsule = layout === "drop" || layout === "column"; // Reels' two forms: one capsule that grows out of its own disc
  const suppressedNow = capsule ? suppressOpen || !audible : suppressOpen;
  const propsChoice: SoundChoice = { muted, volume: level };
  const latest = React.useRef({ propsChoice, audible, suppressed: suppressedNow, onLevel: props.onLevel, onPointerDone: props.onPointerDone });
  latest.current = { propsChoice, audible, suppressed: suppressedNow, onLevel: props.onLevel, onPointerDone: props.onPointerDone };

  const setPending = (c: SoundChoice | null): void => { pendingRef.current = c; setPendingState(c); };
  const choiceNow = (): SoundChoice => (pendingRef.current !== null ? pendingRef.current : latest.current.propsChoice);

  const flushCommit = (): void => {
    if (commitTimer.current === null) return;
    window.clearTimeout(commitTimer.current);
    commitTimer.current = null;
    const c = pendingRef.current;
    if (c !== null) { setPending(null); latest.current.onLevel(c, "commit"); }
  };
  const scheduleCommit = (): void => {
    if (commitTimer.current !== null) window.clearTimeout(commitTimer.current);
    commitTimer.current = window.setTimeout(() => { flushCommit(); }, SOUND_COMMIT_DELAY_MS); // the id stays set until it runs: flushCommit needs it
  };
  const sendLive = (next: SoundChoice): void => {
    setPending(next);
    if (dragRef.current) liveInDragRef.current = true;
    latest.current.onLevel(next, "live");
  };

  // ---- the wheel: a direct listener, not React's (React handles events at the root, after the pager's listener) ----
  React.useEffect(() => {
    const el = rootRef.current;
    if (el === null) return undefined;
    const onWheel = (e: WheelEvent): void => {
      if (e.ctrlKey) return; // zoom: the browser's
      e.preventDefault();
      e.stopPropagation();
      const l = latest.current;
      if (!l.audible || l.suppressed) return;
      const r = wheelLevelSteps(carryRef.current, e);
      carryRef.current = r.carryPx;
      if (r.steps === 0) return;
      const next = choiceAfterSteps(choiceNow(), l.audible, r.steps);
      sendLive(next);
      scheduleCommit();
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // a pending commit goes out when the tab hides and when the control goes away
  React.useEffect(() => {
    const onHide = (): void => { if (document.visibilityState === "hidden") flushCommit(); };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      flushCommit();
      if (commitTimer.current !== null) window.clearTimeout(commitTimer.current);
      if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const open = pinOpen || soundControlOpen({ hovered, focusVisibleInside, dragging, lingering, suppressed: suppressedNow });
  const shownChoice = pending !== null ? pending : propsChoice;
  const heard = heardLevel(shownChoice, audible || pending !== null);
  const icon = soundIconOf(heard);
  const hot = hovered || dragging || pin === "hover" || pin === "pressed"; // the ground while the pointer is on the control or a drag runs
  const label = heard === 0 ? text("reelsUnmute") : text("reelsMute");

  const onPointerEnter = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.pointerType !== "mouse" && e.pointerType !== "pen") return;
    if (closeTimer.current !== null) { window.clearTimeout(closeTimer.current); closeTimer.current = null; }
    setLingering(false);
    setHovered(true);
  };
  const onPointerLeave = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.pointerType !== "mouse" && e.pointerType !== "pen") return;
    carryRef.current = 0;
    setHovered(false);
    setLingering(true);
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => { closeTimer.current = null; setLingering(false); }, SOUND_CLOSE_DELAY_MS);
  };
  const onFocusCapture = (e: React.FocusEvent<HTMLDivElement>): void => {
    if (dragRef.current) return; // the slider takes focus by script on a mouse press: that is not keyboard focus (no ring, no focus-open)
    try {
      if ((e.target as HTMLElement).matches(":focus-visible")) {
        setFocusVisibleInside(true);
        if ((e.target as HTMLElement).getAttribute("role") === "slider") setTrackFocus(true);
      }
    } catch { /* no :focus-visible */ }
  };
  const onBlurCapture = (e: React.FocusEvent<HTMLDivElement>): void => {
    if ((e.target as HTMLElement).getAttribute("role") === "slider") setTrackFocus(false);
    const next = e.relatedTarget as Node | null;
    if (next !== null && rootRef.current !== null && rootRef.current.contains(next)) return;
    setFocusVisibleInside(false);
    flushCommit();
  };
  const onPointerDownCapture = (e: React.PointerEvent<HTMLDivElement>): void => {
    const t = e.target as Element | null;
    if (t === null || typeof t.closest !== "function" || t.closest("[role=\"slider\"]") === null) return;
    dragRef.current = true;
    liveInDragRef.current = false;
    flushCommit();
    dragBaseRef.current = choiceNow();
    setDragging(true);
  };
  const endDrag = (): void => { dragRef.current = false; dragBaseRef.current = null; liveInDragRef.current = false; setDragging(false); };
  const onPointerUp = (): void => {
    if (!dragRef.current) return;
    endDrag();
    latest.current.onPointerDone?.();
  };
  const onPointerCancel = (): void => {
    if (!dragRef.current) return;
    const c = pendingRef.current;
    const sent = liveInDragRef.current;
    endDrag();
    if (sent && c !== null) { setPending(null); latest.current.onLevel(c, "commit"); }
    latest.current.onPointerDone?.();
  };

  // A key step (no drag) is counted from the stored level, not from the 0 the slider shows while the sound is locked.
  const stepFromSlider = (base: SoundChoice, v: number): SoundChoice => {
    const shown = heardLevel(shownChoice, latest.current.audible || pendingRef.current !== null);
    return choiceAfterSteps(base, latest.current.audible, Math.round((snapLevel(v) - shown) / SOUND_LEVEL_STEP));
  };
  const onSliderInput = (v: number): void => {
    if (!(dragRef.current && dragBaseRef.current !== null)) { sendLive(stepFromSlider(choiceNow(), v)); return; }
    sendLive(choiceAtSlider(dragBaseRef.current, v));
  };
  const onSliderChange = (v: number): void => {
    if (dragRef.current) {
      const base = dragBaseRef.current !== null ? dragBaseRef.current : choiceNow();
      liveInDragRef.current = false;
      if (commitTimer.current !== null) { window.clearTimeout(commitTimer.current); commitTimer.current = null; }
      setPending(null);
      latest.current.onLevel(choiceAtSlider(base, v), "commit");
      return;
    }
    if (pendingRef.current === null) sendLive(stepFromSlider(choiceNow(), v)); // a step that came without an input
    scheduleCommit();
  };

  const button = (
    <Pressable className={buttonClassName} componentId={componentId} ariaLabel={label} ariaPressed={pressed} pin={pin}
      attrs={{ "data-testid": testIds?.button }}
      onPress={(info) => { flushCommit(); onToggleMute(); if (info.source === "pointer") latest.current.onPointerDone?.(); }}>
      <span className={"ts-icon ts-icon--" + icon} aria-hidden="true" />
    </Pressable>
  );

  return (
    <div ref={rootRef} className={classes("ts-sound", "ts-sound--" + layout, open && "is-open", capsule && hot && "is-hot", capsule && suppressedNow && "is-locked", capsule && trackFocus && "is-track-focus", className)} data-open={open ? "true" : "false"}
      data-testid={testIds?.root}
      onPointerEnter={onPointerEnter} onPointerLeave={onPointerLeave} onFocusCapture={onFocusCapture} onBlurCapture={onBlurCapture}
      onPointerDownCapture={onPointerDownCapture} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel}>
      {tooltip ? <Tooltip text={label}>{button}</Tooltip> : button}
      <div className="ts-sound__drop"><div className="ts-sound__panel">
        <Slider label={webText("webWatchVolume")} value={heard} min={0} max={1} step={0.05} valueText={levelText(heard)}
          orientation={layout === "drop" ? "vertical" : "horizontal"} tabStop={!(capsule && suppressedNow)}
          onInput={onSliderInput} onChange={onSliderChange} />
      </div></div>
    </div>
  );
}
