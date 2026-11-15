/**
 * RL-01 effects.ts: effect equality (interface: src/reels/types.ts `reelsEffectEquals`; app: reels_effects.dart
 * 10-37, `==` = same class and deep-equal props). The effect union itself is data, declared in types.ts.
 *
 * Deep equality here: same `type`, then every field compared structurally (arrays by element in order, plain objects
 * by key set, Sets by members, numbers with Object.is except that 0 equals -0). Pure; imports only types.
 */

import type { ReelsEffect } from "./types";

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a === "number" && typeof b === "number") return Number.isNaN(a) && Number.isNaN(b);
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  if (a instanceof Set || b instanceof Set) {
    if (!(a instanceof Set) || !(b instanceof Set) || a.size !== b.size) return false;
    for (const v of a) {
      if (!b.has(v)) return false;
    }
    return true;
  }
  const ka = Object.keys(a as Record<string, unknown>);
  const kb = Object.keys(b as Record<string, unknown>);
  if (ka.length !== kb.length) return false;
  for (const k of ka) {
    if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
    if (!deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) return false;
  }
  return true;
}

/** reels_effects.dart ==: same type and deep-equal props (tests compare effect lists). */
export function reelsEffectEquals(a: ReelsEffect, b: ReelsEffect): boolean {
  return a.type === b.type && deepEqual(a, b);
}

/** Two effect lists are equal element by element, in order (helper for the tests and the scratch replays). */
export function reelsEffectListEquals(a: ReadonlyArray<ReelsEffect>, b: ReadonlyArray<ReelsEffect>): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (!reelsEffectEquals(a[i], b[i])) return false;
  }
  return true;
}
