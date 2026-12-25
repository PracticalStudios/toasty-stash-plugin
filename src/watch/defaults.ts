// The watch page's starting choices from the settings screen (src/settings/): "Partly watched videos" and "Captions on". Module variables set by
// settings/consumers.ts (wired by watch/services.ts when the watch page's services are built), read where a scene starts. Without the settings screen's values they are
// today's behavior: continue a partly watched video, captions off. Pure: no store, no browser call.
export type WatchResumeChoice = "continue" | "restart";

let resume: WatchResumeChoice = "continue";
let captions = false;

export function watchResumeChoice(): WatchResumeChoice { return resume; }
export function setWatchResumeChoice(v: WatchResumeChoice): void { resume = v === "restart" ? "restart" : "continue"; }

/** Captions on at the start of a scene (only when the scene has a caption file). */
export function watchCaptionsDefault(): boolean { return captions; }
export function setWatchCaptionsDefault(on: boolean): void { captions = on === true; }
