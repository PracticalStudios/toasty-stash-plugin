/**
 * FD-11c RatingEditor.tsx: the star rows of the rating editor (C-F73): "Value" (or "From" and "To" for a range) at the start,
 * five stars at the end. App: criterion_editor.dart:498-532 (RatingStars: tapAgainClears, no number, size iconMd, semantic
 * label = the row's label, value spoken "{n} stars"). Drawing: prototype C-F73 (ts-ff-range rows with ts-stars--input).
 *
 * Rules: controlled (stars in, `onChange(which, stars)` out; 0 is no stars). The kit's StarsInput does the stars: a radio group
 * of five buttons; Left / Down and Right / Up move and set; Home and End jump; pressing the set star again clears it. This
 * editor only lays the rows out and maps rating100 <-> whole stars.
 */
import * as React from "react";
import { StarsInput } from "../../../ui/StarsInput";
import { resolveText, text } from "../../../ui/text";
import type { PinnedState } from "../../../ui/props";

export interface RatingEditorProps {
  readonly two: boolean;
  readonly stars1: number;
  readonly stars2: number;
  readonly onChange: (which: 1 | 2, stars: number) => void;
  /** Gallery only: forced look of the first and second star group. */
  readonly pins?: { readonly first?: PinnedState; readonly second?: PinnedState };
}

/** C-F73. */
export function RatingEditor(props: RatingEditorProps): React.ReactElement {
  const { two, stars1, stars2, onChange, pins } = props;
  const row = (which: 1 | 2): React.ReactElement => {
    const label = text(two ? (which === 1 ? "browseEditorFrom" : "browseEditorTo") : "browseEditorValue");
    const stars = which === 1 ? stars1 : stars2;
    return (
      <div className="ts-ff-range__row" key={which}>
        <span className="ts-ff-range__label">{resolveText(label)}</span>
        <StarsInput label={label} value100={stars === 0 ? null : stars * 20} pin={which === 1 ? pins?.first : pins?.second}
          onChange={(v) => onChange(which, v === null ? 0 : Math.round(v / 20))} />
      </div>
    );
  };
  return (
    <div className="ts-ff-range" data-component="C-F73">
      {row(1)}
      {two ? row(2) : null}
    </div>
  );
}
