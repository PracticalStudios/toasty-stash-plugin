// The watch page's scene edits: the three documents the scene controls send (everyday scene fields in one update, a metadata scan of the
// scene's file, a cover frame) and the calls that send them. Each is ONE request through the data layer's client (no retry, no queue: the
// client never retries a write). The documents are validated against Stash 0.31.1's schema files (tools/data-check/schemas) and are not yet
// in src/core/contract.ts (a later pass moves them there with the rest of the contract's check).
import type { GqlClient, RequestOptions, Result } from "../core/api";
import type { GqlClientInternal } from "../core/gql";
import { WRITE_TIMEOUT_MS } from "../core/gql";
import { fail, ok, toastyError } from "../core/errors";
import { GalleryRefFragment, GroupRefFragment, PerformerRefFragment, StudioRefFragment, TagRefFragment } from "../core/contract";
import type { GalleryRefFields, GroupRefFields, PerformerRefFields, StudioRefFields, TagRefFields } from "../core/contract";

/** SceneUpdateInput's id lists and flags (the fields these controls change; a key absent is left as it is). */
export interface SceneEditInput {
  readonly organized?: boolean;
  readonly studio_id?: string | null;
  readonly tag_ids?: ReadonlyArray<string>;
  readonly performer_ids?: ReadonlyArray<string>;
  readonly gallery_ids?: ReadonlyArray<string>;
  readonly groups?: ReadonlyArray<{ readonly group_id: string; readonly scene_index?: number | null }>;
}

export const SceneEdit = `mutation SceneEdit($input: SceneUpdateInput!) {
  sceneUpdate(input: $input) {
    id
    organized
    studio {
      ...StudioRef
    }
    performers {
      ...PerformerRef
    }
    tags {
      ...TagRef
    }
    galleries {
      ...GalleryRef
    }
    groups {
      scene_index
      group {
        ...GroupRef
      }
    }
  }
}
${StudioRefFragment}
${PerformerRefFragment}
${TagRefFragment}
${GalleryRefFragment}
${GroupRefFragment}`;

export const SceneScanFile = `mutation SceneScanFile($input: ScanMetadataInput!) {
  metadataScan(input: $input)
}`;

export const SceneCoverFrame = `mutation SceneCoverFrame($id: ID!, $at: Float) {
  sceneGenerateScreenshot(id: $id, at: $at)
}`;

export const TagCreate = `mutation TagCreate($input: TagCreateInput!) {
  tagCreate(input: $input) {
    id
    name
    image_path
  }
}`;

/** What the server answers for a scene after an edit (the lists as stored). */
export interface SceneEditAnswer {
  readonly id: string;
  readonly organized: boolean;
  readonly studio: StudioRefFields | null;
  readonly performers: ReadonlyArray<PerformerRefFields>;
  readonly tags: ReadonlyArray<TagRefFields>;
  readonly galleries: ReadonlyArray<GalleryRefFields>;
  readonly groups: ReadonlyArray<{ readonly scene_index: number | null; readonly group: GroupRefFields }>;
}

function send(gql: GqlClient, name: string, document: string, variables: Record<string, unknown>, opts?: RequestOptions): Promise<Result<unknown>> {
  const c = gql as Partial<GqlClientInternal>;
  if (typeof c.requestDocument !== "function") {
    return Promise.resolve(fail(toastyError("unknown", name + " needs the client made by createGqlClient", { operation: name })));
  }
  return c.requestDocument(name, document, variables, { timeoutMs: WRITE_TIMEOUT_MS, ...opts }).then((r) => (r.ok ? ok(r.value.data) : r));
}

/** One sceneUpdate with the fields given; answers the scene's fields as stored. */
export async function editScene(gql: GqlClient, sceneId: string, input: SceneEditInput, opts?: RequestOptions): Promise<Result<SceneEditAnswer>> {
  const r = await send(gql, "SceneEdit", SceneEdit, { input: { id: sceneId, ...input } }, opts);
  if (!r.ok) return fail(r.error);
  const s = (r.value as { sceneUpdate?: SceneEditAnswer | null }).sceneUpdate;
  if (s === null || s === undefined || !Array.isArray(s.tags) || !Array.isArray(s.performers)) {
    return fail(toastyError("unknown", "sceneUpdate returned nothing", { operation: "SceneEdit" }));
  }
  return ok(s);
}

/** A metadata scan of one file, forced (the web UI's Rescan). Answers the job id. */
export async function rescanFile(gql: GqlClient, path: string, opts?: RequestOptions): Promise<Result<string>> {
  const r = await send(gql, "SceneScanFile", SceneScanFile, { input: { paths: [path], rescan: true } }, opts);
  if (!r.ok) return fail(r.error);
  const id = (r.value as { metadataScan?: unknown }).metadataScan;
  return typeof id === "string" ? ok(id) : fail(toastyError("unknown", "metadataScan returned no job", { operation: "SceneScanFile" }));
}

/** The server makes the scene's cover from the video's frame at `atSec` (a job). Answers the job id. */
export async function coverFromFrame(gql: GqlClient, sceneId: string, atSec: number, opts?: RequestOptions): Promise<Result<string>> {
  const r = await send(gql, "SceneCoverFrame", SceneCoverFrame, { id: sceneId, at: atSec }, opts);
  if (!r.ok) return fail(r.error);
  const id = (r.value as { sceneGenerateScreenshot?: unknown }).sceneGenerateScreenshot;
  return typeof id === "string" ? ok(id) : fail(toastyError("unknown", "sceneGenerateScreenshot returned nothing", { operation: "SceneCoverFrame" }));
}

/** A new tag from the picker's search text (D93 3 B). Answers the tag as stored. */
export async function createTag(gql: GqlClient, name: string, opts?: RequestOptions): Promise<Result<TagRefFields>> {
  const r = await send(gql, "TagCreate", TagCreate, { input: { name } }, opts);
  if (!r.ok) return fail(r.error);
  const t = (r.value as { tagCreate?: TagRefFields | null }).tagCreate;
  return t !== null && t !== undefined && typeof t.id === "string" ? ok(t) : fail(toastyError("unknown", "tagCreate returned nothing", { operation: "TagCreate" }));
}
