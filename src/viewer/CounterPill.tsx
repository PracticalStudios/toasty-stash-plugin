// IV-10 / IV-13 CounterPill.tsx (C-IV14): the counter: the gallery LINE (CounterLine.tsx, IV-13) above the "n / total" pill at the bottom centre,
// 24 px above the bottom (viewer_counter.dart:395-435: tabular figures, 12 px, black at 60 %). Shown for a gallery's photos when there is more
// than one photo; hidden while zoomed (and in the slideshow, through `controlsShown`) and it fades with the controls (240 ms). While the side
// pane is open it is centred in the space beside the pane (`sidePaneOpen`). The pill has no pointer handling (pointer-events none); the line's
// band does. While the line chooses a photo (a drag, a click) the pill shows the chosen number and the SCRUB PHOTO (IV-114, IV-127) covers the
// stage: the chosen photo's thumbnail, requests at most one per 80 ms (the latest wins), one image held, fading out over 260 ms when the choice
// ends. The assembly mounts it ONCE inside the viewer layer, whether or not the overlay is open.
import * as React from "react";
import { CounterLine } from "./CounterLine";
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
  /** Jump the viewer to a photo (the line: a click, the end of a drag). Absent: the line does not respond to the pointer. */
  readonly onSeek?: (index: number) => void;
  /** The thumbnail URL of photo `i` when it is loaded (the scrub photo); null when it is not. */
  readonly thumbAt?: (index: number) => string | null;
}

const SCRUB_THROTTLE_MS = 80;
const SCRUB_FADE_MS = 260;

/** The scrub photo: the chosen photo's thumbnail over the stage while the line chooses. */
function ScrubPhoto(props: { readonly choice: number | null; readonly thumbAt?: (i: number) => string | null; readonly sidePaneOpen: boolean }): React.ReactElement | null {
  const { choice, thumbAt } = props;
  const [url, setUrl] = React.useState<string | null>(null);
  const [on, setOn] = React.useState(false);
  const last = React.useRef(0);
  React.useEffect(() => {
    if (choice === null) {
      setOn(false);
      const id = window.setTimeout(() => setUrl(null), SCRUB_FADE_MS);
      return () => window.clearTimeout(id);
    }
    const apply = (): void => {
      last.current = performance.now();
      const u = thumbAt?.(choice) ?? null;
      if (u !== null) {
        setUrl(u);
        setOn(true);
      }
    };
    const wait = SCRUB_THROTTLE_MS - (performance.now() - last.current);
    if (wait <= 0) {
      apply();
      return undefined;
    }
    const id = window.setTimeout(apply, wait);
    return () => window.clearTimeout(id);
  }, [choice, thumbAt]);
  if (url === null) return null;
  return <img className={classes("ts-ivc__scrub", on ? "is-on" : "", props.sidePaneOpen ? "is-side-open" : "")} src={url} alt="" aria-hidden="true" draggable={false} decoding="async" />;
}

export function CounterPill(props: CounterPillProps): React.ReactElement | null {
  const { index, total, zoomed = false, controlsShown = true, sidePaneOpen = false } = props;
  const nf = React.useMemo(() => new Intl.NumberFormat(), []);
  const [choice, setChoice] = React.useState<number | null>(null);
  const [scrubbing, setScrubbing] = React.useState<number | null>(null);
  if (!(total > 1)) return null;
  const labelPosition = Math.max(1, Math.min(total, index + 1));
  const position = Math.max(1, Math.min(total, (choice ?? index) + 1));
  const hidden = zoomed || !controlsShown;
  return (
    <>
      <ScrubPhoto choice={scrubbing} thumbAt={props.thumbAt} sidePaneOpen={sidePaneOpen} />
      <div className={classes("ts-ivc", sidePaneOpen ? "is-side-open" : "", hidden ? "is-hidden" : "")} data-component="C-IV14" aria-hidden={hidden ? true : undefined}>
        <CounterLine index={index} total={total} interactive={!hidden && props.onSeek !== undefined} onSeek={props.onSeek} onScrub={setScrubbing} onChosen={setChoice} />
        <span
          className="ts-ivc__pill"
          role="status"
          aria-label={resolveText(text("imageCounterSemantic", { position: labelPosition, total }))}
          dir="ltr"
        >
          {resolveText(text("positionCounter", { position: nf.format(position), total: nf.format(total) }))}
        </span>
      </div>
    </>
  );
}
