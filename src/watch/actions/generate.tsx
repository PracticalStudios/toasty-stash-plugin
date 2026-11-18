// Generate (owner 2026-11-18, question 2 C, built as a window of ours: no fall back to Stash's own dialog). Stash's generate options for
// this one scene, as rows with a check mark, the rows of Stash's own dialog for a scene. The starting values are Stash's: when the server has
// defaults.generate they are used IN FULL (a missing field is off); where it has none (null) or cannot be read, Stash's built-in
// starting state: sprites, phashes, previews and markers on, everything else off (covers too). Overwrite is off.
// One metadataGenerate with sceneIDs: [id] per window; then the toast "Generate started". A failure is a toast, nothing else changes.
import * as React from "react";
import { AnchoredWindow } from "../../ui/AnchoredWindow";
import { Button } from "../../ui/Button";
import { WindowRow } from "../../ui/WindowRow";
import { shellOverlayHistory } from "../../shell/Drawer";
import { act, ta } from "./strings";
import type { ActionKey } from "./strings";
import { anchorOf, mountAction, send, toast } from "./shared";
import type { SceneActionCtx } from "./shared";

export interface GenerateChoices {
  covers: boolean; previews: boolean; imagePreviews: boolean; sprites: boolean; markers: boolean; markerImagePreviews: boolean; markerScreenshots: boolean;
  transcodes: boolean; phashes: boolean; interactiveHeatmapsSpeeds: boolean; overwrite: boolean;
}
const NONE: GenerateChoices = {
  covers: false, previews: false, imagePreviews: false, sprites: false, markers: false, markerImagePreviews: false, markerScreenshots: false,
  transcodes: false, phashes: false, interactiveHeatmapsSpeeds: false, overwrite: false,
};
/** Stash's own starting state of its Generate dialog (no server defaults). */
export const GENERATE_FALLBACK: GenerateChoices = { ...NONE, sprites: true, phashes: true, previews: true, markers: true };
const ROWS: ReadonlyArray<{ readonly key: keyof GenerateChoices; readonly label: ActionKey; readonly sub?: boolean }> = [
  { key: "covers", label: "webActGenerateCovers" },
  { key: "previews", label: "webActGeneratePreviews" },
  { key: "imagePreviews", label: "webActGenerateImagePreviews" },
  { key: "sprites", label: "webActGenerateSprites" },
  { key: "markers", label: "webActGenerateMarkers" },
  { key: "markerImagePreviews", label: "webActGenerateMarkerImagePreviews", sub: true },
  { key: "markerScreenshots", label: "webActGenerateMarkerScreenshots", sub: true },
  { key: "transcodes", label: "webActGenerateTranscodes" },
  { key: "phashes", label: "webActGeneratePhashes" },
  { key: "interactiveHeatmapsSpeeds", label: "webActGenerateHeatmaps" },
  { key: "overwrite", label: "webActGenerateOverwrite" },
];

const DEFAULTS_QUERY = `query GenerateDefaults {
  configuration { defaults { generate { covers previews imagePreviews sprites markers markerImagePreviews markerScreenshots transcodes phashes interactiveHeatmapsSpeeds } } }
}`;
export const GENERATE_MUTATION = `mutation MetadataGenerate($input: GenerateMetadataInput!) {
  metadataGenerate(input: $input)
}`;

/** Stash's rule: defaults.generate, when the server has it, REPLACES the built-in state (a null or missing field is off); no defaults: the built-in state. */
export function mergeDefaults(server: Record<string, unknown> | null | undefined): GenerateChoices {
  if (server === null || server === undefined) return { ...GENERATE_FALLBACK };
  const out: GenerateChoices = { ...NONE };
  for (const r of ROWS) if (r.key !== "overwrite" && server[r.key] === true) out[r.key] = true;
  return out;
}

/** The input metadataGenerate takes (schema GenerateMetadataInput). */
export function generateInput(sceneId: string, c: GenerateChoices): Record<string, unknown> {
  return {
    sceneIDs: [sceneId], covers: c.covers, previews: c.previews, imagePreviews: c.imagePreviews, sprites: c.sprites, markers: c.markers,
    markerImagePreviews: c.markerImagePreviews, markerScreenshots: c.markerScreenshots, transcodes: c.transcodes, phashes: c.phashes,
    interactiveHeatmapsSpeeds: c.interactiveHeatmapsSpeeds, overwrite: c.overwrite,
  };
}

function GenerateWindow(props: { readonly ctx: SceneActionCtx; readonly open: boolean; readonly close: (changed?: boolean) => void }): React.ReactElement {
  const { ctx, open, close } = props;
  const anchor = React.useMemo(() => anchorOf(ctx), [ctx]);
  const [c, setC] = React.useState<GenerateChoices>(GENERATE_FALLBACK);
  const touched = React.useRef(false);
  const [busy, setBusy] = React.useState(false);
  const busyRef = React.useRef(false);
  const alive = React.useRef(true);
  React.useEffect(() => () => { alive.current = false; }, []);
  React.useEffect(() => {
    void send("GenerateDefaults", DEFAULTS_QUERY, {}, false).then((r) => {
      if (!r.ok || !alive.current || touched.current) return;
      const g = (r.value as { configuration?: { defaults?: { generate?: Record<string, unknown> | null } } }).configuration?.defaults?.generate;
      setC(mergeDefaults(g));
    });
  }, []);
  const any = ROWS.some((r) => r.key !== "overwrite" && c[r.key]);
  const start = (): void => {
    if (busyRef.current || !any) return;
    busyRef.current = true;
    setBusy(true);
    void send("MetadataGenerate", GENERATE_MUTATION, { input: generateInput(ctx.sceneId, c) }, true).then((r) => {
      const ok = r.ok && typeof (r.value as { metadataGenerate?: unknown }).metadataGenerate === "string";
      if (!ok) { busyRef.current = false; if (alive.current) setBusy(false); toast("webActGenerateFailed"); return; }
      close(false); // files are made in the background: no change to the page
      toast("webActGenerateStarted");
    });
  };
  const footer = (
    <>
      <Button variant="text" text={act("webActCancel")} onPress={() => close()} />
      <Button variant="filled" text={act("webActGenerateStart")} disabled={!any} loading={busy} onPress={start} />
    </>
  );
  return (
    <AnchoredWindow open={open} anchor={anchor} align="start" variant="default" title={act("webActGenerateTitle")}
      overlays={shellOverlayHistory()} footer={footer} onDismiss={() => close()}>
      <div role="group" aria-label={ta("webActGenerateTitle")} data-testid="watch-generate-rows">
        {ROWS.filter((r) => r.sub !== true || c.markers).map((r) => (
          <div key={r.key} className={r.sub === true ? "ts-wa-sub" : undefined}>
            <WindowRow kind="check" text={ta(r.label)} selected={c[r.key]}
              onPress={() => { touched.current = true; setC((v) => ({ ...v, [r.key]: !v[r.key] })); }} />
          </div>
        ))}
      </div>
    </AnchoredWindow>
  );
}

export function openGenerate(ctx: SceneActionCtx): boolean {
  return mountAction("generate", ctx, ctx.anchorEl, ({ open, close }) => <GenerateWindow ctx={ctx} open={open} close={close} />);
}
