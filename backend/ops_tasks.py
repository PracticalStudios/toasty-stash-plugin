"""
Toasty Stash plugin backend: ops_tasks (piece B-04, new file).

Registers the contract's operations that main.py used to hold with the add-on's reply shapes (build, incremental,
prune, verify, candidates, profile_data, precomputed, db_state: the handlers of B-02, ops_index_plays.CONTRACT_HANDLERS)
and the three that had no handler yet: `ping` (3.1), `status` (3.2) and `init_session` (4.1, the index part of B-02 plus the
user documents of B-03). The tasks of 5.7 are the same actions run with a `run_id` or with text arguments; tasks.wire()
(called by main.py after every ops file is loaded) reports them.
"""

import os
import re
import sqlite3
import sys
import time

import contract
import tasks
import user_store
from index_build import (
    INDEX_FILENAME,
    SCHEMA_VERSION,
    get_meta,
    lease_state,
    open_feed_db,
)
from index_read import index_status, init_session_reads
from ops_index_plays import (
    CONTRACT_HANDLERS,
    BadRequest,
    arg_contract,
    arg_int,
    failed,
)
from registry import LOAD_ERRORS, register
from user_store import StoreError

_HERE = os.path.dirname(os.path.abspath(__file__))


def _user_path(ctx):
    return user_store.user_store_path(os.path.dirname(os.path.abspath(ctx.feed_db_path)))


def _reply(ctx, fn, needs_contract=True):
    """The contract's envelope for the operations of this file; a user store failure becomes its own code (1.3)."""
    t0 = time.perf_counter()
    args = ctx.args if isinstance(ctx.args, dict) else {}
    rid = args.get("request_id") if isinstance(args.get("request_id"), str) else None
    try:
        if needs_contract:
            problem = contract.contract_problem(arg_contract(args))
            if problem:
                return failed(problem[0], problem[1], rid)
        body = fn(args)
        out = {"ok": True}
        if rid is not None:
            out["request_id"] = rid
        out["took_ms"] = int(round((time.perf_counter() - t0) * 1000))
        out.update(body)
        return out
    except BadRequest as e:
        return failed("bad_request", str(e), rid)
    except StoreError as e:
        extra = dict(e.fields)
        if e.code == "busy":
            extra.setdefault("retry_after_ms", contract.BUSY_RETRY_MS)
        return failed(e.code, e.message, rid, **extra)
    except sqlite3.OperationalError as e:
        if "locked" in str(e).lower():
            return failed("busy", "the library copy stayed locked", rid, retry_after_ms=contract.BUSY_RETRY_MS)
        raise


# ── 3.1 ping ─────────────────────────────────────────────────────────────────

def _plugin_version():
    try:
        with open(os.path.join(os.path.dirname(_HERE), "toasty-stash.yml"), encoding="utf-8") as f:
            m = re.search(r"^version:\s*(\S+)", f.read(), re.M)
        return m.group(1).strip("\"'") if m else "unknown"
    except OSError:
        return "unknown"


def _writable(data_dir):
    probe = os.path.join(data_dir, ".write-probe-%d" % os.getpid())
    try:
        with open(probe, "w") as f:
            f.write("x")
        os.remove(probe)
        return True
    except OSError:
        return False


def _server_offset(path):
    """The stored `server_utc_offset_minutes` (3.1: Stash's own, null until sampled), read without writing."""
    if not os.path.exists(path):
        return None
    try:
        conn = open_feed_db(path, write=False)
        try:
            v = get_meta(conn, "server_utc_offset_minutes")
        finally:
            conn.close()
        return int(v) if v not in (None, "") else None
    except Exception:
        return None


def _ping(ctx, args):
    """3.1. BK-2: never raises and creates no database file: a field that cannot be read keeps its default (a data folder
    the backend cannot write answers `data_dir_writable: false`, which is a reply, not an error). The user file is read
    on a read-only connection (`user_store.summary_readonly`: no create, no repair, no lock file)."""
    out = {
        "contract": contract.CONTRACT, "min_client_contract": contract.MIN_CLIENT_CONTRACT,
        "plugin_version": "unknown", "python_version": sys.version.split()[0],
        "python_executable": "", "sqlite_version": sqlite3.sqlite_version,
        "data_dir_writable": False,
        "index_schema_version": SCHEMA_VERSION, "user_schema_version": user_store.USER_SCHEMA_VERSION,
        "user_store_state": "missing", "index_state": "missing", "store_epoch": "",
        "server_time": user_store.utc_now_text(), "server_utc_offset_minutes": None, "load_errors": [],
    }

    def field(fn):
        try:
            fn()
        except Exception:
            pass
    data_dir = None
    try:
        data_dir = os.path.dirname(os.path.abspath(ctx.feed_db_path))
    except Exception:
        pass
    field(lambda: out.update(plugin_version=_plugin_version()))
    field(lambda: out.update(python_executable=contract.redact(sys.executable or "")))
    field(lambda: out.update(load_errors=[{k: contract.redact(v) if isinstance(v, str) else v for k, v in dict(x).items()}
                                          for x in LOAD_ERRORS]))
    if data_dir is not None:
        field(lambda: out.update(data_dir_writable=_writable(data_dir)))
        field(lambda: out.update({k: v for k, v in user_store.summary_readonly(
            user_store.user_store_path(data_dir)).items()}))
        field(lambda: out.update(index_state="ok" if os.path.exists(os.path.join(data_dir, INDEX_FILENAME)) else "missing"))
        field(lambda: out.update(server_utc_offset_minutes=_server_offset(ctx.feed_db_path)))
    return out


@register("ping", needs_index=False)
def _op_ping(ctx):
    return _reply(ctx, lambda args: _ping(ctx, args), needs_contract=False)


# ── 3.2 status ───────────────────────────────────────────────────────────────

def _status(ctx, args):
    index = index_status(ctx.feed_conn)
    last, recent = tasks.read_results(_user_path(ctx))
    return {"index": index, "task": {"lease_held": lease_state(ctx.feed_conn)["held"],
                                     "last_result": last, "recent_results": recent}}


@register("status")
def _op_status(ctx):
    return _reply(ctx, lambda args: _status(ctx, args))


# ── 4.1 init_session ─────────────────────────────────────────────────────────

def _init_session(ctx, args):
    seed = args.get("seed")
    if seed is not None:
        seed = arg_int(args, "seed", lo=0, hi=2147483646)
    per_page = arg_int(args, "per_page", default=384, lo=1, hi=1000)
    wanted = args.get("docs")
    if wanted is not None:
        if not isinstance(wanted, list) or any(not isinstance(k, str) or not user_store.KEY_RE.match(k) for k in wanted):
            raise BadRequest("docs must be a list of document keys")
    t0 = time.perf_counter()
    epoch, docs = user_store.read_docs(_user_path(ctx))
    docs_ms = int(round((time.perf_counter() - t0) * 1000))
    learning = (docs.get("learning") or {}).get("value")
    shown = learning.get("recentlyShown") if isinstance(learning, dict) else None
    excluded = [k for k in shown if isinstance(k, str)] if isinstance(shown, list) else []
    out = init_session_reads(ctx.feed_conn, seed=seed, per_page=per_page, excluded=excluded)
    out["timings"]["docs"] = docs_ms
    out["store_epoch"] = epoch
    out["docs"] = docs if wanted is None else {k: v for k, v in docs.items() if k in wanted}
    return out


@register("init_session")
def _op_init_session(ctx):
    return _reply(ctx, lambda args: _init_session(ctx, args))


# ── the index operations (B-02's handlers) ───────────────────────────────────

register("build", write=True)(CONTRACT_HANDLERS["build"])
register("incremental", write=True)(CONTRACT_HANDLERS["incremental"])
register("prune", write=True)(CONTRACT_HANDLERS["prune"])
register("verify", write=True)(CONTRACT_HANDLERS["verify"])
register("candidates")(CONTRACT_HANDLERS["candidates"])
register("profile_data")(CONTRACT_HANDLERS["profile_data"])
register("precomputed")(CONTRACT_HANDLERS["precomputed"])
register("db_state")(CONTRACT_HANDLERS["db_state"])
