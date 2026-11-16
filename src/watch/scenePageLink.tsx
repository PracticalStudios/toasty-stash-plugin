// GAP-A (links out): "Open scene page", a real link to Stash's own scene page /scenes/<id> (edit, markers, file info, history, operations).
// SO-06 (piece 1B): /scenes/<id> now opens the Home player, so the link carries the door's mark (#stash-player): Stash's own page for that one visit
// (until the panel of piece 2 takes the chip over). The Feed pager's More row uses the same link and so takes the door too.
// App: player_details.dart, the outline button "Open scene page" (playerOpenScenePage, icon open_in_new) under the title of the Details.
// Used by the watch page's action row (ActionRow.tsx) and the Feed pager's More window (src/feedplay/Sheets.tsx).
//  - The address is built with stashHref (src/home/itemOpen.ts: under the page's base), plus `?t=<whole second>` when the player is past 1 s:
//    Stash's scene page reads `t` (ui/v2.5 Scene.tsx: queryParams.get("t")) and continues there. At 0 to 1 s the link is plain.
//  - A plain click goes through Stash's router (`onGo`, router.push), so Back returns to the plugin's page. Ctrl, Cmd and a middle click are
//    left to the browser (Pressable): a new tab. The anchor's href is refreshed from the player's position when the pointer arrives, when a
//    button is pressed on it and when it gets the focus, so a new tab opens at the second the video is at then (the link is drawn once).
import * as React from "react";
import { Chip } from "../ui/Chip";
import { OptionRow } from "../ui/OptionRow";
import { text } from "../ui/text";
import { stashHref } from "../home/itemOpen";
import { routerPathOf } from "./address";
import { DOOR_HASH, sceneIdOfPath } from "../sceneopen/address";
import { setTInSearch } from "./startPosition";

/** Stash's scene page address (under the page's base) with the start second when there is one (>= 1 whole second), and the door's mark.
 *  M2 (SO-06): at a scene address (/scenes/<id>) the address is built from the current search with only `t` set (setTInSearch), so Stash's own
 *  queue parameters stay byte for byte; away from a scene address (the old watch address, the Feed player) the form is the plain one. */
export function scenePageHref(sceneId: string, positionSec: number | null, baseHref?: string): string {
  const base = stashHref("scene", sceneId, baseHref);
  const t = positionSec === null || !Number.isFinite(positionSec) ? 0 : Math.floor(positionSec);
  let atScene = false;
  let search = "";
  try {
    atScene = sceneIdOfPath(routerPathOf(window.location.href)) === sceneId;
    search = window.location.search;
  } catch { /* no window: the plain form */ }
  if (atScene) return base + (t >= 1 ? setTInSearch(search, t) : search) + DOOR_HASH;
  return (t >= 1 ? base + "?t=" + String(t) : base) + DOOR_HASH;
}

export interface ScenePageLinkProps {
  readonly sceneId: string;
  /** The player's position now, seconds on the scene clock; null when there is no player (yet). */
  readonly getPositionSec: () => number | null;
  /** A plain click: the router path to go to (router.push). */
  readonly onGo: (routerPath: string) => void;
  /** "chip": the action row's outline pill (the app's outline button); "row": an option row of a sheet. */
  readonly form: "chip" | "row";
  readonly testId?: string;
}

export function ScenePageLink(props: ScenePageLinkProps): React.ReactElement {
  const { sceneId, getPositionSec, onGo, form } = props;
  const hrefNow = (): string => scenePageHref(sceneId, getPositionSec());
  const refresh = (e: React.SyntheticEvent<HTMLElement>): void => {
    const a = e.currentTarget.querySelector("a[href]");
    if (a !== null) a.setAttribute("href", hrefNow());
  };
  const go = (): void => onGo(routerPathOf(hrefNow()));
  const label = text("playerOpenScenePage");
  const first = scenePageHref(sceneId, null);
  return (
    <span style={{ display: "contents" }} className="ts-scene-page-link" data-testid={props.testId} onPointerOver={refresh} onMouseDownCapture={refresh} onFocusCapture={refresh}
      onKeyDownCapture={refresh}>
      {/* The chip stays a chip of its action row on purpose: the app's outline button is 40 px tall with 16 px side padding (buttonHeight); here it keeps the row's pill
          height (--ts-chip-h, 32 px) and padding (12 px) like its neighbors. Icon in the label's color (ui-02.css), the app's way. The More row has no icon, like its neighbors. */}
      {form === "chip"
        ? <Chip variant="outline" icon="open-in-new" label={label} href={first} onPress={go} />
        : <OptionRow text={label} href={first} onPress={go} />}
    </span>
  );
}
