// SO-22 to SO-26, SO-28, SO-29 (piece 4): Stash's queue in the Home player page. The queue is Stash's own: the list a scene was opened from, carried in
// the address (qfp, qsort, qs, ...). The plugin does not decode it: Stash's ScenePage already reads it and hands the result as props (F4: queueScenes,
// queueStart, queueHasMoreScenes, the move callbacks, continuePlaylist). The takeover (Takeover.tsx, Page) calls `useStashQueue(stash, taken)` on every
// draw; this module keeps the latest props and fills the page's `queue` seam (seams.ts) with functions that read them. Moves are Stash's own calls
// (onQueueSceneClicked / onQueueNext / onQueuePrevious), so the address stays Stash's queue address and Stash loads further pages itself.
// Pure helpers first (no React, no module state), then the module state and the seam.
import * as React from "react";
import type { SceneCardFields } from "../core/contract";
import { ok } from "../core/errors";
import type { Result } from "../core/api";
import { idsUpNextSource, readSceneIds } from "../watch/listIds";
import { QueueBlock, queueCardOf } from "../watch/QueueBlock";
import { notifyExcludeChanged, notifyQueueMove } from "../watch/upNextFeed";
import { watchServices } from "../watch/services";
import { stashHref } from "../home/itemOpen";
import { fillSeams } from "./seams";
import type { QueueSeam } from "./seams";

/** SO-22: how many queue scenes the block shows. */
export const QUEUE_SHOWN = 2;
/** Stash's queue page size (SceneQueue.fromListFilterModel: itemsPerPage = 40); the page a scene is on is floor((index + start - 1) / 40) + 1. */
export const QUEUE_PAGE_SIZE = 40;

/** What this module needs of a queued scene (Stash's QueuedScene). */
export interface QueuedSceneLike { readonly id: string; readonly files?: ReadonlyArray<unknown> | null }

/** What this module needs of Stash's ScenePage props (all optional: a Stash version without one of them simply has no queue). */
export interface StashQueueProps {
  readonly scene?: { readonly id?: string | number } | null;
  readonly queueScenes?: ReadonlyArray<QueuedSceneLike> | null;
  /** 1-based position of queueScenes[0] in the whole list. */
  readonly queueStart?: number;
  readonly queueHasMoreScenes?: boolean;
  readonly onQueueNext?: () => void;
  readonly onQueuePrevious?: () => void;
  readonly onQueueMoreScenes?: () => unknown;
  readonly onQueueSceneClicked?: (sceneId: string) => void;
  readonly continuePlaylist?: boolean;
  readonly setContinuePlaylist?: (value: boolean) => void;
}

/** A scene with a file can play; one with none cannot (SO-29: moves skip it, the block does not show it). */
export function isPlayableQueued(s: QueuedSceneLike): boolean {
  return Array.isArray(s.files) && s.files.length > 0;
}

/** The index of the playing scene in the queue; -1 when the scene is not in it (a hand-edited address: no block, no error). */
export function queueIndexOf(scenes: ReadonlyArray<QueuedSceneLike>, sceneId: string): number {
  for (let i = 0; i < scenes.length; i++) if (String(scenes[i].id) === sceneId) return i;
  return -1;
}

/** The playable queue scenes after the playing one, in list order, at most `n`. */
export function queueAfter(scenes: ReadonlyArray<QueuedSceneLike>, sceneId: string, n: number): QueuedSceneLike[] {
  const at = queueIndexOf(scenes, sceneId);
  const out: QueuedSceneLike[] = [];
  if (at < 0) return out;
  for (let i = at + 1; i < scenes.length && out.length < n; i++) if (isPlayableQueued(scenes[i]) && String(scenes[i].id) !== sceneId) out.push(scenes[i]); // never the playing scene again (a repeated id)
  return out;
}

/** The nearest playable queue scene before the playing one; null when none is loaded. */
export function queueBefore(scenes: ReadonlyArray<QueuedSceneLike>, sceneId: string): QueuedSceneLike | null {
  const at = queueIndexOf(scenes, sceneId);
  for (let i = at - 1; i >= 0; i--) if (isPlayableQueued(scenes[i])) return scenes[i];
  return null;
}

/** SO-24: the search part of the link of a queue card (new tab): the current address's pairs byte for byte, without `t` (the card starts at the start),
 *  and, for a filtered queue (`qfp` present), `qfp` set to the page the scene is on. A selection (`qs`) has no page. */
export function queueLinkSearch(search: string, page: number | null): string {
  const raw = search.startsWith("?") ? search.slice(1) : search;
  const out: string[] = [];
  for (const pair of raw === "" ? [] : raw.split("&")) {
    const eq = pair.indexOf("=");
    const name = eq < 0 ? pair : pair.slice(0, eq);
    let decoded = name;
    try { decoded = decodeURIComponent(name.replace(/\+/g, " ")); } catch { /* an undecodable name is none of ours */ }
    if (decoded === "t") continue;
    if (decoded === "qfp" && page !== null) { out.push("qfp=" + String(page)); continue; }
    out.push(pair);
  }
  return out.length === 0 ? "" : "?" + out.join("&");
}

/** The page of the queue scene `sceneId` (Stash's getScenePage); null when it is not loaded. */
export function queuePageOf(scenes: ReadonlyArray<QueuedSceneLike>, start: number, sceneId: string): number | null {
  const i = queueIndexOf(scenes, sceneId);
  return i < 0 ? null : Math.floor((i + (start >= 1 ? start : 1) - 1) / QUEUE_PAGE_SIZE) + 1;
}

// ---------------------------------------------------------------------------------------------------------------------
// Module state: Stash's latest props for the taken-over scene
// ---------------------------------------------------------------------------------------------------------------------

let cur: StashQueueProps | null = null;
let curId = "";
let lastExcludeKey = "";

function sceneIdOfProps(p: StashQueueProps): string {
  const id = p.scene?.id;
  return id === undefined || id === null ? "" : String(id);
}

/** Scenes deleted from the watch page: Stash's queue props still list them until it reloads, so they are skipped here. */
const gone = new Set<string>();
/** A scene was deleted: the queue's Next and Previous never go to it. */
export function forgetQueueScene(id: string): void { gone.add(id); notifyExcludeChanged(); }
/** True for a video deleted from the watch page. */
export function sceneGone(id: string): boolean { return gone.has(id); }

function scenes(): ReadonlyArray<QueuedSceneLike> {
  const all = cur !== null && Array.isArray(cur.queueScenes) ? cur.queueScenes : [];
  return gone.size === 0 ? all : all.filter((s) => !gone.has(String(s.id)) || String(s.id) === curId);
}

function blockScenes(): QueuedSceneLike[] {
  return cur === null ? [] : queueAfter(scenes(), curId, QUEUE_SHOWN);
}

function inQueue(): boolean {
  return cur !== null && queueIndexOf(scenes(), curId) >= 0;
}

// ---- Play all (D260): the list Stash's Play was pressed on ----

/** A list: the variables of the list query that was on screen at the press (as JSON), and its playable ids once read. Play is Stash's button or its
 *  menu's Play (src/shell/boot.ts records them); Play random, a selection and a card's link are not a list. The list lives in the history entry
 *  (reload, Back, Forward, Stash's moves) and in the links of its cards (`tsl`, for a new tab). Stash's own queue is not used: it is read by page
 *  number from the address, which leaves out a detail page's filter, and it moves under a list sorted by watch state. */
interface PlayList { readonly v: string; /** The name of the page Play was pressed on; "" when it has none. */ readonly title: string; ids?: ReadonlyArray<string>; reading?: Promise<Result<ReadonlyArray<string>>> }
let list: PlayList | null = null;
let listFor = "";
function listed(): boolean { return list !== null; }

interface ListState { readonly toastyName?: string; readonly toastyVars?: unknown; readonly toastyIds?: ReadonlyArray<string> }

/** The name in a browser title of Stash ("Name | Studios | Stash", "Scenes | Stash"); "" when it has none. */
function nameOfTitle(title: string): string {
  const parts = title.split(" | ");
  return parts.length < 2 ? "" : parts.slice(0, parts.length > 2 ? -2 : -1).join(" | ");
}

/** The list of the scene just reached. */
function listOf(search: string, action: string, state: unknown, press: { readonly v: unknown; readonly title?: string; readonly to?: string } | undefined): PlayList | null {
  const kept = state as ListState | null | undefined;
  if (typeof kept?.toastyVars === "string") return { v: kept.toastyVars, title: kept.toastyName ?? "", ids: kept.toastyIds };
  const q = new URLSearchParams(search);
  const linked = q.get("tsl");
  if (linked !== null) return { v: linked, title: q.get("tsn") ?? "" };
  if (action === "PUSH") return press !== undefined && (press.to === undefined || press.to === search) && !q.has("qs") ? { v: JSON.stringify(press.v), title: nameOfTitle(press.title ?? "") } : null;
  return action === "REPLACE" ? list : null; // Stash's own move replaces the entry
}

/** The list's ids, read once (a failed read is read again on the next call). */
function idsOf(l: PlayList): Promise<Result<ReadonlyArray<string>>> {
  if (l.ids !== undefined) return Promise.resolve(ok(l.ids));
  l.reading ??= Promise.resolve().then(() => {
    const vars = JSON.parse(l.v) as { filter?: object; scene_filter?: unknown };
    return readSceneIds(watchServices().services.gql, vars.filter, vars.scene_filter);
  }).then((r) => {
    l.reading = undefined;
    if (r.ok) { l.ids = r.value; stampEntry(); }
    return r;
  });
  return l.reading;
}

function stampEntry(): void {
  try {
    if (list === null) return;
    const h = (window.history.state ?? {}) as { state?: ListState };
    if (h.state?.toastyVars === list.v && h.state.toastyIds?.length === list.ids?.length) return;
    window.history.replaceState({ ...h, state: { ...h.state, toastyVars: list.v, toastyName: list.title, toastyIds: list.ids } }, "");
  } catch { /* the entry stays without the list */ }
}

/** Called by the takeover's page on every draw, before the page reads where the video starts. A press is for the next scene reached, taken or not. */
export function useStashList(location: { readonly search: string; readonly state?: unknown }, action: string, id: string, taken: boolean): boolean {
  if (id !== "" && listFor !== id) {
    listFor = id;
    const w = window as unknown as { __toastyPlayed?: { v: unknown; title?: string; to?: string } };
    list = listOf(location.search, action, location.state, w.__toastyPlayed);
    w.__toastyPlayed = undefined;
    if (list !== null) void idsOf(list); // read at once, before playing changes anything
  }
  React.useEffect(() => { if (taken) stampEntry(); });
  React.useEffect(() => () => { listFor = ""; }, []);
  return taken && list !== null;
}

/** The list's video before the playing one (Previous, when this visit played none). */
function listBefore(): string | null {
  const ids = (list?.ids ?? []).filter((s) => !gone.has(s));
  const at = ids.indexOf(curId);
  return at > 0 ? ids[at - 1] : null;
}

/** Tests only: forget the props. */
export function resetQueueForTests(): void {
  cur = null; curId = ""; lastExcludeKey = ""; list = null; listFor = "";
}

function hrefOfQueueScene(sceneId: string): string {
  let search = "";
  try { search = window.location.search; } catch { /* no window */ }
  const p = cur;
  const page = p !== null && Array.isArray(p.queueScenes) ? queuePageOf(p.queueScenes, typeof p.queueStart === "number" ? p.queueStart : 1, sceneId) : null;
  return stashHref("scene", sceneId) + queueLinkSearch(search, page);
}

function moveTo(sceneId: string): void {
  if (cur !== null && cur.onQueueSceneClicked !== undefined) { notifyQueueMove(sceneId); cur.onQueueSceneClicked(sceneId); }
}

const seam: QueueSeam = {
  block({ sceneId }) {
    const ids = listed() ? [] : blockScenes().map((s) => String(s.id)); // Play all: the list itself is Up next, no block
    if (ids.length === 0) return null;
    return React.createElement(QueueBlock, { sceneId, ids, hrefOf: hrefOfQueueScene, onPick: moveTo });
  },
  /** SO-23: the first block scene while there is one; at the end of the loaded part, Stash's own move (it loads the next page). */
  next() {
    const p = cur;
    if (p === null || listed() || !inQueue()) return false;
    const target = blockScenes()[0];
    if (target !== undefined && p.onQueueSceneClicked !== undefined) { notifyQueueMove(String(target.id)); p.onQueueSceneClicked(String(target.id)); return true; }
    if (p.queueHasMoreScenes === true && p.onQueueNext !== undefined) { notifyQueueMove(null); p.onQueueNext(); return true; }
    return false;
  },
  /** SO-25: the queue's previous scene (the page asks only when this visit played none before). */
  previous() {
    const p = cur;
    if (listed()) {
      const to = listBefore();
      if (to === null) return false;
      moveTo(to);
      return true;
    }
    if (p === null || !inQueue()) return false;
    const before = queueBefore(scenes(), curId);
    if (before !== null && p.onQueueSceneClicked !== undefined) { notifyQueueMove(String(before.id)); p.onQueueSceneClicked(String(before.id)); return true; }
    // nothing earlier is loaded: Stash's own move loads the page before (only at the very start of what is loaded)
    if (queueIndexOf(scenes(), curId) === 0 && typeof p.queueStart === "number" && p.queueStart > 1 && p.onQueuePrevious !== undefined) { notifyQueueMove(null); p.onQueuePrevious(); return true; }
    return false;
  },
  hasNext() {
    return !listed() && cur !== null && inQueue() && (blockScenes().length > 0 || cur.queueHasMoreScenes === true);
  },
  hasPrevious() {
    if (listed()) return listBefore() !== null;
    return cur !== null && inQueue() && (queueBefore(scenes(), curId) !== null || (queueIndexOf(scenes(), curId) === 0 && typeof cur.queueStart === "number" && cur.queueStart > 1));
  },
  nextCard(): SceneCardFields | null {
    const first = listed() ? undefined : blockScenes()[0];
    return first === undefined ? null : queueCardOf(String(first.id));
  },
  excludeIds() {
    return listed() ? [] : blockScenes().map((s) => String(s.id));
  },
  listed,
  listSource() {
    const l = list;
    return l === null ? null : idsUpNextSource(() => idsOf(l));
  },
  listRead() {
    const l = list;
    return l === null ? null : () => idsOf(l);
  },
  listName: () => list?.title ?? "",
  pick: moveTo,
  hrefOf: (sceneId) => stashHref("scene", sceneId) + "?tsl=" + encodeURIComponent(list?.v ?? "") + (list?.title ? "&tsn=" + encodeURIComponent(list.title) : "") + "&autoplay=true&continue=true",
};

/** SO-26: one switch. The Home player's Autoplay choice sets Stash's "continue" state (when the page mounts and whenever it changes); a change of
 *  Stash's "Continue" box sets the Autoplay choice. Each user action is one write: a value that already holds is never written again. */
function useContinueSync(p: StashQueueProps | null): void {
  const cont = p === null ? undefined : p.continuePlaylist;
  const active = p !== null;
  const armed = React.useRef(false);
  const setRef = React.useRef<((v: boolean) => void) | undefined>(undefined);
  setRef.current = p === null ? undefined : p.setContinuePlaylist;
  React.useEffect(() => {
    if (!active) return undefined;
    armed.current = false;
    const a = watchServices().autoplay;
    const push = (v: boolean): void => {
      const now = cur === null ? undefined : cur.continuePlaylist;
      if (setRef.current !== undefined && now !== v) setRef.current(v);
    };
    push(a.get());
    return a.subscribe(push);
  }, [active]);
  React.useEffect(() => {
    if (!active || cont === undefined) return;
    const a = watchServices().autoplay;
    if (cont === a.get()) { armed.current = true; return; } // Stash's state has followed the Home player's choice
    if (!armed.current) return; // the first sync has not landed yet: this value is the old one, not a click
    a.set(cont); // the user ticked Stash's box
  }, [active, cont]);
}

/** Called by the takeover's page on every draw (src/sceneopen/Takeover.tsx): `taken` is true while the Home player's page is what shows this scene.
 *  The props are kept in module state in the render phase, so the page's own draw (a child) reads this draw's queue. */
export function useStashQueue(stash: unknown, taken: boolean): void {
  const p = taken && stash !== null && typeof stash === "object" ? (stash as StashQueueProps) : null;
  cur = p;
  curId = p === null ? "" : sceneIdOfProps(p);
  const mine = React.useRef<StashQueueProps | null>(null);
  mine.current = p;
  useContinueSync(p);
  // The block's scenes are never repeated among the suggestions (SO-29): the feeds are told when the set changes.
  React.useEffect(() => {
    const key = blockScenes().map((s) => String(s.id)).join(",");
    if (key !== lastExcludeKey) { lastExcludeKey = key; notifyExcludeChanged(); }
  });
  // The block needs the scenes after the playing one: when fewer than QUEUE_SHOWN are loaded and Stash has more, ask it for the next page (its own read).
  const loaded = p !== null && Array.isArray(p.queueScenes) ? p.queueScenes.length : 0;
  const asked = React.useRef(-1);
  React.useEffect(() => {
    if (p === null || !inQueue() || p.queueHasMoreScenes !== true || p.onQueueMoreScenes === undefined) return;
    if (blockScenes().length >= QUEUE_SHOWN || asked.current === loaded) return;
    asked.current = loaded;
    try { void p.onQueueMoreScenes(); } catch { /* the block stays shorter */ }
  });
  // Leaving: forget the props (unless a newer draw of another instance already set its own).
  React.useEffect(() => () => {
    if (cur === mine.current) { cur = null; curId = ""; lastExcludeKey = ""; notifyExcludeChanged(); }
  }, []);
}

fillSeams({ queue: seam });
