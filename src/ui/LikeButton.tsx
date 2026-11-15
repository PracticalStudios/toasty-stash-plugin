// UI-07: the like button. C-F27 (the heart under a Feed card), C-R17 (the heart on the media in Reels: look "onMedia") and
// C-R22 (the pill in the Reels details: look "pill", with its "Like" / "Liked" text). Drawing and callback only: the caller
// owns `liked`; a press calls onToggle with the new value and saves nothing. The pressed state is spoken (aria-pressed).
// Styles: src/ui/like/ui-07.css. The icon-only looks show their name as a tooltip (C-W02), as IconButton does.
import * as React from "react";
import type { LikeButtonProps } from "./props";
import { Pressable, classes } from "./Pressable";
import { Tooltip } from "./Tooltip";
import { resolveText, text } from "./text";

export function LikeButton(props: LikeButtonProps): React.ReactElement {
  const { componentId, liked, look = "plain", onToggle, pin } = props;
  // The pop plays once when the press turns the like on (not when the caller sets it); the class stays until the next
  // press, so the animation does not replay on a re-render.
  const [turnedOn, setTurnedOn] = React.useState(false);
  const onPress = (): void => {
    setTurnedOn(!liked);
    onToggle(!liked);
  };
  const pop = turnedOn && liked;
  const pill = look === "pill";
  const cls = classes(
    pill ? "ts-like ts-like--pill" : "ts-icon-btn ts-like",
    look === "onMedia" ? "ts-icon-btn--on-media ts-like--on-media" : "",
    pop ? "is-popping" : "",
  );
  const glyphs = (
    <React.Fragment>
      <span className="ts-icon ts-icon--heart-outline ts-like__off" aria-hidden="true" />
      <span className="ts-icon ts-icon--heart ts-like__on" aria-hidden="true" />
    </React.Fragment>
  );
  if (pill) {
    // Both labels are drawn; the CSS shows the one that matches aria-pressed (the same as the glyphs).
    return (
      <Pressable className={cls} componentId={componentId} ariaPressed={liked} pin={pin} onPress={onPress}>
        {glyphs}
        {props.fixedLabel === true ? <span>{resolveText(text("feedLike"))}</span> : (
          <React.Fragment>
            <span className="ts-like__off">{resolveText(text("feedLike"))}</span>
            <span className="ts-like__on">{resolveText(text("reelsLiked"))}</span>
          </React.Fragment>
        )}
      </Pressable>
    );
  }
  return (
    <Tooltip text={text("feedLike")}>
      <Pressable className={cls} componentId={componentId} ariaLabel={text("feedLike")} ariaPressed={liked} pin={pin} onPress={onPress}>
        {glyphs}
      </Pressable>
    </Tooltip>
  );
}
