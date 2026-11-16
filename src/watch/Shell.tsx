// WATCH-03 (G-WATCH-004) + WINDOW-SPACE piece A: the layout shell of the watch page: the video column (the stage and the information) and the "Up next"
// column. The form (side = `data-layout="two"`, tall, stacked, theater), the stage's box and the number of side columns come from ONE pure function,
// computeWatchLayout (src/watch/layout.ts; the rules are W-01 to W-16 in .planning/plugin/ref/WINDOW-SPACE-DESIGN.md). The shell only MEASURES the inputs
// (the page width, the window's height, the top bar's bottom edge, the root text size) and gets the video's shape and the theater choice from index.tsx;
// it writes the answer as CSS custom properties on the page root (below) and never feeds an output back as an input (no loop).
// BEFORE PAINT: the answer is computed in the render from state, and the measured inputs are read in a LAYOUT effect (useLayoutEffect: runs after the DOM is
// built and before the browser paints; a setState there re-renders synchronously, still before paint), so there is no frame with an old box. The first render
// already uses the window's size (innerWidth / innerHeight) as the first guess, so the first committed frame is nearly right as well.
// Re-run on: window resize, a change of the root text size or of the top bar's height (ResizeObserver on the strip and the page), the video's shape (props),
// the theater choice (props); the side panel is not a case on this page (no rail: scope correction 2).
// App: lib/features/player/ui/player_layout.dart (wide: a column + 24 gap + the 360 side panel; the 72 % / 75 % shares are kept as FLOORS in the function).
// THEATER (P5): index.tsx sets the attribute `data-theater` on this root (present = on); only the side and tall forms can draw it (P >= 1024).
import * as React from "react";
import { WatchDescriptionContext } from "./Description";
import { computeWatchLayout, WATCH_FALLBACK, type WatchForm, type WatchLayoutBox } from "./layout";

/** LEGACY width-only rule (the first group's): from this page-area width the two columns showed. The shell no longer uses it: the form comes from
 *  computeWatchLayout (layout.ts), which also looks at the height and the video's shape. Kept exported for its pure tests. */
export const WATCH_TWO_COLUMN_FROM_PX = 1024;

export type WatchLayout = "two" | "stacked";
export type { WatchForm } from "./layout";

/** LEGACY (see WATCH_TWO_COLUMN_FROM_PX): not used by the shell. */
export function watchLayoutOf(areaWidthPx: number): WatchLayout {
  return areaWidthPx >= WATCH_TWO_COLUMN_FROM_PX ? "two" : "stacked";
}

/** A video narrower than it is tall. (The shell's styles no longer read it: the function takes the shape itself.) */
export function watchIsPortrait(width: number | null, height: number | null): boolean {
  return width !== null && height !== null && width > 0 && height > 0 && width < height;
}

/** What the controls and the information need to know of the page. `layout` is "two" where the page offers theater (the side form, the theater form and
 *  the tall form from 1024 px; the theater button is drawn only then) and "stacked" elsewhere; `form` is the function's four-way answer.
 *  Outside a shell (the Feed's pager): two / side, off. */
export const WatchLayoutContext = React.createContext<{ readonly layout: WatchLayout; readonly form?: WatchForm; readonly cols?: number }>({ layout: "two", form: "side" });

/** Piece B (W-10): how many Up next cards one row beside the video holds. Side form: W-06 n. Tall form: the end column's grid columns, the CSS rule
 *  repeat(auto-fill, minmax(320px, 1fr)) with 12 px gaps worked out on the column the CSS draws (the page's width - 2 x 24 - the stage's whole px - 24).
 *  Other forms: 1 (the list is not split there). */
export function watchUpNextColsOf(box: WatchLayoutBox, pageW: number): number {
  if (box.form === "side") return Math.max(1, box.cols);
  if (box.form !== "tall") return 1;
  const endW = pageW - 2 * 24 - Math.floor(box.stageW + 1e-6) - 24;
  return Math.max(1, Math.floor((endW + 12 + 1e-6) / (320 + 12)));
}

/** The host of the continued Up next list: the third child of the grid, in the side form and the tall form (W-10) (null elsewhere:
 *  the list is then drawn in one part). UpNextList (the page's, with `split`) portals the entries after the first K into it. */
export const WatchUpNextHostContext = React.createContext<HTMLElement | null>(null);

export interface WatchShellProps {
  /** The video's size from the file (null while unknown): its shape r = width / height decides the stage's box. Unknown = 16:9. */
  readonly width: number | null;
  readonly height: number | null;
  /** Extra attributes of the root (data-testid, role, aria-label). */
  readonly attrs?: Readonly<Record<string, string>>;
  readonly main: React.ReactNode;
  readonly side: React.ReactNode;
}

interface Env { readonly pageW: number; readonly windowH: number; readonly stripH: number; readonly rem: number }

function readEnv(root: HTMLElement | null): Env {
  const win = typeof window !== "undefined" ? window : null;
  const innerW = win !== null ? win.innerWidth : 0;
  const innerH = win !== null ? win.innerHeight : 0;
  let pageW = root !== null ? root.clientWidth : 0;
  if (!(pageW > 0)) pageW = innerW > 0 ? innerW : WATCH_FALLBACK.pageW; // not measurable (not laid out yet): the window's width
  let rem: number = WATCH_FALLBACK.rem;
  let stripH: number = WATCH_FALLBACK.stripH;
  if (typeof document !== "undefined") {
    try {
      const fs = parseFloat(getComputedStyle(document.documentElement).fontSize);
      if (Number.isFinite(fs) && fs > 0) rem = fs;
      const strip = document.querySelector(".ts-strip");
      // The strip is fixed at the top; its bottom edge is the room above the page (it is at least max(48 px, 3rem), tokens.css --ts-nav-top-min).
      const b = strip !== null ? strip.getBoundingClientRect().bottom : 0;
      stripH = b > 0 ? b : Math.max(WATCH_FALLBACK.stripH, 3 * rem);
    } catch { /* keep the fallbacks */ }
  }
  return { pageW, windowH: innerH > 0 ? innerH : WATCH_FALLBACK.windowH, stripH, rem };
}

function sameEnv(a: Env, b: Env): boolean {
  return a.pageW === b.pageW && a.windowH === b.windowH && a.stripH === b.stripH && a.rem === b.rem;
}

/** A CSS length in whole px, rounded DOWN (a stage may never run past the window by a rounding: the sub-pixel part is dropped). */
function px(v: number): string {
  return Math.floor(v + 1e-6) + "px";
}

/** The custom properties the styles read (watch.css). Piece B (Up next in more columns) reads --ts-watch-side-cols / --ts-watch-side-w / --ts-watch-end-w. */
export function watchLayoutVars(box: WatchLayoutBox): Record<string, string> {
  return {
    "--ts-watch-stage-w": px(box.stageW),
    "--ts-watch-stage-h": px(box.stageH),
    "--ts-watch-side-cols": String(box.cols),
    "--ts-watch-side-w": px(box.sideBlockW),
    "--ts-watch-end-w": px(box.endW),
    "--ts-watch-details-max": px(box.detailsMaxW),
  };
}

export function WatchShell(props: WatchShellProps): React.ReactElement {
  const { width, height, attrs, main, side } = props;
  const rootRef = React.useRef<HTMLDivElement>(null);
  const [env, setEnv] = React.useState<Env>(() => readEnv(null));
  // FROZEN while the page's details are not drawn (full screen, W-11): the stage is the screen then and the 400 px panel shows the list, so the
  // page's form, stage box and column count are kept as they were; a window resize, a scene of another shape or a theater toggle in full screen
  // changes nothing on the page (no Up next card moves between its parts or remounts, piece B). The first measure after the details are drawn
  // again takes the current inputs.
  const [frozen, setFrozen] = React.useState(false);
  /** True once the inputs were read while the details were drawn: only such a box is kept (a page mounted in full screen takes the live one). */
  const seenDrawnRef = React.useRef(false);
  React.useLayoutEffect(() => {
    const el = rootRef.current;
    if (el === null) return undefined;
    // Inputs only: nothing here reads the stage's or the grid's own size, so an output never becomes an input.
    const apply = (): void => {
      const info = el.querySelector(".ts-watch__info");
      const hidden = info !== null && info.getClientRects().length === 0;
      if (!hidden) seenDrawnRef.current = true;
      setFrozen(hidden);
      setEnv((old) => { const next = readEnv(el); return sameEnv(old, next) ? old : next; });
    };
    apply();
    window.addEventListener("resize", apply);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(apply);
      ro.observe(el);
      const strip = document.querySelector(".ts-strip");
      if (strip !== null) ro.observe(strip);
    }
    return () => { window.removeEventListener("resize", apply); if (ro !== null) ro.disconnect(); };
  }, []);
  const [contHost, setContHost] = React.useState<HTMLElement | null>(null);
  const theaterChosen = attrs !== undefined && attrs["data-theater"] !== undefined && attrs["data-theater"] !== "false";
  // The shape: the scene's file size, 16:9 while it is unknown (null, 0 or a size that is not a number).
  const shape = width !== null && height !== null && width > 0 && height > 0 ? width / height : null;
  const liveBox = React.useMemo(
    () => computeWatchLayout({ pageW: env.pageW, windowH: env.windowH, stripH: env.stripH, rem: env.rem, shape, theater: theaterChosen }),
    [env, shape, theaterChosen],
  );
  // the box last used while the details were drawn (and its page width, for the tall form's columns): kept while frozen
  const usedRef = React.useRef({ box: liveBox, pageW: env.pageW });
  if (!frozen || !seenDrawnRef.current) usedRef.current = { box: liveBox, pageW: env.pageW };
  const box = usedRef.current.box;
  const vars = React.useMemo(() => watchLayoutVars(box), [box]);
  const form = box.form;
  const theater = form === "theater";
  // `two` is the name of the side form (and of the theater form: it is the side form's wider cousin and keeps its selectors); tall and stacked are their own names.
  const layoutName = form === "side" || form === "theater" ? "two" : form;
  // The theater button and the description box: see WatchLayoutContext. The tall form shows the box beside the picture (from 792 px).
  const offersTheater = form === "side" || form === "theater" || (form === "tall" && usedRef.current.pageW >= 1024);
  const upNextCols = watchUpNextColsOf(box, usedRef.current.pageW);
  const ctx = React.useMemo(() => ({ layout: (offersTheater ? "two" : "stacked") as WatchLayout, form, cols: upNextCols }), [offersTheater, form, upNextCols]);
  // W-10: the list beside the video continues under both columns in the side and the tall form (the host); one list in stacked and theater
  const hasCont = form === "side" || form === "tall";
  // DL-18: the description box shows where the page is two columns wide, tall and in theater mode; there the "Details" pill is not drawn.
  const descriptionOnPage = form !== "stacked";
  // Theater (P5, index.tsx sets data-theater) only exists where the function says theater: elsewhere the attribute is not drawn and the page is as without it.
  const rootAttrs: Readonly<Record<string, string>> | undefined = attrs !== undefined && !theater ? Object.fromEntries(Object.entries(attrs).filter(([k]) => k !== "data-theater")) : attrs;
  return (
    <WatchLayoutContext.Provider value={ctx}>
      <WatchDescriptionContext.Provider value={descriptionOnPage}>
        <WatchUpNextHostContext.Provider value={hasCont ? contHost : null}>
          <div ref={rootRef} className="ts-watch__page" data-layout={layoutName} data-form={form} style={vars as React.CSSProperties} {...rootAttrs}>
            <div className="ts-watch__grid">
              <div className="ts-watch__main">{main}</div>
              {side}
              {hasCont ? <div ref={setContHost} className="ts-watch__cont" data-testid="watch-upnext-cont" /> : null}
            </div>
          </div>
        </WatchUpNextHostContext.Provider>
      </WatchDescriptionContext.Provider>
    </WatchLayoutContext.Provider>
  );
}
