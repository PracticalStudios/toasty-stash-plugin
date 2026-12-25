/**
 * D-02 index.ts: the library index coordinator (interface LibraryIndex in src/core/api.ts), the browser side of the
 * server-side library copy. It starts a build or an update as a Stash task, follows it (progress for the first-load
 * line, the outcome by run_id), runs verify, reports the backend state (Python missing = backend "unavailable" with
 * no status: the not-personalized state, no error page) and says whether the copy is ready (IndexView.copyDone).
 *
 * Contract: ref/BACKEND-CONTRACT.md 1.1 (one job at a time; READY = queued; the lease; the identifier search), 1.5
 * (Python missing), 3.2 (status), 5.1 / 5.2 (build, incremental), 5.4 (verify row), 5.7 (task runs: run_id, records,
 * "ended without a result"). App: features/feed/work/feed_background_build.dart (single flight, one queued
 * follow-up, 2 min cooldown, retry delays), features/home/state/first_load_line.dart (the per-server flag).
 *
 * The task outlives the page: the run_id and job id are saved by the BackendClient (key toasty.job.*); this piece
 * only asks it (findRunningTask, then followJob) and so a reload picks the running job up again and starts none.
 * Imports only types from api.ts (seam S1). Texts: none here (the wording is the first-load line's, other pieces).
 * Timers only through platform.scheduler, time only through platform.clock.
 */
import type {
  BackendClient, BackendState, IndexStatus, IndexTrigger, IndexView, JobRunState, LibraryIndex, Platform,
  RequestOptions, Result, TaskStatus, Unsubscribe,
} from "./api";
import { STORAGE_KEYS } from "./constants";
import { errorFacts, fail, ok, toastyError } from "./errors";

/** feedIncrementalCooldown (IX-128, IX-203). */
const UPDATE_COOLDOWN_MS = 2 * 60 * 1000;
/** feedBuildRetryDelays (IX-201): the retry after a lost follow or a failed read; the last delay repeats. */
const RETRY_DELAYS_MS: ReadonlyArray<number> = [30_000, 2 * 60_000, 10 * 60_000];
/** A failed build is not started again by a list restart inside this time (a page open or a pull is). */
const FAILED_BUILD_PAUSE_MS = 30_000;
/** While another job holds the lease (a Tasks-page build, an operation-mode writer) the line follows `status` this often. */
const OTHERS_POLL_MS = 15_000;
/** The same while the job is a BUILD that another tab or Stash's Tasks page runs: the progress line follows it closely. */
const OTHERS_BUILD_POLL_MS = 4_000;
/** BACKEND-CONTRACT 5.4: the verify row looks its job up every 2 s while the sheet is open. */
const VERIFY_LOOKUP_MS = 2_000;
/** reportMissing: wait for more ids before one prune; at most 200 ids per list and per session (add-on sync.ts:194). */
const PRUNE_DEBOUNCE_MS = 2_000;
const PRUNE_SESSION_CAP = 200;
/** BACKEND-CONTRACT 5.2: a complete copy whose last update is younger than this is updated as an operation, else as a task. */
const OPERATION_MAX_AGE_MS = 60 * 60 * 1000;
const START_LOCK = "toasty-index-start";
const START_LOCK_WAIT_MS = 10_000;

interface Request {
  readonly trigger: IndexTrigger;
  readonly force: boolean;
  /** observe(): join a job of ours or read `status`, nothing else (never starts a task or an operation; its follow-ups are observes too). */
  readonly observe?: boolean;
}

export function createLibraryIndex(backend: BackendClient, platform: Platform): LibraryIndex {
  const log = platform.log;
  const scheduler = platform.scheduler;
  const copyDoneKey = STORAGE_KEYS.copyDonePrefix + platform.baseUrl;
  const lastUpdateKey = STORAGE_KEYS.indexUpdatePrefix + platform.baseUrl;

  // ---- state ---------------------------------------------------------------------------------------------------

  let rawStatus: IndexStatus | null = null;
  let rawTask: TaskStatus | null = null;
  let buildRun: JobRunState = { kind: "idle" };
  let verifyRun: JobRunState = { kind: "idle" };
  /** The flight in this page: a build or update job being followed. */
  let flight: { readonly jobId: string; readonly kind: "build" | "incremental" } | null = null;
  /** An update running as an operation (not a job, does not outlive the page). */
  let operation = false;
  let copyDone = readFlag();
  const listeners = new Set<(view: IndexView) => void>();

  function readFlag(): boolean {
    try { return platform.kv.getString(copyDoneKey) !== null; } catch { return false; }
  }
  function readLastUpdate(): number | null {
    try {
      const raw = platform.kv.getString(lastUpdateKey);
      const n = raw === null ? NaN : Number(raw);
      return Number.isFinite(n) ? n : null;
    } catch { return null; }
  }
  let lastUpdateMs: number | null = readLastUpdate();
  let lastBuildFailedMs: number | null = null;

  function computeView(): IndexView {
    const bs = backend.state();
    const unavailable = bs === "unavailable";
    const status = unavailable ? null : rawStatus;
    const task = unavailable ? null : rawTask;
    const active = (r: JobRunState): boolean => r.kind === "queued" || r.kind === "running";
    const running = !unavailable && (
      (task !== null && task.lease_held) || flight !== null || operation || active(buildRun) || active(verifyRun));
    return Object.freeze({ backend: bs, status, task, running, buildRun, verifyRun, copyDone });
  }
  let current: IndexView = computeView();

  function commit(): void {
    const next = computeView();
    if (
      next.backend === current.backend && next.status === current.status && next.task === current.task
      && next.running === current.running && next.buildRun === current.buildRun && next.verifyRun === current.verifyRun
      && next.copyDone === current.copyDone
    ) return;
    current = next;
    for (const l of [...listeners]) {
      try { l(current); } catch (e) { log.error("index listener threw", String(e)); }
    }
  }

  backend.subscribe(() => commit());

  /** The copy is complete: set once, kept in the browser for this server, never cleared. */
  function markCopyDone(): void {
    if (copyDone) return;
    copyDone = true;
    try { platform.kv.setString(copyDoneKey, "1"); } catch (e) { log.warn("copy flag not stored (kept for this page load)", String(e)); }
  }

  function noteUpdate(): void {
    lastUpdateMs = platform.clock.nowMs();
    try { platform.kv.setString(lastUpdateKey, String(lastUpdateMs)); } catch { /* the backend's own cooldown still holds */ }
  }

  // ---- status reads ---------------------------------------------------------------------------------------------

  let statusInFlight: Promise<boolean> | null = null;
  /** One read at a time (a tick that finds one running does not start another). Resolves true when it answered. */
  function readStatus(): Promise<boolean> {
    if (statusInFlight !== null) return statusInFlight;
    if (backend.state() !== "ready") return Promise.resolve(false);
    const p = (async (): Promise<boolean> => {
      const r = await backend.status();
      if (!r.ok) {
        if (r.error.kind !== "cancelled") log.warn("index status not read", errorFacts(r.error));
        return false;
      }
      rawStatus = r.value.index;
      rawTask = r.value.task;
      if (r.value.index.complete) markCopyDone();
      commit();
      return true;
    })().finally(() => { statusInFlight = null; });
    statusInFlight = p;
    return p;
  }

  // ---- the retry timer (a lost follow or a failed read; never a failed build) --------------------------------------

  let retryStep = 0;
  let retryTimer: number | null = null;
  let retryReal = false; // the pending retry was set by a real request: an observe request never cancels, replaces or delays it
  function clearRetry(): void {
    if (retryTimer !== null) { scheduler.clearTimeout(retryTimer); retryTimer = null; retryReal = false; }
  }
  function scheduleRetry(why: string, observe = false): void {
    if (observe && retryTimer !== null && retryReal) return; // a real retry is pending: an observe adds nothing that could shadow it
    clearRetry();
    retryReal = !observe;
    const delay = RETRY_DELAYS_MS[Math.min(retryStep, RETRY_DELAYS_MS.length - 1)] as number;
    retryStep++;
    log.info("index: trying again in " + Math.round(delay / 1000) + " s (" + why + ")");
    retryTimer = scheduler.setTimeout(() => { retryTimer = null; retryReal = false; request({ trigger: "page_open", force: false, ...(observe ? { observe: true } : {}) }); }, delay);
  }

  let othersTimer: number | null = null;
  let othersReal = false; // the pending poll was set by a real request: an observe request never cancels or replaces it
  function clearOthers(observe = false): void {
    if (observe && othersReal) return;
    if (othersTimer !== null) { scheduler.clearTimeout(othersTimer); othersTimer = null; othersReal = false; }
  }
  function scheduleOthers(observe: boolean): void {
    if (observe && othersTimer !== null && othersReal) return; // a real poll is pending: an observe adds nothing
    clearOthers();
    othersReal = !observe;
    // A build running under someone else's lease is looked at faster (the numbers move); any other job holding it (a verify, a writer) every 15 s.
    const building = rawStatus !== null && rawStatus.phase === "building" && rawTask !== null && rawTask.lease_held;
    othersTimer = scheduler.setTimeout(() => { othersTimer = null; othersReal = false; request({ trigger: "page_open", force: false, ...(observe ? { observe: true } : {}) }); }, building ? OTHERS_BUILD_POLL_MS : OTHERS_POLL_MS);
  }

  // ---- the pipeline: single flight with ONE queued follow-up (IX-208) -------------------------------------------------

  let pipeline: Promise<void> | null = null;
  let queued: Request | null = null;
  let ranOnce = false;

  function request(req: Request): void {
    if (pipeline !== null) {
      queued = queued === null ? req : {
        trigger: queued.trigger, force: queued.force || req.force,
        ...(queued.observe === true && req.observe === true ? { observe: true } : {}), // one real request among them makes the follow-up real
      };
      return;
    }
    pipeline = (async (): Promise<void> => {
      let next: Request | null = req;
      while (next !== null) {
        try { await step(next); } catch (e) { log.error("index step failed", String(e)); }
        next = queued;
        queued = null;
      }
    })().finally(() => { pipeline = null; });
  }

  /** The backend is known to run, or null with the reason logged (Python missing and "old" end here). */
  async function ensureBackend(req: Request): Promise<boolean> {
    let state: BackendState = backend.state();
    if (state === "unknown" || (state === "unavailable" && req.observe !== true && (req.trigger === "page_open" || req.trigger === "pull"))) {
      state = await backend.detect(); // BACKEND-CONTRACT 1.5 (4b): a screen opening re-checks
      commit();
    }
    if (state !== "ready") log.info("index: backend " + state + ": no library copy work");
    return state === "ready";
  }

  type OurKind = "build" | "incremental" | "verify";
  /** The ONE job of ours that exists, of any action (at most one at a time: a build, an update and a verify never overlap). */
  async function findOurJob(): Promise<Result<{ jobId: string; kind: OurKind } | null>> {
    for (const kind of ["build", "incremental", "verify"] as const) {
      const r = await backend.findRunningTask(kind);
      if (!r.ok) return fail(r.error);
      if (r.value !== null) return ok({ jobId: r.value, kind });
    }
    return ok(null);
  }

  async function step(req: Request): Promise<void> {
    clearOthers(req.observe === true);
    if (!(await ensureBackend(req))) return;

    // 1. a job of ours already exists (this page earlier, another tab, a page before a reload): join it, start none
    const found = await findOurJob();
    const obs = req.observe === true;
    if (!found.ok) { log.warn("index: job lookup failed", errorFacts(found.error)); scheduleRetry("job lookup", obs); return; }
    if (found.value !== null) { await followAny(found.value.jobId, found.value.kind, false, obs); return; }

    // 2. what the copy is now
    if (!(await readStatus()) || rawStatus === null || rawTask === null) { scheduleRetry("status", obs); return; }
    if (!(obs && retryReal)) { retryStep = 0; clearRetry(); } // an observe leaves a real retry (and its back-off) alone
    const status = rawStatus;

    // 3. another job holds the lease (a Tasks-page run or an operation-mode writer): never start over it; follow `status`
    if (rawTask.lease_held) {
      scheduleOthers(obs);
      return;
    }
    if (obs) return; // observe() stops here: nothing below starts anything

    // 4. due?
    const now = platform.clock.nowMs();
    const firstRun = !ranOnce;
    ranOnce = true;
    let kind: "build" | "incremental";
    if (!status.complete) {
      if (!req.force && lastBuildFailedMs !== null && req.trigger === "list_restarted" && now - lastBuildFailedMs < FAILED_BUILD_PAUSE_MS) return;
      kind = "build";
    } else {
      if (req.trigger === "list_restarted" && firstRun) return; // IX-205: ignored before the first run
      const due = req.force || lastUpdateMs === null || now - lastUpdateMs >= UPDATE_COOLDOWN_MS;
      if (!due) return;
      kind = "incremental";
    }

    // 5a. BACKEND-CONTRACT 5.2: complete copy and the last update under an hour ago -> an operation, else a task
    if (kind === "incremental" && lastUpdateMs !== null && now - lastUpdateMs < OPERATION_MAX_AGE_MS) {
      await runOperation(req.force);
      return;
    }

    // 5. start (or join, if another tab was faster) under the start lock
    const started = await startLocked(kind, req.force);
    if (started === null) return;
    if (!started.ok) { log.warn("index: " + kind + " task not started", errorFacts(started.error)); scheduleRetry("start"); return; }
    await followAny(started.value.jobId, started.value.kind, started.value.fresh, false);
  }

  /** Follow our job of any kind to its end, then decide again (a verify that ended leaves the build or update to the next step). */
  async function followAny(jobId: string, kind: OurKind, fresh: boolean, observe: boolean): Promise<void> {
    if (kind !== "verify") { await follow(jobId, kind, fresh, observe); return; }
    if (!watching && verifyFollow === null) {
      // the Feed sheet is closed: verifyRun is not followed (5.4); start nothing over the job and look again later
      scheduleOthers(observe);
      return;
    }
    const mine = verifyFollow;
    if (mine !== null) await mine.done; else await followVerify(jobId, fresh);
    if (queued === null) queued = { trigger: "page_open", force: false, ...(observe ? { observe: true } : {}) }; // decide again now that the verify job has ended
  }

  /** The update as an operation (5.2). One at a time (the pipeline is single flight). Cut by a page leave: nothing is
   *  recorded, so the next page open finds the update due and runs it again (the backend's own cooldown and lease apply). */
  async function runOperation(force: boolean): Promise<void> {
    operation = true;
    commit();
    const r = await backend.incremental({ asTask: false, ...(force ? { force: true } : {}) });
    operation = false;
    if (!r.ok) {
      commit();
      if (r.error.kind === "cancelled") return;
      log.warn("index: update operation failed", errorFacts(r.error));
      if (r.error.backendCode === "lease_held") {
        scheduleOthers(false);
      } else scheduleRetry("update operation");
      return;
    }
    const reply = r.value as { mode?: string };
    if (reply.mode === "needs_build") log.info("index: update answered needs_build; the next open builds");
    else { noteUpdate(); retryStep = 0; }
    commit();
    await readStatus();
  }

  /** Start under the cross-tab start lock; inside it look once more (a second tab may have started the job). */
  async function startLocked(
    kind: "build" | "incremental", force: boolean,
  ): Promise<Result<{ jobId: string; kind: OurKind; fresh: boolean }> | null> {
    const inside = async (): Promise<Result<{ jobId: string; kind: OurKind; fresh: boolean }>> => {
      const again = await findOurJob();
      if (!again.ok) return fail(again.error);
      if (again.value !== null) return ok({ ...again.value, fresh: false });
      const r = kind === "build"
        ? await backend.build({ asTask: true }, undefined)
        : await backend.incremental({ asTask: true, ...(force ? { force: true } : {}) }, undefined);
      if (!r.ok) return fail(r.error);
      if (!("jobId" in r.value)) return fail(toastyError("unknown", "the task start answered without a job id", { operation: kind }));
      return ok({ jobId: r.value.jobId, kind, fresh: true });
    };
    const locked = await platform.lock.run(START_LOCK, { waitMs: START_LOCK_WAIT_MS }, inside);
    if (locked !== null) return locked;
    // not obtained within the wait: another tab is starting; join its job if it exists by now, else leave it to the next refresh
    const late = await findOurJob();
    if (late.ok && late.value !== null) return ok({ ...late.value, fresh: false });
    log.info("index: start lock not obtained; another tab is starting the task");
    return null;
  }

  /** Follow our job to its end (BackendClient.followJob polls FindJob every 2 s; each tick reads `status` for the counts). */
  async function follow(jobId: string, kind: "build" | "incremental", fresh: boolean, observe = false): Promise<void> {
    flight = { jobId, kind };
    if (kind === "build" && fresh) buildRun = { kind: "queued" }; // just started: READY until the first tick says otherwise
    commit();
    const setRun = (r: JobRunState): void => { if (kind === "build") buildRun = r; };
    const res = await backend.followJob(jobId, {
      onTick: (st: string) => {
        if (st === "READY") setRun({ kind: "queued" });
        else if (st === "RUNNING" || st === "STOPPING") { setRun({ kind: "running" }); void readStatus(); }
        commit();
      },
    });
    flight = null;
    if (!res.ok) {
      if (res.error.kind !== "cancelled") {
        log.warn("index: lost the " + kind + " job (it keeps running; found again by its identifier)", errorFacts(res.error));
        setRun({ kind: "idle" });
        commit();
        scheduleRetry("follow", observe);
      } else commit();
      return;
    }
    const outcome = res.value.outcome;
    setRun(outcome);
    const failedRun = outcome.kind === "ended_without_result" || outcome.kind === "stopped" || (outcome.kind === "result" && !outcome.result.ok);
    if (outcome.kind === "ended_without_result") log.warn("index: the " + kind + " job ended without a result record (see Stash's log)");
    if (outcome.kind === "stopped") log.info("index: the " + kind + " job was stopped");
    if (outcome.kind === "result" && !outcome.result.ok) log.warn("index: the " + kind + " job failed", String(outcome.result.code));
    if (failedRun) { if (kind === "build") lastBuildFailedMs = platform.clock.nowMs(); } else { noteUpdate(); retryStep = 0; }
    commit();
    await readStatus(); // the final counts and the complete flag
  }

  // ---- the interface ----------------------------------------------------------------------------------------------

  // ---- verify (BACKEND-CONTRACT 5.4) ------------------------------------------------------------------------------

  let watching = false;
  let watchGen = 0;
  let lookupTimer: number | null = null;
  let verifyFollow: { readonly jobId: string; readonly ctrl: AbortController; done: Promise<void> } | null = null;

  const isActive = (r: JobRunState): boolean => r.kind === "queued" || r.kind === "running";

  function followVerify(jobId: string, fresh: boolean): Promise<void> {
    if (verifyFollow !== null) return verifyFollow.done;
    const ctrl = new AbortController();
    const entry = { jobId, ctrl, done: Promise.resolve() };
    verifyFollow = entry;
    entry.done = runVerifyFollow(jobId, fresh, ctrl);
    return entry.done;
  }
  async function runVerifyFollow(jobId: string, fresh: boolean, ctrl: AbortController): Promise<void> {
    const gen = watchGen;
    if (fresh) verifyRun = { kind: "queued" };
    commit();
    const res = await backend.followJob(jobId, {
      signal: ctrl.signal,
      onTick: (st: string) => {
        if (gen !== watchGen) return;
        if (st === "READY") verifyRun = { kind: "queued" };
        else if (st === "RUNNING" || st === "STOPPING") verifyRun = { kind: "running" };
        commit();
      },
    });
    if (verifyFollow !== null && verifyFollow.jobId === jobId) verifyFollow = null;
    if (gen !== watchGen) return; // the sheet closed: watchVerify(false) already set the state
    if (!res.ok) {
      if (res.error.kind !== "cancelled") log.warn("index: lost the verify job", errorFacts(res.error));
      verifyRun = { kind: "idle" };
      commit();
      return;
    }
    const outcome = res.value.outcome;
    verifyRun = outcome;
    if (outcome.kind === "ended_without_result") log.warn("index: the verify job ended without a result record (see Stash's log)");
    commit();
    await readStatus(); // last_verify_at, counts
  }

  /** B4: the verify start in flight in this page (verify() calls made meanwhile join it). */
  let verifyStarting: Promise<Result<void>> | null = null;

  /** At most ONE job of ours: ours (verify included) that is READY or RUNNING is joined, never a second one started. A
   *  build or update joined here is itself a full verify (IX-215). The lookup and the start run under the cross-tab start
   *  lock, as builds and updates do (startLocked), so two tabs at once start one verify task. */
  async function startVerify(force: boolean): Promise<Result<void>> {
    if (flight !== null || operation || verifyFollow !== null) return ok(undefined);
    type Got = { jobId: string; kind: OurKind; fresh: boolean };
    const inside = async (): Promise<Result<Got>> => {
      if (backend.state() === "ready") {
        const other = await findOurJob();
        if (other.ok && other.value !== null) return ok({ ...other.value, fresh: false });
      }
      const r = await backend.verify({ deep: true, force });
      if (!r.ok) return fail(r.error);
      if (!("jobId" in r.value)) return fail(toastyError("unknown", "the verify task start answered without a job id", { operation: "verify" }));
      return ok({ jobId: r.value.jobId, kind: "verify", fresh: true });
    };
    let got = await platform.lock.run(START_LOCK, { waitMs: START_LOCK_WAIT_MS }, inside);
    if (got === null) {
      // not obtained within the wait: another tab is starting a job; join it if it exists by now
      const late = await findOurJob();
      if (late.ok && late.value !== null) got = ok({ ...late.value, fresh: false });
      else {
        log.info("index: start lock not obtained; another tab is starting a task");
        return fail(toastyError("unknown", "another tab is starting a task; try again", { operation: "verify" }));
      }
    }
    if (!got.ok) return fail(got.error);
    if (got.value.kind === "verify") {
      if (watching && verifyFollow === null) void followVerify(got.value.jobId, got.value.fresh);
    } else request({ trigger: "page_open", force: false }); // join the build or update and follow it
    return ok(undefined);
  }

  function clearLookup(): void {
    if (lookupTimer !== null) { scheduler.clearTimeout(lookupTimer); lookupTimer = null; }
  }
  /** While the sheet is open: look the verify job up by its identifier every 2 s (a followed job is polled by followJob itself). */
  function lookupVerify(gen: number): void {
    if (!watching || gen !== watchGen) return;
    void (async (): Promise<void> => {
      if (verifyFollow === null && backend.state() === "ready") {
        const r = await backend.findRunningTask("verify");
        if (!watching || gen !== watchGen) return;
        if (r.ok && r.value !== null) void followVerify(r.value, false);
        else if (r.ok && isActive(verifyRun)) { verifyRun = { kind: "idle" }; commit(); } // it ended while nobody followed it
        else if (!r.ok && r.error.kind !== "cancelled") log.warn("index: verify lookup failed", errorFacts(r.error));
      }
      if (!watching || gen !== watchGen) return;
      lookupTimer = scheduler.setTimeout(() => { lookupTimer = null; lookupVerify(gen); }, VERIFY_LOOKUP_MS);
    })();
  }

  // ---- reportMissing -----------------------------------------------------------------------------------------------

  const pendingScenes = new Set<string>();
  const pendingGalleries = new Set<string>();
  const seenMissing = new Set<string>();
  let prunedThisSession = 0;
  let pruneTimer: number | null = null;
  let pruneBusy = false;

  async function flushPrune(): Promise<void> {
    pruneTimer = null;
    if (pruneBusy) return;
    if (backend.state() !== "ready") { log.info("index: missing ids not reported (backend not ready)"); return; }
    const room = PRUNE_SESSION_CAP - prunedThisSession;
    if (room <= 0) { pendingScenes.clear(); pendingGalleries.clear(); return; }
    const sceneIds = [...pendingScenes].slice(0, room);
    const galleryIds = [...pendingGalleries].slice(0, Math.max(0, room - sceneIds.length));
    if (sceneIds.length + galleryIds.length === 0) return;
    for (const id of sceneIds) pendingScenes.delete(id);
    for (const id of galleryIds) pendingGalleries.delete(id);
    pruneBusy = true;
    const r = await backend.prune({ sceneIds, galleryIds });
    pruneBusy = false;
    if (!r.ok) {
      log.warn("index: prune failed (the ids are dropped; a later read reports them again)", errorFacts(r.error));
      for (const id of sceneIds) seenMissing.delete("scene-" + id);
      for (const id of galleryIds) seenMissing.delete("gallery-" + id);
    } else {
      prunedThisSession += sceneIds.length + galleryIds.length;
      log.info("index: prune answered", r.value);
    }
    if (pendingScenes.size + pendingGalleries.size > 0 && prunedThisSession < PRUNE_SESSION_CAP) {
      pruneTimer = scheduler.setTimeout(() => { void flushPrune(); }, PRUNE_DEBOUNCE_MS);
    }
  }

  function subscribe(listener: (view: IndexView) => void): Unsubscribe {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }

  return {
    view: () => current,

    subscribe,

    refresh(trigger: IndexTrigger): void {
      request({ trigger, force: trigger === "pull" });
    },

    observe(opts?: { readonly read?: boolean }): void {
      if (copyDone && opts?.read !== true) return; // the first copy exists for this server: the indicator never shows again, so nothing to look at
      request({ trigger: "page_open", force: false, observe: true });
    },

    ready(timeoutMs: number, opts?: RequestOptions): Promise<IndexView> {
      return new Promise<IndexView>((resolve) => {
        if (current.status?.complete === true || opts?.signal?.aborted) { resolve(current); return; }
        let timer: number | null = null;
        let unsub: Unsubscribe = () => undefined;
        const onAbort = (): void => finish();
        const finish = (): void => {
          if (timer !== null) scheduler.clearTimeout(timer);
          unsub();
          opts?.signal?.removeEventListener("abort", onAbort);
          resolve(current);
        };
        unsub = subscribe((v) => { if (v.status?.complete === true) finish(); });
        timer = scheduler.setTimeout(finish, timeoutMs);
        opts?.signal?.addEventListener("abort", onAbort, { once: true });
      });
    },

    verify(opts: { force: boolean }): Promise<Result<void>> {
      // B4: single flight in this page (a second call while the first is starting joins it: a double click) ...
      if (verifyStarting !== null) return verifyStarting;
      const p: Promise<Result<void>> = startVerify(opts.force).finally(() => { if (verifyStarting === p) verifyStarting = null; });
      verifyStarting = p;
      return p;
    },

    watchVerify(open: boolean): void {
      if (open === watching) return;
      watching = open;
      watchGen++;
      clearLookup();
      if (open) { lookupVerify(watchGen); return; }
      if (verifyFollow !== null) { verifyFollow.ctrl.abort(); verifyFollow = null; }
      if (!isActive(verifyRun)) { verifyRun = { kind: "idle" }; }
      commit();
    },

    reportMissing(ids: { scenes?: ReadonlyArray<string>; galleries?: ReadonlyArray<string> }): void {
      let added = 0;
      for (const id of ids.scenes ?? []) { if (!seenMissing.has("scene-" + id)) { seenMissing.add("scene-" + id); pendingScenes.add(id); added++; } }
      for (const id of ids.galleries ?? []) { if (!seenMissing.has("gallery-" + id)) { seenMissing.add("gallery-" + id); pendingGalleries.add(id); added++; } }
      if (added === 0 || pruneTimer !== null || prunedThisSession >= PRUNE_SESSION_CAP) return;
      pruneTimer = scheduler.setTimeout(() => { void flushPrune(); }, PRUNE_DEBOUNCE_MS);
    },
  };
}
