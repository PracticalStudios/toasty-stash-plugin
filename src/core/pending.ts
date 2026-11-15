/**
 * ST-01 pending.ts: the browser's stored queue of edits not yet acknowledged by the backend (BACKEND-CONTRACT 6.2 "Where
 * the edit queue lives", 6.7 "The queue: one browser-storage key per entry (N1)", section 10 PendingEntry).
 *
 * - One storage key per entry: `toasty.q.<server>.<created_ms as 13 digits>.<tab id>.<seq as 6 digits>`; the value is the
 *   PendingEntry as JSON. An entry is written once and never rewritten; it is only deleted (after an acknowledgment, by the
 *   supersede rule, by the N4 drop, by the 365-day rule, by the passive cap, or with the whole queue on an epoch change with
 *   reason deleted / created).
 * - The queue's total order is (created_ms, tab id, seq), read from the keys (6.7 "Order").
 * - The N4 `internal` count lives in a companion key `toasty.qf.<entry key without "toasty.q.">` = QueueFailCount.
 * - Every read goes to storage again (6.2: "re-reads the stored keys immediately before it sends or replays").
 * - Entries this tab could not write to storage (quota, blocked storage: 6.7 m9) are kept in this tab's memory, in the
 *   same order, until acknowledged or until this tab's next edit finds storage free again (they are then stored first,
 *   in order, before the new entry: review B2); they are lost only with the tab.
 *
 * Storage is the platform's key-value store. Listing keys needs `keys()`, which FeedKeyValueStore does not declare:
 * tabs.ts createTabStorage() provides it. Without it the queue lives in this tab's memory only (6.2 last sentence: as
 * where localStorage is missing) and an error line says so once.
 *
 * No clock, timer or random here: the store passes times in.
 */
import type { KeyValueStore, ListedKeyValueStore, Logger, PendingEntry, QueueFailCount } from "./api";
import { PASSIVE_EDIT_KIND, STORAGE_KEYS } from "./constants";

const DAY_MS = 24 * 60 * 60 * 1000;

/** BACKEND-CONTRACT 6.2, 6.7 and 1.4: the queue's numbers (contract choices). */
export const QUEUE_LIMITS = {
  /** 1.4 / 6.7 "One flush = one store_put": at most 200 edit ids per store_put. */
  batch: 200,
  /** 6.7 cap: from 200 waiting user-intent edits the notice "Changes are waiting to be saved". */
  softIntent: 200,
  /** 6.7 cap: at 1,000 waiting user-intent edits a new one is refused. */
  hardIntent: 1000,
  /** 6.7 cap: passive edits keep at most 200 entries, the oldest is dropped first. */
  passiveCap: 200,
  /** 6.2: an edit older than 365 days is dropped, never replayed. */
  maxAgeMs: 365 * DAY_MS,
  /** 6.7 N4 ruling 1: `internal` on the head alone drops it only after 3 flushes ... */
  internalFlushes: 3,
  /** ... at least 1 hour apart. */
  internalGapMs: 60 * 60 * 1000,
} as const;

/** 6.7 "Kinds": the passive kinds (the Feed batches its three steps into one PASSIVE_EDIT_KIND edit; the three names are
 *  listed too, so an entry written under one of them is counted in the passive group). Everything else is user intent. */
const PASSIVE_KINDS: ReadonlySet<string> = new Set([PASSIVE_EDIT_KIND, "interaction", "commitPage", "seedShown"]);
export function isPassiveKind(kind: string): boolean {
  return PASSIVE_KINDS.has(kind);
}

export function hasKeyListing(kv: KeyValueStore): kv is ListedKeyValueStore {
  const k = kv as Partial<ListedKeyValueStore>;
  return typeof k.keys === "function" && typeof k.trySetString === "function";
}

/** One queue entry as read: `entry` is null when the stored value is not a valid PendingEntry (it then fails like an entry
 *  that throws when applied: 6.7 N4). */
export interface QueueItem {
  readonly key: string;
  readonly createdMs: number;
  readonly tab: string;
  readonly seq: number;
  readonly entry: PendingEntry | null;
  /** False for an entry kept in this tab's memory only (m9). */
  readonly stored: boolean;
}

const KEY_TAIL = /^(\d{13})\.([A-Za-z0-9]{1,40})\.(\d{6})$/;
const MAX_ID_LENGTH = 80;

function compareItems(a: QueueItem, b: QueueItem): number {
  if (a.createdMs !== b.createdMs) return a.createdMs - b.createdMs;
  if (a.tab !== b.tab) return a.tab < b.tab ? -1 : 1;
  return a.seq - b.seq;
}

function entryOf(raw: string | null): PendingEntry | null {
  if (raw === null) return null;
  let v: unknown;
  try { v = JSON.parse(raw); } catch { return null; }
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const e = v as Record<string, unknown>;
  if (typeof e.id !== "string" || e.id === "" || e.id.length > MAX_ID_LENGTH) return null;
  if (typeof e.tab !== "string" || typeof e.seq !== "number" || typeof e.created_ms !== "number") return null;
  if (typeof e.kind !== "string" || !("data" in e)) return null;
  return { id: e.id, tab: e.tab, seq: e.seq, created_ms: e.created_ms, kind: e.kind, data: e.data };
}

/** Thrown by `read` when the browser's storage cannot be read: nothing may be sent or dropped then (6.2 re-read rule). */
export class QueueUnreadable extends Error {
  constructor(cause: unknown) {
    super("stored queue unreadable: " + String(cause));
    this.name = "QueueUnreadable";
  }
}

export class PendingQueue {
  private readonly prefix: string;
  private readonly failPrefix: string;
  private readonly listed: boolean;
  /** Entries this tab could not store (m9), by key. */
  private readonly memory = new Map<string, QueueItem>();
  /** Fail counts of memory entries (their companion key could not be relied on either). */
  private readonly memoryFail = new Map<string, QueueFailCount>();
  private warnedUnlisted = false;

  constructor(
    private readonly kv: KeyValueStore,
    server: string,
    private readonly log: Logger,
  ) {
    this.prefix = STORAGE_KEYS.queuePrefix + server + ".";
    this.failPrefix = STORAGE_KEYS.queueFailPrefix + server + ".";
    this.listed = hasKeyListing(kv);
  }

  /** True when entries reach shared storage (other tabs see them). */
  shared(): boolean {
    return this.listed;
  }

  /** Entries held in this tab's memory because storage refused them (m9). */
  memoryCount(): number {
    return this.memory.size;
  }

  /** The entries held in this tab's memory (m9), in queue order; readable even while storage is not (6.7 Order, F3). */
  memoryItems(): QueueItem[] {
    return [...this.memory.values()].sort(compareItems);
  }

  entryKey(createdMs: number, tab: string, seq: number): string {
    return this.prefix + String(Math.max(0, Math.floor(createdMs))).padStart(13, "0") + "." + tab + "." + String(seq).padStart(6, "0");
  }

  failKey(entryKey: string): string {
    return STORAGE_KEYS.queueFailPrefix + entryKey.slice(STORAGE_KEYS.queuePrefix.length);
  }

  /** Is `key` one of this server's entry keys (another tab's storage event, a channel message)? */
  ownsKey(key: string): boolean {
    return key.startsWith(this.prefix) || key.startsWith(this.failPrefix);
  }

  /**
   * The whole queue in order, read from storage now, plus this tab's memory entries. Throws QueueUnreadable when storage
   * cannot be listed or an entry cannot be read (a value that reads but does not parse is returned with entry null).
   */
  read(): QueueItem[] {
    const out: QueueItem[] = [];
    if (this.listed) {
      let keys: string[];
      try { keys = (this.kv as ListedKeyValueStore).keys(); } catch (e) { throw new QueueUnreadable(e); }
      for (const key of keys) {
        if (!key.startsWith(this.prefix)) continue;
        const m = KEY_TAIL.exec(key.slice(this.prefix.length));
        if (m === null) continue; // not an entry key of this layout (never ours to touch)
        let raw: string | null;
        try { raw = this.kv.getString(key); } catch (e) { throw new QueueUnreadable(e); }
        if (raw === null) continue; // deleted meanwhile (acknowledged by another tab)
        out.push({ key, createdMs: Number(m[1]), tab: m[2] as string, seq: Number(m[3]), entry: entryOf(raw), stored: true });
      }
    } else if (!this.warnedUnlisted) {
      this.warnedUnlisted = true;
      this.log.error("store queue: the platform storage cannot list keys; queued edits are kept in this tab's memory only");
    }
    for (const item of this.memory.values()) out.push(item);
    out.sort(compareItems);
    return out;
  }

  /** Adds one entry: one write of a new key. Returns false when it is kept in memory only (m9: storage refused it). */
  add(entry: PendingEntry): { key: string; stored: boolean } {
    const key = this.entryKey(entry.created_ms, entry.tab, entry.seq);
    const text = JSON.stringify(entry);
    let stored = false;
    // B2 (6.7 Order "edits of one tab are always in their order"): an edit of this tab never reaches the stored queue ahead
    // of an earlier edit of this tab still held in memory, or another tab could send the later one first. The memory
    // entries are stored first, in order; if one of them still cannot be stored, the new entry stays in memory too.
    if (this.listed && (this.memory.size === 0 || this.storeMemory())) {
      try { stored = (this.kv as ListedKeyValueStore).trySetString(key, text); } catch { stored = false; }
      if (!stored) {
        // never leave a half state: the key must not exist in storage while the entry lives in memory
        try { this.kv.remove(key); } catch { /* storage blocked: nothing was written */ }
      }
    }
    if (!stored) {
      this.memory.set(key, { key, createdMs: entry.created_ms, tab: entry.tab, seq: entry.seq, entry, stored: false });
    }
    return { key, stored };
  }

  /** B2: writes this tab's memory entries to storage, in queue order, each under its own key (its first write), moving its
   *  fail count along. Stops at the first one storage refuses. True when memory is empty afterwards. */
  private storeMemory(): boolean {
    const kv = this.kv as ListedKeyValueStore;
    for (const it of this.memoryItems()) {
      let ok = false;
      try { ok = kv.trySetString(it.key, JSON.stringify(it.entry)); } catch { ok = false; }
      if (!ok) {
        try { kv.remove(it.key); } catch { /* storage blocked: nothing was written */ }
        return false;
      }
      this.memory.delete(it.key);
      const count = this.memoryFail.get(it.key);
      if (count !== undefined) { this.memoryFail.delete(it.key); this.setFailCount(it.key, count); }
    }
    return true;
  }

  /** M-S4: removes every `internal` fail count of this server (an epoch change: the counts belong to the old store). */
  clearFailCounts(): void {
    this.memoryFail.clear();
    if (!this.listed) return;
    try {
      for (const key of (this.kv as ListedKeyValueStore).keys()) {
        if (key.startsWith(this.failPrefix)) this.kv.remove(key);
      }
    } catch { /* storage blocked: leftover counts are deleted with their entries later */ }
  }

  /** Deletes an entry and its companion fail count. */
  remove(key: string): void {
    this.memory.delete(key);
    this.memoryFail.delete(key);
    try { this.kv.remove(key); } catch (e) { this.log.warn("store queue: an entry key could not be removed", String(e)); }
    try { this.kv.remove(this.failKey(key)); } catch { /* the count is meaningless without its entry */ }
  }

  /** 6.7 N4 ruling 1: the `internal` count of an entry, or null. */
  failCount(key: string): QueueFailCount | null {
    const mem = this.memoryFail.get(key);
    if (mem) return mem;
    let raw: string | null = null;
    try { raw = this.kv.getString(this.failKey(key)); } catch { return null; }
    if (raw === null) return null;
    try {
      const v = JSON.parse(raw) as Record<string, unknown>;
      if (typeof v.n === "number" && typeof v.last_ms === "number") return { n: v.n, last_ms: v.last_ms };
    } catch { /* unreadable count: counts as none */ }
    return null;
  }

  setFailCount(key: string, value: QueueFailCount | null): void {
    if (value === null) {
      this.memoryFail.delete(key);
      try { this.kv.remove(this.failKey(key)); } catch { /* nothing stored */ }
      return;
    }
    if (this.memory.has(key) || !this.listed) { this.memoryFail.set(key, value); return; }
    let stored = false;
    try { stored = (this.kv as ListedKeyValueStore).trySetString(this.failKey(key), JSON.stringify(value)); } catch { stored = false; }
    if (!stored) this.memoryFail.set(key, value);
  }

  /** Removes every entry and count of this server (epoch change with reason deleted / created, 6.5). Returns the count. */
  clearAll(): number {
    let n = 0;
    for (const item of this.read()) { this.remove(item.key); n++; }
    if (this.listed) {
      try {
        for (const key of (this.kv as ListedKeyValueStore).keys()) {
          if (key.startsWith(this.failPrefix)) this.kv.remove(key);
        }
      } catch { /* leftover counts are deleted with their entries later, or are harmless */ }
    }
    return n;
  }
}

/** A queue entry's age rule (6.2): older than 365 days is dropped, never replayed. */
export function isExpired(createdMs: number, nowMs: number): boolean {
  return nowMs - createdMs > QUEUE_LIMITS.maxAgeMs;
}
