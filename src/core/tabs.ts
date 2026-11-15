/**
 * ST-01 tabs.ts: the cross-tab parts of the platform (interface: src/core/api.ts TabChannel, TabLock, createTabChannel,
 * createTabLock; BACKEND-CONTRACT 7 rule 6, 6.2, 6.7; spike A-17: no Web Locks, no randomUUID on a plain-http address).
 *
 * Like online.ts createBrowserPlatform, this file is a browser binding: it is the one ST-01 file that touches browser
 * globals (BroadcastChannel, the `storage` event, localStorage, crypto.getRandomValues for an instance id). The store
 * client (store.ts, pending.ts) touches none of them; it gets everything through Platform.
 *
 * The assembly (SH-INT) builds:
 *   const kv = createTabStorage();
 *   const base = createBrowserPlatform();
 *   const platform = { ...base, kv, channel: createTabChannel("toasty-stash", kv),
 *                      lock: createTabLock(kv, base.clock, base.scheduler) };
 * createTabStorage is needed because the queue of BACKEND-CONTRACT 6.7 is one storage key per entry and must be listed;
 * the declared KeyValueStore (getString / setString / remove) cannot list keys.
 */
import type { KeyValueStore as FeedKeyValueStore, Clock, Scheduler, TabChannel, TabLock, Unsubscribe } from "./api";
import type { JsonMap } from "./contract";
import { STORAGE_KEYS } from "./constants";
import type { ListedKeyValueStore } from "./api";

/** An id for this page's channel and lock instances (no randomUUID on plain http: getRandomValues is available, A-17). */
function instanceId(): string {
  let s = "";
  try {
    const a = new Uint32Array(2);
    crypto.getRandomValues(a);
    s = (a[0] as number).toString(36) + (a[1] as number).toString(36);
  } catch {
    s = Math.floor(Math.random() * 1e12).toString(36) + Math.floor(Math.random() * 1e12).toString(36);
  }
  return s;
}

/** The storage key the fallback channel writes its messages to. */
function channelKey(name: string): string {
  return STORAGE_KEYS.tabMessagePrefix + name;
}

/**
 * BroadcastChannel named `name`; where the browser has none, the `storage` event of a message key written through `kv`
 * (BACKEND-CONTRACT 7 rule 6). A tab never hears its own messages (both transports behave that way). A listener that
 * throws does not stop the others.
 */
export function createTabChannel(name: string, kv: FeedKeyValueStore): TabChannel {
  const listeners = new Set<(message: JsonMap) => void>();
  const me = instanceId();
  let counter = 0;
  const deliver = (m: unknown): void => {
    if (typeof m !== "object" || m === null || Array.isArray(m)) return;
    for (const l of [...listeners]) {
      try { l(m as JsonMap); } catch { /* one listener must not break the others */ }
    }
  };

  let bc: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== "undefined") {
      bc = new BroadcastChannel(name);
      bc.onmessage = (ev: MessageEvent) => deliver(ev.data);
    }
  } catch { bc = null; }

  let onStorage: ((ev: StorageEvent) => void) | null = null;
  if (bc === null) {
    onStorage = (ev: StorageEvent) => {
      if (ev.key !== channelKey(name) || ev.newValue === null) return;
      try {
        const w = JSON.parse(ev.newValue) as { from?: unknown; m?: unknown };
        if (w.from !== me) deliver(w.m);
      } catch { /* not our message */ }
    };
    try { window.addEventListener("storage", onStorage); } catch { onStorage = null; }
  }

  return {
    post(message: JsonMap): void {
      if (bc !== null) {
        try { bc.postMessage(message); } catch { /* closed or not cloneable: tabs re-read on their next trigger */ }
        return;
      }
      // a new value every time, so the storage event fires in the other tabs even for an equal message
      try { kv.setString(channelKey(name), JSON.stringify({ from: me, n: ++counter, m: message })); } catch { /* storage blocked */ }
    },
    subscribe(listener: (message: JsonMap) => void): Unsubscribe {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    close(): void {
      try { bc?.close(); } catch { /* already closed */ }
      if (onStorage !== null) { try { window.removeEventListener("storage", onStorage); } catch { /* no window */ } }
      listeners.clear();
    },
  };
}

/** How long a lock lease lasts without renewal, and how often the holder renews it. */
const LEASE_MS = 5_000;
const RENEW_MS = 1_500;
/** Wait after writing a claim before reading it back (another tab's claim written at the same moment wins or loses here). */
const SETTLE_MS = 30;
const RETRY_MS = 50;

/**
 * A cross-tab lock without Web Locks (A-17): a lease `{ owner, until }` under `toasty.lock.<name>` in `kv`, claimed by
 * writing it, waiting SETTLE_MS and reading it back, renewed every RENEW_MS while `fn` runs, removed afterwards. A tab
 * that dies leaves a lease that ends after LEASE_MS.
 * Best effort: localStorage has no compare-and-set, so two tabs writing a claim within the settle time can in rare cases
 * both read their own value back. Nothing in the store client depends on this lock (BACKEND-CONTRACT 6.7: "this design
 * does not need a lock"); it is for callers whose double run is harmless but wasteful.
 * Returns null when the lock was not obtained within `waitMs` (0 = try once) or `signal` fired.
 */
export function createTabLock(kv: FeedKeyValueStore, clock: Clock, scheduler: Scheduler): TabLock {
  const me = instanceId();
  let counter = 0;
  const sleep = (ms: number): Promise<void> => new Promise<void>((resolve) => { scheduler.setTimeout(resolve, ms); });
  const read = (key: string): { owner: string; until: number } | null => {
    try {
      const raw = kv.getString(key);
      if (raw === null) return null;
      const v = JSON.parse(raw) as { owner?: unknown; until?: unknown };
      return typeof v.owner === "string" && typeof v.until === "number" ? { owner: v.owner, until: v.until } : null;
    } catch {
      return null;
    }
  };
  const write = (key: string, owner: string): void => {
    try { kv.setString(key, JSON.stringify({ owner, until: clock.nowMs() + LEASE_MS })); } catch { /* blocked storage: claim fails */ }
  };

  return {
    async run<T>(name: string, opts: { waitMs: number; signal?: AbortSignal }, fn: () => Promise<T>): Promise<T | null> {
      const key = STORAGE_KEYS.lockPrefix + name;
      const owner = me + "." + (++counter);
      const deadline = clock.nowMs() + Math.max(0, opts.waitMs);
      for (;;) {
        if (opts.signal?.aborted) return null;
        const cur = read(key);
        if (cur === null || cur.until < clock.nowMs()) {
          write(key, owner);
          await sleep(SETTLE_MS);
          if (read(key)?.owner === owner) break;
        }
        if (clock.nowMs() >= deadline) return null;
        await sleep(RETRY_MS);
      }
      let held = true;
      let timer = 0;
      const renew = (): void => {
        if (!held) return;
        if (read(key)?.owner === owner) write(key, owner);
        timer = scheduler.setTimeout(renew, RENEW_MS);
      };
      timer = scheduler.setTimeout(renew, RENEW_MS);
      try {
        return await fn();
      } finally {
        held = false;
        scheduler.clearTimeout(timer);
        if (read(key)?.owner === owner) { try { kv.remove(key); } catch { /* the lease ends by itself */ } }
      }
    },
  };
}

/**
 * The browser's localStorage as the platform key-value store, with the two capabilities the queue needs (pending.ts
 * ListedKeyValueStore): `keys()` and `trySetString()` (false when the value did not reach storage: quota or blocked, 6.7
 * m9). Like D-01's binding, a value storage refuses is kept in this page's memory, so getString still finds it.
 */
export function createTabStorage(): ListedKeyValueStore {
  const mem = new Map<string, string>();
  let ls: Storage | null = null;
  try {
    ls = window.localStorage;
    const probe = "toasty.probe";
    ls.setItem(probe, "1");
    ls.removeItem(probe);
  } catch { ls = null; }

  const trySet = (key: string, value: string): boolean => {
    if (ls) {
      try { ls.setItem(key, value); mem.delete(key); return true; } catch { /* quota or blocked */ }
    }
    mem.set(key, value);
    return false;
  };
  return {
    getString(key: string): string | null {
      const m = mem.get(key);
      if (m !== undefined) return m;
      if (ls) { try { return ls.getItem(key); } catch { /* blocked: memory only */ } }
      return null;
    },
    setString(key: string, value: string): void { trySet(key, value); },
    trySetString: trySet,
    remove(key: string): void {
      mem.delete(key);
      if (ls) { try { ls.removeItem(key); } catch { /* blocked */ } }
    },
    keys(): string[] {
      const out = new Set<string>(mem.keys());
      if (ls) {
        const n = ls.length; // a blocked storage throws here: the caller treats that as "cannot read"
        for (let i = 0; i < n; i++) { const k = ls.key(i); if (k !== null) out.add(k); }
      }
      return [...out];
    },
  };
}
