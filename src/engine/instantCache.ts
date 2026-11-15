/**
 * Device-local first-paint cache: a straight port of feed_instant_cache.dart
 * (StashTV-Flutter/lib/features/feed/engine/feed_instant_cache.dart, read-only reference, sha256 9dfb8be1...).
 * Storage is injected so the engine does no I/O itself.
 *
 * Notes on the port:
 * - Dart jsonEncode of the record is jsJsonEncode (math.ts), as the Dart code itself calls jsJsonEncode at this line.
 * - Dart `on Object` (every error) is `catch` (every error) here.
 * - Dart's `pg as List` (a TypeError for a non-list page) is an explicit throw, caught as in Dart.
 */
import { FeedConstants } from "./constants";
import { FeedPost, isDartList, isJsonObject, jget } from "./models";
import { dartJsonDecode, jsonInt, jsJsonEncode } from "./math";
import { FeedClock } from "./savePolicy";

/** Minimal string key-value storage. */
export interface FeedKeyValueStore {
  getString(key: string): string | null;
  setString(key: string, value: string): void;
  remove(key: string): void;
}

/** FeedKeyValueStore kept in memory. */
export class InMemoryFeedKeyValueStore implements FeedKeyValueStore {
  readonly values = new Map<string, string>();

  getString(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setString(key: string, value: string): void {
    this.values.set(key, value);
  }

  remove(key: string): void {
    this.values.delete(key);
  }
}

export interface InstantCacheRecordInit {
  pages: FeedPost[][];
  signature: string;
  savedAt: number;
  stateVersion?: number | null;
}

/** A stored instant-cache record. */
export class InstantCacheRecord {
  readonly pages: FeedPost[][];
  readonly signature: string;
  /** Epoch ms when written. */
  readonly savedAt: number;
  readonly stateVersion: number | null;

  constructor(init: InstantCacheRecordInit) {
    this.pages = init.pages;
    this.signature = init.signature;
    this.savedAt = init.savedAt;
    this.stateVersion = init.stateVersion ?? null;
  }

  toJson(): Record<string, unknown> {
    return {
      pages: this.pages.map((pg) => pg.map((p) => p.toJson())),
      signature: this.signature,
      savedAt: this.savedAt,
      stateVersion: this.stateVersion,
    };
  }
}

/** Read, write and clear rules for the instant cache. */
export class FeedInstantCache {
  private readonly _store: FeedKeyValueStore;
  private readonly _clock: FeedClock;

  constructor(store: FeedKeyValueStore, clock: FeedClock) {
    this._store = store;
    this._clock = clock;
  }

  /** Store pages as light posts with signature; failures are ignored. */
  write(pages: FeedPost[][], signature: string): void {
    try {
      const record = new InstantCacheRecord({
        pages: pages.map((pg) => pg.map((p) => p.light())),
        signature,
        savedAt: this._clock.nowMs(),
        stateVersion: FeedConstants.stateVersion,
      });
      this._store.setString(FeedConstants.instantCacheKey, jsJsonEncode(record.toJson()));
    } catch {
      // Instant paint simply will not happen.
    }
  }

  /**
   * The record when it has pages, a string signature, state version 3, an age of 0 to 7 days, and a signature whose
   * first three entries equal sort, filterMode and search; else null.
   */
  read(sort: string, filterMode: string, search: string | null): InstantCacheRecord | null {
    try {
      const raw = this._store.getString(FeedConstants.instantCacheKey);
      if (raw === null || raw.length === 0) return null;
      const rec: unknown = dartJsonDecode(raw);
      if (!isJsonObject(rec)) return null;
      const pages = jget(rec, "pages");
      if (!isDartList(pages) || pages.length === 0) return null;
      const signature = jget(rec, "signature");
      if (typeof signature !== "string") return null;
      if (jget(rec, "stateVersion") !== FeedConstants.stateVersion) return null;
      const savedAt = jsonInt(jget(rec, "savedAt")) ?? 0;
      const age = this._clock.nowMs() - savedAt;
      if (age < 0 || age > FeedConstants.instantCacheMaxAgeMs) return null;
      const sig: unknown = dartJsonDecode(signature);
      if (!isDartList(sig) || sig.length < 3) return null;
      if (sig[0] !== sort || sig[1] !== filterMode || sig[2] !== (search ?? "")) {
        return null;
      }
      return new InstantCacheRecord({
        pages: pages.map((pg: unknown) => {
          if (!isDartList(pg)) throw new TypeError("page is not a list");
          return pg.map((p: unknown) => FeedPost.fromJson(p));
        }),
        signature,
        savedAt,
        stateVersion: FeedConstants.stateVersion,
      });
    } catch {
      return null;
    }
  }

  /** Remove the record. */
  clear(): void {
    try {
      this._store.remove(FeedConstants.instantCacheKey);
    } catch {
      // Ignored, as in the add-on.
    }
  }
}
