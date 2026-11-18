// The watch page's scene-action windows read their texts from src/core/stringsWeb.ts (keys "webAct..."), like every other web text.
// ta() makes a string, act() a Text for the kit's pieces (Button, Dialog, TextField, Toast, window title).
import { tw } from "../../core/stringsWeb";
import type { WebStringKey } from "../../core/stringsWeb";
import type { Params } from "../../core/strings";
import type { WebText } from "../../ui/props";

export type ActionKey = Extract<WebStringKey, `webAct${string}`>;

export function ta(key: ActionKey, params?: Params): string {
  return (tw as unknown as (k: string, ...a: unknown[]) => string)(key, ...(params !== undefined ? [params] : []));
}

export function act(key: ActionKey, params?: Params): WebText {
  return { table: "web", key: key as unknown as WebText["key"], params, __toastyText: "web" };
}
