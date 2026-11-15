/**
 * FD-11d IdPicker.tsx: the name picker of the Feed's Filter window (C-F120 with its parts C-F121 search box, C-F122 picked
 * chips, C-F123 fold toggle, C-F124 result rows, C-F125 states and footer, C-F126 count line), for performers, studios, tags and
 * groups. Port of IdPicker as the Browse criterion editor uses it (lib/features/browse/ui/criterion_id_picker.dart :39, state
 * :149; criterion_editor.dart :650-667) over the shared state in pickerState.ts (the same state the Reels picker uses).
 *
 * What the app's Browse picker does, and this port follows (the numbers and their lines are in pickerState.ts):
 *  - Top to bottom: the picked chips (ABOVE the search box, all shown, no fold: `pickedBelowSearch` is false, :53), the search
 *    box (hint "Search", search icon, 200 characters, :486-488; no clear button), then the rows. NO count line: Browse passes no
 *    `countLabel` (:133), so none is drawn unless the assembly turns `showCount` on (the Reels window does, with its own keys).
 *  - The names come page by page (100 a page, name A to Z) from the server's name search; typing searches after 250 ms (:492)
 *    with no minimum length (an empty text lists the whole set); the next page is asked for when a row within 100 of the end of
 *    the loaded rows is near (:143, :583); a name that moves to a later page is shown once (:418).
 *  - A row is the checkbox row: the check mark first, the name (two lines at most, then an ellipsis; the id when there is no
 *    name, :602-612). A press toggles: a picked id comes off, any other goes on at the END of the picks (:453-464). The Reels
 *    form of the row (round picture or initial, "N scenes", a round tick at the end) is the optional `rowForm: "tick"`
 *    (criterion_id_picker.dart `pickRowBuilder` :83-93, what the Reels window passes).
 *  - Loading: a spinner (after the kit's delay); an error: "Couldn't search. Try again." with Retry; no rows: "No matches". A
 *    later page: a row-high spinner (no words); a failed later page: "Couldn't load more." with Retry, or, when the server could
 *    not be reached or the request was cancelled, a blank row and one more try at the next scroll (:616-657).
 *  - A new search takes the list back to its top (box mode: :277-283; page mode: only when the whole search box has scrolled off
 *    above the view, and only as far as puts the box at the top edge, :285-304).
 *
 * Keyboard (WAI-ARIA multi-select listbox, rows are `option`s with `aria-selected`; why: a pick is a choice among very many rows,
 * so the list is ONE tab stop with a roving tabindex (Arrow Up and Down, Home, End, Page Up and Down move; Space or Enter
 * toggles), not thousands of tab stops as a group of checkboxes would be). The search box, each chip's cross and the fold toggle
 * are ordinary tab stops. Escape is not handled here: it goes on to the panel, which closes the editor first (Panel.tsx).
 *
 * Long lists: every loaded row stays in the page (the app keeps every loaded row too) but a row outside the view costs no layout
 * or paint (`content-visibility: auto` with a remembered size: src/ui/feed/fd-11d.css), rows are memoized (a press re-renders the
 * pressed row only), and the focus moves without a re-render of the list. The kit's VirtualList scrolls the page, not an inner
 * box, so it does not fit the picker's own scrolling list. Measured: see the hand-back.
 */
import * as React from "react";
import type { Criterion, CriterionSpec, IdLabel, NameKind, NameRow } from "../api";
import type { IdPickerProps, NameSearch, PinnedState, Text } from "../../ui/props";
import { Spinner } from "../../ui/Spinner";
import { StateBlock } from "../../ui/StateBlock";
import { TextField } from "../../ui/TextField";
import { Checkbox } from "../../ui/Checkbox";
import { Picture } from "../../ui/Picture";
import { classes } from "../../ui/Pressable";
import { resolveText, text } from "../../ui/text";
import { newCriterion } from "../criteria";
import { PickedChips } from "./PickedChips";
import {
  PICKER_LOAD_AHEAD_ROWS, PICKER_MAX_QUERY, clampQueryGraphemes, pickerCountText, pickerFooter, pickerImageUrl, pickerInitial,
  pickerNearEndIndex, pickerPhase, pickerSceneLine, pickerToggle, useNamePicker,
} from "./pickerState";
import type { NamePickerOptions, PickerList } from "./pickerState";

// ---------------------------------------------------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------------------------------------------------

/** The name of a kind ("Performers" ...): the spoken name of the picker (criterion kinds' labels of the app). */
export function feedPickKindLabel(kind: NameKind): Text {
  switch (kind) {
    case "performer": return text("browseKindPerformers");
    case "studio": return text("browseKindStudios");
    case "group": return text("browseKindGroups");
    case "tag": return text("browseKindTags");
  }
}

/** The text a row shows: the name, or the id when it has none (`item.label ?? item.id`, :606). */
export function feedRowLabel(row: NameRow): string {
  return row.name === "" ? row.id : row.name;
}

/** Nearest ancestor that scrolls (a panel's body); null when the page scrolls. */
function scrollParentOf(el: HTMLElement | null): HTMLElement | null {
  for (let p = el?.parentElement ?? null; p !== null; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if (o === "auto" || o === "scroll") return p;
  }
  return null;
}

/** Calls `onNear` whenever the zero-height marker comes within 200 px of the scrolling view (also when it is on screen
 *  already when it is drawn). The marker is redrawn at a new index after each page, so a visible one fires again. */
function NearEndMarker(props: { readonly onNear: () => void; readonly rootOf: () => HTMLElement | null }): React.ReactElement {
  const ref = React.useRef<HTMLSpanElement>(null);
  const cb = React.useRef(props.onNear);
  cb.current = props.onNear;
  const rootOf = React.useRef(props.rootOf);
  rootOf.current = props.rootOf;
  React.useEffect(() => {
    const el = ref.current;
    if (el === null) return undefined;
    if (typeof IntersectionObserver === "undefined") { cb.current(); return undefined; }
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { cb.current(); return; }
    }, { root: rootOf.current(), rootMargin: "200px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return <span ref={ref} className="ts-fsv-pick__marker" role="presentation" aria-hidden="true" />;
}

// ---------------------------------------------------------------------------------------------------------------------
// The result row (C-F124)
// ---------------------------------------------------------------------------------------------------------------------

export interface FeedPickRowProps {
  readonly row: NameRow;
  readonly picked: boolean;
  readonly tabbable: boolean;
  readonly index: number;
  /** aria-setsize: the number of rows, or -1 while more are on the server. */
  readonly size: number;
  readonly form: "check" | "tick";
  readonly pin?: PinnedState;
  readonly onPress: (row: NameRow) => void;
}

/** One result row: a native button with role option (aria-selected), the prototype's markup. */
export const FeedPickRow = React.memo(function FeedPickRow(props: FeedPickRowProps): React.ReactElement {
  const { row, picked, tabbable, index, size, form, pin, onPress } = props;
  const label = feedRowLabel(row);
  const cls = classes("ts-fsv-pick", form === "tick" && "ts-fsv-pick--tick", picked && "is-picked", pin === "hover" && "is-hover",
    pin === "focus" && "is-focus", pin === "pressed" && "is-pressed");
  if (form === "check") {
    return (
      <button type="button" role="option" aria-selected={picked} aria-setsize={size} aria-posinset={index + 1} tabIndex={tabbable ? 0 : -1}
        className={cls} data-component="C-F124" data-id={row.id} onClick={() => onPress(row)}>
        <Checkbox checked={picked} decorative onChange={noop} />
        <span className="ts-fsv-pick__name">{label}</span>
      </button>
    );
  }
  const letter = pickerInitial(row.name);
  const url = pickerImageUrl(row.imageUrl);
  const line = pickerSceneLine(row);
  return (
    <button type="button" role="option" aria-selected={picked} aria-setsize={size} aria-posinset={index + 1} tabIndex={tabbable ? 0 : -1}
      className={cls} data-component="C-F124" data-id={row.id} onClick={() => onPress(row)}>
      <span className="ts-fsv-pick__lead" aria-hidden="true">
        <span className={classes("ts-avatar", "ts-avatar--md", "ts-fsv-pick__round", picked && "is-picked")}>
          {letter === "" ? <span className="ts-fsv-pick__minus" /> : <span className="ts-fsv-pick__letter">{letter}</span>}
          {url !== null ? <Picture src={url} alt="" shape="circle" placeholder="still" /> : null}
        </span>
      </span>
      <span className="ts-fsv-pick__text">
        <span className="ts-fsv-pick__name">{label}</span>
        {line !== null ? <span className="ts-fsv-pick__sub">{resolveText(line)}</span> : null}
      </span>
      <span className={classes("ts-fsv-pick__tick", picked && "is-on")} aria-hidden="true">
        {picked ? <span className="ts-icon ts-icon--check" /> : null}
      </span>
    </button>
  );
});
function noop(): void { /* decorative mark */ }

// ---------------------------------------------------------------------------------------------------------------------
// The view (fixed data in; the only state is the roving tab stop, kept without a re-render)
// ---------------------------------------------------------------------------------------------------------------------

export interface FeedIdPickerViewProps {
  readonly kind: NameKind;
  /** The text in the search box. */
  readonly query: string;
  readonly onQuery: (t: string) => void;
  readonly list: PickerList;
  readonly picked: ReadonlyArray<IdLabel>;
  /** A press on a row or on a chip's cross: the row, and whether it is picked after the press. */
  readonly onToggle: (row: NameRow, nowPicked: boolean) => void;
  readonly onRetry: () => void;
  readonly onRetryMore: () => void;
  readonly onNearEnd: () => void;
  /** A scroll of the list began (the quiet retry of a page that was not answered). */
  readonly onScrollStart: () => void;
  /** "box": the list has its own height limit and scrolls inside the box. "sliver": no limit, the page scrolls. */
  readonly mode: "box" | "sliver";
  /** "above": the chips over the search box, all shown (the app's default). "below": under the search box and the count line,
   *  folded to two lines with "+N more" (`pickedBelowSearch`). */
  readonly placement: "above" | "below";
  /** The app's `_pickedAll` (placement "below"). */
  readonly expanded: boolean;
  readonly onExpanded: (expanded: boolean) => void;
  /** Draw the count line (the Reels form's keys). The Browse picker has none: default false. */
  readonly showCount?: boolean;
  /** "check" (the Browse checkbox row, default) or "tick" (the Reels pick row: picture or initial, scene line, round tick). */
  readonly rowForm?: "check" | "tick";
  /** Names loaded before the near-end marker (default: the app's one page ahead). Gallery and tests. */
  readonly loadAhead?: number;
  /** Gallery only: forced looks. */
  readonly pins?: {
    readonly field?: PinnedState; readonly row?: { readonly index: number; readonly state: PinnedState };
    readonly retry?: PinnedState; readonly toggle?: PinnedState; readonly remove?: { readonly index: number; readonly state: PinnedState };
  };
}

/** C-F121: the search box (hint "Search", search icon, 200 characters counted in graphemes, no clear button). */
export function FeedPickerSearch(props: { readonly value: string; readonly onChange: (t: string) => void; readonly pin?: PinnedState;
  readonly boxRef?: React.RefObject<HTMLDivElement> }): React.ReactElement {
  return (
    <div ref={props.boxRef} className="ts-fsv-search" data-component="C-F121">
      <TextField look="plain" icon="search" inputMode="search" value={props.value} placeholder={text("browseSearchHint")} maxLength={PICKER_MAX_QUERY}
        pin={props.pin} onChange={props.onChange} />
    </div>
  );
}

/** C-F120, drawn from a list state. */
export function FeedIdPickerView(props: FeedIdPickerViewProps): React.ReactElement {
  const { kind, query, onQuery, list, picked, mode, placement, expanded, onExpanded, pins } = props;
  const form = props.rowForm ?? "check";
  const phase = pickerPhase(list);
  const footer = pickerFooter(list);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const listRef = React.useRef<HTMLDivElement>(null);
  const searchRef = React.useRef<HTMLDivElement>(null);
  const count = props.showCount === true ? pickerCountText(kind, list.total, list.rowsQuery) : null;
  const markAt = pickerNearEndIndex(list.rows.length, props.loadAhead ?? PICKER_LOAD_AHEAD_ROWS);
  const pickedIds = React.useMemo(() => new Set(picked.map((p) => p.id)), [picked]);
  const pickedIdsRef = React.useRef(pickedIds);
  pickedIdsRef.current = pickedIds;
  const toggleRef = React.useRef(props.onToggle);
  toggleRef.current = props.onToggle;
  const press = React.useCallback((row: NameRow): void => { toggleRef.current(row, !pickedIdsRef.current.has(row.id)); }, []);
  const rootOf = React.useCallback((): HTMLElement | null => (mode === "box" ? listRef.current : scrollParentOf(rootRef.current)), [mode]);

  // The roving tab stop: the row last focused, else the first picked row, else the first row.
  const activeRef = React.useRef<string | null>(null);
  const rows = list.rows;
  let activeId: string | null = null;
  if (rows.length > 0) {
    if (activeRef.current !== null && list.rowIds.has(activeRef.current)) activeId = activeRef.current;
    else activeId = (rows.find((r) => pickedIds.has(r.id)) ?? rows[0]).id;
  }
  const size = list.hasMore || list.loadingMore ? -1 : rows.length;

  // The start of a scroll is the quiet retry of a page that was not answered (at most one try per scroll: a scroll that follows
  // a pause of 300 ms or more is a new one).
  const onScrollStart = React.useRef(props.onScrollStart);
  onScrollStart.current = props.onScrollStart;
  React.useEffect(() => {
    const target: HTMLElement | Window = (mode === "box" ? listRef.current : scrollParentOf(rootRef.current)) ?? window;
    let last = 0;
    const on = (): void => {
      const now = Date.now();
      if (now - last > 300) onScrollStart.current();
      last = now;
    };
    target.addEventListener("scroll", on, { passive: true });
    return () => target.removeEventListener("scroll", on);
  }, [mode, phase]);

  // A new first page replaces the rows: the list goes to its top (box mode), or the page moves only when the whole search box
  // is scrolled off above the view, and only as far as puts the box at the top edge (page mode): _toFirstRow, :277-305.
  const lastRows = React.useRef<ReadonlyArray<NameRow>>(rows);
  React.useLayoutEffect(() => {
    const before = lastRows.current;
    lastRows.current = rows;
    if (before === rows || before.length === 0 || list.pages !== 1) return;
    if (mode === "box") {
      const el = listRef.current;
      if (el !== null && el.scrollTop > 0) el.scrollTop = 0;
      return;
    }
    const sp = scrollParentOf(rootRef.current);
    const box = searchRef.current;
    if (box === null) return;
    const edge = sp === null ? 0 : sp.getBoundingClientRect().top;
    const r = box.getBoundingClientRect();
    if (r.bottom <= edge) {
      if (sp === null) window.scrollBy(0, r.top - edge); else sp.scrollTop += r.top - edge;
    }
  }, [rows]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    const k = e.key;
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (k !== "ArrowDown" && k !== "ArrowUp" && k !== "Home" && k !== "End" && k !== "PageDown" && k !== "PageUp") return;
    const cur = (e.target as HTMLElement).closest<HTMLElement>("[role=option]");
    if (cur === null) return;
    const all = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("[role=option]"));
    const at = all.indexOf(cur);
    const to = k === "ArrowDown" ? at + 1 : k === "ArrowUp" ? at - 1 : k === "Home" ? 0 : k === "End" ? all.length - 1 : k === "PageDown" ? at + 10 : at - 10;
    const next = all[Math.max(0, Math.min(all.length - 1, to))];
    e.preventDefault();
    if (next !== undefined && next !== cur) next.focus();
  };
  // The roving tab stop moves with the focus, directly on the elements (a re-render of thousands of rows is not needed).
  const onFocus = (e: React.FocusEvent<HTMLDivElement>): void => {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[role=option]");
    if (el === null || el.tabIndex === 0) return;
    for (const o of Array.from(e.currentTarget.querySelectorAll<HTMLElement>("[role=option][tabindex='0']"))) o.tabIndex = -1;
    el.tabIndex = 0;
    activeRef.current = el.getAttribute("data-id");
  };

  const chips = (
    <PickedChips
      picked={picked}
      placement={placement}
      expanded={expanded}
      onExpanded={onExpanded}
      pins={{ toggle: pins?.toggle, remove: pins?.remove }}
      onRemove={(item) => toggleRef.current({ id: item.id, name: item.label ?? item.id, imageUrl: null, sceneCount: null }, false)}
      onNoneLeft={() => searchRef.current?.querySelector<HTMLElement>("input")?.focus({ preventScroll: true })}
    />
  );
  const label = resolveText(feedPickKindLabel(kind));

  return (
    <div ref={rootRef} className={classes("ts-fsv-picker", "ts-fsv-picker--" + mode, placement === "below" && "ts-fsv-picker--picked-below")}
      data-component="C-F120" data-kind={kind} data-phase={phase} role="group" aria-label={label}>
      {placement === "above" ? chips : null}
      <FeedPickerSearch boxRef={searchRef} value={query} pin={pins?.field} onChange={onQuery} />
      {props.showCount === true ? <p className="ts-fsv-count" data-component="C-F126" role="status">{count !== null ? resolveText(count) : ""}</p> : null}
      {placement === "below" ? chips : null}
      <div ref={listRef} className="ts-fsv-picker__list">
        {phase === "loading" ? (
          <div className="ts-fsv-state ts-fsv-state--loading" key="loading" data-component="C-F125"><Spinner label={text("homeLoading")} /></div>
        ) : phase === "error" ? (
          <div className="ts-fsv-state" key="error" data-component="C-F125">
            <StateBlock kind="error" look="compact" title={text("browseEditorLookupFailed")}
              action={{ text: text("browseRetry"), onPress: props.onRetry }} actionPin={pins?.retry} />
          </div>
        ) : phase === "empty" ? (
          <p className="ts-fsv-state ts-fsv-empty" key="empty" data-component="C-F125">{resolveText(text("browseEditorNoResults"))}</p>
        ) : (
          <div className="ts-fsv-rows" key="content">
            <div role="listbox" aria-multiselectable="true" aria-label={label} aria-busy={list.loadingMore || list.firstInFlight ? true : undefined}
              onKeyDown={onKeyDown} onFocus={onFocus}>
              {rows.map((row, i) => (
                <React.Fragment key={row.id}>
                  {i === markAt ? <NearEndMarker key={"near-" + rows.length} onNear={props.onNearEnd} rootOf={rootOf} /> : null}
                  <FeedPickRow row={row} picked={pickedIds.has(row.id)} tabbable={row.id === activeId} index={i} size={size} form={form}
                    pin={pins?.row !== undefined && pins.row.index === i ? pins.row.state : undefined} onPress={press} />
                </React.Fragment>
              ))}
            </div>
            {footer === "loading" ? (
              <div className="ts-fsv-more" data-component="C-F125" data-footer="loading"><Spinner size="sm" inRow label={text("browseLoadingMore")} /></div>
            ) : footer === "quiet" ? (
              <div className="ts-fsv-more" data-component="C-F125" data-footer="quiet" />
            ) : footer === "failed" ? (
              <div className="ts-fsv-more ts-fsv-more--failed" data-component="C-F125" data-footer="failed">
                <StateBlock kind="error" look="compact" title={text("browseLoadMoreFailed")}
                  action={{ text: text("browseRetry"), onPress: props.onRetryMore }} actionPin={pins?.retry} />
              </div>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The picker with its state
// ---------------------------------------------------------------------------------------------------------------------

/** What the interface's IdPickerProps (src/ui/props.ts) gives the Feed picker, and what it lacks (local extras). `match` and
 *  `includeSubItems` of IdPickerProps are the Reels Condition field and the Feed's "Include sub-items" switch: the editor
 *  that holds the picker draws them (the app's criterion editor does, :640-649), not the picker. */
export type FeedIdPickerProps =
  Omit<IdPickerProps, "componentId" | "match" | "includeSubItems" | "folded" | "onFold" | "debounceMs" | "search" | "kind"> & {
    readonly kind: NameKind;
    readonly search: NameSearch;
    /** The wait before a typed text is searched (IdPickerProps.debounceMs). Default 250 ms (:492). */
    readonly debounceMs?: number;
    /** IdPickerProps.folded: the chips are folded (not "expanded"). Only with placement "below". Default folded. */
    readonly folded?: boolean;
    readonly onFold?: (folded: boolean) => void;
    /** Local extras (not in IdPickerProps): */
    readonly showCount?: boolean;
    readonly rowForm?: "check" | "tick";
    readonly options?: NamePickerOptions;
  };

/** C-F120 with its search state. Key it by the kind (a kind switch is a new picker, as the app's key). `picked` is read on every
 *  draw; a press calls `onToggle(row, nowPicked)`; the fold is the caller's (`folded`, `onFold`), default folded. */
export function FeedIdPicker(props: FeedIdPickerProps): React.ReactElement {
  const { kind, search, picked, onToggle, mode, pickedPlacement, folded = true, onFold } = props;
  const opts = React.useMemo<NamePickerOptions>(() => ({ debounceMs: props.debounceMs, clamp: clampQueryGraphemes, ...props.options }),
    [props.debounceMs, props.options]);
  const p = useNamePicker(search, opts);
  return (
    <FeedIdPickerView
      kind={kind}
      query={p.text}
      onQuery={p.setText}
      list={p.list}
      picked={picked}
      onToggle={onToggle}
      onRetry={p.retry}
      onRetryMore={p.retryMore}
      onNearEnd={p.nearEnd}
      onScrollStart={p.scrollStarted}
      mode={mode}
      placement={pickedPlacement}
      expanded={!folded}
      onExpanded={(e) => { if (onFold !== undefined) onFold(!e); }}
      showCount={props.showCount}
      rowForm={props.rowForm}
    />
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The names editor's slot: `feedNamesPicker(deps)`
// ---------------------------------------------------------------------------------------------------------------------

/** The kind of names a criterion's ids are, or null (no name picker for it: scenes, galleries, images ...). The picker's
 *  target is `spec.targetEntity ?? spec.entity` (criterion_editor.dart:652). `movie` is the old name of `group`. */
export function nameKindOfSpec(spec: CriterionSpec): NameKind | null {
  const e = spec.targetEntity ?? spec.entity;
  switch (e) {
    case "performer": return "performer";
    case "studio": return "studio";
    case "tag": return "tag";
    case "group": case "movie": return "group";
    default: return null;
  }
}

export interface FeedNamesPickerDeps {
  /** The bound name search of a kind (the assembly makes it from createNameSource(gql).search with the kind, `withCounts` false
   *  for "check" rows: the Browse picker asks for names only, :327, and `text`, `page`, `perPage` from the picker). */
  readonly searchOf: (kind: NameKind) => NameSearch;
  /** The wait before a typed text is searched. Default 250 ms, read from criterion_id_picker.dart:492. */
  readonly debounceMs?: number;
  /** "box" (default: the list has its own height limit, 320; criterion_editor.dart :650-659 `_inline`) or "sliver" (the page
   *  scrolls the list, :660-667). */
  readonly mode?: "box" | "sliver";
  /** Chips over the search box, all shown (default, the app's) or under it, folded to two lines. */
  readonly pickedPlacement?: "above" | "below";
  /** Draw the count line ("N performers" / "N matches"). Default false: the Browse picker has none. */
  readonly showCount?: boolean;
  /** The row form: "check" (default, Browse) or "tick" (the Reels pick row with picture and scene count: the search then should
   *  ask for scene counts). */
  readonly rowForm?: "check" | "tick";
  /** When the last pick is removed: tell the panel the field is cleared (`onChange(null)`). Default false: as in the app
   *  (criterion_editor.dart _changed :138-151), an editor with nothing picked stays quiet and the draft keeps its last
   *  value until another pick or the criteria strip changes it. */
  readonly emptyClears?: boolean;
}

/** The context the names editor (FD-11c) gives its picker. */
export interface NamesPickerContext {
  readonly spec: CriterionSpec;
  readonly current: Criterion | null;
  readonly onChange: (c: Criterion | null) => void;
}

function itemsOf(c: Criterion | null): ReadonlyArray<IdLabel> {
  return c !== null && c.type === "ids" && c.items !== null ? c.items : [];
}

/** The picker of one id criterion, holding its picks as the app's editor does (`_ids`, criterion_editor.dart:110): they start
 *  from `current`, and each change builds the criterion again with the same condition (modifier), depth and the rest. */
function NamesPickerHost(props: NamesPickerContext & { readonly deps: FeedNamesPickerDeps; readonly kind: NameKind }): React.ReactElement {
  const { spec, current, onChange, deps, kind } = props;
  const [picks, setPicks] = React.useState<ReadonlyArray<IdLabel>>(() => itemsOf(current));
  const [folded, setFolded] = React.useState(true);
  const search = React.useMemo(() => deps.searchOf(kind), [deps, kind]);
  const onChangeRef = React.useRef(onChange);
  onChangeRef.current = onChange;
  const specRef = React.useRef(spec);
  specRef.current = spec;
  const currentRef = React.useRef(current);
  currentRef.current = current;
  const picksRef = React.useRef(picks);
  picksRef.current = picks;
  const emptyClears = deps.emptyClears === true;
  const toggle = React.useCallback((row: NameRow): void => {
    const t = pickerToggle(picksRef.current, row);
    picksRef.current = t.next;
    setPicks(t.next);
    if (t.next.length === 0) {
      if (emptyClears) onChangeRef.current(null);
      return;
    }
    const cur = currentRef.current;
    const base = cur !== null && cur.type === "ids" ? cur : newCriterion(specRef.current);
    if (base.type !== "ids") return;
    onChangeRef.current({ ...base, items: t.next });
  }, [emptyClears]);
  return (
    <FeedIdPicker
      kind={kind}
      search={search}
      picked={picks}
      debounceMs={deps.debounceMs}
      mode={deps.mode ?? "box"}
      pickedPlacement={deps.pickedPlacement ?? "above"}
      folded={folded}
      onFold={setFolded}
      showCount={deps.showCount}
      rowForm={deps.rowForm}
      onToggle={toggle}
    />
  );
}

/** What the names editor's `namesPicker` prop is: the picker for the editor's id list. Returns nothing for a field that is not a
 *  name list of performers, studios, tags or groups. */
export function feedNamesPicker(deps: FeedNamesPickerDeps): (ctx: NamesPickerContext) => React.ReactNode {
  return (ctx) => {
    const kind = nameKindOfSpec(ctx.spec);
    if (kind === null) return null;
    return <NamesPickerHost key={ctx.spec.id + ":" + kind} {...ctx} deps={deps} kind={kind} />;
  };
}
