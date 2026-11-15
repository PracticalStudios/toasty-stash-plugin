// The O-count control, one piece for every place that shows it (the watch page's action row, src/watch/ActionRow.tsx, and the Feed pager's rail,
// src/feedplay/Chrome.tsx). App: player_screen_controls.dart _addO and player_action_row.dart: a press adds one O; the number goes up at once, is set
// to the server's answer, and goes back to what it was when the write fails; the kit's toast shows "O-count is now n" or the failure. A second press is
// ignored while one write is out. The write happens ONLY on an explicit press. The look is a kit chip (water-drop glyph and the number).
import * as React from "react";
import type { GqlClient } from "../core/api";
import { isConnectivityError } from "../core/errors";
import { addSceneO } from "../core/queries";
import { Pressable } from "../ui/Pressable";
import { resolveText, text } from "../ui/text";
import type { ToastHost } from "../ui/props";

export interface OCountProps {
  readonly sceneId: string;
  /** The count the scene has now (o_counter). A new scene id or a new count read starts the display over. */
  readonly count: number;
  /** The data layer's client, for the O write. */
  readonly gql: GqlClient;
  readonly toasts: ToastHost | null;
  /** The place the control sits in: "row" (the watch page's action row, default) or "rail" (the pager's rail, over the video). */
  readonly place?: "row" | "rail";
  /** Called with the server's answer after a successful write (the pager keeps its cached copy of the scene current). */
  readonly onCount?: (count: number) => void;
}

// One state per scene and client, shared by every OCount that draws the same scene at the same time (the watch page's action row and the full-screen
// top bar): the count, the busy flag and the one write live here, so a press in either place shows in both, the answer and the roll-back reach both,
// and a press makes exactly one write. An entry exists only while an instance is mounted or a write is out.
interface OEntry { count: number; saving: boolean; readonly subs: Set<() => void>; }
const oStores = new WeakMap<object, Map<string, OEntry>>();
function oEntryOf(gql: GqlClient, sceneId: string, count: number): OEntry {
  let m = oStores.get(gql);
  if (m === undefined) { m = new Map(); oStores.set(gql, m); }
  let e = m.get(sceneId);
  if (e === undefined) { e = { count, saving: false, subs: new Set() }; m.set(sceneId, e); }
  return e;
}
function oRelease(gql: GqlClient, sceneId: string, e: OEntry): void {
  const m = oStores.get(gql);
  if (m !== undefined && m.get(sceneId) === e && e.subs.size === 0 && !e.saving) m.delete(sceneId);
}
function oNotify(e: OEntry): void { for (const f of Array.from(e.subs)) f(); }

export function OCount(props: OCountProps): React.ReactElement {
  const { sceneId, gql, toasts, place = "row" } = props;
  const entry = oEntryOf(gql, sceneId, props.count);
  const [, bump] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => {
    const f = (): void => bump();
    entry.subs.add(f);
    return () => { entry.subs.delete(f); oRelease(gql, sceneId, entry); };
  }, [entry, gql, sceneId]);
  // A new count read for this scene starts the display over (not while a write is out); the first run only records the read.
  const lastRead = React.useRef(props.count);
  React.useEffect(() => {
    if (lastRead.current === props.count) return;
    lastRead.current = props.count;
    if (!entry.saving && entry.count !== props.count) { entry.count = props.count; oNotify(entry); }
  }, [entry, props.count]);
  const count = entry.count;
  const saving = entry.saving;

  const addO = (): void => {
    if (entry.saving) return;
    entry.saving = true;
    const before = entry.count;
    entry.count = before + 1;
    oNotify(entry);
    void addSceneO(gql, sceneId).then((r) => {
      entry.saving = false;
      if (r.ok) {
        entry.count = r.value;
        oNotify(entry);
        oRelease(gql, sceneId, entry);
        if (props.onCount !== undefined) props.onCount(r.value);
        if (toasts !== null) toasts.show({ text: text("playerOSaved", { count: r.value }) });
      } else {
        entry.count = before;
        oNotify(entry);
        oRelease(gql, sceneId, entry);
        if (toasts !== null) toasts.show({ text: isConnectivityError(r.error) ? text("playerOOffline") : text("playerOFailed") });
      }
    });
  };

  return (
    <Pressable className={"ts-chip ts-wa-o" + (place === "rail" ? " ts-wa-o--rail" : "")} disabled={false} ariaBusy={saving} onPress={addO}
      labelText={resolveText(text("playerAddO")) + ", " + resolveText(text("playerOCount", { count }))}
      attrs={{ "data-testid": "watch-add-o" }}>
      <span className="ts-icon ts-icon--w-water-drop ts-chip__icon" aria-hidden="true" />
      <span className="ts-chip__label" data-testid="watch-o-count">{String(count)}</span>
    </Pressable>
  );
}
