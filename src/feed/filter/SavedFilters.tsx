/**
 * FD-11e SavedFilters.tsx: the Feed's saved-filters sheet and everything it opens, on Stash's OWN saved filters.
 *   C-F110 the sheet body (title "Saved filters", the Save row, the name search over 10 filters, the rows; loading, error,
 *          empty), C-F111 a saved row and the Save row, C-F112 the name search, C-F49 the per-type pick (one pick per type;
 *          the highlighted row), C-F50 the whole flow (sheet, name dialog, replace and delete questions, toasts).
 * The questions are NameDialog.tsx's (C-F113, C-F114, C-F115); the rules, the server functions and the page event are
 * savedHost.ts's. App: features/browse/ui/browse_sheets.dart (showSavedFiltersSheetFor, _SavedFiltersBody, promptSaveCurrent,
 * promptRenameSaved, confirmDeleteSaved) and features/feed/ui/feed_saved_filters.dart (FeedSavedHost), D161, D255.
 *
 * What the app does, and this port follows (the app wins over the prototype; the differences are in the hand-back):
 *  - Top to bottom: the Save row ("Save current filter"), then the name search ONLY when the list has more than 10 filters,
 *    then the saved filters of the shown type (Scenes or Galleries: the server's SCENES / GALLERIES ones) in the server's
 *    order (no sorting). A row: bookmark icon, the name, a check mark and bold text on the highlighted one, Rename and Delete
 *    buttons beside it (not inside). There is no default-filter pin in the Feed (canSetDefault false).
 *  - Pick: a row that is not highlighted closes the sheet and dispatches `pickSaved` (the panel replaces this type's
 *    criteria and search chip, records the pick and applies); the highlighted one closes the sheet and dispatches `clearPick`.
 *    The highlight counts only while the type's draft criteria and search chip still equal the pick's (panelState.activePick).
 *    The sheet does NOT close after a save, rename or delete (the app's sheet stays under its dialogs).
 *  - Save: the name dialog (field pre-filled with the highlighted pick's name); blank -> "Enter a name."; a name another saved
 *    filter has (case-insensitive) -> "Replace saved filter?"; Replace writes over that id keeping its sort, page size and
 *    display options; a new name creates a filter with the draft's criteria of this type, the search in effect and the
 *    type's default sort. On success: `savedDone{id, name}` (the pick), toast Saved “name”, the list is read again. A Replace
 *    also dispatches `savedRenamed` (the name's case may differ).
 *  - Rename: the name dialog pre-filled; blank -> "Enter a name."; another filter's name -> "Name already used"; the same
 *    name -> nothing happens; else the whole stored filter is written back under the new name (see savedRenameInput: an
 *    unreadable criterion is kept byte for byte); `savedRenamed`, toast Renamed to name, the list is read again.
 *  - Delete: "Delete saved filter?" with the name; on success `savedDeleted{id}` (the pick goes, the criteria stay on screen,
 *    unlinked), toast Deleted “name”, the list is read again. No Undo (the app has none).
 *  - ONE WRITE AT A TIME: a second write while one runs is REFUSED (not queued): the Save, Rename and Delete controls are
 *    disabled and the open dialog's confirm shows its spinner. A failed write shows the app's toast ("Couldn't save" when the
 *    server could not be reached, else the action's own text), closes the question (as the app's dialog is gone by then) and
 *    leaves the list as the server has it. A write that completes after the sheet closed (or after this component left the
 *    page) still dispatches its result to the panel's state and fires the page event; only the view's own state is skipped.
 *  - The list is read the first time the sheet opens for a type, after each of our own writes, on Retry, and when another
 *    screen fires "toasty:saved-filters-changed" (while the sheet is open at once; otherwise at the next open). The cache is
 *    per type and dropped when `serverKey` changes (the app's active server provider).
 *  - Keyboard: every control is a native button or field; the rows are a radiogroup (role radio, aria-checked on the
 *    highlighted one; Up/Down/Home/End move between rows, Enter or Space chooses); Enter in the name field saves; Escape and
 *    Back close one layer (dialog, then sheet) through the page's OverlayHistory.
 */
import * as React from "react";
import type { Result } from "../../core/api";
import type { SavedFilter } from "../../filters/api";
import { criteriaOfKind } from "../../filters/ui/panelState";
import type { PanelAction, PanelKind, PanelState } from "../../filters/ui/panelState";
import type { PinnedState, Text, ToastHost } from "../../ui/props";
import type { OverlayHistory } from "../../shell/api";
import { IconButton } from "../../ui/IconButton";
import { Pressable, classes } from "../../ui/Pressable";
import { Sheet } from "../../ui/Sheet";
import { Spinner } from "../../ui/Spinner";
import { StateBlock } from "../../ui/StateBlock";
import { TextField } from "../../ui/TextField";
import { resolveText, text } from "../../ui/text";
import { FeedSavedDeleteDialog, FeedSavedNameDialog, FeedSavedReplaceDialog } from "./NameDialog";
import type { FeedSavedDialogExtras } from "./NameDialog";
import {
  EMPTY_SAVED_LIST, fireSavedChanged, panelActionForChange, savedActiveId, savedActiveName, savedChangeOf, savedCheckRename,
  savedCheckSave, savedFailureText, savedNeedle, savedPhase, savedRenameInput, savedSearchInEffect, savedSearchShown,
  savedSuccessText, savedVisibleRows, savedWriteInput, SAVED_FILTERS_EVENT,
} from "./savedHost";
import type { FeedSavedListData, FeedSavedServer, SavedAction } from "./savedHost";

// ---------------------------------------------------------------------------------------------------------------------
// Pieces (presentational: the gallery and the tests draw these with fixed data and no Stash)
// ---------------------------------------------------------------------------------------------------------------------

/** Gallery-only forced looks. */
export interface FeedSavedRowPins {
  readonly row?: PinnedState;
  readonly rename?: PinnedState;
  readonly remove?: PinnedState;
}

export interface FeedSavedRowProps {
  readonly id: string;
  readonly name: string;
  /** The highlighted row: the pick whose criteria and chip still equal the draft's (BS-009, BS-039). */
  readonly active: boolean;
  readonly onSelect: () => void;
  readonly onRename: () => void;
  readonly onDelete: () => void;
  /** A write is running: the three controls wait (one write at a time). */
  readonly disabled?: boolean;
  readonly pins?: FeedSavedRowPins;
}

/** C-F111 (saved row), C-F49 (the pick's highlight): bookmark mark, the name (wraps), a check mark when highlighted, and the
 *  Rename and Delete buttons BESIDE the row, not inside it (a button inside a button is not valid). The row is a radio of the
 *  list's radiogroup. */
export function FeedSavedRow(props: FeedSavedRowProps): React.ReactElement {
  const { id, name, active, onSelect, onRename, onDelete, disabled, pins } = props;
  return (
    <div className="ts-fs-saved__row" data-component="C-F111" data-saved-id={id}>
      <Pressable className={classes("ts-option-row", active && "is-selected")} pin={pins?.row} disabled={disabled} onPress={onSelect}
        attrs={{ role: "radio", "aria-checked": active ? "true" : "false", "data-saved-main": "true" }}>
        <span className="ts-icon ts-icon--bookmark ts-option-row__icon" aria-hidden="true" />
        <span className="ts-option-row__text">{name}</span>
        <span className="ts-icon ts-icon--check ts-option-row__check" aria-hidden="true" />
      </Pressable>
      <span className="ts-fs-saved__actions">
        <IconButton icon="edit" size="sm" variant="muted" label={text("browseSavedRename", { name })} pin={pins?.rename} disabled={disabled} onPress={onRename} />
        <IconButton icon="delete" size="sm" variant="muted" label={text("browseSavedDelete", { name })} pin={pins?.remove} disabled={disabled} onPress={onDelete} />
      </span>
    </div>
  );
}

/** C-F111 (Save row): "Save current filter"; always first; never highlighted. The app's icon is a save mark (Icons.save_outlined);
 *  the web icon set has none, so the add mark of the prototype's C-F50 drawing stands in. */
export function FeedSaveCurrentRow(props: { readonly onPress: () => void; readonly disabled?: boolean; readonly pin?: PinnedState }): React.ReactElement {
  return (
    <Pressable className="ts-option-row" componentId="C-F111" pin={props.pin} disabled={props.disabled} onPress={props.onPress}
      attrs={{ "data-saved-save": "true" }}>
      <span className="ts-icon ts-icon--add ts-option-row__icon" aria-hidden="true" />
      <span className="ts-option-row__text">{resolveText(text("browseSavedSaveCurrent"))}</span>
    </Pressable>
  );
}

/** C-F112: the name search under the Save row (dense field, search icon, hint "Search"). Shown only above 10 filters (the
 *  body decides). The app's field has no clear button. */
export function FeedSavedSearch(props: { readonly value: string; readonly onChange: (v: string) => void; readonly pin?: PinnedState }): React.ReactElement {
  return (
    <div className="ts-fsv-search" data-component="C-F112">
      <TextField icon="search" inputMode="search" placeholder={text("browseSearchHint")} value={props.value} onChange={props.onChange} pin={props.pin} />
    </div>
  );
}

export interface FeedSavedBodyProps {
  readonly list: FeedSavedListData;
  /** The highlighted row's id (savedActiveId), or null. */
  readonly activeId: string | null;
  readonly searchText: string;
  readonly onSearch: (v: string) => void;
  /** A row was chosen: the caller closes the sheet, then picks (or clears when the row is the highlighted one). */
  readonly onSelect: (f: SavedFilter, wasActive: boolean) => void;
  readonly onSaveCurrent: () => void;
  readonly onRename: (f: SavedFilter) => void;
  readonly onDelete: (f: SavedFilter) => void;
  readonly onRetry: () => void;
  /** A write is running. */
  readonly busy?: boolean;
  /** Gallery only. */
  readonly pins?: {
    readonly save?: PinnedState;
    readonly search?: PinnedState;
    readonly retry?: PinnedState;
    /** By saved filter id. */
    readonly rows?: Readonly<Record<string, FeedSavedRowPins>>;
  };
}

/** C-F110: the sheet's body: the Save row, then (by phase) the spinner, the error with Retry, the empty text, or the optional
 *  name search and the rows. */
export function FeedSavedBody(props: FeedSavedBodyProps): React.ReactElement {
  const { list, activeId, searchText, onSearch, onSelect, onSaveCurrent, onRename, onDelete, onRetry, busy, pins } = props;
  const phase = savedPhase(list);
  const count = list.filters.length;
  const needle = savedNeedle(searchText, count);
  const rows = phase === "content" ? savedVisibleRows(list.filters, needle) : [];
  const arrowKeys = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key) || e.altKey || e.ctrlKey || e.metaKey) return;
    const t = e.target as HTMLElement;
    if (!t.matches || !t.matches("[data-saved-main]")) return;
    const all = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("[data-saved-main]:not(:disabled)"));
    const i = all.indexOf(t);
    if (i < 0) return;
    const next = e.key === "Home" ? all[0] : e.key === "End" ? all[all.length - 1] : all[(i + (e.key === "ArrowDown" ? 1 : -1) + all.length) % all.length];
    if (next) { e.preventDefault(); next.focus(); }
  };
  return (
    <div className="ts-fsv-body" data-component="C-F110" data-state={phase}>
      <FeedSaveCurrentRow onPress={onSaveCurrent} disabled={busy} pin={pins?.save} />
      {phase === "loading" ? (
        <div className="ts-fsv-wait"><Spinner label={text("reelsLoading")} /></div>
      ) : null}
      {phase === "error" ? (
        <StateBlock kind="error" look="compact" title={text("browseSavedLoadError")} action={{ text: text("browseRetry"), onPress: onRetry }} actionPin={pins?.retry} />
      ) : null}
      {phase === "empty" ? <p className="ts-fsv-empty">{resolveText(text("browseSavedEmpty"))}</p> : null}
      {phase === "content" ? (
        <>
          {savedSearchShown(count) ? <FeedSavedSearch value={searchText} onChange={onSearch} pin={pins?.search} /> : null}
          <div role="radiogroup" aria-label={resolveText(text("browseSavedTitle"))} onKeyDown={arrowKeys}>
            {rows.map((f, i) => {
              const id = f.id ?? "";
              const active = f.id !== null && f.id === activeId;
              return (
                <FeedSavedRow key={f.id ?? "no-id-" + i} id={id} name={f.name} active={active} disabled={busy} pins={pins?.rows?.[id]}
                  onSelect={() => onSelect(f, active)} onRename={() => onRename(f)} onDelete={() => onDelete(f)} />
              );
            })}
          </div>
        </>
      ) : null}
    </div>
  );
}

export interface FeedSavedSheetProps extends FeedSavedBodyProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly overlays?: OverlayHistory;
  /** Gallery only: drawn without focus handling, scroll lock or history entry. */
  readonly staticView?: boolean;
}

/** C-F110 / C-F50: the sheet: a card with the title "Saved filters" and the body. Escape, Back, the X and a click outside
 *  close it (the kit's Sheet). */
export function FeedSavedSheet(props: FeedSavedSheetProps): React.ReactElement | null {
  const { open, onClose, overlays, staticView, ...body } = props;
  return (
    <Sheet componentId="C-F50" open={open} flush title={text("browseSavedTitle")} onDismiss={onClose} overlays={overlays} staticView={staticView}>
      <FeedSavedBody {...body} />
    </Sheet>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The connected piece
// ---------------------------------------------------------------------------------------------------------------------

/** What the Feed assembly passes. */
export interface FeedSavedFiltersProps {
  /** The panel's state (panelState.ts): the shown type, the draft and the picks. */
  readonly state: PanelState;
  /** The panel's dispatch: this piece reports pickSaved, clearPick, savedDone, savedRenamed, savedDeleted. */
  readonly dispatch: (a: PanelAction) => void;
  /** The server functions: `feedSavedServer(stash.gql)` in the app, fixed functions in the gallery and tests. */
  readonly server: FeedSavedServer;
  /** The screen's one toast host. */
  readonly toasts: ToastHost;
  /** The screen's one OverlayHistory (Back and Escape close one layer). */
  readonly overlays?: OverlayHistory;
  /** The sheet is open: the panel's Saved chip sets it (its `onSaved`). */
  readonly open: boolean;
  /** Close the sheet: the sheet's own closings and a row choice call it. */
  readonly onClose: () => void;
  /** Changes when the active server changes: the held lists are dropped (the app's activeServerProvider). */
  readonly serverKey?: string | null;
}

type Ask =
  | { readonly kind: "none" }
  | { readonly kind: "save" }
  | { readonly kind: "replace"; readonly name: string }
  | { readonly kind: "rename"; readonly target: SavedFilter }
  | { readonly kind: "delete"; readonly target: SavedFilter };

type Lists = Readonly<Partial<Record<PanelKind, FeedSavedListData>>>;

const asFailure = (e: unknown): Result<never> => ({ ok: false, error: { kind: "unknown", message: e instanceof Error ? e.message : String(e) } });

/** The saved-filters sheet, its questions and its writes, connected to the panel's state (C-F49, C-F50, C-F110..C-F115). */
export function FeedSavedFilters(props: FeedSavedFiltersProps): React.ReactElement {
  const { state, open, onClose, overlays, serverKey } = props;
  const kind = state.kind;
  const [lists, setLists] = React.useState<Lists>({});
  const [searchText, setSearchText] = React.useState("");
  const [ask, setAsk] = React.useState<Ask>({ kind: "none" });
  const [name, setName] = React.useState("");
  const [error, setError] = React.useState<Text | null>(null);
  const [busy, setBusy] = React.useState(false);
  const busyRef = React.useRef(false);
  const mounted = React.useRef(true);
  const rootRef = React.useRef<HTMLDivElement>(null);
  // the latest props, read when an answer comes back (a write may finish after the sheet closed)
  const pr = React.useRef(props);
  pr.current = props;
  const listsRef = React.useRef<Lists>(lists);
  listsRef.current = lists;
  const readId = React.useRef(0);
  React.useEffect(() => () => { mounted.current = false; }, []);

  /** Reads one type's list. `keep`: a re-read after a write keeps the rows held while it runs; a first read and a Retry have
   *  none. A stale answer (a newer read began, or the server changed) is dropped. */
  const read = React.useCallback((k: PanelKind, keep: boolean): void => {
    const id = ++readId.current;
    setLists((cur) => {
      const held = cur[k] ?? EMPTY_SAVED_LIST;
      return { ...cur, [k]: keep ? { ...held, loading: true, failure: null } : { filters: [], loading: true, failure: null, reads: 0 } };
    });
    void (async () => {
      let r: Result<ReadonlyArray<SavedFilter>>;
      try { r = await pr.current.server.list(k); } catch (e) { r = asFailure(e); }
      if (!mounted.current || id !== readId.current) return;
      setLists((cur) => {
        const held = cur[k] ?? EMPTY_SAVED_LIST;
        return { ...cur, [k]: r.ok ? { filters: r.value, loading: false, failure: null, reads: held.reads + 1 } : { filters: [], loading: false, failure: r.error, reads: held.reads + 1 } };
      });
    })();
  }, []);

  // the first time the sheet opens for a type (and again for a type whose held list was dropped): read it
  React.useEffect(() => {
    if (!open) return;
    const held = listsRef.current[kind];
    if (held === undefined || (held.reads === 0 && !held.loading && held.failure === null)) read(kind, false);
  }, [open, kind, read]);

  // the active server changed: nothing held is this server's
  const serverRef = React.useRef(serverKey);
  React.useEffect(() => {
    if (serverRef.current === serverKey) return;
    serverRef.current = serverKey;
    readId.current++;
    setLists({});
    setAsk({ kind: "none" });
    if (pr.current.open) Promise.resolve().then(() => read(pr.current.state.kind, false));
  }, [serverKey, read]);

  // A window sheet closed: start the next opening clean (the search text, and a question left open).
  React.useEffect(() => {
    if (open) return;
    setSearchText("");
    setAsk({ kind: "none" });
    setError(null);
  }, [open]);

  // Reels, Home or a later shared bus wrote a saved filter: keep the picks current; the lists are read again (now when the
  // sheet is open, else at its next opening). Our own events carry source "feed".
  React.useEffect(() => {
    const on = (e: Event): void => {
      const c = savedChangeOf((e as CustomEvent).detail);
      if (c === null || c.source === "feed") return;
      const a = panelActionForChange(c);
      if (a !== null) pr.current.dispatch(a);
      if (pr.current.open) read(pr.current.state.kind, true);
      else setLists({}); // dropped: the next opening reads again
    };
    window.addEventListener(SAVED_FILTERS_EVENT, on);
    return () => window.removeEventListener(SAVED_FILTERS_EVENT, on);
  }, [read]);

  const list = lists[kind] ?? EMPTY_SAVED_LIST;
  const filters = list.filters;
  const activeId = savedActiveId(state);

  const focusSaveRow = (): void => {
    window.setTimeout(() => { rootRef.current?.ownerDocument.querySelector<HTMLElement>("[data-saved-save]")?.focus({ preventScroll: true }); }, 0);
  };

  /** Runs one write; a second while one runs is refused. `then` runs for a write that worked, before the view's own state. */
  const write = async <T,>(action: SavedAction, k: PanelKind, call: () => Promise<Result<T>>,
    onOk: (value: T) => { readonly toast: string | null; readonly dispatch: ReadonlyArray<PanelAction>; readonly change: Parameters<typeof fireSavedChanged>[0] | null; readonly reload: boolean } | null): Promise<void> => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    let r: Result<T>;
    try { r = await call(); } catch (e) { r = asFailure(e); }
    busyRef.current = false;
    const done = r.ok ? onOk(r.value) : null;
    if (done !== null) {
      // reported even when the sheet closed or this component left the page: the pick must not point at a missing filter
      for (const a of done.dispatch) pr.current.dispatch(a);
      if (done.change !== null) fireSavedChanged(done.change);
    }
    if (!mounted.current) return;
    setBusy(false);
    setAsk({ kind: "none" });
    setError(null);
    if (done !== null) {
      if (done.reload) read(k, true);
      if (done.toast !== null) pr.current.toasts.show({ text: savedSuccessText(action, done.toast) });
      if (action === "delete") focusSaveRow();
    } else {
      pr.current.toasts.show({ text: savedFailureText(action, r.ok ? null : r.error) });
    }
  };

  const startSave = (): void => {
    if (busyRef.current) return;
    setName(savedActiveName(state));
    setError(null);
    setAsk({ kind: "save" });
  };
  const startRename = (f: SavedFilter): void => {
    if (busyRef.current) return;
    setName(f.name);
    setError(null);
    setAsk({ kind: "rename", target: f });
  };
  const startDelete = (f: SavedFilter): void => {
    if (busyRef.current) return;
    setError(null);
    setAsk({ kind: "delete", target: f });
  };
  const cancelAsk = (): void => { setAsk({ kind: "none" }); setError(null); };

  /** promptSaveCurrent after the name: the replace question first when the name is taken, then the write. */
  const doSave = (replaceConfirmed: boolean, raw: string): void | Promise<void> => {
    const c = savedCheckSave(raw, filters, replaceConfirmed);
    if (c.kind === "empty") { setError(text("browseSavedNameEmpty")); return undefined; }
    if (c.kind === "replace") { setError(null); setAsk({ kind: "replace", name: c.name }); return undefined; }
    const k = kind;
    const draft = state.draft;
    if (draft === null) { cancelAsk(); return undefined; } // the window closed: nothing to save
    const criteria = criteriaOfKind(draft, k);
    const search = savedSearchInEffect(draft, k);
    const { replaceId } = c;
    return write("save", k, async () => {
      let old: SavedFilter | null = null;
      if (replaceId !== null) {
        // FeedSavedHost._toWrite: the stored filter is read again so its sort, page size and display options are kept
        const g = await pr.current.server.get(replaceId);
        old = g.ok ? g.value : null;
      }
      return pr.current.server.save(savedWriteInput({ kind: k, name: c.name, criteria, search, id: replaceId, old }));
    }, (f) => ({
      toast: f.name,
      dispatch: [
        ...(f.id !== null ? [{ type: "savedDone", id: f.id, name: f.name } as PanelAction] : []),
        // a Replace can change the name's case only: that is a rename too (feed_saved_filters.dart :245-249)
        ...(replaceId !== null ? [{ type: "savedRenamed", id: replaceId, name: f.name } as PanelAction] : []),
      ],
      change: replaceId !== null ? { kind: "renamed", id: replaceId, name: f.name } : { kind: "saved", id: f.id, name: f.name },
      reload: true,
    }));
  };
  const doRename = (raw: string): void | Promise<void> => {
    if (ask.kind !== "rename") return undefined;
    const target = ask.target;
    const c = savedCheckRename(raw, target, filters);
    if (c.kind === "empty") { setError(text("browseSavedNameEmpty")); return undefined; }
    if (c.kind === "taken") { setError(text("browseSavedNameTaken")); return undefined; }
    if (c.kind === "unchanged" || target.id === null) { cancelAsk(); return undefined; }
    const id = target.id;
    return write("rename", kind, () => pr.current.server.save(savedRenameInput(target, c.name)), (f) => ({
      toast: f.name,
      dispatch: [{ type: "savedRenamed", id, name: f.name }],
      change: { kind: "renamed", id, name: f.name },
      reload: true,
    }));
  };
  const doDelete = (): void | Promise<void> => {
    if (ask.kind !== "delete" || ask.target.id === null) { cancelAsk(); return undefined; }
    const target = ask.target;
    const id = target.id as string;
    return write("delete", kind, () => pr.current.server.remove(id), (ok) => (ok ? {
      toast: target.name,
      dispatch: [{ type: "savedDeleted", id }],
      change: { kind: "deleted", id },
      reload: true,
    } : null));
  };

  const onSelect = (f: SavedFilter, wasActive: boolean): void => {
    // BS-010 / BS-011: the sheet closes, then the filter is applied (or the type cleared when it was the highlighted one)
    onClose();
    pr.current.dispatch(wasActive ? { type: "clearPick" } : { type: "pickSaved", saved: f });
  };

  // the questions keep the words of what they asked while they leave (the dialog fades out after `ask` is gone)
  const lastTarget = React.useRef<{ readonly replace: string; readonly name: string }>({ replace: "", name: "" });
  if (ask.kind === "replace") lastTarget.current = { ...lastTarget.current, replace: ask.name };
  if (ask.kind === "delete") lastTarget.current = { ...lastTarget.current, name: ask.target.name };
  const lastMode = React.useRef<"save" | "rename">("save");
  if (ask.kind === "save" || ask.kind === "rename") lastMode.current = ask.kind;

  return (
    <div ref={rootRef} className="ts-fsv-root">
      <FeedSavedSheet
        open={open} onClose={onClose} overlays={overlays} list={list} activeId={activeId} searchText={searchText} onSearch={setSearchText}
        onSelect={onSelect} onSaveCurrent={startSave} onRename={startRename} onDelete={startDelete}
        onRetry={() => read(kind, false)} busy={busy} />
      <FeedSavedNameDialog
        open={ask.kind === "save" || ask.kind === "rename"} mode={lastMode.current} kind={kind} name={name}
        onName={(v) => { setName(v); if (error !== null) setError(null); }} error={error} busy={busy}
        onConfirm={() => (ask.kind === "rename" ? doRename(name) : doSave(false, name))}
        onCancel={cancelAsk} onDismiss={cancelAsk} overlays={overlays} />
      <FeedSavedReplaceDialog
        open={ask.kind === "replace"} name={lastTarget.current.replace} busy={busy}
        onConfirm={() => doSave(true, lastTarget.current.replace)} onCancel={cancelAsk} onDismiss={cancelAsk} overlays={overlays} />
      <FeedSavedDeleteDialog
        open={ask.kind === "delete"} name={lastTarget.current.name} busy={busy}
        onConfirm={doDelete} onCancel={cancelAsk} onDismiss={cancelAsk} overlays={overlays} />
    </div>
  );
}
