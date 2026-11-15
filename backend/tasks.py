"""
Toasty Stash plugin backend: tasks (piece B-04, new file; ref/BACKEND-CONTRACT.md 1.1, 5.7).

The seven tasks on Stash's own Tasks page run the actions `build`, `incremental`, `verify`, `import_addon_state` and
`delete_all_data` with fixed arguments. Stash cannot tell the plugin whether a call is a task or an operation, so THIS RULE
decides (one place, `is_task_run`): a call of one of those five actions is a task run when it carries a `run_id`
(the browser starts its jobs with one, 1.1) or when `contract` arrives as text (a Tasks-page run: Stash hands every
defaultArgs value over as text, 1.2). Everything else is an operation and is not recorded.

`wire(actions)` wraps those five registered handlers once, after all ops files are loaded. A wrapped handler, for a task run:
  1. takes the run's `run_id` from the arguments or makes one; a `run_id` that is present but not 16 to 80 letters or digits
     makes a failure record (code bad_request) that carries a backend-made id (the bad value is never echoed);
  2. writes the plain log lines of 5.7 (a) to standard error in Stash's plugin log format and the progress lines;
  3. runs the ordinary handler (which validates arguments by the typing rule of 1.2 and takes the index lease);
  4. writes ONE record into the user file (user_meta.task_results, the ten newest, newest first, and last_task_result) in one
     SQLite transaction, BEFORE the closing log line: a kill leaves either the old records or the new list, never half of one.
A run that is killed before step 4 leaves the previous records (5.7 b). The texts come from log_texts.py, generated from
src/core/stringsWeb.ts by tools/strings/gen-log-texts.mjs.
"""

import json
import os
import secrets
import sys

import contract
import user_store
from index_build import _is_corruption_error, get_meta
from log_texts import COUNT_PARAMS, KEY_PARAMS, TEXTS
from user_store import StoreError

TASK_ACTIONS = ("build", "incremental", "verify", "import_addon_state", "delete_all_data")
_NAME_KEY = {
    "build": "webPluginTaskBuildName",
    "incremental": "webPluginTaskUpdateName",
    "verify": "webPluginTaskVerifyName",
    "import_preview": "webPluginTaskImportPreviewName",
    "import": "webPluginTaskImportName",
    "replace": "webPluginTaskReplaceName",
    "delete": "webPluginTaskDeleteName",
}
_ARGUMENTS = ("action", "contract", "force", "deep", "dry_run", "mode", "confirm", "scope", "run_id")
_PART_KEY = {"likes": "webLogPartLikes", "learning": "webLogPartLearning", "feed_settings": "webLogPartFeedSettings"}
MESSAGE_CAP = 500
SOH, STX = "\x01", "\x02"


# ── the log (Stash's plugin log protocol: SOH level STX text, level t d i w e p) ─────────────────────────────────

def _is_number(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and v == v


def _group(n):
    """formatWebCount of stringsWeb.ts: digit grouping (en: 12,000), at most 3 fraction digits."""
    if isinstance(n, int):
        return "{:,}".format(n)
    text = "{:,.3f}".format(n).rstrip("0").rstrip(".")
    return "0" if text in ("-0", "") else text


def _plain(v):
    """JavaScript's String(v) for a text or a number (12; 1.5; a whole float without its fraction)."""
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return str(v)


def _find_close(src, start):
    depth = 0
    for k in range(start, len(src)):
        if src[k] == "{":
            depth += 1
        elif src[k] == "}":
            depth -= 1
            if depth == 0:
                return k
    return -1


def _options(text):
    """parseOptions of strings.ts: "=1{...} other{...}" to {selector: option text}."""
    out = {}
    pos = 0
    while pos < len(text):
        start = text.find("{", pos)
        if start < 0:
            if text[pos:].strip() == "":
                break
            raise ValueError("bad option list")
        selector = text[pos:start].strip()
        close = _find_close(text, start)
        if close < 0 or selector == "":
            raise ValueError("bad option list")
        out[selector] = text[start + 1:close]
        pos = close + 1
    return out


def _render(src, values, hash_text):
    """renderText of src/core/strings.ts (the formatter of the browser's tw()): {name}; {name, plural, =N{..} one{..}
    other{..}}; {name, select, ..}; # inside a plural option; apostrophe quoting. A missing value is an empty text."""
    out = []
    i = 0
    while i < len(src):
        ch = src[i]
        if ch == "'":
            nxt = src[i + 1:i + 2]
            if nxt == "'":
                out.append("'")
                i += 2
                continue
            if nxt in ("{", "}") or (nxt == "#" and hash_text is not None):
                end = src.find("'", i + 1)
                if end < 0:
                    end = len(src)
                out.append(src[i + 1:end])
                i = end + 1
                continue
            out.append(ch)
            i += 1
            continue
        if ch == "#" and hash_text is not None:
            out.append(hash_text)
            i += 1
            continue
        if ch == "{":
            close = _find_close(src, i)
            if close < 0:
                raise ValueError("unclosed brace in message")
            out.append(_argument(src[i + 1:close], values))
            i = close + 1
            continue
        out.append(ch)
        i += 1
    return "".join(out)


def _argument(inner, values):
    """renderArgument of strings.ts."""
    first = inner.find(",")
    if first < 0:
        v = values.get(inner.strip())
        return "" if v is None else _plain(v)
    name = inner[:first].strip()
    second = inner.find(",", first + 1)
    kind = (inner[first + 1:] if second < 0 else inner[first + 1:second]).strip()
    if kind not in ("plural", "select"):
        raise ValueError("unsupported argument type: " + kind)
    opts = _options("" if second < 0 else inner[second + 1:])
    value = values.get(name)
    if kind == "select":
        chosen = "" if value is None else _plain(value)
        body = opts.get(chosen, opts.get("other"))
        if body is None:
            raise ValueError("no select option for " + name)
        return _render(body, values, None)
    n = None
    if _is_number(value):
        n = value
    elif isinstance(value, str) and value.strip():
        try:
            n = float(value)
        except ValueError:
            n = None
        if n is not None and n != n:
            n = None
    if n is None:
        body = opts.get("other")
    elif ("=" + _plain(n)) in opts:
        body = opts["=" + _plain(n)]
    else:
        body = opts.get("one" if n == 1 else "other", opts.get("other"))     # Intl.PluralRules("en")
    if body is None:
        raise ValueError("no plural option for " + name)
    if n is None:
        return _render(body, dict(values, **{name: ""}), "")
    return _render(body, values, _plain(n))


def tw(key, **params):
    """The text of `key` formatted as tw() of src/core/stringsWeb.ts formats it (BK-1): a text or number parameter is put
    in as it is; a count parameter (COUNT_PARAMS of the table) is shown with digit grouping (12,000) and is also given as
    `<name>Count` (the raw number) for the plural form; a key parameter (KEY_PARAMS: pass, part, reason) is the KEY of
    another text (a key without its prefix gets the fallback); plural and select forms are resolved by the same ICU subset
    as the browser's formatter. A key missing from the table, or a text that cannot be formatted, gives the key itself,
    never an invented sentence and never the raw ICU source."""
    text = TEXTS.get(key)
    if text is None:
        return key
    values = {}
    for name, v in params.items():
        if isinstance(v, str) or _is_number(v):
            values[name] = v
    for name in COUNT_PARAMS.get(key, ()):
        v = params.get(name)
        if _is_number(v):
            values[name] = _group(v)
            values[name + "Count"] = v
    for name, (prefix, fallback) in KEY_PARAMS.get(key, {}).items():
        r = params.get(name)
        r = "undefined" if r is None else str(r)
        ok = r in TEXTS and r.startswith(prefix) and r != key
        values[name] = TEXTS[r if ok else fallback]
    try:
        return _render(text, values, None)
    except ValueError:
        return key


def emit(level, text):
    """One log line on standard error. A failed write (closed pipe) never fails the task. BK-3: the home folder is
    replaced by `~` in every line (contract.redact)."""
    line = (SOH + level + STX + " ".join(contract.redact(text).splitlines()) + "\n").encode("utf-8", "replace")
    try:
        err = getattr(sys.stderr, "buffer", None)
        if err is not None:
            err.write(line)
            err.flush()
        else:
            sys.stderr.write(line.decode("utf-8", "replace"))
            sys.stderr.flush()
    except Exception:
        pass


def progress_line(fraction):
    emit("p", "%.4f" % max(0.0, min(1.0, float(fraction))))


def reason_key(code):
    """The plain reason for a task_failed line, by error code (the mapping of webLogReasonKey in stringsWeb.ts)."""
    return {"stash_unreachable": "webLogReasonStashUnreachable", "busy": "webLogReasonBusy",
            "user_store_newer": "webLogReasonNewer", "conflict": "webLogReasonConflict",
            "addon_not_found": "webLogReasonAddonNotFound",
            "addon_schema_unknown": "webLogReasonAddonUnreadable"}.get(code, "webLogReasonGeneric")


# ── which calls are tasks ────────────────────────────────────────────────────────────────────────────────────────

def is_task_run(args):
    if not isinstance(args, dict) or args.get("action") not in TASK_ACTIONS:
        return False
    return "run_id" in args or isinstance(args.get("contract"), str)


def _true(v):
    return v is True or v == "true"


def task_of(args):
    """The task name of 5.7 b for a call: build, incremental, verify, import_preview, import, replace or delete."""
    a = args.get("action")
    if a == "import_addon_state":
        if _true(args.get("dry_run")):
            return "import_preview"
        return "replace" if args.get("mode") == "replace" else "import"
    return {"delete_all_data": "delete"}.get(a, a)


def task_name(task):
    return TEXTS.get(_NAME_KEY[task], _NAME_KEY[task])


def make_run_id():
    return secrets.token_hex(16)


def argument_of(message):
    """The name of the bad argument in a bad_request message (the handlers start their message with it)."""
    m = str(message or "")
    if "needs confirm" in m:
        return "confirm"
    first = m.split(" ", 1)[0]
    return first if first in _ARGUMENTS else "action"


# ── the record in the user file (5.7 b) ──────────────────────────────────────────────────────────────────────────

def _decode_list(raw):
    try:
        v = json.loads(raw) if raw else []
    except ValueError:
        return []
    return [r for r in v if isinstance(r, dict)] if isinstance(v, list) else []


def record_result(user_path, rec):
    """Put `rec` first in user_meta.task_results (ten kept) and in last_task_result, in ONE transaction. A user file
    with a newer schema is never changed: StoreError user_store_newer."""
    def run(conn, ver):
        if ver > user_store.USER_SCHEMA_VERSION:
            raise StoreError("user_store_newer", "the user file was written by a newer plugin (schema %d)" % ver)
        conn.execute("BEGIN IMMEDIATE")
        try:
            kept = _decode_list(user_store._meta_get(conn, "task_results"))
            results = ([rec] + kept)[:contract.TASK_RESULTS_KEPT]
            user_store._meta_set(conn, "task_results", json.dumps(results, separators=(",", ":")))
            user_store._meta_set(conn, "last_task_result", json.dumps(rec, separators=(",", ":")))
            conn.execute("COMMIT")
        except BaseException:
            user_store._rollback(conn)
            raise
    user_store.with_store(user_path, True, run)


def read_results(user_path):
    """(last_result or None, recent_results) for `status`: the ten newest records, newest first."""
    def run(conn, ver):
        return _decode_list(user_store._meta_get(conn, "task_results"))
    recent = user_store.with_store(user_path, False, run)[:contract.TASK_RESULTS_KEPT]
    return (recent[0] if recent else None), recent


# ── progress ─────────────────────────────────────────────────────────────────────────────────────────────────────

class BuildProgress:
    """5.7 a for the build: one info line when a pass starts (names, scenes, galleries; the total when the library totals
    are stored) and one progress value per page, done / total of the current pass when the total is known."""

    def __init__(self, conn):
        self.conn = conn
        self.kind = None

    def _total(self, kind):
        try:
            v = get_meta(self.conn, "library_" + kind)
            return int(v) if v is not None else None
        except Exception:
            return None

    def __call__(self, cp):
        kind = cp.get("kind")
        total = self._total(kind) if kind in ("scenes", "galleries") else None
        if kind != self.kind:
            self.kind = kind
            pass_key = {"names": "webLogPassNames", "scenes": "webLogPassScenes", "galleries": "webLogPassGalleries"}.get(kind)
            if pass_key:
                if total is not None:
                    emit("i", tw("webLogPassStarted", **{"pass": pass_key, "total": total}))
                else:
                    emit("i", tw("webLogPassStartedUnknown", **{"pass": pass_key}))
        if total:
            done = cp.get(kind, 0)
            progress_line((done if isinstance(done, int) else 0) / float(total))
        elif kind == "names":
            progress_line(0.0)


def counting_client(client):
    """A GraphQL client that writes one progress value per request (update and verify walk pages of unknown number, so the
    value is n / (n + 8), always below 1; the closing 1.0 comes with the finished line)."""
    state = {"n": 0}

    def gql(*a, **k):
        res = client(*a, **k)
        state["n"] += 1
        progress_line(state["n"] / (state["n"] + 8.0))
        return res
    return gql


# ── one task run ─────────────────────────────────────────────────────────────────────────────────────────────────

def _counts_text(key, incoming):
    inc = incoming if isinstance(incoming, dict) else {}

    def n(name):
        v = inc.get(name, 0)
        return v if isinstance(v, int) and not isinstance(v, bool) else 0
    if key == "likes":
        return tw("webLogCountsLikes", liked=n("liked"), notForMe=n("meh"))
    if key == "learning":
        return tw("webLogCountsLearning", tags=n("tag_affinities"), performers=n("performer_affinities"),
                  studios=n("studio_affinities"), interactions=n("interactions"), shown=n("recently_shown"))
    return tw("webLogCountsFeedSettings", settings=n("settings_keys"))


def _doc_lines(task, docs):
    for d in docs if isinstance(docs, list) else []:
        if not isinstance(d, dict) or d.get("key") not in _PART_KEY:
            continue
        part = _PART_KEY[d["key"]]
        action = d.get("action")
        counts = _counts_text(d["key"], d.get("incoming"))
        if action == "skip_not_empty":
            emit("i", tw("webLogDocSkipNotEmpty", part=part))
        elif action == "nothing_to_import":
            emit("i", tw("webLogDocSkipNothing", part=part))
        elif task == "import_preview":
            emit("i", tw("webLogPreviewReplace" if action == "replace" else "webLogPreviewImport", part=part, counts=counts))
        else:
            emit("i", tw("webLogDoneReplace" if action == "replace" else "webLogDoneImport", part=part, counts=counts))


def _details(task, reply):
    skip = ("ok", "request_id", "took_ms")
    if task in ("import_preview", "import", "replace"):
        return {"docs": reply.get("docs", [])}
    if task == "delete":
        return {"removed": reply.get("removed", [])}
    if task == "build":
        return {"scenes": reply.get("scenes", 0), "galleries": reply.get("galleries", 0)}
    return {k: v for k, v in reply.items() if k not in skip}


def _outcome(task, reply):
    """(ok, code, message) of a handler's reply. An update that found no library copy (mode needs_build) did nothing: it
    is recorded as not_ready."""
    if reply.get("ok") is True:
        if task == "incremental" and reply.get("mode") == "needs_build":
            return False, "not_ready", "no library copy exists yet (no cursor)"
        return True, None, None
    code = reply.get("code") if isinstance(reply.get("code"), str) else "internal"
    msg = reply.get("message")
    return False, code, (contract.redact(msg)[:MESSAGE_CAP] if msg is not None else None)


def _finish_lines(task, name, reply, ok, code, message):
    """The closing log lines of 5.7 a (the record is already written)."""
    def num(*path):
        v = reply
        for p in path:
            v = v.get(p) if isinstance(v, dict) else None
        return v if isinstance(v, int) and not isinstance(v, bool) else 0
    if not ok:
        if task == "incremental" and code == "not_ready":
            emit("w", tw("webLogUpdateNeedsBuild", task=name, buildTask=task_name("build")))
        elif code == "lease_held":
            emit("w", tw("webLogLeaseBusyDelete" if task == "delete" else "webLogLeaseBusy", task=name))
        elif code == "bad_request":
            emit("e", tw("webLogTaskFailedArgument", task=name, argument=argument_of(message)))
        else:
            if code == "addon_not_found" and isinstance(reply.get("tried"), list):
                emit("i", tw("webLogAddonPathsTried", paths="; ".join(str(p) for p in reply["tried"])))
            emit("e", tw("webLogTaskFailed", task=name, reason=reason_key(code)))
        if message:
            emit("d", "%s: %s %s" % (task, code, message))
        return
    if task == "incremental" and reply.get("mode") == "skipped" and reply.get("reason") == "cooldown":
        emit("i", tw("webLogUpdateSkipped", task=name))
        return
    if task == "build":
        emit("i", tw("webLogTaskFinishedBuild", task=name, scenes=num("scenes"), galleries=num("galleries")))
    elif task == "incremental":
        emit("i", tw("webLogTaskFinishedUpdate", task=name, scenes=num("scenes"), galleries=num("galleries"),
                     names=num("names", "tags") + num("names", "performers"), plays=num("plays", "synced")))
    elif task == "verify":
        emit("i", tw("webLogTaskFinishedVerify", task=name, stashScenes=num("stash_scenes"),
                     stashGalleries=num("stash_galleries"), copyScenes=num("feed_scenes"),
                     copyGalleries=num("feed_galleries"), removed=num("extras_pruned"), added=num("missing_added")))
    elif task == "delete":
        files = [x.get("file") for x in reply.get("removed", []) if isinstance(x, dict)]
        emit("i", tw("webLogTaskFinishedDelete", task=name, removed=len(files), names=", ".join(str(f) for f in files)))
    elif task == "import_preview":
        _doc_lines(task, reply.get("docs"))
        emit("i", tw("webLogTaskFinishedPreview", task=name))
    else:
        _doc_lines(task, reply.get("docs"))
        emit("i", tw("webLogTaskFinishedImport", task=name))
    if task in ("build", "incremental", "verify"):
        progress_line(1.0)


def _user_path(ctx):
    return user_store.user_store_path(os.path.dirname(os.path.abspath(ctx.feed_db_path)))


def _write_record(ctx, task, run_id, ok, code, message, details):
    rec = {"task": task, "run_id": run_id, "ok": ok, "code": code, "finished_at": user_store.utc_now_text(),
           "message": message, "details": details}
    try:
        record_result(_user_path(ctx), rec)
        return None
    except StoreError as e:
        return e.code
    except Exception as e:
        emit("d", "the task record could not be written: %s: %s" % (type(e).__name__, e))
        return "internal"


def _close(ctx, task, name, run_id, reply, ok, code, message, details):
    """The record, then the closing lines of the task's OWN outcome, then (only when the record could not be written)
    one error line saying so: a task that did its work never reads "failed" because of its record (5.7)."""
    record_failed = _write_record(ctx, task, run_id, ok, code, message, details)
    _finish_lines(task, name, reply, ok, code, message)
    if record_failed is not None:
        emit("e", tw("webLogRecordNotSaved", task=name, reason=reason_key(record_failed)))


_STARTED = []          # m4: set once run_task has started this process's task run (one call per process)


def run_task(handler, ctx):
    """Run `handler(ctx)` as a task (see the module comment). Returns the handler's reply (Stash ignores it)."""
    _STARTED.append(True)
    args = ctx.args
    task = task_of(args)
    name = task_name(task)
    emit("i", tw("webLogTaskStarted", task=name))
    rid = args.get("run_id") if "run_id" in args else None
    bad_run_id = "run_id" in args and not (isinstance(rid, str) and contract.RUN_ID_RE.fullmatch(rid))
    run_id = make_run_id() if (rid is None or bad_run_id) else rid
    if bad_run_id:
        reply = {"ok": False, "code": "bad_request", "message": "run_id must be 16 to 80 letters or digits"}
    else:
        if task == "build":
            ctx.progress = BuildProgress(ctx.feed_conn)
        elif task in ("incremental", "verify") and ctx.gql_client is not None:
            ctx.gql_client = counting_client(ctx.gql_client)
        try:
            reply = handler(ctx)
        except Exception as e:
            reply = {"ok": False, "code": "index_reset" if _is_corruption_error(e) else "internal",
                     "message": contract.redact(" ".join(("%s: %s" % (type(e).__name__, e)).split()))[:MESSAGE_CAP]}
            ok, code, message = _outcome(task, reply)
            _close(ctx, task, name, run_id, reply, ok, code, message, {})
            if code == "index_reset":
                raise           # main.py's own repair (delete the damaged index) follows
            return reply
    if not isinstance(reply, dict):
        reply = {"ok": False, "code": "internal", "message": "the operation answered without an object"}
    ok, code, message = _outcome(task, reply)
    details = _details(task, reply) if ok else {}
    _close(ctx, task, name, run_id, reply, ok, code, message, details)
    return reply


class _PathOnly:
    def __init__(self, feed_db_path):
        self.feed_db_path = feed_db_path


def report_early_failure(feed_db_path, args, code, message):
    """m4: a task run that failed before its handler ran (main.py could not open the index: lock timeout `busy`, damage
    at open `index_reset`, a failed schema reset `internal`) still reports as 5.7 asks: the started line, ONE record with
    the code, the closing lines. Does nothing for a call that is not a task run, or when run_task already reported it.
    Never raises."""
    try:
        if _STARTED or not is_task_run(args) or not feed_db_path:
            return
        _STARTED.append(True)
        task = task_of(args)
        name = task_name(task)
        emit("i", tw("webLogTaskStarted", task=name))
        rid = args.get("run_id")
        ok_id = isinstance(rid, str) and contract.RUN_ID_RE.fullmatch(rid)
        run_id = rid if ok_id else make_run_id()
        reply = {"ok": False, "code": code, "message": message}
        ok, code, message = _outcome(task, reply)
        _close(_PathOnly(feed_db_path), task, name, run_id, reply, ok, code, message, {})
    except Exception:
        pass


def wire(actions):
    """Wrap the five task actions in `actions` (registry.ACTIONS) so a task run is reported. Called once by main.py after
    every ops file is loaded; an action that is not registered is left out."""
    for action in TASK_ACTIONS:
        entry = actions.get(action)
        if entry is None:
            continue
        handler = entry[0]

        def wrapped(ctx, handler=handler):
            if is_task_run(ctx.args):
                return run_task(handler, ctx)
            return handler(ctx)
        wrapped.__name__ = getattr(handler, "__name__", action)
        actions[action] = (wrapped,) + tuple(entry[1:])
