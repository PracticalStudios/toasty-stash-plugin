/**
 * RL-03 source.ts: where the Reels list's pages come from, and the pool-event to intent map (interface:
 * src/reels/types.ts `createReelsSource`, `reelsIntentOfPlayerEvent`; app: lib/features/reels/data/reels_source.dart
 * (SessionReelsSource), ui/reels_providers.dart 96-131 (reelsForYouPage), ui/reels_runtime.dart 317-349 (the pool's
 * completion reports)).
 *
 * Rules (for the test writer; source in brackets):
 *  SR1 findScenes: one FindScenesCards read with filter {page, per_page, sort (random_<seed> for a seeded random sort),
 *      direction ASC/DESC}, scene_filter = the request's ObjectFilter as the GraphQL input (null for none), ids as given
 *      (reels_source.dart 35-61; reels_state.dart 116-124). Reels never reads the total.
 *  SR2 When reelsSortIsForYou(request.sort) the page comes from the For you service, consumer "reels", pageSize =
 *      perPage, restart = !append; with an active scope (scopeOf) through nextScoped, else next (reels_providers.dart
 *      98-131). Only the scene items are kept, in order.
 *  SR3 savedFilters: FindSavedFilters with no mode (every saved filter; the controller keeps SCENES), each parsed with
 *      parseSavedFilter (reels_source.dart 64-75).
 *  SR4 Every failure is a Result with a ToastyError (core rule R3); nothing throws to the caller. A thrown error of a
 *      dependency (a bug) becomes kind "unknown" and is logged by the runtime when it reports the failure.
 *  SR5 reelsIntentOfPlayerEvent: see its comment (review ruling Q-B1).
 *
 * Differences from the app: no `runCached` offline answer (the plugin's GraphQL client has no per-query cache; an
 * offline read fails with kind "offline" and the runtime retries when the connection returns); the app's partial-data
 * answer (PartialDataFailure with items) is the client's business here (DATA-CONTRACT), so a page is all or nothing.
 */

import type { RequestOptions, Result, StashData } from "../core/api";
import type { SceneCardFields, SceneFilterType } from "../core/contract";
import { toastyError } from "../core/errors";
import type { ForYouScope, ForYouService } from "../foryou/api";
import { scopeActive } from "../foryou/run";
import type { ObjectFilter, SavedFilter } from "../filters/api";
import { objectFilterToGraphQL, sortDirectionWire, sortKeyWire } from "../filters/encode";
import { parseSavedFilter } from "../filters/decode";
import type { PlayerEvent } from "../player/api";
import { reelsSlotFor } from "./pool";
import { reelsSortIsForYou } from "./sort";
import type { ReelsIntent, ReelsPageRequest, ReelsSource } from "./types";

/** reels_state.dart 124 sceneFilterInput: the SceneFilterType input of the request's criteria, or null for none. */
export function reelsSceneFilterInput(f: ObjectFilter | null): SceneFilterType | null {
  if (f === null) return null;
  return objectFilterToGraphQL(f as ObjectFilter & { readonly entity: "scene" }).input;
}

/** reels_providers.dart 105-108: the For you scope of a Reels request (its criteria and its Favorites ids). The
 *  assembly passes this as `scopeOf` to createReelsSource. */
export function reelsForYouScope(req: ReelsPageRequest): ForYouScope {
  return { sceneFilter: reelsSceneFilterInput(req.sceneFilter), ids: req.ids };
}

function thrown(op: string, e: unknown): Result<never> {
  return { ok: false, error: toastyError("unknown", e instanceof Error ? e.message : String(e), { operation: op }) };
}

/** RL-03: the Reels source over StashData and the For you service (SR1-SR4). */
export function createReelsSource(deps: { readonly stash: StashData; readonly forYou: ForYouService;
  readonly scopeOf: (req: ReelsPageRequest) => ForYouScope }): ReelsSource {
  const { stash, forYou, scopeOf } = deps;

  /** reels_providers.dart reelsForYouPage (98-131). */
  async function forYouPage(req: ReelsPageRequest, opts?: RequestOptions):
    Promise<Result<ReadonlyArray<SceneCardFields>>> {
    const scope = scopeOf(req);
    const page = { pageSize: req.perPage, restart: !req.append, ...(opts ?? {}) };
    const r = scopeActive(scope)
      ? await forYou.nextScoped("reels", { ...page, scope })
      : await forYou.next("reels", page);
    if (!r.ok) return r;
    const out: SceneCardFields[] = [];
    for (const item of r.value) {
      if (item.scene !== null) out.push(item.scene);
    }
    return { ok: true, value: out };
  }

  /** reels_source.dart findScenes (35-61). */
  async function serverPage(req: ReelsPageRequest, opts?: RequestOptions):
    Promise<Result<ReadonlyArray<SceneCardFields>>> {
    const r = await stash.gql.request("FindScenesCards", {
      filter: { page: req.page, per_page: req.perPage, sort: sortKeyWire(req.sort),
        direction: sortDirectionWire(req.sort.direction) },
      scene_filter: reelsSceneFilterInput(req.sceneFilter),
      ids: req.ids === null ? null : [...req.ids],
    }, opts);
    if (!r.ok) return r;
    return { ok: true, value: r.value.findScenes.scenes };
  }

  return {
    async findScenes(req, opts) {
      try {
        return reelsSortIsForYou(req.sort) ? await forYouPage(req, opts) : await serverPage(req, opts);
      } catch (e) {
        return thrown("reels.findScenes", e);
      }
    },
    async savedFilters(opts) {
      try {
        const r = await stash.gql.request("FindSavedFilters", {}, opts);
        if (!r.ok) return r;
        const out: SavedFilter[] = r.value.findSavedFilters.map((f) => parseSavedFilter(f));
        return { ok: true, value: out };
      } catch (e) {
        return thrown("reels.savedFilters", e);
      }
    },
  };
}

/**
 * Maps a pool event to an intent (interface comment; review ruling Q-B1; reels_runtime.dart 317-349). Exhaustive over
 * PlayerEvent (a new variant is a compile error).
 *  - "prepared" -> ReelsPagePrepared(epoch, page, sceneId), EXCEPT a report that says no video element holds the page
 *    (`preCache` true and `held === false`, the pool's pre-cache-only step; reels_players.dart _preCacheOnly 424-454
 *    never calls onPrepared) -> null: a "prepared" for a page without an element would make the machine skip its
 *    PrepareSettled and the reel would never load. A pre-cache report with an element (`held` absent) is passed on.
 *  - "preload_finished" -> ReelsPreloadFinished(epoch); "settle_prepare_finished" -> ReelsSettlePrepareFinished(epoch).
 *  - "position" -> ReelsPositionSample for the settled page only (the pool sends positions only while playing, so
 *    isPlaying is true; a null length is 0), else null.
 *  - "ended" -> ReelsPlayerEnded(slot = reelsSlotFor(page)); "failed" -> ReelsPlayerFailed(page, retrying).
 *  - "phase", "first_frame", "sound" -> null (they go to the view and the play tracker, not to the machine).
 * No epoch bookkeeping here: the machine checks epochs itself (RS4).
 */
export function reelsIntentOfPlayerEvent(e: PlayerEvent, ctx: { readonly settledPage: number | null }):
  ReelsIntent | null {
  switch (e.type) {
    case "prepared":
      if (e.preCache && e.held === false) return null;
      return { type: "ReelsPagePrepared", epoch: e.epoch, page: e.page, sceneId: e.sceneId };
    case "preload_finished":
      return { type: "ReelsPreloadFinished", epoch: e.epoch };
    case "settle_prepare_finished":
      return { type: "ReelsSettlePrepareFinished", epoch: e.epoch };
    case "position":
      if (ctx.settledPage === null || e.page !== ctx.settledPage) return null;
      return { type: "ReelsPositionSample", isPlaying: true, positionMs: e.positionMs,
        durationMs: e.durationMs === null ? 0 : e.durationMs };
    case "ended":
      return { type: "ReelsPlayerEnded", slot: reelsSlotFor(e.page) };
    case "failed":
      return { type: "ReelsPlayerFailed", page: e.page, retrying: e.retrying };
    case "phase":
    case "first_frame":
    case "sound":
      return null;
    default: {
      const never: never = e;
      return never;
    }
  }
}
