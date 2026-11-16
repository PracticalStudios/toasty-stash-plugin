// PLAYER (WATCH-PLAYER-DESKTOP-DESIGN.md 4 "N", 5 "Full screen"; row G-WATCH-047): the Up next panel in full screen. Loaded on its first open (Controls.tsx React.lazy).
// App: player_screen_settings.dart `_upNextPanel` + player_side_sheet.dart `showPlayerPanel` (D80.1, D52.1): a side panel at the END edge, 400 wide
// (PlayerTokens.sideSheetWidth), no title drawn (the title is only its spoken name), the panel's close button at its top end, the same big cards one per row
// (UpNextSliver side: true) as the page's column; a pick plays that scene. The list is the page's own (`children`: the same UpNextList over the same feed, so
// there is one source and one read); its empty / loading / failed states are the list's. Drawn inside the stage's controls layer, so it is visible in full
// screen; it keeps clear of the top bar (above) and the control row (below) and fades with the controls.
import * as React from "react";
import { Pressable } from "../ui/Pressable";
import { resolveText, text } from "../ui/text";

export interface WatchUpNextPanelProps {
  readonly onClose: () => void;
  /** The page's Up next list. */
  readonly children: React.ReactNode;
}

export default function WatchUpNextPanel(props: WatchUpNextPanelProps): React.ReactElement {
  const { onClose, children } = props;
  const rootRef = React.useRef<HTMLDivElement>(null);
  // never over the top bar: the panel starts 8 px under the lowest of its title lines and its actions (more at 200 % text), 72 px at the least
  const place = React.useCallback((): void => {
    const el = rootRef.current;
    const layer = el === null ? null : el.parentElement;
    if (el === null || layer === null) return;
    const lr = layer.getBoundingClientRect();
    let low = 0;
    layer.querySelectorAll<HTMLElement>(".ts-wc__top-titles > *, .ts-wc__top-acts").forEach((n) => { low = Math.max(low, n.getBoundingClientRect().bottom - lr.top); });
    el.style.top = Math.max(72, Math.ceil(low) + 8) + "px";
  }, []);
  React.useLayoutEffect(() => { place(); });
  React.useEffect(() => {
    const el = rootRef.current;
    if (el === null || el.parentElement === null || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(() => place());
    ro.observe(el.parentElement);
    return () => ro.disconnect();
  }, [place]);
  // focus into the panel when it opens (the close button first)
  React.useEffect(() => {
    const el = rootRef.current;
    if (el === null) return;
    const b = el.querySelector<HTMLElement>("button");
    if (b !== null) { try { b.focus({ preventScroll: true }); } catch { /* none */ } }
  }, []);
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); return; }
    const t = e.target as HTMLElement;
    const editable = t.isContentEditable || t.tagName === "INPUT" || t.tagName === "TEXTAREA";
    if ((e.key === "n" || e.key === "N") && !e.shiftKey && !editable && e.repeat !== true) { e.preventDefault(); e.stopPropagation(); onClose(); return; }
    if (e.key === "Tab") {
      const el = rootRef.current;
      if (el === null) return;
      const items = Array.from(el.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex=\"-1\"])")).filter((n) => n.getClientRects().length > 0);
      if (items.length === 0) { e.preventDefault(); return; }
      const a = document.activeElement;
      if (e.shiftKey && (a === items[0] || !el.contains(a))) { e.preventDefault(); items[items.length - 1].focus(); }
      else if (!e.shiftKey && (a === items[items.length - 1] || !el.contains(a))) { e.preventDefault(); items[0].focus(); }
      e.stopPropagation();
      return;
    }
    // other keys typed here stay here: the player's keys (K, M, F, ...) wait while the panel is open
    if (e.key.length === 1 || e.key.startsWith("Arrow") || e.key === "Home" || e.key === "End" || e.key === " ") e.stopPropagation();
  };
  // P8: Stash's own key library (Mousetrap) also listens to `keypress` on the document ("?" opens Stash's manual): a printable key typed in the panel stays in it
  const onKeyPress = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    const t = e.target as HTMLElement;
    if (t.isContentEditable || t.tagName === "INPUT" || t.tagName === "TEXTAREA") return;
    e.stopPropagation();
  };
  return (
    <div ref={rootRef} className="ts-wc__up ts-wc__dark" role="dialog" aria-label={resolveText(text("playerUpNext"))} data-testid="watch-upnext-panel"
      onKeyDown={onKeyDown} onKeyPress={onKeyPress} onWheel={(e) => e.stopPropagation()}>
      <div className="ts-wc__up-head">
        <Pressable className="ts-wc__up-close" ariaLabel={text("playerPanelClose")} attrs={{ "data-testid": "watch-upnext-close" }} onPress={onClose}>
          <span className="ts-icon ts-icon--w-close" aria-hidden="true" />
        </Pressable>
      </div>
      <div className="ts-wc__up-body" data-testid="watch-upnext-panel-body">{children}</div>
    </div>
  );
}
