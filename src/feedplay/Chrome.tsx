// FEED PAGER (P1, P2): the pager's own chrome, drawn over the video next to the shared controls layer: the close control and the
// title with studio and performers at the top left (app: player_stage_controls.dart header: "top: close, (fullscreen) title with
// studio and performers"), a vertical rail at the right edge with Previous and Next (the desktop form of the vertical swipe), and the
// app's on-video action row (Actions.tsx; player_action_row.dart onVideo: O-count, Chapters, Details, More, Like). Inside the stage it follows the controls layer's own
// visibility (CSS: `.ts-wc.is-shown ~ .ts-feedplay__chrome`, see feedplay.css); outside the stage (loading, state pages) it is always shown.
import * as React from "react";
import { IconButton } from "../ui/IconButton";
import { BufferingIndicator } from "../ui/Spinner";
import { text } from "../ui/text";
import { StudioSubLine } from "../home/StudioLink";

export interface PagerNav {
  readonly hasPrevious: boolean;
  readonly hasNext: boolean;
  readonly onPrevious: () => void;
  readonly onNext: () => void;
  /** The close control and Escape: back to the Feed at the card the pager shows now. */
  readonly onClose: () => void;
  /** The like of the shown video; null when the pager does not know the Feed card (a direct load before the list resolved it). */
  readonly like: { readonly liked: boolean; readonly onToggle: () => void } | null;
  /** A Next was pressed while the next videos are still being read: it waits for them (G7); the Next slot shows the busy ring. */
  readonly waitingNext?: boolean;
}

export function PagerChrome(props: { readonly title: string; readonly sub: string; readonly studio?: { readonly id: string; readonly name: string } | null; readonly nav: PagerNav; readonly follow?: boolean;
  /** Nothing has played yet (follow mode): the close control stays up, the rest follows the controls. */ readonly unplayed?: boolean;
  /** J3: the on-video action row (Actions.tsx: O-count, Chapters, Details, More, Like, all in the app's one bare form). */ readonly actions?: React.ReactNode }): React.ReactElement {
  const { title, sub, nav } = props;
  // The rail stays on the physical right in both directions (feedplay.css), but the tooltip placements are logical: "start" is the
  // right in right-to-left. So the two rail tooltips point at the physical left: "start" in left-to-right, "end" in right-to-left.
  const railRef = React.useRef<HTMLDivElement | null>(null);
  const [rtl, setRtl] = React.useState(false);
  React.useLayoutEffect(() => {
    const el = railRef.current;
    const now = el !== null && typeof getComputedStyle === "function" && getComputedStyle(el).direction === "rtl";
    if (now !== rtl) setRtl(now);
  });
  const railTip = rtl ? "end" : "start";
  return (
    <div className={"ts-feedplay__chrome" + (props.follow === true ? " is-follow" + (props.unplayed === true ? " is-unplayed" : "") : " is-always")} data-testid="feedplay-chrome">
      <div className="ts-feedplay__head">
        <span className="ts-feedplay__slot" data-testid="feedplay-close">
          <IconButton icon="close" label={text("scenePlayerClose")} variant="onMediaSoft" tooltipPlacement="below" onPress={nav.onClose} />
        </span>
        <div className="ts-feedplay__titles">
          <h1 className="ts-feedplay__title" data-testid="feedplay-title">{title}</h1>
          {sub !== "" ? <div className="ts-feedplay__sub" data-testid="feedplay-sub"><StudioSubLine sub={sub} studio={props.studio} /></div> : null}
        </div>
      </div>
      <div className="ts-feedplay__rail" data-testid="feedplay-rail" ref={railRef}>
        {/* On the opened video there is nothing before it: the button is not shown (no dead arrow), its place is kept so the like and Next do not move when it appears (F5). */}
        <span className={"ts-feedplay__slot" + (nav.hasPrevious ? "" : " is-away")} data-testid="feedplay-previous" aria-hidden={nav.hasPrevious ? undefined : true}>
          <IconButton icon="expand-less" label={text("playerPrevious")} variant="onMediaSoft" tooltipPlacement={railTip} disabled={!nav.hasPrevious} onPress={nav.onPrevious} />
        </span>
        <span className={"ts-feedplay__slot" + (nav.waitingNext === true ? " is-busy" : "")} data-testid="feedplay-next">
          <IconButton icon="expand-more" label={text("playerNext")} variant="onMediaSoft" tooltipPlacement={railTip} disabled={!nav.hasNext && nav.waitingNext !== true} onPress={nav.onNext} />
          {nav.waitingNext === true ? <BufferingIndicator shown inline /> : null}
        </span>
      </div>
      {props.actions !== undefined ? props.actions : null}
    </div>
  );
}
