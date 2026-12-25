/**
 * Interface file of the UI kit and the screens' components (W0-TYPES-B): one props type per component family of
 * .planning/plugin/UI-COMPONENTS.md, the map from every built component id to its props type (ComponentPropsById),
 * The shell's seams (routes, navigation, notices, overlay history, key layer, theme choice) are in src/shell/api.ts
 * (review ruling Q-B3). Types and signatures only; every body throws `not built: <piece>`.
 * Scope correction 1: no props for a plugin settings page (C-S01..C-S08), the Appearance screen (C-T01..C-T30), Browse
 * (C-N09), the icon rail (C-N04), the bottom bar (C-N07) or the app's search screen (every C-SE id that
 * UI-COMPONENTS.md lists as not built). The Feed sheet's Verify index row (C-F44) is built again (BACKEND-CONTRACT
 * 5.4). ON HOLD: owner decision, scope correction 1 item 12 (UI-08, C-F28, C-R16).
 *
 * Implemented by (piece: file), per family (the ids each family serves are on the family's type):
 *   UI-01 Button.tsx, IconButton.tsx, Pressable.tsx               UI-02 Chip.tsx
 *   UI-03 Toast.tsx, toasts.ts (ToastHost)                            UI-04 Sheet.tsx, OptionRow.tsx
 *   UI-05 AnchoredWindow.tsx, WindowRow.tsx, SwitchRow.tsx            UI-06 Skeleton.tsx, Spinner.tsx, StateBlock.tsx
 *   UI-07 LikeButton.tsx, Rating.tsx, Performer.tsx                   UI-08 ON HOLD (scope correction 1 item 12)
 *   UI-09 Menu.tsx, cardMenus.ts                                      UI-10 Picture.tsx, PreviewHover.ts (+ C-W16)
 *   UI-11 VirtualList.tsx                                             UI-12 Fold.tsx
 *   UI-13 the form controls of forms.css (switch, slider, segmented, field, check, radio, stars; review ruling Q-B9).
 *   Screens: HM-02..HM-07, FD-02..FD-12, FD-11a..FD-11e, RL-04..RL-15, FY-02..FY-06, SR-02, SR-03, IN-01 (each type
 *     names its piece).
 * Called by: every .tsx piece and the assembly pieces (HM-08, FD-14, RL-16, SR-INT, FY-07, SH-INT), WEB-01, T-UI-*.
 * Mirrors: UI-COMPONENTS.md (Variants and States columns; round-4 rulings), the prototype's
 *   .planning/plugin/prototype/components/*.css (class names and data-component ids, copied unchanged), PLAN B11
 *   (addresses), B18 (mouse and keyboard ways, the single key map), B15 (Stash's key library), CONVENTIONS "Screens".
 *
 * RULES (binding; a type cannot say them):
 * U1  Text. Every user-visible text a component draws from the UI's own copy is a `Text` (a key of the strings table
 *     with its typed parameters, src/core/strings.ts, or of the web table src/core/stringsWeb.ts), never a string
 *     literal; a missing or misnamed key or parameter fails the type check. Server data (titles, names, counts) is a
 *     plain string or number in a field named for the data (`title`, `name`, `count`).
 * U2  No data clients. No props type here holds a GqlClient, BackendClient, UserStore, StashData or a controller
 *     object (core rule R1); data comes in as values, actions as callbacks. A component that must read on demand (the
 *     name picker) gets a bound async callback returning Result.
 * U3  States that are CSS are not props: hover, keyboard focus and pressed are drawn by :hover / :focus-visible /
 *     :active; `pin` forces them (the prototype's is-hover / is-focus / is-pressed classes) for visual tests only.
 *     Loading, empty, error, selected, disabled and the like are props where a row lists them.
 * U4  Callbacks are named on + verb or noun (onPress, onChange, onSelect, onDismiss, onRemove, onRetry, onMenu);
 *     onChange always carries the new value; a component never closes or changes itself without telling its caller
 *     (controlled components; the caller owns open / selected / value).
 * U5  Mouse and keyboard (B18): every pressable takes onPress (click, Enter, Space) and, where the app has a long press,
 *     onMenu (right-click, the Menu key, Shift + F10) with the pointer position or null for the keyboard. Keys of the
 *     single key map are WEB-01's (shell/api.ts KEY_MAP),
 *     never bound inside a component (exception: the arrow keys of a focused slider, segmented control, scrub bar,
 *     list or reorder handle, which are the control's own, as the browser's).
 * U6  Long text. A props type carries no truncation flag: truncation and wrapping follow the row's "Long text" rule
 *     in the family's CSS; titles are passed whole.
 * U7  Every component sets data-component="<id>" (the id it is drawn as: `componentId` where a family serves several).
 * U8  Notices of ours are drawn only through shell/api.ts ScreenNoticeHost, which exists only inside Home, the Feed,
 *     Reels and the search results page (scope correction 1 item 14).
 * U9  className. A component takes `className` only where its props declare it, and only the element class the
 *     prototype's markup gives it inside the enclosing block (`ts-<block>__<element>`). Look and state are props (variant,
 *     size, look, pin), never classes passed in. Applies to the builders' own extras too (Sheet, TextField, Checkbox,
 *     Switch, StarsInput).
 */

import type * as React from "react";
import type { StringKey, StringParams } from "../core/strings";
import type { WebStringKey, WebStringParams } from "../core/stringsWeb";
import type { Result, ToastyError, ItemKey } from "../core/api";
import type { NameKind, NamePage, NameRow, IdLabel, CriterionSpec, CriterionModifier, Criterion, CriterionGroup,
  SavedFilter, FilterEntity } from "../filters/api";
import type { ReelsInputAction, ReelsSortOption, ReelsPickKind, ReelsMatch, ReelsLength, ReelsResolution,
  ReelsRating, ReelsFlag, ReelsProgressView, ReelsClickZone, ReelsState, ReelsIntent, ReelsPicks } from "../reels/types";
import type { BrowseItem, EditorRowView, ForYouRow, HomeChip, PremadeRow } from "../home/api";
import type { FeedSort, FeedVerifyRow } from "../feed/api";
import type { SearchScene, SearchLinkKind, SearchPhase } from "../search/api";
import type { FeedFilterMode } from "../engine/api";
import type { OverlayHistory } from "../shell/api";

function notBuilt(piece: string): never {
  throw new Error("not built: " + piece);
}

// =====================================================================================================================
// Text (U1)
// =====================================================================================================================

/**
 * A text of the app's strings table. Made ONLY by `text()`, whose signature is t()'s (a missing, misnamed or wrongly
 * typed key or parameter fails there). The brand stops a hand-written object: `{ key: "x" }` is not an AppText.
 * (Measured: a mapped union of all 3317 keys made `cond ? text(a) : text(b)` fail with TS2590 "union type too complex",
 * so the check sits on the constructor, not on a union type.)
 */
export interface AppText {
  readonly table: "app";
  readonly key: StringKey;
  readonly params: Readonly<Record<string, string | number>> | undefined;
  readonly __toastyText: "app";
}
/** A text of the web strings table (W0-WORDS, src/core/stringsWeb.ts, looked up by tw()); made only by `webText()`. */
export interface WebText {
  readonly table: "web";
  readonly key: WebStringKey;
  readonly params: Readonly<Record<string, string | number>> | undefined;
  readonly __toastyText: "web";
}
/** U1: what a text prop takes. */
export type Text = AppText | WebText;
/** Built (UI-BASE src/ui/text.ts), seam S1:
 *  text<K extends StringKey>(key, ...params): AppText: `text("navHome")`, `text("feedHiddenCount", { count: 5 })`, the
 *    same arguments as t(). Review B-8: a key typed as the whole StringKey (not one literal) is refused (`[never]`),
 *    because the parameter check cannot be made for it; pass a literal key, or narrow first.
 *  webText<K extends WebStringKey>(key, ...params): WebText: `webText("webStatusBuildingVideos", { done: 1, total: 2 })`,
 *    the same arguments as tw(). Keys are referenced only through WebStringKey (src/core/stringsWeb.ts is under its own
 *    wording rounds); a wide key is refused as for text().
 *  resolveText(t: Text): string: the shown string (t() for AppText, tw() for WebText).
 *  Boot code (src/shell/boot.ts and what it imports statically) must not reach resolveText of an AppText: t() pulls the
 *  whole app table (CONVENTIONS "Size of a Stash page that is not ours"). */
export { text, webText, resolveText } from "./text";

// =====================================================================================================================
// Shared bits (U3, U4, U5)
// =====================================================================================================================

/** Every component id of UI-COMPONENTS.md has this form. */
export type ComponentId = `C-${"H" | "F" | "R" | "RF" | "Y" | "N" | "W" | "S" | "T" | "SE"}${number}`;
/** U3: force a CSS state for a visual test (the prototype's is-hover / is-focus / is-pressed). Never set in product. */
export type PinnedState = "hover" | "focus" | "pressed";
export interface Pinnable {
  readonly pin?: PinnedState;
}
/** Where a press or a menu request came from. `at` is the pointer (viewport px) or null for the keyboard. */
export interface PressInfo {
  readonly at: { readonly x: number; readonly y: number } | null;
  readonly shift: boolean;
  /** Middle click or Ctrl / Cmd + click on a real link: the browser opens a new tab; the component does not call
   *  onPress then. */
  readonly source: "pointer" | "keyboard";
}
export interface PressableProps extends Pinnable {
  readonly onPress?: (info: PressInfo) => void;
  /** U5: right-click, Menu key, Shift + F10 (the app's long press). */
  readonly onMenu?: (info: PressInfo) => void;
  readonly disabled?: boolean;
  /** A real link (middle click / new tab work); a plain click still calls onPress when given. */
  readonly href?: string;
  /** Spoken name when the visible content is not text. */
  readonly ariaLabel?: Text;
}

/** The icons of the prototype's icons.css (ts-icon--<name>). New names are added with the prototype (additive).
 *  Navigation icons only for Home, Reels and Feed: Stash's sections and entries use Stash's own (scope correction 1
 *  item 11; shell/api.ts StashIcon). */
export type IconName =
  | "add" | "arrow-back" | "arrow-up" | "block" | "bookmark" | "brightness-auto" | "calendar" | "check"
  | "chevron-left" | "chevron-right" | "clock" | "close" | "cloud-off" | "copy" | "dark-mode" | "delete" | "done-all"
  | "drag-handle" | "edit" | "error" | "expand-less" | "expand-more" | "face-dissatisfied" | "face-neutral"
  | "filter-list" | "group" | "heart" | "heart-outline" | "help" | "image" | "info" | "light-mode" | "lock" | "logout"
  | "marker" | "menu" | "more-horiz" | "more-vert" | "movie"
  | "nav-feed-filled" | "nav-feed-outline" | "nav-home-filled" | "nav-home-outline" | "nav-reels-filled"
  | "nav-reels-outline" | "nav-saved-filled" | "nav-saved-outline" | "notes" | "open-full" | "open-in-new" | "pause" | "person" | "photo-library"
  | "play" | "play-rounded" | "playlist-add" | "playlist-add-check" | "playlist-play" | "playlist-remove" | "portrait" | "refresh" | "repeat" | "restart" | "restore" | "save" | "search" | "search-off" | "shuffle" | "sort"
  | "sparkle" | "star" | "stats" | "studio" | "swap-vert" | "tag" | "thumb-down" | "thumb-up" | "title" | "tune"
  | "undo" | "view-agenda" | "visibility" | "visibility-off" | "volume-down" | "volume-off" | "volume-up" | "watch-later" | "water-drop";
export interface IconProps {
  readonly name: IconName;
  readonly size?: "xs" | "sm" | "md" | "lg";
}

// =====================================================================================================================
// UI-01: buttons, icon buttons (buttons.css: ts-btn, ts-icon-btn)
// =====================================================================================================================

/** C-Y45, C-Y20, C-Y26 (pill buttons), the footers of sheets and dialogs. */
export interface ButtonProps extends PressableProps {
  readonly componentId?: ComponentId;
  readonly text: Text;
  /** ts-btn--filled / (tonal: default) / --text / --outline / --danger / --danger-filled. */
  readonly variant: "filled" | "tonal" | "text" | "outline" | "danger" | "dangerFilled";
  readonly size?: "sm" | "md" | "lg";
  /** ts-btn--expand: full width (C-F44). */
  readonly expand?: boolean;
  readonly icon?: IconName;
  /** is-loading: spinner in place of the icon, presses ignored (C-F44 verifying, C-H33 saving). */
  readonly loading?: boolean;
  /** Only the class the prototype's markup puts on this button as an element of the block around it
   *  (`ts-<block>__<element>`: ts-state__action, ts-reel-state__action). Never a ts-btn / ts-icon-btn class (variant,
   *  size, expand are props), never an is-* state class (U3), never a style of a screen's own (U9). */
  readonly className?: string;
}
/** C-F06, C-F07, C-F16, C-F35, C-W11, C-Y46, C-W09, C-W13 (rail buttons), C-W15 (edge buttons). */
export interface IconButtonProps extends PressableProps {
  readonly componentId?: ComponentId;
  readonly icon: IconName;
  /** Required: icon-only buttons are named (the accessible name; there is no hover bubble). */
  readonly label: Text;
  readonly variant?: "plain" | "muted" | "filled" | "tonal" | "float" | "onMedia" | "onMediaSoft" | "chip" | "danger";
  readonly size?: "sm" | "md";
  /** C-F06 count badge (criteria plus searches); 0 hides it. C-F05 icon form: `dot`. */
  readonly badge?: number | "dot";
  /** aria-pressed (C-W13 filled). */
  readonly toggled?: boolean;
  /** is-refreshing (C-W11). */
  readonly refreshing?: boolean;
  /** "float" variant only (e.g. back to top, C-F35): shown or hidden by the caller (is-shown); default shown. */
  readonly shown?: boolean;
  /** Only the class the prototype's markup puts on this button as an element of the block around it
   *  (`ts-<block>__<element>`: ts-state__action, ts-reel-state__action). Never a ts-btn / ts-icon-btn class (variant,
   *  size, expand are props), never an is-* state class (U3), never a style of a screen's own (U9). */
  readonly className?: string;
}
// =====================================================================================================================
// UI-02: chips (chips.css: ts-chip, ts-chip-row)
// =====================================================================================================================

/** C-H10, C-F38, C-Y32, C-Y35, C-R26, C-RF07, C-RF10, C-RF11, C-F64, C-F65, C-F66. */
export interface ChipProps extends PressableProps {
  readonly componentId?: ComponentId;
  /** UI copy (Text) or a server name (string, U1). */
  readonly label: Text | string;
  readonly icon?: IconName;
  /** Filter chip mark (C-RF10): a letter in a small circle, or the row's icon. */
  readonly mark?: { readonly letter: string } | { readonly icon: IconName };
  /** Only with `mark: { letter }` (C-Y33 entry chips): the letter's frame takes the For you family's ts-fys-mark shape (performer circle, studio rounded square, tag square) instead of the small circle; ignored with an icon mark or no mark. */
  readonly markKind?: "performer" | "studio" | "tag";
  /** ts-chip--outline / --lit / --dashed / --static (not pressable). */
  readonly variant?: "plain" | "outline" | "lit" | "dashed" | "static";
  readonly size?: "md" | "sm";
  readonly iconOnly?: boolean;
  /** Inverse fill (Home chip, never-show search filters, C-SE44 kind chips). */
  readonly selected?: boolean;
  /** C-H13 joining: grows in when it appears after the first showing (is-joining). */
  readonly joining?: boolean;
  /** C-RF11 accent ring on the chip added last. */
  readonly lastAdded?: boolean;
  /** C-RF10 "not" prefix (an excluded pick). */
  readonly excluded?: boolean;
  /** C-F65 warning (a criterion the server may not read). */
  readonly warning?: boolean;
  /** C-F65 (round 4): the remove cross is a sibling control with its own label. */
  readonly onRemove?: () => void;
  readonly removeLabel?: Text;
}
/** C-H09 strip, C-RF09, C-F63: one row of chips, sideways with edge buttons (C-W15) or wrapped. */
export interface ChipRowProps {
  readonly componentId?: ComponentId;
  readonly wrap?: boolean;
  /** C-RF09 overflow: "+N more" / "Show less". */
  readonly overflow?: { readonly hidden: number; readonly expanded: boolean; readonly onToggle: () => void } | null;
  readonly children: React.ReactNode;
}

// =====================================================================================================================
// UI-03: toast (toast.css). One at a time; 2.8 s, or 5 s with an action; the pointer resting on it holds it.
// =====================================================================================================================

/** C-H38, C-F37, C-RF31, C-Y43. */
export interface ToastRequest {
  readonly text: Text;
  readonly action?: { readonly label: Text; readonly onAction: () => void } | null;
  /** Default 2800, or 5000 with an action. */
  readonly durationMs?: number;
}
export interface ToastProps {
  /** U7: the id it is drawn as (C-H38, C-F37, C-RF31 or C-Y43). */
  readonly componentId?: ComponentId;
  readonly toast: ToastRequest;
  readonly shown: boolean;
  /** Why the toast left. A toast replaced by a later one unmounts without a callback: the host remounts it (keyed by
   *  serial) and ToastRequest carries no callback, so there is no reason "replaced". */
  readonly onDismiss: (reason: "timeout" | "click" | "escape" | "action") => void;
  /** Visual tests and the component gallery only (U3): passed as the action button's `pin`. Never set in product. */
  readonly actionPin?: PinnedState;
}
/** UI-03 toasts.ts: the one toast host (a later toast replaces the shown one). */
export interface ToastHost {
  show(t: ToastRequest): void;
  dismiss(): void;
}
/** Built (UI-03 src/ui/toasts.ts): createToastHost(): ToastHostStore (a ToastHost plus its state for useToastHost). */
export { createToastHost } from "./toasts";

// =====================================================================================================================
// UI-04: sheet, option rows, section label, dialog, scrim (sheet.css)
// =====================================================================================================================

/** C-H36, C-F87, C-F116, C-Y44 (page, side panel), C-R20 frame, C-F39 / C-F41 / C-F42 / C-F45 frames.
 *  Desktop: a side panel on wide windows or a centered card for short lists (no page-on-phone form). */
export interface SheetProps {
  readonly componentId?: ComponentId;
  readonly open: boolean;
  readonly title: Text | string;
  /** ts-sheet--tall. */
  readonly tall?: boolean;
  readonly form?: "sidePanel" | "card";
  readonly footer?: React.ReactNode;
  /** The screen's one OverlayHistory (rule B-BACK). Absent only in the component gallery and unit tests. */
  readonly overlays?: OverlayHistory;
  /** A second line under the title (ts-sheet__subtitle; C-R21: duration, size, plays, date). */
  readonly subtitle?: Text | string;
  /** ts-sheet__footer--split: the footer's buttons share the width equally (the Feed sheets' footers). */
  readonly footerSplit?: boolean;
  /** ts-sheet__body--flush: option lists run edge to edge. */
  readonly flush?: boolean;
  /** Escape, Back (one history entry per sheet, rule B-BACK), click outside, the X. */
  readonly onDismiss: () => void;
  readonly children: React.ReactNode;
}
/** C-H37 option row. */
export interface OptionRowProps extends PressableProps {
  readonly componentId?: ComponentId;
  readonly icon?: IconName;
  readonly text: Text | string;
  readonly selected?: boolean;
  /** Bookmark mark (saved-filter rows). */
  readonly bookmark?: boolean;
  /** A second line under the text (ts-option-row__sub inside ts-option-row__text; C-F42's For you row "Shared with
   *  Home and Reels"). Batch 6 item 17: declared; OptionRow.tsx draws it in UI-04's follow-up. */
  readonly sub?: Text;
  /** A chevron at the end (ts-icon--chevron-right ts-option-row__end): the row opens something else (C-F42's For you
   *  row). Batch 6 item 17: declared, as `sub`. */
  readonly chevron?: boolean;
}
/** C-H37 section label, C-F117 (not built). */
export interface SectionLabelProps {
  readonly text: Text;
}
/** C-Y21, C-Y27, C-F113, C-F114, C-F115. */
export interface DialogProps {
  readonly componentId?: ComponentId;
  readonly open: boolean;
  readonly title: Text;
  readonly body?: React.ReactNode;
  readonly confirm: { readonly text: Text; readonly danger?: boolean; readonly disabled?: boolean; readonly busy?: boolean;
    readonly onConfirm: () => void | PromiseLike<unknown> };
  readonly cancel?: { readonly text: Text; readonly onCancel: () => void };
  /** ts-fsv-dialog--compact (C-F113). */
  readonly compact?: boolean;
  /** The screen's one OverlayHistory (shell/api.ts; rule B-BACK: one entry per open dialog). Absent only in the
   *  component gallery and unit tests. */
  readonly overlays?: OverlayHistory;
  readonly onDismiss: () => void;
}

// =====================================================================================================================
// UI-05: anchored window, window rows, switch row (window.css)
// =====================================================================================================================

/** C-R28, C-Y13, C-Y28, C-Y39, C-H42, C-Y44 (menu kind), C-RF01 frame. The caller places it (anchor element). */
export interface AnchoredWindowProps {
  readonly componentId?: ComponentId;
  readonly open: boolean;
  readonly anchor: HTMLElement | null;
  readonly align?: "start" | "end";
  /** ts-window--compact / --menu / --quick / --tall. */
  readonly variant?: "default" | "compact" | "menu" | "quick" | "tall";
  readonly title?: Text;
  /** The screen's one OverlayHistory (shell/api.ts; rule B-BACK: one entry per open window). Absent only in the
   *  component gallery and unit tests. */
  readonly overlays?: OverlayHistory;
  /** The window's spoken name when it has no `title` (required then); ignored when `title` is given. */
  readonly ariaLabel?: Text;
  /** C-Y44 footer (ts-window__footer; C-Y39's buttons). */
  readonly footer?: React.ReactNode;
  /** C-RF01 sub-view: a back arrow before the title, ts-window__head--back. */
  readonly back?: { readonly label: Text; readonly onPress: () => void } | null;
  /** The control focus returns to on close; default the anchor (a menu at a point passes the element focused when it opened). */
  readonly focusReturn?: HTMLElement | null;
  /** Optional (default off, no change for any other window): hold the window inside the screen's content frame (never over the side
   *  panel or rail) and let its height be the room left under the anchor instead of the fixed cap. */
  readonly fitFrame?: boolean;
  /** Optional (default off, no change for any other window): while open, keep the place it holds when the page layout moves its anchor
   *  without a scroll or a resize (a choice made inside the window changes the layout). A scroll still follows the anchor vertically, a
   *  resize places it afresh, every clamp still applies, and the next open places it beside its anchor as usual. */
  readonly holdPosition?: boolean;
  /** Optional (default off, no change for any other window): the anchor lives in a layer drawn over the shell's top strip (the image
   *  viewer's grid bar), so the strip is not a limit: an anchor under the strip's height still counts as on the page, and the window
   *  may come up to 8 px from the top edge. Without it such a window dismisses itself the moment it has faded in. */
  readonly overStrip?: boolean;
  readonly onDismiss: () => void;
  readonly children: React.ReactNode;
}
/** C-Y14, C-R29 rows, C-RF15, C-RF33. Kinds of C-Y14: style cell, switch row, navigation row, menu item, checkbox. */
export interface WindowRowProps extends PressableProps {
  readonly componentId?: ComponentId;
  readonly kind: "choice" | "cell" | "nav" | "menu" | "check";
  readonly text: Text | string;
  readonly sub?: Text | string;
  readonly icon?: IconName;
  /** Ticked / active (bold, check mark). */
  readonly selected?: boolean;
  /** C-RF33 / C-R29 direction text at the end ("--", "ASC", "A-Z" ...): data from reelsSortDirectionLabel. */
  readonly trailing?: string;
  readonly danger?: boolean;
  /** Set marker (C-RF20, C-RF22 "dot"). */
  readonly dot?: boolean;
  /** ts-window-row--tall. */
  readonly tall?: boolean;
}
/** C-R30, C-RF24, C-Y11, C-RF22 switch kind. The whole row is one control. */
export interface SwitchRowProps extends Pinnable {
  readonly componentId?: ComponentId;
  readonly text: Text;
  readonly sub?: Text;
  readonly icon?: IconName;
  readonly on: boolean;
  readonly disabled?: boolean;
  /** C-Y11 locked (lock icon). */
  readonly locked?: boolean;
  /** "row": the C-Y14 switch row (lead icon, one line, 48 px); default "switch", the C-R30 form. */
  readonly form?: "row" | "switch";
  readonly onChange: (on: boolean) => void;
}
/** C-RF05, C-RF23 section heading in a window; C-RF05's Clear all is `action`. */
export interface WindowSectionProps {
  readonly title: Text;
  readonly action?: { readonly text: Text; readonly onPress: () => void } | null;
  readonly hidden?: boolean;
}

// =====================================================================================================================
// UI-06: skeleton, spinner, state blocks, list end, notices, quiet lines, progress, buffering (states.css)
// =====================================================================================================================

/** C-H12, C-H24, C-H29 (breathing / still), C-F55, C-RF29, C-SE38, C-R20 loading. */
export interface SkeletonProps {
  readonly componentId?: ComponentId;
  readonly shape: "text" | "chip" | "circle" | "media" | "block" | "card";
  readonly count?: number;
  /** ts-skeleton--still (dropped slots, reduced motion). */
  readonly still?: boolean;
  /** Only with shape "circle" (ignored otherwise): width and height (a number is px, a string a CSS length); default: the avatar size. */
  readonly size?: number | string;
}
/** C-Y22, C-H01 / C-F01 spinner part, C-SE42, C-H27 / C-F61 loading more. The 0.3 s show delay and 0.5 s hold are the
 *  spinner's own rule (is-delayed / is-held), not the caller's. */
export interface SpinnerProps {
  /** Spoken name (aria-label). */
  readonly label?: Text;
  /** Also draw `label` as visible words inside the spinner (the prototype's .ts-spinner holds its text, e.g. C-F39
   *  "Loading file info"). Batch 6 item 19: declared; Spinner.tsx draws it in UI-06's follow-up. */
  readonly showLabel?: boolean;
  readonly size?: "sm" | "md";
  readonly inRow?: boolean;
  /** The load is still running (default true). The caller keeps the spinner mounted and sets false when the load ends: it then leaves after the 0.5 s hold, or never appears when the load ended inside the 0.3 s show delay. Unmounting removes it at once (no hold). */
  readonly active?: boolean;
}
/** C-H25, C-H26, C-F57, C-F59, C-F60, C-R32, C-RF32, C-W06, C-SE40, C-SE41, C-F110 states. */
export interface StateBlockProps {
  readonly componentId?: ComponentId;
  readonly kind: "empty" | "error" | "offline" | "crash";
  readonly icon?: IconName;
  readonly title?: Text;
  readonly body?: Text;
  /** The block's one action button. `variant`: its look, "outline" when absent. `icon`: drawn before the text when given; ignored when `look` is "compact". */
  readonly action?: { readonly text: Text; readonly onPress: () => void; readonly variant?: "outline" | "tonal"; readonly icon?: IconName | null } | null;
  /** Visual tests and the component gallery only (U3): passed as the action button's `pin`. Never set in product. */
  readonly actionPin?: PinnedState;
  /** ts-state--compact (per-kind errors, C-SE40), --quiet (offline: no text), --on-media (Reels black pages). */
  readonly look?: "full" | "compact" | "quiet" | "onMedia";
  /** For "copy details" and logs only (never the main text). */
  readonly error?: ToastyError | null;
  /** Spoken name of the block when it draws no words (look "quiet": C-F59 offline, prototype aria-label "Offline").
   *  Batch 6 item 20: declared; StateBlock.tsx sets it as aria-label in UI-06's follow-up (then the Feed's wrapper div
   *  with role group goes). */
  readonly label?: Text;
}
/** C-H28: centers a block in the space left. */
export interface CenterProps {
  readonly children: React.ReactNode;
}
/** C-H27, C-F61: the slot after the last card. */
export interface ListEndProps {
  readonly componentId?: ComponentId;
  readonly state: "idle" | "loadingMore" | "moreFailed" | "exhausted" | "exhaustedFiltered" | "offline" | "blank";
  readonly onRetry?: () => void;
}
/** C-N13, C-W10: a one-line notice, drawn only by a screen through its ScreenNoticeHost (U8). */
export interface NoticeProps {
  readonly componentId?: ComponentId;
  readonly text: Text;
  readonly action?: { readonly text: Text; readonly onPress: () => void } | null;
  readonly onDismiss?: () => void;
}
/** C-H08, C-H41, C-F08, C-Y12, C-Y15: quiet one-line text, with Resume where paused. */
export interface QuietLineProps {
  readonly componentId?: ComponentId;
  /** A leading icon (C-H41 paused line: "pause", the app's pause_circle_outline, foryou_quick_window.dart ForYouPausedLine;
   *  batch 5 item 7). Absent: text only. */
  readonly icon?: IconName;
  readonly text: Text;
  readonly action?: { readonly text: Text; readonly onPress: () => void } | null;
  /** C-H08 collapse: keeps its space through the ready moment, then collapses. */
  readonly collapsing?: boolean;
}
/** C-H07 bar, C-F56 progress line: thin progress; null value = indeterminate. */
export interface ProgressProps {
  readonly value: number | null;
  readonly max: number | null;
}
/** C-F19, C-R31 (and the "converting" state, round 4: the ring, no text). */
export interface BufferingProps {
  readonly shown: boolean;
  /** C-R31 loading (labelled "loading", black ground) vs buffering. */
  readonly kind?: "buffering" | "loading";
  readonly inline?: boolean;
}

// =====================================================================================================================
// UI-07: like, rating, performer avatar and line (like.css); Not for me (C-F26) is FD-04's but uses this family's look
// =====================================================================================================================

/** C-F27, C-R17, C-R22 (the pill form in the details action row). */
export interface LikeButtonProps extends Pinnable {
  readonly componentId?: ComponentId;
  readonly liked: boolean;
  /** ts-like--on-media (Reels), ts-like--pill (C-R22, with its "Like" / "Liked" text). */
  readonly look?: "plain" | "onMedia" | "pill";
  /** Pill look only: the text always reads "Like" (the app's on-video row, player_action_row.dart: the liked state is the colour and aria-pressed). Default false: "Like" / "Liked". */
  readonly fixedLabel?: boolean;
  readonly onToggle: (liked: boolean) => void;
}
/** C-F26: Not for me (pop only on turning on; reduced motion: no pop). */
export interface MehButtonProps extends Pinnable {
  readonly on: boolean;
  readonly onToggle: (on: boolean) => void;
}
/** C-R23 read-only, C-RF18 input, C-F73 (one row, or from-and-to rows). rating100 0..100; 20 per star. */
export interface RatingProps {
  readonly componentId?: ComponentId;
  readonly value100: number | null;
  /** The star group's spoken name (C-F73's label; C-RF18's editor title); required when onChange is given. */
  readonly label?: Text;
  /** Absent: read only. Tapping the set star again clears (null). */
  readonly onChange?: (value100: number | null) => void;
}
/** The stars component's props (StarsInput.tsx): RatingProps plus a disabled state and a pinned look (pin, from Pinnable). */
export interface StarsInputProps extends RatingProps, Pinnable {
  /** No focus, no change (the group is aria-disabled). */
  readonly disabled?: boolean;
}
/** C-F14, C-H32, C-R24 circle. */
export interface AvatarProps extends PressableProps {
  /** The id it is drawn as (C-H20, C-R24, C-H32; rule U7; batch 5 item 32). */
  readonly componentId?: ComponentId;
  readonly name: string;
  readonly imageUrl: string | null;
  readonly size?: "xs" | "sm" | "md" | "lg";
  readonly square?: boolean;
}
/** C-H20: picture, name, "· MM-DD". `pin` (Pinnable) for the component gallery (batch 5 item 32). */
export interface PerformerLineProps extends Pinnable {
  readonly performer: { readonly id: string; readonly name: string; readonly imageUrl: string | null } | null;
  readonly date: string | null;
  readonly onOpenPerformer?: (id: string) => void;
  /** Stash's page of the performer: the name is then a real link (Ctrl, Cmd and middle click open a new tab); a plain
   *  click still calls onOpenPerformer and prevents the browser's own navigation (kit Pressable). Drawn only together
   *  with onOpenPerformer (batch 6 item 31). */
  readonly href?: string;
}

// UI-08: the Save button (src/ui/SaveButton.tsx). Owner request 2026-11-19 lifted the hold of scope correction 1 item 12.
/** SaveButton: a click saves, a right-click (the app's long press) opens the Save to window. `saved` is the state the caller owns. */
export interface SaveButtonProps extends Pinnable {
  readonly componentId?: ComponentId;
  readonly saved: boolean;
  /** "plain" under a Feed card; "onMedia" on a Reels frame (the phone-width form); "rail" (a tonal disc) in the Reels column; "pill" (icon and label) in the Watch page action row. */
  readonly look?: "plain" | "onMedia" | "pill" | "rail";
  /** A write of this video's playlists is running (aria-busy). */
  readonly busy?: boolean;
  readonly disabled?: boolean;
  /** A click: the quick save (or the window, when the video is already in a list). `anchor` is the button (where the Save to window and its focus return go). */
  readonly onSave: (info: PressInfo, anchor: HTMLElement | null) => void;
  /** Right-click, Menu key or Shift + F10: the Save to window, anchored at the button. */
  readonly onSaveTo: (info: PressInfo, anchor: HTMLElement | null) => void;
}
/** What a screen hands a bar or a rail so it can draw the Save button: the state and the two callbacks (the caller's PlaylistActions do the work). */
export interface SaveSlot {
  readonly saved: boolean;
  readonly busy?: boolean;
  readonly onSave: (info: PressInfo, anchor: HTMLElement | null) => void;
  readonly onSaveTo: (info: PressInfo, anchor: HTMLElement | null) => void;
}

// =====================================================================================================================
// UI-09: card menu and right-click menu (menu.css)
// =====================================================================================================================

export interface MenuItemSpec {
  readonly id: string;
  readonly text: Text;
  readonly icon?: IconName;
  readonly danger?: boolean;
  readonly disabled?: boolean;
  /** A divider (ts-menu__divider, not a menu item: skipped by the arrow keys) before this item; ignored on the first. */
  readonly dividerBefore?: boolean;
  readonly onSelect: () => void;
}
/** C-H39, C-F36, C-Y38, C-W03 (at the pointer), C-N10. From 600 px with a mouse a small window (ts-menu--window). */
export interface MenuProps {
  readonly componentId?: ComponentId;
  readonly open: boolean;
  /** The "more" button, or the pointer (right-click). */
  readonly anchor: HTMLElement | { readonly x: number; readonly y: number } | null;
  readonly items: ReadonlyArray<MenuItemSpec>;
  readonly onDismiss: () => void;
}

// =====================================================================================================================
// UI-10: picture, hover preview, thumbnail scrub (card.css ts-thumb, ts-placeholder)
// =====================================================================================================================

/** UI-10 Picture (C-H29): lazy, placeholder, reveal rule, no failure text. */
export interface PictureProps {
  readonly src: string | null;
  readonly alt: string;
  /** ts-thumb--portrait (2:3), --image (4:3), wide 16:9 default; --fit (whole cover). */
  readonly shape?: "wide" | "portrait" | "image" | "square" | "circle";
  readonly fit?: "cover" | "contain";
  /** Placeholder kind while loading or after a failure. */
  readonly placeholder?: "breathing" | "still";
  readonly onLoaded?: () => void;
  /** Load at once, not when the picture comes near the view (a gallery collage's cells: the card's reveal waits for all of them, G3). */
  readonly eager?: boolean;
  /** Asked for at high priority, as a picture in the viewport is (the rows in view of Play all's opened list). */
  readonly urgent?: boolean;
}
/** C-H31 (D68): rest the pointer 0.5 s, or keyboard focus, on a card's picture. `previewUrl`: Stash's preview file.
 *  `fallbackUrl`: the start of the stream, given only where a moving preview is required (PLAN "Previews", A-28), else
 *  null. A preview that fails (404) tries `fallbackUrl`; when that is null or fails too, the card's picture (the
 *  scene's screenshot) stays, which is the screenshot step of the fallback: no third address. */
export interface PreviewHoverProps {
  readonly previewUrl: string | null;
  readonly fallbackUrl: string | null;
  readonly enabled: boolean;
  readonly children: React.ReactNode;
}
/** C-W16: sideways pointer moves across a resting thumbnail flip the sprite frames. No keyboard way. */
export interface ThumbScrubProps {
  /** The scene's VTT sprite map; null = nothing happens (state "no sprite"). */
  readonly vttUrl: string | null;
  readonly spriteUrl: string | null;
  readonly durationSec: number | null;
  readonly children: React.ReactNode;
}

// =====================================================================================================================
// UI-11: windowed list (only visible rows exist)
// =====================================================================================================================

export interface VirtualListProps<T> {
  readonly items: ReadonlyArray<T>;
  readonly keyOf: (item: T, index: number) => string;
  /** The height (px) of an item before it is drawn. `cellWidthPx`: the cell width the list is laying out for (given when known, > 0);
   *  a caller whose heights follow the width uses it instead of a width of its own, which may arrive one render later. */
  readonly estimateHeight: (item: T, index: number, cellWidthPx?: number) => number;
  readonly renderItem: (item: T, index: number) => React.ReactNode;
  /** 1 or 2 columns (C-F10; the plugin's grid uses gridColumnsFor). */
  readonly columns?: number;
  /** Scroll restore: the index to show first (FeedPlace, Home lists). */
  readonly restoreIndex?: number | null;
  readonly onRestored?: () => void;
  readonly onEndReached?: () => void;
  readonly onVisibleRange?: (first: number, last: number) => void;
  /** The indexes of exactly the items that cross the view, ascending (batch 5 item 35). In "masonry" the range of
   *  onVisibleRange can hold cards that are off screen (up to 8 in two columns); a caller that counts "seen" or dwell
   *  (the Feed: FeedRangeVisibility.updateIndexes, src/feed/tracking.ts) takes this one. Called when the set changes. */
  readonly onVisibleItems?: (indexes: ReadonlyArray<number>) => void;
  /** The list's generation (FeedViewState.generation, HomeListState.generation): a new value means a NEW list, so every
   *  item is placed again (masonry columns cleared, as the app clears placement on a new generation) instead of the
   *  list guessing from the keys at its head. Absent: the key guess. Batch 5 item 35. */
  readonly generation?: number;
  /** Rows removed from the head keep the view still (droppedHead). */
  readonly droppedHead?: number;
  readonly footer?: React.ReactNode;
  /** U7: the id the list's root is drawn as (C-F10 in the Feed); absent: no data-component on the root. */
  readonly componentId?: ComponentId;
  /** "rows" (default): items grouped in rows of `columns`, a row as tall as its tallest item. "masonry" (C-F10, F-009;
   *  with `columns` 2): each item goes to the shorter column when first placed (measured or estimated height plus the
   *  gap) and never changes column afterwards; the columns flow independently; `footer` spans all columns. A change of
   *  `columns` places every item again around the anchor. */
  readonly layout?: "rows" | "masonry";
}

// =====================================================================================================================
// UI-12: fold (fold.css). C-H43, C-F54, C-Y40, C-Y41, C-Y42.
// =====================================================================================================================

export interface FoldProps {
  readonly componentId?: ComponentId;
  /** The fold of the card (core CardFold) or null for the card itself. */
  readonly fold: { readonly text: Text; readonly onUndo: (() => void) | null } | null;
  /** ts-fold--compact (a whole row folded), --slot (a grid slot). */
  readonly look?: "row" | "compact" | "slot";
  /** C-Y41: a card of a blocked entity collapsing to nothing. */
  readonly collapsing?: boolean;
  readonly children: React.ReactNode;
}

// =====================================================================================================================
// UI-13 forms (forms.css; review ruling Q-B9): switch, slider, segmented control, text field, checkbox, radio
// =====================================================================================================================

export interface SwitchProps extends Pinnable {
  readonly on: boolean;
  readonly disabled?: boolean;
  /** ts-switch--inert: drawn inside a row that is itself the control. */
  readonly inert?: boolean;
  readonly label?: Text;
  /** The lock in the thumb: a switch the user cannot turn off. */
  readonly locked?: boolean;
  readonly onChange?: (on: boolean) => void;
}
/** C-Y06 (stops with Auto), C-Y10, C-Y16. Arrow Left / Right one step, Home / End (B18). */
export interface SliderProps extends Pinnable {
  readonly componentId?: ComponentId;
  /** The slider's spoken name (aria-label); required unless a visible label element names it (batch 5 item 34). */
  readonly label?: Text;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  /** Shown value (e.g. "30 s", "60% videos", the stop's word); the live word while dragging. */
  readonly valueText: Text | string;
  readonly ends?: { readonly start: Text; readonly end: Text } | null;
  /** ts-slider--auto (C-Y08 hollow knob, grey), --warn (learning, amber). */
  readonly look?: "plain" | "auto" | "warn";
  readonly disabled?: boolean;
  /** [desktop] "vertical": the value runs from the bottom (min) to the top (max). Default "horizontal". */
  readonly orientation?: "horizontal" | "vertical";
  /** [desktop] false: not a Tab stop (tabindex -1). Default true. */
  readonly tabStop?: boolean;
  /** Live while dragging (no save). */
  readonly onInput?: (value: number) => void;
  /** On release / key step: the value to apply. */
  readonly onChange: (value: number) => void;
}
/** [desktop] The shared sound control (src/ui/SoundControl.tsx): the sound button with a level slider; Reels and the watch page. */
export interface SoundControlProps {
  /** "drop": the slider is in a pill under the button (Reels phone form). "inline": it opens beside the button (watch page).
   *  "column": Reels' desktop column (design 3 decision 3a): the capsule is turned a quarter turn and grows toward the start out of its disc. */
  readonly layout: "drop" | "inline" | "column";
  /** The user's choice. */
  readonly muted: boolean;
  /** The stored level, 0.01..1. */
  readonly level: number;
  /** The page's sound is unlocked and not refused. */
  readonly audible: boolean;
  /** True: hover and focus do not open the pill (Reels: while the hint shows). */
  readonly suppressOpen?: boolean;
  readonly buttonClassName: string;
  readonly className?: string;
  /** data-component of the button. */
  readonly componentId?: ComponentId;
  /** The button's aria-pressed; left out when undefined. */
  readonly pressed?: boolean;
  readonly testIds?: { readonly root?: string; readonly button?: string };
  /** Gallery and tests: the button's pinned look. */
  readonly pin?: PinnedState;
  /** Gallery and tests: hold the pill open. */
  readonly pinOpen?: boolean;
  readonly onToggleMute: () => void;
  /** "live": each new value (no save); "commit": the value to keep (one per drag, one per burst of steps). */
  readonly onLevel: (next: { readonly muted: boolean; readonly volume: number }, phase: "live" | "commit") => void;
  /** After a mouse press or drag on the control has ended (Reels: focus goes back to the stage). */
  readonly onPointerDone?: () => void;
}
/** C-F04, C-F43, C-F47 / C-F83, C-F74. */
export interface SegmentedProps<V extends string | number> extends Pinnable {
  readonly componentId?: ComponentId;
  readonly label?: Text;
  /** `disabled`: this one option is drawn in the disabled look (aria-disabled), cannot be chosen and is skipped by the arrow keys. */
  readonly options: ReadonlyArray<{ readonly value: V; readonly text: Text | string; readonly label?: Text; readonly disabled?: boolean }>;
  readonly value: V | null;
  /** ts-segmented--hug. */
  readonly hug?: boolean;
  readonly disabled?: boolean;
  readonly onChange: (value: V) => void;
}
/** C-F46, C-F72, C-F82, C-F112, C-F121, C-RF03, C-RF14, C-RF17, C-RF21 field, C-Y27, C-Y34, C-SE01 / C-SE18. */
export interface TextFieldProps extends Pinnable {
  readonly componentId?: ComponentId;
  readonly value: string;
  readonly placeholder?: Text;
  readonly label?: Text;
  /** ts-field--pill (search pills), --outline, --select (a field that opens a menu). */
  readonly look?: "plain" | "pill" | "outline" | "select";
  readonly inputMode?: "text" | "decimal" | "search";
  /** C-F72 hints: duration h:mm:ss, date YYYY-MM-DD. */
  readonly hint?: Text;
  readonly icon?: IconName;
  /** Clear cross while text is present (C-SE02, C-RF03). */
  readonly clearable?: boolean;
  /** is-invalid with its message (C-F113). */
  readonly error?: Text | null;
  readonly autoFocus?: boolean;
  readonly disabled?: boolean;
  /** The most characters the field takes, counted and cut by grapheme (no native maxlength attribute; C-Y27: 40). */
  readonly maxLength?: number;
  /** look "select": opens the menu. */
  readonly onOpen?: () => void;
  /** look "select": the menu is open (the arrow turns up). */
  readonly open?: boolean;
  /** look "select": the value shown under the label (the field's `value` is the stored value). */
  readonly valueText?: string;
  readonly onChange: (value: string) => void;
  readonly onSubmit?: (value: string) => void;
  /** Escape in the field (B16: leaves the field). */
  readonly onEscape?: () => void;
}
/** C-Y39 checkbox; C-Y04 / C-RF28 radio. */
export interface CheckProps extends Pinnable {
  readonly checked: boolean;
  readonly kind: "checkbox" | "radio";
  readonly disabled?: boolean;
  readonly label?: Text;
  /** Radio only: the radios of one group share it (the arrow keys move inside the group, as the browser's); required when radios form a group. */
  readonly name?: string;
  /** Draws ONLY the mark (no input), hidden from speech: the row or card around it is the control and carries the role,
   *  the state and the click (C-Y04 style card, C-RF28 saved-filter row, C-Y39 never-show rows, which are C-Y14
   *  checkbox rows; the app draws that checkbox under IgnorePointer). The one form of a mark inside a control (batch 5
   *  item 33; SwitchProps.inert is the same thing for the switch). */
  readonly decorative?: boolean;
  /** The input's value attribute (radio and checkbox). */
  readonly value?: string;
  readonly onChange: (checked: boolean) => void;
}

// =====================================================================================================================
// C-W15 scroller edge buttons (scroller.css ts-scroller): mouse pointers only, where more is hidden
// =====================================================================================================================

export interface EdgeScrollerProps {
  /** The classes of the scrolling row: the CALLER's own block from the prototype's markup ("ts-chip-row
   *  ts-home-chipbar__scroll", "ts-shelf"). The row is the caller's element that the scroller wraps, not the kit's own
   *  root, so it carries the caller's block; never a ts-scroller class, an is-* state or a screen's own style (U9).
   *  Batch 6 item 29, as built in src/ui/EdgeScroller.tsx (the unbuilt ScrollerProps it replaces is removed). */
  readonly rowClassName: string;
  /** role of the scrolling row ("group", "list"). */
  readonly rowRole?: string;
  /** Spoken name of the row. As built: a resolved string (callers pass resolveText(...)); U1 would make it a Text. */
  readonly rowLabel?: string;
  /** Receives the scrolling element (so the owner can scroll an item into view). */
  readonly rowRef?: React.MutableRefObject<HTMLDivElement | null>;
  /** The scroller fills the space its parent gives it (flex: 1 1 0), as the chip bar needs. */
  readonly fill?: boolean;
  readonly children?: React.ReactNode;
}

// =====================================================================================================================
// Home (HM-02..HM-07; home.css, card.css, editor.css)
// =====================================================================================================================

/** C-H09 (HM-02): For you, the row chips, Customize; edge buttons (C-W15); skeleton chips (C-H12) while loading. */
export interface ChipBarProps {
  readonly chips: ReadonlyArray<HomeChip>;
  /** Chip label per chip id, from row names and messages (strings table). */
  readonly labelOf: (chip: HomeChip) => Text | string;
  readonly selectedId: string;
  readonly state: "loading" | "ready" | "retry";
  readonly customizeDisabled: boolean;
  /** Chips that appear after the first showing grow in (C-H13). */
  readonly joiningIds: ReadonlySet<string>;
  readonly onSelect: (chipId: string) => void;
  /** A press on the already chosen chip when it is NOT For you: that chip's list scrolls back to its top (the app's
   *  `_toTop`, home_root_screen.dart 222-229, D141). Never called for For you (batch 6 item 30). */
  readonly onReselect: (chipId: string) => void;
  /** For you quick window (C-H42). A press on the already chosen For you chip (it carries the arrow) opens it.
   *  Right-click, the Menu key and Shift + F10 on the For you chip open it whether or not that chip is chosen, as the
   *  app's press and hold on the first chip does (home_chip_bar.dart 270-272; prototype decision 40,
   *  PROTOTYPE-NOTES.md 225 and 250; C-H10). This REPLACES the app's re-tap of For you (scroll up, or refresh when already at the top,
   *  home_chip_list.dart 86-101, D141) on the desktop: the scroll up has no chip gesture there, and the refresh is the
   *  Refresh button (C-W11). The Home assembly wires no refresh to a chip press (batch 6 item 30). */
  readonly onForYouMenu: (anchor: HTMLElement) => void;
  readonly onCustomize: () => void;
  readonly onRetry: () => void;
  /** The Refresh button (C-W11), drawn by IN-04 and placed by the bar in its fixed end after the scrolling chips
   *  (prototype home.html `ts-home-chipbar__fixed`). The bar holds the place, not the button: no onRefresh here.
   *  Batch 6 item 30: declared; ChipBar.tsx places it in its follow-up. */
  readonly refreshNode?: React.ReactNode;
  /** The Reshuffle chip (home_chip_bar.dart 318-328; D66.3): an icon-only chip before Customize, given only while the shown row
   *  sorts randomly (the screen decides; absent: no chip). */
  readonly onReshuffle?: () => void;
}
/** C-H14 (HM-02): old list out 110 ms, new in 260 ms from the chip's side; reduced motion immediate. */
export interface ChipSwitcherProps {
  /** The chosen chip's id: a new value starts a switch. */
  readonly activeKey: string;
  readonly fromSide: "start" | "end";
  /** The chosen chip's list, ONE list (batch 6 item 29: the one form, as built). On a new `activeKey` the switcher keeps
   *  the element it was given last, under the old key, for the 110 ms fade-out (so that list stays mounted, not
   *  remounted), while the new one fades in; the caller never passes two lists. */
  readonly children: React.ReactNode;
}
/** C-H15 / C-H16 / C-H23 / C-H22 (HM-03, HM-04): one list per chip. */
export interface ChipListProps {
  readonly componentId: "C-H15" | "C-H16" | "C-H22" | "C-H23";
  readonly phase: "loading" | "ready" | "empty" | "error" | "offline";
  readonly items: ReadonlyArray<BrowseItem>;
  /** For you: the rows from layoutForYou (shelves between card rows); row lists: null (plain grid). */
  readonly layout: ReadonlyArray<ForYouRow> | null;
  readonly head: number;
  readonly columns: number;
  readonly grid: "media" | "gallery" | "image" | "forYou";
  readonly total: number | null;
  readonly footer: ListEndProps["state"];
  readonly refreshing: boolean;
  readonly restoreIndex: number | null;
  readonly empty: { readonly title: Text; readonly body: Text } | null;
  readonly failure: ToastyError | null;
  readonly folds: (key: string) => FoldProps["fold"];
  readonly onEndReached: () => void;
  readonly onRetry: () => void;
  readonly onRetryMore: () => void;
  readonly onOpen: (item: BrowseItem, info: PressInfo) => void;
  readonly onMenu: (item: BrowseItem, info: PressInfo) => void;
  readonly onScrollIndex: (index: number) => void;
  /** Stash's page of an item: each card is then a real link (rule H6; a plain click still calls onOpen). Batch 6 item
   *  31, as built in ForYouList.tsx. */
  readonly hrefOf?: (item: BrowseItem) => string;
  /** A press on a card's performer line: Stash's performer page (C-H20). Batch 6 item 31, as built. */
  readonly onOpenPerformer?: (id: string) => void;
  /** HomeListState.generation, passed on to the windowed list (VirtualListProps.generation): a new value is a new list.
   *  Batch 6 item 31: declared; ForYouList.tsx passes it on in HM-04's follow-up. */
  readonly generation?: number;
}
/** C-H17, C-H21 (HM-03, HM-04): a card on Home; the search results list (C-W17) draws the same C-H17 card. */
export interface HomeCardProps extends PressableProps {
  readonly componentId: "C-H17" | "C-H21";
  readonly item: BrowseItem;
  /** `href` (PressableProps) is the real link (H6): Stash's page; a click on a gallery opens the lightbox instead. */
  readonly variant: "scene" | "gallery" | "image" | "entity";
  readonly showPerformer: boolean;
  readonly organizedBadge: boolean;
  /** Dropped from memory: a still placeholder (is-dropped). */
  readonly dropped?: boolean;
  readonly folded?: FoldProps["fold"];
  readonly previewEnabled: boolean;
  readonly onOpenPerformer?: (id: string) => void;
}
/** C-H18 (HM-04): the Photo sets shelf (desktop: the tablet size, 166 px covers, 12 px gap; round 4). */
export interface ShelfProps {
  readonly items: ReadonlyArray<BrowseItem & { readonly kind: "gallery" }>;
  /** Covers of this shelf whose cards were dropped from memory: they come BEFORE `items` (cards leave from the head)
   *  and are drawn as still placeholders (C-H18 "dropped cover"; ShelfTileProps.dropped). Absent: 0. Batch 5 item 9. */
  readonly droppedBefore?: number;
  /** The real link of each tile (rule H6: Stash's gallery page, home/api.ts itemOpenTarget / stashHref; a middle or
   *  Ctrl click opens it in a new tab, a plain click calls onOpen, which opens the lightbox). Batch 5 item 9. */
  readonly hrefOf?: (item: BrowseItem & { readonly kind: "gallery" }) => string;
  /** The performer line's name opens Stash's performer page (C-H20 "tap opens the performer page"); passed on to
   *  PerformerLineProps.onOpenPerformer, as HomeCardProps does. No organized badge on a shelf tile (C-H19 lists none;
   *  APP_DEFAULTS.showOrganizedBadge is false). Batch 5 item 9. */
  readonly onOpenPerformer?: (id: string) => void;
  readonly first: boolean;
  readonly onOpen: (item: BrowseItem, info: PressInfo) => void;
  readonly onMenu: (item: BrowseItem, info: PressInfo) => void;
}
/** C-H19 (HM-04). */
export interface ShelfTileProps extends PressableProps {
  readonly title: string;
  readonly imageUrl: string | null;
  readonly shape: "cover" | "imageRow";
  readonly count: number | null;
  readonly performer: PerformerLineProps | null;
  readonly dropped?: boolean;
}
/** C-H30 (HM-03): "40 / 10,000" while scrolling a row list. */
export interface PositionCounterProps {
  readonly position: number;
  readonly total: number;
  readonly shown: boolean;
}
/** C-H33 (HM-06): the Customize rows sheet. */
export interface CustomizeSheetProps {
  readonly open: boolean;
  readonly rows: ReadonlyArray<EditorRowView>;
  readonly state: "idle" | "saving";
  readonly canSave: boolean;
  readonly onMove: (from: number, to: number) => void;
  readonly onRemove: (index: number) => void;
  readonly onAdd: () => void;
  readonly onSave: () => void;
  readonly onCancel: () => void;
}
/** C-H34 (HM-06): handle (Space lifts, Arrow Up / Down move, Space drops, Escape puts back; B18), title, remove. */
export interface EditorRowProps {
  readonly row: EditorRowView;
  readonly title: Text | string;
  readonly state: "default" | "dragging" | "removing";
  readonly onLift: () => void;
  readonly onMoveBy: (delta: -1 | 1) => void;
  readonly onDrop: () => void;
  readonly onCancelDrag: () => void;
  readonly onRemove: () => void;
}
/** C-H35 (HM-06): Add a row. */
export interface AddRowSheetProps {
  readonly open: boolean;
  readonly premade: ReadonlyArray<PremadeRow>;
  readonly savedFilters: ReadonlyArray<SavedFilter>;
  readonly onAddPremade: (row: PremadeRow) => void;
  readonly onAddSaved: (savedFilterId: string) => void;
  readonly onDismiss: () => void;
}

// =====================================================================================================================
// Feed (FD-02..FD-12; feed.css, feed-sheets.css)
// =====================================================================================================================

/** C-F03..C-F07 (FD-02): mode, sort (labelled from medium width, icon with dot below), filter with badge, settings. */
export interface FeedToolbarProps {
  readonly mode: FeedFilterMode;
  readonly sort: FeedSort;
  readonly sortForm: "labelled" | "icon";
  readonly badge: number;
  readonly disabled: boolean;
  /** The Refresh button alone: left usable while the first start waits (it is the retry); defaults to `disabled`. */
  readonly refreshDisabled?: boolean;
  /** C-F08 paused line: shown only in the For you order while learning is paused. */
  readonly paused: boolean;
  readonly onMode: (mode: FeedFilterMode) => void;
  readonly onSort: () => void;
  readonly onFilter: () => void;
  readonly onSettings: () => void;
  readonly onResume: () => void;
  readonly onRefresh: () => void;
  readonly refreshing: boolean;
}
/** C-F09 / C-F10 / C-F11 (FD-03): the list, one or two columns, card frames, back to top (C-F35), end row (C-F61). */
export interface FeedListProps {
  readonly items: ReadonlyArray<{ readonly key: ItemKey; readonly isScene: boolean }>;
  readonly columns: 1 | 2;
  readonly generation: number;
  readonly restoreIndex: number | null;
  readonly droppedHead: number;
  readonly end: ListEndProps["state"];
  readonly renderCard: (key: ItemKey, index: number) => React.ReactNode;
  readonly onEndReached: () => void;
  readonly onRetryMore: () => void;
  readonly onRestored: () => void;
  readonly onPlace: (index: number, key: ItemKey | null) => void;
  /** Visibility of media frames (FD-06's pickPlayingCard input). */
  readonly onVisibility: (cards: ReadonlyArray<{ key: ItemKey; ratio: number; topPx: number; isScene: boolean }>) => void;
}
/** C-F35 (FD-03): shown past 600 px of scroll. */
export interface BackToTopProps {
  readonly shown: boolean;
  readonly onPress: () => void;
}
/** C-F13..C-F16 (FD-04): header row. */
export interface CardHeaderProps {
  readonly title: string;
  readonly href: string;
  readonly performers: ReadonlyArray<{ readonly id: string; readonly name: string }>;
  readonly studio: string | null;
  readonly avatar: AvatarProps | null;
  readonly kind: "scene" | "gallery";
  readonly onOpen: (info: PressInfo) => void;
  readonly onMenu: (info: PressInfo) => void;
}
/** C-F17..C-F23 (FD-05): media frame, poster crossfade, buffering ring, overlays, playing strip, mute. */
export interface SceneMediaProps {
  readonly state: "idle" | "loading" | "playing" | "retrying" | "paused" | "handedOff";
  readonly posterUrl: string | null;
  readonly studio: string | null;
  readonly resolution: string | null;
  readonly durationSec: number | null;
  /** Playing strip: time left and progress with marker positions (0..1). */
  readonly progress: { readonly fraction: number; readonly leftSec: number; readonly markers: ReadonlyArray<number> } | null;
  readonly muted: boolean;
  /** C-W04 on the mute toggle (sound blocked by the browser). */
  readonly soundBlocked: boolean;
  /** Where FD-06 attaches the preview element. */
  readonly containerRef: React.Ref<HTMLDivElement>;
  /** A click on the video opens the pager (FE6). */
  readonly onOpen: (info: PressInfo) => void;
  readonly onToggleMute: () => void;
}
/** C-F24 / C-F25 / C-F26, C-F27, C-F30 (FD-04): footer with reactions. */
export interface ReactionsBarProps {
  readonly kind: "scene" | "gallery";
  readonly liked: boolean;
  readonly meh: boolean;
  /** Video cards only (a gallery cannot be saved): the Save button, between "meh" and Like. Absent = not drawn. */
  readonly save?: SaveSlot | null;
  readonly imageCount: number | null;
  readonly onLike: (liked: boolean) => void;
  readonly onMeh: (on: boolean) => void;
  readonly onOpenGallery: () => void;
}
/** C-F12 / C-F29 (FD-04, FD-08): one Feed card. */
export interface FeedCardProps {
  readonly componentId: "C-F12" | "C-F29";
  readonly itemKey: ItemKey;
  readonly header: CardHeaderProps;
  readonly media: SceneMediaProps | GalleryCollageProps;
  readonly reactions: ReactionsBarProps;
  readonly fold: FoldProps["fold"];
}
/** C-F31..C-F34 (FD-08): the collage (layout from FD-07's albumLayout), waiting placeholder (3 s cap), cells. */
export interface GalleryCollageProps {
  readonly state: "waiting" | "revealing" | "revealed";
  readonly heightPx: number;
  readonly cells: ReadonlyArray<{ readonly imageId: string; readonly url: string; readonly x: number; readonly y: number;
    readonly w: number; readonly h: number }>;
  readonly studio: string | null;
  readonly onOpenImage: (imageId: string) => void;
  readonly onOpen: () => void;
  readonly onCellDecoded: (imageId: string) => void;
}
/** C-F38 (FD-09): link chips. */
export interface LinkChipsProps {
  readonly studio: { readonly id: string; readonly name: string } | null;
  readonly performers: ReadonlyArray<{ readonly id: string; readonly name: string }>;
  readonly tags: ReadonlyArray<{ readonly id: string; readonly name: string }>;
  readonly hrefOf: (kind: "studio" | "performer" | "tag", id: string) => string;
  /** When given, a plain click calls onOpen(kind, id) instead of following the link (the caller closes the info sheet, then moves inside Stash's single-page app); Ctrl, Cmd and middle clicks follow hrefOf in the browser. When absent, a plain click follows the link. */
  readonly onOpen?: (kind: "studio" | "performer" | "tag", id: string) => void;
}
/** C-F39 / C-F40 (FD-09): info sheet; rows are label text keys and formatted values. */
export interface InfoSheetProps {
  readonly open: boolean;
  readonly title: string;
  readonly state: "loading" | "error" | "content";
  readonly chips: LinkChipsProps | null;
  readonly rows: ReadonlyArray<{ readonly label: Text; readonly value: string | null }>;
  readonly onDismiss: () => void;
}
/** C-F41 (FD-10). */
export interface SortSheetProps {
  readonly open: boolean;
  readonly sorts: ReadonlyArray<FeedSort>;
  readonly current: FeedSort;
  readonly onSelect: (sort: FeedSort) => void;
  readonly onDismiss: () => void;
  /** The screen's one OverlayHistory, passed to the kit's Sheet (SheetProps.overlays; rule B-BACK). Batch 6 item 16:
   *  declared; SortSheet.tsx passes it on in FD-10's follow-up (one prop on its Sheet). */
  readonly overlays?: OverlayHistory;
  /** DL-02: the sort button the menu hangs from, and which edge meets it ("start" for the labelled button, "end" for the icon). */
  readonly anchor?: HTMLElement | null;
  readonly align?: "start" | "end";
}
/** C-F42 / C-F43 (FD-10): settings sheet, draft applied on close, with the "Verify index" row (C-F44) as the app has
 *  it (BACKEND-CONTRACT 5.4). No "More settings" link (C-S08: scope correction 1 items 1, 6). Opening and closing tell
 *  FeedController.settingsSheetOpen. */
export interface FeedSettingsSheetProps {
  readonly open: boolean;
  readonly gridSize: number;
  readonly gridSizes: ReadonlyArray<number>;
  readonly onGridSize: (n: number) => void;
  readonly verify: VerifyIndexRowProps;
  readonly onForYou: () => void;
  readonly onDismiss: () => void;
  /** As SortSheetProps.overlays (batch 6 item 16; SettingsSheet.tsx passes it on in FD-10's follow-up). */
  readonly overlays?: OverlayHistory;
  /** DL-05: the settings button the window hangs from (its end edge meets the button's end edge). */
  readonly anchor?: HTMLElement | null;
}
/** C-F44 (FD-10): full-width outline button (webFeedVerifyAction) with the spinner while "queued" or "running"
 *  (disabled then); lines, button states and how long an outcome stays as feed/api.ts FeedVerifyRow says. */
export interface VerifyIndexRowProps {
  readonly row: FeedVerifyRow;
  readonly onVerify: () => void;
}
// =====================================================================================================================
// Filter windows: the Feed's (FD-11a..FD-11e) and the shared name picker; criteria from src/filters/api.ts
// =====================================================================================================================

/** C-F45 / C-F46 / C-F47 / C-F81..C-F84 (FD-11a): the window, its search, the type control, the footer. */
export interface FeedFilterWindowProps {
  readonly open: boolean;
  /** C-F87 titles "Filter scenes" / "Filter feed". */
  readonly title: Text;
  readonly search: string;
  /** Shown in All mode only. */
  readonly kind: "scenes" | "galleries" | null;
  readonly shortWindow: boolean;
  readonly onSearch: (text: string) => void;
  readonly onKind: (kind: "scenes" | "galleries") => void;
  readonly onClear: () => void;
  readonly onApply: () => void;
  readonly onDismiss: () => void;
  readonly children: React.ReactNode;
}
/** C-F48 / C-F62..C-F70 (FD-11b): panel, chip strip, group headers, unsupported note, criterion rows. */
export interface FilterPanelProps {
  readonly entity: FilterEntity;
  readonly groups: ReadonlyArray<{ readonly group: CriterionGroup; readonly title: Text;
    readonly specs: ReadonlyArray<CriterionSpec> }>;
  readonly applied: ReadonlyArray<Criterion>;
  readonly savedChip: { readonly name: string; readonly highlighted: boolean } | null;
  readonly searchChip: string | null;
  readonly unsupportedNote: boolean;
  readonly openId: string | null;
  readonly look: "sheet" | "overlay";
  readonly labelOf: (spec: CriterionSpec) => Text;
  readonly valueTextOf: (c: Criterion) => string;
  readonly onOpen: (id: string | null) => void;
  readonly onRemove: (id: string) => void;
  readonly onRemoveSearchChip: () => void;
  readonly onSaved: () => void;
  readonly renderEditor: (spec: CriterionSpec, current: Criterion | null) => React.ReactNode;
}
/** C-F69 (FD-11b): row; "Any" when no value (round 4). */
export interface CriterionRowProps extends PressableProps {
  readonly title: Text;
  readonly valueText: string | null;
  readonly open: boolean;
}
/** C-F71..C-F78 (FD-11c): one editor; the editor kind follows the spec's kind. */
export interface CriterionEditorProps {
  readonly spec: CriterionSpec;
  readonly value: Criterion | null;
  readonly modifiers: ReadonlyArray<CriterionModifier>;
  readonly modifierText: (m: CriterionModifier) => Text;
  /** C-F78 validation message (one of six); null hides it. */
  readonly validation: Text | null;
  readonly onChange: (c: Criterion | null) => void;
  /** Names editors (C-F77): the bound picker search (U2). */
  readonly searchNames?: NameSearch;
}
/** U2: a bound name search (FL-01's NameSource.search with the kind fixed by the caller). */
export type NameSearch = (q: { text: string; page: number; perPage: number }, opts?: { signal?: AbortSignal }) =>
  Promise<Result<NamePage>>;
/** C-F120..C-F126, C-RF12, C-RF13 (FD-11d, RL-13): the name picker shared by both windows. */
export interface IdPickerProps {
  readonly componentId: "C-F120" | "C-RF12";
  readonly kind: NameKind;
  readonly picked: ReadonlyArray<IdLabel>;
  readonly folded: boolean;
  readonly search: NameSearch;
  /** The app's wait before a typed text is searched, ms (read from the app's IdPicker by FD-11d). */
  readonly debounceMs: number;
  readonly pickedPlacement: "above" | "below";
  readonly mode: "box" | "sliver";
  readonly match?: { readonly value: ReelsMatch; readonly options: ReadonlyArray<ReelsMatch>;
    readonly onChange: (m: ReelsMatch) => void } | null;
  readonly includeSubItems?: { readonly on: boolean; readonly onChange: (on: boolean) => void } | null;
  readonly onToggle: (row: NameRow, picked: boolean) => void;
  readonly onFold: (folded: boolean) => void;
}
/** C-F110..C-F112, C-F49, C-F50, C-RF27, C-RF28 (FD-11e, RL-15): saved filters. */
export interface SavedFilterListProps {
  readonly componentId: "C-F110" | "C-RF27";
  readonly state: "loading" | "error" | "empty" | "content" | "refreshing";
  readonly filters: ReadonlyArray<SavedFilter>;
  readonly activeId: string | null;
  /** The name search shows only above 10 filters (D255). */
  readonly searchShown: boolean;
  readonly searchText: string;
  readonly onSearch: (text: string) => void;
  readonly onSelect: (f: SavedFilter) => void;
  readonly onSaveCurrent: () => void;
  readonly onRename: (f: SavedFilter) => void;
  readonly onDelete: (f: SavedFilter) => void;
  readonly onRetry: () => void;
}
/** C-F113, C-F114, C-F115, C-RF30: the save / rename / replace / delete form (a dialog in the Feed, in place in Reels). */
export interface SavedFilterFormProps {
  readonly componentId: "C-F113" | "C-F114" | "C-F115" | "C-RF30";
  readonly kind: "save" | "rename" | "replace" | "delete";
  readonly name: string;
  readonly error: Text | null;
  readonly busy: boolean;
  readonly onName: (name: string) => void;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}

// =====================================================================================================================
// Reels (RL-04..RL-15; reels.css, reels-desktop.css, reel-details.css, filter.css, filter-editors.css)
// =====================================================================================================================

/** C-R01, C-W08, C-W05 (RL-04, IN-01): the stage and the pager. Wheel notches, rail and keys reach the runtime as
 *  ReelsInputAction (RS5 of reels/types.ts). */
export interface ReelsStageProps {
  readonly componentId: "C-R01" | "C-W05";
  readonly pageCount: number;
  readonly settledPage: number;
  /** Paging locked: scrubbing, 2x, trackpad pinch. */
  readonly locked: boolean;
  readonly hidden: boolean;
  readonly renderPage: (page: number) => React.ReactNode;
  /** What lies over the frame, inside .ts-reel-pager after the pages (prototype order): the chrome (RL-06), the flash,
   *  seek feedback and hearts (RL-07), the info row and Like (RL-08), the scrub bar (RL-09), a state page (batch 6
   *  item 7). */
  readonly frame?: React.ReactNode;
  /** The drawn rail (C-W12, src/reels/Rail.tsx with ReelsRailProps), placed beside the frame, between the frame and the
   *  details (prototype order). The stage takes the element, not the rail's data (batch 6 item 7: `rail` removed). */
  readonly railNode?: React.ReactNode;
  /** The details panel (RL-10), or null when it is closed: the stage places what it gets (batch 6 item 7: `panelOpen`
   *  removed; the pager never read it). */
  readonly details: React.ReactNode;
  readonly onAction: (action: ReelsInputAction, source: "wheel" | "button" | "key") => void;
  readonly onTargetPage: (page: number) => void;
  readonly onSettledPage: (page: number) => void;
  readonly onCurrentPage: (page: number) => void;
  /** C-W05 only: Close returns to the same Feed card. */
  readonly onClose?: () => void;
}
/** C-W12 (with C-W09, C-W13; RL-04b Rail.tsx): Previous, Next, fill or fit (no 2x button, owner 2026-11-15). One callback per button, as
 *  built (batch 6 item 8); the screen maps each to ReelsRuntime.input(action, "button") with the actions "previous",
 *  "next", "fillFit", "speedLatch". */
export interface ReelsRailProps {
  /** At the first reel: Previous cannot be pressed. */
  readonly previousDisabled: boolean;
  /** At the last reel: Next cannot be pressed. */
  readonly nextDisabled: boolean;
  /** The frame fills the stage (C-W13 pressed look, aria-pressed true). */
  readonly fill: boolean;
  readonly onPrevious: () => void;
  readonly onNext: () => void;
  /** Fill or fit (C-W13; the F key does the same). */
  readonly onFillFit: () => void;
  /** The Save button, in the column directly above Like. Absent = not drawn. */
  readonly save?: SaveSlot | null;
}
/** C-R02, C-R31 (RL-05): black ground, poster until the first frame, the video element (attached by the pool). */
export interface ReelPageProps {
  readonly page: number;
  readonly posterUrl: string | null;
  readonly fill: boolean;
  readonly firstFrame: boolean;
  readonly buffering: BufferingProps["kind"] | null;
  readonly paused: boolean;
  /** ReelsPlayerPool.attach(page, container): RL-05 calls it from an effect. */
  readonly attach: (container: HTMLElement) => () => void;
  readonly children?: React.ReactNode;
}
/** C-R03..C-R08, C-R14, C-W04 (RL-06): fade layer, scrims, top row, mute pill (with the sound hint), pills. */
export interface ReelsChromeProps {
  readonly visible: boolean;
  readonly muted: boolean;
  readonly soundBlocked: boolean;
  readonly sortName: Text | string;
  readonly sortDirection: string;
  readonly filterLabel: Text | string;
  readonly filterDot: boolean;
  /** C-W05 replaces Sort and Filter with Close. */
  readonly pager: boolean;
  readonly onToggleMute: () => void;
  readonly onOpenSort: (anchor: HTMLElement) => void;
  readonly onOpenFilter: (anchor: HTMLElement) => void;
  readonly onRefresh: () => void;
  /** [desktop] The sound control's level (0.01..1; default 1). */
  readonly level?: number;
  /** [desktop] The page's sound is unlocked and not refused (default true). */
  readonly soundAudible?: boolean;
  /** [desktop] The slider, the wheel or a key chose a sound: "live" heard at once, "commit" to keep. */
  readonly onSetSound?: (next: { readonly muted: boolean; readonly volume: number }, phase: "live" | "commit") => void;
  /** [desktop] A mouse press or drag on the sound control ended (Reels: focus goes back to the stage). */
  readonly onSoundPointerDone?: () => void;
}
/** C-R09 2x label; C-R10 "Filled" / "Fitted" note (RL-06). */
export interface ReelsNoticesProps {
  readonly fast: boolean;
  readonly fitNote: "filled" | "fitted" | null;
}
/** C-R11 flash, C-R12 seek feedback, C-R13 heart burst (RL-07). Pointer input goes through createClickArbiter. */
export interface ReelsGesturesProps {
  readonly flash: "play" | "pause" | null;
  readonly seek: { readonly forward: boolean; readonly seconds: number } | null;
  readonly heart: { readonly x: number; readonly y: number; readonly id: number } | null;
  readonly onClick: (zone: ReelsClickZone, x: number, y: number) => void;
  readonly onHoldStart: () => void;
  readonly onHoldEnd: () => void;
}
/** C-R15, C-R17 (RL-08): info row with Like at the frame's bottom edge. */
export interface ReelsInfoRowProps {
  readonly loading: boolean;
  readonly title: string;
  readonly subLine: string;
  readonly disabled: boolean;
  /** The Save button on the phone-width one-row form (left of Like). Absent = not drawn. */
  readonly save?: SaveSlot | null;
  readonly onOpenInfo: () => void;
}
/** C-R18 (RL-09): the scrub bar is a slider (Arrow Left / Right 5 s, Home, End while focused). */
export interface ScrubBarProps {
  readonly view: ReelsProgressView;
  readonly hidden: boolean;
  /** Sprite preview in the bubble (also while the pointer rests on the bar). */
  readonly sprite: { readonly vttUrl: string; readonly spriteUrl: string } | null;
  readonly onDragStart: () => void;
  readonly onDragMove: (fraction: number) => void;
  readonly onDragEnd: () => void;
  readonly onFocus: (focused: boolean) => void;
  readonly onStep: (stepMs: number) => void;
  readonly onJump: (to: "start" | "end") => void;
}
/** C-R20..C-R27 (RL-10): beside the frame from 1312 px, overlay below (RS8 of reels/types.ts). */
export interface ReelsDetailsProps {
  readonly form: "panel" | "overlay";
  readonly open: boolean;
  readonly state: "loading" | "missing" | "content";
  readonly title: string;
  readonly subtitle: string;
  readonly liked: boolean;
  readonly rating100: number | null;
  readonly performers: ReadonlyArray<{ readonly id: string; readonly name: string; readonly imageUrl: string | null }>;
  readonly studio: { readonly id: string; readonly name: string } | null;
  readonly tags: ReadonlyArray<{ readonly id: string; readonly name: string }>;
  readonly markers: ReadonlyArray<{ readonly seconds: number; readonly title: string }>;
  readonly markersExpanded: boolean;
  readonly openInPlayerHref: string;
  readonly onLike: (liked: boolean) => void;
  readonly onNavigate: (kind: "performer" | "studio" | "tag", id: string) => void;
  readonly onSeekToMarker: (seconds: number) => void;
  readonly onToggleMarkers: (expanded: boolean) => void;
  readonly onClose: () => void;
}
/** C-R29 / C-RF33 (RL-11): the Sort window. */
export interface ReelsSortWindowProps {
  readonly open: boolean;
  readonly anchor: HTMLElement | null;
  readonly options: ReadonlyArray<ReelsSortOption>;
  readonly isSelected: (o: ReelsSortOption) => boolean;
  readonly directionLabel: (o: ReelsSortOption) => string;
  readonly labelOf: (o: ReelsSortOption) => Text | string;
  readonly onSelect: (o: ReelsSortOption) => void;
  readonly onDismiss: () => void;
}
/** C-R32 (RL-11): list state pages. */
export interface ReelsStatePageProps {
  readonly state: "loading" | "offline" | "error" | "empty";
  readonly onRetry: () => void;
}
/** reels_filter_labels.dart ReelsFilterView: the Filter window's views: the main list, the Saved list, or one filter's
 *  editor (More filters' rows are a second step). Batch 6 item 25 (as built in src/reels/filter/Chips.tsx). */
export type ReelsFilterViewId =
  | "main" | "saved" | "title" | ReelsPickKind | "length" | "orientation" | "recent" | "more" | ReelsFlag
  | "rating" | "resolution";
/** The editor views of RL-14 (More filters' list included). */
export type ReelsEditorViewId = "title" | "length" | "orientation" | "recent" | "more" | ReelsFlag | "rating" | "resolution";
/** The bound name read of the window's suggestions (rule U2): `perPage` names of one kind matching the text. The app
 *  reads them sorted by scene count, most first (reels_filter_search.dart 270-288 -> search_rank.dart 168-174), so the
 *  assembly binds it to NameSource.search with `sort: "scenes_count"` (NameQuery.sort, batch 6 item 28). */
export type ReelsFindNames = (kind: ReelsPickKind, text: string, perPage: number, opts: { readonly signal: AbortSignal }) =>
  Promise<Result<NamePage>>;
/** What the content of a slot gets (RL-13, RL-14, RL-15 build against this, never against Window.tsx). Every change goes
 *  through these callbacks; a slot never keeps a copy of the picks. Batch 6 item 25, as built. */
export interface ReelsFilterSlotContext {
  /** The view the content is drawn in. */
  readonly view: ReelsFilterViewId;
  readonly state: ReelsState;
  readonly picks: ReelsPicks;
  /** Any filter changed (ReelsPicksChanged; the list reloads, the window stays). Build `next` with the reels/picks.ts
   *  helpers. `added`: the chip key of a filter just added (reelsPickChipKey / reelsTitleChipKey of Chips.tsx, or
   *  "length", "orientation", "recent", "rating", "resolution", REELS_FLAG_FIELD[flag]): that chip gets the ring and
   *  never folds. */
  readonly onPicks: (next: ReelsPicks, added?: string | null) => void;
  /** One view in (More filters' rows: open("rating") ...). */
  readonly open: (view: ReelsFilterViewId) => void;
  /** Back to the main view (Saved: after a filter is chosen or saved). */
  readonly home: () => void;
  /** Any other intent (saved filters: ReelsSavedFilterSelected, ReelsSavedFilterSaved, ReelsSavedFilterDeleted,
   *  ReelsReloadSavedFilters; Playback: ReelsToggleLoop, ReelsToggleAutoAdvance). */
  readonly dispatch: (intent: ReelsIntent) => void;
  /** D47: while something is open on top of the view (a question, a condition menu that is not its own focus layer),
   *  register a handler; the back arrow and Escape call it first and go back only when it returns false. Pass null
   *  when it closes. One handler per view. */
  readonly setBackHandler: (fn: (() => boolean) | null) => void;
}
/** The window's plug points; content is drawn inside the view's scrolling body under the window's own header (back
 *  arrow, title, Clear): a slot draws no header of its own. The context carries only what the window owns; anything
 *  else a slot needs is bound by the Reels assembly when it builds `slots` (closures). RL-13's picker list (C-RF12)
 *  reads the kind's names from the server page by page with NameSource.search sorted by name (NameQuery.sort absent
 *  or "name", as the pickers), not with `findNames` (the main view's suggestions, most scenes first). Batch 6 item
 *  25, as built. */
export interface ReelsFilterSlots {
  /** RL-13: the picker of a kind (C-RF12, C-RF13), drawn in the kind's view body. */
  readonly kind?: (kind: ReelsPickKind, ctx: ReelsFilterSlotContext) => React.ReactNode;
  /** RL-14: an editor (C-RF14..C-RF19, C-RF21, C-RF25) or the More filters list (C-RF20). */
  readonly editor?: (view: ReelsEditorViewId, ctx: ReelsFilterSlotContext) => React.ReactNode;
  /** RL-15: the Saved view body (C-RF26..C-RF32). */
  readonly saved?: (ctx: ReelsFilterSlotContext) => React.ReactNode;
  /** RL-15: the Playback heading and the Loop and Auto-advance rows at the end of the main view (C-RF23, C-RF24). */
  readonly playback?: (ctx: ReelsFilterSlotContext) => React.ReactNode;
}
/** C-RF01..C-RF11 (RL-12; the slots carry RL-13..RL-15): the Filter window. ONE shape (batch 6 item 25): the state
 *  machine owns the picks and the saved filter (`state`, changed only through `dispatch`); what is local to the window
 *  (the open view and its stack, the search text and its suggestions, the folded chips, the ring) is the window's own
 *  state, never a prop. */
export interface ReelsFilterWindowProps {
  readonly open: boolean;
  /** The Filter pill. */
  readonly anchor: HTMLElement | null;
  /** The screen's one OverlayHistory (the browser's Back closes the window). */
  readonly overlays?: OverlayHistory;
  readonly state: ReelsState;
  readonly dispatch: (intent: ReelsIntent) => void;
  /** null when there is no server session (only "Title contains" shows). */
  readonly findNames: ReelsFindNames | null;
  readonly slots: ReelsFilterSlots;
  /** Closed by Escape at the main view, Back, a click outside, or the pill leaving the page. The caller dispatches
   *  ReelsOverlayDismissed. */
  readonly onDismiss: () => void;
}
/** C-RF14..C-RF19, C-RF21, C-RF25 (RL-14): the editors; each edits one part of the picks. */
export type ReelsEditorProps =
  | { readonly editor: "title"; readonly titles: ReadonlyArray<string>; readonly match: ReelsMatch;
      readonly onAdd: (t: string) => void; readonly onRemove: (t: string) => void; readonly onMatch: (m: ReelsMatch) => void }
  | { readonly editor: "orientation"; readonly value: "PORTRAIT" | "LANDSCAPE" | "SQUARE" | null;
      readonly onChange: (v: "PORTRAIT" | "LANDSCAPE" | "SQUARE" | null) => void }
  | { readonly editor: "recent"; readonly value: number | null; readonly onChange: (days: number | null) => void }
  | { readonly editor: "flag"; readonly flag: ReelsFlag; readonly value: boolean | null;
      readonly onChange: (v: boolean | null) => void }
  | { readonly editor: "length"; readonly value: ReelsLength | null; readonly onChange: (v: ReelsLength | null) => void }
  | { readonly editor: "rating"; readonly value: ReelsRating | null; readonly onChange: (v: ReelsRating | null) => void }
  | { readonly editor: "resolution"; readonly value: ReelsResolution | null; readonly moreSizesOpen: boolean;
      readonly onChange: (v: ReelsResolution | null) => void; readonly onMoreSizes: (open: boolean) => void };
/** C-RF13 (RL-13): pick row. */
export interface PickRowProps extends PressableProps {
  readonly row: NameRow;
  readonly picked: boolean;
}

// =====================================================================================================================
// For you (FY-02..FY-06; foryou.css, foryou-styles.css)
// =====================================================================================================================

/** C-Y01..C-Y03, C-Y17..C-Y23 (FY-02): the controls page. */
export interface ForYouPageProps {
  readonly state: "loading" | "ready";
  readonly showFeedMix: boolean;
  readonly paused: boolean;
  readonly form: "page" | "panel";
  readonly neverShowCounts: { readonly performers: number; readonly studios: number; readonly tags: number } | null;
  readonly hiddenCount: number;
  readonly children: React.ReactNode;
  readonly onNeverShow: () => void;
  readonly onCustomize: () => void;
  readonly onShowHidden: () => void;
  readonly onResetAll: () => void;
  readonly onResume: () => void;
}
/** C-Y04 / C-Y05 (FY-02, FY-04). */
export interface StyleCardProps extends PressableProps {
  readonly name: Text | string;
  readonly description?: Text;
  readonly selected: boolean;
  readonly edited: boolean;
  readonly own: boolean;
  readonly dimmed?: boolean;
  readonly onStyleMenu?: (anchor: HTMLElement) => void;
}
/** C-Y06..C-Y09 (FY-02): stop slider with Auto. */
export interface StopSliderRowProps {
  readonly title: Text;
  readonly slider: SliderProps;
  readonly auto: { readonly on: boolean; readonly reason: Text | null; readonly onReset: () => void } | null;
}
/** C-Y13, C-H42 (FY-03): quick window. */
export interface ForYouQuickWindowProps {
  readonly open: boolean;
  readonly anchor: HTMLElement | null;
  readonly state: "loading" | "ready";
  readonly compact: boolean;
  readonly styles: ReadonlyArray<{ readonly id: string; readonly name: Text | string; readonly active: boolean }>;
  readonly paused: boolean;
  readonly onSelectStyle: (id: string) => void;
  readonly onPause: (paused: boolean) => void;
  readonly onAll: () => void;
  readonly onDismiss: () => void;
}
/** C-Y24..C-Y30 (FY-04): styles list, name dialog, style menu, editor and footer. */
export interface StyleEditorProps {
  readonly state: "loading" | "deleted" | "ready";
  readonly builtIn: boolean;
  readonly sliders: ReadonlyArray<StopSliderRowProps>;
  readonly discover: SliderProps;
  readonly footer: { readonly enabled: boolean; readonly changed: number; readonly onReset: () => void };
}
/** C-Y31..C-Y37, C-Y39 (FY-05): never show page, entry chips and marks, search window, picker. */
export interface NeverShowProps {
  readonly groups: ReadonlyArray<{ readonly kind: "performer" | "studio" | "tag";
    readonly entries: ReadonlyArray<{ readonly id: string; readonly name: string }> }>;
  readonly onRemove: (kind: "performer" | "studio" | "tag", id: string) => void;
  readonly onSearch: () => void;
}
export interface NeverShowSearchProps {
  readonly open: boolean;
  readonly filter: "all" | "performer" | "studio" | "tag";
  readonly state: "start" | "loading" | "results" | "noResults";
  readonly results: ReadonlyArray<{ readonly kind: "performer" | "studio" | "tag"; readonly id: string;
    readonly name: string; readonly added: boolean }>;
  readonly text: string;
  readonly onText: (t: string) => void;
  readonly onFilter: (f: "all" | "performer" | "studio" | "tag") => void;
  readonly onToggle: (kind: "performer" | "studio" | "tag", id: string, add: boolean) => void;
  readonly onDismiss: () => void;
}
export interface NeverShowPickerProps {
  readonly open: boolean;
  readonly anchor: HTMLElement | null;
  readonly entries: ReadonlyArray<{ readonly kind: "performer" | "studio" | "tag"; readonly id: string;
    readonly name: string; readonly checked: boolean }>;
  readonly onCheck: (kind: "performer" | "studio" | "tag", id: string, checked: boolean) => void;
  readonly onConfirm: () => void;
  readonly onDismiss: () => void;
}

// =====================================================================================================================
// Search (SR-02, SR-03; scope correction 1 item 10: the field and one results page of videos)
// =====================================================================================================================

/** C-SE01, C-SE02, C-SE18 (SR-02): the field in the top strip. Nothing runs while typing (no suggestions). */
export interface SearchFieldProps {
  readonly text: string;
  readonly onText: (t: string) => void;
  /** Enter: SearchController.submit. */
  readonly onSubmit: (t: string) => void;
  /** Escape in the field: leaves the field (B16). */
  readonly onEscape: () => void;
}
/** C-SE03 (with C-SE06 reveal, C-SE07 / C-SE38 waiting skeleton, C-SE08 / C-SE39 stalled line, C-SE40 error block,
 *  C-SE10 / C-SE41 no-results block, C-SE15 the route page) (SR-03): the results page frame and its states; its notice
 *  host (U8) is the page's own. States by `phase`:
 *   idle     before a search (no query): the empty state, titled with the app's searchRecentEmpty
 *            ("Search your library") is the field's hint.
 *   loading  the skeleton (C-SE38); after 4 s the stalled line (`stalled`: searchStalled "Couldn't search." + Retry).
 *   ready    the results list (C-W17), then the links row (C-W18).
 *   empty    the no-results block (C-SE41): searchNoResults { query }, searchNoResultsBody, the action
 *            searchBrowseAllScenes (Stash's own scenes list); then the links row (C-W18).
 *   error    the error block (C-SE40) with Retry. */
export interface SearchPageProps {
  readonly phase: SearchPhase;
  readonly query: string;
  readonly total: number | null;
  /** Loading for 4 s or more (C-SE39). */
  readonly stalled: boolean;
  readonly failure: ToastyError | null;
  readonly links: SearchLinksRowProps;
  /** The no-results block's action: Stash's own scenes list (a real link). */
  readonly browseAllScenesHref: string;
  readonly onRetry: () => void;
  readonly children: React.ReactNode;
}
/** C-W18 (SR-03): one plain text link per kind (SEARCH_LINK_KINDS: performers, studios, tags, galleries, images,
 *  groups), each to Stash's own list page with the query (search/api.ts stashListHref). Worded
 *  webSearchSeeAllInStash { kind } ("{kind} in Stash"). `kindLabel` = stashSectionLabel(stash, kind) (shell/api.ts;
 *  SR-INT reads it). All six links are shown whatever Menu items hides: each opens Stash's own page. Under the results
 *  list or the no-results block; wraps at narrow widths and at 200 % text. */
export interface SearchLinksRowProps {
  readonly query: string;
  readonly links: ReadonlyArray<{ readonly kind: SearchLinkKind; readonly kindLabel: string; readonly href: string }>;
}
/** C-W17 (SR-03): the matching videos with Home's scene card (C-H17, HomeCardProps), Home's grid columns by width and
 *  Home's paging (the footer spinner, ListEndProps); the skeleton while loading is the page's (C-SE38). */
export interface SearchResultsListProps {
  readonly items: ReadonlyArray<SearchScene>;
  readonly columns: number;
  readonly footer: ListEndProps["state"];
  readonly onEndReached: () => void;
  readonly onRetryMore: () => void;
  readonly onOpen: (item: SearchScene, info: PressInfo) => void;
  readonly onMenu: (item: SearchScene, info: PressInfo) => void;
}

// Settings page and Appearance (ST-02, TH-03..TH-05; C-S01..C-S08, C-T01..C-T30): not built, scope correction 1
// items 1-4, 13. The theme choice is shell/api.ts ThemeChoice (Stash's own setting rows).

// =====================================================================================================================
// Every built component id -> its props type (W0-TYPES-CHECK and the trace check read this). Ids not built are in
// NOT_BUILT_COMPONENT_IDS (UI-COMPONENTS.md "not built" table and round 4).
// =====================================================================================================================

export interface ComponentPropsById {
  // ---- navigation shell: C-N01..C-N13 are in shell/api.ts ShellComponentPropsById (no import cycle)
  // ---- web-only
  "C-W01": Pinnable; "C-W02": Record<string, never>; "C-W03": MenuProps; "C-W04": { readonly shown: boolean };
  "C-W05": ReelsStageProps; "C-W07": Record<string, never>; "C-W08": ReelsStageProps;
  "C-W09": IconButtonProps; "C-W10": NoticeProps; "C-W11": IconButtonProps; "C-W12": ReelsRailProps;
  "C-W13": IconButtonProps; "C-W15": EdgeScrollerProps; "C-W16": ThumbScrubProps;
  "C-W17": SearchResultsListProps; "C-W18": SearchLinksRowProps;
  // ---- Home
  "C-H01": SpinnerProps; "C-H08": QuietLineProps; "C-H09": ChipBarProps;
  "C-H10": ChipProps; "C-H11": Record<string, never>; "C-H12": SkeletonProps; "C-H13": ChipProps;
  "C-H14": ChipSwitcherProps; "C-H15": ChipListProps; "C-H16": ChipListProps; "C-H17": HomeCardProps;
  "C-H18": ShelfProps; "C-H19": ShelfTileProps; "C-H20": PerformerLineProps; "C-H21": HomeCardProps;
  "C-H22": ChipListProps; "C-H23": ChipListProps; "C-H24": SkeletonProps; "C-H25": StateBlockProps;
  "C-H26": StateBlockProps; "C-H27": ListEndProps; "C-H28": CenterProps; "C-H29": PictureProps;
  "C-H30": PositionCounterProps; "C-H31": PreviewHoverProps; "C-H32": AvatarProps; "C-H33": CustomizeSheetProps;
  "C-H34": EditorRowProps; "C-H35": AddRowSheetProps; "C-H36": SheetProps; "C-H37": OptionRowProps;
  "C-H38": ToastProps; "C-H39": MenuProps; "C-H41": QuietLineProps; "C-H42": ForYouQuickWindowProps; "C-H43": FoldProps;
  // ---- Feed
  "C-F01": SpinnerProps; "C-F03": FeedToolbarProps; "C-F04": SegmentedProps<FeedFilterMode>; "C-F05": IconButtonProps;
  "C-F06": IconButtonProps; "C-F07": IconButtonProps; "C-F08": QuietLineProps; "C-F09": FeedListProps;
  "C-F10": FeedListProps; "C-F11": { readonly itemKey: ItemKey; readonly children: React.ReactNode };
  "C-F12": FeedCardProps; "C-F13": CardHeaderProps; "C-F14": AvatarProps; "C-F15": CardHeaderProps;
  "C-F16": IconButtonProps; "C-F17": SceneMediaProps; "C-F18": SceneMediaProps; "C-F19": BufferingProps;
  "C-F20": SceneMediaProps; "C-F21": SceneMediaProps; "C-F22": SceneMediaProps; "C-F23": SceneMediaProps;
  "C-F24": ReactionsBarProps; "C-F25": ReactionsBarProps; "C-F26": MehButtonProps; "C-F27": LikeButtonProps;
  "C-F29": FeedCardProps; "C-F30": ButtonProps; "C-F31": GalleryCollageProps;
  "C-F32": GalleryCollageProps; "C-F33": GalleryCollageProps; "C-F34": GalleryCollageProps; "C-F35": BackToTopProps;
  "C-F36": MenuProps; "C-F37": ToastProps; "C-F38": LinkChipsProps; "C-F39": InfoSheetProps; "C-F40": InfoSheetProps;
  "C-F41": SortSheetProps; "C-F42": FeedSettingsSheetProps; "C-F43": SegmentedProps<number>;
  "C-F44": VerifyIndexRowProps;
  "C-F45": FeedFilterWindowProps; "C-F46": TextFieldProps; "C-F47": SegmentedProps<"scenes" | "galleries">;
  "C-F48": FilterPanelProps; "C-F49": SavedFilterListProps; "C-F50": SavedFilterListProps; "C-F54": FoldProps;
  "C-F55": SkeletonProps; "C-F57": StateBlockProps; "C-F59": StateBlockProps;
  "C-F60": StateBlockProps; "C-F61": ListEndProps;
  "C-F62": FilterPanelProps; "C-F63": ChipRowProps; "C-F64": ChipProps; "C-F65": ChipProps; "C-F66": ChipProps;
  "C-F67": SectionLabelProps; "C-F68": { readonly shown: boolean }; "C-F69": CriterionRowProps;
  "C-F70": CriterionEditorProps; "C-F71": CriterionEditorProps; "C-F72": TextFieldProps; "C-F73": RatingProps;
  "C-F74": SegmentedProps<"any" | "yes" | "no">; "C-F75": CriterionEditorProps; "C-F76": CriterionEditorProps;
  "C-F77": IdPickerProps; "C-F78": { readonly message: Text | null }; "C-F81": FeedFilterWindowProps;
  "C-F82": TextFieldProps; "C-F83": SegmentedProps<"scenes" | "galleries">; "C-F84": FeedFilterWindowProps;
  "C-F87": SheetProps; "C-F110": SavedFilterListProps; "C-F111": OptionRowProps; "C-F112": TextFieldProps;
  "C-F113": SavedFilterFormProps; "C-F114": SavedFilterFormProps; "C-F115": SavedFilterFormProps; "C-F116": SheetProps;
  "C-F120": IdPickerProps; "C-F121": TextFieldProps; "C-F122": ChipRowProps; "C-F123": ChipProps;
  "C-F124": PickRowProps; "C-F125": StateBlockProps; "C-F126": { readonly total: number | null };
  // ---- Reels screen and playback
  "C-R01": ReelsStageProps; "C-R02": ReelPageProps; "C-R03": ReelsChromeProps; "C-R04": ReelsChromeProps;
  "C-R05": ReelsChromeProps; "C-R06": ReelsChromeProps; "C-R07": ReelsChromeProps; "C-R08": ReelsChromeProps;
  "C-R09": ReelsNoticesProps; "C-R10": ReelsNoticesProps; "C-R11": ReelsGesturesProps; "C-R12": ReelsGesturesProps;
  "C-R13": ReelsGesturesProps; "C-R14": ReelsChromeProps; "C-R15": ReelsInfoRowProps;
  "C-R17": LikeButtonProps; "C-R18": ScrubBarProps; "C-R20": ReelsDetailsProps; "C-R21": ReelsDetailsProps;
  "C-R22": LikeButtonProps; "C-R23": RatingProps; "C-R24": AvatarProps; "C-R25": ReelsDetailsProps;
  "C-R26": ChipProps; "C-R27": ReelsDetailsProps; "C-R28": AnchoredWindowProps; "C-R29": ReelsSortWindowProps;
  "C-R30": SwitchRowProps; "C-R31": BufferingProps; "C-R32": ReelsStatePageProps;
  // ---- Reels filter window
  "C-RF01": ReelsFilterWindowProps; "C-RF02": ReelsFilterWindowProps; "C-RF03": TextFieldProps;
  "C-RF04": ReelsFilterWindowProps; "C-RF05": WindowSectionProps; "C-RF06": ButtonProps; "C-RF07": ChipProps;
  "C-RF08": { readonly line: "none" | "oneBlock" | "changed"; readonly name: string | null };
  "C-RF09": ChipRowProps; "C-RF10": ChipProps; "C-RF11": ChipProps; "C-RF12": IdPickerProps; "C-RF13": PickRowProps;
  "C-RF14": ReelsEditorProps; "C-RF15": ReelsEditorProps; "C-RF16": ReelsEditorProps; "C-RF17": ReelsEditorProps;
  "C-RF18": ReelsEditorProps; "C-RF19": ReelsEditorProps; "C-RF20": WindowRowProps;
  "C-RF21": { readonly value: Text; readonly options: ReadonlyArray<{ readonly value: string; readonly text: Text }>;
    readonly open: boolean; readonly inline: boolean; readonly onOpen: (open: boolean) => void;
    readonly onChange: (v: string) => void };
  "C-RF22": WindowRowProps; "C-RF23": WindowSectionProps; "C-RF24": SwitchRowProps;
  "C-RF25": { readonly text: Text }; "C-RF26": WindowRowProps; "C-RF27": SavedFilterListProps;
  "C-RF28": WindowRowProps; "C-RF29": SkeletonProps; "C-RF30": SavedFilterFormProps; "C-RF31": ToastProps;
  "C-RF32": StateBlockProps; "C-RF33": ReelsSortWindowProps;
  // ---- For you
  "C-Y01": ForYouPageProps; "C-Y02": { readonly title: Text; readonly sub?: Text }; "C-Y03": Record<string, never>;
  "C-Y04": StyleCardProps; "C-Y05": { readonly shown: boolean }; "C-Y06": StopSliderRowProps;
  "C-Y07": StopSliderRowProps; "C-Y08": SliderProps; "C-Y09": SliderProps; "C-Y10": SliderProps;
  "C-Y11": SwitchRowProps; "C-Y12": QuietLineProps; "C-Y13": ForYouQuickWindowProps; "C-Y14": WindowRowProps;
  "C-Y15": QuietLineProps; "C-Y16": SliderProps; "C-Y17": OptionRowProps; "C-Y18": OptionRowProps;
  "C-Y19": OptionRowProps; "C-Y20": ButtonProps; "C-Y21": DialogProps; "C-Y22": SpinnerProps;
  "C-Y23": { readonly kind: "videos" | "galleries" }; "C-Y24": { readonly styles: ReadonlyArray<StyleCardProps>;
    readonly ownHeading: boolean; readonly onNew: () => void };
  "C-Y25": SectionLabelProps; "C-Y26": ButtonProps; "C-Y27": DialogProps; "C-Y28": MenuProps;
  "C-Y29": StyleEditorProps; "C-Y30": StyleEditorProps; "C-Y31": NeverShowProps; "C-Y32": ChipProps;
  "C-Y33": { readonly kind: "performer" | "studio" | "tag"; readonly large?: boolean };
  "C-Y34": NeverShowSearchProps; "C-Y35": ChipProps; "C-Y36": NeverShowSearchProps; "C-Y37": NeverShowSearchProps;
  "C-Y38": MenuProps; "C-Y39": NeverShowPickerProps; "C-Y40": FoldProps; "C-Y41": FoldProps; "C-Y42": FoldProps;
  "C-Y43": ToastProps; "C-Y44": SheetProps; "C-Y45": ButtonProps; "C-Y46": IconButtonProps;
  // ---- Search (scope correction 1 item 10)
  "C-SE01": TextFieldProps; "C-SE02": IconButtonProps; "C-SE03": SearchPageProps;
  "C-SE06": { readonly revealed: boolean; readonly children: React.ReactNode }; "C-SE07": SkeletonProps;
  "C-SE08": { readonly onRetry: () => void }; "C-SE10": StateBlockProps; "C-SE15": SearchPageProps;
  "C-SE18": TextFieldProps; "C-SE38": SkeletonProps; "C-SE39": { readonly onRetry: () => void };
  "C-SE40": StateBlockProps; "C-SE41": StateBlockProps;
}
/** The UI ids; with shell/api.ts ShellComponentPropsById (C-N01..C-N13, C-W06) every built id
 *  (shell/api.ts AllComponentPropsById, BuiltComponentId). */
export type UiComponentId = keyof ComponentPropsById;
/** UI-COMPONENTS.md "not built" table, exactly (95 ids; regenerate from it, never by hand): the settings page,
 *  Appearance, the icon rail and phone forms, the app's search screen parts, the Browse-only parts. Suffixes: ":no-server-part"
 *  (C-H01, C-F01: only their "no server" part is not built; the spinner part is typed above), ":on-hold" (item 12:
 *  C-F28, C-R16). BuiltComponentId (shell/api.ts) = every other row of UI-COMPONENTS.md. */
export const NOT_BUILT_COMPONENT_IDS = [
  "C-F01:no-server-part", "C-F02", "C-F28:on-hold", "C-F51", "C-F52", "C-F53", "C-F58", "C-F79", "C-F80", "C-F85",
  "C-F86", "C-F117", "C-F118", "C-F119", "C-H01:no-server-part", "C-H02", "C-H03", "C-H04", "C-H05", "C-H06", "C-H40",
  "C-N04", "C-N07", "C-N09", "C-R16:on-hold", "C-R19", "C-S01", "C-S02", "C-S03", "C-S04", "C-S05", "C-S06", "C-S07",
  "C-S08", "C-SE04", "C-SE05", "C-SE09", "C-SE11", "C-SE12", "C-SE13", "C-SE14", "C-SE16", "C-SE17", "C-SE19",
  "C-SE31", "C-SE32", "C-SE33", "C-SE34", "C-SE35", "C-SE36", "C-SE37", "C-SE42", "C-SE43", "C-SE44", "C-SE45",
  "C-SE46", "C-SE47", "C-SE48", "C-SE49", "C-SE50", "C-SE51", "C-SE52", "C-SE53", "C-SE54", "C-SE55", "C-T01",
  "C-T02", "C-T03", "C-T04", "C-T05", "C-T06", "C-T07", "C-T08", "C-T09", "C-T10", "C-T11", "C-T12", "C-T13", "C-T14",
  "C-T15", "C-T16", "C-T17", "C-T18", "C-T19", "C-T20", "C-T21", "C-T22", "C-T23", "C-T24", "C-T25", "C-T26", "C-T27",
  "C-T28", "C-T29", "C-T30",
] as const;
/** Props of one component id (for the prototype harness and visual tests). */
export type UiPropsOf<I extends UiComponentId> = ComponentPropsById[I];
