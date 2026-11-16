// SR-02: the live search field of the top strip (rows G-SHELL-001, 019, 025, 026). Type, a clear X while there is text, Enter goes
// to the search page (an in-app navigation to searchHref({ q }); the page's controller reads the words from the address and
// runs the query, so the field only submits), "/" focuses it (searchKey.ts), Escape leaves it.
//
// - Focus: the field never takes focus by itself on a page load. The app autofocuses its field because there it IS the search
//   page; on desktop the field sits in the strip on every page, so stealing focus would break typing and the page's own keys.
//   The narrow form's open field is focused by the strip (TopStrip.tsx) as before.
// - The words (design SEARCH-BAR-STASH-PAGES, R1 to R5):
//   R1 on the search page the field shows the address's words (arrival, Back / Forward, reload, a new Enter).
//   R2 a move to another page (the path changes) empties the field unless it has the focus at that moment (or it is the search page).
//   R3 a change of the address that keeps the path never touches the field (Stash's lists and our screens rewrite their own address).
//   R4 on a Stash page, a field opened from the magnifier or by "/" (folded form or narrow form) starts with the words of the page's
//      own `?q=` (what Stash's box holds), selected; none: empty. Enter then searches the whole library for them.
//   R5 closing it there drops the text. Stash's box and Stash's address are never written.
//   R6 Enter with nothing typed does nothing (the two-character minimum is the results page's own message).
// - Enter on the words the address already holds replaces the history entry (a second Back step that does nothing is not made).
// - Escape (wide form): blur; focus goes back to the element that had it before "/" (when it is still there), else to the page.
//   The narrow form's Escape is TopStrip's (it closes the open field), so this one ignores it there.
import * as React from "react";
// From state.ts, not api.ts: api.ts re-exports the controller and the source, and this file is in the start-up bundle.
import { searchHref, searchRouteOf } from "../search/address";
import { bindSearchSlash } from "./searchKey";
import { noteUserSearch, releaseUserSearchUnless } from "../search/suggest/intent";
import type { SuggestHandle, SuggestProps, SuggestState } from "../search/suggest/Suggest";

// SG-01: the suggestion panel is loaded on the field's first focus (never at start-up; budget). It is a module of the screens side.
type SuggestModule = { default: (p: SuggestProps) => React.ReactElement | null };
let suggestLoad: Promise<SuggestModule> | null = null;
function loadSuggest(): Promise<SuggestModule> {
  if (suggestLoad === null) suggestLoad = import("../search/suggest/Suggest").then((m) => m as unknown as SuggestModule, (e) => { suggestLoad = null; throw e; });
  return suggestLoad;
}

export interface SearchFieldProps {
  readonly placeholder: string;
  /** The "/" hint's words (web text webSearchKeyHint). */
  readonly hint: string;
  /** The clear button's spoken name. */
  readonly clearLabel: string;
  /** Narrow form with the field open across the strip. */
  readonly overlay: boolean;
  readonly onLeave: () => void;
  /** A plain in-app navigation to a link (the router's push of the path). */
  readonly navigate: (href: string) => void;
  /** The same, replacing the current history entry (Enter on the words already shown). */
  readonly replace: (href: string) => void;
  /** The page is Stash's own (R4, R5). */
  readonly stashPage: boolean;
  /** The page's path (R2). */
  readonly path: string;
  /** The page is the search page. */
  readonly onSearchPage: boolean;
  /** The address's query string (location.search) and the history entry's key: the field re-reads the words when either changes. */
  readonly search: string;
  readonly locationKey: string;
}

/** The query words the field shows for an address: the search page's words, else null (the field keeps its own text). */
export function wordsOfAddress(onSearchPage: boolean, search: string): string | null {
  return onSearchPage ? searchRouteOf(search).q : null;
}

export function SearchField(props: SearchFieldProps): React.ReactElement {
  const { onSearchPage, search, locationKey } = props;
  const words = wordsOfAddress(onSearchPage, search);
  const [value, setValue] = React.useState<string>(words ?? "");
  const inputRef = React.useRef<HTMLInputElement>(null);
  const before = React.useRef<Element | null>(null);
  const latest = React.useRef(props);
  latest.current = props;
  // The address decides on the search page: arriving, Back / Forward, reload, a new Enter.
  React.useEffect(() => {
    if (words !== null) setValue(words);
  }, [words, locationKey, onSearchPage]);
  // SG-01 (intent.ts rule 3): an address that is not the search page for the pending words ends that user search
  React.useEffect(() => { releaseUserSearchUnless(onSearchPage ? words : null); }, [onSearchPage, words, locationKey]);
  // R2: another page empties the field, unless the reader is typing in it.
  const firstPath = React.useRef(true);
  React.useEffect(() => {
    if (firstPath.current) {
      firstPath.current = false;
      return;
    }
    // (a Stash page has the field folded after a move, so it is emptied even if it still had the focus)
    if (!latest.current.onSearchPage && (latest.current.stashPage || document.activeElement !== inputRef.current)) setValue("");
  }, [props.path]);
  // R4, R5: the field opening or closing on a Stash page (set while rendering, so the strip's focus and select see the words).
  const [wasOverlay, setWasOverlay] = React.useState(props.overlay);
  // U9: R5 is decided by the page the field was OPENED on (a Back to Home closes it after the page has changed).
  const openedOnStash = React.useRef(false);
  if (props.overlay !== wasOverlay) {
    setWasOverlay(props.overlay);
    if (props.overlay) {
      openedOnStash.current = props.stashPage;
      if (props.stashPage) setValue(searchRouteOf(search).q);
    } else {
      const dropIt = (openedOnStash.current && !props.onSearchPage) || props.stashPage;
      openedOnStash.current = false;
      if (dropIt) setValue("");
    }
  }
  // "/": remember where focus was, then focus the field (the narrow form: open it through the strip's icon button).
  React.useEffect(() => {
    return bindSearchSlash(() => {
      const input = inputRef.current;
      if (!input) return;
      before.current = document.activeElement;
      if (input.getClientRects().length === 0) {
        // narrow form, field closed: the strip's icon button opens it and the strip focuses the field
        const find = input.closest<HTMLElement>("[data-toasty-strip]")?.querySelector<HTMLElement>(".ts-strip__find");
        find?.click();
        return;
      }
      input.focus();
      input.select();
    });
  }, []);
  // SG-01
  const [Panel, setPanel] = React.useState<SuggestModule["default"] | null>(null);
  const suggestHandle = React.useRef<SuggestHandle | null>(null);
  const [sg, setSg] = React.useState<SuggestState>({ open: false, listId: "", activeId: null });
  const wantPanel = (): void => { void loadSuggest().then((m) => setPanel(() => m.default), () => undefined); };
  // (an earlier search is stored when the results page has found something for a search the USER started here:
  //  src/search/suggest/intent.ts, session.ts watchSearchState; an opened scene is handed over by the watch page: session.ts noteSceneOpened)
  const submit = (): void => {
    const q = value.trim();
    if (q === "") return;
    noteUserSearch(q);
    const p = latest.current;
    // Enter on the words the page already shows is not a new step in the history: replace it (the results page re-reads).
    (p.onSearchPage && q === searchRouteOf(p.search).q ? p.replace : p.navigate)(searchHref({ q }));
    if (p.overlay) p.onLeave();
  };
  const leave = (): void => {
    const input = inputRef.current;
    const back = before.current;
    before.current = null;
    input?.blur();
    if (back instanceof HTMLElement && back.isConnected && back !== document.body && !input?.closest("[data-toasty-strip]")?.contains(back)) back.focus();
  };
  return (
    <label className="ts-search__field" data-component="C-SE01">
      <input
        ref={inputRef}
        className="ts-search__input"
        data-component="C-SE18"
        type="search"
        value={value}
        placeholder={props.placeholder}
        aria-label={props.placeholder}
        autoComplete="off"
        enterKeyHint="search"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={sg.open}
        aria-controls={sg.open ? sg.listId : undefined}
        aria-activedescendant={sg.activeId ?? undefined}
        onFocus={wantPanel}
        onChange={(e) => { wantPanel(); setValue(e.currentTarget.value); }}
        onKeyDown={(e) => {
          // the panel took the key (Escape closes only the panel; the narrow form's own Escape must not also close the field)
          if (suggestHandle.current?.onKey(e.nativeEvent) === true) { e.stopPropagation(); return; }
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          } else if (e.key === "Escape" && !latest.current.overlay) {
            e.preventDefault(); // a search input would clear its own text on Escape
            leave();
          }
        }}
      />
      {value !== "" ? (
        <button
          className="ts-icon-btn ts-search__clear"
          type="button"
          aria-label={props.clearLabel}
          onMouseDown={(e) => e.preventDefault()} // the input keeps the focus (a folded field would otherwise fold)
          onClick={() => {
            setValue("");
            inputRef.current?.focus();
          }}
        >
          <span className="ts-icon ts-icon--close" aria-hidden="true" />
        </button>
      ) : (
        <span className="ts-search__key" aria-hidden="true" title={props.hint}>/</span>
      )}
      {Panel !== null ? (
        <Panel inputRef={inputRef} value={value} routeKey={props.path + props.locationKey} label={props.placeholder} handleRef={suggestHandle} onState={setSg}
          onSearch={(w) => { setValue(w); noteUserSearch(w); const p = latest.current; (p.onSearchPage && w === searchRouteOf(p.search).q ? p.replace : p.navigate)(searchHref({ q: w })); if (p.overlay) p.onLeave(); }}
          onOpen={(href) => { const p = latest.current; p.navigate(href); if (p.overlay) p.onLeave(); }}
          onFill={(w) => { setValue(w); inputRef.current?.focus(); }} />
      ) : null}
    </label>
  );
}
