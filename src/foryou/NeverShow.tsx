// FY-05: the For you Never show page (C-Y31), the entry chip (C-Y32) and the entry mark (C-Y33), and the pure logic of the whole piece.
// Port of features/foryou/ui/foryou_never_show_page.dart (the page 110-205, the chip 209-262, the mark 72-107) and the lists of
// foryou_feedback.dart. The search window (C-Y34 to C-Y37) is NeverSearch.tsx and the picker (C-Y39) is NeverPicker.tsx; both import
// the pure functions from here. Drawing: prototype components/foryou-styles.css, shipped as src/ui/foryou/fy-05.css (a screens style).
//
// Three layers, as Controls.tsx and Styles.tsx:
//  - NeverShowPageView draws one NeverShowView (the list and its loading flag) and calls the named operations it is given
//    (`ops.showAgain`). It holds no store: the gallery and the tests draw it from fixed data.
//  - NeverShowPage is the connected page: it follows `feedback.subscribeNeverShow`.
//  - The pure functions below (initialsOf, neverGroups, mergeResults, filterResults, searchPhase, ...) need no browser.
// What the page does, in the app's words (foryou_never_show_page.dart):
//  - an intro line, then three groups in the order Performers, Studios, Tags; each has a bold header with the entry count and its entries
//    as chips in the order they were added, or "None".
//  - the x of an entry shows it again (`showAgain`) and says "<name> can show again" (a toast with no Undo: the app has none here).
//  - the + that opens the search is in the title bar of the page's frame (C-Y46). The kit's Sheet has no slot for it, so the frame is the
//    assembly's: NeverShowAddButton is the button for it.
// Web additions: after an entry is removed the focus moves to the same place in the list (the next x, else the last, else the page), so
// the keyboard does not lose its place.
import * as React from "react";
import type { ReactNode } from "react";
import type { PinnedState, Text, ToastHost } from "../ui/props";
import type { ForYouFeedback, NeverShowView } from "./api";
import { NamedRef } from "../engine/api";
import type { NeverShowKind, NeverShowList } from "../engine/api";
import { classes } from "../ui/Pressable";
import { resolveText, text } from "../ui/text";
import { Chip } from "../ui/Chip";
import { IconButton } from "../ui/IconButton";
import { PaneCrossfade } from "../ui/PaneCrossfade";
import { Spinner } from "../ui/Spinner";
import { SlowNote } from "./SlowNote";

const r = (t: Text): string => resolveText(t);

// ---------------------------------------------------------------------------------------------------------------------
// Pure logic (no browser)
// ---------------------------------------------------------------------------------------------------------------------

/** The three kinds in the order the page lists them and the search returns them (foryou_never_show_page.dart:150-152, 333-401). */
export const NEVER_KINDS: ReadonlyArray<NeverShowKind> = ["performer", "studio", "tag"];

/** Rows read per kind (NeverShowSearch.perKind, foryou_never_show_page.dart:288). */
export const NEVER_PER_KIND = 10;
/** The wait after the last key before the search runs (foryou_never_show_page.dart:329, 300 ms). */
export const NEVER_SEARCH_DELAY_MS = 300;

/** The search window's filter: all kinds, or one (foryou_never_show_page.dart:425-452; `null` there, "all" here). */
export type NeverFilter = "all" | NeverShowKind;
export const NEVER_FILTERS: ReadonlyArray<NeverFilter> = ["all", "performer", "studio", "tag"];

/** One search answer (the app's `_Result`): the kind, the entry and its scene count. */
export interface NeverResult {
  readonly kind: NeverShowKind;
  readonly id: string;
  readonly name: string;
  readonly scenes: number;
}

/** One entry the picker offers (the Feed's NeverChoice shape, src/feed/actions.ts). */
export interface NeverChoiceLike {
  readonly kind: NeverShowKind;
  readonly ref: NamedRef;
}

const segmenter: { segment(s: string): Iterable<{ segment: string }> } | null = (() => {
  try {
    const S = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment(s: string): Iterable<{ segment: string }> } }).Segmenter;
    return S ? new S(undefined, { granularity: "grapheme" }) : null;
  } catch {
    return null;
  }
})();

/** The first character the user sees of `word` (Dart `characters.first`: a whole grapheme, so an accent or an emoji stays whole). */
function firstGrapheme(word: string): string {
  if (segmenter !== null) {
    for (const part of segmenter.segment(word)) return part.segment;
  }
  return Array.from(word)[0] ?? "";
}

/** Initials of `name` (at most two letters): the first character of each of the first two words, in capitals
 *  (foryou_never_show_page.dart:63-68). Words are split at white space; empty pieces are skipped. */
export function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter((w) => w.length > 0)
    .slice(0, 2)
    .map((w) => firstGrapheme(w).toUpperCase())
    .join("");
}

/** The text inside a mark: "#" for a tag, the initials otherwise (foryou_never_show_page.dart:99). */
export function markTextOf(kind: NeverShowKind, name: string): string {
  return kind === "tag" ? "#" : initialsOf(name);
}

/** The page's three groups from a list: Performers, Studios, Tags, each with its entries in the order added. */
export function neverGroups(list: NeverShowList): Array<{ readonly kind: NeverShowKind; readonly entries: ReadonlyArray<NamedRef> }> {
  return NEVER_KINDS.map((kind) => ({ kind, entries: list.of(kind) }));
}

/** What is on the list, by kind (the controls page's "Never show" line reads it). */
export function neverCounts(list: NeverShowList): { readonly performers: number; readonly studios: number; readonly tags: number } {
  return { performers: list.performers.length, studios: list.studios.length, tags: list.tags.length };
}

/** The search answers of the three kinds as one list: performers, then studios, then tags; each in the order the server returned
 *  them (most scenes first: the request sorts by scene count, descending). foryou_never_show_page.dart:395-401. */
export function mergeResults(byKind: Readonly<Record<NeverShowKind, ReadonlyArray<NeverResult>>>): NeverResult[] {
  return [...byKind.performer, ...byKind.studio, ...byKind.tag];
}

/** The rows the filter lets through (foryou_never_show_page.dart:466-469): all of them, or one kind. */
export function filterResults(results: ReadonlyArray<NeverResult>, filter: NeverFilter): NeverResult[] {
  return results.filter((x) => filter === "all" || x.kind === filter);
}

/** What the results area shows: the start prompt, the spinner (first search only), rows, the "Nothing found" text, or the error block. */
export type NeverSearchPhase = "start" | "loading" | "results" | "noResults" | "error";

/** The phase from the search state (foryou_never_show_page.dart:498-510: busy with no earlier answer is the spinner; no rows is the start
 *  prompt before any answer and "Nothing found" after one). `failed` (web: every one of the three reads failed) is the error block. */
export function searchPhase(s: { readonly busy: boolean; readonly results: ReadonlyArray<NeverResult> | null; readonly filter: NeverFilter; readonly failed: boolean }): NeverSearchPhase {
  if (s.failed && !s.busy) return "error";
  if (s.busy && s.results === null) return "loading";
  if (filterResults(s.results ?? [], s.filter).length === 0) return s.results === null ? "start" : "noResults";
  return "results";
}

/** The sub-line of a result row: "Performer · N scenes", "Studio · N scenes", "Tag · N scenes". */
export function resultSubText(x: Pick<NeverResult, "kind" | "scenes">): Text {
  if (x.kind === "performer") return text("forYouNeverPerformerResult", { count: x.scenes });
  if (x.kind === "studio") return text("forYouNeverStudioResult", { count: x.scenes });
  return text("forYouNeverTagResult", { count: x.scenes });
}

/** The label of a kind at the end of a picker row: Performer, Studio, Tag. */
export function kindLabelText(kind: NeverShowKind): Text {
  if (kind === "performer") return text("forYouNeverKindPerformer");
  if (kind === "studio") return text("forYouNeverKindStudio");
  return text("forYouNeverKindTag");
}

/** The words of a group's header. */
export function groupTitleText(kind: NeverShowKind): Text {
  if (kind === "performer") return text("forYouNeverPerformers");
  if (kind === "studio") return text("forYouNeverStudios");
  return text("forYouNeverTags");
}

/** The words of a filter chip. */
export function filterLabelText(filter: NeverFilter): Text {
  return filter === "all" ? text("forYouNeverFilterAll") : groupTitleText(filter);
}

/** The picker's confirm: the ticked choices in the order they were offered (not the order they were ticked); the confirm is
 *  enabled only when at least one is ticked (foryou_card_feedback.dart:226-231). */
export function pickedChoices<T>(choices: ReadonlyArray<T>, checked: ReadonlySet<number>): T[] {
  return choices.filter((_c, i) => checked.has(i));
}

/** A result's tap (foryou_never_show_page.dart:517-534): an added row is shown again with "<name> removed"; a row not added goes on the
 *  list with "<name> added". Neither toast has an Undo. Returns what it did, for the caller's focus handling and for tests. */
export function applyToggle(
  ops: Pick<ForYouFeedback, "neverShow" | "showAgain">,
  toasts: ToastHost,
  x: Pick<NeverResult, "kind" | "id" | "name">,
  added: boolean,
): "removed" | "added" {
  if (added) {
    ops.showAgain([{ kind: x.kind, id: x.id }]);
    toasts.show({ text: text("forYouNeverRemovedToast", { name: x.name }) });
    return "removed";
  }
  ops.neverShow([{ kind: x.kind, ref: new NamedRef(x.id, x.name) }]);
  toasts.show({ text: text("forYouNeverAddedToast", { name: x.name }) });
  return "added";
}

// ---------------------------------------------------------------------------------------------------------------------
// The entry mark (C-Y33)
// ---------------------------------------------------------------------------------------------------------------------

export interface NeverMarkProps {
  readonly kind: NeverShowKind;
  readonly name: string;
  /** 38 px (search results) instead of 24 px (the page). */
  readonly large?: boolean;
}

/** C-Y33: a circle with initials (performer), a rounded square with initials (studio) or a "#" square (tag). Decorative: the name is
 *  always beside it. */
export function NeverMark(props: NeverMarkProps): React.ReactElement {
  const { kind, name, large } = props;
  return (
    <span className={classes("ts-fys-mark", "ts-fys-mark--" + kind, large === true && "ts-fys-mark--lg")} data-component="C-Y33" aria-hidden="true">
      {markTextOf(kind, name)}
    </span>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The entry chip (C-Y32)
// ---------------------------------------------------------------------------------------------------------------------

export interface NeverEntryChipProps {
  readonly kind: NeverShowKind;
  readonly entry: { readonly id: string; readonly name: string };
  readonly onRemove: () => void;
  /** Gallery only: forced focus on the x (the prototype's is-focus). */
  readonly removePin?: PinnedState;
}

/** C-Y32: the mark, the name (one line, at most 200 px, cut with an ellipsis by the chip's style) and the x ("Show <name> again" as its
 *  tooltip and spoken name). The chip is the kit's static chip. */
export function NeverEntryChip(props: NeverEntryChipProps): React.ReactElement {
  const { kind, entry, onRemove, removePin } = props;
  return (
    <Chip
      componentId="C-Y32"
      variant="static"
      markKind={kind}
      mark={{ letter: markTextOf(kind, entry.name) }}
      label={entry.name}
      onRemove={onRemove}
      removePin={removePin}
    />
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The title bar's + (C-Y46)
// ---------------------------------------------------------------------------------------------------------------------

/** The + of the page's title bar (foryou_never_show_page.dart:38-41): named "Add to Never show"; it opens the search. The frame that holds
 *  the page puts it in its title bar (the kit's Sheet has no slot for it: wanted interface line). */
export function NeverShowAddButton(props: { readonly onPress: () => void; readonly pin?: PinnedState }): React.ReactElement {
  return <IconButton componentId="C-Y46" icon="add" label={text("forYouNeverAddTitle")} pin={props.pin} onPress={props.onPress} />;
}

// ---------------------------------------------------------------------------------------------------------------------
// The page (C-Y31)
// ---------------------------------------------------------------------------------------------------------------------

/** The operation the page calls. */
export type NeverShowPageOps = Pick<ForYouFeedback, "showAgain">;

export interface NeverShowPageViewProps {
  readonly view: NeverShowView;
  readonly ops: NeverShowPageOps;
  readonly toasts: ToastHost;
  /** "page": the page at its own address (a centered column); "panel": inside a sheet. Default "panel". */
  readonly form?: "page" | "panel";
  /** Gallery only: forced focus on the x of this entry. */
  readonly pins?: { readonly remove?: { readonly kind: NeverShowKind; readonly id: string } };
}

/** C-Y31: the intro and the three groups, drawn from one view. While the store has no state it draws a spinner, never an empty list. */
export function NeverShowPageView(props: NeverShowPageViewProps): React.ReactElement {
  const { view, ops, toasts, form = "panel", pins } = props;
  const rootRef = React.useRef<HTMLElement | null>(null);
  const focusAt = React.useRef<number | null>(null);
  const cls = classes("ts-fys-never", form === "page" && "ts-fys-never--column");

  // After a removal the list changes: the focus goes to the same place (the next x, else the last, else the page itself).
  React.useLayoutEffect(() => {
    const at = focusAt.current;
    const root = rootRef.current;
    if (at === null || root === null) return;
    focusAt.current = null;
    const xs = root.querySelectorAll<HTMLElement>(".ts-chip__remove");
    const to = xs.length > 0 ? xs[Math.min(at, xs.length - 1)] : root;
    if (to) to.focus({ preventScroll: true });
  }, [view.list]);

  if (view.loading) {
    return (
      <PaneCrossfade contentKey="loading">
      <section className={cls} data-component="C-Y31" aria-label={r(text("forYouNeverShow"))}>
        <div className="ts-fys-never__loading">
          <SlowNote />
          <div className="ts-fys-never__skel" aria-hidden="true">
            {[0, 1, 2].map((g) => (
              <React.Fragment key={g}>
                <span className="ts-skeleton ts-fys-never__skel-head" />
                <div className="ts-fys-never__skel-chips">{[0, 1, 2].map((c) => <span key={c} className="ts-skeleton ts-skeleton--chip" />)}</div>
              </React.Fragment>
            ))}
          </div>
          <Spinner label={text("homeLoading")} size="sm" />
        </div>
      </section>
      </PaneCrossfade>
    );
  }
  const remove = (kind: NeverShowKind, entry: NamedRef, button: HTMLElement | null): void => {
    const root = rootRef.current;
    if (root !== null && button !== null) focusAt.current = Array.from(root.querySelectorAll<HTMLElement>(".ts-chip__remove")).indexOf(button);
    ops.showAgain([{ kind, id: entry.id }]);
    toasts.show({ text: text("forYouNeverCanShow", { name: entry.name }) });
  };
  const group = (kind: NeverShowKind, entries: ReadonlyArray<NamedRef>): ReactNode => (
    <section className="ts-fys-never__group" key={kind}>
      <h3 className="ts-fys-never__head">{r(groupTitleText(kind))}<span className="ts-fys-never__count">{entries.length}</span></h3>
      <div className="ts-fys-never__chips">
        {entries.length === 0 ? <p className="ts-fys-never__none">{r(text("forYouNeverNone"))}</p> : entries.map((e) => (
          <ChipWithFocus
            key={e.id}
            kind={kind}
            entry={e}
            removePin={pins?.remove !== undefined && pins.remove.kind === kind && pins.remove.id === e.id ? "focus" : undefined}
            onRemove={(button) => remove(kind, e, button)}
          />
        ))}
      </div>
    </section>
  );
  return (
    <PaneCrossfade contentKey="content">
    <section ref={rootRef} className={cls} data-component="C-Y31" aria-label={r(text("forYouNeverShow"))} tabIndex={-1}>
      <p className="ts-fys-never__intro">{r(text("forYouNeverIntro"))}</p>
      {neverGroups(view.list).map((g) => group(g.kind, g.entries))}
    </section>
    </PaneCrossfade>
  );
}

/** A chip whose x hands its own element to the removal (to remember where the focus was). */
function ChipWithFocus(props: Omit<NeverEntryChipProps, "onRemove"> & { readonly onRemove: (button: HTMLElement | null) => void }): React.ReactElement {
  const { onRemove, ...rest } = props;
  const wrap = React.useRef<HTMLSpanElement | null>(null);
  return (
    <span ref={wrap} className="ts-fyn-chipwrap">
      <NeverEntryChip {...rest} onRemove={() => onRemove(wrap.current !== null ? wrap.current.querySelector<HTMLElement>(".ts-chip__remove") : null)} />
    </span>
  );
}

export interface NeverShowPageProps extends Omit<NeverShowPageViewProps, "view" | "ops" | "pins"> {
  /** The built feedback (createForYouFeedback of src/foryou/feedback.ts). */
  readonly feedback: Pick<ForYouFeedback, "showAgain" | "neverShowView" | "subscribeNeverShow">;
}

/** The connected page: follows the Never show list and draws it. */
export function NeverShowPage(props: NeverShowPageProps): React.ReactElement {
  const { feedback, ...rest } = props;
  const view = useNeverShowView(feedback);
  return <NeverShowPageView {...rest} view={view} ops={feedback} />;
}

/** The Never show list as last published, following changes (a change between the first render and the subscription is not lost). */
export function useNeverShowView(feedback: Pick<ForYouFeedback, "neverShowView" | "subscribeNeverShow">): NeverShowView {
  const [view, setView] = React.useState<NeverShowView>(() => feedback.neverShowView());
  React.useEffect(() => {
    setView(feedback.neverShowView());
    return feedback.subscribeNeverShow((v) => setView(v));
  }, [feedback]);
  return view;
}
