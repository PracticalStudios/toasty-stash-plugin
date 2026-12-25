// Playback (SETTINGS-SPEC 4.4): the watch page. Autoplay next video and Theater by default are the watch page's own stored choices (the same keys its
// buttons write), Partly watched videos (Continue / Start over; "Ask" waits for the resume prompt), Default speed and Captions on (the first caption file
// when the scene has one). The app's Playback also has swipe gestures (touch) and caption size/background (not built in the plugin's gear window).
import * as React from "react";
import { Group } from "../Group";
import { ChoiceLine, NavLine, SwitchLine } from "../Rows";
import { PREFS, SPEEDS } from "../prefs";
import type { ResumeChoice } from "../prefs";
import { usePref } from "../usePref";
import type { SectionProps } from "../types";
import { resolveText, text } from "../../ui/text";
import { ts } from "../../core/stringsSettings";

const r = resolveText;
/** Stash's own Interface settings (autostart and play history are Stash's: read there, never written here): same window, Stash's router. */
const STASH_INTERFACE_PATH = "/settings?tab=interface";

export default function PlaybackSection(props: SectionProps): React.ReactElement {
  const { prefs } = props;
  const [autoplay, setAutoplay] = usePref(prefs, PREFS.watchAutoplay);
  const [theater, setTheater] = usePref(prefs, PREFS.watchTheater);
  const [captions, setCaptions] = usePref(prefs, PREFS.captions);
  const [resume, setResume] = usePref(prefs, PREFS.resume);
  const [speed, setSpeed] = usePref(prefs, PREFS.speed);
  const stashInterfaceUrl = new URL(STASH_INTERFACE_PATH.slice(1), document.baseURI).toString(); // a real link under Stash's base
  return (
    <>
      <Group title={ts("stWatchTitle")}>
        <SwitchLine label={r(text("setAppAutoplayNextLabel"))} on={autoplay} onChange={setAutoplay} />
        <SwitchLine label={ts("stTheaterLabel")} on={theater} onChange={setTheater} />
        <SwitchLine label={r(text("setAppCaptionsOnLabel"))} sub={ts("stCaptionsSub")} on={captions} onChange={setCaptions} />
      </Group>
      <Group title={ts("stStartTitle")}>
        <ChoiceLine<ResumeChoice> label={r(text("setAppResumeBehaviorLabel"))} value={resume}
          options={[{ value: "continue", text: r(text("settingsValueResumeContinue")) }, { value: "restart", text: r(text("settingsValueResumeStartOver")) }]}
          onChange={setResume} />
        <ChoiceLine<number> label={r(text("setAppDefaultSpeedLabel"))} value={speed}
          options={SPEEDS.map((v) => ({ value: v, text: ts("stSpeedValue", { value: v }) }))} onChange={setSpeed} />
      </Group>
      <Group title={ts("stStashSettingsTitle")}>
        <NavLine label={ts("stStashInterfaceLabel")} sub={ts("stStashInterfaceSub")} href={stashInterfaceUrl} onPress={() => props.go(STASH_INTERFACE_PATH)} />
      </Group>
    </>
  );
}
