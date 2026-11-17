// UI-13: C-Field (the text field of the prototype's forms.css; the search box C-F46 / C-F82, value fields C-F72, the search pill
// C-RF03, name and length fields). A real `input` inside a `label` element (the whole box focuses it), with an optional icon,
// a clear button while text is present (clearable), a visible label, a hint line and an error line (aria-invalid and
// aria-describedby). Enter calls onSubmit with the text; Escape calls onEscape (B16: leaves the field). The browser's own
// text handling (typing, selection, IME) is untouched. Look "select": the underlined field of C-RF21, a button that shows the
// current value and opens a menu (onOpen; `open` draws the open state); it is not an input.
// `maxLength` (the app's character limit, counted in graphemes and enforced in the change handler, not by the native attribute; a count shows when it is set); `onOpen` / `open` / `valueText` (look "select": the shown value). The wait time of a search is the caller's (the field calls
// onChange on every edit).
import * as React from "react";
import type { TextFieldProps } from "./props";
import { classes } from "./Pressable";
import { resolveText } from "./text";
import { text } from "./props";
import { IconButton } from "./IconButton";

type SegmenterCtor = new (locale?: string, o?: { granularity: "grapheme" }) => { segment(x: string): Iterable<{ segment: string }> };

/** `s` as a person counts characters: grapheme clusters (Intl.Segmenter where it exists, else code points). The field's count and limit use this, not UTF-16 units. */
export function graphemes(s: string): string[] {
  const Seg = (Intl as unknown as { Segmenter?: SegmenterCtor }).Segmenter;
  if (Seg) {
    try { return Array.from(new Seg(undefined, { granularity: "grapheme" }).segment(s), (x) => x.segment); } catch { /* fall back */ }
  }
  return Array.from(s);
}

/** True while the last input was a Tab key press (cleared by any other key or a pointer press): a field focused now was reached by keyboard
 *  navigation, not by auto-focus or a click. :focus-visible cannot tell these apart for a text input, so the search pill uses this to show
 *  the standard focus ring (class is-focus) only on Tab arrival. */
let tabLast = false;
let tabAt = 0;
let tabWired = false;
/** A Tab moves focus during its own key press, so only a focus within this many ms of the Tab counts as its arrival. */
const TAB_FOCUS_MS = 150;
function wireTab(): void {
  if (tabWired || typeof document === "undefined") return;
  tabWired = true;
  document.addEventListener("keydown", (e) => { tabLast = e.key === "Tab"; tabAt = e.timeStamp; }, true);
  document.addEventListener("pointerdown", () => { tabLast = false; }, true);
}
/** True when this focus is the arrival of a Tab press; the marker is spent either way (a later auto-focus never sees it). */
function takeTab(e: { timeStamp: number }): boolean {
  const hit = tabLast && Math.abs(e.timeStamp - tabAt) <= TAB_FOCUS_MS;
  tabLast = false;
  return hit;
}

let nextId = 1;
function useFieldId(): string {
  const ref = React.useRef<string>("");
  if (ref.current === "") ref.current = "ts-field-" + nextId++;
  return ref.current;
}

export function TextField(props: TextFieldProps): React.ReactElement {
  const { componentId, value, placeholder, label, look = "plain", inputMode = "text", hint, icon, clearable, error, autoFocus, disabled, onChange, onSubmit, onEscape, pin, maxLength, onOpen, open, valueText } = props;
  const id = useFieldId();
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const labelText = label ? resolveText(label) : undefined;
  const placeholderText = placeholder ? resolveText(placeholder) : undefined;
  const hintText = hint ? resolveText(hint) : undefined;
  const errorText = error ? resolveText(error) : undefined;
  const [kbd, setKbd] = React.useState(false);
  const pinCls = pin ? "is-" + pin : kbd && look === "pill" ? "is-focus" : "";
  if (look === "pill") wireTab();
  const caretRef = React.useRef<number | null>(null);
  const preRef = React.useRef<{ v: string; at: number | null } | null>(null);
  const applyCaret = (): void => {
    const el = inputRef.current;
    const at = caretRef.current;
    caretRef.current = null;
    if (!el || at === null || document.activeElement !== el) return;
    try { el.setSelectionRange(at, at); } catch { /* caret is a courtesy */ }
  };
  React.useLayoutEffect(applyCaret);
  /** Enforces maxLength by grapheme (typing and paste): cuts on a grapheme border, keeps the caret where the text was changed. */
  const edit = (el: HTMLInputElement): void => {
    const v = el.value;
    if (maxLength !== undefined) {
      const segs = graphemes(v);
      if (segs.length > maxLength) {
        if (graphemes(value).length === maxLength) {
          // already at the limit: the insertion is refused (the app keeps the old text); the caret stays where it was
          const at0 = el.selectionStart;
          caretRef.current = at0 === null ? null : Math.max(0, at0 - (v.length - value.length));
          Promise.resolve().then(applyCaret);
          return;
        }
        const cut = segs.slice(0, maxLength).join("");
        const at = el.selectionStart;
        caretRef.current = at === null ? cut.length : Math.min(at, cut.length);
        if (cut !== value) onChange(cut);
        Promise.resolve().then(applyCaret); // no re-render when the cut text equals the current value
        return;
      }
    }
    onChange(v);
  };

  if (look === "select") {
    return (
      <button
        type="button"
        className={classes("ts-field", "ts-field--select", open ? "is-open" : "", disabled ? "is-disabled" : "", pinCls)}
        aria-haspopup="listbox"
        aria-expanded={open ? true : false}
        disabled={disabled}
        data-component={componentId}
        onClick={() => { if (!disabled && onOpen) onOpen(); }}
      >
        {labelText ? <span className="ts-field__label">{labelText}</span> : null}
        <span className="ts-field__value">{valueText !== undefined ? valueText : value}</span>
        <span className={"ts-icon ts-icon--" + (open ? "expand-less" : "expand-more") + " ts-field__icon"} aria-hidden="true" />
      </button>
    );
  }

  const describedBy = [hintText ? id + "-help" : "", errorText ? id + "-error" : ""].filter((x) => x).join(" ") || undefined;
  const type = inputMode === "search" ? "search" : "text";
  const field = (
    <label
      className={classes("ts-field", look === "pill" ? "ts-field--pill" : "", look === "outline" ? "ts-field--outline" : "", errorText ? "is-invalid" : "", disabled ? "is-disabled" : "", pinCls)}
      onPointerDown={look === "pill" ? () => setKbd(false) : undefined}
    >
      {icon ? <span className={"ts-icon ts-icon--" + icon + " ts-field__icon"} aria-hidden="true" /> : null}
      <input
        ref={inputRef}
        className="ts-field__input"
        type={type}
        inputMode={inputMode === "decimal" ? "decimal" : undefined}
        value={value}
        placeholder={placeholderText}
        aria-label={labelText ?? placeholderText}
        aria-invalid={errorText ? true : undefined}
        aria-describedby={describedBy}
        autoFocus={autoFocus}
        disabled={disabled}
        data-component={componentId}
        onFocus={look === "pill" ? (e) => setKbd(takeTab(e.nativeEvent)) : undefined}
        onBlur={look === "pill" ? () => setKbd(false) : undefined}
        onChange={(e) => { if ((e.nativeEvent as InputEvent).isComposing) onChange(e.currentTarget.value); else edit(e.currentTarget); }}
        onCompositionStart={(e) => { preRef.current = { v: value, at: e.currentTarget.selectionStart }; }}
        onCompositionEnd={(e) => {
          const pre = preRef.current;
          preRef.current = null;
          if (maxLength === undefined || graphemes(e.currentTarget.value).length <= maxLength) return;
          if (pre && graphemes(pre.v).length === maxLength) { caretRef.current = pre.at; onChange(pre.v); Promise.resolve().then(applyCaret); return; } // full before the composition: refused, as a typed key
          edit(e.currentTarget);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && onSubmit && !e.nativeEvent.isComposing) onSubmit(e.currentTarget.value);
          else if (e.key === "Escape" && onEscape) { e.preventDefault(); onEscape(); }
        }}
      />
      {maxLength !== undefined ? <span className="ts-field__counter" aria-hidden="true">{graphemes(value).length}/{maxLength}</span> : null}
      {clearable && value.length > 0 && !disabled ? (
        <IconButton
          className="ts-field__clear"
          icon="close"
          size="sm"
          label={text("searchClear")}
          onPress={() => { onChange(""); if (inputRef.current) inputRef.current.focus(); }}
        />
      ) : null}
    </label>
  );
  if (!labelText && !hintText && !errorText) return field;
  return (
    <div className="ts-field-group">
      {labelText ? <span className="ts-field__label" id={id + "-label"}>{labelText}</span> : null}
      {field}
      {hintText ? <span className="ts-field__help" id={id + "-help"}>{hintText}</span> : null}
      {errorText ? <span className="ts-field__error" id={id + "-error"} role="alert">{errorText}</span> : null}
    </div>
  );
}
