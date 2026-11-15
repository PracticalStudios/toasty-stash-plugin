"""
Toasty Stash plugin backend: main

Entry and dispatch: reads the request from stdin, opens the index file, looks the action up in the registry table (registry.py), prints the reply.
Every operation registers from an ops_*.py file (see README.md); tasks.wire() makes the five task actions report (B-04).

Moved from the Stash Feed add-on backend (feed-backend.py); lines per chunk:
  - original lines 2507-2736: main dispatch, output, output_error
Moved, not rewritten. See backend/MOVED.md for every deliberate difference.
"""

import importlib
import json
import os
import sys
from registry import (
    ACTIONS,
    LOAD_ERRORS,
    Context,
    DuplicateActionError,
    is_write_action,
    needs_index_action,
    register,
)
from index_build import (
    SchemaVersionError,
    _delete_db_files,
    _is_corruption_error,
    get_feed_db_path,
    init_schema,
    make_gql_client,
    open_feed_db,
)
import contract
import tasks


# --- original lines 2507-2736: main dispatch, output, output_error ---

# ── Main Dispatch ────────────────────────────────────────────────────────────

# The operations are registered by the ops_*.py files (ops_index_plays, ops_tasks, ops_user_store). The add-on's
# handlers that lived here (init_session, candidates, build, update, incremental, prune, save_state, load_state,
# profile_data, precomputed, db_state, check_stale, checkpoint, verify, safety_check, write_log) were replaced by the
# contract's (B-04, ref/BACKEND-CONTRACT.md 9.1: `update`, `save_state`, `load_state`, `check_stale`, `checkpoint`,
# `safety_check` and `write_log` are not carried); see MOVED.md.

@register("load_errors", needs_index=False)
def _op_load_errors(ctx):
    # Read-only: the ops_*.py files that failed to load at startup (empty when all loaded).
    return {"load_errors": [dict(x) for x in LOAD_ERRORS]}


def _one_line_error(e):
    """"Type: message" on one line, with this backend folder's path removed (base names only)."""
    text = "%s: %s" % (type(e).__name__, e)
    here = os.path.dirname(os.path.abspath(__file__))
    for form in (here + os.sep, here.replace("\\", "/") + "/", here.replace("/", "\\") + "\\"):
        text = text.replace(form, "")
    return " ".join(text.split())


def _load_op_modules():
    """Import every ops_*.py file next to this one, so a later piece adds
    operations by adding a file, without editing main.py (see README.md).
    A file that fails to import is skipped and recorded in registry.LOAD_ERRORS;
    the other files and actions keep working. A duplicate action name still stops startup."""
    # "import main" from an ops file must get this running module, not a second copy of it.
    sys.modules["main"] = sys.modules[__name__]
    here = os.path.dirname(os.path.abspath(__file__))
    for fn in sorted(os.listdir(here)):
        if fn.startswith("ops_") and fn.endswith(".py"):
            before = dict(ACTIONS)
            try:
                importlib.import_module(fn[:-3])
            except DuplicateActionError:
                raise
            except Exception as e:
                # Drop any handlers the failed file registered before it failed.
                ACTIONS.clear()
                ACTIONS.update(before)
                msg = _one_line_error(e)
                LOAD_ERRORS.append({"file": fn, "error": msg})
                try:
                    # m3: Stash's plugin log protocol (warning level), like every other line of the backend
                    print("\x01w\x02ops file skipped: %s: %s" % (fn, contract.redact(msg)), file=sys.stderr)
                except Exception:
                    pass
    tasks.wire(ACTIONS)         # B-04: a task run of build, incremental, verify, import or delete reports (5.7)


# --- main dispatch (lines 2509-2723 of the original, if/elif chain replaced by a table lookup) ---

def main():
    raw_input = sys.stdin.read()
    input_data = json.loads(raw_input)

    server_connection = input_data.get("server_connection", {})
    args = input_data.get("args", {})
    action = args.get("action", "")

    feed_db_path = None
    feed_conn = None
    del tasks._STARTED[:]          # m4: one call per process; cleared for callers that run main() more than once
    try:
        _load_op_modules()
        if action not in ACTIONS:
            # Contract 1.2 / 1.3: a handled failure is an output, not an {"error": ...}.
            output({"ok": False, "code": "unknown_action", "message": "Unknown action: %s" % action})
            return
        feed_db_path = get_feed_db_path(server_connection)
        if not needs_index_action(action):
            # Registered with needs_index=False: no index open, no schema check, and no
            # index repair on error (an error here must never delete the index file).
            try:
                ctx = Context(None, args, make_gql_client(server_connection), feed_db_path, server_connection)
                output(ACTIONS[action][0](ctx))
            except Exception as e:
                output_error(str(e))
            return
        # Writers get the 15s lock budget; read-path spawns a 2s floor so an
        # interactive entry can never stall behind a writer's full budget.
        # ("verify" writes only in deep mode, but always runs off-path.)
        is_write = is_write_action(action)
        feed_conn = open_feed_db(feed_db_path, write=is_write)

        try:
            init_schema(feed_conn)
        except SchemaVersionError:
            # Schema version mismatch — delete and recreate empty (the build
            # job repopulates). All THREE files: leaving the old -wal beside a
            # recreated DB replays stale frames into it (silent corruption).
            feed_conn.close()
            _delete_db_files(feed_db_path)
            feed_conn = open_feed_db(feed_db_path, write=is_write)
            init_schema(feed_conn)

        gql_client = make_gql_client(server_connection)

        ctx = Context(feed_conn, args, gql_client, feed_db_path, server_connection)
        output(ACTIONS[action][0](ctx))

        feed_conn.close()

    except Exception as e:
        if feed_db_path and _is_corruption_error(e):
            _early_task_failure(feed_db_path, args, "index_reset", e)
            # Genuine file corruption (never a lock timeout — see
            # _is_corruption_error): delete all three files so the next spawn
            # starts from an empty index and the build job repopulates it.
            try:
                if feed_conn is not None:
                    feed_conn.close()
            except Exception:
                pass
            try:
                _delete_db_files(feed_db_path)
                # Contract 1.3: index_reset, the browser starts a build. The raw text is diagnostics only.
                output({"ok": False, "code": "index_reset",
                        "message": contract.redact(f"index corrupted, deleted for rebuild: {e}")})
            except Exception as de:
                output_error(f"index corrupted and delete failed (retry next spawn): {de}")
        else:
            _early_task_failure(feed_db_path, args, "busy" if "locked" in str(e).lower() else "internal", e)
            output_error(str(e))


def _early_task_failure(feed_db_path, args, code, e):
    """m4: a task run whose index could not be opened never reached tasks.run_task; it still gets its started line,
    record and closing line (tasks.report_early_failure does nothing when run_task already reported the run)."""
    tasks.report_early_failure(feed_db_path, args if isinstance(args, dict) else {}, code,
                               " ".join(("%s: %s" % (type(e).__name__, e)).split()))


def output(data):
    """Write success response to stdout."""
    print(json.dumps({"output": data}, separators=(",", ":")))


def output_error(msg):
    """Write error response to stdout (BK-3: the home folder replaced by `~`)."""
    print(json.dumps({"error": contract.redact(msg)}))


if __name__ == "__main__":
    main()
