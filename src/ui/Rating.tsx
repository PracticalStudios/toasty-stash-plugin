// UI-07: the read-only rating row (C-R23). Five stars, the ones the rating reaches filled. Half stars as the app draws them
// (lib/ui/rating/rating.dart _shown): a quarter of a star fills a half, three quarters a whole star; the row is not drawn
// when nothing is shown (below 5 of 100).
// The stars are drawn here (StarsInput.tsx does not export its drawing); the class names and the star glyph are the same,
// so the rules of forms (ts-stars, ts-stars__star, is-on) style both. The row is spoken as "N of 5 stars" (the strings table).
// An onChange given by a caller is ignored: an editable row is StarsInput (UI-13).
import * as React from "react";
import type { RatingProps } from "./props";
import { classes } from "./Pressable";
import { resolveText, text } from "./text";

const STARS = [0, 1, 2, 3, 4];

/** The app's rule (lib/ui/rating/rating.dart _shown): star i is filled by value / 20 - i; 0.75 or more draws it whole,
 *  0.25 or more draws its start half, less draws nothing. Integer steps: 15 and 5 of the 20 each star holds. */
export function starFill(value100: number, index: number): 0 | 0.5 | 1 {
  const rest = Math.max(0, Math.min(20, value100 - index * 20));
  return rest >= 15 ? 1 : rest >= 5 ? 0.5 : 0;
}

export function Rating(props: RatingProps): React.ReactElement | null {
  const { componentId, value100 } = props;
  if (value100 === null || value100 === undefined || value100 <= 0) return null;
  const v = Math.min(100, value100);
  const fills = STARS.map((i) => starFill(v, i));
  // The number the app speaks (browse_strings.dart stars: value / 20 with up to two decimals, "4", "4.5").
  const spoken = String(Math.round((v / 20) * 100) / 100);
  return (
    <span className="ts-stars" role="img" aria-label={resolveText(text("sceneRatingValue", { value: spoken }))} data-component={componentId ?? "C-R23"}>
      {fills.map((f, i) => (
        <span key={i} className={classes("ts-stars__star", f > 0 ? "is-on" : "", f === 0.5 ? "is-half" : "")}>
          <span className="ts-icon ts-icon--star" aria-hidden="true" />
          {f === 0.5 ? <span className="ts-icon ts-icon--star ts-stars__half" aria-hidden="true" /> : null}
        </span>
      ))}
    </span>
  );
}
