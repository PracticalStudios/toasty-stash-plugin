// HM-05: Home's state drawings for For you and the rows: the "not personalized" line (C-H08), the paused line (C-H41),
// the loading look (C-H24), the empty block (C-H25) and the error block (C-H26, error and Retry only). Each takes the
// values to show as props and starts no reads. Texts come from the strings tables (text() in src/ui/text.ts).
// Styles: src/ui/home/hm-05.css, plus the kit's own (states, buttons, ui-06.css).
import * as React from "react";
import type { IconName } from "../ui/props";
import { Button } from "../ui/Button";
import { Skeleton } from "../ui/Skeleton";
import { StateBlock } from "../ui/StateBlock";
import { resolveText, text } from "../ui/text";

/** C-H08 and C-H41: the shared quiet line (src/ui/QuietLine.tsx), re-exported for the Home callers. */
export { QuietLine } from "../ui/QuietLine";

/** C-H25: For you has nothing to suggest yet. */
export function ForYouEmpty(): React.ReactElement {
  return (
    <StateBlock
      componentId="C-H25"
      kind="empty"
      icon="sparkle"
      title={text("homeForYouEmptyTitle")}
      body={text("homeForYouEmptyBody")}
    />
  );
}

/** C-H25, row variant: a row has no matches; the action opens the Customize rows sheet (the caller's handler). */
export function RowEmpty(props: { readonly rowName: string; readonly onCustomize: () => void }): React.ReactElement {
  return (
    <StateBlock
      componentId="C-H25"
      kind="empty"
      icon="view-agenda"
      title={text("homeRowEmptyTitle", { row: props.rowName })}
      body={text("homeRowEmptyBody")}
      action={{ text: text("homeCustomizeButton"), onPress: props.onCustomize }}
    />
  );
}

/** C-H26, error part and Retry only: "Couldn't load For you", or "Couldn't load {row}" when rowName is given. The Retry
 *  label is the existing key browseRetry (value "Retry"); no Home key carries it yet. */
export function ListError(props: { readonly rowName?: string; readonly onRetry: () => void }): React.ReactElement {
  return (
    <StateBlock
      componentId="C-H26"
      kind="error"
      title={props.rowName !== undefined ? text("homeRowFailed", { row: props.rowName }) : text("homeForYouErrorTitle")}
      body={text("homeErrorBody")}
      action={{ text: text("browseRetry"), onPress: props.onRetry, icon: "refresh" as IconName }}
    />
  );
}

/** C-H24: the loading look. Breathing grey boxes in the shape of the content; no words are drawn, the region is
 *  announced as "Loading Home". The card layout (.ts-grid, .ts-card) and the skeleton sizes are in hm-05.css. */
function LoadingRegion(props: { readonly variant: "forYou" | "gallery" | "image"; readonly slots: number }): React.ReactElement {
  const label = resolveText(text("homeLoading"));
  const gridClass = props.variant === "forYou" ? "ts-grid" : props.variant === "gallery" ? "ts-grid ts-grid--gallery" : "ts-grid ts-grid--image";
  const cardClass = props.variant === "forYou" ? "ts-card" : props.variant === "gallery" ? "ts-card ts-home-skel--gallery" : "ts-card ts-home-skel--image";
  const cards: React.ReactElement[] = [];
  for (let i = 0; i < props.slots; i++) {
    cards.push(
      <div key={i} className={cardClass} aria-hidden="true">
        <Skeleton shape="media" />
        <div className="ts-card__meta">
          {props.variant === "forYou" ? <Skeleton shape="circle" /> : null}
          <div className="ts-card__text">
            <div className="ts-home-skel-title"><Skeleton shape="text" /></div>
            <div className="ts-home-skel-sub"><Skeleton shape="text" /></div>
          </div>
        </div>
      </div>,
    );
  }
  return (
    <div className={gridClass} data-component="C-H24" role="status" aria-label={label} aria-busy="true">
      {cards}
    </div>
  );
}

/** C-H24, For you skeleton: three cards with a round avatar and two text lines. */
export function ForYouLoading(): React.ReactElement {
  return <LoadingRegion variant="forYou" slots={3} />;
}

/** C-H24, row skeleton: four gallery-shaped cards (2:3 pictures). */
export function RowLoading(): React.ReactElement {
  return <LoadingRegion variant="gallery" slots={4} />;
}

/** C-H24, image-row skeleton: six 4:3 slots. */
export function ImageRowLoading(): React.ReactElement {
  return <LoadingRegion variant="image" slots={6} />;
}
