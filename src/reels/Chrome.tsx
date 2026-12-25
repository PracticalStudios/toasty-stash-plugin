// RL-06 Chrome.tsx: the Reels chrome of the PHONE FORM (design 3 decision 7b: the app's controls over the stage, in the fixed 9:16 phone column;
// the desktop form has no chrome layer, its buttons stand in the column, Rail.tsx). ReelsChrome holds the chrome layer (C-R03; motion round 1:
// it no longer fades as one: the app fades the top row and leaves the scrub bar, so each part carries its own fade,
// `visible` false = faded and inert), the top row (C-R05), the sound control with the sound-blocked hint (C-R06,
// C-W04; [desktop] the button with a level slider in a pill that drops under it: src/ui/SoundControl.tsx), the Sort by pill (C-R07), the
// Filter pill (C-R08) and, at the bottom end, the Scene info and Like discs. ReelsNotices holds the 2x label (C-R09) and the Filled / Fitted
// note (C-R10): the screen draws them on the settled page's own frame. The top gradient (C-R04, the app's, phone form only) and the bottom
// gradient and the title lie in each frame, so they never tint the wall (InfoRow.tsx).
// The `info` and `scrub` slots stay for the component gallery's specimens.
// Draws and calls back only: it starts no timer. The state machine decides `visible` (reelsChromeVisible).
import * as React from "react";
import type { PinnedState, ReelsChromeProps, ReelsNoticesProps } from "../ui/props";
import { SoundControl } from "../ui/SoundControl";
import { Icon } from "../ui/Icon";
import { LikeButton } from "../ui/LikeButton";
import { SaveButton } from "../ui/SaveButton";
import type { SaveSlot } from "../ui/props";
import { Pressable, classes } from "../ui/Pressable";
import { resolveText, text } from "../ui/text";
import { RAIL_INFO_BUTTON_ID } from "./Rail";
import { reelsSortA11yText } from "./SortWindow";

/** The chrome's props (ReelsChromeProps, src/ui/props.ts) plus the slots and the gallery-only pin of this piece. */
export interface ReelsChromeFrameProps extends ReelsChromeProps {
  /** The bubbles hid by themselves (autoHide.ts): the top row and the phone discs fade out and take no pointer; not inert. */
  readonly idle?: boolean;
  /** The title block (RL-08, C-R15): the screen draws it in each frame; only the gallery's specimens pass it here. */
  readonly info?: React.ReactNode;
  /** The scrub bar (RL-08, C-R18): gallery specimens only: the screen draws the scrub bar itself (index.tsx, ScrubBar.tsx). */
  readonly scrub?: React.ReactNode;
  /** The Close button of the full-screen pager (C-W05, another piece): drawn at the top row's end when `pager` is true. */
  readonly closeSlot?: React.ReactNode;
  /** Gallery and tests only: holds one control in a pinned state (hover, focus or pressed). */
  readonly pin?: { readonly control: "mute" | "sort" | "filter"; readonly state: PinnedState };
  /** The phone form's two discs at the bottom end of the phone column (design 3 decision 7b): Scene info and Like, in the app's media pill look.
   *  The desktop form has no chrome layer: its buttons stand in the column (Rail.tsx). */
  /** Full screen (owner 2026-11-17): the phone form's third disc, first of the row. Absent: no disc (a browser without full screen). */
  readonly fullscreen?: { readonly on: boolean; readonly onToggle: () => void };
  readonly phoneActions?: {
    readonly disabled: boolean;
    readonly liked: boolean;
    readonly infoOpen: boolean;
    readonly onInfo: () => void;
    readonly onLike: (liked: boolean) => void;
    /** P5c: the Save button, left of Like on the phone-width form. Absent = not drawn. */
    readonly save?: SaveSlot | null;
  };
}

/** The 2x label and the Filled / Fitted note (ReelsNoticesProps, src/ui/props.ts). */
/** `still`: gallery and tests only; draws the note in its shown look without the 1.1 s run (the prototype's "shown"). */
export type ReelsNoticesFrameProps = ReelsNoticesProps & { readonly still?: boolean };

/** The fade layer with the chrome over the video. `visible` false: faded out and inert (not reachable by Tab or click). */
export function ReelsChrome(props: ReelsChromeFrameProps): React.ReactElement {
  const { visible, muted, soundBlocked, sortName, sortDirection, filterLabel, filterDot, pager,
    onToggleMute, onOpenSort, onOpenFilter, info, scrub, closeSlot, pin, idle = false, level = 1, soundAudible = true,
    onSetSound, onSoundPointerDone, phoneActions, fullscreen } = props;
  const faded = !visible || idle;
  const sortAnchor = React.useRef<HTMLSpanElement>(null);
  const filterAnchor = React.useRef<HTMLSpanElement>(null);
  const sortShown = typeof sortName === "string" ? sortName : resolveText(sortName);
  const filterShown = typeof filterLabel === "string" ? filterLabel : resolveText(filterLabel);
  const pinOf = (control: "mute" | "sort" | "filter"): PinnedState | undefined =>
    pin && pin.control === control ? pin.state : undefined;
  // React 17 types have no `inert`; the attribute is passed through as it is.
  const inertAttrs: Record<string, string> = visible ? {} : { inert: "" };
  return (
    <div className="ts-reel-chrome" data-component="C-R03">
      <div className={classes("ts-reel-top", "ts-reel-fade", faded && "is-faded")} data-component="C-R05" {...inertAttrs}>
        <div className="ts-reel-top__start">
          <div className={classes("ts-reel-mute", soundBlocked && "is-open")} data-component="C-R06">
            {/* [desktop] The sound button with its level slider (SoundControl, layout "drop"). No tooltip: the kit draws it under the button, where the pill opens. */}
            <SoundControl layout="drop" componentId="C-R06" buttonClassName="ts-icon-btn ts-icon-btn--on-media" muted={muted}
              level={level} audible={soundAudible} suppressOpen={soundBlocked} pin={pinOf("mute")} pinOpen={pinOf("mute") === "hover"}
              onToggleMute={() => onToggleMute()} onLevel={(c, phase) => onSetSound?.(c, phase)} onPointerDone={onSoundPointerDone} />
          </div>
        </div>
        {pager ? (closeSlot ? <div className="ts-reel-top__end">{closeSlot}</div> : null) : (
          <div className="ts-reel-top__end">
            <span ref={sortAnchor} className="ts-reel-pill-host">
              <Pressable className="ts-reel-pill" componentId="C-R07" pin={pinOf("sort")}
                ariaLabel={reelsSortA11yText(sortShown, sortDirection)}
                onPress={() => { if (sortAnchor.current) onOpenSort(sortAnchor.current); }}>
                <span className="ts-reel-pill__face">
                  <span className="ts-reel-pill__icon"><Icon name="sort" size="sm" /></span>
                  <span className="ts-reel-pill__label">{resolveText(text("reelsSortBy"))}</span>
                  <span className="ts-reel-pill__drop"><Icon name="expand-more" size="sm" /></span>
                </span>
              </Pressable>
            </span>
            <span ref={filterAnchor} className="ts-reel-pill-host">
              <Pressable className="ts-reel-pill" componentId="C-R08" pin={pinOf("filter")}
                onPress={() => { if (filterAnchor.current) onOpenFilter(filterAnchor.current); }}>
                <span className="ts-reel-pill__face">
                  <span className="ts-reel-pill__icon"><Icon name="tune" size="sm" /></span>
                  <span className="ts-reel-pill__label">{filterShown}</span>
                  <span className="ts-reel-pill__drop"><Icon name="expand-more" size="sm" /></span>
                  {filterDot ? <span className="ts-reel-pill__dot" aria-hidden="true" /> : null}
                </span>
              </Pressable>
            </span>
          </div>
        )}
      </div>
      {phoneActions !== undefined ? (
        <div className={classes("ts-reel-phone-act", "ts-reel-fade", faded && "is-faded")} {...inertAttrs}>
          {fullscreen !== undefined ? (
            <Pressable className="ts-icon-btn ts-icon-btn--on-media" ariaLabel={fullscreen.on ? text("playerExitFullscreen") : text("playerFullscreen")}
              attrs={{ id: "ts-reel-phone-fullscreen", "data-testid": "reels-fullscreen" }} onPress={() => fullscreen.onToggle()}>
              <span className={"ts-icon ts-icon--" + (fullscreen.on ? "w-fullscreen-exit" : "w-fullscreen")} aria-hidden="true" />
            </Pressable>
          ) : null}
          {/* The kit's icon button cannot carry aria-expanded: same classes and tooltip, drawn here (as Rail.tsx does for the column). */}
            <Pressable className="ts-icon-btn ts-icon-btn--on-media" ariaLabel={text("reelsInfo")} ariaPressed={phoneActions.infoOpen} disabled={phoneActions.disabled}
              attrs={{ id: RAIL_INFO_BUTTON_ID, "aria-haspopup": "dialog" }} onPress={() => phoneActions.onInfo()}>
              <span className="ts-icon ts-icon--info" aria-hidden="true" />
            </Pressable>
          {phoneActions.save ? <SaveButton look="onMedia" saved={phoneActions.save.saved} busy={phoneActions.save.busy} disabled={phoneActions.disabled} onSave={phoneActions.save.onSave} onSaveTo={phoneActions.save.onSaveTo} /> : null}
          <LikeButton componentId="C-R17" look="onMedia" liked={phoneActions.liked} onToggle={phoneActions.onLike} />
        </div>
      ) : null}
      {info}
      {scrub}
    </div>
  );
}

/** The 2x label (C-R09, shown while 2x runs) and the Filled / Fitted note (C-R10, shown after a fill or fit change).
 *  Both are live regions in the DOM at all times; their look comes from the classes (opacity), as the prototype's. */
export function ReelsNotices(props: ReelsNoticesFrameProps): React.ReactElement {
  const { fast, fitNote, still } = props;
  return (
    <React.Fragment>
      <div className={classes("ts-reel-speed", fast && "is-shown")} role="status" data-component="C-R09">
        {fast ? <span className="ts-reel-speed__icon" aria-hidden="true" /> : null}
        {fast ? resolveText(text("reelsSpeedLabel")) : ""}
      </div>
      <div key={fitNote ?? "none"} className={classes("ts-reel-note", fitNote !== null && "is-shown", fitNote !== null && !still && "is-running")}
        role="status" data-component="C-R10">
        {fitNote === null ? "" : resolveText(text(fitNote === "filled" ? "reelsPinchFilled" : "reelsPinchFitted"))}
      </div>
    </React.Fragment>
  );
}
