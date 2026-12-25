/**
 * RL-16: the Reels screen, thin version (PLAN row RL-16). Glue only: the state machine (RL-01 controller.ts), the runtime
 * (RL-03 runtime.ts, source.ts) on the real player pool (PL-02) with the sound state and the play tracker (PL-03), the
 * pager (RL-04 Pager.tsx) with its rail (RL-04b), the reel page (RL-05), the chrome (RL-06), the gestures (RL-07), the
 * info row (RL-08), the scrub bar (RL-09), the sort window and state pages (RL-11) and the filter window as far as RL-12
 * built it, joined on the per-page-load objects of src/shell/screenServices.ts (data layer, store, shared likes, For you).
 *
 * Kept for the page load (the runtime's rule, RL-03 "Create the runtime ONCE per page load"): the controller, the scene
 * details, the pool, the sound state, the runtime and the pager link. So the list, sort, filter and place survive leaving
 * Reels for another page and coming Back (the machine's ReelsScreenEntered puts the pager on the kept reel).
 *
 * Joined later (RL-16L): the details panel (RL-10: the desktop form's panel on the column's inner side, the overlay in the phone form; the
 * Scene info button, the title's press and the I key toggle it) and the filter window's parts (RL-13 picker, RL-14 editors, RL-15 saved filters and playback).
 * Not here (other pieces): the full-screen pager opened from other screens (IN-01), Refresh (IN-04). "Save to" is on hold.
 *
 * Adapters (a piece lacks something; the smallest stand-in, listed in the hand-back):
 *  - The play sender (createPlayActivitySender), the play gate and the tracker factory are made here: screenServices()
 *    has no play sender (its file is another agent's today). The gate reads Stash's trackActivity only once a read of
 *    it succeeded (ScreenSettings.stashSettingsKnown), so a failed read never reports plays.
 *  - The scrub bar's live position source and marker names are read here from the pool's position events and the scene
 *    details cache (RL-09 asks the assembly for both).
 *  - The info row's sub-line (performer, studio, date joined by " · ", reels_screen_chrome.dart 412-418) is built here;
 *    the date is Stash's text as it is (no partial-date formatter is ported; Home shows it the same way).
 *  - The Filled / Fitted note's 1.1 s life (RL-05 / RL-06 notes) is timed here.
 *  - The filter window's name search (findNames) is FL-01's NameSource with sort "scenes_count" (props.ts ReelsFindNames).
 *  - (Motion round 1) The chrome fades as the app does: the title with its gradients (and the phone form's top row) fade while the bar is
 *    dragged or 2x runs, and the scrub bar with its times stays (each part carries its own fade).
 */
import * as React from "react";
import { useHistory } from "react-router-dom";
import type { SceneCardFields } from "../core/contract";
import type { PlayGate } from "../core/api";
import { createPlayActivitySender } from "../core/queries";
import { createNameSource } from "../filters/names";
import type { NameKind } from "../filters/api";
import { createReelsPlayerPool } from "../player/pool";
import { createQuietRetry } from "../player/retry";
import { bindUserGesture, createSoundState } from "../player/sound";
import { playableSceneOf } from "../player/streams";
import { createPlayTracker } from "../player/playTracker";
import type { ReelsPlayerPool, SoundState } from "../player/api";
import { stashHref } from "../home/itemOpen";
import { resolveText, text, webText } from "../ui/text";
import { skipToggleAfterUnlock } from "../ui/soundLevel";
import { useSaveSlot } from "../ui/useSaveSlot";
import type { NameSearch, ReelsDetailsProps, ReelsFindNames, Text } from "../ui/props";
import { ensureScreensStylesheet, screenServices } from "../shell/screenServices";
import type { ScreenServices } from "../shell/screenServices";
import { ScreenFrame } from "../shell/ScreenFrame";
import { ScreenToast } from "../shell/ScreenToast";
import { shellOverlayHistory } from "../shell/Drawer";
import type { ReelsController, ReelsDestination, ReelsInputAction, ReelsRuntime, ReelsSceneDetails, ReelsViewState,
  ReelsSortOption } from "./types";
import { createReelsController } from "./controller";
import { createReelsRuntime, createReelsSceneDetails } from "./runtime";
import { createReelsSource, reelsForYouScope } from "./source";
import { reelsChromeVisible, reelsFilterIsSaved, reelsInfoPanelOpen, reelsNarrows } from "./state";
import { REELS_PICK_FIELD, reelsMatchesOf, reelsPicksMatchOf, reelsPicksWithMatch } from "./picks";
import { REELS_OVERLAY_SORT_OPTIONS, reelsSortDirectionLabel, reelsSortIsSelected } from "./sort";
import { formatReelsTime, reelsProgressView } from "./progress";
import { reelsPartialDateText } from "./dateText";
import { PAGER_SLIDE_MS } from "./landing";
import { Pager, createReelsPagerLink } from "./Pager";
import type { ReelsPagerLink } from "./Pager";
import { Rail, RAIL_INFO_BUTTON_ID } from "./Rail";
import { useReelsAutoHide } from "./useReelsAutoHide";
import { ConnectedReelPage } from "./ReelPage";
import { ReelsChrome, ReelsNotices } from "./Chrome";
import { InfoRow } from "./InfoRow";
import { ScrubBar } from "./ScrubBar";
import type { ScrubPositionSource } from "./ScrubBar";
import { ReelsGestureLayer } from "./Gestures";
import type { ReelsGesturesHandle } from "./Gestures";
import { ReelsSortWindow, reelsSortLabelOf, reelsSortOrderText, reelsSortA11yText } from "./SortWindow";
import { ReelsStatePage, reelsListStateOf } from "./StatePages";
import { ReelsFilterWindow } from "./filter/Window";
import { reelsKindSlot } from "./filter/IdPicker";
import { ReelsConditionField, reelsEditorSlot, reelsMatchLabel } from "./filter/Editors";
import { reelsSavedSlot } from "./filter/Saved";
import type { ReelsSavedChange } from "./filter/Saved";
import { reelsPlaybackSlot } from "./filter/Playback";
import { ReelsDetails, REELS_DETAILS_PANEL_ID } from "./Details";
import { reelsIsDeskForm, reelsPanelPushes } from "./stageFit";
import { useReelsFullscreen } from "./fullscreen";
import type { ReelsFilterSlots } from "../ui/props";
import { warmImages } from "../ui/warmImages";

// =====================================================================================================================
// The page-load state of Reels
// =====================================================================================================================

/** The Reels screen's root (the stage), where its size is measured for the form and the panel's push rule (stageFit.ts). */
const REELS_ROOT_SELECTOR = '[data-screen="reels"] .ts-reels';
/** The Filled / Fitted note's life (RL-05 FOR-TEST-WRITER: "clears it after about 1100 ms"). */
const FIT_NOTE_MS = 1100;
/** The stage's height rule (rl-04.css: 100dvh minus --ts-shell-top) needs the top strip's height, which the shell sets
 *  only on its own strip: given here from the shell's page variables (the same ones src/ui/base/ts-screen.css reads).
 *  `display: contents` adds no box. */
const STAGE_HOST_STYLE = {
  display: "contents",
  ["--ts-shell-top"]: "calc(var(--toasty-top-offset, 0px) + var(--toasty-strip-h, 48px))",
} as unknown as React.CSSProperties;

interface ReelsSession {
  readonly services: ScreenServices;
  readonly controller: ReelsController;
  readonly scenes: ReelsSceneDetails;
  readonly pool: ReelsPlayerPool;
  readonly sound: SoundState;
  readonly runtime: ReelsRuntime;
  readonly link: ReelsPagerLink;
  readonly position: ScrubPositionSource;
  readonly findNames: ReelsFindNames;
  /** The filter window's parts (RL-13, RL-14, RL-15), built once beside the rest. */
  readonly slots: ReelsFilterSlots;
  /** Bound by the mounted screen (the router lives in it). */
  nav: { back: () => void; navigate: (d: ReelsDestination) => void };
}

let session: ReelsSession | null = null;

ensureScreensStylesheet();

/** The platform logger without a second "[toasty] " in front of a line that already begins with it. */
function singlePrefixLog(base: ScreenServices["platform"]["log"]): ScreenServices["platform"]["log"] {
  const strip = (m: string): string => (m.startsWith("[toasty] ") ? m.slice("[toasty] ".length) : m);
  return {
    info: (m, d) => base.info(strip(m), d),
    warn: (m, d) => base.warn(strip(m), d),
    error: (m, d) => base.error(strip(m), d),
  };
}

function canPlayType(mime: string): "" | "maybe" | "probably" {
  try {
    return document.createElement("video").canPlayType(mime);
  } catch {
    return "";
  }
}

function reelsSession(): ReelsSession {
  if (session !== null) return session;
  const s = screenServices();
  // The browser logger (core/online.ts browserLogger) puts "[toasty] " before every line, and the pieces' lines (player pool,
  // sound, runtime) begin with "[toasty]" themselves: Reels' pieces get the logger without its own prefix added twice.
  const platform = { ...s.platform, log: singlePrefixLog(s.platform.log) };
  const controller = createReelsController({
    now: () => platform.clock.nowMs(),
    nextSeed: (limit) => platform.random.nextInt(Math.max(1, limit)),
    settleReloads: true,
    skip: () => { const st = s.screenSettings.get(); return { forwardMs: st.skipForwardSeconds * 1000, backMs: st.skipBackSeconds * 1000 }; }, // Settings > Feed & Reels
  });
  const scenes = createReelsSceneDetails({
    stash: s.stash, log: platform.log,
    toPlayable: (d) => playableSceneOf(d, canPlayType, s.stash.mediaUrl),
    accepts: (e) => controller.acceptsPageWork(e),
  });
  // The runtime is the one writer of Reels' mute (ReelsPersistPrefs): the sound state saves nothing itself.
  const sound = createSoundState({ platform, initial: { muted: false, volume: 1 }, persist: () => undefined });
  bindUserGesture(document, sound);
  // A click that moved the user INTO Reels (the side panel's entry) came before this session existed, so the listener above
  // never saw it. The browser keeps a page's user activation for good once the user has clicked or pressed a key
  // (sticky activation: navigator.userActivation.hasBeenActive), and B5 says sound follows "the user's first tap or click
  // anywhere": when it is already true the sound is unlocked now, and the saved mute choice decides.
  try {
    if (typeof navigator !== "undefined" && navigator.userActivation && navigator.userActivation.hasBeenActive) sound.noteUserGesture();
  } catch { /* an older browser: the first click in Reels unlocks, as before */ }
  const pool = createReelsPlayerPool({
    platform, loadScene: (id, opts) => scenes.loadPlayable(id, opts), sound, retry: createQuietRetry(platform),
    createVideo: () => { const v = document.createElement("video"); v.tabIndex = -1; /* RL-fix5 W3: Firefox makes a video a Tab stop by itself; the stage holds the keys */ return v; },
  }, { preloadNext: s.screenSettings.get().preloadNext, repeatOne: controller.state.loop });
  // The last argument is asked at every send: a reel that began with Stash's "track activity" on writes nothing more once it is off.
  const sender = createPlayActivitySender(s.stash, s.backend, platform, s.online, () => {
    const st = s.screenSettings.get();
    return st.stashSettingsKnown && st.trackActivity;
  });
  const gate = (): PlayGate => {
    const st = s.screenSettings.get();
    return { savePlayHistory: st.savePlayHistory, serverTrackActivity: st.stashSettingsKnown && st.trackActivity, markerQueue: false };
  };
  const nav = {
    back: (): void => window.history.back(),
    navigate: (d: ReelsDestination): void => window.location.assign(stashHref(d.kind, d.id)),
  };
  const link = createReelsPagerLink({
    navigateBack: () => created.nav.back(),
    navigate: (d) => created.nav.navigate(d),
  });
  const runtime = createReelsRuntime({
    platform, online: s.online, pool, stash: s.stash, store: s.store, likes: s.likes, host: link.host, scenes, sound,
    source: createReelsSource({ stash: s.stash, forYou: s.forYou, scopeOf: reelsForYouScope }),
    gate,
    backend: s.backend,
    tracker: ({ sceneId, durationSec }) => {
      const st = s.screenSettings.get();
      return createPlayTracker({
        sceneId, durationSec, gate: gate(), sender, platform,
        policy: { trackActivity: st.stashSettingsKnown && st.trackActivity, minimumPlayPercent: st.minimumPlayPercent,
          resumeClearPercent: st.resumeClearPercent },
      });
    },
  }, controller);
  // The saved state (Never show, hidden) arriving after reels were listed without it: those scenes leave the places the reader has not reached.
  s.forYou.subscribeBlocked?.((keys) => {
    const ids = new Set<string>();
    for (const k of keys) if (k.startsWith("scene-")) ids.add(k.substring(6));
    if (ids.size > 0) runtime.dispatch({ type: "ReelsHideLate", sceneIds: ids });
  });
  // Stash's trackActivity: read once per page load; a later change reaches the machine (RL-03 "Whoever watches").
  s.screenSettings.subscribe(() => runtime.trackingChanged());
  const position: ScrubPositionSource = {
    read: () => {
      const live = runtime.view().live;
      return { positionMs: live.positionMs, durationMs: live.durationMs };
    },
    subscribe: (listener) => pool.subscribe((e) => {
      if (e.type !== "position") return;
      const sc = controller.state.screen;
      if (sc !== null && e.page === sc.settledPage) listener();
    }),
  };
  const names = createNameSource(s.gql);
  const findNames: ReelsFindNames = (kind, q, perPage, opts) =>
    names.search({ kind, text: q, page: 1, perPage, withCounts: true, sort: "scenes_count" }, { signal: opts.signal });
  // The picker lists names A to Z with scene counts (browse_source.dart 629-636): the plain name order, not findNames' order.
  const pickerSearchOf = (kind: NameKind): NameSearch => (q, opts) =>
    names.search({ kind, text: q.text, page: q.page, perPage: q.perPage, withCounts: true }, opts);
  const slots: ReelsFilterSlots = {
    kind: reelsKindSlot({
      searchOf: pickerSearchOf,
      // reels_filter_kinds.dart 45-51: the Condition field of a kind (performers and tags: includes, includes all, excludes;
      // studios and groups: includes, excludes).
      condition: (kind, ctx) => (
        <ReelsConditionField value={reelsPicksMatchOf(ctx.picks, kind)} values={reelsMatchesOf(kind)}
          label={(m) => resolveText(reelsMatchLabel(m))} setBackHandler={ctx.setBackHandler}
          onChange={(m) => ctx.onPicks(reelsPicksWithMatch(ctx.picks, REELS_PICK_FIELD[kind], m), null)} />
      ),
    }),
    editor: reelsEditorSlot,
    saved: reelsSavedSlot({
      gql: s.gql, toasts: s.toasts,
      // A saved filter was saved, renamed or deleted. screenServices() has no saved-filter bus (Home reads FindSavedFilters
      // when it opens): inside Reels the machine rereads its list; a page event tells any listener on this page.
      onChanged: (change: ReelsSavedChange) => {
        runtime.dispatch({ type: "ReelsReloadSavedFilters" });
        try { window.dispatchEvent(new CustomEvent("toasty:saved-filters-changed", { detail: change })); } catch { /* no events */ }
      },
    }),
    playback: reelsPlaybackSlot,
  };
  const created: ReelsSession = { services: s, controller, scenes, pool, sound, runtime, link, position, findNames, slots, nav };
  session = created;
  return session;
}

// =====================================================================================================================
// Small helpers
// =====================================================================================================================

/** The router path of a link of Stash's page (links carry the page's base path; the router's paths do not). */
function routerPath(href: string): string {
  const u = new URL(href, document.baseURI);
  const base = new URL(document.baseURI).pathname.replace(/\/$/, "");
  const path = base && u.pathname.startsWith(base + "/") ? u.pathname.slice(base.length) : u.pathname;
  return path + u.search + u.hash;
}

/** displayTitle: the title, else the first file's name. */
function titleOf(c: SceneCardFields): string {
  if (c.title !== null && c.title.trim() !== "") return c.title;
  return c.files.length > 0 ? c.files[0].basename : "";
}

/** reels_screen_chrome.dart 412-418: first performer, studio, date. */
function subLineOf(c: SceneCardFields): string {
  const parts: string[] = [];
  if (c.performers.length > 0) parts.push(c.performers[0].name);
  if (c.studio !== null) parts.push(c.studio.name);
  if (c.date !== null && c.date !== "") parts.push(reelsPartialDateText(c.date));
  return parts.join(" · ");
}

/** reels_details_sheet.dart 141-150: "0:48 · 1080p · 5 plays · Jun 12, 2024" (the parts that exist; the plays always). */
function detailsSubtitleOf(c: SceneCardFields): string {
  const file = c.files.length > 0 ? c.files[0] : null;
  const parts: string[] = [];
  if (file !== null && Number.isFinite(file.duration)) parts.push(formatReelsTime(Math.round(file.duration * 1000)));
  if (file !== null && file.height > 0) parts.push(resolveText(text("reelsHeight", { height: file.height })));
  parts.push(resolveText(text("reelsPlays", { count: c.play_count ?? 0 })));
  if (c.date !== null && c.date !== "") parts.push(reelsPartialDateText(c.date));
  return parts.join(" · ");
}

function useRuntimeView(rt: ReelsRuntime): ReelsViewState {
  const [, tick] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => rt.subscribe(() => tick()), [rt]);
  return rt.view();
}

/** The page's sound flags: `blocked` (the hint shows), `unlocked`, and `unlockedAt` (a ref: when the sound was unlocked or the refusal
 *  lifted; the click that did it only unlocks, see skipToggleAfterUnlock). [desktop] */
function useSoundFlags(sound: SoundState, now: () => number): { readonly blocked: boolean; readonly unlocked: boolean;
  readonly unlockedAt: React.MutableRefObject<number | null> } {
  const [flags, setFlags] = React.useState(() => ({ blocked: sound.view().blocked, unlocked: sound.view().unlocked }));
  const unlockedAt = React.useRef<number | null>(null);
  React.useEffect(() => {
    let prev = sound.view();
    setFlags({ blocked: prev.blocked, unlocked: prev.unlocked });
    return sound.subscribe((v) => {
      if ((v.unlocked && !prev.unlocked) || (prev.blocked && !v.blocked)) unlockedAt.current = now();
      prev = v;
      setFlags((f) => (f.blocked === v.blocked && f.unlocked === v.unlocked ? f : { blocked: v.blocked, unlocked: v.unlocked }));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sound]);
  return { blocked: flags.blocked, unlocked: flags.unlocked, unlockedAt };
}

/** The control a window's anchor belongs to (the anchor itself cannot hold focus): where focus returns when its window closes. The anchor is
 *  the pill's own host in the phone form, or the 1 px box glued to the column's disc (Rail.tsx), a child of the disc's host. */
function pillControlOf(anchor: HTMLElement | null): HTMLElement | undefined {
  if (anchor === null) return undefined;
  const host = anchor.classList.contains("ts-reel-winanchor") && anchor.parentElement !== null ? anchor.parentElement : anchor;
  return host.querySelector<HTMLElement>("button, [role=\"button\"]") ?? undefined;
}

/** The form of the stage and whether the panel pushes (design 3 decisions 5d, 7a): measured from the Reels root, the stage (SW x SH), and the
 *  foot line's height read from the stylesheet (--rl-foot-line, 1rem: the build scales rem, so the script must not recompute it: one source,
 *  read with a probe element). Before the root exists it is estimated from the window (navigation 240 px from 1312 px, 72 px from 792 px; top bar
 *  48 px; foot line 16 px). `desk`: the column, the foot line and the panel at the stage's edges, the details a panel; else the phone form. */
interface ReelsLayout { readonly desk: boolean; readonly push: boolean }
function reelsLayoutNow(): ReelsLayout {
  const root = document.querySelector<HTMLElement>(REELS_ROOT_SELECTOR);
  const win = window.innerWidth;
  if (root !== null && root.clientWidth > 0 && root.clientHeight > 0) {
    let foot = 16;
    const probe = document.createElement("div");
    probe.style.cssText = "position:absolute;visibility:hidden;pointer-events:none;width:0;height:var(--rl-foot-line, 16px)";
    root.appendChild(probe);
    const ph = probe.getBoundingClientRect().height;
    root.removeChild(probe);
    if (ph > 0) foot = ph;
    return { desk: reelsIsDeskForm(win, root.clientHeight, foot), push: reelsPanelPushes(root.clientWidth) };
  }
  const nav = win >= 1312 ? 240 : win >= 792 ? 72 : 0;
  return { desk: reelsIsDeskForm(win, window.innerHeight - 48, 16), push: reelsPanelPushes(win - nav) };
}

// =====================================================================================================================
// The screen
// =====================================================================================================================

export default function Reels(): React.ReactElement {
  const h = React.useMemo(reelsSession, []);
  const s = h.services;
  const rt = h.runtime;
  const router = useHistory();
  const view = useRuntimeView(rt);
  const soundFlags = useSoundFlags(h.sound, () => h.services.platform.clock.nowMs());
  const soundBlocked = soundFlags.blocked;
  const mutedRef = React.useRef(false);
  const overlays = React.useMemo(shellOverlayHistory, []);
  const gestures = React.useRef<ReelsGesturesHandle>(null);

  // ---- navigation (bound for this mount) ----
  h.nav = {
    back: () => {
      // ReelsNavigateBack: the browser's history back, or Home when Reels was the first page.
      if (window.history.length > 1) router.goBack();
      else router.push("/");
    },
    navigate: (d) => router.push(routerPath(stashHref(d.kind, d.id))),
  };

  // Stash's own page rule gives the body a 48.75 px bottom padding below 576 px (room for its bottom bar, which is not drawn
  // under our shell): a full-window player then scrolls 49 px. While Reels is shown the body has none (rl-04.css).
  React.useEffect(() => {
    document.body.classList.add("toasty-reels-page");
    return () => document.body.classList.remove("toasty-reels-page");
  }, []);

  // ---- the stage's form (desk: the column and the panel; phone: the app's controls) and whether the panel pushes the room ----
  const [layout, setLayout] = React.useState<ReelsLayout>(reelsLayoutNow);

  // ---- enter and leave (the runtime's rule: enter on mount, leave on unmount) ----
  React.useEffect(() => {
    // the root exists now: its own size is the stage's (the first value came from an estimate of the window)
    let last = reelsLayoutNow();
    setLayout((prev) => (prev.desk === last.desk && prev.push === last.push ? prev : last));
    h.pool.setOptions({ preloadNext: s.screenSettings.get().preloadNext, repeatOne: h.controller.state.loop }); // Settings > Feed & Reels (the pool was made once)
    rt.enter({ panelBeside: last.desk, panelPushes: last.push });
    void s.screenSettings.load().then(() => rt.trackingChanged());
    const onResize = (): void => {
      const now = reelsLayoutNow();
      if (now.desk === last.desk && now.push === last.push) return;
      last = now;
      setLayout(now);
      rt.dispatch({ type: "ReelsLayoutChanged", panelBeside: now.desk, panelPushes: now.push });
    };
    window.addEventListener("resize", onResize);
    // the room also changes without a window resize (the navigation minimized or opened): watch the root too
    const rootEl = document.querySelector<HTMLElement>(REELS_ROOT_SELECTOR);
    const ro = rootEl !== null && typeof ResizeObserver !== "undefined" ? new ResizeObserver(onResize) : null;
    if (ro !== null && rootEl !== null) ro.observe(rootEl);
    return () => {
      window.removeEventListener("resize", onResize);
      if (ro !== null) ro.disconnect();
      rt.leave();
    };
  }, [rt, s]);

  const state = view.state;
  mutedRef.current = state.muted;
  const sc = state.screen;
  const count = state.sceneIds.length;
  const settled = sc !== null ? sc.settledPage : state.currentIndex;
  const settledId = state.sceneIds[settled] ?? null;
  const settledCard = settledId !== null ? view.card(settledId) : null;
  // Posters ahead: the next two reels and the one before are asked for now (low priority, at most 3 at once, the wish replaced at every
  // settle), so a swipe finds the poster already in. Not the video: the pool's own read-ahead does that.
  const posterWish = [settled + 1, settled + 2, settled - 1].map((p) => {
    const id = state.sceneIds[p];
    const c = id !== undefined ? view.card(id) : null;
    return c !== null && c.paths.screenshot ? s.stash.mediaUrl(c.paths.screenshot) : null;
  });
  const posterWishKey = posterWish.join("\n");
  React.useEffect(() => { warmImages("reels", posterWish); }, [posterWishKey]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => () => { void warmImages("reels", []); }, []);
  const infoPage = sc !== null ? sc.currentPage : state.currentIndex;
  const infoId = state.sceneIds[infoPage] ?? null;
  const saveSlot = useSaveSlot(infoId ?? ""); // P5c: the Save button of the reel in the column (and the phone-width row)
  const overlay = sc !== null ? sc.overlay : "none";
  const deskForm = layout.desk;

  // ---- the bubbles on the video hide by themselves while a reel plays (autoHide.ts; the rule and its values are there) ----
  const bubblesIdle = useReelsAutoHide({
    playing: sc !== null && !sc.isPaused && view.live.isPlaying,
    // Sort, Filter (and its parts), the details as an overlay (phone form), or the panel where it covers the room (decision 4b); the panel that
    // pushes the room is not part of the fade
    windowOpen: overlay !== "none" || (sc !== null && sc.panelBeside && !layout.push && reelsInfoPanelOpen(sc)),
    noReel: count === 0 || sc === null,
    soundHint: soundBlocked && !state.muted,
    pageKey: settledId,
    now: () => h.services.platform.clock.nowMs(),
  });

  // ---- the Filled / Fitted note (RL-05, RL-06) ----
  const [fitNote, setFitNote] = React.useState<"filled" | "fitted" | null>(null);
  // Only a change while Reels runs is a user's: the saved value arriving with the start (ReelsStart) shows no note.
  const lastFill = React.useRef({ fill: state.fillScreen, started: state.started });
  React.useEffect(() => {
    const last = lastFill.current;
    lastFill.current = { fill: state.fillScreen, started: state.started };
    if (!last.started || last.fill === state.fillScreen) return undefined;
    setFitNote(state.fillScreen ? "filled" : "fitted");
    const id = window.setTimeout(() => setFitNote(null), FIT_NOTE_MS);
    return () => window.clearTimeout(id);
  }, [state.fillScreen, state.started]);

  // ---- inputs: the pager's keys and wheel, the rail ----
  // True while the open panel was opened by the column's Scene info button: closing it then returns focus to that button.
  const openedByButton = React.useRef(false);
  // Fault (ii) of review reels-stage3-1: twenty fast CLICKS on Next / Previous settled twenty pages, each starting its stream (about 40 requests, 3 alive at most),
  // where a held key (one reel per slide, Pager.tsx) and the wheel (one per 450 ms, landing.ts) were already limited. A button now moves at most one reel per slide
  // (PAGER_SLIDE_MS, the held key's limit); the first click is never delayed.
  const lastButtonMoveAt = React.useRef(-Infinity);
  // Full screen (owner 2026-11-17): the screen's frame goes full screen (the stage, its column and its overlays; not the plugin's strip or side panel).
  // The host div has no box (display: contents); its parent is the frame. F stays Fill / Fit (an existing key); the button and the browser's Escape are the way.
  const hostRef = React.useRef<HTMLDivElement>(null);
  const fullscreen = useReelsFullscreen(() => hostRef.current !== null ? hostRef.current.parentElement : null);
  const { exit: exitFullscreen, isOn: fullscreenIsOn } = fullscreen;
  const detailsOpenRef = React.useRef(false); // set below, where the details' open state is known
  const onAction = React.useCallback((action: ReelsInputAction, source: "wheel" | "button" | "key"): void => {
    // Escape in full screen leaves full screen (a browser that hands us the key); it does not also leave Reels.
    // With Scene info open the first Escape closes it (as Sort and Filter close their window first), the next one leaves full screen.
    if (action === "back" && source === "key" && fullscreenIsOn() && !detailsOpenRef.current) { exitFullscreen(); return; }
    if (source === "button" && (action === "next" || action === "previous")) {
      const t = h.services.platform.clock.nowMs();
      if (t - lastButtonMoveAt.current < PAGER_SLIDE_MS) return;
      lastButtonMoveAt.current = t;
    }
    // [desktop] The click or key that unlocked the page's sound only unlocks it: it does not also mute (the watch page's rule).
    // Only that one press is swallowed: the stamp is used up, so a second press right after toggles.
    if (action === "mute" && skipToggleAfterUnlock(mutedRef.current, soundFlags.unlockedAt.current, h.services.platform.clock.nowMs())) {
      soundFlags.unlockedAt.current = null;
      return;
    }
    if (action === "info") {
      openedByButton.current = false;
      rt.dispatch({ type: "ReelsToggleInfo" });
      return;
    }
    if (gestures.current !== null) gestures.current.input(action, source);
    else rt.input(action, source);
  }, [rt, s, exitFullscreen, fullscreenIsOn]);

  // ---- windows (anchored on their pills) ----
  const [sortAnchor, setSortAnchor] = React.useState<HTMLElement | null>(null);
  const [filterAnchor, setFilterAnchor] = React.useState<HTMLElement | null>(null);
  const sortOption: ReelsSortOption | null = React.useMemo(() => {
    const chosen = REELS_OVERLAY_SORT_OPTIONS.filter((o) => reelsSortIsSelected(state.sort, o));
    return chosen.length > 0 ? chosen[chosen.length - 1] : null;
  }, [state.sort]);
  const sortName: Text | string = sortOption !== null ? reelsSortLabelOf(sortOption) : state.sort.key;
  const orderText = sortOption !== null ? reelsSortOrderText(sortOption, reelsSortDirectionLabel(state.sort, sortOption)) : null;
  const sortDirection = orderText !== null ? resolveText(orderText) : (typeof sortName === "string" ? sortName : resolveText(sortName));
  const savedFilter = reelsFilterIsSaved(state.filter);
  const filterLabel: Text | string = savedFilter ? (state.filter.name ?? text("reelsKindSaved")) : text("reelsFilterLabel");
  // The column's Sort by and Filter are discs without written labels (decision 2d): the words are the tooltip and the accessible name:
  // "Sort by: Random, ascending"; "Filter: All Scenes" or "Filter: {the saved filter's name}"; "Filter" alone while an unsaved filter is on.
  const sortShown = typeof sortName === "string" ? sortName : resolveText(sortName);
  const filterNarrows = reelsNarrows(state);
  const filterNameText: Text = savedFilter
    ? text("reelsFilterA11y", { filter: typeof filterLabel === "string" ? filterLabel : resolveText(filterLabel) })
    : filterNarrows ? text("reelsFilterLabel") : text("reelsFilterA11y", { filter: resolveText(text("reelsAllScenes")) });

  // ---- the scrub bar's inputs (RL-09) ----
  const live = view.live;
  const detail = settledId !== null ? h.scenes.get(settledId) : null;
  const markerLabels = React.useMemo(() => {
    if (detail === null || sc === null || detail.scene_markers.length !== sc.markerPositionsMs.length) return undefined;
    return detail.scene_markers.map((m) => (m.title !== "" ? m.title : m.primary_tag.name)); // the title, else the primary tag's name (reels_screen_chrome.dart:466), as the details panel below
  }, [detail, sc === null ? null : sc.markerPositionsMs]); // eslint-disable-line react-hooks/exhaustive-deps
  const sprite = settledCard !== null && settledCard.paths.vtt && settledCard.paths.sprite
    ? { vttUrl: s.stash.mediaUrl(settledCard.paths.vtt) ?? "", spriteUrl: s.stash.mediaUrl(settledCard.paths.sprite) ?? "" }
    : null;
  const scrub = sc !== null ? (
    <ScrubBar
      view={reelsProgressView(sc)}
      hidden={settledCard === null}
      sprite={sprite !== null && sprite.vttUrl !== "" && sprite.spriteUrl !== "" ? sprite : null}
      onDragStart={() => rt.dispatch({ type: "ReelsBarDragStart" })}
      onDragMove={(fraction) => rt.dispatch({ type: "ReelsBarDragMove", fraction })}
      onDragEnd={() => rt.dispatch({ type: "ReelsBarDragEnd" })}
      onFocus={(focused) => rt.dispatch({ type: "ReelsBarFocusChanged", focused })}
      onStep={(stepMs) => {
        const l = rt.view().live;
        rt.dispatch({ type: "ReelsBarStep", stepMs, positionMs: l.positionMs, durationMs: l.durationMs });
      }}
      onJump={(to) => rt.dispatch({ type: "ReelsBarJump", to, durationMs: rt.view().live.durationMs })}
      markerLabels={markerLabels}
      positionSource={h.position}
      gliding={!sc.isPaused && live.isPlaying && !sc.barDragging}
      idle={bubblesIdle /* design 4b: a drag keeps the times shown (the title and the column keep the app's chrome fade) */}
    />
  ) : null;

  // ---- the details (RL-10): the panel beside the column in the desktop form, the app's overlay in the phone form (RS8, stageFit.ts) ----
  const beside = sc !== null && sc.panelBeside;
  const detailsOpen = sc !== null && (beside ? reelsInfoPanelOpen(sc) : overlay === "info");
  detailsOpenRef.current = detailsOpen;
  const detailsId = beside ? settledId : infoId;
  const [markersOpen, setMarkersOpen] = React.useState(false);
  React.useEffect(() => setMarkersOpen(false), [detailsId, detailsOpen]);
  const detailsScene = view.detail !== null && view.detail.id === detailsId ? view.detail : null;
  const detailsState: ReelsDetailsProps["state"] = detailsScene !== null ? "content" : view.infoMissing ? "missing" : "loading";
  const likeOf = (): boolean => detailsId !== null && view.liked(detailsId);
  const positionSec = (): number => Math.max(0, Math.floor(rt.view().live.positionMs / 1000));
  const detailsHrefOf = (id: string): string => stashHref("scene", id) + (positionSec() > 0 ? "?t=" + String(positionSec()) : "");
  const details = (
    <ReelsDetails
      form={beside ? "panel" : "overlay"}
      open={detailsOpen}
      state={detailsState}
      title={detailsScene !== null ? titleOf(detailsScene) : ""}
      subtitle={detailsScene !== null ? detailsSubtitleOf(detailsScene) : ""}
      liked={likeOf()}
      rating100={detailsScene !== null ? detailsScene.rating100 : null}
      performers={detailsScene !== null ? detailsScene.performers.map((p) => ({ id: p.id, name: p.name, imageUrl: null })) : []}
      studio={detailsScene !== null && detailsScene.studio !== null ? { id: detailsScene.studio.id, name: detailsScene.studio.name } : null}
      tags={detailsScene !== null ? detailsScene.tags.map((t) => ({ id: t.id, name: t.name })) : []}
      markers={detailsScene !== null
        ? detailsScene.scene_markers.map((m) => ({ seconds: m.seconds, title: m.title !== "" ? m.title : m.primary_tag.name }))
        : []}
      markersExpanded={markersOpen}
      openInPlayerHref={detailsId !== null ? detailsHrefOf(detailsId) : stashHref("scene", "")}
      onOpenInPlayer={detailsId !== null ? () => router.push(routerPath(detailsHrefOf(detailsId))) : undefined}
      onLike={() => rt.input("like", "button")}
      onNavigate={(kind, id) => rt.dispatch({ type: "ReelsInfoNavigate", destination: { kind, id } })}
      onSeekToMarker={(seconds) => {
        rt.dispatch({ type: "ReelsInfoSeekToMarker", seconds });
        // the app's sheet closes on a marker (reels_screen_chrome.dart 508-509); the beside panel is not an overlay of the machine
        if (beside) rt.dispatch({ type: "ReelsInfoDismissed" });
      }}
      onToggleMarkers={setMarkersOpen}
      onClose={() => {
        rt.dispatch({ type: "ReelsInfoDismissed" });
        // B18 point 4: a closed beside panel hands focus back to the stage (the overlay form's Sheet returns it to its opener),
        // or to the rail's details button when that button opened it
        const toButton = openedByButton.current;
        openedByButton.current = false;
        if (beside) {
          const btn = toButton ? document.getElementById(RAIL_INFO_BUTTON_ID) : null;
          if (btn !== null) btn.focus({ preventScroll: true });
          else h.link.focusStage();
        }
      }}
      overlays={overlays}
    />
  );

  // ---- the frame over the pages ----
  const listState = count === 0
    ? reelsListStateOf({ hasSource: true, started: state.started, loading: state.isLoading || state.inFlight !== null, failure: view.loadFailure })
    : null;
  const chromeVisible = sc !== null && reelsChromeVisible(sc);
  const textFaded = bubblesIdle || !chromeVisible;
  const infoToggle = (): void => {
    openedByButton.current = !detailsOpen && document.activeElement !== null && document.activeElement.id === RAIL_INFO_BUTTON_ID;
    rt.dispatch({ type: "ReelsToggleInfo" });
  };
  // What lies over the pages: the phone form's chrome (the app's controls) and the list's state page. The desktop form has no chrome layer:
  // its buttons stand in the column and its foot line is the stage's last child.
  const frame = (
    <React.Fragment>
      {sc !== null && !deskForm ? (
        <ReelsChrome
          visible={chromeVisible}
          idle={bubblesIdle}
          muted={state.muted}
          soundBlocked={soundBlocked && !state.muted}
          sortName={sortName}
          sortDirection={sortDirection}
          filterLabel={filterLabel}
          filterDot={reelsNarrows(state)}
          pager={false}
          onToggleMute={() => onAction("mute", "button")}
          level={state.volume}
          soundAudible={soundFlags.unlocked && !soundFlags.blocked}
          onSetSound={(c, phase) => rt.dispatch({ type: "ReelsSetSound", muted: c.muted, volume: c.volume, commit: phase === "commit" })}
          onSoundPointerDone={() => h.link.focusStage()}
          onOpenSort={(a) => { setSortAnchor(a); rt.dispatch({ type: "ReelsOpenSort" }); }}
          onOpenFilter={(a) => { setFilterAnchor(a); rt.dispatch({ type: "ReelsOpenFilter" }); }}
          onRefresh={() => undefined}
          fullscreen={fullscreen.supported ? { on: fullscreen.on, onToggle: fullscreen.toggle } : undefined}
          phoneActions={count > 0 ? {
            disabled: infoId === null,
            liked: infoId !== null && view.liked(infoId),
            infoOpen: detailsOpen,
            onInfo: infoToggle,
            onLike: () => rt.input("like", "button"),
            save: saveSlot,
          } : undefined}
        />
      ) : null}
      {listState !== null ? <ReelsStatePage state={listState} onRetry={() => rt.retry()} /> : null}
    </React.Fragment>
  );

  // ---- the column (design 3: every button at the stage's end edge; the Sound capsule, Sort by, Filter and Like leave the video) ----
  const rail = deskForm ? (
    <Rail
      previousDisabled={count === 0 || settled <= 0}
      nextDisabled={count === 0 || settled >= count - 1}
      noReel={count === 0}
      idle={bubblesIdle}
      sort={{ label: reelsSortA11yText(sortShown, sortDirection), open: overlay === "sort",
        onOpen: (a) => { setSortAnchor(a); rt.dispatch({ type: "ReelsOpenSort" }); } }}
      filter={{ label: filterNameText, open: overlay === "filter", dot: filterNarrows,
        onOpen: (a) => { setFilterAnchor(a); rt.dispatch({ type: "ReelsOpenFilter" }); } }}
      sound={{ muted: state.muted, level: state.volume, audible: soundFlags.unlocked && !soundFlags.blocked, hint: soundBlocked && !state.muted,
        onToggleMute: () => onAction("mute", "button"),
        onLevel: (c, phase) => rt.dispatch({ type: "ReelsSetSound", muted: c.muted, volume: c.volume, commit: phase === "commit" }),
        onPointerDone: () => h.link.focusStage() }}
      like={{ liked: infoId !== null && view.liked(infoId), onToggle: () => rt.input("like", "button") }}
      save={saveSlot}
      fullscreen={fullscreen.supported ? { on: fullscreen.on, onToggle: fullscreen.toggle } : undefined}
      info={{
        open: detailsOpen,
        controls: beside ? REELS_DETAILS_PANEL_ID : undefined, // the overlay form is the kit's Sheet, which has no id to point at
        onToggle: infoToggle,
      }}
      fill={state.fillScreen}
      onPrevious={() => onAction("previous", "button")}
      onNext={() => onAction("next", "button")}
      onFillFit={() => onAction("fillFit", "button")}
    />
  ) : null;

  // ---- one page: its own frame carries its own text, and (for the settled page) the gestures and their feedback ----
  // The room each page keeps while pages slide (decision 5f): the page that leaves keeps the frame it had, the one that arrives is drawn for
  // the new room from its first frame. `roomOpenNow`: the panel is open and pushes the room.
  const roomOpenNow = deskForm && beside && detailsOpen && layout.push;
  const roomOfPage = React.useRef(new Map<number, boolean>());
  roomOfPage.current.set(settled, roomOpenNow);
  // only the pages the pager can still draw keep an entry (the settled page and its neighbours, plus one more for a page that is sliding out)
  roomOfPage.current.forEach((_v, p) => { if (Math.abs(p - settled) > 2) roomOfPage.current.delete(p); });
  const onFrame = (card: SceneCardFields, isSettled: boolean): React.ReactNode => (
    <React.Fragment>
      <InfoRow
        loading={false}
        title={titleOf(card)}
        subLine={subLineOf(card)}
        disabled={false}
        faded={textFaded}
        inert={!chromeVisible}
        onOpenInfo={() => { openedByButton.current = false; rt.dispatch({ type: "ReelsToggleInfo" }); }}
      />
      {isSettled ? (
        <React.Fragment>
          <ReelsGestureLayer ref={gestures} runtime={rt} disabled={overlay !== "none"} />
          <ReelsNotices fast={sc !== null && sc.fast} fitNote={fitNote} />
        </React.Fragment>
      ) : null}
    </React.Fragment>
  );
  const renderPage = (page: number): React.ReactNode => (page < count
    ? <ConnectedReelPage runtime={rt} pool={h.pool} page={page} posterOf={(c) => s.stash.mediaUrl(c.paths.screenshot)}
        onFrame={onFrame} onLate={onLate} roomOpen={page === settled ? roomOpenNow : roomOfPage.current.get(page) ?? roomOpenNow} />
    : null);
  // Z6: a settled reel that has no shape after SHAPE_WAIT_MS shows its title and line on the wall, in the room (ReelPage.tsx)
  const onLate = (card: SceneCardFields): React.ReactNode => (
    <InfoRow loading={false} title={titleOf(card)} subLine={subLineOf(card)} disabled={false} onWall
      onOpenInfo={() => { openedByButton.current = false; rt.dispatch({ type: "ReelsToggleInfo" }); }} />
  );

  return (
    <ScreenFrame screen="reels" className="ts-reels-screen">
      <div ref={hostRef} style={STAGE_HOST_STYLE}>
      <Pager
        ref={h.link.ref}
        componentId="C-R01"
        nowMs={() => h.services.platform.clock.nowMs()}
        pageCount={count}
        settledPage={settled}
        locked={sc !== null && (sc.barDragging || sc.fast)}
        hidden={false}
        form={deskForm ? "desk" : "phone"}
        stageClass={[deskForm && beside && detailsOpen ? "is-panel-open" : "", layout.push ? "is-push" : "", fitNote !== null ? "is-filling" : ""].filter(Boolean).join(" ")}
        renderPage={renderPage}
        frame={frame}
        railNode={rail}
        details={beside ? details : null}
        footNode={scrub}
        onAction={onAction}
        onTargetPage={(page) => rt.dispatch({ type: "ReelsTargetPageChanged", page })}
        onCurrentPage={(page) => rt.dispatch({ type: "ReelsCurrentPageChanged", page })}
        onSettledPage={(page) => rt.dispatch({ type: "ReelsSettledPageChanged", page })}
      />
      </div>
      {beside ? null : details}
      <ReelsSortWindow
        open={overlay === "sort"}
        anchor={sortAnchor}
        focusReturn={pillControlOf(sortAnchor)}
        options={REELS_OVERLAY_SORT_OPTIONS}
        isSelected={(o) => reelsSortIsSelected(state.sort, o)}
        directionLabel={(o) => reelsSortDirectionLabel(state.sort, o)}
        labelOf={reelsSortLabelOf}
        onSelect={(option) => rt.dispatch({ type: "ReelsSortTapped", option })}
        onDismiss={() => rt.dispatch({ type: "ReelsOverlayDismissed" })}
        overlays={overlays}
      />
      <ReelsFilterWindow
        open={overlay === "filter"}
        anchor={filterAnchor}
        focusReturn={pillControlOf(filterAnchor)}
        overlays={overlays}
        state={state}
        dispatch={(intent) => rt.dispatch(intent)}
        findNames={h.findNames}
        slots={h.slots}
        onDismiss={() => rt.dispatch({ type: "ReelsOverlayDismissed" })}
      />
      <ScreenToast host={s.toasts} />
    </ScreenFrame>
  );
}
