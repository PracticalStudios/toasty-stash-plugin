// UI-BASE: the three text helpers declared in props.ts (text, webText, resolveText), built here. Same arguments and
// same results as props.ts declares. resolveText is the one place a Text becomes a string (Pressable.tsx and the other pieces call it): a
// params object is passed on only when the text has one, so a text without params is looked up with no second argument.
import type { AppText, Text, WebText } from "./props";
import type { StringKey, StringParams } from "../core/strings";
import type { WebStringKey, WebStringParams } from "../core/stringsWeb";
import { tws } from "../core/stringsShell";

type Params = Readonly<Record<string, string | number>>;
type Lookup = (key: string, ...args: unknown[]) => string;

/** The params object of a text, or undefined when the call gave none. */
function paramsOf(args: readonly unknown[]): Params | undefined {
  return args.length > 0 ? (args[0] as Params) : undefined;
}

/** `text("navHome")`, `text("feedHiddenCount", { count: 5 })`: the same arguments as t(). */
export function text<K extends StringKey>(key: K,
  ...params: StringKey extends K ? [never] : K extends keyof StringParams ? [StringParams[K]] : []): AppText {
  return { table: "app", key, params: paramsOf(params as readonly unknown[]), __toastyText: "app" };
}

/** `webText("webStatusBuildingVideos", { done: 1, total: 2 })`: the same arguments as tw(). */
export function webText<K extends WebStringKey>(key: K,
  ...params: WebStringKey extends K ? [never] : K extends keyof WebStringParams ? [WebStringParams[K]] : []): WebText {
  return { table: "web", key, params: paramsOf(params as readonly unknown[]), __toastyText: "web" };
}

let appResolver: Lookup | null = null;
// Web texts: the boot script (every Stash page) carries only the small table of the navigation (src/core/stringsShell.ts,
// generated); the screens upgrade this to tw() of the full table when they load (registerAppText.ts).
let webResolver: Lookup = tws as unknown as Lookup;

/** Registers the resolver of ALL web texts (`tw` of src/core/stringsWeb.ts). Called by src/ui/registerAppText.ts, which only
 *  the screens side imports; until then web texts come from the navigation's own small table. */
export function setWebTextResolver(fn: (key: never, ...params: never[]) => string): void {
  webResolver = fn as unknown as Lookup;
}

/** Registers the resolver of the app's texts (`t` of src/core/strings.ts). The screens side calls it when it loads
 *  (src/ui/registerAppText.ts). This file does not import the app's table (about 150 KB), so anything the navigation
 *  imports, such as Pressable, IconButton and Tooltip, stays small: the navigation uses web texts and Stash's own labels. */
export function setAppTextResolver(fn: (key: never, ...params: never[]) => string): void {
  appResolver = fn as unknown as Lookup;
}

/** Resolves a Text to the shown string: tw() for a web text, the registered resolver (t) for an app text. An app text
 *  before registration throws, naming the key (the shell's safety net then shows Stash's bar again). */
export function resolveText(value: Text): string {
  const args: unknown[] = value.params ? [value.params] : [];
  if (value.table === "web") return webResolver(value.key, ...args);
  if (appResolver === null) throw new Error("app text \"" + String(value.key) + "\" resolved before the app strings were registered (setAppTextResolver); the navigation may use web texts only");
  return appResolver(value.key, ...args);
}

/** The reload helper of src/ui/staleChunk.ts (which re-exports it, so every importer is unchanged): the code lives here because this module is already one
 *  shared file of the start-up closure, and a module of its own cost a file and an import line in each importer (about 14 B net, start-up budget). */
export function loadOrReload<T>(load: () => Promise<T>): Promise<T> {
  return load().catch((e: unknown) => {
    (window as unknown as { _tsStale?: () => void })._tsStale?.();
    throw e;
  });
}
