// Fewer, larger shared chunks (cold-start speed). esbuild's code splitting makes one chunk per distinct SET of entries that reach a
// module, so 14 entries give about 125 shared chunks; a screen then needs 50-70 files, and a browser fetches only 6 at a time per server
// (HTTP/1.1, which Stash speaks unless a reverse proxy adds TLS), so a cold screen is 10-17 sequential waves of requests.
//
// This plan merges chunks whose sets nearly agree. It never moves code by hand: a chunk's modules are made reachable from the entries of the
// other chunk by one "tie" module per group (`import "<module>"` for each member, imported by every entry that uses any member). esbuild then
// sees the same set for all members and writes one file. A merge costs the entries that did not use a member the bytes of that member, and
// saves one request for each entry that used both; it is taken only when that saves more than it costs (a request counts as REQUEST_KB).
//
// Never merged: chunks that the shell (boot.js) reaches (the start-up budget on Stash's own pages); chunks that are themselves lazy
// (dynamic import) entries; modules whose top level is not pure (tools/sideEffects.cjs: parsed, not pattern-matched; unsure = effectful) may only run in the entries that import them today (effMax), because a tie runs a module's top
// level in entries that did not import it before.
const fs = require("fs");
const { topLevelEffect } = require("./sideEffects.cjs");
const path = require("path");

const GROWTH_KB = 100; // a screen
const LAZY_DELTA_KB = 20; // a window, menu, viewer or settings section: its first open must not wait for more than this many extra KB, from any screen that opens it
const REQUEST_KB = 150;

const libFlag = new Map();
function pureLibrary(file) {
  const f = file.replace(/\\/g, "/");
  const i = f.lastIndexOf("/node_modules/");
  if (i < 0) return false;
  const m = /^((?:@[^/]+\/)?[^/]+)/.exec(f.slice(i + 14));
  if (!m) return false;
  const dir = f.slice(0, i + 14) + m[1];
  if (!libFlag.has(dir)) {
    let v = false;
    try { v = JSON.parse(fs.readFileSync(dir + "/package.json", "utf8")).sideEffects === false; } catch { /* no flag */ }
    libFlag.set(dir, v);
  }
  return libFlag.get(dir);
}

function norm(p) { return path.resolve(p).split(path.sep).join("/").toLowerCase(); }

/** meta: esbuild metafile of the app build; root: repo root; exempt: screen names that may grow (unreachable ones); ctx: an object kept by the caller across passes.
 *  Returns [{ members: [abs input paths], entries: [output keys] }] or []. The plan is made on a model of the build: for every chunk the set of entries that load it
 *  (a bit mask); a merge adds the merged set to the chunks of both groups AND to every chunk they import, which is how esbuild will see it, and the extra
 *  bytes every entry (and every first open of a lazy entry from a screen) would load are counted from that. */
function planTies(meta, root, log, exempt, ctx) {
  const outs = meta.outputs;
  const norm2 = (k) => k.replace(/\\/g, "/");
  const keys = Object.keys(outs).filter((k) => k.endsWith(".js"));
  const isEntry = (k) => !!outs[k].entryPoint;
  const entries = keys.filter(isEntry);
  const bit = new Map(entries.map((e, i) => [e, 1n << BigInt(i)]));
  const reach = new Map(keys.map((k) => [k, 0n]));
  const deps = new Map(); // chunk -> chunks it imports statically (transitively, itself included)
  const closureOf = (k) => {
    if (deps.has(k)) return deps.get(k);
    const seen = new Set();
    const stack = [k];
    while (stack.length) {
      const x = stack.pop();
      if (seen.has(x) || !outs[x]) continue;
      seen.add(x);
      for (const i of outs[x].imports) if (i.kind === "import-statement") stack.push(i.path);
    }
    const r = [...seen];
    deps.set(k, r);
    return r;
  };
  for (const e of entries) for (const x of closureOf(e)) reach.set(x, reach.get(x) | bit.get(e));
  const has = (m, e) => (m & bit.get(e)) !== 0n;
  const list = (m) => entries.filter((e) => has(m, e));
  const bootKey = entries.find((k) => /\/app\/boot\.js$/.test(norm2(k)));
  const isScreen = (e) => /\/screens\//.test(norm2(e));
  const isSceneOpen = (e) => /\/sceneopen\//.test(norm2(e));
  const weight = (e) => (isScreen(e) || isSceneOpen(e) ? 1 : 0.25); // a lazily imported chunk is loaded less often than a screen
  const kb = (k) => outs[k].bytes / 1024;
  // What an entry loads today, in KB.
  const loads = (cur) => { const m = new Map(entries.map((e) => [e, 0])); for (const k of keys) for (const e of entries) if (has(cur.get(k), e)) m.set(e, m.get(e) + kb(k)); return m; };
  const closure = loads(reach);
  const charge = (e) => weight(e) * Math.min(2, Math.max(1, 500 / Math.max(1, closure.get(e))));
  // No screen a person can reach is made to load more than GROWTH_KB it did not load before (over all merges and passes). Exempt screens (the caller's list:
  // no link or button leads to them) may grow.
  const guarded = new Set(entries.filter((e) => isScreen(e) && !(exempt || []).some((n) => norm2(e).endsWith("/screens/" + n + ".js"))));
  if (ctx && !ctx.base) ctx.base = new Map(closure);
  const grew = new Map([...guarded].map((e) => [e, ctx ? Math.max(0, closure.get(e) - (ctx.base.get(e) || 0)) : 0]));
  // First open of a lazy entry L (a menu, window, viewer, settings section) from a screen s that can import it dynamically costs the KB L needs that neither s nor the
  // shell (boot, loaded on every page of ours) has loaded: delta(s, L). L is reachable from s when a chunk in s's own closure imports it, or when a chunk of the
  // shell's closure does (the shell is part of every screen: BuildStatus is opened by the top strip on every page). A merge may only add to a delta while it
  // stays within LAZY_DELTA_KB over all merges and passes.
  const pairs = [];
  {
    const seenP = new Set();
    const bootBit = bootKey ? bit.get(bootKey) : 0n;
    for (const pk of keys) for (const i of outs[pk].imports) {
      if (i.kind !== "dynamic-import" || !outs[i.path] || !isEntry(i.path)) continue;
      const fromShell = !!bootKey && has(reach.get(pk), bootKey);
      for (const s of entries) {
        if (!(isScreen(s) || isSceneOpen(s)) || s === i.path) continue;
        const withShell = isScreen(s) || /\/sceneopen\/takeover\.js$/.test(norm2(s)); // the stub and off entries run before (or without) the shell
        if (!((withShell && fromShell) || has(reach.get(pk), s))) continue;
        const key = s + ">" + i.path;
        if (!seenP.has(key)) { seenP.add(key); pairs.push({ key, sb: withShell ? bit.get(s) | bootBit : bit.get(s), lb: bit.get(i.path) }); }
      }
    }
  }
  const deltaOf = (p, cur) => { let d = 0; for (const k of keys) { const m = cur.get(k); if ((m & p.lb) !== 0n && (m & p.sb) === 0n) d += kb(k); } return d; };
  if (ctx && !ctx.baseDelta) ctx.baseDelta = new Map(pairs.map((p) => [p.key, deltaOf(p, reach)]));
  const pgrew = new Map(pairs.map((p) => [p.key, ctx ? Math.max(0, deltaOf(p, reach) - (ctx.baseDelta.get(p.key) || 0)) : 0]));
  // Lazy chunks need no rule of their own: esbuild writes every dynamic-import target as an entry chunk (it has an entryPoint in the metafile; 24 of 24 targets on the
  // real builds), and entry chunks are never candidates (isEntry below). A chunk that no entry reaches statically (reach 0) is skipped further down. A chunk imported both
  // statically and dynamically is an ordinary shared chunk: its static importers load it anyway.
  // Where a module with a top-level effect may run: only in entries that import it today (tools/sideEffects.cjs). limit(chunk) = the entries allowed to load it, or null.
  // Entries that load the shell (boot) already ran such a module, so a chunk the boot reaches limits nothing.
  const limit = new Map();
  for (const k of keys) {
    if (bootKey && has(reach.get(k), bootKey)) continue;
    for (const [f, i] of Object.entries(outs[k].inputs || {})) {
      if (!(i.bytesInOutput > 0) || /^[a-z-]+:/i.test(f)) continue;
      const file = path.resolve(root, f);
      if (pureLibrary(file)) continue;
      const why = topLevelEffect(file);
      if (why) { limit.set(k, reach.get(k)); break; }
    }
  }
  const cand = [];
  for (const k of keys) {
    if (isEntry(k) || !/\/chunks\//.test(norm2(k))) continue;
    if (bootKey && has(reach.get(k), bootKey)) continue;
    if (reach.get(k) === 0n) continue;
    // A library marked "sideEffects": false has an `import "x"` dropped by esbuild, so it cannot be tied: it is left out and stays where it is.
    const abs = [];
    for (const [f, i] of Object.entries(outs[k].inputs)) {
      if (!(i.bytesInOutput > 0) || /^[a-z-]+:/i.test(f)) continue;
      const file = path.resolve(root, f);
      if (!pureLibrary(file)) abs.push(file);
    }
    if (abs.length) cand.push({ chunks: [k], members: abs, n: 1 });
  }
  const cur = new Map(reach);
  const setOf = (g) => g.chunks.reduce((m, k) => m | cur.get(k), 0n);
  let groups = cand;
  // The effect of merging a and b: u = the merged set; every chunk they import (and they themselves) gets u. Returns null if that breaks a rule.
  const trial = (a, b) => {
    const u = setOf(a) | setOf(b);
    const dset = new Set();
    for (const k of a.chunks.concat(b.chunks)) for (const d of closureOf(k)) dset.add(d);
    const add = new Map(); // entry -> KB it would newly load
    const dd = [];
    for (const d of dset) {
      const was = cur.get(d), now = was | u;
      if (now === was) continue;
      if (limit.has(d) && (now & ~limit.get(d)) !== 0n) return null; // would run a module with a top-level effect in an entry that does not import it
      dd.push([d, now]);
      const extra = now & ~was;
      for (const e of entries) if ((extra & bit.get(e)) !== 0n) add.set(e, (add.get(e) || 0) + kb(d));
    }
    for (const [e, v] of add) if (guarded.has(e) && grew.get(e) + v > GROWTH_KB) return null;
    const pd = [];
    for (const p of pairs) {
      let inc = 0;
      for (const [d, now] of dd) {
        const was = cur.get(d);
        inc += kb(d) * ((((now & p.lb) !== 0n && (now & p.sb) === 0n) ? 1 : 0) - (((was & p.lb) !== 0n && (was & p.sb) === 0n) ? 1 : 0));
      }
      if (inc > 0) { if (pgrew.get(p.key) + inc > LAZY_DELTA_KB) return null; pd.push([p.key, inc]); }
    }
    return { u, dd, add, pd };
  };
  for (;;) {
    let best = null, bestGain = 0;
    for (let i = 0; i < groups.length; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        const a = groups[i], b = groups[j];
        const sa = setOf(a), sb = setOf(b);
        const both = list(sa & sb);
        const saved = both.reduce((s, e) => s + weight(e), 0) * REQUEST_KB;
        if (saved <= 0) continue;
        const t = trial(a, b);
        if (!t) continue;
        let cost = 0;
        for (const [e, v] of t.add) cost += v * charge(e);
        const gain = saved - cost;
        if (gain > bestGain) { bestGain = gain; best = { i, j, t }; }
      }
    }
    if (!best) break;
    const { i, j, t } = best;
    for (const [d, now] of t.dd) cur.set(d, now);
    for (const [e, v] of t.add) if (guarded.has(e)) grew.set(e, grew.get(e) + v);
    for (const [k, v] of t.pd) pgrew.set(k, pgrew.get(k) + v);
    const a = groups[i], b = groups[j];
    groups = groups.filter((_, x) => x !== i && x !== j);
    groups.push({ chunks: a.chunks.concat(b.chunks), members: a.members.concat(b.members), n: a.n + b.n });
  }
  const plan = groups.filter((g) => g.n > 1).map((g) => ({ members: g.members, entries: list(setOf(g)) }));
  if (log) log(`chunk ties: ${cand.length} candidate chunks -> ${groups.length} groups (${plan.length} merged)`);
  return plan;
}
/** esbuild plugin: applies plans. entryPaths: output key -> absolute path of the entry's input module (virtual "toasty-screen:x" kept as is). */
function tiePlugin(state) {
  return {
    name: "toasty-ties",
    setup(b) {
      b.onResolve({ filter: /^toasty-tie:/ }, (a) => ({ path: a.path, namespace: "toasty-tie" }));
      b.onLoad({ filter: /.*/, namespace: "toasty-tie" }, (a) => {
        const t = state.ties.get(a.path.slice("toasty-tie:".length));
        return { contents: t.members.map((m) => `import ${JSON.stringify(m.replace(/\\/g, "/"))};`).join("\n"), resolveDir: state.root, loader: "js" };
      });
      b.onLoad({ filter: /\.[cm]?[jt]sx?$/ }, (a) => {
        const ids = state.inject.get(norm(a.path));
        if (!ids) return undefined;
        const ext = path.extname(a.path).slice(1);
        const loader = ext === "tsx" ? "tsx" : ext === "ts" ? "ts" : ext === "jsx" ? "jsx" : "js";
        return { contents: fs.readFileSync(a.path, "utf8") + "\n" + ids.map((i) => `import "toasty-tie:${i}";`).join("\n") + "\n", loader, resolveDir: path.dirname(a.path) };
      });
    },
  };
}

module.exports = { planTies, tiePlugin, norm };
