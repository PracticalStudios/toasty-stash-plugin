/**
 * RL-07 SeekFeedback.tsx: the double-click seek feedback (C-R12; app: reels_seek_feedback.dart ReelsSeekFeedbackLayer 61-,
 * player_seek_feedback.dart DoubleTapSeekOverlay 82-). A label "+10" / "-10" (the app's strings `playerSeekForwardLabel` /
 * `playerSeekBackLabel`) with chevrons, centred in the tapped third of the video; the count adds up on the same side
 * (+20, +30), a side change restarts it, it hides 800 ms after the last double click. The count and the 800 ms belong to
 * the caller (gestureMath.ts nextSeekCount, SEEK_HIDE_MS; Gestures.tsx runs the timer): this draws `seek` and fades it.
 * It takes no touches (the CSS: pointer-events none). The forward side is the inline END side, so under right-to-left text
 * it stands on the left, and its chevrons point left (the app: `atEnd = forward != rtl`).
 * Text size: the label is capped at 1.5 x of its size (the CSS `min()`): 200 % text does not grow it further.
 */
import * as React from "react";
import { resolveText, text } from "../ui/text";

export interface ReelsSeekFeedbackProps {
  readonly seek: { readonly forward: boolean; readonly seconds: number } | null;
  /** Right-to-left text: the chevrons point the other way (the side itself follows the inline direction in the CSS). */
  readonly rtl?: boolean;
}

function labelOf(forward: boolean, seconds: number): string {
  return resolveText(forward ? text("playerSeekForwardLabel", { seconds }) : text("playerSeekBackLabel", { seconds }));
}

export function ReelsSeekFeedback(props: ReelsSeekFeedbackProps): React.ReactElement {
  const { seek, rtl } = props;
  // The last count of each side (the zone's text) and a run number: every double click is one run, so the number's pop
  // and the chevrons' slide start again (the app keys the animation on the count: player_seek_feedback.dart didUpdateWidget).
  const last = React.useRef<{ forward: number | null; back: number | null }>({ forward: null, back: null });
  const run = React.useRef<{ seek: typeof seek; n: number }>({ seek: null, n: 0 });
  if (seek !== null) last.current = { ...last.current, [seek.forward ? "forward" : "back"]: seek.seconds };
  if (seek !== run.current.seek) {
    run.current = { seek, n: run.current.n + (seek !== null ? 1 : 0) };
  }
  const zone = (forward: boolean): React.ReactElement => {
    const seconds = forward ? last.current.forward : last.current.back;
    const shown = seek !== null && seek.forward === forward;
    const pointsRight = forward !== (rtl === true);
    const chevron = "ts-icon ts-icon--chevron-" + (pointsRight ? "right" : "left");
    const chevs = [0, 1, 2].map((i) => (
      <span key={i} className="ts-reel-seek__chev" style={{ ["--i" as string]: String(i) } as React.CSSProperties}>
        <span className={chevron} aria-hidden="true" />
      </span>
    ));
    const number = <span className="ts-reel-seek__num">{seconds === null ? "" : labelOf(forward, seconds)}</span>;
    return (
      <div className={"ts-reel-seek ts-reel-seek--" + (forward ? "forward" : "back") + (pointsRight ? "" : " ts-reel-seek--points-left")
        + (shown ? " is-shown" : "")}
        data-component="C-R12" aria-hidden="true">
        {seconds === null || !shown ? null : (
          // one body per run: its number and chevrons start their animations again
          <div className="ts-reel-seek__body" key={run.current.n}>
            {pointsRight ? <React.Fragment>{number}<span className="ts-reel-seek__chevrons">{chevs}</span></React.Fragment>
              : <React.Fragment><span className="ts-reel-seek__chevrons">{chevs.slice().reverse()}</span>{number}</React.Fragment>}
          </div>
        )}
      </div>
    );
  };
  return <React.Fragment>{zone(false)}{zone(true)}</React.Fragment>;
}
