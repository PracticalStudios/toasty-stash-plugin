// FY-03: the For you quick window (C-H42 window, C-Y13 its rows, C-Y14 window rows, C-Y15 "Learning paused" line). Port of
// StashTV-Flutter features/foryou/ui/foryou_quick_window.dart (showForYouQuickWindow, ForYouQuickWindow, ForYouPausedLine).
// Drawing: the kit's AnchoredWindow (C-H42 frame), WindowRow / SwitchRow / WindowCells / WindowPair (C-Y14), QuietLine (C-Y15);
// the one rule of its own is in src/ui/foryou/fy-03.css (the standard window draws style cells as full-width rows).
//
// Layers (as Controls.tsx and Styles.tsx):
//  - ForYouQuickWindowView draws the window from fixed data (the props of ForYouQuickWindowProps in src/ui/props.ts, plus the
//    local extras below). It holds no store: the gallery and the tests draw it from fixed data.
//  - ForYouQuickWindow is the connected window: it follows settings.subscribe and calls settings.selectStyle / setPaused.
//  - LearningPausedLine draws C-Y15 from `paused`; ForYouLearningPausedLine is its connected form (settings + toasts).
//
// What the app does and this port follows (foryou_quick_window.dart):
//  - Rows: one per style (the built-ins, then the user's own, in the engine's order), a divider, the pause switch row, a divider,
//    "All For you settings". Compact (short screen): the style cells in rows of four, then a divider, then the pause row and
//    "All For you settings" side by side. The compact window is 600 px wide; the standard one 280 px (the window's variants).
//  - Until the saved values are read ("loading") the style cells and the pause switch are greyed and do nothing; "All For you
//    settings" is always enabled (as in the app).
//  - The active style: filled (accent tint) with a bold accent label; no check mark.
//  - Tapping a style: selectStyle(id), the window closes, toast "Style: {name}". Tapping the pause row: setPaused(!paused); the window
//    stays open. "All For you settings": the window closes, then onAll (the app pops, then opens the For you page).
//  - Escape closes the window and focus returns to the control that opened it (AnchoredWindow does this; focus return and the
//    history entry are the kit's).
//  - C-Y15: one quiet line "Learning paused" with a pause icon and a "Resume" button, only while learning is paused. Resume: setPaused(false),
//    toast "Learning resumed ({speed})" where speed is the saved speed learning returns to (knobs.resumeLearning).
import * as React from "react";
import type { ForYouQuickWindowProps } from "../ui/props";
import type { PinnedState, Text, ToastHost } from "../ui/props";
import type { OverlayHistory } from "../shell/api";
import { resolveText, text } from "../ui/text";
import { AnchoredWindow, WindowFrame } from "../ui/AnchoredWindow";
import { WindowCells, WindowDivider, WindowPair, WindowRow } from "../ui/WindowRow";
import { SwitchRow } from "../ui/SwitchRow";
import { QuietLine } from "../ui/QuietLine";
import type { ForYouSettingsOps, ForYouSettingsViewFull } from "./settings";
import { styleName } from "./Controls";
import { styleIds } from "./Styles";
import { learningWord } from "./Sliders";
import { classes } from "../ui/Pressable";

/** Local extras the interface type lacks (the type itself is unchanged). */
export interface QuickWindowExtras {
  /** The shell's one OverlayHistory (AnchoredWindow's `overlays`); absent in the gallery and the tests. */
  readonly overlays?: OverlayHistory;
  /** The visible title row. The app hides it under 360 px of height (ForYouQuickWindow.titleMinHeight): the window then keeps
   *  its name for speech only. Default true. */
  readonly showTitle?: boolean;
}

/** Gallery only: forced look on the pause row or the Resume button (the prototype's hover / focus pictures). */
export interface QuickPinExtras {
  readonly pausePin?: PinnedState;
  readonly resumePin?: PinnedState;
}

/** The app's WindowBreakpoints.shortHeight (lib/app/shell/window_class.dart:17): under it the window is the compact one. */
export const QUICK_SHORT_HEIGHT = 480;
/** The app's ForYouQuickWindow.titleMinHeight: under it the title row is not shown. */
export const QUICK_TITLE_MIN_HEIGHT = 360;
/** The app's ForYouQuickWindow.styleColumns: style cells per line in the compact window. */
export const QUICK_CELLS_PER_LINE = 4;

/** Gallery only: the static form (as StyleMenuStatic and the Dialog's staticView). When `staticStyle` is set, the box is drawn
 *  inline at that style (top and left set by hand, inside a transformed stage) with the kit's WindowFrame: no portal, placement,
 *  barrier, focus or history entry. Without it the window is the portal form the app uses. */
export interface QuickStaticExtras {
  readonly staticStyle?: React.CSSProperties;
}

export type QuickWindowViewProps = ForYouQuickWindowProps & QuickWindowExtras & QuickPinExtras & QuickStaticExtras;

/** C-H42 with C-Y13 and C-Y14: the window drawn from fixed data. Closed (open false): draws nothing. */
export function ForYouQuickWindowView(props: QuickWindowViewProps): React.ReactElement | null {
  const { open, anchor, state, compact, styles, paused, onSelectStyle, onPause, onAll, onDismiss, overlays, pausePin, staticStyle } = props;
  const showTitle = props.showTitle !== false;
  const ready = state === "ready";
  const cells = styles.map((s) => (
    <WindowRow
      key={s.id}
      componentId="C-Y14"
      kind="cell"
      text={s.name}
      selected={ready && s.active}
      disabled={!ready}
      onPress={() => onSelectStyle(s.id)}
    />
  ));
  const pause = (
    <SwitchRow
      componentId="C-Y14"
      form="row"
      text={text("forYouPauseLearning")}
      icon="pause"
      on={paused}
      disabled={!ready}
      pin={pausePin}
      onChange={(on) => onPause(on)}
    />
  );
  const all = (
    <WindowRow componentId="C-Y14" kind="nav" icon="tune" text={text("forYouAllSettings")} onPress={() => onAll()} />
  );
  // B6: the styles scroll when the window is short of room; the pause row and "All For you settings" are the window's footer and stay
  // in view (the app keeps the whole column under the chip: foryou_quick_window.dart:44-46).
  let body: React.ReactNode;
  let foot: React.ReactNode;
  if (compact) {
    const lines: React.ReactNode[] = [];
    for (let i = 0; i < cells.length; i += QUICK_CELLS_PER_LINE) {
      lines.push(<WindowCells key={"line-" + i}>{cells.slice(i, i + QUICK_CELLS_PER_LINE)}</WindowCells>);
    }
    body = lines;
    foot = (
      <WindowPair>
        {pause}
        {all}
      </WindowPair>
    );
  } else {
    body = cells;
    foot = (
      <>
        {pause}
        <WindowDivider />
        {all}
      </>
    );
  }
  const cls = classes("ts-fy-03-quick", compact ? "ts-fy-03-quick--compact" : "");
  const box = <div className={cls}>{body}</div>;
  const footer = (
    <div className={classes(cls, "ts-fy-03-foot")}>
      <WindowDivider />
      {foot}
    </div>
  );
  const variant = compact ? "compact" : "quick";
  const title = showTitle ? text("forYouQuickTitle") : undefined;
  if (staticStyle !== undefined) {
    if (!open) return null;
    return (
      <WindowFrame componentId="C-H42" open variant={variant} title={title} ariaLabel={text("forYouQuickTitle")} footer={footer} style={staticStyle}>
        {box}
      </WindowFrame>
    );
  }
  return (
    <AnchoredWindow
      componentId="C-H42"
      open={open}
      anchor={anchor}
      align="start"
      fitFrame
      variant={variant}
      title={title}
      ariaLabel={text("forYouQuickTitle")}
      overlays={overlays}
      footer={footer}
      onDismiss={onDismiss}
    >
      {box}
    </AnchoredWindow>
  );
}

/** Subscribes to the settings view (the same pattern as ForYouControls in Controls.tsx). */
function useSettingsView(settings: ForYouSettingsOps): ForYouSettingsViewFull {
  const [view, setView] = React.useState<ForYouSettingsViewFull>(() => settings.view());
  React.useEffect(() => {
    setView(settings.view()); // a change between the first render and the subscription
    return settings.subscribe((v) => setView(v));
  }, [settings]);
  return view;
}

export interface ForYouQuickWindowConnectedProps extends QuickWindowExtras {
  /** The built settings (createForYouSettings of src/foryou/settings.ts). */
  readonly settings: ForYouSettingsOps;
  readonly toasts: ToastHost;
  readonly open: boolean;
  /** The For you chip the window hangs from. */
  readonly anchor: HTMLElement | null;
  /** Default: the viewport is under the app's short-screen height (QUICK_SHORT_HEIGHT). */
  readonly compact?: boolean;
  /** "All For you settings": the caller opens the For you page. The window is closed (onDismiss) before it is called. */
  readonly onAll: () => void;
  /** Closes the window (Escape, a tap outside, Back, or a row that ends the window). */
  readonly onDismiss: () => void;
}

/** The connected quick window: follows the settings, applies the rows' operations, shows the style toast. */
export function ForYouQuickWindow(props: ForYouQuickWindowConnectedProps): React.ReactElement | null {
  const { settings, toasts, open, anchor, onAll, onDismiss, overlays } = props;
  const view = useSettingsView(settings);
  const k = view.knobs;
  const ready = !view.loading;
  const compact = props.compact ?? window.innerHeight < QUICK_SHORT_HEIGHT;
  const showTitle = props.showTitle ?? window.innerHeight >= QUICK_TITLE_MIN_HEIGHT;
  const styles = styleIds(k).map((id) => ({ id, name: styleName(k, id), active: ready && k.activeId === id }));
  return (
    <ForYouQuickWindowView
      open={open}
      anchor={anchor}
      state={ready ? "ready" : "loading"}
      compact={compact}
      styles={styles}
      paused={k.paused}
      onSelectStyle={(id) => {
        const name = styleName(k, id);
        settings.selectStyle(id);
        onDismiss();
        toasts.show({ text: text("forYouStyleToast", { name }) });
      }}
      onPause={(on) => settings.setPaused(on)}
      onAll={() => {
        onDismiss();
        onAll();
      }}
      onDismiss={onDismiss}
      overlays={overlays}
      showTitle={showTitle}
    />
  );
}

/** C-Y15: the quiet "Learning paused" line with Resume; nothing while learning is on (the app's SizedBox.shrink). */
export function LearningPausedLine(props: { readonly paused: boolean; readonly onResume: () => void } & QuickPinExtras): React.ReactElement | null {
  if (!props.paused) return null;
  return (
    <QuietLine
      componentId="C-Y15"
      icon="pause"
      text={text("forYouLearningPaused")}
      action={{ text: text("forYouResume"), onPress: props.onResume }}
      pin={props.resumePin}
    />
  );
}

/** The connected C-Y15 line: follows the settings; Resume sets learning on and shows the "Learning resumed" toast. */
export function ForYouLearningPausedLine(props: { readonly settings: ForYouSettingsOps; readonly toasts: ToastHost }): React.ReactElement | null {
  const view = useSettingsView(props.settings);
  const onResume = (): void => {
    const speed: Text = learningWord(view.knobs.resumeLearning);
    props.settings.setPaused(false);
    props.toasts.show({ text: text("forYouLearningResumed", { speed: resolveText(speed) }) });
  };
  return <LearningPausedLine paused={view.paused} onResume={onResume} />;
}
