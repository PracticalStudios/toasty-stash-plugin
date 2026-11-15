// FY-02: the sliders of the For you controls (C-Y06 stop slider row with its Auto badge C-Y07, hollow Auto knob C-Y08 and end
// labels C-Y09; C-Y10 smooth 0-100 slider row; C-Y16 plain 0-100 row). Port of foryou_controls.dart ForYouStopSlider and
// ForYouSmoothSlider; drawing: prototype components/foryou.css (src/ui/foryou/fy-02.css).
// The meaning is the engine's: a stop is 0..4 (src/engine/knobs.ts ForYouStops / ForYouLearning), a smooth value is 0..100. These rows
// draw and call back; they compute no ranking value. The kit's Slider (src/ui/Slider.tsx) does the pointer and key work: a change is
// applied on release or on a key step (onChange), the live word while dragging comes through onInput and nothing is saved then.
import * as React from "react";
import type { ComponentId, SliderProps, StopSliderRowProps, Text } from "../ui/props";
import { resolveText, text } from "../ui/text";
import { Slider } from "../ui/Slider";
import { Pressable, classes } from "../ui/Pressable";
import type { PinnedState } from "../ui/props";

/** Stops of a stop slider: Off, Less, Normal, More, Most (the learning speed uses Paused to Very fast through `words`). */
export const STOP_MIN = 0;
export const STOP_MAX = 4;

/** The word of stop `stop` of a style slider (foryou_strings.dart ForYouStrings.stop). */
export function stopWord(stop: number): Text {
  switch (Math.round(stop)) {
    case 0: return text("forYouStopOff");
    case 1: return text("forYouStopLess");
    case 2: return text("forYouStopNormal");
    case 3: return text("forYouStopMore");
    default: return text("forYouStopMost");
  }
}

/** The word of learning stop `stop` (ForYouStrings.learning). */
export function learningWord(stop: number): Text {
  switch (Math.round(stop)) {
    case 0: return text("forYouLearnPaused");
    case 1: return text("forYouLearnSlow");
    case 2: return text("forYouLearnNormal");
    case 3: return text("forYouLearnFast");
    default: return text("forYouLearnVeryFast");
  }
}

const asString = (v: Text | string): string => (typeof v === "string" ? v : resolveText(v));

/** The Auto badge (C-Y07): filled on Auto (tap explains), outlined with the undo icon once set (tap puts the slider back on Auto). */
export function AutoBadge(props: { readonly on: boolean; readonly onPress?: () => void; readonly pin?: PinnedState }): React.ReactElement {
  const { on, onPress, pin } = props;
  return (
    <Pressable
      className={classes("ts-fy-auto", on ? "" : "ts-fy-auto--set")}
      componentId="C-Y07"
      ariaLabel={on ? text("forYouAuto") : text("forYouBackToAuto")}
      pin={pin}
      onPress={onPress ? () => onPress() : undefined}
    >
      {on ? null : <span className="ts-icon ts-icon--undo" aria-hidden="true" />}
      {resolveText(text("forYouAuto"))}
    </Pressable>
  );
}

/** Inputs of the stop slider row that StopSliderRowProps cannot express (the type is unchanged). */
export interface StopSliderRowView extends StopSliderRowProps {
  /** The word of each stop, for the live word while dragging (the slider's `valueText` is the word of the resting value). */
  readonly words: (stop: number) => Text;
  /** A muted line under the end labels ("Default: ...", "Auto is Normal: ...", "Auto would be Normal."). Absent: `auto.reason` is used. */
  readonly hint?: Text | null;
  /** The tap on the badge while the slider is on Auto: shows why Auto picked this stop (the app shows a toast with the reason). */
  readonly onExplain?: () => void;
  /** Learning speed while paused: amber track and value. The slider's `look` "warn" does the same; this also colors the value word. */
  readonly warn?: boolean;
  readonly componentId?: ComponentId;
  readonly pin?: PinnedState;
  /** The badge's forced look (gallery only). */
  readonly badgePin?: PinnedState;
}

/** C-Y06: label, Auto badge and value word at the end, five-stop slider, end labels, hint. */
export function StopSliderRow(props: StopSliderRowView): React.ReactElement {
  const { title, slider, auto, words, hint, onExplain, warn, pin, badgePin } = props;
  const [live, setLive] = React.useState<number | null>(null);
  // a drag that ended without a release (the pointer was cancelled) must not leave the live word on screen
  const clear = (): void => setLive(null);
  const onAuto = auto !== null && auto.on;
  const showAuto = onAuto && live === null; // dragging a slider that is on Auto leaves the Auto look (as the app)
  const shownWord: Text | string = live !== null ? words(live) : slider.valueText;
  const look: SliderProps["look"] = warn ? "warn" : showAuto ? "auto" : "plain";
  const hintText: Text | null = hint !== undefined ? hint : auto !== null ? auto.reason : null;
  const rowClass = classes("ts-fy-slider-row", showAuto ? "ts-fy-slider-row--auto" : "", warn ? "ts-fy-slider-row--warn" : "");
  return (
    <div className={rowClass} data-component={props.componentId ?? "C-Y06"} onBlur={clear}>
      <div className="ts-fy-slider-row__head">
        <span className="ts-fy-slider-row__label">{resolveText(title)}</span>
        <span className="ts-fy-slider-row__end">
          {auto !== null ? <AutoBadge on={onAuto} pin={badgePin} onPress={onAuto ? onExplain : auto.onReset} /> : null}
          <span className="ts-fy-slider-row__value">{asString(shownWord)}</span>
        </span>
      </div>
      <Slider
        label={slider.label ?? title}
        value={slider.value}
        min={slider.min}
        max={slider.max}
        step={slider.step}
        valueText={shownWord}
        ends={slider.ends}
        look={look}
        disabled={slider.disabled}
        pin={pin ?? slider.pin}
        onInput={(v) => { setLive(v); if (slider.onInput) slider.onInput(v); }}
        onChange={(v) => { clear(); slider.onChange(v); }}
      />
      {hintText ? <p className="ts-fy-slider-row__hint">{resolveText(hintText)}</p> : null}
    </div>
  );
}

/** Inputs of the smooth row. */
export interface SmoothSliderRowProps {
  /** C-Y10 (Discover, Home mix) or C-Y16 (the Feed's own scene / gallery mix). */
  readonly componentId: "C-Y10" | "C-Y16";
  readonly title: Text;
  readonly value: number;
  readonly min?: number;
  readonly max?: number;
  /** 5 for Discover, 10 for the Home mix, 1 for the Feed mix. */
  readonly step: number;
  /** The value as shown, also for the live value while dragging ("60% videos", "70"). */
  readonly format: (value: number) => Text | string;
  /** Hide the value at the end (a slider whose row shows none). Default shown. */
  readonly showValue?: boolean;
  readonly ends?: { readonly start: Text; readonly end: Text } | null;
  readonly hint?: Text | null;
  readonly disabled?: boolean;
  readonly pin?: PinnedState;
  /** On release or key step. */
  readonly onChange: (value: number) => void;
}

/** C-Y10 / C-Y16: label, value at the end, 0-100 slider snapped to its step, end labels, hint. */
export function SmoothSliderRow(props: SmoothSliderRowProps): React.ReactElement {
  const { componentId, title, value, step, format, showValue = true, ends, hint, disabled, pin, onChange } = props;
  const min = props.min ?? 0;
  const max = props.max ?? 100;
  const [live, setLive] = React.useState<number | null>(null);
  const clear = (): void => setLive(null);
  const shown = live !== null ? live : value;
  const word = format(shown);
  return (
    <div className="ts-fy-slider-row" data-component={componentId} onBlur={clear}>
      <div className="ts-fy-slider-row__head">
        <span className="ts-fy-slider-row__label">{resolveText(title)}</span>
        {showValue ? <span className="ts-fy-slider-row__end"><span className="ts-fy-slider-row__value">{asString(word)}</span></span> : null}
      </div>
      <Slider
        label={title}
        value={shown}
        min={min}
        max={max}
        step={step}
        valueText={word}
        ends={ends}
        disabled={disabled}
        pin={pin}
        onInput={setLive}
        onChange={(v) => { clear(); onChange(v); }}
      />
      {hint ? <p className="ts-fy-slider-row__hint">{resolveText(hint)}</p> : null}
    </div>
  );
}
