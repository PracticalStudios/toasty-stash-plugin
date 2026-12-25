/**
 * SG-01 Suggest.tsx: the suggestion panel under the top bar's search field (src/shell/SearchField.tsx loads it with import() on the
 * field's first focus). App: lib/features/search/ui/search_suggestions.dart (rows) and state/search_controller.dart (the lookup).
 * Styles: src/ui/search/sg-01.css (the screens stylesheet; ensureScreensStylesheet adds it on a Stash page).
 *
 * The panel, in the app's order: "Search q", up to 3 earlier searches, up to 2 recently opened scenes, up to 12 names (rules.ts buildRows).
 * It is drawn in a portal on <body> (position: fixed under the field), so the bar's own clipping and stacking never touch it.
 *
 * Keys (the field keeps the caret and the focus; the panel is a combobox: the field has role combobox, the panel role listbox, the
 * rows role option, the field's aria-activedescendant names the active row; the field's own attributes are drawn by SearchField from
 * `onState`):
 *   ArrowDown / ArrowUp  move through the rows (wrapping); with the panel closed (Escape) ArrowDown opens it again
 *   Enter                a row is active: open it; none active: not handled here (SearchField runs the full search)
 *   Escape               the panel is open: close it (only); closed: not handled (SearchField's Escape as before)
 *   Tab / blur / a click outside / a move to another page  close it
 * A mouse click on a row opens it; the small arrow puts the row's words in the field without searching (the app's fill arrow).
 */
import * as React from "react";
import * as ReactDOM from "react-dom";
import "../../ui/registerAppText";
import { ensureScreensStylesheet, screenServices } from "../../shell/screenServices";
import { stashHref } from "../../home/itemOpen";
import { watchHref } from "../../watch/address";
import { syncCutTitle } from "../../ui/cutTitle";
import { Spinner } from "../../ui/Spinner";
import { resolveText, text } from "../../ui/text";
import { recordSearch, suggestSession } from "./session";
import { SUGGEST_MIN_CHARS, avatarInitials, buildEmptyRows, buildRows, matchSpan, openedWhen } from "./rules";
import type { NameRow, RecentScene, SuggestRow } from "./rules";
import { EMPTY_LOOKUP } from "./lookup";
import type { LookupState } from "./lookup";

export interface SuggestHandle {
  /** A key of the field; true when the panel took it (the caller then does nothing for it). */
  onKey(e: { readonly key: string; readonly isComposing?: boolean; preventDefault(): void }): boolean;
}
export interface SuggestState {
  readonly open: boolean;
  readonly listId: string;
  /** The id of the active row, or null. */
  readonly activeId: string | null;
}
export interface SuggestProps {
  readonly inputRef: React.RefObject<HTMLInputElement>;
  /** The field's text. */
  readonly value: string;
  /** Changes when the page changes (the panel closes). */
  readonly routeKey: string;
  /** The listbox's spoken name. */
  readonly label: string;
  readonly handleRef: React.MutableRefObject<SuggestHandle | null>;
  readonly onState: (s: SuggestState) => void;
  /** Runs the full search for these words (the "Search" row and an earlier search). */
  readonly onSearch: (words: string) => void;
  /** Opens a page of ours or Stash's (a plain in-app navigation). */
  readonly onOpen: (href: string) => void;
  /** Puts words in the field without searching. */
  readonly onFill: (words: string) => void;
}

let listCounter = 0;
const GAP = 4;
const EDGE = 8;
const WIDE = 440;
const MIN_ROOM = 120;

/** Where the panel goes: under the field, as wide as the field or a little wider (WIDE), kept inside the window at both edges. */
export function panelBox(field: { left: number; right: number; bottom: number }, vw: number, vh: number): { left: number; top: number; width: number; maxHeight: number } {
  const fieldW = Math.max(0, field.right - field.left);
  const width = Math.max(0, Math.min(Math.max(fieldW, WIDE), vw - 2 * EDGE));
  const left = Math.max(EDGE, Math.min(field.left, vw - EDGE - width));
  const top = field.bottom + GAP;
  return { left, top, width, maxHeight: Math.max(MIN_ROOM, vh - top - EDGE) };
}

function kindWord(kind: NameRow["kind"] | "scene"): string {
  switch (kind) {
    case "performer": return resolveText(text("browseKindPerformer"));
    case "tag": return resolveText(text("browseKindTag"));
    case "studio": return resolveText(text("browseKindStudio"));
    default: return resolveText(text("browseKindScene"));
  }
}
function nameLine(n: NameRow): string {
  return n.sceneCount > 0 ? kindWord(n.kind) + " · " + resolveText(text("browseScenesCount", { count: n.sceneCount })) : kindWord(n.kind);
}
function recentLine(r: RecentScene, nowMs: number): string {
  const w = openedWhen(r.at, nowMs);
  const when = w.key === "searchOpenedDaysAgo" ? resolveText(text(w.key, { days: w.days }))
    : w.key === "searchOpenedWeeksAgo" ? resolveText(text(w.key, { weeks: w.weeks }))
    : resolveText(text(w.key));
  return kindWord("scene") + " · " + when;
}

/** The words with the typed letters in bold (search_suggestions.dart:165 searchBoldMatch). Plain text children: nothing is read as HTML. */
function Bold(props: { readonly name: string; readonly q: string }): React.ReactElement {
  const m = matchSpan(props.name, props.q);
  return (
    <span className="ts-suggest__name" onMouseEnter={(e) => syncCutTitle(e.currentTarget, e.currentTarget, "x")}>
      <bdi>{m === null ? props.name : <React.Fragment>{m[0]}<b>{m[1]}</b>{m[2]}</React.Fragment>}</bdi>
    </span>
  );
}

function Picture(props: { readonly url: string | null; readonly label: string; readonly shape: "round" | "wide" | "square" }): React.ReactElement {
  const [failed, setFailed] = React.useState<string | null>(null);
  const url = props.url;
  // the app's fallback (media_image.dart MediaPlaceholder, D102.3 / D131 Q1 A): a performer's circle (40 px, under 64) shows initials;
  // every other kind shows its name as plain text on one fixed gray
  const mark = props.shape === "round" ? avatarInitials(props.label) : props.label.trim();
  return (
    <span className={"ts-suggest__pic ts-suggest__pic--" + props.shape} aria-hidden="true">
      {url !== null && failed !== url ? <img src={url} alt="" loading="lazy" decoding="async" onError={() => setFailed(url)} /> : <span className={"ts-suggest__letter" + (props.shape === "round" ? "" : " ts-suggest__letter--name")} dir="auto">{mark}</span>}
    </span>
  );
}

export default function Suggest(props: SuggestProps): React.ReactElement | null {
  const { inputRef, value, routeKey } = props;
  ensureScreensStylesheet();
  const session = React.useMemo(() => suggestSession(), []);
  const listId = React.useMemo(() => "ts-suggest-" + ++listCounter, []);
  const q = value.trim();
  const long = q.length >= SUGGEST_MIN_CHARS;

  // ---- the stored lists and the name answer ----
  const [look, setLook] = React.useState<LookupState>(session.lookup.state());
  const [stamp, setStamp] = React.useState(0);
  React.useEffect(() => session.lookup.subscribe(setLook), [session]);
  React.useEffect(() => session.stored.subscribe(() => setStamp((n) => n + 1)), [session]);
  // L1, L2: the lookup decides when to read; the panel only tells it the text.
  React.useEffect(() => { session.lookup.setText(value); }, [session, value]);
  // the field goes away: no timer and no read may outlive it
  React.useEffect(() => () => session.lookup.cancel(), [session]);

  // ---- focus, dismissal, the active row ----
  // A focus the search page gave the field on arrival (data-ts-auto, a time stamp) does not open the panel; a click, typing or ArrowDown does.
  const autoFocus = (): boolean => { const v = Number(inputRef.current?.dataset.tsAuto ?? 0); return v > 0 && Date.now() - v < 3000; };
  const [focused, setFocused] = React.useState(() => document.activeElement === inputRef.current);
  const [dismissed, setDismissed] = React.useState(() => autoFocus());
  const [active, setActive] = React.useState(-1);
  const panelRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const input = inputRef.current;
    if (!input) return undefined;
    const onFocus = (): void => { setFocused(true); if (autoFocus()) setDismissed(true); };
    const onBlur = (): void => { setFocused(false); setActive(-1); };
    const onClick = (): void => setDismissed(false);
    input.addEventListener("focus", onFocus);
    input.addEventListener("blur", onBlur);
    input.addEventListener("click", onClick);
    return () => { input.removeEventListener("focus", onFocus); input.removeEventListener("blur", onBlur); input.removeEventListener("click", onClick); };
  }, [inputRef]);
  // new words: the panel is back and no row is active
  const firstValue = React.useRef(true);
  React.useEffect(() => {
    if (firstValue.current) { firstValue.current = false; return; } // (the first run keeps an arrival focus's closed panel)
    setDismissed(false); setActive(-1);
  }, [value]);
  // another page: closed (not on the first run)
  const firstRoute = React.useRef(true);
  React.useEffect(() => {
    if (firstRoute.current) { firstRoute.current = false; return; }
    setDismissed(true);
    setActive(-1);
    session.lookup.cancel(); // the panel closed because the page changed: a waiting round is dropped
  }, [routeKey, session]);
  // a click outside the panel and the field
  React.useEffect(() => {
    const onDown = (e: MouseEvent): void => {
      const t = e.target instanceof Node ? e.target : null;
      if (t === null) return;
      if (panelRef.current?.contains(t) || inputRef.current?.closest(".ts-search__field")?.contains(t)) return;
      setDismissed(true);
      setActive(-1);
    };
    document.addEventListener("mousedown", onDown, true);
    return () => document.removeEventListener("mousedown", onDown, true);
  }, [inputRef]);

  // An empty field that has the focus lists the newest earlier searches (the app's recent searches); a text of one character lists nothing.
  const rows: SuggestRow[] = React.useMemo(
    () => (long ? buildRows(q, session.stored.history(), session.stored.recent(), look.names) : q === "" ? buildEmptyRows(session.stored.history()) : []),
    // `stamp` changes when the stored lists change
    [long, q, session, look.names, stamp],
  );
  const open = focused && !dismissed && (long || (q === "" && rows.length > 0));
  const rowsRef = React.useRef(rows);
  rowsRef.current = rows;
  const openRef = React.useRef(open);
  openRef.current = open;
  const activeRef = React.useRef(active);
  activeRef.current = active;
  const optId = (i: number): string => listId + "-o" + i;
  // keep the active row inside the list
  const safeActive = active >= rows.length ? -1 : active;

  // ---- actions ----
  const finish = (): void => { setDismissed(true); setActive(-1); };
  const activate = React.useCallback((row: SuggestRow): void => {
    setDismissed(true);
    setActive(-1);
    if (row.type === "search" || row.type === "history") {
      props.onSearch(row.text);
      return;
    }
    if (row.type === "recent") {
      recordSearch(row.scene.title);
      inputRef.current?.blur();
      // S13: the scene alone, as the app (a one-scene list): no queue made from the partly typed text
      props.onOpen(watchHref(row.scene.id, { askResume: true }));
      return;
    }
    recordSearch(row.name.name);
    inputRef.current?.blur();
    props.onOpen(stashHref(row.name.kind, row.name.id));
  }, [props, inputRef]);
  const activateRef = React.useRef(activate);
  activateRef.current = activate;

  props.handleRef.current = {
    onKey(e) {
      if (e.isComposing === true) return false;
      const list = rowsRef.current;
      const n = list.length;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (n === 0) return false;
        e.preventDefault();
        if (!openRef.current) { setDismissed(false); return true; }
        const cur = activeRef.current >= n ? -1 : activeRef.current;
        setActive(e.key === "ArrowDown" ? (cur + 1) % n : cur <= 0 ? n - 1 : cur - 1);
        return true;
      }
      if (!openRef.current) return false;
      if (e.key === "Enter") {
        const cur = activeRef.current;
        if (cur < 0 || cur >= n) return false;
        e.preventDefault();
        activateRef.current(list[cur] as SuggestRow);
        return true;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        finish();
        return true;
      }
      return false;
    },
  };

  // ---- the field's combobox attributes ----
  const activeId = open && safeActive >= 0 ? optId(safeActive) : null;
  const { onState } = props;
  React.useEffect(() => { onState({ open, listId, activeId }); }, [onState, open, listId, activeId]);

  // ---- where the panel goes (under the field, inside the window; scrolls inside when short of room) ----
  const [box, setBox] = React.useState<ReturnType<typeof panelBox> | null>(null);
  React.useLayoutEffect(() => {
    if (!open) return undefined;
    const place = (): void => {
      const field = inputRef.current?.closest(".ts-search__field");
      if (!field) return;
      const r = field.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return;
      const next = panelBox(r, document.documentElement.clientWidth, window.innerHeight);
      // no state change (and so no render) when nothing moved: the observers below cannot loop
      setBox((cur) => (cur !== null && cur.left === next.left && cur.top === next.top && cur.width === next.width && cur.maxHeight === next.maxHeight ? cur : next));
    };
    place();
    // S8: re-placed whenever the field moves or changes size (the strip, the text size, the side panel, the narrow form), only while open
    let frame = 0;
    const later = (): void => {
      if (frame !== 0) return;
      frame = window.requestAnimationFrame(() => { frame = 0; place(); });
    };
    window.addEventListener("resize", later);
    window.addEventListener("scroll", later, true);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(later);
      const field = inputRef.current?.closest(".ts-search__field");
      const strip = field?.closest("[data-toasty-strip]");
      if (field) ro.observe(field);
      if (strip) ro.observe(strip);
      ro.observe(document.documentElement);
      ro.observe(document.body);
    }
    return () => {
      window.removeEventListener("resize", later);
      window.removeEventListener("scroll", later, true);
      if (ro !== null) ro.disconnect();
      if (frame !== 0) window.cancelAnimationFrame(frame);
    };
  }, [open, inputRef, rows.length]);
  // the active row scrolls into view inside the panel
  React.useEffect(() => {
    if (activeId === null) return;
    const el = document.getElementById(activeId);
    if (el && typeof el.scrollIntoView === "function") el.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  // the panel stays hidden until the screens stylesheet that styles it is here (a Stash page loads it on the first focus)
  const [styled, setStyled] = React.useState(false);
  React.useEffect(() => {
    if (!open || styled) return undefined;
    let tries = 0;
    const id = window.setInterval(() => {
      const probe = panelRef.current;
      tries++;
      if ((probe && getComputedStyle(probe).getPropertyValue("--ts-suggest-css").trim() === "1") || tries > 60) { window.clearInterval(id); setStyled(true); }
    }, 50);
    return () => window.clearInterval(id);
  }, [open, styled]);

  if (!open || box === null) return null;
  const nowMs = screenServices().platform.clock.nowMs();
  const waiting = long && !look.failed && look.forText !== q && !rows.some((r) => r.type === "name" || r.type === "recent");
  const style: React.CSSProperties = {
    left: box.left, top: box.top, width: box.width, maxHeight: box.maxHeight, visibility: styled ? "visible" : "hidden",
  };
  const keepFocus = (e: React.MouseEvent): void => e.preventDefault(); // a click on the panel never takes the focus from the field
  const fillLabel = (w: string): string => resolveText(text("searchFillSemantic", { name: w }));
  const fillButton = (words: string): React.ReactElement => (
    <button className="ts-suggest__fill" type="button" tabIndex={-1} aria-label={fillLabel(words)}
      onMouseDown={keepFocus} onClick={() => props.onFill(words)}>
      <span className="ts-icon ts-icon--arrow-up ts-suggest__fill-icon" aria-hidden="true" />
    </button>
  );
  return ReactDOM.createPortal(
    <div ref={panelRef} className="ts-suggest" data-component="C-SG01" style={style} onMouseDown={keepFocus}>
      <div className="ts-suggest__list" role="listbox" id={listId} aria-label={props.label}>
        {rows.map((row, i) => {
          const id = optId(i);
          const cls = "ts-suggest__opt" + (i === safeActive ? " is-active" : "");
          const pick = (): void => activate(row);
          if (row.type === "search") {
            const label = resolveText(text("searchFor", { query: row.text }));
            return (
              <div key={id} className="ts-suggest__row ts-suggest__row--plain">
                <div id={id} role="option" aria-selected={i === safeActive} aria-label={label} className={cls} onClick={pick}>
                  <span className="ts-suggest__lead ts-suggest__lead--icon" aria-hidden="true"><span className="ts-icon ts-icon--search" /></span>
                  <span className="ts-suggest__body"><span className="ts-suggest__name ts-suggest__name--two" onMouseEnter={(e) => syncCutTitle(e.currentTarget, e.currentTarget, "y")}><bdi>{label}</bdi></span></span>
                </div>
                <span className="ts-suggest__tail" aria-hidden="true" />
              </div>
            );
          }
          if (row.type === "history") {
            return (
              <div key={id} className="ts-suggest__row ts-suggest__row--plain">
                <div id={id} role="option" aria-selected={i === safeActive} aria-label={row.text} className={cls} onClick={pick}>
                  <span className="ts-suggest__lead ts-suggest__lead--icon" aria-hidden="true"><span className="ts-icon ts-icon--clock" /></span>
                  <span className="ts-suggest__body"><Bold name={row.text} q={q} /></span>
                </div>
                {fillButton(row.text)}
              </div>
            );
          }
          if (row.type === "recent") {
            const line = recentLine(row.scene, nowMs);
            return (
              <div key={id} className="ts-suggest__row">
                <div id={id} role="option" aria-selected={i === safeActive} aria-label={row.scene.title + ", " + line} className={cls} onClick={pick}>
                  <span className="ts-suggest__lead"><Picture url={row.scene.img} label={row.scene.title} shape="wide" /></span>
                  <span className="ts-suggest__body"><Bold name={row.scene.title} q={q} /><span className="ts-suggest__line">{line}</span></span>
                </div>
                {fillButton(row.scene.title)}
              </div>
            );
          }
          const n = row.name;
          const line = nameLine(n);
          return (
            <div key={id} className="ts-suggest__row">
              <div id={id} role="option" aria-selected={i === safeActive} aria-label={n.name + ", " + line} className={cls} onClick={pick}>
                <span className="ts-suggest__lead"><Picture url={n.image} label={n.name} shape={n.kind === "performer" ? "round" : "square"} /></span>
                <span className="ts-suggest__body"><Bold name={n.name} q={q} /><span className="ts-suggest__line">{line}</span></span>
              </div>
              {fillButton(n.name)}
            </div>
          );
        })}
        {waiting ? <div className="ts-suggest__wait"><Spinner size="sm" label={text("searchLoading")} /></div> : null}
      </div>
    </div>,
    document.body,
  );
}

export { EMPTY_LOOKUP };
