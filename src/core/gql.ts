/**
 * D-01 gql.ts: the one GraphQL client (interface: src/core/api.ts GqlClient; rules: ref/DATA-CONTRACT.md rules 1, 10, 11 and
 * "Adapting a document to the server's version"; app: data/graphql/schema_compat.dart, schema_compat_link.dart).
 *
 * Callers send the contract's 0.31.1 texts by operation name and always get the 0.31.1 result shape. Inside this file:
 *   1. the server's version and build hash (Version), then the schema (SchemaProbe), learned once per version and hash and kept
 *      in Platform.kv (a compact form of the answer, about 90 KB against 227 KB measured);
 *   2. the document is pruned of every selection and argument the schema lacks (fragments walked, unused fragments and
 *      variables dropped); an unchanged document is sent as written;
 *   3. input keys the server's input types lack are dropped from the variables, at any depth;
 *   4. what was pruned is put back in the answer by response path (COMPAT_FILL_DEFAULTS, else null);
 *   5. an "invalid sort: KEY" refusal is remembered for the session and the request is repeated once with the entity's fallback.
 * Nothing here throws for an expected failure: every call resolves with a Result (seam S2).
 *
 * Only types are imported from api.ts (seam S1). Browser features come through Platform.
 */
import { Kind, parse, print } from "graphql";
import type {
  DocumentNode, FieldNode, FragmentDefinitionNode, OperationDefinitionNode, SelectionNode, SelectionSetNode, TypeNode,
} from "graphql";
import type {
  Answer, AnswerMeta, Data, GqlClient, Online, Platform, RequestOptions, Result, ServerInfo, ToastyError, Variables,
} from "./api";
import {
  COMPAT_FILL_DEFAULTS, FALLBACK_SORT_KEYS, FIND_FIELD_ENTITY, INVALID_SORT_PATTERN, OPERATIONS, SchemaProbe,
  WRITE_OPERATIONS,
} from "./contract";
import type { OperationName, SchemaProbeResult, SchemaProbeTypeRef, VersionResult } from "./contract";
import {
  errorFacts, errorFromGraphql, errorFromStatus, errorFromThrown, fail, ok, toastyError,
} from "./errors";
import type { SessionWatch } from "./api";
import type { OnlineTracker } from "./online";
import { parseRemembered, rememberedText, schemaKeyOf, serverKeyOf } from "./schemaKeys";

// =====================================================================================================================
// Budgets (DATA-CONTRACT rule 10: "the data layer D-01 sets them"). Not measurements; a caller overrides with timeoutMs.
// =====================================================================================================================

export const READ_TIMEOUT_MS = 15_000; // the app's preload scene read (RD-100)
export const WRITE_TIMEOUT_MS = 30_000; // BACKEND-CONTRACT 1.4 writes
export const PROBE_TIMEOUT_MS = 30_000; // the probe answer is about 230 KB
export const VERSION_TIMEOUT_MS = 10_000;
export const STALE_CHECK_WAIT_MS = 2_000; // longest an answer that used a remembered schema waits for the version check

/** The GraphQL address: the page's base (an absolute URL, see Platform.baseUrl) plus "graphql". Works under a path prefix. */
export function graphqlUrl(baseUrl: string): string {
  return baseUrl.endsWith("/") ? baseUrl + "graphql" : baseUrl + "/graphql";
}

// =====================================================================================================================
// Transport: one POST with a budget, an abort, and every failure mapped to a ToastyError
// =====================================================================================================================

type Raw =
  | { readonly ok: true; readonly status: number; readonly json: unknown }
  | { readonly ok: false; readonly error: ToastyError };

type Budget<T> =
  | { readonly state: "done"; readonly value: T }
  | { readonly state: "thrown"; readonly error: unknown }
  | { readonly state: "timeout" }
  | { readonly state: "cancelled" };

/** Runs `work` with a timeout and the caller's signal. The whole thing resolves even when a fetch ignores its signal. */
export function withBudget<T>(
  platform: Platform,
  ms: number,
  signal: AbortSignal | undefined,
  work: (signal: AbortSignal) => Promise<T>,
): Promise<Budget<T>> {
  return new Promise<Budget<T>>((resolve) => {
    const ctrl = new AbortController();
    let settled = false;
    let timer: number | undefined;
    const onAbort = (): void => { ctrl.abort(); finish({ state: "cancelled" }); };
    const finish = (r: Budget<T>): void => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) platform.scheduler.clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      resolve(r);
    };
    if (signal) {
      if (signal.aborted) { finish({ state: "cancelled" }); return; }
      signal.addEventListener("abort", onAbort, { once: true });
    }
    timer = platform.scheduler.setTimeout(() => { ctrl.abort(); finish({ state: "timeout" }); }, ms);
    let p: Promise<T>;
    try { p = work(ctrl.signal); } catch (e) { finish({ state: "thrown", error: e }); return; }
    p.then((value) => finish({ state: "done", value }), (error) => finish({ state: "thrown", error }));
  });
}

/** Sleep that ends early (false) when the signal fires. */
export function sleep(platform: Platform, ms: number, signal?: AbortSignal): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    if (signal?.aborted) { resolve(false); return; }
    let timer: number | undefined;
    const onAbort = (): void => { if (timer !== undefined) platform.scheduler.clearTimeout(timer); resolve(false); };
    timer = platform.scheduler.setTimeout(() => { signal?.removeEventListener("abort", onAbort); resolve(true); }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function readBody(res: Response): Promise<unknown> {
  if (typeof res.text === "function") {
    const t = await res.text();
    if (t === "") return undefined;
    try { return JSON.parse(t); } catch { return undefined; }
  }
  try { return await res.json(); } catch { return undefined; }
}

async function postJson(
  platform: Platform,
  query: string,
  variables: Record<string, unknown>,
  budgetMs: number,
  signal: AbortSignal | undefined,
  operation: string,
): Promise<Raw> {
  const url = graphqlUrl(platform.baseUrl);
  const r = await withBudget(platform, budgetMs, signal, async (s) => {
    const res = await platform.fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ query, variables }),
      signal: s,
    });
    return { status: res.status, json: await readBody(res) };
  });
  if (r.state === "cancelled") return { ok: false, error: toastyError("cancelled", "request cancelled", { operation }) };
  if (r.state === "timeout") return { ok: false, error: toastyError("timeout", "no answer in " + budgetMs + " ms", { operation }) };
  if (r.state === "thrown") return { ok: false, error: errorFromThrown(r.error, operation) };
  return interpretAnswer(r.value.status, r.value.json, operation);
}

/** An answer the early starter (src/early.ts) fetched before this code arrived: window.__tsE[operation], taken once. Resolves to null when it failed. */
// window.__tsE is keyed by operation name only: early.ts runs on the same Stash page as this client, so there is one server.
type EarlyAnswer = { status: number; json: unknown } | null;
function takeEarly(operation: string): Promise<EarlyAnswer> | null {
  try {
    const e = (globalThis as unknown as { __tsE?: Record<string, Promise<EarlyAnswer> | undefined> }).__tsE;
    const p = e && e[operation];
    if (!p) return null;
    delete e[operation];
    return p;
  } catch { return null; }
}

function interpretAnswer(status: number, json: unknown, operation: string): Raw {
  if (status === 401) return { ok: false, error: errorFromStatus(401, operation) };
  const body = typeof json === "object" && json !== null && !Array.isArray(json) ? (json as { errors?: unknown; data?: unknown }) : null;
  if (status < 200 || status >= 300) {
    // GraphQL validation failures can arrive with a 4xx status and an errors array: keep the messages.
    if (body && Array.isArray(body.errors) && body.errors.length > 0) {
      return { ok: true, status, json };
    }
    return { ok: false, error: errorFromStatus(status, operation) };
  }
  // a malformed body on a 2xx status (ruling): kind graphql, never unknown
  if (body === null) return { ok: false, error: toastyError("graphql", "the body was not a GraphQL answer (not a JSON object)", { status, operation }) };
  return { ok: true, status, json };
}

// =====================================================================================================================
// The learned schema (adaptation step 1)
// =====================================================================================================================

interface FieldInfo { readonly args: ReadonlyArray<string>; readonly type: string }
type TypeInfo =
  | { readonly k: "O"; readonly f: Readonly<Record<string, FieldInfo>> } // object or interface
  | { readonly k: "I"; readonly f: Readonly<Record<string, string>> } // input object: field name -> named type
  | { readonly k: "U" } // union (selections: __typename and inline fragments only)
  | { readonly k: "S" }; // scalar or enum
interface SchemaInfo {
  readonly v: 1;
  readonly query: string;
  readonly mutation: string | null;
  readonly types: Readonly<Record<string, TypeInfo>>;
}

function namedType(ref: SchemaProbeTypeRef | null | undefined): string {
  let r: SchemaProbeTypeRef | null | undefined = ref;
  while (r) {
    if (r.name) return r.name;
    r = r.ofType;
  }
  return "";
}

function schemaFromProbe(p: SchemaProbeResult): SchemaInfo | null {
  const s = p?.__schema;
  if (!s || !Array.isArray(s.types)) return null;
  const types: Record<string, TypeInfo> = {};
  for (const t of s.types) {
    if (!t || !t.name) continue;
    if (t.kind === "OBJECT" || t.kind === "INTERFACE") {
      const f: Record<string, FieldInfo> = {};
      for (const fld of t.fields ?? []) f[fld.name] = { args: (fld.args ?? []).map((a) => a.name), type: namedType(fld.type) };
      types[t.name] = { k: "O", f };
    } else if (t.kind === "INPUT_OBJECT") {
      const f: Record<string, string> = {};
      for (const fld of t.inputFields ?? []) f[fld.name] = namedType(fld.type);
      types[t.name] = { k: "I", f };
    } else if (t.kind === "UNION") {
      types[t.name] = { k: "U" };
    } else {
      types[t.name] = { k: "S" };
    }
  }
  return { v: 1, query: s.queryType?.name ?? "Query", mutation: s.mutationType?.name ?? null, types };
}

function validSchemaInfo(x: unknown): x is SchemaInfo {
  if (typeof x !== "object" || x === null) return false;
  const o = x as { v?: unknown; query?: unknown; types?: unknown };
  return o.v === 1 && typeof o.query === "string" && typeof o.types === "object" && o.types !== null;
}

// =====================================================================================================================
// Adaptation steps 2 to 4: prune the document, prune the variables, fill the answer
// =====================================================================================================================

interface Removed { readonly path: ReadonlyArray<string>; readonly field: string }
interface PreparedDoc {
  /** The text to send (the original text when nothing was pruned). */
  readonly text: string;
  readonly changed: boolean;
  readonly removed: ReadonlyArray<Removed>;
  /** Declared variables of the (adapted) operation: name -> named type. */
  readonly varTypes: ReadonlyMap<string, string>;
  /** Name of the first root field of the operation (the find* field decides the sort entity). */
  readonly rootField: string | null;
}

function typeNodeName(t: TypeNode): string {
  let x: TypeNode = t;
  while (x.kind !== Kind.NAMED_TYPE) x = x.type;
  return x.name.value;
}

function firstRootField(op: OperationDefinitionNode): string | null {
  for (const s of op.selectionSet.selections) if (s.kind === Kind.FIELD) return s.name.value;
  return null;
}

interface FragResult { readonly def: FragmentDefinitionNode; readonly removed: ReadonlyArray<Removed>; readonly empty: boolean }

function prepareDocument(text: string, schema: SchemaInfo | null): PreparedDoc {
  const doc: DocumentNode = parse(text, { noLocation: true });
  const op = doc.definitions.find((d): d is OperationDefinitionNode => d.kind === Kind.OPERATION_DEFINITION);
  if (!op) return { text, changed: false, removed: [], varTypes: new Map(), rootField: null };
  const rootField = firstRootField(op);
  const declared = new Map<string, string>();
  for (const v of op.variableDefinitions ?? []) declared.set(v.variable.name.value, typeNodeName(v.type));
  if (!schema) return { text, changed: false, removed: [], varTypes: declared, rootField };

  const fragments = new Map<string, FragmentDefinitionNode>();
  for (const d of doc.definitions) if (d.kind === Kind.FRAGMENT_DEFINITION) fragments.set(d.name.value, d);
  const fragDone = new Map<string, FragResult>();
  const inProgress = new Set<string>();
  let changed = false;
  const removed: Removed[] = [];

  function pruneFragment(name: string): FragResult | null {
    const done = fragDone.get(name);
    if (done) return done;
    const def = fragments.get(name);
    if (!def || inProgress.has(name)) return null;
    inProgress.add(name);
    const rem: Removed[] = [];
    const typeName = def.typeCondition.name.value;
    const sel = pruneSet(def.selectionSet, typeName, [], rem);
    inProgress.delete(name);
    const r: FragResult = { def: { ...def, selectionSet: sel }, removed: rem, empty: sel.selections.length === 0 };
    fragDone.set(name, r);
    return r;
  }

  function pruneSet(set: SelectionSetNode, parentType: string | null, path: ReadonlyArray<string>, rem: Removed[]): SelectionSetNode {
    const info = parentType ? schema!.types[parentType] : undefined;
    const out: SelectionNode[] = [];
    for (const s of set.selections) {
      if (s.kind === Kind.FIELD) {
        const name = s.name.value;
        const key = s.alias ? s.alias.value : name;
        if (name === "__typename" || name === "__schema" || name === "__type") { out.push(s); continue; }
        let child: string | null = null;
        let node: FieldNode = s;
        if (info && info.k === "O") {
          const f = info.f[name];
          if (!f) { changed = true; rem.push({ path: [...path, key], field: name }); continue; }
          child = f.type || null;
          if (s.arguments && s.arguments.length > 0) {
            const kept = s.arguments.filter((a) => f.args.includes(a.name.value));
            if (kept.length !== s.arguments.length) { changed = true; node = { ...node, arguments: kept }; }
          }
        }
        if (node.selectionSet) {
          const sub: Removed[] = [];
          const sel = pruneSet(node.selectionSet, child, [...path, key], sub);
          rem.push(...sub);
          if (sel.selections.length === 0) { changed = true; rem.push({ path: [...path, key], field: name }); continue; }
          node = { ...node, selectionSet: sel };
        }
        out.push(node);
      } else if (s.kind === Kind.INLINE_FRAGMENT) {
        const tc = s.typeCondition ? s.typeCondition.name.value : parentType;
        if (tc && !schema!.types[tc]) { changed = true; continue; }
        const sub: Removed[] = [];
        const sel = pruneSet(s.selectionSet, tc, path, sub);
        rem.push(...sub);
        if (sel.selections.length === 0) { changed = true; continue; }
        out.push({ ...s, selectionSet: sel });
      } else {
        const fr = pruneFragment(s.name.value);
        if (fr) {
          for (const r of fr.removed) rem.push({ path: [...path, ...r.path], field: r.field });
          if (fr.empty) { changed = true; continue; }
        }
        out.push(s);
      }
    }
    return { ...set, selections: out };
  }

  const rootType = op.operation === "mutation" ? schema.mutation : op.operation === "query" ? schema.query : null;
  const newSel = pruneSet(op.selectionSet, rootType, [], removed);
  if (!changed) return { text, changed: false, removed: [], varTypes: declared, rootField };

  // Fragments still used, then variables still used.
  const used = new Set<string>();
  const collect = (set: SelectionSetNode): void => {
    for (const s of set.selections) {
      if (s.kind === Kind.FRAGMENT_SPREAD) {
        if (!used.has(s.name.value)) {
          used.add(s.name.value);
          const fr = fragDone.get(s.name.value);
          if (fr) collect(fr.def.selectionSet);
        }
      } else if (s.selectionSet) collect(s.selectionSet);
    }
  };
  collect(newSel);
  const usedVars = new Set<string>();
  const scanValue = (n: unknown): void => {
    if (Array.isArray(n)) { for (const x of n) scanValue(x); return; }
    if (typeof n !== "object" || n === null) return;
    const o = n as { kind?: string; name?: { value: string } };
    if (o.kind === Kind.VARIABLE && o.name) { usedVars.add(o.name.value); return; }
    for (const k of Object.keys(o)) if (k !== "kind") scanValue((o as Record<string, unknown>)[k]);
  };
  scanValue(newSel);
  for (const name of used) { const fr = fragDone.get(name); if (fr) scanValue(fr.def.selectionSet); }
  scanValue(op.directives);

  const varDefs = (op.variableDefinitions ?? []).filter((v) => usedVars.has(v.variable.name.value));
  const newOp: OperationDefinitionNode = { ...op, variableDefinitions: varDefs, selectionSet: newSel };
  const defs: Array<OperationDefinitionNode | FragmentDefinitionNode> = [newOp];
  for (const name of used) { const fr = fragDone.get(name); if (fr) defs.push(fr.def); }
  const varTypes = new Map<string, string>();
  for (const v of varDefs) varTypes.set(v.variable.name.value, typeNodeName(v.type));
  return { text: print({ kind: Kind.DOCUMENT, definitions: defs }), changed: true, removed, varTypes, rootField };
}

function pruneValue(value: unknown, typeName: string, schema: SchemaInfo, dropped: string[]): unknown {
  if (Array.isArray(value)) return value.map((x) => pruneValue(x, typeName, schema, dropped));
  if (typeof value !== "object" || value === null) return value;
  const info = schema.types[typeName];
  if (!info || info.k !== "I") return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    const ft = info.f[k];
    if (ft === undefined) { dropped.push(typeName + "." + k); continue; }
    out[k] = pruneValue(v, ft, schema, dropped);
  }
  return out;
}

function pruneVariables(
  prepared: PreparedDoc,
  vars: Record<string, unknown>,
  schema: SchemaInfo,
  dropped: string[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(vars)) {
    const t = prepared.varTypes.get(name);
    if (t === undefined) {
      if (prepared.changed) continue; // the adapted document no longer declares it
      out[name] = value;
      continue;
    }
    out[name] = pruneValue(value, t, schema, dropped);
  }
  return out;
}

function freshDefault(field: string): unknown {
  if (!Object.prototype.hasOwnProperty.call(COMPAT_FILL_DEFAULTS, field)) return null;
  const d = COMPAT_FILL_DEFAULTS[field];
  return d === null || typeof d !== "object" ? d : JSON.parse(JSON.stringify(d));
}

/** Puts every removed field back at every occurrence of its response path; a missing or null parent is skipped; a key already there stays. */
function fillAnswer(data: unknown, removed: ReadonlyArray<Removed>): void {
  for (const r of removed) {
    const last = r.path.length - 1;
    const visit = (node: unknown, i: number): void => {
      if (Array.isArray(node)) { for (const e of node) visit(e, i); return; }
      if (typeof node !== "object" || node === null) return;
      const rec = node as Record<string, unknown>;
      const key = r.path[i] as string;
      if (i === last) {
        if (!(key in rec)) rec[key] = freshDefault(r.field);
        return;
      }
      visit(rec[key], i + 1);
    };
    visit(data, 0);
  }
}

// =====================================================================================================================
// Sort fallback (adaptation step 5)
// =====================================================================================================================

function baseSortKey(key: string): string {
  return key.startsWith("random_") ? "random" : key;
}
function sortKeyOf(vars: Record<string, unknown>): string | null {
  for (const v of Object.values(vars)) {
    if (typeof v === "object" && v !== null && typeof (v as { sort?: unknown }).sort === "string") return (v as { sort: string }).sort;
  }
  return null;
}
/** The variables with every `sort` set to `key` (removed when null); null when no variable carries a sort. */
function replaceSort(vars: Record<string, unknown>, key: string | null): Record<string, unknown> | null {
  let found = false;
  const out: Record<string, unknown> = {};
  for (const [name, v] of Object.entries(vars)) {
    if (typeof v === "object" && v !== null && !Array.isArray(v) && "sort" in (v as object)) {
      found = true;
      const { sort: _sort, ...rest } = v as Record<string, unknown>;
      void _sort;
      out[name] = key === null ? rest : { ...rest, sort: key };
    } else out[name] = v;
  }
  return found ? out : null;
}
function refusedSortOf(errors: ReadonlyArray<unknown>, rootField: string | null): { entity: string; key: string } | null {
  for (const e of errors) {
    const msg = typeof e === "object" && e !== null ? (e as { message?: unknown }).message : null;
    if (typeof msg !== "string") continue;
    const m = INVALID_SORT_PATTERN.exec(msg);
    if (!m) continue;
    const path = (e as { path?: unknown }).path;
    const root = Array.isArray(path) && path.length > 0 && typeof path[0] === "string" ? (path[0] as string) : rootField;
    const entity = root !== null ? FIND_FIELD_ENTITY[root] ?? (rootField !== null ? FIND_FIELD_ENTITY[rootField] : undefined) : undefined;
    if (!entity) continue;
    return { entity, key: baseSortKey(m[1] as string) };
  }
  return null;
}

// =====================================================================================================================
// The client
// =====================================================================================================================

/** The concrete client: GqlClient plus the entry point StashData needs for documents it builds itself (batches). */
export interface GqlClientInternal extends GqlClient {
  /** Send a document that is not in OPERATIONS (the two batch builders). Same adaptation, errors and online tracking. */
  requestDocument(
    name: string,
    document: string,
    variables: Record<string, unknown>,
    opts?: RequestOptions,
  ): Promise<Result<Answer<unknown>>>;
}

const WRITE_NAMES: ReadonlySet<string> = new Set<string>(WRITE_OPERATIONS);
const PREPARED_CACHE_MAX = 300;

function parseServerVersion(v: string | null | undefined): number {
  const m = /(\d+)\.(\d+)/.exec(v ?? "");
  return m ? Number(m[1]) * 100 + Number(m[2]) : 0;
}

export function createGqlClient(platform: Platform, online: OnlineTracker, session?: SessionWatch): GqlClientInternal {
  const tracker = online;
  const log = platform.log;

  // ---- schema state, once per page load for the version, once per version+hash for the schema
  let infoPromise: Promise<Result<ServerInfo>> | null = null;
  let schemaPromise: Promise<SchemaInfo | null> | null = null;
  let schemaKey = "none";
  const refused = new Map<string, Map<string, string | null>>(); // entity -> refused key -> used instead
  const prepared = new Map<string, PreparedDoc>();

  async function rawQuery(name: string, text: string, vars: Record<string, unknown>, ms: number, signal?: AbortSignal):
    Promise<Result<{ data: unknown }>> {
    let raw: Raw | null = null;
    const started = platform.clock.nowMs();
    let left = ms; // the early request and the ask below share one deadline: at most half of it is spent waiting for the early answer
    const early = takeEarly(name); // the answer to Version / SchemaProbe that was asked for while this code was still loading
    if (early) {
      const w = await withBudget(platform, Math.floor(ms / 2), signal, () => early);
      if (w.state === "cancelled") return fail(toastyError("cancelled", "request cancelled", { operation: name }));
      if (w.state === "done" && w.value) {
        // Only a good answer counts: an HTTP error, a GraphQL error or a body without data is treated as absent and asked again below, exactly as without the early start.
        const e = interpretAnswer(w.value.status, w.value.json, name);
        const b = e.ok ? (e.json as { data?: unknown; errors?: unknown }) : null;
        if (e.ok && b && !(Array.isArray(b.errors) && b.errors.length > 0) && b.data !== undefined && b.data !== null) raw = e;
      }
      // anything else (it failed, took too long or was not a good answer): asked again below, as if it had never been started
    }
    if (!raw) {
      left = Math.max(1, ms - (platform.clock.nowMs() - started));
      raw = await postJson(platform, text, vars, left, signal, name);
    }
    if (!raw.ok) return fail(raw.error);
    const body = raw.json as { data?: unknown; errors?: unknown };
    if (Array.isArray(body.errors) && body.errors.length > 0) return fail(errorFromGraphql(body.errors, name, raw.status));
    if (body.data === undefined || body.data === null) {
      return fail(toastyError("graphql", "the body was not a GraphQL answer (neither data nor errors)", { status: raw.status, operation: name }));
    }
    return ok({ data: body.data });
  }

  function loadInfo(opts?: RequestOptions): Promise<Result<ServerInfo>> {
    if (infoPromise) return infoPromise;
    const p = (async (): Promise<Result<ServerInfo>> => {
      const r = await rawQuery("Version", OPERATIONS.Version.document, {}, opts?.timeoutMs ?? VERSION_TIMEOUT_MS, opts?.signal);
      if (!r.ok) return fail(r.error);
      const v = (r.value.data as VersionResult).version;
      if (!v) return fail(toastyError("unknown", "Version answer has no version object", { operation: "Version" }));
      return ok({ version: v.version ?? "", buildHash: v.hash ?? null, minor: parseServerVersion(v.version) });
    })();
    infoPromise = p;
    p.then((r) => { if (!r.ok && infoPromise === p) infoPromise = null; }, () => { if (infoPromise === p) infoPromise = null; });
    return p;
  }

  // The kept schema for a version and hash, or null (nothing kept, or unreadable).
  function keptSchema(key: string): SchemaInfo | null {
    try {
      const kept = platform.kv.getString(key);
      if (kept) {
        const parsed: unknown = JSON.parse(kept);
        if (validSchemaInfo(parsed)) return parsed;
      }
    } catch { /* unreadable: probe again */ }
    return null;
  }

  // Cold start: the version is not waited for when this browser already learned the schema of the version it saw last at this address.
  // That schema is used at once (the next requests go out in the same breath) while Version is read in the background; if the server
  // reports another version or hash (an upgrade), the kept schema is dropped, the next requests use the new one (probed, or kept
  // for that version), and a request that went out with the old schema and was answered with a GraphQL error is sent again.
  let unverified: Promise<void> | null = null; // set while a remembered schema is in use and the version has not been checked yet
  let schemaGen = 0; // counts the times a remembered schema turned out to be for another version

  function remember(version: string, hash: string | null): void {
    try { platform.kv.setString(serverKeyOf(platform.baseUrl), rememberedText(version, hash)); } catch { /* memory only */ }
  }

  function loadSchema(): Promise<SchemaInfo | null> {
    if (schemaPromise) return schemaPromise;
    const p = (async (): Promise<SchemaInfo | null> => {
      let rem: { version: string; hash: string | null } | null = null;
      try { rem = parseRemembered(platform.kv.getString(serverKeyOf(platform.baseUrl))); } catch { /* none */ }
      if (rem) {
        const was = rem;
        const key = schemaKeyOf(platform.baseUrl, was.version, was.hash);
        const kept = keptSchema(key);
        if (kept) {
          schemaKey = key;
          const check: Promise<void> = loadInfo().then((r) => {
            if (!r.ok) return; // cannot tell now: the remembered schema stays, the next page load asks again
            if (r.value.version === was.version && r.value.buildHash === was.hash) return;
            remember(r.value.version, r.value.buildHash);
            schemaGen++;
            if (schemaPromise === p) schemaPromise = null; // the next request reads the schema of the version that answered
          }, () => {}).then(() => { if (unverified === check) unverified = null; });
          unverified = check;
          return kept;
        }
      }
      // Nothing usable is kept: Version and the probe go out together (the probe's answer is dropped if a schema turns out to be kept for the version that answers).
      const probe = rawQuery("SchemaProbe", SchemaProbe, {}, PROBE_TIMEOUT_MS);
      const info = await loadInfo();
      if (!info.ok) return null; // a transport failure: documents go out unchanged, the next request tries again
      remember(info.value.version, info.value.buildHash);
      const key = schemaKeyOf(platform.baseUrl, info.value.version, info.value.buildHash);
      schemaKey = key;
      const kept = keptSchema(key);
      if (kept) return kept;
      const r = await probe;
      if (!r.ok) {
        if (r.error.kind === "graphql") {
          log.warn("schema probe refused, documents are sent unchanged", errorFacts(r.error));
          return NO_COMPAT_MARK;
        }
        return null;
      }
      const s = schemaFromProbe(r.value.data as SchemaProbeResult);
      if (!s) return NO_COMPAT_MARK;
      try { platform.kv.setString(key, JSON.stringify(s)); } catch { /* storage full or blocked: memory only */ }
      return s;
    })();
    schemaPromise = p;
    p.then((s) => { if (s === null && schemaPromise === p) schemaPromise = null; }, () => { if (schemaPromise === p) schemaPromise = null; });
    return p;
  }

  function prepare(text: string, schema: SchemaInfo | null): PreparedDoc {
    const k = schemaKey + "\u0000" + (schema ? "s" : "n") + "\u0000" + text;
    const hit = prepared.get(k);
    if (hit) return hit;
    const p = prepareDocument(text, schema);
    if (prepared.size >= PREPARED_CACHE_MAX) prepared.clear();
    prepared.set(k, p);
    return p;
  }

  function refusedKeys(entity: string): Map<string, string | null> {
    let m = refused.get(entity);
    if (!m) { m = new Map(); refused.set(entity, m); }
    return m;
  }

  async function executeOnce(
    name: string,
    text: string,
    variables: Record<string, unknown>,
    opts: RequestOptions | undefined,
    adapt: boolean,
    info?: { adapted: boolean },
  ): Promise<Result<Answer<unknown>>> {
    if (opts?.signal?.aborted) return fail(toastyError("cancelled", "request cancelled", { operation: name }));
    const isWrite = WRITE_NAMES.has(name);
    const budget = opts?.timeoutMs ?? (isWrite ? WRITE_TIMEOUT_MS : READ_TIMEOUT_MS);

    let schema: SchemaInfo | null = null;
    if (adapt) {
      const s = await raceAbort(loadSchema(), opts?.signal);
      if (s === ABORTED) return fail(toastyError("cancelled", "request cancelled", { operation: name }));
      schema = s === NO_COMPAT_MARK ? null : s;
    }
    const prep = prepare(text, schema);
    const entity = !isWrite && prep.rootField !== null ? FIND_FIELD_ENTITY[prep.rootField] : undefined;

    let vars = variables;
    let sortReplaced: { asked: string; used: string | null } | undefined;
    if (entity) {
      const sent = sortKeyOf(vars);
      if (sent !== null) {
        // follow the remembered chain: asked key -> fallback key -> no sort
        const mem = refused.get(entity);
        let key: string | null = sent;
        let hops = 0;
        while (mem && key !== null && mem.has(baseSortKey(key)) && hops < 3) { key = mem.get(baseSortKey(key)) ?? null; hops++; }
        if (hops > 0) {
          const re = replaceSort(vars, key);
          if (re) { vars = re; sortReplaced = { asked: sent, used: key }; }
        }
      }
    }

    const dropped: string[] = [];
    const send = async (v: Record<string, unknown>): Promise<Raw> => {
      const outgoing = schema ? pruneVariables(prep, v, schema, dropped) : v;
      return postJson(platform, prep.text, outgoing, budget, opts?.signal, name);
    };

    let raw = await send(vars);
    // at most two retries: the fallback key, then no sort at all (the server's own order)
    for (let retry = 0; retry < 2 && raw.ok && entity; retry++) {
      const body = raw.json as { errors?: unknown };
      if (!Array.isArray(body.errors)) break;
      const ref = refusedSortOf(body.errors, prep.rootField);
      if (!ref) break;
      const mem = refusedKeys(ref.entity);
      const f = FALLBACK_SORT_KEYS[ref.entity];
      const instead = f && f !== ref.key && !mem.has(f) && retry === 0 ? f : null;
      const retryVars = replaceSort(vars, instead);
      if (!retryVars) break;
      mem.set(ref.key, instead);
      sortReplaced = { asked: sortReplaced?.asked ?? ref.key, used: instead };
      vars = retryVars;
      raw = await send(vars);
    }
    if (!raw.ok) return fail(raw.error);
    const body = raw.json as { data?: unknown; errors?: unknown };
    if (Array.isArray(body.errors) && body.errors.length > 0) return fail(errorFromGraphql(body.errors, name, raw.status));
    if (body.data === undefined || body.data === null) {
      return fail(toastyError("graphql", "the body was not a GraphQL answer (neither data nor errors)", { status: raw.status, operation: name }));
    }
    if (prep.removed.length > 0) fillAnswer(body.data, prep.removed);
    if (dropped.length > 0) log.info("adapted " + name + ": dropped input keys " + [...new Set(dropped)].join(", "));
    if (info) info.adapted = prep.changed || dropped.length > 0; // the schema changed this request: what it left out may exist on the server
    if (prep.changed) log.info("adapted " + name + ": pruned " + prep.removed.map((r) => r.path.join(".")).join(", "));
    const meta: AnswerMeta = {
      ...(sortReplaced ? { sortReplaced } : {}),
      ...(dropped.length > 0 ? { droppedInputKeys: [...new Set(dropped)] } : {}),
    };
    return ok({ data: body.data, meta });
  }

  async function execute(
    name: string,
    text: string,
    variables: Record<string, unknown>,
    opts: RequestOptions | undefined,
    adapt: boolean,
  ): Promise<Result<Answer<unknown>>> {
    const gen = schemaGen;
    const info = { adapted: false };
    const r = await executeOnce(name, text, variables, opts, adapt, info);
    // Sent with a remembered schema whose version was not yet checked. If the server turns out to be another version (an upgrade), what that schema made the request leave out
    // (fields and input keys the new server has) is missing from the answer without any error: a read is asked again with the new schema, so the first screen after an upgrade
    // is complete. A refusal with a GraphQL error is asked again the same way. A write is asked again only after a validation refusal (see below).
    if (adapt && !opts?.signal?.aborted && (info.adapted || (!r.ok && r.error.kind === "graphql"))) {
      // The check is usually long answered (it was asked for while the code loaded). If it is not, wait for it at most STALE_CHECK_WAIT_MS: a hung Version must not hold the answer back for long.
      if (unverified) await Promise.race([unverified, sleep(platform, STALE_CHECK_WAIT_MS, opts?.signal)]);
      // A write is resent only if the server refused the document itself (a validation error: it ran nothing); never after an execution error, which may have applied it.
      if (schemaGen !== gen && (!WRITE_NAMES.has(name) || (!r.ok && isValidationRefusal(r.error)))) return executeOnce(name, text, variables, opts, adapt);
    }
    return r;
  }
  async function tracked(fn: () => Promise<Result<Answer<unknown>>>): Promise<Result<Answer<unknown>>> {
    const r = await tracker.track(fn);
    if (!r.ok) session?.record(r.error);
    return r;
  }

  const client: GqlClientInternal = {
    request<N extends OperationName>(name: N, variables: Variables<N>, opts?: RequestOptions): Promise<Result<Data<N>>> {
      return client.requestWithMeta(name, variables, opts).then((r) => (r.ok ? ok(r.value.data) : r));
    },
    requestWithMeta<N extends OperationName>(name: N, variables: Variables<N>, opts?: RequestOptions): Promise<Result<Answer<Data<N>>>> {
      const info = (OPERATIONS as Record<string, { document: string } | undefined>)[name as string];
      if (!info) throw new Error("unknown operation: " + String(name)); // a programming error
      return tracked(() => execute(name as string, info.document, variables as Record<string, unknown>, opts, true)) as
        Promise<Result<Answer<Data<N>>>>;
    },
    requestDocument(name, document, variables, opts) {
      return tracked(() => execute(name, document, variables, opts, true));
    },
    async serverInfo(opts?: RequestOptions): Promise<Result<ServerInfo>> {
      if (opts?.signal?.aborted) return fail(toastyError("cancelled", "request cancelled", { operation: "Version" }));
      const r = await raceAbort(loadInfo(opts), opts?.signal);
      if (r === ABORTED) return fail(toastyError("cancelled", "request cancelled", { operation: "Version" }));
      tracker.record(r);
      if (!r.ok) session?.record(r.error);
      return r;
    },
  };
  return client;
}

// ---- small helpers

/** Stash (gqlgen) marks a document it refused to run, for an unknown field, argument or type or a wrong variable type, with extensions.code GRAPHQL_VALIDATION_FAILED (or GRAPHQL_PARSE_FAILED); nothing ran. Message texts are not read. */
function isValidationRefusal(e: ToastyError): boolean {
  const c = (e as { cause?: unknown }).cause;
  return Array.isArray(c) && c.length > 0 && c.every((x) => {
    const code = typeof x === "object" && x !== null ? (x as { extensions?: { code?: unknown } }).extensions?.code : undefined;
    return code === "GRAPHQL_VALIDATION_FAILED" || code === "GRAPHQL_PARSE_FAILED";
  });
}

const ABORTED: unique symbol = Symbol("aborted");
const NO_COMPAT_MARK: SchemaInfo = { v: 1, query: "Query", mutation: null, types: {} };
// NO_COMPAT_MARK stands for "the server refused introspection: send documents unchanged". It is never used as a schema.

function raceAbort<T>(p: Promise<T>, signal: AbortSignal | undefined): Promise<T | typeof ABORTED> {
  if (!signal) return p;
  if (signal.aborted) return Promise.resolve(ABORTED);
  return new Promise((resolve, reject) => {
    const onAbort = (): void => resolve(ABORTED);
    signal.addEventListener("abort", onAbort, { once: true });
    p.then(
      (v) => { signal.removeEventListener("abort", onAbort); resolve(v); },
      (e) => { signal.removeEventListener("abort", onAbort); reject(e); },
    );
  });
}
