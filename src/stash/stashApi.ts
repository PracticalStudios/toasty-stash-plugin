// SKELETON-OWNED. Typed access to what Stash provides, for code that must not touch the global directly.
// The types are Stash's own (src/stash/pluginApi.d.ts, copied from tag v0.31.1). In tests the global is the fake
// from tests/setup/fakePluginApi.ts. Import from "react", "@apollo/client", "react-router-dom" ... as usual: the build
// maps those to PluginApi (see esbuild.config.js), so nothing of them is bundled.
export const stash = () => PluginApi;
export const libraries = () => PluginApi.libraries;
