// The one gallery display-title rule: an exact port of the app's displayTitleFrom (entity_common.dart:186) over a
// gallery's fallbacks. The title (not blank) as is, else the last path segment of the first non-blank of: every file's
// basename in order, then the folder path; else "Gallery {id}" (the plugin's own last resort; the app shows "").
export interface GalleryTitleSource {
  readonly id: string;
  readonly title: string | null;
  readonly files: ReadonlyArray<{ readonly basename: string }>;
  readonly folder?: { readonly path: string } | null;
}

/** displayTitleFrom(title, fallbacks) with the app's "" result when nothing is usable. */
export function displayTitleFrom(title: string | null | undefined, fallbacks: Iterable<string | null | undefined>): string {
  if (title !== null && title !== undefined && title.trim() !== "") return title;
  for (const f of fallbacks) {
    if (f === null || f === undefined || f.trim() === "") continue;
    const parts = f.split(/[\\/]/).filter((s) => s.length > 0);
    if (parts.length > 0) return parts[parts.length - 1];
  }
  return "";
}

/** The fallback name of a gallery (no title considered): file basenames, then the folder; null when none is usable. */
export function galleryFallbackName(files: ReadonlyArray<{ readonly basename: string }>, folderPath: string | null | undefined): string | null {
  const s = displayTitleFrom(null, [...files.map((f) => f.basename), folderPath]);
  return s === "" ? null : s;
}

export function galleryDisplayTitle(g: GalleryTitleSource): string {
  // A gallery object without `files` (some Feed items) falls back to its folder, then to "Gallery {id}".
  const s = displayTitleFrom(g.title, [...(g.files ?? []).map((f) => f.basename), g.folder?.path]);
  return s === "" ? "Gallery " + g.id : s;
}
