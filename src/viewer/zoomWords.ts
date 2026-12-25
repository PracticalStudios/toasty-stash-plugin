// The zoom cluster's words (IV-09). A table of its own, loaded with the viewer's layer chunk and never with the start-up bundle; plain {name} placeholders only.
const WORDS = {
  group: "Zoom",
  out: "Zoom out",
  in: "Zoom in",
  reset: "Fit to screen ({percent} %)",
} as const;
export type ZoomWordKey = keyof typeof WORDS;

export function zoomWord(key: ZoomWordKey, params?: Readonly<Record<string, string | number>>): string {
  return WORDS[key].replace(/\{(\w+)\}/g, (whole, name: string) => (params && name in params ? String(params[name]) : whole));
}
