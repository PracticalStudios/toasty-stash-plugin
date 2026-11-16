// IV-10 CounterPill.tsx (C-IV14, the STATIC pill): "n / total" at the bottom centre, 24 px above the bottom (viewer_counter.dart:395-435:
// tabular figures, 12 px, black at 60 %). Shown for a gallery's photos when there is more than one photo; hidden while zoomed (and in
// the slideshow, through `controlsShown`) and it fades with the controls (240 ms). While the side pane is open it is centred in the
// space beside the pane (`sidePaneOpen`). The hover growth, the seek and the scrub photo are IV-13's; this pill has no pointer
// handling (pointer-events none). The assembly mounts it ONCE inside the viewer layer, whether or not the overlay is open.
import * as React from "react";
import { classes } from "../ui/Pressable";
import { resolveText, text } from "../ui/text";

export interface CounterPillProps {
  /** 0-based position of the current photo. */
  readonly index: number;
  readonly total: number;
  /** The photo is zoomed in: the pill hides. */
  readonly zoomed?: boolean;
  /** False while the controls are hidden (idle, slideshow): the pill hides with them. Default true. */
  readonly controlsShown?: boolean;
  /** The side pane is open: centre the pill beside it. */
  readonly sidePaneOpen?: boolean;
}

export function CounterPill(props: CounterPillProps): React.ReactElement | null {
  const { index, total, zoomed = false, controlsShown = true, sidePaneOpen = false } = props;
  const nf = React.useMemo(() => new Intl.NumberFormat(), []);
  if (!(total > 1)) return null;
  const position = Math.max(1, Math.min(total, index + 1));
  const hidden = zoomed || !controlsShown;
  return (
    <div className={classes("ts-ivc", sidePaneOpen ? "is-side-open" : "", hidden ? "is-hidden" : "")} data-component="C-IV14" aria-hidden={hidden ? true : undefined}>
      <span
        className="ts-ivc__pill"
        role="status"
        aria-label={resolveText(text("imageCounterSemantic", { position, total }))}
        dir="ltr"
      >
        {resolveText(text("positionCounter", { position: nf.format(position), total: nf.format(total) }))}
      </span>
    </div>
  );
}
