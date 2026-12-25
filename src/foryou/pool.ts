/**
 * E-07 pool.ts: the item model's mapping (feed_items.dart feedPostOfScene / feedPostOfGallery / FeedItem /
 * feedShowsItem), the card cache and the display read (foryou_service_display.dart), and the candidate reads
 * (foryou_service_pool.dart): the index window from the backend's `candidates`, the no-index server pool (the per-kind
 * page counters), and the scoped pool's refill.
 *
 * Interface: src/core/api.ts (FeedItem, feedPostOfScene, feedPostOfGallery are E-07's by seam S9).
 * Reads go through StashData / GqlClient (contract operations by name) and BackendClient only (rule R1).
 */
import type {
  BackendClient,
  FeedItem,
  RequestOptions,
  StashData,
  ToastyError,
} from "../core/api";
import type { GalleryCardFields, GalleryFilterType, SceneCardFields, SceneFilterType } from "../core/contract";
import { toastyError } from "../core/errors";
import { galleryDisplayTitle } from "../core/galleryTitle";
import { NamedRef, FeedPost, feedItemKey } from "../engine/models";
import type { FeedItemType } from "../engine/models";
import { dartUtcIsoOfText } from "../engine/foryou";
import { ForYouRun, ForYouServiceConstants } from "./run";
import type { ShuffleCursor } from "./run";

// ---------------------------------------------------------------------------------------------------------------------
// Item mapping (feed_items.dart:56-119)
// ---------------------------------------------------------------------------------------------------------------------

/** Dart `DateTime.parse(t).toUtc().toIso8601String()`; the server's text as is when Dart could not parse it. */
function isoOf(text: string): string {
  return dartUtcIsoOfText(text) ?? text;
}

function withoutExtension(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.substring(0, dot) : name;
}

/** Scene display mapping: title, else the first file's name without its extension, else "Scene {id}"; aspect
 *  max(w/h, 0.8) when both are known; duration of the first file. URLs as the server sent them. */
export function feedPostOfScene(s: SceneCardFields): FeedPost {
  const f = s.files.length === 0 ? null : s.files[0];
  const title = s.title;
  const name =
    title !== null && title.length > 0
      ? title
      : f !== null && f.basename.length > 0
        ? withoutExtension(f.basename)
        : "Scene " + s.id;
  return new FeedPost({
    type: "scene",
    id: s.id,
    title: name,
    studio: s.studio === null ? null : new NamedRef(s.studio.id, s.studio.name),
    performers: s.performers.map((p) => new NamedRef(p.id, p.name)),
    tags: s.tags.map((t) => new NamedRef(t.id, t.name)),
    createdAt: isoOf(s.created_at),
    playCount: s.play_count ?? 0,
    lastPlayedAt: s.last_played_at === null ? null : isoOf(s.last_played_at),
    duration: f === null ? null : f.duration,
    rating100: s.rating100,
    aspectRatio: f !== null && f.width > 0 && f.height > 0 ? Math.max(f.width / f.height, 0.8) : null,
    screenshotUrl: s.paths.screenshot,
    previewUrl: s.paths.preview,
  });
}

/** Gallery display mapping: title, else the app's displayTitleFrom fallbacks (file names, folder), else "Gallery {id}". */
export function feedPostOfGallery(g: GalleryCardFields): FeedPost {
  return new FeedPost({
    type: "gallery",
    id: g.id,
    title: galleryDisplayTitle(g),
    studio: g.studio === null ? null : new NamedRef(g.studio.id, g.studio.name),
    performers: g.performers.map((p) => new NamedRef(p.id, p.name)),
    tags: g.tags.map((t) => new NamedRef(t.id, t.name)),
    createdAt: isoOf(g.created_at),
    rating100: g.rating100,
    imageCount: g.image_count,
    coverUrl: g.paths.cover,
    previewUrl: g.paths.preview,
  });
}

export function feedItemOfScene(s: SceneCardFields): FeedItem {
  return { post: feedPostOfScene(s), scene: s, gallery: null };
}
export function feedItemOfGallery(g: GalleryCardFields): FeedItem {
  return { post: feedPostOfGallery(g), scene: null, gallery: g };
}
export function feedItemKeyOf(i: FeedItem): string {
  return i.post.key;
}
/** FeedItem.hydrated: the card is loaded. */
export function feedItemHydrated(i: FeedItem): boolean {
  return i.scene !== null || i.gallery !== null;
}
/** Galleries with no images show nothing (feed_items.dart:285). */
export function feedShowsItem(i: FeedItem): boolean {
  return i.post.type === "scene" || (i.post.imageCount ?? i.gallery?.image_count ?? 1) > 0;
}

// ---------------------------------------------------------------------------------------------------------------------
// Card cache (foryou_service_display.dart:6-12): least recently used dropped first.
// ---------------------------------------------------------------------------------------------------------------------

export class ForYouCardCache {
  private readonly cards = new Map<string, FeedItem>();

  remember(item: FeedItem): void {
    const k = item.post.key;
    this.cards.delete(k);
    this.cards.set(k, item);
    while (this.cards.size > ForYouServiceConstants.cardCacheCap) {
      this.cards.delete(this.cards.keys().next().value as string);
    }
  }
  has(key: string): boolean {
    return this.cards.has(key);
  }
  get(key: string): FeedItem | undefined {
    return this.cards.get(key);
  }
  clear(): void {
    this.cards.clear();
  }
  get size(): number {
    return this.cards.size;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------------------------------------------------

export type ForYouCandidateType = "all" | "scenes" | "galleries";

/** The reads the service makes for a page (foryou_service_pool.dart, foryou_service_display.dart). */
export class ForYouPoolReads {
  constructor(
    private readonly stash: StashData,
    private readonly backend: BackendClient,
    readonly cards: ForYouCardCache,
  ) {}

  /**
   * One page of index rows as scoring posts; null when the index cannot be read now (busy, not ready, unavailable,
   * cancelled): the caller uses the server's order (YS-059). The run's cursor is advanced with the reply.
   */
  async indexRows(args: {
    seed: number;
    page: number;
    perPage: number;
    type: ForYouCandidateType;
    min: number;
    skip: ReadonlySet<string>;
    cursor: ShuffleCursor;
    signal?: AbortSignal;
  }): Promise<FeedPost[] | null> {
    const { skip } = args;
    // The backend takes at most 2,000 keys (BACKEND-CONTRACT 4.2); the app sends every key (foryou_service_pool.dart:94)
    // in the order shown, then hidden (:20). Same order here, so past 2,000 the tail sent is the hidden list's newest
    // keys; the rest are dropped again below, as the app drops skipped keys a second time (:99).
    const all = [...skip];
    const excluded = all.length > ForYouServiceConstants.maxExcluded ? all.slice(all.length - ForYouServiceConstants.maxExcluded) : all;
    const r = await this.backend.candidates(
      {
        sort: `random_${args.seed}`,
        type: args.type,
        perPage: args.perPage,
        page: args.page,
        cursor: args.cursor.value,
        excluded,
      },
      opts(args.signal),
    );
    if (!r.ok) return null;
    args.cursor.value = r.value.cursor;
    const out: FeedPost[] = [];
    for (const row of r.value.items) {
      if (skip.has(feedItemKey(row.type, String(row.id)))) continue;
      if (row.type === "scene" || (row.imageCount ?? 0) >= args.min) out.push(row.toScoringPost());
    }
    return out;
  }

  /**
   * One server page per kind into run.pool, scene items appended first. Both reads start before either is awaited;
   * neither asks for a count (a short page ends the kind). A scene failure wins over a gallery failure.
   */
  async fillPool(
    run: ForYouRun,
    type: ForYouCandidateType,
    galleryMin: number,
    skip: ReadonlySet<string>,
    signal?: AbortSignal,
  ): Promise<ToastyError | null> {
    if (type === "galleries") run.scenesDone = true;
    if (type === "scenes") run.galleriesDone = true;
    if (run.scenesDone && run.galleriesDone) return null;
    const sort = `random_${run.seed}`;
    const have = new Set<string>(run.pool.map((p) => p.key));
    let failure: ToastyError | null = null;
    const scenePage = run.scenePage + 1; // advanced only once read
    const galleryPage = run.galleryPage + 1;
    const scenesRead = run.scenesDone
      ? null
      : this.stash.gql.request(
          "FindScenesCards",
          {
            filter: { page: scenePage, per_page: ForYouServiceConstants.serverScenePage, sort, direction: "DESC" },
            scene_filter: (run.scope.sceneFilter as SceneFilterType | null) ?? null,
            ids: run.scope.ids === null ? null : [...run.scope.ids],
          },
          opts(signal),
        );
    const galleriesRead = run.galleriesDone
      ? null
      : this.stash.gql.request(
          "FindGalleriesCards",
          { filter: { page: galleryPage, per_page: ForYouServiceConstants.serverGalleryPage, sort, direction: "DESC" } },
          opts(signal),
        );
    if (scenesRead !== null) {
      const r = await scenesRead;
      if (r.ok) {
        run.scenePage++;
        const items = r.value.findScenes.scenes;
        for (const c of items) {
          const i = feedItemOfScene(c);
          this.cards.remember(i);
          if (!skip.has(i.post.key) && !have.has(i.post.key)) {
            have.add(i.post.key);
            run.pool.push(i.post);
          }
        }
        // EntityRepository.list without a count: a short (or empty) page is the last one.
        if (items.length < ForYouServiceConstants.serverScenePage) run.scenesDone = true;
      } else {
        failure = r.error;
      }
    }
    if (galleriesRead !== null) {
      const r = await galleriesRead;
      if (r.ok) {
        run.galleryPage++;
        const items = r.value.findGalleries.galleries;
        for (const c of items) {
          if (c.image_count < galleryMin) continue;
          const i = feedItemOfGallery(c);
          this.cards.remember(i);
          if (!skip.has(i.post.key) && !have.has(i.post.key)) {
            have.add(i.post.key);
            run.pool.push(i.post);
          }
        }
        if (items.length < ForYouServiceConstants.serverGalleryPage) run.galleriesDone = true;
      } else {
        failure ??= r.error;
      }
    }
    return failure;
  }

  /**
   * A Home row sorted by For you (consumer "homeRow", scope.kind set): the next server page(s) of the row's own kind, in this run's
   * random order, with the row's filter and text, into run.pool. The first read of a run is two parallel pages of 120 (a window of up to
   * 240 matching items, plan 2.3); later reads are one page. Never the index. A short page ends the kind. A failed first page keeps
   * nothing of its own; the page that read is still used (failure is reported only when every read failed).
   */
  async fillRow(
    run: ForYouRun,
    skip: ReadonlySet<string>,
    galleryMin: number,
    signal?: AbortSignal,
  ): Promise<ToastyError | null> {
    const gallery = run.scope.kind === "gallery";
    if (gallery ? run.galleriesDone : run.scenesDone) return null;
    const per = ForYouServiceConstants.serverScenePage;
    const sort = `random_${run.seed}`;
    const first = (gallery ? run.galleryPage : run.scenePage) + 1;
    const reads = !run.windowTried && run.pool.length === 0 && first === 1 ? ForYouServiceConstants.rowWindowReads : 1;
    run.windowTried = true; // a failed page is asked again alone, never as another two-page window
    const q = run.scope.q ?? null;
    const find = (page: number): { page: number; per_page: number; sort: string; direction: "DESC"; q?: string } =>
      q === null || q.trim() === "" ? { page, per_page: per, sort, direction: "DESC" } : { page, per_page: per, sort, direction: "DESC", q };
    const have = new Set<string>(run.pool.map((p) => p.key));
    type PageResult = { ok: true; cards: ReadonlyArray<SceneCardFields | GalleryCardFields> } | { ok: false; error: ToastyError };
    // Every read answers with a result and never rejects (a throw below becomes a failed page), so an abandoned read cannot be unhandled.
    const launch = (page: number): Promise<PageResult> => {
      try {
        const p: Promise<PageResult> = gallery
          ? this.stash.gql.request("FindGalleriesCards",
            { filter: find(page), gallery_filter: (run.scope.galleryFilter as GalleryFilterType | null | undefined) ?? null },
            opts(signal)).then((r): PageResult => (r.ok ? { ok: true, cards: r.value.findGalleries.galleries } : { ok: false, error: r.error }))
          : this.stash.gql.request("FindScenesCards",
            { filter: find(page), scene_filter: (run.scope.sceneFilter as SceneFilterType | null) ?? null },
            opts(signal)).then((r): PageResult => (r.ok ? { ok: true, cards: r.value.findScenes.scenes } : { ok: false, error: r.error }));
        return p.catch((e: unknown): PageResult => ({ ok: false, error: toastyError("unknown", "For you read failed", { cause: e }) }));
      } catch (e) {
        return Promise.resolve<PageResult>({ ok: false, error: toastyError("unknown", "For you read failed", { cause: e }) });
      }
    };
    const results = await Promise.all(Array.from({ length: reads }, (_, i) => launch(first + i)));
    // Every page that read is merged, even after an earlier one failed. The page counters (and the end of the kind) move only along
    // the unbroken run of pages that read, so a failed page is asked for again and the repeats of the others are dropped by `have`.
    let contiguous = true;
    let failure: ToastyError | null = null;
    let anyOk = false;
    for (const r of results) {
      if (!r.ok) {
        contiguous = false;
        failure ??= r.error;
        continue;
      }
      anyOk = true;
      for (const c of r.cards) {
        if (gallery) {
          const g = c as GalleryCardFields;
          if (g.image_count < galleryMin) continue;
          const i = feedItemOfGallery(g);
          this.cards.remember(i);
          if (!skip.has(i.post.key) && !have.has(i.post.key)) { have.add(i.post.key); run.pool.push(i.post); }
        } else {
          const i = feedItemOfScene(c as SceneCardFields);
          this.cards.remember(i);
          if (!skip.has(i.post.key) && !have.has(i.post.key)) { have.add(i.post.key); run.pool.push(i.post); }
        }
      }
      if (!contiguous) continue;
      if (gallery) run.galleryPage++; else run.scenePage++;
      if (r.cards.length < per) {
        if (gallery) run.galleriesDone = true; else run.scenesDone = true;
        contiguous = false; // a short page ends the kind; later pages add nothing to the counters
      }
    }
    // Nothing could be added and a page failed: report it (the row shows its error block with Retry), not an empty row.
    return failure !== null && (!anyOk || run.pool.length === 0) ? failure : null;
  }

  /**
   * Cards for posts in the same order: cached ones reused, the rest read in one request per kind (both started
   * together; a scene failure answers before the gallery answer is looked at); posts the server no longer has, and
   * galleries with no images, are dropped.
   */
  async display(posts: ReadonlyArray<FeedPost>, signal?: AbortSignal): Promise<{ ok: true; value: FeedItem[] } | { ok: false; error: ToastyError }> {
    const sceneIds: string[] = [];
    const galleryIds: string[] = [];
    for (const p of posts) {
      if (this.cards.has(p.key)) continue;
      (p.type === "scene" ? sceneIds : galleryIds).push(p.id);
    }
    if (sceneIds.length > 0 || galleryIds.length > 0) {
      const sceneRead = sceneIds.length === 0 ? null : this.stash.scenesByIds([...new Set(sceneIds)], opts(signal));
      const galleryRead = galleryIds.length === 0 ? null : this.stash.galleriesByIds(galleryIds, opts(signal));
      if (sceneRead !== null) {
        const r = await sceneRead;
        if (!r.ok) return { ok: false, error: r.error };
        for (const s of r.value.items) this.cards.remember(feedItemOfScene(s));
      }
      if (galleryRead !== null) {
        const r = await galleryRead;
        if (!r.ok) return { ok: false, error: r.error };
        for (const g of r.value.items) this.cards.remember(feedItemOfGallery(g));
      }
    }
    const out: FeedItem[] = [];
    for (const p of posts) {
      const item = this.cards.get(p.key);
      if (item !== undefined && feedItemHydrated(item) && feedShowsItem(item)) out.push(item);
    }
    return { ok: true, value: out };
  }
}

function opts(signal: AbortSignal | undefined): RequestOptions | undefined {
  return signal === undefined ? undefined : { signal };
}

/** "scene" | "gallery" of an item key, for callers that hold only keys. */
export function feedItemTypeOfKey(key: string): FeedItemType | null {
  return key.startsWith("scene-") ? "scene" : key.startsWith("gallery-") ? "gallery" : null;
}
