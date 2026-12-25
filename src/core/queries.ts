/**
 * D-01 queries.ts: StashData (the rules more than one caller would otherwise rewrite) and the play activity sender.
 * Interface: src/core/api.ts (StashData, ServerPlayPolicy, PlaySave, PlayActivitySender). Rules: ref/DATA-CONTRACT.md rules 2, 3, 6, 8,
 * "Play reporting" 3 to 7; app: player/service/play_activity_sender.dart, player/domain/play_accounting.dart.
 *
 * Query texts are never written here: operations are named and typed by src/core/contract.ts.
 */
import type {
  BackendClient, GqlClient, Online, Platform, PlayActivitySender, PlaySave, RequestOptions, Result, ServerPlayPolicy, StashData, StashSettings,
} from "./api";
import type { PLUGIN_ID as LOADER_PLUGIN_ID } from "../loader";
/** HM-08: the plugin id as a local constant typed against src/loader.ts: a value import of the loader (the entry script's
 *  module) puts it into a screen's output a second time and fails the build ("One copy, checked"). */
const PLUGIN_ID: typeof LOADER_PLUGIN_ID = "toasty-stash";
import {
  buildFeedGalleryImagesBatch, buildGalleryCoverImagesBatch, FEED_GALLERY_IMAGES_BATCH_MAX, GALLERY_COVER_IMAGES_BATCH_MAX,
} from "./contract";
import type {
  FeedGalleryImagesBatchResult, GalleryCardFields, GalleryCoverImagesBatchResult, ImageCardFields, JsonMap, SceneCardFields,
  SceneDetailFields,
} from "./contract";
import { STASH_SETTING_DEFAULTS } from "./constants";
import { errorFacts, fail, isConnectivityError, ok, toastyError } from "./errors";

/** B5: what stashSettings answers when the read FAILS: play reporting off until a good read says on (a failure never turns
 *  play reporting on); minimumPlayPercent keeps its default. STASH_SETTING_DEFAULTS stays the value of a key MISSING from a
 *  good answer (trackActivity missing = on, Stash 0.26.0+). */
const FAILED_READ_SETTINGS = { trackActivity: false, minimumPlayPercent: STASH_SETTING_DEFAULTS.minimumPlayPercent } as const;
import type { GqlClientInternal } from "./gql";

/** Favorite-only write of a performer, studio or tag (DATA-CONTRACT: PerformerUpdateFavorite, StudioUpdateFavorite,
 *  TagUpdateFavorite; app: named_entity_repositories.dart setFavorite, E8): sends only `id` and `favorite` and answers the value
 *  the server stored (the app's Result<bool>). A write: the client never retries it. */
export async function setEntityFavorite(
  gql: GqlClient, kind: "performer" | "studio" | "tag", id: string, favorite: boolean, opts?: RequestOptions,
): Promise<Result<boolean>> {
  const vars = { id, favorite };
  let stored: { readonly favorite: boolean } | null | undefined;
  if (kind === "performer") {
    const r = await gql.request("PerformerUpdateFavorite", vars, opts);
    if (!r.ok) return fail(r.error);
    stored = r.value.performerUpdate;
  } else if (kind === "studio") {
    const r = await gql.request("StudioUpdateFavorite", vars, opts);
    if (!r.ok) return fail(r.error);
    stored = r.value.studioUpdate;
  } else {
    const r = await gql.request("TagUpdateFavorite", vars, opts);
    if (!r.ok) return fail(r.error);
    stored = r.value.tagUpdate;
  }
  if (stored === null || stored === undefined) {
    return fail(toastyError("unknown", kind + "Update returned nothing", { operation: kind[0].toUpperCase() + kind.slice(1) + "UpdateFavorite" }));
  }
  return ok(stored.favorite);
}

/** Add one O to a scene (the O-count button of the watch page; app: player_actions.dart addO over SceneAddO): answers the count the
 *  server holds after the write (the app's Result<int>). A write to the user's Stash: the client never retries it. */
export async function addSceneO(gql: GqlClient, sceneId: string, opts?: RequestOptions): Promise<Result<number>> {
  const r = await gql.request("SceneAddO", { id: sceneId }, opts);
  if (!r.ok) return fail(r.error);
  const stored = r.value.sceneAddO;
  if (stored === null || stored === undefined) {
    return fail(toastyError("unknown", "sceneAddO returned nothing", { operation: "SceneAddO" }));
  }
  return ok(stored.count);
}

/** Take the newest O off a scene (the Undo of the card menu's "O-counter +1"; app: scene_detail_source.dart OCountChange.decrement): answers the
 *  count the server holds after the write. A write to the user's Stash: never retried. */
export async function deleteSceneO(gql: GqlClient, sceneId: string, opts?: RequestOptions): Promise<Result<number>> {
  const r = await gql.request("SceneDeleteO", { id: sceneId }, opts);
  if (!r.ok) return fail(r.error);
  const stored = r.value.sceneDeleteO;
  if (stored === null || stored === undefined) {
    return fail(toastyError("unknown", "sceneDeleteO returned nothing", { operation: "SceneDeleteO" }));
  }
  return ok(stored.count);
}

/** Ids per FindSceneCardsByIds /FeedGalleryCardsByIds request (a window of known ids; per_page = the window size). */
export const IDS_WINDOW = 100;

/** DATA-CONTRACT rule 6: the first path segment of a Stash media URL. */
const MEDIA_ROUTES: ReadonlySet<string> = new Set(["scene", "image", "gallery", "performer", "studio", "tag", "group", "movie", "downloads"]);

function deepCopy<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function asMap(v: unknown): JsonMap {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as JsonMap) : {};
}

function getCaseInsensitive(map: JsonMap, key: string): unknown {
  if (Object.prototype.hasOwnProperty.call(map, key)) return map[key];
  const lower = key.toLowerCase();
  for (const k of Object.keys(map)) if (k.toLowerCase() === lower) return map[k];
  return undefined;
}

/** A number setting as is (no integer parsing; Stash stores a number); a numeric string is accepted; anything else is null. */
function parseNumberSetting(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = String(v).trim();
  if (s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}


type WithId = { readonly id: string };

export function createStashData(gql: GqlClientInternal, platform: Platform): StashData {
  const client = gql;
  const baseUrl = platform.baseUrl.endsWith("/") ? platform.baseUrl : platform.baseUrl + "/";
  let basePath = "/";
  let baseOrigin = "";
  try {
    const u = new URL(baseUrl);
    basePath = u.pathname.endsWith("/") ? u.pathname : u.pathname + "/";
    baseOrigin = u.origin;
  } catch { /* an unusual base: media URLs are returned as they are */ }

  /**
   * Rule 8: `ids` that no longer exist fail the whole request. Remove the id the error names, ask again, report it as missing.
   * Items come back in the order of `ids` (an id given twice is returned once).
   */
  async function byIds<T extends WithId>(
    ids: ReadonlyArray<string>,
    fetchWindow: (window: string[]) => Promise<Result<T[]>>,
  ): Promise<Result<{ items: T[]; missing: string[] }>> {
    const unique: string[] = [];
    const seen = new Set<string>();
    for (const id of ids) if (!seen.has(id)) { seen.add(id); unique.push(id); }
    const found = new Map<string, T>();
    const missing = new Set<string>();
    for (let i = 0; i < unique.length; i += IDS_WINDOW) {
      let window = unique.slice(i, i + IDS_WINDOW);
      for (let guard = 0; window.length > 0 && guard <= IDS_WINDOW + 1; guard++) {
        const r = await fetchWindow(window);
        if (r.ok) {
          for (const item of r.value) found.set(item.id, item);
          break;
        }
        const gone = r.error.kind === "not_found" ? (r.error.missingIds ?? []).filter((m) => window.includes(m)) : [];
        if (gone.length === 0) return fail(r.error);
        for (const g of gone) missing.add(g);
        window = window.filter((x) => !missing.has(x));
      }
    }
    const items: T[] = [];
    const missingOut: string[] = [];
    for (const id of unique) {
      const item = found.get(id);
      if (item) items.push(item);
      else missingOut.push(id); // also an id the server silently left out
    }
    return ok({ items, missing: missingOut });
  }

  async function readUi(opts?: RequestOptions): Promise<Result<JsonMap>> {
    const r = await gql.request("FrontPageUi", {}, opts);
    if (!r.ok) return fail(r.error);
    // NB1: a malformed answer is a FAILED read, never an empty map (an empty map would read as "play reporting on" and
    // let updateUiMap write back only the changed key, erasing the user's other Stash interface settings).
    const c: unknown = r.value.configuration;
    const ui = c !== null && typeof c === "object" ? (c as JsonMap).ui : undefined;
    if (ui === null || typeof ui !== "object" || Array.isArray(ui)) {
      return fail(toastyError("unknown", "FrontPageUi answer without a ui map", { operation: "FrontPageUi" }));
    }
    return ok(ui as JsonMap);
  }

  async function readPlugin(opts?: RequestOptions): Promise<Result<JsonMap>> {
    const r = await gql.request("PluginConfiguration", { include: [PLUGIN_ID] }, opts);
    if (!r.ok) return fail(r.error);
    // a malformed answer is a failed read, as in readUi: a write after it would send only the changed keys
    const c = r.value.configuration;
    const plugins = c !== null && typeof c === "object" && !Array.isArray(c) ? (c as JsonMap).plugins : undefined;
    if (plugins === null || typeof plugins !== "object" || Array.isArray(plugins)) {
      return fail(toastyError("unknown", "PluginConfiguration answer without a plugins map", { operation: "PluginConfiguration" }));
    }
    return ok(asMap((plugins as JsonMap)[PLUGIN_ID])); // a missing entry for our id stays {}
  }

  const data: StashData = {
    gql,

    scenesByIds(ids, opts) {
      return byIds<SceneCardFields>(ids, async (window) => {
        const r = await gql.request("FindSceneCardsByIds", { ids: window, per_page: window.length }, opts);
        return r.ok ? ok(r.value.findScenes.scenes) : fail(r.error);
      });
    },

    galleriesByIds(ids, opts) {
      return byIds<GalleryCardFields>(ids, async (window) => {
        const r = await gql.request("FeedGalleryCardsByIds", { ids: window, per_page: window.length }, opts);
        return r.ok ? ok(r.value.findGalleries.galleries) : fail(r.error);
      });
    },

    async sceneDetail(id, opts): Promise<Result<SceneDetailFields | null>> {
      const r = await gql.request("FindSceneDetail", { id }, opts);
      return r.ok ? ok(r.value.findScene ?? null) : fail(r.error);
    },

    async galleryImages(galleryIds, perGallery, opts) {
      const out = new Map<string, ImageCardFields[]>();
      if (typeof client.requestDocument !== "function") {
        return fail(toastyError("unknown", "galleryImages needs the client made by createGqlClient", { operation: "FeedGalleryImagesBatch" }));
      }
      for (let i = 0; i < galleryIds.length; i += FEED_GALLERY_IMAGES_BATCH_MAX) {
        const ids = galleryIds.slice(i, i + FEED_GALLERY_IMAGES_BATCH_MAX);
        const vars: Record<string, unknown> = {};
        ids.forEach((id, n) => {
          vars["f" + n] = { page: 1, per_page: perGallery, sort: "path", direction: "ASC" };
          vars["i" + n] = { galleries: { value: [id], modifier: "INCLUDES" } };
        });
        const r = await client.requestDocument("FeedGalleryImagesBatch", buildFeedGalleryImagesBatch(ids.length), vars, opts);
        if (!r.ok) return fail(r.error);
        const d = r.value.data as FeedGalleryImagesBatchResult;
        ids.forEach((id, n) => {
          const one = d["g" + n];
          if (one) out.set(id, one.images ?? []); // a gallery the answer lacks is left out
        });
      }
      return ok(out as ReadonlyMap<string, ImageCardFields[]>);
    },

    async galleryCoverImages(galleryIds, opts) {
      const out = new Map<string, ReadonlyArray<{ id: string; width: number; height: number; thumbnail: string }>>();
      if (typeof client.requestDocument !== "function") {
        return fail(toastyError("unknown", "galleryCoverImages needs the client made by createGqlClient", { operation: "GalleryCoverImagesBatch" }));
      }
      for (let i = 0; i < galleryIds.length; i += GALLERY_COVER_IMAGES_BATCH_MAX) {
        const ids = galleryIds.slice(i, i + GALLERY_COVER_IMAGES_BATCH_MAX);
        const vars: Record<string, unknown> = {};
        ids.forEach((id, n) => { vars["g" + n] = id; });
        const r = await client.requestDocument("GalleryCoverImagesBatch", buildGalleryCoverImagesBatch(ids.length), vars, opts);
        if (!r.ok) return fail(r.error);
        const d = r.value.data as GalleryCoverImagesBatchResult;
        ids.forEach((id, n) => {
          const one = d["g" + n];
          if (!one) return;
          out.set(id, (one.images ?? []).map((im) => {
            const vf = (im.visual_files ?? [])[0] as { width?: number; height?: number } | undefined;
            return { id: im.id, width: vf?.width ?? 0, height: vf?.height ?? 0, thumbnail: im.paths?.thumbnail ?? "" };
          }));
        });
      }
      return ok(out);
    },

    readUiMap: readUi,

    async updateUiMap(change, opts) {
      const cur = await readUi(opts); // read right before writing (rule 2)
      if (!cur.ok) return cur; // NB1: no full, well-formed current map read in this operation = no write at all
      const next = change(deepCopy(cur.value));
      const w = await gql.request("FrontPageConfigureUi", { input: next }, opts);
      return w.ok ? ok(asMap(w.value.configureUI)) : fail(w.error);
    },

    readPluginSettings: readPlugin,

    /** [FALLBACK-ONLY: no caller; ConfigurePlugin is the fallback store's write (BACKEND-CONTRACT 6.6); remove with it] */
    async updatePluginSettings(change, opts) {
      const cur = await readPlugin(opts);
      if (!cur.ok) return cur;
      const next = change(deepCopy(cur.value));
      const w = await gql.request("ConfigurePlugin", { plugin_id: PLUGIN_ID, input: next }, opts);
      return w.ok ? ok(asMap(w.value.configurePlugin)) : fail(w.error);
    },

    async playPolicy(opts): Promise<Result<ServerPlayPolicy>> {
      const ui = await readUi(opts);
      if (!ui.ok) return fail(ui.error);
      const track = getCaseInsensitive(ui.value, "trackActivity");
      const min = parseNumberSetting(getCaseInsensitive(ui.value, "minimumPlayPercent"));
      return ok({
        trackActivity: track === undefined || track === null ? true : track === true, // NB1: only the boolean true counts as on
        minimumPlayPercent: min ?? 0,
        resumeClearPercent: 98,
      });
    },

    /** Stash's own settings, one reader: trackActivity (missing in a good answer = on) and minimumPlayPercent (missing or
     *  null = 0). A failed read resolves with trackActivity FALSE (a failure never turns play reporting on) and
     *  minimumPlayPercent 0, and writes one warning through the platform's logger; never rejects. */
    async stashSettings(opts): Promise<StashSettings> {
      try {
        const r = await data.playPolicy(opts);
        if (!r.ok) {
          platform.log.warn("stash settings not read, play reporting off", errorFacts(r.error));
          return { ...FAILED_READ_SETTINGS };
        }
        return { trackActivity: r.value.trackActivity, minimumPlayPercent: r.value.minimumPlayPercent };
      } catch (e) {
        platform.log.warn("stash settings not read, play reporting off", e instanceof Error ? e.name : "error");
        return { ...FAILED_READ_SETTINGS };
      }
    },

    mediaUrl(url) {
      if (url === null || url === undefined || url === "") return null;
      let u: URL;
      try { u = new URL(url, baseUrl); } catch { return url; }
      let path = u.pathname;
      if (basePath !== "/" && path.startsWith(basePath)) path = "/" + path.slice(basePath.length);
      const first = path.split("/")[1] ?? "";
      if (!MEDIA_ROUTES.has(first)) return url; // external, left as it is
      const params = new URLSearchParams(u.search);
      params.delete("apikey");
      const q = params.toString();
      // Same origin and base as the page: path-absolute, prefix kept.
      void baseOrigin;
      return basePath.slice(0, -1) + path + (q ? "?" + q : "");
    },
  };
  return data;
}

// =====================================================================================================================
// Play activity sender (DATA-CONTRACT play reporting 3 to 7; app: play_activity_sender.dart)
// =====================================================================================================================

interface Pending {
  hasSave: boolean;
  resume: number | null;
  duration: number;
  plays: number;
}

const RETRY_FIRST_MS = 15_000;
const RETRY_MAX_MS = 300_000;

/**
 * Sends what it is given; it does not decide whether a play counts. The three-condition play gate (PlayGate) belongs to the
 * play tracker (src/player), which calls send() only after the gate passed. A resume time of 0 is sent as 0 (it clears the
 * resume point), never left out.
 *
 * Dependencies: `backend.state()` is read before every record_play. When the backend is "unavailable" record_play is skipped
 * and logged (the play itself still reaches Stash; a failed or skipped record_play is never retried, per the contract).
 * `online` (optional, the tracker the gql client records into): when it turns online again, waiting saves are resent at once,
 * besides the retry timer.
 */
export function createPlayActivitySender(stash: StashData, backend: BackendClient, platform: Platform, online?: Online,
  /** Asked at EVERY send (the app's `allowed()`, play_activity_sender.dart:101): false = the save is not taken at all. A tracker made
   *  while Stash's "track activity" was on must stop writing the moment it is off. Absent = always allowed (the caller gates). */
  allowed?: () => boolean): PlayActivitySender {
  const log = platform.log;
  const pending = new Map<string, Pending>(); // sceneId -> merged writes, oldest scene first
  let chain: Promise<void> = Promise.resolve();
  let timer: number | undefined;
  let backoff = RETRY_FIRST_MS;

  function clearTimer(): void {
    if (timer !== undefined) { platform.scheduler.clearTimeout(timer); timer = undefined; }
  }
  function armTimer(): void {
    if (timer !== undefined || pending.size === 0) return;
    timer = platform.scheduler.setTimeout(() => {
      timer = undefined;
      void enqueueFlush();
    }, backoff);
    backoff = Math.min(backoff * 2, RETRY_MAX_MS);
  }

  /** True when the write was blocked (the entry is kept); any other failure is logged and dropped. */
  function blocked(op: string, error: { kind: string; message: string } & Parameters<typeof isConnectivityError>[0]): boolean {
    if (isConnectivityError(error)) {
      log.info("play history write blocked: " + op + " (" + error.kind + ")");
      return true;
    }
    log.warn("play history write failed: " + op + " (" + error.kind + ")", errorFacts(error));
    return false;
  }

  async function flush(): Promise<void> {
    for (const id of [...pending.keys()]) {
      const p = pending.get(id);
      if (!p) continue;
      // What is sent is taken out of the entry first, so a save merged while it is on the wire stays for the next round.
      if (p.hasSave) {
        const resume = p.resume;
        const duration = p.duration;
        p.hasSave = false;
        p.duration = 0;
        const r = await stash.gql.request(
          "SceneSaveActivity",
          { id, resume_time: resume, playDuration: duration >= 0.001 ? duration : null },
        );
        if (!r.ok) {
          if (blocked("SceneSaveActivity", r.error)) {
            if (!p.hasSave || p.resume === null) { p.hasSave = true; p.resume = resume; } // a newer resume point merged meanwhile wins
            p.duration += duration; // playing times add up
            armTimer();
            return;
          }
          // dropped: another kind of failure
        }
      }
      while (p.plays > 0) {
        p.plays--;
        const r = await stash.gql.request("SceneAddPlay", { id });
        if (!r.ok) {
          if (blocked("SceneAddPlay", r.error)) { p.plays++; armTimer(); return; }
          continue; // dropped
        }
        const count = r.value.sceneAddPlay.count;
        // Only after a successful SceneAddPlay, with Stash's own count; never retried (the next play sync brings the play).
        if (backend.state() === "unavailable") {
          log.info("record_play skipped: backend unavailable (scene " + id + ", play count " + count + "); not retried");
        } else {
          const rp = await backend.recordPlay({ sceneId: id, playCount: count });
          if (!rp.ok) log.info("record_play skipped: " + rp.error.kind, errorFacts(rp.error));
        }
      }
      if (!p.hasSave && p.plays === 0 && pending.get(id) === p) pending.delete(id);
    }
    backoff = RETRY_FIRST_MS;
    clearTimer();
  }

  function enqueueFlush(): Promise<void> {
    const next = chain.then(() => flush()).catch((e: unknown) => {
      log.error("play activity flush failed", e instanceof Error ? e.message : String(e));
    });
    chain = next;
    return next;
  }

  if (online) {
    online.subscribe((isOnline) => {
      if (isOnline && pending.size > 0) { clearTimer(); backoff = RETRY_FIRST_MS; void enqueueFlush(); }
    });
  }

  return {
    send(save: PlaySave): Promise<void> {
      try {
        if (allowed !== undefined && !allowed()) return Promise.resolve();
        let p = pending.get(save.sceneId);
        if (!p) { p = { hasSave: false, resume: 0, duration: 0, plays: 0 }; pending.set(save.sceneId, p); }
        if (save.resumeTimeSec !== null || !p.hasSave) p.resume = save.resumeTimeSec; // null never takes over an unsent resume point
        p.hasSave = true;
        p.duration += save.playDurationSec ?? 0;
        if (save.addPlay) p.plays++;
        clearTimer();
        return enqueueFlush();
      } catch (e) {
        log.error("play activity send failed", e instanceof Error ? e.message : String(e));
        return Promise.resolve();
      }
    },
    pending(): number {
      return pending.size;
    },
  };
}
