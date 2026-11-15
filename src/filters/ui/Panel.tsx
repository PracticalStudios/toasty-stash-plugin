/**
 * FD-11b Panel.tsx: the criteria panel of the Feed filter window (C-F48 container, C-F62 frame): the chip strip, the
 * unsupported note (C-F68), the group headers (C-F67, the kit's section label), the criterion rows and the editor card
 * under the open row. Plus `FeedFilterPanel`, which draws it from the pure state of panelState.ts.
 * App: features/browse/ui/filter_panel.dart:36-270 (BrowseFilterPanel), features/feed/ui/feed_sheets.dart:375-394 (the
 * Feed's host of it).
 *
 * Rules (numbered in the FD-11b state rules note; the drawing rules):
 *  - The strip shows when there is a Saved chip, a search chip or a criterion (fp:217-222); the Feed always has the
 *    Saved chip, so the Feed's strip is always there.
 *  - The note shows while any criterion of the shown type cannot be read (fp:223-235).
 *  - Rows: the groups given (curated, minus D31), then "Applied criteria" with the applied criteria that are not among
 *    those rows but have an editor (fp:236-244). No empty-state text (BF-029).
 *  - One editor at a time; a row press toggles it; a chip press opens it (fp:94-108). The opened card takes focus;
 *    opening from a chip scrolls the card into view (fp:96-107; smooth unless the reduced-motion setting is on).
 *  - Keyboard (web, FD-11b brief): Escape while an editor is open closes the editor first and returns focus to its row;
 *    the window's own Escape is not reached. With `overlays`, an open editor holds one Back entry too, so Back closes
 *    the editor before the window. (The app's Back closes the whole sheet at once: listed in the hand-back.)
 */
import * as React from "react";
import { SectionLabel } from "../../ui/OptionRow";
import { classes } from "../../ui/Pressable";
import { resolveText, text } from "../../ui/text";
import type { FilterPanelProps, PinnedState, Text } from "../../ui/props";
import { animateScroll, scrollParentOf } from "../../feed/scrollMotion";
import type { OverlayHandle, OverlayHistory } from "../../shell/api";
import type { Criterion, CriterionSpec } from "../api";
import { criterionOf, emptyObjectFilter } from "../criteria";
import { CRITERION_GROUP_LABEL_KEY, criterionSpec } from "../registry";
import { ChipStrip, CriterionChip, SavedChip, SearchChip, criterionLabelOf, shownText } from "./Chips";
import { CriterionRow, EditorCard, EditorRoom } from "./CriterionRow";
import { editableSpec, panelModel, acceptAll } from "./panelState";
import type { AcceptsCriterion, PanelAction, PanelKind, PanelState } from "./panelState";

/** Extras of this component, not in FilterPanelProps (listed in the hand-back as interface lines wanted). */
export interface PanelExtras {
  /** C-F48 or C-F62 (the gallery draws both ids). Default C-F62. */
  readonly componentId?: "C-F48" | "C-F62";
  /** The editor generation (panelState S11): the card is built again when it changes. Default 0. */
  readonly generation?: number;
  /** The screen's one OverlayHistory: an open editor holds one entry, so Back closes it first. */
  readonly overlays?: OverlayHistory;
  /** Gallery only: pinned looks. */
  readonly pins?: {
    readonly rows?: Readonly<Record<string, PinnedState>>;
    readonly chips?: Readonly<Record<string, PinnedState>>;
    readonly saved?: PinnedState;
    readonly search?: PinnedState;
    readonly scrolled?: boolean;
  };
}
/** FilterPanelProps with `labelOf` widened to a plain string (an id with no label key reads as the id). */
export type PanelProps = Omit<FilterPanelProps, "labelOf"> & {
  readonly labelOf: (spec: CriterionSpec) => Text | string;
} & PanelExtras;

const kindOf = (e: string): PanelKind | null => (e === "scene" || e === "gallery" ? e : null);

/** The editor card's element id for a field. */
function cardId(entity: string, id: string): string {
  return "ts-ff-editor-" + entity + "-" + id;
}

const TABBABLE = "a[href], button:not([disabled]), input:not([disabled]):not([type=\"hidden\"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex=\"-1\"])";

/** C-F48 / C-F62. */
export function Panel(props: PanelProps): React.ReactElement {
  const {
    entity, groups, applied, savedChip, searchChip, unsupportedNote, openId, look, labelOf, valueTextOf, onOpen, onRemove,
    onRemoveSearchChip, onSaved, renderEditor, componentId = "C-F62", generation = 0, overlays, pins,
  } = props;
  const kind = kindOf(entity);
  const cardRef = React.useRef<HTMLDivElement | null>(null);
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  /** How the open editor was opened: "chip" scrolls it into view (fp:96-107); "row" and "row-close" from this panel. */
  const openedBy = React.useRef<"chip" | "row" | null>(null);
  const onOpenRef = React.useRef(onOpen);
  onOpenRef.current = onOpen;

  const labelFor = (id: string): Text | string => {
    const spec = kind === null ? null : criterionSpec(kind, id);
    return spec !== null ? labelOf(spec) : criterionLabelOf(id);
  };
  const focusRow = (id: string): void => {
    const root = rootRef.current;
    const btn = root ? Array.from(root.querySelectorAll<HTMLElement>(".ts-ff-row")).find((el) => el.getAttribute("data-field") === id) : undefined;
    if (btn) { try { btn.focus({ preventScroll: false }); } catch { /* focus is a courtesy */ } }
  };
  const closeEditor = (): void => {
    const id = openId;
    if (id === null) return;
    onOpenRef.current(null);
    focusRow(id);
  };

  // Focus into the card when it opens from this panel; a chip-opened card scrolls into view. M-085: the scroll runs over
  // durState (240 ms) on easeSheet (filter_panel.dart:101-105), not the browser's own time and curve; instant under the
  // reduced-motion setting.
  React.useEffect(() => {
    const how = openedBy.current;
    openedBy.current = null;
    if (openId === null || how === null) return undefined;
    const card = cardRef.current;
    if (!card) return undefined;
    const first = Array.from(card.querySelectorAll<HTMLElement>(TABBABLE)).find((el) => el.tabIndex >= 0);
    try { (first ?? card).focus({ preventScroll: true }); } catch { /* focus is a courtesy */ }
    let stop: (() => void) | undefined;
    try {
      const sp = scrollParentOf(card, "y");
      const box = card.getBoundingClientRect();
      const viewTop = sp === null ? 0 : sp.getBoundingClientRect().top;
      const viewBottom = sp === null ? window.innerHeight : sp.getBoundingClientRect().bottom;
      let delta = 0;
      if (how === "chip" || box.top < viewTop) delta = box.top - viewTop;
      else if (box.bottom > viewBottom) delta = Math.min(box.bottom - viewBottom, box.top - viewTop);
      const cur = sp === null ? window.scrollY : sp.scrollTop;
      if (Math.abs(delta) >= 1) stop = animateScroll(sp, "y", cur + delta, "--ts-dur-state", "--ts-ease-sheet");
    } catch { /* a courtesy */ }
    return stop;
  }, [openId, generation]);

  // Back closes the open editor first: one history entry while an editor is open.
  React.useEffect(() => {
    if (!overlays || openId === null) return undefined;
    const id = openId;
    let handle: OverlayHandle | null = null;
    handle = overlays.push(() => { handle = null; onOpenRef.current(null); focusRow(id); });
    return () => { if (handle && handle.open) handle.close(); };
  }, [overlays, openId]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (e.key !== "Escape" || openId === null || e.defaultPrevented) return;
    e.preventDefault();
    e.stopPropagation();
    closeEditor();
  };

  const rowIds = new Set<string>();
  for (const g of groups) for (const sp of g.specs) rowIds.add(sp.id);
  const extra: CriterionSpec[] = [];
  if (kind !== null) {
    for (const c of applied) {
      if (rowIds.has(c.id)) continue;
      const sp = editableSpec(kind, c);
      if (sp !== null && !extra.some((x) => x.id === sp.id)) extra.push(sp);
    }
  }

  const row = (spec: CriterionSpec): React.ReactElement => {
    const current = criterionOfList(applied, spec.id);
    const value = current === null ? null : valueTextOf(current);
    const open = openId === spec.id;
    const title = labelOf(spec);
    const id = cardId(entity, spec.id);
    return (
      <React.Fragment key={"add-" + spec.id}>
        <CriterionRow title={title} valueText={value} open={open} controls={id} field={spec.id} pin={pins?.rows?.[spec.id]}
          onPress={() => { openedBy.current = open ? null : "row"; onOpen(open ? null : spec.id); }} />
        <EditorRoom open={open}>
          {open ? (
            <EditorCard key={"editor-" + spec.id + "-" + generation} ref={cardRef} id={id} label={shownText(title)}>
              {renderEditor(spec, current)}
            </EditorCard>
          ) : null}
        </EditorRoom>
      </React.Fragment>
    );
  };

  const stripShown = savedChip !== null || searchChip !== null || applied.length > 0;
  return (
    <div ref={rootRef} className={classes("ts-ff-panel", look === "overlay" && "ts-ff-panel--overlay")}
      data-component={componentId} onKeyDown={onKeyDown}>
      {stripShown ? (
        <ChipStrip scrolled={pins?.scrolled}>
          {savedChip !== null ? (
            <SavedChip name={savedChip.highlighted ? savedChip.name : null} onPress={onSaved} pin={pins?.saved} />
          ) : null}
          {searchChip !== null ? <SearchChip q={searchChip} onRemove={onRemoveSearchChip} pin={pins?.search} /> : null}
          {applied.map((c) => {
            const editable = kind === null ? null : editableSpec(kind, c);
            return (
              <CriterionChip key={"applied-" + c.id} criterion={c} label={labelFor(c.id)} pin={pins?.chips?.[c.id]}
                valueText={c.type === "unsupported" ? null : valueTextOf(c)}
                onOpen={editable === null ? undefined : () => { openedBy.current = "chip"; onOpen(c.id); }}
                onRemove={() => onRemove(c.id)} />
            );
          })}
        </ChipStrip>
      ) : null}
      {unsupportedNote ? (
        <p className="ts-ff-note" data-component="C-F68">{resolveText(text("browseFilterUnsupportedNote"))}</p>
      ) : null}
      {groups.map((g) => (
        <React.Fragment key={"group-" + g.group}>
          <SectionLabel text={g.title} />
          {g.specs.map(row)}
        </React.Fragment>
      ))}
      {extra.length > 0 ? (
        <React.Fragment key="group-applied">
          <SectionLabel text={text("browseFilterApplied")} />
          {extra.map(row)}
        </React.Fragment>
      ) : null}
    </div>
  );
}

function criterionOfList(list: ReadonlyArray<Criterion>, id: string): Criterion | null {
  for (const c of list) if (c.id === id) return c;
  return null;
}

// =====================================================================================================================
// The panel drawn from panelState (what the Feed assembly mounts inside FD-11a's window)
// =====================================================================================================================

/** The slot FD-11c fills: the editor of one field. `onChange(c)` puts a valid edit into the draft; `onChange(null)`
 *  clears the field (the app's onChanged / onCleared, fp:204-206). */
export type EditorSlot = (spec: CriterionSpec, current: Criterion | null, onChange: (c: Criterion | null) => void) => React.ReactNode;

export interface FeedFilterPanelProps {
  readonly state: PanelState;
  readonly dispatch: (a: PanelAction) => void;
  /** D31 (server_support.dart:33-34): default accepts every field. */
  readonly accepts?: AcceptsCriterion;
  /** BrowseStrings.criterionSummary of one criterion ("" when nothing to add): the row's value and the chip's
   *  "{label}: {value}". Supplied by the assembly (no port of criterionSummary exists yet: see the hand-back). */
  readonly valueTextOf: (c: Criterion) => string;
  /** FD-11c's editors. */
  readonly renderEditor: EditorSlot;
  /** FD-11e: opens the saved-filters sheet for `state.kind`. */
  readonly onSaved: () => void;
  readonly overlays?: OverlayHistory;
  readonly look?: "sheet" | "overlay";
}

/** The group headers' texts (criterion_registry.dart:76-87 via FL-01's key table). */
export function groupTitle(g: keyof typeof CRITERION_GROUP_LABEL_KEY): Text {
  return text(CRITERION_GROUP_LABEL_KEY[g] as "browseGroupCommon");
}

/** The criteria panel of the open window, from the pure state. Draws nothing while the window is closed. */
export function FeedFilterPanel(props: FeedFilterPanelProps): React.ReactElement | null {
  const { state, dispatch, accepts = acceptAll, valueTextOf, renderEditor, onSaved, overlays, look = "sheet" } = props;
  const m = panelModel(state, accepts);
  if (m === null) return null;
  const criteria = m.criteria ?? emptyObjectFilter(m.kind);
  return (
    <Panel
      key={m.kind}
      entity={m.kind}
      groups={m.groups.map((g) => ({ group: g.group, title: groupTitle(g.group), specs: g.specs }))}
      applied={criteria.criteria}
      savedChip={{ name: m.savedName ?? "", highlighted: m.savedName !== null }}
      searchChip={m.searchChip}
      unsupportedNote={m.unsupportedNote}
      openId={m.openId}
      look={look}
      labelOf={(spec) => criterionLabelOf(spec.id)}
      valueTextOf={valueTextOf}
      onOpen={(id) => {
        // The panel asks to open (a row, or a chip that has an editor) or to close; toggleRow opens a closed field.
        if (id === null) dispatch({ type: "closeEditor" });
        else if (id !== m.openId) dispatch(criterionOf(criteria, id) !== null ? { type: "openFromChip", id } : { type: "toggleRow", id });
      }}
      onRemove={(id) => dispatch({ type: "removeCriterion", id })}
      onRemoveSearchChip={() => dispatch({ type: "removeSearchChip" })}
      onSaved={onSaved}
      renderEditor={(spec, current) => renderEditor(spec, current, (c) => {
        if (c === null) dispatch({ type: "editorClear", id: spec.id });
        else dispatch({ type: "editorChange", criterion: c });
      })}
      generation={m.generation}
      overlays={overlays}
    />
  );
}
