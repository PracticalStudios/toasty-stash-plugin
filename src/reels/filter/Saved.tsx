/**
 * RL-15 Saved.tsx: the Saved view of the Reels Filter window (C-RF25 saved note, C-RF26 Save current filter, C-RF27 the list,
 * C-RF28 a row, C-RF29 the loading placeholder, C-RF30 the save / replace / rename / delete question, C-RF31 the toast,
 * C-RF32 empty, read error and write messages). App: lib/features/reels/ui/reels_filter_saved.dart (ReelsSavedViewState) and
 * reels_picks_saved.dart (ReelsSavedList, ReelsSavedPages, ReelsSavedRow, ReelsSavedPlaceholder); the draft written is the
 * window's `_draft` (reels_filter_window.dart :191-210). Saved filters are Stash's OWN saved filters (SaveFilter and
 * DestroySavedFilter, DATA-CONTRACT rule 9: the web UI's saved shape), so they also show in Stash's stock interface.
 *
 * What the app does, and this port follows:
 *  - Top to bottom: "Save current filter" (or its question in its place), the note "One saved filter at a time", then the
 *    server's saved scene filters in the server's order (no sorting, 40 a page, the next page when the end nears), each with a
 *    round mark, its name (two lines at most), "Active" under the active one, a rename button and a delete button.
 *  - Save writes what the window applies: the active saved filter narrowed by the picks (or the picks alone) in the shape
 *    the Reels query sends, with the Reels sort (For you stores no sort); Favorites is the app's like list and is not stored.
 *    A blank name (after trimming) is refused ("Enter a name."); a name used by another saved filter (trimmed, case
 *    insensitive) asks first and then REPLACES that filter (same id, so it keeps its place on the server); there is no length
 *    limit. On success: the filter becomes the active one, the window goes back to the main view, toast Saved "name".
 *  - Rename: same blank rule; a name used by ANOTHER filter is refused ("Name already used"); the same name just closes the
 *    question (nothing is written); otherwise the whole filter is written back under its new name, the list is read again, toast
 *    Renamed to "name". Delete: asks (title, body, Delete); a deleted active filter goes back to All Scenes (the machine's
 *    ReelsSavedFilterDeleted), toast Deleted "name". There is no Undo (the app has none).
 *  - One write at a time: while one runs its buttons are disabled and Enter does nothing (a second action is REFUSED, not
 *    queued). A failed write leaves the question open with the app's message under the field or the question ("Couldn't
 *    save" when the server could not be reached, else the action's own "Couldn't save the filter." and so on); the list is
 *    left as the server has it. The write completes even if the window closes meanwhile; the view then just does not update.
 *  - Selecting a row that is not the active one applies it as one block and goes back to the main view; the active row does
 *    nothing when pressed again.
 *  - Opening the view asks the server again (the window sends ReelsOpenSavedList); the rows already held stay while it reads.
 *    Nothing held: six placeholder rows (no words). Read failed with nothing held: "Couldn't search. Try again." and Retry.
 *    Nothing saved: "No saved scene filters on this server yet."
 *  - Back: an open question closes first (setBackHandler), the next Back leaves the view.
 *
 * Differences from the prototype's drawing (the app wins): see the list in the hand-back; the main ones are no heading on the
 * save / rename / replace question, the delete wording, the plain empty text, the read-error wording, the toast wording and
 * the note line.
 *
 * The components take the list and the operations as props; `reelsSavedSlot` wires the real ones (GraphQL, the machine).
 */
import * as React from "react";
import type { GqlClient, Result, ToastyError } from "../../core/api";
import type { SaveFilterInput } from "../../core/contract";
import type { ObjectFilter, SavedFilter, SortSpec } from "../../filters/api";
import { emptyObjectFilter } from "../../filters/criteria";
import { parseSavedFilter } from "../../filters/decode";
import { savedFilterInput } from "../../filters/encode";
import type { PinnedState, Text, ToastHost, ReelsFilterSlotContext, ReelsFilterSlots } from "../../ui/props";
import { Button } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { IconButton } from "../../ui/IconButton";
import { Pressable, classes } from "../../ui/Pressable";
import { Radio } from "../../ui/Radio";
import { StateBlock } from "../../ui/StateBlock";
import { TextField } from "../../ui/TextField";
import { resolveText, text } from "../../ui/text";
import type { ReelsPicks } from "../types";
import { REELS_FOR_YOU_KEY } from "../constants";
import { reelsPicksNarrow } from "../picks";
import { reelsFilterIsSaved, reelsFilterSceneFilter, reelsIsSavedFilterSelected } from "../state";
import { ReelsNote } from "./Editors";

// ---------------------------------------------------------------------------------------------------------------------
// Pure logic (no browser)
// ---------------------------------------------------------------------------------------------------------------------

/** ReelsSavedPages.pageSize: rows shown per page of the list. */
export const REELS_SAVED_PAGE_SIZE = 40;
/** ReelsSavedPlaceholder.rows: the placeholder's rows. */
export const REELS_SAVED_PLACEHOLDER_ROWS = 6;
/** ReelsSavedRow.minHeight is 56 dp in the app; here the kit's row height (--ts-pick-row-min-h). */

/** The saved filters as the Reels machine holds them (ReelsSavedList, reels_picks_saved.dart :26-47). */
export interface ReelsSavedListData {
  readonly filters: ReadonlyArray<SavedFilter>;
  /** The first read is on the way (nothing to show yet). */
  readonly loading: boolean;
  /** The last read failed; `filters` may still hold an earlier answer. */
  readonly failure: ToastyError | null;
  /** Reads that have ended so far. */
  readonly reads: number;
}

/** ReelsSavedList.failed: nothing to show and the read failed. */
export function reelsSavedFailed(list: ReelsSavedListData): boolean {
  return list.failure !== null && list.filters.length === 0;
}

/** What the list draws: placeholder, the read error with Retry, the empty text, or the rows. `reads === 0` with nothing held
 *  and no failure also reads as loading: the window sends ReelsOpenSavedList as it opens, and the first frame can come before
 *  the machine has marked the read (the app's picker waits on `loading` alone; its frame order has no such gap). */
export type ReelsSavedPhase = "loading" | "error" | "empty" | "content";
export function reelsSavedPhase(list: ReelsSavedListData): ReelsSavedPhase {
  if (list.loading) return "loading";
  if (reelsSavedFailed(list)) return "error";
  if (list.filters.length === 0) return list.reads === 0 ? "loading" : "empty";
  return "content";
}

/** The rows in the server's order: only filters with an id (the others cannot be selected, renamed or deleted). */
export function reelsSavedRows(list: ReelsSavedListData): ReadonlyArray<SavedFilter & { readonly id: string }> {
  return list.filters.filter((f): f is SavedFilter & { readonly id: string } => f.id !== null);
}

/** The rows of the first `pages` pages (40 a page) and whether more follow. */
export function reelsSavedVisible(list: ReelsSavedListData, pages: number): {
  readonly rows: ReadonlyArray<SavedFilter & { readonly id: string }>; readonly total: number; readonly hasMore: boolean;
} {
  const all = reelsSavedRows(list);
  const n = Math.max(1, Math.floor(pages)) * REELS_SAVED_PAGE_SIZE;
  return { rows: all.slice(0, n), total: all.length, hasMore: n < all.length };
}

/** What a row shows: the name, the id, and whether it is the active one. */
export interface ReelsSavedRowView {
  readonly id: string;
  readonly name: string;
  readonly active: boolean;
}
export function reelsSavedRowView(f: SavedFilter & { readonly id: string }, isActive: (f: SavedFilter) => boolean): ReelsSavedRowView {
  return { id: f.id, name: f.name, active: isActive(f) };
}

/** The key two names are compared by: trimmed and lower case (_named, reels_filter_saved.dart :195-201). */
export function reelsSavedNameKey(name: string): string {
  return name.trim().toLowerCase();
}

/** _named: the saved filter another than `exceptId` that has the same name (trimmed, case insensitive), or null. */
export function reelsSavedNamed(filters: ReadonlyArray<SavedFilter>, name: string, exceptId?: string | null): SavedFilter | null {
  const key = reelsSavedNameKey(name);
  for (const f of filters) {
    if (f.id !== (exceptId ?? null) && reelsSavedNameKey(f.name) === key) return f;
  }
  return null;
}

/** _save (:204-232): blank -> refused; a name in use asks first (unless `replace`); else write, over the same id when in use. */
export type ReelsSavedSaveCheck =
  | { readonly kind: "empty" }
  | { readonly kind: "replace"; readonly target: SavedFilter }
  | { readonly kind: "write"; readonly name: string; readonly replaceId: string | null };
export function reelsSavedCheckSave(raw: string, filters: ReadonlyArray<SavedFilter>, replace: boolean): ReelsSavedSaveCheck {
  const name = raw.trim();
  if (name === "") return { kind: "empty" };
  const same = reelsSavedNamed(filters, name);
  if (same !== null && !replace) return { kind: "replace", target: same };
  return { kind: "write", name, replaceId: same?.id ?? null };
}

/** _rename (:234-262): blank -> refused; a name of ANOTHER filter -> refused; the filter's own name -> just close. */
export type ReelsSavedRenameCheck =
  | { readonly kind: "empty" }
  | { readonly kind: "taken" }
  | { readonly kind: "unchanged" }
  | { readonly kind: "write"; readonly name: string };
export function reelsSavedCheckRename(raw: string, target: SavedFilter, filters: ReadonlyArray<SavedFilter>): ReelsSavedRenameCheck {
  const name = raw.trim();
  if (name === "") return { kind: "empty" };
  if (reelsSavedNamed(filters, name, target.id) !== null) return { kind: "taken" };
  if (name === target.name) return { kind: "unchanged" };
  return { kind: "write", name };
}

/** The window's `_draft`: what the window applies as a saved scene filter named `name` (over `id` when given). The active saved
 *  filter's scene criteria (`base`, or none) narrowed by the picks, in the saved (web UI) shape, with the Reels sort; For you
 *  is the app's own order, so no sort is stored for it; a random sort is stored as plain `random` (no seed). */
export function reelsSavedDraft(a: {
  readonly id: string | null;
  readonly name: string;
  readonly picks: ReelsPicks;
  readonly base: ObjectFilter | null;
  readonly sort: SortSpec;
  readonly nowMs: number;
}): SaveFilterInput {
  const filter = reelsPicksNarrow(a.picks, a.base ?? emptyObjectFilter("scene"), a.nowMs);
  const sort: SortSpec | null = a.sort.key === REELS_FOR_YOU_KEY ? null : { key: a.sort.key, direction: a.sort.direction, randomSeed: null };
  return savedFilterInput({ id: a.id, name: a.name, entity: "scene", filter, findFilter: { q: null, page: null, perPage: null, sort }, base: null });
}

/** `SavedFilter.withName(name)` written back: the whole filter under its new name (what the server holds is kept). */
export function reelsSavedRenameInput(f: SavedFilter, name: string): SaveFilterInput {
  if (f.objectFilter === null || f.entity === null) {
    // a mode this model does not know: the stored objects go back as they are
    const raw = f.raw;
    const out: SaveFilterInput = { id: f.id, mode: f.modeWire as SaveFilterInput["mode"], name };
    if (raw !== null) {
      out.find_filter = raw.find_filter as SaveFilterInput["find_filter"];
      out.object_filter = raw.object_filter as SaveFilterInput["object_filter"];
      out.ui_options = raw.ui_options as SaveFilterInput["ui_options"];
    }
    return out;
  }
  return savedFilterInput({ id: f.id, name, entity: f.entity, filter: f.objectFilter, findFilter: f.findFilter, base: f });
}

/** The message a failed write shows (_write :296-303): "Couldn't save" when the server could not be reached, else the
 *  action's own text. */
export type ReelsSavedAction = "save" | "rename" | "delete";
export function reelsSavedWriteFailedText(action: ReelsSavedAction, error: ToastyError): Text {
  if (error.kind === "offline") return text("browseWriteOffline");
  return action === "save" ? text("browseSavedSaveFailed") : action === "rename" ? text("browseSavedRenameFailed") : text("browseSavedDeleteFailed");
}

/** The success toast of an action (C-RF31): Saved "name", Renamed to name, Deleted "name". */
export function reelsSavedToastText(action: ReelsSavedAction, name: string): Text {
  return action === "save" ? text("browseSavedSaved", { name }) : action === "rename" ? text("browseSavedRenamed", { name }) : text("browseSavedDeleted", { name });
}

/** What the rest of the plugin may want to know about a write (the app's SavedFilterChanges: Feed and Home keep their saved
 *  names current). `renamed` also covers a Replace over an existing name. */
export type ReelsSavedChange =
  | { readonly kind: "renamed"; readonly id: string; readonly name: string }
  | { readonly kind: "saved"; readonly id: string | null; readonly name: string }
  | { readonly kind: "deleted"; readonly id: string };

// ---------------------------------------------------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------------------------------------------------

/** C-RF28 pins (gallery only). */
export interface ReelsSavedRowPins {
  readonly row?: PinnedState;
  readonly rename?: PinnedState;
  readonly remove?: PinnedState;
}

export interface ReelsSavedRowProps {
  readonly id: string;
  readonly name: string;
  readonly active: boolean;
  readonly onSelect: () => void;
  readonly onRename: (() => void) | null;
  readonly onDelete: (() => void) | null;
  readonly pins?: ReelsSavedRowPins;
}

/** C-RF28: round mark, name (two lines), "Active" under the active one, rename and delete. The name area is the radio; pressing
 *  the active one does nothing (the caller ignores it). */
export function ReelsSavedRow(props: ReelsSavedRowProps): React.ReactElement {
  const { id, name, active, onSelect, onRename, onDelete, pins } = props;
  return (
    <div className={classes("ts-window-row", "ts-window-row--tall", "ts-rfe-saved", active && "is-selected", pins?.row === "hover" && "is-hover")}
      data-component="C-RF28" data-saved-id={id}>
      <Pressable className="ts-rfe-saved__main" pin={pins?.row === "focus" ? "focus" : undefined} onPress={onSelect}
        attrs={{ role: "radio", "aria-checked": active ? "true" : "false", "data-saved-main": "true" }} labelText={name}>
        <span className="ts-rfe-saved__radio"><Radio decorative checked={active} onChange={noop} /></span>
        <span className="ts-window-row__text">
          <span className="ts-window-row__label ts-window-row__label--wrap">{name}</span>
          {active ? <span className="ts-window-row__sub ts-rfe-saved__active">{resolveText(text("reelsSavedActive"))}</span> : null}
        </span>
      </Pressable>
      <span className="ts-rfe-saved__actions">
        {onRename !== null ? <IconButton icon="edit" size="sm" variant="muted" label={text("browseSavedRename", { name })} pin={pins?.rename} onPress={onRename} /> : null}
        {onDelete !== null ? <IconButton icon="delete" size="sm" variant="muted" label={text("browseSavedDelete", { name })} pin={pins?.remove} onPress={onDelete} /> : null}
      </span>
    </div>
  );
}

function noop(): void { /* a decorative radio has no change of its own */ }

/** C-RF29: six rows shaped like a saved row, no words (D189, D212); the screen reader hears one label. */
export function ReelsSavedPlaceholder(): React.ReactElement {
  const rows: React.ReactElement[] = [];
  for (let i = 0; i < REELS_SAVED_PLACEHOLDER_ROWS; i++) {
    rows.push(
      <div key={i} className="ts-rfe-saved__skel" aria-hidden="true">
        <span className="ts-skeleton ts-skeleton--circle" />
        <span className="ts-rfe-saved__skel-line"><span className="ts-skeleton ts-skeleton--text" style={{ width: i % 2 === 0 ? "55%" : "40%" }} /></span>
      </div>,
    );
  }
  return <div data-component="C-RF29" role="status" aria-busy="true" aria-label={resolveText(text("reelsLoading"))}>{rows}</div>;
}

/** The kinds of question (C-RF30). */
export type ReelsSavedAskKind = "save" | "replace" | "rename" | "delete";

export interface ReelsSavedFormProps {
  readonly kind: ReelsSavedAskKind;
  /** The text in the name field (save, rename). */
  readonly name: string;
  readonly onName: (v: string) => void;
  /** The name of the filter asked about (replace, delete). */
  readonly targetName: string;
  /** Under the field (save, rename) or under the question (replace, delete). */
  readonly error: Text | null;
  /** A write is running: both buttons disabled. */
  readonly busy: boolean;
  readonly onAction: () => void;
  readonly onCancel: () => void;
  /** Gallery only. */
  readonly pins?: { readonly cancel?: PinnedState; readonly action?: PinnedState; readonly field?: PinnedState };
  /** Gallery only: do not take the focus when it opens. */
  readonly quiet?: boolean;
}

/** C-RF30 (and C-RF32's write messages): the question in place of the row. Save and rename: a name field (Enter acts, Escape and
 *  Back close the question through the view's back handler); replace and delete: a line. Cancel and the action (red for
 *  replace and delete). */
export function ReelsSavedForm(props: ReelsSavedFormProps): React.ReactElement {
  const { kind, name, onName, targetName, error, busy, onAction, onCancel, pins, quiet } = props;
  const field = kind === "save" || kind === "rename";
  const rootRef = React.useRef<HTMLDivElement>(null);
  // the question opens in view; a line question (replace, delete) takes the focus on Cancel, the safe answer
  React.useEffect(() => {
    const el = rootRef.current;
    if (el === null) return;
    try { el.scrollIntoView({ block: "nearest" }); } catch { /* no layout (tests) */ }
    if (quiet === true) return;
    if (!field) { const b = el.querySelector<HTMLElement>(".ts-rf-ask__actions button"); if (b) b.focus({ preventScroll: true }); }
  }, [field, quiet]);
  const label =
    kind === "save" ? text("browseSavedSaveTitle") : kind === "rename" ? text("browseSavedRenameTitle")
      : kind === "replace" ? text("browseSavedReplaceTitle") : text("browseSavedDeleteTitle");
  const actionText =
    kind === "save" ? text("browseSavedSaveAction") : kind === "rename" ? text("browseSavedRenameAction")
      : kind === "replace" ? text("browseSavedReplace") : text("browseSavedDeleteConfirm");
  const danger = kind === "replace" || kind === "delete";
  return (
    <div ref={rootRef} className="ts-rf-ask ts-rfe-form" data-component="C-RF30" role="group" aria-label={resolveText(label)}>
      {kind === "delete" ? <h4 className="ts-rfe-form__title">{resolveText(text("browseSavedDeleteTitle"))}</h4> : null}
      {field ? (
        <TextField look="outline" label={text("browseSavedNameLabel")} value={name} onChange={onName} onSubmit={() => onAction()}
          error={error} autoFocus={quiet !== true} pin={pins?.field} />
      ) : (
        <>
          <p className="ts-rfe-form__body">
            {resolveText(kind === "replace" ? text("browseSavedReplaceBody", { name: targetName }) : text("browseSavedDeleteBody", { name: targetName }))}
          </p>
          {error !== null ? <p className="ts-rfe-form__msg" role="alert">{resolveText(error)}</p> : null}
        </>
      )}
      <div className="ts-rf-ask__actions">
        <Button variant="text" text={text("browseCancel")} disabled={busy} pin={pins?.cancel} onPress={onCancel} />
        <Button variant={danger ? "dangerFilled" : "filled"} text={actionText} disabled={busy} pin={pins?.action} onPress={onAction} />
      </div>
    </div>
  );
}

/** C-RF26: the row "Save current filter" (no chevron: it opens a question in place, not a view). */
export function ReelsSaveCurrentRow(props: { readonly onPress: () => void; readonly pin?: PinnedState }): React.ReactElement {
  return (
    <Pressable className="ts-window-row ts-window-row--tall" componentId="C-RF26" pin={props.pin} onPress={props.onPress}
      attrs={{ "data-saved-save": "true" }}>
      <span className="ts-window-row__lead"><Icon name="save" /></span>
      <span className="ts-window-row__text"><span className="ts-window-row__label">{resolveText(text("browseSavedSaveCurrent"))}</span></span>
    </Pressable>
  );
}

/** Calls `onNear` when the zero-height marker comes within 200 px of the scrolling view (the next page of 40 rows). */
function NearEnd(props: { readonly onNear: () => void }): React.ReactElement {
  const ref = React.useRef<HTMLSpanElement>(null);
  const cb = React.useRef(props.onNear);
  cb.current = props.onNear;
  React.useEffect(() => {
    const el = ref.current;
    if (el === null) return undefined;
    if (typeof IntersectionObserver === "undefined") { cb.current(); return undefined; }
    let root: HTMLElement | null = null;
    for (let p = el.parentElement; p !== null; p = p.parentElement) {
      const o = getComputedStyle(p).overflowY;
      if (o === "auto" || o === "scroll") { root = p; break; }
    }
    const io = new IntersectionObserver((entries) => { for (const e of entries) if (e.isIntersecting) { cb.current(); return; } },
      { root, rootMargin: "200px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return <span ref={ref} className="ts-rfe-saved__more" aria-hidden="true" />;
}

// ---------------------------------------------------------------------------------------------------------------------
// The view
// ---------------------------------------------------------------------------------------------------------------------

type Ask =
  | { readonly kind: "none" }
  | { readonly kind: "save" }
  | { readonly kind: "replace"; readonly target: SavedFilter }
  | { readonly kind: "rename"; readonly target: SavedFilter }
  | { readonly kind: "delete"; readonly target: SavedFilter };

/** Gallery and test seeds of the view's own state. */
export interface ReelsSavedSeed {
  readonly ask?: Ask;
  readonly name?: string;
  readonly error?: Text | null;
  readonly busy?: boolean;
}
/** Gallery only: forced hover / focus looks. */
export interface ReelsSavedViewPins {
  readonly save?: PinnedState;
  /** By saved filter id. */
  readonly rows?: Readonly<Record<string, ReelsSavedRowPins>>;
  readonly retry?: PinnedState;
}

export interface ReelsSavedViewProps {
  readonly list: ReelsSavedListData;
  /** isSavedFilterSelected: the same id when both are known, else the same name. */
  readonly isActive: (f: SavedFilter) => boolean;
  /** The active saved filter's name (the name Save offers first), or null. */
  readonly activeName: string | null;
  /** Writes a new saved filter named `name`, over `replaceId` when given. */
  readonly save: (name: string, replaceId: string | null) => Promise<Result<SavedFilter>>;
  /** Writes `filter` back under `name`. */
  readonly rename: (filter: SavedFilter, name: string) => Promise<Result<SavedFilter>>;
  /** Destroys the saved filter with this id. */
  readonly remove: (id: string) => Promise<Result<boolean>>;
  /** A row that is not the active one was chosen (the caller applies it and goes back to the main view). */
  readonly apply: (f: SavedFilter) => void;
  /** A save finished: the saved filter becomes the active one (the caller dispatches and goes back to the main view). */
  readonly onSaved: (f: SavedFilter) => void;
  /** A rename finished: read the saved filters again. */
  readonly onRenamed: () => void;
  /** A delete finished. */
  readonly onDeleted: (id: string) => void;
  /** Retry of a failed read (the caller asks the machine to read again). */
  readonly onRetry: () => void;
  readonly toasts: ToastHost;
  /** Goes out for every finished write, even when the view was closed meanwhile. */
  readonly onChanged?: (change: ReelsSavedChange) => void;
  /** ReelsFilterSlotContext.setBackHandler: an open question closes first. */
  readonly setBackHandler: (fn: (() => boolean) | null) => void;
  readonly seed?: ReelsSavedSeed;
  readonly pins?: ReelsSavedViewPins;
}

const asFailure = (e: unknown): Result<never> => ({ ok: false, error: { kind: "unknown", message: e instanceof Error ? e.message : String(e) } });

/** The Saved view body (inside the window's scrolling body, under its header). */
export function ReelsSavedView(props: ReelsSavedViewProps): React.ReactElement {
  const { list, isActive, activeName, toasts, setBackHandler, seed, pins } = props;
  const [ask, setAsk] = React.useState<Ask>(seed?.ask ?? { kind: "none" });
  const [name, setName] = React.useState(seed?.name ?? "");
  const [error, setError] = React.useState<Text | null>(seed?.error ?? null);
  const [busy, setBusy] = React.useState(seed?.busy ?? false);
  const [pages, setPages] = React.useState(1);
  const busyRef = React.useRef(false);
  const mounted = React.useRef(true);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const focusAfter = React.useRef<{ readonly id: string | null; readonly act: "rename" | "delete" | "save" } | null>(null);
  const propsRef = React.useRef(props);
  propsRef.current = props;
  React.useEffect(() => () => { mounted.current = false; }, []);

  const close = (): void => { setAsk({ kind: "none" }); setError(null); };
  const cancel = (): void => {
    const a = ask;
    focusAfter.current = a.kind === "rename" || a.kind === "delete" ? { id: a.target.id, act: a.kind } : { id: null, act: "save" };
    close();
  };
  const start = (a: Ask, text0 = ""): void => {
    focusAfter.current = null;
    setAsk(a); setError(null); setName(text0);
  };

  // D47: an open question closes first (the window's Back handler)
  const cancelRef = React.useRef(cancel);
  cancelRef.current = cancel;
  const askOpen = ask.kind !== "none";
  React.useEffect(() => {
    if (!askOpen) { setBackHandler(null); return undefined; }
    setBackHandler(() => { cancelRef.current(); return true; });
    return () => setBackHandler(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [askOpen]);

  // a question about a filter that left the list (deleted elsewhere) is gone with it
  React.useEffect(() => {
    if ((ask.kind === "rename" || ask.kind === "delete") && !list.filters.some((f) => f.id === ask.target.id)) close();
  }, [list.filters, ask]);

  // focus returns to the control that opened the question once it closes
  React.useEffect(() => {
    const f = focusAfter.current;
    if (f === null || ask.kind !== "none") return;
    focusAfter.current = null;
    const root = rootRef.current;
    if (root === null) return;
    let el: HTMLElement | null = null;
    if (f.act === "save" || f.id === null) el = root.querySelector<HTMLElement>("[data-saved-save]");
    else {
      const row = Array.from(root.querySelectorAll<HTMLElement>("[data-saved-id]")).find((r) => r.getAttribute("data-saved-id") === f.id);
      const buttons = row ? row.querySelectorAll<HTMLElement>(".ts-rfe-saved__actions button") : null;
      el = buttons ? (f.act === "rename" ? buttons[0] : buttons[1]) ?? null : null;
    }
    (el ?? root.querySelector<HTMLElement>("[data-saved-save]"))?.focus({ preventScroll: true });
  }, [ask]);

  /** Runs one write. A second one while it runs is refused. */
  const write = async <T,>(action: ReelsSavedAction, call: () => Promise<Result<T>>,
    onOk: (value: T) => { readonly toast: string | null; readonly change?: ReelsSavedChange | null; readonly after: () => void;
      readonly focus: { readonly id: string | null; readonly act: "rename" | "delete" | "save" } | null }): Promise<void> => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    let r: Result<T>;
    try { r = await call(); } catch (e) { r = asFailure(e); }
    busyRef.current = false;
    if (r.ok) {
      const done = onOk(r.value);
      if (done.change) propsRef.current.onChanged?.(done.change); // goes out even if the view closed meanwhile
      if (!mounted.current) return; // the write completed; the view just does not update
      setBusy(false);
      focusAfter.current = done.focus;
      close();
      done.after();
      if (done.toast !== null) toasts.show({ text: reelsSavedToastText(action, done.toast) });
    } else {
      if (!mounted.current) return;
      setBusy(false);
      setError(reelsSavedWriteFailedText(action, r.error));
    }
  };

  const doSave = (replace: boolean): void => {
    const c = reelsSavedCheckSave(name, list.filters, replace);
    if (c.kind === "empty") { setError(text("browseSavedNameEmpty")); return; }
    if (c.kind === "replace") { setAsk({ kind: "replace", target: c.target }); setError(null); return; }
    void write("save", () => props.save(c.name, c.replaceId), (f) => ({
      toast: f.name,
      change: c.replaceId !== null ? { kind: "renamed", id: c.replaceId, name: f.name } : { kind: "saved", id: f.id, name: f.name },
      after: () => props.onSaved(f),
      focus: null,
    }));
  };
  const doRename = (): void => {
    if (ask.kind !== "rename") return;
    const target = ask.target;
    const c = reelsSavedCheckRename(name, target, list.filters);
    if (c.kind === "empty") { setError(text("browseSavedNameEmpty")); return; }
    if (c.kind === "taken") { setError(text("browseSavedNameTaken")); return; }
    if (c.kind === "unchanged") { cancel(); return; }
    void write("rename", () => props.rename(target, c.name), (f) => ({
      toast: f.name,
      change: target.id !== null ? { kind: "renamed", id: target.id, name: f.name } : null,
      after: () => props.onRenamed(),
      focus: { id: target.id, act: "rename" },
    }));
  };
  const doDelete = (): void => {
    if (ask.kind !== "delete" || ask.target.id === null) return;
    const target = ask.target;
    const id = target.id as string;
    void write("delete", () => props.remove(id), (done) => ({
      toast: done ? target.name : null,
      change: done ? { kind: "deleted", id } : null,
      after: () => { if (done) props.onDeleted(id); },
      focus: { id: null, act: "save" },
    }));
  };

  const form = (kind: ReelsSavedAskKind, targetName: string, onAction: () => void): React.ReactElement => (
    <ReelsSavedForm kind={kind} name={name} onName={(v) => { setName(v); if (error !== null) setError(null); }} targetName={targetName}
      error={error} busy={busy} onAction={onAction} onCancel={cancel} quiet={seed !== undefined} />
  );

  const phase = reelsSavedPhase(list);
  const visible = reelsSavedVisible(list, pages);
  const arrowKeys = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const t = e.target as HTMLElement;
    if (!t.matches || !t.matches("[data-saved-main]")) return;
    const all = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("[data-saved-main]"));
    const i = all.indexOf(t);
    const next = all[e.key === "ArrowDown" ? i + 1 : i - 1];
    if (next) { e.preventDefault(); next.focus(); }
  };

  return (
    <div ref={rootRef} className="ts-rfe-saved-view">
      {ask.kind === "save" ? form("save", "", () => doSave(false))
        : ask.kind === "replace" ? form("replace", ask.target.name, () => doSave(true))
          : <ReelsSaveCurrentRow pin={pins?.save} onPress={() => start({ kind: "save" }, activeName ?? "")} />}
      <ReelsNote>{text("reelsSavedNote")}</ReelsNote>
      {phase === "loading" ? <ReelsSavedPlaceholder /> : null}
      {phase === "error" ? (
        <StateBlock componentId="C-RF32" kind="error" look="compact" title={text("browseEditorLookupFailed")}
          action={{ text: text("browseRetry"), onPress: props.onRetry }} actionPin={pins?.retry} />
      ) : null}
      {phase === "empty" ? <p className="ts-rfe-saved__empty" data-component="C-RF32">{resolveText(text("reelsSavedNone"))}</p> : null}
      {phase === "content" ? (
        <div role="radiogroup" aria-label={resolveText(text("reelsFilterSavedTitle"))} data-component="C-RF27" onKeyDown={arrowKeys}>
          {visible.rows.map((f) => {
            const asking = (ask.kind === "rename" || ask.kind === "delete") && ask.target.id === f.id;
            if (asking) return <React.Fragment key={f.id}>{ask.kind === "rename" ? form("rename", f.name, doRename) : form("delete", f.name, doDelete)}</React.Fragment>;
            const v = reelsSavedRowView(f, isActive);
            return (
              <ReelsSavedRow key={f.id} id={v.id} name={v.name} active={v.active} pins={pins?.rows?.[f.id]}
                onSelect={() => { if (!v.active) props.apply(f); }}
                onRename={() => start({ kind: "rename", target: f }, f.name)}
                onDelete={() => start({ kind: "delete", target: f })} />
            );
          })}
          {visible.hasMore ? <NearEnd key={visible.rows.length} onNear={() => setPages((p) => p + 1)} /> : null}
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The connected slot (the real writes)
// ---------------------------------------------------------------------------------------------------------------------

/** What the Reels assembly binds when it builds `slots.saved`. */
export interface ReelsSavedSlotDeps {
  /** The data layer's GraphQL client (StashData.gql): SaveFilter and DestroySavedFilter, one request each, never retried. */
  readonly gql: Pick<GqlClient, "request">;
  readonly toasts: ToastHost;
  /** Goes out for every finished write (Feed and Home keep their saved filter names current from it). */
  readonly onChanged?: (change: ReelsSavedChange) => void;
  /** The clock for the "recently added" boundary of the picks (default Date.now). */
  readonly now?: () => number;
}

function ConnectedSaved(props: { readonly ctx: ReelsFilterSlotContext; readonly deps: ReelsSavedSlotDeps }): React.ReactElement {
  const { ctx, deps } = props;
  const s = ctx.state;
  const list: ReelsSavedListData = { filters: s.savedFilters, loading: s.savedFiltersLoading, failure: s.savedFiltersFailure, reads: s.savedFiltersReads };
  const saved = reelsFilterIsSaved(s.filter);
  const ctxRef = React.useRef(ctx);
  ctxRef.current = ctx;
  const send = async (input: SaveFilterInput): Promise<Result<SavedFilter>> => {
    const r = await deps.gql.request("SaveFilter", { input });
    return r.ok ? { ok: true, value: parseSavedFilter(r.value.saveFilter) } : r;
  };
  return (
    <ReelsSavedView
      list={list}
      isActive={(f) => reelsIsSavedFilterSelected(s, f)}
      activeName={saved ? s.filter.name : null}
      save={(name, replaceId) => {
        const c = ctxRef.current;
        return send(reelsSavedDraft({
          id: replaceId, name, picks: c.picks, base: reelsFilterSceneFilter(c.state.filter), sort: c.state.sort, nowMs: (deps.now ?? Date.now)(),
        }));
      }}
      rename={(f, name) => send(reelsSavedRenameInput(f, name))}
      remove={async (id) => {
        const r = await deps.gql.request("DestroySavedFilter", { input: { id } });
        return r.ok ? { ok: true, value: r.value.destroySavedFilter } : r;
      }}
      apply={(f) => { ctx.dispatch({ type: "ReelsSavedFilterSelected", filter: f }); ctx.home(); }}
      onSaved={(f) => { ctxRef.current.dispatch({ type: "ReelsSavedFilterSaved", filter: f }); ctxRef.current.home(); }}
      onRenamed={() => ctxRef.current.dispatch({ type: "ReelsReloadSavedFilters" })}
      onDeleted={(id) => ctxRef.current.dispatch({ type: "ReelsSavedFilterDeleted", id })}
      onRetry={() => ctx.dispatch({ type: "ReelsReloadSavedFilters" })}
      toasts={deps.toasts}
      onChanged={deps.onChanged}
      setBackHandler={(fn) => ctxRef.current.setBackHandler(fn)}
    />
  );
}

/** The slot for ReelsFilterSlots.saved: the Saved view wired to the machine's state, its intents and the real writes. */
export function reelsSavedSlot(deps: ReelsSavedSlotDeps): NonNullable<ReelsFilterSlots["saved"]> {
  return (ctx: ReelsFilterSlotContext) => <ConnectedSaved ctx={ctx} deps={deps} />;
}
