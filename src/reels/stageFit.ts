// Reels: the stage's measures (design REELS-STAGE-DESIGN-3.md, "The stage's measures" and decisions 5b, 5d, 7a). Pure: no DOM, no state.
// The stage is the part of the window that belongs to Reels (under the top bar, beside the navigation): SW x SH. In the desktop form the
// room the video may use is RW = SW - 108 (24 + room + 12 + 48 + 24) by RH = SH - 16 - foot zone; the column stands at the stage's end
// edge; the details panel opens on the column's inner side (room, 12, panel, 12, column, 24) and either pushes the room or covers it.
// The CSS (src/ui/reels-desktop/rl-04.css) computes the same numbers from the stage's own size; these functions are what the screen
// reads to choose the form and to know whether the panel pushes.

/** The window width from which the desktop form exists (the shell has no side navigation under it). */
export const REELS_DESKTOP_MIN_PX = 792;
/** The room's least height in the desktop form: the column's ten buttons (Full screen joined the list group, owner 2026-11-17; Save joined the
 *  reel group, P5c), compressed to their smallest (40 px, 4 px between all of them: 10 x 40 + 9 x 4 = 436), still fit. Owner ruling (fix round 1
 *  of the Reels stage): the column never loses a button at 792 px wide or more; design 7a's 440 px was the eight-button column at full size
 *  (8 x 48 + 7 x 8), now 552 px (10 x 48 + 9 x 8). Below 436 px the phone form takes over. (Owner bug 2026-11-22: with nine-button numbers the
 *  Next disc overlapped the Fill disc under RH = 600 px.) */
export const REELS_ROOM_MIN_H_PX = 436;
/** The compression's smallest gap (px) and smallest button (px). */
export const REELS_COLUMN_GAP_MIN_PX = 4;
export const REELS_COLUMN_BUTTON_MIN_PX = 40;
/** Wall above the room, at the room's sides, between the room and the column, the column's width. */
export const REELS_ROOM_TOP_PX = 16;
export const REELS_ROOM_SIDE_PX = 24;
export const REELS_ROOM_GAP_PX = 12;
export const REELS_COLUMN_PX = 48;
/** The foot zone's fixed part: an 8 px gap above and 8 px below the foot line (the line itself is one line of the small label). */
export const REELS_FOOT_PAD_PX = 16;
/** The panel's width limits (the app's side panel is at most 420 dp, reels_sheets.dart; the floor is the design's). */
export const REELS_PANEL_MIN_PX = 320;
export const REELS_PANEL_MAX_PX = 420;
/** The panel pushes while the room keeps at least this width (the app's phone width). */
export const REELS_PUSH_ROOM_MIN_PX = 360;

/** The room's width with the panel closed: SW less 24 + 12 + 48 + 24. */
export function reelsRoomWidth(stageW: number): number {
  return stageW - (REELS_ROOM_SIDE_PX + REELS_ROOM_GAP_PX + REELS_COLUMN_PX + REELS_ROOM_SIDE_PX);
}

/** The room's height: SH less the wall above (16) and the foot zone. `footLinePx`: the foot line's height (16 at 100 % text, 32 at 200 %). */
export function reelsRoomHeight(stageH: number, footLinePx: number): number {
  return stageH - REELS_ROOM_TOP_PX - (footLinePx + REELS_FOOT_PAD_PX);
}

/** The panel's width: clamp(320, 34 % of (SW - 48), 420). */
export function reelsPanelWidth(stageW: number): number {
  return Math.max(REELS_PANEL_MIN_PX, Math.min(0.34 * (stageW - 48), REELS_PANEL_MAX_PX));
}

/** Decision 5d: the panel pushes the room while the room (SW - panel - 120) keeps at least 360 px; otherwise it covers. */
export function reelsPanelPushes(stageW: number): boolean {
  return stageW - reelsPanelWidth(stageW) - (REELS_ROOM_SIDE_PX * 2 + REELS_ROOM_GAP_PX * 2 + REELS_COLUMN_PX) >= REELS_PUSH_ROOM_MIN_PX;
}

/** The room's width with the panel open and pushing (the room's end edge moves 12 px before the panel). */
export function reelsRoomWidthWithPanel(stageW: number): number {
  return reelsRoomWidth(stageW) - (reelsPanelWidth(stageW) + REELS_ROOM_GAP_PX);
}

/** The column's button size and the gap between two buttons for a room (= column) of `columnH` px, the numbers rl-04b.css computes with calc():
 *  the ten buttons need 10 b + 9 g (seven gaps inside the three groups and two between them). From 552 px: b = 48, g = 8. Below, first the gaps
 *  shrink (g = (RH - 480) / 9, to 4 px at RH = 516), then the buttons (b = (RH - 36) / 10, to 40 px at RH = 436). Never off the numbers below 436. */
export function reelsColumnMetrics(columnH: number): { readonly button: number; readonly gap: number } {
  const gap = Math.min(8, Math.max(REELS_COLUMN_GAP_MIN_PX, (columnH - 480) / 9));
  const button = Math.min(48, Math.max(REELS_COLUMN_BUTTON_MIN_PX, (columnH - 36) / 10));
  return { button, gap };
}

/** Decision 7a (changed by the owner's ruling, see REELS_ROOM_MIN_H_PX): the desktop form when the window is at least 792 px wide and the room is at
 *  least 436 px high; else the phone form. */
export function reelsIsDeskForm(windowW: number, stageH: number, footLinePx: number): boolean {
  return windowW >= REELS_DESKTOP_MIN_PX && reelsRoomHeight(stageH, footLinePx) >= REELS_ROOM_MIN_H_PX;
}

/** Decision 2e (with the Fill button above Sound, amendment A): the first button of the middle group (Previous), measured from the
 *  column's top (the column is RH high): the column's middle (RH / 2 - 52), but never lower than the bottom group (five buttons) allows
 *  (RH - 7 b - 6 g: one gap stays above it) and never higher than packed under the list group's three buttons (3 b + 3 g). The CSS
 *  (`.ts-reel-rail__group--mid` in src/ui/reels-desktop/rl-04b.css) is `max(3b + 3g, min(50% - 52px, 100% - 7b - 6g))` and must stay equal.
 *  Continuous in RH, so a live resize never snaps the buttons. */
export function reelsMiddleGroupTop(columnH: number): number {
  const { button, gap } = reelsColumnMetrics(columnH);
  return Math.max(3 * button + 3 * gap, Math.min(columnH / 2 - 52, columnH - 7 * button - 6 * gap));
}
