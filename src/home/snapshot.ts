/**
 * HM-01 snapshot.ts: the saved page of Home's For you (H4; app lib/features/home/state/home_snapshot.dart, D145). The
 * last shown For you page (up to 24 cards) is kept per device in Platform.kv (the browser's storage, one per Stash
 * origin, which is the app's "per server"); a cold start paints it at once. Never a store document (BACKEND-CONTRACT
 * 6.0). Interface: src/home/api.ts (HomeSnapshotStore); this file imports only types from it.
 *
 * Format: `{ v: 1, savedAt: <ms>, items: [BrowseItem...] }`, BrowseItem being `{ kind, id, card }` with the card as the
 * GraphQL answer gave it (plain JSON). An entry of another version, an unreadable entry or one without items reads as
 * no snapshot (home_snapshot.dart:27-38). A write or remove that throws (storage full, blocked) is logged and ignored
 * (the app ignores write errors, home_lists.dart:570).
 */

import type { Platform } from "../core/api";
import type { BrowseItem, BrowseKind, HomeSnapshot, HomeSnapshotStore } from "./api";
import { HOME_SNAPSHOT_CARDS, HOME_SNAPSHOT_KEY_PREFIX } from "./constants";

/** home_snapshot.dart homeSnapshotCards (the leaf ./constants HOME_SNAPSHOT_CARDS; one copy, interface batch 5). */
export const HOME_SNAPSHOT_CARD_LIMIT = HOME_SNAPSHOT_CARDS;
/** home_snapshot.dart homeSnapshotVersion: bump when the JSON changes shape. */
export const HOME_SNAPSHOT_VERSION = 1;
/** The old fixed storage key (before the key was per server): a page found under it is ignored and removed. */
export const HOME_SNAPSHOT_KEY = "toasty.home.foryou";

/** The storage key of a server's saved page: the leaf prefix plus the base address (not under any STORAGE_KEYS prefix). */
export function homeSnapshotKeyOf(baseUrl: string): string {
  return HOME_SNAPSHOT_KEY_PREFIX + baseUrl;
}

const KINDS: ReadonlySet<string> = new Set<BrowseKind>(
  ["scene", "gallery", "image", "performer", "studio", "tag", "group", "marker"]);

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** The cards of a stored text, or null when it is not a current snapshot (any bad entry: null, as the app). */
export function homeSnapshotOf(text: string | null): HomeSnapshot | null {
  if (text === null) return null;
  try {
    const json: unknown = JSON.parse(text);
    if (!isPlainObject(json) || json["v"] !== HOME_SNAPSHOT_VERSION) return null;
    const list = json["items"];
    if (!Array.isArray(list)) return null;
    const items: BrowseItem[] = [];
    for (const e of list) {
      if (!isPlainObject(e)) return null;
      const kind = e["kind"];
      const id = e["id"];
      const card = e["card"];
      if (typeof kind !== "string" || !KINDS.has(kind) || typeof id !== "string" || !isPlainObject(card)) return null;
      items.push({ kind, id, card } as unknown as BrowseItem);
    }
    if (items.length === 0) return null;
    const savedAt = json["savedAt"];
    return { savedAt: typeof savedAt === "number" && Number.isFinite(savedAt) ? savedAt : 0, items };
  } catch {
    return null;
  }
}

/** The stored text of a snapshot of `items` (first 24, in order). */
export function homeSnapshotText(items: ReadonlyArray<BrowseItem>, savedAt: number): string {
  return JSON.stringify({
    v: HOME_SNAPSHOT_VERSION,
    savedAt,
    items: items.slice(0, HOME_SNAPSHOT_CARD_LIMIT).map((i) => ({ kind: i.kind, id: i.id, card: i.card })),
  });
}

export function createHomeSnapshotStore(platform: Platform): HomeSnapshotStore {
  const key = homeSnapshotKeyOf(platform.baseUrl);
  return {
    read(): HomeSnapshot | null {
      let text: string | null;
      try {
        if (platform.kv.getString(HOME_SNAPSHOT_KEY) !== null) platform.kv.remove(HOME_SNAPSHOT_KEY);
        text = platform.kv.getString(key);
      } catch (e) {
        platform.log.warn("[toasty] home: saved page could not be read", e);
        return null;
      }
      return homeSnapshotOf(text);
    },
    write(items: ReadonlyArray<BrowseItem>): void {
      if (items.length === 0) return;
      try {
        platform.kv.setString(key, homeSnapshotText(items, platform.clock.nowMs()));
      } catch (e) {
        platform.log.warn("[toasty] home: saved page could not be written", e);
      }
    },
    clear(): void {
      try {
        platform.kv.remove(key);
      } catch (e) {
        platform.log.warn("[toasty] home: saved page could not be removed", e);
      }
    },
  };
}
