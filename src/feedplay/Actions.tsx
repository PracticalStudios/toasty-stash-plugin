// FEED PAGER: the on-video action row (J3, and the pager's Details, More and Chapters). App: lib/features/player/ui/player_action_row.dart
// PlayerActionRow with PlayerActionStyle.onVideo, in the order playerFullscreenOrder: O-count, Chapters (only with markers), Details, Save
// (on hold: not drawn), More, Like. Every action is the same form: a bare white glyph (iconSm) with its label, a media shadow (mediaShadowBlur x 2),
// no fill; the like is the like colour when liked (its label always reads "Like", K4: the liked state is the colour and aria-pressed, as in the app); a 48 dp
// target. It sits at the start of the controls' bottom area (player_stage_controls.dart panel: the row is under the seek bar; here above the controls' row).
// NARROW WINDOW (K6): the app's on-video row is NOT a scroll view: it lays out at its natural width (player_action_row.dart 89-90, 127-129; only the pill row
// scrolls), and the app never meets a window narrower than it. A desktop window can be, so the plugin's own handling: the row scrolls sideways (hidden
// scrollbar) and a fade cue (the one the Feed settings window uses, `has-more`) shows at each cut edge that still has hidden actions; the cue follows the
// scroll position, and keyboard focus scrolls a hidden button into view (the browser's own focus scroll; scroll-padding keeps it clear of the cue).
// The Previous and Next buttons stay in the pager's rail: they are the desktop form of the vertical swipe.
import * as React from "react";
import { LikeButton } from "../ui/LikeButton";
import { Pressable } from "../ui/Pressable";
import { resolveText, text } from "../ui/text";

export interface PagerActionsProps {
  /** The O-count control (src/watch/OCount.tsx), null until the scene is known. */
  readonly oCount: React.ReactNode | null;
  /** The like of the shown video; null when the pager does not know the Feed card yet. */
  readonly like: { readonly liked: boolean; readonly onToggle: () => void } | null;
  /** The scene has markers (D27.3: no Chapters action otherwise). Absent: the three scene actions are not drawn (the scene is still loading). */
  readonly scene?: { readonly hasChapters: boolean; readonly onChapters: () => void; readonly onDetails: () => void; readonly onMore: () => void };
}

function Action(props: { readonly icon: string; readonly label: string; readonly testId: string; readonly onPress: () => void; readonly iconOnly?: boolean }): React.ReactElement {
  return (
    <span className="ts-feedplay__act" data-testid={props.testId + "-slot"}>
      <Pressable className="ts-chip ts-feedplay__chip" labelText={props.label} onPress={props.onPress} attrs={{ "data-testid": props.testId }}>
        <span className={"ts-icon ts-icon--" + props.icon + " ts-chip__icon"} aria-hidden="true" />
        {props.iconOnly === true ? null : <span className="ts-chip__label">{props.label}</span>}
      </Pressable>
    </span>
  );
}

export function PagerActions(props: PagerActionsProps): React.ReactElement | null {
  const { oCount, like, scene } = props;
  const rowRef = React.useRef<HTMLDivElement>(null);
  const shown = !(oCount === null && like === null && scene === undefined);
  const hasScene = scene !== undefined;
  const hasChapters = scene !== undefined && scene.hasChapters;
  // K6: the fade cue at a cut edge. `has-more-start` / `has-more-end` are set when actions are hidden before / after the visible part, and follow the scroll and every
  // size change (window, text size, an action appearing).
  React.useEffect(() => {
    const row = rowRef.current;
    if (row === null) return undefined;
    const update = (): void => {
      // Direction-aware: "start" is the side reading begins from. scrollLeft counts from the start edge: 0 there, positive in LTR, NEGATIVE in RTL (Firefox and
      // Chromium), so its absolute value is the distance scrolled away from the start in both directions.
      const max = row.scrollWidth - row.clientWidth;
      const away = Math.abs(row.scrollLeft);
      row.classList.toggle("has-more-start", max > 1 && away > 1);
      row.classList.toggle("has-more-end", max > 1 && away < max - 1);
    };
    update();
    row.addEventListener("scroll", update, { passive: true });
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    if (ro !== null) { ro.observe(row); Array.from(row.children).forEach((c) => ro.observe(c)); }
    window.addEventListener("resize", update);
    return () => { row.removeEventListener("scroll", update); window.removeEventListener("resize", update); if (ro !== null) ro.disconnect(); };
  }, [shown, hasScene, hasChapters, oCount !== null, like !== null]);
  if (!shown) return null;
  return (
    <div className="ts-feedplay__actions" data-testid="feedplay-actions">
      <div className="ts-feedplay__actions-row" ref={rowRef}>
        {oCount !== null ? <span className="ts-feedplay__act ts-feedplay__act--o" data-testid="feedplay-ocount">{oCount}</span> : null}
        {scene !== undefined && scene.hasChapters ? (
          <Action icon="list-bulleted" label={resolveText(text("playerChapters"))} testId="feedplay-chapters" onPress={scene.onChapters} />
        ) : null}
        {scene !== undefined ? <Action icon="info" label={resolveText(text("playerSceneDetails"))} testId="feedplay-details" onPress={scene.onDetails} /> : null}
        {scene !== undefined ? <Action icon="more-horiz" label={resolveText(text("playerMore"))} testId="feedplay-more" iconOnly onPress={scene.onMore} /> : null}
        {like !== null ? (
          <span className="ts-feedplay__act ts-feedplay__act--like" data-testid="feedplay-like">
            <LikeButton liked={like.liked} look="pill" fixedLabel onToggle={() => like.onToggle()} />
          </span>
        ) : null}
      </div>
    </div>
  );
}
