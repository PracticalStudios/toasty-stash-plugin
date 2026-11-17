/**
 * IV-15 GridCell.tsx: one photo of the grid (C-IV16; the app's viewer_grid_cell.dart ViewerGridImage and viewer_grid_parts.dart _GridPage
 * cells; PLAN-GALLERY IV-155). A tile at its mosaic size, no radius, no border, no backing (the media is the look).
 *   - the THUMBNAIL (no fade); a thumbnail that fails keeps the loading look and is asked for again quietly (1, 2, 4, 8, 16, 30 s: the
 *     kit's picture back-off), never a failure look (D144 / D150);
 *   - a SPINNER (the kit's gate: nothing before 0.3 s, then kept 0.5 s) while there is no thumbnail on the cell;
 *   - with FULL RESOLUTION on: the original loaded at the cell, fading in over the thumbnail in 260 ms (--ts-dur-image-fade, the sheet
 *     curve; none under reduced motion); the thumbnail STAYS if the full image fails (no retry, no failure look). A video card has no
 *     full image (a clip is not drawn here: its thumbnail is the poster).
 *   - a click (or Enter / Space on the focused cell) opens the photo in the single view; the cell scales to 0.97 while pressed
 *     (pressScaleCard).
 * No request is made here except the two pictures above.
 */
import * as React from "react";
import { Pressable } from "../ui/Pressable";
import { Spinner } from "../ui/Spinner";
import { backoffMs } from "../ui/Picture";
import { text } from "../ui/text";

export interface GridCellPicture {
  readonly id: string;
  readonly thumbUrl: string | null;
  /** The original's address; null for a card with none, and for a video. */
  readonly fullUrl: string | null;
  /** The picture's name, spoken for the cell. */
  readonly title: string;
}

export interface GridCellProps {
  readonly picture: GridCellPicture;
  /** The cell's box in the page, CSS pixels (left already mirrored in right-to-left). */
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  /** Draw the original over the thumbnail (this page only). */
  readonly fullRes: boolean;
  /** The cell was pressed: `rect` is its box in the viewport (for the flight to come). */
  readonly onOpen: (id: string, rect: { left: number; top: number; width: number; height: number }) => void;
  /** The list position (kept as an attribute so the grid finds the cell). */
  readonly posKey?: number;
  /** Not in the tab order (a neighbouring page that is not on screen). */
  readonly inert?: boolean;
}

/** One picture element: asks again after a failure when `retry` is set. */
function CellImage(props: {
  readonly url: string;
  readonly role: "thumb" | "full";
  readonly retry: boolean;
  readonly onShown: () => void;
}): React.ReactElement {
  const { url, role, retry, onShown } = props;
  const [attempt, setAttempt] = React.useState(0);
  const [failing, setFailing] = React.useState(false);
  const [shown, setShown] = React.useState(false);
  const tries = React.useRef(0);
  const shownRef = React.useRef(false);
  const onShownRef = React.useRef(onShown);
  onShownRef.current = onShown;

  React.useEffect(() => {
    if (!failing || !retry) return undefined;
    const id = window.setTimeout(() => { tries.current += 1; setFailing(false); setAttempt((a) => a + 1); }, backoffMs(tries.current));
    return () => window.clearTimeout(id);
  }, [failing, attempt, retry]);

  const show = React.useCallback((): void => {
    if (shownRef.current) return;
    shownRef.current = true;
    tries.current = 0;
    setShown(true);
    onShownRef.current();
  }, []);
  // already in the browser's cache (the Feed's own card used it, or the page was shown before): the first frame, no fade
  const ref = React.useCallback((el: HTMLImageElement | null) => {
    if (el !== null && el.complete && el.naturalWidth > 0) show();
  }, [show]);
  const onLoad = (e: React.SyntheticEvent<HTMLImageElement>): void => {
    const el = e.currentTarget;
    if (typeof el.decode === "function") el.decode().then(show, show);
    else show();
  };
  const onError = (): void => {
    shownRef.current = false;
    setShown(false);
    setFailing(true);
  };
  if (failing) return <React.Fragment />;
  return (
    <img
      key={attempt}
      ref={ref}
      className={"ts-iv15__" + role}
      src={url}
      alt=""
      aria-hidden="true"
      draggable={false}
      decoding="async"
      data-shown={shown ? "true" : "false"}
      onLoad={onLoad}
      onError={onError}
    />
  );
}

export function GridCell(props: GridCellProps): React.ReactElement {
  const { picture, left, top, width, height, fullRes, onOpen, inert, posKey } = props;
  const [thumbShown, setThumbShown] = React.useState(false);
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const showFull = fullRes && picture.fullUrl !== null && picture.fullUrl !== "";
  const hasThumb = picture.thumbUrl !== null && picture.thumbUrl !== "";
  return (
    <div ref={rootRef} className="ts-iv15__slot" style={{ left, top, width, height }} data-iv15-pos={posKey}>
      <Pressable
        className="ts-iv15__cell"
        labelText={picture.title}
        onPress={() => {
          const el = rootRef.current;
          const r = el !== null ? el.getBoundingClientRect() : { left, top, width, height };
          onOpen(picture.id, { left: r.left, top: r.top, width: r.width, height: r.height });
        }}
        attrs={{ "data-iv15-cell": picture.id, ...(inert ? { tabIndex: "-1" } : {}) }}
      >
        {hasThumb ? <CellImage key={picture.thumbUrl as string} url={picture.thumbUrl as string} role="thumb" retry onShown={() => setThumbShown(true)} /> : null}
        {showFull ? <CellImage key={picture.fullUrl as string} url={picture.fullUrl as string} role="full" retry={false} onShown={() => undefined} /> : null}
        {hasThumb ? <span className="ts-iv15__spin"><Spinner active={!thumbShown} label={text("imageLoadingSemantic")} /></span> : null}
      </Pressable>
    </div>
  );
}
