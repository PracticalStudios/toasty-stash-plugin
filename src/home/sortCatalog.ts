/**
 * Home chip sort (decision page ref/home-chip-sort.html, owner 2026-11-17): the sorts a row chip's Sort window offers.
 * The full per-kind list is the app's SortCatalog (lib/features/browse/domain/sort.dart `options`), with the labels of the
 * Browse strings; the short list is the page's "eight everyday sorts" (scenes) and its own short lists of the other kinds.
 * Pure: no browser, no storage. Used by SortControl.tsx and the controller's remembered picks (sortMemory.ts).
 */
import type { StringKey } from "../core/strings";
import type { SortDirection } from "../filters/api";
import type { BrowseKind } from "./api";
import { FOR_YOU_SORT_KEY } from "./foryouSort";

export interface HomeSortDef {
  /** The `sort` string sent to Stash. */
  readonly key: string;
  readonly label: StringKey;
  /** Direction applied when the sort is first picked (the app's defaultDirection: text and Random ascending). */
  readonly asc: boolean;
}

/** One sort the user picked for a chip: a key and a direction (a random sort gets its seed when the list is built). */
export interface HomeSortPick {
  readonly key: string;
  readonly direction: SortDirection;
}

function d(key: string, label: StringKey, asc = false): HomeSortDef {
  return { key, label, asc };
}

const CREATED = d("created_at", "browseSortCreatedAt");
const UPDATED = d("updated_at", "browseSortUpdatedAt");
const RANDOM = d("random", "browseSortRandom", true);
const TITLE = d("title", "browseSortTitle", true);
const NAME = d("name", "browseSortName", true);
const PATH = d("path", "browseSortPath", true);
const RATING = d("rating", "browseSortRating");
const FILE_MOD = d("file_mod_time", "browseSortFileModTime");
const TAG_COUNT = d("tag_count", "browseSortTagCount");
const PERFORMER_COUNT = d("performer_count", "browseSortPerformerCount");
const DATE = d("date", "browseSortDate");
const O_COUNTER = d("o_counter", "browseSortOCounter");
const SCENES_COUNT = d("scenes_count", "browseSortScenesCount");
const IMAGES_COUNT = d("images_count", "browseSortImagesCount");
const GALLERIES_COUNT = d("galleries_count", "browseSortGalleriesCount");
const SCENES_DURATION = d("scenes_duration", "browseSortScenesDuration");
const RESOLUTION = d("resolution", "browseSortResolution");
const LATEST_SCENE = d("latest_scene", "browseSortLatestScene");
const DURATION = d("duration", "browseSortDuration");
const FILE_SIZE = d("filesize", "browseSortFileSize");
const LAST_PLAYED = d("last_played_at", "browseSortLastPlayedAt");
const PLAY_COUNT = d("play_count", "browseSortPlayCount");
const LAST_O = d("last_o_at", "browseSortLastOAt");
/** "For you" as a sort (foryouSort.ts): the existing For you label; it has no direction. */
const FOR_YOU = d(FOR_YOU_SORT_KEY, "forYouLabel");
const MEDIA = [TITLE, PATH, RATING, FILE_MOD, TAG_COUNT, PERFORMER_COUNT, RANDOM];

/** The full list of each kind (the app's SortCatalog.options, v0.31.1). */
const FULL: Readonly<Record<BrowseKind, ReadonlyArray<HomeSortDef>>> = {
  scene: [
    d("organized", "browseSortOrganized"), DATE, d("file_count", "browseSortFileCount"), FILE_SIZE, DURATION,
    d("framerate", "browseSortFrameRate"), d("bitrate", "browseSortBitRate"), LAST_PLAYED,
    d("resume_time", "browseSortResumeTime"), d("play_duration", "browseSortPlayDuration"), PLAY_COUNT,
    d("interactive", "browseSortInteractive"), d("interactive_speed", "browseSortInteractiveSpeed"),
    d("perceptual_similarity", "browseSortPerceptualSimilarity"), d("performer_age", "browseSortPerformerAge"),
    d("studio", "browseSortStudio", true), ...MEDIA, O_COUNTER, LAST_O,
    d("group_scene_number", "browseSortSceneNumber", true), d("code", "browseSortStudioCode", true), RESOLUTION,
    CREATED, UPDATED,
  ],
  image: [FILE_SIZE, d("file_count", "browseSortFileCount"), DATE, ...MEDIA, O_COUNTER, RESOLUTION, CREATED, UPDATED],
  gallery: [DATE, ...MEDIA, IMAGES_COUNT, d("file_count", "browseSortZipFileCount"), CREATED, UPDATED],
  performer: [
    NAME, d("height", "browseSortHeight"), d("birthdate", "browseSortBirthdate"), TAG_COUNT, RANDOM, RATING,
    d("penis_length", "browseSortPenisLength"), PLAY_COUNT, LAST_PLAYED, d("career_start", "browseSortCareerStart"),
    d("career_end", "browseSortCareerEnd"), d("weight", "browseSortWeight"),
    d("measurements", "browseSortMeasurements", true), SCENES_DURATION, SCENES_COUNT, IMAGES_COUNT, GALLERIES_COUNT,
    O_COUNTER, LAST_O, LATEST_SCENE, CREATED, UPDATED,
  ],
  studio: [
    NAME, TAG_COUNT, RANDOM, RATING, SCENES_DURATION, GALLERIES_COUNT, IMAGES_COUNT, SCENES_COUNT,
    d("child_count", "browseSortChildCount"), LATEST_SCENE, CREATED, UPDATED,
  ],
  tag: [
    NAME, RANDOM, SCENES_DURATION, GALLERIES_COUNT, IMAGES_COUNT, d("performers_count", "browseSortPerformersCount"),
    SCENES_COUNT, d("groups_count", "browseSortGroupsCount"), d("scene_markers_count", "browseSortMarkersCount"),
    d("studios_count", "browseSortStudiosCount"), CREATED, UPDATED,
  ],
  group: [
    NAME, RANDOM, DATE, DURATION, RATING, TAG_COUNT, d("sub_group_order", "browseSortSubGroupOrder", true),
    SCENES_COUNT, O_COUNTER, CREATED, UPDATED,
  ],
  marker: [
    DURATION, TITLE, d("seconds", "browseSortSeconds", true), d("scene_id", "browseSortSceneId", true), RANDOM,
    d("scenes_updated_at", "browseSortScenesUpdatedAt"), CREATED, UPDATED,
  ],
};

/** The short list of each kind, in the page's order (scenes: Date, Created, Title, Rating, Duration, Play count,
 *  Last played, Random; the page names the other four kinds' lists). Image, tag and marker rows are not on the page: they get the
 *  short list that follows the same shape (the kind's own name or title, date, created, rating, count, Random). */
const SHORT: Readonly<Record<BrowseKind, ReadonlyArray<HomeSortDef>>> = {
  scene: [DATE, CREATED, TITLE, RATING, DURATION, PLAY_COUNT, LAST_PLAYED, RANDOM],
  performer: [NAME, CREATED, UPDATED, SCENES_COUNT, RATING, d("birthdate", "browseSortBirthdate"), RANDOM],
  gallery: [DATE, CREATED, TITLE, RATING, IMAGES_COUNT, RANDOM],
  studio: [NAME, CREATED, UPDATED, SCENES_COUNT, RATING, RANDOM],
  group: [NAME, DATE, CREATED, DURATION, SCENES_COUNT, RATING, RANDOM],
  image: [DATE, CREATED, TITLE, RATING, PATH, RANDOM],
  tag: [NAME, CREATED, UPDATED, SCENES_COUNT, RANDOM],
  marker: [TITLE, CREATED, UPDATED, DURATION, RANDOM],
};

export function shortSortsOf(kind: BrowseKind): ReadonlyArray<HomeSortDef> {
  return SHORT[kind];
}

/** The full list of a kind, one entry per key (the app's list repeats none). The caller sorts it A to Z by the shown label. */
export function fullSortsOf(kind: BrowseKind): ReadonlyArray<HomeSortDef> {
  return FULL[kind];
}

/** The definition of a key for a kind: from the full list, else the short list, else a plain descending number sort named by its key. */
export function sortDefOf(kind: BrowseKind, key: string): HomeSortDef {
  if (key === FOR_YOU_SORT_KEY) return FOR_YOU;
  const k = key.startsWith("random") ? "random" : key;
  for (const x of FULL[kind]) if (x.key === k) return x;
  for (const x of SHORT[kind]) if (x.key === k) return x;
  return { key: k, label: "browseSortName" as StringKey, asc: false };
}

/** How a sort's direction reads (the page's orderText): text A to Z, dates Oldest or Newest first, lengths Shortest or Longest
 *  first, everything else Lowest or Highest first. Random has no order. */
export type HomeOrderClass = "text" | "date" | "length" | "number" | "random";

const TEXT_KEYS = new Set(["title", "name", "path", "studio", "code", "measurements", "sub_group_order"]);
const DATE_KEYS = new Set(["date", "created_at", "updated_at", "last_played_at", "birthdate", "file_mod_time", "last_o_at",
  "career_start", "career_end", "latest_scene", "scenes_updated_at"]);
const LENGTH_KEYS = new Set(["duration", "scenes_duration", "play_duration"]);

export function orderClassOf(key: string): HomeOrderClass {
  if (key === "random" || key.startsWith("random_") || key === FOR_YOU_SORT_KEY) return "random";
  if (TEXT_KEYS.has(key)) return "text";
  if (DATE_KEYS.has(key)) return "date";
  if (LENGTH_KEYS.has(key)) return "length";
  return "number";
}

/** The direction a sort starts with when it is first picked from the window. */
export function startDirectionOf(def: HomeSortDef): SortDirection {
  return def.asc ? "asc" : "desc";
}
