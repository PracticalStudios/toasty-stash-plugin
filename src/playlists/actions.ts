/**
 * PlaylistActions: every playlist read and write the screens use, in ONE serial queue per tab (two quick saves never create Watch later
 * twice). Port of PlaylistActions in the app's features/playlists/state/playlist_state.dart (saveTo, tapTarget, listsOf, createPlaylist,
 * deletePlaylist, restore, removeFrom, changeMany, freshLayout) plus the desktop's one addition: when the tab becomes visible again the layout
 * is re-read once, so a save made on the phone shows without a reload (spec 3.1 decision 5).
 *
 * Reads are not queued (the layout, a scene's lists); every write is. The layout is kept in memory and replaced by `freshLayout()`; a write that
 * changes the playlists reads it again before it answers (the old layout stays in place until the new one arrives; only a failed re-read drops it, so
 * the next `layout()` reads again). Subscribers (the Saved page, the Save window, the watch page) hear every layout change.
 */
import type { GqlClient, RequestOptions, Result } from "../core/api";
import { fail, ok } from "../core/errors";
import type { CoverCache } from "./covers";
import { createCoverCache } from "./covers";
import { deletePlaylist as guardedDelete } from "./delete";
import { createPlaylist as ensureCreate, ensureLayout, restoreTag } from "./ensure";
import type { EnsureDeps } from "./ensure";
import { discoverLayout, nextIndex, sceneLinks } from "./layout";
import type { MembershipStore } from "./membership";
import { createMembershipStore } from "./membership";
import type { PlaylistPrefs } from "./prefs";
import type { MembershipChange, PlaylistInfo, PlaylistLayout } from "./types";
import { NO_LAYOUT, VIRTUAL_WATCH_LATER, watchLaterOf } from "./types";
import { applyChanges } from "./write";

/** What a save answered: the list it went to; `already` = the server had the video there (nothing written). */
export interface SaveResult {
  readonly list: PlaylistInfo;
  readonly already: boolean;
}

export interface PlaylistActions {
  readonly membership: MembershipStore;
  readonly covers: CoverCache;
  readonly prefs: PlaylistPrefs;
  /** The layout in memory, or null before the first read. */
  current(): PlaylistLayout | null;
  /** The layout: the one in memory, else read now. */
  layout(): Promise<Result<PlaylistLayout>>;
  /** The playlists as the server has them now (read again). */
  freshLayout(): Promise<Result<PlaylistLayout>>;
  /** Where a tap on Save goes: the last list used when it still exists, else Watch later (the virtual one before the first save). */
  tapTarget(): Promise<PlaylistInfo>;
  /** The playlists `sceneId` is in, read from the server now. Also updates the membership store. */
  listsOf(sceneId: string): Promise<Result<ReadonlySet<string>>>;
  /** Puts the video at the end of `target` (creating tag, root and Watch later first when `target` is the virtual one). Add-only. */
  saveTo(sceneId: string, target: PlaylistInfo): Promise<Result<SaveResult>>;
  /** A new playlist; with `sceneId` it holds that video. Answers the playlist. */
  createPlaylist(name: string, sceneId?: string): Promise<Result<PlaylistInfo>>;
  /** The guarded delete (src/playlists/delete.ts) through the queue. */
  deletePlaylist(info: PlaylistInfo): Promise<Result<true>>;
  /** "Restore playlists": a new root with the tagged playlists linked back. */
  restore(): Promise<Result<PlaylistLayout>>;
  /** Takes the video out of one playlist (the other videos keep their numbers: gaps are harmless). */
  removeFrom(sceneId: string, listId: string): Promise<Result<true>>;
  /** Any set of membership changes in one `scenesUpdate`. */
  changeMany(changes: ReadonlyArray<MembershipChange>): Promise<Result<true>>;
  /** Hears every change of the layout (a write, a re-read). */
  subscribe(l: () => void): () => void;
  /** Stops the visibility listener. */
  dispose(): void;
}

export interface PlaylistActionsDeps {
  readonly gql: GqlClient;
  readonly prefs: PlaylistPrefs;
  /** Page lifecycle (Platform.lifecycle); optional: without it there is no re-read on return. */
  readonly lifecycle?: { subscribe(l: (phase: "visible" | "hidden" | "leaving") => void): () => void };
  readonly membership?: MembershipStore;
  readonly covers?: CoverCache;
  readonly opts?: RequestOptions;
}

export function createPlaylistActions(deps: PlaylistActionsDeps): PlaylistActions {
  const { gql, prefs } = deps;
  const membership = deps.membership ?? createMembershipStore();
  const covers = deps.covers ?? createCoverCache(gql);
  const ensureDeps: EnsureDeps = { gql, store: prefs.ids, ...(deps.opts ? { opts: deps.opts } : {}) };
  const listeners = new Set<() => void>();
  let held: PlaylistLayout | null = null;
  let reading: Promise<Result<PlaylistLayout>> | null = null;
  let chain: Promise<unknown> = Promise.resolve();

  const tell = (): void => { for (const l of Array.from(listeners)) { try { l(); } catch { /* a listener must not stop the others */ } } };
  const setLayout = (l: PlaylistLayout | null): void => { held = l; tell(); };

  function serial<T>(job: () => Promise<T>): Promise<T> {
    const run = chain.then(job, job);
    chain = run.catch(() => undefined);
    return run;
  }

  let readSeq = 0;
  function freshLayout(): Promise<Result<PlaylistLayout>> {
    const mine = ++readSeq;
    // Never rejects (discoverLayout answers failures as a Result) and never keeps a failed read: the next call reads again.
    const p: Promise<Result<PlaylistLayout>> = discoverLayout(gql, prefs.ids, deps.opts)
      .catch((e: unknown) => fail<PlaylistLayout>({ kind: "unknown", message: e instanceof Error ? e.message : String(e), operation: "freshLayout" }))
      .then((r) => {
        if (reading === p) reading = null;
        // Only the newest read may replace the layout: an older one that lands late would bring back what a write just changed.
        if (r.ok && mine === readSeq) setLayout(r.value);
        return r;
      });
    reading = p;
    return p;
  }

  /** After a write: read the playlists again so the layout stays current (kept as it is meanwhile); a failed read drops it (the next layout() retries). */
  async function renew(): Promise<void> {
    const r = await freshLayout();
    if (!r.ok) setLayout(null);
  }

  function layout(): Promise<Result<PlaylistLayout>> {
    if (held) return Promise.resolve(ok(held));
    return reading ?? freshLayout();
  }

  /** The playlist ids among a scene's group ids (the root and ordinary groups are not playlists). */
  function playlistLinksOf(groupIds: Iterable<string>, l: PlaylistLayout): Set<string> {
    const lists = new Set(l.playlists.map((p) => p.id));
    const out = new Set<string>();
    for (const g of groupIds) if (lists.has(g)) out.add(g);
    return out;
  }

  function refreshCovers(changes: ReadonlyArray<MembershipChange>): void {
    const ids = new Set<string>();
    for (const c of changes) {
      for (const k of Object.keys(c.add ?? {})) ids.add(k);
      for (const k of Object.keys(c.put ?? {})) ids.add(k);
      for (const k of c.drop ?? []) ids.add(k);
    }
    // The old picture stays up while the new one is read.
    for (const id of ids) void covers.load(id, true);
  }

  /** The Playlist tag is a helper the owner may delete or take off in the web UI: put it back on this playlist (best effort, after the save). */
  async function repairTag(list: PlaylistInfo): Promise<void> {
    const heldTag = held?.tagId ?? null;
    const cur = held?.playlists.find((p) => p.id === list.id);
    if (heldTag !== null && (cur?.tagIds.includes(heldTag) ?? true)) return;
    let r = await discoverLayout(gql, prefs.ids, deps.opts);
    if (r.ok && r.value.tagId === null) r = await ensureLayout(ensureDeps, false);
    if (!r.ok) return;
    const now = r.value.playlists.find((p) => p.id === list.id);
    if (!now || r.value.tagId === null || now.tagIds.includes(r.value.tagId)) return;
    await restoreTag(ensureDeps, now, r.value.tagId);
  }

  async function put(sceneId: string, list: PlaylistInfo): Promise<Result<SaveResult>> {
    const next = await nextIndex(gql, list.id, deps.opts);
    if (!next.ok) return fail(next.error);
    // Add-only: a video the server already has in this list keeps its place (never renumbered), whatever this tab believed.
    const w = await applyChanges(gql, [{ sceneId, add: { [list.id]: next.value } }], deps.opts);
    if (!w.ok) return fail(w.error);
    const already = !w.value.includes(sceneId);
    prefs.setLastList(list.id);
    membership.add(sceneId, list.id);
    if (!already) await repairTag(list);
    await renew();
    if (!already) void covers.load(list.id, true);
    return ok({ list, already });
  }

  const api: PlaylistActions = {
    membership, covers, prefs,
    current: () => held,
    layout,
    freshLayout,
    async tapTarget() {
      const r = await layout();
      const l = r.ok ? r.value : NO_LAYOUT;
      const last = prefs.lastList();
      const p = last === null ? null : l.playlists.find((x) => x.id === last) ?? null;
      return p ?? watchLaterOf(l) ?? VIRTUAL_WATCH_LATER;
    },
    async listsOf(sceneId) {
      const [links, lay] = await Promise.all([sceneLinks(gql, [sceneId], deps.opts), layout()]);
      if (!links.ok) return fail(links.error);
      const l = lay.ok ? lay.value : (held ?? NO_LAYOUT);
      const lists = playlistLinksOf(links.value.get(sceneId)?.keys() ?? [], l);
      membership.set(sceneId, lists);
      return ok(lists);
    },
    saveTo(sceneId, target) {
      return serial(async () => {
        let list = target;
        if (list.id === "") {
          const e = await ensureLayout(ensureDeps, true);
          if (!e.ok) return fail(e.error);
          const w = watchLaterOf(e.value);
          if (!w) return fail({ kind: "unknown", message: "Watch later could not be created", operation: "saveTo" });
          list = w;
          setLayout(e.value);
        }
        return put(sceneId, list);
      });
    },
    createPlaylist(name, sceneId) {
      return serial(async () => {
        const c = await ensureCreate(ensureDeps, name);
        if (!c.ok || sceneId === undefined) { await renew(); return c; }
        const r = await put(sceneId, c.value);
        return r.ok ? ok(r.value.list) : fail(r.error);
      });
    },
    deletePlaylist(info) {
      return serial(async () => {
        const r = await guardedDelete(gql, info, prefs.ids, deps.opts);
        if (r.ok) {
          membership.forgetList(info.id);
          covers.invalidate(info.id);
          if (prefs.lastList() === info.id) prefs.setLastList(null);
          await renew();
        }
        return r;
      });
    },
    restore() {
      return serial(async () => {
        const r = await ensureLayout(ensureDeps, false);
        if (r.ok) setLayout(r.value); else setLayout(null);
        return r;
      });
    },
    removeFrom(sceneId, listId) {
      return api.changeMany([{ sceneId, drop: [listId] }]).then((r) => {
        if (r.ok) membership.remove(sceneId, listId);
        return r;
      });
    },
    changeMany(changes) {
      return serial(async () => {
        const r = await applyChanges(gql, changes, deps.opts);
        if (!r.ok) return fail(r.error);
        await renew();
        refreshCovers(changes);
        return ok(true as const);
      });
    },
    subscribe(l) { listeners.add(l); return () => { listeners.delete(l); }; },
    dispose() { off?.(); off = null; },
  };

  // Desktop only: coming back to the tab re-reads the layout once (only when something already read it).
  let off: (() => void) | null = deps.lifecycle
    ? deps.lifecycle.subscribe((phase) => { if (phase === "visible" && held !== null) void freshLayout(); })
    : null;
  return api;
}
