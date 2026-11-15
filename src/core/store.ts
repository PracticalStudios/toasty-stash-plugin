/**
 * ST-01 store.ts: the user store client in the browser (interface: src/core/api.ts UserStore, createUserStore and their
 * neighbors; rules: ref/BACKEND-CONTRACT.md 1.3, 1.4, 1.5 (c), 6.0-6.5, 6.7, 7; ref/INTERFACES-CORE.md S6, S6a, S7, S8).
 *
 * What it does:
 * - keeps a local copy of the documents (value, revision, store epoch) for an instant start (6.0 "Local copy");
 * - exposes the Feed state joined from five documents (6.0 "Mapping back") plus every queued edit applied, and the two
 *   preference documents;
 * - queues every edit in the shared stored queue (pending.ts, 6.7 N1) and flushes it in order from the head with one
 *   store_put per flush (6.7 "One flush = one store_put"), never skipping, deleting an entry only after an acknowledgment;
 * - replays on conflict / edit_applied / epoch_changed (section 7, 6.5), checks applied ids after a reload (7 rule 3);
 * - drops an entry only in the cases 6.7 lists, each with its log line and notice;
 * - pings every 5 minutes while the queue is not empty, once for the whole browser (1.5 (c), `toasty.lastPing`);
 * - hears other tabs through Platform.channel (7 rule 6) and the page lifecycle through Platform.lifecycle (R9).
 *
 * NOT built (open owner decision, BACKEND-CONTRACT 6.6 and everything FALLBACK-ONLY): the fallback store in Stash's
 * plugin settings, the move to the backend, `learning_backup`, the notices `moved_to_backend` and `storage_full`.
 *
 * Every clock read, timer, random value and storage access goes through Platform; nothing here touches a browser global.
 */
import type {
  BackendClient, DocKey, PendingEntry, Platform, PrefsDocKey, PrefsDocs, PrefsEditEntry, Result, StateEditEntry,
  StateEditKinds, StoreChange, StoredDoc, StoreEdit, StoreNotice, StorePutCommand, StoreStatus, ToastyError, Unsubscribe,
  UserStore, UserStoreDeps, EpochReason, KeyValueStore, ListedKeyValueStore,
} from "./api";
import type { FeedAlgorithmState } from "../engine/api";
import type { JsonMap } from "./contract";
import { isJsonObject, jget, jsonEntries, migrateState } from "../engine/api";
import { BEACON_MAX_BODY_BYTES, STORAGE_KEYS } from "./constants";
import { clientErrorCode, fail, ok, toastyError } from "./errors";
import { PendingQueue, QUEUE_LIMITS, QueueUnreadable, hasKeyListing, isExpired, isPassiveKind } from "./pending";
import type { QueueItem } from "./pending";

// =====================================================================================================================
// Constants (contract choices; each names its source)
// =====================================================================================================================

/** 6.7 "Flush triggers" (1): a user-intent edit flushes 500 ms after the edit (debounce). */
const INTENT_DEBOUNCE_MS = 500;
/** 6.7 "Flush triggers" (2): passive edits only: 5 s after the last one, or at once when 20 are waiting. */
const PASSIVE_DEBOUNCE_MS = 5_000;
const PASSIVE_BURST = 20;
/** Section 7 rule 2 d: at most 5 attempts per write, 50 to 200 ms random wait between. */
const REPLAY_ATTEMPTS = 5;
const REPLAY_WAIT_MIN_MS = 50;
const REPLAY_WAIT_SPAN_MS = 151;
/** 1.5 (c): ping at most every 5 minutes while the stored queue holds an entry, for the whole browser. */
const PING_EVERY_MS = 5 * 60 * 1000;
/** 1.4 table (`busy`: "the store client decides"; `transport_failure`: "for store_put: repeat with the same edit ids"):
 *  after a send of the queue fails with one of these, ONE chain of retries of the whole queue, each wait counted from the
 *  failed answer before it (sends 2, 10 and 60 s after the first failure when answers are instant), never sooner than the
 *  answer's `retry_after_ms`; then the 1.5 (c) ping rule carries on. Three extra store_put calls per failure at most. */
const RETRY_CHAIN_GAPS_MS: ReadonlyArray<number> = [2_000, 8_000, 50_000];
/** The kind under which a PrefsEditEntry is queued (the store applies it itself: per-key set). */
const PREFS_KIND = "prefs";
/** 6.2: an edit id is at most 80 characters. */
const MAX_EDIT_ID = 80;
/** Rule V (6.0): the highest content version `v` this code knows, per document. All documents are at version 1. */
const KNOWN_DOC_VERSION: Readonly<Record<string, number>> = {
  likes: 1, learning: 1, feed_settings: 1, never_show: 1, hidden_items: 1, reels_prefs: 1, home_prefs: 1,
};
const FEED_DOCS = ["likes", "learning", "feed_settings", "never_show", "hidden_items"] as const;
const PREFS_DOCS: ReadonlyArray<PrefsDocKey> = ["reels_prefs", "home_prefs"];
/** The notice order of StoreStatus.notices (api.ts). */
const NOTICE_ORDER: ReadonlyArray<StoreNotice> = [
  "changes_not_stored", "queue_full", "newer_user_file", "newer_document", "deleted_elsewhere", "data_reset", "old_changes_dropped",
  "storage_full", "moved_to_backend", "changes_waiting",
];
const ONE_TIME_NOTICES: ReadonlyArray<StoreNotice> = ["deleted_elsewhere", "data_reset", "old_changes_dropped"];

/** 6.0: state keys that stay in the browser (never a document key); FE2 of src/feed/api.ts keeps them elsewhere. */
const LOCAL_ONLY_KEYS: ReadonlySet<string> = new Set(["version", "cachedProfile", "coldCache", "dbState", "lastUpdated", "scrollIndex"]);
/** 6.0: state keys mapped to a document other than learning's top level. */
const MAPPED_KEYS: ReadonlySet<string> = new Set([
  "overlay", "likeEvidence", "feedInteractions", "recentlyShown", "likedItems", "mehItems", "settings", "neverShow", "hiddenItems",
]);
/** learning document keys that are not "unknown keys" of the state. */
const LEARNING_OWN_KEYS: ReadonlySet<string> = new Set(["v", "legacy_state_version", "overlay", "likeEvidence", "feedInteractions", "recentlyShown"]);
/** 6.0 rule V / feed_state.dart:223-224: settings keys dropped when legacy_state_version < 2. */
const LEGACY_SETTINGS_DROP = ["freshnessBoost", "durationPreference", "newVsClassic"];
const LEGACY_WEIGHTS_DROP = ["unplayed", "play", "duration"];

type Obj = Record<string, unknown>;
interface BaseDoc { readonly revision: number; readonly updated_at: string; readonly value: unknown }
type PrefsValues = { [K in PrefsDocKey]: Obj };

// =====================================================================================================================
// JSON helpers (S6a: the state's JSON is read only through jget / jsonEntries)
// =====================================================================================================================

/** A JSON value with every Map turned into a plain object (key order of the Map kept as far as a plain object can). */
function toPlain(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(toPlain);
  if (typeof v === "bigint") return Number(v);
  if (isJsonObject(v)) {
    const out: Obj = {};
    for (const [k, x] of jsonEntries(v)) if (x !== undefined) out[k] = toPlain(x);
    return out;
  }
  return v;
}
function asObj(v: unknown): Obj {
  return isJsonObject(v) ? (toPlain(v) as Obj) : {};
}
/** A stable text of a JSON value (sorted keys): used only to decide whether a document changed. */
function canon(v: unknown): string {
  if (Array.isArray(v)) return "[" + v.map(canon).join(",") + "]";
  if (isJsonObject(v)) {
    const entries = jsonEntries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return "{" + entries.map(([k, x]) => JSON.stringify(k) + ":" + canon(x)).join(",") + "}";
  }
  if (typeof v === "bigint") return String(v);
  return JSON.stringify(v ?? null);
}

// =====================================================================================================================
// Split and join (BACKEND-CONTRACT 6.0)
// =====================================================================================================================

function docVersion(value: unknown): number {
  const v = isJsonObject(value) ? jget(value, "v") : undefined;
  return typeof v === "number" && Number.isFinite(v) ? v : 1; // rule V 1: no `v` = version 1
}

/** Documents to the engine's state (6.0 "Mapping back"; rule V 1 and 4; the legacy rule for imported settings). */
function joinState(docs: ReadonlyMap<string, BaseDoc>): FeedAlgorithmState {
  const raw = new Map<string, unknown>();
  raw.set("version", 3);
  const learning = asObj(docs.get("learning")?.value);
  const likes = asObj(docs.get("likes")?.value);
  raw.set("overlay", learning.overlay);
  raw.set("feedInteractions", learning.feedInteractions);
  raw.set("recentlyShown", learning.recentlyShown);
  raw.set("likedItems", likes.liked);
  raw.set("mehItems", likes.meh);
  if (docs.has("feed_settings")) {
    const fs = asObj(docs.get("feed_settings")?.value);
    const legacy = fs.legacy_state_version;
    delete fs.v;
    delete fs.legacy_state_version;
    if (typeof legacy === "number" && legacy < 2) {
      for (const k of LEGACY_SETTINGS_DROP) delete fs[k];
      if (isJsonObject(fs.advancedWeights)) {
        const aw = asObj(fs.advancedWeights);
        for (const k of LEGACY_WEIGHTS_DROP) delete aw[k];
        fs.advancedWeights = aw;
      }
    }
    raw.set("settings", fs);
  }
  if (docs.has("never_show")) {
    const ns = asObj(docs.get("never_show")?.value);
    raw.set("neverShow", { performers: ns.performers, studios: ns.studios, tags: ns.tags });
  }
  if (docs.has("hidden_items")) raw.set("hiddenItems", asObj(docs.get("hidden_items")?.value).keys);
  // learning top level: moreLikeThis, lessLikeThis, forYouPaused and every unknown key (kept as they are)
  for (const [k, v] of Object.entries(learning)) {
    if (LEARNING_OWN_KEYS.has(k) || LOCAL_ONLY_KEYS.has(k) || MAPPED_KEYS.has(k)) continue;
    raw.set(k, v);
  }
  if (learning.likeEvidence !== undefined) raw.set("likeEvidence", learning.likeEvidence);
  return migrateState(raw);
}

/** Unknown keys of a stored document, kept when this code rewrites it (rule V 3: unknown keys are kept). */
function unknownOf(value: unknown, own: ReadonlyArray<string>): Obj {
  const o = asObj(value);
  for (const k of own) delete o[k];
  return o;
}

/** The engine's state to the five documents (6.0 table "Where every key of the app's saved state goes"). */
function splitState(state: FeedAlgorithmState, base: ReadonlyMap<string, BaseDoc>): Record<(typeof FEED_DOCS)[number], Obj> {
  const j = state.toJson();
  const get = (k: string): unknown => toPlain(jget(j, k));
  const learning: Obj = { v: KNOWN_DOC_VERSION.learning };
  learning.overlay = get("overlay");
  const evidence = jget(j, "likeEvidence");
  if (evidence !== undefined) learning.likeEvidence = toPlain(evidence);
  learning.feedInteractions = get("feedInteractions");
  learning.recentlyShown = get("recentlyShown");
  for (const [k, v] of jsonEntries(j)) {
    if (LOCAL_ONLY_KEYS.has(k) || MAPPED_KEYS.has(k) || v === undefined) continue;
    learning[k] = toPlain(v); // moreLikeThis, lessLikeThis, forYouPaused, and unknown keys
  }
  const likes: Obj = { ...unknownOf(base.get("likes")?.value, ["v", "liked", "meh"]), v: KNOWN_DOC_VERSION.likes,
    liked: get("likedItems") ?? [], meh: get("mehItems") ?? [] };
  const settings = asObj(jget(j, "settings"));
  const feedSettings: Obj = { v: KNOWN_DOC_VERSION.feed_settings, ...settings };
  feedSettings.v = KNOWN_DOC_VERSION.feed_settings;
  const ns = asObj(jget(j, "neverShow"));
  const neverShow: Obj = { ...unknownOf(base.get("never_show")?.value, ["v", "performers", "studios", "tags"]),
    v: KNOWN_DOC_VERSION.never_show, performers: ns.performers ?? [], studios: ns.studios ?? [], tags: ns.tags ?? [] };
  const hiddenRaw = get("hiddenItems");
  const hidden: Obj = { ...unknownOf(base.get("hidden_items")?.value, ["v", "keys"]), v: KNOWN_DOC_VERSION.hidden_items,
    keys: Array.isArray(hiddenRaw) ? hiddenRaw : [] };
  return { likes, learning, feed_settings: feedSettings, never_show: neverShow, hidden_items: hidden };
}

function prefsOf(docs: ReadonlyMap<string, BaseDoc>): PrefsValues {
  const out = {} as PrefsValues;
  for (const k of PREFS_DOCS) {
    const o = asObj(docs.get(k)?.value);
    if (o.v === undefined) o.v = 1; // rule V 1
    out[k] = o;
  }
  return out;
}

// =====================================================================================================================
// Entries
// =====================================================================================================================

class UnknownKind extends Error {}
class BadEntry extends Error {}

interface Applied { readonly state: FeedAlgorithmState; readonly prefs: PrefsValues }

function entryKindOf(edit: StoreEdit): string {
  return edit.target === "prefs" ? PREFS_KIND : edit.d.k;
}

/** One queued entry applied to (state, prefs). Throws UnknownKind, BadEntry, or whatever the applier throws. */
function applyEntry(kinds: StateEditKinds, cur: Applied, e: PendingEntry): Applied {
  const data = e.data as Partial<StoreEdit> | null;
  if (typeof data !== "object" || data === null) throw new BadEntry("entry data is not an object");
  if (e.kind === PREFS_KIND) {
    const p = data as Partial<PrefsEditEntry>;
    if (p.target !== "prefs" || (p.doc !== "reels_prefs" && p.doc !== "home_prefs") || !isJsonObject(p.set)) {
      throw new BadEntry("prefs entry has no doc or set");
    }
    const next: Obj = { ...cur.prefs[p.doc] };
    for (const [k, v] of jsonEntries(p.set)) {
      if (k === "v") continue;
      if (v === null) delete next[k]; else next[k] = toPlain(v);
    }
    next.v = KNOWN_DOC_VERSION[p.doc];
    return { state: cur.state, prefs: { ...cur.prefs, [p.doc]: next } };
  }
  const applier = Object.prototype.hasOwnProperty.call(kinds, e.kind) ? kinds[e.kind] : undefined;
  if (applier === undefined) throw new UnknownKind(e.kind);
  const s = data as Partial<StateEditEntry>;
  if (s.target !== "state" || !isJsonObject(s.d) || s.d.k !== e.kind) throw new BadEntry("state entry does not match its kind");
  const next = applier(cur.state, s.d);
  if (next === null || typeof next !== "object") throw new BadEntry("applier returned no state");
  return { state: next, prefs: cur.prefs };
}

/** The flush's prefix: entries in order, the documents they produce, and why it stopped early (if it did). */
interface Plan {
  readonly items: QueueItem[];
  readonly docs: Array<{ key: string; baseRevision: number; value: Obj }>;
  readonly stop: { readonly item: QueueItem; readonly reason: "unknown" | "throws" | "corrupt" | "readonly" } | null;
}

/** The N4 class of a refusal code (6.7 table). */
type RefusalClass = "transient" | "non_transient" | "internal" | "not_entry";
function refusalClass(e: ToastyError): { cls: RefusalClass; code: string } {
  const code = clientErrorCode(e);
  switch (code) {
    case "too_large": case "bad_request": return { cls: "non_transient", code };
    case "internal": return { cls: "internal", code };
    case "unknown_action": case "client_too_old": case "user_store_newer": case "unauthorized": return { cls: "not_entry", code };
    case null: return { cls: "transient", code: e.kind };
    default: return { cls: "transient", code }; // busy, lease_held, not_ready, index_reset, stash_unreachable, transport_failure, backend_unavailable
  }
}

// =====================================================================================================================
// The store
// =====================================================================================================================

/** BACKEND-CONTRACT 6.x and 7 (see the file comment). */
export function createUserStore(deps: UserStoreDeps): UserStore {
  return new UserStoreImpl(deps);
}

/** The channel message every store of this plugin posts (BACKEND-CONTRACT 7 rule 6). */
interface StoreMessage {
  readonly toasty: "store"; readonly server: string; readonly ev: "queue" | "written" | "epoch" | "notice";
  /** With ev "notice": the dropped-entry id the user dismissed (every tab forgets it, F1). */
  readonly dismissed?: string;
}

class UserStoreImpl implements UserStore {
  private readonly platform: Platform;
  private readonly backend: BackendClient;
  private readonly kinds: StateEditKinds;
  private readonly kv: KeyValueStore;
  private readonly server: string;
  private readonly queue: PendingQueue;
  private readonly tab: string;
  private readonly run: string;
  private readonly pageLoadMs: number;
  private editCounter = 0;
  private seq = 0;

  // documents
  private epoch: string | null = null;
  private base = new Map<string, BaseDoc>();
  private phase: StoreStatus["phase"] = "loading";

  // the view (base + queue)
  private view: FeedAlgorithmState | null = null;
  private prefsView: PrefsValues;
  private viewSig = "";
  private hasView = false;

  // status inputs
  private intentWaiting = 0;
  private passiveWaiting = 0;
  private totalWaiting = 0;
  private newerUserFile = false;
  private unknownBlocked = false;
  private localCopyFailed = false;
  private storageReadFailed = false;
  /** The largest created_ms of the last successful read of the stored queue (6.7 Order while storage cannot be read). */
  private lastReadMaxCreated = 0;
  /** M-S5: edit ids acknowledged in this page; an entry whose key could not be removed is skipped, never sent again. */
  private readonly acked = new Set<string>();
  /** The epoch last written to its own key (B3 a), so an unchanged epoch is not written again on every read. */
  private savedEpoch: string | null = null;
  private readonly droppedMemory = new Map<string, number>();
  /** Dropped ids whose notice key reached storage: a missing key then means another tab dismissed it (F1). */
  private readonly droppedStored = new Set<string>();
  private readonly oneTimeMemory = new Set<StoreNotice>();
  private lastStatus: StoreStatus;
  private lastStatusText = "";

  private readonly listeners = new Set<(change: StoreChange) => void>();

  // the runner (one store_put in flight per tab, 6.7)
  private current: Promise<RunResult> | null = null;
  private next: Promise<RunResult> | null = null;
  private refreshWanted = false;
  private checkEditsWanted = true;

  // timers
  private intentTimer: number | null = null;
  private passiveTimer: number | null = null;
  private pingTimer: number | null = null;
  private pinging = false;

  // the retry chain after a failed send (RETRY_CHAIN_GAPS_MS; one per tab, started only by a send of this tab's own edit)
  /** Counts this tab's accepted edits. */
  private editGen = 0;
  /** The editGen up to which this tab's edits are settled (sent, or their failure has started a chain). */
  private chainGen = 0;
  /** -1: no chain; otherwise the index of the retry that is waiting (0, 1, 2). */
  private chainStep = -1;
  private retryTimer: number | null = null;
  /** The next run was asked for by the retry timer. */
  private retryDue = false;
  /** Of the run in progress: the last store_put of the queue failed with a chain code (its answer's retry_after_ms). */
  private runFailure: { readonly retryAfterMs: number } | null = null;
  /** Of the run in progress: a store_put of the queue was accepted. */
  private runWritten = false;

  constructor(deps: UserStoreDeps) {
    this.platform = deps.platform;
    this.backend = deps.backend;
    this.kinds = deps.stateEditKinds;
    this.kv = deps.platform.kv;
    this.server = deps.platform.baseUrl;
    this.queue = new PendingQueue(this.kv, this.server, this.platform.log);
    this.pageLoadMs = this.platform.clock.nowMs();
    this.tab = this.randomId(10);
    this.run = this.randomId(8);
    this.prefsView = prefsOf(this.base);
    this.lastStatus = this.computeStatus();
    this.lastStatusText = JSON.stringify(this.lastStatus);

    this.loadLocalCopy();
    this.recompute(false);

    this.platform.lifecycle.subscribe((phase) => {
      if (phase === "hidden") void this.flush("hidden");
      else if (phase === "leaving") void this.flush("leave");
      else if (phase === "visible") void this.refresh(); // 7 rule 6: another device is noticed when a tab becomes visible
    });
    this.platform.channel.subscribe((m) => this.onMessage(m));
    this.backend.subscribe((state) => {
      // 6.7 trigger (4): the backend became ready: read (with check_edits, 7 rule 3) and flush
      if (state === "ready" || state === "old") { this.checkEditsWanted = true; this.refreshWanted = true; void this.requestRun(); }
      else {
        if (state === "unavailable" && this.phase === "loading") this.phase = "read_failed";
        this.updateStatus();
      }
    });
    const st = this.backend.state();
    if (st === "ready" || st === "old") void this.requestRun();
    else if (st === "unavailable") { this.phase = "read_failed"; this.updateStatus(); }
    // "unknown": the assembly's detect() runs first (1.5 rule 1); the subscription above starts the read.
    this.schedulePing();
  }

  // ---------------------------------------------------------------------------------------------------------------
  // keys of our own (not contract keys; none starts with a STORAGE_KEYS prefix)
  // ---------------------------------------------------------------------------------------------------------------

  private stKey(name: string): string { return STORAGE_KEYS.storeCopyPrefix + this.server + "." + name; }
  private noticeKey(n: StoreNotice): string { return this.stKey("notice." + n); }
  private droppedPrefix(): string { return this.stKey("dropped."); }
  /** B3 (a): the store epoch in its own small key, written before the (large) local copy, so it is known at the next load
   *  even when the local copy could not be stored. */
  private epochKey(): string { return this.stKey("epoch"); }
  /** The browser-wide epoch marker (6.5: once per epoch): {epoch, at_ms, cleared_ms?}; an older plugin wrote the bare epoch. */
  private markerKey(): string { return this.stKey("epochDone"); }

  private readMarker(): { epoch: string; at_ms: number | null; cleared_ms: number | null } | null {
    let raw: string | null = null;
    try { raw = this.kv.getString(this.markerKey()); } catch { return null; }
    if (raw === null) return null;
    try {
      const v = JSON.parse(raw) as unknown;
      if (isJsonObject(v)) {
        const o = v as Obj;
        if (typeof o.epoch !== "string") return null;
        return {
          epoch: o.epoch,
          at_ms: typeof o.at_ms === "number" ? o.at_ms : null,
          cleared_ms: typeof o.cleared_ms === "number" ? o.cleared_ms : null,
        };
      }
    } catch { /* the bare form */ }
    return { epoch: raw, at_ms: null, cleared_ms: null };
  }

  /** B3: the time of the last discard of the whole queue (6.5 deleted / created) in any tab of this browser, or null.
   *  An entry created before it was made before the deletion and is never applied (in any tab, across reloads). */
  private clearedMs(): number | null {
    return this.readMarker()?.cleared_ms ?? null;
  }

  private saveEpoch(): void {
    if (this.epoch === null || this.epoch === this.savedEpoch) return;
    if (this.trySet(this.epochKey(), this.epoch)) this.savedEpoch = this.epoch;
    else this.platform.log.warn("store: the store epoch could not be kept in browser storage");
  }

  private randomId(n: number): string {
    const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
    let s = "";
    for (let i = 0; i < n; i++) s += chars.charAt(this.platform.random.nextInt(chars.length));
    return s;
  }

  private trySet(key: string, value: string): boolean {
    try {
      if (hasKeyListing(this.kv)) return this.kv.trySetString(key, value);
      this.kv.setString(key, value);
      return true;
    } catch {
      return false;
    }
  }

  // ---------------------------------------------------------------------------------------------------------------
  // local copy (6.0 "Local copy and invalidation"; m9 when it cannot be written)
  // ---------------------------------------------------------------------------------------------------------------

  private loadLocalCopy(): void {
    // B3 (a): the epoch's own key. When the local copy is missing, unreadable or of another epoch, the epoch still comes
    // from it (base empty, no view yet), so the first read compares epochs and the epoch rule (6.5) runs.
    let keptEpoch: string | null = null;
    try { keptEpoch = this.kv.getString(this.epochKey()); } catch { keptEpoch = null; }
    if (keptEpoch === "") keptEpoch = null;
    this.savedEpoch = keptEpoch;
    const epochOnly = (): void => { if (keptEpoch !== null) this.epoch = keptEpoch; };
    let raw: string | null = null;
    try { raw = this.kv.getString(this.stKey("docs")); } catch (e) {
      this.platform.log.warn("store: local copy unreadable", String(e));
      epochOnly();
      return;
    }
    if (raw === null) { epochOnly(); return; }
    try {
      const v = JSON.parse(raw) as { epoch?: unknown; docs?: unknown };
      if (typeof v.epoch !== "string" || !isJsonObject(v.docs)) { epochOnly(); return; }
      if (keptEpoch !== null && keptEpoch !== v.epoch) { epochOnly(); return; } // a copy of an older epoch: not shown
      const docs = new Map<string, BaseDoc>();
      for (const [k, d] of Object.entries(v.docs as Obj)) {
        if (!isJsonObject(d)) continue;
        const o = d as Obj;
        if (typeof o.revision !== "number") continue;
        docs.set(k, { revision: o.revision, updated_at: typeof o.updated_at === "string" ? o.updated_at : "", value: o.value });
      }
      this.epoch = v.epoch;
      this.base = docs;
      this.hasView = true;
    } catch {
      this.platform.log.warn("store: local copy is not valid JSON; ignored");
      epochOnly();
    }
  }

  private saveLocalCopy(): void {
    if (this.epoch === null) return;
    const docs: Obj = {};
    for (const [k, d] of this.base) docs[k] = { revision: d.revision, updated_at: d.updated_at, value: d.value };
    const ok = this.trySet(this.stKey("docs"), JSON.stringify({ epoch: this.epoch, docs }));
    if (!ok && !this.localCopyFailed) this.platform.log.warn("store: local copy could not be written (browser storage full or blocked)");
    this.localCopyFailed = !ok;
  }

  // ---------------------------------------------------------------------------------------------------------------
  // reading the queue (365-day rule on every read, 6.2)
  // ---------------------------------------------------------------------------------------------------------------

  private readItems(): QueueItem[] | null {
    let items: QueueItem[];
    try {
      items = this.queue.read();
      this.storageReadFailed = false;
    } catch (e) {
      if (!this.storageReadFailed) this.platform.log.warn("store: stored queue unreadable; nothing is sent until it can be read", e instanceof QueueUnreadable ? e.message : String(e));
      this.storageReadFailed = true;
      return null;
    }
    const now = this.platform.clock.nowMs();
    const cleared = this.clearedMs();
    const kept: QueueItem[] = [];
    for (const it of items) {
      if (it.entry !== null && this.acked.has(it.entry.id)) continue; // M-S5: acknowledged; its key could not be removed
      if (cleared !== null && it.createdMs < cleared) {
        // B3: made before the plugin's data was deleted (a tab discarded the queue then): never applied
        this.queue.remove(it.key);
        this.platform.log.info("store: a change made before the plugin's data was deleted was discarded", { kind: it.entry?.kind ?? null, id: it.entry?.id ?? it.key });
        continue;
      }
      if (isExpired(it.createdMs, now)) {
        this.queue.remove(it.key);
        this.platform.log.warn("store: queued edit older than 365 days dropped", { kind: it.entry?.kind ?? null, id: it.entry?.id ?? it.key });
        this.setOneTime("old_changes_dropped");
      } else {
        kept.push(it);
      }
    }
    this.intentWaiting = 0;
    this.passiveWaiting = 0;
    this.lastReadMaxCreated = 0;
    for (const it of kept) {
      if (it.createdMs > this.lastReadMaxCreated) this.lastReadMaxCreated = it.createdMs;
      if (it.entry !== null && isPassiveKind(it.entry.kind)) this.passiveWaiting++; else this.intentWaiting++;
    }
    this.totalWaiting = kept.length;
    return kept;
  }

  // ---------------------------------------------------------------------------------------------------------------
  // the view: local copy / server documents plus every queued entry, in order
  // ---------------------------------------------------------------------------------------------------------------

  private recompute(fromOtherTab: boolean): void {
    const items = this.readItems();
    if (items === null) { this.updateStatus(); return; }
    const sig = (this.epoch ?? "") + "|" + [...this.base].map(([k, d]) => k + ":" + d.revision).join(",") + "|" + items.map((i) => i.key).join(",");
    if (sig === this.viewSig && this.view !== null) { this.updateStatus(); return; }
    this.viewSig = sig;
    if (!this.hasView) { this.updateStatus(); return; } // null until the first local copy or read
    let cur: Applied = { state: joinState(this.base), prefs: prefsOf(this.base) };
    for (const it of items) {
      if (it.entry === null) continue;
      try { cur = applyEntry(this.kinds, cur, it.entry); } catch { /* the flush handles it (6.7 N4); the view skips it */ }
    }
    const prefsBefore = this.prefsView;
    this.view = cur.state;
    this.prefsView = cur.prefs;
    this.emit({ kind: "state", state: cur.state, fromOtherTab });
    for (const d of PREFS_DOCS) {
      if (canon(prefsBefore[d]) !== canon(cur.prefs[d])) this.emit({ kind: "prefs", doc: d, fromOtherTab });
    }
    this.updateStatus();
  }

  // ---------------------------------------------------------------------------------------------------------------
  // status and notices
  // ---------------------------------------------------------------------------------------------------------------

  private readOnlyDocs(): DocKey[] {
    const out: DocKey[] = [];
    for (const [k, d] of this.base) {
      const known = KNOWN_DOC_VERSION[k];
      if (known !== undefined && docVersion(d.value) > known) out.push(k as DocKey);
    }
    return out;
  }

  private setOneTime(n: StoreNotice): void {
    this.oneTimeMemory.add(n);
    if (!this.trySet(this.noticeKey(n), "1")) this.platform.log.warn("store: notice could not be kept in browser storage", n);
    this.post("notice");
  }

  private oneTimeHolds(n: StoreNotice): boolean {
    try {
      if (this.kv.getString(this.noticeKey(n)) !== null) return true;
    } catch { /* unreadable: memory decides */ }
    return this.oneTimeMemory.has(n) && !this.dismissedMemory.has(n);
  }
  private readonly dismissedMemory = new Set<StoreNotice>();

  private droppedIds(): string[] {
    const inStorage = new Map<string, number>();
    let listed = false;
    if (hasKeyListing(this.kv)) {
      try {
        const prefix = this.droppedPrefix();
        for (const key of (this.kv as ListedKeyValueStore).keys()) {
          if (!key.startsWith(prefix)) continue;
          const raw = this.kv.getString(key);
          if (raw === null) continue;
          inStorage.set(key.slice(prefix.length), Number(raw) || 0);
        }
        listed = true;
      } catch { /* unreadable: memory only */ }
    }
    if (listed) {
      // F1 (dismissDropped "everywhere"): an id this tab stored whose key is gone was dismissed in another tab
      for (const id of [...this.droppedStored]) {
        if (!inStorage.has(id)) { this.droppedStored.delete(id); this.droppedMemory.delete(id); }
      }
    }
    const found = new Map<string, number>(this.droppedMemory);
    for (const [id, at] of inStorage) found.set(id, at);
    return [...found].sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1)).map(([id]) => id);
  }

  private computeStatus(): StoreStatus {
    const readOnly = this.readOnlyDocs();
    const holds = new Set<StoreNotice>();
    if (this.intentWaiting >= QUEUE_LIMITS.hardIntent) holds.add("queue_full");
    if (this.newerUserFile) holds.add("newer_user_file");
    if (readOnly.length > 0) holds.add("newer_document");
    for (const n of ONE_TIME_NOTICES) if (this.oneTimeHolds(n)) holds.add(n);
    if (this.queue.memoryCount() > 0 || this.localCopyFailed) holds.add("changes_not_stored");
    if (this.intentWaiting >= QUEUE_LIMITS.softIntent) holds.add("changes_waiting");
    return {
      phase: this.phase,
      transport: this.backend.state() === "unavailable" ? "none" : "backend",
      pending: this.totalWaiting,
      readOnlyDocs: readOnly,
      unknownKindWaiting: this.unknownBlocked,
      notices: NOTICE_ORDER.filter((n) => holds.has(n)),
      dropped: this.droppedIds(),
    };
  }

  private updateStatus(): void {
    const s = this.computeStatus();
    const text = JSON.stringify(s);
    if (text === this.lastStatusText) return;
    this.lastStatus = s;
    this.lastStatusText = text;
    this.emit({ kind: "status", status: s });
  }

  private emit(change: StoreChange): void {
    for (const l of [...this.listeners]) {
      try { l(change); } catch (e) { this.platform.log.error("store: a subscriber threw", String(e)); }
    }
  }

  private post(ev: StoreMessage["ev"], dismissed?: string): void {
    const m: StoreMessage = dismissed === undefined ? { toasty: "store", server: this.server, ev } : { toasty: "store", server: this.server, ev, dismissed };
    try { this.platform.channel.post(m as unknown as JsonMap); } catch { /* other tabs re-read on their next trigger */ }
  }

  private onMessage(m: unknown): void {
    if (!isJsonObject(m)) return;
    const msg = m as Partial<StoreMessage>;
    if (msg.toasty !== "store" || msg.server !== this.server) return;
    if (msg.ev === "queue") { this.recompute(true); this.schedulePing(); }
    else if (msg.ev === "written" || msg.ev === "epoch") { this.refreshWanted = true; void this.requestRun(); }
    else {
      if (typeof msg.dismissed === "string") { this.droppedMemory.delete(msg.dismissed); this.droppedStored.delete(msg.dismissed); }
      this.updateStatus();
    }
  }

  // ---------------------------------------------------------------------------------------------------------------
  // public API
  // ---------------------------------------------------------------------------------------------------------------

  status(): StoreStatus {
    return this.lastStatus;
  }

  feedState(): FeedAlgorithmState | null {
    return this.hasView ? this.view : null;
  }

  prefs<K extends PrefsDocKey>(doc: K): PrefsDocs[K] {
    return this.prefsView[doc] as unknown as PrefsDocs[K];
  }

  subscribe(listener: (change: StoreChange) => void): Unsubscribe {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  newEditId(): string {
    return this.run + "." + this.platform.clock.nowMs().toString(36) + "-" + (++this.editCounter).toString(36);
  }

  edit(edit: StoreEdit, opts?: { immediate?: boolean }): void {
    const log = this.platform.log;
    if (typeof edit !== "object" || edit === null || typeof edit.id !== "string" || edit.id === "" || edit.id.length > MAX_EDIT_ID
      || (edit.target === "state" && (!isJsonObject(edit.d) || typeof edit.d.k !== "string"))
      || (edit.target === "prefs" && edit.doc !== "reels_prefs" && edit.doc !== "home_prefs")
      || (edit.target !== "state" && edit.target !== "prefs")) {
      log.error("store: malformed edit refused (a bug in the caller)");
      return;
    }
    const kind = entryKindOf(edit);
    if (edit.target === "state" && !Object.prototype.hasOwnProperty.call(this.kinds, kind)) {
      log.error("store: edit of an unknown kind dropped", { kind, id: edit.id });
      return;
    }
    const passive = isPassiveKind(kind);
    const read = this.readItems();
    const readable = read !== null;
    let items = read ?? [];
    if (!passive && this.intentWaiting >= QUEUE_LIMITS.hardIntent) {
      // 6.7 cap: the 1,001st waiting user-intent edit is refused with a visible message (notice queue_full)
      log.warn("store: 1,000 changes are waiting; new change refused", { kind, id: edit.id });
      this.updateStatus();
      return;
    }
    if (passive) {
      // 6.7 cap: the oldest passive entry is dropped first when the passive group is full
      const passiveItems = items.filter((i) => i.entry !== null && isPassiveKind(i.entry.kind));
      for (let i = 0; i <= passiveItems.length - QUEUE_LIMITS.passiveCap; i++) {
        const old = passiveItems[i] as QueueItem;
        this.queue.remove(old.key);
        log.info("store: oldest waiting passive edit dropped (cap of 200)", { kind: old.entry?.kind ?? null, id: old.entry?.id ?? old.key });
      }
      if (passiveItems.length >= QUEUE_LIMITS.passiveCap) items = this.readItems() ?? [];
    }
    // 6.7 supersede: a newer edit with the same tag replaces this tab's own older, unacknowledged entry
    if (edit.target === "state" && typeof edit.t === "string") {
      for (const it of items) {
        const d = it.entry?.data as Partial<StateEditEntry> | undefined;
        if (it.tab === this.tab && it.entry !== null && d !== undefined && d !== null && d.t === edit.t) this.queue.remove(it.key);
      }
    }
    const now = this.platform.clock.nowMs();
    // 6.7 Order: created_ms = max(now, the largest created_ms of every entry this tab knows). A readable queue lists the
    // stored entries and this tab's memory entries; while storage cannot be read, the memory entries and the stored
    // entries of the last successful read stand for it (F3: a clock set back must not put a new edit before older ones).
    let created = now;
    const known = readable ? items : this.queue.memoryItems();
    for (const it of known) if (it.createdMs > created) created = it.createdMs;
    if (!readable && this.lastReadMaxCreated > created) created = this.lastReadMaxCreated;
    // B3: an edit made after a discard is never older than it (a clock set back must not make it look pre-deletion)
    const cleared = this.clearedMs();
    if (cleared !== null && cleared > created) created = cleared;
    const entry: PendingEntry = { id: edit.id, tab: this.tab, seq: ++this.seq, created_ms: created, kind, data: edit };
    const { stored } = this.queue.add(entry);
    if (!stored) log.warn("store: change kept in this tab's memory only (browser storage refused it)", { kind, id: edit.id });

    // apply locally at once (subscribers hear it synchronously)
    if (this.hasView && this.view !== null) {
      try {
        const next = applyEntry(this.kinds, { state: this.view, prefs: this.prefsView }, entry);
        const prefsBefore = this.prefsView;
        this.view = next.state;
        this.prefsView = next.prefs;
        this.viewSig = ""; // the next recompute rebuilds from storage
        if (edit.target === "state") this.emit({ kind: "state", state: next.state, fromOtherTab: false });
        else if (canon(prefsBefore[edit.doc]) !== canon(next.prefs[edit.doc])) this.emit({ kind: "prefs", doc: edit.doc, fromOtherTab: false });
      } catch (e) {
        log.warn("store: change could not be applied here; it stays queued (6.7 N4 decides)", { kind, id: edit.id, error: String(e) });
      }
    }
    this.readItems();
    this.updateStatus();
    this.post("queue");
    this.schedulePing();
    // the retry chain: a new edit resets it; this edit's own send is the next attempt (afterRun)
    this.editGen++;
    this.endChain();
    this.scheduleFlush(passive && !opts?.immediate);
  }

  async flush(reason: "hidden" | "leave" | "deliberate"): Promise<Result<void>> {
    if (reason === "leave") this.beacon();
    const r = await this.requestRun();
    return r.flush;
  }

  async refresh(opts?: { signal?: AbortSignal }): Promise<Result<void>> {
    if (opts?.signal?.aborted) return fail(toastyError("cancelled", "refresh cancelled", { operation: "store_get" }));
    this.refreshWanted = true;
    const r = await this.requestRun();
    return r.read;
  }

  dismissDropped(editId: string): void {
    this.droppedMemory.delete(editId);
    this.droppedStored.delete(editId);
    try { this.kv.remove(this.droppedPrefix() + editId); } catch { /* storage blocked: memory decided */ }
    this.post("notice", editId); // F1: every tab forgets the id, including the tab that dropped the entry
    this.updateStatus();
  }

  dismissNotice(n: StoreNotice): void {
    if (!ONE_TIME_NOTICES.includes(n)) {
      this.platform.log.info("store: a lasting notice leaves when its cause ends; dismiss ignored", n);
      return;
    }
    this.oneTimeMemory.delete(n);
    this.dismissedMemory.add(n);
    try { this.kv.remove(this.noticeKey(n)); } catch { /* storage blocked */ }
    this.post("notice");
    this.updateStatus();
  }

  // ---------------------------------------------------------------------------------------------------------------
  // triggers (6.7 "Flush triggers"; platform timers only)
  // ---------------------------------------------------------------------------------------------------------------

  private scheduleFlush(passiveOnly: boolean): void {
    const s = this.platform.scheduler;
    if (!passiveOnly) {
      if (this.intentTimer !== null) s.clearTimeout(this.intentTimer);
      this.intentTimer = s.setTimeout(() => { this.intentTimer = null; void this.requestRun(); }, INTENT_DEBOUNCE_MS);
      return;
    }
    if (this.passiveWaiting >= PASSIVE_BURST) {
      if (this.passiveTimer !== null) { s.clearTimeout(this.passiveTimer); this.passiveTimer = null; }
      void this.requestRun();
      return;
    }
    if (this.passiveTimer !== null) s.clearTimeout(this.passiveTimer);
    this.passiveTimer = s.setTimeout(() => { this.passiveTimer = null; void this.requestRun(); }, PASSIVE_DEBOUNCE_MS);
  }

  /** 1.5 (c), 6.7 m9: something waits to be sent: an entry of the stored queue, an entry held in this tab's memory, or
   *  the stored queue's content is unknown because storage cannot be read (F2). */
  private somethingWaits(): boolean {
    return this.totalWaiting > 0 || this.queue.memoryCount() > 0 || this.storageReadFailed;
  }

  /** 1.5 (c): one ping per 5 minutes for the whole browser while anything waits (somethingWaits). */
  private schedulePing(): void {
    if (!this.somethingWaits()) {
      if (this.pingTimer !== null) { this.platform.scheduler.clearTimeout(this.pingTimer); this.pingTimer = null; }
      return;
    }
    if (this.pingTimer !== null || this.pinging) return;
    const now = this.platform.clock.nowMs();
    const last = this.lastPingMs();
    const delay = Math.max(1_000, Math.min(PING_EVERY_MS, (last ?? now) + PING_EVERY_MS - now));
    this.pingTimer = this.platform.scheduler.setTimeout(() => { this.pingTimer = null; void this.onPingTimer(); }, delay);
  }

  private lastPingMs(): number | null {
    try {
      const raw = this.kv.getString(STORAGE_KEYS.lastPing);
      const n = raw === null ? NaN : Number(raw);
      return Number.isFinite(n) ? n : null;
    } catch {
      return null;
    }
  }

  private async onPingTimer(): Promise<void> {
    this.readItems();
    if (!this.somethingWaits()) return;
    const now = this.platform.clock.nowMs();
    const last = this.lastPingMs();
    if (last !== null && now - last < PING_EVERY_MS && last <= now) { this.schedulePing(); return; }
    this.trySet(STORAGE_KEYS.lastPing, String(now));
    this.pinging = true;
    const r = await this.backend.ping();
    this.pinging = false;
    if (r.ok) { this.checkEditsWanted = true; void this.requestRun(); }
    else this.platform.log.info("store: changes are waiting; the backend did not answer the ping", r.error.kind);
    this.schedulePing();
  }

  // ---------------------------------------------------------------------------------------------------------------
  // the runner: one at a time; requests made while one runs are served by ONE following run
  // ---------------------------------------------------------------------------------------------------------------

  private requestRun(): Promise<RunResult> {
    if (this.current === null) {
      const p = this.runOnce().then((r) => { this.current = null; return r; });
      this.current = p;
      return p;
    }
    if (this.next === null) {
      this.next = this.current.then(() => { this.next = null; return this.requestRun(); });
    }
    return this.next;
  }

  private async runOnce(): Promise<RunResult> {
    let read: Result<void> = ok(undefined);
    const gen = this.editGen;
    const chainRun = this.retryDue;
    this.retryDue = false;
    this.runFailure = null;
    this.runWritten = false;
    try {
      if (this.backend.state() === "unavailable") {
        const err = toastyError("backend_unavailable", "the backend does not run", { operation: "store_get" });
        if (this.phase !== "ready") this.phase = "read_failed";
        this.updateStatus();
        return { read: fail(err), flush: ok(undefined) };
      }
      if (this.refreshWanted || this.phase !== "ready") {
        this.refreshWanted = false;
        // M-S2: every read checks the waiting ids (7 rule 3), so a write that landed with its reply lost is never counted
        // twice in this tab's view (once in the documents, once as a waiting entry).
        read = await this.readFromServer(true);
        if (!read.ok) return { read, flush: ok(undefined) };
      }
      const flush = await this.flushLoop();
      return { read, flush };
    } catch (e) {
      // a bug: never leave the runner stuck; nothing was dropped
      this.platform.log.error("store: unexpected failure while saving; changes stay queued", String(e));
      return { read, flush: fail(toastyError("unknown", String(e), { operation: "store_put", cause: e })) };
    } finally {
      if (this.localCopyFailed) this.saveLocalCopy(); // m9: the notice leaves once the local copy can be written again
      this.updateStatus();
      this.afterRun(gen, chainRun);
      this.schedulePing();
    }
  }

  /**
   * The retry chain (RETRY_CHAIN_GAPS_MS), decided at the end of every run:
   * - the run's last store_put of the queue failed with a chain code and this tab made an edit since its last settled one
   *   (`gen > chainGen`): a new chain, first retry 2 s later. Runs that carry no new edit of this tab (start-up, ping,
   *   backend ready, another tab's message, page shown) never start one, so a failure shared by all tabs starts a chain only
   *   in the tabs whose own edit it stopped;
   * - a chain run failed the same way: the next retry, or after the third the chain ends (the ping rule carries on);
   * - a store_put was accepted, or nothing waits: the chain ends and this tab's edits up to `gen` are settled;
   * - a chain run that ended any other way (no send: backend unavailable, read failed, held; or a code outside the chain):
   *   the chain ends; the existing rules own that outcome.
   * The chain only asks for runs: it deletes nothing; what a run deletes follows the existing rules (acknowledgments, N4).
   */
  private afterRun(gen: number, chainRun: boolean): void {
    const f = this.runFailure;
    if (f === null) {
      if (this.runWritten || !this.somethingWaits()) {
        if (gen > this.chainGen) this.chainGen = gen;
        this.endChain();
      } else if (chainRun) {
        this.endChain();
      }
      return;
    }
    if (gen > this.chainGen) {
      this.chainGen = gen;
      this.chainStep = 0;
      this.scheduleRetry(f.retryAfterMs);
      return;
    }
    if (chainRun && this.chainStep >= 0) {
      this.chainStep++;
      if (this.chainStep < RETRY_CHAIN_GAPS_MS.length) this.scheduleRetry(f.retryAfterMs);
      else {
        this.platform.log.info("store: three retries did not save the waiting changes; they stay queued for the next trigger");
        this.endChain();
      }
    }
  }

  private scheduleRetry(retryAfterMs: number): void {
    const s = this.platform.scheduler;
    if (this.retryTimer !== null) s.clearTimeout(this.retryTimer);
    const delay = Math.max(RETRY_CHAIN_GAPS_MS[this.chainStep] as number, retryAfterMs);
    this.retryTimer = s.setTimeout(() => { this.retryTimer = null; this.retryDue = true; void this.requestRun(); }, delay);
  }

  private endChain(): void {
    if (this.retryTimer !== null) { this.platform.scheduler.clearTimeout(this.retryTimer); this.retryTimer = null; }
    this.chainStep = -1;
    this.retryDue = false;
  }

  // ---------------------------------------------------------------------------------------------------------------
  // store_get (6.1; 6.0 local copy; 6.5 epoch; 7 rule 3 check_edits)
  // ---------------------------------------------------------------------------------------------------------------

  /** `checkEdits`: true = every id of the stored queue (7 rule 3); an array = only these ids (F4: the check before a drop). */
  private async readFromServer(checkEdits: boolean | ReadonlyArray<string>): Promise<Result<void>> {
    const items = this.readItems();
    const q: { epoch?: string; known?: Record<string, number>; checkEdits?: string[] } = {};
    if (this.epoch !== null) {
      q.epoch = this.epoch;
      const known: Record<string, number> = {};
      for (const [k, d] of this.base) known[k] = d.revision;
      q.known = known;
    }
    if (Array.isArray(checkEdits)) {
      if (checkEdits.length > 0) q.checkEdits = [...checkEdits];
    } else if (checkEdits === true && items !== null && items.length > 0) {
      q.checkEdits = items.flatMap((i) => (i.entry !== null ? [i.entry.id] : []));
    }
    const r = await this.backend.storeGet(q);
    if (!r.ok) {
      if (clientErrorCode(r.error) === "user_store_newer") this.newerUserFile = true;
      this.phase = "read_failed"; // IX-186: no save writes defaults over the server while the last read failed
      this.platform.log.info("store: read failed; changes stay queued", { kind: r.error.kind, code: r.error.backendCode ?? null });
      this.updateStatus();
      return fail(r.error);
    }
    if (checkEdits === true) this.checkEditsWanted = false;
    const reply = r.value;
    const docs = isJsonObject(reply.docs) ? (reply.docs as Record<string, StoredDoc>) : {};
    if (this.epoch !== null && (reply.epoch_changed === true || reply.store_epoch !== this.epoch)) {
      this.takeEpoch(reply.store_epoch, reply.epoch_reason, docs);
    } else {
      const next = new Map<string, BaseDoc>();
      for (const [k, d] of Object.entries(docs)) {
        if (!isJsonObject(d) || typeof d.revision !== "number") continue;
        const had = this.base.get(k);
        if (d.value !== undefined) next.set(k, { revision: d.revision, updated_at: String(d.updated_at ?? ""), value: d.value });
        else if (had !== undefined && had.revision === d.revision) next.set(k, had);
        else this.platform.log.warn("store: a document came without its value", k);
      }
      // keys absent from the reply do not exist on the server (all documents were asked for)
      this.base = next;
      this.epoch = reply.store_epoch;
      this.saveEpoch();
    }
    this.newerUserFile = reply.store?.state === "newer";
    this.dropAcknowledged(Array.isArray(reply.applied_edit_ids) ? reply.applied_edit_ids : []);
    this.phase = "ready";
    this.hasView = true;
    this.saveLocalCopy();
    this.viewSig = "";
    this.recompute(false);
    return ok(undefined);
  }

  /** 6.5: a new epoch. deleted / created: discard the local copy, revisions AND this browser's queue (once per epoch for
   *  the whole browser); recovered: keep the queue and replay it. */
  private takeEpoch(epoch: string, reason: EpochReason | undefined, docs: Record<string, StoredDoc>): boolean {
    const base = new Map<string, BaseDoc>();
    for (const [k, d] of Object.entries(docs)) {
      if (isJsonObject(d) && typeof d.revision === "number") {
        base.set(k, { revision: d.revision, updated_at: String(d.updated_at ?? ""), value: d.value });
      }
    }
    const old = this.epoch;
    this.base = base;
    this.epoch = epoch;
    this.saveEpoch();
    this.queue.clearFailCounts(); // M-S4: the internal counts belong to the old store
    let r = reason;
    if (r !== "deleted" && r !== "created" && r !== "recovered") {
      this.platform.log.warn("store: epoch changed without a known reason; the queue is kept and replayed", String(reason));
      r = "recovered";
    }
    // one browser-wide marker per epoch, so a second tab does not discard edits made after the first tab handled it
    // B3 (b): the marker carries the time it was set and the time of the last discard of the queue (cleared_ms)
    const marker = this.readMarker();
    const firstHere = marker === null || marker.epoch !== epoch;
    const discard = r === "deleted" || r === "created";
    let discarded = false;
    if (firstHere) {
      const now = this.platform.clock.nowMs();
      // every entry this tab has seen is older than the discard, also one whose created_ms ran ahead of the clock
      const cleared = discard ? Math.max(now, this.lastReadMaxCreated + 1) : marker?.cleared_ms ?? null;
      this.trySet(this.markerKey(), JSON.stringify(cleared === null ? { epoch, at_ms: now } : { epoch, at_ms: now, cleared_ms: cleared }));
      if (discard) {
        const n = this.queue.clearAll();
        discarded = true;
        this.platform.log.warn("store: the plugin's data was deleted or is missing; local copy and waiting changes discarded", { reason: r, discarded: n, from: old });
        this.setOneTime("deleted_elsewhere");
      } else {
        this.platform.log.warn("store: the user file was recovered; waiting changes are replayed", { from: old });
        this.setOneTime("data_reset");
      }
    } else if (discard) {
      // another tab handled this epoch first and cleared the stored queue; this tab's memory entries made before that are
      // discarded too (readItems applies the same rule to every entry older than the marker's cleared_ms)
      const cut = marker.cleared_ms ?? marker.at_ms;
      if (cut !== null) {
        for (const it of this.queue.memoryItems()) {
          if (it.createdMs < cut) {
            this.queue.remove(it.key);
            this.platform.log.info("store: a change made before the plugin's data was deleted was discarded", { kind: it.entry?.kind ?? null, id: it.entry?.id ?? it.key });
          }
        }
      }
    }
    this.hasView = true;
    this.saveLocalCopy();
    this.viewSig = "";
    this.recompute(false);
    this.post("epoch");
    return discarded;
  }

  /** Removes acknowledged entries (by edit id) from the stored queue. */
  private dropAcknowledged(ids: ReadonlyArray<string>): void {
    if (ids.length === 0) return;
    const set = new Set(ids);
    const items = this.readItems(); // read BEFORE the ids are marked acknowledged: readItems skips marked ones
    for (const id of ids) this.acked.add(id);
    if (items === null) return;
    for (const it of items) if (it.entry !== null && set.has(it.entry.id)) this.queue.remove(it.key);
  }

  // ---------------------------------------------------------------------------------------------------------------
  // planning a prefix (6.7: from the head, never skipping)
  // ---------------------------------------------------------------------------------------------------------------

  /** `onPrefix` (page leave only) hears the applied state after each taken entry, so every prefix's documents can be
   *  built without applying the entries again. */
  private plan(items: QueueItem[], limit: number, onPrefix?: (cur: Applied) => void): Plan {
    const readOnly = new Set<string>(this.readOnlyDocs());
    const state0 = joinState(this.base);
    const start: Applied = { state: state0, prefs: prefsOf(this.base) };
    const before = this.docsOf(start);
    let cur = start;
    const taken: QueueItem[] = [];
    let stop: Plan["stop"] = null;
    for (const it of items) {
      if (taken.length >= limit) break;
      if (it.entry === null) { stop = { item: it, reason: "corrupt" }; break; }
      let next: Applied;
      try {
        next = applyEntry(this.kinds, cur, it.entry);
      } catch (e) {
        stop = { item: it, reason: e instanceof UnknownKind ? "unknown" : "throws" };
        break;
      }
      if (readOnly.size > 0) {
        // rule V 2: an edit that would change a document newer than this code is held (with everything after it)
        const after = this.docsOf(next);
        if ([...readOnly].some((k) => after[k] !== undefined && canon(after[k]) !== canon(this.docsOf(cur)[k]))) {
          stop = { item: it, reason: "readonly" };
          break;
        }
      }
      cur = next;
      taken.push(it);
      onPrefix?.(cur);
    }
    return { items: taken, docs: this.changedDocs(before, cur, readOnly), stop };
  }

  /** The documents of a store_put: those that `cur` changes against `before`, never a read-only one (rule V 2). */
  private changedDocs(before: Record<string, Obj>, cur: Applied, readOnly: ReadonlySet<string>): Plan["docs"] {
    const after = this.docsOf(cur);
    const docs: Plan["docs"] = [];
    for (const [k, v] of Object.entries(after)) {
      if (readOnly.has(k)) continue;
      if (canon(v) === canon(before[k])) continue;
      docs.push({ key: k, baseRevision: this.base.get(k)?.revision ?? 0, value: v });
    }
    return docs;
  }

  private docsOf(a: Applied): Record<string, Obj> {
    return { ...splitState(a.state, this.base), reels_prefs: a.prefs.reels_prefs, home_prefs: a.prefs.home_prefs };
  }

  private command(plan: Plan): StorePutCommand {
    return {
      writer: this.tab,
      epoch: this.epoch as string,
      editIds: plan.items.map((i) => (i.entry as PendingEntry).id),
      docs: plan.docs,
    };
  }

  // ---------------------------------------------------------------------------------------------------------------
  // the flush (6.7, section 7)
  // ---------------------------------------------------------------------------------------------------------------

  private async flushLoop(): Promise<Result<void>> {
    const log = this.platform.log;
    let attempts = 0;      // section 7 rule 2 d
    let headAlone = false; // 6.7 N4: re-send the head entry alone
    let reread = false;    // 6.7 N4: an entry that throws is applied once more to the latest documents
    for (;;) {
      if (this.phase !== "ready" || this.epoch === null) return ok(undefined); // IX-186
      const items = this.readItems();
      if (items === null) return ok(undefined); // storage unreadable: nothing sent, nothing dropped (kept)
      if (items.length === 0) { this.unknownBlocked = false; this.recompute(false); return ok(undefined); }
      const plan = this.plan(items, headAlone ? 1 : QUEUE_LIMITS.batch);
      if (plan.items.length === 0) {
        const stop = plan.stop as NonNullable<Plan["stop"]>;
        if (stop.reason === "readonly") {
          log.info("store: changes held: a document is newer than this plugin (reload to update)");
          return ok(undefined);
        }
        if (stop.reason === "unknown" && !(this.pageLoadMs > stop.item.createdMs)) {
          // 6.7 ruling 2: stop before it, skip nothing, notice C-W10, wait
          if (!this.unknownBlocked) log.warn("store: a waiting change was made by another plugin version; reload to update", { kind: stop.item.entry?.kind ?? null, id: stop.item.entry?.id ?? null });
          this.unknownBlocked = true;
          this.updateStatus();
          return ok(undefined);
        }
        if ((stop.reason === "throws" || stop.reason === "corrupt") && !reread) {
          // 6.7 N4: applied alone once more, to the latest documents
          reread = true;
          const r = await this.readFromServer(false);
          if (!r.ok) return ok(undefined);
          continue;
        }
        // non-transient (a known kind that throws twice, an unreadable entry, a retired kind): probe, then drop
        {
          const pr = await this.probe();
          if (pr === "epoch") { headAlone = false; reread = false; continue; }
          if (pr !== "accepted") return ok(undefined);
        }
        if ((await this.dropIfUnapplied(stop.item, stop.reason)) === "stop") return ok(undefined);
        reread = false;
        headAlone = false;
        continue;
      }
      this.unknownBlocked = false;
      reread = false;
      const cmd = this.command(plan);
      const r = await this.backend.storePut(cmd);
      if (!r.ok) {
        const { cls, code } = refusalClass(r.error);
        if (cls === "transient") {
          // the retry chain (afterRun): busy and transport_failure only (1.4 table); other transient codes keep their own rules
          if (code === "busy" || code === "transport_failure") {
            const ra = r.error.retryAfterMs;
            this.runFailure = { retryAfterMs: typeof ra === "number" && Number.isFinite(ra) && ra > 0 ? ra : 0 };
          }
          log.info("store: save not done now; changes stay queued", { code });
          return ok(undefined);
        }
        if (cls === "not_entry") {
          if (code === "user_store_newer") this.newerUserFile = true;
          log.warn("store: save refused for a reason that is not about the change; changes stay queued", { code });
          return ok(undefined);
        }
        if (cls === "non_transient") {
          if (!headAlone) { headAlone = true; continue; } // 6.7 N4: re-send the head alone
          // refused twice with a non-transient code: probe, drop only if the probe is accepted
          {
            const pr = await this.probe();
            if (pr === "epoch") { headAlone = false; reread = false; continue; }
            if (pr !== "accepted") return ok(undefined);
          }
          if ((await this.dropIfUnapplied(plan.items[0] as QueueItem, code)) === "stop") return ok(undefined);
          headAlone = false;
          continue;
        }
        // internal (6.7 N4 ruling 1)
        if (plan.items.length > 1) { headAlone = true; continue; }
        const head = plan.items[0] as QueueItem;
        const pr = await this.probe();
        if (pr === "epoch") { headAlone = false; reread = false; continue; }
        if (pr !== "accepted") {
          this.queue.setFailCount(head.key, null); // a failed probe resets the count to 0
          return ok(undefined);
        }
        const now = this.platform.clock.nowMs();
        const prev = this.queue.failCount(head.key);
        if (prev === null || now - prev.last_ms >= QUEUE_LIMITS.internalGapMs) {
          const n = (prev?.n ?? 0) + 1;
          this.queue.setFailCount(head.key, { n, last_ms: now });
          if (n >= QUEUE_LIMITS.internalFlushes) {
            if ((await this.dropIfUnapplied(head, "internal")) === "stop") return ok(undefined);
            headAlone = false;
            continue;
          }
        }
        log.info("store: the backend failed on a waiting change; it is kept and tried again later", { kind: head.entry?.kind ?? null, id: head.entry?.id ?? null });
        return ok(undefined);
      }
      const out = r.value;
      if (out.kind === "written") {
        for (const it of plan.items) { this.acked.add((it.entry as PendingEntry).id); this.queue.remove(it.key); }
        const written = new Map(out.docs.map((d) => [d.key, d] as const));
        for (const d of plan.docs) {
          const w = written.get(d.key);
          if (w !== undefined) this.base.set(d.key, { revision: w.revision, updated_at: String(w.updated_at ?? ""), value: d.value });
          else this.base.delete(d.key); // not confirmed: the next read or conflict brings the server's value
        }
        this.newerUserFile = false;
        this.runFailure = null;
        this.runWritten = true;
        headAlone = false;
        attempts = 0;
        this.saveLocalCopy();
        this.viewSig = "";
        this.recompute(false);
        this.post("written");
        continue;
      }
      if (out.kind === "epoch_changed") {
        const discarded = this.takeEpoch(out.store_epoch, out.epoch_reason, out.docs as Record<string, StoredDoc>);
        if (discarded) return ok(undefined);
      } else if (out.kind === "edit_applied") {
        this.dropAcknowledged(out.applied_edit_ids);
        const keys = new Set(cmd.docs.map((d) => d.key));
        if (!(await this.takeDocs(out.store_epoch, keys, out.docs as Record<string, StoredDoc>))) return ok(undefined);
      } else {
        this.dropAcknowledged(out.applied_edit_ids);
        for (const c of out.conflicts) {
          if (c.revision === 0) this.base.delete(c.key); // 6.5: revision 0 = start from the defaults and replay
          else this.base.set(c.key, { revision: c.revision, updated_at: String(c.updated_at ?? ""), value: c.value });
        }
        this.saveLocalCopy();
      }
      attempts++;
      if (attempts >= REPLAY_ATTEMPTS) {
        log.info("store: five replays in a row; changes stay queued until the next trigger");
        return ok(undefined);
      }
      await this.wait(REPLAY_WAIT_MIN_MS + this.platform.random.nextInt(REPLAY_WAIT_SPAN_MS));
    }
  }

  /** edit_applied: the current documents of every key of the request (absent = the document does not exist). */
  private async takeDocs(epoch: string, keys: ReadonlySet<string>, docs: Record<string, StoredDoc>): Promise<boolean> {
    if (epoch !== this.epoch) { this.refreshWanted = true; }
    const missing: string[] = [];
    for (const k of keys) {
      const d = isJsonObject(docs) ? docs[k] : undefined;
      if (d === undefined) { this.base.delete(k); continue; }
      if (d.value !== undefined) this.base.set(k, { revision: d.revision, updated_at: String(d.updated_at ?? ""), value: d.value });
      else if (this.base.get(k)?.revision !== d.revision) missing.push(k);
    }
    this.saveLocalCopy();
    if (missing.length > 0 || this.refreshWanted) {
      this.refreshWanted = false;
      const r = await this.readFromServer(false);
      return r.ok;
    }
    return true;
  }

  /** 6.7 N4a: a store_put with the current epoch, no documents and no edit ids. True only when accepted. */
  private async probe(): Promise<"accepted" | "refused" | "epoch"> {
    const r = await this.backend.storePut({ writer: this.tab, epoch: this.epoch as string, editIds: [], docs: [] });
    if (r.ok && r.value.kind === "written") return "accepted";
    if (r.ok && r.value.kind === "epoch_changed") {
      // ruling (c): a probe answered by a new epoch drops nothing; the caller continues the flush at once in the new epoch
      this.takeEpoch(r.value.store_epoch, r.value.epoch_reason, r.value.docs as Record<string, StoredDoc>);
      this.platform.log.info("store: probe not accepted; nothing is dropped", r.value.kind);
      return "epoch";
    }
    this.platform.log.info("store: probe not accepted; nothing is dropped", r.ok ? r.value.kind : (clientErrorCode(r.error) ?? r.error.kind));
    return "refused";
  }

  /**
   * F4 (6.7 N4 "deleted only after an acknowledgment" and section 7): the probe carries no ids, so an accepted probe does
   * not say whether ANOTHER tab saved this entry meanwhile. Before reporting a drop, ask the backend about this one id
   * (`store_get` with `check_edits`, as 7 rule 3 does after a reload) and re-read the stored queue: an entry that was
   * applied (or that another tab already acknowledged or dropped) leaves quietly; only an entry still waiting and not
   * applied is dropped with its log line and notice. Returns "stop" when the check could not be made: nothing is dropped,
   * the flush stops and retries on a later trigger (as after a failed probe); "epoch" when the check was answered by a
   * new store epoch (B1): nothing is dropped and the flush goes on in the new epoch; "done" otherwise.
   */
  private async dropIfUnapplied(item: QueueItem, why: string): Promise<"done" | "stop" | "epoch"> {
    const id = item.entry?.id;
    const epochBefore = this.epoch;
    if (id !== undefined) {
      const r = await this.readFromServer([id]); // removes the entry from the queue when the reply lists it as applied
      if (!r.ok) return "stop";
    }
    if (this.epoch !== epochBefore) {
      // B1 (6.5, 6.7 N4): the check was answered by a NEW store epoch. The refusals and the probe belong to the old store,
      // so nothing is dropped and no save is logged; the epoch rule has decided (deleted / created: the queue is gone;
      // recovered: it is replayed) and N4 starts again in the new epoch.
      this.queue.setFailCount(item.key, null);
      return "epoch";
    }
    const items = this.readItems();
    if (items === null) return "stop";
    if (!items.some((i) => i.key === item.key)) {
      this.queue.setFailCount(item.key, null);
      this.platform.log.info("store: a refused change had already been saved (by another tab); removed without a notice", { kind: item.entry?.kind ?? null, id: id ?? item.key });
      return "done";
    }
    this.dropEntry(item, why);
    return "done";
  }

  /** 6.7 N4: one log line with kind and id (never the data) and one C-W-DROPPED notice per dropped entry. */
  private dropEntry(item: QueueItem, why: string): void {
    const id = item.entry?.id ?? item.key;
    this.queue.remove(item.key);
    this.platform.log.warn("store: a waiting change could not be saved and was dropped", { kind: item.entry?.kind ?? null, id, why });
    const now = this.platform.clock.nowMs();
    this.droppedMemory.set(id, now);
    if (this.trySet(this.droppedPrefix() + id, String(now))) this.droppedStored.add(id);
    else this.platform.log.warn("store: the dropped-change notice is kept in this tab only", id);
    this.post("notice");
    this.viewSig = "";
    this.recompute(false);
  }

  private wait(ms: number): Promise<void> {
    return new Promise<void>((resolve) => { this.platform.scheduler.setTimeout(resolve, ms); });
  }

  // ---------------------------------------------------------------------------------------------------------------
  // page leave (1.4 "Leaving the page", 6.7: the in-order prefix that fits 60,000 bytes; deletes nothing)
  // ---------------------------------------------------------------------------------------------------------------

  private beacon(): void {
    // Also while the start-up read has not answered yet ("loading"), from the stored queue on the local copy of the documents:
    // its epoch and base revisions are what the request states, and the server checks both (6.2 rules 1 and 3), so a copy
    // that is behind is refused (epoch_changed / conflict) and writes nothing; applied ids are refused too (edit_applied,
    // 7 rule 3). Not without a local copy (`hasView` false: no documents to build on; revision 0 would claim "must not exist
    // yet"), and not after a failed read ("read_failed", IX-186).
    if (this.epoch === null || !this.hasView || (this.phase !== "ready" && this.phase !== "loading")) return;
    const items = this.readItems();
    if (items === null || items.length === 0) return;
    const states: Applied[] = []; // states[n - 1] = the documents after the first n entries
    const full = this.plan(items, QUEUE_LIMITS.batch, (cur) => { states.push(cur); });
    if (full.items.length === 0) return;
    const fits = (p: Plan): boolean => this.backend.storePutBodyBytes(this.command(p)) <= BEACON_MAX_BODY_BYTES;
    let best: Plan | null = null;
    if (fits(full)) best = full;
    else {
      // The longest prefix that fits, exactly (F5, 1.4): the body does not grow with the prefix (a later entry can
      // replace a large value), so no search that assumes it does is exact, and a prefix whose first entry alone is too
      // large is still sent when the whole prefix fits (M-B1). The entries are applied once (above); then every prefix
      // from the longest down to 1 is measured until one fits. At most 200 prefixes (the batch limit), each measured once.
      const readOnly = new Set<string>(this.readOnlyDocs());
      const before = this.docsOf({ state: joinState(this.base), prefs: prefsOf(this.base) });
      const prefix = (n: number): Plan => ({ items: full.items.slice(0, n), docs: this.changedDocs(before, states[n - 1] as Applied, readOnly), stop: null });
      for (let n = full.items.length - 1; n >= 1; n--) {
        const p = prefix(n);
        if (fits(p)) { best = p; break; }
      }
    }
    if (best === null) {
      this.platform.log.info("store: page leave: no in-order prefix of the waiting changes fits in 60,000 bytes; nothing sent, all kept");
      return;
    }
    const sent = this.backend.storePutBeacon(this.command(best));
    this.platform.log.info("store: page leave: keep-alive save " + (sent ? "attempted" : "not sent"), { entries: best.items.length });
  }
}

interface RunResult { readonly read: Result<void>; readonly flush: Result<void> }
