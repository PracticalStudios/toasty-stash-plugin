/**
 * FD-11a Window.tsx: the OUTER PART of the Feed's filter window: the window itself (C-F45 container, C-F87 title and
 * frame), its body (C-F81), the search field (C-F46 / C-F82), the Scenes / Galleries control (C-F47 / C-F83) and, in
 * Footer.tsx, the footer (C-F84). The criteria panel (FD-11b), the editors (FD-11c), the name picker (FD-11d) and the
 * saved-filter sheets (FD-11e) are other pieces' parts: the assembly passes them in (`renderEditor`, `valueTextOf`,
 * `onSaved`); this file imports none of those files except FD-11b's panel and its pure state, which it frames.
 *
 * DESKTOP FORM: the kit's TALL sheet. From 600 px of window width it is a side panel at the end edge (at most 420 px
 * wide), drawn over the page with a scrim: it assumes nothing about where the page's content starts. Under 600 px it
 * fills the window and rises from the bottom. This is the form the prototype draws for C-F45 (prototype feed.html,
 * #feed-filter-sheet: `ts-sheet ts-sheet--tall`) and the form the Feed's other tall sheet (settings, FD-10) uses.
 *
 * The window holds NO filter state. Everything visible comes from the panel's state (panelState.ts):
 *   the search text = state.draft.search; the kind control shows when state.mode is "all" and its value is state.kind;
 *   open = state.open. Every control dispatches a panel action:
 *     Apply -> apply            Clear filters -> clearAll        closing (X, scrim, Escape, Back) -> dismiss
 *     Scenes / Galleries -> setKind          search field -> typeSearch
 * The window keeps drawing the last open state while the sheet plays its leaving motion (the state has no draft once
 * closed), so nothing blanks in the 280 ms of the close.
 *
 * Rules and their app lines (feed_sheets.dart = features/feed/ui/feed_sheets.dart):
 *  - Title "Filter feed", always (feedFilterTitle; :223). The app puts no count in the title.
 *  - Focus goes first to the search field (the body's first control; the sheet's rule), the footer buttons are last in the
 *    Tab order, focus returns to the control that was focused when the window opened (the toolbar's filter button).
 *  - Enter in the search field does nothing: the app's field has textInputAction search and no submit handler (:329-346);
 *    the typed text is already in the draft.
 *  - The search field has no clear button (the app's field has no suffix; the prototype's "typed" picture draws one).
 *  - The Scenes / Galleries control shows only in All mode (:356); each kind keeps its own criteria (panelState S7).
 *  - Apply is never disabled (the app's button always has onPressed, :259); Clear filters and Apply both close.
 */
import * as React from "react";
import type { FeedFilterWindowProps, PinnedState } from "../../ui/props";
import { Sheet } from "../../ui/Sheet";
import { Segmented } from "../../ui/Segmented";
import { TextField } from "../../ui/TextField";
import { text, webText } from "../../ui/text";
import type { OverlayHistory } from "../../shell/api";
import { FeedFilterPanel } from "../../filters/ui/Panel";
import type { FeedFilterPanelProps } from "../../filters/ui/Panel";
import type { PanelState } from "../../filters/ui/panelState";
import { FeedFilterFooter } from "./Footer";

/** Inputs of the view that FeedFilterWindowProps lacks (listed in the hand-back as interface lines wanted). */
export interface FeedFilterWindowExtras {
  /** The screen's one OverlayHistory (Back and Escape close the window through it). */
  readonly overlays?: OverlayHistory;
  /** Gallery only: drawn without focus handling, scroll lock or history entry (the kit's staticView). */
  readonly staticView?: boolean;
  /** Gallery only: the app's Apply is never disabled; this draws the disabled look. */
  readonly applyDisabled?: boolean;
  /** Gallery only: forces a look on a control. */
  readonly pins?: {
    readonly search?: PinnedState;
    readonly kind?: PinnedState;
    readonly clear?: PinnedState;
    readonly apply?: PinnedState;
  };
}

/** C-F46 / C-F82: the search field. Controlled; the window's text is the draft's. Enter does nothing (see above). */
export function FeedFilterSearch(props: { readonly value: string; readonly onChange: (v: string) => void; readonly pin?: PinnedState }): React.ReactElement {
  return (
    <TextField componentId="C-F46" icon="search" inputMode="search" placeholder={text("feedSearchHint")} value={props.value}
      onChange={props.onChange} pin={props.pin} />
  );
}

/** C-F47 / C-F83: the Scenes / Galleries control; it hugs its two buttons. The caller draws it in All mode only. The
 *  group's spoken name is the web text "Show" (the app has no name for it). */
export function FeedFilterKind(props: {
  readonly kind: "scenes" | "galleries";
  readonly onKind: (k: "scenes" | "galleries") => void;
  readonly pin?: PinnedState;
}): React.ReactElement {
  return (
    <Segmented<"scenes" | "galleries"> componentId="C-F47" hug label={webText("webFeedModeGroup")} value={props.kind} pin={props.pin}
      options={[{ value: "scenes", text: text("feedModeScenes") }, { value: "galleries", text: text("feedModeGalleries") }]}
      onChange={props.onKind} />
  );
}

/** C-F45 / C-F81 / C-F87: the window as a pure view of FeedFilterWindowProps. `children` is the criteria panel. */
export function FeedFilterWindowView(props: FeedFilterWindowProps & FeedFilterWindowExtras): React.ReactElement {
  const { open, title, search, kind, shortWindow, onSearch, onKind, onClear, onApply, onDismiss, children, overlays, staticView, applyDisabled, pins } = props;
  return (
    <Sheet componentId="C-F45" open={open} tall flush title={title} onDismiss={onDismiss} overlays={overlays} staticView={staticView}
      footer={<FeedFilterFooter onClear={onClear} onApply={onApply} shortWindow={shortWindow} applyDisabled={applyDisabled} pins={{ clear: pins?.clear, apply: pins?.apply }} />}>
      <div className="ts-fs-filter" data-component="C-F81">
        <div className="ts-fs-filter__top">
          <FeedFilterSearch value={search} onChange={onSearch} pin={pins?.search} />
          {kind !== null ? <FeedFilterKind kind={kind} onKind={onKind} pin={pins?.kind} /> : null}
        </div>
        {children}
      </div>
    </Sheet>
  );
}

/** What the Feed assembly passes: the panel's state and dispatch, plus the slots it hands on to the panel. */
export interface FeedFilterWindowConnectedProps extends Pick<FeedFilterPanelProps, "accepts" | "valueTextOf" | "renderEditor" | "onSaved" | "look">, FeedFilterWindowExtras {
  readonly state: PanelState;
  readonly dispatch: FeedFilterPanelProps["dispatch"];
  /** Gallery only (the CSS applies the same rule under 480 px of window height). */
  readonly shortWindow?: boolean;
}

/** The window, connected to the panel's reducer state. */
export function FeedFilterWindow(props: FeedFilterWindowConnectedProps): React.ReactElement {
  const { state, dispatch, accepts, valueTextOf, renderEditor, onSaved, look, overlays, staticView, shortWindow, applyDisabled, pins } = props;
  // A closed state has no draft: keep drawing the last open one while the sheet leaves.
  const last = React.useRef<PanelState | null>(null);
  if (state.open) last.current = state;
  const shown = state.open ? state : last.current;
  const search = shown !== null && shown.draft !== null ? shown.draft.search : "";
  const kind = shown !== null && shown.mode === "all" ? (shown.kind === "scene" ? "scenes" : "galleries") : null;
  return (
    <FeedFilterWindowView
      open={state.open}
      title={text("feedFilterTitle")}
      search={search}
      kind={kind}
      shortWindow={shortWindow === true}
      onSearch={(v) => dispatch({ type: "typeSearch", text: v })}
      onKind={(k) => dispatch({ type: "setKind", kind: k === "scenes" ? "scene" : "gallery" })}
      onClear={() => dispatch({ type: "clearAll" })}
      onApply={() => dispatch({ type: "apply" })}
      onDismiss={() => dispatch({ type: "dismiss" })}
      overlays={overlays}
      staticView={staticView}
      applyDisabled={applyDisabled}
      pins={pins}
    >
      {shown !== null ? (
        <FeedFilterPanel state={shown} dispatch={dispatch} accepts={accepts} valueTextOf={valueTextOf} renderEditor={renderEditor}
          onSaved={onSaved} overlays={overlays} look={look} />
      ) : null}
    </FeedFilterWindowView>
  );
}
