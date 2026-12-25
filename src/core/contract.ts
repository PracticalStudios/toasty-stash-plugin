/**
 * Toasty Stash plugin: the data contract (W0-DATA).
 *
 * Every GraphQL query and write the plugin sends to Stash is written here, once. Screens import a constant and its
 * types; they never write a query. Plain TypeScript, no imports.
 *
 * Generated and checked on 2026-11-13 against the schemas of Stash v0.30.0, v0.31.1 and v0.32.0 (see ref/DATA-CONTRACT.md for
 * the per-operation status). Types of variables and results are derived from the v0.31.1 schema; where the v0.30.0 or v0.32.0
 * schema would give a different type, the difference is listed in ref/DATA-CONTRACT.md.
 *
 * Naming: each operation has a constant with the operation's name (the GraphQL text, fragments included), the types
 * `<Name>Variables` and `<Name>Result`, and an entry in OPERATIONS and OperationTypes. Fragments: `<Name>Fragment` (text) and
 * `<Name>Fields` (type). Names are those of the Flutter app where the app has the operation.
 *
 * Plugin id: RunPluginOperation, RunPluginTask, PluginConfiguration and ConfigurePlugin take plugin_id = PLUGIN_ID = "toasty-stash" (src/loader.ts), never a literal.
 * Rules every caller follows are in ref/DATA-CONTRACT.md (settings maps are read, changed and written whole; ids are strings;
 * time fields are text; a missing preview answers 404).
 */

// ---------------------------------------------------------------------------------------------------------------------
// Scalars
// ---------------------------------------------------------------------------------------------------------------------

/** Stash ids are strings in JSON ("12"), never numbers. */
export type StashId = string;
/** RFC 3339 text with the server's offset, for example "2026-11-05T14:03:22+02:00" (Time and Timestamp). */
export type StashTime = string;
/** Free-form JSON object (the schema's Map scalar). */
export type JsonMap = Record<string, unknown>;


// ---------------------------------------------------------------------------------------------------------------------
// Input types (from the v0.31.1 schema)
// ---------------------------------------------------------------------------------------------------------------------

export type CircumcisedEnum = 'CUT' | 'UNCUT';

export interface CircumcisionCriterionInput {
  value?: Array<CircumcisedEnum> | null;
  modifier: CriterionModifier;
}

export type CriterionModifier = 'EQUALS' | 'NOT_EQUALS' | 'GREATER_THAN' | 'LESS_THAN' | 'IS_NULL' | 'NOT_NULL' | 'INCLUDES_ALL' | 'INCLUDES' | 'EXCLUDES' | 'MATCHES_REGEX' | 'NOT_MATCHES_REGEX' | 'BETWEEN' | 'NOT_BETWEEN';

export interface CustomFieldCriterionInput {
  field: string;
  value?: Array<unknown> | null;
  modifier: CriterionModifier;
}

export interface DateCriterionInput {
  value: string;
  value2?: string | null;
  modifier: CriterionModifier;
}

export interface DestroyFilterInput {
  id: string;
}

export interface DuplicationCriterionInput {
  duplicated?: boolean | null;
  distance?: number | null;
  phash?: boolean | null;
  url?: boolean | null;
  stash_id?: boolean | null;
  title?: boolean | null;
}

export interface FileDuplicationCriterionInput {
  duplicated?: boolean | null;
  distance?: number | null;
  phash?: boolean | null;
}

export interface FileFilterType {
  AND?: FileFilterType | null;
  OR?: FileFilterType | null;
  NOT?: FileFilterType | null;
  path?: StringCriterionInput | null;
  basename?: StringCriterionInput | null;
  dir?: StringCriterionInput | null;
  parent_folder?: HierarchicalMultiCriterionInput | null;
  zip_file?: MultiCriterionInput | null;
  mod_time?: TimestampCriterionInput | null;
  duplicated?: FileDuplicationCriterionInput | null;
  hashes?: Array<FingerprintFilterInput> | null;
  video_file_filter?: VideoFileFilterInput | null;
  image_file_filter?: ImageFileFilterInput | null;
  scene_count?: IntCriterionInput | null;
  image_count?: IntCriterionInput | null;
  gallery_count?: IntCriterionInput | null;
  scenes_filter?: SceneFilterType | null;
  images_filter?: ImageFilterType | null;
  galleries_filter?: GalleryFilterType | null;
  created_at?: TimestampCriterionInput | null;
  updated_at?: TimestampCriterionInput | null;
}

export type FilterMode = 'SCENES' | 'PERFORMERS' | 'STUDIOS' | 'GALLERIES' | 'SCENE_MARKERS' | 'MOVIES' | 'GROUPS' | 'TAGS' | 'IMAGES';

export interface FindFilterType {
  q?: string | null;
  page?: number | null;
  per_page?: number | null;
  sort?: string | null;
  direction?: SortDirectionEnum | null;
}

export interface FindJobInput {
  id: string;
}

export interface FingerprintFilterInput {
  type: string;
  value: string;
  distance?: number | null;
}

export interface FloatCriterionInput {
  value: number;
  value2?: number | null;
  modifier: CriterionModifier;
}

export interface FolderFilterType {
  AND?: FolderFilterType | null;
  OR?: FolderFilterType | null;
  NOT?: FolderFilterType | null;
  path?: StringCriterionInput | null;
  basename?: StringCriterionInput | null;
  parent_folder?: HierarchicalMultiCriterionInput | null;
  zip_file?: MultiCriterionInput | null;
  mod_time?: TimestampCriterionInput | null;
  gallery_count?: IntCriterionInput | null;
  files_filter?: FileFilterType | null;
  galleries_filter?: GalleryFilterType | null;
  created_at?: TimestampCriterionInput | null;
  updated_at?: TimestampCriterionInput | null;
}

export interface GalleryAddInput {
  gallery_id: string;
  image_ids: Array<string>;
}

export interface GalleryChapterCreateInput {
  gallery_id: string;
  title: string;
  image_index: number;
}

export interface GalleryChapterUpdateInput {
  id: string;
  gallery_id?: string | null;
  title?: string | null;
  image_index?: number | null;
}

export interface GalleryFilterType {
  AND?: GalleryFilterType | null;
  OR?: GalleryFilterType | null;
  NOT?: GalleryFilterType | null;
  id?: IntCriterionInput | null;
  title?: StringCriterionInput | null;
  details?: StringCriterionInput | null;
  checksum?: StringCriterionInput | null;
  path?: StringCriterionInput | null;
  file_count?: IntCriterionInput | null;
  is_missing?: string | null;
  is_zip?: boolean | null;
  rating100?: IntCriterionInput | null;
  organized?: boolean | null;
  average_resolution?: ResolutionCriterionInput | null;
  has_chapters?: string | null;
  scenes?: MultiCriterionInput | null;
  studios?: HierarchicalMultiCriterionInput | null;
  tags?: HierarchicalMultiCriterionInput | null;
  tag_count?: IntCriterionInput | null;
  performer_tags?: HierarchicalMultiCriterionInput | null;
  performers?: MultiCriterionInput | null;
  performer_count?: IntCriterionInput | null;
  performer_favorite?: boolean | null;
  performer_age?: IntCriterionInput | null;
  image_count?: IntCriterionInput | null;
  url?: StringCriterionInput | null;
  date?: DateCriterionInput | null;
  created_at?: TimestampCriterionInput | null;
  updated_at?: TimestampCriterionInput | null;
  code?: StringCriterionInput | null;
  photographer?: StringCriterionInput | null;
  scenes_filter?: SceneFilterType | null;
  images_filter?: ImageFilterType | null;
  performers_filter?: PerformerFilterType | null;
  studios_filter?: StudioFilterType | null;
  tags_filter?: TagFilterType | null;
  files_filter?: FileFilterType | null;
  folders_filter?: FolderFilterType | null;
  parent_folder?: HierarchicalMultiCriterionInput | null;
  custom_fields?: Array<CustomFieldCriterionInput> | null;
}

export interface GalleryRemoveInput {
  gallery_id: string;
  image_ids: Array<string>;
}

export interface GalleryResetCoverInput {
  gallery_id: string;
}

export interface GallerySetCoverInput {
  gallery_id: string;
  cover_image_id: string;
}

export interface GenderCriterionInput {
  value?: GenderEnum | null;
  value_list?: Array<GenderEnum> | null;
  modifier: CriterionModifier;
}

export type GenderEnum = 'MALE' | 'FEMALE' | 'TRANSGENDER_MALE' | 'TRANSGENDER_FEMALE' | 'INTERSEX' | 'NON_BINARY';

export interface GroupFilterType {
  AND?: GroupFilterType | null;
  OR?: GroupFilterType | null;
  NOT?: GroupFilterType | null;
  name?: StringCriterionInput | null;
  director?: StringCriterionInput | null;
  synopsis?: StringCriterionInput | null;
  duration?: IntCriterionInput | null;
  rating100?: IntCriterionInput | null;
  studios?: HierarchicalMultiCriterionInput | null;
  is_missing?: string | null;
  url?: StringCriterionInput | null;
  performers?: MultiCriterionInput | null;
  tags?: HierarchicalMultiCriterionInput | null;
  tag_count?: IntCriterionInput | null;
  date?: DateCriterionInput | null;
  created_at?: TimestampCriterionInput | null;
  updated_at?: TimestampCriterionInput | null;
  o_counter?: IntCriterionInput | null;
  containing_groups?: HierarchicalMultiCriterionInput | null;
  sub_groups?: HierarchicalMultiCriterionInput | null;
  containing_group_count?: IntCriterionInput | null;
  sub_group_count?: IntCriterionInput | null;
  scene_count?: IntCriterionInput | null;
  scenes_filter?: SceneFilterType | null;
  studios_filter?: StudioFilterType | null;
  custom_fields?: Array<CustomFieldCriterionInput> | null;
}

export interface HierarchicalMultiCriterionInput {
  value?: Array<string> | null;
  modifier: CriterionModifier;
  depth?: number | null;
  excludes?: Array<string> | null;
}

export interface ImageFileFilterInput {
  format?: StringCriterionInput | null;
  resolution?: ResolutionCriterionInput | null;
  orientation?: OrientationCriterionInput | null;
}

export interface ImageFilterType {
  AND?: ImageFilterType | null;
  OR?: ImageFilterType | null;
  NOT?: ImageFilterType | null;
  title?: StringCriterionInput | null;
  details?: StringCriterionInput | null;
  id?: IntCriterionInput | null;
  checksum?: StringCriterionInput | null;
  phash_distance?: PhashDistanceCriterionInput | null;
  path?: StringCriterionInput | null;
  file_count?: IntCriterionInput | null;
  rating100?: IntCriterionInput | null;
  date?: DateCriterionInput | null;
  url?: StringCriterionInput | null;
  organized?: boolean | null;
  o_counter?: IntCriterionInput | null;
  resolution?: ResolutionCriterionInput | null;
  orientation?: OrientationCriterionInput | null;
  is_missing?: string | null;
  studios?: HierarchicalMultiCriterionInput | null;
  tags?: HierarchicalMultiCriterionInput | null;
  tag_count?: IntCriterionInput | null;
  performer_tags?: HierarchicalMultiCriterionInput | null;
  performers?: MultiCriterionInput | null;
  performer_count?: IntCriterionInput | null;
  performer_favorite?: boolean | null;
  performer_age?: IntCriterionInput | null;
  galleries?: MultiCriterionInput | null;
  created_at?: TimestampCriterionInput | null;
  updated_at?: TimestampCriterionInput | null;
  code?: StringCriterionInput | null;
  photographer?: StringCriterionInput | null;
  galleries_filter?: GalleryFilterType | null;
  performers_filter?: PerformerFilterType | null;
  studios_filter?: StudioFilterType | null;
  tags_filter?: TagFilterType | null;
  files_filter?: FileFilterType | null;
  custom_fields?: Array<CustomFieldCriterionInput> | null;
}

export interface IntCriterionInput {
  value: number;
  value2?: number | null;
  modifier: CriterionModifier;
}

export interface MovieFilterType {
  AND?: MovieFilterType | null;
  OR?: MovieFilterType | null;
  NOT?: MovieFilterType | null;
  name?: StringCriterionInput | null;
  director?: StringCriterionInput | null;
  synopsis?: StringCriterionInput | null;
  duration?: IntCriterionInput | null;
  rating100?: IntCriterionInput | null;
  studios?: HierarchicalMultiCriterionInput | null;
  is_missing?: string | null;
  url?: StringCriterionInput | null;
  performers?: MultiCriterionInput | null;
  tags?: HierarchicalMultiCriterionInput | null;
  tag_count?: IntCriterionInput | null;
  date?: DateCriterionInput | null;
  created_at?: TimestampCriterionInput | null;
  updated_at?: TimestampCriterionInput | null;
  scenes_filter?: SceneFilterType | null;
  studios_filter?: StudioFilterType | null;
}

export interface MultiCriterionInput {
  value?: Array<string> | null;
  modifier: CriterionModifier;
  excludes?: Array<string> | null;
}

export interface OrientationCriterionInput {
  value: Array<OrientationEnum>;
}

export type OrientationEnum = 'LANDSCAPE' | 'PORTRAIT' | 'SQUARE';

export interface PerformerFilterType {
  AND?: PerformerFilterType | null;
  OR?: PerformerFilterType | null;
  NOT?: PerformerFilterType | null;
  name?: StringCriterionInput | null;
  disambiguation?: StringCriterionInput | null;
  details?: StringCriterionInput | null;
  filter_favorites?: boolean | null;
  birth_year?: IntCriterionInput | null;
  age?: IntCriterionInput | null;
  ethnicity?: StringCriterionInput | null;
  country?: StringCriterionInput | null;
  eye_color?: StringCriterionInput | null;
  height_cm?: IntCriterionInput | null;
  measurements?: StringCriterionInput | null;
  fake_tits?: StringCriterionInput | null;
  penis_length?: FloatCriterionInput | null;
  circumcised?: CircumcisionCriterionInput | null;
  career_length?: StringCriterionInput | null;
  career_start?: DateCriterionInput | null;
  career_end?: DateCriterionInput | null;
  tattoos?: StringCriterionInput | null;
  piercings?: StringCriterionInput | null;
  aliases?: StringCriterionInput | null;
  gender?: GenderCriterionInput | null;
  is_missing?: string | null;
  tags?: HierarchicalMultiCriterionInput | null;
  tag_count?: IntCriterionInput | null;
  scene_count?: IntCriterionInput | null;
  marker_count?: IntCriterionInput | null;
  image_count?: IntCriterionInput | null;
  gallery_count?: IntCriterionInput | null;
  play_count?: IntCriterionInput | null;
  o_counter?: IntCriterionInput | null;
  stash_id_endpoint?: StashIDCriterionInput | null;
  stash_ids_endpoint?: StashIDsCriterionInput | null;
  rating100?: IntCriterionInput | null;
  url?: StringCriterionInput | null;
  hair_color?: StringCriterionInput | null;
  weight?: IntCriterionInput | null;
  death_year?: IntCriterionInput | null;
  studios?: HierarchicalMultiCriterionInput | null;
  groups?: HierarchicalMultiCriterionInput | null;
  performers?: MultiCriterionInput | null;
  ignore_auto_tag?: boolean | null;
  birthdate?: DateCriterionInput | null;
  death_date?: DateCriterionInput | null;
  scenes_filter?: SceneFilterType | null;
  images_filter?: ImageFilterType | null;
  galleries_filter?: GalleryFilterType | null;
  tags_filter?: TagFilterType | null;
  markers_filter?: SceneMarkerFilterType | null;
  created_at?: TimestampCriterionInput | null;
  updated_at?: TimestampCriterionInput | null;
  custom_fields?: Array<CustomFieldCriterionInput> | null;
}

export interface PhashDistanceCriterionInput {
  value: string;
  modifier: CriterionModifier;
  distance?: number | null;
}

export interface ResolutionCriterionInput {
  value: ResolutionEnum;
  modifier: CriterionModifier;
}

export type ResolutionEnum = 'VERY_LOW' | 'LOW' | 'R360P' | 'STANDARD' | 'WEB_HD' | 'STANDARD_HD' | 'FULL_HD' | 'QUAD_HD' | 'VR_HD' | 'FOUR_K' | 'FIVE_K' | 'SIX_K' | 'SEVEN_K' | 'EIGHT_K' | 'HUGE';

export interface SaveFilterInput {
  id?: string | null;
  mode: FilterMode;
  name: string;
  find_filter?: FindFilterType | null;
  object_filter?: Record<string, unknown> | null;
  ui_options?: Record<string, unknown> | null;
}

export interface SceneFilterType {
  AND?: SceneFilterType | null;
  OR?: SceneFilterType | null;
  NOT?: SceneFilterType | null;
  id?: IntCriterionInput | null;
  title?: StringCriterionInput | null;
  code?: StringCriterionInput | null;
  details?: StringCriterionInput | null;
  director?: StringCriterionInput | null;
  oshash?: StringCriterionInput | null;
  checksum?: StringCriterionInput | null;
  phash?: StringCriterionInput | null;
  phash_distance?: PhashDistanceCriterionInput | null;
  path?: StringCriterionInput | null;
  file_count?: IntCriterionInput | null;
  rating100?: IntCriterionInput | null;
  organized?: boolean | null;
  o_counter?: IntCriterionInput | null;
  duplicated?: DuplicationCriterionInput | null;
  resolution?: ResolutionCriterionInput | null;
  orientation?: OrientationCriterionInput | null;
  framerate?: IntCriterionInput | null;
  bitrate?: IntCriterionInput | null;
  video_codec?: StringCriterionInput | null;
  audio_codec?: StringCriterionInput | null;
  duration?: IntCriterionInput | null;
  has_markers?: string | null;
  is_missing?: string | null;
  studios?: HierarchicalMultiCriterionInput | null;
  movies?: MultiCriterionInput | null;
  groups?: HierarchicalMultiCriterionInput | null;
  galleries?: MultiCriterionInput | null;
  tags?: HierarchicalMultiCriterionInput | null;
  tag_count?: IntCriterionInput | null;
  performer_tags?: HierarchicalMultiCriterionInput | null;
  performer_favorite?: boolean | null;
  performer_age?: IntCriterionInput | null;
  performers?: MultiCriterionInput | null;
  performer_count?: IntCriterionInput | null;
  stash_id_endpoint?: StashIDCriterionInput | null;
  stash_ids_endpoint?: StashIDsCriterionInput | null;
  stash_id_count?: IntCriterionInput | null;
  url?: StringCriterionInput | null;
  interactive?: boolean | null;
  interactive_speed?: IntCriterionInput | null;
  captions?: StringCriterionInput | null;
  resume_time?: IntCriterionInput | null;
  play_count?: IntCriterionInput | null;
  play_duration?: IntCriterionInput | null;
  last_played_at?: TimestampCriterionInput | null;
  date?: DateCriterionInput | null;
  created_at?: TimestampCriterionInput | null;
  updated_at?: TimestampCriterionInput | null;
  galleries_filter?: GalleryFilterType | null;
  performers_filter?: PerformerFilterType | null;
  studios_filter?: StudioFilterType | null;
  tags_filter?: TagFilterType | null;
  movies_filter?: MovieFilterType | null;
  groups_filter?: GroupFilterType | null;
  markers_filter?: SceneMarkerFilterType | null;
  files_filter?: FileFilterType | null;
  custom_fields?: Array<CustomFieldCriterionInput> | null;
}

export interface SceneMarkerFilterType {
  tags?: HierarchicalMultiCriterionInput | null;
  scene_tags?: HierarchicalMultiCriterionInput | null;
  performers?: MultiCriterionInput | null;
  scenes?: MultiCriterionInput | null;
  duration?: FloatCriterionInput | null;
  created_at?: TimestampCriterionInput | null;
  updated_at?: TimestampCriterionInput | null;
  scene_date?: DateCriterionInput | null;
  scene_created_at?: TimestampCriterionInput | null;
  scene_updated_at?: TimestampCriterionInput | null;
  scene_filter?: SceneFilterType | null;
}

export type SortDirectionEnum = 'ASC' | 'DESC';

export interface StashIDCriterionInput {
  endpoint?: string | null;
  stash_id?: string | null;
  modifier: CriterionModifier;
}

export interface StashIDsCriterionInput {
  endpoint?: string | null;
  stash_ids?: Array<string | null> | null;
  modifier: CriterionModifier;
}

export interface StringCriterionInput {
  value: string;
  modifier: CriterionModifier;
}

export interface StudioFilterType {
  AND?: StudioFilterType | null;
  OR?: StudioFilterType | null;
  NOT?: StudioFilterType | null;
  name?: StringCriterionInput | null;
  details?: StringCriterionInput | null;
  parents?: MultiCriterionInput | null;
  stash_id_endpoint?: StashIDCriterionInput | null;
  stash_ids_endpoint?: StashIDsCriterionInput | null;
  tags?: HierarchicalMultiCriterionInput | null;
  is_missing?: string | null;
  rating100?: IntCriterionInput | null;
  favorite?: boolean | null;
  scene_count?: IntCriterionInput | null;
  image_count?: IntCriterionInput | null;
  gallery_count?: IntCriterionInput | null;
  group_count?: IntCriterionInput | null;
  tag_count?: IntCriterionInput | null;
  url?: StringCriterionInput | null;
  aliases?: StringCriterionInput | null;
  child_count?: IntCriterionInput | null;
  ignore_auto_tag?: boolean | null;
  organized?: boolean | null;
  scenes_filter?: SceneFilterType | null;
  images_filter?: ImageFilterType | null;
  galleries_filter?: GalleryFilterType | null;
  groups_filter?: GroupFilterType | null;
  created_at?: TimestampCriterionInput | null;
  updated_at?: TimestampCriterionInput | null;
  custom_fields?: Array<CustomFieldCriterionInput> | null;
}

export interface TagFilterType {
  AND?: TagFilterType | null;
  OR?: TagFilterType | null;
  NOT?: TagFilterType | null;
  name?: StringCriterionInput | null;
  sort_name?: StringCriterionInput | null;
  aliases?: StringCriterionInput | null;
  favorite?: boolean | null;
  description?: StringCriterionInput | null;
  is_missing?: string | null;
  scene_count?: IntCriterionInput | null;
  image_count?: IntCriterionInput | null;
  gallery_count?: IntCriterionInput | null;
  performer_count?: IntCriterionInput | null;
  studio_count?: IntCriterionInput | null;
  movie_count?: IntCriterionInput | null;
  group_count?: IntCriterionInput | null;
  marker_count?: IntCriterionInput | null;
  parents?: HierarchicalMultiCriterionInput | null;
  children?: HierarchicalMultiCriterionInput | null;
  parent_count?: IntCriterionInput | null;
  child_count?: IntCriterionInput | null;
  ignore_auto_tag?: boolean | null;
  stash_id_endpoint?: StashIDCriterionInput | null;
  stash_ids_endpoint?: StashIDsCriterionInput | null;
  scenes_filter?: SceneFilterType | null;
  images_filter?: ImageFilterType | null;
  galleries_filter?: GalleryFilterType | null;
  groups_filter?: GroupFilterType | null;
  performers_filter?: PerformerFilterType | null;
  studios_filter?: StudioFilterType | null;
  markers_filter?: SceneMarkerFilterType | null;
  created_at?: TimestampCriterionInput | null;
  updated_at?: TimestampCriterionInput | null;
  custom_fields?: Array<CustomFieldCriterionInput> | null;
}

export interface TimestampCriterionInput {
  value: string;
  value2?: string | null;
  modifier: CriterionModifier;
}

export interface VideoFileFilterInput {
  resolution?: ResolutionCriterionInput | null;
  orientation?: OrientationCriterionInput | null;
  framerate?: IntCriterionInput | null;
  bitrate?: IntCriterionInput | null;
  format?: StringCriterionInput | null;
  video_codec?: StringCriterionInput | null;
  audio_codec?: StringCriterionInput | null;
  duration?: IntCriterionInput | null;
  captions?: StringCriterionInput | null;
  interactive?: boolean | null;
  interactive_speed?: IntCriterionInput | null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Shared fragments (text) and their data types
// ---------------------------------------------------------------------------------------------------------------------

/** Fragment SavedFilterFields on SavedFilter. */
export const SavedFilterFieldsFragment = `fragment SavedFilterFields on SavedFilter {
  id
  mode
  name
  find_filter {
    q
    page
    per_page
    sort
    direction
  }
  object_filter
  ui_options
}`;

/** Fragment StudioRef on Studio. */
export const StudioRefFragment = `fragment StudioRef on Studio {
  id
  name
  image_path
}`;

/** Fragment PerformerRef on Performer. */
export const PerformerRefFragment = `fragment PerformerRef on Performer {
  id
  name
  disambiguation
  gender
  favorite
  image_path
}`;

/** Fragment SceneCard on Scene. */
export const SceneCardFragment = `fragment SceneCard on Scene {
  id
  title
  code
  date
  rating100
  organized
  o_counter
  interactive
  resume_time
  play_duration
  play_count
  last_played_at
  created_at
  updated_at
  paths {
    screenshot
    preview
    webp
    vtt
    sprite
  }
  files {
    id
    basename
    duration
    width
    height
    size
    video_codec
    frame_rate
  }
  studio {
    ...StudioRef
  }
  performers {
    ...PerformerRef
  }
  tags {
    id
    name
  }
  scene_markers {
    id
  }
  galleries {
    id
  }
  groups {
    scene_index
    group {
      id
      name
    }
  }
}`;

/** Fragment FolderFields on Folder. */
export const FolderFieldsFragment = `fragment FolderFields on Folder {
  id
  path
}`;

/** Fragment VideoFileFields on VideoFile. */
export const VideoFileFieldsFragment = `fragment VideoFileFields on VideoFile {
  id
  path
  basename
  format
  width
  height
  duration
  video_codec
  audio_codec
  frame_rate
  bit_rate
  size
  mod_time
  fingerprints {
    type
    value
  }
  parent_folder {
    ...FolderFields
  }
}`;

/** Fragment TagRef on Tag. */
export const TagRefFragment = `fragment TagRef on Tag {
  id
  name
  image_path
}`;

/** Fragment SceneMarkerFields on SceneMarker. */
export const SceneMarkerFieldsFragment = `fragment SceneMarkerFields on SceneMarker {
  id
  title
  seconds
  end_seconds
  stream
  preview
  screenshot
  created_at
  updated_at
  primary_tag {
    ...TagRef
  }
  tags {
    ...TagRef
  }
}`;

/** Fragment GalleryRef on Gallery. */
export const GalleryRefFragment = `fragment GalleryRef on Gallery {
  id
  title
  paths {
    cover
  }
  files {
    basename
  }
  folder {
    path
  }
}`;

/** Fragment GroupRef on Group. */
export const GroupRefFragment = `fragment GroupRef on Group {
  id
  name
  front_image_path
}`;

/** Fragment StashIdFields on StashID. */
export const StashIdFieldsFragment = `fragment StashIdFields on StashID {
  endpoint
  stash_id
  updated_at
}`;

/** Fragment SceneDetail on Scene. */
export const SceneDetailFragment = `fragment SceneDetail on Scene {
  ...SceneCard
  details
  director
  urls
  interactive_speed
  play_history
  o_history
  captions {
    language_code
    caption_type
  }
  files {
    ...VideoFileFields
  }
  paths {
    screenshot
    preview
    stream
    webp
    vtt
    sprite
    funscript
    interactive_heatmap
    caption
  }
  sceneStreams {
    url
    mime_type
    label
  }
  scene_markers {
    ...SceneMarkerFields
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
  tags {
    ...TagRef
  }
  stash_ids {
    ...StashIdFields
  }
  custom_fields
}`;

/** Fragment GalleryCard on Gallery. */
export const GalleryCardFragment = `fragment GalleryCard on Gallery {
  id
  title
  code
  date
  rating100
  organized
  photographer
  image_count
  created_at
  updated_at
  paths {
    cover
    preview
  }
  cover {
    visual_files {
      __typename
      ... on ImageFile {
        width
        height
      }
      ... on VideoFile {
        width
        height
      }
    }
  }
  files {
    id
    basename
  }
  folder {
    id
    path
  }
  studio {
    ...StudioRef
  }
  performers {
    id
    name
    image_path
  }
  tags {
    id
    name
  }
  scenes {
    id
  }
}`;

/** Fragment GalleryDetail on Gallery. */
export const GalleryDetailFragment = `fragment GalleryDetail on Gallery {
  ...GalleryCard
  details
  urls
  files {
    id
    path
    basename
    size
    mod_time
    fingerprints {
      type
      value
    }
    parent_folder {
      ...FolderFields
    }
  }
  folder {
    ...FolderFields
  }
  chapters {
    id
    title
    image_index
  }
  cover {
    id
    paths {
      thumbnail
      preview
      image
    }
  }
  scenes {
    id
    title
    paths {
      screenshot
    }
    files {
      basename
    }
  }
  performers {
    ...PerformerRef
  }
  tags {
    ...TagRef
  }
  custom_fields
}`;

/** Fragment ChapterEdit on GalleryChapter. */
export const ChapterEditFragment = `fragment ChapterEdit on GalleryChapter {
  id
  title
  image_index
}`;

/** Fragment ImageCard on Image. */
export const ImageCardFragment = `fragment ImageCard on Image {
  id
  title
  code
  date
  rating100
  o_counter
  organized
  created_at
  updated_at
  paths {
    thumbnail
    preview
    image
  }
  visual_files {
    __typename
    ... on ImageFile {
      id
      basename
      width
      height
    }
    ... on VideoFile {
      id
      basename
      width
      height
      duration
    }
  }
  galleries {
    id
    title
  }
  studio {
    ...StudioRef
  }
  performers {
    id
    name
    image_path
  }
  tags {
    id
    name
  }
}`;

/** Fragment ImageFileFields on ImageFile. */
export const ImageFileFieldsFragment = `fragment ImageFileFields on ImageFile {
  id
  path
  basename
  format
  width
  height
  size
  mod_time
  fingerprints {
    type
    value
  }
  parent_folder {
    ...FolderFields
  }
}`;

/** Fragment ImageDetail on Image. */
export const ImageDetailFragment = `fragment ImageDetail on Image {
  ...ImageCard
  details
  photographer
  urls
  visual_files {
    __typename
    ... on ImageFile {
      ...ImageFileFields
    }
    ... on VideoFile {
      ...VideoFileFields
    }
  }
  galleries {
    ...GalleryRef
  }
  performers {
    ...PerformerRef
  }
  tags {
    ...TagRef
  }
  custom_fields
}`;

/** Fragment PerformerCard on Performer. */
export const PerformerCardFragment = `fragment PerformerCard on Performer {
  id
  name
  disambiguation
  gender
  favorite
  rating100
  birthdate
  death_date
  country
  image_path
  o_counter
  scene_count
  image_count
  gallery_count
  group_count
  performer_count
  created_at
  updated_at
  tags {
    id
    name
  }
}`;

/** Fragment StudioCard on Studio. */
export const StudioCardFragment = `fragment StudioCard on Studio {
  id
  name
  image_path
  favorite
  rating100
  organized
  o_counter
  created_at
  updated_at
  scene_count
  image_count
  gallery_count
  performer_count
  group_count
  parent_studio {
    id
    name
  }
  child_studios {
    id
  }
  tags {
    id
    name
  }
}`;

/** Fragment TagCard on Tag. */
export const TagCardFragment = `fragment TagCard on Tag {
  id
  name
  sort_name
  description
  favorite
  image_path
  created_at
  updated_at
  scene_count
  scene_marker_count
  image_count
  gallery_count
  performer_count
  studio_count
  group_count
  parent_count
  child_count
  parents {
    ...TagRef
  }
}`;

/** Fragment GroupCard on Group. */
export const GroupCardFragment = `fragment GroupCard on Group {
  id
  name
  aliases
  duration
  date
  rating100
  director
  front_image_path
  back_image_path
  o_counter
  scene_count
  performer_count
  sub_group_count
  created_at
  updated_at
  studio {
    ...StudioRef
  }
  tags {
    id
    name
  }
  containing_groups {
    description
    group {
      id
      name
    }
  }
}`;

/** Fragment SceneMarkerCard on SceneMarker. */
export const SceneMarkerCardFragment = `fragment SceneMarkerCard on SceneMarker {
  id
  title
  seconds
  end_seconds
  stream
  preview
  screenshot
  created_at
  updated_at
  primary_tag {
    id
    name
  }
  tags {
    id
    name
  }
  scene {
    id
    title
    files {
      basename
      duration
    }
    paths {
      screenshot
    }
  }
}`;

export type SavedFilterFieldsFields = {
  id: string;
  mode: ('SCENES' | 'PERFORMERS' | 'STUDIOS' | 'GALLERIES' | 'SCENE_MARKERS' | 'MOVIES' | 'GROUPS' | 'TAGS' | 'IMAGES');
  name: string;
  find_filter: {
    q: string | null;
    page: number | null;
    per_page: number | null;
    sort: string | null;
    direction: ('ASC' | 'DESC') | null
  } | null;
  object_filter: Record<string, unknown> | null;
  ui_options: Record<string, unknown> | null
};

export type StudioRefFields = {
  id: string;
  name: string;
  image_path: string | null
};

export type PerformerRefFields = {
  id: string;
  name: string;
  disambiguation: string | null;
  gender: ('MALE' | 'FEMALE' | 'TRANSGENDER_MALE' | 'TRANSGENDER_FEMALE' | 'INTERSEX' | 'NON_BINARY') | null;
  favorite: boolean;
  image_path: string | null
};

export type SceneCardFields = {
  id: string;
  title: string | null;
  code: string | null;
  date: string | null;
  rating100: number | null;
  organized: boolean;
  o_counter: number | null;
  interactive: boolean;
  resume_time: number | null;
  play_duration: number | null;
  play_count: number | null;
  last_played_at: string | null;
  created_at: string;
  updated_at: string;
  paths: {
    screenshot: string | null;
    preview: string | null;
    webp: string | null;
    vtt: string | null;
    sprite: string | null
  };
  files: Array<{
    id: string;
    basename: string;
    duration: number;
    width: number;
    height: number;
    size: number;
    video_codec: string;
    frame_rate: number
  }>;
  studio: StudioRefFields | null;
  performers: Array<PerformerRefFields>;
  tags: Array<{
    id: string;
    name: string
  }>;
  scene_markers: Array<{
    id: string
  }>;
  galleries: Array<{
    id: string
  }>;
  groups: Array<{
    scene_index: number | null;
    group: {
      id: string;
      name: string
    }
  }>
};

export type FolderFieldsFields = {
  id: string;
  path: string
};

export type VideoFileFieldsFields = {
  id: string;
  path: string;
  basename: string;
  format: string;
  width: number;
  height: number;
  duration: number;
  video_codec: string;
  audio_codec: string;
  frame_rate: number;
  bit_rate: number;
  size: number;
  mod_time: string;
  fingerprints: Array<{
    type: string;
    value: string
  }>;
  parent_folder: FolderFieldsFields
};

export type TagRefFields = {
  id: string;
  name: string;
  image_path: string | null
};

export type SceneMarkerFieldsFields = {
  id: string;
  title: string;
  seconds: number;
  end_seconds: number | null;
  stream: string;
  preview: string;
  screenshot: string;
  created_at: string;
  updated_at: string;
  primary_tag: TagRefFields;
  tags: Array<TagRefFields>
};

export type GalleryRefFields = {
  id: string;
  title: string | null;
  paths: {
    cover: string
  };
  files: Array<{
    basename: string
  }>;
  folder: {
    path: string
  } | null
};

export type GroupRefFields = {
  id: string;
  name: string;
  front_image_path: string | null
};

export type StashIdFieldsFields = {
  endpoint: string;
  stash_id: string;
  updated_at: string
};

export type SceneDetailFields = {
  details: string | null;
  director: string | null;
  urls: Array<string>;
  interactive_speed: number | null;
  play_history: Array<string>;
  o_history: Array<string>;
  captions: Array<{
    language_code: string;
    caption_type: string
  }> | null;
  files: Array<VideoFileFieldsFields>;
  paths: {
    screenshot: string | null;
    preview: string | null;
    stream: string | null;
    webp: string | null;
    vtt: string | null;
    sprite: string | null;
    funscript: string | null;
    interactive_heatmap: string | null;
    caption: string | null
  };
  sceneStreams: Array<{
    url: string;
    mime_type: string | null;
    label: string | null
  }>;
  scene_markers: Array<SceneMarkerFieldsFields>;
  galleries: Array<GalleryRefFields>;
  groups: Array<{
    scene_index: number | null;
    group: GroupRefFields
  }>;
  tags: Array<TagRefFields>;
  stash_ids: Array<StashIdFieldsFields>;
  custom_fields?: Record<string, unknown>
} & SceneCardFields;

export type GalleryCardFields = {
  id: string;
  title: string | null;
  code: string | null;
  date: string | null;
  rating100: number | null;
  organized: boolean;
  photographer: string | null;
  image_count: number;
  created_at: string;
  updated_at: string;
  paths: {
    cover: string;
    preview: string
  };
  cover: {
    visual_files: Array<({
      __typename: 'ImageFile';
      width: number;
      height: number
    } | {
      __typename: 'VideoFile';
      width: number;
      height: number
    })>
  } | null;
  files: Array<{
    id: string;
    basename: string
  }>;
  folder: {
    id: string;
    path: string
  } | null;
  studio: StudioRefFields | null;
  performers: Array<{
    id: string;
    name: string;
    image_path: string | null
  }>;
  tags: Array<{
    id: string;
    name: string
  }>;
  scenes: Array<{
    id: string
  }>
};

export type GalleryDetailFields = {
  details: string | null;
  urls: Array<string>;
  files: Array<{
    id: string;
    path: string;
    basename: string;
    size: number;
    mod_time: string;
    fingerprints: Array<{
      type: string;
      value: string
    }>;
    parent_folder: FolderFieldsFields
  }>;
  folder: FolderFieldsFields | null;
  chapters: Array<{
    id: string;
    title: string;
    image_index: number
  }>;
  cover: {
    id: string;
    paths: {
      thumbnail: string | null;
      preview: string | null;
      image: string | null
    }
  } | null;
  scenes: Array<{
    id: string;
    title: string | null;
    paths: {
      screenshot: string | null
    };
    files: Array<{
      basename: string
    }>
  }>;
  performers: Array<PerformerRefFields>;
  tags: Array<TagRefFields>;
  custom_fields?: Record<string, unknown>
} & GalleryCardFields;

export type ChapterEditFields = {
  id: string;
  title: string;
  image_index: number
};

export type ImageCardFields = {
  id: string;
  title: string | null;
  code: string | null;
  date: string | null;
  rating100: number | null;
  o_counter: number | null;
  organized: boolean;
  created_at: string;
  updated_at: string;
  paths: {
    thumbnail: string | null;
    preview: string | null;
    image: string | null
  };
  visual_files: Array<({
    __typename: 'ImageFile';
    id: string;
    basename: string;
    width: number;
    height: number
  } | {
    __typename: 'VideoFile';
    id: string;
    basename: string;
    width: number;
    height: number;
    duration: number
  })>;
  galleries: Array<{
    id: string;
    title: string | null
  }>;
  studio: StudioRefFields | null;
  performers: Array<{
    id: string;
    name: string;
    image_path: string | null
  }>;
  tags: Array<{
    id: string;
    name: string
  }>
};

export type ImageFileFieldsFields = {
  id: string;
  path: string;
  basename: string;
  format: string;
  width: number;
  height: number;
  size: number;
  mod_time: string;
  fingerprints: Array<{
    type: string;
    value: string
  }>;
  parent_folder: FolderFieldsFields
};

export type ImageDetailFields = {
  details: string | null;
  photographer: string | null;
  urls: Array<string>;
  visual_files: Array<(ImageFileFieldsFields | VideoFileFieldsFields)>;
  galleries: Array<GalleryRefFields>;
  performers: Array<PerformerRefFields>;
  tags: Array<TagRefFields>;
  custom_fields?: Record<string, unknown>
} & ImageCardFields;

export type PerformerCardFields = {
  id: string;
  name: string;
  disambiguation: string | null;
  gender: ('MALE' | 'FEMALE' | 'TRANSGENDER_MALE' | 'TRANSGENDER_FEMALE' | 'INTERSEX' | 'NON_BINARY') | null;
  favorite: boolean;
  rating100: number | null;
  birthdate: string | null;
  death_date: string | null;
  country: string | null;
  image_path: string | null;
  o_counter: number | null;
  scene_count: number;
  image_count: number;
  gallery_count: number;
  group_count: number;
  performer_count: number;
  created_at: string;
  updated_at: string;
  tags: Array<{
    id: string;
    name: string
  }>
};

export type StudioCardFields = {
  id: string;
  name: string;
  image_path: string | null;
  favorite: boolean;
  rating100: number | null;
  organized?: boolean;
  o_counter: number | null;
  created_at: string;
  updated_at: string;
  scene_count: number;
  image_count: number;
  gallery_count: number;
  performer_count: number;
  group_count: number;
  parent_studio: {
    id: string;
    name: string
  } | null;
  child_studios: Array<{
    id: string
  }>;
  tags: Array<{
    id: string;
    name: string
  }>
};

export type TagCardFields = {
  id: string;
  name: string;
  sort_name: string | null;
  description: string | null;
  favorite: boolean;
  image_path: string | null;
  created_at: string;
  updated_at: string;
  scene_count: number;
  scene_marker_count: number;
  image_count: number;
  gallery_count: number;
  performer_count: number;
  studio_count: number;
  group_count: number;
  parent_count: number;
  child_count: number;
  parents: Array<TagRefFields>
};

export type GroupCardFields = {
  id: string;
  name: string;
  aliases: string | null;
  duration: number | null;
  date: string | null;
  rating100: number | null;
  director: string | null;
  front_image_path: string | null;
  back_image_path: string | null;
  o_counter: number | null;
  scene_count: number;
  performer_count: number;
  sub_group_count: number;
  created_at: string;
  updated_at: string;
  studio: StudioRefFields | null;
  tags: Array<{
    id: string;
    name: string
  }>;
  containing_groups: Array<{
    description: string | null;
    group: {
      id: string;
      name: string
    }
  }>
};

export type SceneMarkerCardFields = {
  id: string;
  title: string;
  seconds: number;
  end_seconds: number | null;
  stream: string;
  preview: string;
  screenshot: string;
  created_at: string;
  updated_at: string;
  primary_tag: {
    id: string;
    name: string
  };
  tags: Array<{
    id: string;
    name: string
  }>;
  scene: {
    id: string;
    title: string | null;
    files: Array<{
      basename: string;
      duration: number
    }>;
    paths: {
      screenshot: string | null
    }
  }
};

// ---------------------------------------------------------------------------------------------------------------------
// Operations
// ---------------------------------------------------------------------------------------------------------------------

/** Fields of the Feed gallery-images batch (aliases g0..gN). */
export type FeedGalleryImagesBatchResult = Record<string, { images: Array<ImageCardFields> } | null>;

/** Server version string; the version probe at start. Used by: Shell. */
export const Version = `query Version {
  version {
    version
    hash
    build_time
  }
}`;
export type VersionVariables = Record<string, never>;
export type VersionResult = {
  version: {
    version: string | null;
    hash: string;
    build_time: string
  }
};

/** Server status and schema numbers (is the server ready or in setup/migrate). Used by: Shell. */
export const SystemStatus = `query SystemStatus {
  systemStatus {
    status
    appSchema
    databaseSchema
    os
  }
}`;
export type SystemStatusVariables = Record<string, never>;
export type SystemStatusResult = {
  systemStatus: {
    status: ('SETUP' | 'NEEDS_MIGRATION' | 'OK');
    appSchema: number;
    databaseSchema: number | null;
    os: string
  }
};

/** Server settings the shell reads (interface language, SFW mode, menu items) plus the whole ui map and the plugin list. Used by: Shell, Home. */
export const Configuration = `query Configuration {
  configuration {
    general {
      deleteTrashPath
      maxStreamingTranscodeSize
      maxTranscodeSize
      createGalleriesFromFolders
      stashBoxes {
        endpoint
        name
      }
    }
    interface {
      sfwContentMode
      menuItems
      showStudioAsText
      language
      disableCustomizations
      showScrubber
      autostartVideo
      continuePlaylistDefault
    }
    defaults {
      deleteFile
      deleteGenerated
    }
    ui
  }
  plugins {
    id
    name
    enabled
  }
}`;
export type ConfigurationVariables = Record<string, never>;
export type ConfigurationResult = {
  configuration: {
    general: {
      deleteTrashPath: string;
      maxStreamingTranscodeSize: ('LOW' | 'STANDARD' | 'STANDARD_HD' | 'FULL_HD' | 'FOUR_K' | 'ORIGINAL') | null;
      maxTranscodeSize: ('LOW' | 'STANDARD' | 'STANDARD_HD' | 'FULL_HD' | 'FOUR_K' | 'ORIGINAL') | null;
      createGalleriesFromFolders: boolean;
      stashBoxes: Array<{
        endpoint: string;
        name: string
      }>
    };
    interface: {
      sfwContentMode: boolean;
      menuItems: Array<string> | null;
      showStudioAsText: boolean | null;
      language: string | null;
      disableCustomizations?: boolean | null;
      showScrubber: boolean | null;
      autostartVideo: boolean | null;
      continuePlaylistDefault: boolean | null
    };
    defaults: {
      deleteFile: boolean | null;
      deleteGenerated: boolean | null
    };
    ui: Record<string, unknown>
  };
  plugins: Array<{
    id: string;
    name: string;
    enabled: boolean
  }> | null
};

/** Read the whole configuration.ui map (holds frontPageContent, the Home rows). Used by: Home. */
export const FrontPageUi = `query FrontPageUi {
  configuration {
    ui
  }
}`;
export type FrontPageUiVariables = Record<string, never>;
export type FrontPageUiResult = {
  configuration: {
    ui: Record<string, unknown>
  }
};

/** Write the whole ui map back (rows replaced, other keys kept by the caller). Used by: Home. */
export const FrontPageConfigureUi = `mutation FrontPageConfigureUi($input: Map) {
  configureUI(input: $input)
}`;
export interface FrontPageConfigureUiVariables {
  input?: Record<string, unknown> | null;
}
export type FrontPageConfigureUiResult = {
  configureUI: Record<string, unknown>
};

/** Set one ui key by dotted path (the app uses it to save a default filter, key defaultFilters.<mode>). Used by: Feed, Reels (saved filters). */
export const SettingsConfigureUiSetting = `mutation SettingsConfigureUiSetting($key: String!, $value: Any) {
  configureUISetting(key: $key, value: $value)
}`;
export interface SettingsConfigureUiSettingVariables {
  key: string;
  value?: unknown | null;
}
export type SettingsConfigureUiSettingResult = {
  configureUISetting: Record<string, unknown>
};

/** All saved filters, optionally of one mode. Used by: Home, Reels, Feed. */
export const FindSavedFilters = `query FindSavedFilters($mode: FilterMode) {
  findSavedFilters(mode: $mode) {
    ...SavedFilterFields
  }
}
${SavedFilterFieldsFragment}`;
export interface FindSavedFiltersVariables {
  mode?: FilterMode | null;
}
export type FindSavedFiltersResult = {
  findSavedFilters: Array<SavedFilterFieldsFields>
};

/** One saved filter by id. Used by: Home, Feed, Reels. */
export const FindSavedFilter = `query FindSavedFilter($id: ID!) {
  findSavedFilter(id: $id) {
    ...SavedFilterFields
  }
}
${SavedFilterFieldsFragment}`;
export interface FindSavedFilterVariables {
  id: string;
}
export type FindSavedFilterResult = {
  findSavedFilter: SavedFilterFieldsFields | null
};

/** The default filter of a mode (set in the Stash web UI). Used by: Feed. */
export const FindDefaultFilter = `query FindDefaultFilter($mode: FilterMode!) {
  findDefaultFilter(mode: $mode) {
    ...SavedFilterFields
  }
}
${SavedFilterFieldsFragment}`;
export interface FindDefaultFilterVariables {
  mode: FilterMode;
}
export type FindDefaultFilterResult = {
  findDefaultFilter: SavedFilterFieldsFields | null
};

/** Create or update a saved filter. Used by: Feed, Reels. */
export const SaveFilter = `mutation SaveFilter($input: SaveFilterInput!) {
  saveFilter(input: $input) {
    ...SavedFilterFields
  }
}
${SavedFilterFieldsFragment}`;
export interface SaveFilterVariables {
  input: SaveFilterInput;
}
export type SaveFilterResult = {
  saveFilter: SavedFilterFieldsFields
};

/** Delete a saved filter. Used by: Feed, Reels. */
export const DestroySavedFilter = `mutation DestroySavedFilter($input: DestroyFilterInput!) {
  destroySavedFilter(input: $input)
}`;
export interface DestroySavedFilterVariables {
  input: DestroyFilterInput;
}
export type DestroySavedFilterResult = {
  destroySavedFilter: boolean
};

/** One page of scene cards in list order (Home rows, Reels pages, Feed sorted pages, the search results page of videos). Used by: Home, Feed, Reels, ForYou, Search (results page of videos). */
export const FindScenesCards = `query FindScenesCards($filter: FindFilterType, $scene_filter: SceneFilterType, $ids: [ID!]) {
  findScenes(filter: $filter, scene_filter: $scene_filter, ids: $ids) {
    scenes {
      ...SceneCard
    }
  }
}
${SceneCardFragment}
${StudioRefFragment}
${PerformerRefFragment}`;
export interface FindScenesCardsVariables {
  filter?: FindFilterType | null;
  scene_filter?: SceneFilterType | null;
  ids?: Array<string> | null;
}
export type FindScenesCardsResult = {
  findScenes: {
    scenes: Array<SceneCardFields>
  }
};

/** Count, total duration and total file size of a scene query (no cards). Used by: Home, Search (results page of videos), Feed. */
export const CountScenes = `query CountScenes($filter: FindFilterType, $scene_filter: SceneFilterType, $ids: [ID!]) {
  findScenes(filter: $filter, scene_filter: $scene_filter, ids: $ids) {
    count
    duration
    filesize
  }
}`;
export interface CountScenesVariables {
  filter?: FindFilterType | null;
  scene_filter?: SceneFilterType | null;
  ids?: Array<string> | null;
}
export type CountScenesResult = {
  findScenes: {
    count: number;
    duration: number;
    filesize: number
  }
};

/** Scene cards for a window of ids, one request (ranked ids from For you, queue rows). Used by: Feed, ForYou, Reels. */
export const FindSceneCardsByIds = `query FindSceneCardsByIds($ids: [ID!], $per_page: Int!) {
  findScenes(ids: $ids, filter: {per_page: $per_page}) {
    scenes {
      ...SceneCard
    }
  }
}
${SceneCardFragment}
${StudioRefFragment}
${PerformerRefFragment}`;
export interface FindSceneCardsByIdsVariables {
  ids?: Array<string> | null;
  per_page: number;
}
export type FindSceneCardsByIdsResult = {
  findScenes: {
    scenes: Array<SceneCardFields>
  }
};

/** Full scene: streams, markers, performers, tags, files (Reels settled page, Feed preview, info overlay). Used by: Reels, Feed. */
export const FindSceneDetail = `query FindSceneDetail($id: ID!) {
  findScene(id: $id) {
    ...SceneDetail
  }
}
${SceneDetailFragment}
${SceneCardFragment}
${StudioRefFragment}
${PerformerRefFragment}
${VideoFileFieldsFragment}
${FolderFieldsFragment}
${SceneMarkerFieldsFragment}
${TagRefFragment}
${GalleryRefFragment}
${GroupRefFragment}
${StashIdFieldsFragment}`;
export interface FindSceneDetailVariables {
  id: string;
}
export type FindSceneDetailResult = {
  findScene: SceneDetailFields | null
};

/** Set or clear a scene rating (rating100). Used by: Home (card menu). */
export const SceneUpdateRating = `mutation SceneUpdateRating($id: ID!, $rating100: Int) {
  sceneUpdate(input: {id: $id, rating100: $rating100}) {
    id
    rating100
  }
}`;
export interface SceneUpdateRatingVariables {
  id: string;
  rating100?: number | null;
}
export type SceneUpdateRatingResult = {
  sceneUpdate: {
    id: string;
    rating100: number | null
  } | null
};

/** Save resume point and added play duration. Used by: Reels. */
export const SceneSaveActivity = `mutation SceneSaveActivity($id: ID!, $resume_time: Float, $playDuration: Float) {
  sceneSaveActivity(
    id: $id
    resume_time: $resume_time
    playDuration: $playDuration
  )
}`;
export interface SceneSaveActivityVariables {
  id: string;
  resume_time?: number | null;
  playDuration?: number | null;
}
export type SceneSaveActivityResult = {
  sceneSaveActivity: boolean
};

/** Add one play to the play count. Used by: Reels. */
export const SceneAddPlay = `mutation SceneAddPlay($id: ID!) {
  sceneAddPlay(id: $id) {
    count
  }
}`;
export interface SceneAddPlayVariables {
  id: string;
}
export type SceneAddPlayResult = {
  sceneAddPlay: {
    count: number
  }
};

/** Add one O (the O-count button). Used by: Reels. */
export const SceneAddO = `mutation SceneAddO($id: ID!) {
  sceneAddO(id: $id) {
    count
  }
}`;
export interface SceneAddOVariables {
  id: string;
}
export type SceneAddOResult = {
  sceneAddO: {
    count: number
  }
};

/** Take the newest O off. Used by: Reels. */
export const SceneDeleteO = `mutation SceneDeleteO($id: ID!) {
  sceneDeleteO(id: $id) {
    count
  }
}`;
export interface SceneDeleteOVariables {
  id: string;
}
export type SceneDeleteOResult = {
  sceneDeleteO: {
    count: number
  }
};

/** Reset the O count to 0. Used by: Reels. */
export const SceneResetO = `mutation SceneResetO($id: ID!) {
  sceneResetO(id: $id)
}`;
export interface SceneResetOVariables {
  id: string;
}
export type SceneResetOResult = {
  sceneResetO: number
};

/** Put removed O times back (undo of delete/reset). Used by: Reels. */
export const SceneAddOAt = `mutation SceneAddOAt($id: ID!, $times: [Timestamp!]) {
  sceneAddO(id: $id, times: $times) {
    count
  }
}`;
export interface SceneAddOAtVariables {
  id: string;
  times?: Array<string> | null;
}
export type SceneAddOAtResult = {
  sceneAddO: {
    count: number
  }
};

/** One page of gallery cards. Used by: Home, Feed. */
export const FindGalleriesCards = `query FindGalleriesCards($filter: FindFilterType, $gallery_filter: GalleryFilterType, $ids: [ID!]) {
  findGalleries(filter: $filter, gallery_filter: $gallery_filter, ids: $ids) {
    galleries {
      ...GalleryCard
    }
  }
}
${GalleryCardFragment}
${StudioRefFragment}`;
export interface FindGalleriesCardsVariables {
  filter?: FindFilterType | null;
  gallery_filter?: GalleryFilterType | null;
  ids?: Array<string> | null;
}
export type FindGalleriesCardsResult = {
  findGalleries: {
    galleries: Array<GalleryCardFields>
  }
};

/** Count of a gallery query. Used by: Home, Feed. */
export const CountGalleries = `query CountGalleries($filter: FindFilterType, $gallery_filter: GalleryFilterType, $ids: [ID!]) {
  findGalleries(filter: $filter, gallery_filter: $gallery_filter, ids: $ids) {
    count
  }
}`;
export interface CountGalleriesVariables {
  filter?: FindFilterType | null;
  gallery_filter?: GalleryFilterType | null;
  ids?: Array<string> | null;
}
export type CountGalleriesResult = {
  findGalleries: {
    count: number
  }
};

/** Full gallery (files, chapters, scenes, cover). Used by: Feed. */
export const FindGalleryDetail = `query FindGalleryDetail($id: ID!) {
  findGallery(id: $id) {
    ...GalleryDetail
  }
}
${GalleryDetailFragment}
${GalleryCardFragment}
${StudioRefFragment}
${FolderFieldsFragment}
${PerformerRefFragment}
${TagRefFragment}`;
export interface FindGalleryDetailVariables {
  id: string;
}
export type FindGalleryDetailResult = {
  findGallery: GalleryDetailFields | null
};

/** Gallery cards for ranked ids, one request, no count. Used by: Feed, ForYou. */
export const FeedGalleryCardsByIds = `query FeedGalleryCardsByIds($ids: [ID!], $per_page: Int!) {
  findGalleries(ids: $ids, filter: {per_page: $per_page}) {
    galleries {
      ...GalleryCard
    }
  }
}
${GalleryCardFragment}
${StudioRefFragment}`;
export interface FeedGalleryCardsByIdsVariables {
  ids?: Array<string> | null;
  per_page: number;
}
export type FeedGalleryCardsByIdsResult = {
  findGalleries: {
    galleries: Array<GalleryCardFields>
  }
};

/** First 8 images of ONE gallery (path order) to pick a portrait cover for a landscape one; the n=1 case of the batch below. Used by: Home (Browse in the app). */
export const GalleryCoverImages = `query GalleryCoverImages($gallery_id: ID!) {
  findImages(
    filter: {per_page: 8, sort: "path", direction: ASC}
    image_filter: {galleries: {value: [$gallery_id], modifier: INCLUDES}}
  ) {
    images {
      id
      paths {
        thumbnail
      }
      visual_files {
        __typename
        ... on ImageFile {
          width
          height
        }
        ... on VideoFile {
          width
          height
        }
      }
    }
  }
}`;
export interface GalleryCoverImagesVariables {
  gallery_id: string;
}
export type GalleryCoverImagesResult = {
  findImages: {
    images: Array<{
      id: string;
      paths: {
        thumbnail: string | null
      };
      visual_files: Array<({
        __typename: 'ImageFile';
        width: number;
        height: number
      } | {
        __typename: 'VideoFile';
        width: number;
        height: number
      })>
    }>
  }
};

/** Set or clear a gallery rating. Used by: Home, Feed (card menu). */
export const GalleryUpdateRating = `mutation GalleryUpdateRating($id: ID!, $rating100: Int) {
  galleryUpdate(input: {id: $id, rating100: $rating100}) {
    id
    rating100
  }
}`;
export interface GalleryUpdateRatingVariables {
  id: string;
  rating100?: number | null;
}
export type GalleryUpdateRatingResult = {
  galleryUpdate: {
    id: string;
    rating100: number | null
  } | null
};

/** Replace the tags of a gallery (galleryUpdate tag_ids); returns them as stored. Used by: Gallery page. */
export const GalleryUpdateTags = `mutation GalleryUpdateTags($id: ID!, $tag_ids: [ID!]!) {
  galleryUpdate(input: {id: $id, tag_ids: $tag_ids}) {
    id
    tags {
      ...TagRef
    }
  }
}
${TagRefFragment}`;
export interface GalleryUpdateTagsVariables {
  id: string;
  tag_ids: Array<string>;
}
export type GalleryUpdateTagsResult = {
  galleryUpdate: {
    id: string;
    tags: Array<TagRefFields>
  } | null
};

/** Replace the performers of a gallery (galleryUpdate performer_ids); returns them as stored. Used by: Gallery page. */
export const GalleryUpdatePerformers = `mutation GalleryUpdatePerformers($id: ID!, $performer_ids: [ID!]!) {
  galleryUpdate(input: {id: $id, performer_ids: $performer_ids}) {
    id
    performers {
      ...PerformerRef
    }
  }
}
${PerformerRefFragment}`;
export interface GalleryUpdatePerformersVariables {
  id: string;
  performer_ids: Array<string>;
}
export type GalleryUpdatePerformersResult = {
  galleryUpdate: {
    id: string;
    performers: Array<PerformerRefFields>
  } | null
};

/** Set the cover image of a gallery (setGalleryCover). Used by: Gallery page. */
export const GallerySetCover = `mutation GallerySetCover($input: GallerySetCoverInput!) {
  setGalleryCover(input: $input)
}`;
export interface GallerySetCoverVariables {
  input: GallerySetCoverInput;
}
export type GallerySetCoverResult = {
  setGalleryCover: boolean
};

/** Reset the cover of a gallery to its default (resetGalleryCover). Used by: Gallery page. */
export const GalleryResetCover = `mutation GalleryResetCover($input: GalleryResetCoverInput!) {
  resetGalleryCover(input: $input)
}`;
export interface GalleryResetCoverVariables {
  input: GalleryResetCoverInput;
}
export type GalleryResetCoverResult = {
  resetGalleryCover: boolean
};

/** Add images to a gallery (addGalleryImages). Used by: Gallery page. */
export const GalleryAddImages = `mutation GalleryAddImages($input: GalleryAddInput!) {
  addGalleryImages(input: $input)
}`;
export interface GalleryAddImagesVariables {
  input: GalleryAddInput;
}
export type GalleryAddImagesResult = {
  addGalleryImages: boolean
};

/** Remove images from a gallery (removeGalleryImages; the images stay in the library). Used by: Gallery page. */
export const GalleryRemoveImages = `mutation GalleryRemoveImages($input: GalleryRemoveInput!) {
  removeGalleryImages(input: $input)
}`;
export interface GalleryRemoveImagesVariables {
  input: GalleryRemoveInput;
}
export type GalleryRemoveImagesResult = {
  removeGalleryImages: boolean
};

/** Create a chapter (title, image_index) in a gallery. Used by: Gallery page. */
export const GalleryChapterCreate = `mutation GalleryChapterCreate($input: GalleryChapterCreateInput!) {
  galleryChapterCreate(input: $input) {
    ...ChapterEdit
  }
}
${ChapterEditFragment}`;
export interface GalleryChapterCreateVariables {
  input: GalleryChapterCreateInput;
}
export type GalleryChapterCreateResult = {
  galleryChapterCreate: ChapterEditFields | null
};

/** Change the title or image_index of a chapter. Used by: Gallery page. */
export const GalleryChapterUpdate = `mutation GalleryChapterUpdate($input: GalleryChapterUpdateInput!) {
  galleryChapterUpdate(input: $input) {
    ...ChapterEdit
  }
}
${ChapterEditFragment}`;
export interface GalleryChapterUpdateVariables {
  input: GalleryChapterUpdateInput;
}
export type GalleryChapterUpdateResult = {
  galleryChapterUpdate: ChapterEditFields | null
};

/** Delete a chapter. Used by: Gallery page. */
export const GalleryChapterDestroy = `mutation GalleryChapterDestroy($id: ID!) {
  galleryChapterDestroy(id: $id)
}`;
export interface GalleryChapterDestroyVariables {
  id: string;
}
export type GalleryChapterDestroyResult = {
  galleryChapterDestroy: boolean
};

/** One page of image cards (the pager reads a gallery by image_filter galleries INCLUDES). Used by: Pager, Feed, Home. */
export const FindImagesCards = `query FindImagesCards($filter: FindFilterType, $image_filter: ImageFilterType, $ids: [ID!]) {
  findImages(filter: $filter, image_filter: $image_filter, ids: $ids) {
    images {
      ...ImageCard
    }
  }
}
${ImageCardFragment}
${StudioRefFragment}`;
export interface FindImagesCardsVariables {
  filter?: FindFilterType | null;
  image_filter?: ImageFilterType | null;
  ids?: Array<string> | null;
}
export type FindImagesCardsResult = {
  findImages: {
    images: Array<ImageCardFields>
  }
};

/** Count of an image query. Used by: Home, Pager. */
export const CountImages = `query CountImages($filter: FindFilterType, $image_filter: ImageFilterType, $ids: [ID!]) {
  findImages(filter: $filter, image_filter: $image_filter, ids: $ids) {
    count
  }
}`;
export interface CountImagesVariables {
  filter?: FindFilterType | null;
  image_filter?: ImageFilterType | null;
  ids?: Array<string> | null;
}
export type CountImagesResult = {
  findImages: {
    count: number
  }
};

/** Full image. Used by: Pager. */
export const FindImageDetail = `query FindImageDetail($id: ID!) {
  findImage(id: $id) {
    ...ImageDetail
  }
}
${ImageDetailFragment}
${ImageCardFragment}
${StudioRefFragment}
${ImageFileFieldsFragment}
${FolderFieldsFragment}
${VideoFileFieldsFragment}
${GalleryRefFragment}
${PerformerRefFragment}
${TagRefFragment}`;
export interface FindImageDetailVariables {
  id: string;
}
export type FindImageDetailResult = {
  findImage: ImageDetailFields | null
};

/** Set or clear an image rating. Used by: Pager. */
export const ImageUpdateRating = `mutation ImageUpdateRating($id: ID!, $rating100: Int) {
  imageUpdate(input: {id: $id, rating100: $rating100}) {
    id
    rating100
  }
}`;
export interface ImageUpdateRatingVariables {
  id: string;
  rating100?: number | null;
}
export type ImageUpdateRatingResult = {
  imageUpdate: {
    id: string;
    rating100: number | null
  } | null
};

/** Add one O to an image. Used by: Pager. */
export const ImageIncrementO = `mutation ImageIncrementO($id: ID!) {
  imageIncrementO(id: $id)
}`;
export interface ImageIncrementOVariables {
  id: string;
}
export type ImageIncrementOResult = {
  imageIncrementO: number
};

/** Take one O off an image. Used by: Pager. */
export const ImageDecrementO = `mutation ImageDecrementO($id: ID!) {
  imageDecrementO(id: $id)
}`;
export interface ImageDecrementOVariables {
  id: string;
}
export type ImageDecrementOResult = {
  imageDecrementO: number
};

/** Reset an image O count. Used by: Pager. */
export const ImageResetO = `mutation ImageResetO($id: ID!) {
  imageResetO(id: $id)
}`;
export interface ImageResetOVariables {
  id: string;
}
export type ImageResetOResult = {
  imageResetO: number
};

/** Replace the tags of an image (imageUpdate tag_ids); returns them as stored. Used by: Pager. */
export const ImageUpdateTags = `mutation ImageUpdateTags($id: ID!, $tag_ids: [ID!]) {
  imageUpdate(input: {id: $id, tag_ids: $tag_ids}) {
    id
    tags {
      id
      name
    }
  }
}`;
export interface ImageUpdateTagsVariables {
  id: string;
  tag_ids?: Array<string> | null;
}
export type ImageUpdateTagsResult = {
  imageUpdate: {
    id: string;
    tags: Array<{
      id: string;
      name: string
    }>
  } | null
};

/** Replace the performers of an image (imageUpdate performer_ids); returns them as stored. Used by: Pager. */
export const ImageUpdatePerformers = `mutation ImageUpdatePerformers($id: ID!, $performer_ids: [ID!]) {
  imageUpdate(input: {id: $id, performer_ids: $performer_ids}) {
    id
    performers {
      id
      name
    }
  }
}`;
export interface ImageUpdatePerformersVariables {
  id: string;
  performer_ids?: Array<string> | null;
}
export type ImageUpdatePerformersResult = {
  imageUpdate: {
    id: string;
    performers: Array<{
      id: string;
      name: string
    }>
  } | null
};

/** Performer cards (Home rows). Used by: Home. */
export const FindPerformersCards = `query FindPerformersCards($filter: FindFilterType, $performer_filter: PerformerFilterType, $ids: [ID!]) {
  findPerformers(filter: $filter, performer_filter: $performer_filter, ids: $ids) {
    performers {
      ...PerformerCard
    }
  }
}
${PerformerCardFragment}`;
export interface FindPerformersCardsVariables {
  filter?: FindFilterType | null;
  performer_filter?: PerformerFilterType | null;
  ids?: Array<string> | null;
}
export type FindPerformersCardsResult = {
  findPerformers: {
    performers: Array<PerformerCardFields>
  }
};

/** Count of a performer query. Used by: Home. */
export const CountPerformers = `query CountPerformers($filter: FindFilterType, $performer_filter: PerformerFilterType, $ids: [ID!]) {
  findPerformers(filter: $filter, performer_filter: $performer_filter, ids: $ids) {
    count
  }
}`;
export interface CountPerformersVariables {
  filter?: FindFilterType | null;
  performer_filter?: PerformerFilterType | null;
  ids?: Array<string> | null;
}
export type CountPerformersResult = {
  findPerformers: {
    count: number
  }
};

/** Studio cards. Used by: Home. */
export const FindStudiosCards = `query FindStudiosCards($filter: FindFilterType, $studio_filter: StudioFilterType, $ids: [ID!]) {
  findStudios(filter: $filter, studio_filter: $studio_filter, ids: $ids) {
    studios {
      ...StudioCard
    }
  }
}
${StudioCardFragment}`;
export interface FindStudiosCardsVariables {
  filter?: FindFilterType | null;
  studio_filter?: StudioFilterType | null;
  ids?: Array<string> | null;
}
export type FindStudiosCardsResult = {
  findStudios: {
    studios: Array<StudioCardFields>
  }
};

/** Count of a studio query. Used by: Home. */
export const CountStudios = `query CountStudios($filter: FindFilterType, $studio_filter: StudioFilterType, $ids: [ID!]) {
  findStudios(filter: $filter, studio_filter: $studio_filter, ids: $ids) {
    count
  }
}`;
export interface CountStudiosVariables {
  filter?: FindFilterType | null;
  studio_filter?: StudioFilterType | null;
  ids?: Array<string> | null;
}
export type CountStudiosResult = {
  findStudios: {
    count: number
  }
};

/** Tag cards. Used by: Home. */
export const FindTagsCards = `query FindTagsCards($filter: FindFilterType, $tag_filter: TagFilterType, $ids: [ID!]) {
  findTags(filter: $filter, tag_filter: $tag_filter, ids: $ids) {
    tags {
      ...TagCard
    }
  }
}
${TagCardFragment}
${TagRefFragment}`;
export interface FindTagsCardsVariables {
  filter?: FindFilterType | null;
  tag_filter?: TagFilterType | null;
  ids?: Array<string> | null;
}
export type FindTagsCardsResult = {
  findTags: {
    tags: Array<TagCardFields>
  }
};

/** Count of a tag query. Used by: Home. */
export const CountTags = `query CountTags($filter: FindFilterType, $tag_filter: TagFilterType, $ids: [ID!]) {
  findTags(filter: $filter, tag_filter: $tag_filter, ids: $ids) {
    count
  }
}`;
export interface CountTagsVariables {
  filter?: FindFilterType | null;
  tag_filter?: TagFilterType | null;
  ids?: Array<string> | null;
}
export type CountTagsResult = {
  findTags: {
    count: number
  }
};

/** Group cards. Used by: Home. */
export const FindGroupsCards = `query FindGroupsCards($filter: FindFilterType, $group_filter: GroupFilterType, $ids: [ID!]) {
  findGroups(filter: $filter, group_filter: $group_filter, ids: $ids) {
    groups {
      ...GroupCard
    }
  }
}
${GroupCardFragment}
${StudioRefFragment}`;
export interface FindGroupsCardsVariables {
  filter?: FindFilterType | null;
  group_filter?: GroupFilterType | null;
  ids?: Array<string> | null;
}
export type FindGroupsCardsResult = {
  findGroups: {
    groups: Array<GroupCardFields>
  }
};

/** Count of a group query. Used by: Home. */
export const CountGroups = `query CountGroups($filter: FindFilterType, $group_filter: GroupFilterType, $ids: [ID!]) {
  findGroups(filter: $filter, group_filter: $group_filter, ids: $ids) {
    count
  }
}`;
export interface CountGroupsVariables {
  filter?: FindFilterType | null;
  group_filter?: GroupFilterType | null;
  ids?: Array<string> | null;
}
export type CountGroupsResult = {
  findGroups: {
    count: number
  }
};

/** Scene marker cards. Used by: Home. */
export const FindSceneMarkersCards = `query FindSceneMarkersCards($filter: FindFilterType, $scene_marker_filter: SceneMarkerFilterType, $ids: [ID!]) {
  findSceneMarkers(
    filter: $filter
    scene_marker_filter: $scene_marker_filter
    ids: $ids
  ) {
    scene_markers {
      ...SceneMarkerCard
    }
  }
}
${SceneMarkerCardFragment}`;
export interface FindSceneMarkersCardsVariables {
  filter?: FindFilterType | null;
  scene_marker_filter?: SceneMarkerFilterType | null;
  ids?: Array<string> | null;
}
export type FindSceneMarkersCardsResult = {
  findSceneMarkers: {
    scene_markers: Array<SceneMarkerCardFields>
  }
};

/** Count of a scene marker query. Used by: not built: scope correction 1 item 10. */
export const CountSceneMarkers = `query CountSceneMarkers($filter: FindFilterType, $scene_marker_filter: SceneMarkerFilterType, $ids: [ID!]) {
  findSceneMarkers(
    filter: $filter
    scene_marker_filter: $scene_marker_filter
    ids: $ids
  ) {
    count
  }
}`;
export interface CountSceneMarkersVariables {
  filter?: FindFilterType | null;
  scene_marker_filter?: SceneMarkerFilterType | null;
  ids?: Array<string> | null;
}
export type CountSceneMarkersResult = {
  findSceneMarkers: {
    count: number
  }
};

/** Performer id, name, image only (Reels and Feed filter pickers). Used by: Reels, Feed. */
export const FindPerformerNames = `query FindPerformerNames($filter: FindFilterType, $performer_filter: PerformerFilterType) {
  findPerformers(filter: $filter, performer_filter: $performer_filter) {
    count
    performers {
      id
      name
      image_path
    }
  }
}`;
export interface FindPerformerNamesVariables {
  filter?: FindFilterType | null;
  performer_filter?: PerformerFilterType | null;
}
export type FindPerformerNamesResult = {
  findPerformers: {
    count: number;
    performers: Array<{
      id: string;
      name: string;
      image_path: string | null
    }>
  }
};

/** Same plus scene_count (the app sends the same operation name with the extra field). Used by: Reels. */
export const FindPerformerNamesWithSceneCounts = `query FindPerformerNamesWithSceneCounts($filter: FindFilterType, $performer_filter: PerformerFilterType) {
  findPerformers(filter: $filter, performer_filter: $performer_filter) {
    count
    performers {
      id
      name
      image_path
      scene_count
    }
  }
}`;
export interface FindPerformerNamesWithSceneCountsVariables {
  filter?: FindFilterType | null;
  performer_filter?: PerformerFilterType | null;
}
export type FindPerformerNamesWithSceneCountsResult = {
  findPerformers: {
    count: number;
    performers: Array<{
      id: string;
      name: string;
      image_path: string | null;
      scene_count: number
    }>
  }
};

/** Studio id, name, image only. Used by: Reels, Feed. */
export const FindStudioNames = `query FindStudioNames($filter: FindFilterType, $studio_filter: StudioFilterType) {
  findStudios(filter: $filter, studio_filter: $studio_filter) {
    count
    studios {
      id
      name
      image_path
    }
  }
}`;
export interface FindStudioNamesVariables {
  filter?: FindFilterType | null;
  studio_filter?: StudioFilterType | null;
}
export type FindStudioNamesResult = {
  findStudios: {
    count: number;
    studios: Array<{
      id: string;
      name: string;
      image_path: string | null
    }>
  }
};

/** Same plus scene_count. Used by: Reels. */
export const FindStudioNamesWithSceneCounts = `query FindStudioNamesWithSceneCounts($filter: FindFilterType, $studio_filter: StudioFilterType) {
  findStudios(filter: $filter, studio_filter: $studio_filter) {
    count
    studios {
      id
      name
      image_path
      scene_count
    }
  }
}`;
export interface FindStudioNamesWithSceneCountsVariables {
  filter?: FindFilterType | null;
  studio_filter?: StudioFilterType | null;
}
export type FindStudioNamesWithSceneCountsResult = {
  findStudios: {
    count: number;
    studios: Array<{
      id: string;
      name: string;
      image_path: string | null;
      scene_count: number
    }>
  }
};

/** Tag id, name, image only. Used by: Reels, Feed. */
export const FindTagNames = `query FindTagNames($filter: FindFilterType, $tag_filter: TagFilterType) {
  findTags(filter: $filter, tag_filter: $tag_filter) {
    count
    tags {
      id
      name
      image_path
    }
  }
}`;
export interface FindTagNamesVariables {
  filter?: FindFilterType | null;
  tag_filter?: TagFilterType | null;
}
export type FindTagNamesResult = {
  findTags: {
    count: number;
    tags: Array<{
      id: string;
      name: string;
      image_path: string | null
    }>
  }
};

/** Same plus scene_count. Used by: Reels. */
export const FindTagNamesWithSceneCounts = `query FindTagNamesWithSceneCounts($filter: FindFilterType, $tag_filter: TagFilterType) {
  findTags(filter: $filter, tag_filter: $tag_filter) {
    count
    tags {
      id
      name
      image_path
      scene_count
    }
  }
}`;
export interface FindTagNamesWithSceneCountsVariables {
  filter?: FindFilterType | null;
  tag_filter?: TagFilterType | null;
}
export type FindTagNamesWithSceneCountsResult = {
  findTags: {
    count: number;
    tags: Array<{
      id: string;
      name: string;
      image_path: string | null;
      scene_count: number
    }>
  }
};

/** Group id, name, front image only. Used by: Reels, Feed. */
export const FindGroupNames = `query FindGroupNames($filter: FindFilterType, $group_filter: GroupFilterType) {
  findGroups(filter: $filter, group_filter: $group_filter) {
    count
    groups {
      id
      name
      front_image_path
    }
  }
}`;
export interface FindGroupNamesVariables {
  filter?: FindFilterType | null;
  group_filter?: GroupFilterType | null;
}
export type FindGroupNamesResult = {
  findGroups: {
    count: number;
    groups: Array<{
      id: string;
      name: string;
      front_image_path: string | null
    }>
  }
};

/** Same plus scene_count. Used by: Reels. */
export const FindGroupNamesWithSceneCounts = `query FindGroupNamesWithSceneCounts($filter: FindFilterType, $group_filter: GroupFilterType) {
  findGroups(filter: $filter, group_filter: $group_filter) {
    count
    groups {
      id
      name
      front_image_path
      scene_count
    }
  }
}`;
export interface FindGroupNamesWithSceneCountsVariables {
  filter?: FindFilterType | null;
  group_filter?: GroupFilterType | null;
}
export type FindGroupNamesWithSceneCountsResult = {
  findGroups: {
    count: number;
    groups: Array<{
      id: string;
      name: string;
      front_image_path: string | null;
      scene_count: number
    }>
  }
};

/** Ids of favorite performers (For you favorites). Used by: ForYou. */
export const FindFavoritePerformerIds = `query FindFavoritePerformerIds($filter: FindFilterType, $performer_filter: PerformerFilterType) {
  findPerformers(filter: $filter, performer_filter: $performer_filter) {
    performers {
      id
    }
  }
}`;
export interface FindFavoritePerformerIdsVariables {
  filter?: FindFilterType | null;
  performer_filter?: PerformerFilterType | null;
}
export type FindFavoritePerformerIdsResult = {
  findPerformers: {
    performers: Array<{
      id: string
    }>
  }
};

/** Ids of favorite studios (filter field favorite). Used by: ForYou. */
export const FindFavoriteStudioIds = `query FindFavoriteStudioIds($filter: FindFilterType, $studio_filter: StudioFilterType) {
  findStudios(filter: $filter, studio_filter: $studio_filter) {
    studios {
      id
    }
  }
}`;
export interface FindFavoriteStudioIdsVariables {
  filter?: FindFilterType | null;
  studio_filter?: StudioFilterType | null;
}
export type FindFavoriteStudioIdsResult = {
  findStudios: {
    studios: Array<{
      id: string
    }>
  }
};

/** Ids of favorite tags (filter field favorite). Used by: ForYou. */
export const FindFavoriteTagIds = `query FindFavoriteTagIds($filter: FindFilterType, $tag_filter: TagFilterType) {
  findTags(filter: $filter, tag_filter: $tag_filter) {
    tags {
      id
    }
  }
}`;
export interface FindFavoriteTagIdsVariables {
  filter?: FindFilterType | null;
  tag_filter?: TagFilterType | null;
}
export type FindFavoriteTagIdsResult = {
  findTags: {
    tags: Array<{
      id: string
    }>
  }
};

/** Set or clear a performer favorite. Used by: Reels (info overlay), ForYou. */
export const PerformerUpdateFavorite = `mutation PerformerUpdateFavorite($id: ID!, $favorite: Boolean!) {
  performerUpdate(input: {id: $id, favorite: $favorite}) {
    id
    favorite
  }
}`;
export interface PerformerUpdateFavoriteVariables {
  id: string;
  favorite: boolean;
}
export type PerformerUpdateFavoriteResult = {
  performerUpdate: {
    id: string;
    favorite: boolean
  } | null
};

/** Set or clear a studio favorite. Used by: Reels (info overlay), ForYou. */
export const StudioUpdateFavorite = `mutation StudioUpdateFavorite($id: ID!, $favorite: Boolean!) {
  studioUpdate(input: {id: $id, favorite: $favorite}) {
    id
    favorite
  }
}`;
export interface StudioUpdateFavoriteVariables {
  id: string;
  favorite: boolean;
}
export type StudioUpdateFavoriteResult = {
  studioUpdate: {
    id: string;
    favorite: boolean
  } | null
};

/** Set or clear a tag favorite. Used by: Reels (info overlay), ForYou. */
export const TagUpdateFavorite = `mutation TagUpdateFavorite($id: ID!, $favorite: Boolean!) {
  tagUpdate(input: {id: $id, favorite: $favorite}) {
    id
    favorite
  }
}`;
export interface TagUpdateFavoriteVariables {
  id: string;
  favorite: boolean;
}
export type TagUpdateFavoriteResult = {
  tagUpdate: {
    id: string;
    favorite: boolean
  } | null
};

/** Set or clear a performer rating (card menu). Used by: Home (card menu). */
export const PerformerUpdateRating = `mutation PerformerUpdateRating($id: ID!, $rating100: Int) {
  performerUpdate(input: {id: $id, rating100: $rating100}) {
    id
    rating100
  }
}`;
export interface PerformerUpdateRatingVariables {
  id: string;
  rating100?: number | null;
}
export type PerformerUpdateRatingResult = {
  performerUpdate: {
    id: string;
    rating100: number | null
  } | null
};

/** Set or clear a studio rating (card menu). Used by: Home (card menu). */
export const StudioUpdateRating = `mutation StudioUpdateRating($id: ID!, $rating100: Int) {
  studioUpdate(input: {id: $id, rating100: $rating100}) {
    id
    rating100
  }
}`;
export interface StudioUpdateRatingVariables {
  id: string;
  rating100?: number | null;
}
export type StudioUpdateRatingResult = {
  studioUpdate: {
    id: string;
    rating100: number | null
  } | null
};

/** Set or clear a group rating (card menu). Used by: Home (card menu). */
export const GroupUpdateRating = `mutation GroupUpdateRating($id: ID!, $rating100: Int) {
  groupUpdate(input: {id: $id, rating100: $rating100}) {
    id
    rating100
  }
}`;
export interface GroupUpdateRatingVariables {
  id: string;
  rating100?: number | null;
}
export type GroupUpdateRatingResult = {
  groupUpdate: {
    id: string;
    rating100: number | null
  } | null
};

/** Scene rows for the Feed index: build (keyset by id), incremental (updated_at after the cursor) and by ids. Used by: Backend (index), Feed. */
export const FeedIndexScenes = `query FeedIndexScenes($filter: FindFilterType, $scene_filter: SceneFilterType, $ids: [ID!]) {
  findScenes(filter: $filter, scene_filter: $scene_filter, ids: $ids) {
    scenes {
      id
      title
      rating100
      play_count
      last_played_at
      created_at
      updated_at
      organized
      studio {
        id
        name
      }
      tags {
        id
      }
      performers {
        id
      }
      scene_markers {
        id
      }
      files {
        duration
        path
      }
    }
  }
}`;
export interface FeedIndexScenesVariables {
  filter?: FindFilterType | null;
  scene_filter?: SceneFilterType | null;
  ids?: Array<string> | null;
}
export type FeedIndexScenesResult = {
  findScenes: {
    scenes: Array<{
      id: string;
      title: string | null;
      rating100: number | null;
      play_count: number | null;
      last_played_at: string | null;
      created_at: string;
      updated_at: string;
      organized: boolean;
      studio: {
        id: string;
        name: string
      } | null;
      tags: Array<{
        id: string
      }>;
      performers: Array<{
        id: string
      }>;
      scene_markers: Array<{
        id: string
      }>;
      files: Array<{
        duration: number;
        path: string
      }>
    }>
  }
};

/** Gallery rows for the Feed index (same three modes). Used by: Backend (index), Feed. */
export const FeedIndexGalleries = `query FeedIndexGalleries($filter: FindFilterType, $gallery_filter: GalleryFilterType, $ids: [ID!]) {
  findGalleries(filter: $filter, gallery_filter: $gallery_filter, ids: $ids) {
    galleries {
      id
      title
      rating100
      created_at
      updated_at
      organized
      image_count
      studio {
        id
        name
      }
      tags {
        id
      }
      performers {
        id
      }
      folder {
        path
      }
    }
  }
}`;
export interface FeedIndexGalleriesVariables {
  filter?: FindFilterType | null;
  gallery_filter?: GalleryFilterType | null;
  ids?: Array<string> | null;
}
export type FeedIndexGalleriesResult = {
  findGalleries: {
    galleries: Array<{
      id: string;
      title: string | null;
      rating100: number | null;
      created_at: string;
      updated_at: string;
      organized: boolean;
      image_count: number;
      studio: {
        id: string;
        name: string
      } | null;
      tags: Array<{
        id: string
      }>;
      performers: Array<{
        id: string
      }>;
      folder: {
        path: string
      } | null
    }>
  }
};

/** Newest updated_at of a scene and a gallery: the cursor anchor before a build. Used by: Backend (index). */
export const FeedMaxUpdated = `query FeedMaxUpdated {
  findScenes(filter: {per_page: 1, sort: "updated_at", direction: DESC}) {
    scenes {
      updated_at
    }
  }
  findGalleries(filter: {per_page: 1, sort: "updated_at", direction: DESC}) {
    galleries {
      updated_at
    }
  }
}`;
export type FeedMaxUpdatedVariables = Record<string, never>;
export type FeedMaxUpdatedResult = {
  findScenes: {
    scenes: Array<{
      updated_at: string
    }>
  };
  findGalleries: {
    galleries: Array<{
      updated_at: string
    }>
  }
};

/** Scene ids only (deep verify; check which ids still exist). Used by: Backend (index), Feed. */
export const FeedSceneIds = `query FeedSceneIds($filter: FindFilterType, $scene_filter: SceneFilterType, $ids: [ID!]) {
  findScenes(filter: $filter, scene_filter: $scene_filter, ids: $ids) {
    scenes {
      id
    }
  }
}`;
export interface FeedSceneIdsVariables {
  filter?: FindFilterType | null;
  scene_filter?: SceneFilterType | null;
  ids?: Array<string> | null;
}
export type FeedSceneIdsResult = {
  findScenes: {
    scenes: Array<{
      id: string
    }>
  }
};

/** Gallery ids only. Used by: Backend (index), Feed. */
export const FeedGalleryIds = `query FeedGalleryIds($filter: FindFilterType, $gallery_filter: GalleryFilterType, $ids: [ID!]) {
  findGalleries(filter: $filter, gallery_filter: $gallery_filter, ids: $ids) {
    galleries {
      id
    }
  }
}`;
export interface FeedGalleryIdsVariables {
  filter?: FindFilterType | null;
  gallery_filter?: GalleryFilterType | null;
  ids?: Array<string> | null;
}
export type FeedGalleryIdsResult = {
  findGalleries: {
    galleries: Array<{
      id: string
    }>
  }
};

/** Tag id and name sweep for the index names (page or changed-after). Used by: Backend (index). */
export const FeedTagNames = `query FeedTagNames($filter: FindFilterType, $tag_filter: TagFilterType) {
  findTags(filter: $filter, tag_filter: $tag_filter) {
    tags {
      id
      name
    }
  }
}`;
export interface FeedTagNamesVariables {
  filter?: FindFilterType | null;
  tag_filter?: TagFilterType | null;
}
export type FeedTagNamesResult = {
  findTags: {
    tags: Array<{
      id: string;
      name: string
    }>
  }
};

/** Performer id and name sweep for the index names. Used by: Backend (index). */
export const FeedPerformerNames = `query FeedPerformerNames($filter: FindFilterType, $performer_filter: PerformerFilterType) {
  findPerformers(filter: $filter, performer_filter: $performer_filter) {
    performers {
      id
      name
    }
  }
}`;
export interface FeedPerformerNamesVariables {
  filter?: FindFilterType | null;
  performer_filter?: PerformerFilterType | null;
}
export type FeedPerformerNamesResult = {
  findPerformers: {
    performers: Array<{
      id: string;
      name: string
    }>
  }
};

/** Play count and last played of scenes (catch-up by id, and recent plays page). Used by: Backend (index), ForYou. */
export const FeedScenePlays = `query FeedScenePlays($filter: FindFilterType, $scene_filter: SceneFilterType) {
  findScenes(filter: $filter, scene_filter: $scene_filter) {
    count
    scenes {
      id
      play_count
      last_played_at
    }
  }
}`;
export interface FeedScenePlaysVariables {
  filter?: FindFilterType | null;
  scene_filter?: SceneFilterType | null;
}
export type FeedScenePlaysResult = {
  findScenes: {
    count: number;
    scenes: Array<{
      id: string;
      play_count: number | null;
      last_played_at: string | null
    }>
  }
};

/** Start a plugin task as a job that survives a closed tab; returns the job id (long backend work: build, incremental, verify). Used by: Backend (Feed, ForYou start). */
export const RunPluginTask = `mutation RunPluginTask($plugin_id: ID!, $description: String, $args_map: Map) {
  runPluginTask(
    plugin_id: $plugin_id
    description: $description
    args_map: $args_map
  )
}`;
export interface RunPluginTaskVariables {
  plugin_id: string;
  description?: string | null;
  args_map?: Record<string, unknown> | null;
}
export type RunPluginTaskResult = {
  runPluginTask: string
};

/** Read one job: status, progress, error (the add-on names it FeedFindJob and selects id, status, error). Used by: Backend (Feed, ForYou start). */
export const FindJob = `query FindJob($input: FindJobInput!) {
  findJob(input: $input) {
    id
    status
    description
    progress
    error
  }
}`;
export interface FindJobVariables {
  input: FindJobInput;
}
export type FindJobResult = {
  findJob: {
    id: string;
    status: ('READY' | 'RUNNING' | 'FINISHED' | 'STOPPING' | 'CANCELLED' | 'FAILED');
    description: string;
    progress: number | null;
    error: string | null
  } | null
};

/** List queued and running jobs (a second tab finds the running build by its description; the add-on names it FeedJobQueue). Used by: Backend (Feed, ForYou start). */
export const JobQueue = `query JobQueue {
  jobQueue {
    id
    status
    description
    progress
  }
}`;
export type JobQueueVariables = Record<string, never>;
export type JobQueueResult = {
  jobQueue: Array<{
    id: string;
    status: ('READY' | 'RUNNING' | 'FINISHED' | 'STOPPING' | 'CANCELLED' | 'FAILED');
    description: string;
    progress: number | null
  }> | null
};

/** List loaded plugins (is the plugin enabled). Used by: Shell. */
export const Plugins = `query Plugins {
  plugins {
    id
    name
    enabled
    version
  }
}`;
export type PluginsVariables = Record<string, never>;
export type PluginsResult = {
  plugins: Array<{
    id: string;
    name: string;
    enabled: boolean;
    version: string | null
  }> | null
};

/** Read the settings map of plugins (configuration.plugins): the theme choice and its two switches, written by Stash own Settings > Plugins page, are read with it; the fallback store (BACKEND-CONTRACT 6.6) also reads it. Used by: Shell (theme settings, scope correction 1 item 3); fallback store. */
export const PluginConfiguration = `query PluginConfiguration($include: [ID!]) {
  configuration {
    plugins(include: $include)
  }
}`;
export interface PluginConfigurationVariables {
  include?: Array<string> | null;
}
export type PluginConfigurationResult = {
  configuration: {
    plugins: Record<string, Record<string, unknown>>
  }
};

/** [FALLBACK-ONLY: under an open owner decision; may be removed; do not build] Write the whole settings map of one plugin (replaces it); only the fallback store (BACKEND-CONTRACT 6.6) writes it. Used by: Backend fallback store only. */
export const ConfigurePlugin = `mutation ConfigurePlugin($plugin_id: ID!, $input: Map!) {
  configurePlugin(plugin_id: $plugin_id, input: $input)
}`;
export interface ConfigurePluginVariables {
  plugin_id: string;
  input: Record<string, unknown>;
}
export type ConfigurePluginResult = {
  configurePlugin: Record<string, unknown>
};

/** Call the plugin backend operation (candidate pages, play sync, user store). Used by: Feed, ForYou, Backend. */
export const RunPluginOperation = `mutation RunPluginOperation($plugin_id: ID!, $args: Map) {
  runPluginOperation(plugin_id: $plugin_id, args: $args)
}`;
export interface RunPluginOperationVariables {
  plugin_id: string;
  args?: Record<string, unknown> | null;
}
export type RunPluginOperationResult = {
  runPluginOperation: unknown | null
};

/**
 * First images of up to 16 galleries in one request (app: FeedRepository.galleryImageBatch). Aliases g0..g(n-1); variables f<i> (FindFilterType)
 * and i<i> (ImageFilterType, galleries INCLUDES [id]). Build the document with the n actually needed (1..16).
 */
export function buildFeedGalleryImagesBatch(n: number): string {
  if (!Number.isInteger(n) || n < 1 || n > FEED_GALLERY_IMAGES_BATCH_MAX) throw new RangeError('n must be 1..' + FEED_GALLERY_IMAGES_BATCH_MAX);
  const decl: string[] = [];
  const sel: string[] = [];
  for (let i = 0; i < n; i++) {
    decl.push('$f' + i + ': FindFilterType, $i' + i + ': ImageFilterType');
    sel.push('g' + i + ': findImages(filter: $f' + i + ', image_filter: $i' + i + ') { images { ...ImageCard } }');
  }
  return 'query FeedGalleryImagesBatch(' + decl.join(', ') + ') { ' + sel.join(' ') + ' }\n' + ImageCardFragment + '\n' + StudioRefFragment;
}
export const FEED_GALLERY_IMAGES_BATCH_MAX = 16;
/** Variables of FeedGalleryImagesBatch for n galleries: f<i>, i<i>. */
export type FeedGalleryImagesBatchVariables = Record<string, FindFilterType | ImageFilterType>;


/**
 * The same read as GalleryCoverImages for 2..16 galleries in one request (app: gallery_cover_batch.dart:54-113, galleryCoverBatchSource;
 * batch size 16 = galleryCoverBatchSize; one gallery uses GalleryCoverImages). Aliases g0..g(n-1), variables g<i>: ID!. Used by Home.
 */
export const GALLERY_COVER_IMAGES_BATCH_MAX = 16;
export function buildGalleryCoverImagesBatch(n: number): string {
  if (!Number.isInteger(n) || n < 1 || n > GALLERY_COVER_IMAGES_BATCH_MAX) throw new RangeError('n must be 1..' + GALLERY_COVER_IMAGES_BATCH_MAX);
  const decl: string[] = [];
  const sel: string[] = [];
  for (let i = 0; i < n; i++) {
    decl.push('$g' + i + ': ID!');
    sel.push('g' + i + ': findImages(filter: {per_page: 8, sort: "path", direction: ASC}, image_filter: {galleries: {value: [$g' + i + '], modifier: INCLUDES}}) { images { id paths { thumbnail } visual_files { __typename ... on ImageFile { width height } ... on VideoFile { width height } } } }');
  }
  return 'query GalleryCoverImagesBatch(' + decl.join(', ') + ') { ' + sel.join(' ') + ' }';
}
/** Variables of GalleryCoverImagesBatch: g0..g(n-1), gallery ids as strings. */
export type GalleryCoverImagesBatchVariables = Record<string, string>;
export type GalleryCoverImagesBatchResult = Record<string, { images: GalleryCoverImagesResult['findImages']['images'] } | null>;

/**
 * Introspection of the server schema: the input of the adaptation rule (app: data/graphql/schema_snapshot.dart:235, ChampSchemaProbe).
 * About 200-300 KB of JSON; run once per server version and build hash and keep the answer (see ref/DATA-CONTRACT.md, "Adapting a
 * document to the server's version"). Owner: data layer piece D-01.
 */
export const SchemaProbe = `query SchemaProbe {
  __schema {
    queryType { name }
    mutationType { name }
    subscriptionType { name }
    types {
      kind
      name
      fields(includeDeprecated: true) { name args { name } type { ...TypeRef } }
      inputFields { name type { ...TypeRef } }
      interfaces { name }
    }
  }
}

fragment TypeRef on __Type {
  name
  ofType { name ofType { name ofType { name ofType { name } } } }
}`;
export interface SchemaProbeTypeRef { name: string | null; ofType: SchemaProbeTypeRef | null }
export interface SchemaProbeType {
  kind: 'SCALAR' | 'OBJECT' | 'INTERFACE' | 'UNION' | 'ENUM' | 'INPUT_OBJECT' | 'LIST' | 'NON_NULL';
  name: string | null;
  fields: Array<{ name: string; args: Array<{ name: string }>; type: SchemaProbeTypeRef }> | null;
  inputFields: Array<{ name: string; type: SchemaProbeTypeRef }> | null;
  interfaces: Array<{ name: string }> | null;
}
export type SchemaProbeVariables = Record<string, never>;
export interface SchemaProbeResult {
  __schema: {
    queryType: { name: string };
    mutationType: { name: string } | null;
    subscriptionType: { name: string } | null;
    types: Array<SchemaProbeType>;
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Adapting a document to the server's version (rule in ref/DATA-CONTRACT.md; owner: data layer piece D-01)
// ---------------------------------------------------------------------------------------------------------------------

/** A selection the 0.31.1 schema has and another supported version lacks. Result fields of this kind are typed optional (`key?: T`). */
export interface VersionDependentField { readonly field: string; readonly path: string; readonly absentIn: ReadonlyArray<'0.30.0' | '0.32.0'> }

/** Selections version-dependent per fragment and per operation (operations include those of their fragments). absentIn: the schema of that version lacks the field. path: the response path where a removed field is put back (list elements written `[]`, aliases resolved); for a fragment the path is relative to each place the fragment is spread; for an operation it is absolute. */
export const VERSION_DEPENDENT_FIELDS: Readonly<Record<string, ReadonlyArray<VersionDependentField>>> = {
  Configuration: [{ field: 'ConfigInterfaceResult.disableCustomizations', path: 'configuration.interface.disableCustomizations', absentIn: ['0.30.0'] }],
  FindGalleryDetail: [{ field: 'Gallery.custom_fields', path: 'findGallery.custom_fields', absentIn: ['0.30.0'] }],
  FindImageDetail: [{ field: 'Image.custom_fields', path: 'findImage.custom_fields', absentIn: ['0.30.0'] }],
  FindSceneDetail: [{ field: 'Scene.custom_fields', path: 'findScene.custom_fields', absentIn: ['0.30.0'] }],
  FindStudiosCards: [{ field: 'Studio.organized', path: 'findStudios.studios[].organized', absentIn: ['0.30.0'] }],
  GalleryDetail: [{ field: 'Gallery.custom_fields', path: 'custom_fields', absentIn: ['0.30.0'] }],
  ImageDetail: [{ field: 'Image.custom_fields', path: 'custom_fields', absentIn: ['0.30.0'] }],
  SceneDetail: [{ field: 'Scene.custom_fields', path: 'custom_fields', absentIn: ['0.30.0'] }],
  StudioCard: [{ field: 'Studio.organized', path: 'organized', absentIn: ['0.30.0'] }],
};

/**
 * Value put back for a pruned field the result type declares non-null, keyed by field name (app: data/graphql/schema_compat.dart,
 * _nonNullDefaults; the app's sprite-setting entries are left out, no screen of this contract reads them). A pruned field that is not
 * listed comes back as null. Fresh copies of the containers must be used on every fill.
 */
export const COMPAT_FILL_DEFAULTS: Readonly<Record<string, unknown>> = {
  custom_fields: {},
  organized: false,
  o_counter: 0,
  performer_count: 0,
  stash_ids: [],
  urls: [],
};

/** Root field of a list read -> entity name used by the sort fallback (app: schema_compat_link.dart, _findFieldEntity). */
export const FIND_FIELD_ENTITY: Readonly<Record<string, string>> = {
  findScenes: 'scene', findImages: 'image', findGalleries: 'gallery', findPerformers: 'performer',
  findStudios: 'studio', findTags: 'tag', findGroups: 'group', findSceneMarkers: 'sceneMarker',
};

/** Sort key sent in place of a key the server refused, per entity (app: SortCatalog.defaults); the direction and a random seed are kept. */
export const FALLBACK_SORT_KEYS: Readonly<Record<string, string>> = {
  scene: 'date', image: 'path', gallery: 'path', performer: 'name', studio: 'name', tag: 'name', group: 'name', sceneMarker: 'title',
};

/** The server's refusal of a sort key: an error message "invalid sort: KEY" on a find root field (the key `random_<seed>` is recorded as `random`). */
export const INVALID_SORT_PATTERN = /invalid sort:\s*(\S+)/;

// ---------------------------------------------------------------------------------------------------------------------
// Playlists / Watch later (D104 of the app: a playlist is a sub-group of the root group "Playlists", tagged "Playlist").
// Texts are those of StashTV-Flutter/graphql/operations/entities/playlists.graphql (names kept) plus PlaylistScenes (the
// plugin's card read of one playlist, with the count) and EditDestroyGroup (edit.graphql). Used by: src/playlists/.
// ---------------------------------------------------------------------------------------------------------------------

/** Fragment PlaylistGroupRow on Group. */
export const PlaylistGroupRowFragment = `fragment PlaylistGroupRow on Group {
  id
  name
  synopsis
  scene_count
  tags {
    id
  }
  containing_groups {
    description
    group {
      id
    }
  }
}`;
export type PlaylistGroupRowFields = {
  id: string;
  name: string;
  synopsis: string | null;
  scene_count: number;
  tags: Array<{ id: string }>;
  containing_groups: Array<{ description: string | null; group: { id: string } }>
};

/** Fragment PlaylistSceneLinks on Scene. */
export const PlaylistSceneLinksFragment = `fragment PlaylistSceneLinks on Scene {
  id
  groups {
    scene_index
    group {
      id
    }
  }
}`;
export type PlaylistSceneLinksFields = {
  id: string;
  groups: Array<{ scene_index: number | null; group: { id: string } }>
};

/** The playlist tag by ids (a remembered one) or by a name filter; the description is the marker. Used by: Playlists. */
export const PlaylistFindTags = `query PlaylistFindTags($tag_filter: TagFilterType, $ids: [ID!]) {
  findTags(tag_filter: $tag_filter, ids: $ids, filter: {per_page: 20, sort: "id", direction: ASC}) {
    tags {
      id
      name
      description
    }
  }
}`;
export interface PlaylistFindTagsVariables {
  tag_filter?: TagFilterType | null;
  ids?: Array<string> | null;
}
export type PlaylistFindTagsResult = {
  findTags: {
    tags: Array<{ id: string; name: string; description: string | null }>
  }
};

/** Groups by filter or ids, lowest id first (root and playlist discovery). Used by: Playlists. */
export const PlaylistFindGroups = `query PlaylistFindGroups($group_filter: GroupFilterType, $ids: [ID!], $per_page: Int) {
  findGroups(group_filter: $group_filter, ids: $ids, filter: {per_page: $per_page, sort: "id", direction: ASC}) {
    groups {
      ...PlaylistGroupRow
    }
  }
}
${PlaylistGroupRowFragment}`;
export interface PlaylistFindGroupsVariables {
  group_filter?: GroupFilterType | null;
  ids?: Array<string> | null;
  per_page?: number | null;
}
export type PlaylistFindGroupsResult = {
  findGroups: {
    groups: Array<PlaylistGroupRowFields>
  }
};

/** The root group with its playlists in the root's own order. Used by: Playlists. */
export const PlaylistRoot = `query PlaylistRoot($id: ID!) {
  findGroup(id: $id) {
    ...PlaylistGroupRow
    sub_groups {
      description
      group {
        ...PlaylistGroupRow
      }
    }
  }
}
${PlaylistGroupRowFragment}`;
export interface PlaylistRootVariables {
  id: string;
}
export type PlaylistRootResult = {
  findGroup: (PlaylistGroupRowFields & {
    sub_groups: Array<{ description: string | null; group: PlaylistGroupRowFields }>
  }) | null
};

/** The current group links of some scenes (a save writes the scene's whole group list). Used by: Playlists. */
export const PlaylistSceneGroups = `query PlaylistSceneGroups($ids: [ID!], $per_page: Int) {
  findScenes(ids: $ids, filter: {per_page: $per_page}) {
    scenes {
      ...PlaylistSceneLinks
    }
  }
}
${PlaylistSceneLinksFragment}`;
export interface PlaylistSceneGroupsVariables {
  ids?: Array<string> | null;
  per_page?: number | null;
}
export type PlaylistSceneGroupsResult = {
  findScenes: {
    scenes: Array<PlaylistSceneLinksFields>
  }
};

/** The scene with the highest number in a playlist (empty numbers sort last in DESC) and the playlist's size. Used by: Playlists. */
export const PlaylistLastIndex = `query PlaylistLastIndex($scene_filter: SceneFilterType) {
  findScenes(scene_filter: $scene_filter, filter: {per_page: 1, sort: "group_scene_number", direction: DESC}) {
    count
    scenes {
      ...PlaylistSceneLinks
    }
  }
}
${PlaylistSceneLinksFragment}`;
export interface PlaylistLastIndexVariables {
  scene_filter?: SceneFilterType | null;
}
export type PlaylistLastIndexResult = {
  findScenes: {
    count: number;
    scenes: Array<PlaylistSceneLinksFields>
  }
};

/** The scenes of a playlist in playlist order with their link numbers and play facts (remove watched, merge). Used by: Playlists. */
export const PlaylistWatched = `query PlaylistWatched($scene_filter: SceneFilterType, $page: Int, $per_page: Int) {
  findScenes(scene_filter: $scene_filter, filter: {page: $page, per_page: $per_page, sort: "group_scene_number", direction: ASC}) {
    count
    scenes {
      ...PlaylistSceneLinks
      play_count
      resume_time
    }
  }
}
${PlaylistSceneLinksFragment}`;
export interface PlaylistWatchedVariables {
  scene_filter?: SceneFilterType | null;
  page?: number | null;
  per_page?: number | null;
}
export type PlaylistWatchedResult = {
  findScenes: {
    count: number;
    scenes: Array<PlaylistSceneLinksFields & { play_count: number | null; resume_time: number | null }>
  }
};

/** One page of a playlist's videos as cards, with the playlist's size (the playlist page, Up next). The sort is group_scene_number or random_<seed>. Used by: Playlists. */
export const PlaylistScenes = `query PlaylistScenes($filter: FindFilterType, $scene_filter: SceneFilterType) {
  findScenes(filter: $filter, scene_filter: $scene_filter) {
    count
    scenes {
      ...SceneCard
    }
  }
}
${SceneCardFragment}
${StudioRefFragment}
${PerformerRefFragment}`;
export interface PlaylistScenesVariables {
  filter?: FindFilterType | null;
  scene_filter?: SceneFilterType | null;
}
export type PlaylistScenesResult = {
  findScenes: {
    count: number;
    scenes: Array<SceneCardFields>
  }
};

/** Create the playlist tag. Used by: Playlists. */
export const PlaylistTagCreate = `mutation PlaylistTagCreate($input: TagCreateInput!) {
  tagCreate(input: $input) {
    id
    name
  }
}`;
export interface PlaylistTagCreateVariables {
  input: { name: string; description?: string | null; ignore_auto_tag?: boolean | null };
}
export type PlaylistTagCreateResult = {
  tagCreate: {
    id: string;
    name: string
  } | null
};

/** Create the root group or a playlist (a sub-group with containing_groups). Used by: Playlists. */
export const PlaylistGroupCreate = `mutation PlaylistGroupCreate($input: GroupCreateInput!) {
  groupCreate(input: $input) {
    ...PlaylistGroupRow
  }
}
${PlaylistGroupRowFragment}`;
export interface PlaylistGroupCreateVariables {
  input: {
    name: string;
    synopsis?: string | null;
    tag_ids?: Array<string> | null;
    containing_groups?: Array<{ group_id: string; description?: string | null; order?: number | null }> | null;
  };
}
export type PlaylistGroupCreateResult = {
  groupCreate: PlaylistGroupRowFields | null
};

/** Put the Playlist tag back on a group, or link a group into the root. Used by: Playlists. */
export const PlaylistGroupUpdate = `mutation PlaylistGroupUpdate($input: GroupUpdateInput!) {
  groupUpdate(input: $input) {
    id
  }
}`;
export interface PlaylistGroupUpdateVariables {
  input: {
    id: string;
    tag_ids?: Array<string> | null;
    containing_groups?: Array<{ group_id: string; description?: string | null; order?: number | null }> | null;
  };
}
export type PlaylistGroupUpdateResult = {
  groupUpdate: {
    id: string
  } | null
};

/** One transaction for any number of scenes (add, remove, renumber): each input carries the scene's whole group list. Used by: Playlists. */
export const PlaylistScenesUpdate = `mutation PlaylistScenesUpdate($input: [SceneUpdateInput!]!) {
  scenesUpdate(input: $input) {
    id
  }
}`;
export interface PlaylistScenesUpdateVariables {
  input: Array<{ id: string; groups: Array<{ group_id: string; scene_index: number | null }> }>;
}
export type PlaylistScenesUpdateResult = {
  scenesUpdate: Array<{ id: string } | null> | null
};

/** Move sub-groups inside the root (Watch later goes first). Used by: Playlists. */
export const PlaylistReorderSubGroups = `mutation PlaylistReorderSubGroups($input: ReorderSubGroupsInput!) {
  reorderSubGroups(input: $input)
}`;
export interface PlaylistReorderSubGroupsVariables {
  input: { group_id: string; sub_group_ids: Array<string>; insert_at_id: string; insert_after?: boolean | null };
}
export type PlaylistReorderSubGroupsResult = {
  reorderSubGroups: boolean
};

/** Delete one group (a playlist). No scene or file option: the videos stay. Used by: Playlists (the guarded delete). */
export const EditDestroyGroup = `mutation EditDestroyGroup($input: GroupDestroyInput!) {
  groupDestroy(input: $input)
}`;
export interface EditDestroyGroupVariables {
  input: { id: string };
}
export type EditDestroyGroupResult = {
  groupDestroy: boolean
};

// ---------------------------------------------------------------------------------------------------------------------
// Registry: name, kind and document of every operation; typed lookup of variables and result by name
// ---------------------------------------------------------------------------------------------------------------------

export interface OperationInfo { readonly name: string; readonly kind: 'query' | 'mutation'; readonly document: string }
export const OPERATIONS = {
  Version: { name: 'Version', kind: 'query', document: Version },
  SystemStatus: { name: 'SystemStatus', kind: 'query', document: SystemStatus },
  Configuration: { name: 'Configuration', kind: 'query', document: Configuration },
  FrontPageUi: { name: 'FrontPageUi', kind: 'query', document: FrontPageUi },
  FrontPageConfigureUi: { name: 'FrontPageConfigureUi', kind: 'mutation', document: FrontPageConfigureUi },
  SettingsConfigureUiSetting: { name: 'SettingsConfigureUiSetting', kind: 'mutation', document: SettingsConfigureUiSetting },
  FindSavedFilters: { name: 'FindSavedFilters', kind: 'query', document: FindSavedFilters },
  FindSavedFilter: { name: 'FindSavedFilter', kind: 'query', document: FindSavedFilter },
  FindDefaultFilter: { name: 'FindDefaultFilter', kind: 'query', document: FindDefaultFilter },
  SaveFilter: { name: 'SaveFilter', kind: 'mutation', document: SaveFilter },
  DestroySavedFilter: { name: 'DestroySavedFilter', kind: 'mutation', document: DestroySavedFilter },
  FindScenesCards: { name: 'FindScenesCards', kind: 'query', document: FindScenesCards },
  CountScenes: { name: 'CountScenes', kind: 'query', document: CountScenes },
  FindSceneCardsByIds: { name: 'FindSceneCardsByIds', kind: 'query', document: FindSceneCardsByIds },
  FindSceneDetail: { name: 'FindSceneDetail', kind: 'query', document: FindSceneDetail },
  SceneUpdateRating: { name: 'SceneUpdateRating', kind: 'mutation', document: SceneUpdateRating },
  SceneSaveActivity: { name: 'SceneSaveActivity', kind: 'mutation', document: SceneSaveActivity },
  SceneAddPlay: { name: 'SceneAddPlay', kind: 'mutation', document: SceneAddPlay },
  SceneAddO: { name: 'SceneAddO', kind: 'mutation', document: SceneAddO },
  SceneDeleteO: { name: 'SceneDeleteO', kind: 'mutation', document: SceneDeleteO },
  SceneResetO: { name: 'SceneResetO', kind: 'mutation', document: SceneResetO },
  SceneAddOAt: { name: 'SceneAddOAt', kind: 'mutation', document: SceneAddOAt },
  FindGalleriesCards: { name: 'FindGalleriesCards', kind: 'query', document: FindGalleriesCards },
  CountGalleries: { name: 'CountGalleries', kind: 'query', document: CountGalleries },
  FindGalleryDetail: { name: 'FindGalleryDetail', kind: 'query', document: FindGalleryDetail },
  FeedGalleryCardsByIds: { name: 'FeedGalleryCardsByIds', kind: 'query', document: FeedGalleryCardsByIds },
  GalleryCoverImages: { name: 'GalleryCoverImages', kind: 'query', document: GalleryCoverImages },
  GalleryUpdateRating: { name: 'GalleryUpdateRating', kind: 'mutation', document: GalleryUpdateRating },
  GalleryUpdateTags: { name: 'GalleryUpdateTags', kind: 'mutation', document: GalleryUpdateTags },
  GalleryUpdatePerformers: { name: 'GalleryUpdatePerformers', kind: 'mutation', document: GalleryUpdatePerformers },
  GallerySetCover: { name: 'GallerySetCover', kind: 'mutation', document: GallerySetCover },
  GalleryResetCover: { name: 'GalleryResetCover', kind: 'mutation', document: GalleryResetCover },
  GalleryAddImages: { name: 'GalleryAddImages', kind: 'mutation', document: GalleryAddImages },
  GalleryRemoveImages: { name: 'GalleryRemoveImages', kind: 'mutation', document: GalleryRemoveImages },
  GalleryChapterCreate: { name: 'GalleryChapterCreate', kind: 'mutation', document: GalleryChapterCreate },
  GalleryChapterUpdate: { name: 'GalleryChapterUpdate', kind: 'mutation', document: GalleryChapterUpdate },
  GalleryChapterDestroy: { name: 'GalleryChapterDestroy', kind: 'mutation', document: GalleryChapterDestroy },
  FindImagesCards: { name: 'FindImagesCards', kind: 'query', document: FindImagesCards },
  CountImages: { name: 'CountImages', kind: 'query', document: CountImages },
  FindImageDetail: { name: 'FindImageDetail', kind: 'query', document: FindImageDetail },
  ImageUpdateRating: { name: 'ImageUpdateRating', kind: 'mutation', document: ImageUpdateRating },
  ImageIncrementO: { name: 'ImageIncrementO', kind: 'mutation', document: ImageIncrementO },
  ImageDecrementO: { name: 'ImageDecrementO', kind: 'mutation', document: ImageDecrementO },
  ImageResetO: { name: 'ImageResetO', kind: 'mutation', document: ImageResetO },
  ImageUpdateTags: { name: 'ImageUpdateTags', kind: 'mutation', document: ImageUpdateTags },
  ImageUpdatePerformers: { name: 'ImageUpdatePerformers', kind: 'mutation', document: ImageUpdatePerformers },
  FindPerformersCards: { name: 'FindPerformersCards', kind: 'query', document: FindPerformersCards },
  CountPerformers: { name: 'CountPerformers', kind: 'query', document: CountPerformers },
  FindStudiosCards: { name: 'FindStudiosCards', kind: 'query', document: FindStudiosCards },
  CountStudios: { name: 'CountStudios', kind: 'query', document: CountStudios },
  FindTagsCards: { name: 'FindTagsCards', kind: 'query', document: FindTagsCards },
  CountTags: { name: 'CountTags', kind: 'query', document: CountTags },
  FindGroupsCards: { name: 'FindGroupsCards', kind: 'query', document: FindGroupsCards },
  CountGroups: { name: 'CountGroups', kind: 'query', document: CountGroups },
  FindSceneMarkersCards: { name: 'FindSceneMarkersCards', kind: 'query', document: FindSceneMarkersCards },
  CountSceneMarkers: { name: 'CountSceneMarkers', kind: 'query', document: CountSceneMarkers },
  FindPerformerNames: { name: 'FindPerformerNames', kind: 'query', document: FindPerformerNames },
  FindPerformerNamesWithSceneCounts: { name: 'FindPerformerNamesWithSceneCounts', kind: 'query', document: FindPerformerNamesWithSceneCounts },
  FindStudioNames: { name: 'FindStudioNames', kind: 'query', document: FindStudioNames },
  FindStudioNamesWithSceneCounts: { name: 'FindStudioNamesWithSceneCounts', kind: 'query', document: FindStudioNamesWithSceneCounts },
  FindTagNames: { name: 'FindTagNames', kind: 'query', document: FindTagNames },
  FindTagNamesWithSceneCounts: { name: 'FindTagNamesWithSceneCounts', kind: 'query', document: FindTagNamesWithSceneCounts },
  FindGroupNames: { name: 'FindGroupNames', kind: 'query', document: FindGroupNames },
  FindGroupNamesWithSceneCounts: { name: 'FindGroupNamesWithSceneCounts', kind: 'query', document: FindGroupNamesWithSceneCounts },
  FindFavoritePerformerIds: { name: 'FindFavoritePerformerIds', kind: 'query', document: FindFavoritePerformerIds },
  FindFavoriteStudioIds: { name: 'FindFavoriteStudioIds', kind: 'query', document: FindFavoriteStudioIds },
  FindFavoriteTagIds: { name: 'FindFavoriteTagIds', kind: 'query', document: FindFavoriteTagIds },
  PerformerUpdateFavorite: { name: 'PerformerUpdateFavorite', kind: 'mutation', document: PerformerUpdateFavorite },
  StudioUpdateFavorite: { name: 'StudioUpdateFavorite', kind: 'mutation', document: StudioUpdateFavorite },
  TagUpdateFavorite: { name: 'TagUpdateFavorite', kind: 'mutation', document: TagUpdateFavorite },
  PerformerUpdateRating: { name: 'PerformerUpdateRating', kind: 'mutation', document: PerformerUpdateRating },
  StudioUpdateRating: { name: 'StudioUpdateRating', kind: 'mutation', document: StudioUpdateRating },
  GroupUpdateRating: { name: 'GroupUpdateRating', kind: 'mutation', document: GroupUpdateRating },
  FeedIndexScenes: { name: 'FeedIndexScenes', kind: 'query', document: FeedIndexScenes },
  FeedIndexGalleries: { name: 'FeedIndexGalleries', kind: 'query', document: FeedIndexGalleries },
  FeedMaxUpdated: { name: 'FeedMaxUpdated', kind: 'query', document: FeedMaxUpdated },
  FeedSceneIds: { name: 'FeedSceneIds', kind: 'query', document: FeedSceneIds },
  FeedGalleryIds: { name: 'FeedGalleryIds', kind: 'query', document: FeedGalleryIds },
  FeedTagNames: { name: 'FeedTagNames', kind: 'query', document: FeedTagNames },
  FeedPerformerNames: { name: 'FeedPerformerNames', kind: 'query', document: FeedPerformerNames },
  FeedScenePlays: { name: 'FeedScenePlays', kind: 'query', document: FeedScenePlays },
  RunPluginTask: { name: 'RunPluginTask', kind: 'mutation', document: RunPluginTask },
  FindJob: { name: 'FindJob', kind: 'query', document: FindJob },
  JobQueue: { name: 'JobQueue', kind: 'query', document: JobQueue },
  Plugins: { name: 'Plugins', kind: 'query', document: Plugins },
  PluginConfiguration: { name: 'PluginConfiguration', kind: 'query', document: PluginConfiguration },
  ConfigurePlugin: { name: 'ConfigurePlugin', kind: 'mutation', document: ConfigurePlugin },
  RunPluginOperation: { name: 'RunPluginOperation', kind: 'mutation', document: RunPluginOperation },
  PlaylistFindTags: { name: 'PlaylistFindTags', kind: 'query', document: PlaylistFindTags },
  PlaylistFindGroups: { name: 'PlaylistFindGroups', kind: 'query', document: PlaylistFindGroups },
  PlaylistRoot: { name: 'PlaylistRoot', kind: 'query', document: PlaylistRoot },
  PlaylistSceneGroups: { name: 'PlaylistSceneGroups', kind: 'query', document: PlaylistSceneGroups },
  PlaylistLastIndex: { name: 'PlaylistLastIndex', kind: 'query', document: PlaylistLastIndex },
  PlaylistWatched: { name: 'PlaylistWatched', kind: 'query', document: PlaylistWatched },
  PlaylistScenes: { name: 'PlaylistScenes', kind: 'query', document: PlaylistScenes },
  PlaylistTagCreate: { name: 'PlaylistTagCreate', kind: 'mutation', document: PlaylistTagCreate },
  PlaylistGroupCreate: { name: 'PlaylistGroupCreate', kind: 'mutation', document: PlaylistGroupCreate },
  PlaylistGroupUpdate: { name: 'PlaylistGroupUpdate', kind: 'mutation', document: PlaylistGroupUpdate },
  PlaylistScenesUpdate: { name: 'PlaylistScenesUpdate', kind: 'mutation', document: PlaylistScenesUpdate },
  PlaylistReorderSubGroups: { name: 'PlaylistReorderSubGroups', kind: 'mutation', document: PlaylistReorderSubGroups },
  EditDestroyGroup: { name: 'EditDestroyGroup', kind: 'mutation', document: EditDestroyGroup },
} as const satisfies Record<string, OperationInfo>;

export interface OperationTypes {
  Version: { variables: VersionVariables; result: VersionResult };
  SystemStatus: { variables: SystemStatusVariables; result: SystemStatusResult };
  Configuration: { variables: ConfigurationVariables; result: ConfigurationResult };
  FrontPageUi: { variables: FrontPageUiVariables; result: FrontPageUiResult };
  FrontPageConfigureUi: { variables: FrontPageConfigureUiVariables; result: FrontPageConfigureUiResult };
  SettingsConfigureUiSetting: { variables: SettingsConfigureUiSettingVariables; result: SettingsConfigureUiSettingResult };
  FindSavedFilters: { variables: FindSavedFiltersVariables; result: FindSavedFiltersResult };
  FindSavedFilter: { variables: FindSavedFilterVariables; result: FindSavedFilterResult };
  FindDefaultFilter: { variables: FindDefaultFilterVariables; result: FindDefaultFilterResult };
  SaveFilter: { variables: SaveFilterVariables; result: SaveFilterResult };
  DestroySavedFilter: { variables: DestroySavedFilterVariables; result: DestroySavedFilterResult };
  FindScenesCards: { variables: FindScenesCardsVariables; result: FindScenesCardsResult };
  CountScenes: { variables: CountScenesVariables; result: CountScenesResult };
  FindSceneCardsByIds: { variables: FindSceneCardsByIdsVariables; result: FindSceneCardsByIdsResult };
  FindSceneDetail: { variables: FindSceneDetailVariables; result: FindSceneDetailResult };
  SceneUpdateRating: { variables: SceneUpdateRatingVariables; result: SceneUpdateRatingResult };
  SceneSaveActivity: { variables: SceneSaveActivityVariables; result: SceneSaveActivityResult };
  SceneAddPlay: { variables: SceneAddPlayVariables; result: SceneAddPlayResult };
  SceneAddO: { variables: SceneAddOVariables; result: SceneAddOResult };
  SceneDeleteO: { variables: SceneDeleteOVariables; result: SceneDeleteOResult };
  SceneResetO: { variables: SceneResetOVariables; result: SceneResetOResult };
  SceneAddOAt: { variables: SceneAddOAtVariables; result: SceneAddOAtResult };
  FindGalleriesCards: { variables: FindGalleriesCardsVariables; result: FindGalleriesCardsResult };
  CountGalleries: { variables: CountGalleriesVariables; result: CountGalleriesResult };
  FindGalleryDetail: { variables: FindGalleryDetailVariables; result: FindGalleryDetailResult };
  FeedGalleryCardsByIds: { variables: FeedGalleryCardsByIdsVariables; result: FeedGalleryCardsByIdsResult };
  GalleryCoverImages: { variables: GalleryCoverImagesVariables; result: GalleryCoverImagesResult };
  GalleryUpdateRating: { variables: GalleryUpdateRatingVariables; result: GalleryUpdateRatingResult };
  GalleryUpdateTags: { variables: GalleryUpdateTagsVariables; result: GalleryUpdateTagsResult };
  GalleryUpdatePerformers: { variables: GalleryUpdatePerformersVariables; result: GalleryUpdatePerformersResult };
  GallerySetCover: { variables: GallerySetCoverVariables; result: GallerySetCoverResult };
  GalleryResetCover: { variables: GalleryResetCoverVariables; result: GalleryResetCoverResult };
  GalleryAddImages: { variables: GalleryAddImagesVariables; result: GalleryAddImagesResult };
  GalleryRemoveImages: { variables: GalleryRemoveImagesVariables; result: GalleryRemoveImagesResult };
  GalleryChapterCreate: { variables: GalleryChapterCreateVariables; result: GalleryChapterCreateResult };
  GalleryChapterUpdate: { variables: GalleryChapterUpdateVariables; result: GalleryChapterUpdateResult };
  GalleryChapterDestroy: { variables: GalleryChapterDestroyVariables; result: GalleryChapterDestroyResult };
  FindImagesCards: { variables: FindImagesCardsVariables; result: FindImagesCardsResult };
  CountImages: { variables: CountImagesVariables; result: CountImagesResult };
  FindImageDetail: { variables: FindImageDetailVariables; result: FindImageDetailResult };
  ImageUpdateRating: { variables: ImageUpdateRatingVariables; result: ImageUpdateRatingResult };
  ImageIncrementO: { variables: ImageIncrementOVariables; result: ImageIncrementOResult };
  ImageDecrementO: { variables: ImageDecrementOVariables; result: ImageDecrementOResult };
  ImageResetO: { variables: ImageResetOVariables; result: ImageResetOResult };
  ImageUpdateTags: { variables: ImageUpdateTagsVariables; result: ImageUpdateTagsResult };
  ImageUpdatePerformers: { variables: ImageUpdatePerformersVariables; result: ImageUpdatePerformersResult };
  FindPerformersCards: { variables: FindPerformersCardsVariables; result: FindPerformersCardsResult };
  CountPerformers: { variables: CountPerformersVariables; result: CountPerformersResult };
  FindStudiosCards: { variables: FindStudiosCardsVariables; result: FindStudiosCardsResult };
  CountStudios: { variables: CountStudiosVariables; result: CountStudiosResult };
  FindTagsCards: { variables: FindTagsCardsVariables; result: FindTagsCardsResult };
  CountTags: { variables: CountTagsVariables; result: CountTagsResult };
  FindGroupsCards: { variables: FindGroupsCardsVariables; result: FindGroupsCardsResult };
  CountGroups: { variables: CountGroupsVariables; result: CountGroupsResult };
  FindSceneMarkersCards: { variables: FindSceneMarkersCardsVariables; result: FindSceneMarkersCardsResult };
  CountSceneMarkers: { variables: CountSceneMarkersVariables; result: CountSceneMarkersResult };
  FindPerformerNames: { variables: FindPerformerNamesVariables; result: FindPerformerNamesResult };
  FindPerformerNamesWithSceneCounts: { variables: FindPerformerNamesWithSceneCountsVariables; result: FindPerformerNamesWithSceneCountsResult };
  FindStudioNames: { variables: FindStudioNamesVariables; result: FindStudioNamesResult };
  FindStudioNamesWithSceneCounts: { variables: FindStudioNamesWithSceneCountsVariables; result: FindStudioNamesWithSceneCountsResult };
  FindTagNames: { variables: FindTagNamesVariables; result: FindTagNamesResult };
  FindTagNamesWithSceneCounts: { variables: FindTagNamesWithSceneCountsVariables; result: FindTagNamesWithSceneCountsResult };
  FindGroupNames: { variables: FindGroupNamesVariables; result: FindGroupNamesResult };
  FindGroupNamesWithSceneCounts: { variables: FindGroupNamesWithSceneCountsVariables; result: FindGroupNamesWithSceneCountsResult };
  FindFavoritePerformerIds: { variables: FindFavoritePerformerIdsVariables; result: FindFavoritePerformerIdsResult };
  FindFavoriteStudioIds: { variables: FindFavoriteStudioIdsVariables; result: FindFavoriteStudioIdsResult };
  FindFavoriteTagIds: { variables: FindFavoriteTagIdsVariables; result: FindFavoriteTagIdsResult };
  PerformerUpdateFavorite: { variables: PerformerUpdateFavoriteVariables; result: PerformerUpdateFavoriteResult };
  StudioUpdateFavorite: { variables: StudioUpdateFavoriteVariables; result: StudioUpdateFavoriteResult };
  TagUpdateFavorite: { variables: TagUpdateFavoriteVariables; result: TagUpdateFavoriteResult };
  PerformerUpdateRating: { variables: PerformerUpdateRatingVariables; result: PerformerUpdateRatingResult };
  StudioUpdateRating: { variables: StudioUpdateRatingVariables; result: StudioUpdateRatingResult };
  GroupUpdateRating: { variables: GroupUpdateRatingVariables; result: GroupUpdateRatingResult };
  FeedIndexScenes: { variables: FeedIndexScenesVariables; result: FeedIndexScenesResult };
  FeedIndexGalleries: { variables: FeedIndexGalleriesVariables; result: FeedIndexGalleriesResult };
  FeedMaxUpdated: { variables: FeedMaxUpdatedVariables; result: FeedMaxUpdatedResult };
  FeedSceneIds: { variables: FeedSceneIdsVariables; result: FeedSceneIdsResult };
  FeedGalleryIds: { variables: FeedGalleryIdsVariables; result: FeedGalleryIdsResult };
  FeedTagNames: { variables: FeedTagNamesVariables; result: FeedTagNamesResult };
  FeedPerformerNames: { variables: FeedPerformerNamesVariables; result: FeedPerformerNamesResult };
  FeedScenePlays: { variables: FeedScenePlaysVariables; result: FeedScenePlaysResult };
  RunPluginTask: { variables: RunPluginTaskVariables; result: RunPluginTaskResult };
  FindJob: { variables: FindJobVariables; result: FindJobResult };
  JobQueue: { variables: JobQueueVariables; result: JobQueueResult };
  Plugins: { variables: PluginsVariables; result: PluginsResult };
  PluginConfiguration: { variables: PluginConfigurationVariables; result: PluginConfigurationResult };
  ConfigurePlugin: { variables: ConfigurePluginVariables; result: ConfigurePluginResult };
  RunPluginOperation: { variables: RunPluginOperationVariables; result: RunPluginOperationResult };
  PlaylistFindTags: { variables: PlaylistFindTagsVariables; result: PlaylistFindTagsResult };
  PlaylistFindGroups: { variables: PlaylistFindGroupsVariables; result: PlaylistFindGroupsResult };
  PlaylistRoot: { variables: PlaylistRootVariables; result: PlaylistRootResult };
  PlaylistSceneGroups: { variables: PlaylistSceneGroupsVariables; result: PlaylistSceneGroupsResult };
  PlaylistLastIndex: { variables: PlaylistLastIndexVariables; result: PlaylistLastIndexResult };
  PlaylistWatched: { variables: PlaylistWatchedVariables; result: PlaylistWatchedResult };
  PlaylistScenes: { variables: PlaylistScenesVariables; result: PlaylistScenesResult };
  PlaylistTagCreate: { variables: PlaylistTagCreateVariables; result: PlaylistTagCreateResult };
  PlaylistGroupCreate: { variables: PlaylistGroupCreateVariables; result: PlaylistGroupCreateResult };
  PlaylistGroupUpdate: { variables: PlaylistGroupUpdateVariables; result: PlaylistGroupUpdateResult };
  PlaylistScenesUpdate: { variables: PlaylistScenesUpdateVariables; result: PlaylistScenesUpdateResult };
  PlaylistReorderSubGroups: { variables: PlaylistReorderSubGroupsVariables; result: PlaylistReorderSubGroupsResult };
  EditDestroyGroup: { variables: EditDestroyGroupVariables; result: EditDestroyGroupResult };
}
export type OperationName = keyof OperationTypes;
export const WRITE_OPERATIONS: ReadonlyArray<OperationName> = ['FrontPageConfigureUi', 'SettingsConfigureUiSetting', 'SaveFilter', 'DestroySavedFilter', 'SceneUpdateRating', 'SceneSaveActivity', 'SceneAddPlay', 'SceneAddO', 'SceneDeleteO', 'SceneResetO', 'SceneAddOAt', 'GalleryUpdateRating', 'GalleryUpdateTags', 'GalleryUpdatePerformers', 'GallerySetCover', 'GalleryResetCover', 'GalleryAddImages', 'GalleryRemoveImages', 'GalleryChapterCreate', 'GalleryChapterUpdate', 'GalleryChapterDestroy', 'ImageUpdateRating', 'ImageIncrementO', 'ImageDecrementO', 'ImageResetO', 'ImageUpdateTags', 'ImageUpdatePerformers', 'PerformerUpdateFavorite', 'StudioUpdateFavorite', 'TagUpdateFavorite', 'PerformerUpdateRating', 'StudioUpdateRating', 'GroupUpdateRating', 'RunPluginTask', 'ConfigurePlugin', 'RunPluginOperation', 'PlaylistTagCreate', 'PlaylistGroupCreate', 'PlaylistGroupUpdate', 'PlaylistScenesUpdate', 'PlaylistReorderSubGroups', 'EditDestroyGroup'];
