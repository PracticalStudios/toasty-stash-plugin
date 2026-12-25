/**
 * Interface file of the core (W0-TYPES-A, fix round 1; interface follow-up 2026-11-13): results and errors, the
 * injected platform, the GraphQL client and the rule-bearing Stash reads, the backend client, the library-copy (index)
 * coordinator, the user store, shared likes, and the play-activity sender.
 *
 * What is BUILT is re-exported from its file (seam S1: `export { x } from "./file"`, `export type { T } from "./file"`,
 * plus `import type` where this file uses the name itself). What is not built is a stub whose body throws
 * `not built: <piece>`.
 *
 * Implemented by (piece: file):
 *   D-01 (built): errors.ts (toastyError, isToastyError, ok, fail, isConnectivityError), online.ts
 *         (createBrowserPlatform with Platform.lifecycle, createOnlineTracker, OnlineTracker, createSessionWatch),
 *         gql.ts (createGqlClient, GqlClientInternal), queries.ts (createStashData incl. StashData.stashSettings,
 *         createPlayActivitySender), backend.ts (createBackendClient, JobFinal).
 *   D-02: src/core/index.ts (LibraryIndex).
 *   ST-01: src/core/store.ts (UserStore), pending.ts (the queue), tabs.ts (createTabChannel, createTabLock).
 *   FD-13: src/feed/actions.ts (SharedLikes; its done-when "a like made on any screen shows on every screen").
 *   E-07 (built):  src/foryou/pool.ts (feedPostOfScene, feedPostOfGallery: the app's feed_items.dart helpers).
 * Called by: every logic piece (HM-01, FD-01, FD-13, RL-02, RL-03, E-07, FY-01, FY-06, SR-01, IN-01, FL-01),
 *   the assembly pieces (they construct the objects), and the test pieces.
 * Scope correction 1 (owner, 2026-11-13, ref/SCOPE-CORRECTION-1.md): there is no plugin settings page. The Android
 *   app's settings are constants (APP_DEFAULTS) or reads of Stash's own settings (StashData.stashSettings); data actions
 *   (build, verify, import of the add-on's data, delete all plugin data) are Stash tasks on Stash's Tasks page.
 * Mirrors: ref/DATA-CONTRACT.md (rules 1-12, play reporting, adaptation rule), src/core/contract.ts, ref/BACKEND-CONTRACT.md
 *   (sections 1, 6, 7 and the section 10 types, transcribed below), app: core/result.dart, feed/state/feed_likes.dart,
 *   feed/state/feed_pending_queues.dart, feed/state/feed_pending_codec.dart, player/service/play_activity_sender.dart.
 *
 * RULES (binding; a type cannot say them):
 * R1  Who may call what. Screen components (*.tsx) never hold a GqlClient, BackendClient or UserStore: they get data
 *     and callbacks from their controller. Logic pieces call Stash only through GqlClient / StashData with the contract's
 *     operation names (no query text outside src/core/contract.ts). Only BackendClient converts ids between the
 *     browser's strings and the backend's integers (checked with /^\d+$/ and Number.isSafeInteger, never a bare
 *     Number()); the engine's IndexCandidate / ProfileRow keep the integers the app's index layer keeps (seam S3).
 *     Only UserStore writes user documents (backend store or fallback store); nobody else calls storePut / storeGet
 *     or touches the plugin settings map key `store`.
 * R2  Synchronous or not. Everything that reaches the network or a timer returns a Promise; everything read from
 *     memory (the store's local copy, likes, index status) is synchronous and has a subscribe().
 * R3  Errors. A Promise of this file RESOLVES with Result<T>; it rejects only for a programming error (a bug). A failure
 *     is a ToastyError with a `kind`, never a thrown string. Abort through an AbortSignal resolves with kind "cancelled".
 * R4  Cancellation. Every network call takes `signal?: AbortSignal`. An abort never undoes a write that already
 *     reached the server (BACKEND-CONTRACT 1.4); writes are made safe by edit ids instead.
 * R5  Injection. Clock, timers, random source, key-value storage, tab channel, tab lock, fetch and the logger come in
 *     through `Platform`, so every piece runs under Node/Vitest without a browser. On a plain-http home address the
 *     page has no crypto.randomUUID, crypto.subtle, clipboard, service worker, wake lock, caches or Web Locks (spike
 *     A-17): nothing here may need them; TabLock is NOT navigator.locks.
 * R6  Settings maps (configuration.ui, a plugin's map) are always read whole, changed in a copy and written whole
 *     (A-11, A-22; DATA-CONTRACT rule 2). StashData.updateUiMap / updatePluginSettings are the only writers.
 * R7  Ids are strings; times are strings as the server sent them; cursors are passed back byte for byte.
 * R8  Only StashData sends a GraphQL document that is not a contract operation (the two batch builders, through
 *     GqlClientInternal.requestDocument); every other caller uses GqlClient.request by operation name.
 * R9  Who listens to what (the hand-offs):
 *     - session lost (HTTP 401, kind "unauthorized"): ONE subscriber, the shell (SH-INT), on SessionWatch; it shows the
 *       session-ended state (reload brings Stash's own login). No other piece reacts to a 401 beyond failing its call.
 *     - connection back: controllers that retry when the connection returns (HM-01, FD-01, RL-03, SR-01, E-07 through
 *       its deps) subscribe to `Online` (the read-only side of the OnlineTracker the assembly builds); the
 *       PlayActivitySender subscribes to resend at once.
 *     - page hidden or leaving: `Platform.lifecycle`. Subscribers: UserStore (hidden: flush("hidden"); leaving:
 *       flush("leave"), which may use BackendClient.storePutBeacon), and whoever holds PlayTrackers (RL-03, IN-01:
 *       releaseAt(position) on "leaving", pause bookkeeping on "hidden").
 */

import type {
  GalleryCardFields,
  JsonMap,
  OperationName,
  OperationTypes,
  SceneCardFields,
  SceneDetailFields,
  ImageCardFields,
} from "./contract";
import type {
  FeedAlgorithmState,
  FeedClock,
  FeedKeyValueStore,
  FeedPost,
  IndexCandidate,
  ProfileRow,
  RandomSource,
} from "../engine/api";
import type { JobFinal } from "./backend";

export { PLUGIN_ID } from "../loader";
export { STASH_SETTING_DEFAULTS, APP_DEFAULTS, BACKEND_CONTRACT, JOB_IDENTIFIERS, STORAGE_KEYS, PASSIVE_EDIT_KIND, BEACON_MAX_BODY_BYTES } from "./constants";
import type { PASSIVE_EDIT_KIND } from "./constants";
export type { RandomSource, FeedClock as Clock, FeedKeyValueStore as KeyValueStore } from "../engine/api";
/** The platform key-value store with the two capabilities the queue of unsent changes needs (BACKEND-CONTRACT 6.7:
 *  one storage key per entry; m9: a failed write must be known). Made by createTabStorage (ST-01 tabs.ts). */
export interface ListedKeyValueStore extends FeedKeyValueStore {
  /** Every key stored now (any order). May throw when storage cannot be read. */
  keys(): string[];
  /** Writes like setString and returns false when the value did not reach the browser's storage (quota, blocked). */
  trySetString(key: string, value: string): boolean;
}

function notBuilt(piece: string): never {
  throw new Error("not built: " + piece);
}

// =====================================================================================================================
// Results and errors (D-01: errors.ts). App: core/result.dart.
// =====================================================================================================================

export type Result<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: ToastyError };

/** The backend's handled error codes (BACKEND-CONTRACT 1.3). */
export type BackendErrorCode =
  | "bad_request" | "unknown_action" | "client_too_old" | "busy" | "not_ready" | "lease_held" | "conflict"
  | "edit_applied" | "epoch_changed" | "too_large" | "user_store_newer" | "stash_unreachable" | "index_reset"
  | "addon_not_found" | "addon_schema_unknown" | "internal";

/**
 * One error type for the whole plugin. Kinds (and the app failure each stands for):
 *  offline        the page cannot reach its server (OfflineFailure)
 *  timeout        no answer within the call's budget (TimeoutFailure)
 *  cancelled      the caller's AbortSignal fired (CancelledFailure)
 *  unauthorized   HTTP 401: session gone; never retried, nothing stored (AuthFailure; DATA-CONTRACT rule 10)
 *  http           another non-200 HTTP status (`status`)
 *  graphql        an `errors` array that is not one of the kinds below (GraphQLValidationFailure)
 *  not_found      ids that no longer exist (`missingIds`; DATA-CONTRACT rule 8)
 *  backend        a handled backend failure (`backendCode`, `retryAfterMs`)
 *  backend_unavailable  the backend does not run (ping failed twice, BACKEND-CONTRACT 1.5)
 *  bad_id         an id that is not a decimal safe integer, refused before sending
 *  store_newer    a document or user file newer than this code (rule V 2, user_store_newer): reads only
 *  storage_full   the fallback store is over its cap (BACKEND-CONTRACT 6.6)
 *  media          a video could not be played (`mediaReason`)
 *  unknown        anything else (UnknownFailure)
 */
export type ToastyErrorKind =
  | "offline" | "timeout" | "cancelled" | "unauthorized" | "http" | "graphql" | "not_found" | "backend"
  | "backend_unavailable" | "bad_id" | "store_newer" | "storage_full" | "media" | "unknown";

export type MediaFailureReason = "source" | "file_missing" | "decode" | "not_allowed" | "aborted";

export interface ToastyError {
  readonly kind: ToastyErrorKind;
  /** For logs and the "copy details" button only; never parsed, never shown as the main text. */
  readonly message: string;
  readonly status?: number;
  readonly backendCode?: BackendErrorCode;
  readonly retryAfterMs?: number;
  readonly missingIds?: ReadonlyArray<string>;
  readonly mediaReason?: MediaFailureReason;
  /** The operation or action that failed. */
  readonly operation?: string;
  readonly cause?: unknown;
}

// Built (D-01 errors.ts). ok / fail build a Result; isConnectivityError = offline or timeout (the app's rule).
export { toastyError, isToastyError, ok, fail, isConnectivityError } from "./errors";

/**
 * Session lost (R9). The GraphQL and backend clients report every ToastyError of kind "unauthorized" here; the shell
 * is the one subscriber. Built (D-01 online.ts createSessionWatch; the two clients take it as an optional argument).
 */
export interface SessionWatch {
  /** True from the first 401 until restore() (or a reload). */
  lost(): boolean;
  /** Called on the first 401, and again by restore(); lost() says which. */
  subscribe(listener: () => void): Unsubscribe;
  /** Called by the clients with every failure; only kind "unauthorized" changes anything. */
  record(error: ToastyError): void;
  /** The login is back (signed in again in another tab): lost() is false again and the next 401 is told anew. */
  restore(): void;
}
export { createSessionWatch } from "./online";

// =====================================================================================================================
// The injected platform (D-01: online.ts for the browser binding; ST-01: tabs.ts for TabChannel / TabLock).
// =====================================================================================================================

export interface Scheduler {
  setTimeout(fn: () => void, ms: number): number;
  clearTimeout(handle: number): void;
}
export interface Logger {
  info(message: string, data?: unknown): void;
  warn(message: string, data?: unknown): void;
  error(message: string, data?: unknown): void;
}
/** BroadcastChannel, falling back to the `storage` event (BACKEND-CONTRACT 7 rule 6). */
export interface TabChannel {
  post(message: JsonMap): void;
  subscribe(listener: (message: JsonMap) => void): Unsubscribe;
  close(): void;
}
/** A cross-tab mutual exclusion that works without Web Locks (A-17). Returns null when the lock was not obtained
 *  within `waitMs` (0 = try once). WARNING: the default that createBrowserPlatform puts in Platform.lock is in-page
 *  only (it does NOT exclude another tab); only the lock from createTabLock (ST-01) is cross-tab. Nothing may rely on
 *  cross-tab exclusion until the assembly has put createTabLock's lock into Platform. */
export interface TabLock {
  run<T>(name: string, opts: { waitMs: number; signal?: AbortSignal }, fn: () => Promise<T>): Promise<T | null>;
}
export type Unsubscribe = () => void;

export interface Platform {
  readonly clock: FeedClock;
  readonly scheduler: Scheduler;
  /** The unseeded source the app draws from in six places (C6); production: a DartRandom seeded once per page load
   *  from crypto.getRandomValues (available on plain http). Tests pass a seeded DartRandom. */
  readonly random: RandomSource;
  /** localStorage-backed in the browser; may be in-memory when storage throws. The assembly passes createTabStorage() (a
   *  ListedKeyValueStore). The store client tests for keys() / trySetString() at run time; without them the queue cannot
   *  be listed and a failed write is not seen (6.7). */
  readonly kv: FeedKeyValueStore;
  readonly channel: TabChannel;
  readonly lock: TabLock;
  readonly fetch: (input: string, init: RequestInit) => Promise<Response>;
  readonly log: Logger;
  /** The page's base (DATA-CONTRACT rule 1): GraphQL URL and media base are built from it. */
  readonly baseUrl: string;
  /** Page hidden / visible / leaving (R9). Required: D-01's createBrowserPlatform fills it; a test platform passes a
   *  fake. */
  readonly lifecycle: PageLifecycle;
}

/** The page's lifecycle: "hidden" / "visible" from visibilitychange, "leaving" from pagehide (also on a reload). */
export type PagePhase = "visible" | "hidden" | "leaving";
export interface PageLifecycle {
  phase(): PagePhase;
  subscribe(listener: (phase: PagePhase) => void): Unsubscribe;
}

/**
 * Built (D-01 online.ts): the browser binding, called once by the shell's assembly (SH-INT), never by a screen.
 * Its `channel` and `lock` are in-page defaults; SH-INT builds
 * `{ ...createBrowserPlatform(), channel: createTabChannel(...), lock: createTabLock(...) }`.
 */
export { createBrowserPlatform, createOnlineTracker } from "./online";
/** OnlineTracker: the recording side (state(), record(), track()); the GraphQL client records every outcome on it.
 *  ConnectivityState: "online" | "offline" | "reconnecting". */
export type { OnlineTracker, ConnectivityState } from "./online";

/** Built (ST-01 tabs.ts, a browser binding: BroadcastChannel, the window's storage event, localStorage).
 *  createTabStorage(): ListedKeyValueStore; createTabChannel(name, kv): TabChannel; createTabLock(kv, clock, scheduler): TabLock. */
export { createTabChannel, createTabLock, createTabStorage } from "./tabs";

/** Reachability as the app's connectivity notion, read-only (D-01 online.ts). Screens and controllers read this side;
 *  only the assembly holds the OnlineTracker. */
export interface Online {
  isOnline(): boolean;
  subscribe(listener: (online: boolean) => void): Unsubscribe;
}

// =====================================================================================================================
// GraphQL (D-01: gql.ts). DATA-CONTRACT rules 1-12 and the adaptation rule are inside the client: callers send the
// contract's 0.31.1 texts by name and always get the 0.31.1 result shape.
// =====================================================================================================================

export interface RequestOptions {
  signal?: AbortSignal;
  /** Overrides the client's default budget for this call. */
  timeoutMs?: number;
}

export type Variables<N extends OperationName> = OperationTypes[N]["variables"];
export type Data<N extends OperationName> = OperationTypes[N]["result"];

/** What the client did to a request beyond sending it (adaptation rule steps 3 and 5). */
export interface AnswerMeta {
  /** The sort asked for was refused; `used` is the fallback key, or null for the server's own order. */
  readonly sortReplaced?: { readonly asked: string; readonly used: string | null };
  /** Input keys dropped for this server version, as `Type.key`. */
  readonly droppedInputKeys?: ReadonlyArray<string>;
}
export interface Answer<T> {
  readonly data: T;
  readonly meta: AnswerMeta;
}

export interface ServerInfo {
  readonly version: string;
  readonly buildHash: string | null;
  /** 0.30, 0.31, 0.32 ... as major*100 + minor (30, 31, 32) for comparisons. */
  readonly minor: number;
}

export interface GqlClient {
  /** One contract operation by name. Writes are listed in WRITE_OPERATIONS; the client never retries a write. */
  request<N extends OperationName>(name: N, variables: Variables<N>, opts?: RequestOptions): Promise<Result<Data<N>>>;
  /** The same, with what the client changed (list screens that show "sorted by X instead"). */
  requestWithMeta<N extends OperationName>(
    name: N,
    variables: Variables<N>,
    opts?: RequestOptions,
  ): Promise<Result<Answer<Data<N>>>>;
  /** The server's version, probed once per page load (Version, then SchemaProbe per version and hash). */
  serverInfo(opts?: RequestOptions): Promise<Result<ServerInfo>>;
}

/** Built (D-01 gql.ts). Returns GqlClientInternal (GqlClient plus requestDocument, R8). Takes OnlineTracker (from
 *  createOnlineTracker). */
export { createGqlClient } from "./gql";
export type { GqlClientInternal } from "./gql";

/** The rules that more than one caller would otherwise rewrite (D-01: queries.ts). */
export interface StashData {
  readonly gql: GqlClient;
  /** FindSceneCardsByIds with DATA-CONTRACT rule 8: missing ids are removed, the request repeated, and reported.
   *  Output keeps the order of `ids`. */
  scenesByIds(ids: ReadonlyArray<string>, opts?: RequestOptions):
    Promise<Result<{ items: SceneCardFields[]; missing: string[] }>>;
  galleriesByIds(ids: ReadonlyArray<string>, opts?: RequestOptions):
    Promise<Result<{ items: GalleryCardFields[]; missing: string[] }>>;
  /** FindSceneDetail; null when the scene does not exist. */
  sceneDetail(id: string, opts?: RequestOptions): Promise<Result<SceneDetailFields | null>>;
  /** FeedGalleryImagesBatch split into requests of at most 16 galleries. Key: gallery id. */
  galleryImages(galleryIds: ReadonlyArray<string>, perGallery: number, opts?: RequestOptions):
    Promise<Result<ReadonlyMap<string, ImageCardFields[]>>>;
  /** GalleryCoverImagesBatch (first 8 images per gallery) split by 16. Key: gallery id. */
  galleryCoverImages(galleryIds: ReadonlyArray<string>, opts?: RequestOptions):
    Promise<Result<ReadonlyMap<string, ReadonlyArray<{ id: string; width: number; height: number; thumbnail: string }>>>>;
  /** The whole configuration.ui map. */
  readUiMap(opts?: RequestOptions): Promise<Result<JsonMap>>;
  /** R6: reads the whole map right before writing, applies `change` to a copy, writes it whole, returns the answer. */
  updateUiMap(change: (ui: JsonMap) => JsonMap, opts?: RequestOptions): Promise<Result<JsonMap>>;
  /** This plugin's settings map (configuration.plugins[PLUGIN_ID]); {} when absent. */
  readPluginSettings(opts?: RequestOptions): Promise<Result<JsonMap>>;
  /** [FALLBACK-ONLY: under an open owner decision (BACKEND-CONTRACT 6.6); no caller; removed with the fallback store in
   *  one step] R6 for the plugin map (ConfigurePlugin). */
  updatePluginSettings(change: (map: JsonMap) => JsonMap, opts?: RequestOptions): Promise<Result<JsonMap>>;
  /** The play-reporting inputs held in configuration.ui (DATA-CONTRACT play reporting 3, 4, 6). */
  playPolicy(opts?: RequestOptions): Promise<Result<ServerPlayPolicy>>;
  /** THE reader of Stash's own settings the plugin uses instead of the app's (scope correction 1, review B-5): reads
   *  playPolicy's two values; a failed read resolves with trackActivity false (a failure never turns play reporting on)
   *  and minimumPlayPercent 0, and logs a warning through the
   *  platform's logger this StashData was made with. Never rejects. (Replaces the free function readStashSettings,
   *  whose logger came from a module-level WeakMap.) */
  stashSettings(opts?: RequestOptions): Promise<StashSettings>;
  /** DATA-CONTRACT rule 6: path and query of a Stash media URL on the page's own origin and base; external URLs as
   *  they are; null and "" become null. Synchronous. */
  mediaUrl(url: string | null | undefined): string | null;
}

export interface ServerPlayPolicy {
  /** configuration.ui trackActivity; missing = on (Stash 0.26.0+). */
  readonly trackActivity: boolean;
  /** configuration.ui minimumPlayPercent; default 0. */
  readonly minimumPlayPercent: number;
  /** The share at which the resume point is saved as 0: always 98. */
  readonly resumeClearPercent: number;
}

/** Built (D-01 queries.ts). Takes GqlClientInternal (from createGqlClient): the two batch reads need requestDocument. */
export { createStashData } from "./queries";

/**
 * Stash's own settings the plugin reads instead of porting the app's (scope correction 1, review B-5). ONE reader
 * (StashData.stashSettings) and ONE defaults table, so no caller picks its own default.
 * No sound field: previews stay muted as in the app; Stash's own "sound on preview" is not read.
 */
export interface StashSettings {
  /** configuration.ui trackActivity; missing = on (Stash 0.26.0+). Gates play reporting. */
  readonly trackActivity: boolean;
  /** configuration.ui minimumPlayPercent. */
  readonly minimumPlayPercent: number;
}
// STASH_SETTING_DEFAULTS and APP_DEFAULTS (the Android app's settings that are not ported, as constants): declared in
// ./constants (re-exported above; seam S1's leaf rule).

// =====================================================================================================================
// Shared item model (app feed/domain/feed_items.dart). Used by the For you service, the Feed, Home and the pager.
// =====================================================================================================================

/** A ranked or listed item with its card: exactly one of scene / gallery is set (FeedItem in the app). */
export interface FeedItem {
  readonly post: FeedPost;
  readonly scene: SceneCardFields | null;
  readonly gallery: GalleryCardFields | null;
}
/** Built (E-07 src/foryou/pool.ts): feed_items.dart feedPostOfScene(s: SceneCardFields): FeedPost and
 *  feedPostOfGallery(g: GalleryCardFields): FeedPost. */
export { feedPostOfScene, feedPostOfGallery } from "../foryou/pool";

// =====================================================================================================================
// Backend: the section 10 types of ref/BACKEND-CONTRACT.md, as the BROWSER sees them after BackendClient's id
// conversion (string ids where the plugin uses ids; candidates and profile rows as the engine's classes, seam S3).
// =====================================================================================================================

// BACKEND_CONTRACT (the contract version), JOB_IDENTIFIERS (the runPluginTask descriptions, typed against PLUGIN_ID),
// STORAGE_KEYS (every localStorage key the contract names) and BEACON_MAX_BODY_BYTES: declared in ./constants.
/** The actions the browser itself starts as tasks (BACKEND-CONTRACT 1.1, 5.7: build, incremental, verify only). */
export type JobAction = "build" | "incremental" | "verify";
/** Value of a `toasty.job.<server>.<action>` key (BACKEND-CONTRACT 1.1, section 10). */
export interface JobStorageValue {
  readonly job_id: string;
  /** 16 to 80 letters or digits, made by the tab that started the job; sent in args_map.run_id. */
  readonly run_id: string;
  readonly started_ms: number;
}
/** Value of a `toasty.qf.*` key (6.7 N4 ruling 1): flushes that answered `internal` on the head alone. */
export interface QueueFailCount {
  readonly n: number;
  readonly last_ms: number;
}
/**
 * One entry of the browser's stored edit queue (BACKEND-CONTRACT 6.7, section 10 PendingEntry): one localStorage key
 * per entry, written once, only deleted. ST-01 writes and reads it; the edit kinds own `data`.
 */
export interface PendingEntry {
  /** The edit id; never changes after creation (at most 80 characters). */
  readonly id: string;
  /** The id of the tab that created it. */
  readonly tab: string;
  /** That tab's own counter (6 digits in the key). */
  readonly seq: number;
  /** UTC ms = max(now, largest created_ms seen); an entry older than 365 days is dropped, never replayed. */
  readonly created_ms: number;
  /** An edit kind of src/feed/api.ts or of the For you tables. */
  readonly kind: string;
  /** The edit's data (owned by the edit kinds). */
  readonly data: unknown;
}

export type UtcTime = string;
/** "scene-12" | "gallery-12" */
export type ItemKey = string;

/** Client-side codes (BACKEND-CONTRACT 1.4, section 10 ClientErrorCode): produced by the data layer, never sent by
 *  the backend. `unauthorized` is an HTTP 401 (DATA-CONTRACT rule 10; ToastyError kind "unauthorized", SessionWatch);
 *  it is never a transport_failure. */
export type ClientErrorCode = BackendErrorCode | "transport_failure" | "backend_unavailable" | "unauthorized";

export interface PingInfo {
  readonly contract: number;
  readonly min_client_contract: number;
  readonly plugin_version: string;
  readonly python_version: string;
  /** sys.executable of the backend: diagnostics only (logs, "copy details"), never shown in a notice. */
  readonly python_executable: string;
  readonly sqlite_version: string;
  readonly data_dir_writable: boolean;
  readonly index_schema_version: number;
  readonly user_schema_version: number;
  readonly user_store_state: "ok" | "newer" | "damaged_recovered" | "missing";
  readonly index_state: "ok" | "missing";
  readonly store_epoch: string;
  readonly server_time: UtcTime;
  readonly server_utc_offset_minutes: number | null;
}
/** BACKEND-CONTRACT 1.5: unknown until the first ping; `old` shows notice C-W10; `unavailable` uses the fallback. */
export type BackendState = "unknown" | "ready" | "old" | "unavailable";

export type IndexPhase = "idle" | "building" | "updating" | "paused" | "failed";
export interface IndexStatus {
  readonly exists: boolean;
  readonly complete: boolean;
  readonly phase: IndexPhase;
  readonly scenes: number;
  readonly galleries: number;
  readonly indexed: number;
  readonly total: number | null;
  readonly library_scenes: number | null;
  readonly library_galleries: number | null;
  readonly pass: "names" | "scenes" | "galleries" | null;
  readonly done: number;
  readonly build_started_at: UtcTime | null;
  /** Raw text cut to 500 characters: diagnostics only, NEVER shown on a screen (BACKEND-CONTRACT 5.7 (c)). */
  readonly build_error: string | null;
  /** The code of the failed build: what the first-load line maps to wording (5.7 (c), section 10). */
  readonly build_error_code: BackendErrorCode | null;
  readonly last_updated: string | null;
  readonly plays_synced_to: UtcTime | null;
  readonly last_verify_at: UtcTime | null;
  readonly aggregates_stored: boolean;
  readonly ranking_share: number;
}
/** The action a task record is for (BACKEND-CONTRACT 5.7 (b), section 10 TaskName). */
export type TaskName = "build" | "incremental" | "verify" | "import_preview" | "import" | "replace" | "delete";
/** One task record (BACKEND-CONTRACT 5.7 (b), section 10 TaskResult). */
export interface TaskResult {
  readonly task: TaskName;
  /** N3: the run's id (from args_map.run_id, else made by the backend); always a valid text. The browser knows the
   *  outcome of a job it started when a record carries its own run_id. */
  readonly run_id: string;
  readonly ok: boolean;
  /** null on success; on failure one of the backend's codes, never free text. Mapped to wording by the browser. */
  readonly code: BackendErrorCode | null;
  /** Informational only (whole seconds): never compared with a job's start time. */
  readonly finished_at: UtcTime;
  /** Logs and diagnostics ONLY: never shown to a user. */
  readonly message: string | null;
  /** Data only: build {scenes, galleries}; verify the counts of VerifyReply; import and preview {docs}; delete
   *  {removed}. */
  readonly details?: JsonMap;
}
export interface TaskStatus {
  readonly lease_held: boolean;
  /** Always recent_results[0], or null when there is none. */
  readonly last_result: TaskResult | null;
  /** N3a: the ten newest task records, newest first; the browser looks for its run_id among them. */
  readonly recent_results: ReadonlyArray<TaskResult>;
}

/**
 * A job the browser started, as followed (BACKEND-CONTRACT 1.1, 5.4, 5.7 (c)). Used for the first-load line (our
 * build job) and the Feed sheet's verify row (our verify job).
 *  idle                  no job of ours known
 *  queued                our job is READY in Stash's jobQueue behind other jobs (no time-out: true information)
 *  running               our job is RUNNING (or the lease is held / index.phase is building, for the build)
 *  result                a record among status.task.recent_results carries our run_id: the outcome (ok, or code)
 *  ended_without_result  the job ended (FINISHED, or findJob answers null) and no record carries our run_id: a failed
 *                        run with no code. Never concluded for a job followed without a saved run_id (N3b).
 *  stopped               findJob reported CANCELLED (the user's stop on Stash's Tasks page)
 * Following a RUNNING job stops after 30 minutes (1.4): the state returns to idle. Never read from the job's `error`.
 * A job of ours followed WITHOUT a saved run_id (found by its identifier after a reload, or in a tab whose key is missing
 * or names another job: N3b) is queued or running while it waits or runs and idle afterwards: never result,
 * ended_without_result or stopped.
 */
export type JobRunState =
  | { readonly kind: "idle" }
  | { readonly kind: "queued" }
  | { readonly kind: "running" }
  | { readonly kind: "result"; readonly result: TaskResult }
  | { readonly kind: "ended_without_result" }
  | { readonly kind: "stopped" };
/** Plain JSON aggregates (keys are ids as text, already strings on the wire). */
export interface Precomputed {
  readonly totalScenes: number;
  readonly scenesPlayed: number;
  readonly maxPlayCount: number;
  readonly totalPlayDuration: number;
  readonly basePlayRate: number;
  readonly tagPlayRates: Readonly<Record<string, number>>;
  readonly performerPlayRates: Readonly<Record<string, number>>;
  readonly studioPlayRates: Readonly<Record<string, number>>;
  readonly tagShares: Readonly<Record<string, number>>;
  readonly performerShares: Readonly<Record<string, number>>;
  readonly studioShares: Readonly<Record<string, number>>;
}
export interface DbStateWire {
  readonly tagCoverage: number;
  readonly performerCoverage: number;
  readonly ratingCoverage: number;
  readonly studioCoverage: number;
  readonly playDataCoverage: number;
  readonly lastDetected: UtcTime;
}
export type CandidateSort =
  | `random_${number}` | "random" | "date" | "created_at" | "updated_at" | "rating" | "play_count" | "title";
export interface CandidatesQuery {
  readonly sort: CandidateSort;
  readonly type: "all" | "scenes" | "galleries";
  /** 1..1000 (default 384 = FeedConstants.candidatePoolSize). */
  readonly perPage: number;
  /** Counts from 0 (never Stash's page, which counts from 1). */
  readonly page?: number;
  readonly cursor?: string | null;
  /** Item keys only (the browser never sends bare numbers); at most 2000. */
  readonly excluded?: ReadonlyArray<ItemKey>;
}
export interface CandidatesPage {
  readonly items: ReadonlyArray<IndexCandidate>;
  readonly cursor: string | null;
  readonly wrapped: { readonly scenes: boolean; readonly galleries: boolean };
}
export interface InitSession {
  readonly index: IndexStatus;
  readonly store_epoch: string;
  readonly session_seed: number;
  readonly docs: Readonly<Record<string, StoredDoc>>;
  readonly profile_rows: ReadonlyArray<ProfileRow>;
  readonly precomputed: Precomputed;
  readonly db_state: DbStateWire;
  readonly candidates: ReadonlyArray<IndexCandidate>;
  readonly cursor: string | null;
  readonly timings: Readonly<Record<string, number>>;
}
export interface BuildReply {
  readonly skipped?: boolean;
  readonly reason?: string;
  readonly resumed: boolean;
  readonly live: boolean;
  readonly scenes: number;
  readonly galleries: number;
}
export interface IncrementalReply {
  readonly mode: "incremental" | "skipped" | "needs_build";
  readonly reason?: "cooldown" | "build_running" | "no_cursor";
  readonly cooldown_remaining_ms?: number;
  readonly scenes: number;
  readonly galleries: number;
  readonly names: { readonly tags: number; readonly performers: number };
  readonly plays: { readonly synced: number | null; readonly failed: boolean };
  readonly verify: "skipped" | "ran" | "failed";
}
export interface VerifyReply {
  readonly stash_scenes: number;
  readonly stash_galleries: number;
  readonly feed_scenes: number;
  readonly feed_galleries: number;
  readonly match?: boolean;
  readonly stale?: boolean;
  readonly skipped?: boolean;
  readonly extras_pruned?: number;
  readonly extras_retained?: number;
  readonly missing_added?: number;
}

// ---- user store wire types (BACKEND-CONTRACT 6 and 10) --------------------------------------------------------------

export interface StoredDoc {
  readonly revision: number;
  readonly updated_at: UtcTime;
  readonly writer?: string;
  /** Absent when the caller's `known` revision matched. */
  readonly value?: JsonMap;
}
export type EpochReason = "created" | "deleted" | "recovered";
export interface StoreGetQuery {
  readonly keys?: ReadonlyArray<string>;
  readonly epoch?: string;
  readonly known?: Readonly<Record<string, number>>;
  readonly checkEdits?: ReadonlyArray<string>;
}
export interface StoreGetReply {
  readonly store_epoch: string;
  readonly epoch_changed?: boolean;
  readonly epoch_reason?: EpochReason;
  readonly docs: Readonly<Record<string, StoredDoc>>;
  readonly applied_edit_ids: ReadonlyArray<string>;
  readonly store: { readonly schema_version: number; readonly state: "ok" | "newer" | "damaged_recovered" };
}
/** No settle field: the server keeps applied ids for at least 400 days; the browser never replays an edit older than
 *  365 days (orchestrator decision 2026-11-13, contracts re-review point 2). */
export interface StorePutCommand {
  readonly writer: string;
  readonly epoch: string;
  readonly editIds: ReadonlyArray<string>;
  readonly docs: ReadonlyArray<{ readonly key: string; readonly baseRevision: number; readonly value: JsonMap }>;
  readonly force?: boolean;
}
/** A store_put either lands or comes back with one of the three refusals the store client replays on. */
export type StorePutOutcome =
  | { readonly kind: "written"; readonly store_epoch: string;
      readonly docs: ReadonlyArray<{ readonly key: string; readonly revision: number; readonly updated_at: UtcTime }> }
  | { readonly kind: "conflict"; readonly store_epoch: string; readonly applied_edit_ids: ReadonlyArray<string>;
      readonly conflicts: ReadonlyArray<{ readonly key: string; readonly revision: number;
        readonly updated_at: UtcTime | null; readonly value: JsonMap | null }> }
  | { readonly kind: "edit_applied"; readonly store_epoch: string; readonly applied_edit_ids: ReadonlyArray<string>;
      readonly docs: Readonly<Record<string, StoredDoc>> }
  | { readonly kind: "epoch_changed"; readonly store_epoch: string; readonly epoch_reason: EpochReason;
      readonly docs: Readonly<Record<string, StoredDoc>> };
// Delete all data and the import of the earlier add-on's data are Stash tasks only (scope correction 1 item 6;
// BACKEND-CONTRACT 5.7): the browser has no call, reply type or option for them (no source path either).

/**
 * The backend client (BACKEND-CONTRACT 1-6). Owns the envelope (`action`, `contract`, request ids), the timeouts of
 * 1.4, the id conversion (R1), the ping rule of 1.5 and the task transport (runPluginTask with the identifier
 * description JOB_IDENTIFIERS and a run_id, findJob, jobQueue). Handled failures arrive as ToastyError kind "backend"
 * with backendCode; the four store refusals are NOT errors: storePut returns them as StorePutOutcome.
 * No screen stops a job (Stash's Tasks page does); data actions are Stash tasks.
 * Callers: UserStore (store*), LibraryIndex (status, build, incremental, verify, prune, followJob), E-07 and
 * FD-01 (initSession, candidates, profileData, precomputed, dbState), PlayActivitySender (recordPlay). Nobody else.
 */
export interface BackendClient {
  /** Last known state; "unknown" before detect(). */
  state(): BackendState;
  /** True while the state is still "unknown" but the first ping of the running detection failed with an error answer (the program is absent or
   *  refuses; the second ping may still succeed). A first ping that only timed out does not count: a slow healthy backend may still answer. The listeners are told when this becomes true. Optional (a test double may omit it). */
  firstPingFailed?(): boolean;
  /** True while the state is still "unknown" and the first ping of the running detection ran out of time (no answer yet; the backend may still be starting). */
  firstPingTimedOut?(): boolean;
  subscribe(listener: (state: BackendState) => void): Unsubscribe;
  /** The ping rule of 1.5 (ping, 1 s wait, one 15 s retry). Called at plugin start (there is no settings page). */
  detect(opts?: RequestOptions): Promise<BackendState>;
  ping(opts?: RequestOptions): Promise<Result<PingInfo>>;
  status(opts?: RequestOptions): Promise<Result<{ index: IndexStatus; task: TaskStatus }>>;
  initSession(q: { seed?: number; perPage?: number; docs?: ReadonlyArray<string> }, opts?: RequestOptions):
    Promise<Result<InitSession>>;
  candidates(q: CandidatesQuery, opts?: RequestOptions): Promise<Result<CandidatesPage>>;
  profileData(q: { limit?: number }, opts?: RequestOptions): Promise<Result<ReadonlyArray<ProfileRow>>>;
  precomputed(opts?: RequestOptions): Promise<Result<{ precomputed: Precomputed; version: number }>>;
  dbState(opts?: RequestOptions): Promise<Result<DbStateWire>>;
  /** As an operation (short) or a task (long, survives the tab): `asTask` true returns the job id. */
  build(q: { force?: boolean; asTask: boolean }, opts?: RequestOptions): Promise<Result<BuildReply | { jobId: string }>>;
  incremental(q: { force?: boolean; asTask: boolean }, opts?: RequestOptions):
    Promise<Result<IncrementalReply | { jobId: string }>>;
  verify(q: { deep?: boolean; force?: boolean }, opts?: RequestOptions): Promise<Result<VerifyReply | { jobId: string }>>;
  /** String ids in, converted here; each list at most 200. */
  prune(q: { sceneIds: ReadonlyArray<string>; galleryIds: ReadonlyArray<string> }, opts?: RequestOptions):
    Promise<Result<{ deleted: number; retained: number }>>;
  /** Only after a successful SceneAddPlay, with its count (DATA-CONTRACT play reporting 5). */
  recordPlay(q: { sceneId: string; playCount: number }, opts?: RequestOptions):
    Promise<Result<{ changed: boolean; deferred: boolean }>>;
  /** The READY or RUNNING job of one of our actions, found by its identifier (JOB_IDENTIFIERS; a second tab joins it). */
  findRunningTask(task: JobAction, opts?: RequestOptions): Promise<Result<string | null>>;
  /** Polls FindJob every 2 s until the job is no longer READY, RUNNING or STOPPING (a missing job counts as done), or
   *  30 minutes of RUNNING pass (`gaveUp`). `onTick` hears each polled status. The OUTCOME is
   *  `JobFinal.outcome` (computed here from status.task.recent_results by run_id: result, ended_without_result, stopped, or
   *  idle after the 30-minute give-up and for N3b); D-02 puts it into IndexView.buildRun / verifyRun and never reads
   *  recent_results itself. */
  followJob(jobId: string, opts?: RequestOptions & { onTick?: (status: string, progress: number | null) => void }):
    Promise<Result<JobFinal>>;
  storeGet(q: StoreGetQuery, opts?: RequestOptions): Promise<Result<StoreGetReply>>;
  storePut(cmd: StorePutCommand, opts?: RequestOptions): Promise<Result<StorePutOutcome>>;
  /** The UTF-8 byte length of the complete request body storePutBeacon would send for `cmd` (BACKEND-CONTRACT 1.4).
   *  ST-01 uses it to pick the longest prefix of the stored queue (in order) that fits BEACON_MAX_BODY_BYTES. */
  storePutBodyBytes(cmd: StorePutCommand): number;
  /**
   * Page leave only: a keepalive POST of the store_put that returns BEFORE knowing whether it landed. `true` means
   * "attempted", nothing more. Sends nothing and returns false when storePutBodyBytes(cmd) > BEACON_MAX_BODY_BYTES or
   * the backend is unavailable. A beacon NEVER acknowledges an edit: the edit stays in the persisted queue until a later
   * storeGet with checkEdits (or a refused storePut with edit_applied) reports it applied.
   */
  storePutBeacon(cmd: StorePutCommand): boolean;
}

/** Built (D-01 backend.ts). JobFinal: { status (information only), error (never shown), gaveUp, outcome: JobRunState }. */
export { createBackendClient } from "./backend";
export type { JobFinal } from "./backend";

// =====================================================================================================================
// The library copy (index) as the browser sees it: rule B-BACKGROUND (start when a page opens and the copy is due,
// single flight, cooldowns, follow a task with followJob, first-load line). D-02: src/core/index.ts.
// =====================================================================================================================

export type IndexTrigger = "page_open" | "pull" | "list_restarted";
export interface IndexView {
  readonly backend: BackendState;
  /** null until the first status read, and always null while the backend is unavailable. */
  readonly status: IndexStatus | null;
  readonly task: TaskStatus | null;
  /** A job or operation holding the lease, or a job of ours READY or RUNNING. */
  readonly running: boolean;
  /** Our automatic build job (BACKEND-CONTRACT 1.1, 5.7 (c)): "queued" while it waits READY behind other Stash jobs
   *  (the first-load line's "queued", distinct from "building"); "result" with ok false, "ended_without_result" and
   *  "stopped" keep the line's "not built" state while the index is empty. */
  readonly buildRun: JobRunState;
  /** Our verify job, started by the Feed sheet's "Verify index" row (5.4); followed only while `watchVerify(true)`. */
  readonly verifyRun: JobRunState;
  /** True once a complete library copy has existed for this server (first_load_line.dart:21, 103-131). Rules for the
   *  data piece D-02, which stores it per server; read by E-07 and HM-05:
   *  - set the first time `status.complete` is true for this server (not "when a build job of ours ends");
   *  - never cleared: not by a reset, not by deleting the plugin's data, not by a failed or forced rebuild, not by a
   *    reload (the app never clears it either);
   *  - read synchronously when the view is created, so `view()` never reports false for a server whose first copy was
   *    done (no "false until an asynchronous read answers");
   *  - if the flag cannot be stored, it is kept for this page load. */
  readonly copyDone: boolean;
}
/**
 * AT MOST ONE JOB OF OURS (interface batch 5 item 24, from BACKEND-CONTRACT 1.1, 5.4, 5.7). Our three job actions
 * (build, incremental, verify) never overlap from the browser: before starting any of them, D-02 looks up our jobs of
 * ALL three identifiers (findRunningTask for build, incremental AND verify, plus the job this page already follows);
 * if one is READY or RUNNING it starts none and joins or waits for that one. 5.7 (2) only describes what Stash WOULD do
 * with a second start (it queues behind the first and runs at its turn: a second forced verify or build runs again);
 * that is the contract's account of a Tasks-page double start, not a licence for the browser to queue a second job.
 * Not part of the interface: no dispose (one LibraryIndex per page load, never torn down; every timer goes through the
 * injected Platform.scheduler, so a test reads pending timers from its fake; batch 5 item 23); no update outcome in
 * IndexView (no component row shows one: C-H07 reads buildRun, C-F44 verifyRun; batch 5 item 22).
 */
export interface LibraryIndex {
  view(): IndexView;
  subscribe(listener: (view: IndexView) => void): Unsubscribe;
  /** Start a build or an update when due (cooldowns as the app; a pull forces one). Never awaits the work. Starts
   *  nothing while a job of ours of ANY action (verify included) is READY or RUNNING: it follows that job instead and
   *  decides again when it has ended (the rule above). */
  refresh(trigger: IndexTrigger): void;
  /** Look without starting (the plugin's build indicator on a page where no screen asks the index anything: the watch
   *  page and search results after a direct load). Runs the first part of a refresh only: back-end check when its state is
   *  still unknown (ping), then join a job of ours if one exists (findRunningTask for build, incremental, verify; then
   *  followJob), else read `status` once; while another job holds the lease it asks again every OTHERS_POLL_MS, and after a
   *  failed read or a lost follow it retries on the usual delays, both again as observe. It never starts a task or an
   *  operation (no build, incremental, verify or prune call), never decides "due", never re-detects an unavailable
   *  backend, and a real refresh() queued behind it still runs as a real one. Never awaits.
   *  With a copy already known to exist it looks at nothing, unless `read` asks (the settings page shows the counts). */
  observe(opts?: { readonly read?: boolean }): void;
  /** Resolves when the copy is complete, or with the current view after `timeoutMs` (the app's ready(timeout)). */
  ready(timeoutMs: number, opts?: RequestOptions): Promise<IndexView>;
  /** The Feed sheet's "Verify index" row (force: true; BACKEND-CONTRACT 5.4) and the weekly deep verify (force:
   *  false). Starts the verify task (runPluginTask, JOB_IDENTIFIERS.verify, args deep and force, a new run_id saved
   *  under STORAGE_KEYS.jobPrefix) unless a job of ours is already READY or RUNNING, which it joins; resolves once the
   *  task is started or joined. Progress and outcome: IndexView.verifyRun. JOIN includes OUR VERIFY JOB ITSELF
   *  (batch 5 item 24): a second verify() while our verify job is READY or RUNNING (this page, another tab, before a
   *  reload; found by JOB_IDENTIFIERS.verify) starts no second task; it follows that job, and verifyRun reports it
   *  with that job's run_id. A build or update of ours READY or RUNNING is joined the same way (a finished build is
   *  itself a full verify, IX-215). */
  verify(opts: { force: boolean }): Promise<Result<void>>;
  /** The Feed sheet open (true) or closed (false): while open, the verify job is looked up by its identifier every
   *  2 s and verifyRun follows it; closing stops the polling, reopening looks the job up again (5.4). D-02 sets
   *  verifyRun to idle on watchVerify(false) unless the job is still queued or running (feed/api.ts FeedVerifyRow). */
  watchVerify(open: boolean): void;
  /** Report ids a read found missing (DATA-CONTRACT rule 8); batched to `prune`, at most 200 per session. */
  reportMissing(ids: { scenes?: ReadonlyArray<string>; galleries?: ReadonlyArray<string> }): void;
}
/** Built (D-02 index.ts). createLibraryIndex(backend: BackendClient, platform: Platform): LibraryIndex. */
export { createLibraryIndex } from "./index";

// =====================================================================================================================
// The user store (ST-01: store.ts, pending.ts, tabs.ts). One interface over the backend store and the fallback store
// (Stash's plugin settings map, BACKEND-CONTRACT 6.6); which one is in use is invisible to callers.
// =====================================================================================================================

/** The documents (scope correction 1: no "app_prefs"; the Android app's settings are APP_DEFAULTS). */
export type DocKey = "likes" | "learning" | "feed_settings" | "never_show" | "hidden_items" | "reels_prefs" | "home_prefs" | "learning_backup";

export interface NamedRefDoc { readonly id: string; readonly name: string }
export interface DocBase { readonly v: number; readonly legacy_state_version?: number; readonly [unknown: string]: unknown }

/** Type-only brand that makes the preferences documents distinct (review N07): a ReelsPrefsDoc is not a HomePrefsDoc.
 *  Never present at run time; ST-01 does not write it. */
declare const docBrand: unique symbol;
export interface DocBrand<K extends string> { readonly [docBrand]?: K }

export interface ReelsPrefsDoc extends DocBase, DocBrand<"reels_prefs"> {
  readonly reels_sort?: string;
  readonly reels_sort_dir?: "asc" | "desc";
  readonly reels_loop?: boolean;
  readonly reels_auto_advance?: boolean;
  readonly reels_fill_screen?: boolean;
  readonly reels_filter_name?: string | null;
  readonly reels_filter_id?: string | null;
  readonly reels_filter_criteria?: string | null;
  readonly reels_picks?: string | null;
  readonly reels_volume?: number;
  readonly reels_muted?: boolean;
}
export interface HomePrefsDoc extends DocBase, DocBrand<"home_prefs"> { readonly last_chip?: string }

/** The documents a caller reads directly. The five that make up the Feed state (likes, learning, feed_settings,
 *  never_show, hidden_items) are read through UserStore.feedState() as the engine's FeedAlgorithmState, never as
 *  raw documents (one decoder: E-05 migrateState, plus ST-01's split and join of 6.0).
 *  The values have every stored key optional; read them through ONE resolver per document so nobody picks its own
 *  default: reels_prefs through readReelsPrefs (src/reels/types.ts, RL-02), home_prefs by `last_chip ?? null`. */
export interface PrefsDocs {
  readonly reels_prefs: ReelsPrefsDoc;
  readonly home_prefs: HomePrefsDoc;
}
export type PrefsDocKey = keyof PrefsDocs;

/**
 * An edit: JSON data with an id made when the edit is created (BACKEND-CONTRACT 6.2; app PendingStateEdit with
 * describeEdit / editId / tagEdit / itemEdit / feedOwnEdit, feed_pending_codec.dart: `{d, id, t, i, o}`).
 * Serializable, so the queue survives a reload.
 */
export interface StateEditEntry {
  readonly target: "state";
  /** The edit's data; `d.k` names its kind: the Feed's deliberate kinds ("like", "meh", "set", "hide", "reset",
   *  "unhideAll"), PASSIVE_EDIT_KIND ("passive", with `steps`), or a For you kind (forYouEditKinds). The Feed's data
   *  shapes are FeedEditData in src/feed/api.ts. */
  readonly d: { readonly k: string; readonly [field: string]: unknown };
  readonly id: string;
  /** The supersede tag of the own group (feed_pending_cap.dart). */
  readonly t?: string;
  /** The item key a like / meh step is about (one item's steps count as one op). */
  readonly i?: string;
  /** Feed-own group (settings, playback, hide, Show hidden, reset). */
  readonly o?: boolean;
  /** Creation time, UTC ms: an edit older than 365 days is never replayed. */
  readonly at: number;
}
/** Per-key set on one preferences document (merge rule "per-key"). `null` removes the key (= default). */
export interface PrefsEditEntry {
  readonly target: "prefs";
  readonly doc: "reels_prefs" | "home_prefs";
  readonly set: Readonly<Record<string, unknown>>;
  readonly id: string;
  readonly at: number;
}
export type StoreEdit = StateEditEntry | PrefsEditEntry;

/**
 * The batching rule (review ruling Q-B11), binding for FD-01 and ST-01:
 * - a DELIBERATE action (like, meh, hide, set, reset, unhideAll, every For you edit) is one edit, saved at once
 *   (`edit(e, { immediate: true })`);
 * - PASSIVE work (the Feed's "interaction", "commitPage", "seedShown" and "clearShown" steps) is collected by the Feed controller in
 *   memory and written as ONE edit of kind PASSIVE_EDIT_KIND per save-policy window (FeedSavePolicy's debounce), and
 *   at once before any deliberate edit and on flush; its `d` is `{ k: "passive", steps: [...] }`, steps in order;
 * - the store MAY merge two ADJACENT passive edits into one (concatenating `steps`, keeping the first id and recording
 *   both ids as applied together); it NEVER merges across a deliberate edit, so the queue order of deliberate actions
 *   is kept. With this, the 200-edit cap is reached only by 200 deliberate actions while offline, as in the app.
 * PASSIVE_EDIT_KIND ("passive") is declared in ./constants (re-exported above).
 */
export interface PassiveEditData {
  readonly k: typeof PASSIVE_EDIT_KIND;
  /** Each step is one of the Feed's passive steps (src/feed/api.ts FeedPassiveStep "interaction" | "commitPage" |
   *  "seedShown" | "clearShown"), applied in order by feedEditKinds.passive; a step the code does not know leaves the
   *  state unchanged (it never stops the sender: the edit's kind is "passive"). */
  readonly steps: ReadonlyArray<{ readonly k: string; readonly [field: string]: unknown }>;
}

/**
 * How a state edit kind is applied: a pure function of the latest state and the edit's data (never closes over
 * anything, so a replay after a reload gives the same result). Unknown kind: the store logs and drops the edit.
 * Kinds are supplied at construction: FD-13 / FD-01 the Feed kinds (src/feed, declared by W0-TYPES-B), FY-01 the For
 * you kinds (src/foryou/api.ts forYouEditKinds).
 */
export type StateEditApplier = (state: FeedAlgorithmState, d: StateEditEntry["d"]) => FeedAlgorithmState;
export type StateEditKinds = Readonly<Record<string, StateEditApplier>>;

export type StorePhase =
  /** reading; feedState() returns the local copy (instant start) or null */
  | "loading"
  | "ready"
  /** the last read failed: no save writes defaults over the server (IX-186); edits queue */
  | "read_failed";
/** The store's notices (shown only inside the three screens and search; one that arises on a Stash page is held and
 *  shown on the next of them, BACKEND-CONTRACT 6.7 m9). Wording keys: shell/api.ts STORE_NOTICE_TEXT. */
export type StoreNotice =
  /** Epoch reason "deleted" or "created" (6.5): local copy and queue discarded, starting fresh. One-time. */
  | "deleted_elsewhere"
  /** Epoch reason "recovered" (6.5): the user file was damaged and reset; the queue is kept and replayed. One-time. */
  | "data_reset"
  /** Fallback merged into the backend (6.6 step 4). One-time. FALLBACK-ONLY. */
  | "moved_to_backend"
  /** Rule V 2 (6.0): a document's `v` is newer than this code: reads only, writes held; a reload fixes it. Lasting. */
  | "newer_document"
  /** user_store_newer (1.3): the user file is newer than the backend: writes refused; update the plugin. Lasting. */
  | "newer_user_file"
  /** Fallback over its cap. Lasting. FALLBACK-ONLY. */
  | "storage_full"
  /** 6.7 m9: writing the stored queue or the local copy failed: the latest edits live only in this tab's memory and are
   *  lost if the tab closes. Lasting: leaves when every edit held in memory has been written to the stored queue (or
   *  acknowledged by the backend). */
  | "changes_not_stored"
  /** 6.7: 200 or more user-intent edits wait in the stored queue (the soft limit; they stay). Lasting. */
  | "changes_waiting"
  /** 6.7: 1,000 user-intent edits wait: a new one is refused. Lasting. */
  | "queue_full"
  /** 6.2: queued edits older than 365 days were dropped (one notice per page load that dropped any). One-time. */
  | "old_changes_dropped";
export interface StoreStatus {
  readonly phase: StorePhase;
  readonly transport: "backend" | "fallback" | "none";
  /** Edits not yet acknowledged by a store. */
  readonly pending: number;
  /** Documents held read-only because their `v` is newer than this code. */
  readonly readOnlyDocs: ReadonlyArray<DocKey>;
  /** BACKEND-CONTRACT 6.7 ruling 2: the oldest waiting entry has an edit kind this code does not know (written by a newer
   *  version in another tab): the sender stops before it and waits. While true, SH-INT shows ScreenNotice `updated`
   *  (C-W10, "reload to finish the update"); it is not a StoreNotice and never `newer_document`. */
  readonly unknownKindWaiting: boolean;
  /** Every notice that holds now, in this order (the screen shows the first): changes_not_stored, queue_full, newer_user_file, newer_document, deleted_elsewhere, data_reset, old_changes_dropped, storage_full, moved_to_backend, changes_waiting. A lasting notice leaves when its cause ends; a one-time notice leaves through dismissNotice. */
  readonly notices: ReadonlyArray<StoreNotice>;
  /** Notice C-W-DROPPED (6.7 N4), ONCE PER DROPPED ENTRY: the ids of entries dropped after an accepted probe whose
   *  notice has not been dismissed yet (kept across page loads and tabs, so a second loss is never hidden by an
   *  earlier notice). Oldest first. */
  readonly dropped: ReadonlyArray<string>;
}
export type StoreChange =
  | { readonly kind: "state"; readonly state: FeedAlgorithmState; readonly fromOtherTab: boolean }
  | { readonly kind: "prefs"; readonly doc: PrefsDocKey; readonly fromOtherTab: boolean }
  | { readonly kind: "status"; readonly status: StoreStatus };

export interface UserStore {
  status(): StoreStatus;
  /** The Feed state joined from its five documents (BACKEND-CONTRACT 6.0 "Mapping back"), local copy plus every
   *  queued edit applied; null only before the first local copy or read. Synchronous.
   *  After `edit()`, callers take the new state from here, never from an engine outcome's `state` (otherwise the
   *  change is applied twice). How ST-01 splits a state into documents: it reads `state.toJson()` ONLY through the
   *  engine's `jget` / `jsonEntries` (toJson returns an ordered Map, JsonOrderedMap; obj[key] and Object.keys read
   *  nothing on it), maps the keys by the table of BACKEND-CONTRACT 6.0, and writes plain JSON objects (key order
   *  kept) as document values. */
  feedState(): FeedAlgorithmState | null;
  /** A preferences document with defaults for missing keys (rule V); synchronous. */
  prefs<K extends PrefsDocKey>(doc: K): PrefsDocs[K];
  subscribe(listener: (change: StoreChange) => void): Unsubscribe;
  /** Make an edit id: `<run>.<time-base36>-<counter-base36>` (no randomUUID). */
  newEditId(): string;
  /** Apply locally at once (subscribers hear it synchronously), queue, and save per the save policy. `immediate`
   *  saves now (a deliberate action); otherwise debounced (FeedSavePolicy). Follows the batching rule above
   *  (PASSIVE_EDIT_KIND). An edit older than 365 days (`at`) is never replayed. Synchronous. */
  edit(edit: StoreEdit, opts?: { immediate?: boolean }): void;
  /** Resolves when every edit queued before the call is acknowledged or has been kept for a later retry. Called by
   *  the store itself on Platform.lifecycle (R9): "hidden" saves now; "leave" also tries storePutBeacon, whose edits
   *  stay queued (persisted) until a later read reports them applied. */
  flush(reason: "hidden" | "leave" | "deliberate"): Promise<Result<void>>;
  /** Re-read now (tab became visible, another tab announced a write). */
  refresh(opts?: RequestOptions): Promise<Result<void>>;
  /** The C-W-DROPPED notice of one dropped entry was dismissed: its id leaves StoreStatus.dropped (everywhere). */
  dismissDropped(editId: string): void;
  /** A one-time notice was dismissed (held across page loads like StoreStatus.dropped). */
  dismissNotice(n: StoreNotice): void;
  // Scope correction 1: no exportAll / importAll / deleteAll in the browser (they are Stash tasks). The store still
  // reacts to epoch_changed with reason "deleted" (a delete run as a task): it drops its local copy and queue and
  // sets the notice "deleted_elsewhere".
}

/**
 * ST-01 INTERNAL, UNDER AN OPEN OWNER DECISION (the fallback store may be removed): the fallback store's JSON text in
 * Stash's plugin settings map, key `store` (BACKEND-CONTRACT 6.6). Typed here only so ST-01's tests and B-INT share one
 * shape; no other piece reads or writes it (R1). Checked: no interface outside UserStore depends on it (the reviewer's
 * grep and mine: only this type, StoreStatus.transport "fallback", the notices "moved_to_backend" / "storage_full" and
 * the error kind "storage_full" mention it); removing it touches no other interface.
 * move_owner / move_started_at: the lock-free claim for the move to the backend (Web Locks are missing on plain http,
 * A-17); being added to the contract in its fix round, so optional here.
 */
export interface FallbackStoreText {
  readonly fmt: 1;
  readonly epoch: string;
  readonly store_rev: number;
  readonly writer: string;
  readonly saved_at: UtcTime;
  readonly docs: Readonly<Record<string, { readonly revision: number; readonly updated_at: UtcTime; readonly value: JsonMap }>>;
  /** edit id -> applied_at ms; carried into the backend during the move. */
  readonly applied: Readonly<Record<string, number>>;
  readonly seeded_from: { readonly epoch: string; readonly revisions: Readonly<Record<string, number>> } | null;
  readonly moved_to_backend_at: UtcTime | null;
  readonly move_owner?: string | null;
  readonly move_started_at?: UtcTime | null;
}

export interface UserStoreDeps {
  readonly backend: BackendClient;
  readonly stash: StashData;
  readonly platform: Platform;
  readonly stateEditKinds: StateEditKinds;
}
/** Built (ST-01 store.ts). */
export { createUserStore } from "./store";

// =====================================================================================================================
// Shared likes (FD-13; app feed/state/feed_likes.dart, D36.6): one set of liked keys, every screen. A like is a
// state edit of kind "like" (learning included), so Home, Reels, the Feed and the pager show the same set at once.
// =====================================================================================================================

export interface SharedLikes {
  /** Liked item keys ("scene-12"); synchronous. */
  liked(): ReadonlySet<ItemKey>;
  isLiked(key: ItemKey): boolean;
  subscribe(listener: (liked: ReadonlySet<ItemKey>) => void): Unsubscribe;
  /** Like or unlike `post`. `watchedFraction` (scenes) gives the like strength (InteractionSignals.likeStrength);
   *  an unlike has strength 0. Saved at once and bumps the For you revision (D231). */
  setLiked(post: FeedPost, liked: boolean, opts?: { watchedFraction?: number | null }): void;
}
/** Built (src/core/likes.ts). */
export { createSharedLikes } from "./likes";

// =====================================================================================================================
// Play activity sender (D-01 queries.ts; app player/service/play_activity_sender.dart; DATA-CONTRACT play reporting
// 3-7). The timing (when to save) is the PlayTracker of src/player/api.ts.
// =====================================================================================================================

export interface PlaySave {
  readonly sceneId: string;
  /** Seconds; already 0 when at or past resumeClearPercent. */
  /** Null: leave the stored resume point as it is (a list playing a video from the beginning, before it reaches that point). */
  readonly resumeTimeSec: number | null;
  /** Playing time since the last save, seconds; null under 1 ms. */
  readonly playDurationSec: number | null;
  /** Add one play in this save (at most once per tracker). */
  readonly addPlay: boolean;
}
export interface PlayActivitySender {
  /** SceneSaveActivity, then (if addPlay) SceneAddPlay, then backend recordPlay with Stash's returned count.
   *  The caller has already passed the three-condition gate (PlayGate). A failure because the server cannot be
   *  reached is kept per scene and sent again in order (newest resume point wins, durations add up, counted plays
   *  kept); another failure is logged and dropped. Never rejects. */
  send(save: PlaySave): Promise<void>;
  /** Waiting saves, for the page-leave flush. */
  pending(): number;
}
/** Built (D-01 queries.ts). `online` (optional): the tracker's read side; when it turns online the waiting saves are
 *  resent at once. The signature (stash, backend, platform, online?) is the built one and is right. */
export { createPlayActivitySender } from "./queries";

/** DATA-CONTRACT play reporting 6: nothing is sent unless all three hold. */
export interface PlayGate {
  /** Always APP_DEFAULTS.savePlayHistory (true): the app's switch is not ported (scope correction 1). */
  readonly savePlayHistory: boolean;
  /** StashSettings.trackActivity (the same value as ServerPlayPolicy.trackActivity). */
  readonly serverTrackActivity: boolean;
  /** The queue is a marker queue (Reels never is today). */
  readonly markerQueue: boolean;
}
