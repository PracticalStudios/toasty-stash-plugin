// The "O-counter +1" row of a video's card menu (app: card_menu.dart _oPlus): one SceneAddO write, then the toast "O-count n" with Undo; Undo is
// one SceneDeleteO (once). A failure shows "Couldn't change the O-count". The write happens only on the row's press; the row is greyed offline.
// Home, For you, Search and the Feed all call this one function.
import { addSceneO, deleteSceneO } from "../core/queries";
import { screenServices } from "../shell/screenServices";
import type { OPlusRow } from "../ui/cardMenus";
import { text } from "../ui/text";

const writing = new Set<string>();

// Undo's SceneDeleteO failing shows the same failure toast (no Undo on it); the shown count is not changed.
async function undoO(sceneId: string): Promise<void> {
  const { gql, toasts } = screenServices();
  const r = await deleteSceneO(gql, sceneId);
  if (!r.ok) toasts.show({ text: text("imageOFailed") });
}

async function addO(sceneId: string): Promise<void> {
  if (writing.has(sceneId)) return;
  writing.add(sceneId);
  const { gql, toasts } = screenServices();
  try {
    const r = await addSceneO(gql, sceneId);
    if (!r.ok) { toasts.show({ text: text("imageOFailed") }); return; }
    let undone = false;
    toasts.show({
      text: text("sceneOCount", { count: r.value }),
      action: { label: text("sceneUndo"), onAction: () => { if (undone) return; undone = true; void undoO(sceneId); } },
    });
  } finally {
    writing.delete(sceneId);
  }
}

/** The row for `sceneId`; `offline` greys it. */
export function oPlusRow(sceneId: string, offline: boolean): OPlusRow {
  return { sceneId, disabled: offline, onPress: () => { void addO(sceneId); } };
}
