/**
 * FD-11c NamesEditor.tsx: the names editor (C-F77): the "Include sub-items" switch (hierarchical lists only: tags, studios,
 * groups... the specs with `hierarchicalMultiId`), then the name picker. App: criterion_editor.dart:638-671 (SwitchListTile
 * criterion-subitems above the IdPicker, which sits inline with a 240 dp list). The condition chooser above them is C-F71.
 *
 * The picker (search, picked chips, result rows) is FD-11d's: this editor takes it as the `picker` node, built by the `namesPicker`
 * prop of `feedEditorOf` for the editor's own criterion (see index.tsx). Without one the app's layout is drawn with an empty
 * picker area of the same 240 px height.
 *
 * Rules: controlled (the switch value in, `onSubItems(on)` out). The switch is the kit's switch row: one control, role switch,
 * Space and Enter turn it. Off stores depth 0, on stores -1 (build.ts).
 */
import * as React from "react";
import { SwitchRow } from "../../../ui/SwitchRow";
import { text } from "../../../ui/text";
import type { PinnedState } from "../../../ui/props";

export interface NamesEditorProps {
  /** Show the include-sub-items switch (the spec has a depth). */
  readonly hasDepth: boolean;
  readonly subItems: boolean;
  readonly onSubItems: (on: boolean) => void;
  /** The picker (FD-11d); absent: an empty picker area. */
  readonly picker?: React.ReactNode;
  /** Gallery only: forced look of the switch row. */
  readonly pin?: PinnedState;
}

/** C-F77. */
export function NamesEditor(props: NamesEditorProps): React.ReactElement {
  const { hasDepth, subItems, onSubItems, picker, pin } = props;
  return (
    <div className="ts-ff-names" data-component="C-F77">
      {hasDepth ? (
        <div className="ts-ff-switch">
          <SwitchRow form="row" text={text("browseEditorSubItems")} on={subItems} pin={pin} onChange={onSubItems} />
        </div>
      ) : null}
      {picker !== undefined && picker !== null ? picker : <div className="ts-ff-list ts-ff-list--empty" aria-hidden="true" />}
    </div>
  );
}
