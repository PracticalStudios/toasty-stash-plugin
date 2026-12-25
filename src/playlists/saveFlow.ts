// P4b: what a click on a Save button does (port of the app's save_flow.dart `saveVideoTap`, :48-94). Plain TypeScript: no React.
//   click          saves to the last list used (Watch later at first) and toasts "Saved to {name}" with the action "Change";
//                  a video that is already in a list opens the Save to window instead (so it can be taken out again);
//                  a second click on a video while its save runs does nothing.
//   Change / right-click / card menu row   open the Save to window (`open`).
// The window itself is src/ui/SaveToWindow.tsx; this module only holds which window is open (`state`, `subscribe`) and the click rules.
import type { ToastHost } from "../ui/props";
import { text } from "../ui/text";
import type { PlaylistActions } from "./actions";
import { displayNameOf } from "./labels";
import type { PlaylistInfo, PlaylistLayout } from "./types";

/** The Save to window that is open: the video and the button it is anchored at (null: none is known, the window opens at the top of the page). */
export interface SaveToState {
  readonly sceneId: string;
  readonly anchor: HTMLElement | null;
}

export interface SaveFlow {
  /** A click on Save. `cardGroups` are the group ids the card already knows (its saved state before the server was asked). */
  tap(sceneId: string, anchor: HTMLElement | null, cardGroups?: ReadonlyArray<string>): Promise<void>;
  /** The Save to window of a video (right-click on Save, the card menu row, the toast's Change). */
  open(sceneId: string, anchor: HTMLElement | null): void;
  /** A click on Save for this video is still working (the first save of all makes the tag, the root and Watch later first: a dozen reads and writes in a
   *  row, which on a slow server take tens of seconds). Listeners are told when it starts and ends; the Save button shows it (aria-busy). */
  busy(sceneId: string): boolean;
  close(): void;
  state(): SaveToState | null;
  subscribe(l: () => void): () => void;
}

export interface SaveFlowDeps {
  readonly actions: PlaylistActions;
  readonly toasts: ToastHost;
  /** Called when a window opens, before listeners are told: the host that draws it is mounted here (src/ui/SaveToWindow.tsx). */
  readonly onOpen?: () => void;
}

/** The playlist ids among the group ids a card carries. */
export function cardPlaylistIds(groupIds: ReadonlyArray<string>, layout: PlaylistLayout | null): Set<string> {
  const out = new Set<string>();
  if (layout === null) return out;
  const lists = new Set(layout.playlists.map((p) => p.id));
  for (const g of groupIds) if (lists.has(g)) out.add(g);
  return out;
}

export function createSaveFlow(deps: SaveFlowDeps): SaveFlow {
  const { actions, toasts } = deps;
  const listeners = new Set<() => void>();
  let current: SaveToState | null = null;
  const saving = new Set<string>();

  const tell = (): void => { for (const l of Array.from(listeners)) { try { l(); } catch { /* a listener must not stop the others */ } } };
  const open = (sceneId: string, anchor: HTMLElement | null): void => {
    if (sceneId === "") return;
    current = { sceneId, anchor };
    deps.onOpen?.();
    tell();
  };

  async function tap(sceneId: string, anchor: HTMLElement | null, cardGroups: ReadonlyArray<string> = []): Promise<void> {
    if (sceneId === "" || saving.has(sceneId)) return;
    saving.add(sceneId);
    tell();
    let release = true;
    try {
      // The playlists must be known before a check mark can be trusted.
      const lay = await actions.layout();
      const known = actions.membership.get(sceneId) ?? cardPlaylistIds(cardGroups, lay.ok ? lay.value : actions.current());
      if (known.size > 0) { saving.delete(sceneId); release = false; open(sceneId, anchor); return; }
      const target: PlaylistInfo = await actions.tapTarget();
      const r = await actions.saveTo(sceneId, target);
      if (!r.ok) { toasts.show({ text: text("playlistSaveFailed") }); return; }
      if (r.value.already) {
        // The server already had it: nothing was written; offer the window.
        saving.delete(sceneId); release = false;
        open(sceneId, anchor);
        return;
      }
      toasts.show({
        text: text("playlistToastSaved", { name: displayNameOf(r.value.list) }),
        action: { label: text("playlistToastChange"), onAction: () => open(sceneId, anchor) },
      });
    } catch {
      // A step that threw (the reads and writes answer failures as results, so this is a bug or a broken page): the click still answers.
      toasts.show({ text: text("playlistSaveFailed") });
    } finally {
      if (release) { saving.delete(sceneId); tell(); }
    }
  }

  return {
    tap, open,
    busy: (sceneId) => saving.has(sceneId),
    close() { if (current !== null) { current = null; tell(); } },
    state: () => current,
    subscribe(l) { listeners.add(l); return () => { listeners.delete(l); }; },
  };
}

