// SO-05b / SO-05c / SO-06 (piece 6): which scenes are handed to Stash's own page and player, and Stash's setting for casting.
//   (b) a scene that carries the tag named in Stash's setting "VR tag" (configuration.ui.vrTag; Stash's own test is an exact name match);
//   (c) a scene with a device script (`interactive`) while a device connection key is filled in (configuration.interface.handyKey);
//   casting: Stash's setting "Enable Chromecast" (configuration.ui.enableChromecast) is on.
// The signals are Stash's own data: the scene Stash passes to ScenePage / ScenePlayer and Stash's own cached configuration, read through Stash's
// hook `StashService.useConfiguration` (a cache read: Stash loaded the configuration before it drew any page, so no request is made here).
// Nothing is stored and nothing is written. Both stubs' components ask the same function with the same data, so they always agree (one player).
// When the configuration cannot be read (no hook, no data) no setting is known: the scene is taken over, as without the setting.
import { stash } from "../stash/stashApi";

/** The few settings the exceptions read. */
export interface StashHandoverConfig {
  readonly vrTag: string;
  readonly handyKey: string;
  readonly chromecast: boolean;
}
/** What the takeover needs of Stash's scene: its tags' names and `interactive`. */
export interface HandoverScene {
  readonly tags?: ReadonlyArray<{ readonly name?: string | null } | null> | null;
  readonly interactive?: boolean | null;
}
export type HandoverReason = "vr" | "device";

const NONE: StashHandoverConfig = { vrTag: "", handyKey: "", chromecast: false };

/** The settings out of a `configuration` object (Stash's answer); anything missing is "not set". Never throws. */
export function handoverConfigOf(configuration: unknown): StashHandoverConfig {
  try {
    const c = (configuration ?? {}) as { ui?: Record<string, unknown> | null; interface?: Record<string, unknown> | null };
    const vr = c.ui?.vrTag;
    const key = c.interface?.handyKey;
    return {
      vrTag: typeof vr === "string" ? vr : "",
      handyKey: typeof key === "string" ? key : "",
      chromecast: c.ui?.enableChromecast === true,
    };
  } catch { return NONE; }
}

/** Why Stash's own page shows this scene, or null (SO-05b, SO-05c). Pure. */
export function handoverReason(scene: HandoverScene | null | undefined, cfg: StashHandoverConfig): HandoverReason | null {
  if (!scene) return null;
  if (cfg.vrTag !== "" && Array.isArray(scene.tags) && scene.tags.some((t) => t != null && t.name === cfg.vrTag)) return "vr";
  if (scene.interactive === true && cfg.handyKey !== "") return "device";
  return null;
}

/** Stash's settings now, through Stash's cached configuration (a hook: call it in a component, every render). */
export function useStashHandoverConfig(): StashHandoverConfig {
  let data: unknown;
  try {
    const hook = (stash() as unknown as { utils?: { StashService?: { useConfiguration?: () => { data?: { configuration?: unknown } } } } }).utils?.StashService?.useConfiguration;
    data = typeof hook === "function" ? hook()?.data?.configuration : undefined;
  } catch { data = undefined; }
  return handoverConfigOf(data);
}
