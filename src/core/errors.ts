/**
 * D-01 errors.ts: the one place that turns transport failures, HTTP statuses, GraphQL errors, aborts and timeouts into
 * ToastyError kinds (interface: src/core/api.ts, seam decision S2; app: core/result.dart, data/graphql/failure_mapper.dart).
 * No user-visible text here: messages are for logs and a "copy details" button only.
 *
 * Imports only types from api.ts (seam decision S1).
 */
import type { ClientErrorCode, Result, ToastyError, ToastyErrorKind } from "./api";

const KINDS: ReadonlySet<string> = new Set<ToastyErrorKind>([
  "offline", "timeout", "cancelled", "unauthorized", "http", "graphql", "not_found", "backend",
  "backend_unavailable", "bad_id", "store_newer", "storage_full", "media", "unknown",
]);

export function toastyError(
  kind: ToastyErrorKind,
  message: string,
  extra?: Omit<ToastyError, "kind" | "message">,
): ToastyError {
  return Object.freeze({ ...(extra ?? {}), kind, message }) as ToastyError;
}

export function isToastyError(v: unknown): v is ToastyError {
  if (typeof v !== "object" || v === null) return false;
  const o = v as { kind?: unknown; message?: unknown };
  return typeof o.kind === "string" && KINDS.has(o.kind) && typeof o.message === "string";
}

// ---- helpers used by the rest of D-01 (not part of the interface file) -------------------------------------------------

export function ok<T>(value: T): Result<T> {
  return { ok: true, value };
}

export function fail<T = never>(error: ToastyError): Result<T> {
  return { ok: false, error };
}

/** The app's isConnectivityFailure: the server could not be reached (Offline, Timeout, Dns). */
export function isConnectivityError(e: ToastyError): boolean {
  return e.kind === "offline" || e.kind === "timeout";
}

/**
 * BACKEND-CONTRACT 1.4 (the one table of codes): the code a ToastyError stands for, as ClientErrorCode lists them.
 * `unauthorized` (HTTP 401) is its own code and never a transport_failure; the backend's handled codes pass through;
 * a request that did not complete (offline, timeout, an HTTP status other than 401, a reply that is not an envelope,
 * a GraphQL error of the call itself) is `transport_failure`. Errors that are no code (cancelled, bad id, media ...) give null.
 */
export function clientErrorCode(e: ToastyError): ClientErrorCode | null {
  switch (e.kind) {
    case "unauthorized": return "unauthorized";
    case "backend_unavailable": return "backend_unavailable";
    case "store_newer": return "user_store_newer";
    case "backend": return e.backendCode ?? "internal";
    case "offline": case "timeout": case "http": case "graphql": case "unknown": return "transport_failure";
    default: return null;
  }
}

/** Text of a thrown value for the `message` field (logs only). */
export function describeThrown(e: unknown): string {
  if (e instanceof Error) return (e.name ? e.name + ": " : "") + e.message;
  try {
    return String(e);
  } catch {
    return "unprintable value";
  }
}

/**
 * A value thrown by fetch (or while reading the body) that is not our own abort or timeout.
 * Browsers throw TypeError for every network-level failure (no connection, DNS, refused, CORS); an AbortError that is not
 * ours is a cancel; anything else is unknown.
 */
export function errorFromThrown(e: unknown, operation: string): ToastyError {
  const name = typeof e === "object" && e !== null ? String((e as { name?: unknown }).name ?? "") : "";
  if (name === "AbortError") return toastyError("cancelled", describeThrown(e), { operation, cause: e });
  if (name === "TypeError" || e instanceof TypeError) return toastyError("offline", describeThrown(e), { operation, cause: e });
  return toastyError("unknown", describeThrown(e), { operation, cause: e });
}

/** HTTP 401 is its own kind (DATA-CONTRACT rule 10); any other non-success status is `http`. */
export function errorFromStatus(status: number, operation: string, detail?: string): ToastyError {
  if (status === 401) return toastyError("unauthorized", "HTTP 401" + (detail ? ": " + detail : ""), { status, operation });
  return toastyError("http", "HTTP " + status + (detail ? ": " + detail : ""), { status, operation });
}

/** DATA-CONTRACT rule 8 and the app's regex: "scene with id 999999 not found". */
const MISSING_ID = /\b(?:scene|gallery|image|performer|studio|tag|group)\s+with id (\S+) not found/i;

export function missingIdOf(message: string): string | null {
  const m = MISSING_ID.exec(message);
  return m ? (m[1] as string) : null;
}

/**
 * An `errors` array of a GraphQL answer. Ids that no longer exist give kind "not_found" with `missingIds` (StashData turns
 * that into per-id results); everything else is kind "graphql".
 */
export function errorFromGraphql(
  errors: ReadonlyArray<unknown>,
  operation: string,
  status?: number,
): ToastyError {
  const messages: string[] = [];
  const missing: string[] = [];
  for (const e of errors) {
    const m = typeof e === "object" && e !== null && typeof (e as { message?: unknown }).message === "string"
      ? ((e as { message: string }).message)
      : String(e);
    messages.push(m);
    const id = missingIdOf(m);
    if (id !== null && !missing.includes(id)) missing.push(id);
  }
  const text = messages.join("; ");
  const extra: Omit<ToastyError, "kind" | "message"> = status === undefined
    ? { operation, cause: errors }
    : { operation, status, cause: errors };
  if (missing.length > 0) return toastyError("not_found", text, { ...extra, missingIds: missing });
  return toastyError("graphql", text, extra);
}

/**
 * Review M-D2 (privacy): what a log line may say about an error. Stash's and the backend's message texts can carry names
 * and file paths (a scene path in a scan error, a filter name), so log lines carry the kind, the backend code, the HTTP
 * status and the operation only; `message` stays on the ToastyError for the "copy details" button.
 */
export function errorFacts(e: ToastyError): { kind: string; code: string | null; status: number | null; operation: string | null } {
  return { kind: e.kind, code: e.backendCode ?? null, status: e.status ?? null, operation: e.operation ?? null };
}
