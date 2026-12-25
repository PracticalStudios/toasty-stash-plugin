// The watch page's one search picker (D93 2 / 2b / 3 B / 4 A / 5 A; the app's picker lib/features/edit/ui/tag_picker.dart): tags, performers,
// galleries and groups are multi-select with Done; the studio is single-select with Save. The kit's anchored window, top to bottom:
//   chips of what is chosen (each with its X: untick), the search box (250 ms pause, 40 names), then the rows.
//   Search box empty: "Recent" (what this browser added lately, per kind, 5 shown), "Most used" (the server's own scene-count order, one page; not for
//   galleries) and the name list below them. Text typed: the matches. A tag that does not exist yet is offered as `Create "name"`, which asks first with the
//   name editable and then creates it on the server, ticked (tags only).
//   Rows carry the picture the app shows (performers, studios, groups); a tick on the right of the row is the check.
// The footer (Done / Save, or Cancel / Create in the confirm) is the window's own footer: it never scrolls away, and the window is as wide as it is.
// Nothing is written until Done / Save: then ONE write through the scene editor (sceneEditor.ts) and a toast with Undo.
// Keyboard: the search box first; Arrow Down / Up move between the rows (Home / End the first and last); Space or Enter ticks; Tab stays inside the
// window; Escape closes it and focus goes back to the control that opened it (AnchoredWindow's focusReturn).
import * as React from "react";
import type { GqlClient } from "../core/api";
import { createNameSource } from "../filters/names";
import { AnchoredWindow } from "../ui/AnchoredWindow";
import { Button } from "../ui/Button";
import { Chip } from "../ui/Chip";
import { Avatar } from "../ui/Performer";
import { Pressable } from "../ui/Pressable";
import { Spinner } from "../ui/Spinner";
import { TextField } from "../ui/TextField";
import { resolveText, text, webText } from "../ui/text";
import type { Text } from "../ui/props";
import { galleryName, useSceneEditorVersion } from "./sceneEditor";
import type { PickKind, PickRow, SceneEditor } from "./sceneEditor";
import { createTag } from "./sceneEditOps";

const PAGE = 40;
const TOP = 10;
const RECENT_SHOWN = 5;
const RECENT_KEPT = 20;
const SEARCH_DELAY_MS = 250;

const TITLE: Readonly<Record<PickKind, () => Text>> = {
  tag: () => webText("webScenePickTitleTag"), performer: () => webText("webScenePickTitlePerformer"), studio: () => webText("webScenePickTitleStudio"),
  gallery: () => webText("webScenePickTitleGallery"), group: () => webText("webScenePickTitleGroup"),
};

// ---- what this browser added lately, per kind (the app keeps the last ~20 tags per server; the browser's storage is per server already)
function recentKey(kind: PickKind): string { return "toasty.watch.recent." + kind; }
function readRecent(kind: PickKind): PickRow[] {
  try {
    const j = JSON.parse(window.localStorage.getItem(recentKey(kind)) || "[]") as unknown;
    return Array.isArray(j) ? (j as PickRow[]).filter((x) => x !== null && typeof x === "object" && typeof x.id === "string" && typeof x.name === "string").slice(0, RECENT_KEPT) : [];
  } catch { return []; }
}
function writeRecent(kind: PickKind, added: ReadonlyArray<PickRow>): void {
  if (added.length === 0) return;
  try {
    const ids = new Set(added.map((a) => a.id));
    const next = [...added.map((a) => ({ id: a.id, name: a.name, imageUrl: a.imageUrl })), ...readRecent(kind).filter((o) => !ids.has(o.id))].slice(0, RECENT_KEPT);
    window.localStorage.setItem(recentKey(kind), JSON.stringify(next));
  } catch { /* no storage: nothing is remembered */ }
}

/** One page of rows for the typed text. Tags, performers, studios and groups: the name search the filter windows use; galleries: the card query. */
async function searchRows(gql: GqlClient, kind: PickKind, q: string, most: boolean): Promise<PickRow[] | null> {
  if (kind === "gallery") {
    if (most) return [];
    const r = await gql.request("FindGalleriesCards", { filter: { q: q.trim() === "" ? undefined : q.trim(), page: 1, per_page: PAGE, sort: "title", direction: "ASC" } });
    if (!r.ok) return null;
    return r.value.findGalleries.galleries.map((g) => ({ id: g.id, name: galleryName(g), imageUrl: null }));
  }
  const r = await createNameSource(gql).search(most
    ? { kind, text: "", page: 1, perPage: TOP, withCounts: true, sort: "scenes_count" }
    : { kind, text: q, page: 1, perPage: PAGE, withCounts: false });
  if (!r.ok) return null;
  return r.value.rows.map((x) => ({ id: x.id, name: x.name, imageUrl: x.imageUrl }));
}

export interface ScenePickerProps {
  readonly kind: PickKind;
  readonly editor: SceneEditor;
  readonly gql: GqlClient;
  readonly open: boolean;
  /** The control the window hangs from; focus returns to `focusReturn` (default: it) when the window closes. */
  readonly anchor: HTMLElement | null;
  readonly focusReturn?: HTMLElement | null;
  readonly onClose: () => void;
}

interface Confirm { readonly name: string; readonly busy: boolean; readonly failed: boolean }

function RowView(props: { readonly kind: PickKind; readonly row: PickRow; readonly on: boolean; readonly media: (u: string | null) => string | null; readonly onToggle: () => void }): React.ReactElement {
  const { kind, row, on, media, onToggle } = props;
  const pic = kind === "performer" || kind === "studio" || kind === "group";
  return (
    <Pressable className={"ts-window-row ts-pick__row" + (on ? " is-selected" : "")} onPress={onToggle} labelText={row.name}
      attrs={{ role: "checkbox", "aria-checked": on ? "true" : "false", "data-testid": "scene-picker-row", "data-id": row.id }}>
      <span className={"ts-check ts-window-row__lead ts-pick__tick" + (on ? " is-checked" : "")} aria-hidden="true"><span className="ts-icon ts-icon--check" aria-hidden="true" /></span>
      {pic ? <span className="ts-window-row__lead ts-pick__face" aria-hidden="true"><Avatar name={row.name} imageUrl={media(row.imageUrl)} size="sm" square={kind !== "performer"} /></span> : null}
      <span className="ts-window-row__text"><span className="ts-window-row__label">{row.name}</span></span>
    </Pressable>
  );
}

/** The window's body, mounted only while open: the search, the rows. The picks and the create confirm live in ScenePicker (the footer needs them). */
function PickerBody(props: {
  readonly kind: PickKind; readonly gql: GqlClient; readonly editor: SceneEditor; readonly picked: ReadonlyArray<PickRow>; readonly confirm: Confirm | null;
  readonly toggle: (r: PickRow) => void; readonly onAskCreate: (name: string) => void; readonly onConfirmName: (name: string) => void; readonly created: number;
}): React.ReactElement {
  const { kind, gql, editor, picked, confirm, toggle } = props;
  const single = kind === "studio";
  const [query, setQuery] = React.useState("");
  const [rows, setRows] = React.useState<ReadonlyArray<PickRow> | null>(null);
  /** The trimmed text the rows in `rows` were read for: the Create row is offered only for the text now in the box (N2). */
  const [rowsFor, setRowsFor] = React.useState<string | null>(null);
  const [top, setTop] = React.useState<ReadonlyArray<PickRow>>([]);
  const [recent] = React.useState<ReadonlyArray<PickRow>>(() => readRecent(kind));
  const [failed, setFailed] = React.useState(false);
  const [attempt, setAttempt] = React.useState(0);
  const listRef = React.useRef<HTMLDivElement>(null);
  const rootRef = React.useRef<HTMLDivElement>(null);
  // The window puts focus on its first control (a chip's X when there are chips): the search box is where the user starts.
  React.useEffect(() => {
    // Until the user does something (a key, a click anywhere), focus belongs in the search box: the window's own first focus (a chip's X, the window
    // itself, nothing) is taken over. After that, focus stays wherever the user put it (a Tab, a click, a click outside).
    let moved = false;
    const mark = (): void => { moved = true; };
    document.addEventListener("keydown", mark, true);
    document.addEventListener("pointerdown", mark, true);
    const go = (): void => {
      const root = rootRef.current;
      if (moved || root === null) return;
      const win = root.closest(".ts-window");
      const i = root.querySelector<HTMLElement>("input");
      const a = document.activeElement;
      if (i !== null && a !== i && (a === null || a === document.body || a === win || (win !== null && win.contains(a)))) i.focus();
    };
    const t1 = window.setTimeout(go, 80);
    const t2 = window.setTimeout(go, 300); // a busy page: the window's own focus may come late
    return () => { window.clearTimeout(t1); window.clearTimeout(t2); document.removeEventListener("keydown", mark, true); document.removeEventListener("pointerdown", mark, true); };
  }, [confirm === null]);
  const media = (u: string | null): string | null => editor.mediaUrl(u);

  React.useEffect(() => {
    let cancelled = false;
    setFailed(false);
    const timer = window.setTimeout(() => {
      void searchRows(gql, kind, query, false).then((r0) => {
        if (cancelled) return;
        const r = r0 === null || kind !== "group" ? r0 : r0.filter((x) => !editor.isHiddenGroup(x.id)); // D104 8: playlists are not groups here
        setRowsFor(query.trim());
        if (r === null) { setFailed(true); setRows([]); } else setRows(r);
      }).catch(() => { if (!cancelled) { setRowsFor(query.trim()); setFailed(true); setRows([]); } });
    }, query === "" && attempt === 0 ? 0 : SEARCH_DELAY_MS);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [gql, kind, query, attempt, props.created]);

  React.useEffect(() => {
    let cancelled = false;
    void searchRows(gql, kind, "", true).then((r) => { if (!cancelled && r !== null) setTop(kind === "group" ? r.filter((x) => !editor.isHiddenGroup(x.id)) : r); }, () => undefined);
    return () => { cancelled = true; };
  }, [gql, kind]);

  const pickedIds = new Set(picked.map((p) => p.id));
  const q = query.trim();
  const found = rows ?? [];
  // The sections (search box empty): Recent, Most used, then the name list without what is shown above.
  const sections: Array<{ readonly label: Text | null; readonly rows: ReadonlyArray<PickRow> }> = [];
  if (q === "") {
    const shown = new Set<string>();
    const rec = recent.slice(0, RECENT_SHOWN);
    if (rec.length > 0) { sections.push({ label: text("tagPickerRecent"), rows: rec }); rec.forEach((r) => shown.add(r.id)); }
    const most = top.filter((r) => !shown.has(r.id));
    if (most.length > 0) { sections.push({ label: text("tagPickerMostUsed"), rows: most }); most.forEach((r) => shown.add(r.id)); }
    const rest = found.filter((r) => !shown.has(r.id));
    if (rest.length > 0) sections.push({ label: sections.length > 0 ? webText("webScenePickAll") : null, rows: rest });
  } else if (found.length > 0) sections.push({ label: null, rows: found });
  const total = sections.reduce((n, s) => n + s.rows.length, 0);
  const canCreate = kind === "tag" && rows !== null && rowsFor === q && !failed && q !== "" && !found.some((r) => r.name.toLowerCase() === q.toLowerCase()) && !picked.some((p) => p.name.toLowerCase() === q.toLowerCase());

  /** The rows on screen were read for the text now in the box: Enter, the arrow keys and row focus act only then (N2b). */
  const fresh = rowsFor === q;
  const focusRow = (i: number): void => {
    if (!fresh) return;
    const els = listRef.current !== null ? Array.from(listRef.current.querySelectorAll<HTMLElement>("button.ts-window-row")) : [];
    if (els.length > 0) els[Math.max(0, Math.min(els.length - 1, i))].focus();
  };
  const onListKey = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (!fresh) return;
    const els = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("button.ts-window-row"));
    const at = els.indexOf(document.activeElement as HTMLElement);
    let next = -2;
    if (e.key === "ArrowDown") next = at < 0 ? 0 : Math.min(els.length - 1, at + 1);
    else if (e.key === "ArrowUp") next = at <= 0 ? -1 : at - 1;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = els.length - 1;
    if (next === -2) return;
    e.preventDefault();
    e.stopPropagation();
    if (next === -1) { const input = e.currentTarget.closest(".ts-pick") !== null ? e.currentTarget.closest(".ts-pick")!.querySelector<HTMLElement>("input") : null; if (input !== null) input.focus(); } else els[next].focus();
  };

  if (confirm !== null) {
    return (
      <div ref={rootRef} className="ts-pick ts-pick--confirm" data-testid="scene-picker-confirm">
        <p className="ts-pick__confirm-body">{resolveText(text("tagPickerCreateBody"))}</p>
        <TextField value={confirm.name} onChange={props.onConfirmName} look="outline" autoFocus maxLength={200} label={text("editFieldTags")} />
        {confirm.failed ? <p className="ts-pick__confirm-error" data-testid="scene-picker-create-failed">{resolveText(text("editPickerCreateFailed", { name: confirm.name }))}</p> : null}
      </div>
    );
  }
  return (
    <div ref={rootRef} className="ts-pick" data-testid="scene-picker" data-kind={kind} onKeyDown={(e) => { if (e.key === "ArrowDown" && (e.target as HTMLElement).tagName === "INPUT") { e.preventDefault(); focusRow(0); } }}>
      <div className="ts-pick__top">
        {picked.length > 0 ? (
          <div className="ts-pick__chips" data-testid="scene-picker-chips">
            {picked.map((p) => <Chip key={p.id} size="sm" label={p.name} onRemove={() => toggle(p)} removeLabel={text("editRemove", { item: p.name })} />)}
          </div>
        ) : null}
        <div className="ts-pick__search">
          <TextField value={query} onChange={setQuery} placeholder={text("editPickerSearch")} look="pill" icon="search" clearable autoFocus inputMode="search" maxLength={200}
            onSubmit={() => {
              // Enter moves to the first row once the key is up (a row that took focus on the key-down would be pressed by the key-up).
              if (!fresh) return;
              const once = (): void => { window.removeEventListener("keyup", once, true); window.clearTimeout(t); focusRow(0); };
              const t = window.setTimeout(() => { window.removeEventListener("keyup", once, true); }, 600);
              window.addEventListener("keyup", once, true);
            }} />
        </div>
      </div>
      <div className="ts-pick__list" ref={listRef} role="group" aria-label={resolveText(TITLE[kind]())} onKeyDown={onListKey} data-testid="scene-picker-list">
        {canCreate ? (
          <Pressable className="ts-window-row ts-pick__row" onPress={() => props.onAskCreate(q)} labelText={resolveText(text("editPickerCreate", { name: q }))} attrs={{ "data-testid": "scene-picker-create" }}>
            <span className="ts-window-row__lead" aria-hidden="true"><span className="ts-icon ts-icon--add" /></span>
            <span className="ts-window-row__text"><span className="ts-window-row__label">{resolveText(text("editPickerCreate", { name: q }))}</span></span>
          </Pressable>
        ) : null}
        {sections.map((s, i) => (
          <React.Fragment key={i}>
            {s.label !== null ? <div className="ts-pick__label" role="presentation">{resolveText(s.label)}</div> : null}
            {s.rows.map((r) => <RowView key={s.label === null ? r.id : i + ":" + r.id} kind={kind} row={r} on={pickedIds.has(r.id)} media={media} onToggle={() => toggle(r)} />)}
          </React.Fragment>
        ))}
        {rows === null ? <div className="ts-pick__state"><Spinner size="sm" inRow label={text("editPickerSearch")} /></div> : null}
        {rows !== null && failed ? (
          <div className="ts-pick__state" data-testid="scene-picker-failed">
            <span>{resolveText(text("editPickerFailed"))}</span>
            <Button text={text("playerRetry")} variant="text" size="sm" onPress={() => { setRows(null); setAttempt((n) => n + 1); }} />
          </div>
        ) : null}
        {rows !== null && !failed && total === 0 && !canCreate ? <div className="ts-pick__state" data-testid="scene-picker-empty">{resolveText(text("editPickerNoResults"))}</div> : null}
      </div>
    </div>
  );
}

export function ScenePicker(props: ScenePickerProps): React.ReactElement {
  const { kind, editor, gql, open, anchor, focusReturn, onClose } = props;
  useSceneEditorVersion(editor);
  const single = kind === "studio";
  const [picked, setPicked] = React.useState<ReadonlyArray<PickRow>>([]);
  const [confirm, setConfirm] = React.useState<Confirm | null>(null);
  const [created, setCreated] = React.useState(0);
  const initial = React.useRef<ReadonlyArray<PickRow>>([]);
  // Every opening starts from what the scene has now.
  React.useEffect(() => {
    if (!open) return;
    const rows = editor.currentRows(kind);
    initial.current = rows;
    setPicked(rows);
    setConfirm(null);
  }, [open, kind, editor]);
  const toggle = (row: PickRow): void => {
    setPicked((cur) => {
      const on = cur.some((p) => p.id === row.id);
      if (single) return on ? [] : [row];
      return on ? cur.filter((p) => p.id !== row.id) : [...cur, row];
    });
  };
  const busy = editor.isBusy(kind === "tag" ? "tags" : kind === "performer" ? "performers" : kind === "studio" ? "studio" : kind === "gallery" ? "galleries" : "groups");
  const done = (): void => {
    if (busy) return;
    const before = new Set(initial.current.map((r) => r.id));
    writeRecent(kind, picked.filter((p) => !before.has(p.id)));
    void editor.commit(kind, picked);
    onClose();
  };
  const create = async (): Promise<void> => {
    if (confirm === null || confirm.busy || confirm.name.trim() === "") return;
    const name = confirm.name.trim();
    setConfirm({ name: confirm.name, busy: true, failed: false });
    const r = await createTag(gql, name);
    if (!r.ok) { setConfirm({ name: confirm.name, busy: false, failed: true }); return; }
    setConfirm(null);
    setCreated((n) => n + 1);
    setPicked((cur) => (cur.some((p) => p.id === r.value.id) ? cur : [...cur, { id: r.value.id, name: r.value.name, imageUrl: r.value.image_path }]));
  };

  const footer = confirm !== null ? (
    <React.Fragment>
      <Button text={text("commonCancel")} variant="text" size="sm" onPress={() => setConfirm(null)} />
      <Button text={text("editCreate")} variant="filled" size="sm" loading={confirm.busy} disabled={confirm.busy || confirm.name.trim() === ""} onPress={() => { void create(); }} />
    </React.Fragment>
  ) : (
    <React.Fragment>
      {single ? <span /> : <span className="ts-pick__count" data-testid="scene-picker-count">{resolveText(text("editPickerSelected", { count: picked.length }))}</span>}
      <Button text={single ? text("editSave") : text("editPickerDone")} variant="filled" size="sm" disabled={busy} onPress={done} />
    </React.Fragment>
  );
  return (
    <AnchoredWindow open={open} anchor={anchor} align="start" variant="tall" title={confirm !== null ? text("tagPickerCreateTitle") : TITLE[kind]()} focusReturn={focusReturn}
      onDismiss={onClose} footer={footer}>
      {open ? <PickerBody kind={kind} gql={gql} editor={editor} picked={picked} confirm={confirm} toggle={toggle} created={created}
        onAskCreate={(name) => setConfirm({ name, busy: false, failed: false })} onConfirmName={(name) => setConfirm((c) => (c === null ? c : { ...c, name, failed: false }))} /> : null}
    </AnchoredWindow>
  );
}
