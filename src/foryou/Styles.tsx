// FY-04: the For you style list (C-Y24 list, C-Y25 "Your styles" heading, C-Y26 "New style", C-Y27 name dialog, C-Y28 style menu).
// Port of features/foryou/ui/foryou_style_list.dart. Drawing: prototype components/foryou-styles.css, shipped as src/ui/foryou-styles/fy-04.css.
//
// Three layers, as Controls.tsx:
//  - StyleCards, StyleNameDialog, StyleMenu, styleMenuItems: drawing parts that hold no store (the gallery and the tests draw them from fixed data).
//  - ForYouStyleListView draws the whole list from one settings view and calls the named operations it is given (selectStyle, newStyle,
//    duplicateStyle, renameStyle, deleteStyle, undoDelete, resetStyle). It owns the menu and the dialog.
//  - ForYouStyleList is the connected list: it follows `settings.subscribe`.
// The list goes into the controls page through its `styleList` prop: <ForYouControlsView styleList={<ForYouStyleListView .../>} />.
// What the app does and this port follows (foryou_style_list.dart):
//  - built-ins in the engine's order (Balanced, Fresh, Favorites, Deep cuts), then "Your styles" (only when the user has own styles), then
//    "New style". Every style has the menu button; built-ins: Edit, Duplicate, Reset to default (disabled unless edited); own: Edit,
//    Duplicate, Rename, a divider, Delete (danger).
//  - "New style" asks for a name (the line says which style it starts from: the active one), makes an own style from the active style's
//    values, makes it active and opens its editor (`onEdit`). Rename is prefilled and selected. A blank name is refused (the save button
//    is disabled and Enter does nothing); the name is trimmed; at most 40 characters are typed; a name that already exists is allowed.
//  - Duplicate: "<name> copy" (the settings put it after the original for an own style and at the end of "Your styles" for a built-in), toast
//    "<copy> added"; the copy does not become active. Reset: toast "<name> is back to its default". Delete: toast "<name> deleted" with Undo
//    (the active style falls back to Balanced; Undo puts the style back where it was, active again if it was).
// Web additions: the menu also opens by right-click or the Menu key on a card (anchored beside the card's menu button); the cards are one
// radio group (arrow keys move the focus between the cards, Home and End jump, Space or Enter chooses; only one card is a tab stop).
import * as React from "react";
import type { MenuItemSpec, PinnedState, Text, ToastHost } from "../ui/props";
import type { OverlayHistory } from "../shell/api";
import { TOASTY_ROUTES } from "../shell/routeTable";
import { resolveText, text } from "../ui/text";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { TextField } from "../ui/TextField";
import { AnchoredWindow, WindowFrame } from "../ui/AnchoredWindow";
import { MenuList } from "../ui/Menu";
import { WindowRow } from "../ui/WindowRow";
import { ForYouStyle } from "../engine/knobs";
import type { ForYouKnobs } from "../engine/knobs";
import { isEdited } from "../engine/styles";
import type { ForYouSettingsOps, ForYouSettingsViewFull } from "./settings";
import { StyleCard, styleLine, styleName } from "./Controls";

const r = (t: Text): string => resolveText(t);

/** The address of style `id`'s editor page (the route `forYouStyle` of the shell's route table). */
export function styleEditorPath(id: string): string {
  return TOASTY_ROUTES.forYouStyle.path.replace(":id", encodeURIComponent(id));
}

/** The style id of an editor address (undone encodeURIComponent), or null when the path is not an editor address. */
export function styleIdOfPath(path: string): string | null {
  const prefix = TOASTY_ROUTES.forYouStyle.path.replace(":id", "");
  if (!path.startsWith(prefix) || path.length === prefix.length) return null;
  const rest = path.slice(prefix.length).split(/[/?#]/)[0] as string;
  try {
    return rest === "" ? null : decodeURIComponent(rest);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The list (C-Y24, C-Y25, C-Y26)
// ---------------------------------------------------------------------------------------------------------------------

/** The ids of every style in list order: the built-ins, then the own styles (forYouStyleIds). */
export function styleIds(k: ForYouKnobs): string[] {
  return [...ForYouStyle.builtIns.map((s) => s.key), ...k.own.map((o) => o.id)];
}

export interface StyleCardsProps {
  readonly knobs: ForYouKnobs;
  readonly onSelect: (id: string) => void;
  /** The menu button of a card, or a right-click / the Menu key on it (the anchor is the card's menu button). */
  readonly onMenu: (id: string, anchor: HTMLElement) => void;
  readonly onNew: () => void;
  /** Gallery only: forced looks on cards (by id), on the cards' menu buttons and on the New style button. */
  readonly cardPins?: Readonly<Record<string, PinnedState>>;
  readonly morePins?: Readonly<Record<string, PinnedState>>;
  readonly newPin?: PinnedState;
}

/** C-Y24 with C-Y25 and C-Y26. The cards are a radio group; the New style button is after it. */
export function StyleCards(props: StyleCardsProps): React.ReactElement {
  const { knobs: k, onSelect, onMenu, onNew, cardPins, morePins, newPin } = props;
  const groupRef = React.useRef<HTMLDivElement | null>(null);
  const roving = React.useRef<HTMLElement | null>(null);

  // One card is the tab stop: the chosen one, or the one the arrow keys last moved to. The other cards are reached with the arrow keys.
  React.useLayoutEffect(() => {
    const group = groupRef.current;
    if (!group) return;
    const mains = Array.from(group.querySelectorAll<HTMLElement>(".ts-fy-style__main"));
    let stop: HTMLElement | null = roving.current && mains.includes(roving.current) ? roving.current : null;
    if (stop === null) stop = mains.find((m) => m.getAttribute("aria-checked") === "true") ?? mains[0] ?? null;
    for (const m of mains) m.tabIndex = m === stop ? 0 : -1;
  });

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    const target = e.target as HTMLElement;
    if (!target.classList || !target.classList.contains("ts-fy-style__main")) return;
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const mains = Array.from(e.currentTarget.querySelectorAll<HTMLElement>(".ts-fy-style__main"));
    const at = mains.indexOf(target);
    if (at < 0) return;
    let next = -1;
    if (e.key === "ArrowDown" || e.key === "ArrowRight") next = (at + 1) % mains.length;
    else if (e.key === "ArrowUp" || e.key === "ArrowLeft") next = (at - 1 + mains.length) % mains.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = mains.length - 1;
    else return;
    e.preventDefault();
    const to = mains[next] as HTMLElement;
    roving.current = to;
    for (const m of mains) m.tabIndex = m === to ? 0 : -1;
    to.focus();
  };

  const card = (id: string): React.ReactElement => {
    const b = ForYouStyle.builtInOf(id);
    const name = styleName(k, id);
    return (
      <div
        key={id}
        className="ts-fys-item"
        onContextMenu={(e) => {
          const more = e.currentTarget.querySelector<HTMLElement>(".ts-icon-btn");
          if (!more) return;
          e.preventDefault();
          onMenu(id, more);
        }}
      >
        <StyleCard
          name={name}
          line={styleLine(k, id)}
          selected={k.activeId === id}
          edited={b !== null && isEdited(k, b)}
          own={b === null}
          pin={cardPins ? cardPins[id] : undefined}
          morePin={morePins ? morePins[id] : undefined}
          onStyleMenu={(anchor) => onMenu(id, anchor)}
          onPress={() => {
            roving.current = null; // a choice puts the tab stop on the chosen card
            onSelect(id);
          }}
        />
      </div>
    );
  };

  return (
    <div className="ts-fys-list" data-component="C-Y24">
      <div ref={groupRef} className="ts-fys-group" role="radiogroup" aria-label={r(text("forYouStyleHeading"))} onKeyDown={onKeyDown}>
        {ForYouStyle.builtIns.map((s) => card(s.key))}
        {k.own.length > 0 ? <h3 className="ts-fys-heading" data-component="C-Y25">{r(text("forYouYourStyles"))}</h3> : null}
        {k.own.map((o) => card(o.id))}
      </div>
      <div className="ts-fys-new">
        <Button componentId="C-Y26" variant="text" icon="add" text={text("forYouNewStyle")} pin={newPin} onPress={onNew} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The style menu (C-Y28)
// ---------------------------------------------------------------------------------------------------------------------

export interface StyleMenuActions {
  readonly onEdit: () => void;
  readonly onDuplicate: () => void;
  /** Built-ins only. */
  readonly onReset?: () => void;
  /** Own styles only. */
  readonly onRename?: () => void;
  /** Own styles only. */
  readonly onDelete?: () => void;
}

/** The menu's rows in the app's order. A built-in (`builtIn` true): Edit, Duplicate, Reset to default (disabled unless `edited`). An own style:
 *  Edit, Duplicate, Rename, a divider, Delete (danger). */
export function styleMenuItems(builtIn: boolean, edited: boolean, a: StyleMenuActions): MenuItemSpec[] {
  const none = (): void => undefined;
  const items: MenuItemSpec[] = [
    { id: "edit", text: text("forYouStyleMenuEdit"), icon: "edit", onSelect: a.onEdit },
    { id: "duplicate", text: text("forYouStyleMenuDuplicate"), icon: "copy", onSelect: a.onDuplicate },
  ];
  if (builtIn) {
    items.push({ id: "reset", text: text("forYouStyleMenuReset"), icon: "undo", disabled: !edited, onSelect: a.onReset ?? none });
  } else {
    items.push({ id: "rename", text: text("forYouStyleMenuRename"), icon: "edit", onSelect: a.onRename ?? none });
    items.push({ id: "delete", text: text("forYouStyleMenuDelete"), icon: "delete", danger: true, dividerBefore: true, onSelect: a.onDelete ?? none });
  }
  return items;
}

/** The title row of the menu: the style's name (the kit's window title takes only a strings-table text, and a name is data). */
function MenuHead(props: { readonly name: string }): React.ReactElement {
  return <div className="ts-window__head"><h3 className="ts-window__title">{props.name}</h3></div>;
}

export interface StyleMenuProps {
  readonly open: boolean;
  readonly anchor: HTMLElement | null;
  readonly name: string;
  readonly items: ReadonlyArray<MenuItemSpec>;
  readonly overlays?: OverlayHistory;
  readonly onDismiss: () => void;
}

/** C-Y28: a small anchored window (260 px) titled with the style name, the rows of `styleMenuItems`. A choice runs its action and closes the menu;
 *  Escape, Back and a click outside close it. The kit's menu (Menu.tsx) has no title row, so this is the kit's window (AnchoredWindow, variant
 *  "menu") with the kit's rows (MenuList: arrow keys, Home, End, divider). */
export function StyleMenu(props: StyleMenuProps): React.ReactElement {
  const { open, anchor, name, items, overlays, onDismiss } = props;
  return (
    <AnchoredWindow
      componentId="C-Y28"
      open={open && anchor !== null}
      anchor={anchor}
      align="end"
      variant="menu"
      ariaLabel={text("forYouStyleMore", { name })}
      overlays={overlays}
      onDismiss={onDismiss}
    >
      <MenuHead name={name} />
      <MenuList items={items} onPick={(item) => { item.onSelect(); onDismiss(); }} />
    </AnchoredWindow>
  );
}

/** Gallery: the menu's drawn box at a fixed place with forced hover / focus on a row (as UI-09 draws its menus). */
export function StyleMenuStatic(props: {
  readonly name: string;
  readonly items: ReadonlyArray<MenuItemSpec>;
  readonly style?: React.CSSProperties;
  readonly pins?: Readonly<Record<string, PinnedState>>;
}): React.ReactElement {
  const { name, items, style, pins } = props;
  return (
    <WindowFrame componentId="C-Y28" open variant="menu" ariaLabel={text("forYouStyleMore", { name })} style={style}>
      <MenuHead name={name} />
      <div className="ts-menu-list">
        {items.map((item, i) => (
          <React.Fragment key={item.id}>
            {item.dividerBefore && i > 0 ? <hr className="ts-menu__divider" /> : null}
            <WindowRow kind="menu" text={item.text} icon={item.icon} danger={item.danger} disabled={item.disabled} pin={pins ? pins[item.id] : undefined} onPress={() => undefined} />
          </React.Fragment>
        ))}
      </div>
    </WindowFrame>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The name dialog (C-Y27)
// ---------------------------------------------------------------------------------------------------------------------

export const STYLE_NAME_MAX = 40;

type Segmenter = new (locale?: string, o?: { granularity: "grapheme" }) => { segment(x: string): Iterable<{ segment: string }> };

/** The characters of `s` as a person counts them (grapheme clusters; Intl.Segmenter where it exists, else code points): the app's 40-character limit counts these, not UTF-16 units. */
export function nameChars(s: string): string[] {
  const Seg = (Intl as unknown as { Segmenter?: Segmenter }).Segmenter;
  if (Seg !== undefined) {
    try {
      return Array.from(new Seg(undefined, { granularity: "grapheme" }).segment(s), (x) => x.segment);
    } catch {
      /* fall back to code points */
    }
  }
  return Array.from(s);
}

export interface StyleNameDialogProps {
  readonly open: boolean;
  /** "new": title "New style", the line "Starts from <baseName>. Give it a name.", action "Create". "rename": title "Rename style", action "Rename". */
  readonly mode: "new" | "rename";
  /** The name of the style a new one starts from (the line of "new"). */
  readonly baseName?: string;
  /** The text in the field when the dialog opens (rename: the current name; it is selected). The dialog is mounted anew for every opening
   *  (give it a new `key`), so a later change of this value is not followed. */
  readonly initial?: string;
  readonly overlays?: OverlayHistory;
  /** Gallery: drawn as it is, with no focus handling, history entry or key handling. */
  readonly staticView?: boolean;
  readonly cancelPin?: PinnedState;
  readonly confirmPin?: PinnedState;
  readonly fieldPin?: PinnedState;
  /** The trimmed, non-blank name. */
  readonly onSubmit: (name: string) => void;
  readonly onCancel: () => void;
}

/** C-Y27: the kit's Dialog with the name field (40 characters, counter shown). The action is disabled while the name is blank; Enter in the
 *  field does what the action does (the Dialog handles Enter; the field has no onSubmit of its own). */
export function StyleNameDialog(props: StyleNameDialogProps): React.ReactElement | null {
  const { open, mode, baseName, overlays, staticView, cancelPin, confirmPin, fieldPin, onSubmit, onCancel } = props;
  const [value, setValue] = React.useState(props.initial ?? "");
  const name = value.trim();
  const rename = mode === "rename";
  return (
    <Dialog
      componentId="C-Y27"
      open={open}
      title={rename ? text("forYouStyleRenameTitle") : text("forYouNewStyle")}
      body={
        <>
          {rename ? null : <p className="ts-fys-dialog__line">{r(text("forYouStyleNewSub", { name: baseName ?? "" }))}</p>}
          <div className="ts-fys-dialog__field">
            <TextField look="outline" label={text("forYouStyleNameLabel")} value={value} pin={fieldPin} onChange={(v) => { const c = nameChars(v); setValue(c.length > STYLE_NAME_MAX ? c.slice(0, STYLE_NAME_MAX).join("") : v); }} />
            <span className="ts-field__counter" aria-hidden="true" style={{ display: "block", textAlign: "end", marginTop: "var(--ts-space-1)" }}>{nameChars(value).length}/{STYLE_NAME_MAX}</span>
          </div>
        </>
      }
      confirm={{ text: rename ? text("forYouStyleMenuRename") : text("forYouStyleCreate"), disabled: name === "", onConfirm: () => { if (name !== "") onSubmit(name); } }}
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
// The list with its menu and dialog
// ---------------------------------------------------------------------------------------------------------------------

/** The operations of the settings that the list calls (a part of ForYouSettingsOps). */
export type StyleListOps = Pick<ForYouSettingsOps, "selectStyle" | "newStyle" | "duplicateStyle" | "renameStyle" | "deleteStyle" | "undoDelete" | "resetStyle">;

export interface ForYouStyleListViewProps {
  readonly view: ForYouSettingsViewFull;
  readonly ops: StyleListOps;
  readonly toasts: ToastHost;
  /** The screen's one OverlayHistory (the browser's Back closes the menu and the dialog). Absent only in the gallery and tests. */
  readonly overlays?: OverlayHistory;
  /** Opens style `id`'s editor: a real navigation to `styleEditorPath(id)` (so Back returns to the list). Called for the menu's Edit and,
   *  after "New style", for the new style. */
  readonly onEdit: (styleId: string) => void;
}

interface DialogState {
  readonly serial: number;
  readonly open: boolean;
  readonly mode: "new" | "rename";
  readonly id: string;
  readonly initial: string;
  readonly baseName: string;
}

let dialogSerial = 0;

/** The whole list for the controls page's `styleList` prop. While the store has no state it draws nothing (the page draws its loading look). */
export function ForYouStyleListView(props: ForYouStyleListViewProps): React.ReactElement | null {
  const { view, ops, toasts, overlays, onEdit } = props;
  const [menu, setMenu] = React.useState<{ readonly id: string; readonly anchor: HTMLElement } | null>(null);
  const [dialog, setDialog] = React.useState<DialogState | null>(null);
  if (view.loading) return null;
  const k = view.knobs;

  const closeMenu = (): void => setMenu(null);
  const closeDialog = (): void => setDialog((d) => (d === null ? d : { ...d, open: false }));
  const openDialog = (d: Omit<DialogState, "serial" | "open">): void => setDialog({ ...d, serial: ++dialogSerial, open: true });

  const menuId = menu !== null ? menu.id : null;
  const exists = menuId !== null && styleIds(k).includes(menuId);
  const menuBuiltIn = menuId !== null ? ForYouStyle.builtInOf(menuId) : null;
  const menuName = menuId !== null && exists ? styleName(k, menuId) : "";
  const items: MenuItemSpec[] = menuId === null || !exists ? [] : styleMenuItems(menuBuiltIn !== null, menuBuiltIn !== null && isEdited(k, menuBuiltIn), {
    // The editor opens one frame after the menu has closed: the menu's focus return (to its card's button, which is still on the page) must
    // happen first. Opened at once, the page change unmounts the menu with the controls page and the kit's return then falls back to the
    // first control of the page that is arriving (the editor's Close button), after the page's own focus on its h1.
    onEdit: () => { window.requestAnimationFrame(() => onEdit(menuId)); },
    onDuplicate: () => {
      const copy = r(text("forYouStyleCopyName", { name: menuName }));
      ops.duplicateStyle(menuId, copy);
      toasts.show({ text: text("forYouStyleAdded", { name: copy }) });
    },
    onReset: () => {
      if (menuBuiltIn === null) return;
      ops.resetStyle(menuBuiltIn);
      toasts.show({ text: text("forYouStyleResetDone", { name: menuName }) });
    },
    onRename: () => {
      // The menu row that was pressed goes away with the menu: the dialog's focus return would find nothing. Put the focus on the menu's button first so
      // the dialog's opener (and its focus return on Escape, Cancel or Rename) is the card's menu button (FY-07, proven in the live browser).
      // FU1: kept; without it tests/e2e/foryou/tfy-focus.spec.ts "menu -> Rename -> Escape" fails (the kit's focus return does not find the menu button).
      if (menu !== null && menu.anchor.isConnected) menu.anchor.focus({ preventScroll: true });
      openDialog({ mode: "rename", id: menuId, initial: menuName, baseName: menuName });
    },
    onDelete: () => {
      const deleted = ops.deleteStyle(menuId);
      if (deleted === null) return;
      toasts.show({
        text: text("forYouStyleDeleted", { name: menuName }),
        action: { label: text("feedUndo"), onAction: () => ops.undoDelete(deleted) },
      });
    },
  });

  return (
    <>
      <StyleCards
        knobs={k}
        onSelect={(id) => ops.selectStyle(id)}
        onMenu={(id, anchor) => setMenu({ id, anchor })}
        onNew={() => openDialog({ mode: "new", id: "", initial: "", baseName: styleName(k, k.activeId) })}
      />
      <StyleMenu open={menu !== null && exists} anchor={menu !== null ? menu.anchor : null} name={menuName} items={items} overlays={overlays} onDismiss={closeMenu} />
      {dialog !== null ? (
        <StyleNameDialog
          key={dialog.serial}
          open={dialog.open}
          mode={dialog.mode}
          baseName={dialog.baseName}
          initial={dialog.initial}
          overlays={overlays}
          onCancel={closeDialog}
          onSubmit={(name) => {
            closeDialog();
            if (dialog.mode === "new") onEdit(ops.newStyle(name));
            else ops.renameStyle(dialog.id, name);
          }}
        />
      ) : null}
    </>
  );
}

export interface ForYouStyleListProps extends Omit<ForYouStyleListViewProps, "view" | "ops"> {
  /** The built settings (createForYouSettings of src/foryou/settings.ts). */
  readonly settings: ForYouSettingsOps;
}

/** The connected list: follows the settings and draws them. */
export function ForYouStyleList(props: ForYouStyleListProps): React.ReactElement | null {
  const { settings, ...rest } = props;
  const [view, setView] = React.useState<ForYouSettingsViewFull>(() => settings.view());
  React.useEffect(() => {
    setView(settings.view()); // a change between the first render and the subscription
    return settings.subscribe((v) => setView(v));
  }, [settings]);
  return <ForYouStyleListView {...rest} view={view} ops={settings} />;
}

