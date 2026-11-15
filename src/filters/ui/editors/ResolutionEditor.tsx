/**
 * FD-11c ResolutionEditor.tsx: the single-choice resolution chips (C-F75): 144p to 8k and Huge, wrapped. App:
 * criterion_editor.dart:573-599 (a Wrap of StashChip per `resolutionChoices`; a tap chooses the resolution, clears the message
 * and re-checks). The labels are the table's (criteria_catalog.dart:184-200): 144p, 240p, 360p, 480p, 540p, 720p, 1080p, 1440p,
 * 1920p, 4k, 5k, 6k, 7k, 8k, Huge. Controlled; a radio group (see ChoiceChips); a chosen chip stays chosen (no clearing).
 */
import * as React from "react";
import { resolveText, text } from "../../../ui/text";
import type { PinnedState } from "../../../ui/props";
import { ChoiceChips } from "./ChoiceChips";
import { RESOLUTION_CHOICES } from "./build";

export interface ResolutionEditorProps {
  /** The chosen ResolutionEnum value, or null. */
  readonly value: string | null;
  readonly onChange: (wire: string) => void;
  readonly pins?: Readonly<Record<string, PinnedState>>;
}

/** C-F75. */
export function ResolutionEditor(props: ResolutionEditorProps): React.ReactElement {
  const { value, onChange, pins } = props;
  return (
    <ChoiceChips componentId="C-F75" mode="single" options={RESOLUTION_CHOICES.map(([wire, label]) => ({ value: wire, label }))}
      selected={value === null ? [] : [value]} ariaLabel={resolveText(text("browseCritResolution"))} pins={pins}
      onToggle={(v) => onChange(v)} />
  );
}
