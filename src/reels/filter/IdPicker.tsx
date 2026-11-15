/**
 * RL-13 IdPicker.tsx: the Reels picker for performers, studios, tags and groups (C-RF12), drawn inside a kind's view of the
 * Filter window (the slot `ReelsFilterSlots.kind`). Port of reelsKindSlivers (lib/features/reels/ui/reels_filter_kinds.dart:32)
 * over IdPicker (lib/features/browse/ui/criterion_id_picker.dart:39) with the pick rows of PickRow.tsx.
 *
 * What the app does, and this port follows (the numbers live in pickerState.ts with their lines):
 *  - Top to bottom: the Condition field (RL-14's, passed in), the search box, the count line, the rows. No picked section
 *    (the window's "Filter by" chips show the picks: showPicked is false in the Reels form).
 *  - The names come from the server page by page (100 a page), in the server's order (name A to Z), each with its scene
 *    count; typing searches the server after 250 ms (no minimum length; 200 characters at most); the next page is asked for
 *    as the user nears the end; a name that moves to a later page is shown once.
 *  - A press toggles the row: a picked id comes off, any other goes on at the end of the kind's picks. The window's chip for
 *    an added id gets its ring (the `added` chip key).
 *  - The first page: a spinner (after the kit's delay); a failure: "Couldn't search. Try again." with Retry; no rows:
 *    "No matches". A later page: a row-high spinner (no words); a failure: "Couldn't load more." with Retry, or, when the
 *    server could not be reached or the request was cancelled, a blank row and one more try at the next scroll.
 *
 * Keyboard (WAI-ARIA "checkbox group": a group of checkbox buttons, as the prototype draws them): Tab moves between the
 * search box and the rows; Space or Enter toggles the focused row; ArrowDown and ArrowUp move between rows. Escape is not
 * handled here: it goes on to the window, which steps one view back.
 *
 * Shared logic: pickerState.ts (no Reels import) holds the paging, search and selection state for FD-11d as well.
 */
import * as React from "react";
import type { IdLabel, NameKind, NameRow } from "../../filters/api";
import type { NameSearch, ReelsFilterSlotContext, ReelsFilterSlots, PinnedState } from "../../ui/props";
import type { ReelsPickKind } from "../types";
import { reelsPicksAdding, reelsPicksHas, reelsPicksOf, reelsPicksWithout } from "../picks";
import { Spinner } from "../../ui/Spinner";
import { StateBlock } from "../../ui/StateBlock";
import { TextField } from "../../ui/TextField";
import { resolveText, text } from "../../ui/text";
import { PickRow } from "./PickRow";
import { reelsPickChipKey, reelsPickKindLabel } from "./Chips";
import {
  PICKER_LOAD_AHEAD_ROWS, clampQueryGraphemes, pickerCountText, pickerNearEndIndex, useNamePicker,
} from "./pickerState";
import type { NamePickerOptions, PickerList } from "./pickerState";
import { pickerFooter, pickerPhase } from "./pickerState";

// ---------------------------------------------------------------------------------------------------------------------
// Drawing: the view (fixed data in, no state of its own beyond the observers)
// ---------------------------------------------------------------------------------------------------------------------

/** Nearest ancestor that scrolls (the window's view body); the page when none. */
function scrollParentOf(el: HTMLElement | null): HTMLElement | null {
  for (let p = el?.parentElement ?? null; p !== null; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if (o === "auto" || o === "scroll") return p;
  }
  return null;
}

/** Calls `onNear` whenever the zero-height marker comes within 200 px of the scrolling view (also when it is on screen
 *  already when it is drawn). The marker is redrawn at a new index after each page, so a visible one fires again. */
function NearEndMarker(props: { readonly onNear: () => void }): React.ReactElement {
  const ref = React.useRef<HTMLSpanElement>(null);
  const cb = React.useRef(props.onNear);
  cb.current = props.onNear;
  React.useEffect(() => {
    const el = ref.current;
    if (el === null) return undefined;
    if (typeof IntersectionObserver === "undefined") { cb.current(); return undefined; }
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { cb.current(); return; }
    }, { root: scrollParentOf(el), rootMargin: "200px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return <span ref={ref} className="ts-rfe-pick__marker" aria-hidden="true" />;
}

export interface ReelsIdPickerViewProps {
  readonly kind: NameKind;
  /** The text in the search box. */
  readonly query: string;
  readonly onQuery: (t: string) => void;
  readonly list: PickerList;
  readonly isPicked: (id: string) => boolean;
  readonly onToggle: (row: NameRow) => void;
  readonly onRetry: () => void;
  readonly onRetryMore: () => void;
  readonly onNearEnd: () => void;
  /** A scroll of the view began (the quiet retry of a page that was not answered). */
  readonly onScrollStart: () => void;
  /** The Condition field (C-RF21, RL-14's), drawn on top; absent: nothing. */
  readonly condition?: React.ReactNode;
  /** Names loaded before the near-end marker (default: the app's one page ahead). Gallery and tests. */
  readonly loadAhead?: number;
  /** Gallery only: forced looks. */
  readonly pins?: { readonly field?: PinnedState; readonly row?: { readonly index: number; readonly state: PinnedState };
    readonly arriving?: number; readonly retry?: PinnedState };
}

/** C-RF12, drawn from a list state. */
export function ReelsIdPickerView(props: ReelsIdPickerViewProps): React.ReactElement {
  const { kind, query, onQuery, list, isPicked, onToggle, condition, pins } = props;
  const phase = pickerPhase(list);
  const footer = pickerFooter(list);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const count = pickerCountText(kind, list.total, list.rowsQuery);
  const markAt = pickerNearEndIndex(list.rows.length, props.loadAhead ?? PICKER_LOAD_AHEAD_ROWS);

  // The start of a scroll is the quiet retry of a page that was not answered (at most one try per scroll: a scroll that
  // follows a pause of 300 ms or more is a new one).
  const onScrollStart = React.useRef(props.onScrollStart);
  onScrollStart.current = props.onScrollStart;
  React.useEffect(() => {
    const parent = scrollParentOf(rootRef.current) ?? window;
    let last = 0;
    const on = (): void => {
      const now = Date.now();
      if (now - last > 300) onScrollStart.current();
      last = now;
    };
    parent.addEventListener("scroll", on, { passive: true });
    return () => parent.removeEventListener("scroll", on);
  }, []);

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if ((e.key !== "ArrowDown" && e.key !== "ArrowUp") || e.altKey || e.ctrlKey || e.metaKey) return;
    const cur = (e.target as HTMLElement).closest<HTMLElement>(".ts-rfe-pick");
    if (cur === null) return;
    const rows = Array.from(e.currentTarget.querySelectorAll<HTMLElement>(".ts-rfe-pick"));
    const to = rows[rows.indexOf(cur) + (e.key === "ArrowDown" ? 1 : -1)];
    if (to !== undefined) { e.preventDefault(); to.focus(); }
  };

  return (
    <div ref={rootRef} className="ts-rfe-picker" data-component="C-RF12" data-kind={kind} data-phase={phase}>
      {condition ?? null}
      <div className="ts-rf-search">
        <TextField
          look="pill"
          icon="search"
          inputMode="search"
          value={query}
          placeholder={text("browseSearchHint")}
          pin={pins?.field}
          onChange={onQuery}
        />
      </div>
      <p className="ts-rfe-count" role="status">{count !== null ? resolveText(count) : ""}</p>
      {phase === "loading" ? (
        <div className="ts-rfe-state ts-rfe-state--loading" key="loading"><Spinner label={text("homeLoading")} /></div>
      ) : phase === "error" ? (
        <div className="ts-rfe-state" key="error">
          <StateBlock kind="error" look="compact" title={text("browseEditorLookupFailed")}
            action={{ text: text("browseRetry"), onPress: props.onRetry }} actionPin={pins?.retry} />
        </div>
      ) : phase === "empty" ? (
        <p className="ts-rfe-state ts-rfe-empty" key="empty">{resolveText(text("browseEditorNoResults"))}</p>
      ) : (
        <div className="ts-rfe-rows" key="content" role="group" aria-label={resolveText(reelsPickKindLabel(kind as ReelsPickKind))}
          aria-busy={list.loadingMore || list.firstInFlight ? true : undefined} onKeyDown={onKeyDown}>
          {list.rows.map((row, i) => (
            <React.Fragment key={row.id}>
              {i === markAt ? <NearEndMarker key={"near-" + list.rows.length} onNear={props.onNearEnd} /> : null}
              <PickRow
                row={row}
                picked={isPicked(row.id)}
                pin={pins?.row !== undefined && pins.row.index === i ? pins.row.state : undefined}
                arriving={pins?.arriving === i}
                onPress={() => onToggle(row)}
              />
            </React.Fragment>
          ))}
          {footer === "loading" ? (
            <div className="ts-rfe-more" data-footer="loading"><Spinner size="sm" inRow label={text("browseLoadingMore")} /></div>
          ) : footer === "quiet" ? (
            <div className="ts-rfe-more" data-footer="quiet" />
          ) : footer === "failed" ? (
            <div className="ts-rfe-more ts-rfe-more--failed" data-footer="failed">
              <StateBlock kind="error" look="compact" title={text("browseLoadMoreFailed")}
                action={{ text: text("browseRetry"), onPress: props.onRetryMore }} actionPin={pins?.retry} />
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The picker with its state
// ---------------------------------------------------------------------------------------------------------------------

export interface ReelsIdPickerProps {
  readonly kind: NameKind;
  /** The kind's names, bound by the assembly (NameSource.search with the kind, scene counts on, sorted by name). */
  readonly search: NameSearch;
  /** The ids picked now (read on every draw: a Clear in the window shows at once). */
  readonly picked: ReadonlyArray<IdLabel>;
  /** A press: the row, and whether it is picked after the press. */
  readonly onToggle: (row: NameRow, nowPicked: boolean) => void;
  readonly condition?: React.ReactNode;
  readonly options?: NamePickerOptions;
}

/** C-RF12 with its search state. Key it by the kind (a kind switch is a new picker, as the app's key). */
export function ReelsIdPicker(props: ReelsIdPickerProps): React.ReactElement {
  const { kind, search, picked, onToggle, condition, options } = props;
  // 200 characters as Flutter's LengthLimitingTextInputFormatter counts them, not 200 UTF-16 units
  const p = useNamePicker(search, { clamp: clampQueryGraphemes, ...options });
  const ids = React.useMemo(() => new Set(picked.map((x) => x.id)), [picked]);
  return (
    <ReelsIdPickerView
      kind={kind}
      query={p.text}
      onQuery={p.setText}
      list={p.list}
      isPicked={(id) => ids.has(id)}
      onToggle={(row) => onToggle(row, !ids.has(row.id))}
      onRetry={p.retry}
      onRetryMore={p.retryMore}
      onNearEnd={p.nearEnd}
      onScrollStart={p.scrollStarted}
      condition={condition}
    />
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The connected form: the Filter window's `kind` slot
// ---------------------------------------------------------------------------------------------------------------------

export interface ReelsKindPickerProps {
  readonly kind: ReelsPickKind;
  readonly ctx: ReelsFilterSlotContext;
  readonly search: NameSearch;
  readonly condition?: React.ReactNode;
  readonly options?: NamePickerOptions;
}

/** A kind's view body: the picker over the window's picks. A press builds the next picks with the reels/picks.ts mutators
 *  and hands them to the window with the chip key of an added id (reelsPickChipKey), so that chip gets the ring. */
export function ReelsKindPicker(props: ReelsKindPickerProps): React.ReactElement {
  const { kind, ctx, search, condition, options } = props;
  const picked = reelsPicksOf(ctx.picks, kind);
  return (
    <ReelsIdPicker
      key={kind}
      kind={kind}
      search={search}
      picked={picked}
      condition={condition}
      options={options}
      onToggle={(row) => {
        if (reelsPicksHas(ctx.picks, kind, row.id)) ctx.onPicks(reelsPicksWithout(ctx.picks, kind, row.id), null);
        else ctx.onPicks(reelsPicksAdding(ctx.picks, kind, { id: row.id, label: row.name }), reelsPickChipKey(kind, row.id));
      }}
    />
  );
}

export interface ReelsKindSlotDeps {
  /** The bound name search of a kind (scene counts on; the assembly makes it from createNameSource). */
  readonly searchOf: (kind: ReelsPickKind) => NameSearch;
  /** The Condition field of a kind (RL-14's C-RF21). Absent: none is drawn. */
  readonly condition?: (kind: ReelsPickKind, ctx: ReelsFilterSlotContext) => React.ReactNode;
}

/** `slots.kind` of the Filter window. */
export function reelsKindSlot(deps: ReelsKindSlotDeps): NonNullable<ReelsFilterSlots["kind"]> {
  return (kind, ctx) => (
    <ReelsKindPicker kind={kind} ctx={ctx} search={deps.searchOf(kind)} condition={deps.condition ? deps.condition(kind, ctx) : undefined} />
  );
}
