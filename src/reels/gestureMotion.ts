/** RL-07: the one place the gesture feedback reads the reduced-motion setting (the app's StashMotion.reduced). */
export function reducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
