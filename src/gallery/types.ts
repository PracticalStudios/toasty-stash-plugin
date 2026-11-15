/**
 * GV-03 types.ts: what the gallery page and the image viewer read (view models, not Stash's raw fields).
 * Made by mappers.ts from the contract's FindGalleryDetail and FindImagesCards answers. Every media address is
 * already resolved through StashData.mediaUrl (path-absolute on the page's own origin), or null when Stash gave none.
 */

import type { GallerySort } from "./sorts";

export interface GalleryPersonRef {
  readonly id: string;
  readonly name: string;
  readonly disambiguation: string | null;
  readonly favorite: boolean;
  readonly imageUrl: string | null;
}

export interface GalleryTagRef {
  readonly id: string;
  readonly name: string;
  readonly imageUrl: string | null;
}

export interface GalleryStudioRef {
  readonly id: string;
  readonly name: string;
  readonly imageUrl: string | null;
}

export interface GalleryChapter {
  readonly id: string;
  readonly title: string;
  /** Position in the gallery, as Stash counts it (the app shows image_index as sent; chapters in this order). */
  readonly imageIndex: number;
}

export interface GalleryFile {
  readonly id: string;
  readonly path: string;
  readonly basename: string;
  /** Bytes. */
  readonly size: number;
  /** Text as Stash sent it. */
  readonly modTime: string;
}

export interface GalleryScene {
  readonly id: string;
  /** Stash's title, or the first file's basename when the title is empty; null when neither exists. */
  readonly title: string | null;
  readonly screenshotUrl: string | null;
}

export interface GalleryDetailView {
  readonly id: string;
  /** Stash's title, as sent (null or blank when it has none; the page shows the folder or file name then). */
  readonly title: string | null;
  readonly code: string | null;
  readonly date: string | null;
  readonly rating100: number | null;
  readonly organized: boolean;
  readonly photographer: string | null;
  readonly details: string | null;
  readonly urls: ReadonlyArray<string>;
  readonly imageCount: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  /** The cover address of the gallery (paths.cover). */
  readonly coverUrl: string | null;
  /** The cover image's own id (a set cover), or null for the default cover. */
  readonly coverImageId: string | null;
  /** Pixel size of the cover's first visual file, for the hero's shape; null when unknown. */
  readonly coverSize: { readonly width: number; readonly height: number } | null;
  /** Folder path of a folder gallery, else the first file's path, else null. */
  readonly folderPath: string | null;
  /** The name a page may show when `title` is empty: folder's last segment, else the first file's basename, else null. */
  readonly fallbackName: string | null;
  readonly files: ReadonlyArray<GalleryFile>;
  readonly studio: GalleryStudioRef | null;
  readonly performers: ReadonlyArray<GalleryPersonRef>;
  readonly tags: ReadonlyArray<GalleryTagRef>;
  readonly scenes: ReadonlyArray<GalleryScene>;
  /** Sorted by imageIndex ascending (ties keep Stash's order). */
  readonly chapters: ReadonlyArray<GalleryChapter>;
}

/** What detail() resolves with. `gallery` is null when the gallery does not exist. */
export interface GalleryDetailRead {
  readonly gallery: GalleryDetailView | null;
  /** True when the server could not be reached and this is the copy kept in memory from an earlier read. */
  readonly fromMemory: boolean;
}

export interface GalleryImageItem {
  readonly id: string;
  readonly title: string | null;
  /** The first visual file's basename, or null. */
  readonly basename: string | null;
  readonly rating100: number | null;
  readonly oCounter: number;
  readonly organized: boolean;
  readonly thumbnailUrl: string | null;
  readonly previewUrl: string | null;
  readonly imageUrl: string | null;
  /** The first visual file's pixel size, or null (then the grid uses a square). */
  readonly width: number | null;
  readonly height: number | null;
  /** True when the first visual file is a video (an animated or video "image"). */
  readonly isVideo: boolean;
  /** Seconds, video only. */
  readonly duration: number | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly galleryIds: ReadonlyArray<string>;
  readonly performers: ReadonlyArray<GalleryPersonRef>;
  readonly tags: ReadonlyArray<GalleryTagRef>;
  readonly studio: GalleryStudioRef | null;
}

export interface GalleryImagePage {
  readonly items: ReadonlyArray<GalleryImageItem>;
  /** 1-based. */
  readonly page: number;
  readonly perPage: number;
  /** Count of the gallery's images (same filter); null when not asked for or when the count read failed. */
  readonly total: number | null;
  /** True when a following page may exist: this page came back full (perPage items). */
  readonly hasMore: boolean;
  /** True when this is the copy kept in memory because the server could not be reached. */
  readonly fromMemory: boolean;
  readonly sort: GallerySort;
}
