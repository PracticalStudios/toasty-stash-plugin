// The watch page's scene edits (the everyday controls of the More menu, the stars, the + chips): one editor per scene visit. It holds what the
// user changed on top of the scene the page loaded (`apply` gives the page the scene as it is now, so a change shows without a reload), sends each
// change as one write through the data layer (sceneEditOps.ts), and answers it with a toast (the kit's toast, with Undo for the lists).
// Rules (owner): a write that fails restores the old value and shows an error toast; a second press of the same control while its write is out
// is ignored (nothing queues); every change goes to Stash's API, never to Stash's own pages.
import * as React from "react";
import type { GqlClient } from "../core/api";
import type { GalleryRefFields, GroupRefFields, PerformerRefFields, SceneDetailFields, StudioRefFields, TagRefFields } from "../core/contract";
import { sceneLinks } from "../playlists/layout";
import { coverFromFrame, editScene, rescanFile } from "./sceneEditOps";
import type { SceneEditAnswer, SceneEditInput } from "./sceneEditOps";
import { formatClock } from "./format";
import { text, webText } from "../ui/text";
import type { Text, ToastHost } from "../ui/props";

/** The five lists a picker edits. */
export type PickKind = "tag" | "performer" | "studio" | "gallery" | "group";

/** One row of a picker: an id, the name shown, and the picture's address (as Stash gave it) or null. */
export interface PickRow {
  readonly id: string;
  readonly name: string;
  readonly imageUrl: string | null;
  /** Groups only: the scene's number in the group (kept when the row is written back, e.g. by Undo). */
  readonly sceneIndex?: number | null;
}

type GroupLink = SceneDetailFields["groups"][number];

interface Patch {
  rating100?: number | null;
  organized?: boolean;
  studio?: StudioRefFields | null;
  performers?: PerformerRefFields[];
  tags?: TagRefFields[];
  galleries?: GalleryRefFields[];
  groups?: GroupLink[];
}

const PATCH_OF: Readonly<Record<PickKind, keyof Patch>> = { tag: "tags", performer: "performers", studio: "studio", gallery: "galleries", group: "groups" };
const savedText = (kind: PickKind): Text => {
  switch (kind) {
    case "tag": return webText("webSceneSavedTag");
    case "performer": return webText("webSceneSavedPerformer");
    case "studio": return webText("webSceneSavedStudio");
    case "gallery": return webText("webSceneSavedGallery");
    default: return webText("webSceneSavedGroup");
  }
};

/** The name a gallery row shows: its title, else its first file's name, else its folder, else its id. */
export function galleryName(g: { readonly id: string; readonly title?: string | null; readonly files?: ReadonlyArray<{ readonly basename: string }>; readonly folder?: { readonly path: string } | null }): string {
  if (g.title !== null && g.title !== undefined && g.title.trim() !== "") return g.title;
  if (g.files !== undefined && g.files.length > 0) return g.files[0].basename;
  if (g.folder !== null && g.folder !== undefined) return g.folder.path;
  return g.id;
}

export interface SceneEditorOptions {
  readonly sceneId: string;
  readonly gql: GqlClient;
  readonly toasts: ToastHost | null;
  /** The scene as the page loaded it (null until it is here). */
  readonly getBase: () => SceneDetailFields | null;
  /** The player's position now, seconds. */
  readonly getPositionSec: () => number;
  /** A window of another builder closed with a change (a marker added, the scene merged or deleted): the page reads the scene again. */
  readonly onSceneChanged?: () => void;
  /** The scene was deleted by the Delete window: the page leaves it. */
  readonly onSceneDeleted?: () => void;
  /** A picture address as Stash gave it -> the address the browser loads (null: none). */
  readonly mediaUrl?: (u: string | null) => string | null;
  /** The ids of the Playlists root and the playlist groups (D104 8): the group picker never shows them, and a group edit keeps the scene's links to them. */
  readonly hiddenGroupIds?: () => ReadonlySet<string>;
}

/** How long after the last arrow key the rating is written. */
export const RATING_SETTLE_MS = 600;

export class SceneEditor {
  readonly sceneId: string;
  private readonly gql: GqlClient;
  private readonly toasts: ToastHost | null;
  private readonly getBase: () => SceneDetailFields | null;
  private readonly getPositionSec: () => number;
  private readonly onSceneChanged: (() => void) | undefined;
  private readonly onSceneDeleted: (() => void) | undefined;
  private readonly media: ((u: string | null) => string | null) | undefined;
  private readonly hiddenGroups: (() => ReadonlySet<string>) | undefined;
  private patch: Patch = {};
  private readonly busy = new Set<string>();
  private readonly subs = new Set<() => void>();
  private version = 0;
  private disposed = false;

  constructor(opts: SceneEditorOptions) {
    this.sceneId = opts.sceneId;
    this.gql = opts.gql;
    this.toasts = opts.toasts;
    this.getBase = opts.getBase;
    this.getPositionSec = opts.getPositionSec;
    this.onSceneChanged = opts.onSceneChanged;
    this.onSceneDeleted = opts.onSceneDeleted;
    this.media = opts.mediaUrl;
    this.hiddenGroups = opts.hiddenGroupIds;
  }

  /** The page reads the scene again (what was changed elsewhere shows). */
  sceneChanged(): void { if (!this.disposed && this.onSceneChanged !== undefined) this.onSceneChanged(); }
  /** The Delete window closed with the scene deleted. */
  sceneDeleted(): void { if (!this.disposed && this.onSceneDeleted !== undefined) this.onSceneDeleted(); }
  mediaUrl(u: string | null): string | null { return this.media !== undefined ? this.media(u) : u; }
  /** The data layer client the pickers search with. */
  client(): GqlClient { return this.gql; }

  /** The page is leaving: a rating still waiting for its settle (or behind a write) is written now, through the same one-in-flight rule. */
  dispose(): void {
    window.clearTimeout(this.ratingTimer);
    const p = this.ratingPending;
    this.ratingPending = null;
    this.leaving = p !== null || this.ratingNext !== null;
    if (p !== null) void this.sendRating(p.v);
    this.disposed = true;
    this.subs.clear();
  }
  subscribe(f: () => void): () => void { this.subs.add(f); return () => { this.subs.delete(f); }; }
  /** Changes with every change of what `apply` gives. */
  getVersion(): number { return this.version; }
  isBusy(key: string): boolean { return this.busy.has(key); }
  positionSec(): number { const p = this.getPositionSec(); return Number.isFinite(p) && p > 0 ? p : 0; }

  private notify(): void { this.version++; for (const f of Array.from(this.subs)) f(); }
  private setBusy(key: string, on: boolean): void { if (on) this.busy.add(key); else this.busy.delete(key); this.notify(); }
  private toast(t: Text, action?: { readonly label: Text; readonly onAction: () => void }): void {
    if (this.toasts !== null && !this.disposed) this.toasts.show(action !== undefined ? { text: t, action } : { text: t });
  }

  /** The scene as the user has it now: the loaded scene with the changes laid over it. */
  apply(base: SceneDetailFields): SceneDetailFields {
    const p = this.patch;
    if (Object.keys(p).length === 0) return base;
    const out: SceneDetailFields = { ...base };
    if ("rating100" in p) out.rating100 = p.rating100 ?? null;
    if ("organized" in p) out.organized = p.organized === true;
    if ("studio" in p) out.studio = p.studio ?? null;
    if (p.performers !== undefined) out.performers = p.performers;
    if (p.tags !== undefined) out.tags = p.tags;
    if (p.galleries !== undefined) out.galleries = p.galleries;
    if (p.groups !== undefined) out.groups = p.groups;
    return out;
  }

  private current(): SceneDetailFields | null {
    const b = this.getBase();
    return b === null ? null : this.apply(b);
  }

  /** Organized now (the menu's check row). */
  organized(): boolean {
    const d = this.current();
    return d !== null && d.organized === true;
  }

  /** True for the Playlists root and the playlist groups: not offered by the group picker. */
  isHiddenGroup(id: string): boolean {
    return this.hiddenGroups !== undefined && this.hiddenGroups().has(id);
  }

  /** The rows a picker starts with for a kind (what the scene has now). */
  currentRows(kind: PickKind): PickRow[] {
    const d = this.current();
    if (d === null) return [];
    switch (kind) {
      case "tag": return d.tags.map((t) => ({ id: t.id, name: t.name, imageUrl: (t as { image_path?: string | null }).image_path ?? null }));
      case "performer": return d.performers.map((t) => ({ id: t.id, name: t.name, imageUrl: t.image_path }));
      case "studio": return d.studio !== null ? [{ id: d.studio.id, name: d.studio.name, imageUrl: d.studio.image_path }] : [];
      case "gallery": return d.galleries.map((g) => ({ id: g.id, name: galleryName(g), imageUrl: g.paths !== undefined && g.paths !== null && g.paths.cover !== "" ? g.paths.cover : null }));
      default: return d.groups.filter((g) => !this.isHiddenGroup(g.group.id)).map((g) => ({ id: g.group.id, name: g.group.name, imageUrl: (g.group as { front_image_path?: string | null }).front_image_path ?? null, sceneIndex: g.scene_index }));
    }
  }

  // ---- rating ----
  // A click on a star writes at once. The arrow keys move the stars one by one: the star shows at once, the write goes out after a short
  // settle (RATING_SETTLE_MS) or when focus leaves the stars (flushRating). A press while a write is out is not lost: only the LATEST value
  // waits, and goes out when the write is done (never a chain).
  private ratingRestore: { readonly had: boolean; readonly before: number | null | undefined } | null = null;
  private ratingTimer: number | undefined;
  private ratingPending: { readonly v: number | null } | null = null;
  private ratingNext: { readonly v: number | null } | null = null;
  /** dispose() found a rating still to write: the writes go on although the page is gone. */
  private leaving = false;

  private committedRating(): number | null {
    if (this.ratingRestore !== null) {
      if (this.ratingRestore.had) return this.ratingRestore.before ?? null;
      const b = this.getBase();
      return b === null ? null : b.rating100 ?? null;
    }
    const d = this.current();
    return d === null ? null : d.rating100 ?? null;
  }
  private previewRating(v: number | null): void {
    if (this.ratingRestore === null) this.ratingRestore = { had: "rating100" in this.patch, before: this.patch.rating100 };
    this.patch.rating100 = v;
    this.notify();
  }
  private dropPreview(): void {
    const r = this.ratingRestore;
    this.ratingRestore = null;
    if (r !== null) { if (r.had) this.patch.rating100 = r.before; else delete this.patch.rating100; }
    this.notify();
  }
  /** A click: writes now. */
  rate(value100: number | null): Promise<void> {
    window.clearTimeout(this.ratingTimer);
    this.ratingPending = null;
    return this.sendRating(value100);
  }
  /** An arrow key: the star shows now, the write waits for the settle. */
  rateSettled(value100: number | null): void {
    if (this.current() === null) return;
    this.previewRating(value100);
    this.ratingPending = { v: value100 };
    window.clearTimeout(this.ratingTimer);
    this.ratingTimer = window.setTimeout(() => { void this.flushRating(); }, RATING_SETTLE_MS);
  }
  /** Focus left the stars (or the settle is over): the value waiting is written now. */
  flushRating(): Promise<void> {
    window.clearTimeout(this.ratingTimer);
    const p = this.ratingPending;
    this.ratingPending = null;
    return p === null ? Promise.resolve() : this.sendRating(p.v);
  }
  private async sendRating(value100: number | null): Promise<void> {
    if (this.current() === null || (this.disposed && !this.leaving)) return;
    if (this.busy.has("rating")) { this.ratingNext = { v: value100 }; this.previewRating(value100); return; }
    if (value100 === this.committedRating()) { this.dropPreview(); return; }
    this.previewRating(value100);
    this.setBusy("rating", true);
    const r = await this.gql.request("SceneUpdateRating", { id: this.sceneId, rating100: value100 });
    if (this.disposed && !this.leaving) return;
    const ok = r.ok && r.value.sceneUpdate !== null && r.value.sceneUpdate !== undefined;
    if (ok) {
      this.ratingRestore = null;
      this.patch.rating100 = r.ok && r.value.sceneUpdate ? r.value.sceneUpdate.rating100 : null;
    } else {
      this.dropPreview();
    }
    this.setBusy("rating", false);
    this.toast(ok ? (value100 === null ? text("sceneRatingCleared") : text("sceneRatingSaved")) : text("sceneRatingFailed"));
    const next = this.ratingNext;
    this.ratingNext = null;
    if (next !== null) await this.sendRating(next.v);
  }

  // ---- organized (the check row of the menu) ----
  async setOrganized(value: boolean): Promise<void> {
    if (this.current() === null || this.busy.has("organized")) return;
    const had = "organized" in this.patch;
    const before = this.patch.organized;
    this.patch.organized = value;
    this.setBusy("organized", true);
    const r = await editScene(this.gql, this.sceneId, { organized: value });
    if (this.disposed) return;
    if (r.ok) {
      this.patch.organized = r.value.organized;
      this.setBusy("organized", false);
      this.toast(webText(r.value.organized ? "webSceneOrganizedOn" : "webSceneOrganizedOff"));
    } else {
      if (had) this.patch.organized = before; else delete this.patch.organized;
      this.setBusy("organized", false);
      this.toast(webText("webSceneEditFailed"));
    }
  }

  /** Takes one tag or performer off the scene (a chip's Remove): one write, then a toast with Undo. */
  removeOne(kind: "tag" | "performer", id: string): Promise<boolean> {
    const rows = this.currentRows(kind);
    const gone = rows.find((r) => r.id === id);
    if (gone === undefined) return Promise.resolve(false);
    return this.commit(kind, rows.filter((r) => r.id !== id), { removed: gone.name });
  }

  // ---- the five lists (the picker's Done / Save) ----
  /** Replaces the scene's list of `kind` with `rows` in one write. Resolves true when the write went through (or nothing changed). A change
   *  shows at once, goes back when the write fails, and shows a toast with Undo (which writes the old list back, once). */
  async commit(kind: PickKind, rows: ReadonlyArray<PickRow>, opts?: { readonly undo?: boolean; readonly removed?: string }): Promise<boolean> {
    const d = this.current();
    if (d === null) return false;
    const key = PATCH_OF[kind];
    if (this.busy.has(key)) return false;
    const before = this.currentRows(kind);
    if (before.length === rows.length && before.every((b, i) => b.id === rows[i].id)) return true;
    const hadKey = key in this.patch;
    const prior = (this.patch as Record<string, unknown>)[key];
    let next = this.build(kind, rows, d);
    // The links to the Playlists root and the playlists are not in the picker's rows: they stay on the scene (a group edit never takes a video out of its playlists).
    if (kind === "group") next = [...(next as GroupLink[]), ...d.groups.filter((g) => this.isHiddenGroup(g.group.id))];
    (this.patch as Record<string, unknown>)[key] = next;
    this.setBusy(key, true);
    const ids = rows.map((x) => x.id);
    let input: SceneEditInput | null;
    switch (kind) {
      case "tag": input = { tag_ids: ids }; break;
      case "performer": input = { performer_ids: ids }; break;
      case "studio": input = { studio_id: ids.length > 0 ? ids[0] : null }; break;
      case "gallery": input = { gallery_ids: ids }; break;
      // The write starts from the server's links of this moment (not the page's cached copy, which a save to a playlist may have outdated): only what the picker added or removed changes.
      default: input = await this.groupInput(before, rows); break;
    }
    if (this.disposed) return false;
    const r = input === null ? null : await editScene(this.gql, this.sceneId, input);
    if (this.disposed) return false;
    if (r === null || !r.ok) {
      if (hadKey) (this.patch as Record<string, unknown>)[key] = prior; else delete (this.patch as Record<string, unknown>)[key];
      this.setBusy(key, false);
      this.toast(webText("webSceneEditFailed"));
      return false;
    }
    this.takeAnswer(kind, r.value);
    this.setBusy(key, false);
    if (opts?.undo === true) this.toast(text("editUndone"));
    else this.toast(opts?.removed !== undefined ? text("tagPickerRemoved", { names: opts.removed }) : savedText(kind), { label: text("sceneUndo"), onAction: () => { void this.commit(kind, before, { undo: true }); } });
    return true;
  }

  /** The scene's group links as the server has them now, minus the groups the picker removed, plus the ones it added (nothing else changes: no playlist or other link is dropped). Null when the links could not be read. */
  private async groupInput(before: ReadonlyArray<PickRow>, rows: ReadonlyArray<PickRow>): Promise<SceneEditInput | null> {
    const links = await sceneLinks(this.gql, [this.sceneId]);
    const now = links.ok ? links.value.get(this.sceneId) : undefined;
    if (now === undefined) return null;
    const keep = new Set(rows.map((x) => x.id));
    const had = new Set(before.map((x) => x.id));
    const out = new Map<string, number | null>(now);
    for (const b of before) if (!keep.has(b.id)) out.delete(b.id);
    for (const x of rows) if (!had.has(x.id) && !out.has(x.id)) out.set(x.id, x.sceneIndex ?? null);
    return { groups: Array.from(out, ([group_id, scene_index]) => ({ group_id, scene_index })) };
  }

  private takeAnswer(kind: PickKind, a: SceneEditAnswer): void {
    switch (kind) {
      case "tag": this.patch.tags = [...a.tags]; break;
      case "performer": this.patch.performers = [...a.performers]; break;
      case "studio": this.patch.studio = a.studio; break;
      case "gallery": this.patch.galleries = [...a.galleries]; break;
      default: this.patch.groups = a.groups.map((g) => ({ scene_index: g.scene_index, group: g.group })); break;
    }
  }

  /** The list as the page shows it until the server's answer arrives: kept objects stay, new ones are made from the row. */
  private build(kind: PickKind, rows: ReadonlyArray<PickRow>, d: SceneDetailFields): unknown {
    switch (kind) {
      case "tag": return rows.map((r): TagRefFields => d.tags.find((t) => t.id === r.id) ?? { id: r.id, name: r.name, image_path: r.imageUrl });
      case "performer": return rows.map((r): PerformerRefFields => d.performers.find((t) => t.id === r.id) ?? { id: r.id, name: r.name, disambiguation: null, gender: null, favorite: false, image_path: r.imageUrl });
      case "studio": return rows.length > 0 ? ((d.studio !== null && d.studio.id === rows[0].id) ? d.studio : { id: rows[0].id, name: rows[0].name, image_path: rows[0].imageUrl }) : null;
      case "gallery": return rows.map((r): GalleryRefFields => d.galleries.find((g) => g.id === r.id) ?? { id: r.id, title: r.name, paths: { cover: r.imageUrl ?? "" }, files: [], folder: null });
      default: return rows.map((r): GroupLink => d.groups.find((g) => g.group.id === r.id) ?? { scene_index: r.sceneIndex ?? null, group: { id: r.id, name: r.name, front_image_path: r.imageUrl } as GroupRefFields });
    }
  }

  // ---- the two maintenance calls of the menu ----
  async coverHere(): Promise<void> {
    if (this.busy.has("cover")) return;
    const at = this.positionSec();
    this.setBusy("cover", true);
    const r = await coverFromFrame(this.gql, this.sceneId, at);
    if (this.disposed) return;
    this.setBusy("cover", false);
    this.toast(r.ok ? text("playerCoverGenerating", { time: formatClock(at) }) : text("playerCoverFailed"));
  }

  async rescan(): Promise<void> {
    if (this.busy.has("rescan")) return;
    const d = this.current();
    const path = d !== null && d.files.length > 0 ? (d.files[0] as { path?: string }).path : undefined;
    if (path === undefined || path === "") { this.toast(webText("webSceneRescanFailed")); return; }
    this.setBusy("rescan", true);
    const r = await rescanFile(this.gql, path);
    if (this.disposed) return;
    this.setBusy("rescan", false);
    this.toast(webText(r.ok ? "webSceneRescanStarted" : "webSceneRescanFailed"));
  }
}

/** The editor of the page being shown (null outside the watch page: the controls then draw nothing or stay as they were). */
export const WatchEditContext = React.createContext<SceneEditor | null>(null);

/** Re-renders the caller whenever the editor changes. */
export function useSceneEditorVersion(editor: SceneEditor | null): number {
  const [, bump] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => (editor !== null ? editor.subscribe(bump) : undefined), [editor]);
  return editor !== null ? editor.getVersion() : 0;
}
