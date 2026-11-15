"""
Toasty Stash plugin backend: the user store (piece B-03; ref/BACKEND-CONTRACT.md section 6).

The user's own data (likes, For you learning, Feed settings, never show, hidden cards, Reels and Home
preferences) as JSON documents with a revision number, in its own file `toasty-user.sqlite` next to the
index file. Nothing in this module touches the index file, and nothing in the index modules touches this
file (contract 7 rule 8, app rule IX-179). Standard library only; from the backend it imports only contract.py
(constants and `redact`, which itself imports nothing from the backend).

Data-safety rules this module guarantees (each with the contract section):
- A write is all or nothing: every change is one SQLite transaction (`BEGIN IMMEDIATE`, journal WAL,
  `synchronous=FULL`). A process killed at any point leaves the last committed state (6.2).
- An edit id is never applied twice: the ids are checked and recorded in the same transaction as the
  documents (`user_applied`, 6.2), kept at least 400 days, cleaned at most once a day.
- A stale revision or an old epoch is refused with the current documents, never merged (6.2, 6.5, 7).
- A damaged file is detected (`PRAGMA quick_check` on every open, or a corruption error), copied aside to
  `toasty-user.sqlite.damaged` (a later one gets a time suffix; the repair path never deletes a copy,
  only `delete_all_data` does, after the store was emptied), and a fresh store
  with a new epoch (reason `recovered`) takes its place (6.5, 8.2, IX-189).
- After every committed write the -wal is checkpointed into the main file at once (`_checkpoint`), so an
  acknowledged edit lives in the main file, where quick_check sees damage, and the -wal is empty between writes.
  Before SQLite opens the store, a non-empty -wal is checked (`wal_problem`): a damaged header, or a damaged frame
  followed by two or more commits, is damage (SQLite would silently ignore it): copied aside first, then recovered.
- A store of ours missing a table, column or primary key, and a SQLite file that is not ours, count as damage
  (kept copy, recovered); a file we did not create is never changed in place. A locked file is never damage.
- The 16 MiB cap counts the stored document values only, never the applied-ids table (6.0, N5).
- A file whose schema version is newer than this code knows is never changed: reads work, writes answer
  `user_store_newer` (8.3, IX-183). The one exception is `delete_all_data`, which replaces it whole.

Errors are raised as StoreError(code, message, **reply_fields); `ops_user_store.py` turns them into the
contract's `{ok: false, code, message, ...}` reply.
"""

import datetime
import filecmp
import json
import os
import re
import secrets
import shutil
import sqlite3
import struct
import threading
import time
import urllib.parse

import contract

USER_FILENAME = "toasty-user.sqlite"
USER_SCHEMA_VERSION = 1
# Migration steps, keyed by the version they upgrade FROM (8.3). A step gets the connection inside the
# open transaction and may only add tables or columns or rewrite rows, never drop user data. None yet.
USER_MIGRATIONS = {}

KEY_RE = re.compile(r"^[a-z][a-z0-9_]{0,39}\Z")     # 6.0
DOC_MAX_BYTES = 2 * 1024 * 1024                      # one document value, UTF-8 bytes of its JSON text (6.0)
STORE_MAX_BYTES = 16 * 1024 * 1024                   # sum of all document values (6.0; applied ids not counted)
EDIT_IDS_MAX = 200                                   # per store_put (6.2)
EDIT_ID_MAX_CHARS = 80                               # 6.2
APPLIED_KEEP_MS = 400 * 24 * 3600 * 1000             # keep an applied edit id at least 400 days (6.2)
CLEANUP_EVERY_MS = 24 * 3600 * 1000                  # clean-up at most once a day (6.2)
WRITE_BUSY_MS = 15000                                # writers wait 15 s (1.3, IX-190)
READ_BUSY_MS = 2000                                  # readers wait 2 s (1.3)
WAL_SWITCH_ATTEMPTS = 60                             # IX-190: 60 tries, 50 ms apart
WAL_SWITCH_PAUSE_S = 0.05
FILE_ATTEMPTS = 5                                    # IX-044 / IX-192: 5 tries, 200 ms x attempt
LOCK_WAIT_S = 15.0                                   # wait for the recovery lock (same budget as a writer)
SQL_CHUNK = 500                                      # ids per IN (...) statement
EPOCH_REASONS = ("created", "deleted", "recovered")
IMPORT_DOC_KEYS = ("likes", "learning", "feed_settings")

# Add-on state keys that are caches or browser-only, never imported (6.0, 6.4).
_ADDON_SKIP_KEYS = frozenset((
    "version", "likedItems", "mehItems", "settings", "coldCache", "cachedProfile", "dbState",
    "lastUpdated", "scrollIndex", "pendingApplied", "neverShow", "hiddenItems",
))

_CORRUPTION_SIGNATURES = (
    "database disk image is malformed",
    "file is not a database",
    "file is encrypted or is not a database",
    "malformed database schema",
)

# The columns every table of ours must have (8.1); `True` marks the primary key. A file of ours that lacks one is
# damaged (it would answer `internal` on every call otherwise): kept aside and replaced like any other damage.
_REQUIRED_COLUMNS = {
    "user_docs": {"key": True, "revision": False, "value": False, "updated_at": False, "writer": False},
    "user_meta": {"key": True, "value": False},
    "user_applied": {"edit_id": True, "applied_at": False},
}
# After a committed write, the checkpoint that moves it into the main file waits at most this long for other
# connections (the commit is already durable in the -wal; waiting longer only delays the reply).
CHECKPOINT_BUSY_MS = 2000

# SQLite's write-ahead log format (https://www.sqlite.org/fileformat2.html, "The WAL file format").
_WAL_MAGIC = (0x377F0682, 0x377F0683)    # low bit: 0 = checksums over little-endian words, 1 = big-endian
_WAL_VERSION = 3007000
_WAL_HEADER = 32
_WAL_FRAME_HEADER = 24

_SCHEMA_SQL = (
    "CREATE TABLE IF NOT EXISTS user_docs (key TEXT PRIMARY KEY, revision INTEGER NOT NULL, "
    "value TEXT NOT NULL, updated_at TEXT NOT NULL, writer TEXT)",
    "CREATE TABLE IF NOT EXISTS user_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS user_applied (edit_id TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)",
    "CREATE INDEX IF NOT EXISTS idx_user_applied_at ON user_applied(applied_at)",
)


class StoreError(Exception):
    """A handled failure with one of the contract's codes (1.3). `fields` go into the reply as they are."""

    def __init__(self, code, message, **fields):
        super().__init__(message)
        self.code = code
        self.message = message
        self.fields = fields


class _Damaged(Exception):
    """The user file failed its integrity check (quick_check not exactly one row 'ok')."""


# ── small helpers ────────────────────────────────────────────────────────────

def user_store_path(data_dir):
    return os.path.join(data_dir, USER_FILENAME)


def utc_now_text():
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def now_ms():
    return int(time.time() * 1000)


def new_epoch():
    return secrets.token_hex(16)   # 128 bits, 32 hexadecimal characters (6.5)


def is_corruption_error(e):
    if isinstance(e, _Damaged):
        return True
    if not isinstance(e, sqlite3.DatabaseError):
        return False
    msg = str(e).lower()
    return any(sig in msg for sig in _CORRUPTION_SIGNATURES)


def is_lock_error(e):
    if not isinstance(e, sqlite3.OperationalError):
        return False
    msg = str(e).lower()
    return "locked" in msg or "busy" in msg


def dump_value(value):
    """The stored JSON text of a document value (UTF-8, compact). NaN and Infinity are refused."""
    try:
        return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    except (TypeError, ValueError) as e:
        raise StoreError("bad_request", "document value is not plain JSON: %s" % e)


def _chunks(seq, n=SQL_CHUNK):
    for i in range(0, len(seq), n):
        yield seq[i:i + n]


def _uri(path, create):
    p = os.path.abspath(path).replace("\\", "/")
    if not p.startswith("/"):
        p = "/" + p                        # Windows drive path: file:/S:/...
    return "file:%s?mode=%s" % (urllib.parse.quote(p, safe="/:"), "rwc" if create else "rw")


# ── cross-process lock (recovery and creation only) ──────────────────────────

_lock_state = threading.local()


class _FileLock:
    """An OS lock on `<user file>.lock`. The OS drops it when the process dies, so a killed holder never
    blocks anyone. The lock file itself is never deleted (deleting lock files races). A thread that already holds it
    (a check made inside a repair) enters again without a second lock."""

    def __init__(self, path, wait_s=LOCK_WAIT_S):
        self.path = path
        self.wait_s = wait_s
        self.fd = None
        self.nested = False

    def __enter__(self):
        held = _lock_state.__dict__.setdefault("held", set())
        key = os.path.normcase(os.path.abspath(self.path))
        if key in held:
            self.nested = True
            return self
        self.fd = os.open(self.path, os.O_RDWR | os.O_CREAT, 0o644)
        deadline = time.monotonic() + self.wait_s
        while True:
            try:
                if os.name == "nt":
                    import msvcrt
                    os.lseek(self.fd, 0, os.SEEK_SET)
                    msvcrt.locking(self.fd, msvcrt.LK_NBLCK, 1)
                else:
                    import fcntl
                    fcntl.flock(self.fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                held.add(key)
                return self
            except OSError:
                if time.monotonic() >= deadline:
                    os.close(self.fd)
                    self.fd = None
                    raise StoreError("busy", "the user store is being repaired by another process",
                                     retry_after_ms=2000)
                time.sleep(0.05)

    def __exit__(self, *exc):
        if self.nested:
            self.nested = False
            return False
        _lock_state.held.discard(os.path.normcase(os.path.abspath(self.path)))
        try:
            if os.name == "nt":
                import msvcrt
                os.lseek(self.fd, 0, os.SEEK_SET)
                msvcrt.locking(self.fd, msvcrt.LK_UNLCK, 1)
            else:
                import fcntl
                fcntl.flock(self.fd, fcntl.LOCK_UN)
        finally:
            os.close(self.fd)
            self.fd = None
        return False


# ── open, schema, damage ─────────────────────────────────────────────────────

def _connect(path, write, create):
    busy_ms = WRITE_BUSY_MS if write else READ_BUSY_MS
    conn = sqlite3.connect(_uri(path, create), uri=True, timeout=busy_ms / 1000.0, isolation_level=None)
    try:
        conn.execute("PRAGMA busy_timeout=%d" % busy_ms)      # first, as the app does (IX-190)
        for attempt in range(WAL_SWITCH_ATTEMPTS):
            try:
                conn.execute("PRAGMA journal_mode=WAL").fetchone()
                break
            except sqlite3.OperationalError as e:
                if not is_lock_error(e) or attempt == WAL_SWITCH_ATTEMPTS - 1:
                    raise
                time.sleep(WAL_SWITCH_PAUSE_S)
        conn.execute("PRAGMA synchronous=FULL")
        return conn
    except BaseException:
        conn.close()
        raise


def _connect_ro(path):
    """A connection that cannot write (`mode=ro`): no journal-mode switch, no pragma that changes the file. Used for every
    decision about a file we did not necessarily create (ours / damaged / newer / foreign), so such a file is never
    changed before it is kept as it was found (8.2). A file that is not in WAL mode gets no -wal or -shm from it."""
    p = os.path.abspath(path).replace("\\", "/")
    if not p.startswith("/"):
        p = "/" + p
    uri = "file:%s?mode=ro" % urllib.parse.quote(p, safe="/:")
    conn = sqlite3.connect(uri, uri=True, timeout=READ_BUSY_MS / 1000.0, isolation_level=None)
    try:
        conn.execute("PRAGMA busy_timeout=%d" % READ_BUSY_MS)
        return conn
    except BaseException:
        conn.close()
        raise


_HOT_TAG = ".damaged.hotjournal-"


def _fsync_path(p):
    fd = os.open(p, os.O_RDWR | getattr(os, "O_BINARY", 0))
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def _fsync_dir(p):
    """Flush the folder entry of a new file where the system allows it (Windows cannot open a folder: skipped)."""
    try:
        fd = os.open(os.path.dirname(os.path.abspath(p)) or ".", os.O_RDONLY)
    except OSError:
        return
    try:
        os.fsync(fd)
    except OSError:
        pass
    finally:
        os.close(fd)


def _copy_durable(src, dst):
    """A byte-for-byte copy, flushed to disk (the file, then its folder entry)."""
    _file_retry(shutil.copyfile, src, dst)
    _fsync_path(dst)
    _fsync_dir(dst)


def _hot_pairs(path):
    """The complete pre-playback copies of this store (main copy + journal copy; the journal copy is placed last, so a pair
    exists only when complete), and the leftovers of an unfinished copy or removal (temporary names, a lone part)."""
    d = os.path.dirname(os.path.abspath(path))
    prefix = os.path.basename(path) + _HOT_TAG
    try:
        names = sorted(n for n in os.listdir(d) if n.startswith(prefix))
    except OSError:
        return [], []
    pairs, junk = [], []
    for n in names:
        full = os.path.join(d, n)
        if ".tmp" in n:
            junk.append(full)
        elif n.endswith("-journal"):
            if os.path.exists(full[:-len("-journal")]):
                pairs.append(full[:-len("-journal")])
            else:
                junk.append(full)
        elif not os.path.exists(full + "-journal"):
            junk.append(full)
    return pairs, junk


def _adopt_orphans(path, junk):
    """A kill between the two renames that make a pair the kept copy (journal copy first, main copy second) leaves the main
    copy alone beside a kept `-journal` without its file: finish the move, so the kept copy is complete."""
    d = os.path.dirname(os.path.abspath(path))
    base = os.path.basename(path) + ".damaged"
    lone = [j for j in junk if ".tmp" not in os.path.basename(j) and os.path.exists(j)]
    if not lone:
        return
    try:
        orphans = [os.path.join(d, n[:-len("-journal")]) for n in sorted(os.listdir(d))
                   if n.startswith(base) and ".hotjournal-" not in n and n.endswith("-journal")
                   and not os.path.exists(os.path.join(d, n[:-len("-journal")]))]
    except OSError:
        return
    for src, dst in zip(lone, orphans):
        _file_retry(os.replace, src, dst)
        junk.remove(src)


def _drop_pair(main):
    _remove_quietly(main + "-journal")      # the journal copy first: a pair is complete only while it exists
    _remove_quietly(main)


def _finish_hot_journal(path):
    """BK-4 / 8.2: a process killed inside a rollback-journal transaction leaves a hot `-journal` beside the file. Our own
    files have one only in one window: the creation of a store (`_create_under_lock`, `_new_recovered_store`), where the
    first write that switches a new file to WAL is itself a rollback-journal transaction. A read-only connection cannot roll
    it back, so before any read-only judgement a non-empty `-journal` is handed to SQLite on a plain read-write connection
    that only reads: SQLite rolls it back to the last committed state. That changes the bytes of a file that may not be ours
    (8.2: never changed in place), so, under the repair lock and BEFORE SQLite may do it, the file and its journal are
    copied aside byte for byte (`<file>.damaged.hotjournal-<token>` and `...-journal`; written under a `.tmp` name, flushed,
    renamed, the journal copy last). Then the playback, then the usual check: ours and healthy, the two copies are removed;
    not ours or damaged, they are what is kept (`recover_damaged` makes them the kept copy). A kill at any step leaves the
    original pair untouched (before the playback) or the complete copies; a pair left by a killed run is reused (same
    journal) or judged and removed (file healthy) by the next call."""
    try:
        hot = os.path.getsize(path + "-journal") > 0
    except OSError:
        hot = False
    if not hot:
        pairs, junk = _hot_pairs(path)
        if not pairs and not junk:
            return
    with _FileLock(path + ".lock"):
        pairs, junk = _hot_pairs(path)
        try:
            hot = os.path.getsize(path + "-journal") > 0
        except OSError:
            hot = False
        if not hot:
            _adopt_orphans(path, junk)
        for j in junk:
            _remove_quietly(j)
        if not hot:
            if pairs and os.path.exists(path) and _verdict_ours(path):    # a killed run's copies, the file played back since
                for p in pairs:
                    _drop_pair(p)
            return
        pair = None
        for p in pairs:                                  # a killed run already copied this very journal: reuse that pair
            if _same_bytes(p + "-journal", path + "-journal"):
                pair = p
                break
        if pair is None:
            pair = "%s%s%s" % (path, _HOT_TAG, secrets.token_hex(3))
            _copy_durable(path, pair + ".tmp")
            _copy_durable(path + "-journal", pair + ".tmp-journal")
            _file_retry(os.replace, pair + ".tmp", pair)
            _file_retry(os.replace, pair + ".tmp-journal", pair + "-journal")
            _fsync_dir(pair)
        conn = sqlite3.connect(_uri(path, False), uri=True, timeout=WRITE_BUSY_MS / 1000.0, isolation_level=None)
        try:
            conn.execute("PRAGMA busy_timeout=%d" % WRITE_BUSY_MS)
            conn.execute("SELECT COUNT(*) FROM sqlite_master").fetchone()
        finally:
            conn.close()
        if _verdict_ours(path):
            _drop_pair(pair)


def _verdict_ours(path):
    """True when the file is ours and healthy (the check of `_check_ours_readonly`, without the journal step); False when it
    is not ours or damaged. A locked file is no verdict: that error goes on."""
    try:
        _judge_ours_readonly(path)
        return True
    except Exception as e:
        if is_lock_error(e):
            raise
        return False


def _drop_new_companions(path, had):
    """Remove the empty -wal and the -shm a read-only open created (they were not there before: `had`)."""
    for suffix, existed in had.items():
        if not existed:
            try:
                if suffix == "-shm" or os.path.getsize(path + suffix) == 0:
                    os.remove(path + suffix)
            except OSError:
                pass


def _check_ours_readonly(path):
    """Is the file damaged, not ours, or missing a table or column? Decided from a read-only connection; raises _Damaged
    or a corruption error, returns the schema version (None when the file has no version yet). A read-only connection to
    a file in WAL mode creates an empty -wal and a -shm if they were absent; when the verdict is "not ours / damaged",
    the ones this call created are removed again (best effort), so the file is kept exactly as found."""
    _finish_hot_journal(path)
    return _judge_ours_readonly(path)


def _judge_ours_readonly(path):
    had = {s: os.path.exists(path + s) for s in ("-wal", "-shm")}
    ok = False
    conn = _connect_ro(path)
    try:
        _quick_check(conn)
        _check_not_foreign(conn)
        ver = _read_version(conn)
        _check_shape(conn, ver)
        ok = True
        return ver
    finally:
        conn.close()
        if not ok:
            _drop_new_companions(path, had)


def _quick_check(conn):
    rows = conn.execute("PRAGMA quick_check").fetchall()
    if len(rows) != 1 or rows[0][0] != "ok":
        raise _Damaged("quick_check: %s" % "; ".join(str(r[0]) for r in rows[:5]))


def _meta_get(conn, key):
    row = conn.execute("SELECT value FROM user_meta WHERE key=?", (key,)).fetchone()
    return row[0] if row else None


def _meta_set(conn, key, value):
    conn.execute("INSERT OR REPLACE INTO user_meta (key, value) VALUES (?, ?)", (key, str(value)))


def _has_table(conn, name):
    return conn.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (name,)).fetchone() is not None


def _read_version(conn):
    """The stored schema version, or None for a file without one. A version that is not a whole
    number means the file is not ours as written: treated as damage."""
    if not _has_table(conn, "user_meta"):
        return None
    raw = _meta_get(conn, "schema_version")
    if raw is None:
        return None
    try:
        return int(raw)
    except ValueError:
        raise _Damaged("schema_version is not a number")


def _prepare_schema(conn, new_reason):
    """IX-183 / 8.3. A current file is only read. A newer file is never changed. Otherwise one
    BEGIN IMMEDIATE transaction creates the tables, runs the migration steps from the stored version,
    writes the version and (when missing) a store epoch with `new_reason`. Returns the schema version."""
    ver = _read_version(conn)
    if ver is not None and ver > USER_SCHEMA_VERSION:
        return ver
    if ver == USER_SCHEMA_VERSION and _meta_get(conn, "store_epoch"):
        return ver
    conn.execute("BEGIN IMMEDIATE")
    try:
        ver = _read_version(conn)            # again, now that this process holds the write lock
        if ver is not None and ver > USER_SCHEMA_VERSION:
            conn.execute("ROLLBACK")
            return ver
        for stmt in _SCHEMA_SQL:
            conn.execute(stmt)
        if ver is not None:
            for v in range(ver, USER_SCHEMA_VERSION):
                step = USER_MIGRATIONS.get(v)
                if step is None:
                    raise RuntimeError("no user-store migration step from version %d" % v)
                step(conn)
        _meta_set(conn, "schema_version", USER_SCHEMA_VERSION)
        if not _meta_get(conn, "store_epoch"):
            _meta_set(conn, "store_epoch", new_epoch())
            _meta_set(conn, "epoch_reason", new_reason)
        conn.execute("COMMIT")
        _checkpoint(conn)
        return USER_SCHEMA_VERSION
    except BaseException:
        try:
            conn.execute("ROLLBACK")
        except sqlite3.Error:
            pass
        raise


def _check_not_foreign(conn):
    """Contract 8.2 is silent on a valid SQLite file that is not ours (it has tables or other objects but no
    `user_meta.schema_version`; our own files get the version in the same transaction as the tables, so a file of
    ours never looks like this). Choice: a file we did not create is never changed in place: it is treated as damage,
    so it is copied aside as a kept copy and a fresh store (reason `recovered`) takes its place. A file with no
    objects at all (zero length, or an interrupted creation) is a new store and gets no copy. Both reads in one
    snapshot, so a store another process is creating right now is never mistaken for a foreign file."""
    conn.execute("BEGIN")
    try:
        ver = _read_version(conn)
        objects = conn.execute("SELECT COUNT(*) FROM sqlite_master").fetchone()[0]
        conn.execute("COMMIT")
    except BaseException:
        _rollback(conn)
        raise
    if ver is None and objects:
        raise _Damaged("not a Toasty Stash user file: it has %d schema objects and no schema version" % objects)


def _check_shape(conn, ver):
    """A file of ours (current schema) must have every table and column of 8.1, with its primary key; one that does
    not is damaged (finding: a store without `user_docs` answered `internal` forever). A newer file is not checked
    (its layout may differ and it is never changed)."""
    if ver is None or ver > USER_SCHEMA_VERSION:
        return
    found = {}
    for table, col, pk in conn.execute(
            "SELECT m.name, p.name, p.pk FROM sqlite_master AS m JOIN pragma_table_info(m.name) AS p "
            "WHERE m.type='table' AND m.name IN ('user_docs', 'user_meta', 'user_applied')"):
        found.setdefault(table, {})[col] = bool(pk)
    for table, cols in _REQUIRED_COLUMNS.items():
        have = found.get(table)
        if have is None:
            raise _Damaged("table %s is missing" % table)
        for col, pk in cols.items():
            if col not in have or (pk and not have[col]):
                raise _Damaged("table %s lacks column %s%s" % (table, col, " as its primary key" if pk else ""))


def _checkpoint(conn):
    """After a committed write: move it into the main file at once and empty the -wal (`wal_checkpoint(TRUNCATE)`).
    A committed edit then lives in the main file, whose damage `quick_check` detects, and the -wal is empty between
    writes (finding: SQLite silently ignores a damaged -wal). Best effort: the commit is already durable in the -wal
    (`synchronous=FULL`), so a checkpoint that cannot finish (another connection holds an older read snapshot for
    more than 2 s) or fails never turns the write into an error; the next write or the last close retries it.
    Returns SQLite's (busy, wal frames, frames checkpointed) or None."""
    try:
        old = conn.execute("PRAGMA busy_timeout").fetchone()[0]
    except sqlite3.Error:
        return None
    try:
        conn.execute("PRAGMA busy_timeout=%d" % min(old, CHECKPOINT_BUSY_MS))
        return tuple(conn.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchone())
    except sqlite3.Error:
        return None
    finally:
        try:
            conn.execute("PRAGMA busy_timeout=%d" % old)
        except sqlite3.Error:
            pass


def _wal_checksum(data, s0, s1, fmt):
    """SQLite's WAL checksum over `data` (a multiple of 8 bytes), continuing from (s0, s1)."""
    words = struct.unpack("%s%dI" % (fmt, len(data) // 4), data)
    for i in range(0, len(words), 2):
        s0 = (s0 + words[i] + s1) & 0xFFFFFFFF
        s1 = (s1 + words[i + 1] + s0) & 0xFFFFFFFF
    return s0, s1


def wal_problem(wal_path):
    """Read the -wal of the user file BEFORE SQLite opens it and say whether it is damaged in a way SQLite would
    silently ignore (SQLite drops a -wal with a bad header, and every frame from the first bad one on, without an
    error). Returns None (no -wal, empty, or nothing found) or a one-line reason. Two checks:

    1. Header: a non-empty -wal of at least 32 bytes whose header is not all zeros must carry the magic number,
       version 3007000 and a header checksum that matches its first 24 bytes. A header of zeros or a file shorter than
       the header is what a power loss during the first write after the -wal was emptied can leave (no commit had
       been acknowledged), so it is not called damage.
    2. Frames: walking the frames with SQLite's own rules (salts equal to the header's, checksums chained from the
       header), find the first frame that fails. If, after it, TWO OR MORE commit frames carry the header's salts and
       a checksum that is valid when chained from the frame before them, the -wal is damaged: our connections commit
       with `synchronous=FULL`, so each commit is on disk before the next transaction writes a frame; a later commit
       therefore proves the frames before it were once whole. A crash during a write leaves at most ONE such commit
       frame after a bad frame (its own transaction's), and frames of an earlier -wal generation carry other salts,
       so neither is called damage. (SQLite pads a commit with copies of its frame only on a file system without
       power-safe overwrite; SQLite assumes power-safe overwrite by default.)
    Reads the whole -wal; after every write it is emptied, so it is non-empty only during a write or after a crash."""
    try:
        with open(wal_path, "rb") as f:
            data = f.read()
    except FileNotFoundError:
        return None
    if len(data) < _WAL_HEADER:
        return None
    head = data[:_WAL_HEADER]
    if head == b"\x00" * _WAL_HEADER:
        return None
    magic, version, page_size, _seq, salt1, salt2, c1, c2 = struct.unpack(">8I", head)
    if magic not in _WAL_MAGIC:
        return "the -wal header has no WAL magic number"
    fmt = ">" if magic & 1 else "<"
    if version != _WAL_VERSION:
        return "the -wal header has version %d" % version
    if (c1, c2) != _wal_checksum(head[:24], 0, 0, fmt):
        return "the -wal header checksum does not match"
    if page_size < 512 or page_size > 65536 or page_size & (page_size - 1):
        return "the -wal header has page size %d" % page_size
    frame = _WAL_FRAME_HEADER + page_size
    n = (len(data) - _WAL_HEADER) // frame
    s = (c1, c2)
    first_bad = None
    for i in range(n):
        off = _WAL_HEADER + i * frame
        fh = data[off:off + _WAL_FRAME_HEADER]
        pgno, _commit, fs1, fs2, k1, k2 = struct.unpack(">6I", fh)
        if pgno == 0 or (fs1, fs2) != (salt1, salt2):
            first_bad = i
            break
        s = _wal_checksum(fh[:8], s[0], s[1], fmt)
        s = _wal_checksum(data[off + _WAL_FRAME_HEADER:off + frame], s[0], s[1], fmt)
        if s != (k1, k2):
            first_bad = i
            break
    if first_bad is None:
        return None
    later_commits = 0
    for i in range(first_bad + 1, n):
        off = _WAL_HEADER + i * frame
        fh = data[off:off + _WAL_FRAME_HEADER]
        pgno, commit, fs1, fs2, k1, k2 = struct.unpack(">6I", fh)
        if pgno == 0 or commit == 0 or (fs1, fs2) != (salt1, salt2):
            continue
        p1, p2 = struct.unpack(">2I", data[off - frame + 16:off - frame + 24])   # the stored checksum before it
        t = _wal_checksum(fh[:8], p1, p2, fmt)
        t = _wal_checksum(data[off + _WAL_FRAME_HEADER:off + frame], t[0], t[1], fmt)
        if t == (k1, k2):
            later_commits += 1
    if later_commits >= 2:
        return "the -wal frame %d is damaged and %d committed transactions follow it" % (first_bad, later_commits)
    return None


def _marker_path(path):
    return path + ".recovering"


def _create_under_lock(path, write):
    """The file is missing: create it while holding the lock, so a recovery in progress elsewhere is
    never mistaken for a fresh start. Reason `recovered` if a recovery was interrupted (its marker
    file is still there), else `created`."""
    with _FileLock(path + ".lock"):
        reason = "recovered" if os.path.exists(_marker_path(path)) else "created"
        conn = _connect(path, write, create=True)
        try:
            _quick_check(conn)
            ver = _prepare_schema(conn, reason)
        except BaseException:
            conn.close()
            raise
        _remove_quietly(_marker_path(path))
        return conn, ver


def _remove_quietly(p):
    try:
        os.remove(p)
    except OSError:
        pass


def _file_retry(fn, *a):
    last = None
    for attempt in range(FILE_ATTEMPTS):
        try:
            return fn(*a)
        except OSError as e:
            last = e
            time.sleep(0.2 * (attempt + 1))
    raise StoreError("busy", "a user store file is in use: %s" % type(last).__name__, retry_after_ms=2000)


def _damaged_target(path):
    base = path + ".damaged"
    if not any(os.path.exists(base + s) for s in ("", "-wal", "-shm")):
        return base
    stamp = time.strftime("%Y%m%dT%H%M%SZ", time.gmtime())
    return "%s.%s-%s" % (base, stamp, secrets.token_hex(3))


def _healthy(path):
    """True if the file at `path` opens, passes quick_check, is ours (or new) and has every table and column
    of ours. Never creates or changes a file."""
    if not os.path.exists(path):
        return False
    try:
        _check_ours_readonly(path)
        return True
    except Exception as e:
        if is_corruption_error(e):
            return False
        if is_lock_error(e):
            # Locked is not damaged: never move a healthy file aside because another process holds it.
            raise StoreError("busy", "the user store stayed locked", retry_after_ms=2000)
        raise


def recover_damaged(path):
    """Keep a damaged user file aside and start a fresh one with a new epoch (reason `recovered`).

    Under the lock: check again (another process may have recovered it already, or the error was not
    damage after all); COPY the file and its -wal / -shm to the `.damaged` name (so nothing is lost
    whatever happens next); write the marker; remove the originals, -wal first (a stale -wal beside a
    new file would be replayed into it); create the new file with reason `recovered`; drop the marker.
    Returns the file name of the kept copy, or None when nothing was damaged."""
    with _FileLock(path + ".lock"):
        if not os.path.exists(path) or _healthy(path):
            return None
        old_epoch = _epoch_quiet(path, drop_new=True)
        target = _damaged_target(path)
        pairs, _junk = _hot_pairs(path)
        if pairs:       # 8.2: the copies made before SQLite played a hot journal back ARE the kept copy
            _file_retry(os.replace, pairs[0] + "-journal", target + "-journal")    # journal first: a lone main is
            _file_retry(os.replace, pairs[0], target)                              # finished by `_adopt_orphans`
            _fsync_dir(target)
        else:
            for suffix in ("", "-wal", "-shm"):
                if os.path.exists(path + suffix):
                    _file_retry(shutil.copyfile, path + suffix, target + suffix)
        _replace_kept_store(path, target, old_epoch)
        return os.path.basename(target)


def _epoch_quiet(path, drop_new=False):
    """The store epoch of the file as it is, or None when it cannot be read (damaged, not ours, no epoch)."""
    had = {s: os.path.exists(path + s) for s in ("-wal", "-shm")}
    try:
        _finish_hot_journal(path)
        conn = _connect_ro(path)
        try:
            return _meta_get(conn, "store_epoch")
        finally:
            conn.close()
            if drop_new:
                _drop_new_companions(path, had)
    except Exception as e:
        if is_lock_error(e):
            raise StoreError("busy", "the user store stayed locked", retry_after_ms=2000)
        return None


def _replace_kept_store(path, target, old_epoch):
    """The damaged file is already copied to `target` (caller holds the lock): write the marker (the kept copy's
    name, then the old epoch or "-" when it could not be read); remove the originals, -wal first (a stale -wal
    beside a new file would be replayed into it); create the new file with reason `recovered`; drop the marker.
    A kill at any point is finished by the next open (`_finish_interrupted_recovery`)."""
    with open(_marker_path(path), "w", encoding="utf-8") as f:
        f.write("%s\n%s\n" % (os.path.basename(target), old_epoch or "-"))
        f.flush()
        os.fsync(f.fileno())
    _new_recovered_store(path)
    _remove_quietly(_marker_path(path))


def _new_recovered_store(path):
    for suffix in ("-wal", "-shm", ""):
        if os.path.exists(path + suffix):
            _file_retry(os.remove, path + suffix)
    conn = _connect(path, write=True, create=True)
    try:
        _prepare_schema(conn, "recovered")
    finally:
        conn.close()


def _finish_interrupted_recovery(path):
    """The repair marker exists next to an existing user file: a repair was killed after the damaged files were
    copied aside (the marker is written only after the copy is complete) and before it ended. Under the lock,
    finish it, so a kill never leaves the old data served as `ok` or a new store labeled `created`:
    - the file is not healthy (damaged, not ours, missing a table): it is still the original: replace it;
    - the file has no epoch yet (the new file was being created): give it one with reason `recovered`;
    - its epoch is the old epoch the marker names: still the original (a -wal repair, whose main file is
      healthy): replace it;
    - otherwise the new store is complete: only the marker is left over.
    The marker is then removed. A marker without the old-epoch line (written by hand or by an older backend) is
    left for `delete_all_data` unless this finishes a repair."""
    with _FileLock(path + ".lock"):
        marker = _marker_path(path)
        try:
            with open(marker, "rb") as f:
                lines = f.read(4096).decode("utf-8", "replace").splitlines()
        except OSError:
            return
        if not os.path.exists(path):
            return                                # the create path finishes it (reason `recovered`)
        old_epoch = lines[1].strip() if len(lines) > 1 else None
        if old_epoch is not None and old_epoch != "-" and not re.match(r"^[0-9a-f]{32}\Z", old_epoch):
            old_epoch = None                      # not written by this code: treated as a marker without the line
        if not _healthy(path):
            _new_recovered_store(path)
        else:
            epoch = _epoch_quiet(path)
            if epoch is None:
                conn = _connect(path, write=True, create=False)
                try:
                    _prepare_schema(conn, "recovered")
                finally:
                    conn.close()
            elif old_epoch not in (None, "-") and epoch == old_epoch:
                _new_recovered_store(path)
            elif old_epoch is None:
                return
        _remove_quietly(marker)


def _same_bytes(a, b):
    if os.path.exists(a) != os.path.exists(b):
        return False
    return not os.path.exists(a) or filecmp.cmp(a, b, shallow=False)


def _wal_problem_quiet(path):
    try:
        return wal_problem(path + "-wal")
    except OSError:
        return None          # unreadable right now (in use): no verdict; SQLite opens it as usual


def recover_damaged_wal(path):
    """Finding B-03 fix: a damaged -wal that SQLite would silently ignore (see `wal_problem`). Under the lock:
    look again; COPY the main file, -wal and -shm to a pending kept copy BEFORE SQLite opens the store (opening
    does not change the -wal, but the next write, or the close of the last connection, overwrites or deletes it);
    then confirm while holding SQLite's write lock (`BEGIN IMMEDIATE`: no other connection can write the -wal or
    run a checkpoint of ours meanwhile), so a -wal that a writer was changing at the moment of the first look is
    never taken for damage. Confirmed: the pending copy becomes the kept copy (`.damaged`, or with a time suffix);
    if the files changed between the copy and the lock, the current bytes are kept as a second copy too; then the
    store is replaced by a new empty one, reason `recovered`, as for any damage (6.5, 8.2). Not confirmed: the
    pending copy is left as it is (`.damaged.pending-*`, removed by `delete_all_data`), because it may hold the
    only copy of bytes a writer has since overwritten; the store is opened as usual. Returns the kept copy's
    file name, or None."""
    with _FileLock(path + ".lock"):
        if not os.path.exists(path) or _wal_problem_quiet(path) is None:
            return None
        pending = "%s.damaged.pending-%s" % (path, secrets.token_hex(3))
        for suffix in ("", "-wal", "-shm"):
            if os.path.exists(path + suffix):
                _file_retry(shutil.copyfile, path + suffix, pending + suffix)
        try:
            conn = _connect(path, write=True, create=False)
            try:
                conn.execute("BEGIN IMMEDIATE")
                try:
                    confirmed = _wal_problem_quiet(path) is not None
                    old_epoch = _meta_get(conn, "store_epoch") if _has_table(conn, "user_meta") else None
                    if confirmed and not all(_same_bytes(path + s, pending + s) for s in ("", "-wal")):
                        second = "%s.damaged.current-%s" % (path, secrets.token_hex(3))
                        for suffix in ("", "-wal", "-shm"):
                            if os.path.exists(path + suffix):
                                _file_retry(shutil.copyfile, path + suffix, second + suffix)
                finally:
                    _rollback(conn)
            finally:
                conn.close()
        except Exception as e:
            if is_lock_error(e):
                raise StoreError("busy", "the user store stayed locked", retry_after_ms=2000)
            if not is_corruption_error(e):
                raise
            confirmed = True                     # the main file is damaged too: damage either way
            old_epoch = None
        if not confirmed:
            return None
        target = _damaged_target(path)
        for suffix in ("", "-wal", "-shm"):
            if os.path.exists(pending + suffix):
                _file_retry(os.replace, pending + suffix, target + suffix)
        _replace_kept_store(path, target, old_epoch)
        return os.path.basename(target)


def open_store(path, write):
    """Open (creating if missing) the user file. Returns (conn, schema_version).
    A damaged file is kept aside and replaced (recover_damaged), then opened once more."""
    for attempt in (0, 1):
        try:
            if not os.path.exists(path):
                return _create_under_lock(path, write)
            if attempt == 0 and _wal_problem_quiet(path) is not None:
                recover_damaged_wal(path)        # before SQLite opens the store (it would ignore the -wal)
                if not os.path.exists(path):
                    continue
            if os.path.exists(_marker_path(path)):
                _finish_interrupted_recovery(path)
                if not os.path.exists(path):
                    continue
            try:
                _check_ours_readonly(path)        # a file we did not create is judged without being written (8.2)
                conn = _connect(path, write, create=False)
            except sqlite3.OperationalError as e:
                if not os.path.exists(path):      # removed between the check and the open
                    continue
                raise
            try:
                _quick_check(conn)
                _check_not_foreign(conn)          # a file we did not create is never changed in place
                ver = _prepare_schema(conn, "created")
                _check_shape(conn, ver)           # a store of ours missing a table or column is damaged
                return conn, ver
            except BaseException:
                conn.close()
                raise
        except Exception as e:
            if attempt == 0 and is_corruption_error(e):
                recover_damaged(path)
                continue
            if is_lock_error(e) or _held_by_another_program(path, e):
                raise StoreError("busy", "the user store stayed locked", retry_after_ms=2000)
            raise
    raise StoreError("internal", "the user store could not be opened after a repair")


def _held_by_another_program(path, e):
    """m9: a user file that exists but SQLite "unable to open database file": another program holds it open without
    sharing (Windows). Transient, never damage: `busy` (1.3), not `internal`. A data folder the backend cannot write
    gives the same SQLite text and is not transient (BK-2): it stays `internal`, so the folder is probed first."""
    if not (isinstance(e, sqlite3.OperationalError) and "unable to open database file" in str(e).lower()
            and os.path.exists(path)):
        return False
    probe = os.path.join(os.path.dirname(os.path.abspath(path)), ".write-probe-%d-%s" % (os.getpid(), secrets.token_hex(3)))
    try:
        with open(probe, "w") as f:
            f.write("x")
        os.remove(probe)
        return True
    except OSError:
        return False


def with_store(path, write, fn):
    """Run fn(conn, schema_version) on an open store. A corruption error found while running (not only at
    open) repairs the file once and runs fn again on the fresh store; fn must therefore be a complete
    operation that starts its own transaction (so the second run sees the new epoch)."""
    for attempt in (0, 1):
        conn, ver = open_store(path, write)
        try:
            return fn(conn, ver)
        except Exception as e:
            if attempt == 0 and is_corruption_error(e):
                conn.close()
                conn = None
                recover_damaged(path)
                continue
            if is_lock_error(e):
                raise StoreError("busy", "the user store stayed locked", retry_after_ms=2000)
            raise
        finally:
            if conn is not None:
                conn.close()
    raise StoreError("internal", "the user store could not be repaired")


# ── reads ────────────────────────────────────────────────────────────────────

def _epoch(conn):
    return _meta_get(conn, "store_epoch"), _meta_get(conn, "epoch_reason")


def _state(ver, reason):
    if ver > USER_SCHEMA_VERSION:
        return "newer"
    if reason == "recovered":
        return "damaged_recovered"
    return "ok"


def _stored_doc(row, with_value=True):
    revision, value_text, updated_at, writer = row
    d = {"revision": revision, "updated_at": updated_at}
    if writer is not None:
        d["writer"] = writer
    if with_value:
        d["value"] = json.loads(value_text)
    return d


def _read_docs(conn, keys=None):
    """{key: (revision, value_text, updated_at, writer)} for the given keys (all when None)."""
    out = {}
    if keys is None:
        for r in conn.execute("SELECT key, revision, value, updated_at, writer FROM user_docs"):
            out[r[0]] = tuple(r[1:])
        return out
    keys = list(dict.fromkeys(keys))
    for part in _chunks(keys):
        q = "SELECT key, revision, value, updated_at, writer FROM user_docs WHERE key IN (%s)" % ",".join("?" * len(part))
        for r in conn.execute(q, part):
            out[r[0]] = tuple(r[1:])
    return out


def _applied_among(conn, ids):
    found = []
    ids = list(dict.fromkeys(ids))
    for part in _chunks(ids):
        q = "SELECT edit_id FROM user_applied WHERE edit_id IN (%s)" % ",".join("?" * len(part))
        found.extend(r[0] for r in conn.execute(q, part))
    order = {e: i for i, e in enumerate(ids)}
    return sorted(found, key=order.get)


def _docs_reply(rows):
    return {k: _stored_doc(v) for k, v in rows.items()}


def store_get(path, keys=None, epoch=None, known=None, check_edits=None):
    """6.1. Arguments already validated by the caller. Returns the reply fields (without ok/took_ms)."""
    def run(conn, ver):
        conn.execute("BEGIN")                      # one read snapshot for epoch, documents and ids
        try:
            cur_epoch, reason = _epoch(conn)
            rows = _read_docs(conn, keys)
            applied = _applied_among(conn, check_edits) if check_edits else []
            conn.execute("COMMIT")
        except BaseException:
            _rollback(conn)
            raise
        reply = {"store_epoch": cur_epoch}
        known_map = known or {}
        if epoch is not None and epoch != cur_epoch:
            reply["epoch_changed"] = True
            reply["epoch_reason"] = reason
            known_map = {}
        docs = {}
        for k, row in rows.items():
            docs[k] = _stored_doc(row, with_value=known_map.get(k) != row[0])
        reply["docs"] = docs
        reply["applied_edit_ids"] = applied
        reply["store"] = {"schema_version": ver, "state": _state(ver, reason)}
        return reply
    return with_store(path, False, run)


def summary(path):
    """For `ping` and `init_session` (other pieces): {store_epoch, user_schema_version, user_store_state}."""
    def run(conn, ver):
        cur_epoch, reason = _epoch(conn)
        return {"store_epoch": cur_epoch, "user_schema_version": ver, "user_store_state": _state(ver, reason)}
    return with_store(path, False, run)


def summary_readonly(path):
    """BK-2, for `ping` (3.1: it creates and repairs nothing and reads up to four meta values on read-only connections):
    the same fields as `summary`, read on a read-only connection: no data file and no `.lock` is created, nothing is
    repaired; SQLite may leave an empty -wal and -shm beside a WAL file. A missing file gives state "missing" and the
    code's schema version; `store_epoch` is "" and the state "missing" also when the file cannot be read; anything else
    that cannot be read leaves that field's default. Never raises."""
    out = {"store_epoch": "", "user_schema_version": USER_SCHEMA_VERSION, "user_store_state": "missing"}
    try:
        if not os.path.exists(path):
            return out
        conn = _connect_ro(path)
        try:
            ver = _read_version(conn)
            if ver is not None:
                out["user_schema_version"] = ver
            epoch, reason = (_epoch(conn) if _has_table(conn, "user_meta") else (None, None))
            if epoch:
                out["store_epoch"] = epoch
            if ver is not None:
                out["user_store_state"] = _state(ver, reason)
        finally:
            conn.close()
    except Exception:
        pass
    return out


def read_docs(path, keys=None):
    """For `init_session` (another piece): (store_epoch, {key: StoredDoc with value})."""
    def run(conn, ver):
        conn.execute("BEGIN")
        try:
            cur_epoch, _reason = _epoch(conn)
            rows = _read_docs(conn, keys)
            conn.execute("COMMIT")
        except BaseException:
            _rollback(conn)
            raise
        return cur_epoch, _docs_reply(rows)
    return with_store(path, False, run)


# ── writes ───────────────────────────────────────────────────────────────────

def _rollback(conn):
    try:
        conn.execute("ROLLBACK")
    except sqlite3.Error:
        pass


def _total_bytes_except(conn, keys):
    if keys:
        q = ("SELECT COALESCE(SUM(LENGTH(CAST(value AS BLOB))), 0) FROM user_docs WHERE key NOT IN (%s)"
             % ",".join("?" * len(keys)))
        return conn.execute(q, list(keys)).fetchone()[0]
    return conn.execute("SELECT COALESCE(SUM(LENGTH(CAST(value AS BLOB))), 0) FROM user_docs").fetchone()[0]


def _newest_applied(conn):
    """The newest `applied_at` in the table (read before this write's ids are inserted), or None."""
    return conn.execute("SELECT MAX(applied_at) FROM user_applied").fetchone()[0]


def _cleanup_applied(conn, t_ms, prev=None):
    """6.2: remove ids applied more than 400 days ago, at most once a day; never a younger one.
    m1: one bad clock reading cannot expire fresh ids: the cut-off is taken from the clock only up to one clean-up
    interval past the newest id recorded BEFORE this write (`prev`), so a clock jumped forward moves the cut-off at
    most one day per daily clean-up."""
    last = _meta_get(conn, "applied_cleanup_at")
    try:
        last = int(last) if last is not None else None
    except ValueError:
        last = None
    if last is not None and 0 <= t_ms - last < CLEANUP_EVERY_MS:
        return 0
    cutoff = min(t_ms, (prev if prev is not None else t_ms) + CLEANUP_EVERY_MS) - APPLIED_KEEP_MS
    n = conn.execute("DELETE FROM user_applied WHERE applied_at < ?", (cutoff,)).rowcount
    _meta_set(conn, "applied_cleanup_at", t_ms)
    return n


def _write_docs(conn, docs_text, writer, current, force, t_ms):
    """Inside an open write transaction: revision check (unless force), size cap, write. Returns the
    accepted-reply list. `docs_text`: [(key, base_revision, value_text)]."""
    if not force:
        conflicts = []
        for key, base, _text in docs_text:
            row = current.get(key)
            cur_rev = row[0] if row else 0
            if base != cur_rev:
                if row:
                    conflicts.append({"key": key, "revision": row[0], "updated_at": row[2],
                                      "value": json.loads(row[1])})
                else:
                    conflicts.append({"key": key, "revision": 0, "updated_at": None, "value": None})
        if conflicts:
            raise StoreError("conflict", "a base revision is behind the stored one", applied_edit_ids=[],
                             conflicts=conflicts)
    keys = [k for k, _b, _t in docs_text]
    total = _total_bytes_except(conn, keys) + sum(len(t.encode("utf-8")) for _k, _b, t in docs_text)
    if total > STORE_MAX_BYTES:
        raise StoreError("too_large", "the store would hold %d bytes of documents (cap %d)" % (total, STORE_MAX_BYTES))
    stamp = utc_now_text()
    out = []
    for key, _base, text in docs_text:
        row = current.get(key)
        rev = (row[0] if row else 0) + 1
        conn.execute("INSERT OR REPLACE INTO user_docs (key, revision, value, updated_at, writer) VALUES (?,?,?,?,?)",
                     (key, rev, text, stamp, writer))
        out.append({"key": key, "revision": rev, "updated_at": stamp})
    return out


def store_put(path, writer, epoch, edit_ids, docs, force=False):
    """6.2. `docs`: [(key, base_revision, value)] already type-checked; values are serialized and
    size-checked here. Server order: epoch, applied ids, revisions, write; one transaction."""
    docs_text = []
    for key, base, value in docs:
        text = dump_value(value)
        if len(text.encode("utf-8")) > DOC_MAX_BYTES:
            raise StoreError("too_large", "document %s is over %d bytes" % (key, DOC_MAX_BYTES))
        docs_text.append((key, base, text))
    keys = [k for k, _b, _t in docs_text]

    def run(conn, ver):
        if ver > USER_SCHEMA_VERSION:
            raise StoreError("user_store_newer", "the user file was written by a newer plugin (schema %d)" % ver)
        conn.execute("BEGIN IMMEDIATE")
        try:
            cur_epoch, reason = _epoch(conn)
            if epoch != cur_epoch:
                all_docs = _docs_reply(_read_docs(conn))
                raise StoreError("epoch_changed", "the store epoch is not the current one", store_epoch=cur_epoch,
                                 epoch_reason=reason, docs=all_docs)
            applied = _applied_among(conn, edit_ids) if edit_ids else []
            current = _read_docs(conn, keys)
            if applied:
                raise StoreError("edit_applied", "an edit id is already applied; nothing was written",
                                 store_epoch=cur_epoch, applied_edit_ids=applied, docs=_docs_reply(current))
            t_ms = now_ms()
            prev = _newest_applied(conn)          # m1: before this write's ids are inserted
            try:
                written = _write_docs(conn, docs_text, writer, current, force, t_ms)
            except StoreError as e:
                if e.code == "conflict":
                    e.fields["store_epoch"] = cur_epoch
                raise
            if edit_ids:
                conn.executemany("INSERT INTO user_applied (edit_id, applied_at) VALUES (?, ?)",
                                 [(e, t_ms) for e in edit_ids])
            _cleanup_applied(conn, t_ms, prev)
            conn.execute("COMMIT")
        except BaseException:
            _rollback(conn)
            raise
        _checkpoint(conn)       # before the reply: an acknowledged edit is in the main file, the -wal empty
        return {"store_epoch": cur_epoch, "docs": written}
    return with_store(path, True, run)


def file_sizes(path):
    """[(file name, bytes)] of the file and its companions that exist (names only, never paths)."""
    out = []
    for suffix in ("", "-wal", "-shm"):
        try:
            out.append({"file": os.path.basename(path + suffix), "bytes": os.path.getsize(path + suffix)})
        except OSError:
            pass
    return out


_NEWER = object()


def _replace_with_fresh(path):
    """Delete for a file this code cannot read (newer schema): build a fresh empty store of THIS version
    in a side file (`<file>.fresh-<rand>`, rollback journal, committed and closed), make the old file's WAL
    empty without reading its tables (`wal_checkpoint(TRUNCATE)` needs no knowledge of the schema), then
    swap the side file in with one atomic os.replace. A kill before the swap leaves the old file whole
    (a leftover side file is removed by the next delete); after it, the new empty store. Caller holds
    the lock. Returns the new epoch."""
    fresh = "%s.fresh-%s" % (path, secrets.token_hex(4))
    epoch = new_epoch()
    conn = sqlite3.connect(fresh, isolation_level=None)
    try:
        conn.execute("PRAGMA journal_mode=DELETE")
        conn.execute("PRAGMA synchronous=FULL")
        conn.execute("BEGIN IMMEDIATE")
        for stmt in _SCHEMA_SQL:
            conn.execute(stmt)
        _meta_set(conn, "schema_version", USER_SCHEMA_VERSION)
        _meta_set(conn, "store_epoch", epoch)
        _meta_set(conn, "epoch_reason", "deleted")
        conn.execute("COMMIT")
    finally:
        conn.close()
    old = _connect(path, write=True, create=False)
    try:
        old.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchone()
    finally:
        old.close()
    if os.path.exists(path + "-wal") and os.path.getsize(path + "-wal") > 0:
        _remove_quietly(fresh)
        raise StoreError("busy", "the user store is in use by another process", retry_after_ms=2000)
    for suffix in ("-wal", "-shm"):          # empty companions only; a stale WAL is never left beside the new file
        if os.path.exists(path + suffix):
            _file_retry(os.remove, path + suffix)
    _file_retry(os.replace, fresh, path)
    return epoch


def _leftover_copies(path):
    """Every kept damaged copy (`.damaged*`, with its -wal / -shm), the repair marker and side files of an
    interrupted delete, next to the user file."""
    d = os.path.dirname(path) or "."
    base = os.path.basename(path)
    out = []
    for name in sorted(os.listdir(d)):
        if name.startswith(base + ".damaged") or name.startswith(base + ".fresh-") or name == base + ".recovering":
            out.append(os.path.join(d, name))
    return out


def _remove_copies(path):
    """Remove the leftovers of `_leftover_copies`. Returns (removed, not_removed); each entry
    {file, bytes} (names only), not_removed also {reason}. Nothing is skipped silently."""
    removed, failed = [], []
    for p in _leftover_copies(path):
        try:
            size = os.path.getsize(p)
        except OSError:
            continue
        try:
            _file_retry(os.remove, p)
            removed.append({"file": os.path.basename(p), "bytes": size})
        except StoreError:
            failed.append({"file": os.path.basename(p), "bytes": size, "reason": "in_use"})
    return removed, failed


def reset_store(path):
    """6.3 for the user part: empty the store and start a new epoch (reason `deleted`), then remove every
    kept damaged copy and the repair marker. Returns (removed, not_removed, new epoch).

    Current schema: ONE transaction (documents and applied ids removed, new epoch written) instead of
    deleting the file, so a kill leaves either the old store or the new empty one; then VACUUM and WAL
    truncate so old values do not stay readable on disk (best effort: a reader holding an old snapshot can
    delay the truncation). Newer schema: the file is replaced whole by a fresh empty store of this version
    (`_replace_with_fresh`). Only after the store is empty are the damaged copies removed, under the same
    lock as the repair path (the repair path itself never deletes anything)."""
    before = file_sizes(path)

    def run(conn, ver):
        if ver > USER_SCHEMA_VERSION:
            return _NEWER
        epoch = new_epoch()
        conn.execute("BEGIN IMMEDIATE")
        try:
            conn.execute("DELETE FROM user_docs")
            conn.execute("DELETE FROM user_applied")
            conn.execute("DELETE FROM user_meta WHERE key NOT IN ('schema_version')")
            _meta_set(conn, "store_epoch", epoch)
            _meta_set(conn, "epoch_reason", "deleted")
            conn.execute("COMMIT")
        except BaseException:
            _rollback(conn)
            raise
        try:
            conn.execute("VACUUM")
            conn.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchone()
        except sqlite3.OperationalError:
            pass
        return epoch
    epoch = with_store(path, True, run)
    with _FileLock(path + ".lock"):
        if epoch is _NEWER:
            epoch = _replace_with_fresh(path)
        removed, failed = _remove_copies(path)
    return before + removed, failed, epoch


# ── import of the earlier add-on's saved state (6.4) ─────────────────────────

ADDON_REL = os.path.join("stash-feed", "data", "feed-index.sqlite")


def addon_candidates(plugin_dir):
    """Where the add-on's file may be: `stash-feed/data/feed-index.sqlite` in the parent of this
    plugin's folder, then in each further parent, at most 3 folders up (6.4)."""
    out = []
    cur = os.path.abspath(plugin_dir)
    for _ in range(3):
        parent = os.path.dirname(cur)
        if parent == cur:
            break
        out.append(os.path.join(parent, ADDON_REL))
        cur = parent
    return out


def _read_addon_state(src, scratch_root):
    """Copy the add-on's file and its -wal / -shm into a scratch folder, read the one state row from the
    copy, delete the copy. The original is never opened. Returns the parsed state object."""
    scratch = os.path.join(scratch_root, "addon-import-%s" % secrets.token_hex(6))
    os.makedirs(scratch)
    try:
        copy = os.path.join(scratch, "feed-index.sqlite")
        for suffix in ("", "-wal", "-shm"):
            if os.path.exists(src + suffix):
                shutil.copyfile(src + suffix, copy + suffix)
        try:
            conn = sqlite3.connect(copy, timeout=2.0)
            try:
                row = conn.execute("SELECT value FROM state WHERE key='algorithmState'").fetchone()
            finally:
                conn.close()
        except sqlite3.DatabaseError as e:
            raise StoreError("addon_schema_unknown", "the earlier plugin's file could not be read: %s" % e)
        if row is None:
            raise StoreError("addon_schema_unknown", "the earlier plugin's file has no saved state")
        try:
            state = json.loads(row[0])
        except (TypeError, ValueError):
            raise StoreError("addon_schema_unknown", "the earlier plugin's saved state is not readable JSON")
        if not isinstance(state, dict):
            raise StoreError("addon_schema_unknown", "the earlier plugin's saved state is not an object")
        ver = state.get("version")
        if isinstance(ver, bool) or not isinstance(ver, int) or not 1 <= ver <= 3:
            raise StoreError("addon_schema_unknown", "the earlier plugin's saved state has version %r" % (ver,))
        return state
    finally:
        shutil.rmtree(scratch, ignore_errors=True)


def _as_list(x):
    return x if isinstance(x, list) else []


def _as_dict(x):
    return x if isinstance(x, dict) else {}


def addon_docs(state):
    """6.4 mapping: {key: (value or None when there is nothing to import, incoming counts)}."""
    ver = state["version"]
    liked = _as_list(state.get("likedItems"))
    meh = _as_list(state.get("mehItems"))
    likes = {"v": 1, "legacy_state_version": ver, "liked": liked, "meh": meh}
    likes_in = {"liked": len(liked), "meh": len(meh)}

    overlay = _as_dict(state.get("overlay"))
    learning = {"v": 1, "legacy_state_version": ver}
    for k, val in state.items():
        if k not in _ADDON_SKIP_KEYS:
            learning[k] = val                 # overlay, likeEvidence, feedInteractions, recentlyShown, unknown keys
    fi = state.get("feedInteractions")
    fi_n = fi if isinstance(fi, (int, float)) and not isinstance(fi, bool) else 0
    learning_in = {
        "recently_shown": len(_as_list(state.get("recentlyShown"))),
        "tag_affinities": len(_as_dict(overlay.get("tagAffinities"))),
        "performer_affinities": len(_as_dict(overlay.get("performerAffinities"))),
        "studio_affinities": len(_as_dict(overlay.get("studioAffinities"))),
        "interactions": int(fi_n),
    }
    settings = _as_dict(state.get("settings"))
    feed_settings = dict(settings)
    feed_settings["v"] = 1
    feed_settings["legacy_state_version"] = ver
    settings_in = {"settings_keys": len(settings)}

    return {
        "likes": (likes if (liked or meh) else None, likes_in),
        "learning": (learning if not _learning_empty(learning) else None, learning_in),
        "feed_settings": (feed_settings if settings else None, settings_in),
    }


def _learning_empty(value):
    overlay = _as_dict(value.get("overlay"))
    maps_empty = all(not _as_dict(overlay.get(m)) for m in ("tagAffinities", "performerAffinities", "studioAffinities"))
    fi = value.get("feedInteractions")
    no_interactions = fi is None or (isinstance(fi, (int, float)) and not isinstance(fi, bool) and fi == 0)
    # m2 (6.4): any other key with a non-empty value (moreLikeThis, lessLikeThis, forYouPaused, likeEvidence, an unknown
    # key) is user-made data: such a document is never "empty", so fill_empty never overwrites it.
    others_empty = all(not value[k] for k in value
                       if k not in ("v", "legacy_state_version", "overlay", "feedInteractions", "recentlyShown"))
    return maps_empty and no_interactions and not _as_list(value.get("recentlyShown")) and others_empty


def doc_is_empty(key, value):
    """6.4 'the empty form' of a target document."""
    if not isinstance(value, dict):
        return True
    if key == "likes":
        return not _as_list(value.get("liked")) and not _as_list(value.get("meh"))
    if key == "learning":
        return _learning_empty(value)
    if key == "feed_settings":
        return not any(k not in ("v", "legacy_state_version") for k in value)
    return not value


def find_addon_file(plugin_dir):
    tried = addon_candidates(plugin_dir)
    for p in tried:
        if os.path.isfile(p):
            return p, tried
    return None, tried


def import_addon_state(path, plugin_dir, scratch_root, dry_run=True, mode="fill_empty"):
    """6.4. Arguments already validated (mode 'replace' already confirmed). Every decision (empty or not,
    revisions) and every write happen in ONE transaction, so a tab writing at the same moment either
    commits before (and its document counts as non-empty) or after (and gets `conflict` from its own
    base revision). Nothing is written on any error."""
    src, tried = find_addon_file(plugin_dir)
    tried = [contract.redact(p) for p in tried]          # BK-3: the home folder never leaves the backend
    if src is None:
        raise StoreError("addon_not_found", "no earlier plugin data found; looked in: %s" % "; ".join(tried),
                         tried=tried)
    state = _read_addon_state(src, scratch_root)
    mapped = addon_docs(state)
    modified_at = datetime.datetime.fromtimestamp(os.path.getmtime(src), datetime.timezone.utc).strftime(
        "%Y-%m-%dT%H:%M:%SZ")
    source = {"path": contract.redact(src), "state_version": state["version"], "modified_at": modified_at}

    def run(conn, ver):
        if not dry_run and ver > USER_SCHEMA_VERSION:
            raise StoreError("user_store_newer", "the user file was written by a newer plugin (schema %d)" % ver)
        conn.execute("BEGIN" if dry_run else "BEGIN IMMEDIATE")
        try:
            current = _read_docs(conn, list(IMPORT_DOC_KEYS))
            plan = []
            for key in IMPORT_DOC_KEYS:
                value, incoming = mapped[key]
                row = current.get(key)
                existing_non_empty = bool(row) and not doc_is_empty(key, json.loads(row[1]))
                if value is None:
                    action = "nothing_to_import"
                elif not existing_non_empty:
                    action = "import"
                elif mode == "replace":
                    action = "replace"
                else:
                    action = "skip_not_empty"
                plan.append({"key": key, "action": action, "incoming": incoming,
                             "existing_non_empty": existing_non_empty, "_value": value})
            to_write = [p for p in plan if p["action"] in ("import", "replace")]
            if dry_run or not to_write:
                conn.execute("COMMIT")
                for p in plan:
                    del p["_value"]
                return {"dry_run": dry_run, "source": source, "docs": plan, "imported": False}
            docs_text = []
            for p in to_write:
                text = dump_value(p["_value"])
                if len(text.encode("utf-8")) > DOC_MAX_BYTES:
                    raise StoreError("too_large", "imported document %s is over %d bytes" % (p["key"], DOC_MAX_BYTES))
                row = current.get(p["key"])
                docs_text.append((p["key"], row[0] if row else 0, text))
            written = _write_docs(conn, docs_text, "import", current, False, now_ms())
            revs = {w["key"]: w["revision"] for w in written}
            counts = {p["key"]: p["incoming"] for p in to_write}
            _meta_set(conn, "imported_from_addon", json.dumps(
                {"at": utc_now_text(), "source": contract.redact(src), "mode": mode, "counts": counts}, separators=(",", ":")))
            conn.execute("COMMIT")
            _checkpoint(conn)
            for p in plan:
                del p["_value"]
                if p["key"] in revs:
                    p["revision"] = revs[p["key"]]
            return {"dry_run": False, "source": source, "docs": plan, "imported": True}
        except BaseException:
            _rollback(conn)
            raise
    return with_store(path, not dry_run, run)
