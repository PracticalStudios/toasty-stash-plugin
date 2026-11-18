// Merge (owner 2026-11-18, question 2 C, built as a window of ours). "Merge other scenes into this one": step 1 is a scene search
// with multi-select (thumbnail and title); step 2 lists the chosen scenes and says this scene keeps its own details.
// sceneMerge { source: [chosen], destination: this scene, values: { id: this scene }, play_history: true, o_history: true }:
//  - values holds only the destination's id, so no field of the destination is changed (it keeps its title, rating, tags, ...);
//  - play_history and o_history are on: the chosen scenes' play and O history are added to this scene (the schema has both flags).
// Stash moves the chosen scenes' files to this scene and removes the chosen scenes (the text says so). One sceneMerge per window.
import * as React from "react";
import { AnchoredWindow } from "../../ui/AnchoredWindow";
import { Button } from "../../ui/Button";
import { TextField } from "../../ui/TextField";
import { Pressable } from "../../ui/Pressable";
import { shellOverlayHistory } from "../../shell/Drawer";
import { act, ta } from "./strings";
import { anchorOf, mountAction, send, toast } from "./shared";
import type { SceneActionCtx } from "./shared";
import { sceneName } from "./delete";

interface Pick { readonly id: string; readonly name: string; readonly thumb: string | null; readonly sub: string }

const FIND_SCENES = `query FindScenesForMerge($filter: FindFilterType) {
  findScenes(filter: $filter) { scenes { id title date files { basename } paths { screenshot } studio { name } } }
}`;
export const MERGE_MUTATION = `mutation SceneMerge($input: SceneMergeInput!) {
  sceneMerge(input: $input) { id }
}`;

/** The input sceneMerge takes (schema SceneMergeInput). */
export function mergeInput(destination: string, sources: ReadonlyArray<string>): Record<string, unknown> {
  return { source: sources.slice(), destination, values: { id: destination }, play_history: true, o_history: true };
}

function pickOf(s: { id: string; title?: string | null; date?: string | null; files?: Array<{ basename?: string | null }>; paths?: { screenshot?: string | null } | null; studio?: { name?: string } | null }): Pick {
  const sub = [s.studio?.name ?? "", s.date ?? ""].filter((x) => typeof x === "string" && x !== "").join(" · ");
  return { id: s.id, name: sceneName(s), thumb: typeof s.paths?.screenshot === "string" ? s.paths.screenshot : null, sub };
}

function SceneRow(props: { readonly p: Pick; readonly on?: boolean; readonly onPress?: () => void }): React.ReactElement {
  const { p, on, onPress } = props;
  const body = (
    <>
      {onPress !== undefined ? (
        <span className={"ts-check" + (on ? " is-checked" : "")} aria-hidden="true"><span className="ts-icon ts-icon--check" aria-hidden="true" /></span>
      ) : null}
      {p.thumb !== null ? <img className="ts-wa-scene__thumb" src={p.thumb} alt="" loading="lazy" /> : <span className="ts-wa-scene__thumb" aria-hidden="true" />}
      <span className="ts-wa-scene__text">{p.name}{p.sub !== "" ? <span className="ts-wa-scene__sub">{p.sub}</span> : null}</span>
    </>
  );
  if (onPress === undefined) return <div className="ts-wa-scene" style={{ cursor: "default" }} data-testid="watch-merge-chosen-row">{body}</div>;
  return (
    <Pressable className={"ts-wa-scene" + (on ? " is-on" : "")} onPress={onPress} attrs={{ role: "checkbox", "aria-checked": on ? "true" : "false", "data-testid": "watch-merge-row" }}>
      {body}
    </Pressable>
  );
}

function MergeWindow(props: { readonly ctx: SceneActionCtx; readonly open: boolean; readonly close: (changed?: boolean) => void }): React.ReactElement {
  const { ctx, open, close } = props;
  const anchor = React.useMemo(() => anchorOf(ctx), [ctx]);
  const [q, setQ] = React.useState("");
  const [found, setFound] = React.useState<ReadonlyArray<Pick> | null>(null);
  const [chosen, setChosen] = React.useState<ReadonlyArray<Pick>>([]);
  const [step, setStep] = React.useState<"pick" | "confirm">("pick");
  const [busy, setBusy] = React.useState(false);
  const busyRef = React.useRef(false);
  const seq = React.useRef(0);
  const alive = React.useRef(true);
  React.useEffect(() => () => { alive.current = false; }, []);

  React.useEffect(() => {
    const mine = ++seq.current;
    const id = window.setTimeout(() => {
      const query = q.trim();
      const filter = query === "" ? { per_page: 21, sort: "created_at", direction: "DESC" } : { q: query, per_page: 21, sort: "title", direction: "ASC" };
      void send("FindScenesForMerge", FIND_SCENES, { filter }, false).then((r) => {
        if (!alive.current || mine !== seq.current) return;
        if (!r.ok) { setFound([]); toast("webActSearchFailed"); return; }
        const list = (r.value as { findScenes?: { scenes?: Array<Parameters<typeof pickOf>[0]> } }).findScenes?.scenes;
        setFound(Array.isArray(list) ? list.filter((s) => s.id !== ctx.sceneId).map(pickOf) : []);
      });
    }, q === "" ? 0 : 200);
    return () => window.clearTimeout(id);
  }, [q, ctx.sceneId]);

  const toggle = (p: Pick): void => setChosen((c) => (c.some((x) => x.id === p.id) ? c.filter((x) => x.id !== p.id) : [...c, p]));
  const merge = (): void => {
    if (busyRef.current || chosen.length === 0) return;
    busyRef.current = true;
    setBusy(true);
    void send("SceneMerge", MERGE_MUTATION, { input: mergeInput(ctx.sceneId, chosen.map((c) => c.id)) }, true).then((r) => {
      const m = r.ok ? (r.value as { sceneMerge?: { id?: string } | null }).sceneMerge : null;
      if (m === null || m === undefined) { busyRef.current = false; if (alive.current) setBusy(false); toast("webActMergeFailed"); return; }
      close(true);
      toast("webActMerged");
    });
  };

  const n = chosen.length;
  const footer = step === "pick" ? (
    <>
      <span className="ts-wa-count" role="status">{n > 0 ? ta("webActMergeChosen", { count: n }) : ""}</span>
      <Button variant="text" text={act("webActCancel")} onPress={() => close()} />
      <Button variant="filled" text={act("webActMergeNext")} disabled={n === 0} onPress={() => setStep("confirm")} />
    </>
  ) : (
    <>
      <Button variant="text" text={act("webActCancel")} onPress={() => close()} />
      <Button variant="filled" text={act("webActMergeStart")} loading={busy} onPress={merge} />
    </>
  );
  return (
    <AnchoredWindow open={open} anchor={anchor} align="start" variant="tall"
      title={step === "pick" ? act("webActMergeTitle") : act("webActMergeConfirmTitle", { count: n })}
      back={step === "confirm" && !busy ? { label: act("webActMergeBack"), onPress: () => setStep("pick") } : null}
      overlays={shellOverlayHistory()} footer={footer} onDismiss={() => close()}>
      <div className="ts-wa-form ts-wa-merge" data-testid={step === "pick" ? "watch-merge-pick" : "watch-merge-confirm"}>
        {step === "pick" ? (
          <>
            <TextField value={q} placeholder={act("webActMergeSearchPlaceholder")} look="pill" icon="search" clearable onChange={setQ} />
            <div className="ts-wa-list" role="group" aria-label={ta("webActMergeTitle")} style={{ maxHeight: 300 }}>
              {found !== null && found.length === 0 ? <div className="ts-wa-empty" role="status">{ta("webActMergeNoScenes")}</div> : null}
              {(found ?? []).map((p) => <SceneRow key={p.id} p={p} on={chosen.some((c) => c.id === p.id)} onPress={() => toggle(p)} />)}
            </div>
          </>
        ) : (
          <>
            <div className="ts-wa-list" style={{ maxHeight: 240 }}>{chosen.map((p) => <SceneRow key={p.id} p={p} />)}</div>
            <p className="ts-wa-body" data-testid="watch-merge-note">{ta("webActMergeConfirmBody")}</p>
          </>
        )}
      </div>
    </AnchoredWindow>
  );
}

export function openMerge(ctx: SceneActionCtx): boolean {
  return mountAction("merge", ctx, ctx.anchorEl, ({ open, close }) => <MergeWindow ctx={ctx} open={open} close={close} />);
}
