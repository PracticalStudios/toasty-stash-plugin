// UI-08 (P4b): the "Save to" window (the app's sheet in save_flow.dart `_SaveToBody`) and the host that draws it.
// Rows: Watch later first (drawn before it exists: nothing is written until a save), then every playlist in the root's order, then "New playlist".
// A playlist row: the icon (watch later / playlist), the name, and a checkbox that shows the SERVER's truth (the window re-reads the layout and
// the video's links when it opens: a spinner until then). A press toggles (adds at the end / takes out); the row shows a spinner while its write
// runs; a failed write toasts "Couldn't change the playlist. Try again." (remove) or "Couldn't save. Try again." (add). "New playlist" asks for
// a name (NameDialog) and puts the video in the new playlist.
// The host (`saveFlow()`) is one per page load: it mounts itself in a detached root the first time a window opens, so a screen only imports
// `saveFlow` and calls `tap` / `open`; nothing is rendered by the screen.
import * as React from "react";
import * as ReactDOM from "react-dom";
import type { PlaylistActions } from "../playlists/actions";
import { displayNameOf } from "../playlists/labels";
import { playlistActions as playlistActionsNow } from "../playlists/index";
import { createSaveFlow } from "../playlists/saveFlow";
import type { SaveFlow, SaveToState } from "../playlists/saveFlow";
import type { PlaylistInfo, PlaylistLayout } from "../playlists/types";
import { NO_LAYOUT, VIRTUAL_WATCH_LATER, watchLaterOf } from "../playlists/types";
import { screenServices } from "../shell/screenServices";
import type { ToastHost } from "./props";
import { AnchoredWindow } from "./AnchoredWindow";
import { Icon } from "./Icon";
import { NameDialog } from "./NameDialog";
import { Pressable, classes } from "./Pressable";
import { resolveText, text } from "./text";

// ---- the rows -------------------------------------------------------------------------------------------------------

export interface SaveToRowsProps {
  readonly rows: ReadonlyArray<PlaylistInfo>;
  /** The playlists the video is in (the server's answer); null while it is being read. */
  readonly inLists: ReadonlySet<string> | null;
  /** Ids of the rows whose write runs ("" is the virtual Watch later; "new" the New playlist row). */
  readonly busy: ReadonlySet<string>;
  readonly onToggle: (p: PlaylistInfo) => void;
  readonly onNew: () => void;
}

export function SaveToRows(props: SaveToRowsProps): React.ReactElement {
  const { rows, inLists, busy, onToggle, onNew } = props;
  if (inLists === null) {
    return (
      <div className="ts-saveto__loading" data-testid="saveto-loading" role="status" aria-label={resolveText(text("playlistSaveTo"))}>
        <span className="ts-saveto__spin" aria-hidden="true" />
      </div>
    );
  }
  return (
    <div className="ts-saveto" data-testid="saveto-list">
      {rows.map((p) => {
        const on = p.id !== "" && inLists.has(p.id);
        const working = busy.has(p.id);
        return (
          <Pressable
            key={p.id === "" ? "watch-later-virtual" : p.id}
            className={classes("ts-window-row", "ts-saveto__row", working ? "is-working" : "")}
            ariaBusy={working}
            disabled={working}
            attrs={{ role: "checkbox", "aria-checked": on ? "true" : "false", "data-testid": "saveto-row", "data-list": p.id === "" ? "watch-later" : p.id }}
            onPress={() => onToggle(p)}
          >
            <span className="ts-window-row__lead"><Icon name={p.isWatchLater ? "watch-later" : "playlist-play"} /></span>
            <span className="ts-window-row__text"><span className="ts-window-row__label">{displayNameOf(p)}</span></span>
            {working
              ? <span className="ts-saveto__spin ts-saveto__spin--row" aria-hidden="true" />
              : <span className={classes("ts-check", on ? "is-checked" : "")} aria-hidden="true"><span className="ts-icon ts-icon--check" /></span>}
          </Pressable>
        );
      })}
      <Pressable
        className="ts-window-row ts-saveto__row"
        disabled={busy.has("new")}
        attrs={{ "data-testid": "saveto-new" }}
        onPress={onNew}
      >
        <span className="ts-window-row__lead"><Icon name="add" /></span>
        <span className="ts-window-row__text"><span className="ts-window-row__label">{resolveText(text("playlistNewPlaylist"))}</span></span>
      </Pressable>
    </div>
  );
}

// ---- the window -----------------------------------------------------------------------------------------------------

export interface SaveToWindowProps {
  readonly open: boolean;
  readonly anchor: HTMLElement | null;
  readonly sceneId: string;
  readonly actions: PlaylistActions;
  readonly toasts: ToastHost;
  readonly onDismiss: () => void;
}

/** The layout the actions hold, kept up to date (it re-renders on every change). */
function useLayout(actions: PlaylistActions): PlaylistLayout {
  const [, tick] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => actions.subscribe(tick), [actions]);
  // Rows and checks always come from the current layout: when a failed re-read left none, read it again (a failed read changes nothing, so this does not repeat).
  React.useEffect(() => { if (actions.current() === null) void actions.layout(); });
  return actions.current() ?? NO_LAYOUT;
}

export function SaveToWindow(props: SaveToWindowProps): React.ReactElement {
  const { open, anchor, sceneId, actions, toasts, onDismiss } = props;
  const layout = useLayout(actions);
  const [inLists, setIn] = React.useState<ReadonlySet<string> | null>(null);
  const [busy, setBusy] = React.useState<ReadonlySet<string>>(new Set());
  const [naming, setNaming] = React.useState(false);
  const live = React.useRef(true);
  React.useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  // Opening: the server's truth (layout, then this video's links); a spinner until then.
  React.useEffect(() => {
    if (!open) return undefined;
    let stale = false;
    setIn(null);
    setBusy(new Set());
    setNaming(false);
    void (async () => {
      await actions.freshLayout();
      const r = await actions.listsOf(sceneId);
      if (!stale && live.current) setIn(r.ok ? r.value : new Set());
    })();
    return () => { stale = true; };
  }, [open, sceneId, actions]);

  const mark = (id: string, on: boolean): void => {
    setBusy((cur) => { const n = new Set(cur); if (on) n.add(id); else n.delete(id); return n; });
  };

  const toggle = async (p: PlaylistInfo): Promise<void> => {
    const now = inLists;
    if (now === null || busy.has(p.id)) return;
    mark(p.id, true);
    const has = p.id !== "" && now.has(p.id);
    let ok: boolean;
    let savedId: string | null = null;
    if (has) {
      ok = (await actions.removeFrom(sceneId, p.id)).ok;
    } else {
      const r = await actions.saveTo(sceneId, p);
      ok = r.ok;
      savedId = r.ok ? r.value.list.id : null;
    }
    if (!live.current) return;
    mark(p.id, false);
    if (ok) {
      setIn((cur) => {
        const n = new Set(cur ?? now);
        if (has) n.delete(p.id); else if (savedId !== null) n.add(savedId);
        return n;
      });
    } else {
      toasts.show({ text: text(has ? "playlistChangeFailed" : "playlistSaveFailed") });
    }
  };

  const create = async (name: string): Promise<void> => {
    setNaming(false);
    mark("new", true);
    const r = await actions.createPlaylist(name, sceneId);
    if (!live.current) return;
    mark("new", false);
    if (r.ok) setIn((cur) => new Set([...(cur ?? []), r.value.id]));
    else toasts.show({ text: text("playlistSaveFailed") });
  };

  // Watch later first, before it exists too (the first save creates it).
  const rows: ReadonlyArray<PlaylistInfo> = watchLaterOf(layout) === null ? [VIRTUAL_WATCH_LATER, ...layout.playlists] : layout.playlists;
  return (
    <React.Fragment>
      <AnchoredWindow
        open={open}
        anchor={anchor}
        align="start"
        title={text("playlistSaveTo")}
        fitFrame={true}
        onDismiss={onDismiss}
      >
        <SaveToRows rows={rows} inLists={inLists} busy={busy} onToggle={(p) => { void toggle(p); }} onNew={() => setNaming(true)} />
      </AnchoredWindow>
      <NameDialog
        open={open && naming}
        title={text("playlistNewPlaylist")}
        label={text("playlistNameLabel")}
        confirmText={text("playlistCreate")}
        cancelText={text("commonCancel")}
        maxLength={100}
        onConfirm={(n) => { void create(n); }}
        onCancel={() => setNaming(false)}
      />
    </React.Fragment>
  );
}

// ---- the host -------------------------------------------------------------------------------------------------------

function SaveToHost(props: { readonly flow: SaveFlow; readonly actions: PlaylistActions; readonly toasts: ToastHost }): React.ReactElement | null {
  const { flow, actions, toasts } = props;
  const [state, setState] = React.useState<SaveToState | null>(flow.state());
  React.useEffect(() => flow.subscribe(() => setState(flow.state())), [flow]);
  // The window stays mounted after the first open (its closing fade runs); the last video is kept for it.
  const last = React.useRef<SaveToState | null>(null);
  if (state !== null) last.current = state;
  const shown = last.current;
  if (shown === null) return null;
  const anchor = shown.anchor !== null && shown.anchor.isConnected ? shown.anchor : topAnchor();
  return (
    <SaveToWindow open={state !== null} anchor={anchor} sceneId={shown.sceneId} actions={actions} toasts={toasts} onDismiss={() => flow.close()} />
  );
}

let fallbackAnchor: HTMLElement | null = null;
/** Where the window opens when its button is gone from the page (a card that was replaced): a point near the top of the page. */
function topAnchor(): HTMLElement {
  if (fallbackAnchor === null || !fallbackAnchor.isConnected) {
    const a = document.createElement("div");
    a.setAttribute("aria-hidden", "true");
    a.style.cssText = "position:fixed;top:96px;left:50%;width:1px;height:1px;pointer-events:none;";
    document.body.appendChild(a);
    fallbackAnchor = a;
  }
  return fallbackAnchor;
}

let built: SaveFlow | null = null;

/** The page's one save flow (built on the first call): `tap(sceneId, anchor)` for a click on Save, `open(sceneId, anchor)` for the window. */
export function saveFlow(): SaveFlow {
  if (built === null) {
    const actions = playlistActionsNow();
    const toasts: ToastHost = screenServices().toasts;
    let mounted = false;
    built = createSaveFlow({
      actions, toasts,
      onOpen: () => {
        if (mounted) return;
        mounted = true;
        const root = document.createElement("div");
        root.className = "ts-root ts-saveto-host";
        document.body.appendChild(root);
        ReactDOM.render(<SaveToHost flow={built as SaveFlow} actions={actions} toasts={toasts} />, root);
      },
    });
  }
  return built;
}


/** Tests only: forget the built flow. */
export function resetSaveFlowForTests(): void { built = null; }
