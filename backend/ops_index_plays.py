"""
Toasty Stash plugin backend: ops_index_plays (piece B-02, new file).

The contract-shaped operations of the index (ref/BACKEND-CONTRACT.md 1.2 to 1.4, 4.x, 5.1 to 5.5):
argument typing (1.2), the reply envelope {ok, took_ms, request_id} / {ok: false, code, message}
(1.2, 1.3), and one handler per operation over the B-02 functions in index_build / index_read /
index_sync.

Registered here: `record_play` (new name, contract 5.5).

CONTRACT_HANDLERS below (build, incremental, prune, verify, candidates, profile_data, precomputed, db_state) are
registered by ops_tasks.py (B-04).
init_session is not here: its `docs` and `store_epoch` come from the user store (piece B-03);
index_read.init_session_reads gives the index part.
"""

import re
import time

import contract
from registry import register
from index_build import (
    LeaseHeld,
    LeaseLost,
    _is_corruption_error,
    error_code,
    full_build,
    get_meta_counts,
    is_complete,
    resumable_checkpoint,
)
from index_read import (
    candidates_page,
    profile_rows,
    read_db_state,
    read_precomputed,
)
from index_sync import (
    incremental_sync,
    prune_index,
    record_play,
    verify_index,
)

CONTRACT = contract.CONTRACT                          # one place: contract.py (B-04)
MIN_CLIENT_CONTRACT = contract.MIN_CLIENT_CONTRACT
BUSY_RETRY_MS = contract.BUSY_RETRY_MS
MAX_PRUNE_IDS = 200
MAX_EXCLUDED = 2000
_UTC = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$")
_DIGITS = re.compile(r"^[0-9]+$")


class BadRequest(Exception):
    pass


class TooLarge(Exception):
    pass


class NotReady(Exception):
    pass


# --- argument typing (contract 1.2, B1) ---

def arg_bool(args, name, default=False):
    """A real boolean or exactly "true" / "false"; anything else is bad_request."""
    if name not in args or args[name] is None:
        return default
    v = args[name]
    if v is True or v is False:
        return v
    if v == "true":
        return True
    if v == "false":
        return False
    raise BadRequest("%s must be a boolean" % name)


def arg_int(args, name, default=None, lo=None, hi=None):
    """A whole number: a real integer (a float only when whole) or its decimal text (digits only)."""
    if name not in args or args[name] is None:
        if default is None:
            raise BadRequest("%s is required" % name)
        return default
    v = args[name]
    if isinstance(v, bool):
        raise BadRequest("%s must be a number" % name)
    if isinstance(v, int):
        n = v
    elif isinstance(v, float) and v.is_integer():
        n = int(v)
    elif isinstance(v, str) and _DIGITS.match(v):
        n = int(v)
    else:
        raise BadRequest("%s must be a whole number" % name)
    if (lo is not None and n < lo) or (hi is not None and n > hi):
        raise BadRequest("%s out of range" % name)
    return n


def arg_contract(args):
    """`contract`: digits only ("1"; "1.0", "+1", " 1" and "" are bad_request) or a real integer."""
    v = args.get("contract")
    if isinstance(v, int) and not isinstance(v, bool):
        return v
    if isinstance(v, str) and _DIGITS.match(v):
        return int(v)
    raise BadRequest("contract is required (a whole number)")


def arg_id_list(args, name):
    v = args.get(name, [])
    if v is None:
        return []
    if not isinstance(v, list):
        raise BadRequest("%s must be a list" % name)
    if len(v) > MAX_PRUNE_IDS:
        raise TooLarge("%s has more than %d ids" % (name, MAX_PRUNE_IDS))
    return [arg_int({"x": x}, "x", lo=1) for x in v]


# --- envelope (contract 1.2, 1.3) ---

def _one_line(e):
    return contract.redact(" ".join(("%s: %s" % (type(e).__name__, e)).split()))[:500]


def failed(code, message, request_id=None, **extra):
    out = {"ok": False, "code": code, "message": contract.redact(message)}       # BK-3: no home folder leaves
    if request_id is not None:
        out["request_id"] = request_id
    out.update(extra)
    return out


def contract_op(fn):
    """Wrap fn(ctx, args) -> dict into the contract's reply. Index damage is re-raised so main.py's
    own recovery (delete the damaged files) runs."""
    def handler(ctx):
        t0 = time.perf_counter()
        args = ctx.args if isinstance(ctx.args, dict) else {}
        rid = args.get("request_id") if isinstance(args.get("request_id"), str) else None
        try:
            problem = contract.contract_problem(arg_contract(args))      # 1.6: from the minimum up to our own
            if problem:
                return failed(problem[0], problem[1], rid)
            body = fn(ctx, args)
            out = {"ok": True}
            if rid is not None:
                out["request_id"] = rid
            out["took_ms"] = int(round((time.perf_counter() - t0) * 1000))
            out.update(body)
            return out
        except BadRequest as e:
            return failed("bad_request", str(e), rid)
        except TooLarge as e:
            return failed("too_large", str(e), rid)
        except NotReady as e:
            return failed("not_ready", str(e), rid)
        except (LeaseHeld, LeaseLost) as e:
            return failed("lease_held", str(e), rid)
        except Exception as e:
            if _is_corruption_error(e):
                raise
            code = error_code(e)
            if code == "busy":
                return failed("busy", _one_line(e), rid, retry_after_ms=BUSY_RETRY_MS)
            return failed(code, _one_line(e), rid)
    handler.__name__ = "contract_" + fn.__name__.lstrip("_")
    return handler


# --- operations ---

def _record_play(ctx, args):
    at = args.get("at")
    if at is not None and not (isinstance(at, str) and _UTC.match(at)):
        raise BadRequest("at must be a UTC time yyyy-MM-ddTHH:mm:ssZ")
    sid = arg_int(args, "scene_id", lo=1)
    pc = arg_int(args, "play_count", lo=1)
    return record_play(ctx.feed_conn, sid, pc, at)


def _build(ctx, args):
    force = arg_bool(args, "force")
    conn = ctx.feed_conn
    if not force and is_complete(conn) and resumable_checkpoint(conn) is None:
        s, g = get_meta_counts(conn)
        return {"skipped": True, "reason": "complete", "resumed": False, "live": False, "scenes": s, "galleries": g}
    # ctx.progress: set by tasks.py for a task run (5.7 a); None for an operation.
    return full_build(ctx.gql_client, conn, db_path=ctx.feed_db_path, force=force, progress=getattr(ctx, "progress", None))


def _incremental(ctx, args):
    return incremental_sync(ctx.gql_client, ctx.feed_conn, force=arg_bool(args, "force"))


def _prune(ctx, args):
    return prune_index(ctx.gql_client, ctx.feed_conn, arg_id_list(args, "scene_ids"),
                       arg_id_list(args, "gallery_ids"))


def _verify(ctx, args):
    return verify_index(ctx.gql_client, ctx.feed_conn, deep=arg_bool(args, "deep"), force=arg_bool(args, "force"))


def _candidates(ctx, args):
    sort = args.get("sort")
    if not isinstance(sort, str) or not sort:
        raise BadRequest("sort is required")
    kind = args.get("type", "all")
    if kind not in ("all", "scenes", "galleries"):
        raise BadRequest("type must be all, scenes or galleries")
    per_page = arg_int(args, "per_page", default=384, lo=1, hi=1000)
    page = arg_int(args, "page", default=0, lo=0)
    cursor = args.get("cursor")
    if cursor is not None and not isinstance(cursor, str):
        raise BadRequest("cursor must be a string or null")
    excluded = args.get("excluded", [])
    if excluded is None:
        excluded = []
    if not isinstance(excluded, list) or any(isinstance(x, bool) or not isinstance(x, (str, int)) for x in excluded):
        raise BadRequest("excluded must be a list of item keys or numbers")
    if len(excluded) > MAX_EXCLUDED:
        raise TooLarge("excluded has more than %d entries" % MAX_EXCLUDED)
    s, g = get_meta_counts(ctx.feed_conn)
    if s + g == 0:
        raise NotReady("the library copy is empty")
    return candidates_page(ctx.feed_conn, sort, kind, per_page, page, cursor, excluded)


def _profile_data(ctx, args):
    return {"rows": profile_rows(ctx.feed_conn, arg_int(args, "limit", default=1000, lo=1, hi=1000))}


def _precomputed(ctx, args):
    return read_precomputed(ctx.feed_conn)


def _db_state(ctx, args):
    return {"db_state": read_db_state(ctx.feed_conn)}


# Contract handlers for names main.py still holds with the add-on's shapes (see the file comment).
CONTRACT_HANDLERS = {
    "build": contract_op(_build),
    "incremental": contract_op(_incremental),
    "prune": contract_op(_prune),
    "verify": contract_op(_verify),
    "candidates": contract_op(_candidates),
    "profile_data": contract_op(_profile_data),
    "precomputed": contract_op(_precomputed),
    "db_state": contract_op(_db_state),
}

record_play_op = register("record_play")(contract_op(_record_play))
