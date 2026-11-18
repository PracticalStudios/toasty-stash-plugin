// The two controls of the watch page that open the scene menu and the search picker: the More (...) pill of the action row (SceneMoreButton: the
// menu, and the picker its add rows open, both hanging from the pill) and the "+ Add tag" / "+ Add performer" chips (SceneAddChip: the same picker
// under the chip, D93 1 C). Both read the page's scene editor from WatchEditContext; without one (a place that has no editor) the pill stays
// disabled and the chip is not drawn.
import * as React from "react";
import { Chip } from "../ui/Chip";
import { text, webText } from "../ui/text";
import { Menu } from "../ui/Menu";
import { WatchEditContext } from "./sceneEditor";
import type { PickKind } from "./sceneEditor";
import { SceneMenu } from "./SceneMenu";
import { ScenePicker } from "./ScenePicker";

/** The first button or link inside a wrapper: where focus goes back to when a window closes. */
function buttonIn(host: HTMLElement | null): HTMLElement | null {
  return host !== null ? host.querySelector<HTMLElement>("button, a[href]") : null;
}

export function SceneMoreButton(): React.ReactElement {
  const editor = React.useContext(WatchEditContext);
  const [host, setHost] = React.useState<HTMLElement | null>(null);
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [pick, setPick] = React.useState<PickKind | null>(null);
  if (editor === null) return <Chip icon="more-horiz" iconOnly label={text("playerMore")} disabled />;
  return (
    <React.Fragment>
      <span ref={setHost} className="ts-wa__more" data-testid="watch-more">
        <Chip icon="more-horiz" iconOnly label={text("playerMore")} onPress={() => setMenuOpen((v) => !v)} />
      </span>
      <SceneMenu editor={editor} open={menuOpen} anchor={host} onPick={setPick} onClose={() => setMenuOpen(false)} onChanged={() => editor.sceneChanged()} />
      <ScenePicker kind={pick ?? "tag"} editor={editor} gql={editor.client()} open={pick !== null} anchor={host} focusReturn={buttonIn(host)} onClose={() => setPick(null)} />
    </React.Fragment>
  );
}

/** "+ Add tag" / "+ Add performer": a dashed chip that opens the picker under it. */
export function SceneAddChip(props: { readonly kind: "tag" | "performer" }): React.ReactElement | null {
  const editor = React.useContext(WatchEditContext);
  const [host, setHost] = React.useState<HTMLElement | null>(null);
  const [open, setOpen] = React.useState(false);
  if (editor === null) return null;
  const tag = props.kind === "tag";
  return (
    <span ref={setHost} className="ts-add-chip" data-testid={tag ? "watch-add-tag" : "watch-add-performer"}>
      <Chip variant="dashed" size="sm" label={webText(tag ? "webSceneAddTagChip" : "webSceneAddPerformerChip")} onPress={() => setOpen(true)} />
      <ScenePicker kind={props.kind} editor={editor} gql={editor.client()} open={open} anchor={host} focusReturn={buttonIn(host)} onClose={() => setOpen(false)} />
    </span>
  );
}

/** A tag or performer chip of the watch page that can be taken off the scene: right-click it, or focus it and press Delete or the context-menu key.
 *  A small menu with one row, "Remove", opens at the pointer (or under the chip for a key); it writes once and shows a toast with Undo. No hover X.
 *  Without a scene editor the chip is drawn as it is. */
export function RemovableChip(props: { readonly kind: "tag" | "performer"; readonly id: string; readonly children: React.ReactNode }): React.ReactElement {
  const editor = React.useContext(WatchEditContext);
  const [at, setAt] = React.useState<HTMLElement | { readonly x: number; readonly y: number } | null>(null);
  if (editor === null) return <React.Fragment>{props.children}</React.Fragment>;
  const hostOf = (e: React.SyntheticEvent): HTMLElement | null => {
    const t = e.target as Element | null;
    return t !== null && t.closest !== undefined ? t.closest<HTMLElement>("a, button") : null;
  };
  return (
    <span className="ts-rm-host" data-testid="watch-removable"
      onContextMenu={(e) => {
        e.preventDefault();
        const keyboard = e.clientX === 0 && e.clientY === 0;
        const host = hostOf(e);
        setAt(keyboard && host !== null ? host : { x: e.clientX, y: e.clientY });
      }}
      onKeyDown={(e) => { if (e.key === "Delete" && !e.altKey && !e.ctrlKey && !e.metaKey) { const h = hostOf(e); if (h !== null) { e.preventDefault(); setAt(h); } } }}>
      {props.children}
      <Menu open={at !== null} anchor={at} onDismiss={() => setAt(null)}
        items={[{ id: "remove", text: text("imageRemove"), icon: "close", onSelect: () => { void editor.removeOne(props.kind, props.id); } }]} />
    </span>
  );
}
