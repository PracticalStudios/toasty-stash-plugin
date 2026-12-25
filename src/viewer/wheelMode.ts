/** The viewer's wheel mode as the settings screen chose it (prefs key ui_wheel_mode): "page" (default) or "zoom". No imports; used by the lazy layer chunk and the watch chunk, never the start-up bundle. */
export type ViewerWheelMode = "page" | "zoom";
let mode: ViewerWheelMode = "page";
export function setViewerWheelMode(m: ViewerWheelMode): void { mode = m === "zoom" ? "zoom" : "page"; }
export function viewerWheelMode(): ViewerWheelMode { return mode; }
