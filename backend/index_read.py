"""
Toasty Stash plugin backend: index_read

Index reads: candidate queries, filter translation, profile data, the aggregate cache, db_state and precomputed readers, state persistence and init_session.

Moved from the Stash Feed add-on backend (feed-backend.py); lines per chunk:
  - original lines 1809-2265: candidates, filters, profile, aggregate cache, get_db_state
  - original lines 2298-2304: get_precomputed
  - original lines 2363-2506: state persistence, init_session
Moved, not rewritten. See backend/MOVED.md for every deliberate difference.
"""

import base64
import json
import time
from index_build import (
    INLINE_AGGREGATE_MAX_SCENES,
    MAX_SQL_VARS,
    READ_BUSY_TIMEOUT_MS,
    _chunked,
    _compute_db_state,
    _compute_precomputed,
    _get_agg_version,
    _stored_aggregate,
    get_meta_counts,
    lease_state,
    read_checkpoint,
    utc_now,
)


# --- original lines 1809-2265: candidates, filters, profile, aggregate cache, get_db_state ---

# ── Candidates Query ─────────────────────────────────────────────────────────

def query_candidates(feed_conn, args):
    """Query candidates from the index with filters and sorting."""
    sort = args.get("sort", "random")
    page = args.get("page", 0)
    per_page = args.get("per_page", 40)
    item_type = args.get("type", "all")
    scene_filter = args.get("scene_filter")
    gallery_filter = args.get("gallery_filter")
    excluded_ids = set(args.get("excluded_ids", []))

    results = []

    if item_type in ("all", "scenes"):
        scenes = _query_items(feed_conn, "scene", sort, page, per_page,
                              scene_filter, excluded_ids)
        results.extend(scenes)

    if item_type in ("all", "galleries"):
        galleries = _query_items(feed_conn, "gallery", sort, page, per_page,
                                 gallery_filter, excluded_ids)
        results.extend(galleries)

    return results


def _query_items(feed_conn, item_type, sort, page, per_page, filter_obj, excluded_ids):
    """Query scenes or galleries with filters and sorting."""
    table = "scenes" if item_type == "scene" else "galleries"
    where_clauses = []
    params = []

    # Apply filters
    if filter_obj:
        clauses, fparams = translate_filter(filter_obj, item_type)
        where_clauses.extend(clauses)
        params.extend(fparams)

    # Exclude recently shown
    if excluded_ids:
        prefix = "scene-" if item_type == "scene" else "gallery-"
        numeric_ids = []
        for eid in excluded_ids:
            if isinstance(eid, str) and eid.startswith(prefix):
                try:
                    numeric_ids.append(int(eid[len(prefix):]))
                except ValueError:
                    pass
            elif isinstance(eid, int):
                numeric_ids.append(eid)
        if numeric_ids:
            # Route through a TEMP table (session-local, never touches the main
            # DB file/lock) — a literal NOT IN (...) with 500 placeholders plus
            # filter params collides with older SQLite's 999-parameter cap, and
            # the same params are bound into up to three statements below.
            feed_conn.execute(
                "CREATE TEMP TABLE IF NOT EXISTS excluded_ids (id INTEGER PRIMARY KEY)")
            feed_conn.execute("DELETE FROM excluded_ids")
            feed_conn.executemany(
                "INSERT OR IGNORE INTO excluded_ids VALUES (?)",
                [(i,) for i in numeric_ids])
            where_clauses.append(f"{table}.id NOT IN (SELECT id FROM excluded_ids)")

    where_sql = " AND ".join(where_clauses) if where_clauses else "1=1"

    if sort.startswith("random_"):
        # Rotated cursor paging over the indexed shuffle_order column.
        # The old ORDER BY ((id*seed) % P) forced a full O(N log N) sort over
        # 111K rows on EVERY call (the seed makes the expression unindexable).
        # Instead: the rows form a circle ordered by shuffle_order; the seed
        # picks a per-session rotation (start point). Positions are defined over
        # the FILTERED set (same semantics OFFSET had), split into two indexed
        # range scans — every page returns a full window, wrap-correct.
        try:
            seed = int(sort.split("_", 1)[1])
        except (ValueError, IndexError):
            seed = 42

        row = feed_conn.execute(f"SELECT MAX(shuffle_order) FROM {table}").fetchone()
        max_shuffle = row[0]
        if max_shuffle is None:
            return []
        # Rotation point from the FIXED shuffle range, NOT the live MAX — the max
        # drifts as rows are added/removed, which would shift `start` between the
        # per-call backend spawns and make items jump across pages mid-session.
        start = seed % (1 << 31)

        # Size of segment 1 (rows at/after the rotation point), filtered.
        tail = feed_conn.execute(
            f"SELECT COUNT(*) FROM {table} WHERE {where_sql} AND shuffle_order >= ?",
            params + [start],
        ).fetchone()[0]

        want_lo = page * per_page  # window start position on the circle
        rows = []

        # Segment 1: positions [0, tail) → shuffle_order >= start
        if want_lo < tail:
            n1 = min(per_page, tail - want_lo)
            rows.extend(feed_conn.execute(
                f"""SELECT * FROM {table} WHERE {where_sql} AND shuffle_order >= ?
                    ORDER BY shuffle_order, id LIMIT ? OFFSET ?""",
                params + [start, n1, want_lo],
            ).fetchall())

        # Segment 2 (wrap): positions [tail, ...) → shuffle_order < start
        missing = per_page - len(rows)
        if missing > 0:
            o2 = max(0, want_lo - tail)
            rows.extend(feed_conn.execute(
                f"""SELECT * FROM {table} WHERE {where_sql} AND shuffle_order < ?
                    ORDER BY shuffle_order, id LIMIT ? OFFSET ?""",
                params + [start, missing, o2],
            ).fetchall())
    else:
        order_sql = _build_order(sort, table)
        offset = page * per_page
        query = f"SELECT * FROM {table} WHERE {where_sql} {order_sql} LIMIT ? OFFSET ?"
        rows = feed_conn.execute(query, params + [per_page, offset]).fetchall()

    if not rows:
        return []

    # Batch enrich with performer/tag/studio data (4 queries instead of 3 per item)
    items = [dict(row) for row in rows]
    ids = [item["id"] for item in items]
    _batch_enrich(feed_conn, items, item_type, ids)

    return items


def _batch_enrich(feed_conn, items, item_type, ids):
    """Batch-enrich items with performer/tag/studio data. Chunked for large IN clauses."""
    if not ids:
        return

    id_col = "scene_id" if item_type == "scene" else "gallery_id"
    perf_join = "performers_scenes" if item_type == "scene" else "performers_galleries"
    tag_join = "scenes_tags" if item_type == "scene" else "galleries_tags"

    # Batch fetch performers (chunked to stay under SQLITE_MAX_VARIABLE_NUMBER)
    perf_map = {}
    for chunk in _chunked(ids):
        ph = ",".join("?" * len(chunk))
        for row in feed_conn.execute(
            f"""SELECT pj.{id_col} as item_id, p.id, p.name FROM performers p
                JOIN {perf_join} pj ON p.id = pj.performer_id
                WHERE pj.{id_col} IN ({ph})""", chunk).fetchall():
            perf_map.setdefault(row["item_id"], []).append(
                {"id": row["id"], "name": row["name"]})

    # Batch fetch tags (chunked)
    tag_map = {}
    for chunk in _chunked(ids):
        ph = ",".join("?" * len(chunk))
        for row in feed_conn.execute(
            f"""SELECT tj.{id_col} as item_id, t.id, t.name FROM tags t
                JOIN {tag_join} tj ON t.id = tj.tag_id
                WHERE tj.{id_col} IN ({ph})""", chunk).fetchall():
            tag_map.setdefault(row["item_id"], []).append(
                {"id": row["id"], "name": row["name"]})

    # Batch fetch studio names (chunked)
    studio_ids = list(set(item["studio_id"] for item in items if item.get("studio_id")))
    studio_map = {}
    if studio_ids:
        for chunk in _chunked(studio_ids):
            ph = ",".join("?" * len(chunk))
            for row in feed_conn.execute(
                f"SELECT id, name FROM studios WHERE id IN ({ph})",
                chunk).fetchall():
                studio_map[row["id"]] = row["name"]

    # Apply to items
    for item in items:
        item["type"] = item_type
        item_id = item["id"]
        perfs = perf_map.get(item_id, [])
        item["performer_ids"] = [p["id"] for p in perfs]
        item["performer_names"] = [p["name"] for p in perfs]
        tags = tag_map.get(item_id, [])
        item["tag_ids"] = [t["id"] for t in tags]
        item["tag_names"] = [t["name"] for t in tags]
        item["studio_name"] = studio_map.get(item.get("studio_id")) if item.get("studio_id") else None


def _build_order(sort, table):
    """Build ORDER BY clause from sort parameter."""
    if sort.startswith("random_"):
        try:
            seed = int(sort.split("_", 1)[1])
        except (ValueError, IndexError):
            seed = 42
        # Deterministic pseudo-random using modular arithmetic
        return f"ORDER BY (({table}.id * {seed}) % 2147483647)"
    elif sort == "date":
        return f"ORDER BY {table}.created_at DESC"
    elif sort == "updated_at":
        return f"ORDER BY {table}.updated_at DESC"
    elif sort == "rating":
        return f"ORDER BY {table}.rating DESC NULLS LAST"
    elif sort == "play_count" and table == "scenes":
        return f"ORDER BY {table}.play_count DESC"
    elif sort == "title":
        return f"ORDER BY {table}.title ASC"
    elif sort == "random":
        return "ORDER BY RANDOM()"
    else:
        return f"ORDER BY {table}.created_at DESC"


# ── Filter Translation ───────────────────────────────────────────────────────

def translate_filter(filter_obj, item_type):
    """Translate a stash-compatible filter JSON into SQL WHERE clauses."""
    clauses = []
    params = []

    if not filter_obj or not isinstance(filter_obj, dict):
        return clauses, params

    table = "scenes" if item_type == "scene" else "galleries"
    perf_join = "performers_scenes" if item_type == "scene" else "performers_galleries"
    perf_col = "scene_id" if item_type == "scene" else "gallery_id"
    tag_join = "scenes_tags" if item_type == "scene" else "galleries_tags"
    tag_col = "scene_id" if item_type == "scene" else "gallery_id"

    # Performers filter
    performers = filter_obj.get("performers")
    if performers and performers.get("value"):
        ids = performers["value"]
        modifier = performers.get("modifier", "INCLUDES")
        placeholders = ",".join("?" * len(ids))
        subq = f"SELECT {perf_col} FROM {perf_join} WHERE performer_id IN ({placeholders})"
        if modifier == "EXCLUDES":
            clauses.append(f"{table}.id NOT IN ({subq})")
        else:
            clauses.append(f"{table}.id IN ({subq})")
        params.extend(ids)

    # Tags filter
    tags = filter_obj.get("tags")
    if tags and tags.get("value"):
        ids = tags["value"]
        modifier = tags.get("modifier", "INCLUDES")
        placeholders = ",".join("?" * len(ids))
        subq = f"SELECT {tag_col} FROM {tag_join} WHERE tag_id IN ({placeholders})"
        if modifier == "EXCLUDES":
            clauses.append(f"{table}.id NOT IN ({subq})")
        else:
            clauses.append(f"{table}.id IN ({subq})")
        params.extend(ids)

    # Studios filter
    studios = filter_obj.get("studios")
    if studios and studios.get("value"):
        ids = studios["value"]
        modifier = studios.get("modifier", "INCLUDES")
        placeholders = ",".join("?" * len(ids))
        if modifier == "EXCLUDES":
            clauses.append(f"{table}.studio_id NOT IN ({placeholders})")
        else:
            clauses.append(f"{table}.studio_id IN ({placeholders})")
        params.extend(ids)

    # Rating filter
    rating = filter_obj.get("rating100") or filter_obj.get("rating")
    if rating:
        modifier = rating.get("modifier", "GREATER_THAN")
        value = rating.get("value", 0)
        if modifier == "GREATER_THAN":
            clauses.append(f"{table}.rating >= ?")
            params.append(value)
        elif modifier == "LESS_THAN":
            clauses.append(f"{table}.rating <= ?")
            params.append(value)
        elif modifier == "EQUALS":
            clauses.append(f"{table}.rating = ?")
            params.append(value)
        elif modifier == "IS_NULL":
            clauses.append(f"{table}.rating IS NULL")
        elif modifier == "NOT_NULL":
            clauses.append(f"{table}.rating IS NOT NULL")
        elif modifier == "BETWEEN":
            value2 = rating.get("value2", value)
            clauses.append(f"{table}.rating BETWEEN ? AND ?")
            params.extend([value, value2])

    # Duration filter (scenes only)
    duration = filter_obj.get("duration")
    if duration and item_type == "scene":
        modifier = duration.get("modifier", "GREATER_THAN")
        value = duration.get("value", 0)
        if modifier == "GREATER_THAN":
            clauses.append(f"{table}.duration >= ?")
            params.append(value)
        elif modifier == "LESS_THAN":
            clauses.append(f"{table}.duration <= ?")
            params.append(value)
        elif modifier == "BETWEEN":
            value2 = duration.get("value2", value)
            clauses.append(f"{table}.duration BETWEEN ? AND ?")
            params.extend([value, value2])

    # Has markers filter (scenes only)
    has_markers = filter_obj.get("has_markers")
    if has_markers and item_type == "scene":
        val = has_markers.get("value")
        if val == "true" or val is True:
            clauses.append(f"{table}.has_markers = 1")
        elif val == "false" or val is False:
            clauses.append(f"{table}.has_markers = 0")

    # Organized filter
    organized = filter_obj.get("organized")
    if organized is not None:
        if organized is True or organized == "true":
            clauses.append(f"{table}.organized = 1")
        elif organized is False or organized == "false":
            clauses.append(f"{table}.organized = 0")

    # Path/folder filter
    path_filter = filter_obj.get("path")
    if path_filter and path_filter.get("value"):
        modifier = path_filter.get("modifier", "INCLUDES")
        value = path_filter["value"]
        if modifier == "INCLUDES":
            clauses.append(f"{table}.folder_path LIKE ?")
            params.append(f"%{value}%")
        elif modifier == "EQUALS":
            clauses.append(f"{table}.folder_path = ?")
            params.append(value)
        elif modifier == "EXCLUDES":
            clauses.append(f"({table}.folder_path IS NULL OR {table}.folder_path NOT LIKE ?)")
            params.append(f"%{value}%")

    # Image count filter (galleries only)
    image_count = filter_obj.get("image_count")
    if image_count and item_type == "gallery":
        modifier = image_count.get("modifier", "GREATER_THAN")
        value = image_count.get("value", 0)
        if modifier == "GREATER_THAN":
            clauses.append(f"{table}.image_count >= ?")
            params.append(value)
        elif modifier == "LESS_THAN":
            clauses.append(f"{table}.image_count <= ?")
            params.append(value)

    return clauses, params


# ── Profile Data ─────────────────────────────────────────────────────────────

def get_profile_data(feed_conn, limit=1000):
    """Return play history for profile building (JS does decay weighting)."""
    rows = feed_conn.execute(
        """SELECT s.id, s.studio_id, s.last_played_at, s.duration
           FROM scenes s
           WHERE s.play_count > 0 AND s.last_played_at IS NOT NULL
           ORDER BY s.last_played_at DESC
           LIMIT ?""",
        (limit,)
    ).fetchall()

    if not rows:
        return []

    # Batch fetch all tag/performer associations, chunked to stay within
    # SQLite's bound-parameter cap (MAX_SQL_VARS).
    scene_ids = [row["id"] for row in rows]

    tag_map = {}
    for chunk in _chunked(scene_ids, MAX_SQL_VARS):
        ph = ",".join("?" * len(chunk))
        for r in feed_conn.execute(
            f"SELECT scene_id, tag_id FROM scenes_tags WHERE scene_id IN ({ph})",
            chunk).fetchall():
            tag_map.setdefault(r["scene_id"], []).append(r["tag_id"])

    perf_map = {}
    for chunk in _chunked(scene_ids, MAX_SQL_VARS):
        ph = ",".join("?" * len(chunk))
        for r in feed_conn.execute(
            f"SELECT scene_id, performer_id FROM performers_scenes WHERE scene_id IN ({ph})",
            chunk).fetchall():
            perf_map.setdefault(r["scene_id"], []).append(r["performer_id"])

    results = []
    for row in rows:
        sid = row["id"]
        results.append({
            "tag_ids": tag_map.get(sid, []),
            "performer_ids": perf_map.get(sid, []),
            "studio_id": row["studio_id"],
            "last_played_at": row["last_played_at"],
        })

    return results


# ── Aggregate cache ──────────────────────────────────────────────────────────

def _cached_aggregate(feed_conn, name, compute_fn):
    """Read-through cache for full-library aggregates, keyed on meta.agg_version
    — an integer bumped INSIDE every data-changing transaction. (The old key,
    meta.last_updated, moved on every incremental — merely WATCHING a scene
    bumps its updated_at — so the cache was structurally almost always cold and
    the recompute landed on the entry critical path.)

    Normally the caches are kept warm at write time by refresh_aggregates();
    this read path only recomputes on a genuine miss (e.g. a pre-upgrade DB).
    The write-back is best-effort and NON-BLOCKING: busy_timeout=0 so a
    concurrent writer can never stall an init_session behind the write budget,
    with an explicit rollback so a failed attempt can't leave a dangling
    transaction pinning the WAL read-mark for the spawn's lifetime."""
    version = _get_agg_version(feed_conn)
    cache_key = f"aggcache2:{name}"

    cached = feed_conn.execute(
        "SELECT value FROM meta WHERE key=?", (cache_key,)).fetchone()
    if cached:
        try:
            payload = json.loads(cached["value"])
            if payload.get("version") == version:
                return payload["data"]
        except Exception:
            pass

    data = compute_fn(feed_conn)
    try:
        feed_conn.execute("PRAGMA busy_timeout=0")
        feed_conn.execute(
            "INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)",
            (cache_key, json.dumps({"version": version, "data": data},
                                   separators=(",", ":"))))
        feed_conn.commit()
    except Exception:
        try:
            feed_conn.rollback()
        except Exception:
            pass
    finally:
        try:
            feed_conn.execute("PRAGMA busy_timeout=%d" % READ_BUSY_TIMEOUT_MS)
        except Exception:
            pass
    return data


# ── DB State (Coverage) ──────────────────────────────────────────────────────

def get_db_state(feed_conn):
    """Coverage percentages — cached per index version."""
    return _cached_aggregate(feed_conn, "db_state", _compute_db_state)


# --- original lines 2298-2304: get_precomputed ---

# ── Precomputed Values ───────────────────────────────────────────────────────

def get_precomputed(feed_conn):
    """Precomputed scoring values — cached per index version."""
    return _cached_aggregate(feed_conn, "precomputed", _compute_precomputed)


# --- original lines 2363-2506: state persistence, init_session ---

# ── State Persistence ────────────────────────────────────────────────────────

def save_state(feed_conn, key, value):
    """Save a state value (JSON-encoded) to the state table."""
    feed_conn.execute(
        "INSERT OR REPLACE INTO state (key, value) VALUES (?, ?)",
        (key, json.dumps(value, separators=(",", ":")))
    )
    feed_conn.commit()


def load_state(feed_conn, key):
    """Load a state value from the state table."""
    row = feed_conn.execute(
        "SELECT value FROM state WHERE key = ?", (key,)
    ).fetchone()
    if row:
        return json.loads(row["value"])
    return None


# ── Init Session (Batched) ───────────────────────────────────────────────────

def init_session(feed_conn, seed=None, per_page=384):
    """
    Single batched READ-ONLY operation for feed activation. Returns all data
    needed to initialize the feed in one Python spawn — including the page-0
    scoring candidates, so the frontend's first paint needs no second spawn.

    Never builds and never calls GraphQL: reconciliation is the background
    incremental's job, and a first-time build runs as a stash JOB (a build
    inside this browser-held mutation is killed by a mere page refresh, rolls
    back, and re-triggers forever). Being read-only also means no statement
    here can block behind a writer's 15s lock budget — the source of the old
    16-26s entry stalls. An empty index returns a shape-superset response
    (every field a consumer dereferences exists, zeroed) so even a stale
    cached bundle degrades to an empty feed instead of crashing.
    """
    # Per-step timings (ms) so the frontend can log where init time goes.
    timings = {}
    _clock = time.perf_counter
    _t = _clock()

    if seed is None:
        seed = int(time.time() * 1000) % 2147483647

    # O(1) via meta counts maintained at write time (this ran COUNT(*) over
    # the full index six times per entry before).
    scene_count, gallery_count = get_meta_counts(feed_conn)
    timings["counts"] = round((_clock() - _t) * 1000); _t = _clock()

    diag = {
        "source": "index",
        # Live stash counts are no longer fetched on the entry path — the
        # `verify` action reports them for diagnostics.
        "stash_scenes": -1,
        "stash_galleries": -1,
        "feed_scenes": scene_count,
        "feed_galleries": gallery_count,
        "build_ran": False,
        "stale": False,
        "page0_count": 0,
        "excluded_count": 0,
    }

    if scene_count + gallery_count == 0:
        return {
            "updated": False,
            "stale": False,
            "index_empty": True,
            "index_exists": False,
            "scene_count": 0,
            "gallery_count": 0,
            "diag": diag,
            "state": None,
            "profile_data": [],
            "precomputed": {"maxPlayCount": 0, "totalScenes": 0, "scenesPlayed": 0,
                            "totalPlayDuration": 0, "basePlayRate": 0,
                            "tagPlayRates": {}},
            "db_state": {"tagCoverage": 0, "performerCoverage": 0,
                         "ratingCoverage": 0, "studioCoverage": 0,
                         "playDataCoverage": 0,
                         "lastDetected": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())},
            "session_seed": seed,
            "page0_candidates": [],
            "timings": timings,
        }

    # Load algorithm state
    state = load_state(feed_conn, "algorithmState")
    timings["load_state"] = round((_clock() - _t) * 1000); _t = _clock()

    # Profile data
    profile_data = get_profile_data(feed_conn)
    timings["profile_data"] = round((_clock() - _t) * 1000); _t = _clock()

    # Precomputed values (warm cache — refreshed at write time)
    precomputed = get_precomputed(feed_conn)
    timings["precomputed"] = round((_clock() - _t) * 1000); _t = _clock()

    # DB state (coverage)
    db_state = get_db_state(feed_conn)
    timings["db_state"] = round((_clock() - _t) * 1000); _t = _clock()

    # Safety-net check moved to the "safety_check" action — called by the
    # frontend as a background fire-and-forget so it never blocks page-0.

    # Page-0 scoring candidates (folded in to save a Python spawn on entry).
    # Uses the frontend-supplied session seed so pages 1+ stay consistent, and
    # excludes whatever was already shown (from the loaded state).
    excluded = state.get("recentlyShown", []) if isinstance(state, dict) else []
    try:
        page0_candidates = query_candidates(feed_conn, {
            "sort": "random_%d" % seed,
            "page": 0,
            "per_page": per_page,
            "type": "all",
            "excluded_ids": excluded,
        })
    except Exception:
        page0_candidates = []
    timings["page0_candidates"] = round((_clock() - _t) * 1000); _t = _clock()

    diag["page0_count"] = len(page0_candidates)
    diag["excluded_count"] = len(excluded)

    return {
        "updated": False,
        "stale": False,
        "index_empty": False,
        "index_exists": True,
        "scene_count": scene_count,
        "gallery_count": gallery_count,
        "diag": diag,
        "state": state,
        "profile_data": profile_data,
        "precomputed": precomputed,
        "db_state": db_state,
        "session_seed": seed,
        "page0_candidates": page0_candidates,
        "timings": timings,
    }


# =====================================================================================
# B-02: the reads the ranking uses, by the app's rules (new code, not from the add-on).
# Rows of .planning/plugin/research/inv-index.md are named IX-nnn; contract = ref/BACKEND-CONTRACT.md 4.x.
# =====================================================================================

PRECOMPUTED_DEFAULTS = {"totalScenes": 0, "scenesPlayed": 0, "maxPlayCount": 1, "totalPlayDuration": 0,
                        "basePlayRate": 0}
PRECOMPUTED_MAPS = ("tagPlayRates", "performerPlayRates", "studioPlayRates",
                    "tagShares", "performerShares", "studioShares")
COVERAGE_KEYS = ("tagCoverage", "performerCoverage", "ratingCoverage", "studioCoverage", "playDataCoverage")
CANDIDATE_POOL = 384          # contract 4.2 default per_page (the app's FeedConstants.candidatePoolSize)


def _is_number(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def precomputed_shape(data):
    """The contract's Precomputed with the defaults of IX-111: missing or non-number scalars take
    their default; map values that are not numbers are dropped; helper keys are not sent."""
    data = data if isinstance(data, dict) else {}
    out = {k: (data[k] if _is_number(data.get(k)) else d) for k, d in PRECOMPUTED_DEFAULTS.items()}
    for k in PRECOMPUTED_MAPS:
        m = data.get(k)
        out[k] = {str(a): b for a, b in m.items() if _is_number(b)} if isinstance(m, dict) else {}
    return out


def db_state_shape(data):
    data = data if isinstance(data, dict) else {}
    out = {k: (data[k] if _is_number(data.get(k)) else 0) for k in COVERAGE_KEYS}
    out["lastDetected"] = data.get("lastDetected") if isinstance(data.get("lastDetected"), str) else utc_now()
    return out


def read_aggregate(feed_conn, name, compute_fn):
    """IX-081, IX-083: the stored copy at any version. With no stored copy: above
    INLINE_AGGREGATE_MAX_SCENES scenes None (the caller answers the empty value until the writer
    stores it); otherwise computed here and NOT stored (a reader never writes)."""
    stored = _stored_aggregate(feed_conn, name)
    if stored is not None:
        return stored[1]
    if get_meta_counts(feed_conn)[0] > INLINE_AGGREGATE_MAX_SCENES:
        return None
    return compute_fn(feed_conn)


def read_precomputed(feed_conn):
    """Contract 4.4 reply fields: {precomputed, version}."""
    return {"precomputed": precomputed_shape(read_aggregate(feed_conn, "precomputed", _compute_precomputed)),
            "version": _get_agg_version(feed_conn)}


def read_db_state(feed_conn):
    """Contract 4.5 (IX-084, IX-090): coverage; zero when nothing is stored on a large index."""
    return db_state_shape(read_aggregate(feed_conn, "db_state", _compute_db_state))


def aggregates_stored(feed_conn):
    """IX-085: both copies present, at any version."""
    return feed_conn.execute("SELECT COUNT(*) FROM meta WHERE key IN "
                             "('aggcache2:precomputed','aggcache2:db_state')").fetchone()[0] == 2


def profile_rows(feed_conn, limit=1000):
    """IX-068, contract 4.3: up to 1,000 most recently played scenes, newest first."""
    return get_profile_data(feed_conn, max(1, min(1000, int(limit))))


# --- status of the index (contract IndexStatus; IX-048 to IX-050, IX-198, IX-199, IX-207, IX-258 to IX-274) ---

def _int_or_none(v):
    try:
        return int(v)
    except (TypeError, ValueError):
        return None


def ranking_share(complete, indexed, total):
    """IX-198, IX-199: 1 complete; 0 under 200 items or total unknown; else min(0.95, indexed/total)."""
    if complete:
        return 1.0
    if indexed < 200 or not total or total <= 0:
        return 0.0
    return min(0.95, indexed / total)


def index_status(feed_conn):
    """The `index` block of `status` and `init_session` (contract section 10, IndexStatus), from
    meta rows only (no GraphQL). The task block (last_result) is not built here: that part of the
    contract is under revision."""
    keys = ("last_updated", "build_started_at", "build_error", "build_error_code", "plays_synced_to",
            "last_verify_at", "library_scenes", "library_galleries")
    m = {r[0]: r[1] for r in feed_conn.execute(
        "SELECT key, value FROM meta WHERE key IN (%s)" % ",".join("?" * len(keys)), keys)}
    scenes, galleries = get_meta_counts(feed_conn)
    cp = read_checkpoint(feed_conn)
    lease = lease_state(feed_conn)
    complete = m.get("last_updated") is not None
    if lease["held"]:
        phase = "building" if m.get("build_started_at") else "updating"
    elif m.get("build_error") is not None:
        phase = "paused" if cp is not None else "failed"
    elif cp is not None:
        phase = "paused"          # a build that was killed: its checkpoint waits to be resumed
    else:
        phase = "idle"
    ls, lg = _int_or_none(m.get("library_scenes")), _int_or_none(m.get("library_galleries"))
    total = ls + lg if ls is not None and lg is not None else None
    indexed = scenes + galleries
    in_build = cp is not None and phase in ("building", "paused")
    done = 0
    if in_build and cp["kind"] in ("scenes", "galleries"):
        done = cp.get(cp["kind"], 0) if isinstance(cp.get(cp["kind"], 0), int) else 0
    return {
        "exists": indexed > 0,
        "complete": complete,
        "phase": phase,
        "scenes": scenes, "galleries": galleries, "indexed": indexed,
        "total": total, "library_scenes": ls, "library_galleries": lg,
        "pass": cp["kind"] if in_build else None,
        "done": done,
        "build_started_at": m.get("build_started_at") if lease["held"] else None,
        "build_error": m.get("build_error"),
        "build_error_code": m.get("build_error_code"),
        "last_updated": m.get("last_updated"),
        "plays_synced_to": m.get("plays_synced_to"),
        "last_verify_at": m.get("last_verify_at"),
        "aggregates_stored": aggregates_stored(feed_conn),
        "ranking_share": ranking_share(complete, indexed, total),
    }


# --- candidates (IX-063 to IX-067, IX-096 to IX-103; contract 4.2) ---

_TABLE_OF = {"scene": "scenes", "gallery": "galleries"}
_START = [False, None, None, False]          # (head, order, id, done): the window's start


def _encode_cursor(obj):
    raw = json.dumps(obj, separators=(",", ":")).encode("utf-8")
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def decode_cursor(text, sort):
    """The cursor of a previous reply, or None when it is missing, unreadable or for another sort."""
    if not isinstance(text, str) or not text:
        return None
    try:
        obj = json.loads(base64.urlsafe_b64decode(text + "=" * (-len(text) % 4)).decode("utf-8"))
    except Exception:
        return None
    if (not isinstance(obj, dict) or obj.get("sort") != sort or not isinstance(obj.get("page"), int)
            or isinstance(obj.get("page"), bool)):
        return None
    for side in ("from", "to"):
        d = obj.get(side)
        if not isinstance(d, dict) or any(k not in ("scenes", "galleries") for k in d):
            return None
        for pos in d.values():
            if not (isinstance(pos, list) and len(pos) == 4 and isinstance(pos[0], bool)
                    and isinstance(pos[3], bool)
                    and all(x is None or (isinstance(x, int) and not isinstance(x, bool)) for x in pos[1:3])
                    and (pos[1] is None) == (pos[2] is None)):
                return None
    return obj


def _plan(cur, sort, page):
    """IX-101: where `page` starts per table and how many pages to skip from there."""
    if cur is None or cur["sort"] != sort or page <= 0:
        return {}, max(0, page)
    if page == cur["page"]:
        return cur["from"], 0
    if page > cur["page"]:
        return cur["to"], page - cur["page"] - 1
    return {}, page


def _shuffle_read(feed_conn, table, where, start, n, at, keys_only):
    """IX-097 to IX-099: up to n rows after `at`: the rest of the tail, then the head (one wrap)."""
    head, order, rid, done = at
    if n <= 0 or done:
        return [], list(at)
    cols = "id, shuffle_order" if keys_only else "*"
    rows = []
    pos = list(at)
    if not head:
        if order is None:
            got = feed_conn.execute("SELECT %s FROM %s WHERE %s AND shuffle_order >= ? "
                                    "ORDER BY shuffle_order, id LIMIT ?" % (cols, table, where),
                                    (start, n)).fetchall()
        else:
            got = feed_conn.execute("SELECT %s FROM %s WHERE %s AND (shuffle_order, id) > (?, ?) "
                                    "ORDER BY shuffle_order, id LIMIT ?" % (cols, table, where),
                                    (order, rid, n)).fetchall()
        rows.extend(got)
        pos = ([True, None, None, False] if len(got) < n
               else [False, got[-1]["shuffle_order"], got[-1]["id"], False])
    missing = n - len(rows)
    if missing > 0:
        if pos[1] is None:
            got = feed_conn.execute("SELECT %s FROM %s WHERE %s AND shuffle_order < ? "
                                    "ORDER BY shuffle_order, id LIMIT ?" % (cols, table, where),
                                    (start, missing)).fetchall()
        else:
            got = feed_conn.execute("SELECT %s FROM %s WHERE %s AND (shuffle_order, id) > (?, ?) AND "
                                    "shuffle_order < ? ORDER BY shuffle_order, id LIMIT ?" % (cols, table, where),
                                    (pos[1], pos[2], start, missing)).fetchall()
        rows.extend(got)
        pos = ([True, None, None, True] if len(got) < missing
               else [True, got[-1]["shuffle_order"], got[-1]["id"], False])
    return rows, pos


def _load_exclusions(feed_conn, kind, excluded):
    """IX-064, IX-102: "scene-12" / "gallery-12" keys of this kind and bare numbers (both kinds) go
    into the TEMP table excluded_ids. Returns the WHERE clause ("1 = 1" when there are none)."""
    prefix = kind + "-"
    ids = set()
    for e in excluded or ():
        if isinstance(e, bool):
            continue
        if isinstance(e, int):
            ids.add(e)
        elif isinstance(e, str) and e.startswith(prefix):
            try:
                ids.add(int(e[len(prefix):]))
            except ValueError:
                pass
    feed_conn.execute("CREATE TEMP TABLE IF NOT EXISTS excluded_ids (id INTEGER PRIMARY KEY)")
    feed_conn.execute("DELETE FROM excluded_ids")
    if not ids:
        return "1 = 1"
    for chunk in _chunked(sorted(ids)):
        feed_conn.executemany("INSERT OR IGNORE INTO excluded_ids VALUES (?)", [(i,) for i in chunk])
    return "%s.id NOT IN (SELECT id FROM excluded_ids)" % _TABLE_OF[kind]


def _order_sql(sort, table):
    """IX-065. m6: every order but RANDOM() ends with the id, so ties (equal created_at, rating, ...) have one fixed
    order and OFFSET pages never repeat or skip a row."""
    if sort in ("date", "created_at"):
        return "ORDER BY created_at DESC, id DESC"
    if sort == "updated_at":
        return "ORDER BY updated_at DESC, id DESC"
    if sort == "rating":
        return "ORDER BY rating DESC NULLS LAST, id DESC"
    if sort == "play_count" and table == "scenes":
        return "ORDER BY play_count DESC, id DESC"
    if sort == "title":
        return "ORDER BY title ASC, id ASC"
    if sort == "random":
        return "ORDER BY RANDOM()"
    return "ORDER BY created_at DESC, id DESC"


def _candidate_rows(feed_conn, kind, rows):
    """IX-067: enrich in chunks of 500 (performers and tags LEFT JOINed, ordered by item then id;
    unknown names become ""), shaped as the contract's Candidate."""
    col = "scene_id" if kind == "scene" else "gallery_id"
    perf_join = "performers_scenes" if kind == "scene" else "performers_galleries"
    tag_join = "scenes_tags" if kind == "scene" else "galleries_tags"
    items = [dict(r) for r in rows]
    ids = [it["id"] for it in items]
    perfs, tags, studios = {}, {}, {}
    for chunk in _chunked(ids):
        ph = ",".join("?" * len(chunk))
        for r in feed_conn.execute("SELECT j.%s, j.performer_id, p.name FROM %s j LEFT JOIN performers p "
                                   "ON p.id = j.performer_id WHERE j.%s IN (%s) ORDER BY j.%s, j.performer_id"
                                   % (col, perf_join, col, ph, col), chunk):
            perfs.setdefault(r[0], []).append((r[1], r[2] or ""))
        for r in feed_conn.execute("SELECT j.%s, j.tag_id, t.name FROM %s j LEFT JOIN tags t "
                                   "ON t.id = j.tag_id WHERE j.%s IN (%s) ORDER BY j.%s, j.tag_id"
                                   % (col, tag_join, col, ph, col), chunk):
            tags.setdefault(r[0], []).append((r[1], r[2] or ""))
    sids = sorted({it["studio_id"] for it in items if it.get("studio_id") is not None})
    for chunk in _chunked(sids):
        ph = ",".join("?" * len(chunk))
        for r in feed_conn.execute("SELECT id, name FROM studios WHERE id IN (%s)" % ph, chunk):
            studios[r[0]] = r[1]
    out = []
    for it in items:
        p = perfs.get(it["id"], [])
        t = tags.get(it["id"], [])
        scene = kind == "scene"
        out.append({
            "type": kind, "id": it["id"], "title": it.get("title"),
            "studio_id": it.get("studio_id"), "studio_name": studios.get(it.get("studio_id")),
            "rating": it.get("rating"),
            "play_count": (it.get("play_count") or 0) if scene else 0,
            "last_played_at": it.get("last_played_at") if scene else None,
            "created_at": it.get("created_at"),
            "duration": (it.get("duration") or 0) if scene else 0,
            "image_count": None if scene else (it.get("image_count") or 0),
            "performer_ids": [x[0] for x in p], "performer_names": [x[1] for x in p],
            "tag_ids": [x[0] for x in t], "tag_names": [x[1] for x in t],
        })
    return out


def candidates_page(feed_conn, sort, item_type="all", per_page=CANDIDATE_POOL, page=0, cursor=None,
                    excluded=None):
    """Contract 4.2: one page of candidates, scenes then galleries, up to per_page rows per type.
    `random_<seed>`: the shuffle window with a keyset cursor carried by the browser (IX-096 to
    IX-103; the new cursor holds both tables' positions, IX-103); other sorts: LIMIT/OFFSET with
    page counting from 0 (IX-065). Returns {items, cursor, wrapped}."""
    kinds = [k for k, want in (("scene", ("all", "scenes")), ("gallery", ("all", "galleries")))
             if item_type in want]
    items = []
    wrapped = {"scenes": False, "galleries": False}
    if not sort.startswith("random_"):
        for kind in kinds:
            table = _TABLE_OF[kind]
            where = _load_exclusions(feed_conn, kind, excluded)
            rows = feed_conn.execute("SELECT * FROM %s WHERE %s %s LIMIT ? OFFSET ?"
                                     % (table, where, _order_sql(sort, table)),
                                     (per_page, page * per_page)).fetchall()
            items.extend(_candidate_rows(feed_conn, kind, rows))
        return {"items": items, "cursor": None, "wrapped": wrapped}
    try:
        seed = int(sort[len("random_"):])
    except ValueError:
        seed = 42                                      # IX-096
    start = seed % (1 << 31)
    cur = decode_cursor(cursor, sort)
    base, skip = _plan(cur, sort, page)
    new_from = {k: list(v) for k, v in base.items()}
    new_to = {k: list(v) for k, v in base.items()}
    for kind in kinds:
        table = _TABLE_OF[kind]
        where = _load_exclusions(feed_conn, kind, excluded)
        pos = list(base.get(table, _START))
        for _ in range(skip):
            if pos[3]:
                break
            pos = _shuffle_read(feed_conn, table, where, start, per_page, pos, True)[1]
        new_from[table] = pos
        rows, end = _shuffle_read(feed_conn, table, where, start, per_page, pos, False)
        new_to[table] = end
        wrapped[table] = bool(end[3])
        items.extend(_candidate_rows(feed_conn, kind, rows))
    out_cursor = _encode_cursor({"sort": sort, "page": page, "from": new_from, "to": new_to})
    return {"items": items, "cursor": out_cursor, "wrapped": wrapped}


def init_session_reads(feed_conn, seed=None, per_page=CANDIDATE_POOL, excluded=None):
    """Contract 4.1, the index part: index status, profile rows, precomputed, db_state and the first
    page of candidates (sort random_<seed>, page 0, excluding `excluded`). Read-only, no GraphQL.
    The caller adds `docs`, `store_epoch` and timings["docs"] from the user store (piece B-03)."""
    timings = {}
    clock = time.perf_counter
    t = clock()
    if seed is None:
        seed = int(time.time() * 1000) % 2147483647
    index = index_status(feed_conn)
    timings["counts"] = round((clock() - t) * 1000)
    t = clock()
    if not index["exists"]:
        timings.update(profile_rows=0, precomputed=0, db_state=0, candidates=0)
        return {"index": index, "session_seed": seed, "profile_rows": [],
                "precomputed": precomputed_shape({}), "db_state": db_state_shape({}),
                "candidates": [], "cursor": None, "timings": timings}
    prof = profile_rows(feed_conn)
    timings["profile_rows"] = round((clock() - t) * 1000)
    t = clock()
    pre = read_precomputed(feed_conn)["precomputed"]
    timings["precomputed"] = round((clock() - t) * 1000)
    t = clock()
    dbs = read_db_state(feed_conn)
    timings["db_state"] = round((clock() - t) * 1000)
    t = clock()
    page = candidates_page(feed_conn, "random_%d" % seed, "all", per_page, 0, None, excluded)
    timings["candidates"] = round((clock() - t) * 1000)
    return {"index": index, "session_seed": seed, "profile_rows": prof, "precomputed": pre,
            "db_state": dbs, "candidates": page["items"], "cursor": page["cursor"], "timings": timings}
