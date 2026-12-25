// RL-04b: the Reels column (C-W12, with C-W09 for Previous and Next, C-W13 for fill or fit). Design 3 (REELS-STAGE-DESIGN-3.md, decisions 2 and 3):
// EVERY button of Reels stands in this one column at the stage's end edge, tied to the stage and never to the video, so no button moves
// when the video's shape changes. Three groups, each tied to a fixed point of the column: the list (Sort by, Filter: the column's top),
// paging (Previous, Next: its middle) and this reel (Fill, Sound, Like, Scene info: its bottom). Fill is the owner-kept button (amendment A to
// the design: no existing feature is removed unless he asks), above Sound so the other buttons keep the design's places. The rail draws
// and calls back: it holds no state. The pager places it (Pager.tsx, railNode). Its props are ReelsRailProps (src/ui/props.ts) plus the
// local extras below.
import * as React from "react";
import type { PinnedState, ReelsRailProps } from "../ui/props";
import { IconButton } from "../ui/IconButton";
import { SaveButton } from "../ui/SaveButton";
import { Pressable, classes } from "../ui/Pressable";
import { SoundControl } from "../ui/SoundControl";
import { resolveText, text, webText } from "../ui/text";
import type { Text } from "../ui/props";

export type RailButton = "previous" | "next" | "fill";

/** Sort by or Filter: a disc whose words are its tooltip and accessible name (decision 2d). `open`: its window is open (the pressed look). */
export interface RailListButton {
  readonly label: Text;
  readonly open: boolean;
  /** The element the window is placed from: a 1 px anchor glued to the disc (the window opens toward the start, level with the disc, decision 3b). */
  readonly onOpen: (anchor: HTMLElement) => void;
}

/** ReelsRailProps (src/ui/props.ts; interface batch 6 item 8) plus the gallery-only `pin` and the column's other buttons. */
export type RailProps = ReelsRailProps & {
  /** Gallery and tests only: holds one button in a pinned state (hover, focus or pressed). */
  readonly pin?: { readonly button: RailButton; readonly state: PinnedState };
  /** RL-fix2: there is no reel (an empty, failed or loading list): everything but Sort by and Filter is disabled. */
  readonly noReel?: boolean;
  /** Owner 2026-11-14: the column fades out and in with the title and the times (autoHide.ts, one rule for all). Faded: transparent and
   *  taking no pointer events, but still in the Tab order, so Tab onto a button shows everything again. */
  readonly idle?: boolean;
  /** The details button (the last of the column): `open` is whether the panel is open (aria-pressed and aria-expanded),
   *  `controls` the panel's id, `onToggle` opens or closes it. */
  readonly info?: { readonly open: boolean; readonly controls?: string; readonly onToggle: () => void };
  /** Full screen (owner 2026-11-17): the list group's third button, below Filter. `on`: Reels' frame is the full-screen element. Absent: no button
   *  (a browser without full screen). Same name and glyphs as the watch page's button ("Full screen" / "Exit full screen"). */
  readonly fullscreen?: { readonly on: boolean; readonly onToggle: () => void };
  /** Sort by (decision 2d): the top of the column. */
  readonly sort?: RailListButton;
  /** Filter: below Sort by. `dot`: a filter is on (the app's 7 px dot). */
  readonly filter?: RailListButton & { readonly dot: boolean };
  /** The sound capsule (decision 3a), above Like. */
  readonly sound?: {
    readonly muted: boolean;
    readonly level: number;
    readonly audible: boolean;
    /** The page's sound is locked: the hint "Click to play with sound" stands at the start side of the disc. */
    readonly hint: boolean;
    readonly pin?: PinnedState;
    readonly pinOpen?: boolean;
    readonly onToggleMute: () => void;
    readonly onLevel: (next: { readonly muted: boolean; readonly volume: number }, phase: "live" | "commit") => void;
    readonly onPointerDone?: () => void;
  };
  /** Like (decision 3e): above Scene info. */
  readonly like?: { readonly liked: boolean; readonly onToggle: (liked: boolean) => void };
};

/** The element id of the details button: the screen returns focus to it when this button opened the panel. */
export const RAIL_INFO_BUTTON_ID = "ts-reel-rail-info";

/** The held Save place has nothing to do when pressed (it is disabled anyway). */
const NO_SAVE = (): void => undefined;

const INERT: Record<string, string> = { inert: "" }; // React 17 types have no `inert`; the attribute is passed through as it is

/** Sort by or Filter: the page's tonal round button with the app's glyph. The window anchor is a 1 px span glued to the disc (rl-04b.css). */
function ListDisc(props: { readonly item: RailListButton; readonly icon: "sort" | "tune"; readonly dot?: boolean; readonly id: string }): React.ReactElement {
  const { item, icon, dot, id } = props;
  const anchor = React.useRef<HTMLSpanElement>(null);
  return (
    <span className="ts-reel-pill-host">
        <Pressable className="ts-icon-btn ts-icon-btn--tonal" ariaLabel={item.label} attrs={{ id, "aria-haspopup": "dialog", "aria-expanded": String(item.open) }}
          onPress={() => { if (anchor.current !== null) item.onOpen(anchor.current); }}>
          <span className={"ts-icon ts-icon--" + icon} aria-hidden="true" />
          {dot ? <span className="ts-reel-rail__dot" aria-hidden="true" /> : null}
        </Pressable>
      <span ref={anchor} className="ts-reel-winanchor" aria-hidden="true" />
    </span>
  );
}

export function Rail(props: RailProps): React.ReactElement {
  const { previousDisabled, nextDisabled, fill, pin, noReel = false, idle = false, info, fullscreen, sort, filter, sound, like, save, onPrevious, onNext, onFillFit } = props;
  const pinOf = (button: RailButton): PinnedState | undefined => (pin && pin.button === button ? pin.state : undefined);
  const [popping, setPopping] = React.useState(false);
  const liked = like !== undefined && like.liked;
  return (
    <div className={classes("ts-reel-rail", "ts-reel-fade", idle && "is-faded")} data-component="C-W09 C-W12"
      role="group" aria-label={resolveText(webText("webRailLabel"))}>
      {sort !== undefined || filter !== undefined || fullscreen !== undefined ? (
        <div className="ts-reel-rail__group ts-reel-rail__group--top">
          {sort !== undefined ? <ListDisc item={sort} icon="sort" id="ts-reel-rail-sort" /> : null}
          {filter !== undefined ? <ListDisc item={filter} icon="tune" dot={filter.dot} id="ts-reel-rail-filter" /> : null}
          {fullscreen !== undefined ? (
            /* The kit's icon button has no glyph name for these two (they are the watch page's); same classes, same names. No tooltip. */
            <Pressable className="ts-icon-btn ts-icon-btn--tonal" ariaLabel={fullscreen.on ? text("playerExitFullscreen") : text("playerFullscreen")}
              attrs={{ id: "ts-reel-rail-fullscreen", "data-testid": "reels-fullscreen" }} onPress={() => fullscreen.onToggle()}>
              <span className={"ts-icon ts-icon--" + (fullscreen.on ? "w-fullscreen-exit" : "w-fullscreen")} aria-hidden="true" />
            </Pressable>
          ) : null}
        </div>
      ) : null}
      <div className="ts-reel-rail__group ts-reel-rail__group--mid">
        <IconButton componentId="C-W09" icon="expand-less" label={text("playerPrevious")} variant="tonal"
          disabled={previousDisabled} pin={pinOf("previous")} onPress={() => onPrevious()} />
        <IconButton componentId="C-W09" icon="expand-more" label={text("playerNext")} variant="tonal"
          disabled={nextDisabled} pin={pinOf("next")} onPress={() => onNext()} />
      </div>
      <div className="ts-reel-rail__group ts-reel-rail__group--bot">
        <IconButton componentId="C-W13" icon="open-full" variant="tonal" toggled={fill} disabled={noReel}
          label={webText("webRailFill")} /* V7: one name in both states (the app's setting is "Fill the screen", on or off); the pressed disc says it is on */
          pin={pinOf("fill")} onPress={() => onFillFit()} />
        {sound !== undefined ? (
          <div className={classes("ts-reel-rail__sound", "ts-reel-mute", "ts-reel-mute--col", sound.hint && "is-open", noReel && "is-disabled")} data-component="C-R06"
            {...(noReel ? INERT : {})}>
            {/* The capsule opens toward the start out of its own disc (SoundControl layout "column"). No tooltip: the capsule opens there. */}
            <SoundControl layout="column" componentId="C-R06" buttonClassName="ts-icon-btn" muted={sound.muted} level={sound.level} audible={sound.audible}
              suppressOpen={sound.hint} pin={sound.pin} pinOpen={sound.pinOpen} onToggleMute={() => sound.onToggleMute()}
              onLevel={(c, phase) => sound.onLevel(c, phase)} onPointerDone={sound.onPointerDone} />
          </div>
        ) : null}
        {save !== undefined && save !== null ? (
          /* P5c: Save, directly above Like (the app's save pill sits left of Like; the column turns it to above). */
          <SaveButton look="rail" saved={save.saved} busy={save.busy} disabled={noReel} onSave={save.onSave} onSaveTo={save.onSaveTo} />
        ) : save === null ? (
          /* No reel yet (the first list is still coming): the place stays held by a disabled Save, so Fill and Sound do not jump up 56 px when the first reel arrives. */
          <SaveButton look="rail" saved={false} disabled onSave={NO_SAVE} onSaveTo={NO_SAVE} />
        ) : null}
        {like !== undefined ? (
            <Pressable className={classes("ts-icon-btn", "ts-icon-btn--tonal", "ts-like", popping && liked && "is-popping")} componentId="C-R17" ariaLabel={text("feedLike")}
              ariaPressed={liked} disabled={noReel} onPress={() => { setPopping(!liked); like.onToggle(!liked); }}>
              <span className="ts-icon ts-icon--heart-outline ts-like__off" aria-hidden="true" />
              <span className="ts-icon ts-icon--heart ts-like__on" aria-hidden="true" />
            </Pressable>
        ) : null}
        {info !== undefined ? (
          /* The kit's icon button cannot carry aria-expanded or aria-controls: same classes and tooltip, drawn here. */
            <Pressable className="ts-icon-btn ts-icon-btn--tonal" ariaLabel={text("reelsInfo")}
              ariaPressed={info.open} disabled={noReel}
              attrs={{ id: RAIL_INFO_BUTTON_ID, "aria-expanded": String(info.open), "aria-controls": info.controls }}
              onPress={() => info.onToggle()}>
              <span className="ts-icon ts-icon--info" aria-hidden="true" />
            </Pressable>
        ) : null}
      </div>
    </div>
  );
}
