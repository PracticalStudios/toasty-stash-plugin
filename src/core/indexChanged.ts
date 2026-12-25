/**
 * What the library copy just did, for the open screen: "ready" when the copy turns complete (the first build ended), "changed" when a run
 * (an update at a page open) ended and the counts of scenes and galleries differ from the last quiet read (a Stash scan added or removed
 * videos). The screen then reads its lists again without a reload. Pure over the IndexView stream: no timers, no requests. The first
 * complete status read of a page only sets the baseline; a copy already complete when the page opened never says "ready".
 */
import type { LibraryIndex, Unsubscribe } from "./api";

export type IndexChange = "ready" | "changed";

export function watchIndexChanged(index: LibraryIndex, onChange: (kind: IndexChange) => void): Unsubscribe {
  // A service that cannot be looked at (no view or subscribe) is watched by nobody: no throw, nothing reported.
  if (typeof index.view !== "function" || typeof index.subscribe !== "function") return () => undefined;
  const countsOf = (): number | null => {
    const st = index.view().status;
    return st === null || !st.complete ? null : st.scenes * 1_000_000 + st.galleries;
  };
  /** The last quiet counts of a complete copy; null before one. */
  let base: number | null = index.view().running ? null : countsOf();
  /** The copy was seen NOT complete (a status read said so) and has not been complete since. */
  let building = index.view().status?.complete === false;
  return index.subscribe((view) => {
    if (view.status !== null && !view.status.complete) building = true;
    if (view.running) return;
    const now = countsOf();
    if (now === null) return;
    const kind: IndexChange | null = building ? "ready" : base !== null && now !== base ? "changed" : null;
    building = false;
    base = now;
    if (kind !== null) onChange(kind);
  });
}
