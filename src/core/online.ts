/**
 * D-01 online.ts: reachability from request outcomes (app: core/offline/connectivity.dart; no background pinging, the state
 * changes only when a request succeeds or fails) and the browser binding of Platform (createBrowserPlatform).
 *
 * The interface `Online` (api.ts) only reads. The recording side is `OnlineTracker`, defined here: the GraphQL client records
 * every request outcome on it when the object it is given is a tracker (assembly passes `createOnlineTracker()`).
 *
 * createBrowserPlatform is the ONE place in D-01 that touches browser globals (fetch, Date, timers, localStorage, crypto,
 * document, console). Everything else gets them through Platform.
 */
import type {
  KeyValueStore, Logger, Online, PageLifecycle, PagePhase, Platform, Result, SessionWatch, TabChannel, TabLock, ToastyError, Unsubscribe,
} from "./api";
import type { JsonMap } from "./contract";
import { DartRandom } from "../engine/api";
import { isConnectivityError } from "./errors";

export type ConnectivityState = "online" | "offline" | "reconnecting";

export interface OnlineTracker extends Online {
  state(): ConnectivityState;
  /** Record a finished request: success and every failure that proves the server answered mean online; offline and timeout
   *  mean offline; cancelled changes nothing (settles "reconnecting" back to offline when nothing is in flight). */
  record(result: Result<unknown>): void;
  /** Run a request: offline becomes reconnecting while it is in flight, then its outcome is recorded. */
  track<T>(request: () => Promise<Result<T>>): Promise<Result<T>>;
}

export function isOnlineTracker(o: unknown): o is OnlineTracker {
  return typeof o === "object" && o !== null
    && typeof (o as OnlineTracker).record === "function" && typeof (o as OnlineTracker).track === "function";
}

export function createOnlineTracker(initialOnline = true): OnlineTracker {
  let state: ConnectivityState = initialOnline ? "online" : "offline";
  let inFlight = 0;
  const listeners = new Set<(online: boolean) => void>();

  function set(next: ConnectivityState): void {
    if (next === state) return;
    const before = state === "online";
    state = next;
    const after = state === "online";
    if (before !== after) for (const l of [...listeners]) l(after);
  }
  function settleIfIdle(): void {
    if (inFlight === 0 && state === "reconnecting") set("offline");
  }
  function recordError(e: ToastyError): void {
    if (e.kind === "cancelled") { settleIfIdle(); return; }
    set(isConnectivityError(e) ? "offline" : "online");
  }
  function record(r: Result<unknown>): void {
    if (r.ok) set("online"); else recordError(r.error);
  }
  return {
    state: () => state,
    isOnline: () => state === "online",
    subscribe(listener: (online: boolean) => void): Unsubscribe {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    record,
    async track<T>(request: () => Promise<Result<T>>): Promise<Result<T>> {
      inFlight++;
      if (state === "offline") set("reconnecting");
      try {
        const r = await request();
        inFlight--;
        record(r);
        return r;
      } catch (e) {
        inFlight--;
        settleIfIdle();
        throw e;
      }
    },
  };
}

// =====================================================================================================================
// Browser binding
// =====================================================================================================================

/** The page's base: an absolute URL ending in "/" (DATA-CONTRACT rule 1): the <base> element's href, else the origin. */
function pageBaseUrl(): string {
  let base = "";
  try {
    const el = document.querySelector("base");
    if (el && el.href) base = el.href;
  } catch { /* no document */ }
  if (!base) base = location.origin + "/";
  const u = new URL(base, location.href);
  u.search = "";
  u.hash = "";
  let s = u.toString();
  if (!s.endsWith("/")) s = s.slice(0, s.lastIndexOf("/") + 1);
  return s;
}

function browserKeyValueStore(): KeyValueStore {
  const mem = new Map<string, string>();
  let ls: Storage | null = null;
  try {
    ls = window.localStorage;
    const probe = "toasty.probe";
    ls.setItem(probe, "1");
    ls.removeItem(probe);
  } catch { ls = null; }
  return {
    getString(key: string): string | null {
      if (ls) { try { return ls.getItem(key); } catch { /* fall through to memory */ } }
      return mem.get(key) ?? null;
    },
    setString(key: string, value: string): void {
      if (ls) { try { ls.setItem(key, value); mem.delete(key); return; } catch { /* quota or blocked */ } }
      mem.set(key, value);
    },
    remove(key: string): void {
      mem.delete(key);
      if (ls) { try { ls.removeItem(key); } catch { /* ignore */ } }
    },
  };
}

function browserLogger(): Logger {
  // one prefix per line: several pieces (the player pool, sound, retry, the play tracker) begin their lines with it themselves
  const p = (m: string): string => (m.startsWith("[toasty]") ? m : "[toasty] " + m);
  return {
    info: (m, d) => { if (d === undefined) console.info(p(m)); else console.info(p(m), d); },
    warn: (m, d) => { if (d === undefined) console.warn(p(m)); else console.warn(p(m), d); },
    error: (m, d) => { if (d === undefined) console.error(p(m)); else console.error(p(m), d); },
  };
}

/** A default channel (BroadcastChannel when present, else silent). ST-01's tabs.ts replaces it with the storage-event fallback. */
function defaultChannel(): TabChannel {
  const listeners = new Set<(m: JsonMap) => void>();
  let bc: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== "undefined") {
      bc = new BroadcastChannel("toasty-stash");
      bc.onmessage = (ev: MessageEvent) => {
        const d = ev.data;
        if (typeof d === "object" && d !== null) for (const l of [...listeners]) l(d as JsonMap);
      };
    }
  } catch { bc = null; }
  return {
    post(message: JsonMap): void { try { bc?.postMessage(message); } catch { /* ignore */ } },
    subscribe(listener: (m: JsonMap) => void): Unsubscribe { listeners.add(listener); return () => { listeners.delete(listener); }; },
    close(): void { try { bc?.close(); } catch { /* ignore */ } listeners.clear(); },
  };
}

/** A default lock: mutual exclusion inside this page only (no Web Locks on plain http, A-17). ST-01's tabs.ts replaces it with a cross-tab one. */
function defaultLock(setTimeoutFn: (fn: () => void, ms: number) => number): TabLock {
  const held = new Set<string>();
  const sleep = (ms: number) => new Promise<void>((r) => { setTimeoutFn(r, ms); });
  return {
    async run<T>(name: string, opts: { waitMs: number; signal?: AbortSignal }, fn: () => Promise<T>): Promise<T | null> {
      let waited = 0;
      while (held.has(name)) {
        if (waited >= opts.waitMs || opts.signal?.aborted) return null;
        await sleep(25);
        waited += 25;
      }
      held.add(name);
      try { return await fn(); } finally { held.delete(name); }
    },
  };
}

function seededRandom(): DartRandom {
  let seed = 0;
  try {
    const a = new Uint32Array(2);
    crypto.getRandomValues(a); // available on plain http (A-17); randomUUID and subtle are not
    seed = (a[0] as number) * 4294967296 + (a[1] as number);
  } catch {
    seed = Date.now() * 1000 + Math.floor(performance.now() * 1000) % 1000;
  }
  return new DartRandom(BigInt(Math.floor(seed)));
}

function browserLifecycle(): PageLifecycle {
  const listeners = new Set<(phase: PagePhase) => void>();
  let current: PagePhase = typeof document !== "undefined" && document.visibilityState === "hidden" ? "hidden" : "visible";
  const set = (next: PagePhase): void => {
    if (next === current && next !== "leaving") return;
    current = next;
    for (const l of [...listeners]) { try { l(next); } catch { /* a listener must not break the others */ } }
  };
  try {
    document.addEventListener("visibilitychange", () => { set(document.visibilityState === "hidden" ? "hidden" : "visible"); });
    window.addEventListener("pagehide", () => { set("leaving"); });
    // a page restored from the back-forward cache is visible again
    window.addEventListener("pageshow", () => { set(document.visibilityState === "hidden" ? "hidden" : "visible"); });
  } catch { /* no browser: phase stays as it is */ }
  return {
    phase: () => current,
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}

/** Session lost (R9): the first failure of kind "unauthorized" flips `lost()` and tells the subscribers once. */
export function createSessionWatch(): SessionWatch {
  let isLost = false;
  const listeners = new Set<() => void>();
  return {
    lost: () => isLost,
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    record(error) {
      if (error.kind !== "unauthorized" || isLost) return;
      isLost = true;
      for (const l of [...listeners]) { try { l(); } catch { /* ignore */ } }
    },
    restore() {
      if (!isLost) return;
      isLost = false;
      for (const l of [...listeners]) { try { l(); } catch { /* ignore */ } }
    },
  };
}

/** Called once, by the shell's assembly. */
export function createBrowserPlatform(): Platform {
  const setTimeoutFn = (fn: () => void, ms: number): number => window.setTimeout(fn, ms);
  return {
    clock: { nowMs: () => Date.now() },
    scheduler: {
      setTimeout: setTimeoutFn,
      clearTimeout: (h: number) => { window.clearTimeout(h); },
    },
    random: seededRandom(),
    kv: browserKeyValueStore(),
    channel: defaultChannel(),
    lock: defaultLock(setTimeoutFn),
    fetch: (input: string, init: RequestInit) => fetch(input, init),
    log: browserLogger(),
    baseUrl: pageBaseUrl(),
    lifecycle: browserLifecycle(),
  };
}
