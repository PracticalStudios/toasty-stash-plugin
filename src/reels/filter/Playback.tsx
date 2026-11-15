/**
 * RL-15 Playback.tsx: the Playback section at the end of the Reels Filter window's main view (C-RF23 the heading, C-RF24 the
 * Loop and Auto-advance switch rows). App: lib/features/reels/ui/reels_filter_window.dart :600-617 (ReelsWindowSection
 * l.reelsPlayback, then two ReelsWindowSwitch rows). The rows are RL-11's (ReelsWindowSwitch and reelsPlaybackSwitches in
 * src/reels/SortWindow.tsx); this file only puts the heading and the two rows together and wires the taps:
 *  - Loop: a tap sends ReelsToggleLoop (the Reels machine stores it; Settings sets the same value).
 *  - Auto-advance: reads on only while Auto-advance is saved on AND Loop is off; with Loop on it is disabled, reads off and its
 *    sub line says "Only while Loop is off" (reelsPlaybackSwitches). A tap sends ReelsToggleAutoAdvance.
 * The multi-finger tap guard of the app (`g.guard`, RF-062) is touch only and not built.
 */
import * as React from "react";
import type { PinnedState, ReelsFilterSlotContext, ReelsFilterSlots } from "../../ui/props";
import { resolveText, text } from "../../ui/text";
import { ReelsWindowSwitch, reelsPlaybackSwitches } from "../SortWindow";

/** Gallery only: forced hover / focus looks of the two rows. */
export interface ReelsPlaybackPins {
  readonly loop?: PinnedState;
  readonly autoAdvance?: PinnedState;
}

export interface ReelsPlaybackProps {
  readonly loop: boolean;
  readonly autoAdvance: boolean;
  readonly onToggleLoop: () => void;
  readonly onToggleAutoAdvance: () => void;
  readonly pins?: ReelsPlaybackPins;
}

/** C-RF23 and C-RF24: the heading "Playback" and the two switch rows. */
export function ReelsPlayback(props: ReelsPlaybackProps): React.ReactElement {
  const { loop, autoAdvance, onToggleLoop, onToggleAutoAdvance, pins } = props;
  const rows = reelsPlaybackSwitches(loop, autoAdvance);
  return (
    <>
      <div className="ts-window-section" data-component="C-RF23">
        <h3 className="ts-window-section__label">{resolveText(text("reelsPlayback"))}</h3>
      </div>
      <div data-component="C-RF24">
        <ReelsWindowSwitch label={rows.loop.label} sub={rows.loop.sub} value={rows.loop.value} enabled={rows.loop.enabled}
          pin={pins?.loop} onToggle={onToggleLoop} />
        <ReelsWindowSwitch label={rows.autoAdvance.label} sub={rows.autoAdvance.sub} value={rows.autoAdvance.value}
          enabled={rows.autoAdvance.enabled} pin={pins?.autoAdvance} onToggle={onToggleAutoAdvance} />
      </div>
    </>
  );
}

/** The slot for ReelsFilterSlots.playback: the machine's loop and auto-advance values, the two toggle intents. */
export const reelsPlaybackSlot: NonNullable<ReelsFilterSlots["playback"]> = (ctx: ReelsFilterSlotContext) => (
  <ReelsPlayback loop={ctx.state.loop} autoAdvance={ctx.state.autoAdvance}
    onToggleLoop={() => ctx.dispatch({ type: "ReelsToggleLoop" })}
    onToggleAutoAdvance={() => ctx.dispatch({ type: "ReelsToggleAutoAdvance" })} />
);
