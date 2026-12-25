/**
 * SR-01 source.ts: the reads of search (rule S1: only through StashData's gql client; every read takes the caller's
 * AbortSignal, rule S3). Interface: src/search/api.ts (SearchSource). No state, no timers.
 */
import type { RequestOptions, Result, StashData } from "../core/api";
import type { FindFilterType, SceneFilterType } from "../core/contract";
import { fail, ok, toastyError } from "../core/errors";
import type { SearchEntity, SearchEntityKind, SearchPage, SearchScene, SearchSource } from "./api";
import { searchNameFind, searchScenesWithFilter, searchTextFind, searchUnionFind } from "./finds";

/** `stash` needs only its gql client (the watch page's Up next of a search list hands in just that). */
export function createSearchSource(stash: Pick<StashData, "gql">): SearchSource {
  const gql = stash.gql;

  /** One page of scene cards and, when asked, the count of the same query (page 1 only; a count that fails leaves the
   *  total null and does not fail the page). */
  async function scenePage(find: FindFilterType, filter: SceneFilterType | null, withTotal: boolean, opts?: RequestOptions):
    Promise<Result<SearchPage>> {
    const countFind: FindFilterType = find.q !== undefined && find.q !== null && find.q !== "" ? { q: find.q } : {};
    const [cards, count] = await Promise.all([
      gql.request("FindScenesCards", { filter: find, scene_filter: filter }, opts),
      withTotal ? gql.request("CountScenes", { filter: countFind, scene_filter: filter }, opts) : Promise.resolve(null),
    ]);
    if (!cards.ok) return fail(cards.error);
    const items: SearchScene[] = cards.value.findScenes.scenes.map((card) => ({ kind: "scene", id: card.id, card }));
    return ok({ items, total: count !== null && count.ok ? count.value.findScenes.count : null });
  }

  async function names(kind: SearchEntityKind, q: string, opts?: RequestOptions): Promise<Result<ReadonlyArray<SearchEntity>>> {
    const filter = searchNameFind(q);
    switch (kind) {
      case "performer": {
        const r = await gql.request("FindPerformersCards", { filter }, opts);
        return r.ok ? ok(r.value.findPerformers.performers.map((p) => ({ kind, id: p.id, name: p.name, imagePath: p.image_path, sceneCount: p.scene_count }))) : fail(r.error);
      }
      case "studio": {
        const r = await gql.request("FindStudiosCards", { filter }, opts);
        return r.ok ? ok(r.value.findStudios.studios.map((s) => ({ kind, id: s.id, name: s.name, imagePath: s.image_path, sceneCount: s.scene_count }))) : fail(r.error);
      }
      case "tag": {
        const r = await gql.request("FindTagsCards", { filter }, opts);
        return r.ok ? ok(r.value.findTags.tags.map((t) => ({ kind, id: t.id, name: t.name, imagePath: t.image_path, sceneCount: t.scene_count }))) : fail(r.error);
      }
      case "group": {
        const r = await gql.request("FindGroupsCards", { filter }, opts);
        return r.ok ? ok(r.value.findGroups.groups.map((g) => ({ kind, id: g.id, name: g.name, imagePath: g.front_image_path, sceneCount: g.scene_count }))) : fail(r.error);
      }
    }
  }

  return {
    async scenes(q, page, opts) {
      try {
        return await scenePage(searchTextFind(q, page, opts?.sort, opts?.perPage), null, opts?.withTotal === true, opts);
      } catch (e) {
        return fail(toastyError("unknown", e instanceof Error ? e.message : String(e), { operation: "FindScenesCards" }));
      }
    },
    async scenesOf(q, entity, page, opts) {
      try {
        void q; // the name's own scenes: the words are the text read's (scenes)
        return await scenePage(searchUnionFind(page, opts?.sort, opts?.perPage), searchScenesWithFilter(entity), opts?.withTotal === true, opts);
      } catch (e) {
        return fail(toastyError("unknown", e instanceof Error ? e.message : String(e), { operation: "FindScenesCards" }));
      }
    },
    async entities(kind, q, opts) {
      try {
        return await names(kind, q, opts);
      } catch (e) {
        return fail(toastyError("unknown", e instanceof Error ? e.message : String(e), { operation: "Find" + kind + "Cards" }));
      }
    },
  };
}
