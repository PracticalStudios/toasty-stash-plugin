// Play all with suggestions (owner 2026-12-23, option E). While a list plays (Play all, a saved playlist), Up next is drawn as: the list's top (name, place,
// Loop and Shuffle where the list has them, the arrow), the card of the list's next video (or, opened, the whole list in a box), and "Suggestions": the normal
// Up next picks for the playing video without the list's videos. The list's own feed still drives Next and autoplay; suggestions have their own feed.
import * as React from "react";
import type { Result } from "../core/api";
import { errorFromThrown, fail, ok } from "../core/errors";
import type { SceneCardFields } from "../core/contract";
import { Icon } from "../ui/Icon";
import { PlaylistHeader } from "./PlaylistHeader";
import type { PlaylistHeaderProps } from "./PlaylistHeader";
import { Picture } from "../ui/Picture";
import { resolveText, text, webText } from "../ui/text";
import { Skeleton } from "../ui/Skeleton";
import { RowCard } from "../home/RowCard";
import { cardPrefs } from "../core/cardPrefs";
import { rowMetaOf } from "../saved/rowMeta";
import { QuietLine } from "../ui/QuietLine";
import { upNextNextOf } from "./upNextFeed";
import type { UpNextSource, UpNextState } from "./upNextFeed";
import { UpNextList, useUpNextState } from "./UpNextList";
import type { UpNextListProps } from "./UpNextList";
import { useWatchBurst, WATCH_BURST_QUIET_MS } from "./burst";
import { watchServices } from "./services";

type Ids = Result<ReadonlyArray<string>>;
type CardRead = (ids: string[]) => Promise<Result<{ readonly items: ReadonlyArray<SceneCardFields> }>>;

const CARD_READS = 2;
const CARDS_PER_READ = 39;
/** Rows read ahead of the shown ones, in the direction of the scroll; a read starts when rows this near (CARDS_NEAR) are missing. */
const CARDS_AHEAD = 20;
const CARDS_NEAR = 6;

/** The ids of the list that plays, in its order (a playlist has one order per shuffle seed); each order is read once, a failed read again on the next call. */
export class PlayAllList {
  private readonly reads = new Map<number | null, Promise<Ids>>();
  private readonly known = new Map<number | null, ReadonlyArray<string>>();
  readonly cards = new Map<string, SceneCardFields>();
  private readonly asked = new Set<string>();
  private busy = 0;
  private readonly heard = new Set<() => void>();
  constructor(private readonly load: (seed: number | null) => Promise<Ids>) {}
  /** Told when the ids or cards of rows arrive. */
  subscribe(l: () => void): () => void { this.heard.add(l); return () => { this.heard.delete(l); }; }
  /** Reads the cards of `want` (in that order) not held and not asked for yet, CARDS_PER_READ at most and CARD_READS at once. Every answer is kept,
   *  whatever is shown by then; a failed read's ids are asked again by the next call. */
  fill(want: ReadonlyArray<string>, read: CardRead): void {
    if (this.busy >= CARD_READS) return;
    const ids = want.filter((id) => !this.cards.has(id) && !this.asked.has(id)).slice(0, CARDS_PER_READ);
    if (ids.length === 0) return;
    this.busy += 1;
    for (const id of ids) this.asked.add(id);
    const failed = (): void => { this.busy -= 1; for (const id of ids) this.asked.delete(id); };
    void read(ids).then((r) => {
      if (!r.ok) { failed(); return; }
      this.busy -= 1;
      for (const c of r.value.items) this.cards.set(c.id, c);
      for (const l of [...this.heard]) l();
    }, failed);
  }
  /** True when a card is held or on its way. */
  wanted(id: string): boolean { return this.cards.has(id) || this.asked.has(id); }
  now(seed: number | null): ReadonlyArray<string> | null { return this.known.get(seed) ?? null; }
  read(seed: number | null): Promise<Ids> {
    let p = this.reads.get(seed);
    if (p === undefined) {
      p = this.load(seed)
        .catch((e: unknown) => fail<ReadonlyArray<string>>(errorFromThrown(e, "playAllIds"))) // a rejected read is a failed one: the list goes on without the ids
        .then((r) => { if (!r.ok) { this.reads.delete(seed); return r; } this.known.set(seed, r.value); for (const l of [...this.heard]) l(); return r; });
      this.reads.set(seed, p);
    }
    return p;
  }
}

/** Pages of suggestions read at most for one answer while every pick of a page is a video of the list. */
const SUGGEST_PAGES = 10;
/** The most picks asked for at once. The list's videos are asked for on top of a page's size: the player leans to the playing video's studio and
 *  performers, so a page of the normal size can be nearly all list videos (and a small library's first page is often its only one). */
const SUGGEST_PAGE_MAX = 100;

/** The normal Up next picks without the list's videos. A list as large as the library leaves none, so nothing is ranked for it (one count read). */
export function suggestionsSource(inner: UpNextSource, ids: () => Promise<Ids>, libraryCount: () => Promise<number | null>): UpNextSource {
  let of: ReadonlyArray<string> | null = null;
  let skip = new Set<string>();
  let all: Promise<boolean> | null = null;
  return {
    async page(about, opts) {
      const list = await ids();
      if (!list.ok) return list;
      if (of !== list.value) { of = list.value; skip = new Set(of); all = null; } // built once per list, not once per page
      all ??= libraryCount().then((n) => n !== null && skip.size >= n, () => false);
      if (await all) return ok([]);
      let restart = opts.restart;
      const count = Math.max(opts.count, Math.min(opts.count + skip.size, SUGGEST_PAGE_MAX));
      for (let i = 0; i < SUGGEST_PAGES; i++) {
        const r = await inner.page(about, { restart, count });
        if (!r.ok) return r;
        const out = r.value.filter((c) => !skip.has(c.id));
        if (out.length > 0 || r.value.length === 0) return ok(out);
        restart = false;
      }
      return ok([]);
    },
  };
}

export interface PlayAllEntry { readonly id: string; /** 0-based place in the order read (the address's `pos`). */ readonly pos: number }

export interface PlayAllUpNextProps extends Pick<UpNextListProps, "onOpenPerformer" | "split"> {
  readonly panel?: boolean;
  readonly list: PlayAllList;
  readonly seed: number | null;
  /** A shuffle toggle's playing video stands first in the list. */
  readonly first: string | null;
  readonly gone: (id: string) => boolean;
  readonly head: Pick<PlaylistHeaderProps, "name" | "position" | "total" | "toggles">;
  readonly playingId: string;
  /** The list's own feed (next video). */
  readonly state: UpNextState;
  readonly onRetryNext: () => void;
  readonly hrefOfNext: (c: SceneCardFields) => string;
  readonly onPickNext: (c: SceneCardFields) => void;
  readonly suggestions: import("./upNextFeed").UpNextFeed;
  readonly hrefOfSuggestion: (c: SceneCardFields) => string;
  readonly onPickSuggestion: (c: SceneCardFields) => void;
  readonly hrefOfRow: (e: PlayAllEntry) => string;
  readonly onRow: (e: PlayAllEntry, shown: number, poster: string | null) => void;
  readonly open: boolean;
  readonly onToggle: () => void;
}

const ROW_H = 79;

/** The list as it is numbered: without deleted videos, a shuffle toggle's playing video first. */
function entriesOf(ids: ReadonlyArray<string> | null, gone: (id: string) => boolean, first: string | null): PlayAllEntry[] {
  const out: PlayAllEntry[] = [];
  if (ids === null) return out;
  ids.forEach((id, pos) => { if (!gone(id)) out.push({ id, pos }); });
  if (first !== null) { const i = out.findIndex((e) => e.id === first); if (i > 0) out.unshift(...out.splice(i, 1)); }
  return out;
}

/** The whole list, scrolling inside its box; only the rows near the shown part are built and their cards read. */
function ListBox(props: PlayAllUpNextProps & { readonly height: string; readonly byPress: React.MutableRefObject<boolean> }): React.ReactElement {
  const { list, seed, first, gone, playingId, height, byPress, hrefOfRow, onRow } = props;
  const [, bump] = React.useReducer((x: number) => x + 1, 0);
  const [failed, setFailed] = React.useState(false);
  const [scroll, setScroll] = React.useState(0);
  const [rowH, setRowH] = React.useState(ROW_H);
  const [viewH, setViewH] = React.useState(600);
  const ref = React.useRef<HTMLDivElement>(null);
  const spacerRef = React.useRef<HTMLDivElement>(null);
  const ids = list.now(seed);
  React.useEffect(() => {
    if (ids !== null || failed) return;
    let off = false;
    void list.read(seed).then((r) => { if (off) return; if (r.ok) bump(); else setFailed(true); });
    return () => { off = true; };
  }, [list, seed, ids, failed]);

  const entries = entriesOf(ids, gone, first);
  const total = entries.length;
  const at = entries.findIndex((e) => e.id === playingId);
  const from = Math.max(0, Math.min(Math.floor(scroll / rowH), total - 1) - 4);
  const to = Math.min(total, Math.ceil((scroll + viewH) / rowH) + 4);
  const shown = entries.slice(from, to);

  React.useEffect(() => list.subscribe(bump), [list]);
  const scrolled = React.useRef({ from: 0, back: false });
  React.useEffect(() => {
    if (from !== scrolled.current.from) scrolled.current = { from, back: from < scrolled.current.from };
    const back = scrolled.current.back;
    const near = entries.slice(back ? Math.max(0, from - CARDS_NEAR) : from, back ? to : to + CARDS_NEAR);
    if (near.every((e) => list.wanted(e.id))) return;
    const ahead = back ? entries.slice(Math.max(0, from - CARDS_AHEAD), from).reverse() : entries.slice(to, to + CARDS_AHEAD);
    list.fill([...shown, ...ahead].map((e) => e.id), (want) => watchServices().services.stash.scenesByIds(want));
  });

  React.useLayoutEffect(() => {
    const row = ref.current === null ? null : ref.current.querySelector<HTMLElement>(".ts-pa-row");
    if (row !== null && row.offsetHeight > 0 && Math.abs(row.offsetHeight - rowH) > 0.5) setRowH(row.offsetHeight);
    // Measured, not read while drawing: a box that appears with its ids already known is drawn once, before it has a height.
    const h = ref.current === null ? 0 : ref.current.clientHeight;
    if (h > 0 && h !== viewH) setViewH(h);
  });

  // The playing video is at the top of the shown part when the box appears (near the end: the list's end at the window's bottom edge), never below the window.
  React.useLayoutEffect(() => {
    const el = ref.current;
    const spacer = spacerRef.current;
    if (el === null || spacer === null || at < 0) return;
    const rect = el.getBoundingClientRect();
    const inView = Math.min(el.clientHeight, window.innerHeight - rect.top - el.clientTop);
    const visible = inView >= rowH ? inView : el.clientHeight;
    const rows = total * rowH;
    spacer.style.height = rows + (rows > visible ? el.clientHeight - visible : 0) + "px"; // the part of the box under the window's edge can be scrolled past
    el.scrollTop = Math.max(0, Math.min(at * rowH, rows - visible));
    setScroll(el.scrollTop);
    if (byPress.current) {
      byPress.current = false;
      const low = rect.top + el.clientTop + at * rowH - el.scrollTop + rowH;
      if (low > window.innerHeight) { try { window.scrollBy(0, low - window.innerHeight); } catch { /* no scrolling here */ } }
    }
  }, [ids === null, playingId, rowH, height, total]); // eslint-disable-line react-hooks/exhaustive-deps

  const press = (e: React.MouseEvent, entry: PlayAllEntry, index: number, poster: string | null): void => {
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (entry.id !== playingId) onRow(entry, index + 1, poster);
  };

  return (
    <div ref={ref} className="ts-pa-box" style={{ height: ids === null ? undefined : "min(" + (total * rowH + 2) + "px, " + height + ")", minHeight: ids === null ? ROW_H * 3 : undefined }}
      data-testid="watch-playall-list" onScroll={(e) => setScroll(e.currentTarget.scrollTop)}>
      {failed ? <QuietLine text={text("playerUpNextFailed")} action={{ text: text("playerRetry"), onPress: () => setFailed(false) }} /> : null}
      <div ref={spacerRef} className="ts-pa-box__all" style={{ height: total * rowH }}>
        {shown.map((entry, k) => {
          const index = from + k;
          const c = list.cards.get(entry.id);
          const playing = entry.id === playingId;
          const m = c === undefined ? null : rowMetaOf(c);
          const poster = c !== undefined && c.paths.screenshot ? c.paths.screenshot : null;
          return (
            <a key={entry.id} className={"ts-pa-row" + (playing ? " is-playing" : "")} style={{ top: index * rowH }} href={hrefOfRow(entry)}
              aria-current={playing ? "true" : undefined} data-testid="watch-playall-row" data-scene-id={entry.id} onClick={(e) => press(e, entry, index, poster)}>
              <span className="ts-pa-row__n">{playing ? <Icon name="play-rounded" size="sm" /> : index + 1}</span>
              <span className="ts-pa-row__media">{c === undefined ? <Skeleton shape="media" /> : <Picture src={watchServices().services.stash.mediaUrl(poster)} alt="" shape="wide" eager urgent={index * rowH < scroll + viewH && (index + 1) * rowH > scroll} />}</span>
              <span className="ts-pa-row__text">
                <span className="ts-pa-row__title">{m === null ? "" : m.title}</span>
                <span className="ts-pa-row__meta">{playing ? resolveText(text("playerNowPlaying")) : m === null ? "" : m.line}</span>
              </span>
            </a>
          );
        })}
      </div>
    </div>
  );
}

/** How the titles row's grid is laid out: the card columns, one column's width and the gap (the same template as the list under it). */
function useGrid(ref: React.RefObject<HTMLDivElement>): { readonly cols: number; readonly slot: number; readonly gap: number; readonly win: number } {
  const [g, setG] = React.useState(() => ({ cols: 1, slot: 264, gap: 12, win: typeof window === "undefined" ? 800 : window.innerHeight }));
  // The values last handed to React: state is set only on a change, and as a value. Under React 18 (Stash 0.32) a function update made here beside the
  // lower-priority one of the ResizeObserver is run again on every draw and gives a new object each time, so drawing and measuring never end (error 185).
  const set = React.useRef(g);
  const measure = React.useCallback((): void => {
    const el = ref.current;
    if (el === null) return;
    const style = getComputedStyle(el);
    const tracks = (style.gridTemplateColumns || "").split(" ").filter((t) => t.endsWith("px"));
    const cols = Math.max(1, tracks.length);
    const gap = parseFloat(style.rowGap) || 12;
    const card = el.parentElement === null ? null : el.parentElement.querySelector<HTMLElement>(".ts-upnext .ts-upnext__slot, .ts-pa__next");
    const width = parseFloat(tracks[0] ?? "") || 360;
    const slot = card !== null && card.offsetHeight > 0 ? card.offsetHeight : Math.round(width * 9 / 16) + 62;
    const win = window.innerHeight;
    const o = set.current;
    if (o.cols === cols && o.gap === gap && o.win === win && Math.abs(o.slot - slot) < 4) return;
    set.current = { cols, slot, gap, win };
    setG(set.current);
  }, [ref]);
  React.useLayoutEffect(measure);
  React.useEffect(() => {
    window.addEventListener("resize", measure);
    const ro = typeof ResizeObserver === "undefined" || ref.current === null ? null : new ResizeObserver(measure);
    if (ro !== null && ref.current !== null) ro.observe(ref.current);
    return () => { window.removeEventListener("resize", measure); ro?.disconnect(); };
  }, [measure, ref]);
  return g;
}

export function PlayAllUpNext(props: PlayAllUpNextProps): React.ReactElement {
  const { panel, state, playingId, open, head, suggestions } = props;
  const titlesRef = React.useRef<HTMLDivElement>(null);
  const grid = useGrid(titlesRef);
  const picks = useUpNextState(suggestions); // also: the cards' height is measured again when the suggestions land
  // Every video is in the list (or there is nothing to pick): no "Suggestions" title, no empty line, no empty space.
  const none = picks.started && !picks.loading && !picks.failed && picks.items.length + picks.gap === 0;
  const byPress = React.useRef(false);
  // The place is computed here, and the ids are read here too: this redraws when they arrive, the page and its video do not.
  const [, bump] = React.useReducer((x: number) => x + 1, 0);
  const ids = props.list.now(props.seed);
  React.useEffect(() => props.list.subscribe(bump), [props.list]); // also: ids that a later read (opening the list) brings after a failed one
  React.useEffect(() => {
    if (ids !== null) return;
    let off = false;
    void props.list.read(props.seed).then((r) => { if (!off && r.ok) bump(); });
    return () => { off = true; };
  }, [props.list, props.seed, ids]);
  const live = entriesOf(ids, props.gone, props.first);
  const at = live.findIndex((e) => e.id === playingId);
  // A playlist counts by itself (a shuffle's numbers), except once a video of it was deleted: then as the rows are numbered.
  const counted = ids !== null && (head.toggles === null || live.length < ids.length);
  const place = { position: counted && at >= 0 ? at + 1 : head.position, total: counted ? live.length : head.total };
  // A repeated click (a double click) picks nothing more: after a press the next card or a row is under the pointer. As in Up next (UpNextList.tsx), the
  // same control again (the next card, whatever video it shows by then; the same row), or any of them on the page that mounted for the new video, is
  // ignored until WATCH_BURST_QUIET_MS after the last click on it.
  const burst = useWatchBurst();
  const owner = React.useRef<object>({});
  const once = (control: string): boolean => {
    const t = typeof performance !== "undefined" ? performance.now() : Date.now();
    const prev = burst.play;
    if (prev !== undefined && t - prev.at >= 0 && t - prev.at < WATCH_BURST_QUIET_MS && (prev.id === control || prev.owner !== owner.current)) {
      burst.play = { ...prev, at: t };
      return false;
    }
    burst.play = { id: control, at: t, owner: owner.current };
    // The next card goes when the last video starts and the suggestions move up under the pointer: they ignore a repeated click too.
    if (control === "next") burst.pick = burst.play;
    return true;
  };
  const onRow: PlayAllUpNextProps["onRow"] = (e, shown, poster) => { if (once(e.id)) props.onRow(e, shown, poster); };
  const toggle = (): void => { byPress.current = !open; props.onToggle(); };

  const found = state.stale === true ? null : upNextNextOf(state.items, state.playingId);
  const next = found !== null && found.id !== playingId ? found : null;
  const failed = next === null && (state.failed || state.moreFailed);
  const reading = next === null && !failed && (!state.started || state.loading || state.stale === true);
  // The quiet time of a press made on the page before counts from when this page's next card or rows appear (a slow page draws long after the click).
  const appeared = open ? ids !== null : next !== null;
  const counting = React.useRef(false);
  React.useLayoutEffect(() => {
    if (!appeared || counting.current) return;
    counting.current = true;
    const t = typeof performance !== "undefined" ? performance.now() : Date.now();
    const p = burst.play;
    if (p !== undefined && p.owner !== owner.current && t - p.at >= 0 && t - p.at < 10000) burst.play = { ...p, at: t };
  }, [appeared]); // eslint-disable-line react-hooks/exhaustive-deps
  const last = next === null && !failed && !reading;
  const two = !none && grid.cols >= 2 && !(panel === true && open) && !(last && !open);
  const title = <h2 className="ts-watch-upnext__title ts-pa__sugg">{resolveText(webText("webPlayAllSuggestions"))}</h2>;

  // Beside or under the video the box is as tall as the whole cards the window holds under the top bar (two in one column); in the full screen panel, the panel.
  const rows = grid.cols >= 2 ? Math.max(2, Math.floor((grid.win - 48 + grid.gap) / (grid.slot + grid.gap))) : 2;
  const boxPx = rows * grid.slot + (rows - 1) * grid.gap;
  const height = panel === true ? "max(260px, calc(100vh - 346px))" : boxPx + "px";
  const count = ids === null ? undefined : live.length;
  const spanRows = count === undefined ? rows : Math.max(1, Math.ceil((Math.min(boxPx, count * ROW_H + 2) + grid.gap) / (grid.slot + grid.gap)));

  let node: React.ReactNode = null;
  if (open) node = <ListBox {...props} onRow={onRow} height={height} byPress={byPress} />;
  else if (reading) node = <div className="ts-pa__next" data-testid="watch-playall-next-loading"><Skeleton shape="media" /></div>;
  else if (failed) node = <QuietLine text={text("playerUpNextFailed")} action={{ text: text("playerRetry"), onPress: props.onRetryNext }} />;
  else if (next !== null) {
    node = (
      <div className="ts-upnext__slot ts-pa__next" data-testid="watch-playall-next" data-scene-id={next.id}>
        <RowCard componentId="C-H21" item={{ kind: "scene", id: next.id, card: next }} variant="scene" showPerformer={true} organizedBadge={cardPrefs().showOrganizedBadge} previewEnabled={true}
          href={props.hrefOfNext(next)} onPress={() => { if (once("next")) props.onPickNext(next); }} onOpenPerformer={props.onOpenPerformer} />
      </div>
    );
  }
  const lead = node === null ? undefined : {
    span: two && open ? spanRows : 1,
    full: panel === true && open,
    node: <React.Fragment>{node}{two || none ? null : title}</React.Fragment>,
  };

  return (
    <div className="ts-pa" data-testid="watch-playall" data-panel={panel === true ? "" : undefined}>
      <div ref={titlesRef} className="ts-upnext__list is-still ts-pa__titles">
        <PlaylistHeader {...head} {...place} open={open} onToggle={toggle} />
        {two ? title : null}
      </div>
      {lead === undefined && !two && !none ? title : null}
      {none
        ? (node === null ? null : <div className="ts-upnext__list is-still">{node}</div>)
        : <UpNextList feed={suggestions} hrefOf={props.hrefOfSuggestion} onPick={props.onPickSuggestion} onOpenPerformer={props.onOpenPerformer} split={props.split} lead={lead} />}
    </div>
  );
}
