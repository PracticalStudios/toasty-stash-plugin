// One helper for every lazy import of our own files (REFINE-C item 3). After the plugin is rebuilt, a tab that was already open asks for a chunk
// whose hashed name no longer exists: the import fails and, until now, nothing was said. The helper (src/ui/text.ts: loadOrReload) runs the import and, when it fails, asks the
// toast (src/ui/staleToast.ts, on the screens side: it registers window._tsStale when the first screen loads) to say "This page needs a reload",
// then passes the failure on (the caller's own safe path stays as it was). It is in the start-up bundle, so it is only the hook; the toast
// and its words are not. On a Stash page where no screen of ours has loaded yet there is no toast (the failure is still logged by the caller).
export { loadOrReload } from "./text";
