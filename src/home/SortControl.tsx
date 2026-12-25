/**
 * Home chip sort (decision page ref/home-chip-sort.html, owner 2026-11-17, picks Q1 A, Q2 C, Q3 A, Q4 A, Q5 B):
 * the Sort chip at the right end of Home's chip bar (it stays in view while the chips scroll behind it) and its window.
 * Label "Sort" with an icon from 600 px of window width, the icon alone below; a small dot on it while the chip's sort is not
 * the row's own (Q4 A). The window, same shape as the Reels Sort window: one order row that flips the direction (not for
 * Random), one row per sort with a tick (the short list of the kind), "More sorts" (the full Browse list of the kind, A to Z,
 * with a Back arrow), and "Reset to default" while the sort is not the row's own (Q3 A: nothing is written to Stash).
 * A pick closes the window; the flip row keeps it open. The control only draws and calls back: the pick, the settle (one
 * read per press burst) and the memory per chip are the controller's (controller.ts setSort, sortMemory.ts). Not shown on
 * For you (it has its own style window). Styles: src/ui/home/hm-sort.css.
 */
import * as React from "react";
import type { OverlayHistory } from "../shell/api";
import type { Text } from "../ui/props";
import type { BrowseKind } from "./api";
import { AnchoredWindow } from "../ui/AnchoredWindow";
import { Chip } from "../ui/Chip";
import { WindowDivider, WindowRow } from "../ui/WindowRow";
import { resolveText, text, webText } from "../ui/text";
import type { HomeSortDef, HomeSortPick } from "./sortCatalog";
import { FOR_YOU_SORT_KEY } from "./foryouSort";
import { fullSortsOf, orderClassOf, shortSortsOf, sortDefOf, startDirectionOf } from "./sortCatalog";

export interface HomeSortControlProps {
  readonly kind: BrowseKind;
  /** The pick the control shows: the chip's own pick, else its row's stored sort. */
  readonly pick: HomeSortPick;
  /** True while the shown sort is not the row's own (the dot, "Reset to default"). */
  readonly changed: boolean;
  readonly overlays?: OverlayHistory;
  readonly onPick: (pick: HomeSortPick) => void;
  /** Reset to default. */
  readonly onReset: () => void;
  /** The search results page (the app's Sort pill, search_kind_list.dart): the chip names the pick ("Newest") instead of "Sort", and keeps its words at every width. */
  readonly chipText?: Text;
  /** Home (D257): the last row of the window, "Customize rows", opens the Customize rows sheet. Not given on the search page. */
  readonly onCustomize?: () => void;
  /** The row allows the For you sort (foryouSort.ts allowsForYouSort): the first row of the window, above the kind's sorts. */
  readonly allowsForYou?: boolean;
}

/** The order row's text: text sorts A to Z, dates Oldest or Newest first, lengths Shortest or Longest first, the rest Lowest or Highest first. */
export function orderTextOf(key: string, direction: "asc" | "desc"): Text | null {
  const asc = direction === "asc";
  switch (orderClassOf(key)) {
    case "random": return null;
    case "text": return asc ? webText("webHomeSortAz") : webText("webHomeSortZa");
    case "date": return asc ? text("reelsSortOldestFirst") : text("reelsSortNewestFirst");
    case "length": return asc ? text("reelsSortShortestFirst") : text("reelsSortLongestFirst");
    default: return asc ? text("reelsSortLowestFirst") : text("reelsSortHighestFirst");
  }
}

/** A sort's name (a strings key held as plain data) as a Text. */
function nameOf(def: HomeSortDef): Text {
  return (text as unknown as (k: string) => Text)(def.label);
}

const WIDE_QUERY = "(min-width: 600px)";

/** True from 600 px of window width (the label shows); the icon alone below. */
function useWide(): boolean {
  const query = (): boolean => {
    try {
      return window.matchMedia(WIDE_QUERY).matches;
    } catch {
      return true;
    }
  };
  const [wide, setWide] = React.useState(query);
  React.useEffect(() => {
    let mq: MediaQueryList;
    try {
      mq = window.matchMedia(WIDE_QUERY);
    } catch {
      return undefined;
    }
    const on = (): void => setWide(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return wide;
}

export function HomeSortControl(props: HomeSortControlProps): React.ReactElement {
  const { kind, pick, changed, overlays, onPick, onReset, chipText, onCustomize, allowsForYou } = props;
  const wide = useWide();
  const [anchor, setAnchor] = React.useState<HTMLElement | null>(null);
  const [open, setOpen] = React.useState(false);
  const [page, setPage] = React.useState<"short" | "full">("short");

  // A chip of another kind (or another chip) never keeps the window open.
  React.useEffect(() => { setOpen(false); setPage("short"); }, [kind]);

  const label = text("browseSortSheetTitle");
  const close = (): void => { setOpen(false); setPage("short"); };
  const toggle = (): void => {
    if (open) { close(); return; }
    setPage("short");
    setOpen(true);
  };
  const focusReturn = anchor === null ? null : anchor.querySelector<HTMLElement>("button");

  const chosen = sortDefOf(kind, pick.key);
  const order = orderTextOf(pick.key, pick.direction);
  const rows: ReadonlyArray<HomeSortDef> = React.useMemo(() => {
    if (page === "short") return shortSortsOf(kind);
    const named = fullSortsOf(kind).map((d) => ({ d, name: resolveText(nameOf(d)) }));
    named.sort((a, b) => (a.name.toLowerCase() < b.name.toLowerCase() ? -1 : a.name.toLowerCase() > b.name.toLowerCase() ? 1 : 0));
    return named.map((x) => x.d);
  }, [kind, page]);

  // A sort picked from the list starts in its own direction (text and Random ascending, the rest descending); picking the chosen sort again keeps its direction.
  const choose = (def: HomeSortDef): void => {
    onPick({ key: def.key, direction: def.key === chosen.key ? pick.direction : startDirectionOf(def) });
    close();
  };

  return (
    <span className="ts-home-sort" ref={setAnchor}>
      <Chip componentId="C-H10" icon="sort" label={chipText ?? label} ariaLabel={chipText ?? label} iconOnly={chipText === undefined && !wide} onPress={toggle} />
      {changed ? <span className="ts-home-sort__dot" aria-hidden="true" data-testid="home-sort-dot" /> : null}
      <AnchoredWindow componentId="C-H10" open={open} anchor={anchor} align="end" variant="menu" overlays={overlays}
        ariaLabel={label} title={page === "full" ? label : undefined}
        back={page === "full" ? { label: text("reelsFilterBack"), onPress: () => setPage("short") } : null}
        focusReturn={focusReturn} onDismiss={close}>
        {allowsForYou === true ? (
          <>
            <WindowRow kind="choice" text={text("forYouLabel")} selected={chosen.key === FOR_YOU_SORT_KEY}
              onPress={() => { onPick({ key: FOR_YOU_SORT_KEY, direction: "desc" }); close(); }} />
            <WindowDivider />
          </>
        ) : null}
        {order !== null ? (
          <>
            <WindowRow kind="menu" icon="swap-vert" text={order} onPress={() => onPick({ key: pick.key, direction: pick.direction === "asc" ? "desc" : "asc" })} />
            <WindowDivider />
          </>
        ) : null}
        {rows.map((def) => (
          <WindowRow key={def.key} kind="choice" text={nameOf(def)} selected={def.key === chosen.key} onPress={() => choose(def)} />
        ))}
        {page === "short" ? (
          <>
            <WindowDivider />
            <WindowRow kind="nav" text={webText("webHomeSortMore")} onPress={() => setPage("full")} />
          </>
        ) : null}
        {changed ? (
          <>
            <WindowDivider />
            <WindowRow kind="menu" icon="restart" text={text("browseSortResetDefault")} onPress={() => { onReset(); close(); }} />
          </>
        ) : null}
        {onCustomize !== undefined ? (
          <>
            <WindowDivider />
            <WindowRow kind="menu" icon="tune" text={text("homeCustomizeButton")} onPress={() => { close(); onCustomize(); }} />
          </>
        ) : null}
      </AnchoredWindow>
    </span>
  );
}
