// Play all (D260): a list as the ids it holds at the click, read with ONE request. For the lists that paging would get wrong: a list filtered or sorted
// by watch state (playing moves its videos between pages), and a Stash list whose play button address leaves the page's own filter out.
import type { GqlClientInternal } from "../core/api";
import type { GqlClient, Result } from "../core/api";
import { fail, ok } from "../core/errors";
import type { UpNextSource } from "./upNextFeed";
import { watchServices } from "./services";

/** A sort or a filter that playing changes. */
export const WATCH_STATE_RE = /play_count|play_duration|resume_time|last_played_at|o_counter|last_o_at/;

const DOC = "query ToastySceneIds($filter: FindFilterType, $scene_filter: SceneFilterType) { findScenes(filter: $filter, scene_filter: $scene_filter) { scenes { id files { id } } } }";

/** Every playable id of the query, in its order (one request; on 10,000 videos one answer of about 10,000 short rows). */
export async function readSceneIds(gql: GqlClient, filter: object | null | undefined, sceneFilter: unknown, every?: boolean): Promise<Result<string[]>> {
  // `every`: the scenes with no file too (a saved playlist counts them in its places).
  const r = await (gql as GqlClientInternal).requestDocument("ToastySceneIds", DOC, { filter: { ...filter, page: 1, per_page: -1 }, scene_filter: sceneFilter ?? null });
  if (!r.ok) return fail(r.error);
  const rows = (r.value.data as { findScenes: { scenes: ReadonlyArray<{ id: string; files?: ReadonlyArray<unknown> }> } }).findScenes.scenes;
  return ok(Array.from(new Set(rows.filter((s) => every === true || s.files === undefined || s.files.length > 0).map((s) => s.id))));
}

/** Up next of those ids, in their order, ending after the last. A failed read is the feed's failed state, and the next call reads again. */
export function idsUpNextSource(ids: () => Promise<Result<ReadonlyArray<string>>>): UpNextSource {
  let last = "";
  return {
    ordered: true,
    async page(about, opts) {
      const all = await ids();
      if (!all.ok) return all;
      const at = all.value.indexOf(opts.restart || last === "" ? about.id : last);
      const next = at < 0 ? [] : all.value.slice(at + 1, at + 1 + opts.count);
      if (next.length === 0) return ok([]);
      const r = await watchServices().services.stash.scenesByIds(next);
      if (!r.ok) return r;
      last = next[next.length - 1];
      return ok(r.value.items);
    },
  };
}
