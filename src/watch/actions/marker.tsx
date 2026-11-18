// Add marker (owner 2026-11-18, question 3 B: "non-intrusive"). A small window beside the control that opened it. It does not open Stash's
// panel, does not move the layout and does not pause the video. The time is fixed at the press (shown as m:ss). A primary tag is
// required by Stash (sceneMarkerCreate: primary_tag_id!), the title is optional (sent as "" when empty: the input's title is String!).
// Save, then a toast with Undo, and Undo deletes that very marker (sceneMarkerDestroy). Keys: the tag field is first, Escape closes and
// focus returns to the control, Enter in the tag field picks the first match (it saves nothing); only a focused button saves.
import * as React from "react";
import { AnchoredWindow } from "../../ui/AnchoredWindow";
import { Button } from "../../ui/Button";
import { TextField } from "../../ui/TextField";
import { WindowRow } from "../../ui/WindowRow";
import { IconButton } from "../../ui/IconButton";
import { shellOverlayHistory } from "../../shell/Drawer";
import { act, ta } from "./strings";
import { anchorOf, clock, mountAction, send, toast } from "./shared";
import type { SceneActionCtx } from "./shared";

interface Tag { readonly id: string; readonly name: string }

const FIND_TAGS = `query FindTagsForMarker($q: String!) {
  findTags(filter: { q: $q, per_page: 12, sort: "name", direction: ASC }) { tags { id name } }
}`;
export const MARKER_CREATE = `mutation SceneMarkerCreate($input: SceneMarkerCreateInput!) {
  sceneMarkerCreate(input: $input) { id }
}`;
export const MARKER_DESTROY = `mutation SceneMarkerDestroy($id: ID!) {
  sceneMarkerDestroy(id: $id)
}`;

/** The input sceneMarkerCreate takes (schema: title String!, seconds Float!, scene_id ID!, primary_tag_id ID!). */
export function markerInput(sceneId: string, seconds: number, tagId: string, title: string): Record<string, unknown> {
  return { title: title.trim(), seconds: Math.round(seconds * 1000) / 1000, scene_id: sceneId, primary_tag_id: tagId };
}

function MarkerWindow(props: { readonly ctx: SceneActionCtx; readonly sec: number; readonly open: boolean; readonly close: (changed?: boolean) => void }): React.ReactElement {
  const { ctx, sec, open, close } = props;
  const anchor = React.useMemo(() => anchorOf(ctx), [ctx]);
  const [q, setQ] = React.useState("");
  const [tags, setTags] = React.useState<ReadonlyArray<Tag> | null>(null);
  const [tag, setTag] = React.useState<Tag | null>(null);
  const [title, setTitle] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const busyRef = React.useRef(false);
  const seq = React.useRef(0);
  const alive = React.useRef(true);
  React.useEffect(() => () => { alive.current = false; }, []);

  // The tag search: a short wait after the last key, the newest answer wins.
  React.useEffect(() => {
    if (tag !== null) return undefined;
    const mine = ++seq.current;
    const id = window.setTimeout(() => {
      void send("FindTagsForMarker", FIND_TAGS, { q: q.trim() }, false).then((r) => {
        if (!alive.current || mine !== seq.current) return;
        if (!r.ok) { setTags([]); toast("webActSearchFailed"); return; }
        const found = (r.value as { findTags?: { tags?: Tag[] } }).findTags?.tags;
        setTags(Array.isArray(found) ? found : []);
      });
    }, q === "" ? 0 : 200);
    return () => window.clearTimeout(id);
  }, [q, tag]);

  const save = (): void => {
    if (busyRef.current || tag === null) return;
    busyRef.current = true;
    setBusy(true);
    void send("SceneMarkerCreate", MARKER_CREATE, { input: markerInput(ctx.sceneId, sec, tag.id, title) }, true).then((r) => {
      const created = r.ok ? (r.value as { sceneMarkerCreate?: { id?: string } | null }).sceneMarkerCreate : null;
      const id = created !== null && created !== undefined && typeof created.id === "string" ? created.id : null;
      if (id === null) {
        busyRef.current = false;
        if (alive.current) setBusy(false);
        toast("webActMarkerFailed");
        return;
      }
      close(true);
      let undoing = false;
      toast("webActMarkerSaved", { time: clock(sec) }, {
        label: "webActUndo",
        onAction: () => {
          if (undoing) return;
          undoing = true;
          void send("SceneMarkerDestroy", MARKER_DESTROY, { id }, true).then((d) => {
            const done = d.ok && (d.value as { sceneMarkerDestroy?: unknown }).sceneMarkerDestroy === true;
            if (done) { ctx.onDone(true); toast("webActMarkerUndone"); } else { undoing = false; toast("webActMarkerUndoFailed"); }
          });
        },
      });
    });
  };

  const footer = (
    <>
      <Button variant="text" text={act("webActCancel")} onPress={() => close()} />
      <Button variant="filled" text={act("webActMarkerSave")} disabled={tag === null} loading={busy} onPress={save} />
    </>
  );
  return (
    <AnchoredWindow open={open} anchor={anchor} align="start" variant="default" title={act("webActMarkerTitle", { time: clock(sec) })}
      overlays={shellOverlayHistory()} footer={footer} onDismiss={() => close()}>
      <div className="ts-wa-form" data-testid="watch-marker-form">
        {tag === null ? (
          <>
            <TextField value={q} label={act("webActMarkerTagLabel")} placeholder={act("webActMarkerTagPlaceholder")} icon="search" clearable
              onChange={setQ} onSubmit={() => { if (tags !== null && tags.length > 0) setTag(tags[0]); }} />
            <div className="ts-wa-list" role="listbox" aria-label={ta("webActMarkerTagLabel")} data-testid="watch-marker-tags">
              {tags !== null && tags.length === 0 ? <div className="ts-wa-empty" role="status">{ta("webActMarkerNoTags")}</div> : null}
              {(tags ?? []).map((t) => <WindowRow key={t.id} kind="choice" text={t.name} onPress={() => { setTag(t); setQ(""); }} />)}
            </div>
          </>
        ) : (
          <div className="ts-wa-picked" data-testid="watch-marker-picked">
            <span className="ts-wa-picked__name">{tag.name}</span>
            <IconButton icon="close" label={act("webActMarkerChangeTag")} onPress={() => { setTag(null); setTags(null); }} />
          </div>
        )}
        <TextField value={title} label={act("webActMarkerNameLabel")} maxLength={120} onChange={setTitle} />
      </div>
    </AnchoredWindow>
  );
}

/** Opens the window. The time is read once, now. */
export function openMarker(ctx: SceneActionCtx): boolean {
  const sec = ctx.positionSec !== null && Number.isFinite(ctx.positionSec) ? Math.max(0, ctx.positionSec) : 0;
  return mountAction("marker", ctx, ctx.anchorEl, ({ open, close }) => <MarkerWindow ctx={ctx} sec={sec} open={open} close={close} />);
}
