// PLAYER P2 (WATCH-PLAYER-DESKTOP-DESIGN.md 2.11, 2.12): the ONE tooltip of the controls row. The row's buttons do not each carry the kit's
// tooltip (light on a dark picture, free to leave the stage); Controls.tsx tells this piece which button the pointer or the keyboard is on
// and what to say, and it draws a dark "cinema" label above the row, kept 8 px inside the stage's sides (the first and last buttons align
// to the edges). Next's label is a small card: the next scene's picture (160 x 90), its title (two lines at most) and "Next scene (Shift+N)".
// The look is `.ts-wc__tip` (watch-controls.css): the dark look's raised surface in both looks. The delay is the kit's (--ts-dur-tooltip-delay).
import * as React from "react";

export interface WatchRowTipContent {
  /** The wording with its key, as shown: "Pause (K)". */
  readonly label: string;
  /** Next's card: set, the label becomes a card with the picture and the title above the label. */
  readonly card?: { readonly title: string; readonly pictureUrl: string | null };
}

/** The distance the label keeps from the stage's sides. */
export const WATCH_TIP_EDGE_PX = 8;

/** The label's left edge (relative to the stage) for a button's center, clamped inside the stage. Pure. */
export function watchTipLeft(anchorCenter: number, tipWidth: number, stageWidth: number): number {
  const wanted = anchorCenter - tipWidth / 2;
  const max = stageWidth - tipWidth - WATCH_TIP_EDGE_PX;
  return Math.max(WATCH_TIP_EDGE_PX, Math.min(max, wanted));
}

export function WatchRowTip(props: { readonly anchor: HTMLElement | null; readonly content: WatchRowTipContent | null;
  /** The element the label is positioned in (the controls layer: it covers the stage). */
  readonly layer: HTMLElement | null }): React.ReactElement | null {
  const { anchor, content, layer } = props;
  const ref = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (el === null || anchor === null || layer === null) return;
    const lr = layer.getBoundingClientRect();
    const ar = anchor.getBoundingClientRect();
    el.style.left = watchTipLeft(ar.left - lr.left + ar.width / 2, el.offsetWidth, lr.width) + "px";
  });
  if (anchor === null || content === null) return null;
  const card = content.card;
  return (
    <div ref={ref} key={content.label} className={"ts-wc__tip" + (card !== undefined ? " ts-wc__tip--card" : "")} role="tooltip" data-testid="watch-tip">
      {card !== undefined ? (
        <React.Fragment>
          {card.pictureUrl !== null ? <img className="ts-wc__tip-pic" src={card.pictureUrl} alt="" width={160} height={90} draggable={false} /> : null}
          <div className="ts-wc__tip-title">{card.title}</div>
          <div className="ts-wc__tip-key">{content.label}</div>
        </React.Fragment>
      ) : content.label}
    </div>
  );
}
