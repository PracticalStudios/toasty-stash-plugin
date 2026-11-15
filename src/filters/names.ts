/**
 * FL-01 names.ts: the name picker's data (performers, studios, tags, groups by name), shared by the Feed's and the
 * Reels' filter windows (review ruling Q-B5). The only part of FL-01 that touches the network: through the GqlClient
 * it is given, answering a Result (core rule R3). No browser code, no clock, no storage.
 *
 * Port of StashTV-Flutter lib/data/repos/entities/entity_repository.dart:244-321 (namesPage: argument checks, the
 * variables sent, the rows read) and lib/features/browse/data/browse_source.dart:619-650 (_lookupNames: sort name
 * ASC, the text, hasMore when a full page came, total = the answer's count). Interface: src/filters/api.ts.
 *
 * Not ported: the app's GroupRepository hides its own "Playlist" groups from the list (D104 8,
 * named_entity_repositories.dart:215-266); that belongs to "Save to", on hold (scope correction 1 item 12).
 */

import type { GqlClient, RequestOptions, Result } from "../core/api";
import type { FindFilterType } from "../core/contract";
import { fail, ok, toastyError } from "../core/errors";
import type { NameKind, NamePage, NameQuery, NameRow, NameSource } from "./api";

/** EntityRepository.maxPerPage (entity_repository.dart:226): the largest page the app asks for. */
export const NAMES_MAX_PER_PAGE = 1000;

type NamesOp =
  | "FindPerformerNames" | "FindPerformerNamesWithSceneCounts" | "FindStudioNames" | "FindStudioNamesWithSceneCounts"
  | "FindTagNames" | "FindTagNamesWithSceneCounts" | "FindGroupNames" | "FindGroupNamesWithSceneCounts";

/** Per kind: the two operations, the answer's root and list, and the picture field (named_entity_repositories.dart:
 *  20-21, 97-98, 173-174, 292-293). */
const OPS: Readonly<Record<NameKind, {
  readonly names: NamesOp; readonly withCounts: NamesOp; readonly root: string; readonly list: string;
  readonly image: string;
}>> = {
  performer: { names: "FindPerformerNames", withCounts: "FindPerformerNamesWithSceneCounts", root: "findPerformers",
    list: "performers", image: "image_path" },
  studio: { names: "FindStudioNames", withCounts: "FindStudioNamesWithSceneCounts", root: "findStudios",
    list: "studios", image: "image_path" },
  tag: { names: "FindTagNames", withCounts: "FindTagNamesWithSceneCounts", root: "findTags", list: "tags",
    image: "image_path" },
  group: { names: "FindGroupNames", withCounts: "FindGroupNamesWithSceneCounts", root: "findGroups",
    list: "groups", image: "front_image_path" },
};

/** The find filter of one names page (entity_repository.dart:300-307, browse_source.dart:629-636): the text only when
 *  not empty, page, per_page, sort "name" (or the query's `sort`; by scene count the direction is DESC), direction "ASC". */
export function namesFindFilter(q: NameQuery): FindFilterType {
  const out: FindFilterType = {};
  if (q.text !== "") out.q = q.text;
  out.page = q.page;
  out.per_page = q.perPage;
  out.sort = q.sort ?? "name";
  out.direction = q.sort === "scenes_count" ? "DESC" : "ASC";
  return out;
}

/** Reads one answer (EntityNamesOperation.read / readCount / readCounts, entity_repository.dart:166-200): rows without
 *  a text id and name are left out; a missing list is an error; scene counts only when asked for. When the answer has
 *  no count (the documents always select it) the total is the rows seen so far: (page - 1) * perPage + rows. */
export function readNamesAnswer(kind: NameKind, q: NameQuery, data: unknown): Result<NamePage> {
  const op = OPS[kind];
  const root = typeof data === "object" && data !== null ? (data as Record<string, unknown>)[op.root] : undefined;
  const rows = typeof root === "object" && root !== null ? (root as Record<string, unknown>)[op.list] : undefined;
  if (!Array.isArray(rows)) {
    return fail(toastyError("graphql", op.root + "." + op.list + " is missing",
      { operation: q.withCounts ? op.withCounts : op.names }));
  }
  const out: NameRow[] = [];
  for (const r of rows) {
    if (typeof r !== "object" || r === null) continue;
    const row = r as Record<string, unknown>;
    const id = row["id"];
    const name = row["name"];
    if (typeof id !== "string" || typeof name !== "string") continue;
    const image = row[op.image];
    const count = row["scene_count"];
    out.push(Object.freeze({
      id,
      name,
      imageUrl: typeof image === "string" && image !== "" ? image : null,
      sceneCount: q.withCounts && typeof count === "number" && Number.isInteger(count) ? count : null,
    }));
  }
  const count = (root as Record<string, unknown>)["count"];
  const total = typeof count === "number" && Number.isInteger(count) ? count : (q.page - 1) * q.perPage + out.length;
  return ok(Object.freeze({ rows: Object.freeze(out), total, page: q.page, hasMore: out.length >= q.perPage }));
}

/** The name source over a GqlClient. A page below 1 or a per-page outside 1..1000 is refused without a request
 *  (entity_repository.dart:245-262), as a "graphql" error naming the operation. */
export function createNameSource(gql: GqlClient): NameSource {
  return {
    async search(q: NameQuery, opts?: RequestOptions): Promise<Result<NamePage>> {
      const op = OPS[q.kind];
      const name = q.withCounts ? op.withCounts : op.names;
      if (!Number.isInteger(q.page) || q.page < 1) {
        return fail(toastyError("graphql", "page must be >= 1 (got " + q.page + ")", { operation: name }));
      }
      if (!Number.isInteger(q.perPage) || q.perPage < 1 || q.perPage > NAMES_MAX_PER_PAGE) {
        return fail(toastyError("graphql",
          "per_page must be between 1 and " + NAMES_MAX_PER_PAGE + " (got " + q.perPage + ")", { operation: name }));
      }
      const query: NameQuery = { ...q, text: q.text.trim() };
      const r = await gql.request(name, { filter: namesFindFilter(query) }, opts);
      if (!r.ok) return r;
      return readNamesAnswer(q.kind, query, r.value);
    },
  };
}
