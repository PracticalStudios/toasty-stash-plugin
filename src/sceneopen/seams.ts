// Piece 1B: the seams of the Home player page. The page (src/watch/index.tsx) reads them once per page and draws or calls them; each has a
// do-nothing default, so the page is complete without them. Later pieces fill them from their own files (piece 2 the panel, 3 the bridge,
// 4 the queue, 6 the control row's extra) by calling `fillSeams` when their module loads (Takeover.tsx imports them), so none of them edits
// index.tsx. The names and signatures are the contract of the design (SCENE-OPEN-DESIGN section 6).
import type * as React from "react";
import type { Result } from "../core/api";
import type { SceneCardFields } from "../core/contract";
import type { WatchStageHandle } from "../watch/Stage";
import type { UpNextSource } from "../watch/upNextFeed";

/** SO-10 to SO-14 (piece 2): Stash's scene panel beside / under the Home player. */
export interface PanelSeam {
  /** The chip to draw in the action row in place of the plain link (read by the action row in piece 2). Null: the plain link (the door in piece 1). */
  chip(props: { readonly sceneId: string; readonly getPositionSec: () => number | null; readonly onGo: (routerPath: string) => void }): React.ReactElement | null;
  /** The slot's content (drawn under the details, above Up next, by the page; piece 2 moves it beside the video in the wide form). Null: nothing. */
  slot(props: { readonly sceneId: string }): React.ReactNode;
  /** The panel is shown beside the video (the page then draws the whole Up next list under both columns). */
  besideVideo(): boolean;
}

/** SO-22 to SO-26 (piece 4): Stash's queue in the Up next column and in Next / Previous. */
export interface QueueSeam {
  /** The block drawn before the Up next list (the "Queue" heading and its cards). Null: none. */
  block(props: { readonly sceneId: string }): React.ReactNode;
  /** Next / autoplay at the end: true when the queue moved (the page then does nothing more). False: the page's own Up next rule. */
  next(): boolean;
  /** Previous when the visit has no scene before: true when the queue moved. */
  previous(): boolean;
  /** The queue has a next scene (Next is enabled). */
  hasNext(): boolean;
  /** The queue has a previous scene (Previous is enabled). */
  hasPrevious(): boolean;
  /** The first queue card, for Next's tooltip card. Null: the page's own first Up next scene. */
  nextCard(): SceneCardFields | null;
  /** Scene ids Up next must not suggest (read by the feed in piece 4). */
  excludeIds(): ReadonlyArray<string>;
  /** Play all (D260): the queue came from Stash's play button, so Up next is the list itself. Its source; null for every other queue. */
  listed?(): boolean;
  listSource?(): UpNextSource | null;
  /** Play all: a move to a video of the list (Stash's own queue move), and that video's link. */
  /** Play all: every id of the list, and the name of the page it was started on. */
  listRead?(): (() => Promise<Result<ReadonlyArray<string>>>) | null;
  listName?(): string;
  pick?(sceneId: string): void;
  hrefOf?(sceneId: string): string;
}

/** SO-15 to SO-18 (piece 3): the stand-in Stash reads, attached to the stage. */
export interface BridgeSeam {
  /** The stage of a ready scene exists: attach to it. May return the function that detaches again (called when the scene changes or the page goes). */
  attach(handle: WatchStageHandle, scene: { readonly id: string }): (() => void) | void;
  /** SO-18: asked before the page acts on "ended" (autoplay, the queue's next, the end screen). True: an enabled marker loop takes the end (it seeks to its start and plays); the page does nothing. */
  loopHandlesEnd?(): boolean;
}

/** SO-06 (piece 6): one extra entry in the control row (the cast button). Null: none. */
export type ControlRowExtraSeam = () => React.ReactNode;

export interface Seams {
  readonly panel: PanelSeam;
  readonly queue: QueueSeam;
  readonly bridge: BridgeSeam;
  readonly controlRowExtra: ControlRowExtraSeam;
}

export const DEFAULT_SEAMS: Seams = {
  panel: { chip: () => null, slot: () => null, besideVideo: () => false },
  queue: { block: () => null, next: () => false, previous: () => false, hasNext: () => false, hasPrevious: () => false, nextCard: () => null, excludeIds: () => [] },
  bridge: { attach: () => undefined, loopHandlesEnd: () => false },
  controlRowExtra: () => null,
};

let current: Seams = DEFAULT_SEAMS;

/** A later piece fills its seam (or several). A seam given again replaces the earlier one. */
export function fillSeams(part: Partial<Seams>): void {
  current = { ...current, ...part };
}

/** The seams as filled now (the object is replaced by `fillSeams`, so a page that holds one keeps a consistent set). */
export function currentSeams(): Seams {
  return current;
}

/** Tests only: back to the do-nothing seams. */
export function resetSeamsForTests(): void {
  current = DEFAULT_SEAMS;
}
