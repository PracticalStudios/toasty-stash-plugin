// Feed & Reels (SETTINGS-SPEC 4.4). Every row writes the store the screen's own control writes: Feed columns and width (this browser), gallery grid size
// and what the Feed shows (the Feed's state document, as a "set" edit the Feed's controller hears), Loop and Auto-advance (reels_prefs), Skip forward and
// back and Preload next (home_prefs, read through the snapshot where Reels, the Feed and the watch page act).
import * as React from "react";
import { Group } from "../Group";
import { ChoiceLine, SwitchLine } from "../Rows";
import { PREFS } from "../prefs";
import type { FeedWidthStep } from "../prefs";
import { usePref } from "../usePref";
import type { SectionProps } from "../types";
import { resolveText, text, webText } from "../../ui/text";
import { ts } from "../../core/stringsSettings";
import { feedEditEntry } from "../../feed/pipeline";
import { feedGridSizes } from "../../feed/albumLayout";
import type { FeedFilterMode } from "../../engine/api";

const r = resolveText;

/** The short choices of the Skip rows (SETTINGS-DESKTOP-DESIGN 2). The stored key accepts any multiple of 5; a stored value that is not a choice shows as the
 *  nearest choice (a tie goes to the larger) and stays stored until the reader picks one. */
const SKIP_FORWARD_CHOICES = [10, 15, 30, 60] as const;
const SKIP_BACK_CHOICES = [5, 10, 15, 30, 60] as const;
function nearestChoice(value: number, choices: ReadonlyArray<number>): number {
  let best = choices[0];
  for (const c of choices) if (Math.abs(c - value) <= Math.abs(best - value)) best = c;
  return best;
}

/** One of the Feed's state settings (gridSize, filterMode) from the store, redrawn when the store's state changes; a change is a "set" edit. */
function useFeedSetting(s: SectionProps["s"], key: "gridSize" | "filterMode", fallback: unknown): readonly [unknown, (v: unknown) => void] {
  const [, tick] = React.useState(0);
  React.useEffect(() => {
    try { return s.store.subscribe((c) => { if (c.kind === "state" || c.kind === "status") tick((n) => n + 1); }); } catch { return undefined; }
  }, [s]);
  let value: unknown = fallback;
  try { const st = s.store.feedState(); if (st !== null) value = (st.settings as unknown as Record<string, unknown>)[key]; } catch { /* the default */ }
  const set = (v: unknown): void => {
    try {
      s.store.edit(feedEditEntry({ k: "set", p: { [key]: v } }, { id: s.store.newEditId(), at: s.platform.clock.nowMs() }), { immediate: true });
    } catch { /* not saved: the row keeps showing the stored value */ }
    tick((n) => n + 1);
  };
  return [value, set];
}

export default function FeedReelsSection(props: SectionProps): React.ReactElement {
  const { prefs, s } = props;
  const [columns, setColumns] = usePref(prefs, PREFS.feedColumns);
  const [width, setWidth] = usePref(prefs, PREFS.feedWidth);
  const [loop, setLoop] = usePref(prefs, PREFS.reelsLoop);
  const [autoAdvance, setAutoAdvance] = usePref(prefs, PREFS.reelsAutoAdvance);
  const [skipFwd, setSkipFwd] = usePref(prefs, PREFS.skipForward);
  const [skipBack, setSkipBack] = usePref(prefs, PREFS.skipBack);
  const [preload, setPreload] = usePref(prefs, PREFS.preloadNext);
  const [wheelMode, setWheelMode] = usePref(prefs, PREFS.wheelMode);
  const [grid, setGrid] = useFeedSetting(s, "gridSize", 0);
  const [mode, setMode] = useFeedSetting(s, "filterMode", "all");
  const gridNow = typeof grid === "number" && (grid === 0 || feedGridSizes.includes(grid)) ? grid : 0;
  const modeNow: FeedFilterMode = mode === "scenes" || mode === "galleries" ? mode : "all";
  return (
    <>
      <Group title={ts("stFeedTitle")}>
        <ChoiceLine<FeedFilterMode> label={ts("stFeedContentLabel")} value={modeNow}
          options={[{ value: "all", text: r(text("feedModeAll")) }, { value: "scenes", text: r(text("feedModeScenes")) }, { value: "galleries", text: r(text("feedModeGalleries")) }]}
          onChange={setMode} />
        <ChoiceLine<1 | 2> label={ts("stFeedColumnsLabel")} sub={ts("stFeedColumnsSub")} value={columns}
          options={[{ value: 1, text: r(webText("webFeedColumnsOne")) }, { value: 2, text: r(webText("webFeedColumnsTwo")) }]} onChange={setColumns} />
        <ChoiceLine<FeedWidthStep> label={r(webText("webFeedWidthLabel"))} value={width}
          options={[{ value: 1, text: r(webText("webFeedWidthNarrow")) }, { value: 2, text: r(webText("webFeedWidthStandard")) },
            { value: 3, text: r(webText("webFeedWidthWide")) }, { value: 4, text: r(webText("webFeedWidthWider")) }]} onChange={setWidth} />
        <ChoiceLine<number> label={r(text("feedGridSizeLabel"))} value={gridNow}
          options={[{ value: 0, text: ts("stGridAuto") }, ...feedGridSizes.map((n) => ({ value: n, text: String(n) }))]} onChange={setGrid} />
        <ChoiceLine<0 | 1 | 2> label={ts("stPreloadLabel")} value={preload}
          options={[{ value: 0, text: r(text("setValuePreloadNextOff")) }, { value: 1, text: r(text("setValuePreloadNextNormal")) }, { value: 2, text: r(text("setValuePreloadNextMore")) }]}
          onChange={setPreload} />
        <ChoiceLine<"page" | "zoom"> label={ts("stWheelLabel")} sub={ts("stWheelSub")} value={wheelMode}
          options={[{ value: "page", text: ts("stWheelPage") }, { value: "zoom", text: ts("stWheelZoom") }]} onChange={setWheelMode} />
      </Group>
      <Group title={ts("stReelsTitle")}>
        <SwitchLine label={r(text("reelsLoop"))} sub={r(text("reelsLoopSub"))} on={loop} onChange={setLoop} />
        <SwitchLine label={r(text("reelsAutoAdvance"))} sub={r(loop ? text("reelsAutoAdvanceLoopOn") : text("reelsAutoAdvanceSub"))}
          on={autoAdvance && !loop} disabled={loop} onChange={setAutoAdvance} />
        <ChoiceLine<number> label={ts("stSkipForwardLabel")} sub={ts("stSkipSub")} value={nearestChoice(skipFwd, SKIP_FORWARD_CHOICES)}
          options={SKIP_FORWARD_CHOICES.map((n) => ({ value: n, text: ts("stSkipValue", { value: n }) }))} onChange={setSkipFwd} />
        <ChoiceLine<number> label={ts("stSkipBackLabel")} sub={ts("stSkipSub")} value={nearestChoice(skipBack, SKIP_BACK_CHOICES)}
          options={SKIP_BACK_CHOICES.map((n) => ({ value: n, text: ts("stSkipValue", { value: n }) }))} onChange={setSkipBack} />
      </Group>
    </>
  );
}
