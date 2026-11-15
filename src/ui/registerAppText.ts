// Registers the app's strings table (t of src/core/strings.ts) as the resolver of app texts for resolveText().
// Import this file for its effect from the screens side (it pulls the whole table, about 150 KB): never from boot code or
// from anything the navigation imports. SKELETON REQUEST: the screens wrapper in esbuild.config.js (which wraps each screen
// in SafeBoundary) should add `import "../ui/registerAppText"`; until then each screen file imports it, and the component
// gallery page registers it itself.
import { t } from "../core/strings";
import { tw } from "../core/stringsWeb";
import { setAppTextResolver, setWebTextResolver } from "./text";

setAppTextResolver(t as unknown as (key: never, ...params: never[]) => string);
setWebTextResolver(tw as unknown as (key: never, ...params: never[]) => string);
