/**
 * D-01 backend.ts: the backend client (interface: src/core/api.ts BackendClient; ref/BACKEND-CONTRACT.md section 1 and the section 10
 * types; rule I: ids). The ONLY module that converts ids between the browser's strings and the backend's integers.
 *
 * Short calls go through the runPluginOperation mutation (the reply is the plugin's `output` value: the envelope), long ones
 * through runPluginTask with the fixed descriptions. Handled failures arrive as ToastyError kind "backend" with `backendCode`;
 * the four store refusals are outcomes, not errors (seam S8). This file holds no user-store logic: it exposes the store operations
 * and nothing else (ST-01 owns the store client and the fallback store).
 *
 * Only types are imported from api.ts (seam S1); the constants BACKEND_CONTRACT, JOB_IDENTIFIERS, STORAGE_KEYS and
 * BEACON_MAX_BODY_BYTES come from the leaf ./constants (which api.ts re-exports), so there is one copy and no cycle.
 */
import type {
  BackendClient, BackendErrorCode, BackendState, BuildReply, CandidatesPage, CandidatesQuery, DbStateWire,
  GqlClient, IncrementalReply, IndexStatus, InitSession, JobAction, JobRunState, JobStorageValue, PingInfo, Platform, Precomputed,
  RequestOptions, Result, SessionWatch, StoreGetReply, StorePutCommand, StorePutOutcome, TaskResult, TaskStatus, ToastyError,
  Unsubscribe, VerifyReply,
} from "./api";
import { IndexCandidate, ProfileRow } from "../engine/api";
import type { PLUGIN_ID as LOADER_PLUGIN_ID } from "../loader";
/** HM-08: the plugin id as a local constant typed against src/loader.ts: a value import of the loader (the entry script's
 *  module) puts it into a screen's output a second time and fails the build ("One copy, checked"). */
const PLUGIN_ID: typeof LOADER_PLUGIN_ID = "toasty-stash";
import { OPERATIONS } from "./contract";
import { clientErrorCode, errorFacts, fail, ok, toastyError } from "./errors";
import { graphqlUrl, sleep } from "./gql";
import { BACKEND_CONTRACT as CONTRACT, BEACON_MAX_BODY_BYTES, JOB_IDENTIFIERS, STORAGE_KEYS } from "./constants";

const JOB_KEY_PREFIX = STORAGE_KEYS.jobPrefix;
const JOB_ACTIONS: ReadonlyArray<JobAction> = ["build", "incremental", "verify"];
/** BACKEND-CONTRACT 1.4: a saved job id is forgotten after 15 minutes. */
const JOB_FORGET_MS = 15 * 60 * 1000;
const RUN_ID_LENGTH = 32;
const RUN_ID_CHARS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const RUN_ID_PATTERN = /^[A-Za-z0-9]{16,80}$/;
const RECENT_RESULTS = 10;

/** BACKEND-CONTRACT 1.4 (contract choices, not measurements). */
export const BACKEND_TIMEOUTS = {
  ping: 5_000,
  pingRetry: 15_000,
  status: 10_000,
  read: 15_000,
  candidates: 15_000,
  initSession: 20_000,
  write: 30_000,
  prune: 30_000,
  /** build / incremental / verify run as operations only when the caller asks (asTask false): they are long. */
  longOperation: 300_000,
  task: 30_000,
} as const;
const PING_PAUSE_MS = 1_000;
/** A first ping that failed at once (inside PING_FAST_FAIL_MS: Python is missing or the plugin does not start, not a Stash that is still
 *  starting) is repeated after this shorter pause, so a missing backend is known within about half a second, not 1.4 s. */
const PING_FAST_FAIL_MS = 400;
const PING_PAUSE_FAST_MS = 250;
/** The add-on's poll limits for a task (BACKEND-CONTRACT 1.4): poll every 2 s, give up following after 30 minutes of RUNNING. */
export const JOB_POLL_MS = 2_000;
export const JOB_FOLLOW_LIMIT_MS = 30 * 60 * 1000;
const BUSY_RETRIES = 3;
const BUSY_DEFAULT_MS = 2_000;
const PRUNE_CAP = 200;

const KNOWN_CODES: ReadonlySet<string> = new Set<BackendErrorCode>([
  "bad_request", "unknown_action", "client_too_old", "busy", "not_ready", "lease_held", "conflict", "edit_applied", "epoch_changed",
  "too_large", "user_store_newer", "stash_unreachable", "index_reset", "addon_not_found", "addon_schema_unknown", "internal",
]);

// ---- ids (rule I): the one place -------------------------------------------------------------------------------------

/** A string id becomes a number only if it is decimal digits and a safe integer; anything else is refused before sending. */
export function backendId(id: string): number | null {
  if (typeof id !== "string" || !/^\d+$/.test(id)) return null;
  const n = Number(id);
  return Number.isSafeInteger(n) ? n : null;
}
const ITEM_KEY = /^(scene|gallery)-(\d+)$/;
function backendItemKey(key: string): boolean {
  const m = typeof key === "string" ? ITEM_KEY.exec(key) : null;
  return m !== null && Number.isSafeInteger(Number(m[2]));
}
function badId(id: unknown, operation: string): ToastyError {
  return toastyError("bad_id", "not a decimal safe integer id: " + JSON.stringify(id), { operation });
}
function safeInt(v: unknown): number | null {
  return typeof v === "number" && Number.isSafeInteger(v) ? v : null;
}
function intList(v: unknown): number[] | null {
  if (!Array.isArray(v)) return null;
  const out: number[] = [];
  for (const x of v) { const n = safeInt(x); if (n === null) return null; out.push(n); }
  return out;
}

type Wire = Record<string, unknown>;

function candidateOf(w: Wire): IndexCandidate | null {
  const id = safeInt(w.id);
  const perf = intList(w.performer_ids ?? []);
  const tags = intList(w.tag_ids ?? []);
  const studio = w.studio_id === null || w.studio_id === undefined ? null : safeInt(w.studio_id);
  if (id === null || perf === null || tags === null || (w.studio_id != null && studio === null)) return null;
  if (w.type !== "scene" && w.type !== "gallery") return null;
  return new IndexCandidate({
    type: w.type,
    id,
    title: typeof w.title === "string" ? w.title : "",
    studioId: studio,
    studioName: typeof w.studio_name === "string" ? w.studio_name : null,
    rating: typeof w.rating === "number" ? w.rating : null,
    playCount: typeof w.play_count === "number" ? w.play_count : 0,
    lastPlayedAt: typeof w.last_played_at === "string" ? w.last_played_at : null,
    createdAt: typeof w.created_at === "string" ? w.created_at : "",
    duration: typeof w.duration === "number" ? w.duration : 0,
    performerIds: perf,
    performerNames: Array.isArray(w.performer_names) ? w.performer_names.map((x) => (typeof x === "string" ? x : "")) : [],
    tagIds: tags,
    tagNames: Array.isArray(w.tag_names) ? w.tag_names.map((x) => (typeof x === "string" ? x : "")) : [],
    imageCount: typeof w.image_count === "number" ? w.image_count : null,
  });
}
function profileRowOf(w: Wire): ProfileRow | null {
  const perf = intList(w.performer_ids ?? []);
  const tags = intList(w.tag_ids ?? []);
  const studio = w.studio_id === null || w.studio_id === undefined ? null : safeInt(w.studio_id);
  if (perf === null || tags === null || (w.studio_id != null && studio === null)) return null;
  return new ProfileRow({
    tagIds: tags, performerIds: perf, studioId: studio, lastPlayedAt: typeof w.last_played_at === "string" ? w.last_played_at : null,
  });
}
function mapRows<T>(rows: unknown, f: (w: Wire) => T | null, warn: (m: string) => void, what: string): T[] {
  const out: T[] = [];
  if (!Array.isArray(rows)) return out;
  let bad = 0;
  for (const r of rows) {
    const v = typeof r === "object" && r !== null ? f(r as Wire) : null;
    if (v === null) bad++; else out.push(v);
  }
  if (bad > 0) warn(what + ": " + bad + " row(s) with an id that is not a safe integer were dropped");
  return out;
}

// ---- the client ------------------------------------------------------------------------------------------------------

export type JobFinal = {
  /** Stash's own status of the job: information only (a failed plugin task still ends FINISHED, measured), never the outcome. */
  readonly status: "READY" | "RUNNING" | "FINISHED" | "STOPPING" | "CANCELLED" | "FAILED" | "UNKNOWN";
  readonly error: string | null;
  /** True when following stopped because the job had been RUNNING for JOB_FOLLOW_LIMIT_MS, not because it ended. */
  readonly gaveUp: boolean;
  /**
   * The outcome (BACKEND-CONTRACT 1.1): `result` only when a record among status.task.recent_results carries our run_id;
   * `ended_without_result` when the job ended (or findJob answered null) and none of the ten does; `stopped` when findJob said
   * CANCELLED; `idle` when following gave up after 30 minutes of RUNNING, or for a job followed without a saved run_id
   * (the status-only case: it never reports a failure of its own).
   */
  readonly outcome: JobRunState;
};

/** What the client remembers of a job it started or found: its action and our run_id (null = followed through status only). */
interface KnownJob {
  readonly action: JobAction | null;
  readonly runId: string | null;
}

/** One record of status.task.recent_results; null when it is not a record (no run_id text, no ok flag, no task). */
function taskResultOf(v: unknown): TaskResult | null {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const w = v as Wire;
  if (typeof w.run_id !== "string" || w.run_id === "" || typeof w.ok !== "boolean" || typeof w.task !== "string") return null;
  const code = typeof w.code === "string" ? (KNOWN_CODES.has(w.code) ? (w.code as BackendErrorCode) : "internal") : null;
  const details = typeof w.details === "object" && w.details !== null && !Array.isArray(w.details) ? { details: w.details as never } : {};
  return {
    task: w.task as TaskResult["task"],
    run_id: w.run_id,
    ok: w.ok,
    code,
    finished_at: typeof w.finished_at === "string" ? w.finished_at : "",
    message: typeof w.message === "string" ? w.message : null,
    ...details,
  };
}

/** The ping reply as PingInfo: every field passes through; python_executable (diagnostics only) is "" when an old backend omits it. */
function pingInfoOf(w: Wire): PingInfo {
  const info = w as unknown as PingInfo;
  return typeof w.python_executable === "string" ? info : { ...info, python_executable: "" };
}

export function createBackendClient(gql: GqlClient, platform: Platform, session?: SessionWatch): BackendClient {
  const log = platform.log;
  let state: BackendState = "unknown";
  const listeners = new Set<(s: BackendState) => void>();

  function setState(next: BackendState): void {
    if (next === state) return;
    state = next;
    for (const l of [...listeners]) l(next);
  }

  /** The plugin's `output` value as an object (a JSON string is parsed once). */
  function envelopeOf(value: unknown): Wire | null {
    let v = value;
    if (typeof v === "string") { try { v = JSON.parse(v); } catch { return null; } }
    return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Wire) : null;
  }

  function backendFailure(env: Wire, action: string): ToastyError {
    const code = typeof env.code === "string" && KNOWN_CODES.has(env.code) ? (env.code as BackendErrorCode) : "internal";
    // user_store_newer maps to the kind the interface lists for it (ruling): reads only, the plugin must be updated
    return toastyError(code === "user_store_newer" ? "store_newer" : "backend", typeof env.message === "string" ? env.message : "backend failure " + String(env.code), {
      operation: action,
      backendCode: code,
      ...(typeof env.retry_after_ms === "number" ? { retryAfterMs: env.retry_after_ms } : {}),
    });
  }

  /** One backend call. Resolves with the whole envelope on ok:true; `refusal` lets a caller take an ok:false envelope itself. */
  async function call(
    action: string,
    fields: Wire,
    timeoutMs: number,
    opts?: RequestOptions,
    o?: { contract?: boolean; retryBusy?: boolean; refusal?: (env: Wire) => boolean },
  ): Promise<Result<Wire>> {
    if (state === "unavailable" && action !== "ping") {
      return fail(toastyError("backend_unavailable", "the backend does not run (ping failed twice)", { operation: action }));
    }
    const args: Wire = { action, ...(o?.contract === false ? {} : { contract: CONTRACT }), ...fields };
    // BACKEND-CONTRACT 1.4, `transport_failure` row: "for a read: once" (no delay stated: the repeat is sent at once). The reads are the
    // calls marked retryBusy (the same classification as the busy rule): status, init_session, candidates, profile_data, precomputed,
    // db_state, store_get. A timeout (abort at the limit) is not repeated: tests/unit/core/backendCalls.test.ts X-028 pins the give-up at the limit. Writes, prune, ping, builds and the other calls are never repeated by the transport.
    let transportRetried = false;
    const retryTransport = (e: ToastyError): boolean => {
      if (!o?.retryBusy || transportRetried || opts?.signal?.aborted || e.kind === "timeout" || clientErrorCode(e) !== "transport_failure") return false;
      transportRetried = true;
      return true;
    };
    for (let attempt = 0; ; attempt++) {
      const r = await gql.request(
        "RunPluginOperation",
        { plugin_id: PLUGIN_ID, args },
        { ...(opts?.signal ? { signal: opts.signal } : {}), timeoutMs: opts?.timeoutMs ?? timeoutMs },
      );
      if (!r.ok) {
        if (retryTransport(r.error)) continue;
        session?.record(r.error);
        return fail({ ...r.error, operation: r.error.operation ?? action });
      }
      const env = envelopeOf(r.value.runPluginOperation);
      if (!env || typeof env.ok !== "boolean") {
        // 1.4: a reply that is not an object with `ok` is a transport_failure (clientErrorCode), not the backend's `internal`
        const bad = toastyError("unknown", "reply is not an envelope", { operation: action, cause: r.value.runPluginOperation });
        if (retryTransport(bad)) continue;
        return fail(bad);
      }
      if (env.ok) return ok(env);
      if (o?.refusal?.(env)) return ok(env);
      const err = backendFailure(env, action);
      // a ping answering ok:false is a failed ping (1.5), never "old"
      if (err.backendCode === "client_too_old" && action !== "ping") setState("old");
      if (err.backendCode === "busy" && o?.retryBusy && attempt < BUSY_RETRIES) {
        const alive = await sleep(platform, err.retryAfterMs ?? BUSY_DEFAULT_MS, opts?.signal);
        if (!alive) return fail(toastyError("cancelled", "request cancelled", { operation: action }));
        continue;
      }
      return fail(err);
    }
  }

  // ---- tasks (runPluginTask) ----

  /** Jobs of ours this tab started or found, by job id: the action and our run_id (in memory: the tab keeps its own job's run_id). */
  const known = new Map<string, KnownJob>();

  const jobKey = (action: JobAction): string => JOB_KEY_PREFIX + platform.baseUrl + "." + action;

  /** The saved key of an action, or null when it is missing, unreadable, not valid, or older than the 15-minute forgetting. */
  function readJobKey(action: JobAction): JobStorageValue | null {
    let raw: string | null = null;
    try { raw = platform.kv.getString(jobKey(action)); } catch { return null; }
    if (raw === null) return null;
    let v: unknown;
    try { v = JSON.parse(raw); } catch { return null; }
    if (typeof v !== "object" || v === null) return null;
    const w = v as Wire;
    if (typeof w.job_id !== "string" || typeof w.run_id !== "string" || !RUN_ID_PATTERN.test(w.run_id) || typeof w.started_ms !== "number") return null;
    if (platform.clock.nowMs() - w.started_ms > JOB_FORGET_MS) { removeJobKey(action, w.job_id); return null; }
    return { job_id: w.job_id, run_id: w.run_id, started_ms: w.started_ms };
  }
  function writeJobKey(action: JobAction, value: JobStorageValue): void {
    try { platform.kv.setString(jobKey(action), JSON.stringify(value)); } catch (e) { log.warn("job key not saved", String(e)); }
  }
  /** Removes the key only while it still belongs to `jobId` (a later start of the same action overwrote it otherwise). */
  function removeJobKey(action: JobAction, jobId: string): void {
    try {
      const raw = platform.kv.getString(jobKey(action));
      if (raw === null) return;
      let v: unknown;
      try { v = JSON.parse(raw); } catch { return; }
      if (typeof v === "object" && v !== null && (v as Wire).job_id === jobId) platform.kv.remove(jobKey(action));
    } catch { /* storage unreadable: nothing to remove */ }
  }
  function newRunId(): string {
    let id = "";
    for (let i = 0; i < RUN_ID_LENGTH; i++) id += RUN_ID_CHARS.charAt(platform.random.nextInt(RUN_ID_CHARS.length));
    return id;
  }

  /** Remembers a job of ours found by its identifier: the run_id comes from the saved key only while its job_id is this job's. */
  function adopt(action: JobAction, jobId: string): void {
    if (known.has(jobId)) return;
    const key = readJobKey(action);
    known.set(jobId, { action, runId: key !== null && key.job_id === jobId ? key.run_id : null });
  }
  /** What is known of a job id given to followJob: this tab's memory, else the three saved keys, else nothing (status only). */
  function knownJob(jobId: string): KnownJob {
    const k = known.get(jobId);
    if (k) return k;
    for (const action of JOB_ACTIONS) {
      const key = readJobKey(action);
      if (key !== null && key.job_id === jobId) {
        const j: KnownJob = { action, runId: key.run_id };
        known.set(jobId, j);
        return j;
      }
    }
    return { action: null, runId: null };
  }
  function forget(jobId: string, job: KnownJob): void {
    if (job.action !== null) removeJobKey(job.action, jobId);
    known.delete(jobId);
  }

  /** A READY, RUNNING or STOPPING job of ours: its description ENDS with the identifier (Stash prefixes "Running plugin task: "). */
  async function findRunning(task: JobAction, opts?: RequestOptions): Promise<Result<string | null>> {
    const r = await gql.request("JobQueue", {}, opts);
    if (!r.ok) return fail(r.error);
    for (const j of r.value.jobQueue ?? []) {
      if (typeof j.description === "string" && j.description.endsWith(JOB_IDENTIFIERS[task])
        && (j.status === "READY" || j.status === "RUNNING" || j.status === "STOPPING")) {
        adopt(task, j.id);
        return ok(j.id);
      }
    }
    return ok(null);
  }

  /** Starts the task, or joins the one already running (a second tab finds the running job). Returns the job id at once. */
  async function startTask(task: JobAction, fields: Wire, opts?: RequestOptions): Promise<Result<{ jobId: string }>> {
    if (state === "unavailable") {
      return fail(toastyError("backend_unavailable", "the backend does not run (ping failed twice)", { operation: task }));
    }
    const running = await findRunning(task, opts);
    if (!running.ok) return fail(running.error);
    if (running.value !== null) return ok({ jobId: running.value });
    const runId = newRunId();
    const r = await gql.request(
      "RunPluginTask",
      { plugin_id: PLUGIN_ID, description: JOB_IDENTIFIERS[task], args_map: { action: task, contract: CONTRACT, ...fields, run_id: runId } },
      { ...(opts?.signal ? { signal: opts.signal } : {}), timeoutMs: opts?.timeoutMs ?? BACKEND_TIMEOUTS.task },
    );
    if (!r.ok) return fail(r.error);
    const jobId = String(r.value.runPluginTask);
    known.set(jobId, { action: task, runId });
    writeJobKey(task, { job_id: jobId, run_id: runId, started_ms: platform.clock.nowMs() });
    return ok({ jobId });
  }

  // ---- helpers for replies ----

  const num = (v: unknown, d = 0): number => (typeof v === "number" ? v : d);

  /** The detection in flight that later callers without a signal or a time limit join (detect below), or null. */
  let detecting: Promise<BackendState> | null = null;
  /** The last `status` answer and when it came; handed to a read made within STATUS_REUSE_MS. */
  let recentStatus: { readonly at: number; readonly value: { index: IndexStatus; task: TaskStatus } } | null = null;
  const STATUS_REUSE_MS = 400;
  /** One detection (BACKEND-CONTRACT 1.5 rules 1 and 2). */
  /** The first ping of the running detection failed (an answer that is not ok, or no answer within its limit): the backend is known not to answer yet,
   *  though the state stays "unknown" until the second ping has also failed (a screen may then show its "can't reach" state; the listeners are told). */
  let firstPingFailed = false;
  let firstPingTimedOut = false;
  async function detectOnce(opts?: RequestOptions): Promise<BackendState> {
    firstPingFailed = false;
    firstPingTimedOut = false;
    const settle = (info: PingInfo): void => {
      setState(info.contract < CONTRACT || info.min_client_contract > CONTRACT ? "old" : "ready");
    };
    const startedMs = platform.clock.nowMs();
    const first = await call("ping", {}, BACKEND_TIMEOUTS.ping, opts, { contract: false });
    if (first.ok) { settle(pingInfoOf(first.value)); return state; }
    if (first.error.kind === "cancelled") return state;
    // A first ping that only ran out of time may still be answered by a slow but healthy backend: the screens keep their loading look
    // until the second ping has also failed (state "unavailable"). An answer that is an error (the program is absent) is known failed now.
    firstPingFailed = first.error.kind !== "timeout";
    firstPingTimedOut = first.error.kind === "timeout";
    // Told only while the state is still "unknown": a later detection that starts from "unavailable" announces nothing (no state changed).
    if (state === "unknown") for (const l of [...listeners]) l(state);
    const failedAtOnce = first.error.kind !== "timeout" && platform.clock.nowMs() - startedMs < PING_FAST_FAIL_MS;
    if (!(await sleep(platform, failedAtOnce ? PING_PAUSE_FAST_MS : PING_PAUSE_MS, opts?.signal))) return state;
    const second = await call("ping", {}, BACKEND_TIMEOUTS.pingRetry, { ...opts, timeoutMs: BACKEND_TIMEOUTS.pingRetry }, { contract: false });
    if (second.ok) { settle(pingInfoOf(second.value)); return state; }
    if (second.error.kind === "cancelled") return state;
    log.warn("backend unavailable: ping failed twice", errorFacts(second.error));
    setState("unavailable");
    return state;
  }

  const client: BackendClient = {
    state: () => state,
    firstPingFailed: () => firstPingFailed && state === "unknown",
    firstPingTimedOut: () => firstPingTimedOut && state === "unknown",
    subscribe(listener: (s: BackendState) => void): Unsubscribe {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },

    async ping(opts) {
      const r = await call("ping", {}, BACKEND_TIMEOUTS.ping, opts, { contract: false });
      if (!r.ok) return fail(r.error);
      const info = pingInfoOf(r.value);
      setState(info.contract < CONTRACT || info.min_client_contract > CONTRACT ? "old" : "ready");
      return ok(info);
    },

    /** BACKEND-CONTRACT 1.5: ping; on a failure wait 1 s and ping once more with 15 s; two failures in a row = unavailable.
     *  One detection at a time (1.5 rule 1: "Call `ping` once at plugin start"): a call without a signal or a time limit
     *  made while such a detection runs joins it and gets its result, instead of sending a second ping at once (the page's
     *  start in screenServices.ts and the index coordinator's start both detect while the state is "unknown"). A call made
     *  after it ended pings again (the re-checks of 1.5 rule 4). A call with a signal or a time limit runs on its own. */
    detect(opts) {
      if (opts?.signal !== undefined || opts?.timeoutMs !== undefined) return detectOnce(opts);
      if (detecting !== null) return detecting;
      const run = detectOnce(undefined);
      detecting = run;
      const clear = (): void => { if (detecting === run) detecting = null; };
      run.then(clear, clear);
      return run;
    },

    async status(opts) {
      // The end of a build reads `status` from three places within a moment (the job's outcome, the index's final read, the For you aggregates
      // check): an answer younger than STATUS_REUSE_MS is handed to the later ones. The job's outcome read never reuses (it needs the record).
      const at = platform.clock.nowMs();
      if (recentStatus !== null && at - recentStatus.at >= 0 && at - recentStatus.at < STATUS_REUSE_MS) return ok(recentStatus.value);
      const r = await call("status", {}, BACKEND_TIMEOUTS.status, opts, { retryBusy: true });
      if (!r.ok) return fail(r.error);
      const idx = r.value.index as IndexStatus;
      const code = (idx as unknown as Wire).build_error_code;
      const index: IndexStatus = {
        ...idx,
        build_error_code: typeof code === "string" ? (KNOWN_CODES.has(code) ? (code as BackendErrorCode) : "internal") : null,
      };
      const t = (typeof r.value.task === "object" && r.value.task !== null ? r.value.task : {}) as Wire;
      const records: TaskResult[] = [];
      for (const x of Array.isArray(t.recent_results) ? t.recent_results : []) {
        const rec = taskResultOf(x);
        if (rec !== null && records.length < RECENT_RESULTS) records.push(rec);
      }
      if (records.length === 0) { const last = taskResultOf(t.last_result); if (last !== null) records.push(last); }
      const task: TaskStatus = { lease_held: t.lease_held === true, last_result: records[0] ?? null, recent_results: records };
      const value = { index, task };
      recentStatus = { at: platform.clock.nowMs(), value };
      return ok(value);
    },

    async initSession(q, opts) {
      const fields: Wire = {};
      if (q.seed !== undefined) fields.seed = q.seed;
      if (q.perPage !== undefined) fields.per_page = q.perPage;
      if (q.docs !== undefined) fields.docs = q.docs;
      const r = await call("init_session", fields, BACKEND_TIMEOUTS.initSession, opts, { retryBusy: true });
      if (!r.ok) return fail(r.error);
      const v = r.value;
      const session: InitSession = {
        index: v.index as IndexStatus,
        store_epoch: String(v.store_epoch),
        session_seed: num(v.session_seed),
        docs: (v.docs ?? {}) as InitSession["docs"],
        profile_rows: mapRows(v.profile_rows, profileRowOf, (m) => log.warn(m), "init_session profile_rows"),
        precomputed: v.precomputed as Precomputed,
        db_state: v.db_state as DbStateWire,
        candidates: mapRows(v.candidates, candidateOf, (m) => log.warn(m), "init_session candidates"),
        cursor: typeof v.cursor === "string" ? v.cursor : null,
        timings: (v.timings ?? {}) as Record<string, number>,
      };
      return ok(session);
    },

    async candidates(q: CandidatesQuery, opts) {
      const fields: Wire = { sort: q.sort, type: q.type, per_page: q.perPage };
      if (q.page !== undefined) fields.page = q.page;
      if (q.cursor !== undefined) fields.cursor = q.cursor;
      if (q.excluded !== undefined) {
        for (const k of q.excluded) if (!backendItemKey(k)) return fail(badId(k, "candidates"));
        fields.excluded = q.excluded;
      }
      const r = await call("candidates", fields, BACKEND_TIMEOUTS.candidates, opts, { retryBusy: true });
      if (!r.ok) return fail(r.error);
      const w = (r.value.wrapped ?? {}) as { scenes?: boolean; galleries?: boolean };
      const page: CandidatesPage = {
        items: mapRows(r.value.items, candidateOf, (m) => log.warn(m), "candidates"),
        cursor: typeof r.value.cursor === "string" ? r.value.cursor : null,
        wrapped: { scenes: w.scenes === true, galleries: w.galleries === true },
      };
      return ok(page);
    },

    async profileData(q, opts) {
      const fields: Wire = q.limit !== undefined ? { limit: q.limit } : {};
      const r = await call("profile_data", fields, BACKEND_TIMEOUTS.read, opts, { retryBusy: true });
      if (!r.ok) return fail(r.error);
      return ok(mapRows(r.value.rows, profileRowOf, (m) => log.warn(m), "profile_data"));
    },

    async precomputed(opts) {
      const r = await call("precomputed", {}, BACKEND_TIMEOUTS.read, opts, { retryBusy: true });
      if (!r.ok) return fail(r.error);
      return ok({ precomputed: r.value.precomputed as Precomputed, version: num(r.value.version) });
    },

    async dbState(opts) {
      const r = await call("db_state", {}, BACKEND_TIMEOUTS.read, opts, { retryBusy: true });
      if (!r.ok) return fail(r.error);
      return ok(r.value.db_state as DbStateWire);
    },

    async build(q, opts): Promise<Result<BuildReply | { jobId: string }>> {
      const fields: Wire = q.force !== undefined ? { force: q.force } : {};
      if (q.asTask) return startTask("build", fields, opts);
      const r = await call("build", fields, BACKEND_TIMEOUTS.longOperation, opts);
      return r.ok ? ok(r.value as unknown as BuildReply) : fail(r.error);
    },

    async incremental(q, opts): Promise<Result<IncrementalReply | { jobId: string }>> {
      const fields: Wire = q.force !== undefined ? { force: q.force } : {};
      if (q.asTask) return startTask("incremental", fields, opts);
      const r = await call("incremental", fields, BACKEND_TIMEOUTS.longOperation, opts);
      return r.ok ? ok(r.value as unknown as IncrementalReply) : fail(r.error);
    },

    async verify(q, opts): Promise<Result<VerifyReply | { jobId: string }>> {
      const fields: Wire = {};
      if (q.deep !== undefined) fields.deep = q.deep;
      if (q.force !== undefined) fields.force = q.force;
      if (q.deep === true) return startTask("verify", fields, opts); // deep verify is a task (BACKEND-CONTRACT 5.4)
      const r = await call("verify", fields, BACKEND_TIMEOUTS.read, opts);
      return r.ok ? ok(r.value as unknown as VerifyReply) : fail(r.error);
    },

    async prune(q, opts) {
      const scenes: number[] = [];
      const galleries: number[] = [];
      for (const id of q.sceneIds) { const n = backendId(id); if (n === null) return fail(badId(id, "prune")); scenes.push(n); }
      for (const id of q.galleryIds) { const n = backendId(id); if (n === null) return fail(badId(id, "prune")); galleries.push(n); }
      let deleted = 0;
      let retained = 0;
      const rounds = Math.max(1, Math.ceil(scenes.length / PRUNE_CAP), Math.ceil(galleries.length / PRUNE_CAP));
      for (let i = 0; i < rounds; i++) {
        const r = await call(
          "prune",
          { scene_ids: scenes.slice(i * PRUNE_CAP, (i + 1) * PRUNE_CAP), gallery_ids: galleries.slice(i * PRUNE_CAP, (i + 1) * PRUNE_CAP) },
          BACKEND_TIMEOUTS.prune,
          opts,
        );
        if (!r.ok) return fail(r.error);
        deleted += num(r.value.deleted);
        retained += num(r.value.retained);
      }
      return ok({ deleted, retained });
    },

    async recordPlay(q, opts) {
      const id = backendId(q.sceneId);
      if (id === null) return fail(badId(q.sceneId, "record_play"));
      if (!Number.isSafeInteger(q.playCount) || q.playCount < 1) {
        return fail(toastyError("backend", "play_count must be an integer of at least 1", { operation: "record_play", backendCode: "bad_request" }));
      }
      const r = await call("record_play", { scene_id: id, play_count: q.playCount }, BACKEND_TIMEOUTS.write, opts);
      if (!r.ok) return fail(r.error);
      return ok({ changed: r.value.changed === true, deferred: r.value.deferred === true });
    },

    findRunningTask: (task, opts) => findRunning(task, opts),

    async storeGet(q, opts) {
      const fields: Wire = {};
      if (q.keys !== undefined) fields.keys = q.keys;
      if (q.epoch !== undefined) fields.epoch = q.epoch;
      if (q.known !== undefined) fields.known = q.known;
      if (q.checkEdits !== undefined) fields.check_edits = q.checkEdits;
      const r = await call("store_get", fields, BACKEND_TIMEOUTS.read, opts, { retryBusy: true });
      if (!r.ok) return fail(r.error);
      return ok(r.value as unknown as StoreGetReply);
    },

    async storePut(cmd, opts) {
      const r = await call("store_put", storePutFields(cmd), BACKEND_TIMEOUTS.write, opts, {
        refusal: (env) => env.code === "conflict" || env.code === "edit_applied" || env.code === "epoch_changed",
      });
      if (!r.ok) return fail(r.error);
      const env = r.value;
      if (env.ok === true) {
        return ok({ kind: "written", store_epoch: String(env.store_epoch), docs: (env.docs ?? []) as never } as StorePutOutcome);
      }
      // `call` handed an ok:false envelope here only for the three store refusals.
      if (env.code === "conflict") {
        return ok({
          kind: "conflict", store_epoch: String(env.store_epoch), applied_edit_ids: (env.applied_edit_ids ?? []) as string[],
          conflicts: (env.conflicts ?? []) as never,
        } as StorePutOutcome);
      }
      if (env.code === "edit_applied") {
        return ok({
          kind: "edit_applied", store_epoch: String(env.store_epoch), applied_edit_ids: (env.applied_edit_ids ?? []) as string[],
          docs: (env.docs ?? {}) as never,
        } as StorePutOutcome);
      }
      return ok({
        kind: "epoch_changed", store_epoch: String(env.store_epoch), epoch_reason: env.epoch_reason as never, docs: (env.docs ?? {}) as never,
      } as StorePutOutcome);
    },

    /** BACKEND-CONTRACT 1.4: the UTF-8 byte length of the complete body storePutBeacon would send for `cmd`. */
    storePutBodyBytes(cmd): number {
      return new TextEncoder().encode(beaconBody(cmd)).length;
    },

    /** Best effort on page leave: a keepalive POST (the Platform has no sendBeacon; keepalive survives the page). No reply is read.
     *  Sends nothing above BEACON_MAX_BODY_BYTES (1.4). */
    storePutBeacon(cmd): boolean {
      if (state === "unavailable") return false;
      try {
        const body = beaconBody(cmd);
        if (new TextEncoder().encode(body).length > BEACON_MAX_BODY_BYTES) return false;
        void platform
          .fetch(graphqlUrl(platform.baseUrl), {
            method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", keepalive: true, body,
          })
          .catch(() => undefined);
        return true;
      } catch {
        return false;
      }
    },

    async followJob(jobId, opts): Promise<Result<JobFinal>> {
      const job0 = knownJob(jobId);
      let runningSince: number | null = null;

      /** The job ended: the outcome comes only from a record among recent_results with our run_id (never from status or error). */
      async function ended(status: JobFinal["status"], error: string | null): Promise<Result<JobFinal>> {
        const job = known.get(jobId) ?? job0;
        if (status === "CANCELLED") {
          forget(jobId, job);
          return ok({ status, error, gaveUp: false, outcome: { kind: "stopped" } });
        }
        if (job.runId === null) {
          // followed through status only (N3b): no outcome reading, "ended without a result" is never concluded
          return ok({ status, error, gaveUp: false, outcome: { kind: "idle" } });
        }
        recentStatus = null;
        const st = await client.status(opts?.signal ? { signal: opts.signal } : undefined);
        if (!st.ok) return fail(st.error);
        const mine = st.value.task.recent_results.find((x) => x.run_id === job.runId);
        forget(jobId, job);
        return ok({
          status, error, gaveUp: false,
          outcome: mine !== undefined ? { kind: "result", result: mine } : { kind: "ended_without_result" },
        });
      }

      for (;;) {
        const r = await gql.request("FindJob", { input: { id: jobId } }, opts?.signal ? { signal: opts.signal } : undefined);
        if (!r.ok) return fail(r.error);
        const job = r.value.findJob;
        if (!job) return ended("UNKNOWN", null);
        opts?.onTick?.(job.status, job.progress);
        if (job.status !== "READY" && job.status !== "RUNNING" && job.status !== "STOPPING") {
          return ended(job.status, job.error);
        }
        if (job.status === "RUNNING") {
          const now = platform.clock.nowMs();
          if (runningSince === null) runningSince = now;
          if (now - runningSince >= JOB_FOLLOW_LIMIT_MS) return ok({ status: "RUNNING", error: null, gaveUp: true, outcome: { kind: "idle" } });
        }
        const alive = await sleep(platform, JOB_POLL_MS, opts?.signal);
        if (!alive) return fail(toastyError("cancelled", "request cancelled", { operation: "FindJob" }));
      }
    },
  };
  return client;
}

/** StorePutCommand (camelCase in the browser) to the wire (snake_case). */
function storePutFields(cmd: StorePutCommand): Wire {
  const f: Wire = {
    writer: cmd.writer,
    epoch: cmd.epoch,
    edit_ids: cmd.editIds,
    docs: cmd.docs.map((d) => ({ key: d.key, base_revision: d.baseRevision, value: d.value })),
  };
  if (cmd.force !== undefined) f.force = cmd.force;
  return f;
}

/** The complete request body of the keep-alive store_put (storePutBeacon sends it; storePutBodyBytes measures it). */
function beaconBody(cmd: StorePutCommand): string {
  return JSON.stringify({
    query: OPERATIONS.RunPluginOperation.document,
    variables: { plugin_id: PLUGIN_ID, args: { action: "store_put", contract: CONTRACT, ...storePutFields(cmd) } },
  });
}
