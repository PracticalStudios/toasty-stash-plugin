"""
Toasty Stash plugin backend: registry (NEW file, not from the add-on).

The action table. A module adds an operation by registering a handler here; main.py
only looks actions up. This file imports nothing from the backend, so any module may
import it without creating a cycle.

A handler is `handler(ctx)` and returns the value that is sent as {"output": value}.
`ctx` is a Context. Handlers raise to report errors (main turns that into {"error": ...}).
"""

ACTIONS = {}

# One entry per ops_*.py file that failed to load: {"file": base name, "error": one line}.
# Filled by main.py at startup; read by the "load_errors" action.
LOAD_ERRORS = []


class DuplicateActionError(ValueError):
    """Two registrations of one action name. main.py does not skip this one: it stops startup."""


class Context:
    """What a handler gets: the open index connection and the request."""

    def __init__(self, feed_conn, args, gql_client, feed_db_path, server_connection):
        self.feed_conn = feed_conn
        self.args = args
        self.gql_client = gql_client
        self.feed_db_path = feed_db_path
        self.server_connection = server_connection


def register(name, write=False, needs_index=True):
    """Decorator: register `name`. write=True opens the index with the long
    (writer) lock budget, as the add-on did for build/incremental/prune/verify.
    needs_index=False: main.py does not open or schema-check the index file for
    this action (it must answer even when the index is missing or damaged)."""
    def deco(fn):
        if name in ACTIONS:
            raise DuplicateActionError("action registered twice: %s" % name)
        ACTIONS[name] = (fn, bool(write), bool(needs_index))
        return fn
    return deco


def is_write_action(name):
    entry = ACTIONS.get(name)
    return bool(entry and entry[1])


def needs_index_action(name):
    """True unless the action was registered with needs_index=False. Unknown names count as True."""
    entry = ACTIONS.get(name)
    return bool(entry is None or entry[2])
