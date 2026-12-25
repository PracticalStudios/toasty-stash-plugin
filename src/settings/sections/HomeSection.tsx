// Home (SETTINGS-DESKTOP-DESIGN 2): the Cards group: Video previews, Organized badge (moved here from Appearance, it is a card option) and the Home rows link
// row, which opens Home with ?customize (Home reads the flag once and opens its rows editor). Items per page is NOT here: nothing in the plugin reads a page
// size from the settings, so a row for it would be a control that does nothing.
import * as React from "react";
import { Group } from "../Group";
import { NavLine, SwitchLine } from "../Rows";
import { PREFS } from "../prefs";
import { usePref } from "../usePref";
import type { SectionProps } from "../types";
import { resolveText, text } from "../../ui/text";
import { ts } from "../../core/stringsSettings";

/** Home's address with the customize flag (the section file never imports shell/routes, see types.ts). */
const HOME_CUSTOMIZE_PATH = "/plugins/toasty/home?customize";

export default function HomeSection(props: SectionProps): React.ReactElement {
  const [previews, setPreviews] = usePref(props.prefs, PREFS.previews);
  const [badge, setBadge] = usePref(props.prefs, PREFS.organizedBadge);
  let href: string | undefined;
  try { href = new URL(HOME_CUSTOMIZE_PATH.replace(/^\//, ""), document.baseURI).toString(); } catch { href = undefined; }
  return (
    <Group title={ts("stCardsTitle")}>
      <SwitchLine label={ts("stPreviewsLabel")} sub={ts("stPreviewsSub")} on={previews} onChange={setPreviews} />
      <SwitchLine label={resolveText(text("setAppShowOrganizedBadgeLabel"))} sub={resolveText(text("setAppShowOrganizedBadgeDesc"))} on={badge} onChange={setBadge} />
      <NavLine label={ts("stHomeRowsLabel")} sub={ts("stHomeRowsSub")} href={href} onPress={() => props.go(HOME_CUSTOMIZE_PATH)} />
    </Group>
  );
}
