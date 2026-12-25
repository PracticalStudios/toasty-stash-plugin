/**
 * FEED PAGER, groups P1 and P2 (rows G-FEED-001, 002, 004 desktop form, 007, 009; app: features/feed/ui/feed_play.dart and
 * features/player/ui/player_screen_pager.dart). Address: /plugins/toasty/feed/play/:sceneId (TOASTY_ROUTES.feedPlay).
 *
 * THE LAYER: a full-window, black layer (`position: fixed; inset: 0`, above our navigation strip and side panel, below Stash's own
 * windows and our toasts) that covers the page and its navigation, as the app's full-screen player covers its chrome (the app hides
 * every bar in full screen). It is the screen of its own route, so the Feed unmounts behind it; the Feed's place is kept in the
 * stores the Feed already has and is NOT rewritten by the pager: Back returns to the card the pager was opened from.
 *
 * THE PICK (D194, feed_pager_up_next.dart): the videos after the opened one are the pager's OWN For you pick (consumer "pager", a new
 * seed per opened card, scenes only, never the opened scene nor what the Feed shows or has shown; rules in ./pick.ts), NOT the Feed's
 * list. Next / Previous: the mouse wheel (one video per gesture, the Reels' wheel rule: 450 ms lock, 10 px), Arrow Down / Up,
 * Page Down / Up, and the rail's buttons. The address follows the video shown (replace, not push: one Back leaves the pager). Fewer
 * than 5 videos ahead asks the pick for its next page.
 * The video itself is the watch page's shared stage and controls layer (src/watch), one video at a time.
 */
import * as React from "react";
import { useHistory, useLocation } from "react-router-dom";
import type { FeedItem } from "../core/api";
import { feedPostOfScene } from "../core/api";
import type { SceneDetailFields } from "../core/contract";
import { ScreenFrame } from "../shell/ScreenFrame";
import { ensureScreensStylesheet } from "../shell/screenServices";
import { matchRoute } from "../shell/routes";
import { TOASTY_ROUTES } from "../shell/routeTable";
import { feedPlayHref, routerPathOf, WATCH_POSTER_STATE } from "../watch/address";
import { watchServices } from "../watch/services";
import { useWatchTextFlash } from "../watch/TextFlash";
import { resolveText, text } from "../ui/text";
import type { FeedViewState } from "../feed/api";
import { playableSceneOf } from "../player/streams";
import { currentFeedPagerSource, ensureFeedPagerSource, noteFeedPagerLeft, PAGER_FROM_FEED_STATE, PAGER_FROM_POINT_STATE } from "../feed/pagerBridge";
import type { FeedPagerSource } from "../feed/pagerBridge";
import { createWheelPaging } from "../reels/landing";
import { createDetailCache } from "./details";
import { pagerEntriesOf } from "./list";
import type { PagerEntry } from "./list";
import {
  pagerAvoidKeys, pagerPageRequest, pagerWalkAbsorb, pagerWalkAsked, pagerWalkHasNext, pagerWalkHasPrevious, pagerWalkNeighbours,
  pagerWalkNext, pagerWalkPrevious, pagerWalkStart, pagerWalkWantsMore,
} from "./pick";
import type { PagerWalk } from "./pick";
import { pagerKeyAction, PAGER_KEY_REPEAT_MS } from "./keys";
import { PagerVideo, canPlayType } from "./Video";
import { SlidePage } from "./Slide";
import { ScreenToast } from "../shell/ScreenToast";
import { PAGER_WARM_DELAY_MS, PAGER_WARM_SLOTS, warmUrlOf, warmVideo } from "./warm";
import type { PagerNav } from "./Chrome";

ensureScreensStylesheet();

type PagerLocationState = {
  [WATCH_POSTER_STATE]?: string; [PAGER_FROM_FEED_STATE]?: boolean; [PAGER_FROM_POINT_STATE]?: { x: number; y: number };
} | undefined;

/** The open and the close motion's length (app: StashTokens.durOpenFullscreen, 100 ms; token --ts-dur-open-fullscreen). */
const PAGER_OPEN_MS = 100;
/** How many pages in a row may come back with every card left out (hidden) before the pick is taken as ended. */
const EMPTY_RUN_MAX = 5;

function reducedMotion(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Windows and menus that own the keys while they are open (the Reels' layer rule, src/reels/Pager.tsx). */
const LAYER_SELECTOR = ".ts-sheet, .ts-window, .ts-menu, .ts-dialog, [role='dialog'], [role='menu'], [role='listbox']";
const TEXT_SELECTOR = "input:not([type='range']), textarea, select, [contenteditable=''], [contenteditable='true']";
const SLIDER_SELECTOR = "[role='slider'], input[type='range']";

function useFeedView(src: FeedPagerSource | null): FeedViewState | null {
  const [view, setView] = React.useState<FeedViewState | null>(() => (src !== null ? src.controller.view() : null));
  React.useEffect(() => {
    if (src === null) return undefined;
    setView(src.controller.view());
    return src.controller.subscribe(setView);
  }, [src]);
  return view;
}

function titleOfItem(item: FeedItem): string {
  if (item.scene !== null) {
    const t = item.scene.title;
    if (t !== null && t !== "") return t;
    return item.scene.files.length > 0 ? item.scene.files[0].basename : item.post.title;
  }
  return item.post.title;
}

/** One page of the slide: a video of the pager, and whether it is at rest, coming in or going out (./Slide.tsx). */
interface PagePlace { readonly uid: number; readonly id: string; readonly poster: string | null; readonly title: string; readonly mode: "initial" | "enter" | "leave"; readonly dir: 1 | -1 }

function FeedPagerLayer(props: { readonly sceneId: string; readonly poster: string | null; readonly fromFeed: boolean }): React.ReactElement {
  const { sceneId } = props;
  const router = useHistory();
  const location = useLocation<PagerLocationState>();
  const w = React.useMemo(() => watchServices(), []);
  const details = React.useMemo(() => createDetailCache<SceneDetailFields>((id) => w.services.stash.sceneDetail(id)), [w]);

  // ---- the Feed's session: registered when the Feed screen was shown; else made now (a direct load of this address) ----
  const [src, setSrc] = React.useState<FeedPagerSource | null>(() => currentFeedPagerSource());
  React.useEffect(() => {
    if (src !== null) { src.startOnce(); return undefined; }
    let gone = false;
    void ensureFeedPagerSource().then((s) => { if (!gone) setSrc(s); }, () => undefined);
    return () => { gone = true; };
  }, [src]);
  const view = useFeedView(src);
  const stateRef = React.useRef(location.state);
  stateRef.current = location.state;
  const srcRef = React.useRef(src);
  srcRef.current = src;
  const fromFeedRef = React.useRef(props.fromFeed);
  fromFeedRef.current = props.fromFeed;
  const viewRef = React.useRef(view);
  viewRef.current = view;

  // ---- THE PICK: the pager's own walk (never the Feed's list; ./pick.ts holds the rules) ----
  // The opened card's entry when the Feed's session already holds it (a click from a Feed card); unknown on a direct load.
  const openedEntry = (v: FeedViewState | null): PagerEntry | null => {
    if (v === null) return null;
    const it = v.items.find((i) => i.post.type === "scene" && i.post.id === sceneId);
    return it === undefined ? null : pagerEntriesOf([it], new Set<string>())[0] ?? null;
  };
  const [walk, setWalk] = React.useState<PagerWalk>(() => pagerWalkStart(sceneId, openedEntry(view)));
  const walkRef = React.useRef(walk);
  const commit = React.useCallback((w: PagerWalk): void => { walkRef.current = w; setWalk(w); }, []);
  const [pick, setPick] = React.useState<"loading" | "ready" | "failed">("loading");
  const readingRef = React.useRef(false);
  const goneRef = React.useRef(false);
  const wantNextRef = React.useRef(false);
  // G7: a Next pressed while the next videos are still being read is remembered (wantNextRef) and acted on when they arrive; the rail's Next shows the busy ring meanwhile.
  const [waitingNext, setWaitingNext] = React.useState(false);
  const setWant = React.useCallback((v: boolean): void => { wantNextRef.current = v; setWaitingNext(v); }, []);
  /** Pages in a row whose cards were all left out (hidden); see readMore. */
  const emptyRunRef = React.useRef(0);
  const readMoreRef = React.useRef<() => void>(() => undefined);
  const stepRef = React.useRef<(dir: "next" | "previous") => boolean>(() => false);
  const { flash: endFlash, flashText } = useWatchTextFlash();
  const flashRef = React.useRef(flashText);
  flashRef.current = flashText;
  React.useEffect(() => () => { goneRef.current = true; }, []);
  // The saved state (Never show, hidden) arriving after the next videos were picked without it: those videos leave the queue (the video on screen stays).
  React.useEffect(() => {
    const off = src?.forYou.subscribeBlocked?.((keys) => {
      const ids = new Set<string>();
      for (const k of keys) if (k.startsWith("scene-")) ids.add(k.substring(6));
      const w = walkRef.current;
      if (ids.size === 0 || !w.queue.some((e) => ids.has(e.id))) return;
      commit({ ...w, queue: w.queue.filter((e) => !ids.has(e.id)) });
    });
    return () => { off?.(); };
  }, [commit, src]); // src: a direct load sets it after the mount

  const readMore = React.useCallback((): void => {
    const s = srcRef.current;
    if (s === null || readingRef.current || walkRef.current.exhausted) return;
    readingRef.current = true;
    setPick("loading");
    const w0 = walkRef.current;
    const req = pagerPageRequest(w0);
    // At the open: never the Feed's cards or shown history, never the opened scene (feed_pager_up_next.dart:114-115).
    if (req.restart) s.forYou.avoid("pager", pagerAvoidKeys(s.controller.shownKeys(), w0.currentId));
    commit(pagerWalkAsked(w0));
    void s.forYou.next("pager", req).then((r) => {
      readingRef.current = false;
      if (goneRef.current) return;
      if (!r.ok) {
        setWant(false); // a failed read ends the wait for "Next" (F9): a page that lands later must not move the user on its own
        emptyRunRef.current = 0; // and the run of all-hidden pages (F10)
        if (req.restart) commit({ ...walkRef.current, started: false }); // the first read is asked again (a new seed)
        setPick("failed");
        return;
      }
      const hidden = viewRef.current !== null ? viewRef.current.hidden : new Set<string>();
      const entries = pagerEntriesOf(r.value, hidden);
      // Only an EMPTY ANSWER ends the pick. A page whose cards were all left out here (hidden by the reader) is asked past: the
      // next page is read at once, at most EMPTY_RUN_MAX times in a row (then the pick ends, so a library of hidden cards cannot loop).
      if (entries.length === 0 && r.value.length > 0 && emptyRunRef.current < EMPTY_RUN_MAX) {
        emptyRunRef.current += 1;
        readMoreRef.current();
        return;
      }
      emptyRunRef.current = 0;
      commit(pagerWalkAbsorb(walkRef.current, entries));
      setPick("ready");
      if (wantNextRef.current) { setWant(false); stepRef.current("next"); }
    });
  }, [commit, setWant]);
  readMoreRef.current = readMore;

  // The first read: once the Feed's session is up (a direct load waits for it, at most 3 s, so the avoid list is the Feed's).
  const feedPhase = view !== null ? view.phase : "idle";
  const feedUp = feedPhase === "ready" || feedPhase === "empty" || feedPhase === "error";
  const [waited, setWaited] = React.useState(false);
  React.useEffect(() => {
    const t = window.setTimeout(() => setWaited(true), 3000);
    return () => window.clearTimeout(t);
  }, []);
  React.useEffect(() => {
    if (src !== null && (feedUp || waited) && !walkRef.current.started) readMore();
  }, [src, feedUp, waited, readMore]);
  // Fewer than PAGER_LOW_WATER videos ahead: the next page (up_next_feed.dart:611, :771).
  React.useEffect(() => {
    if (walk.started && pick === "ready" && pagerWalkWantsMore(walk)) readMore();
  }, [walk, pick, readMore]);

  // A direct load: the Feed's session does not hold the opened card, so its entry is made from the scene's own read (the same cache the video
  // uses: no second request). It gives the title and the picture while the video loads (F7) and the like (F11).
  const [own, setOwn] = React.useState<PagerEntry | null>(null);
  React.useEffect(() => {
    let gone = false;
    setOwn(null);
    void details.get(sceneId).then((r) => {
      if (gone || !r.ok || r.value === null) return;
      const post = feedPostOfScene(r.value);
      setOwn({ id: post.id, key: post.key, poster: r.value.paths.screenshot, item: { post, scene: r.value, gallery: null } });
    });
    return () => { gone = true; };
  }, [sceneId, details]);
  const current: PagerEntry | null = walk.known.get(sceneId) ?? openedEntry(view) ?? (own !== null && own.id === sceneId ? own : null);

  // ---- paging ----
  const moveTo = React.useCallback((id: string, poster: string | null): void => {
    const st: Record<string, unknown> = { ...(stateRef.current ?? {}) };
    if (poster !== null) st[WATCH_POSTER_STATE] = poster; else delete st[WATCH_POSTER_STATE];
    router.replace(routerPathOf(feedPlayHref(id)), st);
  }, [router]);
  // The direction of the move being made, read once by the render that shows the new video (the page slide, ./Slide.tsx); null = no slide (Back, a pasted address).
  const slideDirRef = React.useRef<{ readonly dir: 1 | -1; readonly id: string } | null>(null);
  const step = React.useCallback((dir: "next" | "previous"): boolean => {
    if (dir === "previous") {
      setWant(false); // Previous is a later choice than a Next that is still waiting for its page (F9)
      const r = pagerWalkPrevious(walkRef.current);
      if (r.to === null) return false; // the opened video: nothing before it (up_next_feed.dart:186)
      commit(r.walk);
      const e = r.walk.known.get(r.to);
      slideDirRef.current = { dir: -1, id: r.to };
      moveTo(r.to, e !== undefined ? e.poster : null);
      return true; // Previous does not count as shown in the Feed (up_next_feed.dart:529-561 has no `shown` call)
    }
    const r = pagerWalkNext(walkRef.current);
    if (r.to === null) {
      // Nothing ahead yet: the pick may still bring more (a page in flight, or a failed one read again); truly exhausted: the line
      // "No more results" (the app's own end-of-feed words, feedEnd) is flashed, the desktop answer where a finger gets a give-way (F5).
      if (!walkRef.current.exhausted) { setWant(true); if (!readingRef.current) readMore(); }
      else flashRef.current(text("feedEnd"));
      return false;
    }
    commit(r.walk);
    slideDirRef.current = { dir: 1, id: r.to.id };
    moveTo(r.to.id, r.to.poster);
    if (srcRef.current !== null) srcRef.current.controller.pagerShown(r.to.key); // a moved-to video counts as shown in the Feed (up_next_feed.dart:608)
    return true;
  }, [moveTo, commit, readMore]);
  stepRef.current = step;
  // The open motion (app: PageOpenStyle.pop, 100 ms, the page fades in and scales from 0.96 about the tapped card; "close runs the same
  // motion back", reduced motion = instant): on for a pager the Feed opened; the close control and Escape run it back before leaving.
  // The browser's own Back leaves at once (the page is gone before a script can run).
  const [opens] = React.useState(() => props.fromFeed && !reducedMotion());
  const [leaving, setLeaving] = React.useState(false);
  const leaveTimer = React.useRef<number | null>(null);
  React.useEffect(() => () => { if (leaveTimer.current !== null) window.clearTimeout(leaveTimer.current); }, []);
  const close = React.useCallback((): void => {
    const go = (): void => {
      if (fromFeedRef.current) router.goBack();
      else router.replace(TOASTY_ROUTES.feed.path);
    };
    if (leaveTimer.current !== null) return;
    if (fromFeedRef.current && !reducedMotion()) {
      setLeaving(true);
      leaveTimer.current = window.setTimeout(go, PAGER_OPEN_MS);
    } else go();
  }, [router]);

  // ---- BACK: nothing is written to the Feed's place here. The pager's later videos are not Feed cards; the Feed keeps the place it
  // saved when it was left (the card the pager was opened from), as the app's Feed stays below its player (feed_play.dart:2-3). ----

  // ---- the next and the previous video are read ahead: their details and pictures at once, the start of the file once the shown video had
  // PAGER_WARM_DELAY_MS to start (app: the warm neighbours, at most 2); stopped when the pager moves on or closes ----
  const neighbourIds = pagerWalkNeighbours(walk).map((e) => e.id).join(",");
  React.useEffect(() => {
    const near = pagerWalkNeighbours(walkRef.current).slice(0, PAGER_WARM_SLOTS);
    let cancelled = false;
    const stops: Array<() => void> = [];
    for (const e of near) {
      details.warm(e.id);
      const url = w.services.stash.mediaUrl(e.poster);
      if (url !== null && typeof Image !== "undefined") { try { new Image().src = url; } catch { /* a picture that cannot be read ahead */ } }
    }
    const timer = window.setTimeout(() => {
      for (const e of near) {
        void details.get(e.id).then((r) => {
          if (cancelled || !r.ok || r.value === null) return;
          const u = warmUrlOf(playableSceneOf(r.value, canPlayType, w.services.stash.mediaUrl));
          if (u !== null) stops.push(warmVideo(u));
        });
      }
    }, PAGER_WARM_DELAY_MS);
    return () => { cancelled = true; window.clearTimeout(timer); stops.forEach((f) => f()); };
  }, [neighbourIds, details, w]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- the wheel: one video per gesture (a native listener, not passive, so the page never scrolls under the layer) ----
  const rootRef = React.useRef<HTMLDivElement>(null);
  // Keyboard focus goes into the layer when it opens (F6); the Feed gives it back to the opened card on return (src/feed/index.tsx).
  React.useEffect(() => { if (rootRef.current !== null) rootRef.current.focus({ preventScroll: true }); }, []);
  React.useEffect(() => {
    const el = rootRef.current;
    if (el === null) return undefined;
    const wheel = createWheelPaging();
    const onWheel = (e: WheelEvent): void => {
      const t = e.target as Element | null;
      if (t !== null && t.closest && t.closest(LAYER_SELECTOR) !== null) return; // a window scrolls itself
      const d = wheel.decide(e, false);
      if (d === "pass") return;
      e.preventDefault();
      if (d === "next" || d === "previous") step(d);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [step]);

  // ---- the keys: a capture listener on the window, so Arrow Up / Down page here and never reach the controls layer's volume keys ----
  React.useEffect(() => {
    let lastMoveAt = -Infinity;
    const onKey = (e: KeyboardEvent): void => {
      const t = e.target as Element | null;
      if (t !== null && t.closest && t.closest(LAYER_SELECTOR) !== null) return;
      const a = pagerKeyAction({
        key: e.key, ctrlKey: e.ctrlKey, altKey: e.altKey, metaKey: e.metaKey, shiftKey: e.shiftKey,
        editable: t !== null && t.closest ? t.closest(TEXT_SELECTOR) !== null : false,
        slider: t !== null && t.closest ? t.closest(SLIDER_SELECTOR) !== null : false,
      });
      if (a === null) return;
      e.preventDefault();
      e.stopPropagation();
      // Escape in the browser's full screen only leaves full screen (a browser that hands the key to the page too must not also close the pager).
      if (a === "close" && document.fullscreenElement !== null && document.fullscreenElement !== undefined) { try { void document.exitFullscreen(); } catch { /* none */ } return; }
      if (a === "close") { close(); return; }
      const now = typeof performance !== "undefined" ? performance.now() : Date.now();
      if (e.repeat && now - lastMoveAt < PAGER_KEY_REPEAT_MS) return;
      if (step(a)) lastMoveAt = now;
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [step, close]);

  // G4 / C1: only the first video of a visit shows the controls on open (a Next does not re-show them: the app's pager does not)
  const firstId = React.useRef(sceneId);
  const firstLeft = React.useRef(false);
  if (sceneId !== firstId.current) firstLeft.current = true;
  const showOnOpen = !firstLeft.current;
  React.useEffect(() => () => noteFeedPagerLeft(), []);
  const nav: PagerNav = {
    waitingNext,
    hasPrevious: pagerWalkHasPrevious(walk),
    hasNext: pagerWalkHasNext(walk),
    onPrevious: () => { step("previous"); },
    onNext: () => { step("next"); },
    onClose: close,
    like: current !== null && src !== null && view !== null
      ? { liked: view.liked.has(current.key), onToggle: () => src.actions.toggleLike(current.item, null) }
      : null,
  };
  const poster = current !== null ? current.poster : props.poster;
  const from = location.state !== undefined && location.state !== null ? location.state[PAGER_FROM_POINT_STATE] : undefined;
  const originStyle: React.CSSProperties | undefined = from !== undefined && Number.isFinite(from.x) && Number.isFinite(from.y)
    ? { transformOrigin: from.x + "px " + from.y + "px" } : undefined;
  // ---- the page slide (./Slide.tsx): a move to another video keeps the old page for the slide and brings the new one in; at most two pages ----
  const title = current !== null ? titleOfItem(current.item) : "";
  const [pages, setPages] = React.useState<PagePlace[]>(() => [{ uid: 0, id: sceneId, poster: props.poster, title: "", mode: "initial", dir: 1 }]);
  const uidRef = React.useRef(1);
  const top = pages[pages.length - 1];
  if (top.id !== sceneId) {
    const asked = slideDirRef.current;
    slideDirRef.current = null;
    const dir = asked !== null && asked.id === sceneId ? asked.dir : null;
    const slide = dir !== null && !reducedMotion();
    const made: PagePlace = { uid: uidRef.current++, id: sceneId, poster, title, mode: slide ? "enter" : "initial", dir: dir ?? 1 };
    setPages(slide ? [...pages.filter((p) => p.mode !== "leave").map((p) => (p === top ? { ...p, mode: "leave" as const, dir: made.dir } : p)), made] : [made]);
  }
  // What a page was last given (a page that leaves keeps exactly that: a changed picture address would make its video load again).
  const shownProps = React.useRef(new Map<number, { poster: string | null; title: string }>());
  const shown = (p: PagePlace): { poster: string | null; title: string } => {
    if (!shownProps.current.has(p.uid)) shownProps.current.set(p.uid, p.id === sceneId ? { poster, title } : { poster: p.poster, title: p.title });
    else if (p.mode !== "leave" && p.id === sceneId) shownProps.current.set(p.uid, { poster, title });
    return shownProps.current.get(p.uid) as { poster: string | null; title: string };
  };
  // What nav a page was last given while it was the current one (a page that leaves keeps exactly that: its Like state and its Previous / Next do not follow the new video).
  const shownNav = React.useRef(new Map<number, PagerNav>());
  const navOf = (p: PagePlace): PagerNav => {
    if (p.mode === "leave") { const kept = shownNav.current.get(p.uid); if (kept !== undefined) return kept; }
    else if (p.id === sceneId) shownNav.current.set(p.uid, nav);
    return shownNav.current.get(p.uid) ?? nav;
  };
  const dropPage = React.useCallback((uid: number): void => setPages((ps) => {
    shownProps.current.delete(uid);
    shownNav.current.delete(uid);
    return ps.some((p) => p.uid === uid && p.mode === "leave") ? ps.filter((p) => p.uid !== uid) : ps;
  }), []);
  return (
    <div ref={rootRef} className={"ts-feedplay__layer" + (opens ? " is-opening" : "") + (leaving ? " is-leaving" : "")} style={originStyle}
      tabIndex={-1} data-testid="feedplay" data-component="C-FEED-PAGER" data-scene={sceneId}
      data-position={String(walk.history.length)} data-ahead={String(walk.queue.length)}
      data-pick={walk.exhausted && walk.queue.length === 0 ? "exhausted" : pick}>
      {pages.map((p) => (
        <SlidePage key={p.uid} mode={p.mode} dir={p.dir} onLeft={() => dropPage(p.uid)}>
          <PagerVideo sceneId={p.id} posterFromCard={shown(p).poster} fallbackTitle={shown(p).title} w={w} details={details} nav={navOf(p)} showOnOpen={p.mode === "leave" ? false : showOnOpen} frozen={p.mode === "leave"} />
        </SlidePage>
      ))}
      <div className={"ts-wc__tf ts-feedplay__endflash" + (endFlash !== null ? " is-shown" : "")} role="status" aria-live="polite" data-testid="feedplay-flash">
        {endFlash !== null ? resolveText(endFlash.text) : ""}
      </div>
      {w.services.toasts !== undefined ? <ScreenToast host={w.services.toasts} /> : null}
    </div>
  );
}

export default function FeedPager(): React.ReactElement {
  const location = useLocation<PagerLocationState>();
  const route = matchRoute(location.pathname);
  const sceneId = route !== null && route.name === "feedPlay" ? route.params.sceneId : "";
  const st = location.state;
  const poster = st && typeof st[WATCH_POSTER_STATE] === "string" ? st[WATCH_POSTER_STATE] as string : null;
  const fromFeed = st !== undefined && st !== null && st[PAGER_FROM_FEED_STATE] === true;
  return (
    <ScreenFrame screen="feedPlay" className="ts-feedplay">
      {sceneId !== "" ? <FeedPagerLayer sceneId={sceneId} poster={poster} fromFeed={fromFeed} /> : null}
    </ScreenFrame>
  );
}
