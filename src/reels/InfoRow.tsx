// RL-08 InfoRow.tsx: the text that lies on a reel's own video (design 3 decision 3c): the title and the line under it (performer, studio,
// date), with the app's soft bottom gradient. It is CONTENT, not a control that stands at the stage's edge: it lies at the frame's bottom start
// corner of its own page, slides with its page and changes with the shape of its own video. The app's treatment, unchanged: light ink, the
// app's soft text shadow, the app's gradient; no box, no pill, no backing behind the text (rule D18; owner: "text overlayed on top of video
// thumbnails should not have a dark background"). Like left the video: it stands in the column (Rail.tsx).
// Amendment B to the design: the title stays clickable as it always was (a press opens the details, like the Scene info button and the I key);
// it is not a Tab stop (the keyboard has the I key and the Scene info button).
// Draws and calls back only: the caller owns `title`, `subLine`, `disabled` and the fade (`faded`: transparent and taking no pointer, still
// in the DOM; `inert`: the chrome is hidden for a drag or 2x).
// Styles: src/ui/reels/rl-08.css (the text), src/ui/reels-desktop/rl-08.css (the frame's corner).
import * as React from "react";
import type { PinnedState, ReelsInfoRowProps } from "../ui/props";
import { Pressable, classes } from "../ui/Pressable";
import { text } from "../ui/text";

/** The row's props (ReelsInfoRowProps, src/ui/props.ts; `liked` and `onLike` are not read: Like is in the column) plus the fade and one
 *  gallery-and-tests pin. */
export interface InfoRowFrameProps extends ReelsInfoRowProps {
  readonly pin?: { readonly control: "info" | "like"; readonly state: PinnedState };
  /** The text fades with the column and the times (autoHide.ts): transparent, no pointer, still drawn. */
  readonly faded?: boolean;
  /** The chrome is hidden for a scrub or 2x: the text takes no pointer and no focus. */
  readonly inert?: boolean;
  /** The block lies on the WALL, in the room, because the reel has no shape and so no frame (Z6): the page's ink, no gradients. */
  readonly onWall?: boolean;
}

/** C-R15: the gradient and the title block of one frame. Put it inside the frame (`.ts-reel-frame`), which clips the gradient. */
export function InfoRow(props: InfoRowFrameProps): React.ReactElement {
  const { loading, title, subLine, disabled, onOpenInfo, pin, faded = false, inert = false, onWall = false } = props;
  // The spoken name: "{title}, {meta}" (the app's reelsInfoRowA11y); while the card loads, "Loading scene".
  const spoken = loading ? text("reelsLoadingScene") : text("reelsInfoRowA11y", { title, meta: subLine });
  const inertAttrs: Record<string, string> = inert ? { inert: "" } : {};
  return (
    <React.Fragment>
      {/* the app's top gradient (C-R04) lies in the frame, so it never tints the wall; only the phone form shows it (rl-06.css), where the pills lie on the picture */}
      {onWall ? null : <div className={classes("ts-reel-scrim", "ts-reel-scrim--top", "ts-reel-fade", faded && "is-faded")} data-component="C-R04" aria-hidden="true" />}
      {onWall ? null : <div className={classes("ts-reel-scrim", "ts-reel-scrim--bottom", "ts-reel-fade", faded && "is-faded")} data-component="C-R14" aria-hidden="true" />}
      <div className={classes("ts-reel-text", "ts-reel-fade", faded && "is-faded", onWall && "ts-reel-text--wall")} {...inertAttrs}>
        <Pressable className="ts-reel-info" componentId="C-R15" ariaLabel={spoken} disabled={disabled}
          pin={pin && pin.control === "info" ? pin.state : undefined} attrs={{ tabIndex: "-1" }} onPress={() => onOpenInfo()}>
          <span className="ts-reel-info__title">
            {loading ? <span className="ts-reel-info__bar" /> : <span className="ts-reel-info__text">{title}</span>}
          </span>
          {/* A no-break space keeps the sub-line's height while the card loads (the prototype's loading state). */}
          <span className="ts-reel-info__sub">{loading ? " " : subLine}</span>
        </Pressable>
      </div>
    </React.Fragment>
  );
}
