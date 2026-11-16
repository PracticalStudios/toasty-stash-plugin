// UI-01: the pressable base shared by every pressable thing of the kit (Button, IconButton, Chip, the actions of Toast
// and StateBlock): one native button, or a real link when `href` is given, or (as="span") a span with role="button" for a
// control that must hold another button (a filter chip with its cross). Owns press, keyboard (Enter and Space), modified
// clicks on links, the menu gesture (right-click, ContextMenu key, Shift + F10) and the pinned state classes of the
// prototype. The focus ring (C-W01) is drawn by src/ui/base/ui-01.shell.css and needs an ancestor with the class
// `ts-root`: the plugin's root element (the one every screen and the toast host render under) must carry it.
import * as React from "react";
import type { ComponentId, PinnedState, PressableProps, PressInfo } from "./props";
import { resolveText } from "./text";

/** Joins class names, skipping empty ones. */
export function classes(...names: Array<string | false | null | undefined>): string {
  return names.filter((n) => typeof n === "string" && n.length > 0).join(" ");
}

function pinClass(pin: PinnedState | undefined): string {
  if (pin === "hover") return "is-hover";
  if (pin === "focus") return "is-focus";
  if (pin === "pressed") return "is-pressed";
  return "";
}

export interface PressableElementProps extends PressableProps {
  readonly className?: string;
  readonly componentId?: ComponentId;
  readonly ariaPressed?: boolean;
  readonly ariaBusy?: boolean;
  /** A spoken name that is already a string (a server name); wins over `ariaLabel`. */
  readonly labelText?: string;
  /** The native title attribute (a hint for a control whose name is its icon). */
  readonly title?: string;
  /** "span": a span with role="button" and its own Enter / Space handling (for a control that holds another button). */
  readonly as?: "button" | "span";
  /** Extra attributes (data-*), passed on as they are. */
  readonly attrs?: Readonly<Record<string, string | undefined>>;
  readonly children?: React.ReactNode;
}

function infoOf(e: React.MouseEvent<HTMLElement>): PressInfo {
  // A click made by the keyboard (Enter or Space) has detail 0 and no pointer position.
  const keyboard = e.detail === 0;
  return { at: keyboard ? null : { x: e.clientX, y: e.clientY }, shift: e.shiftKey, source: keyboard ? "keyboard" : "pointer" };
}

/** True when the event came from this control itself, not from another pressable inside it (the cross of a chip). */
function isOwn(e: React.SyntheticEvent<HTMLElement>): boolean {
  const target = e.target as Element | null;
  return !target || !target.closest || target.closest("button, a[href], [role=\"button\"]") === e.currentTarget;
}

/** A native button (type="button"), or an anchor when `href` is set and the control is enabled, or a span (as="span"). */
export function Pressable(props: PressableElementProps): React.ReactElement {
  const { className, componentId, ariaLabel, labelText, title, as, attrs, ariaPressed, ariaBusy, children, onPress, onMenu, disabled, href, pin } = props;
  const cls = classes(className, pinClass(pin));
  const isSpan = as === "span" && href === undefined;
  const keyMenu = React.useRef<"menu" | "f10" | "done" | null>(null); // the key whose contextmenu event may follow (until its keyup or a mouse press)

  const onClick = (e: React.MouseEvent<HTMLElement>) => {
    if (!isOwn(e)) return;
    if (disabled) { e.preventDefault(); return; }
    // Ctrl / Cmd + click, Shift + click (a new window) or a middle click on a real link: the browser opens it and onPress is not called.
    if (href !== undefined && (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1)) return;
    if (!onPress) return;
    if (href !== undefined) e.preventDefault();
    // A button (or span button) pressed inside a card that is itself a link: the press is this control's, never the link's
    // (the like button, the cross of a chip, the card's menu button). Only inside a link, so a click elsewhere still
    // reaches the handlers above (a click-outside close) as before.
    else if (e.currentTarget.parentElement?.closest("a[href]")) { e.preventDefault(); e.stopPropagation(); }
    onPress(infoOf(e));
  };
  const onContextMenu = (e: React.MouseEvent<HTMLElement>) => {
    if (!onMenu || disabled || !isOwn(e)) return;
    const fromKey = keyMenu.current;
    keyMenu.current = null;
    e.preventDefault();
    if (fromKey === "f10" || fromKey === "done") return; // already answered: Shift + F10 on its keydown, or the Menu key by the fallback below
    onMenu(fromKey === "menu" ? { at: null, shift: e.shiftKey, source: "keyboard" } : { at: { x: e.clientX, y: e.clientY }, shift: e.shiftKey, source: "pointer" });
  };
  // The Menu key's contextmenu event: Chromium sends it with the keydown; some browsers send it only after the keyup, and
  // headless Firefox was measured sending none (tests/e2e/ui-UI-01.spec.ts). So after the keyup wait briefly: if no event
  // answered, answer once here and swallow a late event, so the menu opens exactly once in every browser.
  const onKeyUp = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key === "F10") { window.setTimeout(() => { if (keyMenu.current === "f10") keyMenu.current = null; }, 0); return; }
    if (e.key !== "ContextMenu") return;
    const shift = e.shiftKey;
    window.setTimeout(() => {
      if (keyMenu.current !== "menu") return; // the contextmenu event already answered (or a mouse press cleared the flag)
      keyMenu.current = "done";
      if (onMenu && !disabled) onMenu({ at: null, shift, source: "keyboard" });
      window.setTimeout(() => { if (keyMenu.current === "done") keyMenu.current = null; }, 400);
    }, 60);
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (disabled || e.target !== e.currentTarget) return; // a key pressed inside (the cross of a chip) is that control's
    // The ContextMenu key: the browser follows the keydown with a contextmenu event (measured in Chromium); the call is
    // made there, once, with no pointer position. Shift + F10 is only a keydown, so it calls here.
    if (onMenu && e.key === "ContextMenu") { keyMenu.current = "menu"; return; }
    if (onMenu && e.key === "F10" && e.shiftKey) {
      keyMenu.current = "f10";
      e.preventDefault();
      onMenu({ at: null, shift: true, source: "keyboard" });
      return;
    }
    // A span has no native key handling: Enter and Space press it (a button and a link get theirs from the browser).
    if (isSpan && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      onPress?.({ at: null, shift: e.shiftKey, source: "keyboard" });
    }
  };

  const label = labelText !== undefined ? labelText : ariaLabel !== undefined ? resolveText(ariaLabel) : undefined;
  const common = {
    ...attrs,
    className: cls,
    title,
    "data-component": componentId,
    "aria-label": label,
    "aria-pressed": ariaPressed,
    "aria-busy": ariaBusy ? true : undefined,
    onClick,
    onContextMenu,
    onKeyDown,
    onKeyUp,
    onMouseDown: () => { keyMenu.current = null; },
  };
  if (isSpan) {
    return (
      <span {...common} role="button" tabIndex={disabled ? -1 : 0} aria-disabled={disabled ? true : undefined}>{children}</span>
    );
  }
  if (href !== undefined && !disabled) {
    return <a {...common} href={href}>{children}</a>;
  }
  return <button {...common} type="button" disabled={disabled}>{children}</button>;
}
