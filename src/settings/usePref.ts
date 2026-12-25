// Reads one catalog value and redraws when it may have changed (a local set, the store's first read, another tab).
import * as React from "react";
import type { PrefDef, SettingsPrefs } from "./prefs";

export function usePref<T>(prefs: SettingsPrefs, d: PrefDef<T>): readonly [T, (v: T) => void] {
  const [, tick] = React.useState(0);
  React.useEffect(() => prefs.subscribe(() => tick((n) => n + 1)), [prefs]);
  const set = React.useCallback((v: T) => prefs.set(d, v), [prefs, d]);
  return [prefs.get(d), set];
}
