// Delete scene (owner 2026-11-18, question 4 C: no fall back to Stash's own panel). A confirm window in the app's look:
// "Delete this scene?", the scene's title and "Also delete the file" (off, as Stash has it). Delete is in the warning color; Cancel
// has focus when it opens (the file box is a button row, not an input: the dialog puts the first input of its body in focus). scenesDestroy is sent once per window (a second press while one is out does nothing). On success the
// caller gets onDone(true) and should leave the page; there is no Undo. A failure is a toast and nothing changes.
import * as React from "react";
import { Dialog } from "../../ui/Dialog";
import { Check } from "../../ui/Checkbox";
import { Pressable } from "../../ui/Pressable";
import { shellOverlayHistory } from "../../shell/Drawer";
import { resolveText, text } from "../../ui/text";
import { act, ta } from "./strings";
import { anchorOf, isOpen, mountAction, send, toast } from "./shared";
import type { SceneActionCtx } from "./shared";

const FIND_SCENE = `query FindSceneForAction($id: ID!) {
  findScene(id: $id) { id title files { basename path } }
  configuration { defaults { deleteFile deleteGenerated } }
}`;
export const SCENES_DESTROY = `mutation ScenesDestroy($input: ScenesDestroyInput!) {
  scenesDestroy(input: $input)
}`;

/** Stash's own delete dialog: delete_generated is on, delete_file is the checkbox. */
export function destroyInput(sceneId: string, deleteFile: boolean, deleteGenerated = true): Record<string, unknown> {
  return { ids: [sceneId], delete_file: deleteFile, delete_generated: deleteGenerated };
}

export function sceneName(s: { title?: string | null; files?: ReadonlyArray<{ basename?: string | null }> | null } | null | undefined): string {
  if (s === null || s === undefined) return ta("webActMergeUntitled");
  const t = typeof s.title === "string" ? s.title.trim() : "";
  if (t !== "") return t;
  const b = s.files !== null && s.files !== undefined && s.files.length > 0 ? s.files[0].basename : "";
  return typeof b === "string" && b.trim() !== "" ? b.trim() : ta("webActMergeUntitled");
}

interface DeleteDefaults { readonly file: boolean; readonly generated: boolean; readonly paths: ReadonlyArray<string> }

function DeleteWindow(props: { readonly ctx: SceneActionCtx; readonly name: string; readonly defaults: DeleteDefaults; readonly open: boolean; readonly close: (changed?: boolean) => void }): React.ReactElement {
  const { ctx, name, open, close, defaults } = props;
  // The server's own defaults (Stash's delete dialog reads both): the file box and the generated-files box start as the server sets them.
  const [file, setFile] = React.useState(defaults.file);
  const [generated, setGenerated] = React.useState(defaults.generated);
  const [busy, setBusy] = React.useState(false);
  const busyRef = React.useRef(false);
  const confirm = async (): Promise<void> => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    const r = await send("ScenesDestroy", SCENES_DESTROY, { input: destroyInput(ctx.sceneId, file, generated) }, true);
    const ok = r.ok && (r.value as { scenesDestroy?: unknown }).scenesDestroy === true;
    if (!ok) { busyRef.current = false; setBusy(false); toast("webActDeleteFailed"); return; }
    close(true); // done: busyRef stays set, nothing may send again
  };
  return (
    <Dialog open={open} overlays={shellOverlayHistory()} title={act("webActDeleteTitle")}
      body={<div data-testid="watch-delete-body"><p className="ts-wa-delete__name" data-testid="watch-delete-name">{name}</p>
        <Pressable className="ts-wa-check" onPress={() => setFile((v) => !v)} attrs={{ role: "checkbox", "aria-checked": file ? "true" : "false", "data-testid": "watch-delete-file" }}>
          <Check kind="checkbox" checked={file} decorative onChange={() => undefined} />
          <span>{ta("webActDeleteFile")}</span>
        </Pressable>
        <Pressable className="ts-wa-check" onPress={() => setGenerated((v) => !v)} attrs={{ role: "checkbox", "aria-checked": generated ? "true" : "false", "data-testid": "watch-delete-generated" }}>
          <Check kind="checkbox" checked={generated} decorative onChange={() => undefined} />
          <span>{resolveText(text("editDeleteGenerated"))}</span>
        </Pressable>
        {file && defaults.paths.length > 0 ? (
          <div className="ts-wa-danger" role="alert" data-testid="watch-delete-paths">
            <p className="ts-wa-danger__lead">{resolveText(text("editDeleteFilesPermanent"))}</p>
            {defaults.paths.map((p) => <p key={p} className="ts-wa-danger__path">{p}</p>)}
          </div>
        ) : null}</div>}
      confirm={{ text: act("webActDeleteConfirm"), danger: true, busy, onConfirm: confirm }}
      cancel={{ text: act("webActCancel"), onCancel: () => close() }} onDismiss={() => close()} />
  );
}

/** Returns true at once (the window opens after a short read of the scene's title); false when one is already open. */
export function openDelete(ctx: SceneActionCtx): boolean {
  if (isOpen("delete")) return false;
  void showDelete(ctx);
  return true;
}

async function showDelete(ctx: SceneActionCtx): Promise<void> {
  // The title first (a short read); a failed read still opens the window with a plain name.
  const r = await send("FindSceneForAction", FIND_SCENE, { id: ctx.sceneId }, false);
  const data = r.ok ? (r.value as { findScene?: { title?: string | null; files?: Array<{ basename?: string | null; path?: string | null }> } | null; configuration?: { defaults?: { deleteFile?: boolean | null; deleteGenerated?: boolean | null } | null } | null }) : null;
  const scene = data !== null ? data.findScene : null;
  const dd = data !== null && data.configuration ? data.configuration.defaults : null;
  const defaults: DeleteDefaults = { file: dd?.deleteFile === true, generated: dd?.deleteGenerated !== false, paths: (scene?.files ?? []).map((f) => f.path ?? "").filter((p) => p !== "") };
  const name = sceneName(scene);
  mountAction("delete", ctx, anchorOf(ctx), ({ open, close }) => <DeleteWindow ctx={ctx} name={name} defaults={defaults} open={open} close={close} />);
}
