// UI-09: the card menu (C-H39, C-F36) and the right-click menu (C-W03). It is the anchored window of UI-05 in its menu
// form (AnchoredWindow, variant "menu"; the frame is the menu kind of C-Y44) with rows of kind "menu" (WindowRow). The
// placement, focus, Escape, Back and outside-click behavior is AnchoredWindow's; this file adds only:
//  - the arrow keys, Home and End between the rows (the menu's own keys; AnchoredWindow does not have them),
//  - a choice closes the menu after its action (the caller hears it through onDismiss),
//  - a point (right-click or the Menu key's pointer position) becomes a 1 px fixed element at that point, so
//    AnchoredWindow can place the window beside it. The element is removed when the menu closes.
//  - a menu opened at a point returns focus, on close, to the element that had focus when it opened (the window's own focus
//    return goes to its anchor, which is the removed point element; AnchoredWindow's `focusReturn` carries ours),
//  - `dividerBefore` on an item draws a ts-menu__divider (an <hr>, not an item: the arrow keys skip it). The order of the items
//    is the caller's; the menu never reorders them.
// Not done here: the bottom-sheet form under 600 px.
import * as React from "react";
import type { MenuItemSpec, MenuProps } from "./props";
import { AnchoredWindow } from "./AnchoredWindow";
import { currentOpener } from "./focusLayers";
import { WindowRow } from "./WindowRow";

type Point = { readonly x: number; readonly y: number };

/** The rows of a menu, arrow keys included. Used by Menu and by the gallery. */
export function MenuList(props: { readonly items: ReadonlyArray<MenuItemSpec>; readonly onPick: (item: MenuItemSpec) => void }): React.ReactElement {
  const { items, onPick } = props;
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const rows = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("button.ts-window-row:not(:disabled)"));
    if (rows.length === 0) return;
    const at = rows.indexOf(document.activeElement as HTMLElement);
    let next = -1;
    if (e.key === "ArrowDown") next = at < 0 ? 0 : (at + 1) % rows.length;
    else if (e.key === "ArrowUp") next = at < 0 ? rows.length - 1 : (at - 1 + rows.length) % rows.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = rows.length - 1;
    else return;
    e.preventDefault();
    e.stopPropagation();
    rows[next].focus();
  };
  return (
    <div className="ts-menu-list" onKeyDown={onKeyDown}>
      {items.map((item, i) => (
        <React.Fragment key={item.id}>
          {item.dividerBefore && i > 0 ? <hr className="ts-menu__divider" /> : null}
          <WindowRow
            kind="menu"
            text={item.text}
            icon={item.icon}
            danger={item.danger}
            disabled={item.disabled}
            onPress={() => onPick(item)}
          />
        </React.Fragment>
      ))}
    </div>
  );
}

function isPoint(a: MenuProps["anchor"]): a is Point {
  return a !== null && !(a instanceof HTMLElement);
}

/** The card menu or the right-click menu. componentId defaults to C-H39 (the scene card's menu). */
export function Menu(props: MenuProps): React.ReactElement {
  const { componentId = "C-H39", open, anchor, items, onDismiss } = props;
  const point = isPoint(anchor) ? anchor : null;
  const px = point ? point.x : 0;
  const py = point ? point.y : 0;
  const hasPoint = point !== null;
  const [shim, setShim] = React.useState<HTMLElement | null>(null);
  const [returnTo, setReturnTo] = React.useState<HTMLElement | null>(null);

  // A point: one 1 px fixed element at the pointer, made while the menu is open and removed when it closes.
  React.useLayoutEffect(() => {
    if (!open || !hasPoint) return undefined;
    const el = document.createElement("span");
    el.setAttribute("aria-hidden", "true");
    el.style.cssText = "position:fixed;left:" + px + "px;top:" + py + "px;width:1px;height:1px;pointer-events:none;";
    document.body.appendChild(el);
    setReturnTo(currentOpener()); // read before the window takes focus: the element that had focus when the menu opened
    setShim(el);
    return () => { el.remove(); };
  }, [open, hasPoint, px, py]);

  // The anchor AnchoredWindow gets. A point waits for its element (one render later, before paint), so the window is
  // never opened on a stale or missing anchor.
  const pointAnchor = shim !== null && shim.isConnected ? shim : null;
  const anchorEl: HTMLElement | null = point ? pointAnchor : (anchor as HTMLElement | null);
  const showing = open && anchorEl !== null;

  const pick = React.useCallback((item: MenuItemSpec) => {
    item.onSelect();
    onDismiss();
  }, [onDismiss]);

  return (
    <AnchoredWindow
      componentId={componentId}
      open={showing}
      anchor={anchorEl}
      align={point ? "start" : "end"}
      variant="menu"
      focusReturn={point ? returnTo : undefined}
      onDismiss={onDismiss}
    >
      <MenuList items={items} onPick={pick} />
    </AnchoredWindow>
  );
}
