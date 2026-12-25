// WATCH-02A: the user's sound choice on the watch page, kept in the plugin's existing sound store: the `reels_prefs` document's
// `reels_muted` and `reels_volume` (the app shares the sound choice between the Reels, the Feed and the player: player_session_prefs.dart
// "mute ... shared with the Feed, D75.2"). Reading mirrors readReelsPrefs (src/reels/prefs.ts:86-99, duplicated here so the watch chunk
// does not pull the Reels' sort and picks code in); writing is ONE per-key edit of only those two keys, saved at once, as Reels'
// ReelsPersistPrefs does for a deliberate choice (src/reels/runtime.ts persist).
import type { PrefsEditEntry, StoreChange, UserStore } from "../core/api";
import type { SoundState } from "../player/api";
import { MAX_VOLUME, MIN_VOLUME } from "../player/sound";

export interface SoundChoice { readonly muted: boolean; readonly volume: number }

export function readSoundChoice(store: Pick<UserStore, "prefs">): SoundChoice {
  try {
    const d = store.prefs("reels_prefs") as unknown as Readonly<Record<string, unknown>>;
    const v = d.reels_volume;
    return {
      muted: d.reels_muted === true,
      volume: typeof v === "number" && Number.isFinite(v) ? Math.min(MAX_VOLUME, Math.max(MIN_VOLUME, v)) : MAX_VOLUME,
    };
  } catch {
    return { muted: false, volume: MAX_VOLUME };
  }
}

export function soundChoiceEdit(c: SoundChoice, id: string, at: number): PrefsEditEntry {
  return { target: "prefs", doc: "reels_prefs", id, at, set: { reels_muted: c.muted, reels_volume: c.volume } };
}

/** The guard shared by the sound state's persist callback and the first-read wait. `on`: the stored choice is being applied (not a
 *  new choice, never saved). `known`: the store's first read is over. Before that, a change by the user is NOT saved (it would write
 *  the default level over the stored one); the fields the user changed are kept in `early` and laid over the stored choice when it arrives. */
export interface SoundApplyGuard {
  on: boolean;
  known?: boolean;
  /** Saves the merged choice once (services.ts: the same write persist does). */
  save?: (c: SoundChoice) => void;
  early?: { muted: boolean | null; volume: number | null; last: SoundChoice };
}

/** Called from persist while the first read is not over: remembers WHICH of the two values the user changed (against the previous state). */
export function noteEarlySoundChange(guard: SoundApplyGuard, v: SoundChoice, initial: SoundChoice): void {
  const e = guard.early ?? (guard.early = { muted: null, volume: null, last: initial });
  if (v.muted !== e.last.muted) e.muted = v.muted;
  if (v.volume !== e.last.volume) e.volume = v.volume;
  e.last = { muted: v.muted, volume: v.volume };
}

/** Resolves once the store's first read is over (or after `timeoutMs`), then gives the sound state the stored choice WITHOUT saving it
 *  back. Resolves at once when the read is already done. The page holds the stage back until then (the sound is what the user chose).
 *  W3 rule: when the read arrives AFTER the timeout, the stored choice is still applied then (the sound follows live); a value the user
 *  changed in between is laid over it and saved once as part of the merged choice (the other value stays the stored one). */
export function whenSoundChoiceKnown(store: Pick<UserStore, "status" | "subscribe" | "prefs">, sound: SoundState, applying: SoundApplyGuard,
  timeoutMs: number): Promise<void> {
  const apply = (): void => {
    const c = readSoundChoice(store);
    const early = applying.early;
    applying.early = undefined;
    // Stored choice first, then the user's own earlier changes on top, BOTH silently (the sound state saves on every real change, which
    // would send an intermediate save per value); then ONE merged save when the result differs from what the store holds.
    applying.on = true;
    try {
      sound.setMuted(c.muted); sound.setVolume(c.volume);
      if (early !== undefined) {
        if (early.volume !== null) sound.setVolume(early.volume);
        if (early.muted !== null) sound.setMuted(early.muted);
      }
    } finally { applying.on = false; }
    applying.known = true;
    if (early !== undefined && applying.save !== undefined) {
      const v = sound.view();
      if (v.muted !== c.muted || v.volume !== c.volume) applying.save({ muted: v.muted, volume: v.volume });
    }
  };
  let phase: string;
  try { phase = store.status().phase; } catch { phase = "read_failed"; }
  if (phase !== "loading") { applying.known = true; return Promise.resolve(); }
  return new Promise<void>((resolve) => {
    let resolved = false;
    let applied = false;
    let unsub: (() => void) | null = null;
    let timer: number | null = null;
    const settle = (): void => {
      if (resolved) return;
      resolved = true;
      if (timer !== null) window.clearTimeout(timer);
      resolve();
    };
    const arrived = (): void => {
      if (applied) return;
      applied = true;
      if (unsub !== null) unsub();
      apply();
      settle();
    };
    unsub = store.subscribe((ch: StoreChange) => { if (ch.kind === "status" && ch.status.phase !== "loading") arrived(); });
    // The wait ends at the timeout, but the subscription stays: a late first read is still applied.
    if (timeoutMs <= 0) settle(); else timer = window.setTimeout(settle, timeoutMs);
  });
}
