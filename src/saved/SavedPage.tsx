/**
 * The Saved screen (the app's saved_screen.dart): the Watch later card first and full width, the heading "Playlists", then the playlist cards (one
 * column on a narrow window, two, then three), a "New playlist" button, "Restore playlists" when the Playlists group was deleted in Stash's web UI
 * but tagged playlists remain, skeleton cards while it loads, and "Couldn't load your playlists" with Retry when the read fails. The page reads the
 * server when it opens and on the Refresh button (the pattern Home and the Feed use in place of pull to refresh); the tab coming back to the
 * front re-reads once (PlaylistActions). A right-click on a card that may be deleted opens its menu with "Delete playlist".
 */
import * as React from "react";
import { useHistory } from "react-router-dom";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { IconButton } from "../ui/IconButton";
import { Menu } from "../ui/Menu";
import { PaneCrossfade } from "../ui/PaneCrossfade";
import type { MenuItemSpec } from "../ui/props";
import { Skeleton } from "../ui/Skeleton";
import { StateBlock } from "../ui/StateBlock";
import { TextField } from "../ui/TextField";
import { resolveText, text, webText } from "../ui/text";
import { ensureScreensStylesheet, screenServices } from "../shell/screenServices";
import { ScreenFrame } from "../shell/ScreenFrame";
import { ScreenToast } from "../shell/ScreenToast";
import { shellOverlayHistory } from "../shell/Drawer";
import { routeHref, routeUrl } from "../shell/routes";
import { playlistActions } from "../playlists";
import type { PlaylistInfo, PlaylistLayout } from "../playlists/types";
import { canRestore, VIRTUAL_WATCH_LATER } from "../playlists/types";
import type { ToastyError } from "../core/api";
import { DeleteDialog } from "./DeleteDialog";
import { PlaylistCard } from "./PlaylistCard";

ensureScreensStylesheet();

/** Covers are read this many at a time (each is two small requests). */
const COVER_PARALLEL = 3;

type Phase = "loading" | "ready" | "error";

export default function SavedPage(): React.ReactElement {
  const services = screenServices();
  const actions = playlistActions();
  const history = useHistory();
  const [layout, setLayout] = React.useState<PlaylistLayout | null>(() => actions.current());
  const [phase, setPhase] = React.useState<Phase>(() => (actions.current() ? "ready" : "loading"));
  const [error, setError] = React.useState<ToastyError | null>(null);
  const [refreshing, setRefreshing] = React.useState(false);
  const [, tick] = React.useReducer((n: number) => n + 1, 0);
  const [creating, setCreating] = React.useState(false);
  const [newName, setNewName] = React.useState("");
  const [busyNew, setBusyNew] = React.useState(false);
  const [menu, setMenu] = React.useState<{ readonly list: PlaylistInfo; readonly at: { x: number; y: number } } | null>(null);
  const [deleting, setDeleting] = React.useState<PlaylistInfo | null>(null);
  const live = React.useRef(true);
  const creatingNow = React.useRef(false);

  const load = React.useCallback(async (quiet: boolean): Promise<void> => {
    if (!quiet) setPhase("loading");
    else setRefreshing(true);
    const r = await actions.freshLayout();
    if (!live.current) return;
    setRefreshing(false);
    if (r.ok) { for (const p of r.value.playlists) void actions.covers.load(p.id, true); setLayout(r.value); setPhase("ready"); setError(null); } else if (!quiet || layout === null) { setError(r.error); setPhase("error"); }
  }, [actions, layout]);

  React.useEffect(() => {
    live.current = true;
    void load(actions.current() !== null);
    const offLayout = actions.subscribe(() => {
      const c = actions.current();
      if (c) setLayout(c);
      else void actions.freshLayout(); // a write dropped it: read again (quietly; it lands in the subscription)
    });
    const offCovers = actions.covers.subscribe(() => tick());
    return () => { live.current = false; offLayout(); offCovers(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actions]);

  // Covers of every playlist (the newest video's picture), a few at a time; the cache holds them, a write refreshes its list's entry.
  const ids = layout ? layout.playlists.map((p) => p.id) : [];
  const idsKey = ids.join(",");
  React.useEffect(() => {
    let cancelled = false;
    const queue = idsKey === "" ? [] : idsKey.split(",");
    const worker = async (): Promise<void> => {
      for (;;) {
        const id = queue.shift();
        if (id === undefined || cancelled) return;
        await actions.covers.load(id);
      }
    };
    for (let k = 0; k < COVER_PARALLEL; k++) void worker();
    return () => { cancelled = true; };
  }, [actions, idsKey]);

  const nameOf = (p: PlaylistInfo): string => (p.isWatchLater ? resolveText(text("playlistWatchLater")) : p.name);
  const hrefOf = (p: PlaylistInfo): string | null => (p.id === "" ? null : routeUrl("savedList", { id: p.id }));
  const open = (p: PlaylistInfo): void => { if (p.id !== "") history.push(routeHref("savedList", { id: p.id })); };
  const countOf = (p: PlaylistInfo): number => actions.covers.peek(p.id)?.count ?? p.sceneCount;
  const pictureOf = (p: PlaylistInfo): string | null => actions.covers.peek(p.id)?.picture ?? null;
  const mayDelete = (p: PlaylistInfo): boolean => !p.isWatchLater && p.id !== "" && p.hasTag;

  const createList = async (): Promise<void> => {
    const name = newName.trim();
    if (name === "" || creatingNow.current) return; // one create per opening (Enter and the button both land here)
    creatingNow.current = true;
    setBusyNew(true);
    const r = await actions.createPlaylist(name);
    creatingNow.current = false;
    if (!live.current) return;
    setBusyNew(false);
    setCreating(false);
    if (!r.ok) services.toasts.show({ text: text("playlistChangeFailed") });
  };
  const restore = async (): Promise<void> => {
    const r = await actions.restore();
    if (!r.ok && live.current) services.toasts.show({ text: text("playlistChangeFailed") });
  };

  const watchLater = layout?.playlists.find((p) => p.isWatchLater) ?? VIRTUAL_WATCH_LATER;
  const others = layout ? layout.playlists.filter((p) => !p.isWatchLater) : [];

  let body: React.ReactNode;
  let bodyKey = "content"; // the state shown: a change crossfades (PaneCrossfade, 150 ms); a refresh that keeps the content never does
  if (phase === "loading" && layout === null) {
    bodyKey = "loading";
    body = <div className="ts-saved__grid" aria-busy="true"><Skeleton shape="card" count={4} /></div>;
  } else if (phase === "error" && layout === null) {
    bodyKey = "error";
    body = <StateBlock kind="error" title={text("playlistLoadFailed")} error={error} action={{ text: text("browseRetry"), onPress: () => { void load(false); } }} />;
  } else if (layout !== null) {
    body = (
      <>
        {canRestore(layout) ? (
          <div className="ts-saved__restore"><Button variant="tonal" icon="restore" text={text("playlistRestore")} onPress={() => { void restore(); }} /></div>
        ) : null}
        <div className={countOf(watchLater) === 0 ? "ts-saved__wl is-empty" : "ts-saved__wl"}>
          <PlaylistCard wide={countOf(watchLater) > 0} name={nameOf(watchLater)} count={countOf(watchLater)} picture={pictureOf(watchLater)} href={hrefOf(watchLater)} onOpen={() => open(watchLater)} />
        </div>
        <h2 className="ts-saved__heading">{resolveText(text("playlistsHeading"))}</h2>
        <div className="ts-saved__grid">
          {others.map((p) => (
            <PlaylistCard
              key={p.id}
              name={nameOf(p)}
              count={countOf(p)}
              picture={pictureOf(p)}
              href={hrefOf(p)}
              onOpen={() => open(p)}
              onMenu={mayDelete(p) ? (at) => setMenu({ list: p, at: at ?? { x: 24, y: 120 } }) : undefined}
            />
          ))}
        </div>
        {others.length === 0 ? <p className="ts-saved__empty">{resolveText(text("playlistsEmptyBody"))}</p> : null}
        <div className="ts-saved__new"><Button variant="tonal" icon="add" text={text("playlistNewPlaylist")} onPress={() => { setNewName(""); setCreating(true); }} /></div>
      </>
    );
  }

  const menuItems: MenuItemSpec[] = menu ? [{ id: "delete", text: webText("webPlaylistDeleteAction"), icon: "delete", danger: true, onSelect: () => setDeleting(menu.list) }] : [];
  return (
    <ScreenFrame screen="saved" className="ts-saved">
      <header className="ts-saved__head">
        <div className="ts-saved__titles">
          <h1 className="ts-saved__title">{resolveText(text("playlistSavedTitle"))}</h1>
        </div>
        <IconButton icon="refresh" label={text("browseMenuRefresh")} refreshing={refreshing} onPress={() => { void load(true); }} />
      </header>
      <PaneCrossfade contentKey={bodyKey}>{body}</PaneCrossfade>
      <Menu open={menu !== null} anchor={menu ? menu.at : null} items={menuItems} onDismiss={() => setMenu(null)} />
      <DeleteDialog
        open={deleting !== null}
        name={deleting ? nameOf(deleting) : ""}
        onDelete={async () => {
          const target = deleting;
          if (target === null) return;
          const r = await actions.deletePlaylist(target);
          services.toasts.show({ text: r.ok ? webText("webPlaylistDeleted", { name: nameOf(target) }) : webText("webPlaylistDeleteFailed") });
        }}
        onClose={() => setDeleting(null)}
      />
      <Dialog
        open={creating}
        title={text("playlistNewPlaylist")}
        body={<TextField label={text("playlistNameLabel")} value={newName} onChange={setNewName} maxLength={100} autoFocus={true} />}
        confirm={{ text: text("playlistCreate"), busy: busyNew, disabled: newName.trim() === "", onConfirm: createList }}
        cancel={{ text: text("commonCancel"), onCancel: () => setCreating(false) }}
        overlays={shellOverlayHistory()}
        onDismiss={() => setCreating(false)}
      />
      <ScreenToast host={services.toasts} />
    </ScreenFrame>
  );
}
