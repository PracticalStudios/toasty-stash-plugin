// WATCH-03 (G-WATCH-004): the layout shell of the watch page: the video column (the stage and the information) and the "Up next"
// column. It measures the PAGE AREA (the area beside the navigation: the open side panel, the 72 px rail or nothing), not the window,
// and sets `data-layout="two"` from WATCH_TWO_COLUMN_FROM_PX and `data-layout="stacked"` under it. The rules themselves are CSS
// (src/ui/watch/watch-layout.css). App: lib/features/player/ui/player_layout.dart (wide: a column + 24 gap + the 360 side panel,
// the video at most 72 % of the window's height, 16:9; upright: the fitted video up to 75 % of the height, player_video_fit.dart).
// THEATER (P5): index.tsx sets the attribute `data-theater` on this root (present = on); only the two-column form draws it.
import * as React from "react";
import { WatchDescriptionContext } from "./Description";

/** From this page-area width the two columns show: a video column of at least 640 + the 24 gap + the 360 Up next column
 *  (PlayerTokens.surroundGap 24, sidePanelWidth 360). Under it the information and Up next stack under the video. */
export const WATCH_TWO_COLUMN_FROM_PX = 1024;

export type WatchLayout = "two" | "stacked";

export function watchLayoutOf(areaWidthPx: number): WatchLayout {
  return areaWidthPx >= WATCH_TWO_COLUMN_FROM_PX ? "two" : "stacked";
}

/** A video narrower than it is tall: the stage fits it (up to 75 % of the window's height, player_video_fit.dart playerFitMaxShare). */
export function watchIsPortrait(width: number | null, height: number | null): boolean {
  return width !== null && height !== null && width > 0 && height > 0 && width < height;
}

/** What the controls need to know of the page: the form (theater has no button in the stacked form). Outside a shell (the Feed's pager): two, off. */
export const WatchLayoutContext = React.createContext<{ readonly layout: WatchLayout }>({ layout: "two" });

export interface WatchShellProps {
  /** The video's size from the file (null while unknown): decides the portrait fit. */
  readonly width: number | null;
  readonly height: number | null;
  /** Extra attributes of the root (data-testid, role, aria-label). */
  readonly attrs?: Readonly<Record<string, string>>;
  readonly main: React.ReactNode;
  readonly side: React.ReactNode;
}

export function WatchShell(props: WatchShellProps): React.ReactElement {
  const { width, height, attrs, main, side } = props;
  const rootRef = React.useRef<HTMLDivElement>(null);
  const [layout, setLayout] = React.useState<WatchLayout>("stacked");
  React.useLayoutEffect(() => {
    const el = rootRef.current;
    if (el === null) return undefined;
    const apply = (): void => setLayout(watchLayoutOf(el.clientWidth));
    apply();
    if (typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const portrait = watchIsPortrait(width, height);
  const style = portrait ? ({ "--ts-watch-aspect": String((width as number) / (height as number)) } as React.CSSProperties) : undefined;
  // DL-18: the description box shows where the page is two columns wide and in theater mode; there the "Details" pill is not drawn.
  // Theater (P5, index.tsx sets data-theater) only exists in the two-column form: stacked, the attribute is not drawn and the page is as without it.
  const theater = layout === "two" && attrs !== undefined && attrs["data-theater"] !== undefined && attrs["data-theater"] !== "false";
  const rootAttrs: Readonly<Record<string, string>> | undefined = attrs !== undefined && layout !== "two" ? Object.fromEntries(Object.entries(attrs).filter(([k]) => k !== "data-theater")) : attrs;
  return (
    <WatchLayoutContext.Provider value={{ layout }}>
      <WatchDescriptionContext.Provider value={layout === "two" || theater}>
        <div ref={rootRef} className="ts-watch__page" data-layout={layout} data-fit={portrait ? "portrait" : undefined} style={style} {...rootAttrs}>
          <div className="ts-watch__grid">
            <div className="ts-watch__main">{main}</div>
            {side}
          </div>
        </div>
      </WatchDescriptionContext.Provider>
    </WatchLayoutContext.Provider>
  );
}
