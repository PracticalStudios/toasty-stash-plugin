// WATCH-04 (G-WATCH-023, 037, 061): the cards of Up next. App: player_up_next_list.dart (UpNextSliver): the Home card (D28.1), a 16:9
// frame with the title and meta under it, NO title over the list of its own here (the page's heading is the slot's); the side column
// and the fullscreen panel hold one big card per row as wide as the column; under the video Home's grid columns (CSS: watch.css).
// The list is endless: a card near its end asks the feed for the next page (:306 rowBuilt; here a sentinel 400 px before the end).
// Skeleton cards while the first page loads (3, :56), the quiet "Couldn't load Up next" line with Try again when it failed (:149-165),
// the app's empty line when there is nothing (the slot draws it when this returns null), a loading row and a failed row at the end
// (:362-415). A re-ranked list replaces the shown one in one cross-fade of 250 ms (upNextSwap, player_tokens.dart:48; D213 Q1 D): the old
// cards fade out over the new ones fading in; the page keeps its scroll. The playing card stays in the old list marked "Now playing"
// (player_up_next_list.dart:261-265) until the re-ranked list swaps in. The Home card menu is NOT drawn here (seam: SEAMS.md).
// THE PAGE'S LIST SPLITS (UPNEXT-SPACE-DESIGN.md, U-04..U-09, restated by WINDOW-SPACE-DESIGN.md W-10): in the side form (the only form with a list
// beside the video; the tall form is gone, owner 2026-11-16) the
// list beside the video holds only the first K ROWS of c cards (c = W-06's n columns of the same 360 px card; Shell.tsx watchUpNextColsOf hands c in WatchLayoutContext.cols), filled in reading order, so the
// side list draws min(K x c, list length) entries; the entries after them are portalled into the shell's host under both columns (Shell.tsx
// WatchUpNextHostContext) in Home's grid columns. The EDGE the rows must reach is the details' bottom (`.ts-watch__info`) in the side form. Stacked and theater: one list, K not used. With c = 1 every rule below is the one-entry rule.
// Below, "K", "count" and "entry" read as ROWS: n entries drawn make R = ceil(n / c) rows, a row's bottom is its lowest card's bottom (cards
// of one row may differ in height), and L is the list's row count ceil(length / c). A change of c or of the form is a
// release (P3b: both are in the release key and in every state).
// HOW K IS FOUND (fix 3; one rule, no lock, no pixel threshold). U-04 defines K at rest: the smallest count whose K-th entry's bottom edge is at
// or below the details' bottom edge, at least 1, at most the list length (all entries when none reaches). `nextK` measures the drawn side
// column (n entries, their bottoms b[0..n-1]) and the details' end E, and names the target t:
//   DOWN / EXACT: some drawn entry reaches E -> t = 1 + the first index i with b[i] >= E. Exact: a row's place in a grid of auto rows whose
//     items align to the start depends only on the rows above it, so removing the rows below moves nothing that is kept.
//   ALL IN: no drawn entry reaches E and n is the list length -> t = n.
//   UP / ESTIMATE: no drawn entry reaches E and more exist -> t = n + ceil((E - b[n-1]) / pitch), pitch = (b[n-1] - b[0]) / (n - 1) (the entry
//     height plus the gap; with one entry its height alone, which can only overshoot). A second up move in a row adds at least twice the
//     previous one. Clipped to the list length. An overshoot is corrected by the exact down move.
// Then: t === n is REST (the chain of moves ends); else K becomes t.
// P1 EXACT AT REST: at rest t === n, so either the n-th entry is the first to reach E (U-04's smallest count) or n is the list length and none
//   reaches; this holds for any entry heights, since only drawn, measured rectangles decide it (the estimate only proposes).
// P2 BOUNDED: with the inputs fixed, a chain is u up moves, then at most one down move (after an exact down move the first reaching entry is
//   the last one: rest). The up moves add s1 >= 1, s2 >= 2 s1, ...: s1 + ... + su >= 2^u - 1 and that sum is below the list length L, so
//   u <= ceil(log2(L)) (the moves before the last one are not clipped). Bound per input change: ceil(log2(L)) up + 1 down + 1 (K brought
//   back to the drawn count after the list shrank under it), so 10 for the feed's 160-entry window; uniform entries take 1 (2 when the column
//   held 1 entry). When the details follow K inside one task (P3a) each move goes to a K not yet drawn in the chain, or settles: at most L
//   moves (2 or 3 in the measured cases). MAX_CHANGES (16) is a safety stop per task (one delivery or one commit's chain), far under React's
//   limit of 50 nested updates; nothing throws. Measurements that are not a layout at all (different on every read, as in the adversarial
//   test) can reach the stop: then that task makes exactly 16 changes and K rests until the next one.
// P3 NO ENDLESS FLIP, two parts. A STATE is what nextK measures: (rows drawn, columns c, form, entries drawn, list length, page width, the
//   edge, every drawn entry's bottom), relative to the column's top, to 0.01 px.
//   P3a INSIDE ONE TASK (a layout effect's nested renders, or one observer delivery with flushSync): nothing but K changes the layout there,
//   so the details' height and the page width (a scrollbar) can only follow K. A move to a K already drawn in this chain with the same list
//   length is a CYCLE (detected, no pixel threshold). K settles on the SMALLEST K of the cycle (its last entry ends above the details' end in
//   its own state, so no entry hangs below the details; the larger one leaves entries hanging below, the fault the split exists to prevent),
//   and the cycle's states are HELD: while the page measures as one of them, K stays. Cost: at most (cycle length + 1) changes, once.
//   P3b ACROSS DELIVERIES (feedback that arrives one or more observer deliveries later, e.g. a classic scrollbar narrows the page and the
//   performer row re-stacks through its own observer): every measured state is remembered in order, and every state K LEAVES at the start of
//   a chain from a count it RESTED in (the first guess of 3 is not a rest; steps inside a chain are P3a's). The memory belongs to one RELEASE
//   KEY (list length, window.innerWidth and innerHeight, which a page scrollbar does not change, list generation, columns c, form) and is cleared when the key
//   changes or the user presses a pointer, a key or a touch (RELEASE_EVENTS). Leaving a state K already left since the memory began is a
//   LOOP: K settles on the smallest count left since that earlier leave, and every state measured since then is held. Termination: with the
//   release key fixed and no new outside input, the layout is a function of the recent K values, so the states a lagged loop leaves are
//   finitely many (P); within P + 1 leaves one repeats and K is settled. Bound: P changes plus at most 1 settle move (when the smallest count
//   is not the current one), each leave being one change for these loops (a chain of moves at worst, P2). Two counts (P = 2), lag 1, 2 or 3
//   deliveries: 2 changes, then K stays on the smaller one; after a release while such a loop goes on (a key press, a page-width change): 2
//   changes again (the first leave after the release is remembered and repeats one period later), worst case 3. A held state keeps K; a
//   state the loop never produced ends the hold (the memory is kept, so a loop that resumes is caught at its next repeated leave, at most one
//   more settle move each time, and the held set grows each time, so this ends).
//   P3c QUIET TIME: a measurement more than QUIET_MS (1000 ms) after K last changed is not a reaction to K, so the detection memory (`seen`,
//   `left`) is dropped first (a settled loop's hold stays: a lagged loop that settled is quiet and has no new states; P4 ends the hold).
//   A reaction slower than that (a feedback that takes more than a second per turn) is not caught: K then follows it, at most one change
//   per second.
//   TRADE-OFF, stated: an outside change, not started by a press, key or touch, that within one second of each count change takes the page
//   back to EXACTLY (0.01 px, every entry) a state K already left, after K left another one, is taken as a loop. Examples with 6 entries:
//   details that collapse and come back on their own twice, each within a second (900, 250, 900, 250, 900 px gives K 6, 3, 6, 3, 3, not 6);
//   or details mounted short that grow, shrink and grow again, each within a second (250, 900, 250, 900 px gives 3, 6, 3, 3). The user would
//   see three entries below the details and empty column beside them, until one press, key or touch (which measures again in the next
//   frame by itself), a window resize, a list change or any new state frees it. Nothing on this page changes the details on its own like that without a click; one collapse and return from a mount
//   at the taller size (A10c: 6, 3, 6) is followed, and any sequence with a second or more between the count's changes is followed.
// P4 FOLLOWS REAL CHANGES: Show more / Show less and any setting are user input (a release: the memory goes, K is found again); a window resize
//   or a zoom changes innerWidth / innerHeight, the list growing changes its length, a re-rank changes its generation (all releases); any other
//   change of the details' end (1 px counts), the page width or any drawn entry's bottom (text size, a late load) gives a state outside the held
//   sets and outside the rests, so K is found again; no pixel threshold anywhere.
// P5 KEEPS: no measure while the details are not drawn (full screen, W1: K kept for the return; a new c from the shell is adopted only by a
//   measure, so a width change in full screen moves no card either); one list element per part, cards keyed by id
//   (an entry that stays in its part keeps its node); markup order = list order; the end rows after the last part. Where the split is off
//   (theater, stacked, the full-screen panel) K is not used. It is worked out in a layout effect (before paint) and again by a ResizeObserver
//   (flushSync, so no frame shows the old split).
import * as React from "react";
import * as ReactDOM from "react-dom";
import type { SceneCardFields } from "../core/contract";
import { stampAtMount, useWatchBurst } from "./burst";
import type { BrowseItem } from "../home/api";
import { RowCard, DroppedRowCard } from "../home/RowCard";
import { QuietLine } from "../ui/QuietLine";
import { Skeleton } from "../ui/Skeleton";
import { Spinner } from "../ui/Spinner";
import { resolveText, text } from "../ui/text";
import { UpNextFeed } from "./upNextFeed";
import { cardPrefs } from "../core/cardPrefs";
import type { UpNextState } from "./upNextFeed";
import { WatchLayoutContext, WatchUpNextHostContext } from "./Shell";

/** The crossfade, ms (PlayerTokens.upNextSwap). */
export const UP_NEXT_SWAP_MS = 250;
/** How early the next page is asked for: a sentinel this many px before the end of the list, or two screen heights when that is more (a page takes
 *  a few hundred ms to arrive; its cards must be drawn, and their pictures asked for, before they scroll into view). */
const LOAD_AHEAD_PX = 400;
const LOAD_AHEAD_SCREENS = 2;
/** A safety stop: the most K changes in one task (a commit's layout-effect chain, or one observer delivery including every commit its
 *  flushSync calls start), whatever the measurements do; then K rests until the next delivery. The rule above needs at most
 *  ceil(log2(length)) + 3; React's nested-update limit is 50. */
const MAX_CHANGES = 16;

/** A K drawn in the current chain: its count, the list length then, and its whole measured state (for the hold, P3). */
interface Drawn { readonly k: number; readonly total: number; readonly cols: number; readonly state: string }

/** P3b: the memory across deliveries. `release` is the key it belongs to; `left` indexes into `seen`. */
interface Loop { readonly release: string; readonly seen: string[]; readonly left: { k: number; state: string; at: number }[]; held: Set<string> | null }
const newLoop = (release: string): Loop => ({ release, seen: [], left: [], held: null });
/** P3c: a measurement this long after the last K change is not a reaction to K. A reaction to K arrives at the next observer delivery,
 *  a frame or two (about 16-33 ms) after the change; nothing K changes starts a size transition (the continuation's fade is opacity only).
 *  1000 ms is that with a wide margin for a busy main thread; a shorter value would also narrow the trade-off's window. (The Description
 *  accordion's 340 / 200 ms is not a reason: it is started by a press, which is a release anyway.) */
const QUIET_MS = 1000;
const nowMs = (): number => (typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now());
/** At most this many measured states are remembered; then the memory starts again (a loop is then caught within its next period). */
const LOOP_MEMORY = 256;
/** The user's inputs that end a settled loop (P3b). */
const RELEASE_EVENTS = ["pointerdown", "keydown", "touchstart"] as const;

/** Kept to 1/100 px: layout values from two reads of the same layout compare equal; a real 1 px change does not. */
const px = (v: number): number => Math.round(v * 100) / 100;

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
  /** True for the page's own list: it may continue under the two columns (only where the shell offers the host). The panel's list does not pass it. */
  readonly split?: boolean;
  /** Play all (PlayAll.tsx): what stands before the cards, in the first column: one card's place, or `span` rows of it (the opened list); `full` takes
   *  the whole width. With it the list never cross-fades (the lead would blink with it). */
  readonly lead?: { readonly node: React.ReactNode; readonly span: number; readonly full?: boolean } | undefined;
}

function CardSlots(props: { readonly st: UpNextState; readonly ghost: boolean; readonly from: number; readonly to: number } & Pick<UpNextListProps, "hrefOf" | "onPick" | "onOpenPerformer">): React.ReactElement {
  const { st, ghost, hrefOf, onPick, onOpenPerformer, from } = props;
  const slots: React.ReactElement[] = [];
  const total = Math.min(st.items.length + st.gap, props.to);
  for (let i = from; i < total; i++) {
    const at = i < st.gapAt ? i : i < st.gapAt + st.gap ? -1 : i - st.gap;
    if (at < 0) { slots.push(<DroppedRowCard key={"dropped-" + i} componentId="C-H21" shape="wide" />); continue; }
    const c = st.items[at];
    const playing = c.id === st.playingId;
    slots.push(
      <div key={c.id} className={"ts-upnext__slot" + (playing ? " is-playing" : "")} data-testid={ghost ? undefined : "watch-upnext-card"} data-scene-id={c.id}>
        <RowCard componentId="C-H21" item={itemOf(c)} variant="scene" showPerformer={true} organizedBadge={cardPrefs().showOrganizedBadge} previewEnabled={!ghost}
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

/** A click on the card that was just picked, this soon (ms) after the last click on it, picks nothing more. */
const UPNEXT_REPICK_QUIET_MS = 600;

/** The list's body: skeleton cards, the cards, the failed line, or the app's empty line. */
export function UpNextList(props: UpNextListProps): React.ReactElement {
  const { feed, hrefOf, onOpenPerformer } = props;
  // A repeated click on the card just picked (within UPNEXT_REPICK_QUIET_MS of the last click on it) picks nothing more: one pick per burst.
  // The stamp lives in the visit (burst.ts): the watch page remounts on every scene change (key={sceneId}), and the card under the pointer is then another
  // card, so a pick made by an earlier mount within the window also counts as the same burst.
  const owner = React.useRef<object>({});
  const burst = useWatchBurst();
  React.useEffect(() => { // the list that mounts for the scene a pick moved to is still part of that burst
    if (burst.pick !== null) {
      const t = typeof performance !== "undefined" ? performance.now() : Date.now();
      const at = stampAtMount(burst.pick.at, t);
      if (at !== null) burst.pick = { ...burst.pick, at };
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const onPick = (c: SceneCardFields): void => {
    const t = typeof performance !== "undefined" ? performance.now() : Date.now();
    const prev = burst.pick;
    if (prev !== null && t - prev.at >= 0 && t - prev.at < UPNEXT_REPICK_QUIET_MS && (prev.id === String(c.id) || prev.owner !== owner.current)) {
      burst.pick = { ...prev, at: t }; // an ignored click keeps the burst open and keeps the card and list that started it
      return;
    }
    burst.pick = { id: String(c.id), at: t, owner: owner.current };
    props.onPick(c);
  };
  const st = useUpNextState(feed);
  const total = st.items.length + st.gap;
  const hasCards = total > 0;
  React.useEffect(() => { // a burst stays open until the new scene's list has cards, then for the quiet time from that moment
    if (!hasCards || burst.pick === null) return;
    const t = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (t - burst.pick.at >= 0 && t - burst.pick.at < 10000) burst.pick = { ...burst.pick, at: t };
  }, [hasCards]); // eslint-disable-line react-hooks/exhaustive-deps
  const hostEl = React.useContext(WatchUpNextHostContext);
  const splitOn = props.split === true && hostEl !== null;
  // W-10 (piece B): K counts whole ROWS of `cols` cards (side form: W-06 n; Shell.tsx watchUpNextColsOf)
  const lay = React.useContext(WatchLayoutContext);
  const form = lay.form ?? "side";
  const ctxCols = form === "side" ? Math.max(1, Math.floor(lay.cols ?? 1)) : 1;
  // The split as drawn: K rows of c cards. A new c from the shell is ADOPTED only by a measure (nextK, while the details are drawn), so in
  // full screen (W1) a change of the window's width changes nothing drawn: no card moves between the parts and none remounts.
  const [sp, setSp] = React.useState<{ readonly k: number; readonly c: number }>(() => ({ k: 3, c: ctxCols }));
  const k = sp.k;
  const cols = sp.c;
  const ctxColsRef = React.useRef(ctxCols);
  ctxColsRef.current = ctxCols;
  const setK = (nk: number): void => setSp({ k: nk, c: ctxColsRef.current });
  const lead = props.lead;
  const used = lead === undefined ? 0 : Math.max(1, lead.span); // the places the lead takes among the rows of the first columns
  const spanned = lead !== undefined && lead.span > 1;
  const minRows = lead === undefined ? 1 : spanned ? lead.span : cols === 1 ? 2 : 1;
  const leadRef = React.useRef({ used, spanned, minRows });
  leadRef.current = { used, spanned, minRows };
  const sideEnd = splitOn ? Math.max(0, Math.min(Math.max(k, minRows) * cols - used, total)) : total;
  const colsRef = React.useRef(cols);
  colsRef.current = cols;
  const formRef = React.useRef(form);
  formRef.current = form;
  const contCount = splitOn ? total - sideEnd : 0;
  const sideListRef = React.useRef<HTMLDivElement>(null);
  const totalRef = React.useRef(total);
  totalRef.current = total;
  const kRef = React.useRef(k);
  kRef.current = k;
  /** The K values drawn in the current chain (cleared at rest and at a hold). */
  const chainRef = React.useRef<Drawn[]>([]);
  /** The size of the last up move in the current chain (0 after a down move or at the chain's start). */
  const growRef = React.useRef(0);
  /** The measured states of a settled cycle: K stays while the page measures as one of them (P3). */
  const heldRef = React.useRef<Set<string> | null>(null);
  /** K changes in the current task (the safety stop MAX_CHANGES): one mount / commit's layout-effect chain, or one observer delivery with
   *  every commit its flushSync calls start. Inside a delivery only `run` resets it; a stop outside one resets it after the task (microtask). */
  const changesRef = React.useRef(0);
  /** True while an observer delivery runs: the layout effects its flushSync commits run share the delivery's budget. */
  const deliveryRef = React.useRef(false);
  const endChain = (): void => { chainRef.current = []; growRef.current = 0; };
  const genRef = React.useRef(st.generation);
  genRef.current = st.generation;
  /** P3b, the memory ACROSS deliveries (cleared by a release: user input, a window size, list length or re-rank change; P3c: its detection
   *  part also after QUIET_MS without a K change): `seen` every measured state in order, `left` the states K moved away from at the start of a
   *  chain from a rested count (with their place in `seen`), `held` a settled loop's states. */
  const loopRef = React.useRef<Loop>(newLoop(""));
  /** True once K has rested (the first guess of 3 is not a rest). */
  const restedRef = React.useRef(false);
  /** When K last changed (ms, nowMs). */
  const lastChangeRef = React.useRef(-Infinity);

  // ---- K (U-04): the next K for the side list as it is drawn now, or null when it is right (the rule and its proofs: the header) ----
  const nextK = React.useCallback((): number | null => {
    const list = sideListRef.current;
    if (list === null) return null;
    const page = list.closest(".ts-watch__page");
    const info = page === null ? null : page.querySelector(".ts-watch__info");
    if (info === null) return null;
    // the details are not drawn (full screen): every rectangle is 0, so keep K for the return
    if (info.getClientRects().length === 0) return null;
    // the shell gives another c (a window resize, a scene of another shape): adopt it first, keeping K rows; the next measure works in it
    if (ctxColsRef.current !== colsRef.current) return kRef.current;
    // W-10: the edge the rows must reach: the details' bottom in the side form (U-04)
    const fm = formRef.current;
    const edge = info.getBoundingClientRect().bottom;
    const end = edge - 0.01;
    const ld = leadRef.current;
    const kids = ld.spanned ? Array.from(list.children).slice(1) : list.children; // a spanning lead is not a row of its own
    const n = kids.length;
    if (n === 0) return null;
    const tot = totalRef.current + ld.used; // the places of the whole list
    const c = colsRef.current;
    const width = page === null ? 0 : (page as HTMLElement).clientWidth;
    const top0 = kids[0].getBoundingClientRect().top;
    const b: number[] = [];
    for (let i = 0; i < n; i++) b.push(kids[i].getBoundingClientRect().bottom);
    // ROWS: R rows drawn (the last one may be short only when it holds the list's end); a row's bottom is its lowest card's (cards of one row
    // may differ in height); totRows rows hold the whole list
    const tops: number[] = [];
    if (ld.spanned) for (let i = 0; i < n; i++) { const y = Math.round(kids[i].getBoundingClientRect().top); if (!tops.some((v) => Math.abs(v - y) < 3)) tops.push(y); }
    const R = ld.spanned ? tops.length : Math.ceil(n / c);
    const rb: number[] = [];
    if (ld.spanned) for (const y of tops) { let m = 0; for (let i = 0; i < n; i++) if (Math.abs(kids[i].getBoundingClientRect().top - y) < 3 && b[i] > m) m = b[i]; rb.push(m); }
    else for (let r = 0; r < R; r++) {
      let m = b[r * c];
      for (let i = r * c + 1; i < Math.min(n, r * c + c); i++) if (b[i] > m) m = b[i];
      rb.push(m);
    }
    const totRows = Math.ceil(tot / c);
    // the whole measured state, relative to the column's top (a scroll moves every rectangle alike and changes nothing here)
    const state = R + "|" + c + "|" + fm + "|" + n + "|" + tot + "|" + width + "|" + px(end - top0) + "|" + b.map((v) => px(v - top0)).join(",");
    // P3b: the loop memory is per (list length, window size, list generation, columns, form); a change of any of them is a release
    const at0 = nowMs();
    const release = tot + "|" + window.innerWidth + "|" + window.innerHeight + "|" + genRef.current + "|" + c + "|" + fm;
    if (loopRef.current.release !== release) loopRef.current = newLoop(release);
    // P3c QUIET: a measurement more than QUIET_MS after K last changed is not a reaction to K: the detection memory goes (a settled
    // loop's hold stays; it ends as in P4)
    if (at0 - lastChangeRef.current > QUIET_MS || loopRef.current.seen.length >= LOOP_MEMORY) {
      loopRef.current = { ...newLoop(release), held: loopRef.current.held };
    }
    const mem = loopRef.current;
    const stay = (): null => { restedRef.current = true; return null; };
    const change = (v: number): number => { lastChangeRef.current = at0; return v; };
    if (mem.held !== null) {
      if (mem.held.has(state)) return stay(); // a settled loop's state: K stays (P3b)
      mem.held = null; // a state the loop never produced is a real change: find K again (P4); the memory is kept
    }
    if (mem.seen[mem.seen.length - 1] !== state) mem.seen.push(state);
    const held = heldRef.current;
    if (held !== null) {
      if (held.has(state)) return stay(); // a settled cycle's state: K stays (P3a)
      heldRef.current = null; // anything else is a real change: find K again (P4)
      endChain();
    }
    // a move that starts a chain from a count K rested in (not the first guess, not a step inside a chain): checked for a loop (P3b)
    const fromRest = chainRef.current.length === 0 && restedRef.current;
    let t = -1;
    for (let r = 0; r < R; r++) if (rb[r] >= end) { t = r + 1; break; }
    if (t < 0 && n >= (ld.spanned ? totalRef.current : tot)) t = R;
    if (t < 0) {
      const pitch = R >= 2 ? (rb[R - 1] - rb[0]) / (R - 1) : rb[0] - top0;
      const need = pitch > 0 ? Math.ceil((end - rb[R - 1]) / pitch) : R;
      const add = Math.max(1, need, growRef.current * 2);
      t = Math.min(totRows, R + add);
    }
    if (ld.used > 0) t = Math.max(t, Math.min(ld.minRows, totRows)); // the lead's rows are always beside the video
    if (t === R) {
      endChain();
      restedRef.current = true;
      return kRef.current === R ? null : R; // rest; K brought back to the drawn rows when the list shrank under it (no visible change)
    }
    const chain = chainRef.current;
    const at = chain.findIndex((d) => d.k === t && d.total === tot && d.cols === c);
    if (at >= 0) {
      // a cycle (P3): settle on its smallest K and hold its states
      const cycle = chain.slice(at);
      const states = new Set<string>(cycle.map((d) => d.state));
      states.add(state);
      let s = R;
      for (const d of cycle) s = Math.min(s, d.k);
      heldRef.current = states;
      endChain();
      return s === R ? stay() : change(s);
    }
    if (fromRest) {
      // P3b: leaving a state K already left (from a rest) since the memory began is a loop: settle on the smallest count left since then
      const j = mem.left.findIndex((d) => d.state === state);
      if (j >= 0) {
        let s = R;
        for (let i = j; i < mem.left.length; i++) s = Math.min(s, mem.left[i].k);
        const hold = new Set<string>(mem.seen.slice(mem.left[j].at));
        hold.add(state);
        mem.held = hold;
        endChain();
        return s === R ? stay() : change(s);
      }
      mem.left.push({ k: R, state, at: mem.seen.length - 1 });
    }
    chain.push({ k: R, total: tot, cols: c, state });
    growRef.current = t > R ? t - R : 0;
    return change(t);
  }, []);
  React.useLayoutEffect(() => {
    if (!splitOn || !hasCards) return;
    const nk = nextK();
    if (nk === null) { if (!deliveryRef.current) changesRef.current = 0; return; }
    if (changesRef.current >= MAX_CHANGES) {
      // safety stop: no more K changes in this task; the budget comes back after it (or at the next delivery)
      endChain();
      if (!deliveryRef.current) queueMicrotask(() => { if (!deliveryRef.current) changesRef.current = 0; });
      return;
    }
    changesRef.current += 1;
    setK(nk);
  });
  React.useLayoutEffect(() => {
    const list = sideListRef.current;
    if (!splitOn || list === null || typeof ResizeObserver === "undefined") return undefined;
    const page = list.closest(".ts-watch__page");
    const info = page === null ? null : page.querySelector(".ts-watch__info");
    // one delivery = one budget of MAX_CHANGES, shared with the layout effects of the commits flushSync starts (they count, never reset)
    const run = (): void => {
      deliveryRef.current = true;
      changesRef.current = 0;
      try {
        while (changesRef.current < MAX_CHANGES) {
          const nk = nextK();
          if (nk === null) return;
          changesRef.current += 1;
          ReactDOM.flushSync(() => setK(nk));
        }
        endChain(); // safety stop reached: K rests until the next delivery
      } finally {
        deliveryRef.current = false;
        changesRef.current = 0;
      }
    };
    const ro = new ResizeObserver(() => { try { run(); } catch { /* a render in progress: the next commit's effect measures */ } });
    ro.observe(list);
    if (info !== null) { ro.observe(info); if (info.parentElement !== null) ro.observe(info.parentElement); }
    // P3b release by the user: a press, a key or a touch can open Show more, change the text size or anything else; it ends a settled
    // loop and clears the memory (a wheel or a pointer move changes no size, so it does not). When a loop was HELD, K may differ from the
    // exact count, so the release asks for ONE measure in the next frame (R3-1), with an observer delivery's budget (run); at most one is
    // pending however many inputs arrive. Without a hold K already rests on the exact count (P1), so nothing is scheduled (no work per key).
    // In full screen the measure changes nothing (nextK returns null while the details are not drawn).
    let frame: number | null = null;
    const raf = typeof window.requestAnimationFrame === "function";
    const measure = (): void => { frame = null; try { run(); } catch { /* a render in progress: the next commit's effect measures */ } };
    const release = (): void => {
      const wasHeld = loopRef.current.held !== null;
      loopRef.current = newLoop("");
      if (!wasHeld || frame !== null) return;
      frame = raf ? window.requestAnimationFrame(measure) : window.setTimeout(measure, 16);
    };
    const opts: AddEventListenerOptions = { capture: true, passive: true };
    for (const type of RELEASE_EVENTS) window.addEventListener(type, release, opts);
    return () => {
      ro.disconnect();
      for (const type of RELEASE_EVENTS) window.removeEventListener(type, release, opts);
      if (frame !== null) { if (raf) window.cancelAnimationFrame(frame); else window.clearTimeout(frame); frame = null; }
    };
  }, [splitOn, hasCards, nextK]);

  // ---- the cross-fade: the previous commit's cards stay on top for 250 ms, fading out ----
  const lastRef = React.useRef<UpNextState>(st);
  const [ghost, setGhost] = React.useState<UpNextState | null>(null);
  React.useLayoutEffect(() => {
    if (props.lead === undefined && st.generation !== lastRef.current.generation && lastRef.current.items.length > 0) {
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
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) feed.nearEnd(); }, { rootMargin: "0px 0px " + Math.max(LOAD_AHEAD_PX, Math.round(window.innerHeight * LOAD_AHEAD_SCREENS)) + "px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [feed, st.items.length, st.loadingMore, st.moreFailed, hasCards, contCount > 0]);

  const listClass = "ts-upnext__list" + (lead !== undefined || (!firstAppearance && st.generation === mountGen.current) ? " is-still" : "");
  const swap = st.generation % 2 === 0 ? "a" : "b";
  const leadEl = lead === undefined ? null : (
    <div key="lead" className="ts-pa__lead" style={lead.full === true ? { gridColumn: "1 / -1" } : spanned ? { gridRow: "span " + lead.span } : undefined}>{lead.node}</div>
  );
  // With a lead the status lines stand in the same grid as the cards, so the lead stays mounted when the cards land.
  const withLead = (status: React.ReactElement): React.ReactElement => (lead === undefined ? status : (
    <div className="ts-upnext" data-testid="watch-upnext-list" data-generation={st.generation}>
      <div ref={sideListRef} className={listClass} data-swap={swap}>{leadEl}{status}</div>
    </div>
  ));
  if (!hasCards) {
    if (st.failed) {
      return withLead(
        <div data-testid="watch-upnext-failed">
          <QuietLine text={text("playerUpNextFailed")} action={{ text: text("playerRetry"), onPress: () => feed.retry() }} />
        </div>,
      );
    }
    if (st.loading || !st.started) return withLead(<SkeletonCards />);
    // Read and nothing came back: the app's empty line (playerUpNextNone), the same one the slot draws without children.
    return withLead(<p className="ts-watch-upnext__empty" data-testid="watch-upnext-empty">{resolveText(text("playerUpNextNone"))}</p>);
  }
  const ghostTotal = ghost !== null ? ghost.items.length + ghost.gap : 0;
  const slotProps = { hrefOf, onPick, onOpenPerformer };
  // the loading row, the failed row and the next-page trigger: after the last entry (the continuation's end when there is one)
  const endRows = (
    <React.Fragment>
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
    </React.Fragment>
  );
  return (
    <div className="ts-upnext" data-testid="watch-upnext-list" data-generation={st.generation}>
      <div ref={sideListRef} className={listClass} data-swap={swap}>
        {leadEl}
        <CardSlots st={st} ghost={false} from={0} to={sideEnd} {...slotProps} />
      </div>
      {ghost !== null ? (
        <div className="ts-upnext__list ts-upnext__ghost" aria-hidden="true" data-testid="watch-upnext-ghost">
          <CardSlots st={ghost} ghost={true} from={0} to={splitOn ? sideEnd : ghostTotal} {...slotProps} />
        </div>
      ) : null}
      {contCount > 0 && hostEl !== null ? null : endRows}
      {contCount > 0 && hostEl !== null ? ReactDOM.createPortal(
        <div className="ts-upnext__contwrap" data-testid="watch-upnext-cont-list">
          <div className={listClass + " ts-upnext__list--cont"} data-swap={swap}>
            <CardSlots st={st} ghost={false} from={sideEnd} to={total} {...slotProps} />
          </div>
          {ghost !== null && ghostTotal > sideEnd ? (
            <div className="ts-upnext__list ts-upnext__list--cont ts-upnext__ghost" aria-hidden="true">
              <CardSlots st={ghost} ghost={true} from={sideEnd} to={ghostTotal} {...slotProps} />
            </div>
          ) : null}
          {endRows}
        </div>,
        hostEl,
      ) : null}
    </div>
  );
}
