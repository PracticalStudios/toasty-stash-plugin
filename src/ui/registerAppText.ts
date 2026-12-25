// Registers the app's strings table (t of src/core/strings.ts) as the resolver of app texts for resolveText().
// Import this file for its effect from the screens side (it pulls the whole table, about 150 KB): never from boot code or
// from anything the navigation imports. SKELETON REQUEST: the screens wrapper in esbuild.config.js (which wraps each screen
// in SafeBoundary) should add `import "../ui/registerAppText"`; until then each screen file imports it, and the component
// gallery page registers it itself.
import { t } from "../core/strings";
import type { StringKey } from "../core/strings";
import { tw } from "../core/stringsWeb";
import type { WebStringKey } from "../core/stringsWeb";
import { setAppTextResolver, setWebTextResolver } from "./text";

/** App texts the web words differently: the same key in the code, the web's text on the screen (ref/STRINGS-WEB.md). */
const REPLACED: ReadonlyMap<StringKey, WebStringKey> = new Map<StringKey, WebStringKey>([
  ["browseRetry", "webRetry"], ["settingsRetry", "webRetry"], ["reelsInfo", "webDetails"], ["feedMenuInfo", "webDetails"],
  ["forYouPausedNote", "webForYouPausedNote"], ["forYouResetConfirm", "webForYouResetConfirm"], ["forYouNeverIntro", "webForYouNeverIntro"],
  ["reelsFilterBlock", "webReelsFilterBlock"], ["browseFilterUnsupportedNote", "webFilterUnsupportedNote"], ["playlistsEmptyBody", "webPlaylistsEmpty"],
]);
const app = t as unknown as (key: string, ...params: unknown[]) => string;
const web = tw as unknown as (key: string, ...params: unknown[]) => string;

setAppTextResolver(((key: StringKey, ...params: unknown[]) => {
  const own = REPLACED.get(key);
  return own === undefined ? app(key, ...params) : web(own, ...params);
}) as unknown as (key: never, ...params: never[]) => string);
setWebTextResolver(tw as unknown as (key: never, ...params: never[]) => string);
import "./staleToast";
import "./goneBlock";
