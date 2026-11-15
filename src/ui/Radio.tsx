// UI-13: the radio form of C-Check (C-Y04, C-RF28): see Checkbox.tsx, which holds the one implementation of both.
import * as React from "react";
import type { CheckProps } from "./props";
import { Check } from "./Checkbox";

/** A radio. Give the radios of one group the same `name` so the arrow keys move between them. */
export function Radio(props: Omit<CheckProps, "kind">): React.ReactElement {
  return <Check {...props} kind="radio" />;
}
