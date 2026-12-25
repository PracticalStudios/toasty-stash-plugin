// HM-03: the list of a Home chip that shows one of Stash's own rows (C-H15), with its end slot (C-H27), the centered wrapper
// of its empty and error blocks (C-H28) and the position counter (C-H30). The For you list is HM-04's (ForYouList.tsx).
// Drawing only: the list's state comes in as props (HomeListState and the HomeList actions, by the Home assembly); this file
// starts no reads. A card is a real link (rule H6); the card's menu is the caller's (`onMenu`).
//
//  - Place: the windowed list (src/ui/VirtualList.tsx) keeps the top card when the width or the column count changes. A list
//    returns to its place with `restore` (the store of createListRestore and a list id) and `restoreIndex`; no offset is held here.
//  - Columns: measured from the list's own width (the grid rules are in Grid.tsx), so the side panel opening or a resize
//    changes the columns without a prop; `columns` is used until the width is known.
//  - Footer: loading more draws the spinner (0.3 s delay, the spinner's own rule); more failed draws the compact error with
//    Retry; every other footer state draws an empty slot (the Home list ends quietly).
//  - Counter: "40 / 10,000" while the user scrolls a row list with a server total; it follows the last whole card in view and
//    fades 1.5 s after the scrolling stops. A jump the code makes (restore, back to top) does not show it.
// Styles: src/ui/home/hm-03.css (list), src/ui/states/hm-03.css (centered wrapper, end slot), src/ui/card/hm-03.css (counter).
import * as React from "react";
import type { BrowseItem } from "./api";
import type { ChipListProps, ListEndProps, PositionCounterProps, CenterProps } from "../ui/props";
import { PaneCrossfade } from "../ui/PaneCrossfade";
import { usePaneKey } from "../ui/usePaneKey";
import { StateBlock } from "../ui/StateBlock";
import { Spinner } from "../ui/Spinner";
import { resolveText, text } from "../ui/text";
import { ForYouLoading, ImageRowLoading, ListError, RowEmpty, RowLoading } from "./HomeStates";
import { RowGrid, ROW_GRID_GAP_PX, rowGridColumns, rowSlotsOf } from "./Grid";
import type { RowGridKind } from "./Grid";
import type { VirtualListExtras } from "../ui/VirtualList";
import { useGuardedPlace } from "./placeGuard";

/** What the list takes beyond ChipListProps (an interface file; the lines are in the hand-back). */
export interface ChipListExtras {
  /** The row's name (the chip's label): "Couldn't load {row}" and the empty block's title. Absent: For you's wording. */
  readonly rowName?: string;
  /** The empty block's "Customize" action (opens the Customize rows sheet). With rowName, the empty block is the row's. */
  readonly onCustomize?: () => void;
  /** The row's sort key (query.find.sort field): its value ends the card's line. */
  readonly sortKey?: string | null;
  /** HomeListState.generation: a new value is a new list (the view goes to its start, or to restoreIndex). */
  readonly generation?: number;
  /** Save the place on leaving and restore it on return (createListRestore's store and the list's id, e.g. "home:<chip id>"). */
  readonly restore?: VirtualListExtras["restore"];
  /** Called once the list has returned to restoreIndex. */
  readonly onRestored?: () => void;
  /** The custom property with the height of the bar this screen pins under the strip (default: Home's "--ts-home-pin-h"). */
  readonly pinVar?: string;
  /** The real link of a card (rule H6): itemHref from ./itemOpen. */
  readonly hrefOf?: (item: BrowseItem) => string;
  /** A card's performer circle: opens Stash's performer page. */
  readonly onOpenPerformer?: (id: string) => void;
  /** A dropped place is on screen: HomeList.reviveHead(). */
  readonly onReviveHead?: () => void;
}

// ---------------------------------------------------------------------------------------------------------------------
// C-H28 centered wrapper, C-H27 end slot
// ---------------------------------------------------------------------------------------------------------------------

/** C-H28: puts a block in the middle of the space left under the bars; scrolls when it does not fit (200 % text). */
export function Center(props: CenterProps): React.ReactElement {
  return <div className="ts-center" data-component="C-H28">{props.children}</div>;
}

/** C-H27: the slot after the last card. `loadingMore`: the spinner (spoken "Loading more"); `moreFailed`: "Couldn't load more"
 *  with Retry (the compact error); any other state: an empty slot, hidden from screen readers. */
export function ListEnd(props: ListEndProps): React.ReactElement {
  const { state, onRetry } = props;
  if (state === "loadingMore") {
    return (
      <div className="ts-list-end" data-component="C-H27">
        <Spinner size="sm" inRow label={text("homeLoadingMore")} />
      </div>
    );
  }
  if (state === "moreFailed") {
    return (
      <div className="ts-list-end ts-list-end--error">
        <StateBlock componentId="C-H27" kind="error" look="compact" title={text("homeMoreFailed")}
          action={{ text: text("browseRetry"), onPress: onRetry ? onRetry : () => undefined }} />
      </div>
    );
  }
  return <div className="ts-list-end" data-component="C-H27" aria-hidden="true" />;
}

// ---------------------------------------------------------------------------------------------------------------------
// C-H30 position counter
// ---------------------------------------------------------------------------------------------------------------------

/** Digit grouping as the app's NumberFormat.decimalPattern shows it (en: 10,000). */
function grouped(n: number): string {
  return new Intl.NumberFormat("en", { maximumFractionDigits: 3 }).format(n);
}

/** C-H30: the counter pill. Drawn with `shown` false it is invisible and hidden from screen readers. */
export function PositionCounter(props: PositionCounterProps): React.ReactElement {
  const { position, total, shown } = props;
  const label = resolveText(text("positionCounter", { position: grouped(position), total: grouped(total) }));
  return (
    <div className={shown ? "ts-counter is-shown" : "ts-counter"} data-component="C-H30" role={shown ? "status" : undefined}
      aria-hidden={shown ? undefined : true}>
      {label}
    </div>
  );
}

/** How long the counter stays after the scrolling stops, and how long after a wheel or key press a scroll counts as the user's. */
export const COUNTER_LINGER_MS = 1500;
const USER_INPUT_WINDOW_MS = 800;
const SCROLL_KEYS: ReadonlySet<string> = new Set(["PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown", " ", "Spacebar"]);

interface CounterHandle {
  update(visible: ReadonlyArray<number>): void;
}

/** The counter with its own state, so a change of the position redraws the pill only, never the list. The list gives the
 *  visible card indexes through `handle`; the last whole row in view gives the position. */
function ScrollCounter(props: { readonly total: number; readonly columns: number; readonly rootRef: React.RefObject<HTMLElement>;
  readonly handle: React.MutableRefObject<CounterHandle | null> }): React.ReactElement {
  const { total, columns, rootRef, handle } = props;
  const [position, setPosition] = React.useState(1);
  const [shown, setShown] = React.useState(false);
  const visible = React.useRef<ReadonlyArray<number>>([]);
  const userUntil = React.useRef(0);
  const dragging = React.useRef(false);
  const frame = React.useRef(0);
  const hideTimer = React.useRef(0);
  const colsRef = React.useRef(columns);
  colsRef.current = columns;
  const totalRef = React.useRef(total);
  totalRef.current = total;

  React.useEffect(() => {
    const userDriven = (): boolean => dragging.current || performance.now() < userUntil.current;
    const positionOf = (): number | null => {
      const set = visible.current;
      if (set.length === 0) return null;
      let last = set[set.length - 1];
      const root = rootRef.current;
      const cell = root ? root.querySelector('[data-vl-index="' + last + '"]') : null;
      if (cell && cell.getBoundingClientRect().bottom > window.innerHeight + 0.5) {
        // The last row is cut by the window's bottom: count up to the row above, when there is one in view.
        const rowStart = last - (last % Math.max(1, colsRef.current));
        if (rowStart - 1 >= set[0]) last = rowStart - 1;
      }
      return Math.min(Math.max(last + 1, 1), totalRef.current);
    };
    const measure = (): void => {
      frame.current = 0;
      const p = positionOf();
      if (p === null) return;
      setPosition((old) => (old === p ? old : p));
      setShown(true);
      window.clearTimeout(hideTimer.current);
      hideTimer.current = window.setTimeout(() => setShown(false), COUNTER_LINGER_MS);
    };
    const schedule = (): void => {
      if (frame.current === 0) frame.current = window.requestAnimationFrame(measure);
    };
    const markUser = (): void => { userUntil.current = performance.now() + USER_INPUT_WINDOW_MS; };
    const onKey = (e: KeyboardEvent): void => {
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (SCROLL_KEYS.has(e.key)) markUser();
    };
    const onPointerDown = (e: PointerEvent): void => { if (e.target === document.documentElement) dragging.current = true; };
    const onPointerUp = (): void => { dragging.current = false; };
    const onScroll = (): void => { if (userDriven()) schedule(); };
    window.addEventListener("wheel", markUser, { passive: true });
    window.addEventListener("keydown", onKey, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener("pointerup", onPointerUp, { passive: true });
    window.addEventListener("pointercancel", onPointerUp, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    handle.current = {
      update(v) {
        visible.current = v;
        if (userDriven()) schedule();
      },
    };
    return () => {
      window.removeEventListener("wheel", markUser);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      window.removeEventListener("scroll", onScroll);
      window.cancelAnimationFrame(frame.current);
      window.clearTimeout(hideTimer.current);
      handle.current = null;
    };
  }, [rootRef, handle]);

  return <PositionCounter position={position} total={total} shown={shown && total > 0} />;
}

// ---------------------------------------------------------------------------------------------------------------------
// C-H15 the list
// ---------------------------------------------------------------------------------------------------------------------

/** Width of the list's content box (between the gutters), measured now and when it changes. The state changes only when the
 *  column count changes or the width moved by 16 px or more (the width is for the height estimate and the columns). */
function useInnerWidth(ref: React.RefObject<HTMLElement>, grid: RowGridKind, active: boolean): number | null {
  const [width, setWidth] = React.useState<number | null>(null);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !active) return undefined;
    const read = (): void => {
      const cs = window.getComputedStyle(el);
      const w = el.getBoundingClientRect().width - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
      if (!(w > 0)) return;
      setWidth((old) => (old !== null && Math.abs(old - w) < 16 && rowGridColumns(grid, old) === rowGridColumns(grid, w) ? old : w));
    };
    read();
    if (typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, grid, active]);
  return width;
}

/** C-H15: the list of a row chip. Loading: the skeleton of HomeStates; empty and error: the block of HomeStates centered;
 *  ready: the windowed grid, the end slot and the counter. A For you list (`grid` "forYou") draws nothing here. */
export function ChipList(props: ChipListProps & ChipListExtras): React.ReactElement | null {
  const { componentId, phase, items, head, columns, grid, total, footer, refreshing, restoreIndex, empty, folds, onRetry,
    onRetryMore, rowName, onCustomize, sortKey, generation, restore, onRestored, hrefOf, onOpenPerformer,
    onReviveHead } = props;
  const rowGrid: RowGridKind | null = grid === "forYou" ? null : grid;
  const ready = phase === "ready" && rowGrid !== null;
  const bodyRef = React.useRef<HTMLDivElement>(null);
  const listRef = React.useRef<HTMLDivElement>(null);
  const inner = useInnerWidth(bodyRef, rowGrid === null ? "media" : rowGrid, ready);
  const cols = rowGrid === null ? 1 : inner !== null ? rowGridColumns(rowGrid, inner) : Math.max(1, Math.floor(columns) || 1);
  const colWidth = inner !== null ? Math.max(0, (inner - ROW_GRID_GAP_PX * (cols - 1)) / cols) : 320;
  const slots = React.useMemo(() => rowSlotsOf(head, items), [head, items]);
  const counter = React.useRef<CounterHandle | null>(null);
  // A saved place at the list's start, left with the page at its top, is no place (src/home/placeGuard.ts; the For you list's rule).
  const placeRestore = useGuardedPlace(restore);
  const paneKey = usePaneKey(phase);

  // The callbacks the grid gets are stable (the caller's may change on every render): the grid redraws on its own changes.
  const latest = React.useRef(props);
  latest.current = props;
  const endReached = React.useCallback(() => {
    const p = latest.current;
    if (p.footer === "moreFailed") return; // the user's Retry asks again
    p.onEndReached();
  }, []);
  const visibleItems = React.useCallback((v: ReadonlyArray<number>) => { if (counter.current) counter.current.update(v); }, []);
  const visibleRange = React.useCallback((first: number) => { latest.current.onScrollIndex(first); }, []);
  const open = React.useCallback((item: BrowseItem, info: Parameters<ChipListProps["onOpen"]>[1]) => { latest.current.onOpen(item, info); }, []);
  const menu = React.useCallback((item: BrowseItem, info: Parameters<ChipListProps["onMenu"]>[1]) => { latest.current.onMenu(item, info); }, []);
  const needHead = React.useMemo(() => {
    if (!onReviveHead) return undefined;
    let queued = false;
    return () => {
      if (queued) return;
      queued = true;
      window.requestAnimationFrame(() => { queued = false; const f = latest.current.onReviveHead; if (f) f(); });
    };
  }, [onReviveHead !== undefined]); // eslint-disable-line react-hooks/exhaustive-deps

  if (rowGrid === null) return null;

  let body: React.ReactNode = null;
  if (phase === "loading") {
    body = rowGrid === "image" ? <ImageRowLoading /> : rowGrid === "gallery" ? <RowLoading /> : <ForYouLoading />;
  } else if (phase === "empty") {
    body = (
      <Center>
        {rowName !== undefined && onCustomize !== undefined
          ? <RowEmpty rowName={rowName} onCustomize={onCustomize} />
          : empty !== null
            ? <StateBlock componentId="C-H25" kind="empty" title={empty.title} body={empty.body} />
            : null}
      </Center>
    );
  } else if (phase === "error") {
    body = <Center><ListError rowName={rowName} onRetry={onRetry} /></Center>;
  } else if (phase === "offline") {
    body = (
      <Center>
        <StateBlock componentId="C-H26" kind="offline" look="quiet" action={{ text: text("browseRetry"), onPress: onRetry }} />
      </Center>
    );
  } else if (phase === "ready") {
    body = (
      <React.Fragment>
        <div ref={bodyRef} className={rowGrid === "image" ? "ts-home-list__body ts-home-list__body--image" : "ts-home-list__body"}>
          <RowGrid grid={rowGrid} slots={slots} columns={cols} columnWidth={colWidth} sortKey={sortKey ?? null} folds={folds}
            generation={generation} restoreIndex={restoreIndex} onRestored={onRestored} restore={placeRestore}
            pinVar={props.pinVar ?? "--ts-home-pin-h"}
            onEndReached={endReached} onVisibleItems={visibleItems} onVisibleRange={visibleRange} hrefOf={hrefOf}
            onOpen={open} onMenu={menu} onOpenPerformer={onOpenPerformer} onNeedHead={needHead} />
        </div>
        <ListEnd state={footer} onRetry={onRetryMore} />
        {total !== null && total > 0 ? <ScrollCounter total={total} columns={cols} rootRef={listRef} handle={counter} /> : null}
      </React.Fragment>
    );
  }

  return (
    <div ref={listRef} className="ts-home-list" data-component={componentId}>
      {refreshing ? (
        <div className="ts-home-list__pull"><Spinner size="sm" label={text("homeLoading")} /></div>
      ) : null}
      <PaneCrossfade contentKey={paneKey}>{body}</PaneCrossfade>
    </div>
  );
}
