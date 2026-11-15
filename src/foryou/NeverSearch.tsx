// FY-05: the Never show search window (C-Y34) with its filter chips (C-Y35), result rows (C-Y36) and placeholder (C-Y37).
// Port of NeverShowSearch in features/foryou/ui/foryou_never_show_page.dart (class at 282, row at 479). The pure logic (the order of the
// results, the filter, the phase, the toggle) is in NeverShow.tsx.
//
// What the app does and this port follows:
//  - The window is titled "Add to Never show". The field has a search icon, the hint "Search performers, studios, tags" and takes the focus
//    when the window opens. Four filter chips: All (selected at first), Performers, Studios, Tags. Choosing a chip only filters what was
//    found; it starts no search.
//  - A search runs 300 ms after the last change of the text, or at once on Enter. The text is trimmed; an empty text clears the results (the
//    start prompt "Type a name to search"). There is no minimum length: one letter searches.
//  - A search reads three lists at once, performers, studios and tags, each with at most 10 rows, most scenes first, matched on the text.
//    The rows are shown performers first, then studios, then tags. A request that is out of date never replaces a newer answer.
//  - The spinner shows only while the first answer is awaited; a later search keeps the old rows until the new ones arrive.
//  - A row has the mark (38 px), the name (one line), "Performer · N scenes" (or Studio, Tag) and a button: "Add" (tonal, + icon) or "Added"
//    (text, check icon). Add puts the entry on the list and says "<name> added"; Added takes it off and says "<name> removed". No Undo.
// Web differences (all on the brief's side): when all three reads fail the window shows the kit's error block with Retry (the app shows
// "Nothing found"); when only some fail the others' rows are shown. A request is cancelled when a newer one starts and when the window goes.
import * as React from "react";
import type { OverlayHistory } from "../shell/api";
import type { PinnedState, Text, ToastHost } from "../ui/props";
import type { ForYouFeedback } from "./api";
import type { NameKind, NameSource } from "../filters/api";
import type { NeverShowKind } from "../engine/api";
import { classes } from "../ui/Pressable";
import { resolveText, text } from "../ui/text";
import { Button } from "../ui/Button";
import { Chip } from "../ui/Chip";
import { Sheet } from "../ui/Sheet";
import { Spinner } from "../ui/Spinner";
import { StateBlock } from "../ui/StateBlock";
import { TextField } from "../ui/TextField";
import {
  NEVER_FILTERS, NEVER_KINDS, NEVER_PER_KIND, NEVER_SEARCH_DELAY_MS, NeverMark, applyToggle, filterLabelText, filterResults,
  mergeResults, resultSubText, searchPhase, useNeverShowView,
} from "./NeverShow";
import type { NeverFilter, NeverResult, NeverSearchPhase } from "./NeverShow";

const r = (t: Text): string => resolveText(t);

// ---------------------------------------------------------------------------------------------------------------------
// Drawing parts
// ---------------------------------------------------------------------------------------------------------------------

export interface NeverFilterChipsProps {
  readonly filter: NeverFilter;
  readonly onFilter: (f: NeverFilter) => void;
  /** Gallery only: a forced look on this chip. */
  readonly pins?: Readonly<Partial<Record<NeverFilter, PinnedState>>>;
}

/** C-Y35: the four filter chips in one row that scrolls sideways (never wraps); the selected one is the inverse fill. */
export function NeverFilterChips(props: NeverFilterChipsProps): React.ReactElement {
  const { filter, onFilter, pins } = props;
  return (
    <div className="ts-chip-row ts-fys-search__chips" data-component="C-Y35" role="group">
      {NEVER_FILTERS.map((f) => (
        <Chip key={f} label={filterLabelText(f)} selected={filter === f} pin={pins ? pins[f] : undefined} onPress={() => onFilter(f)} />
      ))}
    </div>
  );
}

export interface NeverResultRowProps {
  readonly result: NeverResult;
  readonly added: boolean;
  readonly onToggle: (result: NeverResult, added: boolean) => void;
  /** Gallery only: the row's hover look, and a forced look on its button. */
  readonly rowHover?: boolean;
  readonly buttonPin?: PinnedState;
}

/** C-Y36: the mark, the name over "Performer · N scenes", and Add (tonal) or Added (text with a check; a press takes the entry off). */
export function NeverResultRow(props: NeverResultRowProps): React.ReactElement {
  const { result: x, added, onToggle, rowHover, buttonPin } = props;
  return (
    <div className={classes("ts-fys-result", rowHover === true && "is-hover")} data-component="C-Y36" role="group" aria-label={x.name}>
      <NeverMark kind={x.kind} name={x.name} large />
      <span className="ts-fys-result__text">
        <span className="ts-fys-result__name">{x.name}</span>
        <span className="ts-fys-result__sub">{r(resultSubText(x))}</span>
      </span>
      <Button
        className="ts-fys-result__action"
        size="sm"
        variant={added ? "text" : "tonal"}
        icon={added ? "check" : "add"}
        text={added ? text("forYouNeverAdded") : text("forYouNeverAddButton")}
        pin={buttonPin}
        onPress={() => onToggle(x, added)}
      />
    </div>
  );
}

/** C-Y37: the centered text of the results area ("Type a name to search", "Nothing found") or the spinner alone. */
export function NeverSearchHold(props: { readonly phase: "start" | "loading" | "noResults" }): React.ReactElement {
  const { phase } = props;
  return (
    <div className="ts-fys-hold" data-component="C-Y37">
      {phase === "loading"
        ? <Spinner label={text("homeLoading")} />
        : <p className="ts-fys-hold__text">{r(phase === "start" ? text("forYouNeverSearchStart") : text("forYouNeverSearchEmpty"))}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The window drawn from fixed data
// ---------------------------------------------------------------------------------------------------------------------

export interface NeverSearchViewProps {
  readonly open: boolean;
  readonly overlays?: OverlayHistory;
  /** Gallery only: drawn as it is (the kit's static sheet). */
  readonly staticView?: boolean;
  readonly text: string;
  readonly onText: (t: string) => void;
  readonly onSubmit: (t: string) => void;
  readonly filter: NeverFilter;
  readonly onFilter: (f: NeverFilter) => void;
  readonly phase: NeverSearchPhase;
  /** Every row found; the view applies the filter. */
  readonly results: ReadonlyArray<NeverResult>;
  readonly isAdded: (kind: NeverShowKind, id: string) => boolean;
  readonly onToggle: (result: NeverResult, added: boolean) => void;
  readonly onRetry: () => void;
  readonly onDismiss: () => void;
  readonly pins?: { readonly filters?: NeverFilterChipsProps["pins"]; readonly rowHover?: number; readonly buttonPin?: PinnedState; readonly retryPin?: PinnedState };
}

/** C-Y34: the sheet with the field, the filter chips and the results area. */
export function NeverSearchView(props: NeverSearchViewProps): React.ReactElement {
  const { open, overlays, staticView, filter, phase, results, pins } = props;
  const shown = filterResults(results, filter);
  return (
    <Sheet
      componentId="C-Y34"
      open={open}
      tall
      flush
      title={text("forYouNeverAddTitle")}
      overlays={overlays}
      staticView={staticView}
      onDismiss={props.onDismiss}
    >
      <div className="ts-fys-search">
        <div className="ts-fys-search__top">
          <TextField
            look="pill"
            icon="search"
            clearable
            autoFocus
            value={props.text}
            placeholder={text("forYouNeverSearchHint")}
            inputMode="search"
            onChange={props.onText}
            onSubmit={props.onSubmit}
          />
          <NeverFilterChips filter={filter} onFilter={props.onFilter} pins={pins?.filters} />
        </div>
        <div className="ts-fys-search__results" aria-live="polite">
          {phase === "error" ? (
            <StateBlock
              kind="error"
              title={text("searchFailed")}
              action={{ text: text("browseRetry"), onPress: props.onRetry }}
              actionPin={pins?.retryPin}
            />
          ) : phase === "results" ? (
            shown.map((x, i) => (
              <NeverResultRow
                key={x.kind + "-" + x.id}
                result={x}
                added={props.isAdded(x.kind, x.id)}
                onToggle={props.onToggle}
                rowHover={pins?.rowHover === i}
                buttonPin={pins?.rowHover === i ? pins.buttonPin : undefined}
              />
            ))
          ) : (
            <NeverSearchHold phase={phase} />
          )}
        </div>
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The search itself (a hook, so the window and the tests share it)
// ---------------------------------------------------------------------------------------------------------------------

/** The data layer's name search, as FL-01 builds it (createNameSource). */
export type NeverSearchFn = NameSource["search"];

export interface NeverSearchState {
  readonly text: string;
  readonly filter: NeverFilter;
  readonly phase: NeverSearchPhase;
  readonly results: ReadonlyArray<NeverResult>;
  setText(t: string): void;
  setFilter(f: NeverFilter): void;
  /** Search now (Enter, Retry). */
  submit(): void;
}

type KindAnswer = { readonly ok: true; readonly rows: NeverResult[] } | { readonly ok: false };

/** One kind's list read: the text, 10 rows, most scenes first. A failed read is `{ ok: false }` (the app turns it into no rows). */
async function readKind(search: NeverSearchFn, kind: NeverShowKind, q: string, signal: AbortSignal): Promise<KindAnswer> {
  try {
    const res = await search({ kind: kind as NameKind, text: q, page: 1, perPage: NEVER_PER_KIND, withCounts: true, sort: "scenes_count" }, { signal });
    if (!res.ok) return { ok: false };
    return { ok: true, rows: res.value.rows.map((row) => ({ kind, id: row.id, name: row.name, scenes: row.sceneCount ?? 0 })) };
  } catch {
    return { ok: false };
  }
}

/** The search state of the window. `delayMs` is the wait after the last change (300 ms; a test passes a shorter one). Runs nothing after
 *  unmount; an answer of an older request is dropped by sequence number and its request is aborted. `active` false (the window has been closed,
 *  FY-07): a wait that has not ended is cancelled and a request in flight is aborted, so nothing is requested after the window is gone. */
export function useNeverSearch(search: NeverSearchFn, delayMs: number = NEVER_SEARCH_DELAY_MS, active: boolean = true): NeverSearchState {
  const [text_, setTextState] = React.useState("");
  const [filter, setFilter] = React.useState<NeverFilter>("all");
  const [results, setResults] = React.useState<NeverResult[] | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const searchRef = React.useRef(search);
  searchRef.current = search;
  const textRef = React.useRef("");
  const seq = React.useRef(0);
  const timer = React.useRef<number | null>(null);
  const abort = React.useRef<AbortController | null>(null);
  const alive = React.useRef(true);

  React.useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (timer.current !== null) window.clearTimeout(timer.current);
      if (abort.current !== null) abort.current.abort();
    };
  }, []);

  React.useEffect(() => {
    if (active) return;
    if (timer.current !== null) { window.clearTimeout(timer.current); timer.current = null; }
    seq.current += 1;
    if (abort.current !== null) { abort.current.abort(); abort.current = null; }
    setBusy(false);
  }, [active]);

  const run = React.useCallback((): void => {
    const q = textRef.current.trim();
    const mine = ++seq.current;
    if (abort.current !== null) abort.current.abort();
    abort.current = null;
    if (q === "") {
      setResults(null);
      setBusy(false);
      setFailed(false);
      return;
    }
    const ac = new AbortController();
    abort.current = ac;
    setBusy(true);
    setFailed(false);
    void Promise.all(NEVER_KINDS.map((k) => readKind(searchRef.current, k, q, ac.signal))).then((answers) => {
      if (!alive.current || mine !== seq.current) return;
      abort.current = null;
      setBusy(false);
      if (answers.every((a) => !a.ok)) {
        setFailed(true);
        return;
      }
      const rows = (i: number): NeverResult[] => { const a = answers[i]; return a !== undefined && a.ok ? a.rows : []; };
      setResults(mergeResults({ performer: rows(0), studio: rows(1), tag: rows(2) }));
    });
  }, []);

  const setText = React.useCallback((t: string): void => {
    textRef.current = t;
    setTextState(t);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { timer.current = null; run(); }, delayMs);
  }, [run, delayMs]);

  const submit = React.useCallback((): void => {
    if (timer.current !== null) { window.clearTimeout(timer.current); timer.current = null; }
    run();
  }, [run]);

  const phase = searchPhase({ busy, results, filter, failed });
  return { text: text_, filter, phase, results: results ?? [], setText, setFilter, submit };
}

// ---------------------------------------------------------------------------------------------------------------------
// The connected window
// ---------------------------------------------------------------------------------------------------------------------

export interface NeverShowSearchProps {
  readonly open: boolean;
  /** The data layer's name search (createNameSource(gql).search). */
  readonly search: NeverSearchFn;
  readonly feedback: Pick<ForYouFeedback, "neverShow" | "showAgain" | "neverShowView" | "subscribeNeverShow">;
  readonly toasts: ToastHost;
  readonly overlays?: OverlayHistory;
  readonly onDismiss: () => void;
  /** Test only: the wait after the last key. */
  readonly delayMs?: number;
}

function SearchBody(props: Omit<NeverShowSearchProps, "open"> & { readonly open: boolean }): React.ReactElement {
  const { search, feedback, toasts, overlays, onDismiss, open, delayMs } = props;
  const s = useNeverSearch(search, delayMs, open);
  const view = useNeverShowView(feedback);
  return (
    <NeverSearchView
      open={open}
      overlays={overlays}
      text={s.text}
      onText={s.setText}
      onSubmit={() => s.submit()}
      filter={s.filter}
      onFilter={s.setFilter}
      phase={s.phase}
      results={s.results}
      isAdded={(kind, id) => view.list.contains(kind, id)}
      onToggle={(x, added) => { applyToggle(feedback, toasts, x, added); }}
      onRetry={s.submit}
      onDismiss={onDismiss}
    />
  );
}

/** The search window, connected. Each opening starts empty (the text, the filter and the results are not kept). */
export function NeverShowSearch(props: NeverShowSearchProps): React.ReactElement {
  const { open } = props;
  const serial = React.useRef(0);
  const was = React.useRef(false);
  if (open && !was.current) serial.current += 1;
  was.current = open;
  return <SearchBody key={serial.current} {...props} />;
}
