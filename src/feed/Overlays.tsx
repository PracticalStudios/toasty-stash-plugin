// FD-05: the overlays of a Feed scene card's media frame. C-F20 studio name, C-F21 specs (resolution, length),
// C-F22 playing strip (time left, progress line with marker ticks), C-F23 mute toggle (with the C-W04 hint when the
// browser blocks sound). Pure drawing: every value arrives as a prop (SceneMedia.tsx passes them). Styles:
// src/ui/feed/fd-05.css (the prototype's ts-feed-media__* rules). Ported from the app's feed_scene_overlays.dart
// (_StudioText, _SpecsText, _PlayingStrip) and feed_media_controls.dart (FeedMediaButton).
import * as React from "react";
import { IconButton } from "../ui/IconButton";
import { resolveText, text, webText } from "../ui/text";
import { formatDurationLong } from "./infoFormat";
import { StudioLink } from "../home/StudioLink";
import type { SceneMediaProps } from "../ui/props";

/** C-F20: one bold line at the top end; null or empty draws nothing. With an id it is a link to Stash's studio page (StudioLink). */
export function StudioOverlay(props: { readonly studio: string | null; readonly studioId?: string | null }): React.ReactElement | null {
  const name = props.studio === null ? "" : props.studio.trim();
  if (name === "") return null;
  return <StudioLink tag="p" id={props.studioId} name={name} className="ts-feed-media__studio" component="C-F20" />;
}

/** C-F21: resolution (bold) then length. Nothing is drawn when neither is known. `faded`: the video shows. */
export function SpecsOverlay(props: { readonly resolution: string | null; readonly durationSec: number | null;
  readonly faded: boolean }): React.ReactElement | null {
  const res = props.resolution === null ? "" : props.resolution.trim();
  const len = props.durationSec === null ? null : formatDurationLong(props.durationSec);
  if (res === "" && len === null) return null;
  return (
    <p className={props.faded ? "ts-feed-media__specs is-faded" : "ts-feed-media__specs"} data-component="C-F21" aria-hidden={props.faded ? "true" : undefined}>
      {res !== "" ? <span className="ts-feed-media__res">{res}</span> : null}
      {len !== null ? <span>{len}</span> : null}
    </p>
  );
}

function clamp01(n: number): number {
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0;
}

/** Time left as "-M:SS" ("-H:MM:SS" from an hour); less than one whole second left shows nothing (the app: zero shows nothing). */
export function timeLeftLabel(leftSec: number): string | null {
  if (!Number.isFinite(leftSec) || leftSec < 1) return null;
  const clock = formatDurationLong(leftSec);
  return clock === null ? null : `-${clock}`;
}

/** C-F22: time left at the bottom start, a progress line along the bottom edge with a tick per marker. `hidden` keeps the
 *  strip mounted but invisible (it fades). The spoken label is feedTimeOf(position, duration) when the length is known. */
export function PlayingStrip(props: { readonly progress: NonNullable<SceneMediaProps["progress"]>;
  readonly durationSec: number | null; readonly hidden: boolean }): React.ReactElement {
  const { progress, durationSec, hidden } = props;
  const fraction = clamp01(progress.fraction);
  const left = timeLeftLabel(progress.leftSec);
  let label: string | undefined;
  if (durationSec !== null && durationSec > 0) {
    const pos = Math.max(0, durationSec - Math.max(0, progress.leftSec));
    const a = formatDurationLong(Math.max(1, pos));
    const b = formatDurationLong(durationSec);
    if (pos < 1) label = resolveText(text("feedTimeOf", { position: "0:00", duration: b ?? "0:00" }));
    else if (a !== null && b !== null) label = resolveText(text("feedTimeOf", { position: a, duration: b }));
  }
  const style = { "--ts-feed-progress": String(fraction) } as React.CSSProperties;
  return (
    <div className={hidden ? "ts-feed-media__strip is-hidden" : "ts-feed-media__strip"} data-component="C-F22" style={style}
      role={label !== undefined ? "img" : undefined} aria-label={label} aria-hidden={hidden ? "true" : undefined}>
      {left !== null ? <p className="ts-feed-media__time">{left}</p> : null}
      <div className="ts-feed-media__rail">
        <i className="ts-feed-media__fill" />
        {progress.markers.map((m, i) => (
          <b key={i} className="ts-feed-media__tick" style={{ "--ts-feed-at": `${clamp01(m) * 100}%` } as React.CSSProperties} />
        ))}
      </div>
    </div>
  );
}

/** C-F23: the mute toggle. Pressed (aria-pressed true) means muted; the label names the action (Unmute / Mute).
 *  `blockedHint`: the C-W04 hint beside it while the browser still blocks sound. */
export function MuteToggle(props: { readonly muted: boolean; readonly blockedHint: boolean; readonly onToggle: () => void;
  readonly pin?: "hover" | "focus" }): React.ReactElement {
  const { muted, blockedHint, onToggle, pin } = props;
  return (
    <>
      {blockedHint && muted ? <span className="ts-feed-media__hint" data-component="C-W04">{resolveText(webText("webSoundHint"))}</span> : null}
      <IconButton componentId="C-F23" className="ts-feed-media__mute" icon={muted ? "volume-off" : "volume-up"} variant="onMediaSoft"
        label={muted ? text("feedUnmute") : text("feedMute")} toggled={muted} pin={pin} onPress={() => onToggle()} />
    </>
  );
}
