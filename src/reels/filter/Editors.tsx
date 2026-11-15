/**
 * RL-14 Editors.tsx: the small editors inside the Reels Filter window: Title (C-RF14), the single-choice rows of
 * Orientation and Recently added (C-RF15), the yes / no rows of the More filters flags (C-RF16), Length (C-RF17), Rating
 * (C-RF18), Resolution (C-RF19), the More filters list (C-RF20), the Condition field with its floating menu (C-RF21), the
 * fold row of More sizes (C-RF22 fold form) and the note line (C-RF25 look).
 * App: lib/features/reels/ui/reels_filter_editors.dart (ReelsFilterNote :25, ReelsFilterChoice :48, ReelsFilterNavRow :86,
 * ReelsLengthEditor :202, ReelsOrientationEditor :341, ReelsRecentEditor :376, ReelsMoreList :412, ReelsFlagEditor :443,
 * ReelsRatingEditor :487, ReelsResolutionEditor :581), reels_filter_kinds.dart (ReelsTitleEditor :112, _TitleRow :237),
 * reels_filter_menu.dart (ReelsWindowMenuLayer :38, ReelsConditionField :163), reels_filter_labels.dart (labels, :126-168).
 *
 * Each editor is a controlled component: the value comes in, a change goes out (the types are ReelsEditorProps of
 * src/ui/props.ts); the window's picks are changed only by the slot function `reelsEditorSlot`, which builds the next picks
 * with the helpers of src/reels/picks.ts. What an editor keeps itself is what the app's editor states keep too: the text
 * typed in a field, "Custom range" chosen while its fields are empty, the Condition chosen before a star or a size, an open
 * menu. They plug into RL-12's window through `ReelsFilterSlots.editor` (see `reelsEditorSlot`).
 *
 * Rules (each with its app source):
 *  - Title: Enter adds the typed title unless it is there (trimmed, ignoring case), clears the field and keeps it focused;
 *    Enter on an empty field leaves it (kinds :200-207). The "Add" row under the field shows while text is typed; it reads
 *    "Added" with a tick when the title is there, and a tap adds or removes it (:215-226, :147-157). The note under it is the
 *    help text while no title is set, else any / all / none by the Condition (:228-238). Only a title that is ADDED rings its
 *    chip (the picks change carries its chip key).
 *  - Length: presets 30, 60, 90, 180 s (ReelsLength.presets); "Custom range" opens two digit-only fields From and To; every
 *    keystroke writes the range; a range with neither end is no length; tapping Custom range again clears the length; the
 *    fields empty and Custom drops when the length is cleared from outside (:216-246).
 *  - Rating: Condition greater than / is / less than; a tap on the set star clears; the Condition changed before a star is
 *    kept in the editor, after one it rewrites the rating (:501-545).
 *  - Resolution: Condition at least / is / is not / less than; "More sizes" stays open while a size that is not usual is
 *    set; the 1920p row reads "Part of 4K" (:595-650).
 *  - Condition field: the menu closes on a pick (it writes only when the value changed), on a click outside (which does
 *    nothing else), on Back and Escape (the window's back handler) and when the field leaves (menu :199-270).
 * Pure functions (no browser) are exported for the tests: reelsDigitsOnly, reelsParseSeconds, reelsLengthFromFields,
 * reelsLengthEquals, reelsLengthIsCustom, reelsTitleHas, reelsMatchModifier, reelsMatchLabel, reelsResolutionLine,
 * reelsResolutionRows, reelsMoreRowSet, reelsTitleNote, reelsRatingFromStars, reelsTabStopIndex.
 */
import * as React from "react";
import type { CriterionModifier } from "../../filters/api";
import type {
  ReelsFlag, ReelsLength, ReelsMatch, ReelsPicks, ReelsRating, ReelsResolution, ReelsResolutionMatch, ReelsResolutionSize,
} from "../types";
import type { ComponentId, PinnedState, ReelsEditorProps, ReelsEditorViewId, ReelsFilterSlotContext, ReelsFilterViewId, Text } from "../../ui/props";
import {
  REELS_FLAGS, REELS_LENGTH_PRESETS, REELS_ORIENTATIONS, REELS_RATING_MODIFIERS, REELS_RECENT_CHOICES, REELS_RESOLUTION_SIZES,
  REELS_TITLES_FIELD, reelsPicksTitleMatch, reelsPicksWithFlag, reelsPicksWithMatch, reelsPicksAddingTitle,
  reelsPicksWithoutTitle,
} from "../picks";
import { reelsFlagLabel, reelsModifierLabel, reelsOrientationLabel, reelsResolutionMatchLabel, reelsTitleChipKey, reelsUnderLabel } from "./Chips";
import { REELS_MORE_ROWS, reelsFilterViewTitle } from "./Window";
import { TextField } from "../../ui/TextField";
import { StarsInput } from "../../ui/StarsInput";
import { WindowRow } from "../../ui/WindowRow";
import { OptionGroup } from "../../ui/OptionRow";
import { IconButton } from "../../ui/IconButton";
import { Icon } from "../../ui/Icon";
import { Pressable, classes } from "../../ui/Pressable";
import { resolveText, text } from "../../ui/text";

// ---------------------------------------------------------------------------------------------------------------------
// Pure logic (no browser)
// ---------------------------------------------------------------------------------------------------------------------

/** FilteringTextInputFormatter.digitsOnly: only 0-9 stay (a paste of text leaves what was there). */
export function reelsDigitsOnly(v: string): string {
  return v.replace(/[^0-9]/g, "");
}

/** Dart int.tryParse(text.trim()) for what the digits-only fields hold: whole seconds, or null (empty, or too large to
 *  be an exact integer). */
export function reelsParseSeconds(v: string): number | null {
  const t = v.trim();
  if (!/^[0-9]+$/.test(t)) return null;
  const n = Number(t);
  return Number.isSafeInteger(n) ? n : null;
}

/** _typed: the range of the two fields; both empty (or unreadable) is no length. From above To is kept as typed (the
 *  query swaps it, picks.ts lengthCriterion). */
export function reelsLengthFromFields(from: string, to: string): ReelsLength | null {
  const min = reelsParseSeconds(from);
  const max = reelsParseSeconds(to);
  return min === null && max === null ? null : { min, max };
}

/** ReelsLength.isCustom: a range, not a preset. */
export function reelsLengthIsCustom(l: ReelsLength | null): boolean {
  return l !== null && l.under == null;
}

/** ReelsLength ==: the same preset, or the same two ends. */
export function reelsLengthEquals(a: ReelsLength | null, b: ReelsLength | null): boolean {
  if (a === null || b === null) return a === b;
  return (a.under ?? null) === (b.under ?? null) && (a.min ?? null) === (b.min ?? null) && (a.max ?? null) === (b.max ?? null);
}

/** ReelsPicks.hasTitle: trimmed, ignoring case. */
export function reelsTitleHas(titles: ReadonlyArray<string>, title: string): boolean {
  const t = title.trim().toLowerCase();
  return titles.some((x) => x.toLowerCase() === t);
}

/** ReelsMatch.modifier. */
export function reelsMatchModifier(m: ReelsMatch): CriterionModifier {
  return m === "includes" ? "INCLUDES" : m === "includesAll" ? "INCLUDES_ALL" : "EXCLUDES";
}
/** reelsMatchLabel: the Condition's words are Browse's ("includes", "includes all", "excludes"). */
export function reelsMatchLabel(m: ReelsMatch): Text {
  return reelsModifierLabel(reelsMatchModifier(m));
}

/** The note under the Title field (C-RF25): the help while no title is set, else any / all / none. */
export function reelsTitleNote(titleCount: number, m: ReelsMatch): Text {
  if (titleCount === 0) return text("reelsFilterTitleHelp");
  return m === "includes" ? text("reelsFilterTitleAny") : m === "includesAll" ? text("reelsFilterTitleAll") : text("reelsFilterTitleNone");
}

/** reelsResolutionLine: what Stash matches for `r`, in one line; the plain note without one. */
export function reelsResolutionLine(r: ReelsResolution | null): Text {
  if (r === null) return text("reelsFilterResolutionNote");
  const s = r.size;
  switch (r.match) {
    case "atLeast": return text("reelsFilterResAtLeast", { size: s.label, min: String(s.min) });
    case "equals": return text("reelsFilterResIs", { size: s.label, min: String(s.min), max: String(s.max) });
    case "notEquals": return text("reelsFilterResIsNot", { size: s.label, min: String(s.min), max: String(s.max) });
    case "lessThan": return text("reelsFilterResLess", { size: s.label, min: String(s.min) });
  }
}

/** The resolution rows: the usual sizes (360p to 4K) first, the others under More sizes (ReelsResolutionSize.all order). */
export function reelsResolutionRows(): { readonly usual: ReadonlyArray<ReelsResolutionSize>; readonly more: ReadonlyArray<ReelsResolutionSize> } {
  return { usual: REELS_RESOLUTION_SIZES.filter((s) => s.usual), more: REELS_RESOLUTION_SIZES.filter((s) => !s.usual) };
}

/** ReelsMoreList._set: which rows of More filters show the dot. */
export function reelsMoreRowSet(v: ReelsFilterViewId, p: ReelsPicks): boolean {
  if (v === "rating") return p.rating !== null;
  if (v === "resolution") return p.resolution !== null;
  return (REELS_FLAGS as ReadonlyArray<string>).includes(v) && p.flags[v as ReelsFlag] !== undefined;
}

/** The rating a star tap makes: a tap that clears (null or 0) is no rating, else the Condition at the star's value. */
export function reelsRatingFromStars(modifier: CriterionModifier, value100: number | null): ReelsRating | null {
  return value100 === null || value100 <= 0 ? null : { modifier, value100 };
}

/** Which row of a single-choice group is the one tab stop: the chosen row, else the first (a group with nothing chosen
 *  still has a way in). `chosen` is the index of the chosen row or -1. */
export function reelsTabStopIndex(chosen: number): number {
  return chosen >= 0 ? chosen : 0;
}

// ---------------------------------------------------------------------------------------------------------------------
// Local extras (types the interface file does not have)
// ---------------------------------------------------------------------------------------------------------------------

/** What every editor may be given besides its ReelsEditorProps (local extras; props.ts is not edited). */
export interface ReelsEditorExtras {
  /** D47: an open menu registers a handler here (ctx.setBackHandler of the window); null when it closes. */
  readonly setBackHandler?: (fn: (() => boolean) | null) => void;
  /** Gallery only: forced looks of the editor's rows by index, of the Condition field and of its menu rows. */
  readonly pins?: ReelsEditorPins;
  /** Gallery only: the state the editor starts in (the text typed, Custom range chosen, the Condition chosen before a star
   *  or a size, the menu open). The product never sets these. */
  readonly seed?: ReelsEditorSeed;
}
export interface ReelsEditorPins {
  readonly rows?: Readonly<Record<number, PinnedState>>;
  readonly field?: PinnedState;
  readonly menuRows?: Readonly<Record<number, PinnedState>>;
  readonly stars?: PinnedState;
  readonly input?: PinnedState;
}
export interface ReelsEditorSeed {
  readonly text?: string;
  readonly custom?: boolean;
  readonly modifier?: CriterionModifier;
  readonly match?: ReelsResolutionMatch;
  readonly menuOpen?: boolean;
}

// ---------------------------------------------------------------------------------------------------------------------
// Small parts: note line, choice row, fold row
// ---------------------------------------------------------------------------------------------------------------------

/** C-RF25: the small muted note under a control (ReelsFilterNote). */
export function ReelsNote(props: { readonly children: Text | string }): React.ReactElement {
  const v = props.children;
  return <p className="ts-rf-note" data-component="C-RF25">{typeof v === "string" ? v : resolveText(v)}</p>;
}

export interface ReelsChoiceRowProps {
  readonly componentId?: ComponentId;
  readonly label: Text | string;
  readonly sub?: Text | string;
  readonly selected: boolean;
  /** The group's one tab stop. */
  readonly tabStop: boolean;
  readonly onPress: () => void;
  readonly pin?: PinnedState;
}
/** ReelsFilterChoice: one radio of a single-choice group: the label (bold when chosen) and a tick at the end. Drawn as the
 *  Sort window draws its rows (Pressable + the kit's window-row classes, role radio, arrows move inside OptionGroup). */
export function ReelsChoiceRow(props: ReelsChoiceRowProps): React.ReactElement {
  const { componentId, label, sub, selected, tabStop, onPress, pin } = props;
  const l = typeof label === "string" ? label : resolveText(label);
  const s = sub === undefined ? undefined : typeof sub === "string" ? sub : resolveText(sub);
  return (
    <Pressable
      className={classes("ts-window-row", s !== undefined && "ts-window-row--tall", selected && "is-selected")}
      componentId={componentId}
      pin={pin}
      attrs={{ role: "radio", "aria-checked": selected ? "true" : "false", tabIndex: tabStop ? undefined : "-1" }}
      onPress={onPress}
    >
      <span className="ts-window-row__text">
        <span className="ts-window-row__label">{l}</span>
        {s !== undefined ? <span className="ts-window-row__sub">{s}</span> : null}
      </span>
      <span className="ts-icon ts-icon--check ts-window-row__tick" aria-hidden="true" />
    </Pressable>
  );
}

export interface ReelsChoice {
  readonly key: string;
  readonly label: Text | string;
  readonly sub?: Text | string;
  readonly selected: boolean;
  readonly onPress: () => void;
}
/** A single-choice group (a radiogroup named `label`): the rows are the choices in order. `fold` is a row that is not a
 *  choice (More sizes) and `tail` the choices after it; the one tab stop is counted over all choices. */
export function ReelsChoiceGroup(props: {
  readonly label: Text; readonly choices: ReadonlyArray<ReelsChoice>; readonly pins?: ReelsEditorPins["rows"];
  readonly componentId?: ComponentId; readonly fold?: React.ReactNode; readonly tail?: ReadonlyArray<ReelsChoice>;
}): React.ReactElement {
  const all = props.tail ? [...props.choices, ...props.tail] : props.choices;
  const stop = reelsTabStopIndex(all.findIndex((c) => c.selected));
  const row = (c: ReelsChoice, i: number): React.ReactElement => (
    <ReelsChoiceRow key={c.key} componentId={props.componentId} label={c.label} sub={c.sub} selected={c.selected} tabStop={i === stop}
      pin={props.pins ? props.pins[i] : undefined} onPress={c.onPress} />
  );
  return (
    <OptionGroup label={props.label}>
      {props.choices.map((c, i) => row(c, i))}
      {props.fold ?? null}
      {props.tail ? props.tail.map((c, i) => row(c, props.choices.length + i)) : null}
    </OptionGroup>
  );
}

export interface ReelsFoldRowProps {
  readonly label: Text;
  readonly sub?: Text;
  /** true while folded (the arrow points down). */
  readonly folded: boolean;
  readonly onPress: () => void;
  readonly pin?: PinnedState;
}
/** C-RF22 fold form (ReelsFilterNavRow with `folded`): "More sizes" with an arrow at the end that turns over. The row keeps
 *  its place and is never dimmed (a size under it is set: it stays open and the press does nothing). */
export function ReelsFoldRow(props: ReelsFoldRowProps): React.ReactElement {
  const { label, sub, folded, onPress, pin } = props;
  return (
    <Pressable className="ts-window-row" componentId="C-RF22" pin={pin} attrs={{ "aria-expanded": folded ? "false" : "true" }} onPress={onPress}>
      <span className="ts-window-row__text">
        <span className="ts-window-row__label">{resolveText(label)}</span>
        {sub !== undefined ? <span className="ts-window-row__sub">{resolveText(sub)}</span> : null}
      </span>
      <span className={classes("ts-icon ts-icon--expand-more ts-window-row__end ts-rf-nav__fold", !folded && "is-open")} aria-hidden="true" />
    </Pressable>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// C-RF21: the Condition field and its floating menu
// ---------------------------------------------------------------------------------------------------------------------

export interface ReelsConditionFieldProps<T extends string> extends Pick<ReelsEditorExtras, "setBackHandler" | "pins" | "seed"> {
  readonly value: T;
  readonly values: ReadonlyArray<T>;
  readonly label: (v: T) => string;
  /** Called only for a value that is not the current one. */
  readonly onChange: (v: T) => void;
  /** "In place" (no window layer, the editor shown alone): the open menu is in the flow and pushes what is below it down;
   *  no barrier. Default: floats over the content, as the window draws it. */
  readonly inline?: boolean;
}

/** The room the menu needs under the editor's content, so the window grows instead of cutting it (menu :107-118):
 *  the part of the menu below the content's last element, plus 8 px (the app's 8 dp). */
function growBodyFor(menu: HTMLElement, body: HTMLElement): () => void {
  const last = body.lastElementChild as HTMLElement | null;
  const before = body.style.paddingBottom;
  if (last === null) return () => undefined;
  const base = parseFloat(getComputedStyle(body).paddingBottom) || 0;
  const contentBottom = last.getBoundingClientRect().bottom + base;
  const room = Math.max(0, menu.getBoundingClientRect().bottom + 8 - contentBottom);
  if (room > 0) body.style.paddingBottom = String(base + room) + "px";
  return () => { body.style.paddingBottom = before; };
}

/** C-RF21: Browse's Condition field: the label "Condition" over the value with the drop arrow, underlined; its menu floats
 *  right under it, as wide as the field. */
export function ReelsConditionField<T extends string>(props: ReelsConditionFieldProps<T>): React.ReactElement {
  const { value, values, label, onChange, pins, seed, inline } = props;
  const [open, setOpen] = React.useState(seed?.menuOpen === true);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const menuRef = React.useRef<HTMLDivElement>(null);
  const byUser = React.useRef(false);
  const backRef = React.useRef(props.setBackHandler);
  backRef.current = props.setBackHandler;

  const close = React.useCallback((refocus: boolean): void => {
    setOpen(false);
    if (refocus && rootRef.current !== null) {
      const f = rootRef.current.querySelector<HTMLElement>(".ts-field--select");
      if (f !== null) f.focus();
    }
  }, []);

  // D47: while the menu is open it is the first thing Back and Escape close; and a menu whose field leaves goes with it
  React.useEffect(() => {
    if (!open) return undefined;
    const reg = backRef.current;
    if (reg) reg(() => { close(true); return true; });
    return () => { if (reg) reg(null); };
  }, [open, close]);

  // the window grows by the part of the menu under the content (and the first press moves the focus into the menu)
  React.useLayoutEffect(() => {
    if (!open || menuRef.current === null || rootRef.current === null) return undefined;
    const body = rootRef.current.closest<HTMLElement>(".ts-rf-view__body");
    const undo = body !== null && inline !== true ? growBodyFor(menuRef.current, body) : undefined;
    if (byUser.current) {
      const cur = menuRef.current.querySelector<HTMLElement>('[aria-selected="true"]');
      if (cur !== null) cur.focus();
    }
    return undo;
  }, [open, inline]);

  const pick = (v: T): void => {
    close(true);
    if (v !== value) onChange(v);
  };
  const onMenuKey = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    const keys = ["ArrowDown", "ArrowUp", "Home", "End"];
    if (!keys.includes(e.key) || e.altKey || e.ctrlKey || e.metaKey) return;
    const rows = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="option"]'));
    const at = rows.indexOf(e.target as HTMLElement);
    if (at < 0) return;
    e.preventDefault();
    const next = e.key === "Home" ? 0 : e.key === "End" ? rows.length - 1 : (at + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
    rows[next].focus();
  };

  return (
    <>
      <div ref={rootRef} className="ts-rfe-cond" data-component="C-RF21">
        <TextField look="select" label={text("browseEditorModifier")} value={value} valueText={label(value)} open={open} pin={pins?.field}
          onChange={() => undefined} onOpen={() => { byUser.current = true; setOpen(!open); }} />
        {open ? (
          <div ref={menuRef} className={classes("ts-rfe-menu", inline === true && "ts-rfe-menu--inline")} role="listbox" aria-label={resolveText(text("browseEditorModifier"))} onKeyDown={onMenuKey}>
            {values.map((v, i) => (
              <Pressable key={v} className={classes("ts-window-row", "ts-rfe-menu__row", v === value && "is-current")}
                pin={pins?.menuRows ? pins.menuRows[i] : undefined}
                attrs={{ role: "option", "aria-selected": v === value ? "true" : "false" }} onPress={() => pick(v)}>
                <span className="ts-window-row__text"><span className="ts-window-row__label">{label(v)}</span></span>
              </Pressable>
            ))}
          </div>
        ) : null}
      </div>
      {open && inline !== true ? <div className="ts-rfe-barrier" aria-hidden="true" onClick={() => close(false)} /> : null}
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// C-RF14: Title
// ---------------------------------------------------------------------------------------------------------------------

type OfEditor<E extends ReelsEditorProps["editor"]> = Extract<ReelsEditorProps, { readonly editor: E }>;
type Own<E extends ReelsEditorProps["editor"]> = Omit<OfEditor<E>, "editor"> & ReelsEditorExtras;

const TITLE_MATCHES: ReadonlyArray<ReelsMatch> = ["includes", "includesAll", "excludes"];

/** A title row of the editor: an icon in a circle, the title in quotes, then a tick (the Add row once added) or a cross. */
function TitleRow(props: {
  readonly label: string; readonly icon: "title" | "add"; readonly picked?: boolean; readonly pin?: PinnedState;
  readonly onPress?: () => void; readonly onRemove?: () => void;
}): React.ReactElement {
  const inner = (
    <>
      <span className="ts-avatar ts-avatar--md ts-rfe-title__icon"><Icon name={props.icon} /></span>
      <span className="ts-window-row__text"><span className="ts-window-row__label">{props.label}</span></span>
      {props.picked === true ? <span className="ts-rf-suggest__tick" aria-hidden="true"><span className="ts-icon ts-icon--check" /></span> : null}
    </>
  );
  if (props.onPress) {
    return (
      <Pressable className="ts-window-row ts-window-row--tall" ariaPressed={props.picked === true} pin={props.pin} onPress={props.onPress}>{inner}</Pressable>
    );
  }
  return (
    <div className="ts-window-row ts-window-row--tall">
      {inner}
      {props.onRemove ? (
        <IconButton icon="close" size="sm" variant="muted" label={text("browseChipRemove", { label: props.label })} pin={props.pin} onPress={props.onRemove} />
      ) : null}
    </div>
  );
}

/** C-RF14 (+ C-RF21, C-RF25): Condition, the field that adds what is typed, the Add row, the note, the titles added. */
export function ReelsTitleEditor(props: Own<"title">): React.ReactElement {
  const { titles, match, onAdd, onRemove, onMatch, pins, seed } = props;
  const [typedText, setTyped] = React.useState(seed?.text ?? "");
  const fieldRef = React.useRef<HTMLDivElement>(null);
  const typed = typedText.trim();
  const has = reelsTitleHas(titles, typed);
  const focusField = (): void => { const i = fieldRef.current !== null ? fieldRef.current.querySelector<HTMLInputElement>("input") : null; if (i !== null) i.focus(); };

  /** _toggle: adds `t`, or takes it off when it is there; the field clears. */
  const toggle = (t: string): void => {
    const v = t.trim();
    if (v === "") return;
    if (reelsTitleHas(titles, v)) onRemove(v); else onAdd(v);
    setTyped("");
  };
  /** onSubmitted: Enter on an empty field leaves it; else adds (never removes), clears and stays. */
  const submit = (v: string): void => {
    if (v.trim() === "") {
      const i = fieldRef.current !== null ? fieldRef.current.querySelector<HTMLInputElement>("input") : null;
      if (i !== null) i.blur();
      return;
    }
    if (!reelsTitleHas(titles, v)) onAdd(v.trim());
    setTyped("");
    focusField();
  };

  return (
    <>
      <ReelsConditionField<ReelsMatch> value={match} values={TITLE_MATCHES} label={(m) => resolveText(reelsMatchLabel(m))} onChange={onMatch}
        setBackHandler={props.setBackHandler} pins={pins} seed={seed} />
      <div ref={fieldRef} className="ts-rfe-title__field">
        <TextField look="pill" icon="search" placeholder={text("reelsFilterTitleHint")} value={typedText} pin={pins?.input}
          onChange={setTyped} onSubmit={submit} />
      </div>
      {typed !== "" ? (
        <TitleRow icon="add" label={resolveText(has ? text("reelsFilterTitleAdded", { text: typed }) : text("reelsFilterTitleAdd", { text: typed }))}
          picked={has} pin={pins?.rows ? pins.rows[0] : undefined} onPress={() => toggle(typed)} />
      ) : null}
      <ReelsNote>{reelsTitleNote(titles.length, match)}</ReelsNote>
      {titles.map((t, i) => (
        <TitleRow key={t.toLowerCase()} icon="title" label={resolveText(text("reelsFilterChipTitle", { text: t }))}
          pin={pins?.rows ? pins.rows[i + 1] : undefined} onRemove={() => onRemove(t)} />
      ))}
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// C-RF15, C-RF16: single choice and yes / no
// ---------------------------------------------------------------------------------------------------------------------

/** C-RF15: Orientation: Any orientation, Portrait, Landscape, Square. */
export function ReelsOrientationEditor(props: Own<"orientation">): React.ReactElement {
  const { value, onChange, pins } = props;
  return (
    <ReelsChoiceGroup label={text("browseCritOrientation")} pins={pins?.rows}
      choices={[
        { key: "any", label: text("reelsFilterAnyOrientation"), selected: value === null, onPress: () => onChange(null) },
        ...REELS_ORIENTATIONS.map((o) => ({ key: o, label: reelsOrientationLabel(o), selected: value === o, onPress: () => onChange(o) })),
      ]} />
  );
}

/** C-RF15: Recently added: Any time, the last 7, 30 or 90 days. */
export function ReelsRecentEditor(props: Own<"recent">): React.ReactElement {
  const { value, onChange, pins } = props;
  return (
    <ReelsChoiceGroup label={text("reelsQuickRecentName")} pins={pins?.rows}
      choices={[
        { key: "any", label: text("reelsFilterAnyTime"), selected: value === null, onPress: () => onChange(null) },
        ...REELS_RECENT_CHOICES.map((d) => ({ key: String(d), label: text("reelsFilterLastDays", { days: String(d) }), selected: value === d, onPress: () => onChange(d) })),
      ]} />
  );
}

/** C-RF16: a yes / no flag of More filters: Any, Yes, No. */
export function ReelsFlagEditor(props: Own<"flag">): React.ReactElement {
  const { flag, value, onChange, pins } = props;
  return (
    <ReelsChoiceGroup label={reelsFlagLabel(flag)} pins={pins?.rows}
      choices={[
        { key: "any", label: text("browseFilterAny"), selected: value === null, onPress: () => onChange(null) },
        { key: "yes", label: text("browseEditorYes"), selected: value === true, onPress: () => onChange(true) },
        { key: "no", label: text("browseEditorNo"), selected: value === false, onPress: () => onChange(false) },
      ]} />
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// C-RF17: Length
// ---------------------------------------------------------------------------------------------------------------------

/** C-RF17: the presets, then a custom range in whole seconds. */
export function ReelsLengthEditor(props: Own<"length">): React.ReactElement {
  const { value, onChange, pins, seed } = props;
  const [custom, setCustom] = React.useState(seed?.custom === true);
  const [from, setFrom] = React.useState(value !== null && value.min != null ? String(value.min) : "");
  const [to, setTo] = React.useState(value !== null && value.max != null ? String(value.max) : "");
  const waiting = React.useRef<{ readonly sent: ReelsLength | null } | null>(null);
  const previous = React.useRef<ReelsLength | null>(value);
  const rootRef = React.useRef<HTMLDivElement>(null);

  // didUpdateWidget: a change that is not the one this editor sent came from outside; cleared there (the view's Clear, the
  // chip's cross) means Custom range is no longer chosen and the fields empty
  React.useEffect(() => {
    const ours = waiting.current !== null && reelsLengthEquals(value, waiting.current.sent);
    if (ours) waiting.current = null;
    if (!ours && value === null && previous.current !== null) { setCustom(false); setFrom(""); setTo(""); }
    previous.current = value;
  });

  const write = (l: ReelsLength | null): void => { waiting.current = { sent: l }; onChange(l); };
  const isCustom = custom || reelsLengthIsCustom(value);
  const under = isCustom ? null : (value !== null && value.under != null ? value.under : null);
  const typedFrom = (v: string): void => { const d = reelsDigitsOnly(v); setFrom(d); write(reelsLengthFromFields(d, to)); };
  const typedTo = (v: string): void => { const d = reelsDigitsOnly(v); setTo(d); write(reelsLengthFromFields(from, d)); };
  const done = (): void => { const a = document.activeElement; if (a instanceof HTMLElement && rootRef.current !== null && rootRef.current.contains(a)) a.blur(); };

  const choices: ReelsChoice[] = [
    { key: "any", label: text("reelsFilterAnyLength"), selected: !isCustom && under === null, onPress: () => { setCustom(false); write(null); } },
    ...REELS_LENGTH_PRESETS.map((s) => ({ key: String(s), label: reelsUnderLabel(s), selected: under === s, onPress: () => { setCustom(false); write({ under: s }); } })),
    {
      key: "custom", label: text("reelsFilterCustomRange"), sub: text("reelsFilterCustomRangeSub"), selected: isCustom,
      onPress: () => {
        if (isCustom) { setCustom(false); write(null); return; }
        setCustom(true); setFrom(""); setTo(""); write(null);
      },
    },
  ];
  return (
    <div ref={rootRef}>
      <ReelsChoiceGroup label={text("reelsFilterLength")} choices={choices} pins={pins?.rows} />
      {isCustom ? (
        <div className="ts-rfe-range">
          <div className="ts-rfe-range__cell">
            <TextField look="outline" label={text("browseEditorFrom")} inputMode="decimal" value={from} pin={pins?.input} onChange={typedFrom} onSubmit={done} />
          </div>
          <div className="ts-rfe-range__cell">
            <TextField look="outline" label={text("browseEditorTo")} inputMode="decimal" value={to} onChange={typedTo} onSubmit={done} />
          </div>
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// C-RF18: Rating
// ---------------------------------------------------------------------------------------------------------------------

/** C-RF18: Condition, the stars (a tap on the set star clears) and Clear rating while one is set. */
export function ReelsRatingEditor(props: Own<"rating">): React.ReactElement {
  const { value, onChange, pins, seed } = props;
  const [chosen, setChosen] = React.useState<CriterionModifier>(seed?.modifier ?? "GREATER_THAN");
  const m = value !== null ? value.modifier : chosen;
  return (
    <>
      <ReelsConditionField<CriterionModifier> value={m} values={REELS_RATING_MODIFIERS} label={(v) => resolveText(reelsModifierLabel(v))}
        setBackHandler={props.setBackHandler} pins={pins} seed={seed}
        onChange={(v) => { setChosen(v); if (value !== null) onChange({ modifier: v, value100: value.value100 }); }} />
      <div className="ts-rfe-rating">
        <span className="ts-rfe-rating__label">{resolveText(text("browseEditorValue"))}</span>
        <StarsInput componentId="C-RF18" value100={value !== null ? value.value100 : null} label={text("browseCritRating")} pin={pins?.stars}
          onChange={(v100) => onChange(reelsRatingFromStars(m, v100))} />
      </div>
      {value !== null ? (
        <Pressable className="ts-window-row ts-rfe-clear" pin={pins?.rows ? pins.rows[0] : undefined} onPress={() => onChange(null)}>
          <span className="ts-window-row__text"><span className="ts-window-row__label">{resolveText(text("reelsFilterClearRating"))}</span></span>
        </Pressable>
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// C-RF19: Resolution
// ---------------------------------------------------------------------------------------------------------------------

const RESOLUTION_MATCHES: ReadonlyArray<ReelsResolutionMatch> = ["atLeast", "equals", "notEquals", "lessThan"];

/** C-RF19: Condition, one line saying what Stash matches, Any resolution, the usual sizes, then More sizes (folded until
 *  opened or until one of them is set). */
export function ReelsResolutionEditor(props: Own<"resolution">): React.ReactElement {
  const { value, moreSizesOpen, onChange, onMoreSizes, pins, seed } = props;
  const [chosen, setChosen] = React.useState<ReelsResolutionMatch>(seed?.match ?? "atLeast");
  const m = value !== null ? value.match : chosen;
  const inMore = value !== null && !value.size.usual;
  const open = moreSizesOpen || inMore;
  const { usual, more } = reelsResolutionRows();
  const size = (s: ReelsResolutionSize): ReelsChoice => ({
    key: s.wire, label: s.label, sub: s.wire === "VR_HD" ? text("reelsFilterPartOf4k") : undefined,
    selected: value !== null && value.size.wire === s.wire, onPress: () => onChange({ match: m, size: s }),
  });
  const choices: ReelsChoice[] = [
    { key: "any", label: text("reelsFilterAnyResolution"), selected: value === null, onPress: () => onChange(null) },
    ...usual.map(size),
  ];
  return (
    <>
      <ReelsConditionField<ReelsResolutionMatch> value={m} values={RESOLUTION_MATCHES} label={(v) => resolveText(reelsResolutionMatchLabel(v))}
        setBackHandler={props.setBackHandler} pins={pins} seed={seed}
        onChange={(v) => { setChosen(v); if (value !== null) onChange({ match: v, size: value.size }); }} />
      <ReelsNote>{reelsResolutionLine(value)}</ReelsNote>
      <ReelsChoiceGroup label={text("browseCritResolution")} choices={choices} pins={pins?.rows}
        fold={<ReelsFoldRow label={text("reelsFilterMoreSizes")} sub={open ? undefined : text("reelsFilterMoreSizesSub")} folded={!open}
          onPress={() => { if (!inMore) onMoreSizes(!moreSizesOpen); }} />}
        tail={open ? more.map(size) : undefined} />
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// C-RF20: More filters
// ---------------------------------------------------------------------------------------------------------------------

/** C-RF20: the rows under More filters in the window's order; each opens its editor; a row whose filter is set shows the
 *  dot; none is greyed out. */
export function ReelsMoreList(props: { readonly picks: ReelsPicks; readonly onOpen: (view: ReelsFilterViewId) => void; readonly pins?: ReelsEditorPins["rows"] }): React.ReactElement {
  return (
    <nav className="ts-rf-nav" aria-label={resolveText(text("reelsFilterMore"))}>
      {REELS_MORE_ROWS.map((v, i) => (
        <WindowRow key={v} componentId="C-RF20" kind="nav" text={reelsFilterViewTitle(v)} dot={reelsMoreRowSet(v, props.picks)}
          pin={props.pins ? props.pins[i] : undefined} onPress={() => props.onOpen(v)} />
      ))}
    </nav>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The slot: ReelsFilterSlots.editor
// ---------------------------------------------------------------------------------------------------------------------

/** What an editor view shows for the window's context: the editor of `view` with its value from `ctx.picks` and its
 *  changes sent through `ctx.onPicks`, built with the helpers of picks.ts. */
export function ReelsEditorHost(props: { readonly view: ReelsEditorViewId; readonly ctx: ReelsFilterSlotContext }): React.ReactElement | null {
  const { view, ctx } = props;
  const p = ctx.picks;
  const [moreSizes, setMoreSizes] = React.useState(false);
  const back = ctx.setBackHandler;
  switch (view) {
    case "title":
      return (
        <ReelsTitleEditor titles={p.titles} match={reelsPicksTitleMatch(p)} setBackHandler={back}
          onAdd={(t) => ctx.onPicks(reelsPicksAddingTitle(p, t), reelsTitleChipKey(t))}
          onRemove={(t) => ctx.onPicks(reelsPicksWithoutTitle(p, t))}
          onMatch={(m) => ctx.onPicks(reelsPicksWithMatch(p, REELS_TITLES_FIELD, m))} />
      );
    case "length":
      return <ReelsLengthEditor value={p.length} onChange={(l) => ctx.onPicks({ ...p, length: l })} />;
    case "orientation":
      return <ReelsOrientationEditor value={p.orientation} onChange={(o) => ctx.onPicks({ ...p, orientation: o })} />;
    case "recent":
      return <ReelsRecentEditor value={p.recentDays} onChange={(d) => ctx.onPicks({ ...p, recentDays: d })} />;
    case "more":
      return <ReelsMoreList picks={p} onOpen={ctx.open} />;
    case "rating":
      return <ReelsRatingEditor value={p.rating} setBackHandler={back} onChange={(r) => ctx.onPicks({ ...p, rating: r })} />;
    case "resolution":
      return (
        <ReelsResolutionEditor value={p.resolution} moreSizesOpen={moreSizes} onMoreSizes={setMoreSizes} setBackHandler={back}
          onChange={(r) => ctx.onPicks({ ...p, resolution: r })} />
      );
    default: {
      const flag: ReelsFlag = view;
      return <ReelsFlagEditor flag={flag} value={p.flags[flag] ?? null} onChange={(v) => ctx.onPicks(reelsPicksWithFlag(p, flag, v))} />;
    }
  }
}

/** For `ReelsFilterSlots.editor`: `slots={{ ..., editor: reelsEditorSlot }}`. */
export function reelsEditorSlot(view: ReelsEditorViewId, ctx: ReelsFilterSlotContext): React.ReactNode {
  return <ReelsEditorHost view={view} ctx={ctx} />;
}
