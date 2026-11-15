/** SG-01: the timers the lookup and the panel use, so a test can drive them (the browser's by default). */
export interface Timers {
  set(fn: () => void, ms: number): number;
  clear(id: number): void;
}
export const BROWSER_TIMERS: Timers = {
  set: (fn, ms) => window.setTimeout(fn, ms),
  clear: (id) => window.clearTimeout(id),
};
