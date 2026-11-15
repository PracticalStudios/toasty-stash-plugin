// PLAYER P7 (WATCH-PLAYER-DESKTOP-DESIGN.md 1.8, 1.14): the player's settings window behind the gear. Loaded on its first open (Controls.tsx React.lazy), so it
// costs the start-up bundle nothing. App: player_settings_menu.dart (the window: rows with their value, a row with a chevron slides its list in with a back row
// on top, a picked value applies and closes, a switch stays open) and player_screen_menu.dart / player_screen_menu_pages.dart (the rows). Rows here and the
// app row each is: "Playback speed" = `settings-speed` (list: the fine stepper over the presets, `_speedPage`); "Captions" = `settings-captions` (list: Off and the
// caption file, `_captionsPage`); "Loop video" = `settings-loop`; "Zoom to fill" = the app's video scale (`_levelItems` / the fill toggle; desktop: key Z too);
// "Autoplay" and "Theater" are the rows of the items the row folded (design 1.14), shown only while their button is folded away.
// NOT here (no function behind them yet, so no dead row): Quality (needs the stage's stream choice), Resume (the resume card is not built), More (audio track,
// caption style, stats, A-B loop).
// It is drawn INSIDE the stage's controls layer (not in a portal) so it is visible in full screen, above the gear, end-aligned to it, kept inside the stage.
// Keys: Up / Down / Home / End move through the rows, Right opens a list, Left goes back, Escape closes, Tab stays inside, Space / Enter press a row.
import * as React from "react";
import { Pressable } from "../ui/Pressable";
import { Switch } from "../ui/Switch";
import { resolveText, text, webText } from "../ui/text";
import type { Text } from "../ui/props";
import { WATCH_SPEED_MAX, WATCH_SPEED_MIN } from "./keys";
import { WATCH_SPEED_FINE_STEP, WATCH_SPEED_PRESETS, watchSnapSpeed, watchSpeedText } from "./gearSpeed";

export interface WatchGearProps {
  /** The controls layer the window is drawn in (it covers the stage) and the gear button it hangs above. */
  readonly layer: HTMLElement | null;
  readonly anchor: HTMLElement | null;
  /** Full screen is on (the top bar is there: the window keeps clear of it). */
  readonly full: boolean;
  readonly speed: number;
  readonly onSpeed: (v: number) => void;
  /** Absent: the scene has no caption files (no row, D109). */
  readonly captions: { readonly language: string; readonly on: boolean; readonly onSet: (on: boolean) => void } | null;
  readonly loop: boolean;
  readonly onLoop: (on: boolean) => void;
  readonly fill: boolean;
  readonly onFill: () => void;
  /** Present only while the autoplay switch is folded out of the row. */
  readonly autoplay: { readonly on: boolean; readonly onToggle: () => void } | null;
  /** Present only while the theater button is folded out of the row. */
  readonly theater: { readonly on: boolean; readonly onToggle: () => void } | null;
  readonly onClose: () => void;
}

type Page = "root" | "speed" | "captions";

/** The caption file's name in the window: its language code in capitals (the app's `languageCode.toUpperCase()`); "Captions on" when the code is not known. */
const langOf = (code: string): string => (code !== "" ? code.toUpperCase() : resolveText(webText("webWatchFlashCaptionsOn")));
const speedLabel =(v: number): string => resolveText(text("playerSpeedOption", { speed: watchSpeedText(v) }));

function Row(props: { readonly id: string; readonly icon?: string; readonly label: string; readonly detail?: string; readonly role?: string; readonly checked?: boolean;
  readonly nav?: boolean; readonly selected?: boolean; readonly end?: React.ReactNode; readonly onPress: () => void }): React.ReactElement {
  const attrs: Record<string, string | undefined> = { "data-gear-row": "", "data-testid": "watch-gear-" + props.id, role: props.role ?? "menuitem" };
  if (props.checked !== undefined) attrs["aria-checked"] = props.checked ? "true" : "false";
  if (props.nav === true) { attrs["data-gear-nav"] = ""; attrs["aria-haspopup"] = "menu"; }
  return (
    <Pressable className={"ts-window-row ts-wc-gear__row" + (props.selected === true ? " is-selected" : "")} attrs={attrs} onPress={props.onPress}>
      {props.icon !== undefined ? <span className="ts-window-row__lead"><span className={"ts-icon ts-icon--" + props.icon} aria-hidden="true" /></span> : null}
      <span className="ts-window-row__text"><span className="ts-window-row__label">{props.label}</span></span>
      {props.detail !== undefined ? <span className="ts-wc-gear__detail">{props.detail}</span> : null}
      {props.nav === true ? <span className="ts-icon ts-icon--w-chevron-right ts-wc-gear__chev" aria-hidden="true" /> : null}
      {props.selected === true ? <span className="ts-icon ts-icon--w-check ts-wc-gear__check" aria-hidden="true" /> : null}
      {props.end}
    </Pressable>
  );
}

function SwitchRowEl(props: { readonly id: string; readonly icon: string; readonly label: string; readonly on: boolean; readonly onToggle: () => void }): React.ReactElement {
  return (
    <Row id={props.id} icon={props.icon} label={props.label} role="menuitemcheckbox" checked={props.on} onPress={props.onToggle} end={<Switch on={props.on} inert />} />
  );
}

export default function WatchGearWindow(props: WatchGearProps): React.ReactElement {
  const { layer, anchor, full, captions, autoplay, theater, onClose } = props;
  const [page, setPage] = React.useState<Page>("root");
  const [speed, setSpeed] = React.useState(props.speed);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const first = React.useRef(true);

  // ---- place: above the gear, its end edge on the gear's, kept 8 px inside the stage; as tall as the room above the gear (the list scrolls inside) ----
  const place = React.useCallback((): void => {
    const el = rootRef.current;
    if (el === null || layer === null || anchor === null) return;
    const lr = layer.getBoundingClientRect();
    const ar = anchor.getBoundingClientRect();
    const rtl = getComputedStyle(layer).direction === "rtl";
    const edge = rtl ? ar.left - lr.left : lr.right - ar.right;
    // end-aligned to the gear, but never closer than 8 px to the stage's sides (at 200 % text the window is wider than the room left of the gear)
    el.style.setProperty("--ts-wc-win-end", Math.max(8, Math.min(Math.round(edge), Math.floor(lr.width - el.offsetWidth - 8))) + "px");
    const room = ar.top - lr.top - 8 - (full ? 72 : 8);
    el.style.maxHeight = Math.max(120, Math.floor(room)) + "px";
  }, [layer, anchor, full]);
  React.useLayoutEffect(() => { place(); });
  React.useEffect(() => {
    if (layer === null || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(() => place());
    ro.observe(layer);
    return () => ro.disconnect();
  }, [layer, place]);

  // ---- focus: the first row when the window opens and when a list opens or closes (the back row first on a list) ----
  React.useEffect(() => {
    const el = rootRef.current;
    if (el === null) return;
    const target = el.querySelector<HTMLElement>("[data-gear-row]");
    if (target !== null) { try { target.focus({ preventScroll: true }); } catch { /* none */ } }
    first.current = false;
  }, [page]);

  const rows = (): HTMLElement[] => (rootRef.current === null ? [] : Array.from(rootRef.current.querySelectorAll<HTMLElement>("[data-gear-row]")));
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const t = e.target as HTMLElement;
    const onRange = t instanceof HTMLInputElement && t.type === "range";
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); return; }
    if (e.key === "Tab") {
      const el = rootRef.current;
      if (el === null) return;
      const items = Array.from(el.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled])")).filter((n) => n.getClientRects().length > 0);
      if (items.length === 0) { e.preventDefault(); return; }
      const a = document.activeElement;
      if (e.shiftKey && (a === items[0] || !el.contains(a))) { e.preventDefault(); items[items.length - 1].focus(); }
      else if (!e.shiftKey && (a === items[items.length - 1] || !el.contains(a))) { e.preventDefault(); items[0].focus(); }
      e.stopPropagation();
      return;
    }
    const list = rows();
    const at = list.indexOf(t);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (onRange) return; // the slider takes its own arrows
      e.preventDefault(); e.stopPropagation();
      if (list.length === 0) return;
      const to = at < 0 ? 0 : (at + (e.key === "ArrowDown" ? 1 : -1) + list.length) % list.length;
      list[to].focus();
      return;
    }
    if ((e.key === "Home" || e.key === "End") && !onRange) {
      e.preventDefault(); e.stopPropagation();
      if (list.length > 0) list[e.key === "Home" ? 0 : list.length - 1].focus();
      return;
    }
    if (e.key === "ArrowRight" && !onRange && t.hasAttribute("data-gear-nav")) { e.preventDefault(); e.stopPropagation(); t.click(); return; }
    if (e.key === "ArrowLeft" && !onRange && page !== "root") { e.preventDefault(); e.stopPropagation(); setPage("root"); return; }
    // every other key typed in the window stays in it (the page's keys wait while a window is open)
    if (e.key.length === 1 && !onRange) e.stopPropagation();
  };

  const applySpeed = (v: number): void => { const s = watchSnapSpeed(v); setSpeed(s); props.onSpeed(s); };

  const back = (title: Text): React.ReactElement => (
    <React.Fragment>
      <Pressable className="ts-window-row ts-wc-gear__row ts-wc-gear__back" ariaLabel={text("playerSettingsBack", { title: resolveText(title) })}
        attrs={{ "data-gear-row": "", "data-testid": "watch-gear-back" }} onPress={() => setPage("root")}>
        <span className="ts-icon ts-icon--w-chevron-left ts-wc-gear__chev" aria-hidden="true" />
        <span className="ts-window-row__text"><span className="ts-window-row__label">{resolveText(title)}</span></span>
      </Pressable>
      <hr className="ts-window__divider" />
    </React.Fragment>
  );

  let body: React.ReactNode;
  if (page === "speed") {
    const presets = Array.from(new Set<number>([...WATCH_SPEED_PRESETS, speed])).sort((a, b) => a - b);
    body = (
      <div className="ts-wc-gear__page" key="speed" role="menu" aria-label={resolveText(text("playerSpeed"))}>
        {back(text("playerSpeed"))}
        <div className="ts-wc-gear__stepper" data-testid="watch-gear-stepper">
          <div className="ts-wc-gear__stepper-label">{resolveText(text("playerSpeedCustom"))}</div>
          <div className="ts-wc-gear__stepper-row">
            <Pressable className="ts-wc-gear__step" ariaLabel={text("playerSpeedSlower")} disabled={speed <= WATCH_SPEED_MIN} attrs={{ "data-testid": "watch-gear-slower" }}
              onPress={() => applySpeed(speed - WATCH_SPEED_FINE_STEP)}><span className="ts-icon ts-icon--w-minus" aria-hidden="true" /></Pressable>
            <span className="ts-wc-gear__value" data-testid="watch-gear-speed-value">{speedLabel(speed)}</span>
            <Pressable className="ts-wc-gear__step" ariaLabel={text("playerSpeedFaster")} disabled={speed >= WATCH_SPEED_MAX} attrs={{ "data-testid": "watch-gear-faster" }}
              onPress={() => applySpeed(speed + WATCH_SPEED_FINE_STEP)}><span className="ts-icon ts-icon--w-plus" aria-hidden="true" /></Pressable>
          </div>
          <input className="ts-wc-gear__range" type="range" min={WATCH_SPEED_MIN} max={WATCH_SPEED_MAX} step={WATCH_SPEED_FINE_STEP} value={speed}
            aria-label={resolveText(text("playerSpeed"))} aria-valuetext={speedLabel(speed)} data-testid="watch-gear-speed-range"
            onChange={(e) => applySpeed(Number(e.target.value))} />
        </div>
        {presets.map((v) => (
          <Row key={v} id={"speed-" + watchSpeedText(v)} label={speedLabel(v)} role="menuitemradio" checked={Math.abs(v - speed) < 0.001} selected={Math.abs(v - speed) < 0.001}
            onPress={() => { applySpeed(v); onClose(); }} />
        ))}
      </div>
    );
  } else if (page === "captions" && captions !== null) {
    const lang = langOf(captions.language);
    body = (
      <div className="ts-wc-gear__page" key="captions" role="menu" aria-label={resolveText(text("playerCaptions"))}>
        {back(text("playerCaptions"))}
        <Row id="caption-off" label={resolveText(text("playerCaptionsOff"))} role="menuitemradio" checked={!captions.on} selected={!captions.on}
          onPress={() => { captions.onSet(false); onClose(); }} />
        <Row id="caption-on" label={lang} role="menuitemradio" checked={captions.on} selected={captions.on}
          onPress={() => { captions.onSet(true); onClose(); }} />
      </div>
    );
  } else {
    body = (
      <div className="ts-wc-gear__page" key="root" role="menu" aria-label={resolveText(text("playerSettings"))}>
        <Row id="speed" icon="w-speed" label={resolveText(text("playerSpeed"))} nav detail={speed === 1 ? resolveText(text("playerSpeedNormal")) : speedLabel(speed)}
          onPress={() => setPage("speed")} />
        {captions !== null ? (
          <Row id="captions" icon="w-closed-caption" label={resolveText(text("playerCaptions"))} nav detail={captions.on ? langOf(captions.language) : resolveText(text("playerCaptionsOff"))}
            onPress={() => setPage("captions")} />
        ) : null}
        <SwitchRowEl id="loop" icon="w-loop" label={resolveText(text("playerLoop"))} on={props.loop} onToggle={() => props.onLoop(!props.loop)} />
        <SwitchRowEl id="fill" icon="w-zoom" label={resolveText(webText("webWatchFlashFill"))} on={props.fill} onToggle={props.onFill} />
        {autoplay !== null ? <SwitchRowEl id="autoplay" icon="w-autoplay" label={resolveText(text("playerAutoplay"))} on={autoplay.on} onToggle={autoplay.onToggle} /> : null}
        {theater !== null ? <SwitchRowEl id="theater" icon="w-theater" label={resolveText(webText("webWatchTheater"))} on={theater.on} onToggle={theater.onToggle} /> : null}
      </div>
    );
  }

  return (
    <div ref={rootRef} className="ts-wc__win ts-wc__dark" role="dialog" aria-label={resolveText(text("playerSettings"))} data-testid="watch-gear-window" data-page={page}
      onKeyDown={onKeyDown} onWheel={(e) => e.stopPropagation()}>
      <div className="ts-wc-gear__scroll">{body}</div>
    </div>
  );
}
