// FY-02: the For you controls page (C-Y01..C-Y05, C-Y11, C-Y12, C-Y17..C-Y23; the sliders are Sliders.tsx). Port of
// foryou_settings_panel.dart (the page) and foryou_controls.dart (headings, divider, style radio card, switch row, paused note).
// Drawing: prototype components/foryou.css, shipped as src/ui/foryou/fy-02.css (a screens style).
//
// Two layers:
//  - ForYouControlsView draws one settings view (ForYouSettingsViewFull) and calls the named operations it is given. It holds no
//    store: the gallery and the tests draw it from fixed data.
//  - ForYouControls is the connected page: it reads `settings.view()`, follows `settings.subscribe` and passes the operations of
//    `settings` (selectStyle, setLearning, setHome, reset, showHidden) to the view. The page is a screen of its own at
//    /plugins/toasty/for-you (a page, not a settings page of the plugin: scope correction 1); `form` "panel" draws the same
//    page without the page's centered column, for a sheet (the assembly's side panel).
// What the page draws, in the app's order: Style (the style list), Customize, Home For you (Videos and Galleries switches, the
// mix or the one-kind note), Learning (speed slider, the paused note or the sub-line), Feed mix (only when `showFeedMix`),
// Never show, hidden cards, Reset all preferences with its confirm dialog. While the store has no state it draws the loading
// look (a spinner), never defaults. A refused "turn the last kind off" shows the toast "Keep at least one on" (the page checks
// it itself: settings.setHome only logs the refusal).
import * as React from "react";
import type { ReactNode } from "react";
import type { IconName, PinnedState, StyleCardProps, Text, ToastHost } from "../ui/props";
import type { OverlayHistory } from "../shell/api";
import { resolveText, text } from "../ui/text";
import { Pressable, classes } from "../ui/Pressable";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { IconButton } from "../ui/IconButton";
import { Radio } from "../ui/Radio";
import { Switch } from "../ui/Switch";
import { PaneCrossfade } from "../ui/PaneCrossfade";
import { Spinner } from "../ui/Spinner";
import { SlowNote } from "./SlowNote";
import { SectionLabel } from "../ui/OptionRow";
import { ForYouSlider, ForYouStyle, HomeForYouContent, forYouPresets } from "../engine/knobs";
import type { ForYouKnobs, ForYouPreset } from "../engine/knobs";
import { isEdited, valuesOf, ownOf } from "../engine/styles";
import type { ForYouSettingsOps, ForYouSettingsViewFull } from "./settings";
import { SmoothSliderRow, StopSliderRow, learningWord, stopWord } from "./Sliders";

// ---------------------------------------------------------------------------------------------------------------------
// Words of the page (foryou_strings.dart ForYouStrings): style names and lines, the Customize line
// ---------------------------------------------------------------------------------------------------------------------

const r = (t: Text): string => resolveText(t);

function sliderName(s: ForYouSlider): Text {
  if (s === ForYouSlider.favorites) return text("forYouSliderFavorites");
  if (s === ForYouSlider.unwatched) return text("forYouSliderUnwatched");
  if (s === ForYouSlider.recent) return text("forYouSliderRecent");
  if (s === ForYouSlider.rating) return text("forYouSliderRating");
  if (s === ForYouSlider.popular) return text("forYouSliderPopular");
  return text("forYouSliderSimilar");
}

function builtInName(b: ForYouStyle): Text {
  if (b === ForYouStyle.fresh) return text("forYouStyleFresh");
  if (b === ForYouStyle.favorites) return text("forYouStyleFavorites");
  if (b === ForYouStyle.deepCuts) return text("forYouStyleDeepCuts");
  return text("forYouStyleBalanced");
}

/** Style `id`'s name: a built-in's, an own style's ("My style" for the one kept from the old Custom). */
export function styleName(k: ForYouKnobs, id: string): string {
  const b = ForYouStyle.builtInOf(id);
  if (b !== null) return r(builtInName(b));
  const own = ownOf(k, id);
  const name = own === null ? "" : own.name;
  return name === "" ? r(text("forYouMyStyle")) : name;
}

/** What `v` changes from `base`, as "Rating Most" / "Discover 65" (ForYouStrings.parts). */
export function changeParts(v: ForYouPreset, base: ForYouPreset): string[] {
  const out: string[] = [];
  if (v.discover !== base.discover) out.push(r(text("forYouStyleDiscoverValue", { value: Math.round(v.discover) })));
  for (const s of ForYouSlider.values) {
    const a = v.sliders.get(s);
    const b = base.sliders.get(s);
    if (a !== b) out.push(r(text("forYouStylePart", { name: r(sliderName(s)), value: a === undefined ? r(text("forYouAuto")) : r(stopWord(a)) })));
  }
  return out;
}

/** The line under style `id`'s card: a built-in's description or "Edited: ..."; an own style's changes from all-Auto (ForYouStrings.styleLine). */
export function styleLine(k: ForYouKnobs, id: string): string {
  const b = ForYouStyle.builtInOf(id);
  const v = valuesOf(k, id);
  if (b === null) {
    const parts = changeParts(v, forYouPresets.get(ForYouStyle.balanced) as ForYouPreset);
    return parts.length === 0 ? r(text("forYouStyleOwnAllAuto")) : parts.join(", ");
  }
  if (isEdited(k, b)) return r(text("forYouStyleEditedLine", { changes: changeParts(v, forYouPresets.get(b) as ForYouPreset).join(", ") }));
  if (b === ForYouStyle.fresh) return r(text("forYouStyleFreshDesc"));
  if (b === ForYouStyle.favorites) return r(text("forYouStyleFavoritesDesc"));
  if (b === ForYouStyle.deepCuts) return r(text("forYouStyleDeepCutsDesc"));
  return r(text("forYouStyleBalancedDesc"));
}

/** The Customize row's line for the active style (ForYouStrings.customizeLine). `discover` is the saved Discover. */
export function customizeLine(k: ForYouKnobs, discover: number): string {
  const name = styleName(k, k.activeId);
  const b = ForYouStyle.builtInOf(k.activeId);
  if (b !== null) {
    const n = changeParts(valuesOf(k, k.activeId), forYouPresets.get(b) as ForYouPreset).length;
    return n === 0 ? name : r(text("forYouCustomizeStyle", { name, state: r(text("forYouCustomizeChanged", { count: n })) }));
  }
  const changed = k.changed + (discover !== 50 ? 1 : 0);
  return r(text("forYouCustomizeStyle", { name, state: changed === 0 ? r(text("forYouCustomizeAllAuto")) : r(text("forYouCustomizeChanged", { count: changed })) }));
}

// ---------------------------------------------------------------------------------------------------------------------
// Small parts
// ---------------------------------------------------------------------------------------------------------------------

/** C-Y02: icon, bold title, optional muted sub-line. The title wraps and is never cut. */
export function SectionHeading(props: { readonly icon: IconName; readonly title: Text; readonly sub?: Text }): React.ReactElement {
  return (
    <div className="ts-fy-heading" data-component="C-Y02">
      <span className={"ts-icon ts-icon--" + props.icon + " ts-fy-heading__icon"} aria-hidden="true" />
      <div className="ts-fy-heading__text">
        <h3 className="ts-fy-heading__title">{r(props.title)}</h3>
        {props.sub ? <p className="ts-fy-heading__sub">{r(props.sub)}</p> : null}
      </div>
    </div>
  );
}

/** C-Y03. */
export function SectionDivider(props: { readonly stacked?: boolean } = {}): React.ReactElement {
  // `stacked`: the divider between the two columns' contents; it shows only while the page is one column (DL-07: none between columns).
  return <hr className={classes("ts-fy-divider", props.stacked ? "ts-fy-divider--stacked" : "")} data-component="C-Y03" />;
}

/** Inputs of the style card that StyleCardProps cannot express (the type is unchanged). */
export interface StyleCardView extends StyleCardProps {
  /** The one-line description as words already put together (an own style's changes are built from several texts). */
  readonly line?: string;
  /** The ⋮ button's spoken name; default "More for <name>". */
  readonly moreLabel?: Text;
  /** Forces the look of the ⋮ button (gallery only). */
  readonly morePin?: PinnedState;
}

/** C-Y04 / C-Y05: a style as a radio card. The whole card is one tap target (the main button); the ⋮ is a second button at the end. */
export function StyleCard(props: StyleCardView): React.ReactElement {
  const { name, description, line, selected, edited, own, dimmed, onStyleMenu, onPress, pin, disabled, moreLabel, morePin } = props;
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const nameText = typeof name === "string" ? name : r(name);
  const desc = line !== undefined ? line : description ? r(description) : "";
  const hasMore = onStyleMenu !== undefined;
  return (
    <div
      ref={rootRef}
      className={classes("ts-fy-style", hasMore || own ? "ts-fy-style--own" : "ts-fy-style--no-more", selected ? "is-selected" : "", dimmed ? "is-dimmed" : "", pin === "hover" ? "is-hover" : "", pin === "pressed" ? "is-pressed" : "")}
      data-component="C-Y04"
    >
      <Pressable
        className="ts-fy-style__main"
        labelText={(edited ? nameText + ", " + r(text("forYouStyleEdited")) : nameText) + (desc ? ". " + desc : "")}
        attrs={{ role: "radio", "aria-checked": selected ? "true" : "false" }}
        pin={pin === "focus" ? "focus" : undefined}
        disabled={disabled}
        onPress={onPress}
      >
        <Radio checked={selected} decorative onChange={() => undefined} />
        <span className="ts-fy-style__text">
          <span className="ts-fy-style__line">
            <span className="ts-fy-style__name">{nameText}</span>
            {edited ? <span className="ts-fy-tag" data-component="C-Y05">{r(text("forYouStyleEdited"))}</span> : null}
          </span>
          {desc ? <span className="ts-fy-style__desc">{desc}</span> : null}
        </span>
      </Pressable>
      {hasMore ? (
        <IconButton
          icon="more-vert"
          variant="muted"
          label={moreLabel ?? text("forYouStyleMore", { name: nameText })}
          pin={morePin}
          onPress={() => {
            const button = rootRef.current ? rootRef.current.querySelector<HTMLElement>(".ts-icon-btn") : null;
            if (button && onStyleMenu) onStyleMenu(button);
          }}
        />
      ) : null}
    </div>
  );
}

/** C-Y11: a switch row. One control: the whole row is a button with role "switch"; `locked` (the last kind that is on) shows the lock. */
export function FySwitchRow(props: {
  readonly title: Text;
  readonly sub?: Text;
  readonly on: boolean;
  readonly locked?: boolean;
  readonly pin?: PinnedState;
  readonly onChange: (on: boolean) => void;
}): React.ReactElement {
  const { title, sub, on, locked, pin, onChange } = props;
  return (
    <Pressable
      className={classes("ts-fy-switch-row", sub ? "ts-fy-switch-row--sub" : "", locked ? "ts-fy-switch-row--locked" : "")}
      componentId="C-Y11"
      attrs={{ role: "switch", "aria-checked": on ? "true" : "false", "aria-disabled": locked ? "true" : undefined }}
      pin={pin}
      onPress={() => onChange(!on)}
    >
      <span className="ts-fy-switch-row__text">
        <span className="ts-fy-switch-row__title">{r(title)}</span>
        {sub ? <span className="ts-fy-switch-row__sub">{r(sub)}</span> : null}
      </span>
      <Switch on={on} inert locked={locked} />
    </Pressable>
  );
}

/** C-Y12: the amber note under the learning slider while learning is paused. */
export function PausedNote(): React.ReactElement {
  return (
    <div className="ts-fy-paused" data-component="C-Y12" role="note">
      <span className="ts-icon ts-icon--pause ts-fy-paused__icon" aria-hidden="true" />
      <p className="ts-fy-paused__text">{r(text("forYouPausedNote"))}</p>
    </div>
  );
}

/** C-Y23: the muted note under the Home switches when only one kind is on. */
export function HomeKindNote(props: { readonly kind: "videos" | "galleries" }): React.ReactElement {
  return <p className="ts-fy-note" data-component="C-Y23">{r(props.kind === "videos" ? text("forYouHomeVideosOnly") : text("forYouHomeGalleriesOnly"))}</p>;
}

/** C-Y17 / C-Y18: a row that leads to another page (icon, title, sub-line, chevron). */
export function NavRow(props: {
  readonly componentId: "C-Y17" | "C-Y18";
  readonly icon: IconName;
  readonly title: Text;
  readonly sub: string;
  readonly pin?: PinnedState;
  readonly onPress: () => void;
}): React.ReactElement {
  return (
    <Pressable className="ts-fy-row" componentId={props.componentId} pin={props.pin} onPress={props.onPress}>
      <span className={"ts-icon ts-icon--" + props.icon + " ts-fy-row__icon"} aria-hidden="true" />
      <span className="ts-fy-row__text">
        <span className="ts-fy-row__title">{r(props.title)}</span>
        <span className="ts-fy-row__sub">{props.sub}</span>
      </span>
      <span className="ts-fy-row__end"><span className="ts-icon ts-icon--chevron-right" aria-hidden="true" /></span>
    </Pressable>
  );
}

/** C-Y19: "No hidden cards", or "N hidden cards" with a Show again button. */
export function HiddenRow(props: { readonly count: number; readonly buttonPin?: PinnedState; readonly onShowAgain: () => void }): React.ReactElement {
  const { count, onShowAgain, buttonPin } = props;
  return (
    <div className="ts-fy-row ts-fy-row--static" data-component="C-Y19">
      <span className="ts-icon ts-icon--visibility-off ts-fy-row__icon" aria-hidden="true" />
      <span className="ts-fy-row__text">
        <span className="ts-fy-row__title">{r(count === 0 ? text("forYouNoHidden") : text("feedHiddenCount", { count }))}</span>
      </span>
      {count > 0 ? (
        <span className="ts-fy-row__end"><Button variant="text" size="sm" text={text("feedShowHidden")} pin={buttonPin} onPress={onShowAgain} /></span>
      ) : null}
    </div>
  );
}

/** C-Y22: the loading look. The page is drawn at once in the shape of its rows (the kit's skeleton boxes, no words); the spinner
 *  (named, after the kit's show delay) is the cue that the load goes on. The app draws the spinner alone (panel:78-83); the
 *  skeleton is the owner's rule for a load longer than the spinner delay (FU1 item 1). */
export function ControlsLoading(): React.ReactElement {
  const box = (cls: string, key: number): React.ReactElement => <span key={key} className={"ts-skeleton " + cls} aria-hidden="true" />;
  return (
    <div className="ts-fy-loading">
      {/* The slow-backend line sits first so it is on screen at large text, not below the skeleton rows. */}
      <SlowNote />
      <div className="ts-fy-skel" aria-hidden="true">
        {box("ts-fy-skel__head", 0)}
        {[1, 2, 3, 4].map((i) => box("ts-fy-skel__card", i))}
        {box("ts-fy-skel__head", 5)}
        {[6, 7, 8].map((i) => box("ts-fy-skel__row", i))}
      </div>
      <Spinner label={text("homeLoading")} size="sm" />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The reset dialog (C-Y21): the kit's Dialog (src/ui/Dialog.tsx) with this page's texts.
// ---------------------------------------------------------------------------------------------------------------------

export interface ResetDialogProps {
  readonly open: boolean;
  /** The screen's one OverlayHistory (the browser's Back closes the dialog). Absent only in the gallery and tests. */
  readonly overlays?: OverlayHistory;
  /** Gallery: drawn as it is, with no focus handling, history entry or key handling. */
  readonly staticView?: boolean;
  readonly cancelPin?: PinnedState;
  readonly confirmPin?: PinnedState;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}

/** C-Y21: "Reset all preferences?" with the body text, Cancel (text button) and Reset (danger). Escape, Back, a click outside and Cancel close it
 *  with no change; Reset calls onConfirm. Focus goes to Cancel when it opens (the safe choice) and returns to the opener when it closes. */
export function ResetDialog(props: ResetDialogProps): React.ReactElement | null {
  const { open, overlays, staticView, cancelPin, confirmPin, onCancel, onConfirm } = props;
  return (
    <Dialog
      componentId="C-Y21"
      open={open}
      title={text("forYouResetTitle")}
      body={resolveText(text("forYouResetConfirm"))}
      confirm={{ text: text("feedReset"), danger: true, onConfirm }}
      cancel={{ text: text("feedCancel"), onCancel }}
      onDismiss={onCancel}
      overlays={overlays}
      staticView={staticView}
      cancelPin={cancelPin}
      confirmPin={confirmPin}
    />
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------------------------------------------------

/** The operations of the settings that the view calls (a part of ForYouSettingsOps). */
export type ControlsOps = Pick<ForYouSettingsOps, "selectStyle" | "setLearning" | "setHome" | "reset" | "showHidden">;

export interface ForYouControlsViewProps {
  readonly view: ForYouSettingsViewFull;
  readonly ops: ControlsOps;
  /** "page": the page at its own address (a centered column); "panel": the same page inside a sheet. */
  readonly form: "page" | "panel";
  /** The Feed's shortcut shows the Feed's own scene and gallery mix; Settings > For you does not (O-F31). */
  readonly showFeedMix: boolean;
  /** What is on the Never show list; null or all zero: "Nothing yet". */
  readonly neverShowCounts: { readonly performers: number; readonly studios: number; readonly tags: number } | null;
  readonly toasts: ToastHost;
  readonly overlays?: OverlayHistory;
  /** The Feed's own mix changed (scenes or galleries, 0..100). The For you settings object has no operation for it: the Feed's settings write it. */
  readonly onFeedMix?: (key: "sceneMix" | "galleryMix", value: number) => void;
  /** The rows that lead elsewhere: Never show (FY-05's page), Customize (FY-04's editor, given the active style's id). */
  readonly onNeverShow: () => void;
  readonly onCustomize: (styleId: string) => void;
  /** The ⋮ of a style card (FY-04's menu); absent: the cards have no ⋮. */
  readonly onStyleMenu?: (styleId: string, anchor: HTMLElement) => void;
  /** FY-04's style list (built-ins, "Your styles", cards, "New style") in place of the simple list drawn here. */
  readonly styleList?: ReactNode;
  /** Gallery only: the reset dialog is shown open and static. */
  readonly resetOpen?: boolean;
  /** Gallery only: hover or focus looks forced on the page's rows. */
  readonly pins?: { readonly customize?: PinnedState; readonly never?: PinnedState; readonly showAgain?: PinnedState; readonly reset?: PinnedState };
}

const neverSub = (c: ForYouControlsViewProps["neverShowCounts"]): string => {
  const parts: string[] = [];
  if (c !== null) {
    if (c.performers > 0) parts.push(r(text("forYouNeverPerformerCount", { count: c.performers })));
    if (c.studios > 0) parts.push(r(text("forYouNeverStudioCount", { count: c.studios })));
    if (c.tags > 0) parts.push(r(text("forYouNeverTagCount", { count: c.tags })));
  }
  return parts.length === 0 ? r(text("forYouNeverNothing")) : parts.join(" · ");
};

/** The simple style list: the four built-ins, then "Your styles" and the own styles. */
function StyleCards(props: { readonly view: ForYouSettingsViewFull; readonly ops: ControlsOps; readonly onStyleMenu?: ForYouControlsViewProps["onStyleMenu"] }): React.ReactElement {
  const { view, ops, onStyleMenu } = props;
  const k = view.knobs;
  const card = (id: string): React.ReactElement => {
    const b = ForYouStyle.builtInOf(id);
    return (
      <StyleCard
        key={id}
        name={styleName(k, id)}
        line={styleLine(k, id)}
        selected={k.activeId === id}
        edited={b !== null && isEdited(k, b)}
        own={b === null}
        onStyleMenu={onStyleMenu ? (anchor) => onStyleMenu(id, anchor) : undefined}
        onPress={() => ops.selectStyle(id)}
      />
    );
  };
  return (
    <>
      <div className="ts-fy-page__list" role="radiogroup" aria-label={r(text("forYouStyleHeading"))}>
        {ForYouStyle.builtIns.map((s) => card(s.key))}
        {k.own.length > 0 ? <SectionLabel text={text("forYouYourStyles")} /> : null}
        {k.own.map((o) => card(o.id))}
      </div>
    </>
  );
}

/** The page of the controls, drawn from one settings view. */
export function ForYouControlsView(props: ForYouControlsViewProps): React.ReactElement {
  const { view, ops, form, showFeedMix, neverShowCounts, toasts, overlays, onFeedMix, onNeverShow, onCustomize, onStyleMenu, styleList, pins } = props;
  const [resetting, setResetting] = React.useState(props.resetOpen === true);
  const root = classes("ts-fy-page", form === "page" ? "ts-fy-page--column" : "");
  if (view.loading) {
    return <PaneCrossfade contentKey="loading"><section className={root} data-component="C-Y01" aria-label={r(text("forYouSettingsTitle"))}><ControlsLoading /></section></PaneCrossfade>;
  }
  const k = view.knobs;
  const home = view.home;
  const both = home.videos && home.galleries;
  const toggle = (videos: boolean, galleries: boolean): void => {
    if (!videos && !galleries) { toasts.show({ text: text("forYouKeepOne") }); return; } // settings.setHome only logs this refusal
    ops.setHome(new HomeForYouContent({ videos, galleries, mix: home.mix }));
  };
  const reset = (): void => {
    setResetting(false);
    ops.reset();
    toasts.show({ text: text("forYouResetDone") });
  };
  return (
    <PaneCrossfade contentKey="content">
    <section className={root} data-component="C-Y01" aria-label={r(text("forYouSettingsTitle"))}>
      <div className="ts-fy-cols">
      <div className="ts-fy-grid">
      <div className="ts-fy-col ts-fy-col--start">
      <SectionHeading icon="sparkle" title={text("forYouStyleHeading")} />
      {styleList !== undefined ? styleList : <StyleCards view={view} ops={ops} onStyleMenu={onStyleMenu} />}
      <NavRow componentId="C-Y18" icon="tune" title={text("forYouCustomize")} sub={customizeLine(k, view.feed.discoverVsFamiliar)} pin={pins?.customize} onPress={() => onCustomize(k.activeId)} />
      <SectionDivider stacked />
      </div>

      <div className="ts-fy-col ts-fy-col--end">
      <SectionHeading icon="nav-home-outline" title={text("forYouHomeHeading")} />
      <FySwitchRow title={text("forYouHomeVideos")} on={home.videos} locked={home.videos && !home.galleries} onChange={(on) => toggle(on, home.galleries)} />
      <FySwitchRow title={text("forYouHomeGalleries")} on={home.galleries} locked={home.galleries && !home.videos} onChange={(on) => toggle(home.videos, on)} />
      {both ? (
        <SmoothSliderRow
          componentId="C-Y10"
          title={text("forYouHomeMix")}
          value={home.mix}
          step={10}
          format={(v) => text("forYouHomeMixValue", { percent: Math.round(v) })}
          ends={{ start: text("forYouHomeMoreGalleries"), end: text("forYouHomeMoreVideos") }}
          onChange={(v) => ops.setHome(new HomeForYouContent({ videos: home.videos, galleries: home.galleries, mix: v }))}
        />
      ) : <HomeKindNote kind={home.videos ? "videos" : "galleries"} />}
      <SectionDivider />

      <SectionHeading icon="clock" title={text("forYouLearningHeading")} />
      <StopSliderRow
        title={text("forYouLearningLabel")}
        words={learningWord}
        warn={k.paused}
        auto={null}
        slider={{
          value: k.learning, min: 0, max: 4, step: 1, valueText: learningWord(k.learning),
          ends: { start: text("forYouLearnPaused"), end: text("forYouLearnVeryFast") },
          onChange: (v) => ops.setLearning(v),
        }}
      />
      {k.paused ? <PausedNote /> : null}
      <SectionDivider />

      {showFeedMix ? (
        <>
          <SectionHeading icon="shuffle" title={text("forYouFeedMixHeading")} />
          <SmoothSliderRow componentId="C-Y16" title={text("feedSceneMix")} value={view.feed.sceneMix} step={1} format={(v) => String(Math.round(v))} onChange={(v) => { if (onFeedMix) onFeedMix("sceneMix", v); }} />
          <SmoothSliderRow componentId="C-Y16" title={text("feedGalleryMix")} value={view.feed.galleryMix} step={1} format={(v) => String(Math.round(v))} onChange={(v) => { if (onFeedMix) onFeedMix("galleryMix", v); }} />
          <SectionDivider />
        </>
      ) : null}

      <NavRow componentId="C-Y17" icon="block" title={text("forYouNeverShow")} sub={neverSub(neverShowCounts)} pin={pins?.never} onPress={onNeverShow} />
      <HiddenRow count={view.hidden.length} buttonPin={pins?.showAgain} onShowAgain={() => ops.showHidden("all")} />
      <div className="ts-fy-page__actions">
        <Button componentId="C-Y20" variant="danger" expand={form !== "page"} text={text("feedResetAll")} pin={pins?.reset} onPress={() => setResetting(true)} />
      </div>
      </div>
      </div>
      </div>
      <ResetDialog open={resetting} overlays={overlays} staticView={props.resetOpen === true} onCancel={() => setResetting(false)} onConfirm={reset} />
    </section>
    </PaneCrossfade>
  );
}

export interface ForYouControlsProps extends Omit<ForYouControlsViewProps, "view" | "ops" | "resetOpen" | "pins"> {
  /** The built settings (createForYouSettings of src/foryou/settings.ts). */
  readonly settings: ForYouSettingsOps;
}

/** The connected page: follows the settings and draws them. */
export function ForYouControls(props: ForYouControlsProps): React.ReactElement {
  const { settings, ...rest } = props;
  const [view, setView] = React.useState<ForYouSettingsViewFull>(() => settings.view());
  React.useEffect(() => {
    setView(settings.view()); // a change between the first render and the subscription
    return settings.subscribe((v) => setView(v));
  }, [settings]);
  return <ForYouControlsView {...rest} view={view} ops={settings} />;
}
