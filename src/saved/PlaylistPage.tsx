/**
 * A playlist's page (the app's playlist_screen.dart / playlist_hero.dart): a big stacked cover with the name and "{n} videos" over a gradient,
 * the back arrow and the page "..." on the cover, two buttons Play all and Shuffle, then the videos in playlist order as YouTube-style rows,
 * paged 40 at a time. Empty ("No videos yet"), missing ("This playlist is gone") and failed ("Couldn't load your playlists", Retry) states.
 * Every row is a real link to the watch page with the playlist address `list=playlist:<id>&pos=<place>` (spec 3.1 decision 7). The reorder and the row menu
 * (P7b, useReorder.ts and RowMenu.tsx) are wired here and the page menu (P7c, PageMenu.tsx) too.
 * The route file (src/screens/Saved.tsx, P6) draws this for `/plugins/toasty/saved/:id`.
 */
import * as React from "react";
import { useHistory } from "react-router-dom";
import { Button } from "../ui/Button";
import { IconButton } from "../ui/IconButton";
import { PaneCrossfade } from "../ui/PaneCrossfade";
import { Picture } from "../ui/Picture";
import { Skeleton } from "../ui/Skeleton";
import { Spinner } from "../ui/Spinner";
import { StateBlock } from "../ui/StateBlock";
import { resolveText, text } from "../ui/text";
import { Icon } from "../ui/Icon";
import { PlaylistRow } from "./PlaylistRow";
import { PageMenu } from "./PageMenu";
import { RowMenu } from "./RowMenu";
import { playRowFlip, setRowsRoot, usePlaylistOps } from "./useReorder";
import { usePlaylistRows } from "./usePlaylistRows";
import { ensureScreensStylesheet, screenServices } from "../shell/screenServices";
import { ScreenFrame } from "../shell/ScreenFrame";
import { ScreenToast } from "../shell/ScreenToast";
import { playlistActions } from "../playlists";
import { scenesOf } from "../playlists/layout";
import { routerPathOf, watchHref, WATCH_LIST } from "../watch/address";

ensureScreensStylesheet();

const r = resolveText;
/** Where the Saved screen lives (TOASTY_ROUTES.saved; this file is a leaf of the screen, it does not import the route table). */
export const SAVED_PATH = "/plugins/toasty/saved";

/** The address of the video at place `pos` (0-based) when playing playlist `listId` (optionally shuffled by `seed`). */
export function playlistWatchHref(sceneId: string, listId: string, pos: number, seed?: number | null): string {
  return watchHref(sceneId, { list: WATCH_LIST.playlist(listId), pos, ...(seed === null || seed === undefined ? {} : { seed }) });
}

export default function PlaylistPage(props: { readonly listId: string }): React.ReactElement {
  const { listId } = props;
  const services = screenServices();
  const actions = playlistActions();
  const history = useHistory();
  const rows = usePlaylistRows(actions, services.gql, listId);
  const [cover, setCover] = React.useState<string | null>(null);

  // The cover: the newest video's picture (covers cache; read again when the count changes).
  React.useEffect(() => {
    if (rows.phase !== "ready") return undefined;
    let live = true;
    void actions.covers.load(listId, true).then((c) => { if (live && c.ok) setCover(c.value.picture); });
    return () => { live = false; };
  }, [actions, listId, rows.phase, rows.count]);

  const back = (): void => {
    if (history.length > 1) history.goBack();
    else history.push(SAVED_PATH);
  };
  const open = (sceneId: string, pos: number, seed?: number | null): void => {
    history.push(routerPathOf(playlistWatchHref(sceneId, listId, pos, seed)));
  };
  const playAll = (): void => {
    const first = rows.rows[0];
    if (first) open(first.id, 0);
  };
  const shuffle = (): void => {
    const seed = Math.floor(Math.random() * 2147483647);
    void scenesOf(services.gql, listId, 1, 1, seed).then((p) => {
      const first = p.ok ? p.value.scenes[0] : undefined;
      if (first) open(first.id, 0, seed);
    });
  };

  // Paging: a sentinel after the last row asks for the next page one screen before it is reached.
  const sentinel = React.useRef<HTMLDivElement | null>(null);
  React.useEffect(() => {
    const el = sentinel.current;
    if (el === null || typeof IntersectionObserver === "undefined") return undefined;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) rows.loadMore(); }, { rootMargin: "100% 0px 100% 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [rows.loadMore, rows.rows.length, rows.phase]);

  const name = rows.list === null ? "" : rows.list.isWatchLater ? r(text("playlistWatchLater")) : rows.list.name;
  const ops = usePlaylistOps(rows, actions, services.gql, listId, name, services.toasts);
  // The row the drop line is drawn on: the row at the drop place of the list without the dragged row, else the last one (line below it).
  const others = ops.drag === null ? [] : rows.rows.filter((c) => c.id !== ops.drag?.id);
  const overId = ops.drag !== null && ops.drag.dropAt !== null && ops.drag.dropAt < others.length ? others[ops.drag.dropAt].id : null;
  const overLast = ops.drag !== null && ops.drag.dropAt !== null && ops.drag.dropAt >= others.length && others.length > 0 ? others[others.length - 1].id : null;

  // Row motion (TRANSITIONS.md L1): a reorder lands with one 160 ms transform per moved row (positions read in useReorder before the change).
  const listEl = React.useRef<HTMLDivElement | null>(null);
  React.useLayoutEffect(() => { setRowsRoot(listEl.current); playRowFlip(listEl.current); }, [rows.rows]);
  React.useLayoutEffect(() => () => setRowsRoot(null), []);
  // Where each slot is DRAWN is its CSS `order` (the list is a column flex box): a real row i has 1000 * i + 500, a ghost sits between its neighbours
  // (1000 * the place of the row it is before + 1 + its rank among the ghosts before that row). The ghosts are always the LAST children in the DOM, so a
  // reorder of the rows moves row nodes only and a closing ghost's node is never moved (a moved node would restart its animation).
  const placeOf = new Map<string, number>(rows.rows.map((c, i) => [c.id, i] as const));
  const rankOf = new Map<string | null, number>();
  // A pure reorder (the same rows and the same ghosts, in another row order) FREEZES every ghost's drawn order, so a closing ghost never moves on screen;
  // any other change (a remove, undo, load more) recomputes the orders from the rows' places.
  const frozen = React.useRef<{ rowKey: string; orders: Map<string, { before: string | null; order: number }> } | null>(null);
  const rowKey = rows.rows.map((c) => c.id).sort().join("|");
  const nextOrders = new Map<string, { before: string | null; order: number }>();
  const ghostOrder = (g: { readonly card: { readonly id: string }; readonly beforeId: string | null }): number => {
    const prev = frozen.current !== null && frozen.current.rowKey === rowKey ? frozen.current.orders.get(g.card.id) : undefined;
    let o: number;
    if (prev !== undefined && prev.before === g.beforeId) o = prev.order;
    else {
      const at = g.beforeId === null ? rows.rows.length : (placeOf.get(g.beforeId) ?? rows.rows.length);
      const k = rankOf.get(g.beforeId) ?? 0;
      rankOf.set(g.beforeId, k + 1);
      o = at * 1000 + 1 + k;
    }
    nextOrders.set(g.card.id, { before: g.beforeId, order: o });
    return o;
  };
  React.useLayoutEffect(() => { frozen.current = { rowKey, orders: nextOrders }; });
  const ghostRows = (): React.ReactNode[] => rows.ghosts.map((g) => (
    <div key={"ghost-" + g.card.id} style={{ order: ghostOrder(g) }} className="ts-plslot is-closing" onAnimationEnd={(e) => { if (e.animationName === "ts-plslot-close") rows.dropGhost(g.card.id); }}>
      <div className="ts-plslot__clip"><PlaylistRow card={g.card} href="" onOpen={() => undefined} ghost ghostHeight={g.height} /></div>
    </div>
  ));

  let body: React.ReactNode;
  let bodyKey = "content"; // the state shown: a change crossfades (PaneCrossfade, 150 ms)
  if (rows.phase === "loading") {
    bodyKey = "loading";
    body = <div className="ts-pl__rows" aria-busy="true"><Skeleton shape="card" count={4} /></div>;
  } else if (rows.phase === "missing") {
    bodyKey = "missing";
    body = <StateBlock kind="empty" icon="playlist-play" title={text("playlistNotFound")} action={{ text: text("setupBack"), onPress: back }} />;
  } else if (rows.phase === "error") {
    bodyKey = "error";
    body = <StateBlock kind="error" title={text("playlistLoadFailed")} error={rows.error} action={{ text: text("browseRetry"), onPress: rows.reload }} />;
  } else if (rows.rows.length === 0) {
    bodyKey = "empty";
    body = <StateBlock kind="empty" icon="playlist-play" title={text("playlistEmptyTitle")} body={text("playlistEmptyBody")} />;
  } else {
    body = (
      <div ref={listEl} className="ts-pl__rows" role="list">
        {/* the real rows first, the ghosts last (see ghostOrder: the drawn place is the CSS order) */}
        {[...rows.rows.map((card, i) => (
          <div key={card.id} style={{ order: i * 1000 + 500 }} className={"ts-plslot" + (rows.entering.has(card.id) ? " is-opening" : "")} onAnimationEnd={(e) => { if (e.animationName === "ts-plrow-appear") rows.clearEntering(card.id); }}>
          <div className="ts-plslot__clip">
          <PlaylistRow
            card={card}
            href={playlistWatchHref(card.id, listId, i)}
            onOpen={() => open(card.id, i)}
            onKeyDown={ops.onRowKeyDown(i)}
            className={(ops.drag?.id === card.id ? "is-dragging " : "") + (overId === card.id ? "is-over " : "") + (overLast === card.id ? "is-over-after" : "")}
            menu={<RowMenu index={i} count={rows.count} busy={ops.busy} onTop={() => { void ops.moveToTop(i); }} onBottom={() => { void ops.moveToBottom(i); }} onRemove={() => { void ops.remove(i); }} />}
            handle={(
              <button type="button" className="ts-plrow__handle" aria-label={r(text("playlistDragHandle"))} {...ops.handleProps(card, i)}>
                <Icon name="drag-handle" />
              </button>
            )}
          />
          </div>
          </div>
        )), ...ghostRows()]}
        <div ref={sentinel} className="ts-pl__sentinel" style={{ order: 1000000000 }} />
        {rows.loadingMore ? <div className="ts-pl__more" style={{ order: 1000000001 }}><Spinner label={text("browseRetry")} /></div> : null}
        {rows.moreFailed ? <div className="ts-pl__more" style={{ order: 1000000001 }}><Button variant="outline" text={text("browseRetry")} onPress={rows.loadMore} /></div> : null}
      </div>
    );
  }

  const ready = rows.phase === "ready";
  return (
    <ScreenFrame screen="saved" className="ts-pl">
      <header className="ts-pl__hero" data-testid="playlist-hero">
        <div className="ts-pl__stack" aria-hidden="true">
          <span className="ts-pl__plate ts-pl__plate--b" />
          <span className="ts-pl__plate ts-pl__plate--a" />
          <span className="ts-pl__cover"><Picture src={cover} alt="" shape="wide" fit="contain" placeholder="still" /></span>
        </div>
        <div className="ts-pl__shade" aria-hidden="true" />
        <div className="ts-pl__top">
          <IconButton icon="arrow-back" label={text("setupBack")} variant="onMedia" onPress={back} />
          {ready && rows.list !== null ? <PageMenu list={rows.list} name={name} rows={rows} actions={actions} gql={services.gql} toasts={services.toasts} savedPath={SAVED_PATH} /> : null}
        </div>
        <div className="ts-pl__title">
          <h1 className="ts-pl__name">{name}</h1>
          {ready ? <span className="ts-pl__count">{r(text("playlistVideoCount", { count: rows.count }))}</span> : null}
        </div>
      </header>
      {ready && rows.rows.length > 0 ? (
        <div className="ts-pl__actions">
          <Button variant="filled" icon="play-rounded" text={text("playlistPlayAll")} onPress={playAll} />
          <Button variant="tonal" icon="shuffle" text={text("playlistShuffle")} onPress={shuffle} />
        </div>
      ) : null}
      <PaneCrossfade contentKey={bodyKey}>{body}</PaneCrossfade>
      <ScreenToast host={services.toasts} />
    </ScreenFrame>
  );
}
