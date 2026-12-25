// Toasty settings screen (owner 2026-11-19; ref SETTINGS-SPEC.md). The build registers both routes (the section list or the
// first section, and one section) and builds dist/app/screens/settings.js. The screen is src/settings/index.tsx.
export { default } from "../settings/index";
export const routes = ["/plugins/toasty/settings", "/plugins/toasty/settings/:section"];
