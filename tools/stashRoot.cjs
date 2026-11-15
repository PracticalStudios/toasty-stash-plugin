// CommonJS on purpose (the build, the gallery tool and Playwright specs all require it).
// ONE place for Stash's root text size and the rewrite of `rem` lengths that follows from it.
// Read from Stash's own stylesheet (`html{font-size:14px}`, assets/index-*.css), measured 2026-11-13 on Stash v0.31.1.
// No Stash script or setting changes it, so a user's browser font-size preference has no effect on a Stash page.
const STASH_ROOT_PX = 14;
const STASH_ROOT_READ_FROM = "v0.31.1";
// The prototype and the designs are written for the browser default root (16 px).
const DESIGN_ROOT_PX = 16;
const REM_FACTOR = DESIGN_ROOT_PX / STASH_ROOT_PX;

const REM = /(?<![\w.-])(-?(?:\d+\.?\d*|\.\d+))rem(?![\w-])/g;

/** Rounds to 7 decimals and drops trailing zeros ("3.4285714", "8"). */
function fmt(n) {
  return String(parseFloat(n.toFixed(7)));
}

/** Every `<number>rem` length of a stylesheet text multiplied by DESIGN_ROOT_PX / STASH_ROOT_PX. Nothing else changes. */
function scaleRem(css) {
  return css.replace(REM, (_m, n) => fmt(parseFloat(n) * REM_FACTOR) + "rem");
}

/** The rem numbers (floats) of a stylesheet text, in order. */
function remNumbers(css) {
  return [...css.matchAll(REM)].map((m) => parseFloat(m[1]));
}

module.exports = { STASH_ROOT_PX, STASH_ROOT_READ_FROM, DESIGN_ROOT_PX, REM_FACTOR, scaleRem, remNumbers, fmt };
