// REFINE-A 1 (G-HOME-007): the chip choice goes into the browser history the way the app's Back works (a tab stack): each chip pressed is one
// history entry carrying the chip in the entry's state; Back returns to the previous chip and only after the first chip leaves Home.
// The chip the page was opened on is the entry that has no chip in its state: Back to it selects the chip Home started with (this mount).
// Nothing is written to the address (the stored last chip keeps working as before), and a press of the chosen chip again (to the top / refresh)
// is not a choice, so no entry. The Home-again event, the list restore and the overlay history marker (core/history.ts) are not touched: an entry
// is pushed with the same path and query, so they see the same address.
import * as React from "react";
import type { History } from "history";

const KEY = "tsChip";

/** The chip id an entry's state carries, or null. */
export function chipOfState(state: unknown): string | null {
  if (state !== null && typeof state === "object") {
    const v = (state as Record<string, unknown>)[KEY];
    if (typeof v === "string" && v !== "") return v;
  }
  return null;
}

/** Returns `choose(id)`: the chip bar's press (selects the chip and adds one history entry). Back / Forward onto an entry selects its chip. */
export function useChipHistory(router: History, selected: string, select: (id: string) => void): (id: string) => void {
  const start = React.useRef(selected); // the chip Home started with (the entry opened without a chip in its state)
  const selectedRef = React.useRef(selected);
  selectedRef.current = selected;
  const selectRef = React.useRef(select);
  selectRef.current = select;
  React.useEffect(() => {
    const here = router.location.pathname;
    return router.listen((loc, action) => {
      if (action !== "POP" || loc.pathname !== here) return; // only a move between entries of this Home
      const id = chipOfState(loc.state) ?? start.current;
      if (id !== selectedRef.current) selectRef.current(id);
    });
  }, [router]);
  return React.useCallback((id: string): void => {
    if (id === selectedRef.current) return;
    const before = selectedRef.current;
    selectRef.current(id);
    const loc = router.location;
    // The entry being left names its own chip first (the address and everything else of it unchanged): `start` is only this mount's chip, which after a visit to
    // another screen and back is the STORED chip, so an entry with no chip in its state would otherwise select the wrong one on Back (REFINE-D A).
    if (chipOfState(loc.state) === null) router.replace({ pathname: loc.pathname, search: loc.search, hash: loc.hash, state: { ...(typeof loc.state === "object" && loc.state !== null ? loc.state : {}), [KEY]: before } });
    router.push({ pathname: loc.pathname, search: loc.search, hash: loc.hash, state: { ...(typeof loc.state === "object" && loc.state !== null ? loc.state : {}), [KEY]: id } });
  }, [router]);
}
