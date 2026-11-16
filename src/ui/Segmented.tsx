// UI-13: C-Segmented (the segmented control of the prototype's forms.css; C-F04, C-F43, C-F47 / C-F83, C-F74). A single-choice
// radio group: role="radiogroup" with one button (role="radio") per option. One tab stop (the selected option, or the first
// when none is selected); Left / Up and Right / Down move to the previous and next option and select it, Home and End jump to
// the ends (the browser's radio-group behavior). Space and Enter select the focused option. A disabled control cannot be
// focused or changed. Texts: the group's name is `label`; an option shows `text` and is spoken as its own `label` when given.
import * as React from "react";
import type { SegmentedProps } from "./props";
import { classes } from "./Pressable";
import { resolveText } from "./text";
import type { Text } from "./props";

const shown = (t: Text | string): string => (typeof t === "string" ? t : resolveText(t));

export function Segmented<V extends string | number>(props: SegmentedProps<V>): React.ReactElement {
  const { componentId, label, options, value, hug, disabled, onChange, pin } = props;
  const refs = React.useRef<Array<HTMLButtonElement | null>>([]);
  const selected = options.findIndex((o) => o.value === value);
  const tabbable = selected >= 0 ? selected : 0;

  /** `dir` is the way the key walks (1 forward, -1 back; 0 for Home / End, which land on the first / last enabled option): an option
   *  that is disabled is skipped. */
  const move = (to: number, dir: 1 | -1 = 1): void => {
    const n = options.length;
    if (n === 0) return;
    let i = ((to % n) + n) % n;
    for (let k = 0; k < n && options[i].disabled; k++) i = (((i + dir) % n) + n) % n;
    if (options[i].disabled) return;
    onChange(options[i].value);
    const el = refs.current[i];
    if (el) el.focus();
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (disabled || e.altKey || e.ctrlKey || e.metaKey) return;
    const from = refs.current.findIndex((el) => el === e.target);
    if (from < 0) return;
    const rtl = typeof getComputedStyle === "function" && getComputedStyle(e.currentTarget).direction === "rtl";
    let to: number | null = null;
    let dir: 1 | -1 = 1;
    if (e.key === "ArrowRight") { dir = rtl ? -1 : 1; to = from + dir; }
    else if (e.key === "ArrowLeft") { dir = rtl ? 1 : -1; to = from + dir; }
    else if (e.key === "ArrowDown") to = from + 1;
    else if (e.key === "ArrowUp") { dir = -1; to = from - 1; }
    else if (e.key === "Home") to = 0;
    else if (e.key === "End") { dir = -1; to = options.length - 1; }
    if (to === null) return;
    e.preventDefault();
    move(to, dir);
  };

  return (
    <div
      className={classes("ts-segmented", hug ? "ts-segmented--hug" : "", disabled ? "is-disabled" : "")}
      role="radiogroup"
      aria-label={label ? resolveText(label) : undefined}
      aria-disabled={disabled ? true : undefined}
      data-component={componentId}
      onKeyDown={onKeyDown}
    >
      {options.map((o, i) => {
        const isSel = i === selected;
        // a pinned state: focus on the selected option (the first when none is selected); hover and pressed on the first
        // option that is not selected (the prototype draws them so)
        const pinTarget = pin === "focus" ? tabbable : options.findIndex((_, k) => k !== selected);
        const pinned = pin && i === pinTarget ? "is-" + pin : "";
        return (
          <button
            key={String(o.value)}
            ref={(el) => { refs.current[i] = el; }}
            type="button"
            role="radio"
            className={classes("ts-segmented__item", isSel ? "is-selected" : "", o.disabled ? "is-option-disabled" : "", pinned)}
            aria-checked={isSel}
            aria-disabled={o.disabled ? true : undefined}
            aria-label={o.label ? resolveText(o.label) : undefined}
            tabIndex={i === tabbable && !disabled ? 0 : -1}
            disabled={disabled}
            onClick={() => { if (!disabled && !o.disabled && !isSel) onChange(o.value); }}
          ><span className="ts-segmented__label" data-text={shown(o.text)}>{shown(o.text)}</span></button>
        );
      })}
    </div>
  );
}
