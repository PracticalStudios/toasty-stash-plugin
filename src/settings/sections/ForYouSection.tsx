// For you (SETTINGS-SPEC 4.4): three rows that open the For you page (/plugins/toasty/for-you), each with its current value read from the existing settings
// view (the active style, the learning speed, the hidden cards). No control is copied: the For you page stays the one editor.
import * as React from "react";
import { Group } from "../Group";
import { NavLine } from "../Rows";
import type { SectionProps } from "../types";
import { styleName } from "../../foryou/Controls";
import { learningWord } from "../../foryou/Sliders";
import type { ForYouSettingsViewFull } from "../../foryou/settings";
import { resolveText, text } from "../../ui/text";

const r = resolveText;

export default function ForYouSection(props: SectionProps): React.ReactElement {
  const { s, go, route } = props;
  const [view, setView] = React.useState<ForYouSettingsViewFull>(() => s.forYouSettings.view());
  React.useEffect(() => { setView(s.forYouSettings.view()); return s.forYouSettings.subscribe(setView); }, [s]);
  const ready = !view.loading; // before the store has read its documents the values would be defaults, never the user's
  const row = (label: string, sub: string, target: "forYou" | "neverShow") => (
    <NavLine label={label} sub={ready ? sub : undefined} href={route(target).url} onPress={() => go(route(target).path)} />
  );
  const hidden = view.hidden.length;
  return (
    <Group title={r(text("forYouSettingsTitle"))}>
      {row(r(text("forYouStyleHeading")), styleName(view.knobs, view.knobs.activeId), "forYou")}
      {row(r(text("forYouLearningHeading")), r(learningWord(view.knobs.learning)), "forYou")}
      {row(r(text("forYouNeverShow")), hidden === 0 ? r(text("forYouNoHidden")) : r(text("feedHiddenCount", { count: hidden })), "neverShow")}
    </Group>
  );
}
