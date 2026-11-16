/**
 * The first-load line's state function (C-H07 and the plugin's single build indicator; first_load_line.dart, D195), and the
 * progress number of a build. Pure: no timers, no requests, no imports of values. Moved here unchanged from
 * src/home/controller.ts and src/home/api.ts (build status P1; both still re-export it).
 */
import type { BackendErrorCode, IndexStatus, IndexView } from "./api";

/** first_load_line.dart (C-H07), from IndexView. One state; when several hold, the first of this order wins:
 *  building (status.phase "building", or the lease held during a build: true information, also for a Tasks-page build),
 *  queued (buildRun "queued"), notBuilt (index empty, and buildRun is "result" with ok false, "ended_without_result" or
 *  "stopped", or status.build_error_code is set), ready (the 5 s after the copy became complete), hidden.
 *  `failed` is worded from `code` (never from a raw `message` or `build_error`). Automatic building starts again at the
 *  next opening of a screen. */
export type FirstLoadLine = { readonly copyDone: boolean } & (
  | { readonly state: "hidden" }
  | { readonly state: "queued" }
  | { readonly state: "building"; readonly pass: "names" | "scenes" | "galleries" | null; readonly done: number;
      /** library_scenes in the scenes pass, library_galleries in the galleries pass; null in the names pass or before
       *  the count (an indeterminate bar). */
      readonly total: number | null }
  | { readonly state: "ready" }
  | { readonly state: "notBuilt"; readonly reason:
      | { readonly kind: "failed"; readonly code: BackendErrorCode | null }
      | { readonly kind: "ended_without_result" }
      | { readonly kind: "stopped" } });

/**
 * One state from IndexView, in the interface's order (first that holds wins): building, queued, notBuilt, ready,
 * hidden. Rules (first_load_line.dart):
 * - Once the first copy is done for this server the line never shows again (copyDone, D195), except the "ready"
 *   moment that follows a line shown in this page load: previous building, queued or notBuilt, and now done -> ready.
 * - "ready" stays ready while `previous` is ready: the caller (HM-05) shows it about 5 s (D195 Q4 B,
 *   first_load_line.dart:23) through the platform's scheduler, then passes `{ state: "hidden", copyDone: true }` as
 *   the next `previous`; from then on the result is hidden.
 * - building: status.phase "building", or our build job running (buildRun "running"), or the lease held while the
 *   copy is not complete (a build started from Stash's Tasks page is true information too). pass / done from the
 *   status; total = library_scenes in the scenes pass, library_galleries in the galleries pass, else null.
 * - queued: buildRun "queued". notBuilt: the index is empty and buildRun is a failed result (its code),
 *   ended_without_result or stopped, or status.build_error_code is set (that code).
 * - The backend missing (status null, buildRun idle): hidden.
 */
export function firstLoadLineOf(view: IndexView, previous: FirstLoadLine | null): FirstLoadLine {
  const status = view.status;
  const copyDone = view.copyDone || status?.complete === true;
  const shownBefore = previous !== null
    && (previous.state === "building" || previous.state === "queued" || previous.state === "notBuilt");
  if (copyDone) {
    if (shownBefore || previous?.state === "ready") return { copyDone: true, state: "ready" };
    return { copyDone: true, state: "hidden" };
  }
  if (previous?.copyDone === true) return { copyDone: true, state: "hidden" };
  const run = view.buildRun;
  const building = status?.phase === "building" || run.kind === "running"
    || (view.task?.lease_held === true && status !== null && !status.complete);
  if (building) {
    const pass = status?.pass ?? null;
    const total = status === null ? null
      : pass === "scenes" ? status.library_scenes
      : pass === "galleries" ? status.library_galleries
      : null;
    return { copyDone: false, state: "building", pass, done: status?.done ?? 0, total };
  }
  if (run.kind === "queued") return { copyDone: false, state: "queued" };
  const empty = status === null || (status.scenes === 0 && status.galleries === 0);
  if (empty) {
    if (run.kind === "result" && !run.result.ok) {
      return { copyDone: false, state: "notBuilt", reason: { kind: "failed", code: run.result.code } };
    }
    if (run.kind === "ended_without_result") return { copyDone: false, state: "notBuilt", reason: { kind: "ended_without_result" } };
    if (run.kind === "stopped") return { copyDone: false, state: "notBuilt", reason: { kind: "stopped" } };
    if (status !== null && status.build_error_code !== null) {
      return { copyDone: false, state: "notBuilt", reason: { kind: "failed", code: status.build_error_code } };
    }
  }
  return { copyDone: false, state: "hidden" };
}

/** The progress of a build as one number for the whole build (videos and galleries), from IndexStatus.
 *  known: library_scenes (S) and library_galleries (G) are both numbers, S + G > 0 and pass is "scenes" or "galleries".
 *  fraction = pass "scenes" ? min(done, S) / (S + G) : (S + min(done, G)) / (S + G); percent = floor(fraction * 100), at
 *  most 99 (a build that is not finished never shows 100). `done` and `total` are the pass's own count (done clamped to
 *  total) for the count text ("1,344 of 3,000 videos"). Anything else is unknown (names pass, a null total, no status):
 *  `done` and `pass` are given for "1,344 videos so far" (pass null: no count). The never-backward rule (keep the largest
 *  fraction seen while the state stays "building") belongs to the caller. */
export type BuildProgress =
  | { readonly kind: "known"; readonly pass: "scenes" | "galleries"; readonly fraction: number; readonly percent: number;
      readonly done: number; readonly total: number }
  | { readonly kind: "unknown"; readonly pass: "names" | "scenes" | "galleries" | null; readonly done: number };

export function buildProgressOf(status: IndexStatus | null): BuildProgress {
  if (status === null) return { kind: "unknown", pass: null, done: 0 };
  const s = status.library_scenes;
  const g = status.library_galleries;
  const pass = status.pass;
  const done = Number.isFinite(status.done) && status.done > 0 ? status.done : 0;
  if (typeof s === "number" && typeof g === "number" && s + g > 0 && (pass === "scenes" || pass === "galleries")) {
    const total = pass === "scenes" ? s : g;
    const clamped = Math.min(done, total);
    const fraction = (pass === "scenes" ? clamped : s + clamped) / (s + g);
    return { kind: "known", pass, fraction, percent: Math.min(99, Math.floor(((pass === "scenes" ? clamped : s + clamped) * 100) / (s + g))), done: clamped, total };
  }
  return { kind: "unknown", pass, done };
}
