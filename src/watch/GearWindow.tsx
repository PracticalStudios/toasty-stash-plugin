// PLAYER P7 (WATCH-PLAYER-DESKTOP-DESIGN.md 1.8, 1.14): the player's settings window behind the gear. Loaded on its first open (Controls.tsx React.lazy), so it
// costs the start-up bundle nothing. App: player_settings_menu.dart (the window: rows with their value, a row with a chevron slides its list in with a back row
// on top, a picked value applies and closes, a switch stays open) and player_screen_menu.dart / player_screen_menu_pages.dart (the rows). Rows here and the
// app row each is: "Playback speed" = `settings-speed` (list: the fine stepper over the presets, `_speedPage`); "Captions" = `settings-captions` (list: Off and the
// caption file, `_captionsPage`); "Loop video" = `settings-loop`; "Zoom to fill" = the app's video scale (`_levelItems` / the fill toggle; desktop: key Z too);
// "Autoplay" and "Theater" are the rows of the items the row folded (design 1.14), shown only while their button is folded away.
// "Quality" (E4, STREAMS-SPEC S-15) = the scene's sources as Stash's server lists them, the first row, before Playback speed (shown with two or more). NOT here (no function behind them yet, so no dead row): Resume (the resume card is not built), More (audio track,
// caption style, stats, A-B loop).
// It is drawn INSIDE the stage's controls layer (not in a portal) so it is visible in full screen, above the gear, end-aligned to it, kept inside the stage.
// Keys: Up / Down / Home / End move through the rows, Right opens a list, Left goes back, Escape closes, Tab stays inside, Space / Enter press a row.
import * as React from "react";
import { Pressable } from "../ui/Pressable";
import { Slider } from "../ui/Slider";
import { Switch } from "../ui/Switch";
import { resolveText, text, webText } from "../ui/text";
import type { Text } from "../ui/props";
import { WATCH_SPEED_MAX, WATCH_SPEED_MIN } from "./keys";
import { WATCH_SPEED_FINE_STEP, WATCH_SPEED_PRESETS, watchSnapSpeed, watchSpeedText } from "./gearSpeed";

/** One caption file as the window names it: language code and type ("en", "vtt"). Either may be empty. */
export interface WatchGearCaptionFile { readonly language: string; readonly type: string }

export interface WatchGearProps {
  /** The controls layer the window is drawn in (it covers the stage) and the gear button it hangs above. */
  readonly layer: HTMLElement | null;
  readonly anchor: HTMLElement | null;
  /** Full screen is on (the top bar is there: the window keeps clear of it). */
  readonly full: boolean;
  readonly speed: number;
  readonly onSpeed: (v: number) => void;
  /** Absent: the scene has no caption files (no row, D109). `files` are all of the scene's caption files in the stage's order; `current` is the index shown (null: off);
   *  `onSet` picks one (or null for Off): the app's `_captionsPage` lists Off and every file, each as "EN (vtt)". */
  readonly captions: { readonly files: ReadonlyArray<WatchGearCaptionFile>; readonly current: number | null; readonly onSet: (index: number | null) => void } | null;
  /** E4 (STREAMS-SPEC S-15): the scene's sources as the server lists them (its order and labels), `current` the one loaded; `onPick(i)` loads source i (the stage's `chooseStream`).
   *  Absent: fewer than two sources, no row. A failed source is marked and can still be picked; one not playable yet is shown disabled. */
  readonly quality?: { readonly entries: ReadonlyArray<{ readonly label: string; readonly playable: boolean; readonly failed: boolean }>; readonly current: number;
    readonly onPick: (index: number) => void } | null;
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

type Page = "root" | "speed" | "captions" | "quality";

/** The caption file's name in the window, as the app's `playerCaptionOption`: "EN (vtt)" (language in capitals, then the type). With no language the type alone;
 *  with neither, "Captions on". */
const fileLabel = (f: WatchGearCaptionFile): string => (f.language !== "" && f.type !== "" ? resolveText(text("playerCaptionOption", { language: f.language.toUpperCase(), type: f.type }))
  : f.language !== "" ? f.language.toUpperCase() : f.type !== "" ? f.type : resolveText(webText("webWatchFlashCaptionsOn")));
const speedLabel =(v: number): string => resolveText(text("playerSpeedOption", { speed: watchSpeedText(v) }));

function Row(props: { readonly id: string; readonly icon?: string; readonly label: string; readonly detail?: string; readonly role?: string; readonly checked?: boolean;
  readonly nav?: boolean; readonly selected?: boolean; readonly end?: React.ReactNode; readonly onPress: () => void;
  /** E4: a short word under the label ("Failed", "Not available yet"); `state`: "failed" reads muted, "off" takes the disabled look (still reachable by the keys, presses nothing). `wrap`: the value wraps. */
  readonly note?: string; readonly state?: "failed" | "off"; readonly wrap?: boolean }): React.ReactElement {
  const attrs: Record<string, string | undefined> = { "data-gear-row": "", "data-testid": "watch-gear-" + props.id, role: props.role ?? "menuitem" };
  if (props.checked !== undefined) attrs["aria-checked"] = props.checked ? "true" : "false";
  if (props.nav === true) { attrs["data-gear-nav"] = ""; attrs["aria-haspopup"] = "menu"; }
  if (props.state === "off") attrs["aria-disabled"] = "true";
  return (
    <Pressable className={"ts-window-row ts-wc-gear__row" + (props.selected === true ? " is-selected" : "") + (props.state !== undefined ? " is-" + props.state : "")} attrs={attrs}
      onPress={props.state === "off" ? () => undefined : props.onPress}>
      {props.icon !== undefined ? <span className="ts-window-row__lead"><span className={"ts-icon ts-icon--" + props.icon} aria-hidden="true" /></span> : null}
      <span className="ts-window-row__text"><span className="ts-window-row__label">{props.label}</span>{props.note !== undefined ? <span className="ts-window-row__note">{props.note}</span> : null}</span>
      {props.detail !== undefined ? <span className={"ts-wc-gear__detail" + (props.wrap === true ? " ts-wc-gear__detail--wrap" : "")}>{props.detail}</span> : null}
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
  const quality = props.quality ?? null;
  const [page, setPage] = React.useState<Page>("root");
  const [speed, setSpeed] = React.useState(props.speed);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const first = React.useRef(true);
  const openerId = React.useRef<string | null>(null);   // the root row that opened the list now shown: focus returns to it on the way back (WAI-ARIA menu pattern)
  const openPage = (p: Page): void => { openerId.current = p; setPage(p); };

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

  // ---- focus: the first row when the window opens and when a list opens (the back row first on a list); on the way back to the root, the row that opened the list (P4) ----
  React.useEffect(() => {
    const el = rootRef.current;
    if (el === null) return;
    const opener = page === "root" && openerId.current !== null ? el.querySelector<HTMLElement>("[data-testid=\"watch-gear-" + openerId.current + "\"]") : null;
    const target = opener ?? el.querySelector<HTMLElement>("[data-gear-row]");
    if (target !== null) { try { target.focus({ preventScroll: true }); } catch { /* none */ } }
    first.current = false;
  }, [page]);

  // ---- the list changes under the window (a "streams" event): focus never leaves the window. On the Quality list focus goes to the nearest remaining entry (same
  // index, else the last); with fewer than two entries the row is gone: back to the root, focus on its first row. ----
  const qualityCount = quality === null ? 0 : quality.entries.length;
  const lastEntry = React.useRef(0);
  React.useEffect(() => {
    const el = rootRef.current;
    if (el === null) return;
    if (page === "quality" && qualityCount < 2) { openerId.current = null; setPage("root"); return; } // the page effect then focuses the first row
    if (el.contains(document.activeElement)) return;
    const target = page === "quality" ? el.querySelector<HTMLElement>("[data-testid=\"watch-gear-quality-" + Math.min(lastEntry.current, qualityCount - 1) + "\"]")
      : el.querySelector<HTMLElement>("[data-gear-row]");
    if (target !== null) { try { target.focus({ preventScroll: true }); } catch { /* none */ } }
  }, [qualityCount, page]);

  const rows = (): HTMLElement[] => (rootRef.current === null ? [] : Array.from(rootRef.current.querySelectorAll<HTMLElement>("[data-gear-row]")));
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const t = e.target as HTMLElement;
    const onRange = t.getAttribute("role") === "slider"; // the speed slider (src/ui/Slider.tsx) takes its own keys: arrows, Home / End, PageUp / PageDown
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); return; }
    if (e.key === "Tab") {
      const el = rootRef.current;
      if (el === null) return;
      const items = Array.from(el.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled]), [role=\"slider\"]:not([aria-disabled=\"true\"])")).filter((n) => n.getClientRects().length > 0);
      if (items.length === 0) { e.preventDefault(); return; }
      const a = document.activeElement;
      if (e.shiftKey && (a === items[0] || !el.contains(a))) { e.preventDefault(); items[items.length - 1].focus(); }
      else if (!e.shiftKey && (a === items[items.length - 1] || !el.contains(a))) { e.preventDefault(); items[0].focus(); }
      e.stopPropagation();
      return;
    }
    if (onRange) { e.stopPropagation(); return; } // the slider took its key; nothing of the page or the window moves
    const list = rows();
    const at = list.indexOf(t);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault(); e.stopPropagation();
      if (list.length === 0) return;
      const to = at < 0 ? 0 : (at + (e.key === "ArrowDown" ? 1 : -1) + list.length) % list.length;
      list[to].focus();
      return;
    }
    if (e.key === "Home" || e.key === "End") {
      e.preventDefault(); e.stopPropagation();
      if (list.length > 0) list[e.key === "Home" ? 0 : list.length - 1].focus();
      return;
    }
    if (e.key === "ArrowRight" && t.hasAttribute("data-gear-nav")) { e.preventDefault(); e.stopPropagation(); t.click(); return; }
    if (e.key === "ArrowLeft" && page !== "root") { e.preventDefault(); e.stopPropagation(); setPage("root"); return; }
    // every other key typed in the window stays in it (the page's keys wait while a window is open)
    if (e.key.length === 1) e.stopPropagation();
  };

  const applySpeed = (v: number): void => {
    const s = watchSnapSpeed(v);
    setSpeed(s); props.onSpeed(s);
    // a stepper button that just reached its end is disabled: focus moves to the other one (a disabled button would drop focus to the page)
    const a = document.activeElement;
    const root = rootRef.current;
    if (root !== null && a instanceof HTMLElement && root.contains(a)) {
      const id = a.getAttribute("data-testid");
      if (s >= WATCH_SPEED_MAX && id === "watch-gear-faster") root.querySelector<HTMLElement>("[data-testid=\"watch-gear-slower\"]")?.focus();
      else if (s <= WATCH_SPEED_MIN && id === "watch-gear-slower") root.querySelector<HTMLElement>("[data-testid=\"watch-gear-faster\"]")?.focus();
    }
  };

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
          {/* P9: the plugin's own slider (src/ui/Slider.tsx, the one the sound control and the For you sliders use; role="slider", amber), not the browser's range control */}
          <div className="ts-wc-gear__range" data-testid="watch-gear-speed-range">
            <Slider label={text("playerSpeed")} min={WATCH_SPEED_MIN} max={WATCH_SPEED_MAX} step={WATCH_SPEED_FINE_STEP} value={speed} valueText={speedLabel(speed)}
              onInput={applySpeed} onChange={applySpeed} />
          </div>
        </div>
        {presets.map((v) => (
          <Row key={v} id={"speed-" + watchSpeedText(v)} label={speedLabel(v)} role="menuitemradio" checked={Math.abs(v - speed) < 0.001} selected={Math.abs(v - speed) < 0.001}
            onPress={() => { applySpeed(v); onClose(); }} />
        ))}
      </div>
    );
  } else if (page === "quality" && quality !== null) {
    body = (
      <div className="ts-wc-gear__page" key="quality" role="menu" aria-label={resolveText(text("playerSettingsQuality"))}>
        {back(text("playerSettingsQuality"))}
        {quality.entries.map((s, i) => (
          <Row key={i} id={"quality-" + i} label={s.label} role="menuitemradio" checked={quality.current === i} selected={quality.current === i}
            state={!s.playable ? "off" : s.failed ? "failed" : undefined}
            note={!s.playable ? resolveText(webText("webQualityNotYet")) : s.failed ? resolveText(webText("webQualityFailed")) : undefined}
            onPress={() => { quality.onPick(i); onClose(); }} />
        ))}
      </div>
    );
  } else if (page === "captions" && captions !== null) {
    body = (
      <div className="ts-wc-gear__page" key="captions" role="menu" aria-label={resolveText(text("playerCaptions"))}>
        {back(text("playerCaptions"))}
        <Row id="caption-off" label={resolveText(text("playerCaptionsOff"))} role="menuitemradio" checked={captions.current === null} selected={captions.current === null}
          onPress={() => { captions.onSet(null); onClose(); }} />
        {captions.files.map((f, i) => (
          <Row key={i} id={"caption-" + f.language + "-" + f.type} label={fileLabel(f)} role="menuitemradio" checked={captions.current === i} selected={captions.current === i}
            onPress={() => { captions.onSet(i); onClose(); }} />
        ))}
      </div>
    );
  } else {
    body = (
      <div className="ts-wc-gear__page" key="root" role="menu" aria-label={resolveText(text("playerSettings"))}>
        {quality !== null && quality.entries.length >= 2 ? (
          <Row id="quality" icon="w-tune" label={resolveText(text("playerSettingsQuality"))} nav detail={quality.entries[quality.current]?.label ?? ""}
            onPress={() => openPage("quality")} />
        ) : null}
        <Row id="speed" icon="w-speed" label={resolveText(text("playerSpeed"))} nav detail={speed === 1 ? resolveText(text("playerSpeedNormal")) : speedLabel(speed)}
          onPress={() => openPage("speed")} />
        {/* order as the app's player menu: Quality, then Playback speed */}
        {captions !== null ? (
          <Row id="captions" icon="w-closed-caption" label={resolveText(text("playerCaptions"))} nav
            detail={captions.current !== null && captions.files[captions.current] !== undefined ? fileLabel(captions.files[captions.current]) : resolveText(text("playerCaptionsOff"))}
            onPress={() => openPage("captions")} />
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
      onFocus={(e) => { const m = /^watch-gear-quality-(\d+)$/.exec((e.target as HTMLElement).getAttribute("data-testid") ?? ""); if (m !== null) lastEntry.current = Number(m[1]); }}
      onKeyDown={onKeyDown} onKeyPress={(e) => e.stopPropagation()} onWheel={(e) => e.stopPropagation()}>
      <div className="ts-wc-gear__scroll">{body}</div>
    </div>
  );
}
