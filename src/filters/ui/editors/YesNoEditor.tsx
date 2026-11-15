/**
 * FD-11c YesNoEditor.tsx: the three-way control of the yes / no and flag editors (C-F74): Any, Yes, No. App:
 * criterion_editor.dart:534-571 (StashSegmented inline: Any (no criterion) / Yes / No, Any selected for a new criterion; the
 * dialog form has Yes and No only and is not used by the Feed). Drawing: prototype C-F74 (ts-segmented).
 *
 * Rules: controlled. A single-choice radio group (the kit's Segmented): one tab stop; arrow keys move and choose; Home and End
 * the ends. Any clears the criterion (the editor above calls onChange(null)); Yes and No set it.
 */
import * as React from "react";
import { Segmented } from "../../../ui/Segmented";
import { text } from "../../../ui/text";
import type { PinnedState, Text } from "../../../ui/props";

export type YesNoValue = "any" | "yes" | "no";

export interface YesNoEditorProps {
  readonly value: YesNoValue;
  readonly onChange: (v: YesNoValue) => void;
  /** Gallery only. */
  readonly pin?: PinnedState;
  /** The dialog's two-way form (no Any); the Feed never uses it. */
  readonly twoWay?: boolean;
}

/** C-F74. */
export function YesNoEditor(props: YesNoEditorProps): React.ReactElement {
  const { value, onChange, pin, twoWay } = props;
  const options: Array<{ value: YesNoValue; text: Text }> = [];
  if (twoWay !== true) options.push({ value: "any", text: text("browseFilterAny") });
  options.push({ value: "yes", text: text("browseEditorYes") }, { value: "no", text: text("browseEditorNo") });
  return <Segmented<YesNoValue> componentId="C-F74" options={options} value={value} pin={pin} onChange={onChange} />;
}
