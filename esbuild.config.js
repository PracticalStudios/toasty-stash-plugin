// SKELETON-OWNED. Build: one small classic entry script, one stylesheet, and an ES-module app folder with
// one file per screen plus shared chunks. Output: plugin/dist/ (override: TOASTY_OUT=<dir>).
//
//   dist/toasty-stash.js          classic script (Stash joins all ui.javascript files into one URL, so it must be a
//                                 classic script). Registers one route per screen from the generated manifest and
//                                 loads a screen with import() when its route is first shown.
//   dist/toasty-stash.css         the shell stylesheet (every Stash page); dist/app/screens.css the screens stylesheet (see below)
//   dist/app/screens/<name>.js    one ES module per src/screens/<Name>.tsx (default export = component)
//   dist/app/boot.js              only if src/shell/boot.ts exists: loaded once at plugin start
//   dist/app/chunks/*.js          code shared by two or more entries: each module of src/ exists ONCE at run time
//
// React and the other libraries Stash provides are read from PluginApi at run time, never bundled.
// Adding a screen = adding src/screens/<Name>.tsx; nothing else changes (src/entry.ts is never edited).
// A screen may declare extra routes: `export const routes = ["/plugins/toasty/feed", "/plugins/toasty/feed/:id"];`
// (a literal array of strings; default is "/plugins/toasty/<lowercase file name>").
//
// Env (for tests): TOASTY_OUT, TOASTY_SCREENS_DIR, TOASTY_BOOT_FILE (all optional).
const esbuild = require("esbuild");
const fs = require("fs");
const path = require("path");
const { scaleRemPlugin } = require("./tools/remPlugin.cjs");
const { planTies, tiePlugin, norm: tieNorm } = require("./tools/chunkTies.cjs");

const watch = process.argv.includes("--watch");
const root = __dirname;
const out = path.resolve(process.env.TOASTY_OUT || path.join(root, "plugin", "dist"));
const screensDir = path.resolve(process.env.TOASTY_SCREENS_DIR || path.join(root, "src", "screens"));
const bootFile = path.resolve(process.env.TOASTY_BOOT_FILE || path.join(root, "src", "shell", "boot.ts"));
// Scene open: two app modules besides the screens. dist/app/sceneopen/off.js (src/sceneopen/off.ts: tells the shell when the glue falls back) and dist/app/sceneopen/stub.js (src/sceneopen/stub.ts: the stubs' logic and the
// failure state; the entry script's tiny glue loads it on the first scene draw) and dist/app/sceneopen/takeover.js
// (src/sceneopen/Takeover.tsx, default export { Page, Player }; the stub loads it). Neither is a screen or wrapped in SafeBoundary
// (the stub's boundaries catch). The entry registers its two patches only when the shell and both files exist (manifest.takeover).
// Env (tests): TOASTY_TAKEOVER_FILE, TOASTY_STUB_FILE.
const stubFile = path.resolve(process.env.TOASTY_STUB_FILE || path.join(root, "src", "sceneopen", "stub.ts"));
const takeoverFile = path.resolve(process.env.TOASTY_TAKEOVER_FILE || path.join(root, "src", "sceneopen", "Takeover.tsx"));
// The early starter (src/early.ts): built on its own (no splitting) to dist/app/early.js; not part of the start-up budget. Env (tests): TOASTY_EARLY_FILE.
const earlyFile = path.resolve(process.env.TOASTY_EARLY_FILE || path.join(root, "src", "early.ts"));
const build = new Date().toISOString().replace(/\D/g, "").slice(0, 14);

// PluginApi.libraries names are Stash's (see src/stash/pluginApi.d.ts).
const globals = {
  react: "PluginApi.React",
  "react-dom": "PluginApi.ReactDOM",
  "@apollo/client": "PluginApi.libraries.Apollo",
  "react-bootstrap": "PluginApi.libraries.Bootstrap",
  "react-router-dom": "PluginApi.libraries.ReactRouterDOM",
  "react-intl": "PluginApi.libraries.Intl",
  "@fortawesome/react-fontawesome": "PluginApi.libraries.ReactFontAwesome",
  "@fortawesome/free-solid-svg-icons": "PluginApi.libraries.FontAwesomeSolid",
  "@fortawesome/free-regular-svg-icons": "PluginApi.libraries.FontAwesomeRegular",
  "@fortawesome/free-brands-svg-icons": "PluginApi.libraries.FontAwesomeBrands",
  mousetrap: "PluginApi.libraries.Mousetrap",
  "react-select": "PluginApi.libraries.ReactSelect",
  "@ant-design/react-slick": "PluginApi.libraries.ReactSlick",
};

const stashGlobals = {
  name: "stash-globals",
  setup(b) {
    const esc = (k) => k.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
    const filter = new RegExp("^(" + Object.keys(globals).map(esc).join("|") + ")$");
    // PluginApi.libraries exposes each library's top-level module only (src/stash/pluginApi.d.ts), so a subpath import
    // (react-bootstrap/Modal, @apollo/client/cache, react-router-dom/index ...) would silently bundle a SECOND copy of the
    // library next to Stash's own, with its own contexts. Make it an error.
    const subFilter = new RegExp("^(" + Object.keys(globals).map(esc).join("|") + ")/");
    b.onResolve({ filter: subFilter }, (a) => {
      const pkg = Object.keys(globals).find((k) => a.path.startsWith(k + "/"));
      return {
        errors: [{ text: `"${a.path}" is a subpath import of "${pkg}", which Stash provides at run time as ${globals[pkg]} (top-level module only). Import from "${pkg}" instead, e.g. import { Name } from "${pkg}". (For react: use classic JSX with import * as React from "react"; there is no react/jsx-runtime.)` }],
      };
    });
    b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "stash-global" }));
    b.onLoad({ filter: /.*/, namespace: "stash-global" }, (a) => ({
      contents: `module.exports = ${globals[a.path]};`,
      loader: "js",
    }));
  },
};

function screens() {
  if (!fs.existsSync(screensDir)) return [];
  return fs
    .readdirSync(screensDir)
    .filter((f) => /^[A-Za-z][A-Za-z0-9]*\.tsx?$/.test(f))
    .sort()
    .map((f) => {
      const file = path.join(screensDir, f);
      const base = path.basename(f).replace(/\.tsx?$/, "");
      const name = base.toLowerCase();
      const src = fs.readFileSync(file, "utf8");
      const m = src.match(/export\s+const\s+routes\s*=\s*\[([^\]]*)\]/);
      const routes = m ? [...m[1].matchAll(/["'`]([^"'`]+)["'`]/g)].map((x) => x[1]) : ["/plugins/toasty/" + name];
      for (const r of routes) {
        if (!r.startsWith("/plugins/toasty/")) throw new Error(`${f}: route "${r}" must start with /plugins/toasty/`);
      }
      return { name, file, routes };
    });
}

// Virtual entry "toasty-screen:<name>": re-exports the screen wrapped in SafeBoundary (render errors never blank Stash).
const screenWrapPlugin = (byName, ties) => ({
  name: "toasty-screen-wrap",
  setup(b) {
    b.onResolve({ filter: /^toasty-screen:/ }, (a) => ({ path: a.path, namespace: "toasty-screen" }));
    b.onLoad({ filter: /.*/, namespace: "toasty-screen" }, (a) => {
      const file = JSON.stringify(byName[a.path.slice("toasty-screen:".length)].replace(/\\/g, "/"));
      const boundary = JSON.stringify(path.join(root, "src", "stash", "SafeBoundary").replace(/\\/g, "/"));
      // The screens side registers the app's and the web's full text tables for resolveText() (src/ui/registerAppText.ts);
      // the boot script never imports it (the app's table is about 150 KB and must not load on Stash's own pages).
      const registerTexts = JSON.stringify(path.join(root, "src", "ui", "registerAppText").replace(/\\/g, "/"));
      return {
        contents:
          `import * as React from "react"; import C from ${file}; import { SafeBoundary } from ${boundary}; import ${registerTexts};\n` +
          `export default function ToastyScreen(props) { return React.createElement(SafeBoundary, null, React.createElement(C, props)); }` +
          (ties ? (ties.virt.get(a.path) || []).map((i) => `\nimport "toasty-tie:${i}";`).join("") : ""),
        resolveDir: root,
        loader: "ts",
      };
    });
  },
});

const manifestPlugin = (manifest) => ({
  name: "toasty-manifest",
  setup(b) {
    b.onResolve({ filter: /^toasty:manifest$/ }, () => ({ path: "manifest", namespace: "toasty-manifest" }));
    b.onLoad({ filter: /.*/, namespace: "toasty-manifest" }, () => ({
      contents: `export default ${JSON.stringify(manifest)};`,
      loader: "js",
    }));
  },
});

// Every `rem` length of both stylesheets is multiplied by 16/14 while they are built (tools/stashRoot.cjs; the source files stay as
// copied from the prototype): Stash's own stylesheet sets `html { font-size: 14px }`, the prototype runs at 16 px.
// Two stylesheets, chosen by FILE NAME (nobody edits this file to add a stylesheet):
//   shell    (dist/toasty-stash.css, loaded on every Stash page): src/styles.css, src/core/tokens.css, then every
//            src/ui/**/<name>.shell.css, sorted by path.
//   screens  (dist/app/screens.css, loaded once when one of our own screens is first shown, with the screens script):
//            every other src/ui/**/*.css, sorted by path.
// "Sorted by path" = the path relative to src/ui with "/" separators, compared as plain strings (no locale).
// A directory is walked at any depth. Env (tests): TOASTY_UI_DIR replaces src/ui.
const uiDir = path.resolve(process.env.TOASTY_UI_DIR || path.join(root, "src", "ui"));
function uiCssFiles() {
  const found = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.name.endsWith(".css")) found.push(full);
    }
  };
  if (fs.existsSync(uiDir)) walk(uiDir);
  const key = (f) => path.relative(uiDir, f).split(path.sep).join("/");
  found.sort((x, y) => (key(x) < key(y) ? -1 : key(x) > key(y) ? 1 : 0));
  return {
    shell: found.filter((f) => f.endsWith(".shell.css")),
    screens: found.filter((f) => !f.endsWith(".shell.css")),
  };
}
// The looks other than Toasty (src/core/tokens.css, between "toasty:looks-start" and "toasty:looks-end" comments) are not in
// the shell stylesheet: they go to dist/app/looks.css, loaded on demand when a look is chosen (src/shell/looks.ts). The source
// file keeps every look (the gallery and the test harnesses read it whole).
const LOOKS_RE = /\/\*\s*toasty:looks-start[\s\S]*?toasty:looks-end\s*\*\//g;
// The tokens no shell rule and no boot code reads sit between "toasty:screens-start" and "toasty:screens-end" comments: they go to
// the screens stylesheet instead (start-up size budget). Same selector and values as before; only the file they are in changes.
const SCREENS_RE = /\/\*\s*toasty:screens-start[\s\S]*?toasty:screens-end\s*\*\//g;
const tokensFile = path.join(root, "src", "core", "tokens.css");
const { scaleRem } = require("./tools/stashRoot.cjs");
function tokensPart(which) {
  return {
    name: "toasty-tokens-" + which,
    setup(b) {
      b.onLoad({ filter: /tokens\.css$/ }, (a) => {
        if (path.resolve(a.path).toLowerCase() !== path.resolve(tokensFile).toLowerCase()) return undefined;
        const text = fs.readFileSync(a.path, "utf8");
        const part = which === "shell" ? text.replace(LOOKS_RE, "").replace(SCREENS_RE, "") : (text.match(which === "screens" ? SCREENS_RE : LOOKS_RE) || []).join("\n");
        return { contents: scaleRem(part), loader: "css" };
      });
    },
  };
}
const importList = (files) => {
  const rel = (p) => JSON.stringify(path.resolve(p).split(path.sep).join("/"));
  return files.map((p) => `@import ${rel(p)};`).join("\n");
};
function shellCssImports() {
  const tokens = [path.join(root, "src", "core", "tokens.css")].filter(fs.existsSync);
  return importList([path.join(root, "src", "styles.css"), ...tokens, ...uiCssFiles().shell]);
}
function screensCssImports() {
  return importList([...(fs.existsSync(tokensFile) ? [tokensFile] : []), ...uiCssFiles().screens]);
}

// Fonts (src/ui/fonts/*.woff2 + license) are copied to dist/app/fonts/; stylesheets reach them by the relative address
// "assets/app/fonts/<file>" (from /plugin/toasty-stash/css), which esbuild must leave untouched.
const FONT_EXTERNAL = ["assets/app/fonts/*"];
function copyFonts(outDir) {
  const src = path.join(root, "src", "ui", "fonts");
  if (fs.existsSync(src)) fs.cpSync(src, path.join(outDir, "app", "fonts"), { recursive: true });
}

const common = {
  bundle: true,
  target: ["es2020"],
  platform: "browser",
  minify: !watch,
  sourcemap: watch ? "inline" : false,
  jsx: "transform",
  jsxFactory: "React.createElement",
  jsxFragment: "React.Fragment",
  define: { "process.env.NODE_ENV": '"production"', __TOASTY_BUILD__: JSON.stringify(build) },
  logLevel: "warning",
};

// Fails the build when a source module is present in two output files (it would exist twice at run time).
function assertSingleCopies(...metas) {
  const seen = new Map();
  const outputs = Object.assign({}, ...metas.map((m) => m.outputs));
  for (const [outFile, o] of Object.entries(outputs)) {
    if (!outFile.endsWith(".js")) continue;
    for (const [inFile, i] of Object.entries(o.inputs)) {
      if (!(i.bytesInOutput > 0)) continue;
      if (inFile.startsWith("stash-global:") || inFile.startsWith("toasty-manifest:")) continue;
      if (!seen.has(inFile)) seen.set(inFile, []);
      seen.get(inFile).push(outFile);
    }
  }
  const dup = [...seen].filter(([, files]) => files.length > 1);
  if (dup.length) {
    throw new Error("modules present in more than one output file:\n" + dup.map(([i, f]) => `  ${i}: ${f.join(", ")}`).join("\n"));
  }
}

// Fails when any input from a library Stash provides is in an output (it must only ever be read from PluginApi).
function assertNoStashLibraries(...metas) {
  const bad = [];
  for (const m of metas) {
    for (const [outFile, o] of Object.entries(m.outputs)) {
      for (const inFile of Object.keys(o.inputs)) {
        const mt = inFile.replace(/\\/g, "/").match(/node_modules\/((?:@[^/]+\/)?[^/]+)\//);
        if (mt && globals[mt[1]]) bad.push(`${mt[1]} (${inFile}) in ${outFile}`);
      }
    }
  }
  if (bad.length) throw new Error("code of libraries that Stash provides was bundled:\n  " + bad.join("\n  "));
}

// Bytes a Stash page that is NOT ours loads: the entry script, the stylesheet, and src/shell/boot.ts with everything it
// imports statically. Budget: package.json toasty.budgets.stashPageBytes (plan B9: 100 KB minified on every page; raised to 128 KiB on 2026-11-14 for the theme sheet and to 132 KiB on 2026-12-22 for the combined launch branch: see ref/CONVENTIONS.md).
function stashPageBytes(entryBytes, cssBytes, appMeta) {
  let boot = 0, bootFiles = 0;
  const outs = appMeta ? appMeta.outputs : {};
  const key = Object.keys(outs).find((k) => /\/app\/boot\.js$/.test(k.replace(/\\/g, "/")));
  if (key) {
    const seen = new Set();
    const walk = (k) => {
      if (seen.has(k) || !outs[k]) return;
      seen.add(k);
      boot += outs[k].bytes;
      for (const i of outs[k].imports) if (i.kind === "import-statement") walk(i.path);
    };
    walk(key);
    bootFiles = seen.size;
  }
  return { entryBytes, cssBytes, boot, bootFiles, total: entryBytes + cssBytes + boot };
}

// A build that passed every check leaves this file next to the output folder as its very last step; tools/stage-plugin.mjs
// refuses to stage without it, so the files of a refused build (written before the checks ran) are never installed.
const okMarker = out + ".build-ok";

async function run() {
  fs.rmSync(okMarker, { force: true }); // very first step: a stale marker of an earlier good build must not vouch for this one
  fs.rmSync(out, { recursive: true, force: true });
  const list = screens();
  const hasBoot = fs.existsSync(bootFile);
  const screensCssFiles = uiCssFiles().screens;
  const hasTakeover = hasBoot && fs.existsSync(takeoverFile) && fs.existsSync(stubFile); // the takeover needs the shell (boot.js) as its frame
  // The early starter (src/early.ts -> dist/app/early.js) and the merged shared chunks (tools/chunkTies.cjs) belong to the full build (with the shell).
  const hasEarly = hasBoot && fs.existsSync(earlyFile);
  const manifest = { build, boot: hasBoot, takeover: hasTakeover, early: hasEarly, screensCss: screensCssFiles.length > 0, screens: list.map((s) => ({ name: s.name, routes: s.routes })) };

  const entryJob = {
    ...common,
    format: "iife",
    entryPoints: [path.join(root, "src", "entry.ts")],
    outfile: path.join(out, "toasty-stash.js"),
    metafile: true,
    plugins: [stashGlobals, manifestPlugin(manifest)],
  };
  const cssJob = {
    ...common,
    stdin: { contents: shellCssImports(), resolveDir: root, loader: "css" },
    plugins: [tokensPart("shell"), scaleRemPlugin()],
    external: FONT_EXTERNAL,
    outfile: path.join(out, "toasty-stash.css"),
  };
  const screensCssJob = {
    ...common,
    stdin: { contents: screensCssImports(), resolveDir: root, loader: "css" },
    plugins: [tokensPart("screens"), scaleRemPlugin()],
    external: FONT_EXTERNAL,
    outfile: path.join(out, "app", "screens.css"),
  };
  const hasLooks = fs.existsSync(tokensFile) && LOOKS_RE.test(fs.readFileSync(tokensFile, "utf8"));
  LOOKS_RE.lastIndex = 0;
  const looksJob = {
    ...common,
    stdin: { contents: importList([tokensFile]), resolveDir: root, loader: "css" },
    plugins: [tokensPart("looks"), scaleRemPlugin()],
    outfile: path.join(out, "app", "looks.css"),
  };
  const entryPoints = {};
  const byName = {};
  for (const s of list) { entryPoints["screens/" + s.name] = "toasty-screen:" + s.name; byName[s.name] = s.file; }
  if (hasBoot) entryPoints["boot"] = bootFile;
  if (hasTakeover) {
    entryPoints["sceneopen/stub"] = stubFile;
    entryPoints["sceneopen/off"] = path.join(root, "src", "sceneopen", "off.ts");
    entryPoints["sceneopen/takeover"] = takeoverFile;
  }
  const appJob = {
    ...common,
    format: "esm",
    splitting: true,
    entryPoints,
    outdir: path.join(out, "app"),
    chunkNames: "chunks/[name]-[hash]",
    metafile: true,
    plugins: [screenWrapPlugin(byName), stashGlobals],
  };

  copyFonts(out);
  if (watch) {
    for (const j of [entryJob, cssJob, ...(screensCssFiles.length ? [screensCssJob] : []), appJob]) await (await esbuild.context(j)).watch();
    console.log("Watching...");
    return;
  }
  const er = await esbuild.build(entryJob);
  await esbuild.build(cssJob);
  if (hasLooks) await esbuild.build(looksJob);
  if (screensCssFiles.length) await esbuild.build(screensCssJob);
  let appOutputs = {};
  let appMeta = null;
  if (Object.keys(entryPoints).length) {
    let r;
    if (hasEarly && !process.env.TOASTY_NO_TIES) {
      // Plan on builds that are not written, then write the last one (an earlier pass's chunks must not stay in the output folder).
      // Screens no link or button leads to may load more than before (tools/chunkTies.cjs): blank (the build's test screen) and the gallery page while it is the placeholder (src/viewer/flag.ts PLUGIN_GALLERY_PAGE = false).
      const flagFile = path.join(root, "src", "viewer", "flag.ts");
      const exempt = ["blank"].concat(fs.existsSync(flagFile) && /PLUGIN_GALLERY_PAGE\s*=\s*false/.test(fs.readFileSync(flagFile, "utf8")) ? ["gallery"] : []);
      const state = { root, ties: new Map(), inject: new Map(), virt: new Map() };
      const planJob = { ...appJob, write: false, plugins: [screenWrapPlugin(byName, state), stashGlobals, tiePlugin(state)] };
      let meta = (await esbuild.build({ ...planJob, plugins: [screenWrapPlugin(byName), stashGlobals] })).metafile;
      for (let pass = 0; pass < 6; pass++) {
        const plan = planTies(meta, root, pass === 0 ? console.log : null, exempt, state);
        if (!plan.length) break;
        for (const g of plan) {
          const id = String(state.ties.size);
          state.ties.set(id, g);
          for (const e of g.entries) {
            const ep = meta.outputs[e].entryPoint;
            const target = ep.startsWith("toasty-screen:") ? state.virt : state.inject;
            const k = ep.startsWith("toasty-screen:") ? ep.replace(/^toasty-screen:/, "") : tieNorm(path.resolve(root, ep)); // the metafile names a virtual entry "<namespace>:<path>"
            if (!target.has(k)) target.set(k, []);
            target.get(k).push(id);
          }
        }
        meta = (await esbuild.build(planJob)).metafile;
      }
      r = await esbuild.build({ ...appJob, plugins: planJob.plugins });
    } else {
      r = await esbuild.build(appJob);
    }
    appMeta = r.metafile;
    assertSingleCopies(er.metafile, r.metafile);
    assertNoStashLibraries(er.metafile, r.metafile);
    appOutputs = r.metafile.outputs;
    fs.writeFileSync(out + ".meta.json", JSON.stringify(r.metafile));
    if (hasEarly) {
      // For each screen: its module and every chunk it imports (statically, transitively), as paths under dist/app: what the early starter preloads.
      const outs = r.metafile.outputs;
      const rel = (k) => k.replace(/\\/g, "/").slice(k.replace(/\\/g, "/").lastIndexOf("/app/") + 5);
      const lists = {};
      for (const s of list) {
        const key = Object.keys(outs).find((k) => rel(k) === `screens/${s.name}.js`);
        if (!key) continue;
        const seen = new Set();
        const stack = [key];
        while (stack.length) {
          const x = stack.pop();
          if (seen.has(x) || !outs[x]) continue;
          seen.add(x);
          for (const i of outs[x].imports) if (i.kind === "import-statement") stack.push(i.path);
        }
        lists[s.name] = [rel(key), ...[...seen].filter((k) => k !== key).sort((a, b) => outs[b].bytes - outs[a].bytes).map(rel)];
      }
      const er2 = await esbuild.build({
        ...common,
        format: "esm",
        entryPoints: [earlyFile],
        outfile: path.join(out, "app", "early.js"),
        metafile: true,
        define: { ...common.define, __TOASTY_PRELOAD__: JSON.stringify(lists) },
        plugins: [stashGlobals, manifestPlugin(manifest)],
      });
      assertNoStashLibraries(er2.metafile);
      fs.writeFileSync(out + ".early-meta.json", JSON.stringify(er2.metafile));
    }
  } else {
    assertNoStashLibraries(er.metafile);
  }
  const size = (f) => fs.statSync(f).size;
  const rows = [["toasty-stash.js", size(path.join(out, "toasty-stash.js"))], ["toasty-stash.css", size(path.join(out, "toasty-stash.css"))]];
  const screensCssBytes = screensCssFiles.length ? size(path.join(out, "app", "screens.css")) : 0;
  if (screensCssFiles.length) rows.push(["app/screens.css", screensCssBytes]);
  if (hasLooks) rows.push(["app/looks.css (on demand)", size(path.join(out, "app", "looks.css"))]);
  for (const [f, o] of Object.entries(appOutputs)) if (f.endsWith(".js")) rows.push([f.slice(f.lastIndexOf("/app/") + 1), o.bytes]);
  console.log(`Build complete (${build}) -> ${path.relative(root, out) || out}`);
  for (const [n, b] of rows) console.log(`  ${String(b).padStart(8)} B  ${n}`);
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const budget = pkg.toasty.budgets.stashPageBytes;
  const p = stashPageBytes(rows[0][1], rows[1][1], appMeta);
  console.log(`  Stash page that is not ours loads: entry ${p.entryBytes} B + css ${p.cssBytes} B + boot ${p.boot} B (${p.bootFiles} file(s)) = ${p.total} B of ${budget} B budget; screens stylesheet ${screensCssBytes} B (loaded only with our own screens, not counted)`);
  if (p.total > budget) throw new Error(`a Stash page that is not ours would load ${p.total} B, over the ${budget} B budget (src/shell/boot.ts must not import the full strings table or other large modules; see ref/CONVENTIONS.md)`);
  fs.writeFileSync(okMarker, "build ok " + new Date().toISOString()); // very last step: every check passed
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
