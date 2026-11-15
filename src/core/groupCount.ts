// A leaf: digit grouping of a count, shared by Home's first-load line and the Feed's build banner. No imports.

/** Digit grouping of a count: 10000 -> "10,000" (the grouping the app's counts show). */
export function groupCount(n: number): string {
  return String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}
