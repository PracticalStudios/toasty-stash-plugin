// Stash's own plugin configuration for this plugin (configuration.plugins["toasty-stash"]): the place Settings > Plugins reads and writes, and
// the one place the two Stash-page switches live (SETTINGS-SPEC 4.4 "Stash pages", 4.8). `configurePlugin` REPLACES the whole map (spike A-11),
// so a write reads the whole map right before it, changes one key and writes the whole map back (StashData.updatePluginSettings does exactly
// that and keeps every other key, the fallback store's `store` key included). Never writes Stash's Custom CSS.
import type { Result, StashData } from "../core/api";
import type { JsonMap } from "../core/contract";

/** The two switches of plugin/toasty-stash.yml (same keys, so this screen and Stash's Plugins block never disagree). */
export const PLUGIN_SWITCH_KEYS = { keepStashTopBar: "keepStashTopBar", leaveStashPagesUnthemed: "leaveStashPagesUnthemed" } as const;
export type PluginSwitchKey = keyof typeof PLUGIN_SWITCH_KEYS;

/** One switch of a plugin map: on for `true` (and the text "true", as Stash may hand a BOOLEAN back); a missing key is off. */
export function pluginSwitchOf(map: JsonMap | null | undefined, key: PluginSwitchKey): boolean {
  const v = map ? map[key] : undefined;
  return v === true || v === "true";
}

/** The map after one switch changed: every other key kept. Pure. */
export function withPluginSwitch(map: JsonMap, key: PluginSwitchKey, on: boolean): JsonMap {
  return { ...map, [key]: on };
}

export interface PluginConfig {
  /** The whole map now. */
  read(): Promise<Result<JsonMap>>;
  /** Reads the whole map, changes one switch, writes the whole map back, then asks Stash's own configuration cache to refetch. */
  setSwitch(key: PluginSwitchKey, on: boolean): Promise<Result<JsonMap>>;
}

/** Asks Stash's Apollo cache to read the configuration again, so `useConfiguration` (the shell's reader) sees a write at once. Best effort: any
 *  failure is swallowed (the next page load reads it anyway). Whether this is enough is measured by P3. */
export function refetchStashConfiguration(): void {
  try {
    const svc = (PluginApi as unknown as { utils?: { StashService?: { getClient?: () => { refetchQueries?: (o: unknown) => unknown } | undefined } } }).utils?.StashService;
    const client = svc?.getClient?.();
    void client?.refetchQueries?.({ include: ["Configuration"] });
  } catch {
    /* no Stash client: nothing to refetch */
  }
}

export function createPluginConfig(
  stash: Pick<StashData, "readPluginSettings" | "updatePluginSettings">,
  refetch: () => void = refetchStashConfiguration,
): PluginConfig {
  return {
    read: () => stash.readPluginSettings(),
    async setSwitch(key, on) {
      const r = await stash.updatePluginSettings((map) => withPluginSwitch(map, key, on));
      if (r.ok) refetch();
      return r;
    },
  };
}
