// Built on its own (esbuild.config.js, dist/app/early.js; not part of the start-up budget). The entry script imports it as the very first thing on
// Home ("/") and on our own screens, so these requests are on the wire while Stash is still drawing and before the screen's code has arrived:
//   1. the files of the screen the address names: the screen module and every chunk it imports, as module preloads (one wave of requests at
//      once, not one wave per import level; the build lists them in __TOASTY_PRELOAD__ from the real import graph);
//   2. Version, and the schema probe when no schema is kept for the version seen last (the data layer, src/core/gql.ts, takes both answers from
//      window.__tsE instead of asking again; if one failed it asks as before).
// Everything here is best effort and silent: nothing may throw into Stash.
import manifest from "toasty:manifest";
import { appUrl, bestRoute } from "./loader";
import { SchemaProbe, Version } from "./core/earlyDocs";
import { parseRemembered, schemaKeyOf, serverKeyOf } from "./core/schemaKeys";

declare const __TOASTY_PRELOAD__: Record<string, string[]>; // screen name (or "scene") -> files under dist/app, e.g. "chunks/chunk-ABC.js"

// The page's base address, exactly as src/core/online.ts pageBaseUrl() reads it (the storage keys and the GraphQL address are built from it).
function pageBase(): string {
  let base = "";
  try {
    const el = document.querySelector("base");
    if (el && el.href) base = el.href;
  } catch { /* no document */ }
  if (!base) base = location.origin + "/";
  const u = new URL(base, location.href);
  u.search = "";
  u.hash = "";
  let s = u.toString();
  if (!s.endsWith("/")) s = s.slice(0, s.lastIndexOf("/") + 1);
  return s;
}

function preload(files: string[]): void {
  for (const f of files) {
    const link = document.createElement("link");
    link.rel = "modulepreload";
    // the screen file carries ?v=<build> (the address the router imports); chunks are imported by relative address, which has no query
    link.href = /^(screens|sceneopen|boot)\//.test(f) ? appUrl(document.baseURI, f, manifest.build) : new URL("plugin/toasty-stash/assets/app/" + f, document.baseURI).toString();
    link.setAttribute("data-toasty", "early");
    link.onload = () => link.remove();
    link.onerror = () => link.remove();
    document.head.appendChild(link);
  }
}

function ask(url: string, query: string): Promise<{ status: number; json: unknown } | null> {
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify({ query, variables: {} }),
  }).then(async (res) => {
    const t = await res.text();
    let json: unknown;
    try { json = t === "" ? undefined : JSON.parse(t); } catch { json = undefined; }
    return { status: res.status, json };
  }, () => null);
}

export default function early(): void {
  try {
    const here = location.pathname;
    const b = new URL(document.baseURI).pathname.replace(/\/?$/, "/");
    const p = here.startsWith(b) ? "/" + here.slice(b.length) : here;
    const routes: string[] = [];
    const owner: Record<string, string> = {};
    for (const s of manifest.screens) for (const r of s.routes) { routes.push(r); owner[r] = s.name; }
    const best = p === "/" ? null : bestRoute(p, routes);
    const name = p === "/" ? "home" : best ? owner[best] : "";
    const files = (name && __TOASTY_PRELOAD__[name]) || [];
    if (files.length) preload(files);
  } catch { /* the screen loads when its route draws, as before */ }
  try {
    const base = pageBase();
    const url = base.endsWith("/") ? base + "graphql" : base + "/graphql";
    const g = globalThis as unknown as { __tsE?: Record<string, Promise<unknown>> };
    const e: Record<string, Promise<unknown>> = (g.__tsE = {});
    e.Version = ask(url, Version);
    let kept = false;
    try {
      const rem = parseRemembered(localStorage.getItem(serverKeyOf(base)));
      kept = !!rem && !!localStorage.getItem(schemaKeyOf(base, rem.version, rem.hash));
    } catch { /* storage blocked: probe */ }
    if (!kept) e.SchemaProbe = ask(url, SchemaProbe);
  } catch { /* the data layer asks for itself */ }
}
