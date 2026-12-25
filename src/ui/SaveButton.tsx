// UI-08: the Save button (the app's save_button.dart look). Icon-only ("plain" under a Feed card, "onMedia" on a Reels frame, "rail" in
// the Reels column) or a labelled pill ("pill", the Watch page action row: "Save" / "Saved"). A click saves (the caller decides what a
// save does: the quick save to the last list, or the Save to window when the video is already in a list); a right-click, the Menu key
// or Shift + F10 (the app's long press) opens the Save to window. Drawing and callbacks only: the caller owns `saved`.
// Both glyphs are drawn and cross-fade by CSS (grow from 75 % in over durMicro with easeSheet, fade out with easeOut; instant under
// reduced motion); aria-pressed says which shows. No tooltip and no key hint (owner 2026-11-16): the accessible name stays.
// Styles: src/ui/save/save.css.
import * as React from "react";
import type { PressInfo, SaveButtonProps } from "./props";
import { Pressable, classes } from "./Pressable";
import { resolveText, text } from "./text";

/** The Save button a press came from: the element under the pointer, else the focused one (a key press). */
function anchorOf(info: PressInfo): HTMLElement | null {
  try {
    const el = info.at === null ? document.activeElement : document.elementFromPoint(info.at.x, info.at.y);
    const b = el === null ? null : (el as Element).closest(".ts-save");
    return b instanceof HTMLElement ? b : null;
  } catch {
    return null;
  }
}

export function SaveButton(props: SaveButtonProps): React.ReactElement {
  const { saved, look = "plain", busy = false, disabled, pin, onSave, onSaveTo } = props;
  const pill = look === "pill";
  const cls = classes(
    pill ? "ts-save ts-save--pill" : "ts-icon-btn ts-save",
    look === "onMedia" ? "ts-icon-btn--on-media ts-save--on-media" : "",
    look === "rail" ? "ts-icon-btn--tonal ts-save--rail" : "",
  );
  const glyphs = (
    <span className="ts-save__glyphs" aria-hidden="true">
      <span className="ts-icon ts-icon--playlist-add ts-save__off" />
      <span className="ts-icon ts-icon--playlist-add-check ts-save__on" />
    </span>
  );
  return (
    <Pressable
      className={cls}
      componentId={props.componentId}
      ariaLabel={text(saved ? "playlistSaved" : "playlistSave")}
      ariaPressed={saved}
      ariaBusy={busy}
      disabled={disabled}
      pin={pin}
      onPress={(info) => onSave(info, anchorOf(info))}
      onMenu={(info) => onSaveTo(info, anchorOf(info))}
    >
      {glyphs}
      {pill ? <span className="ts-save__label">{resolveText(text(saved ? "playlistSaved" : "playlistSave"))}</span> : null}
    </Pressable>
  );
}
