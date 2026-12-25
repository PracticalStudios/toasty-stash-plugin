// About (owner 2026-12-21, Patreon Q3 A): the support link and the plugin's two GitHub addresses, one card of three rows, each a real link to
// another site in a new tab. The row labels are the app's words.
import * as React from "react";
import { Group } from "../Group";
import { NavLine } from "../Rows";
import { resolveText, text } from "../../ui/text";
import { ts } from "../../core/stringsSettings";

const PATREON = "https://www.patreon.com/c/toastystash";
const SOURCE = "https://github.com/PracticalStudios/toasty-stash-desktop";

export default function AboutSection(): React.ReactElement {
  const r = resolveText;
  return (
    <Group>
      <NavLine external label={r(text("supportHero"))} sub={ts("stAboutPatreon")} href={PATREON} />
      <NavLine external label={r(text("adminAboutLinkIssues"))} href={SOURCE + "/issues"} />
      <NavLine external label={r(text("adminAboutLinkSource"))} href={SOURCE} />
    </Group>
  );
}
