// FY-04: the style editor page (C-Y29) and its footer (C-Y30). Port of features/foryou/ui/foryou_style_editor.dart.
// Drawing: prototype components/foryou-styles.css (src/ui/foryou-styles/fy-04.css); the rows are the controls page's (Sliders.tsx).
//
// The editor is a page of its own at `styleEditorPath(id)` (Styles.tsx): the assembly shows it for that address and gives it the style id from
// `styleIdOfPath`. Opening it is a navigation, so Back returns to the list; the X in the header calls `onClose` (the assembly goes back).
// What it shows (the app's code):
//  - header "Edit style" and the style's name in muted text, then Discover (0..100, step 5) and the six stop sliders (Favorites, Unwatched,
//    Recently added, Rating, Popular, Similar). Values apply when a slider is let go (setDiscover / setSlider with this style's id).
//  - a built-in: a slider that differs from the default says "Default: <stop or Auto>" (Discover: "Default: <n>"); one that is as the default
//    says nothing, except that a slider on Auto shows "Auto is <stop>: <reason>". Footer: "Reset to default" (enabled only when edited) and the
//    count "No changes" / "1 change" / "N changes".
//  - an own style: a slider on Auto says "Auto is <stop>: <reason>", a set one "Auto would be <stop>."; footer: "Reset to auto" (disabled when no
//    slider is set), no count.
//  - tapping the Auto badge of a slider on Auto shows the toast "On Auto: <reason>" and changes nothing.
//  - while the store has no state: a spinner (never defaults); a style that does not exist (deleted, or an unknown id in the address): the header
//    only, the editor is hidden and has no footer (the app shows nothing).
import * as React from "react";
import type { PinnedState, Text, ToastHost } from "../ui/props";
import { resolveText, text } from "../ui/text";
import { Button } from "../ui/Button";
import { IconButton } from "../ui/IconButton";
import { PaneCrossfade } from "../ui/PaneCrossfade";
import { ForYouAutoInputs, ForYouSlider, ForYouStyle, forYouPresets } from "../engine/knobs";
import type { ForYouKnobs, ForYouPreset } from "../engine/knobs";
import { hasStyle, isEdited, valuesOf } from "../engine/styles";
import type { ForYouSettingsOps, ForYouSettingsViewFull } from "./settings";
import { ControlsLoading, changeParts, styleName } from "./Controls";
import { SmoothSliderRow, StopSliderRow, stopWord } from "./Sliders";

const r = (t: Text): string => resolveText(t);

/** The operations of the settings that the editor calls (a part of ForYouSettingsOps). */
export type EditorOps = Pick<ForYouSettingsOps, "setSlider" | "setDiscover" | "resetSliders" | "resetStyle">;

const pct = (share: number): number => Math.round(Math.min(1, Math.max(0, share)) * 100);

function sliderTitle(s: ForYouSlider): Text {
  if (s === ForYouSlider.favorites) return text("forYouSliderFavorites");
  if (s === ForYouSlider.unwatched) return text("forYouSliderUnwatched");
  if (s === ForYouSlider.recent) return text("forYouSliderRecent");
  if (s === ForYouSlider.rating) return text("forYouSliderRating");
  if (s === ForYouSlider.popular) return text("forYouSliderPopular");
  return text("forYouSliderSimilar");
}

/** Why Auto picks what it picks for slider `s` (ForYouStrings.reason). Before the library index is read (`indexed` false) the shares are unknown
 *  and the text says so (Unwatched and Rating). */
export function autoReason(s: ForYouSlider, a: ForYouAutoInputs, indexed: boolean): Text {
  if ((s === ForYouSlider.unwatched || s === ForYouSlider.rating) && !indexed) return text("forYouWhyIndexing");
  if (s === ForYouSlider.favorites) return a.favorites > 0 ? text("forYouWhyFavorites", { count: a.favorites }) : text("forYouWhyNoFavorites");
  if (s === ForYouSlider.unwatched) return text("forYouWhyUnwatched", { percent: pct(1 - a.playedShare) });
  if (s === ForYouSlider.recent) return text("forYouWhyRecent");
  if (s === ForYouSlider.rating) return a.ratedShare < 0.4 ? text("forYouWhyRatingFew", { percent: pct(a.ratedShare) }) : text("forYouWhyRating", { percent: pct(a.ratedShare) });
  if (s === ForYouSlider.popular) return a.oCountShare < 0.2 ? text("forYouWhyPopularFew") : text("forYouWhyPopular", { percent: pct(a.oCountShare) });
  return text("forYouWhySimilar", { count: a.known });
}

/** Forced looks (gallery only). */
export interface EditorPins {
  readonly close?: PinnedState;
  readonly slider?: PinnedState;
  readonly badge?: PinnedState;
  readonly reset?: PinnedState;
}

export interface StyleEditorViewProps {
  readonly view: ForYouSettingsViewFull;
  readonly ops: EditorOps;
  /** The style to edit: a built-in's key or an own style's id (from the address). */
  readonly styleId: string;
  /** The library facts Auto reads (for the stop an Auto slider stands for and its reason). Absent: nothing known yet (Auto reasons say so). */
  readonly auto?: ForYouAutoInputs | null;
  /** The library index has been read (the Unwatched and Rating reasons are known). Default false. */
  readonly indexed?: boolean;
  readonly toasts: ToastHost;
  /** The X in the header: leave the page (the assembly goes back in history). */
  readonly onClose: () => void;
  readonly pins?: EditorPins;
}

/** C-Y30: the footer of a built-in (Reset to default, change count) or of an own style (Reset to auto). */
export function StyleEditorFooter(props: {
  readonly builtIn: boolean;
  readonly enabled: boolean;
  /** Built-ins: the number of changes from the default. */
  readonly changed: number;
  readonly resetPin?: PinnedState;
  readonly onReset: () => void;
}): React.ReactElement {
  const { builtIn, enabled, changed, resetPin, onReset } = props;
  return (
    <footer className="ts-sheet__footer ts-fys-footer" data-component="C-Y30">
      {builtIn ? (
        <>
          <Button variant="text" icon="undo" text={text("forYouStyleMenuReset")} disabled={!enabled} pin={resetPin} onPress={onReset} />
          <span className="ts-fys-footer__count">{r(text("forYouStyleChanges", { count: changed }))}</span>
        </>
      ) : (
        <Button variant="text" text={text("forYouResetSliders")} disabled={!enabled} pin={resetPin} onPress={onReset} />
      )}
    </footer>
  );
}

/** C-Y29: the editor page drawn from one settings view. */
export function StyleEditorView(props: StyleEditorViewProps): React.ReactElement {
  const { view, ops, styleId, toasts, onClose, pins } = props;
  const indexed = props.indexed === true;
  const a = props.auto ?? new ForYouAutoInputs();
  const header = (
    <header className="ts-sheet__header">
      <div className="ts-sheet__titles"><h1 className="ts-sheet__title">{r(text("forYouEditStyleTitle"))}</h1></div>
      <IconButton icon="close" label={text("reelsClose")} pin={pins?.close} onPress={onClose} />
    </header>
  );
  const page = (body: React.ReactNode, footer?: React.ReactNode): React.ReactElement => (
    <section className="ts-fys-page" data-component="C-Y29" aria-label={r(text("forYouEditStyleTitle"))}>
      {header}
      <div className="ts-sheet__body"><PaneCrossfade contentKey={view.loading ? "loading" : "content"}>{body}</PaneCrossfade></div>
      {footer}
    </section>
  );
  if (view.loading) return page(<ControlsLoading />);
  const k: ForYouKnobs = view.knobs;
  if (!hasStyle(k, styleId)) return page(<div className="ts-fys-editor is-hidden" />);

  const builtIn = ForYouStyle.builtInOf(styleId);
  const values: ForYouPreset = valuesOf(k, styleId);
  const base: ForYouPreset | null = builtIn === null ? null : (forYouPresets.get(builtIn) as ForYouPreset);
  const changes = base === null ? 0 : changeParts(values, base).length;

  const hintOf = (s: ForYouSlider): Text | null => {
    if (base === null) return null;
    const def = base.sliders.get(s);
    const now = values.sliders.get(s);
    if (now !== def) return text("forYouStyleChangedHint", { value: def === undefined ? r(text("forYouAuto")) : r(stopWord(def)) });
    return null; // still the style's own value: nothing to say; on Auto the Auto reason shows instead
  };

  const row = (s: ForYouSlider): React.ReactElement => {
    const set = values.sliders.get(s);
    const autoStop = a.stopOf(s);
    const stop = set === undefined ? autoStop : set;
    const reason = autoReason(s, a, indexed);
    const hint: Text | null = hintOf(s)
      ?? (set === undefined
        ? text("forYouAutoHint", { stop: r(stopWord(autoStop)), reason: r(reason) })
        : builtIn !== null ? null : text("forYouOwnHint", { stop: r(stopWord(autoStop)) }));
    return (
      <StopSliderRow
        key={s.key}
        title={sliderTitle(s)}
        words={stopWord}
        hint={hint}
        pin={pins?.slider}
        badgePin={pins?.badge}
        auto={{ on: set === undefined, reason: null, onReset: () => ops.setSlider(s, null, styleId) }}
        onExplain={() => toasts.show({ text: text("forYouOnAuto", { reason: r(reason) }) })}
        slider={{
          value: stop, min: 0, max: 4, step: 1, valueText: stopWord(stop),
          ends: { start: text("forYouStopOff"), end: text("forYouStopMost") },
          onChange: (v) => ops.setSlider(s, v, styleId),
        }}
      />
    );
  };

  const body = (
    <div className="ts-fys-editor">
      <p className="ts-fys-editor__name">{styleName(k, styleId)}</p>
      <div className="ts-fys-editor__list">
        <SmoothSliderRow
          componentId="C-Y10"
          title={text("forYouDiscoverFamiliar")}
          value={values.discover}
          step={5}
          pin={pins?.slider}
          format={(v) => String(Math.round(v))}
          ends={{ start: text("feedMoreFamiliar"), end: text("feedMoreSurprises") }}
          hint={base === null || values.discover === base.discover ? null : text("forYouStyleChangedHint", { value: String(Math.round(base.discover)) })}
          onChange={(v) => ops.setDiscover(v, styleId)}
        />
        {ForYouSlider.values.map(row)}
      </div>
    </div>
  );
  const footer = builtIn !== null
    ? <StyleEditorFooter builtIn enabled={isEdited(k, builtIn)} changed={changes} resetPin={pins?.reset} onReset={() => ops.resetStyle(builtIn)} />
    : <StyleEditorFooter builtIn={false} enabled={values.sliders.size > 0} changed={0} resetPin={pins?.reset} onReset={() => ops.resetSliders(styleId)} />;
  return page(body, footer);
}

export interface StyleEditorProps extends Omit<StyleEditorViewProps, "view" | "ops" | "pins"> {
  /** The built settings (createForYouSettings of src/foryou/settings.ts). */
  readonly settings: ForYouSettingsOps;
}

/** The connected editor: follows the settings and draws them. */
export function StyleEditor(props: StyleEditorProps): React.ReactElement {
  const { settings, ...rest } = props;
  const [view, setView] = React.useState<ForYouSettingsViewFull>(() => settings.view());
  React.useEffect(() => {
    setView(settings.view()); // a change between the first render and the subscription
    return settings.subscribe((v) => setView(v));
  }, [settings]);
  return <StyleEditorView {...rest} view={view} ops={settings} />;
}
