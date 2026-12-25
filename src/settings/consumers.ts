// Hands the settings screen's playback values to the modules that read them where a scene starts (default speed, Partly watched videos, Captions on).
// Called by watch/services.ts when the watch page's services are built (the viewer's own wheel setting is read by the viewer layer at mount), so a watch page opened without ever visiting the settings screen follows the stored choices: the
// values apply when the user store has read them (the catalog tells its listeners then) and again whenever one changes.
import { setWatchCaptionsDefault, setWatchResumeChoice } from "../watch/defaults";
import { setWatchDefaultRate } from "../watch/speed";
import { setViewerWheelMode } from "../viewer/wheelMode";
import { PREFS } from "./prefs";
import type { SettingsPrefs } from "./prefs";

export function wireSettingsConsumers(prefs: SettingsPrefs | undefined): void {
  // No settings service (a services object built without one) or one that throws: the defaults stand (the modules' own start values).
  if (!prefs || typeof prefs.get !== "function") return;
  const apply = (): void => {
    try {
      setWatchDefaultRate(prefs.get(PREFS.speed));
      setWatchResumeChoice(prefs.get(PREFS.resume));
      setWatchCaptionsDefault(prefs.get(PREFS.captions));
      setViewerWheelMode(prefs.get(PREFS.wheelMode));
    } catch { /* the defaults stand */ }
  };
  apply();
  try { prefs.subscribe(apply); } catch { /* only the first read applies */ }
}
