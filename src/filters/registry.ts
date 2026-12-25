/**
 * FL-01 registry.ts: every field of every filter input of Stash 0.31.1 as plain data (rule F3), and which criteria a
 * window offers, in which order and group. Pure: no clock, no storage, no network, no browser code.
 *
 * Port of StashTV-Flutter lib/features/browse/domain/criterion_registry.dart (schema copy, kinds, modifier sets,
 * groups, targets), features/browse/state/criteria_catalog.dart (the curated criteria the filter panel offers and the
 * editor per kind), features/browse/ui/filter_panel.dart:121-140, 236-240 (grouping) and
 * features/reels/domain/reels_picks.dart, reels_picks_query.dart:110-148 (the fields the Reels window writes).
 * Interface: src/filters/api.ts.
 */

import type { StringKey } from "../core/strings";
import type {
  CriterionGroup, CriterionKind, CriterionModifier, CriterionSpec, FilterEntity, FilterSurface,
} from "./api";
import { asFilterEntity, entityOfInputType, MODIFIER_SETS, type AnyEntity } from "./criteria";

// =====================================================================================================================
// The schema copy (criterion_registry.dart:413-769): `name:Type`, a trailing `@` marks @deprecated.
// =====================================================================================================================

const SCHEMA_FIELDS: Readonly<Record<AnyEntity, ReadonlyArray<string>>> = {
  performer: [
    "name:StringCriterionInput", "disambiguation:StringCriterionInput", "details:StringCriterionInput",
    "filter_favorites:Boolean", "birth_year:IntCriterionInput", "age:IntCriterionInput",
    "ethnicity:StringCriterionInput", "country:StringCriterionInput", "eye_color:StringCriterionInput",
    "height_cm:IntCriterionInput", "measurements:StringCriterionInput", "fake_tits:StringCriterionInput",
    "penis_length:FloatCriterionInput", "circumcised:CircumcisionCriterionInput", "career_length:StringCriterionInput@",
    "career_start:DateCriterionInput", "career_end:DateCriterionInput", "tattoos:StringCriterionInput",
    "piercings:StringCriterionInput", "aliases:StringCriterionInput", "gender:GenderCriterionInput",
    "is_missing:String", "tags:HierarchicalMultiCriterionInput", "tag_count:IntCriterionInput",
    "scene_count:IntCriterionInput", "marker_count:IntCriterionInput", "image_count:IntCriterionInput",
    "gallery_count:IntCriterionInput", "play_count:IntCriterionInput", "o_counter:IntCriterionInput",
    "stash_id_endpoint:StashIDCriterionInput@", "stash_ids_endpoint:StashIDsCriterionInput",
    "rating100:IntCriterionInput", "url:StringCriterionInput", "hair_color:StringCriterionInput",
    "weight:IntCriterionInput", "death_year:IntCriterionInput", "studios:HierarchicalMultiCriterionInput",
    "groups:HierarchicalMultiCriterionInput", "performers:MultiCriterionInput", "ignore_auto_tag:Boolean",
    "birthdate:DateCriterionInput", "death_date:DateCriterionInput", "scenes_filter:SceneFilterType",
    "images_filter:ImageFilterType", "galleries_filter:GalleryFilterType", "tags_filter:TagFilterType",
    "markers_filter:SceneMarkerFilterType", "created_at:TimestampCriterionInput",
    "updated_at:TimestampCriterionInput", "custom_fields:[CustomFieldCriterionInput!]",
  ],
  marker: [
    "tags:HierarchicalMultiCriterionInput", "scene_tags:HierarchicalMultiCriterionInput",
    "performers:MultiCriterionInput", "scenes:MultiCriterionInput", "duration:FloatCriterionInput",
    "created_at:TimestampCriterionInput", "updated_at:TimestampCriterionInput", "scene_date:DateCriterionInput",
    "scene_created_at:TimestampCriterionInput", "scene_updated_at:TimestampCriterionInput",
    "scene_filter:SceneFilterType",
  ],
  scene: [
    "id:IntCriterionInput", "title:StringCriterionInput", "code:StringCriterionInput",
    "details:StringCriterionInput", "director:StringCriterionInput", "oshash:StringCriterionInput",
    "checksum:StringCriterionInput", "phash:StringCriterionInput@", "phash_distance:PhashDistanceCriterionInput",
    "path:StringCriterionInput", "file_count:IntCriterionInput", "rating100:IntCriterionInput", "organized:Boolean",
    "o_counter:IntCriterionInput", "duplicated:DuplicationCriterionInput", "resolution:ResolutionCriterionInput",
    "orientation:OrientationCriterionInput", "framerate:IntCriterionInput", "bitrate:IntCriterionInput",
    "video_codec:StringCriterionInput", "audio_codec:StringCriterionInput", "duration:IntCriterionInput",
    "has_markers:String", "is_missing:String", "studios:HierarchicalMultiCriterionInput",
    "movies:MultiCriterionInput@", "groups:HierarchicalMultiCriterionInput", "galleries:MultiCriterionInput",
    "tags:HierarchicalMultiCriterionInput", "tag_count:IntCriterionInput",
    "performer_tags:HierarchicalMultiCriterionInput", "performer_favorite:Boolean", "performer_age:IntCriterionInput",
    "performers:MultiCriterionInput", "performer_count:IntCriterionInput",
    "stash_id_endpoint:StashIDCriterionInput@", "stash_ids_endpoint:StashIDsCriterionInput",
    "stash_id_count:IntCriterionInput", "url:StringCriterionInput", "interactive:Boolean",
    "interactive_speed:IntCriterionInput", "captions:StringCriterionInput", "resume_time:IntCriterionInput",
    "play_count:IntCriterionInput", "play_duration:IntCriterionInput", "last_played_at:TimestampCriterionInput",
    "date:DateCriterionInput", "created_at:TimestampCriterionInput", "updated_at:TimestampCriterionInput",
    "galleries_filter:GalleryFilterType", "performers_filter:PerformerFilterType", "studios_filter:StudioFilterType",
    "tags_filter:TagFilterType", "movies_filter:MovieFilterType@", "groups_filter:GroupFilterType",
    "markers_filter:SceneMarkerFilterType", "files_filter:FileFilterType",
    "custom_fields:[CustomFieldCriterionInput!]",
  ],
  movie: [
    "name:StringCriterionInput", "director:StringCriterionInput", "synopsis:StringCriterionInput",
    "duration:IntCriterionInput", "rating100:IntCriterionInput", "studios:HierarchicalMultiCriterionInput",
    "is_missing:String", "url:StringCriterionInput", "performers:MultiCriterionInput",
    "tags:HierarchicalMultiCriterionInput", "tag_count:IntCriterionInput", "date:DateCriterionInput",
    "created_at:TimestampCriterionInput", "updated_at:TimestampCriterionInput", "scenes_filter:SceneFilterType",
    "studios_filter:StudioFilterType",
  ],
  group: [
    "name:StringCriterionInput", "director:StringCriterionInput", "synopsis:StringCriterionInput",
    "duration:IntCriterionInput", "rating100:IntCriterionInput", "studios:HierarchicalMultiCriterionInput",
    "is_missing:String", "url:StringCriterionInput", "performers:MultiCriterionInput",
    "tags:HierarchicalMultiCriterionInput", "tag_count:IntCriterionInput", "date:DateCriterionInput",
    "created_at:TimestampCriterionInput", "updated_at:TimestampCriterionInput", "o_counter:IntCriterionInput",
    "containing_groups:HierarchicalMultiCriterionInput", "sub_groups:HierarchicalMultiCriterionInput",
    "containing_group_count:IntCriterionInput", "sub_group_count:IntCriterionInput", "scene_count:IntCriterionInput",
    "scenes_filter:SceneFilterType", "studios_filter:StudioFilterType", "custom_fields:[CustomFieldCriterionInput!]",
  ],
  studio: [
    "name:StringCriterionInput", "details:StringCriterionInput", "parents:MultiCriterionInput",
    "stash_id_endpoint:StashIDCriterionInput@", "stash_ids_endpoint:StashIDsCriterionInput",
    "tags:HierarchicalMultiCriterionInput", "is_missing:String", "rating100:IntCriterionInput", "favorite:Boolean",
    "scene_count:IntCriterionInput", "image_count:IntCriterionInput", "gallery_count:IntCriterionInput",
    "group_count:IntCriterionInput", "tag_count:IntCriterionInput", "url:StringCriterionInput",
    "aliases:StringCriterionInput", "child_count:IntCriterionInput", "ignore_auto_tag:Boolean", "organized:Boolean",
    "scenes_filter:SceneFilterType", "images_filter:ImageFilterType", "galleries_filter:GalleryFilterType",
    "groups_filter:GroupFilterType", "created_at:TimestampCriterionInput", "updated_at:TimestampCriterionInput",
    "custom_fields:[CustomFieldCriterionInput!]",
  ],
  gallery: [
    "id:IntCriterionInput", "title:StringCriterionInput", "details:StringCriterionInput",
    "checksum:StringCriterionInput", "path:StringCriterionInput", "file_count:IntCriterionInput",
    "is_missing:String", "is_zip:Boolean", "rating100:IntCriterionInput", "organized:Boolean",
    "average_resolution:ResolutionCriterionInput", "has_chapters:String", "scenes:MultiCriterionInput",
    "studios:HierarchicalMultiCriterionInput", "tags:HierarchicalMultiCriterionInput", "tag_count:IntCriterionInput",
    "performer_tags:HierarchicalMultiCriterionInput", "performers:MultiCriterionInput",
    "performer_count:IntCriterionInput", "performer_favorite:Boolean", "performer_age:IntCriterionInput",
    "image_count:IntCriterionInput", "url:StringCriterionInput", "date:DateCriterionInput",
    "created_at:TimestampCriterionInput", "updated_at:TimestampCriterionInput", "code:StringCriterionInput",
    "photographer:StringCriterionInput", "scenes_filter:SceneFilterType", "images_filter:ImageFilterType",
    "performers_filter:PerformerFilterType", "studios_filter:StudioFilterType", "tags_filter:TagFilterType",
    "files_filter:FileFilterType", "folders_filter:FolderFilterType",
    "parent_folder:HierarchicalMultiCriterionInput", "custom_fields:[CustomFieldCriterionInput!]",
  ],
  tag: [
    "name:StringCriterionInput", "sort_name:StringCriterionInput", "aliases:StringCriterionInput",
    "favorite:Boolean", "description:StringCriterionInput", "is_missing:String", "scene_count:IntCriterionInput",
    "image_count:IntCriterionInput", "gallery_count:IntCriterionInput", "performer_count:IntCriterionInput",
    "studio_count:IntCriterionInput", "movie_count:IntCriterionInput", "group_count:IntCriterionInput",
    "marker_count:IntCriterionInput", "parents:HierarchicalMultiCriterionInput",
    "children:HierarchicalMultiCriterionInput", "parent_count:IntCriterionInput", "child_count:IntCriterionInput",
    "ignore_auto_tag:Boolean", "stash_id_endpoint:StashIDCriterionInput@",
    "stash_ids_endpoint:StashIDsCriterionInput", "scenes_filter:SceneFilterType", "images_filter:ImageFilterType",
    "galleries_filter:GalleryFilterType", "groups_filter:GroupFilterType", "performers_filter:PerformerFilterType",
    "studios_filter:StudioFilterType", "markers_filter:SceneMarkerFilterType", "created_at:TimestampCriterionInput",
    "updated_at:TimestampCriterionInput", "custom_fields:[CustomFieldCriterionInput!]",
  ],
  image: [
    "title:StringCriterionInput", "details:StringCriterionInput", "id:IntCriterionInput",
    "checksum:StringCriterionInput", "phash_distance:PhashDistanceCriterionInput", "path:StringCriterionInput",
    "file_count:IntCriterionInput", "rating100:IntCriterionInput", "date:DateCriterionInput",
    "url:StringCriterionInput", "organized:Boolean", "o_counter:IntCriterionInput",
    "resolution:ResolutionCriterionInput", "orientation:OrientationCriterionInput", "is_missing:String",
    "studios:HierarchicalMultiCriterionInput", "tags:HierarchicalMultiCriterionInput", "tag_count:IntCriterionInput",
    "performer_tags:HierarchicalMultiCriterionInput", "performers:MultiCriterionInput",
    "performer_count:IntCriterionInput", "performer_favorite:Boolean", "performer_age:IntCriterionInput",
    "galleries:MultiCriterionInput", "created_at:TimestampCriterionInput", "updated_at:TimestampCriterionInput",
    "code:StringCriterionInput", "photographer:StringCriterionInput", "galleries_filter:GalleryFilterType",
    "performers_filter:PerformerFilterType", "studios_filter:StudioFilterType", "tags_filter:TagFilterType",
    "files_filter:FileFilterType", "custom_fields:[CustomFieldCriterionInput!]",
  ],
  file: [
    "path:StringCriterionInput", "basename:StringCriterionInput", "dir:StringCriterionInput",
    "parent_folder:HierarchicalMultiCriterionInput", "zip_file:MultiCriterionInput",
    "mod_time:TimestampCriterionInput", "duplicated:FileDuplicationCriterionInput",
    "hashes:[FingerprintFilterInput!]", "video_file_filter:VideoFileFilterInput",
    "image_file_filter:ImageFileFilterInput", "scene_count:IntCriterionInput", "image_count:IntCriterionInput",
    "gallery_count:IntCriterionInput", "scenes_filter:SceneFilterType", "images_filter:ImageFilterType",
    "galleries_filter:GalleryFilterType", "created_at:TimestampCriterionInput", "updated_at:TimestampCriterionInput",
  ],
  folder: [
    "path:StringCriterionInput", "basename:StringCriterionInput", "parent_folder:HierarchicalMultiCriterionInput",
    "zip_file:MultiCriterionInput", "mod_time:TimestampCriterionInput", "gallery_count:IntCriterionInput",
    "files_filter:FileFilterType", "galleries_filter:GalleryFilterType", "created_at:TimestampCriterionInput",
    "updated_at:TimestampCriterionInput",
  ],
  videoFile: [
    "resolution:ResolutionCriterionInput", "orientation:OrientationCriterionInput", "framerate:IntCriterionInput",
    "bitrate:IntCriterionInput", "format:StringCriterionInput", "video_codec:StringCriterionInput",
    "audio_codec:StringCriterionInput", "duration:IntCriterionInput", "captions:StringCriterionInput",
    "interactive:Boolean", "interactive_speed:IntCriterionInput",
  ],
  imageFile: [
    "format:StringCriterionInput", "resolution:ResolutionCriterionInput", "orientation:OrientationCriterionInput",
  ],
};

/** Registry order of the entities (criterion_registry.dart:413-769 lists them in this order; FilterEntity.values
 *  order is used only for lookups). */
const REGISTRY_ORDER: ReadonlyArray<AnyEntity> = [
  "scene", "gallery", "image", "performer", "studio", "tag", "group", "marker", "movie",
  "file", "folder", "videoFile", "imageFile",
];

// =====================================================================================================================
// Building one spec (criterion_registry.dart:167-287)
// =====================================================================================================================

/** _kindFor (criterion_registry.dart:189-213). */
function kindFor(id: string, type: string): CriterionKind {
  switch (type) {
    case "StringCriterionInput": return "string";
    case "IntCriterionInput": return "integer";
    case "FloatCriterionInput": return "float";
    case "DateCriterionInput": return "date";
    case "TimestampCriterionInput": return "timestamp";
    case "Boolean": return "boolean";
    case "String": return id === "is_missing" ? "isMissing" : "stringFlag";
    case "MultiCriterionInput": return "multiId";
    case "HierarchicalMultiCriterionInput": return "hierarchicalMultiId";
    case "ResolutionCriterionInput": return "resolution";
    case "OrientationCriterionInput": return "orientation";
    case "GenderCriterionInput": return "gender";
    case "CircumcisionCriterionInput": return "circumcision";
    case "DuplicationCriterionInput": return "duplication";
    case "FileDuplicationCriterionInput": return "fileDuplication";
    case "PhashDistanceCriterionInput": return "phashDistance";
    case "StashIDCriterionInput": return "stashId";
    case "StashIDsCriterionInput": return "stashIds";
    case "[CustomFieldCriterionInput!]": return "customFields";
    case "[FingerprintFilterInput!]": return "fingerprints";
    default:
      if (entityOfInputType(type) !== null) return "subFilter";
      throw new Error("Unmapped schema type " + type + " for " + id);
  }
}

/** _modifiersFor (criterion_registry.dart:215-240). */
function modifiersFor(id: string, kind: CriterionKind): ReadonlyArray<CriterionModifier> {
  switch (kind) {
    case "string": return MODIFIER_SETS.string;
    case "integer": case "float": case "date": case "timestamp": return MODIFIER_SETS.range;
    case "boolean": case "stringFlag": case "isMissing": return MODIFIER_SETS.equals;
    case "multiId": case "hierarchicalMultiId":
      return id === "studios" || (id === "parents" && kind === "multiId") ? MODIFIER_SETS.studios : MODIFIER_SETS.multi;
    case "resolution": return MODIFIER_SETS.resolution;
    case "gender": case "circumcision": return MODIFIER_SETS.enumList;
    case "stashId": case "stashIds": return MODIFIER_SETS.stashId;
    case "phashDistance": return MODIFIER_SETS.phash;
    case "customFields": return MODIFIER_SETS.all;
    case "orientation": case "duplication": case "fileDuplication": case "fingerprints": case "subFilter":
      return MODIFIER_SETS.none;
  }
}

/** _targetFor (criterion_registry.dart:242-266). */
function targetFor(entity: AnyEntity, id: string, kind: CriterionKind): AnyEntity | null {
  if (kind !== "multiId" && kind !== "hierarchicalMultiId") return null;
  switch (id) {
    case "tags": case "performer_tags": case "scene_tags": return "tag";
    case "performers": return "performer";
    case "studios": return "studio";
    case "groups": case "movies": case "containing_groups": case "sub_groups": return "group";
    case "galleries": return "gallery";
    case "scenes": return "scene";
    case "parent_folder": return "folder";
    case "zip_file": return "file";
    case "parents": case "children": return entity;
    default: return null;
  }
}

const C: CriterionGroup = "common";
const P: CriterionGroup = "peopleAndTags";
const M: CriterionGroup = "mediaAndQuality";
const F: CriterionGroup = "fileAndPath";
const D: CriterionGroup = "datesAndCounts";
const T: CriterionGroup = "duplicatesAndTools";

/** _defaultGroups (criterion_registry.dart:297-401). */
const DEFAULT_GROUPS: Readonly<Record<string, CriterionGroup>> = {
  id: C, title: C, name: C, code: C, details: C, director: C, synopsis: C, photographer: C, disambiguation: C,
  aliases: C, sort_name: C, description: C, rating100: C, organized: C, favorite: C, filter_favorites: C,
  has_markers: C, gender: C, is_missing: T, path: F, basename: F, dir: F, file_count: F, oshash: F, checksum: F,
  url: F, parent_folder: F, zip_file: F, is_zip: F, mod_time: F, files_filter: F, folders_filter: F,
  video_file_filter: F, image_file_filter: F, resolution: M, average_resolution: M, orientation: M, framerate: M,
  bitrate: M, format: M, video_codec: M, audio_codec: M, duration: M, resume_time: M, interactive: M,
  interactive_speed: M, captions: M, has_chapters: M, play_count: D, play_duration: D, last_played_at: D,
  o_counter: D, date: D, created_at: D, updated_at: D, birthdate: D, death_date: D, birth_year: D, death_year: D,
  age: D, career_length: D, career_start: D, career_end: D, scene_date: D, scene_created_at: D,
  scene_updated_at: D, tags: P, tag_count: P, performer_tags: P, scene_tags: P, performers: P, performer_count: P,
  performer_age: P, performer_favorite: P, studios: P, groups: P, movies: P, galleries: P, scenes: P, parents: P,
  children: P, containing_groups: P, sub_groups: P, country: P, ethnicity: P, hair_color: P, eye_color: P,
  height_cm: P, weight: P, penis_length: P, measurements: P, fake_tits: P, tattoos: P, piercings: P, circumcised: P,
  production_date: D, stash_id_count: T, stash_id_endpoint: T, stash_ids_endpoint: T, phash: T, phash_distance: T, duplicated: T,
  hashes: T, ignore_auto_tag: T,
};

/** _groupOverrides (criterion_registry.dart:404-409). */
const GROUP_OVERRIDES: Readonly<Partial<Record<AnyEntity, Readonly<Record<string, CriterionGroup>>>>> = {
  image: { o_counter: C },
  gallery: { image_count: M },
  tag: { parent_count: P, child_count: P },
};

/** _groupFor (criterion_registry.dart:268-287). */
function groupFor(entity: AnyEntity, id: string, kind: CriterionKind): CriterionGroup {
  const override = GROUP_OVERRIDES[entity]?.[id];
  if (override !== undefined) return override;
  if (Object.prototype.hasOwnProperty.call(DEFAULT_GROUPS, id)) return DEFAULT_GROUPS[id];
  if (kind === "subFilter") return P;
  if (kind === "customFields") return C;
  if (id.endsWith("_count")) return D;
  switch (kind) {
    case "date": case "timestamp": return D;
    case "multiId": case "hierarchicalMultiId": return P;
    default: return C;
  }
}

/** _build (criterion_registry.dart:167-187). */
function buildSpec(entity: AnyEntity, raw: string): CriterionSpec {
  const deprecated = raw.endsWith("@");
  const body = deprecated ? raw.slice(0, -1) : raw;
  const colon = body.indexOf(":");
  const id = body.slice(0, colon);
  const type = body.slice(colon + 1);
  const kind = kindFor(id, type);
  const target = targetFor(entity, id, kind);
  const nested = kind === "subFilter" ? entityOfInputType(type) : null;
  return Object.freeze({
    id,
    entity: asFilterEntity(entity),
    graphqlType: type,
    kind,
    allowedModifiers: modifiersFor(id, kind),
    group: groupFor(entity, id, kind),
    targetEntity: target === null ? null : asFilterEntity(target),
    nestedEntity: nested === null ? null : asFilterEntity(nested),
    deprecated,
  });
}

const SPECS: Readonly<Record<AnyEntity, ReadonlyArray<CriterionSpec>>> = (() => {
  const out = {} as Record<AnyEntity, ReadonlyArray<CriterionSpec>>;
  for (const e of REGISTRY_ORDER) out[e] = Object.freeze(SCHEMA_FIELDS[e].map((raw) => buildSpec(e, raw)));
  return out;
})();

const BY_ID: Readonly<Record<AnyEntity, ReadonlyMap<string, CriterionSpec>>> = (() => {
  const out = {} as Record<AnyEntity, ReadonlyMap<string, CriterionSpec>>;
  for (const e of REGISTRY_ORDER) out[e] = new Map(SPECS[e].map((s) => [s.id, s] as const));
  return out;
})();

/** Fields a later Stash added. Found by criterionSpec, so a saved filter that holds one is read and sent; not part of the
 *  registry lists or the offered criteria. A server without the field gets it pruned (core/gql.ts pruneVariables). */
const ADDED_FIELDS: Readonly<Partial<Record<AnyEntity, ReadonlyArray<string>>>> = {
  scene: ["production_date:DateCriterionInput"], // Stash 0.32
};
for (const e of REGISTRY_ORDER) {
  for (const raw of ADDED_FIELDS[e] ?? []) {
    const spec = buildSpec(e, raw);
    (BY_ID[e] as Map<string, CriterionSpec>).set(spec.id, spec);
  }
}

/** The interface's entities (the nested-only inputs file, folder, videoFile and imageFile are kept internally, for
 *  reading and writing nested filters, and are reached through criterionSpec / criteriaOf with their names). */
const PUBLIC_ENTITIES: ReadonlyArray<FilterEntity> = [
  "scene", "gallery", "image", "performer", "studio", "tag", "group", "marker", "movie",
];

/** Every field of every filter input of 0.31.1 with an interface entity, entity by entity in PUBLIC_ENTITIES order,
 *  fields in schema order (287 specs: scene 58, gallery 37, image 34, performer 51, studio 26, tag 31, group 23,
 *  marker 11, movie 16). */
export const CRITERION_REGISTRY: ReadonlyArray<CriterionSpec> = Object.freeze(
  PUBLIC_ENTITIES.flatMap((e) => SPECS[e]),
);

/** CriterionRegistry.lookup (criterion_registry.dart:158-159): the field of the entity, or null. Accepts the
 *  nested-only entities (file, folder, videoFile, imageFile) too. */
export function criterionSpec(entity: FilterEntity, id: string): CriterionSpec | null {
  const map = BY_ID[entity as AnyEntity];
  return map === undefined ? null : map.get(id) ?? null;
}

/** CriterionRegistry.forEntity (criterion_registry.dart:154-155): all fields of the entity in schema order. */
export function criteriaOf(entity: FilterEntity): ReadonlyArray<CriterionSpec> {
  return SPECS[entity as AnyEntity] ?? [];
}

// =====================================================================================================================
// Offered criteria (criteria_catalog.dart, filter_panel.dart; reels_picks*.dart)
// =====================================================================================================================

/** criteria_catalog.dart:35-77 _curatedIds for the two kinds the Feed's window shows (feed_sheets.dart:360-395 passes
 *  BrowseKind.scene or BrowseKind.gallery to BrowseFilterPanel). Panel order. */
const FEED_CURATED: Readonly<Partial<Record<FilterEntity, ReadonlyArray<string>>>> = {
  scene: [
    "title", "rating100", "organized", "has_markers", "resolution", "duration", "tags", "performers", "studios",
    "groups", "date", "play_count", "o_counter", "interactive", "performer_favorite",
  ],
  gallery: [
    "title", "rating100", "organized", "has_chapters", "image_count", "average_resolution", "tags", "performers",
    "studios", "date",
  ],
};

/** The scene fields the Reels Filter window writes, in the window's order (reels_picks.dart:1-20, 28-32, 302-307;
 *  reels_picks_query.dart:110-148: Title first, then performers, studios, tags, groups, Length = duration,
 *  Orientation, Unwatched = play_count, Recently added = created_at, Rating, the four flags, Resolution). The app's
 *  "Favorites" row is its likes, not a criterion. */
const REELS_FIELDS: ReadonlyArray<string> = [
  "title", "performers", "studios", "tags", "groups", "duration", "orientation", "play_count", "created_at",
  "rating100", "performer_favorite", "has_markers", "interactive", "organized", "resolution",
];

/** The editor type of a field, or null when the panel cannot edit it (criteria_catalog.dart:127-143 editorFor). */
export type CriterionEditorType =
  | "text" | "number" | "rating" | "duration" | "date" | "boolean" | "flag" | "ids" | "resolution" | "gender"
  | "orientation";
export function editorFor(spec: CriterionSpec): CriterionEditorType | null {
  if (spec.id === "rating100") return "rating";
  if (spec.id === "duration") return "duration";
  switch (spec.kind) {
    case "string": return "text";
    case "integer": case "float": return "number";
    case "date": case "timestamp": return "date";
    case "boolean": return "boolean";
    case "stringFlag": return "flag";
    case "multiId": case "hierarchicalMultiId": return "ids";
    case "resolution": return "resolution";
    case "gender": return "gender";
    case "orientation": return "orientation";
    default: return null;
  }
}

const GROUP_ORDER: ReadonlyArray<CriterionGroup> = [
  "common", "peopleAndTags", "mediaAndQuality", "fileAndPath", "datesAndCounts", "duplicatesAndTools",
];

type OfferedBlock = { readonly group: CriterionGroup; readonly specs: ReadonlyArray<CriterionSpec> };

/** The criteria a window offers.
 *  - feed (scene, gallery): curatedCriteria(kind) (criteria_catalog.dart:146-150: curated ids the registry knows and
 *    the panel can edit), put in their spec's group, groups in CriterionGroup order, empty groups left out, panel order
 *    inside a group (filter_panel.dart:121-134, 236-240). Server support is the data layer's (rule F3).
 *  - reels (scene only): the fields of the Reels window in its order; the window has no group headings, so the blocks
 *    are consecutive runs of the same group and reading them in sequence gives the window's order.
 *  - Any other entity: none (scope correction 1 item 7). */
export function offeredCriteria(entity: FilterEntity, surface: FilterSurface): ReadonlyArray<OfferedBlock> {
  if (surface === "feed") {
    const ids = FEED_CURATED[entity];
    if (ids === undefined) return [];
    const specs = ids.map((id) => criterionSpec(entity, id))
      .filter((s): s is CriterionSpec => s !== null && editorFor(s) !== null);
    const blocks: OfferedBlock[] = [];
    for (const g of GROUP_ORDER) {
      const inGroup = specs.filter((s) => s.group === g);
      if (inGroup.length > 0) blocks.push(Object.freeze({ group: g, specs: Object.freeze(inGroup) }));
    }
    return Object.freeze(blocks);
  }
  if (entity !== "scene") return [];
  const blocks: Array<{ group: CriterionGroup; specs: CriterionSpec[] }> = [];
  for (const id of REELS_FIELDS) {
    const s = criterionSpec("scene", id);
    if (s === null) continue;
    const last = blocks[blocks.length - 1];
    if (last !== undefined && last.group === s.group) last.specs.push(s);
    else blocks.push({ group: s.group, specs: [s] });
  }
  return Object.freeze(blocks.map((b) => Object.freeze({ group: b.group, specs: Object.freeze(b.specs) })));
}

/** The strings-table key of each group's heading (criterion_registry.dart:76-87 labels; src/core/strings.ts). */
export const CRITERION_GROUP_LABEL_KEY: Readonly<Record<CriterionGroup, StringKey>> = Object.freeze({
  common: "browseGroupCommon",
  peopleAndTags: "browseGroupPeople",
  mediaAndQuality: "browseGroupMedia",
  fileAndPath: "browseGroupFile",
  datesAndCounts: "browseGroupDates",
  duplicatesAndTools: "browseGroupTools",
});
