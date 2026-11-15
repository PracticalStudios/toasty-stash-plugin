/**
 * RL-13 PickRow.tsx: the pick row (C-RF13), one row of the Reels picker list. Port of ReelsPickRow
 * (lib/features/reels/ui/reels_pick_row.dart:17): a round initial (32), ringed while the row is picked, the name (up to 2
 * lines), the optional "N scenes" line, and at the end a round accent tick (24) whose place is kept while the row is not
 * picked. At least 56 high. A real picture (D237) fills the round over the initial and fades in over 180 ms (no fade when
 * animations are off); while it loads, when it fails, and when the row has none the initial stays. The initial is the
 * first character in upper case; an empty name draws a neutral minus mark.
 *
 * Semantics: a native button with role="checkbox" and aria-checked (the app: "a ticked choice among several: TalkBack
 * reads a checkbox"); a press (click, Enter, Space) toggles. The round is aria-hidden: the row is named by the name and
 * the scene line. Pictures: the kit's Picture (lazy, no layout shift); its grey placeholder is hidden here, because the
 * app keeps the initial visible under a picture that is not there yet.
 *
 * Differences from the prototype's drawing (the app wins): see the hand-back of RL-13 (ring inside the round, not outside
 * it; the tick is a filled accent circle; the name is not bold when picked; the scene line is tertiary text).
 */
import * as React from "react";
import type { PickRowProps } from "../../ui/props";
import { Pressable, classes } from "../../ui/Pressable";
import { Picture } from "../../ui/Picture";
import { resolveText } from "../../ui/text";
import { pickerImageUrl, pickerInitial, pickerSceneLine } from "./pickerState";

/** What the interface type lacks (local extras, listed in the hand-back). */
export interface PickRowExtras {
  /** Gallery only: draw the picture half-way through its fade. */
  readonly arriving?: boolean;
}

export function PickRow(props: PickRowProps & PickRowExtras): React.ReactElement {
  const { row, picked, onPress, onMenu, disabled, href, pin, arriving } = props;
  const letter = pickerInitial(row.name);
  const url = pickerImageUrl(row.imageUrl);
  const line = pickerSceneLine(row);
  return (
    <Pressable
      className={classes("ts-window-row", "ts-window-row--tall", "ts-rfe-pick", picked && "is-picked", arriving && "is-arriving")}
      componentId="C-RF13"
      attrs={{ role: "checkbox", "aria-checked": picked ? "true" : "false" }}
      onPress={onPress}
      onMenu={onMenu}
      disabled={disabled}
      href={href}
      pin={pin}
    >
      <span className="ts-rfe-pick__lead" aria-hidden="true">
        <span className={classes("ts-avatar", "ts-avatar--md", "ts-rfe-pick__round", picked && "is-picked")}>
          {letter === "" ? <span className="ts-rfe-pick__minus" /> : <span className="ts-rfe-pick__letter">{letter}</span>}
          {url !== null ? <Picture src={url} alt="" shape="circle" placeholder="still" /> : null}
        </span>
      </span>
      <span className="ts-window-row__text">
        <span className="ts-window-row__label ts-window-row__label--wrap">{row.name === "" ? " " : row.name}</span>
        {line !== null ? <span className="ts-window-row__sub">{resolveText(line)}</span> : null}
      </span>
      <span className={classes("ts-rfe-pick__tick", picked && "is-on")} aria-hidden="true">
        {picked ? <span className="ts-icon ts-icon--check" /> : null}
      </span>
    </Pressable>
  );
}
