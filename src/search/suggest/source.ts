/**
 * SG-01 source.ts: the name read of the suggestions (search_controller.dart:245 _lookupKind): ONE small read of one kind (4 names, most
 * scenes first, Stash's own `q`), through StashData's gql client with the caller's AbortSignal (rule S1, S3 of src/search/api.ts).
 * It uses the same card queries as src/search/source.ts (FindPerformersCards, FindTagsCards, FindStudiosCards) and keeps the picture
 * and the scene count the rows show. No count request is made (search_controller.dart:375: a suggestion shows no total).
 */
import type { RequestOptions, Result, StashData } from "../../core/api";
import { fail, ok, toastyError } from "../../core/errors";
import type { FindFilterType } from "../../core/contract";
import { pictureOf, SUGGEST_PER_KIND } from "./rules";
import type { NameRow, SuggestKind } from "./rules";

export interface SuggestSource {
  names(kind: SuggestKind, q: string, opts?: RequestOptions): Promise<Result<ReadonlyArray<NameRow>>>;
}

/** The find filter of one kind's read: the text, page 1, 4 rows, most scenes first (search_rank.dart:168 searchSortFor). */
export function suggestFind(q: string): FindFilterType {
  return { q: q.trim(), page: 1, per_page: SUGGEST_PER_KIND, sort: "scenes_count", direction: "DESC" };
}

export function createSuggestSource(stash: StashData): SuggestSource {
  const gql = stash.gql;
  const row = (kind: SuggestKind, c: { id: string; name: string; image_path?: string | null; scene_count?: number | null }): NameRow => ({
    kind,
    id: String(c.id),
    name: String(c.name ?? ""),
    image: pictureOf(stash.mediaUrl(c.image_path ?? null)),
    sceneCount: typeof c.scene_count === "number" && c.scene_count > 0 ? c.scene_count : 0,
  });
  return {
    async names(kind, q, opts) {
      const filter = suggestFind(q);
      try {
        switch (kind) {
          case "performer": {
            const r = await gql.request("FindPerformersCards", { filter }, opts);
            return r.ok ? ok(r.value.findPerformers.performers.map((c) => row(kind, c))) : fail(r.error);
          }
          case "tag": {
            const r = await gql.request("FindTagsCards", { filter }, opts);
            return r.ok ? ok(r.value.findTags.tags.map((c) => row(kind, c))) : fail(r.error);
          }
          case "studio": {
            const r = await gql.request("FindStudiosCards", { filter }, opts);
            return r.ok ? ok(r.value.findStudios.studios.map((c) => row(kind, c))) : fail(r.error);
          }
        }
      } catch (e) {
        return fail(toastyError("unknown", e instanceof Error ? e.message : String(e), { operation: "Find" + kind + "Cards" }));
      }
    },
  };
}
