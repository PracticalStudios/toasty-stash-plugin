// WATCH-04 (G-WATCH-023, 037, 061): the cards of Up next. App: player_up_next_list.dart (UpNextSliver): the Home card (D28.1), a 16:9
// frame with the title and meta under it, NO title over the list of its own here (the page's heading is the slot's); the side column
// and the fullscreen panel hold one big card per row as wide as the column; under the video Home's grid columns (CSS: watch.css).
// The list is endless: a card near its end asks the feed for the next page (:306 rowBuilt; here a sentinel 400 px before the end).
// Skeleton cards while the first page loads (3, :56), the quiet "Couldn't load Up next" line with Try again when it failed (:149-165),
// the app's empty line when there is nothing (the slot draws it when this returns null), a loading row and a failed row at the end
// (:362-415). A re-ranked list replaces the shown one in one cross-fade of 250 ms (upNextSwap, player_tokens.dart:48; D213 Q1 D): the old
// cards fade out over the new ones fading in; the page keeps its scroll. The playing card stays in the old list marked "Now playing"
// (player_up_next_list.dart:261-265) until the re-ranked list swaps in. The Home card menu is NOT drawn here (seam: SEAMS.md).
import * as React from "react";
import type { SceneCardFields } from "../core/contract";
import type { BrowseItem } from "../home/api";
import { RowCard, DroppedRowCard } from "../home/RowCard";
import { QuietLine } from "../ui/QuietLine";
import { Skeleton } from "../ui/Skeleton";
import { Spinner } from "../ui/Spinner";
import { resolveText, text } from "../ui/text";
import { UpNextFeed } from "./upNextFeed";
import type { UpNextState } from "./upNextFeed";

/** The crossfade, ms (PlayerTokens.upNextSwap). */
export const UP_NEXT_SWAP_MS = 250;
/** How early the next page is asked for: a sentinel this many px before the end of the list. */
const LOAD_AHEAD_PX = 400;

export function useUpNextState(feed: UpNextFeed): UpNextState {
  const [st, setSt] = React.useState<UpNextState>(() => feed.state());
  React.useEffect(() => {
    setSt(feed.state());
    return feed.subscribe(() => setSt(feed.state()));
  }, [feed]);
  return st;
}

function reducedMotion(): boolean {
  try { return typeof window !== "undefined" && !!window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
}

const itemOf = (c: SceneCardFields): BrowseItem => ({ kind: "scene", id: c.id, card: c });

/** The list fades in once when it first appears for a feed (not again when the page remounts for the next scene). */
const fadedIn = new WeakSet<UpNextFeed>();

export interface UpNextListProps {
  readonly feed: UpNextFeed;
  /** The real link of a card (a middle or Ctrl click opens it in a new tab). */
  readonly hrefOf: (card: SceneCardFields) => string;
  /** A plain click on a card: plays that scene in this page. */
  readonly onPick: (card: SceneCardFields) => void;
  readonly onOpenPerformer: (performerId: string) => void;
}

function CardSlots(props: { readonly st: UpNextState; readonly ghost: boolean } & Pick<UpNextListProps, "hrefOf" | "onPick" | "onOpenPerformer">): React.ReactElement {
  const { st, ghost, hrefOf, onPick, onOpenPerformer } = props;
  const slots: React.ReactElement[] = [];
  const total = st.items.length + st.gap;
  for (let i = 0; i < total; i++) {
    const at = i < st.gapAt ? i : i < st.gapAt + st.gap ? -1 : i - st.gap;
    if (at < 0) { slots.push(<DroppedRowCard key={"dropped-" + i} componentId="C-H21" shape="wide" />); continue; }
    const c = st.items[at];
    const playing = c.id === st.playingId;
    slots.push(
      <div key={c.id} className={"ts-upnext__slot" + (playing ? " is-playing" : "")} data-testid={ghost ? undefined : "watch-upnext-card"} data-scene-id={c.id}>
        <RowCard componentId="C-H21" item={itemOf(c)} variant="scene" showPerformer={true} organizedBadge={false} previewEnabled={!ghost}
          valueOverride={playing ? resolveText(text("playerNowPlaying")) : undefined}
          href={ghost ? undefined : hrefOf(c)} onPress={ghost ? undefined : () => onPick(c)}
          onOpenPerformer={ghost ? undefined : onOpenPerformer} disabled={ghost || playing ? true : undefined} />
      </div>,
    );
  }
  return <React.Fragment>{slots}</React.Fragment>;
}

function SkeletonCards(): React.ReactElement {
  const cards: React.ReactElement[] = [];
  for (let i = 0; i < 3; i++) {
    cards.push(
      <div key={i} className="ts-card" aria-hidden="true">
        <Skeleton shape="media" />
        <div className="ts-card__meta">
          <Skeleton shape="circle" />
          <div className="ts-card__text">
            <div className="ts-home-skel-title"><Skeleton shape="text" /></div>
            <div className="ts-home-skel-sub"><Skeleton shape="text" /></div>
          </div>
        </div>
      </div>,
    );
  }
  return (
    <div className="ts-upnext__list" role="status" aria-busy="true" aria-label={resolveText(text("playerUpNextLoading"))} data-testid="watch-upnext-skeleton">
      {cards}
    </div>
  );
}

/** The list's body: skeleton cards, the cards, the failed line, or the app's empty line. */
export function UpNextList(props: UpNextListProps): React.ReactElement {
  const { feed, hrefOf, onPick, onOpenPerformer } = props;
  const st = useUpNextState(feed);
  const hasCards = st.items.length + st.gap > 0;

  // ---- the cross-fade: the previous commit's cards stay on top for 250 ms, fading out ----
  const lastRef = React.useRef<UpNextState>(st);
  const [ghost, setGhost] = React.useState<UpNextState | null>(null);
  React.useLayoutEffect(() => {
    if (st.generation !== lastRef.current.generation && lastRef.current.items.length > 0) {
      if (!reducedMotion()) setGhost(lastRef.current); // reduced motion: no ghost, the new cards replace the old at once
    }
    lastRef.current = st;
  });
  // The ghost's own timer: its own effect, so the re-render that setGhost causes does not clear it.
  React.useEffect(() => {
    if (ghost === null) return undefined;
    const t = window.setTimeout(() => setGhost(null), UP_NEXT_SWAP_MS + 30);
    return () => window.clearTimeout(t);
  }, [ghost]);
  const mountGen = React.useRef(st.generation);
  const firstRef = React.useRef<boolean | null>(null);
  if (firstRef.current === null && hasCards) firstRef.current = !fadedIn.has(feed);
  const firstAppearance = firstRef.current === true;
  React.useEffect(() => { if (hasCards) fadedIn.add(feed); }, [hasCards, feed]);

  // ---- endless: the sentinel after the last card asks for the next page ----
  const sentinelRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const el = sentinelRef.current;
    if (el === null || typeof IntersectionObserver === "undefined") return undefined;
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) feed.nearEnd(); }, { rootMargin: "0px 0px " + LOAD_AHEAD_PX + "px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [feed, st.items.length, st.loadingMore, st.moreFailed, hasCards]);

  if (!hasCards) {
    if (st.failed) {
      return (
        <div data-testid="watch-upnext-failed">
          <QuietLine text={text("playerUpNextFailed")} action={{ text: text("playerRetry"), onPress: () => feed.retry() }} />
        </div>
      );
    }
    if (st.loading || !st.started) return <SkeletonCards />;
    // Read and nothing came back: the app's empty line (playerUpNextNone), the same one the slot draws without children.
    return <p className="ts-watch-upnext__empty" data-testid="watch-upnext-empty">{resolveText(text("playerUpNextNone"))}</p>;
  }
  return (
    <div className="ts-upnext" data-testid="watch-upnext-list" data-generation={st.generation}>
      <div className={"ts-upnext__list" + (!firstAppearance && st.generation === mountGen.current ? " is-still" : "")} data-swap={st.generation % 2 === 0 ? "a" : "b"}>
        <CardSlots st={st} ghost={false} hrefOf={hrefOf} onPick={onPick} onOpenPerformer={onOpenPerformer} />
      </div>
      {ghost !== null ? (
        <div className="ts-upnext__list ts-upnext__ghost" aria-hidden="true" data-testid="watch-upnext-ghost">
          <CardSlots st={ghost} ghost={true} hrefOf={hrefOf} onPick={onPick} onOpenPerformer={onOpenPerformer} />
        </div>
      ) : null}
      {st.moreFailed ? (
        <div data-testid="watch-upnext-more-failed">
          <QuietLine text={text("playerUpNextMoreFailed")} action={{ text: text("playerRetry"), onPress: () => feed.loadMore() }} />
        </div>
      ) : (
        <div className="ts-upnext__more" aria-hidden={!st.loadingMore} data-testid="watch-upnext-more">
          {st.loadingMore ? <Spinner size="sm" label={text("playerUpNextLoadingMore")} /> : null}
        </div>
      )}
      <div ref={sentinelRef} className="ts-upnext__sentinel" aria-hidden="true" />
    </div>
  );
}
