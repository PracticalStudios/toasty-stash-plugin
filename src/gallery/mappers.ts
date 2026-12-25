/**
 * GV-03 mappers.ts: Stash's answers into the gallery view models of types.ts. Pure functions: no network, no state.
 * `url` is StashData.mediaUrl (DATA-CONTRACT rule 6); it is passed in so tests need no server.
 * Total: an answer with any optional field missing, null or undefined never throws; a missing value is null (a list is
 * empty, a flag false, a count 0), never undefined.
 */

import { galleryFallbackName } from "../core/galleryTitle";
import type { FindGalleryDetailResult, FindImagesCardsResult, GalleryDetailFields, ImageCardFields, PerformerRefFields,
  TagRefFields } from "../core/contract";
import type { GalleryChapter, GalleryDetailView, GalleryImageItem, GalleryPersonRef, GalleryScene, GalleryStudioRef,
  GalleryTagRef } from "./types";

export type MediaUrl = (url: string | null | undefined) => string | null;

type PersonLike = { id: string; name: string; image_path?: string | null } & Partial<Pick<PerformerRefFields, "disambiguation" | "favorite">>;
type TagLike = { id: string; name: string } & Partial<Pick<TagRefFields, "image_path">>;

/** A list that may be missing, null or undefined, as an array. */
function list<T>(a: ReadonlyArray<T> | null | undefined): ReadonlyArray<T> {
  return Array.isArray(a) ? a : [];
}

function blank(s: string | null | undefined): boolean {
  return s === null || s === undefined || s.trim() === "";
}

/** The last non-empty segment of a path written with "/" or "\\"; null for an empty path. */
export function lastPathSegment(path: string | null | undefined): string | null {
  if (path === null || path === undefined) return null;
  const parts = path.split(/[\\/]+/).filter((p) => p !== "");
  return parts.length === 0 ? null : parts[parts.length - 1]!;
}

export function mapPerson(p: PersonLike, url: MediaUrl): GalleryPersonRef {
  return {
    id: p.id,
    name: p.name,
    disambiguation: p.disambiguation ?? null,
    favorite: p.favorite === true,
    imageUrl: url(p.image_path ?? null),
  };
}

export function mapTag(t: TagLike, url: MediaUrl): GalleryTagRef {
  return { id: t.id, name: t.name, imageUrl: url(t.image_path ?? null) };
}

export function mapStudio(s: { id: string; name: string; image_path?: string | null } | null | undefined, url: MediaUrl): GalleryStudioRef | null {
  return s === null || s === undefined ? null : { id: s.id, name: s.name, imageUrl: url(s.image_path ?? null) };
}

/** Chapters sorted by image_index ascending; equal indexes keep Stash's order (stable). */
export function mapChapters(chapters: ReadonlyArray<{ id: string; title: string; image_index: number }> | null | undefined): GalleryChapter[] {
  return list(chapters)
    .map((c, i) => ({ c, i }))
    .sort((a, b) => a.c.image_index - b.c.image_index || a.i - b.i)
    .map(({ c }) => ({ id: c.id, title: c.title, imageIndex: c.image_index }));
}

type DetailFile = { id: string; path: string; basename: string; size: number; mod_time: string };
type DetailScene = { id: string; title: string | null; paths?: { screenshot: string | null } | null; files?: ReadonlyArray<{ basename: string }> | null };

function mapScene(s: DetailScene, url: MediaUrl): GalleryScene {
  const title = !blank(s.title) ? s.title : (list(s.files)[0]?.basename ?? null);
  return { id: s.id, title: title ?? null, screenshotUrl: url(s.paths?.screenshot ?? null) };
}

/** findGallery answer into the view; null when Stash has no such gallery. */
export function mapGalleryDetail(result: FindGalleryDetailResult, url: MediaUrl): GalleryDetailView | null {
  const g = result?.findGallery;
  if (g === null || g === undefined) return null;
  // files and scenes exist in the card and the detail fragment (two array types in one intersection): use the detail's.
  const files = list(g.files as unknown as DetailFile[]);
  const scenes = list(g.scenes as unknown as DetailScene[]);
  const firstVisual = list(g.cover?.visual_files)[0] ?? null;
  const folderPath = g.folder?.path ?? files[0]?.path ?? null;
  const fallbackName = galleryFallbackName(files, g.folder?.path);
  return {
    id: g.id,
    title: g.title ?? null,
    code: g.code ?? null,
    date: g.date ?? null,
    rating100: g.rating100 ?? null,
    organized: g.organized === true,
    photographer: g.photographer ?? null,
    details: g.details ?? null,
    urls: list(g.urls),
    imageCount: g.image_count ?? 0,
    createdAt: g.created_at,
    updatedAt: g.updated_at,
    coverUrl: url(g.paths?.cover ?? null),
    coverImageId: g.cover?.id ?? null,
    coverSize: firstVisual !== null && firstVisual.width > 0 && firstVisual.height > 0
      ? { width: firstVisual.width, height: firstVisual.height } : null,
    folderPath,
    fallbackName,
    files: files.map((f) => ({ id: f.id, path: f.path, basename: f.basename, size: f.size, modTime: f.mod_time })),
    studio: mapStudio(g.studio, url),
    performers: list(g.performers).map((p) => mapPerson(p, url)),
    tags: list(g.tags).map((t) => mapTag(t, url)),
    scenes: scenes.map((s) => mapScene(s, url)),
    chapters: mapChapters(g.chapters),
  };
}

export function mapImage(card: ImageCardFields, url: MediaUrl): GalleryImageItem {
  const file = list(card.visual_files)[0] ?? null;
  const hasSize = file !== null && file.width > 0 && file.height > 0;
  const video = file !== null && file.__typename === "VideoFile";
  return {
    id: card.id,
    title: card.title ?? null,
    basename: file?.basename ?? null,
    rating100: card.rating100 ?? null,
    oCounter: card.o_counter ?? 0,
    organized: card.organized === true,
    thumbnailUrl: url(card.paths?.thumbnail ?? null),
    previewUrl: url(card.paths?.preview ?? null),
    imageUrl: url(card.paths?.image ?? null),
    width: hasSize ? file.width : null,
    height: hasSize ? file.height : null,
    isVideo: video,
    duration: video ? ((file as { duration?: number | null }).duration ?? null) : null,
    createdAt: card.created_at,
    updatedAt: card.updated_at,
    galleryIds: list(card.galleries).map((g) => g.id),
    performers: list(card.performers).map((p) => mapPerson(p, url)),
    tags: list(card.tags).map((t) => mapTag(t, url)),
    studio: mapStudio(card.studio, url),
  };
}

export function mapImages(result: FindImagesCardsResult, url: MediaUrl): GalleryImageItem[] {
  return list(result?.findImages?.images).map((i) => mapImage(i, url));
}
