/**
 * FD-11c Validation.tsx: the validation message of the criterion editors (C-F78): red text under the controls, in a live region.
 * App: features/browse/ui/criterion_editor.dart:383-394 (a Semantics liveRegion around the text, key criterion-error, the
 * palette's danger ink; padding space4 by space2). Shown only while there is an error; one text per error:
 * "Enter a value.", "Enter a number.", "Use m:ss or h:mm:ss.", "Use YYYY-MM-DD.", "Pick at least one." (BF-054..BF-059).
 *
 * The element is the kit's error line (ts-field__error: danger ink, small body text). It has role "status" (a polite live
 * region, the app's liveRegion) and exists only while a message is set, so a new message is announced when it appears.
 * `id` lets the fields point at it (aria-describedby). Draws nothing for null.
 */
import * as React from "react";
import { resolveText } from "../../ui/text";
import type { Text } from "../../ui/props";

export interface ValidationProps {
  readonly message: Text | null;
  readonly id?: string;
}

/** C-F78. */
export function Validation(props: ValidationProps): React.ReactElement | null {
  const { message, id } = props;
  if (message === null) return null;
  return (
    <span className="ts-field__error ts-ff-valid" id={id} role="status" aria-live="polite" data-component="C-F78">{resolveText(message)}</span>
  );
}
