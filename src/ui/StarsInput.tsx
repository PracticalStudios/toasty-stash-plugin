// UI-13: C-Stars (the stars of the prototype's forms.css; C-R23 read only, C-RF18 and C-F73 input). rating100 is 0..100,
// 20 per star. Read only (no onChange): a span with role="img" named "N of 5 stars". Input: a radio group of five buttons;
// one tab stop (the set star, or the first), Left / Down and Right / Up move to the previous and next star and set it,
// Home and End jump to the first and last star; Space or Enter on the star that is already set clears the rating (null).
import * as React from "react";
import type { StarsInputProps } from "./props";
import { text } from "./props";
import { classes } from "./Pressable";
import { resolveText } from "./text";

const STARS = [1, 2, 3, 4, 5];

export function StarsInput(props: StarsInputProps): React.ReactElement {
  const { componentId, value100, onChange, label, disabled, pin } = props;
  const refs = React.useRef<Array<HTMLButtonElement | null>>([]);
  const current = value100 === null || value100 === undefined ? 0 : Math.max(0, Math.min(5, Math.round(value100 / 20)));

  if (!onChange) {
    return (
      <span className={"ts-stars"} role="img" aria-label={resolveText(text("sceneRatingValue", { value: String(current) }))} data-component={componentId}>
        {STARS.map((n) => <span key={n} className={classes("ts-stars__star", n <= current ? "is-on" : "")}><span className="ts-icon ts-icon--star" aria-hidden="true" /></span>)}
      </span>
    );
  }

  const set = (n: number): void => {
    const i = Math.max(1, Math.min(5, n));
    onChange(i * 20);
    const el = refs.current[i - 1];
    if (el) el.focus();
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLSpanElement>): void => {
    if (disabled || e.altKey || e.ctrlKey || e.metaKey) return;
    const from = refs.current.findIndex((el) => el === e.target) + 1;
    if (from < 1) return;
    let to: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") to = from + 1;
    else if (e.key === "ArrowLeft" || e.key === "ArrowDown") to = from - 1;
    else if (e.key === "Home") to = 1;
    else if (e.key === "End") to = 5;
    if (to === null) return;
    e.preventDefault();
    set(to);
  };
  const tabbable = current > 0 ? current : 1;
  const pinTarget = pin === "focus" ? tabbable : current < 5 ? current + 1 : 5;
  return (
    <span
      className={"ts-stars ts-stars--input"}
      role="radiogroup"
      aria-label={label ? resolveText(label) : undefined}
      aria-disabled={disabled ? true : undefined}
      data-component={componentId}
      onKeyDown={onKeyDown}
    >
      {STARS.map((n) => (
        <button
          key={n}
          ref={(el) => { refs.current[n - 1] = el; }}
          type="button"
          role="radio"
          className={classes("ts-stars__star", n <= current ? "is-on" : "", pin && n === pinTarget ? "is-" + pin : "")}
          aria-checked={n === current}
          aria-label={resolveText(text("browseEditorStars", { count: n }))}
          tabIndex={n === tabbable && !disabled ? 0 : -1}
          disabled={disabled}
          onClick={() => { if (!disabled) { if (n === current) onChange(null); else onChange(n * 20); } }}
        ><span className="ts-icon ts-icon--star" aria-hidden="true" /></button>
      ))}
    </span>
  );
}
