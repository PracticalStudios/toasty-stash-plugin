// SO-06 (piece 6): the cast button, the one new control of the scene-open design. Icon only, one entry in the Home player's control row (through
// the `controlRowExtra` seam, filled when this module loads: Takeover.tsx imports it). It is drawn only when Stash's setting "Enable Chromecast" is
// on (handover.ts), and a press takes the door (SO-06): Stash's own page and player for this visit, at the second the address holds (the page keeps
// `t` of the address current). Casting is done by Stash's player; the Home player never casts.
import * as React from "react";
import { useHistory } from "react-router-dom";
import { Pressable } from "../ui/Pressable";
import { routerPathOf } from "../watch/address";
import { DOOR_HASH } from "./address";
import { useStashHandoverConfig } from "./handover";
import { fillSeams } from "./seams";

/** The one accessible name (Stash's own word for the feature; it is a product name, not translated). */
export const CAST_LABEL = "Chromecast";
const CAST_ICON = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M1 18v3h3c0-1.66-1.34-3-3-3zm0-4v2c2.76 0 5 2.24 5 5h2c0-3.87-3.13-7-7-7zm0-4v2c4.97 0 9 4.03 9 9h2c0-6.08-4.93-11-11-11zm20-7H3c-1.1 0-2 .9-2 2v3h2V5h18v14h-7v2h7c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2z'/%3E%3C/svg%3E\")";

export function CastButton(): React.ReactElement | null {
  const cfg = useStashHandoverConfig();
  const history = useHistory();
  if (!cfg.chromecast) return null;
  // The address without its hash, plus the door's mark: a push, so Back returns to the Home player (the chip's old behavior).
  const go = (): void => { history.push(routerPathOf(window.location.href.split("#")[0] + DOOR_HASH)); };
  return (
    <Pressable className="ts-wc-btn ts-wc-btn--plain" labelText={CAST_LABEL} attrs={{ "data-testid": "watch-cast" }} onPress={go}>
      <span className="ts-icon" style={{ "--ts-icon-src": CAST_ICON } as React.CSSProperties} aria-hidden="true" />
    </Pressable>
  );
}

fillSeams({ controlRowExtra: () => <CastButton /> });
