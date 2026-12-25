/**
 * HM-08: the objects every screen of ours needs, built ONCE per page load and handed to the screens (Home now; the Feed
 * and Reels assemblies call the same `screenServices()`): the platform (with the cross-tab storage, channel and lock of
 * ST-01), the connection state, the session watch, the GraphQL client, the data layer, the backend client, the library
 * copy coordinator, the store client, the For you settings, feedback and service, Stash's screen settings, the list
 * restore and the one toast host. Built on the first call (the first screen shown), never at plugin start: this file is
 * not imported by src/shell/boot.ts, so it costs a Stash page that is not ours nothing (CONVENTIONS "Size of a Stash page
 * that is not ours"). One copy per page load: the build puts it in a shared chunk (one module instance).
 *
 * Seam S18: values come from the leaf and implementing files, never from src/core/api.ts (types only from there).
 *
 * The likes (core/likes.ts createSharedLikes) are made once here beside the store; the store gets the Feed's full edit
 * kinds (feed/editKinds.ts feedEditKinds) together with For you's (foryou/edits.ts forYouEditKinds).
 *
 * The folds are the real ones (FY-06 createForYouFolds, src/foryou/cardFeedback.ts; the FY-07 assembly replaced the stand-in).
 */
import type { Platform, SessionWatch, SharedLikes, StashData, StateEditKinds, UserStore,
  BackendClient, LibraryIndex } from "../core/api";
import type { ForYouFolds, ForYouService } from "../foryou/api";
import type { ListRestore } from "./api";
import { createBrowserPlatform, createOnlineTracker, createSessionWatch } from "../core/online";
import { installSessionNotice } from "../ui/sessionNotice";
import type { OnlineTracker } from "../core/online";
import { createTabChannel, createTabLock, createTabStorage } from "../core/tabs";
import { createGqlClient } from "../core/gql";
import type { GqlClientInternal } from "../core/gql";
import { createStashData } from "../core/queries";
import { createBackendClient } from "../core/backend";
import { createQuietRetry } from "../core/quietRetry";
import type { QuietRetry } from "../core/quietRetry";
import { createLibraryIndex } from "../core/index";
import { createUserStore } from "../core/store";
import { createSettingsSource } from "../core/settings";
import { createSettingsPrefs, screenPrefsSource } from "../settings/prefs";
import type { SettingsPrefs } from "../settings/prefs";
import type { SettingsSource } from "../core/settings";
import { createListRestore } from "../core/restore";
import { createForYouSettings } from "../foryou/settings";
import type { ForYouSettingsOps } from "../foryou/settings";
import { forYouEditKinds } from "../foryou/edits";
import { createForYouFeedback } from "../foryou/feedback";
import type { ForYouFeedback } from "../foryou/api";
import { createForYouService } from "../foryou/service";
import { createForYouFolds } from "../foryou/cardFeedback";
import { feedEditKinds } from "../feed/editKinds";
import { createSharedLikes } from "../core/likes";
import { createToastHost } from "../ui/toasts";
import { text } from "../ui/text";
import { onOurScreen, shellFailed } from "./mount";
import { setCardPrefsSource } from "../core/cardPrefs";
import type { ToastHostStore } from "../ui/toasts";

/** The per-page-load objects of every screen. */
export interface ScreenServices {
  readonly platform: Platform;
  /** The connection state; screens and controllers read it as `Online`. */
  readonly online: OnlineTracker;
  readonly session: SessionWatch;
  readonly gql: GqlClientInternal;
  readonly stash: StashData;
  readonly backend: BackendClient;
  readonly index: LibraryIndex;
  readonly store: UserStore;
  readonly likes: SharedLikes;
  readonly folds: ForYouFolds;
  readonly forYouSettings: ForYouSettingsOps;
  readonly feedback: ForYouFeedback;
  readonly forYou: ForYouService;
  /** Stash's own settings the screens use (play reporting); `load()` once, by the first screen that needs them. */
  readonly screenSettings: SettingsSource;
  /** The settings screen's catalog (src/settings/prefs.ts): every value it edits, read and written in one place. */
  readonly settingsPrefs: SettingsPrefs;
  /** Places of lists to return to (Back, a reload), in Platform.kv. */
  readonly restore: ListRestore;
  /** The one toast host; each screen draws it inside its `ts-root` (ScreenToast in src/home/index.tsx today). */
  readonly toasts: ToastHostStore;
  /** The app's quiet reconnect (core/quietRetry.ts): ONE per page load, for every screen. While the server cannot be reached
   *  it sends one cheap request after 3, 6, 12, 24, 48, then every 60 s; the first answer flips `online` and each screen's
   *  own reconnect hook reloads what it shows. Never disposed (it lives as long as the page). */
  readonly quietRetry: QuietRetry;
}

let built: ScreenServices | null = null;
let detectStarted = false;

/** The objects of this page load (built on the first call). Also starts the backend's detection once (the ping rule of
 *  BACKEND-CONTRACT 1.5; "at plugin start": the first screen shown is the first moment anything of ours needs it). */
export function screenServices(): ScreenServices {
  if (built === null) built = buildServices();
  if (!detectStarted) {
    detectStarted = true;
    const s = built;
    s.backend.detect().catch((e: unknown) => s.platform.log.error("[toasty] backend detection failed", e));
  }
  return built;
}

/** SH-01 gap (frontPage.ts draws Home at "/" from home.js without the screens stylesheet, which only the entry script's
 *  route loader adds): adds dist/app/screens.css once when no screens stylesheet is in the page, with the same address the
 *  entry script uses (src/loader.ts screensCssUrl, not imported: it is the entry's module). A failed load is logged. */
export function ensureScreensStylesheet(): void {
  try {
    if (document.querySelector('link[data-toasty="screens-css"]')) return;
    // The plugin turned itself off on a page that is not one of our screens' (Home's module arriving after a failure at "/"):
    // nothing of ours is added (finding S1).
    if (shellFailed() && !onOurScreen()) return;
    const url = new URL("plugin/toasty-stash/assets/app/screens.css", document.baseURI);
    url.searchParams.set("v", __TOASTY_BUILD__);
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = url.toString();
    link.setAttribute("data-toasty", "screens-css");
    link.onerror = () => {
      link.remove();
      console.error("[toasty] the screens stylesheet did not load; Home may look wrong", link.href);
    };
    document.head.appendChild(link);
  } catch (e) {
    console.error("[toasty] the screens stylesheet could not be added", e);
  }
}

/** Tests only: forget this page load's objects. */
export function resetScreenServicesForTests(): void {
  built = null;
  detectStarted = false;
}

function buildServices(): ScreenServices {
  const browser = createBrowserPlatform();
  const kv = createTabStorage();
  const platform: Platform = {
    ...browser,
    kv,
    channel: createTabChannel("toasty-stash", kv),
    lock: createTabLock(kv, browser.clock, browser.scheduler),
  };
  const online = createOnlineTracker(typeof navigator === "undefined" ? true : navigator.onLine !== false);
  const session = createSessionWatch();
  const gql = createGqlClient(platform, online, session);
  installSessionNotice(session, gql);
  const stash = createStashData(gql, platform);
  const backend = createBackendClient(gql, platform, session);
  const index = createLibraryIndex(backend, platform);
  const stateEditKinds: StateEditKinds = { ...feedEditKinds, ...forYouEditKinds };
  const store = createUserStore({ backend, stash, platform, stateEditKinds });
  const likes = createSharedLikes(store, platform);
  const folds = createForYouFolds();
  const forYouSettings = createForYouSettings(store, platform);
  const feedback = createForYouFeedback(store, likes, platform);
  const toasts = createToastHost();
  const settingsPrefs = createSettingsPrefs({ store, kv: platform.kv, nowMs: () => platform.clock.nowMs(),
    onDropped: () => toasts.show({ text: text("connectionSaveFailed") }) }); // a setting the store refused: the value reverts, the user is told
  const forYou = createForYouService({
    stash, backend, index, store, likes, settings: forYouSettings, platform,
    stateRevision: () => feedback.stateRevision(),
  });
  // server_session.dart:92: the session starts it, the probe is the server version read (D57.7-8). One for all screens.
  const quietRetry = createQuietRetry({ online, scheduler: platform.scheduler, probe: () => gql.request("Version", {}) });
  const screenSettings = createSettingsSource(stash, { warn: (m: string, d?: unknown) => platform.log.warn("[toasty] " + m, d) }, screenPrefsSource(settingsPrefs));
  setCardPrefsSource(() => screenSettings.get()); // the card callers (Home, Up next, the queue) read the two card settings when they draw
  return {
    platform, online, session, gql, stash, backend, index, store, likes, folds, forYouSettings, feedback, forYou, quietRetry, settingsPrefs,
    screenSettings,
    restore: createListRestore(kv),
    toasts,
  };
}
