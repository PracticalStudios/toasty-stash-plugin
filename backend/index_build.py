"""
Toasty Stash plugin backend: index_build

Index build: the shared base (constants, schema, database open and repair, GraphQL client, meta counts, aggregate version and refresh, the two aggregate computations) and the first full build (staged).

Moved from the Stash Feed add-on backend (feed-backend.py); lines per chunk:
  - original lines 19-501: base
  - original lines 502-528: aggregate refresh
  - original lines 975-1409: build / full build
  - original lines 2266-2296: _compute_db_state (moved here: refresh_aggregates needs it; see MOVED.md)
  - original lines 2305-2360: _compute_precomputed (moved here, same reason)
Moved, not rewritten. See backend/MOVED.md for every deliberate difference.
"""

import json
import math
import os
import re
import shutil
import sqlite3
import time
import random
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from contract import redact


# --- original lines 19-501: base ---

SCHEMA_VERSION = 1
INDEX_FILENAME = "toasty-index.sqlite"

# Writers wait for the lock; interactive reads must not be pinned behind a
# writer's budget. Reads still get a small floor: first-open WAL recovery and
# init_schema's one-time writes on a fresh/unmigrated DB need SOME budget.
WRITE_BUSY_TIMEOUT_MS = 15000
READ_BUSY_TIMEOUT_MS = 2000

# Older SQLite builds cap bound parameters at 999 (SQLITE_MAX_VARIABLE_NUMBER);
# keep IN-list chunks comfortably below it so other params fit alongside.
MAX_SQL_VARS = 500


def _chunked(seq, n=MAX_SQL_VARS):
    seq = list(seq)
    for i in range(0, len(seq), n):
        yield seq[i:i + n]

# ── Schema ───────────────────────────────────────────────────────────────────

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS scenes (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  studio_id INTEGER,
  rating INTEGER,
  play_count INTEGER DEFAULT 0,
  last_played_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  duration REAL DEFAULT 0,
  folder_path TEXT,
  has_markers INTEGER DEFAULT 0,
  organized INTEGER DEFAULT 0,
  shuffle_order INTEGER
);

CREATE TABLE IF NOT EXISTS galleries (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  studio_id INTEGER,
  rating INTEGER,
  image_count INTEGER DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  folder_path TEXT,
  organized INTEGER DEFAULT 0,
  shuffle_order INTEGER
);

CREATE TABLE IF NOT EXISTS scenes_tags (
  scene_id INTEGER NOT NULL,
  tag_id INTEGER NOT NULL,
  PRIMARY KEY (scene_id, tag_id)
);

CREATE TABLE IF NOT EXISTS performers_scenes (
  performer_id INTEGER NOT NULL,
  scene_id INTEGER NOT NULL,
  PRIMARY KEY (scene_id, performer_id)
);

CREATE TABLE IF NOT EXISTS galleries_tags (
  gallery_id INTEGER NOT NULL,
  tag_id INTEGER NOT NULL,
  PRIMARY KEY (gallery_id, tag_id)
);

CREATE TABLE IF NOT EXISTS performers_galleries (
  performer_id INTEGER NOT NULL,
  gallery_id INTEGER NOT NULL,
  PRIMARY KEY (gallery_id, performer_id)
);

CREATE TABLE IF NOT EXISTS performers (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  birthdate TEXT
);

CREATE TABLE IF NOT EXISTS studios (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tags (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ps_performer ON performers_scenes(performer_id);
CREATE INDEX IF NOT EXISTS idx_st_tag ON scenes_tags(tag_id);
CREATE INDEX IF NOT EXISTS idx_pg_performer ON performers_galleries(performer_id);
CREATE INDEX IF NOT EXISTS idx_gt_tag ON galleries_tags(tag_id);
CREATE INDEX IF NOT EXISTS idx_s_studio ON scenes(studio_id);
CREATE INDEX IF NOT EXISTS idx_s_rating ON scenes(rating);
CREATE INDEX IF NOT EXISTS idx_s_duration ON scenes(duration);
CREATE INDEX IF NOT EXISTS idx_s_folder ON scenes(folder_path);
CREATE INDEX IF NOT EXISTS idx_s_created ON scenes(created_at);
CREATE INDEX IF NOT EXISTS idx_s_updated ON scenes(updated_at);
CREATE INDEX IF NOT EXISTS idx_s_play_count ON scenes(play_count);
CREATE INDEX IF NOT EXISTS idx_g_studio ON galleries(studio_id);
CREATE INDEX IF NOT EXISTS idx_g_created ON galleries(created_at);
CREATE INDEX IF NOT EXISTS idx_g_updated ON galleries(updated_at);
CREATE INDEX IF NOT EXISTS idx_g_image_count ON galleries(image_count);
CREATE INDEX IF NOT EXISTS idx_s_shuffle ON scenes(shuffle_order);
CREATE INDEX IF NOT EXISTS idx_g_shuffle ON galleries(shuffle_order);
CREATE INDEX IF NOT EXISTS idx_s_last_played ON scenes(last_played_at DESC) WHERE play_count > 0;
"""


# ── Helpers ──────────────────────────────────────────────────────────────────

def get_feed_db_path(server_connection):
    """Derive the feed index path from server_connection. Stash data is read
    via GraphQL, so the stash-go.sqlite path is no longer needed."""
    plugin_dir = server_connection.get("PluginDir", "")
    data_dir = os.path.join(plugin_dir, "data")
    os.makedirs(data_dir, exist_ok=True)
    return os.path.join(data_dir, INDEX_FILENAME)


# ── GraphQL Client ───────────────────────────────────────────────────────────

def make_gql_client(server_connection):
    """Build a callable GraphQL client from server_connection."""
    scheme = server_connection.get("Scheme", "http")
    host = server_connection.get("Host", "localhost")
    port = server_connection.get("Port", 9999)
    # 0.0.0.0 means "listen on all interfaces" but isn't routable as a target
    if host == "0.0.0.0":
        host = "localhost"
    url = f"{scheme}://{host}:{port}/graphql"

    cookie = server_connection.get("SessionCookie")
    cookie_header = ""
    if cookie:
        cookie_header = f"{cookie.get('Name', 'session')}={cookie.get('Value', '')}"

    def gql(query, variables=None, with_errors=False, timeout=15):
        body = json.dumps({"query": query, "variables": variables or {}}).encode("utf-8")
        req = Request(url, data=body, headers={
            "Content-Type": "application/json",
            "Accept": "application/json",
        })
        if cookie_header:
            req.add_header("Cookie", cookie_header)
        try:
            with urlopen(req, timeout=timeout) as resp:
                payload = json.loads(resp.read().decode("utf-8"))
        except HTTPError as e:
            # Rule 1.2: the status number only; never the reason phrase or the body Stash sent.
            raise StashUnreachable("Stash answered HTTP %s" % e.code) from None
        except ValueError:      # JSONDecodeError and UnicodeDecodeError: their texts can quote the body
            raise StashUnreachable("Stash answered text that is not JSON") from None
        if with_errors:
            # Full payload incl. the errors array — for callers that must
            # distinguish "positively absent" from "partially failed" (prune).
            return payload
        return payload.get("data")

    return gql


GQL_SCENES_PAGE = """
query FeedBuildScenes($filter: FindFilterType!) {
  findScenes(filter: $filter) {
    count
    scenes {
      id title rating100 play_count last_played_at created_at updated_at organized
      studio { id name }
      tags { id name }
      performers { id name }
      scene_markers { id }
      files { ... on VideoFile { duration path } }
    }
  }
}
"""

GQL_GALLERIES_PAGE = """
query FeedBuildGalleries($filter: FindFilterType!) {
  findGalleries(filter: $filter) {
    count
    galleries {
      id title rating100 created_at updated_at organized image_count
      studio { id name }
      tags { id name }
      performers { id name }
      folder { path }
    }
  }
}
"""

# Lightweight counts. NOTE: do NOT use `stats { scene_count gallery_count }` —
# stash's metadataStats resolver computes the ENTIRE stats bundle (total size,
# total duration, every count) regardless of the fields selected, which is a
# heavy aggregation on a large library (~1s, occasionally 30s+). findScenes /
# findGalleries with per_page:1 returns just an indexed COUNT(*).
GQL_STATS = """
query {
  findScenes(filter: {per_page: 1}) { count }
  findGalleries(filter: {per_page: 1}) { count }
}
"""


def gql_fetch_all_scenes(gql):
    """Fetch all scenes via paginated GraphQL queries."""
    per_page = 1000
    page = 1
    all_scenes = []
    while True:
        data = gql(GQL_SCENES_PAGE, {
            "filter": {"per_page": per_page, "page": page, "sort": "id", "direction": "ASC"}
        })
        batch = data.get("findScenes", {}).get("scenes", [])
        all_scenes.extend(batch)
        if len(batch) < per_page:
            break
        page += 1
    return all_scenes


def gql_fetch_all_galleries(gql):
    """Fetch all galleries via paginated GraphQL queries."""
    per_page = 1000
    page = 1
    all_galleries = []
    while True:
        data = gql(GQL_GALLERIES_PAGE, {
            "filter": {"per_page": per_page, "page": page, "sort": "id", "direction": "ASC"}
        })
        batch = data.get("findGalleries", {}).get("galleries", [])
        all_galleries.extend(batch)
        if len(batch) < per_page:
            break
        page += 1
    return all_galleries


# Same field selection as the build queries, but accept a typed filter so we can
# fetch only items changed since the last build (incremental update).
GQL_SCENES_CHANGED = """
query FeedChangedScenes($filter: FindFilterType!, $scene_filter: SceneFilterType) {
  findScenes(filter: $filter, scene_filter: $scene_filter) {
    count
    scenes {
      id title rating100 play_count last_played_at created_at updated_at organized
      studio { id name }
      tags { id name }
      performers { id name }
      scene_markers { id }
      files { ... on VideoFile { duration path } }
    }
  }
}
"""

GQL_GALLERIES_CHANGED = """
query FeedChangedGalleries($filter: FindFilterType!, $gallery_filter: GalleryFilterType) {
  findGalleries(filter: $filter, gallery_filter: $gallery_filter) {
    count
    galleries {
      id title rating100 created_at updated_at organized image_count
      studio { id name }
      tags { id name }
      performers { id name }
      folder { path }
    }
  }
}
"""


def gql_fetch_changed_scenes(gql, since):
    """Fetch scenes updated since `since` (ISO timestamp), paginated."""
    per_page = 1000
    page = 1
    out = []
    scene_filter = {"updated_at": {"value": since, "modifier": "GREATER_THAN"}}
    while True:
        data = gql(GQL_SCENES_CHANGED, {
            "filter": {"per_page": per_page, "page": page, "sort": "updated_at", "direction": "ASC"},
            "scene_filter": scene_filter,
        })
        batch = (data.get("findScenes") or {}).get("scenes", [])
        out.extend(batch)
        if len(batch) < per_page:
            break
        page += 1
    return out


def gql_fetch_changed_galleries(gql, since):
    """Fetch galleries updated since `since` (ISO timestamp), paginated."""
    per_page = 1000
    page = 1
    out = []
    gallery_filter = {"updated_at": {"value": since, "modifier": "GREATER_THAN"}}
    while True:
        data = gql(GQL_GALLERIES_CHANGED, {
            "filter": {"per_page": per_page, "page": page, "sort": "updated_at", "direction": "ASC"},
            "gallery_filter": gallery_filter,
        })
        batch = (data.get("findGalleries") or {}).get("galleries", [])
        out.extend(batch)
        if len(batch) < per_page:
            break
        page += 1
    return out


def gql_get_counts(gql):
    """Get scene and gallery counts via lightweight findScenes/findGalleries."""
    data = gql(GQL_STATS)
    scenes = (data.get("findScenes") or {}).get("count", 0)
    galleries = (data.get("findGalleries") or {}).get("count", 0)
    return scenes, galleries


def open_feed_db(path, write=False):
    """Open or create feed-index.sqlite.

    `write` selects the lock budget: writers wait up to 15s for the lock
    instead of failing with "database is locked"; read-path spawns get a 2s
    floor so a concurrent writer can never pin an interactive entry behind the
    full write budget (WAL already lets reads proceed against the last
    committed snapshot — the floor only covers first-open WAL recovery and
    init_schema's one-time writes on a fresh DB)."""
    conn = sqlite3.connect(path)
    try:
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA synchronous=NORMAL")
        conn.execute("PRAGMA busy_timeout=%d" %
                     (WRITE_BUSY_TIMEOUT_MS if write else READ_BUSY_TIMEOUT_MS))
        conn.execute("PRAGMA cache_size=-16384")   # 16MB page cache (default 2MB)
        conn.execute("PRAGMA temp_store=MEMORY")   # temp tables/sorts in RAM
        return conn
    except BaseException:
        # A damaged file fails here (e.g. "file is not a database" on journal_mode). Close the handle before the
        # caller deletes the file for rebuild: on Windows an open handle makes the delete fail (WinError 32), and
        # the call answered "index corrupted and delete failed" instead of `index_reset` (contract 1.3).
        conn.close()
        raise


def _migrate_shuffle_order(feed_conn):
    """Additive migration: add shuffle_order to pre-existing DBs and backfill
    with random values. Must run BEFORE executescript(SCHEMA_SQL) — the shuffle
    index statement there would error on a table missing the column. No-op on
    fresh DBs (tables don't exist yet) and on already-migrated DBs."""
    for table in ("scenes", "galleries"):
        try:
            cols = [r[1] for r in feed_conn.execute(f"PRAGMA table_info({table})").fetchall()]
            if not cols or "shuffle_order" in cols:
                continue
            feed_conn.execute(f"ALTER TABLE {table} ADD COLUMN shuffle_order INTEGER")
            feed_conn.execute(
                f"UPDATE {table} SET shuffle_order = ABS(random()) % 2147483647"
            )
            feed_conn.commit()
        except Exception:
            feed_conn.rollback()
            raise


def init_schema(feed_conn):
    """Create all tables and indexes."""
    _migrate_shuffle_order(feed_conn)
    feed_conn.executescript(SCHEMA_SQL)
    # Set schema version if not present
    cur = feed_conn.execute("SELECT value FROM meta WHERE key='schema_version'")
    row = cur.fetchone()
    if not row:
        feed_conn.execute(
            "INSERT INTO meta (key, value) VALUES ('schema_version', ?)",
            (str(SCHEMA_VERSION),)
        )
        feed_conn.commit()
    elif int(row["value"]) != SCHEMA_VERSION:
        # Schema mismatch — wipe and rebuild
        raise SchemaVersionError(int(row["value"]), SCHEMA_VERSION)


class SchemaVersionError(Exception):
    def __init__(self, found, expected):
        self.found = found
        self.expected = expected
        super().__init__(f"Schema version {found} != {expected}")


# True file corruption only. NEVER matched: "database is locked" (a lock
# timeout is transient — deleting a healthy 148K-row index over one would be
# the worst possible failure direction).
CORRUPTION_SIGNATURES = (
    "database disk image is malformed",
    "file is not a database",
    "malformed database schema",
)


def _is_corruption_error(e):
    """True only for genuine sqlite file corruption (message-matched, so a
    plain OperationalError like 'database is locked' can never qualify)."""
    if not isinstance(e, sqlite3.DatabaseError):
        return False
    msg = str(e).lower()
    return any(sig in msg for sig in CORRUPTION_SIGNATURES)


def _delete_db_files(feed_db_path, attempts=5):
    """Remove the DB plus its -wal/-shm siblings. A leftover -wal beside a
    recreated DB gets REPLAYED into it (WAL frames validate only against their
    own header salts, not the main file) — silent corruption. Retries cover
    transient Windows sharing violations from a concurrent short-lived spawn;
    raises if a file ultimately can't be removed (caller reports an error and
    the next spawn retries — never proceed half-deleted)."""
    for path in (feed_db_path, feed_db_path + "-wal", feed_db_path + "-shm"):
        last_err = None
        for attempt in range(attempts):
            try:
                if os.path.exists(path):
                    os.remove(path)
                last_err = None
                break
            except OSError as e:
                last_err = e
                time.sleep(0.2 * (attempt + 1))
        if last_err is not None:
            raise last_err


# ── Write-time bookkeeping ───────────────────────────────────────────────────
#
# Every data change maintains, INSIDE its own transaction: the meta item counts
# (so init_session never runs COUNT(*) over 148K rows) and the aggregate-cache
# version (so cache validity always matches the committed data). The aggregate
# caches themselves are refreshed AFTER the commit by the same (background)
# spawn — the read path only ever recomputes on a genuine miss.


def _write_meta_counts(cur):
    """Persist live table counts into meta — read back O(1) by init_session.
    Must run INSIDE the write transaction so the stored counts always match
    the committed data."""
    for table, key in (("scenes", "scene_count"), ("galleries", "gallery_count")):
        n = cur.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
        cur.execute("INSERT OR REPLACE INTO meta VALUES (?,?)", (key, str(n)))


def get_meta_counts(feed_conn):
    """Item counts, O(1) via the meta keys maintained at write time. Falls back
    to live COUNT(*) for an index last written by an older version — read-only
    (the next write heals the meta keys)."""
    rows = {r[0]: r[1] for r in feed_conn.execute(
        "SELECT key, value FROM meta WHERE key IN ('scene_count','gallery_count')")}
    try:
        return int(rows["scene_count"]), int(rows["gallery_count"])
    except (KeyError, ValueError):
        s = feed_conn.execute("SELECT COUNT(*) FROM scenes").fetchone()[0]
        g = feed_conn.execute("SELECT COUNT(*) FROM galleries").fetchone()[0]
        return s, g


def _bump_agg_version(cur):
    """Bump the aggregate-cache version. Must run INSIDE the same transaction
    as the data change it reflects — an entry stamped with an older version is
    simply recomputed (safe direction)."""
    cur.execute("""INSERT INTO meta (key, value) VALUES ('agg_version','1')
                   ON CONFLICT(key) DO UPDATE
                   SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT)""")


def _get_agg_version(feed_conn):
    row = feed_conn.execute(
        "SELECT value FROM meta WHERE key='agg_version'").fetchone()
    try:
        return int(row[0]) if row else 0
    except (TypeError, ValueError):
        return 0


# --- original lines 502-528: aggregate refresh ---

def _stored_aggregate(feed_conn, name):
    """(version, data) of the stored copy `aggcache2:<name>`, or None (B-02, IX-082:
    unreadable JSON or no data object counts as missing)."""
    row = feed_conn.execute("SELECT value FROM meta WHERE key=?", ("aggcache2:" + name,)).fetchone()
    if not row:
        return None
    try:
        payload = json.loads(row[0])
    except (TypeError, ValueError):
        return None
    if not isinstance(payload, dict) or not isinstance(payload.get("data"), dict):
        return None
    return payload.get("version"), payload["data"]


def _store_aggregates_in_txn(feed_conn, only_stale=True):
    """Inside an open write transaction: recompute and store the stale copies (B-02, IX-086).
    A copy is skipped when its version equals agg_version and (precomputed only) it already has
    `tagShares` (copies made before the app's D231 fields are redone). Returns True if any was stored."""
    version = _get_agg_version(feed_conn)
    stored = False
    feed_conn.execute("DELETE FROM meta WHERE key LIKE 'aggcache:%'")
    for name, compute in (("precomputed", _compute_precomputed), ("db_state", _compute_db_state)):
        if only_stale:
            old = _stored_aggregate(feed_conn, name)
            if old is not None and old[0] == version and (name != "precomputed" or "tagShares" in old[1]):
                continue
        data = compute(feed_conn)
        feed_conn.execute(
            "INSERT OR REPLACE INTO meta VALUES (?,?)",
            ("aggcache2:" + name,
             json.dumps({"version": version, "data": data}, separators=(",", ":"))))
        stored = True
    return stored


def refresh_aggregates(feed_conn, owner=None):
    """The writer stores both aggregate copies (B-02: the app's rule IX-081/IX-086 replaces the
    add-on's delta maintenance). Readers never recompute a large index; they take the last stored
    copy. A copy whose version matches is kept (no work). The version is read inside the write
    transaction, so a write that lands later makes the copy stale and the next writer redoes it.
    Also drops legacy aggcache:* rows. With `owner`, runs under the index lease (the write fails
    with LeaseLost when the lease is gone). Never raises except LeaseLost; returns True if stored."""
    try:
        if owner:
            return leased_write(feed_conn, owner, lambda c: _store_aggregates_in_txn(c))
        feed_conn.execute("BEGIN IMMEDIATE")
        try:
            out = _store_aggregates_in_txn(feed_conn)
            feed_conn.commit()
            return out
        except Exception:
            feed_conn.rollback()
            raise
    except LeaseLost:
        raise
    except Exception:
        return False


# --- original lines 975-1409: build / full build ---

# ── Build / Update ───────────────────────────────────────────────────────────


def parse_ts(value):
    """Parse a stash timestamp to UTC epoch seconds (float). Returns 0.0 on
    failure. NEVER compare stash timestamps as strings: stash stores them as
    RFC3339 in the SERVER'S LOCAL timezone and GraphQL re-marshals as
    RFC3339Nano with variable fractional digits and a local offset (e.g.
    `+02:00`, not `Z`) — lexicographic order does not match time order."""
    if not value:
        return 0.0
    try:
        from datetime import datetime, timezone
        v = value.strip().replace("Z", "+00:00")
        # fromisoformat (3.7+) handles offsets but at most 6 fractional digits —
        # trim nanosecond precision down to microseconds.
        m = re.match(r"^(.*T\d{2}:\d{2}:\d{2})(\.\d+)?([+-]\d{2}:?\d{2})$", v)
        if m:
            frac = (m.group(2) or "")[:7]  # "." + up to 6 digits
            v = m.group(1) + frac + m.group(3)
        dt = datetime.fromisoformat(v)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.timestamp()
    except Exception:
        return 0.0


def epoch_to_utc_rfc3339(epoch):
    """Format a UTC epoch as the RFC3339 string stash's filters accept."""
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(epoch))


def max_updated_at(items, fallback_epoch=None):
    """Max parsed updated_at across raw GraphQL items, as a normalized UTC
    RFC3339 string, MINUS a 1-second overlap margin: the incremental filter is
    `updated_at > cursor` (strict), so without the margin an item sharing the
    cursor's exact second would be skipped forever. The 1s re-fetch is idempotent
    (INSERT OR REPLACE). On total parse failure, return the caller's fallback
    (previous cursor, or epoch 0) — NEVER wall-clock: a clock-ahead box could set
    a FUTURE cursor and silently skip the skew window."""
    best = 0.0
    for it in items:
        e = parse_ts(it.get("updated_at") or it.get("created_at"))
        if e > best:
            best = e
    if best > 0.0:
        return epoch_to_utc_rfc3339(best - 1.0)
    return epoch_to_utc_rfc3339(fallback_epoch if fallback_epoch is not None else 0)


def _process_scene(s, all_performers, all_studios, all_tags):
    """Map a GraphQL scene to (id, scene_row, [tag_rows], [perf_rows]).
    Mutates the lookup dicts. Shared by full_build and incremental_update."""
    sid = int(s["id"])
    studio = s.get("studio")
    studio_id = int(studio["id"]) if studio else None
    if studio:
        all_studios[int(studio["id"])] = studio["name"]

    duration = 0
    folder_path = None
    if s.get("files"):
        f = s["files"][0]
        duration = f.get("duration") or 0
        path = f.get("path") or ""
        folder_path = os.path.dirname(path) if path else None

    tag_rows = []
    for t in s.get("tags") or []:
        tid = int(t["id"])
        all_tags[tid] = t["name"]
        tag_rows.append((sid, tid))

    perf_rows = []
    for p in s.get("performers") or []:
        pid = int(p["id"])
        all_performers[pid] = p["name"]
        perf_rows.append((pid, sid))

    title = s.get("title") or f"Scene {sid}"
    has_markers = 1 if s.get("scene_markers") else 0
    # B-02 (IX-022, IX-027): stored timestamps are UTC "yyyy-MM-ddTHH:mm:ssZ", so they sort as text.
    scene_row = (
        sid, title, studio_id, s.get("rating100"),
        s.get("play_count") or 0, _utc_text(s.get("last_played_at")),
        _utc_text(s.get("created_at")), _utc_text(s.get("updated_at") or s.get("created_at")),
        duration, folder_path, has_markers,
        1 if s.get("organized") else 0,
    )
    return sid, scene_row, tag_rows, perf_rows


def _process_gallery(g, all_performers, all_studios, all_tags):
    """Map a GraphQL gallery to (id, gallery_row, [tag_rows], [perf_rows])."""
    gid = int(g["id"])
    studio = g.get("studio")
    studio_id = int(studio["id"]) if studio else None
    if studio:
        all_studios[int(studio["id"])] = studio["name"]

    folder = g.get("folder")
    folder_path = folder.get("path") if folder else None

    tag_rows = []
    for t in g.get("tags") or []:
        tid = int(t["id"])
        all_tags[tid] = t["name"]
        tag_rows.append((gid, tid))

    perf_rows = []
    for p in g.get("performers") or []:
        pid = int(p["id"])
        all_performers[pid] = p["name"]
        perf_rows.append((pid, gid))

    title = g.get("title")
    if not title:
        title = os.path.basename(folder_path) if folder_path else f"Gallery {gid}"
        title = title or f"Gallery {gid}"
    gallery_row = (
        gid, title, studio_id, g.get("rating100"),
        g.get("image_count") or 0,
        _utc_text(g.get("created_at")), _utc_text(g.get("updated_at") or g.get("created_at")),
        folder_path, 1 if g.get("organized") else 0,
    )
    return gid, gallery_row, tag_rows, perf_rows


SCENE_INSERT_SQL = """INSERT OR REPLACE INTO scenes
    (id, title, studio_id, rating, play_count, last_played_at, created_at,
     updated_at, duration, folder_path, has_markers, organized, shuffle_order)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)"""

GALLERY_INSERT_SQL = """INSERT OR REPLACE INTO galleries
    (id, title, studio_id, rating, image_count, created_at, updated_at,
     folder_path, organized, shuffle_order)
    VALUES (?,?,?,?,?,?,?,?,?,?)"""


def _upsert_lookups(cur, all_performers, all_studios, all_tags):
    """Upsert lookup names so renames propagate (SQLite >= 3.24 upsert)."""
    cur.executemany(
        "INSERT INTO performers VALUES (?,?,NULL) "
        "ON CONFLICT(id) DO UPDATE SET name=excluded.name",
        list(all_performers.items()))
    cur.executemany(
        "INSERT INTO studios VALUES (?,?) "
        "ON CONFLICT(id) DO UPDATE SET name=excluded.name",
        list(all_studios.items()))
    cur.executemany(
        "INSERT INTO tags VALUES (?,?) "
        "ON CONFLICT(id) DO UPDATE SET name=excluded.name",
        list(all_tags.items()))


def _with_shuffle(rows):
    """Append a random shuffle_order to each row tuple. Random per insert —
    the permutation re-randomizes on every full rebuild; new/edited items land
    at random positions. Collisions are harmless (ties broken by id)."""
    return [r + (random.randrange(1 << 31),) for r in rows]


def _with_preserved_shuffle(rows, existing):
    """Like _with_shuffle, but PRESERVE shuffle_order for rows already in the
    index (`existing` maps id -> shuffle_order, id = rows[*][0]). An edit
    (retag / re-rate) must NOT teleport an item to a new feed position; only
    genuinely-new ids get a fresh random value."""
    out = []
    for r in rows:
        so = existing.get(r[0])
        if so is None:
            so = random.randrange(1 << 31)
        out.append(r + (so,))
    return out


# Tables rebuilt through staging (`*_new`). Lookup tables (performers/studios/
# tags) are small and rewritten inside the finalize transaction instead.
_BUILD_TABLES = ("scenes", "galleries", "scenes_tags", "performers_scenes",
                 "galleries_tags", "performers_galleries")

# Staging variants of the insert statements (same shapes, `_new` targets).
SCENE_INSERT_STAGING_SQL = SCENE_INSERT_SQL.replace("INTO scenes", "INTO scenes_new", 1)
GALLERY_INSERT_STAGING_SQL = GALLERY_INSERT_SQL.replace("INTO galleries", "INTO galleries_new", 1)

GQL_MAX_UPDATED = """
query FeedMaxUpdated {
  findScenes(filter: {per_page: 1, sort: "updated_at", direction: DESC}) { scenes { updated_at } }
  findGalleries(filter: {per_page: 1, sort: "updated_at", direction: DESC}) { galleries { updated_at } }
}
"""


def _staging_table_ddl():
    """CREATE statements for the *_new staging tables — SCHEMA_SQL's table
    shapes (incl. PRIMARY KEYs, required for INSERT OR REPLACE/IGNORE dedup
    when a page retries) with renamed targets and NO secondary indexes (those
    are created at finalize, under their FINAL names)."""
    ddl = []
    for stmt in SCHEMA_SQL.split(";"):
        s = stmt.strip()
        m = re.match(r"CREATE TABLE IF NOT EXISTS (\w+)\b", s)
        if not m or m.group(1) not in _BUILD_TABLES:
            continue
        name = m.group(1)
        prefix = f"CREATE TABLE IF NOT EXISTS {name}"
        ddl.append(f"CREATE TABLE {name}_new" + s[len(prefix):])
    return ddl


def _schema_index_statements():
    """The CREATE INDEX statements from SCHEMA_SQL — run at finalize with the
    FINAL index names. SQLite has no ALTER INDEX RENAME; building them under
    staging names would make the next spawn's init_schema recreate all of them
    on a read path."""
    return [s.strip() for s in SCHEMA_SQL.split(";")
            if s.strip().startswith("CREATE INDEX")]


def _prefetch_max_updated(gql):
    """Stash's max updated_at BEFORE the build fetch starts (stash's clock).
    Anything edited mid-build is >= this, so anchoring the cursor at
    min(prefetch, ingested) - 1s guarantees the first incremental refetches
    it. Returns 0.0 on failure (caller falls back to ingested max)."""
    try:
        data = gql(GQL_MAX_UPDATED)
        s = ((data or {}).get("findScenes") or {}).get("scenes") or []
        g = ((data or {}).get("findGalleries") or {}).get("galleries") or []
        return max(
            parse_ts((s[0] if s else {}).get("updated_at")),
            parse_ts((g[0] if g else {}).get("updated_at")),
        )
    except Exception:
        return 0.0


def _iter_keyset(gql, query, root, list_key, filter_key, per_page=1000):
    """Stream pages by id-keyset (id > cursor, sorted by id ASC). Page
    boundaries can't shift under concurrent deletes — OFFSET paging skips or
    repeats rows when earlier rows vanish mid-fetch. One retry per page with a
    long timeout: a single slow page must not abort a whole build."""
    last_id = 0
    while True:
        variables = {
            "filter": {"per_page": per_page, "sort": "id", "direction": "ASC"},
            filter_key: {"id": {"value": last_id, "modifier": "GREATER_THAN"}},
        }
        try:
            data = gql(query, variables, timeout=60)
        except Exception:
            data = gql(query, variables, timeout=60)  # one retry
        batch = ((data or {}).get(root) or {}).get(list_key) or []
        if not batch:
            return
        yield batch
        if len(batch) < per_page:
            return
        last_id = int(batch[-1]["id"])


def _set_meta_kv(feed_conn, key, value):
    """Small autocommit meta write (heartbeat keys)."""
    feed_conn.execute("INSERT OR REPLACE INTO meta VALUES (?,?)", (key, value))
    feed_conn.commit()


def _del_meta_key(feed_conn, key):
    feed_conn.execute("DELETE FROM meta WHERE key=?", (key,))
    feed_conn.commit()


# full_build and _full_build_staged: replaced by B-02 (see the B-02 section at the end of this file).


# --- original lines 2266-2296: _compute_db_state (moved here: refresh_aggregates needs it; see MOVED.md) ---

def _compute_db_state(feed_conn):
    """Compute metadata coverage percentages from the index."""
    total = max(feed_conn.execute("SELECT COUNT(*) FROM scenes").fetchone()[0], 1)

    tag_count = feed_conn.execute(
        "SELECT COUNT(DISTINCT scene_id) FROM scenes_tags").fetchone()[0]
    perf_count = feed_conn.execute(
        "SELECT COUNT(DISTINCT scene_id) FROM performers_scenes").fetchone()[0]
    rating_count = feed_conn.execute(
        "SELECT COUNT(*) FROM scenes WHERE rating IS NOT NULL").fetchone()[0]
    studio_count = feed_conn.execute(
        "SELECT COUNT(*) FROM scenes WHERE studio_id IS NOT NULL").fetchone()[0]
    play_count = feed_conn.execute(
        "SELECT COUNT(*) FROM scenes WHERE play_count > 0").fetchone()[0]

    return {
        "tagCoverage": tag_count / total,
        "performerCoverage": perf_count / total,
        "ratingCoverage": rating_count / total,
        "studioCoverage": studio_count / total,
        "playDataCoverage": play_count / total,
        "lastDetected": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        # Underlying counts for delta maintenance (_apply_aggregate_deltas).
        "_totalScenes": total,
        "_taggedScenes": tag_count,
        "_performerScenes": perf_count,
        "_ratedScenes": rating_count,
        "_studioScenes": studio_count,
        "_playedScenes": play_count,
    }


# --- original lines 2305-2360: _compute_precomputed (moved here, same reason) ---

def _compute_precomputed(feed_conn):
    """Precomputed play-rate and share aggregates (B-02: the app's `_precomputedData`,
    feed_index_store_aggregates.dart:190-313, rows IX-091 to IX-095, IX-110, D231).

    base = played / max(total, 1); maxPlayCount = MAX(play_count), 1 when 0 (IX-091).
    Tag rate = (played links / all links of the tag) / max(base, 0.001), only tags on a played
    scene (IX-092). Performer and studio rates: same formula, only for those on the 1,000 newest
    played scenes (IX-093). Shares: scenes carrying the entity / total, kept when the count is at
    least max(1, ceil(total * LIBRARY_SHARE_FLOOR)) (IX-094)."""
    s = feed_conn.execute(
        "SELECT COUNT(*), SUM(CASE WHEN play_count > 0 THEN 1 ELSE 0 END), MAX(play_count), "
        "SUM(CASE WHEN play_count > 0 THEN duration ELSE 0 END) FROM scenes").fetchone()
    total = s[0] or 0
    played = s[1] or 0
    max_play = s[2] or 0
    total_dur = float(s[3] or 0)
    base = played / max(total, 1)
    floor = max(base, 0.001)

    tag_rates = {}
    performer_rates = {}
    studio_rates = {}
    if base > 0:
        for tag, n_played, n_total in feed_conn.execute(
                "WITH p AS (SELECT st.tag_id AS tag, COUNT(*) AS played "
                "FROM scenes s CROSS JOIN scenes_tags st ON st.scene_id = s.id "
                "WHERE s.play_count > 0 GROUP BY st.tag_id) "
                "SELECT p.tag, p.played, (SELECT COUNT(*) FROM scenes_tags x WHERE x.tag_id = p.tag) FROM p"):
            if n_total:
                tag_rates[str(tag)] = ((n_played or 0) / n_total) / floor
        recent = ("SELECT id, studio_id FROM scenes WHERE play_count > 0 AND last_played_at IS NOT NULL "
                  "ORDER BY last_played_at DESC LIMIT 1000")
        recent_performers = {str(r[0]) for r in feed_conn.execute(
            "SELECT DISTINCT ps.performer_id FROM (%s) r "
            "CROSS JOIN performers_scenes ps ON ps.scene_id = r.id" % recent)}
        recent_studios = {str(r[0]) for r in feed_conn.execute(
            "SELECT DISTINCT studio_id FROM (%s) WHERE studio_id IS NOT NULL" % recent)}
        for who, n_played, n_total in feed_conn.execute(
                "WITH p AS (SELECT ps.performer_id AS who, COUNT(*) AS played "
                "FROM scenes s CROSS JOIN performers_scenes ps ON ps.scene_id = s.id "
                "WHERE s.play_count > 0 GROUP BY ps.performer_id) "
                "SELECT p.who, p.played, (SELECT COUNT(*) FROM performers_scenes x "
                "WHERE x.performer_id = p.who) FROM p"):
            if n_total and str(who) in recent_performers:
                performer_rates[str(who)] = ((n_played or 0) / n_total) / floor
        for who, n_played, n_total in feed_conn.execute(
                "WITH p AS (SELECT studio_id AS who, COUNT(*) AS played FROM scenes "
                "WHERE play_count > 0 AND studio_id IS NOT NULL GROUP BY +studio_id) "
                "SELECT p.who, p.played, (SELECT COUNT(*) FROM scenes x WHERE x.studio_id = p.who) FROM p"):
            if n_total and str(who) in recent_studios:
                studio_rates[str(who)] = ((n_played or 0) / n_total) / floor

    def shares(id_col, source):
        if total <= 0:
            return {}
        least = max(1, int(math.ceil(total * LIBRARY_SHARE_FLOOR)))
        return {str(r[0]): (r[1] or 0) / total for r in feed_conn.execute(
            "SELECT %s, COUNT(*) FROM %s GROUP BY %s HAVING COUNT(*) >= ?" % (id_col, source, id_col),
            (least,))}

    return {
        "totalScenes": total,
        "scenesPlayed": played,
        "maxPlayCount": max_play if max_play else 1,
        "totalPlayDuration": total_dur,
        "basePlayRate": base,
        "tagPlayRates": tag_rates,
        "performerPlayRates": performer_rates,
        "studioPlayRates": studio_rates,
        "tagShares": shares("tag_id", "scenes_tags"),
        "performerShares": shares("performer_id", "performers_scenes"),
        "studioShares": shares("studio_id", "scenes WHERE studio_id IS NOT NULL"),
    }


# =====================================================================================
# B-02: the app's index rules (new code, not from the add-on). Rows of
# .planning/plugin/research/inv-index.md are named IX-nnn; contract = ref/BACKEND-CONTRACT.md.
# =====================================================================================

# --- constants (IX-001 to IX-005, IX-046, IX-126 to IX-130, IX-166) ---
INDEX_PAGE_SIZE = 1000                 # IX-003; contract 5.1: 1,000 per page for the plugin
PLAYS_PAGE_SIZE = 100                  # IX-004
INDEX_MAX_ITEMS = 10000000             # IX-005: safety stop of every paged walk
MAX_PAGES = INDEX_MAX_ITEMS // INDEX_PAGE_SIZE   # IX-130: 10,000 pages
INLINE_AGGREGATE_MAX_SCENES = 20000    # IX-046
PAGE_TIMEOUT_S = 60                    # IX-127 / contract 5.6: 60 s, one retry
INCREMENTAL_COOLDOWN_S = 120           # IX-128
VERIFY_COOLDOWN_S = 7 * 24 * 3600      # IX-129
LEASE_TTL_S = 180                      # IX-166
ERROR_TEXT_CAP = 500                   # IX-055, IX-057, IX-265
CHECK_BATCH = 100                      # IX-161, IX-162: prune and missing-id batches
FETCH_BATCH = 50                       # contract Q8: 50 ids per by-id fetch
LIBRARY_SHARE_FLOOR = 0.002            # FeedConstants.libraryShareFloor (feed_constants.dart:64)
EPOCH_CURSOR = "1970-01-01T00:00:00Z"  # IX-024
CHECKPOINT_VERSION = 1

# Nine staged tables, in the app's swap order (IX-007, IX-015).
STAGED_TABLES = ("scenes", "galleries", "scenes_tags", "performers_scenes", "galleries_tags",
                 "performers_galleries", "performers", "studios", "tags")


class LeaseHeld(Exception):
    """Another live writer holds the index lease (contract code lease_held)."""


class LeaseLost(Exception):
    """This writer no longer holds the lease: it must write nothing more (IX-170, IX-171)."""


class StashUnreachable(Exception):
    """A GraphQL step failed after its retry (contract 5.6; code stash_unreachable)."""


# --- time (IX-022 to IX-024; contract 5.6 rule T) ---

def feed_utc(epoch):
    """UTC "yyyy-MM-ddTHH:mm:ssZ" (IX-022): sorts as text."""
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(int(epoch)))


def utc_now():
    return feed_utc(time.time())


def _utc_text(value):
    """A Stash timestamp in the stored UTC form; unparseable text is kept as it is."""
    if not value:
        return value
    e = parse_ts(value)
    return feed_utc(e) if e > 0 else value


def offset_minutes(text):
    """Stash's UTC offset from its own timestamp text (rule T): "+03:00" -> 180, "Z" -> 0, else None."""
    if not text or not isinstance(text, str):
        return None
    t = text.strip()
    if t.endswith("Z") or t.endswith("z"):
        return 0
    m = re.search(r"([+-])(\d{2}):?(\d{2})$", t)
    if not m or "T" not in t:
        return None
    n = int(m.group(2)) * 60 + int(m.group(3))
    return -n if m.group(1) == "-" else n


def server_time_text(epoch, offset_min):
    """The cursor in Stash's own clock form (IX-023): the instant's digits shifted by the server's
    offset with "+HH:MM"; a null or zero offset gives the UTC form."""
    if not offset_min:
        return feed_utc(epoch)
    local = time.gmtime(int(epoch) + offset_min * 60)
    sign = "-" if offset_min < 0 else "+"
    a = abs(offset_min)
    return time.strftime("%Y-%m-%dT%H:%M:%S", local) + "%s%02d:%02d" % (sign, a // 60, a % 60)


# --- meta helpers ---

def get_meta(feed_conn, key):
    row = feed_conn.execute("SELECT value FROM meta WHERE key=?", (key,)).fetchone()
    return row[0] if row else None


def _put_meta(c, key, value):
    c.execute("INSERT OR REPLACE INTO meta VALUES (?,?)", (key, str(value)))


def _del_meta(c, *keys):
    for k in keys:
        c.execute("DELETE FROM meta WHERE key=?", (k,))


def is_complete(feed_conn):
    """IX-175: a finished build set the cursor."""
    return get_meta(feed_conn, "last_updated") is not None


def _table_exists(feed_conn, name):
    return feed_conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (name,)).fetchone() is not None


# --- the index lease (IX-165 to IX-172; contract section 5) ---
# Row meta.build_lease = "<owner>|<beat>|<UTC time>". Owner "py-p<pid>-<created>x<random>": <created> is
# the owner process's start time (hex), so a process id reused by another program is not taken for the
# owner (a refinement of IX-169's process-gone rule; "?" when it cannot be read).

def _process_created(pid):
    """Start-time token of a running process; None when no such process runs; "?" when unknown."""
    try:
        pid = int(pid)
    except (TypeError, ValueError):
        return "?"
    if pid <= 0:
        return None
    if os.name == "nt":
        try:
            import ctypes
            from ctypes import wintypes
            k32 = ctypes.WinDLL("kernel32", use_last_error=True)
            k32.OpenProcess.restype = wintypes.HANDLE
            k32.OpenProcess.argtypes = (wintypes.DWORD, wintypes.BOOL, wintypes.DWORD)
            h = k32.OpenProcess(0x1000, False, pid)   # PROCESS_QUERY_LIMITED_INFORMATION
            if not h:
                err = ctypes.get_last_error()
                return None if err == 87 else "?"      # 87: no such process
            try:
                code = wintypes.DWORD()
                if k32.GetExitCodeProcess(h, ctypes.byref(code)) and code.value != 259:
                    return None                         # exited (259 = STILL_ACTIVE)
                ft = [wintypes.FILETIME() for _ in range(4)]
                if not k32.GetProcessTimes(h, *[ctypes.byref(f) for f in ft]):
                    return "?"
                return "%x" % ((ft[0].dwHighDateTime << 32) | ft[0].dwLowDateTime)
            finally:
                k32.CloseHandle(h)
        except Exception:
            return "?"
    try:
        with open("/proc/%d/stat" % pid, "r") as f:
            stat = f.read()
        return "%x" % int(stat.rsplit(")", 1)[1].split()[19])
    except FileNotFoundError:
        if os.path.isdir("/proc/self"):
            return None
    except Exception:
        return "?"
    try:
        os.kill(pid, 0)
        return "?"
    except ProcessLookupError:
        return None
    except Exception:
        return "?"


def new_owner():
    """A lease owner name for this process (contract: py-p<pid>-<random>)."""
    me = _process_created(os.getpid()) or "?"
    return "py-p%d-%sx%s" % (os.getpid(), me, "%08x" % random.randrange(1 << 32))


def _owner_gone(owner):
    """IX-169: the owner's process no longer exists (or its id now belongs to another process)."""
    m = re.match(r"^py-p(\d+)-([0-9a-f?]+)x", owner or "")
    if not m:
        return False
    now = _process_created(int(m.group(1)))
    if now is None:
        return True
    if now == "?" or m.group(2) == "?":
        return False
    return now != m.group(2)


def _lease_row_parts(row):
    parts = (row or "").split("|")
    owner = parts[0] if parts else ""
    try:
        beat = int(parts[1]) if len(parts) > 1 else 0
    except ValueError:
        beat = 0
    return owner, beat


def lease_state(feed_conn):
    """{held, owner}: held is True while a lease row exists whose owner process still runs."""
    row = get_meta(feed_conn, "build_lease")
    if row is None:
        return {"held": False, "owner": None}
    owner, _ = _lease_row_parts(row)
    return {"held": not _owner_gone(owner), "owner": owner}


def claim_lease(feed_conn, owner, wait_s=0.0, poll_s=1.0):
    """IX-168: take the lease when there is no row, the row is ours, its owner process is gone, or
    the row has not changed for LEASE_TTL_S on this process's monotonic clock (IX-167; only possible
    when the caller waits). One transaction per attempt. True when taken."""
    seen, seen_at = None, None
    deadline = time.monotonic() + max(0.0, wait_s)
    while True:
        feed_conn.execute("BEGIN IMMEDIATE")
        try:
            row = get_meta(feed_conn, "build_lease")
            other, beat = _lease_row_parts(row)
            free = (row is None or other == owner or _owner_gone(other)
                    or (row == seen and time.monotonic() - seen_at >= LEASE_TTL_S))
            if free:
                _put_meta(feed_conn, "build_lease", "%s|%d|%s" % (owner, (beat + 1) % 1000000000, utc_now()))
                feed_conn.commit()
                return True
            feed_conn.rollback()
        except Exception:
            feed_conn.rollback()
            raise
        if row != seen:
            seen, seen_at = row, time.monotonic()
        left = deadline - time.monotonic()
        if left <= 0:
            return False
        time.sleep(min(poll_s, left))


def _renew_in_txn(c, owner):
    """IX-170 inside an open transaction: the row must still be ours; the beat moves."""
    row = get_meta(c, "build_lease")
    who, beat = _lease_row_parts(row)
    if row is None or who != owner:
        raise LeaseLost("lease lost")
    n = c.execute("UPDATE meta SET value=? WHERE key='build_lease' AND value=?",
                  ("%s|%d|%s" % (owner, (beat + 1) % 1000000000, utc_now()), row)).rowcount
    if n != 1:
        raise LeaseLost("lease lost")


def leased_write(feed_conn, owner, fn):
    """IX-171: one transaction that renews the lease (LeaseLost if not held) and runs fn(conn).
    owner=None runs fn in a plain transaction (callers outside the lease)."""
    feed_conn.execute("BEGIN IMMEDIATE")
    try:
        if owner:
            _renew_in_txn(feed_conn, owner)
        out = fn(feed_conn)
        feed_conn.commit()
        return out
    except BaseException:
        feed_conn.rollback()
        raise


def release_lease(feed_conn, owner):
    """IX-172: delete the row only when it is ours. Errors ignored."""
    try:
        if feed_conn.in_transaction:
            feed_conn.rollback()
        feed_conn.execute("DELETE FROM meta WHERE key='build_lease' AND substr(value, 1, ?) = ?",
                          (len(owner) + 1, owner + "|"))
        feed_conn.commit()
    except Exception:
        try:
            feed_conn.rollback()
        except Exception:
            pass


def truncate_wal(feed_conn):
    """IX-176: PASSIVE checkpoint, then TRUNCATE with busy_timeout 0 (restored after). Errors ignored."""
    try:
        feed_conn.execute("PRAGMA wal_checkpoint(PASSIVE)")
        feed_conn.execute("PRAGMA busy_timeout=0")
        feed_conn.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    except Exception:
        pass
    finally:
        try:
            feed_conn.execute("PRAGMA busy_timeout=%d" % WRITE_BUSY_TIMEOUT_MS)
        except Exception:
            pass


def is_lock_error(e):
    """IX-177: a transient lock error."""
    t = str(e).lower()
    return isinstance(e, sqlite3.OperationalError) and (
        "database is locked" in t or "sqlite_busy" in t or "database table is locked" in t)


def error_code(e):
    """Contract code of a failure: stash_unreachable, busy, or internal."""
    import socket
    from urllib.error import URLError
    if isinstance(e, (StashUnreachable, URLError, socket.timeout, TimeoutError, ConnectionError)):
        return "stash_unreachable"
    if is_lock_error(e):
        return "busy"
    return "internal"


# --- GraphQL steps (contract 5.6: 60 s timeout, one retry; errors array or transport failure fails) ---

GQL_SCENE_PLAYS = ("query FeedScenePlays($filter: FindFilterType, $scene_filter: SceneFilterType) { "
                   "findScenes(filter: $filter, scene_filter: $scene_filter) "
                   "{ count scenes { id play_count last_played_at } } }")

GQL_TAG_NAMES = """
query FeedTagNames($filter: FindFilterType, $tag_filter: TagFilterType) {
  findTags(filter: $filter, tag_filter: $tag_filter) { tags { id name } }
}
"""

GQL_PERFORMER_NAMES = """
query FeedPerformerNames($filter: FindFilterType, $performer_filter: PerformerFilterType) {
  findPerformers(filter: $filter, performer_filter: $performer_filter) { performers { id name } }
}
"""


GQL_ERROR_TEXT = "Stash answered a GraphQL error"
_PATH_NAME_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]{0,39}$")


def _graphql_error_text(first):
    """Fixed text plus the error's `path` (field names of OUR query and list positions, never values), never `message`."""
    path = first.get("path") if isinstance(first, dict) else None
    if isinstance(path, list) and path and len(path) <= 12:
        parts = []
        for p in path:
            if isinstance(p, bool):
                return GQL_ERROR_TEXT
            if isinstance(p, int) and 0 <= p < 10 ** 9:
                parts.append(str(p))
            elif isinstance(p, str) and _PATH_NAME_RE.match(p):
                parts.append(p)
            else:
                return GQL_ERROR_TEXT
        return "%s (path: %s)" % (GQL_ERROR_TEXT, ".".join(parts))
    return GQL_ERROR_TEXT


def _safe_transport_text(e):
    """Text for a failed GraphQL call that carries no Stash content: our own StashUnreachable texts and socket-level
    errors keep their text; anything else is only its type name."""
    import socket
    from urllib.error import URLError
    if isinstance(e, (StashUnreachable, URLError, socket.timeout, TimeoutError, ConnectionError)):
        return "%s: %s" % (type(e).__name__, e)
    return type(e).__name__


def gql_step(gql, query, variables=None, attempts=2):
    """One GraphQL read with the contract's retry. Returns the data object ({} when empty).
    Raises StashUnreachable with the last error text."""
    last = None
    for _ in range(attempts):
        try:
            res = gql(query, variables or {}, with_errors=True, timeout=PAGE_TIMEOUT_S)
        except Exception as e:
            last = _safe_transport_text(e)
            continue
        if isinstance(res, dict) and ("data" in res or "errors" in res):
            errs = res.get("errors")
            if errs:
                # Rule 1.2: never Stash's own error text (a title or a library path can ride in `message`).
                first = errs[0] if isinstance(errs, list) and errs else errs
                last = _graphql_error_text(first)
                continue
            return res.get("data") or {}
        return res or {}
    raise StashUnreachable(last or "no answer")


def _id_of(item):
    try:
        return int(item.get("id"))
    except (TypeError, ValueError, AttributeError):
        return None


def newest_play(gql):
    """IX-121: the newest play the server has (UTC form); the epoch cursor when nothing was played.
    Raises StashUnreachable when the read fails."""
    data = gql_step(gql, GQL_SCENE_PLAYS, {
        "filter": {"per_page": 1, "page": 1, "sort": "last_played_at", "direction": "DESC"},
        "scene_filter": {"play_count": {"value": 0, "modifier": "GREATER_THAN"}}})
    rows = ((data.get("findScenes") or {}).get("scenes")) or []
    e = parse_ts(rows[0].get("last_played_at")) if rows and isinstance(rows[0], dict) else 0.0
    return feed_utc(e) if e > 0 else EPOCH_CURSOR


def read_anchors(gql):
    """IX-139 / Q4: newest updated_at of scenes and of galleries, each (epoch, offset minutes, text).
    Returns [] when the read fails (a fresh build then anchors on what it ingests)."""
    try:
        data = gql_step(gql, GQL_MAX_UPDATED)
    except StashUnreachable:
        return []
    out = []
    for root, key in (("findScenes", "scenes"), ("findGalleries", "galleries")):
        rows = ((data.get(root) or {}).get(key)) or []
        text = rows[0].get("updated_at") if rows and isinstance(rows[0], dict) else None
        e = parse_ts(text)
        if e > 0:
            out.append([e, offset_minutes(text), text])
    return out


# --- page writes shared by build, incremental and verify (IX-052, IX-053, IX-076 to IX-080) ---

def map_page(kind, batch):
    """Raw GraphQL items -> rows, link rows and lookup names (IX-027 to IX-030). Items whose id is
    not a number give no row; empty names are not noted (a row never blanks a stored name)."""
    perf, studios, tags = {}, {}, {}
    rows, t_rows, p_rows, newest = [], [], [], None
    fn = _process_scene if kind == "scenes" else _process_gallery
    for it in batch or []:
        if not isinstance(it, dict) or _id_of(it) is None:
            continue
        try:
            _, row, tr, pr = fn(it, perf, studios, tags)
        except (TypeError, ValueError, KeyError):
            continue
        rows.append(row)
        t_rows.extend(tr)
        p_rows.extend(pr)
        text = it.get("updated_at") or it.get("created_at")
        e = parse_ts(text)
        if e > 0 and (newest is None or e > newest[0]):
            newest = [e, offset_minutes(text), text]
    clean = lambda d: {k: v for k, v in d.items() if isinstance(v, str) and v}
    return {"rows": rows, "tags": t_rows, "perfs": p_rows, "newest": newest,
            "lookups": (clean(perf), clean(studios), clean(tags))}


def _aggregates_move(c, page):
    """IX-060: True when any scene of the page is new, or its studio, rating, play count, duration,
    tag set or performer set differs from the stored row."""
    rows = page["rows"]
    if not rows:
        return False
    ids = [r[0] for r in rows]
    old = {}
    for chunk in _chunked(ids):
        ph = ",".join("?" * len(chunk))
        for r in c.execute("SELECT id, studio_id, rating, play_count, duration FROM scenes "
                           "WHERE id IN (%s)" % ph, chunk):
            old[r[0]] = [r[1], r[2], r[3] or 0, r[4] or 0, set(), set()]
        for r in c.execute("SELECT scene_id, tag_id FROM scenes_tags WHERE scene_id IN (%s)" % ph, chunk):
            if r[0] in old:
                old[r[0]][4].add(r[1])
        for r in c.execute("SELECT scene_id, performer_id FROM performers_scenes "
                           "WHERE scene_id IN (%s)" % ph, chunk):
            if r[0] in old:
                old[r[0]][5].add(r[1])
    new_tags, new_perfs = {}, {}
    for sid, tid in page["tags"]:
        new_tags.setdefault(sid, set()).add(tid)
    for pid, sid in page["perfs"]:
        new_perfs.setdefault(sid, set()).add(pid)
    for r in rows:
        o = old.get(r[0])
        if o is None:
            return True
        if (o[0] != r[2] or o[1] != r[3] or o[2] != (r[4] or 0) or float(o[3]) != float(r[8] or 0)
                or o[4] != new_tags.get(r[0], set()) or o[5] != new_perfs.get(r[0], set())):
            return True
    return False


def write_page(c, kind, page, suffix=""):
    """Inside an open transaction: write one mapped page into `<table><suffix>`. Old links of the
    page's ids are deleted first (IX-079); rows are upserted keeping the shuffle number of an id the
    LIVE table already holds, new ids get a random one in [0, 2^31) (IX-053, IX-076, IX-078);
    links INSERT OR IGNORE (IX-077); lookups upserted so renames propagate (IX-080)."""
    rows = page["rows"]
    table = kind
    links = (("scenes_tags", "performers_scenes", "scene_id") if kind == "scenes"
             else ("galleries_tags", "performers_galleries", "gallery_id"))
    ids = [r[0] for r in rows]
    existing = {}
    for chunk in _chunked(ids):
        ph = ",".join("?" * len(chunk))
        for r in c.execute("SELECT id, shuffle_order FROM %s WHERE id IN (%s)" % (table, ph), chunk):
            existing[r[0]] = r[1]
        if suffix:
            for r in c.execute("SELECT id, shuffle_order FROM %s%s WHERE id IN (%s)" % (table, suffix, ph), chunk):
                if existing.get(r[0]) is None:
                    existing[r[0]] = r[1]
        c.execute("DELETE FROM %s%s WHERE %s IN (%s)" % (links[0], suffix, links[2], ph), chunk)
        c.execute("DELETE FROM %s%s WHERE %s IN (%s)" % (links[1], suffix, links[2], ph), chunk)
    sql = SCENE_INSERT_SQL if kind == "scenes" else GALLERY_INSERT_SQL
    if suffix:
        sql = sql.replace("INTO %s" % table, "INTO %s%s" % (table, suffix), 1)
    c.executemany(sql, _with_preserved_shuffle(rows, existing))
    c.executemany("INSERT OR IGNORE INTO %s%s VALUES (?,?)" % (links[0], suffix), page["tags"])
    c.executemany("INSERT OR IGNORE INTO %s%s VALUES (?,?)" % (links[1], suffix), page["perfs"])
    upsert_names(c, page["lookups"], suffix)


def upsert_names(c, lookups, suffix=""):
    perf, studios, tags = lookups
    c.executemany("INSERT INTO performers%s VALUES (?,?,NULL) ON CONFLICT(id) DO UPDATE SET name=excluded.name"
                  % suffix, list(perf.items()))
    c.executemany("INSERT INTO studios%s VALUES (?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name"
                  % suffix, list(studios.items()))
    c.executemany("INSERT INTO tags%s VALUES (?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name"
                  % suffix, list(tags.items()))


def delete_items(c, scene_ids, gallery_ids):
    """IX-061 inside an open transaction: rows and their links, chunks of 500. Returns deleted rows."""
    n = 0
    for kind, ids, l1, l2, col in (("scenes", scene_ids, "scenes_tags", "performers_scenes", "scene_id"),
                                   ("galleries", gallery_ids, "galleries_tags", "performers_galleries", "gallery_id")):
        for chunk in _chunked(ids):
            ph = ",".join("?" * len(chunk))
            n += c.execute("DELETE FROM %s WHERE id IN (%s)" % (kind, ph), chunk).rowcount
            c.execute("DELETE FROM %s WHERE %s IN (%s)" % (l1, col, ph), chunk)
            c.execute("DELETE FROM %s WHERE %s IN (%s)" % (l2, col, ph), chunk)
    return n


def _live_gap_delete(c, kind, after_id, upto_id, keep):
    """Live build only: ids the index holds in (after_id, upto_id] (upto_id None = no upper end) that
    the server's keyset page did not return are gone on the server (the page lists every id of that
    range), so they are removed. Keeps a live build's result equal to a staged one's."""
    if upto_id is None:
        found = [r[0] for r in c.execute("SELECT id FROM %s WHERE id > ?" % kind, (after_id,))]
    else:
        found = [r[0] for r in c.execute("SELECT id FROM %s WHERE id > ? AND id <= ?" % kind,
                                         (after_id, upto_id))]
    gone = [i for i in found if i not in keep]
    if gone:
        delete_items(c, gone if kind == "scenes" else [], gone if kind == "galleries" else [])
    return len(gone)


# --- the checkpoint of an interrupted build (IX-052, IX-054, IX-138, IX-270) ---

def read_checkpoint(feed_conn):
    raw = get_meta(feed_conn, "build_checkpoint")
    if not raw:
        return None
    try:
        cp = json.loads(raw)
    except (TypeError, ValueError):
        return None
    if (not isinstance(cp, dict) or cp.get("v") != CHECKPOINT_VERSION
            or cp.get("kind") not in ("names", "scenes", "galleries")
            or not isinstance(cp.get("last_id"), int) or isinstance(cp.get("last_id"), bool)):
        return None
    return cp


def resumable_checkpoint(feed_conn):
    """IX-054: the stored checkpoint when it is a live build's, or when all nine staging tables exist."""
    cp = read_checkpoint(feed_conn)
    if cp is None:
        return None
    if cp.get("live") is True:
        return cp
    if cp.get("live") is False and all(_table_exists(feed_conn, t + "_new") for t in STAGED_TABLES):
        return cp
    return None


def _put_checkpoint(c, cp):
    _put_meta(c, "build_checkpoint", json.dumps(cp, separators=(",", ":")))


def _staged_ddl_all():
    """CREATE statements of the nine `<table>_new` staging tables: same columns and keys, no
    secondary indexes (IX-015)."""
    ddl = []
    for stmt in SCHEMA_SQL.split(";"):
        s = stmt.strip()
        m = re.match(r"CREATE TABLE IF NOT EXISTS (\w+)\b", s)
        if m and m.group(1) in STAGED_TABLES:
            ddl.append("CREATE TABLE %s_new" % m.group(1) + s[len("CREATE TABLE IF NOT EXISTS %s" % m.group(1)):])
    return ddl


def _drop_staging(c):
    for t in STAGED_TABLES:
        c.execute("DROP TABLE IF EXISTS %s_new" % t)


def build_plan(feed_conn, force=False):
    """IX-140: resume a readable checkpoint unless forced; live when it was live, else when the
    index has no finished build. A forced build over a finished index stages and swaps."""
    cp = None if force else resumable_checkpoint(feed_conn)
    live = bool(cp.get("live")) if cp else not is_complete(feed_conn)
    return {"resume": cp, "live": live}


# --- names sweeps (IX-017 to IX-021, IX-143) ---

def sweep_names(gql, feed_conn, owner, suffix="", changed_after=None):
    """Every tag, then every performer (or those changed after the cursor), INDEX_PAGE_SIZE per page,
    pages 1.. up to MAX_PAGES; stops on an empty or short page. Each page is written in its own
    leased write. Entries with a non-numeric id or an empty name are skipped. Returns counts."""
    counts = {"tags": 0, "performers": 0}
    for kind, query, root, key, flt in (("tags", GQL_TAG_NAMES, "findTags", "tags", "tag_filter"),
                                        ("performers", GQL_PERFORMER_NAMES, "findPerformers", "performers",
                                         "performer_filter")):
        for page in range(1, MAX_PAGES + 1):
            if changed_after is None:
                v = {"filter": {"per_page": INDEX_PAGE_SIZE, "page": page, "sort": "id", "direction": "ASC"}}
            else:
                v = {"filter": {"per_page": INDEX_PAGE_SIZE, "page": page, "sort": "updated_at", "direction": "ASC"},
                     flt: {"updated_at": {"value": changed_after, "modifier": "GREATER_THAN"}}}
            refs = ((gql_step(gql, query, v).get(root) or {}).get(key)) or []
            names = {}
            for r in refs:
                i = _id_of(r) if isinstance(r, dict) else None
                n = r.get("name") if isinstance(r, dict) else None
                if i is not None and isinstance(n, str) and n:
                    names[i] = n
            if names:
                lk = ({}, {}, names) if kind == "tags" else (names, {}, {})
                leased_write(feed_conn, owner, lambda c, lk=lk: upsert_names(c, lk, suffix))
                counts[kind] += len(names)
            if len(refs) < INDEX_PAGE_SIZE:
                break
    return counts


# --- the build (IX-051 to IX-057, IX-120, IX-137 to IX-150, IX-173, IX-174) ---

def full_build(gql_client, feed_conn, db_path=None, force=False, owner=None, progress=None):
    """Build the library copy (contract 5.1), resumable from its checkpoint at any point.

    Takes the index lease (LeaseHeld when another live writer has it) and releases it at the end
    unless the caller passed its own `owner` (then the caller holds and releases it). A readable
    checkpoint is resumed (IX-138) unless `force`. Live when the index has no finished build, else
    staged into `<table>_new` and swapped in one transaction (IX-140, IX-056). Every page and its
    checkpoint are one transaction (IX-052), so a kill at any point leaves either the previous page
    or this one, never half of one, and the index is "complete" (meta last_updated) only after the
    finishing transaction. On failure: a network, lock or live-build failure pauses (pages and
    checkpoint kept, IX-055); any other failure of a staged build drops staging (IX-057); the error
    text (500 characters) and its code are stored; then the exception is raised again.
    Returns {resumed, live, scenes, galleries}."""
    own = owner or new_owner()
    if not claim_lease(feed_conn, own):
        raise LeaseHeld("another writer holds the index lease")
    try:
        plan = build_plan(feed_conn, force)
        if db_path and not plan["live"]:
            # Free-disk check before a staged rebuild (add-on feed-backend.py:1259-1275): staging
            # coexists with the live tables.
            try:
                free = shutil.disk_usage(os.path.dirname(db_path) or ".").free
                need = (os.path.getsize(db_path) if os.path.exists(db_path) else 0) + 50 * 1024 * 1024
            except OSError:
                free, need = None, None
            if free is not None and free < need:
                raise RuntimeError(
                    f"not enough free disk for a staged rebuild ({free} bytes free, need ~{need})")
        try:
            return _full_build_staged(gql_client, feed_conn, plan=plan, owner=own, progress=progress)
        except LeaseLost:
            raise
        except Exception as e:
            _build_failed(feed_conn, own, plan, e)
            raise
    finally:
        if owner is None:
            release_lease(feed_conn, own)


def _build_failed(feed_conn, owner, plan, e):
    """IX-149, IX-150: pause or fail, under the lease (nothing is written if it was lost)."""
    code = error_code(e)
    pause = plan.get("live") or code in ("stash_unreachable", "busy")

    def w(c):
        _put_meta(c, "build_error", redact(str(e))[:ERROR_TEXT_CAP])      # BK-3: status replies carry it
        _put_meta(c, "build_error_code", code)
        _del_meta(c, "build_started_at")
        if not pause:
            _drop_staging(c)
            _del_meta(c, "build_checkpoint")
    try:
        if feed_conn.in_transaction:
            feed_conn.rollback()
        leased_write(feed_conn, owner, w)
    except Exception:
        pass


def _full_build_staged(gql_client, feed_conn, plan=None, owner=None, progress=None):
    """The build's steps (name kept from the add-on; it now runs live or staged by `plan`)."""
    plan = plan or build_plan(feed_conn)
    live = plan["live"]
    suffix = "" if live else "_new"
    cp = plan.get("resume")
    resumed = cp is not None

    def lw(fn):
        return leased_write(feed_conn, owner, fn)

    if resumed:
        def again(c):
            _put_meta(c, "build_started_at", utc_now())
            _del_meta(c, "build_error", "build_error_code")
        lw(again)
    else:
        anchors = read_anchors(gql_client)
        try:
            n_s, n_g = gql_get_counts(lambda q, v=None, **k: gql_step(gql_client, q, v))
        except Exception:
            n_s = n_g = None
        try:
            mark = newest_play(gql_client)
        except StashUnreachable:
            mark = None
        cp = {"v": CHECKPOINT_VERSION, "kind": "names", "last_id": 0, "scenes": 0, "galleries": 0,
              "anchors": anchors, "ingested": None, "live": live, "plays_mark": mark}

        def begin(c):
            _put_meta(c, "build_started_at", utc_now())
            _del_meta(c, "build_error", "build_error_code", "build_checkpoint")
            _drop_staging(c)
            if not live:
                for ddl in _staged_ddl_all():
                    c.execute(ddl)
            elif mark is not None:
                _put_meta(c, "plays_synced_to", mark)        # IX-120, IX-141: live build marks at start
            if anchors:
                _put_meta(c, "server_utc_offset_minutes", anchors[0][1] if anchors[0][1] is not None else "")
            if n_s is not None and n_g is not None:
                _put_meta(c, "library_scenes", n_s)
                _put_meta(c, "library_galleries", n_g)
            _put_checkpoint(c, cp)
        lw(begin)

    if progress:
        progress(dict(cp))                                     # IX-142: a resumed build reports its place

    if cp["kind"] == "names":
        sweep_names(gql_client, feed_conn, owner, suffix)
        cp = dict(cp, kind="scenes", last_id=0)
        lw(lambda c: _put_checkpoint(c, cp))
        if progress:
            progress(dict(cp))                                 # ruling 6e: the scenes pass line when it starts

    for kind, query, root, list_key, flt in (
            ("scenes", GQL_SCENES_CHANGED, "findScenes", "scenes", "scene_filter"),
            ("galleries", GQL_GALLERIES_CHANGED, "findGalleries", "galleries", "gallery_filter")):
        if kind == "scenes" and cp["kind"] == "galleries":
            continue
        last = cp["last_id"] if cp["kind"] == kind else 0
        for _ in range(MAX_PAGES):
            data = gql_step(gql_client, query, {
                "filter": {"per_page": INDEX_PAGE_SIZE, "sort": "id", "direction": "ASC"},
                flt: {"id": {"value": last, "modifier": "GREATER_THAN"}}})
            batch = ((data.get(root) or {}).get(list_key)) or []
            page = map_page(kind, batch)
            ids = [_id_of(x) for x in batch if isinstance(x, dict) and _id_of(x) is not None]
            nxt = max(ids) if ids else last
            short = len(batch) < INDEX_PAGE_SIZE
            if not short and nxt <= last:
                raise RuntimeError("Feed index walk did not move forward")   # IX-146
            ing = cp.get("ingested")
            if page["newest"] and (not ing or page["newest"][0] > ing[0]):
                ing = page["newest"]
            done_kind = short or not batch
            new_cp = dict(cp, kind=kind if not done_kind or kind == "galleries" else "galleries",
                          last_id=nxt if not done_kind or kind == "galleries" else 0, ingested=ing)
            new_cp[kind] = cp.get(kind, 0) + len(page["rows"])
            if done_kind and kind == "galleries":
                new_cp["kind"], new_cp["last_id"] = "galleries", nxt

            def w(c, page=page, lo=last, hi=(None if done_kind else nxt), keep=set(ids), ncp=new_cp):
                write_page(c, kind, page, suffix)
                if live:
                    _live_gap_delete(c, kind, lo, hi, keep)
                    _bump_agg_version(c)                       # IX-059: a live-build page always bumps
                _put_checkpoint(c, ncp)
            lw(w)
            cp = new_cp
            if progress:
                progress(dict(cp))
            if done_kind:
                break
            last = nxt
        else:
            raise RuntimeError("Feed index walk reached its page cap")       # IX-146

    # Finish: one transaction (IX-056 staged / IX-174 live, IX-147), aggregates stored inside it so the
    # index never reads as complete without the aggregates of its own rows (IX-214).
    cand = [a for a in (cp.get("anchors") or []) + ([cp["ingested"]] if cp.get("ingested") else []) if a[0] > 0]
    if cand:
        low = min(cand, key=lambda a: a[0])
        cursor = server_time_text(low[0] - 1.0, low[1])        # IX-148 (and the add-on's ingested anchor)
    else:
        cursor = EPOCH_CURSOR

    def finish(c):
        if not live:
            for t in STAGED_TABLES:
                if not _table_exists(c, t + "_new"):
                    raise RuntimeError("staging table missing: %s_new" % t)
            for t in STAGED_TABLES:
                c.execute("DROP TABLE IF EXISTS %s" % t)
                c.execute("ALTER TABLE %s_new RENAME TO %s" % (t, t))
            for stmt in _schema_index_statements():
                c.execute(stmt)
            if cp.get("plays_mark") is not None:
                _put_meta(c, "plays_synced_to", cp["plays_mark"])
        _put_meta(c, "last_updated", cursor)
        if cand:
            low_off = min(cand, key=lambda a: a[0])[1]
            _put_meta(c, "server_utc_offset_minutes", "" if low_off is None else low_off)
        _write_meta_counts(c)
        _bump_agg_version(c)
        _put_meta(c, "last_verify_at", utc_now())              # IX-147: a full build counts as a deep verify
        _del_meta(c, "build_started_at", "build_checkpoint", "build_error", "build_error_code")
        _store_aggregates_in_txn(c, only_stale=False)
    lw(finish)
    truncate_wal(feed_conn)
    s, g = get_meta_counts(feed_conn)
    return {"resumed": resumed, "live": live, "scenes": s, "galleries": g}
