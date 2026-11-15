/**
 * FD-11c ChoiceChips.tsx: the wrapped row of outline chips of the resolution editor (C-F75, one choice) and the gender and
 * orientation editor (C-F76, several choices). App: criterion_editor.dart:573-636 (a Wrap of StashChip, spacing and run spacing
 * space2, `selected` and `onSelected`).
 * Drawn with the kit's Pressable and the chip classes of the prototype (ts-chip ts-chip--outline is-selected): the kit's Chip
 * gives the pressed state only as `aria-pressed` and no role, and these groups need radio and checkbox roles (the Chip's
 * missing `role` / `attrs` extras are listed in the hand-back).
 *
 * Keyboard:
 *  - single (resolution): a radio group (role radiogroup, chips role radio, aria-checked). One tab stop (the chosen chip, or the
 *    first); Left / Up and Right / Down move to the previous and next chip AND choose it; Home and End the first and last;
 *    Space and Enter choose the focused chip. There is no way to clear a resolution (the app has none).
 *  - multi (gender, orientation): a checkbox group (role group, chips role checkbox, aria-checked). Every chip is a tab stop;
 *    Space and Enter toggle it.
 */
import * as React from "react";
import { Pressable, classes } from "../../../ui/Pressable";
import type { PinnedState } from "../../../ui/props";

export interface ChoiceChipOption {
  readonly value: string;
  readonly label: string;
}

export interface ChoiceChipsProps {
  readonly componentId: "C-F75" | "C-F76";
  readonly mode: "single" | "multi";
  readonly options: ReadonlyArray<ChoiceChipOption>;
  /** The chosen values (one at most when single). */
  readonly selected: ReadonlyArray<string>;
  /** The group's spoken name. */
  readonly ariaLabel: string;
  /** single: the value chosen. multi: the value toggled and whether it is now on. */
  readonly onToggle: (value: string, on: boolean) => void;
  /** Gallery only: a pinned look per option value. */
  readonly pins?: Readonly<Record<string, PinnedState>>;
}

export function ChoiceChips(props: ChoiceChipsProps): React.ReactElement {
  const { componentId, mode, options, selected, ariaLabel, onToggle, pins } = props;
  const single = mode === "single";
  const chosen = options.findIndex((o) => selected.includes(o.value));
  const tabStop = chosen >= 0 ? chosen : 0;

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (!single || e.altKey || e.ctrlKey || e.metaKey) return;
    const els = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("[data-value]"));
    const from = els.indexOf(e.target as HTMLElement);
    if (from < 0) return;
    let to: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") to = from + 1;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") to = from - 1;
    else if (e.key === "Home") to = 0;
    else if (e.key === "End") to = options.length - 1;
    if (to === null) return;
    e.preventDefault();
    const n = options.length;
    const i = ((to % n) + n) % n;
    onToggle(options[i].value, true);
    els[i].focus();
  };

  return (
    <div className="ts-chip-row ts-chip-row--wrap ts-ff-chips" role={single ? "radiogroup" : "group"} aria-label={ariaLabel}
      data-component={componentId} onKeyDown={onKeyDown}>
      {options.map((o, i) => {
        const on = selected.includes(o.value);
        const attrs: Record<string, string | undefined> = {
          role: single ? "radio" : "checkbox",
          "aria-checked": on ? "true" : "false",
          "data-value": o.value,
        };
        if (single) attrs.tabIndex = i === tabStop ? "0" : "-1";
        return (
          <Pressable key={o.value} className={classes("ts-chip", "ts-chip--outline", on && "is-selected")} attrs={attrs} pin={pins?.[o.value]}
            onPress={() => { if (single) { if (!on) onToggle(o.value, true); } else onToggle(o.value, !on); }}>
            <span className="ts-chip__label">{o.label}</span>
          </Pressable>
        );
      })}
    </div>
  );
}
