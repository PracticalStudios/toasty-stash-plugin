// WATCH-03 (G-WATCH-006): the performer row of the watch page: round picture + name chips, as many as fit beside the action row,
// the rest behind a "+N" button that opens a 260 px window listing them with 40 px pictures. Every chip and every window row is a
// real link to Stash's own performer page (middle and Ctrl-click work; a plain click goes there through the router).
// App: lib/features/player/ui/player_watch_row.dart (PlayerWatchRow: gap 16, "+N" 48 wide, shownIn at 90-103, the window at 197-250,
// _PerformerWindowRow avatar 40 at 258-300) and player_panels.dart PlayerPerformerChip (avatar 32, 8 gap, 12 end gap, 48 target).
// The app folds Details then Chapters into More when even one performer does not fit; More is a disabled seam here, so the action
// row goes under the performers on its own line instead (see watch-layout.css). One performer always shows (its name ellipsizes).
import * as React from "react";
import type { PerformerRefFields } from "../core/contract";
import { Avatar } from "../ui/Performer";
import { AnchoredWindow } from "../ui/AnchoredWindow";
import { RemovableChip } from "./SceneMore";
import { Pressable } from "../ui/Pressable";
import { useCutTitle } from "../ui/cutTitle";
import { resolveText, text } from "../ui/text";

/** The least room between the performers and the action row (PlayerWatchRow.gap = space4). */
export const WATCH_ROW_GAP_PX = 16;
/** Room kept for "+N" (PlayerWatchRow.plusWidth = minTouchTarget). */
export const WATCH_PLUS_PX = 48;

/** How many of `widths` (each chip with its end gap) show in `room`, keeping `plus` for "+N" while more follow; at least 1
 *  (PlayerWatchRow.shownIn). Pure. */
export function watchPerformersShown(widths: ReadonlyArray<number>, room: number, plus: number = WATCH_PLUS_PX): number {
  let shown = 0;
  let used = 0;
  for (let i = 0; i < widths.length; i++) {
    const more = i < widths.length - 1;
    if (used + widths[i] + (more ? plus : 0) > room + 0.5) break;
    used += widths[i];
    shown++;
  }
  return shown === 0 && widths.length > 0 ? 1 : shown;
}

export interface WatchPerformerRowProps {
  readonly performers: ReadonlyArray<PerformerRefFields>;
  /** The picture's address as the browser can load it (Stash's media address), or null. */
  readonly imageOf: (p: PerformerRefFields) => string | null;
  /** Stash's own page of the performer. */
  readonly hrefOf: (id: string) => string;
  readonly onOpen: (id: string) => void;
  /** The action row (drawn at the end of the same row, or under the performers when there is no room beside them). */
  readonly actions: React.ReactNode;
  /** The "+ Add performer" chip (SceneMore.tsx), drawn after the performers (and after "+N"); absent: not drawn. */
  readonly addSlot?: React.ReactNode;
}

function PerformerChip(props: { readonly p: PerformerRefFields; readonly imageUrl: string | null; readonly href: string; readonly onOpen: (id: string) => void }): React.ReactElement {
  const { p, imageUrl, href, onOpen } = props;
  const nameRef = React.useRef<HTMLSpanElement>(null);
  useCutTitle(nameRef, "x", ".ts-wp-chip");
  return (
    <RemovableChip kind="performer" id={p.id}>
      <Pressable className="ts-wp-chip" href={href} onPress={() => onOpen(p.id)} attrs={{ "data-testid": "watch-performer" }}>
        <span aria-hidden="true" className="ts-wp-chip__face"><Avatar name={p.name} imageUrl={imageUrl} size="md" /></span>
        <span ref={nameRef} className="ts-wp-chip__name">{p.name}</span>
      </Pressable>
    </RemovableChip>
  );
}

function PlusWindow(props: {
  readonly rest: ReadonlyArray<PerformerRefFields>; readonly imageOf: WatchPerformerRowProps["imageOf"];
  readonly hrefOf: WatchPerformerRowProps["hrefOf"]; readonly onOpen: WatchPerformerRowProps["onOpen"];
}): React.ReactElement {
  const { rest, imageOf, hrefOf, onOpen } = props;
  const [open, setOpen] = React.useState(false);
  const [anchor, setAnchor] = React.useState<HTMLElement | null>(null);
  const label = resolveText(text("sceneSectionPerformers")) + ", " + resolveText(text("entityMoreCount", { count: rest.length }));
  return (
    <React.Fragment>
      <span ref={setAnchor} className="ts-wp__plus-host">
        <Pressable className="ts-wp__plus" labelText={label} attrs={{ "data-testid": "watch-performers-more", "aria-haspopup": "dialog", "aria-expanded": open ? "true" : "false" }}
          onPress={() => setOpen((v) => !v)}>
          <span className="ts-wp__plus-face">{resolveText(text("sceneMoreTags", { count: rest.length }))}</span>
        </Pressable>
      </span>
      <AnchoredWindow open={open} anchor={anchor} align="start" variant="menu" title={text("sceneSectionPerformers")} onDismiss={() => setOpen(false)}>
        <div className="ts-wp-window" data-testid="watch-performers-window">
          {rest.map((p) => (
            <Pressable key={p.id} className="ts-window-row ts-wp-row" href={hrefOf(p.id)} onPress={() => { setOpen(false); onOpen(p.id); }}
              attrs={{ "data-testid": "watch-performers-window-row" }}>
              <span aria-hidden="true" className="ts-wp-row__face"><Avatar name={p.name} imageUrl={imageOf(p)} size="md" /></span>
              <span className="ts-wp-row__name">{p.name}</span>
            </Pressable>
          ))}
        </div>
      </AnchoredWindow>
    </React.Fragment>
  );
}

export function WatchPerformerRow(props: WatchPerformerRowProps): React.ReactElement {
  const { performers, imageOf, hrefOf, onOpen, actions, addSlot } = props;
  const rowRef = React.useRef<HTMLDivElement>(null);
  const actionsRef = React.useRef<HTMLDivElement>(null);
  const measureRef = React.useRef<HTMLDivElement>(null);
  const addRef = React.useRef<HTMLSpanElement>(null);
  const [m, setM] = React.useState<{ rowW: number; actionsW: number; addW: number; widths: ReadonlyArray<number> }>({ rowW: 0, actionsW: 0, addW: 0, widths: [] });

  const measure = React.useCallback((): void => {
    const row = rowRef.current;
    if (row === null) return;
    const widths: number[] = [];
    const kids = measureRef.current !== null ? Array.from(measureRef.current.children) as HTMLElement[] : [];
    for (const k of kids) widths.push(k.offsetWidth);
    const next = { rowW: row.clientWidth, actionsW: actionsRef.current !== null ? actionsRef.current.offsetWidth : 0, addW: addRef.current !== null ? addRef.current.offsetWidth : 0, widths };
    setM((prev) => (prev.rowW === next.rowW && prev.actionsW === next.actionsW && prev.addW === next.addW && prev.widths.length === widths.length && prev.widths.every((w, i) => w === widths[i]) ? prev : next));
  }, []);
  React.useLayoutEffect(() => { measure(); }, [measure, performers]);
  React.useEffect(() => {
    if (typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(() => measure());
    if (rowRef.current !== null) ro.observe(rowRef.current);
    if (actionsRef.current !== null) ro.observe(actionsRef.current);
    if (addRef.current !== null) ro.observe(addRef.current);
    // A web font that arrives late changes the chips' widths.
    let alive = true;
    try { void document.fonts.ready.then(() => { if (alive) measure(); }); } catch { /* no font events: the sizes above cover it */ }
    return () => { alive = false; ro.disconnect(); };
  }, [measure, performers]);

  const first = m.widths.length === 0 ? 0 : m.widths[0] + (m.widths.length > 1 ? WATCH_PLUS_PX : 0);
  const measured = m.rowW > 0;
  const stacked = measured && m.widths.length > 0 && m.actionsW + WATCH_ROW_GAP_PX + first > m.rowW;
  const room = (stacked ? m.rowW : Math.max(0, m.rowW - m.actionsW - WATCH_ROW_GAP_PX)) - m.addW;
  const shown = measured ? watchPerformersShown(m.widths, room) : performers.length;
  const rest = performers.slice(shown);

  return (
    <div ref={rowRef} className="ts-watch__row" data-stacked={stacked ? "true" : undefined} data-testid="watch-row">
      {performers.length > 0 || addSlot !== undefined ? (
        <div className="ts-wp" data-testid="watch-performers">
          <div className="ts-wp__list">
            {performers.slice(0, shown).map((p) => (
              <span key={p.id} className="ts-wp__item">
                <PerformerChip p={p} imageUrl={imageOf(p)} href={hrefOf(p.id)} onOpen={onOpen} />
              </span>
            ))}
            {rest.length > 0 ? <PlusWindow rest={rest} imageOf={imageOf} hrefOf={hrefOf} onOpen={onOpen} /> : null}
            {addSlot !== undefined ? <span ref={addRef} className="ts-wp__add">{addSlot}</span> : null}
          </div>
          {/* the widths of all the chips, measured here (never seen, never read out) */}
          <div ref={measureRef} className="ts-wp__measure" aria-hidden="true">
            {performers.map((p) => (
              <span key={p.id} className="ts-wp__item"><span className="ts-wp-chip"><span className="ts-wp-chip__face"><span className="ts-avatar ts-avatar--md" /></span><span className="ts-wp-chip__name">{p.name}</span></span></span>
            ))}
          </div>
        </div>
      ) : null}
      <div ref={actionsRef} className="ts-watch__actions">{actions}</div>
    </div>
  );
}
