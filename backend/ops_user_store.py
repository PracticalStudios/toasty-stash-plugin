"""
Toasty Stash plugin backend: user-store operations (piece B-03; ref/BACKEND-CONTRACT.md 6.1 to 6.4).

Registers `store_get`, `store_put`, `delete_all_data` and `import_addon_state` with needs_index=False, so
main.py never opens, schema-checks or repairs the index file for them. Each handler validates its request
by the typing rule of 1.2, calls user_store.py and returns the contract's envelope itself (1.2):
`{ok: true, request_id?, took_ms, ...}` or `{ok: false, code, message, request_id?, retry_after_ms?, ...}`;
main.py wraps either in {"output": ...}. An unexpected exception becomes `internal` (never retried, 1.4).

Task reporting (`run_id`, the records, the log lines) is tasks.py (B-04): it wraps import_addon_state and delete_all_data
after loading. `delete_all_data` answers `lease_held` while a live process holds the index lease (6.3, B-04).
"""

import json
import os
import time

import contract
import user_store
from user_store import StoreError
from registry import register
from index_build import _delete_db_files, claim_lease, init_schema, new_owner, open_feed_db, release_lease

CONTRACT = contract.CONTRACT                          # one place: contract.py (B-04)
MIN_CLIENT_CONTRACT = contract.MIN_CLIENT_CONTRACT
ARGS_MAX_BYTES = 8 * 1024 * 1024        # whole store_put args (1.4)


# ── argument typing (1.2) ────────────────────────────────────────────────────

def _bad(msg):
    return StoreError("bad_request", msg)


def _int_digits(v, name, minimum=0):
    """An integer field: a real integer (not a boolean) or digits only ("1"; not "1.0", "+1", " 1", "")."""
    if isinstance(v, bool):
        raise _bad("%s must be a whole number" % name)
    if isinstance(v, int):
        n = v
    elif isinstance(v, str) and v.isascii() and v.isdigit():
        n = int(v)
    else:
        raise _bad("%s must be a whole number" % name)
    if n < minimum:
        raise _bad("%s must be at least %d" % (name, minimum))
    return n


def _bool(v, name, default):
    """A boolean field: a real boolean or exactly "true" / "false"; absent gives `default`."""
    if v is None:
        return default
    if isinstance(v, bool):
        return v
    if v == "true":
        return True
    if v == "false":
        return False
    raise _bad("%s must be true or false" % name)


def _str(v, name):
    if not isinstance(v, str):
        raise _bad("%s must be text" % name)
    return v


def _key(v, name="key"):
    if not isinstance(v, str) or not user_store.KEY_RE.match(v):
        raise _bad("%s is not a valid document key" % name)
    return v


def _edit_id_list(v, name, cap):
    if v is None:
        return []
    if not isinstance(v, list):
        raise _bad("%s must be a list" % name)
    if cap is not None and len(v) > cap:
        raise StoreError("too_large", "%s has %d ids (at most %d)" % (name, len(v), cap))
    for e in v:
        if not isinstance(e, str) or not e or len(e) > user_store.EDIT_ID_MAX_CHARS:
            raise _bad("%s holds an id that is not text of 1 to %d characters" % (name, user_store.EDIT_ID_MAX_CHARS))
    return v


def _check_contract(args):
    if "contract" not in args:
        raise _bad("contract is missing")
    n = _int_digits(args["contract"], "contract")
    problem = contract.contract_problem(n)        # 1.6: from the minimum up to our own number
    if problem:
        raise StoreError(problem[0], problem[1])


def _user_path(ctx):
    return user_store.user_store_path(os.path.dirname(os.path.abspath(ctx.feed_db_path)))


def _envelope(ctx, fn):
    t0 = time.monotonic()
    args = ctx.args if isinstance(ctx.args, dict) else {}
    rid = args.get("request_id")
    try:
        if rid is not None and not isinstance(rid, str):
            rid = None
            raise _bad("request_id must be text")
        _check_contract(args)
        reply = {"ok": True}
        reply.update(fn(args))
        reply["took_ms"] = int((time.monotonic() - t0) * 1000)
    except StoreError as e:
        reply = {"ok": False, "code": e.code, "message": contract.redact(e.message)}
        reply.update(e.fields)
        if isinstance(reply.get("tried"), list):
            reply["tried"] = [contract.redact(p) for p in reply["tried"]]
        if e.code == "busy":
            reply.setdefault("retry_after_ms", 2000)
    except OSError as e:        # BK-2: a data folder the backend cannot write (or read): internal, plain, no path
        reply = {"ok": False, "code": "internal",
                 "message": "%s: the plugin's data folder could not be written or read" % type(e).__name__}
    except Exception as e:      # never a raw traceback to the browser; internal is not retried (1.4)
        reply = {"ok": False, "code": "internal",
                 "message": contract.redact(" ".join(("%s: %s" % (type(e).__name__, e)).split()))}
    if rid is not None:
        reply["request_id"] = rid
    return reply


# ── 6.1 store_get ────────────────────────────────────────────────────────────

def _store_get(ctx, args):
    keys = args.get("keys")
    if keys is not None:
        if not isinstance(keys, list):
            raise _bad("keys must be a list")
        keys = [_key(k, "keys entry") for k in keys]
    epoch = args.get("epoch")
    if epoch is not None:
        epoch = _str(epoch, "epoch")
    known = args.get("known")
    if known is not None:
        if not isinstance(known, dict):
            raise _bad("known must be an object")
        known = {_key(k, "known key"): _int_digits(v, "known revision") for k, v in known.items()}
    check = _edit_id_list(args.get("check_edits"), "check_edits", None)
    return user_store.store_get(_user_path(ctx), keys=keys, epoch=epoch, known=known, check_edits=check)


@register("store_get", needs_index=False)
def _op_store_get(ctx):
    return _envelope(ctx, lambda args: _store_get(ctx, args))


# ── 6.2 store_put ────────────────────────────────────────────────────────────

def _store_put(ctx, args):
    size = len(json.dumps(args, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
    if size > ARGS_MAX_BYTES:
        raise StoreError("too_large", "the request is %d bytes (at most %d)" % (size, ARGS_MAX_BYTES))
    if "writer" not in args:
        raise _bad("writer is missing")
    writer = _str(args["writer"], "writer")
    if "epoch" not in args:
        raise _bad("epoch is missing")
    epoch = _str(args["epoch"], "epoch")
    edit_ids = _edit_id_list(args.get("edit_ids"), "edit_ids", user_store.EDIT_IDS_MAX)
    if len(set(edit_ids)) != len(edit_ids):
        raise _bad("edit_ids holds the same id twice")
    force = _bool(args.get("force"), "force", False)
    raw_docs = args.get("docs")
    if not isinstance(raw_docs, list):
        raise _bad("docs must be a list")
    docs = []
    seen = set()
    for d in raw_docs:
        if not isinstance(d, dict):
            raise _bad("each docs entry must be an object")
        key = _key(d.get("key"))
        if key in seen:
            raise _bad("docs names %s twice" % key)
        seen.add(key)
        if "base_revision" not in d:
            raise _bad("base_revision is missing for %s" % key)
        base = _int_digits(d["base_revision"], "base_revision")
        value = d.get("value")
        if not isinstance(value, dict):
            raise _bad("value of %s must be an object" % key)
        docs.append((key, base, value))
    return user_store.store_put(_user_path(ctx), writer, epoch, edit_ids, docs, force=force)


@register("store_put", needs_index=False)
def _op_store_put(ctx):
    return _envelope(ctx, lambda args: _store_put(ctx, args))


# ── 6.3 delete_all_data ──────────────────────────────────────────────────────

def _claim_index_lease(path):
    """Ruling 6g: take the index lease for the delete. Returns the owner name, or None when there is no index file (or
    one SQLite cannot read: it is removed below either way). A live lease of another writer: `lease_held`."""
    if not os.path.exists(path):
        return None
    try:
        conn = open_feed_db(path, write=True)
    except Exception:
        return None
    try:
        try:
            init_schema(conn)
        except Exception:
            return None
        owner = new_owner()
        if not claim_lease(conn, owner):
            raise StoreError("lease_held", "a build, update or verify is changing the library copy")
        return owner
    except StoreError:
        raise
    except Exception as e:
        if "locked" in str(e).lower():
            raise StoreError("lease_held", "a build, update or verify is changing the library copy")
        return None
    finally:
        conn.close()


def _release_index_lease(path, owner):
    if owner is None:
        return
    try:
        conn = open_feed_db(path, write=True)
        try:
            release_lease(conn, owner)
        finally:
            conn.close()
    except Exception:
        pass


def _delete_all(ctx, args):
    if args.get("confirm") != "delete-all-plugin-data":
        raise _bad("confirm must be delete-all-plugin-data")
    scope = args.get("scope", "all")
    if scope not in ("all", "index", "user"):
        raise _bad("scope must be all, index or user")
    removed = []
    if scope in ("all", "index"):
        # 6.3 and section 5: a build, update or verify that holds the index lease (a live owner process) stops the
        # delete before anything is touched, index or user store: `lease_held`. Ruling 6g: the delete TAKES the lease
        # (claim_lease, as every writer does) and keeps it while the files are removed, so a writer that comes later
        # sees our live lease and answers `lease_held` on every system, not only where Windows' file lock refuses the
        # unlink. Our connection is closed before the removal (the lease row stays; Windows would refuse to delete an
        # open file); a removal that fails releases the lease again.
        owner = _claim_index_lease(ctx.feed_db_path)
        before = user_store.file_sizes(ctx.feed_db_path)
        try:
            _delete_db_files(ctx.feed_db_path)
        except OSError as e:
            _release_index_lease(ctx.feed_db_path, owner)
            raise StoreError("busy", "the library copy file is in use: %s" % type(e).__name__, retry_after_ms=2000)
        conn = open_feed_db(ctx.feed_db_path, write=True)
        try:
            init_schema(conn)
        finally:
            conn.close()
        removed.extend(before)
    path = _user_path(ctx)
    if scope in ("all", "user"):
        before, not_removed, epoch = user_store.reset_store(path)
        removed.extend(before)
        if not_removed:
            # Never silent: in the reply and in Stash's log (warning line webLogDeleteNotRemoved of the wording table, m3).
            import tasks           # here, not at the top: tasks imports this module's neighbours (no import cycle)
            names = ", ".join(x["file"] for x in not_removed)
            tasks.emit("w", tasks.tw("webLogDeleteNotRemoved", files=len(not_removed), names=names))
    else:
        epoch = user_store.summary(path)["store_epoch"]
    reply = {"store_epoch": epoch, "removed": removed}
    if scope in ("all", "user") and not_removed:
        reply["not_removed"] = not_removed
    return reply


@register("delete_all_data", needs_index=False)
def _op_delete_all_data(ctx):
    return _envelope(ctx, lambda args: _delete_all(ctx, args))


# ── 6.4 import_addon_state ───────────────────────────────────────────────────

def _import(ctx, args):
    dry_run = _bool(args.get("dry_run"), "dry_run", True)
    mode = args.get("mode", "fill_empty")
    if mode not in ("fill_empty", "replace"):
        raise _bad("mode must be fill_empty or replace")
    if mode == "replace" and args.get("confirm") != "replace-existing-data":
        raise _bad("mode replace needs confirm replace-existing-data")
    plugin_dir = (ctx.server_connection or {}).get("PluginDir") or ""
    if not plugin_dir:
        raise _bad("the plugin folder is unknown (no PluginDir)")
    data_dir = os.path.dirname(os.path.abspath(ctx.feed_db_path))
    return user_store.import_addon_state(_user_path(ctx), plugin_dir, data_dir, dry_run=dry_run, mode=mode)


@register("import_addon_state", needs_index=False)
def _op_import_addon_state(ctx):
    return _envelope(ctx, lambda args: _import(ctx, args))
