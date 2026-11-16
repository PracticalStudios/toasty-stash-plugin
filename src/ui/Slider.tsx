// UI-13: C-Slider (the slider of the prototype's forms.css; C-Y06 stops, C-Y08 Auto ring, C-Y10, C-Y16). An ARIA slider
// (role="slider", as the prototype draws it) with one tab stop. Mouse: press on the track or the knob to set the value, drag to
// change it; the value snaps to `step` live (onInput on each new value, the bubble shows `valueText`), and the value is applied
// on release (onChange once). Keys: Left / Down and Right / Up one step, PageDown and PageUp ten steps (clamped), Home and End
// the ends; each key step applies at once (onInput and onChange). Dragging does not select text on the page (the style file
// sets user-select none; the pointer is captured). The pinned state "pressed" draws the dragging look (knob grown, bubble shown). A disabled slider cannot be focused or changed.
// While a drag runs the knob follows the pointer from local state; the caller turns the live `onInput` value into `valueText`.
// [desktop] `orientation="vertical"` (an added option, default horizontal): the value runs bottom (min) to top (max), the pointer math reads the y axis,
// aria-orientation is "vertical", the root gets `ts-slider--vertical`. `tabStop={false}` takes the slider out of the Tab order (tabindex -1).
// The end labels (`ends`) are drawn under the slider as a sibling element, as in the prototype. Stops (the dots of C-Y06) are
// drawn when the slider has 8 steps or fewer.
import * as React from "react";
import type { SliderProps } from "./props";
import { classes } from "./Pressable";
import { resolveText } from "./text";

const MAX_STOPS_STEPS = 8;

function snap(v: number, min: number, max: number, step: number): number {
  const s = step > 0 ? step : 1;
  const stepped = min + Math.round((v - min) / s) * s;
  const clamped = Math.min(max, Math.max(min, stepped));
  // remove float noise (0.1 steps): keep as many decimals as the step has
  const decimals = (String(s).split(".")[1] || "").length;
  return Number(clamped.toFixed(decimals));
}

export function Slider(props: SliderProps): React.ReactElement {
  const { componentId, value, min, max, step, valueText, ends, look = "plain", disabled, onInput, onChange, pin, orientation = "horizontal", tabStop = true } = props;
  const vertical = orientation === "vertical";
  const ref = React.useRef<HTMLDivElement | null>(null);
  const thumbRef = React.useRef<HTMLSpanElement | null>(null);
  const [live, setLive] = React.useState<number | null>(null); // the value while dragging
  const liveRef = React.useRef<number | null>(null);
  const [keying, setKeying] = React.useState(false);
  const keyTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const shownValue = live !== null ? live : snap(value, min, max, step);
  const span = max - min;
  const fraction = span > 0 ? (shownValue - min) / span : 0;
  const text = typeof valueText === "string" ? valueText : resolveText(valueText);

  const fromX = (x: number, y: number = 0): number => {
    const el = ref.current;
    if (!el || span <= 0) return min;
    const r = el.getBoundingClientRect();
    if (vertical) {
      const padY = thumbRef.current ? thumbRef.current.offsetHeight / 2 : 10;
      const innerY = r.height - 2 * padY;
      if (innerY <= 0) return min;
      const fy = 1 - (y - r.top - padY) / innerY; // top = max
      return snap(min + Math.min(1, Math.max(0, fy)) * span, min, max, step);
    }
    const pad = thumbRef.current ? thumbRef.current.offsetWidth / 2 : 10;
    const rtl = getComputedStyle(el).direction === "rtl";
    const inner = r.width - 2 * pad;
    if (inner <= 0) return min;
    let f = (x - r.left - pad) / inner;
    if (rtl) f = 1 - f;
    return snap(min + Math.min(1, Math.max(0, f)) * span, min, max, step);
  };
  const setLiveValue = (v: number): void => {
    if (liveRef.current === v) return;
    liveRef.current = v;
    setLive(v);
    if (onInput) onInput(v);
  };
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (disabled || (e.pointerType === "mouse" && e.button !== 0)) return;
    e.preventDefault(); // no text selection, no native drag
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* a pointer that is gone */ }
    e.currentTarget.focus();
    liveRef.current = null;
    setLiveValue(fromX(e.clientX, e.clientY));
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (liveRef.current === null) return;
    setLiveValue(fromX(e.clientX, e.clientY));
  };
  const finish = (apply: boolean): void => {
    const v = liveRef.current;
    liveRef.current = null;
    setLive(null);
    if (apply && v !== null) onChange(v);
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (disabled || e.altKey || e.ctrlKey || e.metaKey) return;
    const s = step > 0 ? step : 1;
    const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
    let next: number | null = null;
    if (e.key === "ArrowRight") next = shownValue + (rtl && !vertical ? -s : s);
    else if (e.key === "ArrowLeft") next = shownValue + (rtl && !vertical ? s : -s);
    else if (e.key === "ArrowUp") next = shownValue + s;
    else if (e.key === "ArrowDown") next = shownValue - s;
    else if (e.key === "PageUp") next = shownValue + 10 * s;
    else if (e.key === "PageDown") next = shownValue - 10 * s;
    else if (e.key === "Home") next = min;
    else if (e.key === "End") next = max;
    if (next === null) return;
    e.preventDefault();
    const v = snap(next, min, max, step);
    // Q4: a key move marks the slider "is-keying" for a moment (a style may show the bubble then; the kit's own CSS does not use it)
    setKeying(true);
    if (keyTimer.current) clearTimeout(keyTimer.current);
    keyTimer.current = setTimeout(() => setKeying(false), 900);
    if (v === shownValue) return;
    if (onInput) onInput(v);
    onChange(v);
  };
  React.useEffect(() => () => { if (keyTimer.current) clearTimeout(keyTimer.current); }, []);

  const stopCount = step > 0 && span / step <= MAX_STOPS_STEPS ? Math.round(span / step) + 1 : 0;
  const cls = classes("ts-slider", look === "auto" ? "ts-slider--auto" : look === "warn" ? "ts-slider--warn" : "", live !== null || pin === "pressed" ? "is-dragging" : "", disabled ? "is-disabled" : "", keying ? "is-keying" : "", vertical ? "ts-slider--vertical" : "", pin === "hover" || pin === "focus" ? "is-" + pin : "");
  return (
    <>
      <div
        ref={ref}
        className={cls}
        role="slider"
        tabIndex={disabled || !tabStop ? -1 : 0}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={shownValue}
        aria-valuetext={text}
        aria-label={props.label ? resolveText(props.label) : undefined}
        aria-orientation={vertical ? "vertical" : "horizontal"}
        aria-disabled={disabled ? true : undefined}
        data-component={componentId}
        style={{ "--ts-slider-value": String(fraction) } as React.CSSProperties}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => finish(true)}
        onPointerCancel={() => finish(false)}
        onBlur={() => setKeying(false)}
        onKeyDown={onKeyDown}
      >
        <span className="ts-slider__track">
          <span className="ts-slider__fill" />
          {stopCount > 1 ? <span className="ts-slider__stops">{Array.from({ length: stopCount }, (_, i) => <i key={i} />)}</span> : null}
        </span>
        <span ref={thumbRef} className="ts-slider__thumb" />
        <span className="ts-slider__bubble" aria-hidden="true">{text}</span>
      </div>
      {ends ? <div className="ts-slider__ends"><span>{resolveText(ends.start)}</span><span>{resolveText(ends.end)}</span></div> : null}
    </>
  );
}
