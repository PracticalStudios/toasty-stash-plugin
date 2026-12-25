// WATCH-01: the page-load objects of the watch page, built on the first visit (never at plugin start): the sound state, the
// play sender with its live gate, and the tracker factory. Same shape as Reels' (src/reels/index.tsx reelsSession).
import type { PlayGate, Platform } from "../core/api";
import { createPlayActivitySender } from "../core/queries";
import { bindUserGesture, createSoundState } from "../player/sound";
import { createPlayTracker } from "../player/playTracker";
import { noteEarlySoundChange, readSoundChoice, soundChoiceEdit, whenSoundChoiceKnown } from "./soundPrefs";
import type { SoundApplyGuard } from "./soundPrefs";
import { createAutoplayState } from "./autoplayPrefs";
import type { AutoplayState } from "./autoplayPrefs";
import { createTheaterState } from "./theaterPrefs";
import type { TheaterState } from "./theaterPrefs";

/** The page never waits for the store's first read: the video starts on the sound choice kept in this browser's local copy (the default
 *  when there is none) and the stored choice, when it comes, is applied live (soundPrefs.ts whenSoundChoiceKnown). Nothing the backend
 *  does may hold the stream request. */
const SOUND_READ_WAIT_MS = 0;
import type { PlayTracker, SoundState } from "../player/api";
import { screenServices } from "../shell/screenServices";
import { hideBlockedInUpNext } from "./upNextFeed";
import type { ScreenServices } from "../shell/screenServices";
import { wireSettingsConsumers } from "../settings/consumers";

export interface WatchServices {
  readonly services: ScreenServices;
  readonly platform: Platform;
  /** One per page load. The first user gesture unlocks sound (bindUserGesture); a click that opened the page before this
   *  existed is read from the browser's sticky user activation, as Reels does. Nothing is saved (no setting to read yet). */
  readonly sound: SoundState;
  /** Resolves when the stored sound choice has been applied to `sound` (at once when the store's first read is already over). */
  readonly soundReady: Promise<void>;
  /** [desktop] Reads the stored sound choice again and applies it to `sound` WITHOUT saving it back: called on every open of the watch
   *  page (Reels may have changed the level since the last visit). */
  refreshSoundChoice(): void;
  /** WATCH-04: the autoplay choice (on by default), saved in the plugin's store beside the sound choice. */
  readonly autoplay: AutoplayState;
  /** P5: the theater choice (off by default), saved in the plugin's store (`watch_theater`). */
  readonly theater?: TheaterState;
  /** The gate, read NOW: the app's "Save play history" (constant) and Stash's trackActivity (only once a read succeeded). */
  gate(): PlayGate;
  makeTracker(sceneId: string, durationSec: number | null, keepResumeSec?: number | null): PlayTracker;
}

let built: WatchServices | null = null;

export function watchServices(): WatchServices {
  if (built !== null) return built;
  const s = screenServices();
  const platform = s.platform;
  // The user's sound choice is saved in the plugin's sound store (reels_prefs, as the Reels do) and read back at the next visit.
  const applying: SoundApplyGuard = { on: false, known: false };
  const first = readSoundChoice(s.store);
  const saveChoice = (v: { muted: boolean; volume: number }): void => {
    s.store.edit(soundChoiceEdit(v, s.store.newEditId(), platform.clock.nowMs()), { immediate: true });
  };
  applying.save = saveChoice;
  const sound = createSoundState({
    platform, initial: first,
    persist: (v) => {
      if (applying.on) return; // the stored choice being applied is not a new choice
      // The first read is not over: saving now would write the default level over the stored one. The user's change is kept and
      // laid over the stored choice when it arrives (soundPrefs.ts whenSoundChoiceKnown).
      if (applying.known === false) { noteEarlySoundChange(applying, v, first); return; }
      s.store.edit(soundChoiceEdit(v, s.store.newEditId(), platform.clock.nowMs()), { immediate: true });
    },
  });
  const soundReady = whenSoundChoiceKnown(s.store, sound, applying, SOUND_READ_WAIT_MS);
  bindUserGesture(document, sound);
  try {
    if (typeof navigator !== "undefined" && navigator.userActivation && navigator.userActivation.hasBeenActive) sound.noteUserGesture();
  } catch { /* an older browser: the first click on the page unlocks */ }
  // The last argument is asked at EVERY send: a save must never go out while Stash's "track activity" is off.
  const sender = createPlayActivitySender(s.stash, s.backend, platform, s.online, () => {
    const st = s.screenSettings.get();
    return st.stashSettingsKnown && st.trackActivity;
  });
  const gate = (): PlayGate => {
    const st = s.screenSettings.get();
    return { savePlayHistory: st.savePlayHistory, serverTrackActivity: st.stashSettingsKnown && st.trackActivity, markerQueue: false };
  };
  if (s.settingsPrefs !== undefined) wireSettingsConsumers(s.settingsPrefs); // Settings > Playback: default speed, Partly watched videos, Captions on (the watch page's own chunk, not the start-up bundle)
  // The saved state (Never show, hidden) arriving after Up next was listed without it: those scenes leave the list.
  s.forYou.subscribeBlocked?.((keys) => {
    const ids = new Set<string>();
    for (const k of keys) if (k.startsWith("scene-")) ids.add(k.substring(6));
    if (ids.size > 0) hideBlockedInUpNext(ids);
  });
  built = {
    services: s, platform, sound, soundReady,
    refreshSoundChoice: () => {
      const c = readSoundChoice(s.store);
      applying.on = true;
      try { sound.setVolume(c.volume); sound.setMuted(c.muted); } finally { applying.on = false; }
    },
    gate, autoplay: createAutoplayState(s.store, () => platform.clock.nowMs()), theater: createTheaterState(s.store, () => platform.clock.nowMs()),
    makeTracker: (sceneId, durationSec, keepResumeSec) => {
      const st = s.screenSettings.get();
      return createPlayTracker({
        sceneId, durationSec, keepResumeSec, gate: gate(), sender, platform,
        policy: { trackActivity: st.stashSettingsKnown && st.trackActivity, minimumPlayPercent: st.minimumPlayPercent,
          resumeClearPercent: st.resumeClearPercent },
      });
    },
  };
  return built;
}
