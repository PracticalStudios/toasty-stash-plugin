/**
 * FD-11c EnumEditor.tsx: the multi-choice chips of the gender (six) and orientation (three) editors (C-F76). App:
 * criterion_editor.dart:601-636 (a Wrap of StashChip per choice, labelled BrowseStrings.gender / orientation; a tap toggles the
 * value). Controlled; a checkbox group (see ChoiceChips): every chip is a tab stop and Space toggles it.
 */
import * as React from "react";
import { text, resolveText } from "../../../ui/text";
import type { PinnedState } from "../../../ui/props";
import { GENDER_CHOICES, ORIENTATION_CHOICES } from "../../criteria";
import { genderWords, orientationWords } from "../summary";
import { ChoiceChips } from "./ChoiceChips";

export interface EnumEditorProps {
  readonly kind: "gender" | "orientation";
  /** The wire values picked. */
  readonly value: ReadonlyArray<string>;
  readonly onToggle: (wire: string, on: boolean) => void;
  readonly pins?: Readonly<Record<string, PinnedState>>;
}

/** C-F76. */
export function EnumEditor(props: EnumEditorProps): React.ReactElement {
  const { kind, value, onToggle, pins } = props;
  const gender = kind === "gender";
  const choices = gender ? GENDER_CHOICES : ORIENTATION_CHOICES;
  return (
    <ChoiceChips componentId="C-F76" mode="multi" options={choices.map(([wire]) => ({ value: wire, label: gender ? genderWords(wire) : orientationWords(wire) }))}
      selected={value} ariaLabel={resolveText(text(gender ? "browseCritGender" : "browseCritOrientation"))} pins={pins} onToggle={onToggle} />
  );
}
