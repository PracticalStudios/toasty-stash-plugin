/**
 * FD-11c editors/index.tsx: the Feed filter window's criterion editor (the app's CriterionEditor in inline mode, D90 1a B,
 * features/browse/ui/criterion_editor.dart:75-232, 345-401) and `feedEditorOf(deps)`, the one function the Feed assembly hands the
 * panel as its `renderEditor` slot (FeedFilterPanelProps.renderEditor, Panel.tsx EditorSlot).
 *
 * The editor is drawn INSIDE the panel's editor card (it returns the card's children: Condition, the value editors, the message).
 * What it holds is what the app's editor state holds: the draft of the fields (condition, texts, stars, choices, names). It
 * starts from `current` (the draft criterion of the field, or null) when the card is built; the panel builds the card again when
 * something outside the editor changes the criterion (FD-11b rule S11), so `current` is read once. Every edit builds the
 * criterion again (build.ts); a criterion that builds goes up through `onChange(c)`; one that does not sends nothing and, unless
 * it is only half filled ("Enter a value.", "Pick at least one."), shows its message. "Any" of a yes / no editor calls
 * `onChange(null)` (the field is cleared). The sub-editors are controlled views of this draft.
 *
 * Which editor (editorFor of FL-01) and its conditions (the spec's allowed conditions; none for yes / no, flag and orientation):
 *   text: Condition + Value | number: Condition + Value or From and To | rating: Condition + star rows | duration, date: as number
 *   with hints | boolean, flag: Any / Yes / No | resolution: Condition + single-choice chips | gender: Condition + multi-choice
 *   chips | orientation: multi-choice chips | names (ids): Condition + include-sub-items switch (hierarchical) + the picker.
 *
 * Keyboard and Back: Tab goes through the controls in order. Escape closes the open condition menu first (the kit's window) and
 * then reaches the panel, which closes the card; Back is the panel's history entry for the card, with the menu's own entry above
 * it (pass the panel's `overlays` in `deps` so both are on one history).
 */
import * as React from "react";
import type { Criterion, CriterionSpec, IdLabel } from "../../api";
import { modifierIsNullCheck, modifierUsesSecondValue, newCriterion } from "../../criteria";
import { editorFor } from "../../registry";
import type { OverlayHistory } from "../../../shell/api";
import { text } from "../../../ui/text";
import { Validation } from "../Validation";
import { buildCriterion, draftOf, modifiersOf, shownError } from "./build";
import type { EditorDraft, EditorErrorKey } from "./build";
import { ConditionField } from "./Condition";
import { ValueFields } from "./ValueFields";
import { RatingEditor } from "./RatingEditor";
import { YesNoEditor } from "./YesNoEditor";
import type { YesNoValue } from "./YesNoEditor";
import { ResolutionEditor } from "./ResolutionEditor";
import { EnumEditor } from "./EnumEditor";
import { NamesEditor } from "./NamesEditor";

/** What the names editor gives the picker (FD-11d) for its own criterion: the picked names are `current.items`; a change the
 *  picker makes comes back through `onChange` (an ids criterion; null clears the picked names). */
export interface NamesPickerContext {
  readonly spec: CriterionSpec;
  readonly current: Criterion | null;
  readonly onChange: (c: Criterion | null) => void;
}

/** What the Feed assembly passes (local extras: FeedFilterPanelProps carries none of these). */
export interface FeedEditorDeps {
  /** The screen's one OverlayHistory (the panel's): the open condition menu holds one entry on it, above the card's. */
  readonly overlays?: OverlayHistory;
  /** FD-11d's name picker (search, picked chips, result rows); absent: an empty picker area. */
  readonly namesPicker?: (ctx: NamesPickerContext) => React.ReactNode;
}

export interface CriterionEditorProps {
  readonly spec: CriterionSpec;
  readonly current: Criterion | null;
  readonly onChange: (c: Criterion | null) => void;
  readonly deps?: FeedEditorDeps;
}

/** The ids criterion the picker sees: the draft's names even while there are none (the built criterion would not exist). */
function idsViewOf(spec: CriterionSpec, d: EditorDraft): Criterion {
  const base = newCriterion(spec);
  if (base.type !== "ids") return base;
  const hierarchical = spec.kind === "hierarchicalMultiId";
  return { ...base, modifier: d.modifier ?? base.modifier, items: d.ids.slice(), depth: hierarchical ? (d.subItems ? -1 : 0) : null };
}

let serial = 0;

/** The editor of one field, inline in the panel's card. */
export function CriterionEditor(props: CriterionEditorProps): React.ReactElement | null {
  const { spec, current, onChange, deps } = props;
  const type = editorFor(spec);
  const [draft, setDraft] = React.useState<EditorDraft>(() => draftOf(spec, current));
  const [error, setError] = React.useState<EditorErrorKey | null>(null);
  const draftRef = React.useRef(draft);
  /** The criterion the editor opened on: an edit keeps whatever the editor does not show (build.ts carryOver). */
  const existingRef = React.useRef(current);
  const onChangeRef = React.useRef(onChange);
  onChangeRef.current = onChange;
  const idRef = React.useRef("");
  if (idRef.current === "") idRef.current = "ts-ff-valid-" + ++serial;

  /** An edit: the draft changes, the criterion is built again (CriterionEditorState._changed). */
  const edit = (patch: Partial<EditorDraft>): void => {
    const next: EditorDraft = { ...draftRef.current, ...patch };
    draftRef.current = next;
    setDraft(next);
    const r = buildCriterion(spec, next, existingRef.current);
    setError(shownError(r.error));
    if (r.error === null && r.criterion !== null) onChangeRef.current(r.criterion);
  };

  if (type === null) return null;
  const mods = modifiersOf(spec);
  const m = draft.modifier;
  const needsValue = !(m !== null && modifierIsNullCheck(m));
  const two = m !== null && modifierUsesSecondValue(m);
  const message = error === null ? null : text(error);

  const yesNo = (v: YesNoValue): void => {
    if (v === "any") {
      draftRef.current = { ...draftRef.current, any: true };
      setDraft(draftRef.current);
      setError(null);
      onChangeRef.current(null);
    } else {
      edit({ any: false, bool: v === "yes" });
    }
  };

  let body: React.ReactNode = null;
  if (needsValue) {
    switch (type) {
      case "text":
      case "number":
      case "duration":
      case "date":
        body = <ValueFields kind={type} two={two} v1={draft.v1} v2={draft.v2} invalid={error !== null} describedBy={idRef.current}
          onChange={(which, v) => edit(which === 1 ? { v1: v } : { v2: v })} />;
        break;
      case "rating":
        body = <RatingEditor two={two} stars1={draft.stars1} stars2={draft.stars2} onChange={(which, n) => edit(which === 1 ? { stars1: n } : { stars2: n })} />;
        break;
      case "boolean":
      case "flag":
        body = <YesNoEditor value={draft.any ? "any" : draft.bool ? "yes" : "no"} onChange={yesNo} />;
        break;
      case "resolution":
        body = <ResolutionEditor value={draft.resolution} onChange={(wire) => edit({ resolution: wire })} />;
        break;
      case "gender":
      case "orientation":
        body = <EnumEditor kind={type} value={draft.enums}
          onToggle={(wire, on) => edit({ enums: on ? [...draftRef.current.enums.filter((w) => w !== wire), wire] : draftRef.current.enums.filter((w) => w !== wire) })} />;
        break;
      case "ids": {
        const view = idsViewOf(spec, draft);
        const picker = deps?.namesPicker?.({
          spec, current: view,
          onChange: (c) => edit({ ids: c !== null && c.type === "ids" ? ((c.items ?? []) as ReadonlyArray<IdLabel>) : [] }),
        });
        body = <NamesEditor hasDepth={spec.kind === "hierarchicalMultiId"} subItems={draft.subItems} onSubItems={(on) => edit({ subItems: on })} picker={picker} />;
        break;
      }
    }
  }
  return (
    <>
      {mods.length > 0 && m !== null ? <ConditionField value={m} values={mods} overlays={deps?.overlays} onChange={(next) => edit({ modifier: next })} /> : null}
      {body}
      <Validation message={message} id={idRef.current} />
    </>
  );
}

/** The panel's `renderEditor` slot (EditorSlot of Panel.tsx): `(spec, current, onChange) => the editor`. Hand it to
 *  `FeedFilterPanel` as `renderEditor`, with `valueTextOf` from ../summary. */
export function feedEditorOf(deps: FeedEditorDeps = {}): (spec: CriterionSpec, current: Criterion | null, onChange: (c: Criterion | null) => void) => React.ReactNode {
  return (spec, current, onChange) => <CriterionEditor spec={spec} current={current} onChange={onChange} deps={deps} />;
}

export { valueTextOf, criterionSummary } from "../summary";
export { buildCriterion, draftOf, isValidDate, modifiersOf, parseDuration, parseNumber, numberFieldAccepts, shownError, isQuietError } from "./build";
export type { EditorDraft, EditorErrorKey, BuildResult } from "./build";
