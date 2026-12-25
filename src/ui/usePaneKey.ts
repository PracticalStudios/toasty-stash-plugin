// usePaneKey: the contentKey for a PaneCrossfade whose states can come back within the 150 ms fade (ready, loading, ready).
// Each CHANGE of the state gets its own run number, so a state that returns is a new mount, never the leaving copy of the same name kept
// alive (a list that is read again starts fresh, its saved place and generation read again, as before the crossfade).
import * as React from "react";

export function usePaneKey(state: string): string {
  const run = React.useRef({ state, n: 0 });
  if (run.current.state !== state) run.current = { state, n: run.current.n + 1 };
  return state + "#" + run.current.n;
}
