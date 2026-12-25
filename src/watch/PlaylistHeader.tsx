// P8b: the top of the list that plays (app: player_up_next_header.dart:22-91). The list's name over "{position} / {total}" (muted), then the Loop and
// Shuffle toggles (a saved playlist only: repeat and shuffle icons, pressed state shown) and the arrow that opens and closes the list (PlayAll.tsx);
// a press on the name does the same. Drawing and callbacks only: the page owns the list and does what a toggle means. No tooltips, no key hints
// (owner 2026-11-16).
import * as React from "react";
import { IconButton } from "../ui/IconButton";
import { resolveText, text, webText } from "../ui/text";

export interface PlaylistHeaderProps {
  /** The list's name; "" while a playlist's is being read (nothing is drawn for it). */
  readonly name: string;
  /** 1-based place of the playing video, or null when not known yet. */
  readonly position: number | null;
  readonly total: number | null;
  /** Loop and Shuffle: a saved playlist only. */
  readonly toggles: { readonly loop: boolean; readonly shuffle: boolean; readonly onLoop: () => void; readonly onShuffle: () => void } | null;
  readonly open: boolean;
  readonly onToggle: () => void;
}

export function PlaylistHeader(props: PlaylistHeaderProps): React.ReactElement {
  const { name, position, total, toggles, open, onToggle } = props;
  const place = position !== null && total !== null ? resolveText(text("playlistPosition", { position, total })) : null;
  return (
    <div className="ts-watch-plh ts-pa__top" data-testid="watch-playlist-header" role="group" aria-label={name !== "" ? resolveText(text("playlistPlayingFrom", { name })) : undefined}>
      <h2 className="ts-pa__h">
        <button type="button" className="ts-pa__name" aria-expanded={open} data-testid="watch-playall-toggle" onClick={onToggle}>
          {name !== "" ? <span className="ts-watch-plh__name" data-testid="watch-playlist-name">{name}</span> : null}
          {place !== null ? <span className="ts-watch-plh__place" data-testid="watch-playlist-position">{place}</span> : null}
        </button>
      </h2>
      <span className="ts-pa__icons">
        {toggles !== null ? <IconButton icon="repeat" size="sm" variant="muted" label={text("playlistLoop")} toggled={toggles.loop} onPress={toggles.onLoop} className="ts-watch-plh__btn" /> : null}
        {toggles !== null ? <IconButton icon="shuffle" size="sm" variant="muted" label={text("playlistShuffleToggle")} toggled={toggles.shuffle} onPress={toggles.onShuffle} className="ts-watch-plh__btn" /> : null}
        <IconButton icon={open ? "expand-less" : "expand-more"} size="sm" variant="muted" label={webText(open ? "webPlayAllHide" : "webPlayAllShow")} onPress={onToggle} className="ts-watch-plh__btn" />
      </span>
    </div>
  );
}
