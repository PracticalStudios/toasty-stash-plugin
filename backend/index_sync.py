"""
Toasty Stash plugin backend: index_sync

Index sync: delta aggregate maintenance, the safety-net check, incremental update, staleness check, prune, deep verify and the upsert helper.

Moved from the Stash Feed add-on backend (feed-backend.py); lines per chunk:
  - original lines 529-974: delta maintenance + safety net
  - original lines 1410-1808: incremental, is_stale, prune, deep verify, _upsert_items
Moved, not rewritten. See backend/MOVED.md for every deliberate difference.
"""

import json
import sqlite3
import sys
import time
from index_build import (
    CHECK_BATCH,
    GALLERY_INSERT_SQL,
    GQL_GALLERIES_CHANGED,
    GQL_SCENE_PLAYS,
    GQL_SCENES_CHANGED,
    INCREMENTAL_COOLDOWN_S,
    INDEX_PAGE_SIZE,
    MAX_PAGES,
    MAX_SQL_VARS,
    PLAYS_PAGE_SIZE,
    READ_BUSY_TIMEOUT_MS,
    SCENE_INSERT_SQL,
    VERIFY_COOLDOWN_S,
    LeaseHeld,
    LeaseLost,
    _aggregates_move,
    _bump_agg_version,
    _chunked,
    _id_of,
    claim_lease,
    delete_items,
    feed_utc,
    get_meta,
    get_meta_counts,
    gql_step,
    is_complete,
    is_lock_error,
    leased_write,
    map_page,
    new_owner,
    newest_play,
    release_lease,
    server_time_text,
    sweep_names,
    truncate_wal,
    utc_now,
    write_page,
    _compute_db_state,
    _compute_precomputed,
    _get_agg_version,
    _iter_keyset,
    _process_gallery,
    _process_scene,
    _upsert_lookups,
    _with_preserved_shuffle,
    _write_meta_counts,
    gql_fetch_changed_galleries,
    gql_fetch_changed_scenes,
    gql_get_counts,
    max_updated_at,
    open_feed_db,
    parse_ts,
    refresh_aggregates,
)
from index_read import (
    _cached_aggregate,
)


# --- original lines 529-974: delta maintenance + safety net ---

# ── Delta Aggregate Maintenance ──────────────────────────────────────────────


def _read_items_state(conn, scene_ids, gallery_ids):
    """Read the current state of items for delta computation (before a write).

    Returns a dict keyed by ("scene", id) or ("gallery", id) with fields:
      play_count, duration, rating, studio_id, tag_ids, performer_ids.
    Missing rows (new inserts) simply won't appear in the dict."""
    items = {}
    for chunk in _chunked(scene_ids):
        ph = ",".join("?" * len(chunk))
        for r in conn.execute(
                f"SELECT id, play_count, duration, rating, studio_id, last_played_at "
                f"FROM scenes WHERE id IN ({ph})", chunk).fetchall():
            items[("scene", r["id"])] = {
                "play_count": r["play_count"] or 0,
                "duration": r["duration"] or 0,
                "rating": r["rating"],
                "studio_id": r["studio_id"],
                "last_played_at": r["last_played_at"],
                "tag_ids": [],
                "performer_ids": [],
            }
        for r in conn.execute(
                f"SELECT scene_id, tag_id FROM scenes_tags WHERE scene_id IN ({ph})",
                chunk).fetchall():
            key = ("scene", r["scene_id"])
            if key in items:
                items[key]["tag_ids"].append(r["tag_id"])
        for r in conn.execute(
                f"SELECT scene_id, performer_id FROM performers_scenes WHERE scene_id IN ({ph})",
                chunk).fetchall():
            key = ("scene", r["scene_id"])
            if key in items:
                items[key]["performer_ids"].append(r["performer_id"])
    for chunk in _chunked(gallery_ids):
        ph = ",".join("?" * len(chunk))
        for r in conn.execute(
                f"SELECT id, rating, studio_id FROM galleries WHERE id IN ({ph})",
                chunk).fetchall():
            items[("gallery", r["id"])] = {
                "play_count": 0, "duration": 0,
                "rating": r["rating"],
                "studio_id": r["studio_id"],
                "last_played_at": None,
                "tag_ids": [],
                "performer_ids": [],
            }
        for r in conn.execute(
                f"SELECT gallery_id, tag_id FROM galleries_tags WHERE gallery_id IN ({ph})",
                chunk).fetchall():
            key = ("gallery", r["gallery_id"])
            if key in items:
                items[key]["tag_ids"].append(r["tag_id"])
        for r in conn.execute(
                f"SELECT gallery_id, performer_id FROM performers_galleries WHERE gallery_id IN ({ph})",
                chunk).fetchall():
            key = ("gallery", r["gallery_id"])
            if key in items:
                items[key]["performer_ids"].append(r["performer_id"])
    return items


def _build_new_item_state(scene_rows, scene_tag_rows, perf_scene_rows,
                          gallery_rows, gallery_tag_rows, perf_gallery_rows):
    """Build a dict of new item states (after the write) from processed rows.

    Same shape as _read_items_state output, keyed by ("scene", id) /
    ("gallery", id). scene_rows/gallery_rows are the tuples produced by
    _process_scene/_process_gallery (before shuffle_order is appended)."""
    items = {}
    for row in scene_rows:
        # row = (id, title, studio_id, rating, play_count, last_played_at,
        #        created_at, updated_at, duration, folder_path, has_markers, organized)
        sid = row[0]
        items[("scene", sid)] = {
            "play_count": row[4] or 0,
            "duration": row[8] or 0,
            "rating": row[3],
            "studio_id": row[2],
            "last_played_at": row[5],
            "tag_ids": [],
            "performer_ids": [],
        }
    for scene_id, tag_id in scene_tag_rows:
        key = ("scene", scene_id)
        if key in items:
            items[key]["tag_ids"].append(tag_id)
    for performer_id, scene_id in perf_scene_rows:
        key = ("scene", scene_id)
        if key in items:
            items[key]["performer_ids"].append(performer_id)
    for row in gallery_rows:
        # row = (id, title, studio_id, rating, image_count,
        #        created_at, updated_at, folder_path, organized)
        gid = row[0]
        items[("gallery", gid)] = {
            "play_count": 0, "duration": 0,
            "rating": row[3],
            "studio_id": row[2],
            "last_played_at": None,
            "tag_ids": [],
            "performer_ids": [],
        }
    for gid, tag_id in gallery_tag_rows:
        key = ("gallery", gid)
        if key in items:
            items[key]["tag_ids"].append(tag_id)
    for performer_id, gid in perf_gallery_rows:
        key = ("gallery", gid)
        if key in items:
            items[key]["performer_ids"].append(performer_id)
    return items


def _apply_aggregate_deltas(conn, old_items, new_items):
    """Apply delta updates to the cached aggregate caches instead of a full
    recompute. `old_items` and `new_items` are dicts keyed by (type, id)
    from _read_items_state / _build_new_item_state.

    Falls back to full refresh_aggregates on: missing caches, missing
    tagPlayCounts (old format), or corruption.

    B-02: the delta path below is no longer used. The writer recomputes the stale copies instead
    (the app's rule IX-081/IX-086; contract 9.1 leaves the choice to B-02): the deltas kept only
    tag rates, so they would drop the performer and studio rates and the shares (D231) from the copy."""
    if old_items is not None or new_items is not None:
        refresh_aggregates(conn)
        return
    version = _get_agg_version(conn)

    # Load current cached values.
    cached_pre_row = conn.execute(
        "SELECT value FROM meta WHERE key='aggcache2:precomputed'").fetchone()
    cached_db_row = conn.execute(
        "SELECT value FROM meta WHERE key='aggcache2:db_state'").fetchone()
    if not cached_pre_row or not cached_db_row:
        refresh_aggregates(conn)
        return

    try:
        pre_payload = json.loads(cached_pre_row["value"])
        db_payload = json.loads(cached_db_row["value"])
        pre = pre_payload["data"]
        db = db_payload["data"]
    except Exception:
        refresh_aggregates(conn)
        return

    # Require the new tagPlayCounts format; old-format caches (just rates)
    # trigger a full recompute that self-migrates to the new format.
    if "tagPlayCounts" not in pre:
        refresh_aggregates(conn)
        return

    total_scenes = pre["totalScenes"]
    scenes_played = pre["scenesPlayed"]
    max_play_count = pre["maxPlayCount"]
    total_play_duration = pre["totalPlayDuration"]
    tag_counts = pre["tagPlayCounts"]  # {str(tag_id): {"total": N, "played": N}}

    # db_state underlying counts (stored alongside ratios for delta math).
    ds_total = db.get("_totalScenes", max(total_scenes, 1))
    ds_tagged = db.get("_taggedScenes", 0)
    ds_performer = db.get("_performerScenes", 0)
    ds_rated = db.get("_ratedScenes", 0)
    ds_studio = db.get("_studioScenes", 0)
    ds_played = db.get("_playedScenes", 0)

    max_stale = False

    # Collect all keys touched.
    all_keys = set(old_items.keys()) | set(new_items.keys())

    for key in all_keys:
        old = old_items.get(key)
        new = new_items.get(key)
        is_scene = key[0] == "scene"

        if not is_scene:
            # Galleries don't affect scoring aggregates beyond coverage.
            # db_state only counts scenes, so gallery deltas are skipped.
            continue

        old_pc = old["play_count"] if old else 0
        new_pc = new["play_count"] if new else 0
        old_dur = old["duration"] if old else 0
        new_dur = new["duration"] if new else 0
        old_played = old_pc > 0 if old else False
        new_played = new_pc > 0 if new else False
        old_tags = set(old["tag_ids"]) if old else set()
        new_tags = set(new["tag_ids"]) if new else set()
        old_perfs = set(old["performer_ids"]) if old else set()
        new_perfs = set(new["performer_ids"]) if new else set()

        # --- totalScenes / ds_total ---
        if old is None and new is not None:
            # New insert
            total_scenes += 1
            ds_total += 1
        elif old is not None and new is None:
            # Delete
            total_scenes -= 1
            ds_total -= 1

        # --- scenesPlayed / ds_played ---
        if new_played and not old_played:
            scenes_played += 1
            ds_played += 1
        elif old_played and not new_played:
            scenes_played -= 1
            ds_played -= 1

        # --- totalPlayDuration ---
        if new_played:
            total_play_duration += new_dur
        if old_played:
            total_play_duration -= old_dur

        # --- maxPlayCount ---
        if new and new_pc > max_play_count:
            max_play_count = new_pc
        if old and old_pc >= max_play_count and (new is None or new_pc < old_pc):
            max_stale = True

        # --- tagPlayCounts ---
        # Tags lost by this item
        for tid in (old_tags - new_tags):
            tk = str(tid)
            tc = tag_counts.get(tk)
            if tc:
                tc["total"] -= 1
                if old_played:
                    tc["played"] -= 1
                if tc["total"] <= 0:
                    del tag_counts[tk]
        # Tags gained by this item
        for tid in (new_tags - old_tags):
            tk = str(tid)
            tc = tag_counts.get(tk)
            if tc is None:
                tc = tag_counts[tk] = {"total": 0, "played": 0}
            tc["total"] += 1
            if new_played:
                tc["played"] += 1
        # Tags kept: played status may have changed
        for tid in (old_tags & new_tags):
            tk = str(tid)
            tc = tag_counts.get(tk)
            if tc is None:
                tc = tag_counts[tk] = {"total": 0, "played": 0}
            if new_played and not old_played:
                tc["played"] += 1
            elif old_played and not new_played:
                tc["played"] -= 1

        # --- db_state coverage counters ---
        old_has_tags = bool(old_tags)
        new_has_tags = bool(new_tags)
        if new_has_tags and not old_has_tags:
            ds_tagged += 1
        elif old_has_tags and not new_has_tags:
            ds_tagged -= 1

        old_has_perfs = bool(old_perfs)
        new_has_perfs = bool(new_perfs)
        if new_has_perfs and not old_has_perfs:
            ds_performer += 1
        elif old_has_perfs and not new_has_perfs:
            ds_performer -= 1

        old_has_rating = old["rating"] is not None if old else False
        new_has_rating = new["rating"] is not None if new else False
        if new_has_rating and not old_has_rating:
            ds_rated += 1
        elif old_has_rating and not new_has_rating:
            ds_rated -= 1

        old_has_studio = old["studio_id"] is not None if old else False
        new_has_studio = new["studio_id"] is not None if new else False
        if new_has_studio and not old_has_studio:
            ds_studio += 1
        elif old_has_studio and not new_has_studio:
            ds_studio -= 1

    # --- maxPlayCount stale: single fast query ---
    if max_stale:
        row = conn.execute("SELECT MAX(play_count) FROM scenes").fetchone()
        max_play_count = (row[0] or 1) if row else 1

    # --- Compute derived values ---
    safe_total = max(total_scenes, 1)
    base_play_rate = scenes_played / safe_total

    # Build tagPlayRates from counts
    tag_play_rates = {}
    for tk, tc in tag_counts.items():
        if tc["total"] > 0:
            tag_rate = tc["played"] / tc["total"]
            tag_play_rates[tk] = tag_rate / max(base_play_rate, 0.001)

    new_pre = {
        "maxPlayCount": max(max_play_count, 1),
        "totalScenes": total_scenes,
        "scenesPlayed": scenes_played,
        "totalPlayDuration": total_play_duration,
        "basePlayRate": base_play_rate,
        "tagPlayRates": tag_play_rates,
        "tagPlayCounts": tag_counts,
    }

    new_db = {
        "tagCoverage": ds_tagged / safe_total,
        "performerCoverage": ds_performer / safe_total,
        "ratingCoverage": ds_rated / safe_total,
        "studioCoverage": ds_studio / safe_total,
        "playDataCoverage": ds_played / safe_total,
        "lastDetected": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        # Store underlying counts so future deltas don't need to re-derive them.
        "_totalScenes": ds_total,
        "_taggedScenes": ds_tagged,
        "_performerScenes": ds_performer,
        "_ratedScenes": ds_rated,
        "_studioScenes": ds_studio,
        "_playedScenes": ds_played,
    }

    # Write back.
    try:
        for name, data in (("db_state", new_db), ("precomputed", new_pre)):
            conn.execute(
                "INSERT OR REPLACE INTO meta VALUES (?,?)",
                (f"aggcache2:{name}",
                 json.dumps({"version": version, "data": data},
                            separators=(",", ":"))))
        conn.commit()
    except Exception:
        try:
            conn.rollback()
        except Exception:
            pass


# ── Safety-net: periodic full-recompute check ────────────────────────────────

_SAFETY_NET_INTERVAL = 50  # revalidate every N sessions


def _safety_net_check(feed_conn):
    """Every _SAFETY_NET_INTERVAL sessions, run a full recompute and compare
    against the delta-maintained caches. Overwrites on divergence, logs a
    warning. Called from init_session (read path)."""
    counter_row = feed_conn.execute(
        "SELECT value FROM meta WHERE key='safety_net_counter'").fetchone()
    counter = 0
    try:
        counter = int(counter_row[0]) if counter_row else 0
    except (TypeError, ValueError):
        pass

    counter += 1
    if counter < _SAFETY_NET_INTERVAL:
        # Increment counter — best-effort, non-blocking (same pattern as
        # _cached_aggregate's write-back).
        try:
            feed_conn.execute("PRAGMA busy_timeout=0")
            feed_conn.execute(
                "INSERT OR REPLACE INTO meta VALUES ('safety_net_counter', ?)",
                (str(counter),))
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
        return

    # Time to verify.
    try:
        cached_pre = _cached_aggregate(feed_conn, "precomputed", _compute_precomputed)
        cached_db = _cached_aggregate(feed_conn, "db_state", _compute_db_state)
        fresh_pre = _compute_precomputed(feed_conn)
        fresh_db = _compute_db_state(feed_conn)

        diverged = False
        for key in ("totalScenes", "scenesPlayed", "maxPlayCount"):
            if cached_pre.get(key) != fresh_pre.get(key):
                diverged = True
                break
        if not diverged:
            if abs(cached_pre.get("basePlayRate", 0) - fresh_pre.get("basePlayRate", 0)) > 0.001:
                diverged = True
        if not diverged:
            for key in ("tagCoverage", "performerCoverage", "ratingCoverage",
                        "studioCoverage", "playDataCoverage"):
                if abs(cached_db.get(key, 0) - fresh_db.get(key, 0)) > 0.01:
                    diverged = True
                    break

        if diverged:
            sys.stderr.write("\x01w\x02[toasty] safety-net: delta caches diverged, overwriting with full recompute\n")
            sys.stderr.flush()
            # Overwrite with the fresh values (write-back, non-blocking).
            version = _get_agg_version(feed_conn)
            try:
                feed_conn.execute("PRAGMA busy_timeout=0")
                for name, data in (("db_state", fresh_db), ("precomputed", fresh_pre)):
                    feed_conn.execute(
                        "INSERT OR REPLACE INTO meta VALUES (?,?)",
                        (f"aggcache2:{name}",
                         json.dumps({"version": version, "data": data},
                                    separators=(",", ":"))))
                feed_conn.execute(
                    "INSERT OR REPLACE INTO meta VALUES ('safety_net_counter', '0')")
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
        else:
            # Reset counter.
            try:
                feed_conn.execute("PRAGMA busy_timeout=0")
                feed_conn.execute(
                    "INSERT OR REPLACE INTO meta VALUES ('safety_net_counter', '0')")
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
    except Exception:
        # Safety net must never break the read path.
        pass


# --- original lines 1410-1808: incremental, is_stale, prune, deep verify, _upsert_items ---

def incremental_update(gql_client, feed_conn, reopen_path=None):
    """Reconcile only items changed since the last build (new + edited), via
    stash's updated_at filter. Short, lock-light write — won't block the feed.
    Deletions are NOT handled here (the display fetch detects missing IDs and
    reports them to the `prune` action, which reclaims dead rows after
    server-side verification).

    No baseline timestamp → returns needs_build WITHOUT building inline: this
    path rides a browser-held mutation that a page refresh kills mid-build
    (the source of the old infinite rebuild loop); the frontend routes
    needs_build to the disconnect-proof build job.

    When `reopen_path` is given, the sqlite handle is RELEASED during the
    GraphQL fetch (an open handle blocks file-level recovery — os.remove /
    rename — on Windows for the duration of a slow fetch) and reopened for
    the short write phase."""
    row = feed_conn.execute("SELECT value FROM meta WHERE key='last_updated'").fetchone()
    since = row["value"] if row else None
    if not since:
        return {"mode": "skipped", "needs_build": True, "scenes": 0, "galleries": 0}

    if reopen_path:
        feed_conn.close()

    # ── Phase 1: fetch + process (no db handle held) ──
    scenes = gql_fetch_changed_scenes(gql_client, since)
    galleries = gql_fetch_changed_galleries(gql_client, since)
    if not scenes and not galleries:
        return {"mode": "incremental", "scenes": 0, "galleries": 0}

    if reopen_path:
        feed_conn = open_feed_db(reopen_path, write=True)

    all_performers, all_studios, all_tags = {}, {}, {}
    scene_rows, scene_ids, scene_tag_rows, perf_scene_rows = [], [], [], []
    for s in scenes:
        sid, srow, tag_rows, perf_rows = _process_scene(s, all_performers, all_studios, all_tags)
        scene_rows.append(srow); scene_ids.append(sid)
        scene_tag_rows.extend(tag_rows); perf_scene_rows.extend(perf_rows)

    gallery_rows, gallery_ids, gallery_tag_rows, perf_gallery_rows = [], [], [], []
    for g in galleries:
        gid, grow, tag_rows, perf_rows = _process_gallery(g, all_performers, all_studios, all_tags)
        gallery_rows.append(grow); gallery_ids.append(gid)
        gallery_tag_rows.extend(tag_rows); perf_gallery_rows.extend(perf_rows)

    # Advance the cursor to the max updated_at actually ingested (stash's own
    # clock). If nothing parses, keep the previous cursor rather than guessing
    # from wall-clock — worst case is a redundant (idempotent) re-fetch.
    prev_epoch = parse_ts(since)
    cursor_ts = max_updated_at(scenes + galleries, fallback_epoch=prev_epoch)

    # Read the BEFORE state of touched rows for delta aggregate maintenance.
    # Must happen before the write phase wipes existing rows.
    old_items = _read_items_state(feed_conn, scene_ids, gallery_ids)

    # ── Phase 2: short atomic write ──
    cur = feed_conn.cursor()
    cur.execute("BEGIN")
    try:
        if scene_ids:
            # Read existing shuffle_order BEFORE the INSERT OR REPLACE wipes it, so
            # edited rows keep their feed position (only new ids get a random one).
            # Chunked — a >999-id delta would exceed older SQLite's parameter cap.
            existing = {}
            for chunk in _chunked(scene_ids):
                ph = ",".join("?" * len(chunk))
                for row in cur.execute(
                        f"SELECT id, shuffle_order FROM scenes WHERE id IN ({ph})", chunk).fetchall():
                    existing[row[0]] = row[1]
                cur.execute(f"DELETE FROM scenes_tags WHERE scene_id IN ({ph})", chunk)
                cur.execute(f"DELETE FROM performers_scenes WHERE scene_id IN ({ph})", chunk)
            cur.executemany(SCENE_INSERT_SQL, _with_preserved_shuffle(scene_rows, existing))
            cur.executemany("INSERT OR IGNORE INTO scenes_tags VALUES (?,?)", scene_tag_rows)
            cur.executemany("INSERT OR IGNORE INTO performers_scenes VALUES (?,?)", perf_scene_rows)
        if gallery_ids:
            existing_g = {}
            for chunk in _chunked(gallery_ids):
                ph = ",".join("?" * len(chunk))
                for row in cur.execute(
                        f"SELECT id, shuffle_order FROM galleries WHERE id IN ({ph})", chunk).fetchall():
                    existing_g[row[0]] = row[1]
                cur.execute(f"DELETE FROM galleries_tags WHERE gallery_id IN ({ph})", chunk)
                cur.execute(f"DELETE FROM performers_galleries WHERE gallery_id IN ({ph})", chunk)
            cur.executemany(GALLERY_INSERT_SQL, _with_preserved_shuffle(gallery_rows, existing_g))
            cur.executemany("INSERT OR IGNORE INTO galleries_tags VALUES (?,?)", gallery_tag_rows)
            cur.executemany("INSERT OR IGNORE INTO performers_galleries VALUES (?,?)", perf_gallery_rows)

        # Upsert (not IGNORE): a renamed performer/studio/tag must propagate —
        # full rebuilds are catastrophic-only now, so nothing else refreshes
        # lookup names.
        _upsert_lookups(cur, all_performers, all_studios, all_tags)

        cur.execute("INSERT OR REPLACE INTO meta VALUES ('last_updated', ?)", (cursor_ts,))
        _write_meta_counts(cur)
        _bump_agg_version(cur)
        feed_conn.commit()
    except Exception:
        feed_conn.rollback()
        raise

    # Delta-maintain the aggregate caches instead of a full recompute — the
    # old_items (before the write) and new_items (the write payload) give us
    # the exact changes; no need to rescan the whole library.
    new_items = _build_new_item_state(
        scene_rows, scene_tag_rows, perf_scene_rows,
        gallery_rows, gallery_tag_rows, perf_gallery_rows)
    _apply_aggregate_deltas(feed_conn, old_items, new_items)

    try:
        feed_conn.execute("PRAGMA wal_checkpoint(PASSIVE)")
    except Exception:
        pass

    if reopen_path:
        feed_conn.close()

    return {"mode": "incremental", "scenes": len(scene_ids), "galleries": len(gallery_ids)}


def is_stale(gql_client, feed_conn, counts=None):
    """Staleness check: is stash AHEAD of the index (new content to index)?

    DIRECTIONAL — only ADDITIONS make the index stale. Deletions are self-healing
    (the display fetch skips missing IDs), so stash having FEWER items than the
    index is not stale and must not trigger work. Reconciliation is now a cheap
    incremental update, so the tolerance is small (a handful) rather than 0.1%.

    Pass `counts` to reuse an already-fetched (scenes, galleries) pair."""
    try:
        if counts is None:
            stash_scenes, stash_galleries = gql_get_counts(gql_client)
        else:
            stash_scenes, stash_galleries = counts

        # Couldn't determine live counts → don't trigger work.
        if stash_scenes is None or stash_scenes < 0:
            return False

        feed_scene_count = feed_conn.execute("SELECT COUNT(*) FROM scenes").fetchone()[0]
        feed_gallery_count = feed_conn.execute("SELECT COUNT(*) FROM galleries").fetchone()[0]

        # Only stash > feed (additions) counts, with a small floor to batch churn.
        return ((stash_scenes - feed_scene_count) > 3 or
                (stash_galleries - feed_gallery_count) > 3)
    except Exception:
        return False


# ── Prune (verified deletion reclaim) ────────────────────────────────────────

def _coerce_int_ids(ids):
    """Coerce to unique ints, order-preserving; drops garbage silently."""
    seen = set()
    out = []
    for i in ids or []:
        try:
            n = int(i)
        except (TypeError, ValueError):
            continue
        if n not in seen:
            seen.add(n)
            out.append(n)
    return out


def _verify_absent(gql_client, field, ids):
    """Return the subset of `ids` that stash POSITIVELY reports absent.

    Verification is mandatory before pruning: a wrongly deleted live row is
    unrecoverable (the incremental only refetches updated_at > cursor, so it
    would never come back). findScene/findGallery return null WITHOUT an error
    for a missing id (SceneStore.Find maps ErrNoRows -> nil, nil), so an
    aliased batch gives per-id existence in one round trip. Any transport
    failure or GraphQL error retains the whole chunk — the failure direction
    is always 'keep'."""
    absent = []
    for chunk in _chunked(ids, 100):
        aliases = " ".join(
            'i%d: %s(id: "%d") { id }' % (n, field, i) for n, i in enumerate(chunk))
        try:
            payload = gql_client("query { %s }" % aliases, with_errors=True)
        except Exception:
            continue  # network failure — retain everything in this chunk
        if not isinstance(payload, dict) or payload.get("errors"):
            continue  # partial failure — trust nothing in this chunk
        data = payload.get("data") or {}
        for n, i in enumerate(chunk):
            if data.get("i%d" % n) is None:
                absent.append(i)
    return absent


def prune_items(gql_client, feed_conn, scene_ids, gallery_ids):
    """Delete index rows for items confirmed ABSENT from stash.

    Replaces the old deletion path (a full rebuild — heaviest possible
    operation, re-randomized the whole feed order) with a short transaction
    over exactly the reported ids. Does NOT touch meta.last_updated (the
    incremental fetch cursor is unrelated to deletions); bumps agg_version in
    the delete transaction and refreshes the aggregate caches after."""
    scene_ids = _coerce_int_ids(scene_ids)
    gallery_ids = _coerce_int_ids(gallery_ids)

    dead_scenes = _verify_absent(gql_client, "findScene", scene_ids)
    dead_galleries = _verify_absent(gql_client, "findGallery", gallery_ids)

    deleted = len(dead_scenes) + len(dead_galleries)
    retained = (len(scene_ids) - len(dead_scenes)) + (len(gallery_ids) - len(dead_galleries))
    if deleted == 0:
        return {"deleted": 0, "retained": retained}

    # Read BEFORE state of items being deleted for delta aggregate maintenance.
    old_items = _read_items_state(feed_conn, dead_scenes, dead_galleries)

    cur = feed_conn.cursor()
    cur.execute("BEGIN")
    try:
        for chunk in _chunked(dead_scenes):
            ph = ",".join("?" * len(chunk))
            cur.execute(f"DELETE FROM scenes WHERE id IN ({ph})", chunk)
            cur.execute(f"DELETE FROM scenes_tags WHERE scene_id IN ({ph})", chunk)
            cur.execute(f"DELETE FROM performers_scenes WHERE scene_id IN ({ph})", chunk)
        for chunk in _chunked(dead_galleries):
            ph = ",".join("?" * len(chunk))
            cur.execute(f"DELETE FROM galleries WHERE id IN ({ph})", chunk)
            cur.execute(f"DELETE FROM galleries_tags WHERE gallery_id IN ({ph})", chunk)
            cur.execute(f"DELETE FROM performers_galleries WHERE gallery_id IN ({ph})", chunk)
        _write_meta_counts(cur)
        _bump_agg_version(cur)
        feed_conn.commit()
    except Exception:
        feed_conn.rollback()
        raise

    # Deleted items have no new state — empty dict means "removed."
    _apply_aggregate_deltas(feed_conn, old_items, {})
    return {"deleted": deleted, "retained": retained}


# ── Deep verify (set-diff repair job) ────────────────────────────────────────

GQL_SCENE_IDS_PAGE = """
query FeedSceneIds($filter: FindFilterType!, $scene_filter: SceneFilterType) {
  findScenes(filter: $filter, scene_filter: $scene_filter) { scenes { id } }
}
"""

GQL_GALLERY_IDS_PAGE = """
query FeedGalleryIds($filter: FindFilterType!, $gallery_filter: GalleryFilterType) {
  findGalleries(filter: $filter, gallery_filter: $gallery_filter) { galleries { id } }
}
"""

# Full field selections for aliased per-id fetches (tolerant of per-id
# absence, unlike findScenes(scene_ids:) which errors on ANY missing id).
_SCENE_FIELDS = ("id title rating100 play_count last_played_at created_at "
                 "updated_at organized studio { id name } tags { id name } "
                 "performers { id name } scene_markers { id } "
                 "files { ... on VideoFile { duration path } }")
_GALLERY_FIELDS = ("id title rating100 created_at updated_at organized "
                   "image_count studio { id name } tags { id name } "
                   "performers { id name } folder { path }")


def _fetch_items_by_ids(gql_client, field, fields, ids):
    """Fetch full items by id via aliased single-finds (null for a vanished
    id instead of an all-or-nothing error). Returns raw GraphQL items."""
    items = []
    for chunk in _chunked(ids, 50):
        aliases = " ".join(
            'i%d: %s(id: "%d") { %s }' % (n, field, i, fields)
            for n, i in enumerate(chunk))
        try:
            data = gql_client("query { %s }" % aliases) or {}
        except Exception:
            continue  # transient failure — this chunk repairs on the next run
        for n, _ in enumerate(chunk):
            item = data.get("i%d" % n)
            if item:
                items.append(item)
    return items


def deep_verify(gql_client, feed_conn):
    """Set-diff repair — the safety valve for drift the incremental cursor
    can't see: items imported/restored with HISTORICAL updated_at timestamps
    are never matched by `updated_at > cursor`, and deletions the display path
    never happened to render are never reported to prune.

    Sweeps stash's ids (id-only keyset pages — cheap), diffs against the
    index: extras are pruned via the server-VERIFIED prune path; missing items
    are fetched by id and upserted like an incremental. Does NOT touch the
    fetch cursor (backfilled items keep historical timestamps by design).
    Runs as a weekly/manual stash job — never on the entry path."""
    stash_scene_ids = set()
    for batch in _iter_keyset(gql_client, GQL_SCENE_IDS_PAGE, "findScenes",
                              "scenes", "scene_filter"):
        stash_scene_ids.update(int(s["id"]) for s in batch)
    stash_gallery_ids = set()
    for batch in _iter_keyset(gql_client, GQL_GALLERY_IDS_PAGE, "findGalleries",
                              "galleries", "gallery_filter"):
        stash_gallery_ids.update(int(g["id"]) for g in batch)

    local_scene_ids = {r[0] for r in feed_conn.execute("SELECT id FROM scenes")}
    local_gallery_ids = {r[0] for r in feed_conn.execute("SELECT id FROM galleries")}

    extra_scenes = sorted(local_scene_ids - stash_scene_ids)
    extra_galleries = sorted(local_gallery_ids - stash_gallery_ids)
    missing_scene_ids = sorted(stash_scene_ids - local_scene_ids)
    missing_gallery_ids = sorted(stash_gallery_ids - local_gallery_ids)

    pruned = {"deleted": 0, "retained": 0}
    if extra_scenes or extra_galleries:
        pruned = prune_items(gql_client, feed_conn, extra_scenes, extra_galleries)

    added = 0
    if missing_scene_ids or missing_gallery_ids:
        scenes = _fetch_items_by_ids(gql_client, "findScene", _SCENE_FIELDS,
                                     missing_scene_ids)
        galleries = _fetch_items_by_ids(gql_client, "findGallery", _GALLERY_FIELDS,
                                        missing_gallery_ids)
        added = _upsert_items(feed_conn, scenes, galleries)

    return {
        "stash_scenes": len(stash_scene_ids),
        "stash_galleries": len(stash_gallery_ids),
        "feed_scenes": len(local_scene_ids),
        "feed_galleries": len(local_gallery_ids),
        "extras_pruned": pruned["deleted"],
        "extras_retained": pruned["retained"],
        "missing_added": added,
    }


def _upsert_items(feed_conn, scenes, galleries):
    """Upsert raw GraphQL items (incremental's write shape, WITHOUT the cursor
    bump — deep-verify backfills carry historical timestamps by design)."""
    if not scenes and not galleries:
        return 0

    all_performers, all_studios, all_tags = {}, {}, {}
    scene_rows, scene_ids, scene_tag_rows, perf_scene_rows = [], [], [], []
    for s in scenes:
        sid, srow, t_rows, p_rows = _process_scene(s, all_performers, all_studios, all_tags)
        scene_rows.append(srow); scene_ids.append(sid)
        scene_tag_rows.extend(t_rows); perf_scene_rows.extend(p_rows)
    gallery_rows, gallery_ids, gallery_tag_rows, perf_gallery_rows = [], [], [], []
    for g in galleries:
        gid, grow, t_rows, p_rows = _process_gallery(g, all_performers, all_studios, all_tags)
        gallery_rows.append(grow); gallery_ids.append(gid)
        gallery_tag_rows.extend(t_rows); perf_gallery_rows.extend(p_rows)

    # Read BEFORE state for delta aggregate maintenance.
    old_items = _read_items_state(feed_conn, scene_ids, gallery_ids)

    cur = feed_conn.cursor()
    cur.execute("BEGIN")
    try:
        if scene_ids:
            existing = {}
            for chunk in _chunked(scene_ids):
                ph = ",".join("?" * len(chunk))
                for row in cur.execute(
                        f"SELECT id, shuffle_order FROM scenes WHERE id IN ({ph})", chunk).fetchall():
                    existing[row[0]] = row[1]
                cur.execute(f"DELETE FROM scenes_tags WHERE scene_id IN ({ph})", chunk)
                cur.execute(f"DELETE FROM performers_scenes WHERE scene_id IN ({ph})", chunk)
            cur.executemany(SCENE_INSERT_SQL, _with_preserved_shuffle(scene_rows, existing))
            cur.executemany("INSERT OR IGNORE INTO scenes_tags VALUES (?,?)", scene_tag_rows)
            cur.executemany("INSERT OR IGNORE INTO performers_scenes VALUES (?,?)", perf_scene_rows)
        if gallery_ids:
            existing_g = {}
            for chunk in _chunked(gallery_ids):
                ph = ",".join("?" * len(chunk))
                for row in cur.execute(
                        f"SELECT id, shuffle_order FROM galleries WHERE id IN ({ph})", chunk).fetchall():
                    existing_g[row[0]] = row[1]
                cur.execute(f"DELETE FROM galleries_tags WHERE gallery_id IN ({ph})", chunk)
                cur.execute(f"DELETE FROM performers_galleries WHERE gallery_id IN ({ph})", chunk)
            cur.executemany(GALLERY_INSERT_SQL, _with_preserved_shuffle(gallery_rows, existing_g))
            cur.executemany("INSERT OR IGNORE INTO galleries_tags VALUES (?,?)", gallery_tag_rows)
            cur.executemany("INSERT OR IGNORE INTO performers_galleries VALUES (?,?)", perf_gallery_rows)

        _upsert_lookups(cur, all_performers, all_studios, all_tags)
        _write_meta_counts(cur)
        _bump_agg_version(cur)
        feed_conn.commit()
    except Exception:
        feed_conn.rollback()
        raise

    new_items = _build_new_item_state(
        scene_rows, scene_tag_rows, perf_scene_rows,
        gallery_rows, gallery_tag_rows, perf_gallery_rows)
    _apply_aggregate_deltas(feed_conn, old_items, new_items)
    return len(scene_ids) + len(gallery_ids)


# =====================================================================================
# B-02: update, play sync, record_play, prune and verify by the app's rules (new code, not from
# the add-on). Rows of .planning/plugin/research/inv-index.md are named IX-nnn;
# contract = ref/BACKEND-CONTRACT.md 5.2 to 5.5.
# =====================================================================================

_PLAYED = {"value": 0, "modifier": "GREATER_THAN"}
_PLAYS_PER_STATEMENT = (MAX_SQL_VARS * 2 - 1) // 3        # IX-105: 333 scenes per statement
RECORD_PLAY_RETRIES = 5                                    # contract 5.5 / IX-073


def apply_plays(c, plays, strict=False, checkpoint=None):
    """IX-104 to IX-106, inside an open transaction: set play_count and last_played_at on the rows
    the index holds, only where the stored count is at most the given one (strict: below it), and
    only when the count or the time differs. Scenes the index does not hold are skipped. Optional
    catch-up checkpoint in the same transaction. Bumps agg_version only when a row changed."""
    changed = 0
    below = "<" if strict else "<="
    plays = list(plays)
    for i in range(0, len(plays), _PLAYS_PER_STATEMENT):
        chunk = plays[i:i + _PLAYS_PER_STATEMENT]
        values = ", ".join(["(?, ?, ?)"] * len(chunk))
        params = [x for p in chunk for x in (p[0], p[1], p[2])]
        # rowcount is -1 for a statement that starts with WITH (Python's sqlite3 module), so the
        # connection's change counter is read instead.
        before = c.total_changes
        c.execute(
            "WITH v(id, pc, lp) AS (VALUES %s) UPDATE scenes SET "
            "play_count = (SELECT pc FROM v WHERE v.id = scenes.id), "
            "last_played_at = (SELECT lp FROM v WHERE v.id = scenes.id) "
            "WHERE id IN (SELECT id FROM v) AND EXISTS (SELECT 1 FROM v WHERE v.id = scenes.id "
            "AND COALESCE(scenes.play_count, 0) %s v.pc "
            "AND (COALESCE(scenes.play_count, 0) <> v.pc OR scenes.last_played_at IS NOT v.lp))"
            % (values, below), params)
        changed += c.total_changes - before
    if checkpoint is not None:
        c.execute("INSERT OR REPLACE INTO meta VALUES ('plays_catch_up', ?)", (checkpoint,))
    if changed > 0:
        _bump_agg_version(c)
    return changed


def _set_plays_mark(c, mark):
    """IX-107: the mark moves and the catch-up place is cleared, in one transaction."""
    c.execute("INSERT OR REPLACE INTO meta VALUES ('plays_synced_to', ?)", (mark,))
    c.execute("DELETE FROM meta WHERE key='plays_catch_up'")


def _play_rows(items):
    """IX-122: (id, play count, UTC play time); ids that are not numbers and scenes with no play
    time are left out."""
    out = []
    for p in items or []:
        if not isinstance(p, dict):
            continue
        i = _id_of(p)
        e = parse_ts(p.get("last_played_at"))
        if i is None or e <= 0:
            continue
        pc = p.get("play_count")
        out.append((i, int(pc) if isinstance(pc, (int, float)) and not isinstance(pc, bool) else 0, feed_utc(e)))
    return out


def sync_plays(gql_client, feed_conn, owner):
    """IX-123: 0 when the index is not complete (the build's own rows come first); the routine walk
    when a mark exists, else the one-time catch-up. Returns the number of rows changed, or None
    when it stopped before the end (count check or page cap; the mark stays). Raises on a failed
    read or a lost lease (the caller reports `failed`)."""
    if not is_complete(feed_conn):
        return 0
    mark = get_meta(feed_conn, "plays_synced_to")
    if mark is None:
        return _catch_up_plays(gql_client, feed_conn, owner)
    return _recent_plays(gql_client, feed_conn, owner, mark)


def _recent_plays(gql_client, feed_conn, owner, mark):
    """IX-112, IX-113, IX-117, IX-118: played scenes last played first, 100 per page, down to the
    mark. A played total lower than the highest seen in this run stops before writing that page.
    Rows played at or after the mark are written; a short page, or a play older than the mark,
    ends the walk and moves the mark to the newest play written, if it moved."""
    size = PLAYS_PAGE_SIZE
    newest = mark
    changed = 0
    highest = None
    for page in range(1, MAX_PAGES + 1):
        data = gql_step(gql_client, GQL_SCENE_PLAYS, {
            "filter": {"per_page": size, "page": page, "sort": "last_played_at", "direction": "DESC"},
            "scene_filter": {"play_count": dict(_PLAYED)}})
        found = data.get("findScenes") or {}
        items = found.get("scenes") or []
        count = found.get("count")
        if isinstance(count, int) and not isinstance(count, bool):
            if highest is not None and count < highest:
                return None
            highest = count if highest is None else max(highest, count)
        rows = [p for p in _play_rows(items) if p[2] >= mark]
        if rows:
            changed += leased_write(feed_conn, owner, lambda c, rows=rows: apply_plays(c, rows))
            for p in rows:
                if p[2] > newest:
                    newest = p[2]
        older = any(parse_ts(p.get("last_played_at")) > 0 and feed_utc(parse_ts(p.get("last_played_at"))) < mark
                    for p in items if isinstance(p, dict))
        if len(items) < size or older:
            if newest != mark:
                leased_write(feed_conn, owner, lambda c: _set_plays_mark(c, newest))
            return changed
    return None


def _catch_up_plays(gql_client, feed_conn, owner):
    """IX-114 to IX-116: every played scene by id ascending, INDEX_PAGE_SIZE per page, with the
    place `<last id>|<mark>` in meta plays_catch_up after each page. The mark is read before the
    walk (or taken from the stored place when resuming), so a play made during the walk is newer
    than the mark and the next routine sync reads it."""
    at = (get_meta(feed_conn, "plays_catch_up") or "").split("|")
    last = 0
    if len(at) == 2:
        try:
            last = int(at[0])
        except ValueError:
            last = 0
    mark = at[1] if last > 0 else newest_play(gql_client)
    changed = 0
    for _ in range(MAX_PAGES):
        data = gql_step(gql_client, GQL_SCENE_PLAYS, {
            "filter": {"per_page": INDEX_PAGE_SIZE, "sort": "id", "direction": "ASC"},
            "scene_filter": {"id": {"value": last, "modifier": "GREATER_THAN"}, "play_count": dict(_PLAYED)}})
        items = ((data.get("findScenes") or {}).get("scenes")) or []
        nxt = last
        for p in items:
            i = _id_of(p) if isinstance(p, dict) else None
            if i is not None and i > nxt:
                nxt = i
        if len(items) >= INDEX_PAGE_SIZE and nxt <= last:
            return None
        rows = _play_rows(items)
        if len(items) < INDEX_PAGE_SIZE:
            def finish(c, rows=rows):
                n = apply_plays(c, rows)
                _set_plays_mark(c, mark)
                return n
            return changed + leased_write(feed_conn, owner, finish)
        changed += leased_write(feed_conn, owner,
                                lambda c, rows=rows, cp="%d|%s" % (nxt, mark): apply_plays(c, rows, checkpoint=cp))
        last = nxt
    return None


def record_play(feed_conn, scene_id, play_count, at=None):
    """Contract 5.5 / IX-109: the browser's own play report, strict rule (only a count above the
    stored one changes the row; a repeat is harmless). It never waits for a writer: busy timeout 0,
    up to RECORD_PLAY_RETRIES retries after 10, 20, 40, 80, 100 ms (IX-073); then deferred.
    Takes no lease (the app's recordPlay runs beside the build). Returns {changed, deferred}."""
    stamp = at or utc_now()
    try:
        old = feed_conn.execute("PRAGMA busy_timeout").fetchone()[0]
    except Exception:
        old = READ_BUSY_TIMEOUT_MS
    feed_conn.execute("PRAGMA busy_timeout=0")
    try:
        for attempt in range(RECORD_PLAY_RETRIES + 1):
            try:
                feed_conn.execute("BEGIN IMMEDIATE")
                n = apply_plays(feed_conn, [(int(scene_id), int(play_count), stamp)], strict=True)
                feed_conn.commit()
                return {"changed": n > 0, "deferred": False}
            except sqlite3.OperationalError as e:
                if feed_conn.in_transaction:
                    feed_conn.rollback()
                if not is_lock_error(e):
                    raise
                if attempt == RECORD_PLAY_RETRIES:
                    return {"changed": False, "deferred": True}
                time.sleep(min(100, 10 << min(attempt, 4)) / 1000.0)
    finally:
        try:
            feed_conn.execute("PRAGMA busy_timeout=%d" % int(old))
        except Exception:
            pass
    return {"changed": False, "deferred": True}


def _empty_update():
    return {"mode": "incremental", "scenes": 0, "galleries": 0, "names": {"tags": 0, "performers": 0},
            "plays": {"synced": None, "failed": False}, "verify": "skipped"}


def incremental_sync(gql_client, feed_conn, force=False, owner=None, verify_due=True):
    """Contract 5.2 (IX-153 to IX-157, IX-124, IX-152, IX-158): bring the index level with Stash.

    No cursor: needs_build (never builds inline). Inside the 2-minute cooldown (meta
    last_incremental_at) and not forced: skipped. Lease held by a build: skipped / build_running;
    by another writer: LeaseHeld. Then changed tag and performer names since the cursor, changed
    scenes, changed galleries (1,000 per page, pages 1.., stop after a short page), each page one
    leased transaction (old links deleted, shuffle numbers kept, counts rewritten, agg_version
    bumped only when a scene page moves the aggregates, IX-059/IX-060). The cursor moves to the
    newest change seen minus 1 s in Stash's offset form, only after every page landed (a failure
    raises and leaves it, IX-156). Then the play sync (a failure sets plays.failed, the update still
    counts), the aggregate refresh by the writer, and a deep verify when 7 days have passed."""
    res = _empty_update()
    cursor = get_meta(feed_conn, "last_updated")
    if cursor is None:
        return dict(res, mode="needs_build", reason="no_cursor")
    if not force:
        last = parse_ts(get_meta(feed_conn, "last_incremental_at"))
        left = last + INCREMENTAL_COOLDOWN_S - time.time()
        if last > 0 and 0 < left <= INCREMENTAL_COOLDOWN_S:
            return dict(res, mode="skipped", reason="cooldown", cooldown_remaining_ms=int(left * 1000))
    own = owner or new_owner()
    if not claim_lease(feed_conn, own):
        if get_meta(feed_conn, "build_started_at"):
            return dict(res, mode="skipped", reason="build_running")
        raise LeaseHeld("another writer holds the index lease")
    try:
        res["names"] = sweep_names(gql_client, feed_conn, own, "", changed_after=cursor)
        newest = None
        for kind, query, root, key, flt in (
                ("scenes", GQL_SCENES_CHANGED, "findScenes", "scenes", "scene_filter"),
                ("galleries", GQL_GALLERIES_CHANGED, "findGalleries", "galleries", "gallery_filter")):
            for page_no in range(1, MAX_PAGES + 1):
                data = gql_step(gql_client, query, {
                    "filter": {"per_page": INDEX_PAGE_SIZE, "page": page_no, "sort": "updated_at", "direction": "ASC"},
                    flt: {"updated_at": {"value": cursor, "modifier": "GREATER_THAN"}}})
                batch = ((data.get(root) or {}).get(key)) or []
                page = map_page(kind, batch)
                if page["rows"]:
                    def w(c, page=page, kind=kind):
                        bump = kind == "scenes" and _aggregates_move(c, page)
                        write_page(c, kind, page)
                        _write_meta_counts(c)
                        if bump:
                            _bump_agg_version(c)
                    leased_write(feed_conn, own, w)
                    res[kind] += len(page["rows"])
                if page["newest"] and (newest is None or page["newest"][0] > newest[0]):
                    newest = page["newest"]
                if len(batch) < INDEX_PAGE_SIZE:
                    break
        if newest is not None:
            to = server_time_text(newest[0] - 1.0, newest[1])

            def move(c):
                c.execute("INSERT OR REPLACE INTO meta VALUES ('last_updated', ?)", (to,))
                c.execute("INSERT OR REPLACE INTO meta VALUES ('server_utc_offset_minutes', ?)",
                          ("" if newest[1] is None else str(newest[1]),))
            leased_write(feed_conn, own, move)
        try:
            res["plays"] = {"synced": sync_plays(gql_client, feed_conn, own), "failed": False}
        except LeaseLost:
            raise
        except Exception:
            res["plays"] = {"synced": None, "failed": True}
        refresh_aggregates(feed_conn, own)
        if verify_due:
            last_v = parse_ts(get_meta(feed_conn, "last_verify_at"))
            if last_v <= 0 or time.time() - last_v >= VERIFY_COOLDOWN_S:
                try:
                    verify_index(gql_client, feed_conn, deep=True, force=True, owner=own)
                    res["verify"] = "ran"
                except LeaseLost:
                    raise
                except Exception:
                    res["verify"] = "failed"
        leased_write(feed_conn, own, lambda c: c.execute(
            "INSERT OR REPLACE INTO meta VALUES ('last_incremental_at', ?)", (utc_now(),)))
        truncate_wal(feed_conn)
        return res
    finally:
        if owner is None:
            release_lease(feed_conn, own)


def prune_index(gql_client, feed_conn, scene_ids, gallery_ids, owner=None):
    """Contract 5.3 / IX-162, IX-061: ids (> 0, de-duplicated) are checked on Stash 100 per request;
    only ids Stash reports absent (alias null, no errors) are deleted, in one leased transaction with
    their links and the counts; agg_version moves only when a scene was deleted. A failed check
    keeps its ids. The cursor is untouched. Returns {deleted, retained}."""
    scenes = [i for i in _coerce_int_ids(scene_ids) if i > 0]
    galleries = [i for i in _coerce_int_ids(gallery_ids) if i > 0]
    own = owner or new_owner()
    if not claim_lease(feed_conn, own):
        raise LeaseHeld("another writer holds the index lease")
    try:
        dead_s = _verify_absent(gql_client, "findScene", scenes)
        dead_g = _verify_absent(gql_client, "findGallery", galleries)
        retained = len(scenes) + len(galleries) - len(dead_s) - len(dead_g)
        if not dead_s and not dead_g:
            return {"deleted": 0, "retained": retained}

        def w(c):
            n = delete_items(c, dead_s, dead_g)
            _write_meta_counts(c)
            if dead_s:
                _bump_agg_version(c)
            return n
        deleted = leased_write(feed_conn, own, w)
        refresh_aggregates(feed_conn, own)
        return {"deleted": deleted, "retained": retained}
    finally:
        if owner is None:
            release_lease(feed_conn, own)


def _server_ids(gql_client, kind):
    """IX-161 / Q6: Stash's ids by id-keyset pages (INDEX_PAGE_SIZE); ends on a short or empty page
    or when the page does not move forward."""
    query, root, key, flt = ((GQL_SCENE_IDS_PAGE, "findScenes", "scenes", "scene_filter") if kind == "scenes"
                             else (GQL_GALLERY_IDS_PAGE, "findGalleries", "galleries", "gallery_filter"))
    last = 0
    while True:
        data = gql_step(gql_client, query, {
            "filter": {"per_page": INDEX_PAGE_SIZE, "sort": "id", "direction": "ASC"},
            flt: {"id": {"value": last, "modifier": "GREATER_THAN"}}})
        raw = ((data.get(root) or {}).get(key)) or []
        ids = sorted(i for i in (_id_of(x) for x in raw if isinstance(x, dict)) if i is not None)
        for i in ids:
            yield i
        if not raw or len(raw) < INDEX_PAGE_SIZE or not ids or ids[-1] <= last:
            return
        last = ids[-1]


def ids_after(feed_conn, table, after_id, limit):
    """IX-062: up to `limit` ids greater than after_id, ascending."""
    return [r[0] for r in feed_conn.execute(
        "SELECT id FROM %s WHERE id > ? ORDER BY id LIMIT ?" % table, (after_id, limit))]


def _index_ids(feed_conn, table):
    last = 0
    while True:
        page = ids_after(feed_conn, table, last, INDEX_PAGE_SIZE)
        for i in page:
            yield i
        if len(page) < INDEX_PAGE_SIZE:
            return
        last = page[-1]


def verify_index(gql_client, feed_conn, deep=False, force=False, owner=None):
    """Contract 5.4. Shallow: counts against Stash (the add-on's reply). Deep (IX-158 to IX-163):
    skipped inside the 7-day cooldown unless forced; otherwise a merge walk of Stash's ids and the
    index's ids, both ascending, one page of each in memory. Index-only ids are pruned after Stash
    confirms them gone (IX-162); Stash-only ids are fetched by id and added (IX-163); both flushed
    every 100 ids and at the end; the cursor is untouched; last_verify_at is written at the end."""
    counts = gql_get_counts(lambda q, v=None, **k: gql_step(gql_client, q, v))
    feed_s, feed_g = get_meta_counts(feed_conn)
    out = {"stash_scenes": counts[0], "stash_galleries": counts[1], "feed_scenes": feed_s, "feed_galleries": feed_g}
    if not deep:
        out["match"] = feed_s == counts[0] and feed_g == counts[1]
        out["stale"] = is_stale(gql_client, feed_conn, counts=counts)
        return out
    if not force:
        last_v = parse_ts(get_meta(feed_conn, "last_verify_at"))
        if last_v > 0 and time.time() - last_v < VERIFY_COOLDOWN_S:
            return dict(out, skipped=True, extras_pruned=0, extras_retained=0, missing_added=0)
    own = owner or new_owner()
    if not claim_lease(feed_conn, own):
        raise LeaseHeld("another writer holds the index lease")
    try:
        tally = {"extras_pruned": 0, "extras_retained": 0, "missing_added": 0}
        for kind, field, fields in (("scenes", "findScene", _SCENE_FIELDS),
                                    ("galleries", "findGallery", _GALLERY_FIELDS)):
            extras, missing = [], []

            def flush_extras():
                if not extras:
                    return
                dead = _verify_absent(gql_client, field, list(extras))
                tally["extras_retained"] += len(extras) - len(dead)
                if dead:
                    def w(c, dead=dead):
                        n = delete_items(c, dead if kind == "scenes" else [], dead if kind == "galleries" else [])
                        _write_meta_counts(c)
                        if kind == "scenes":
                            _bump_agg_version(c)
                        return n
                    tally["extras_pruned"] += leased_write(feed_conn, own, w)
                del extras[:]

            def flush_missing():
                if not missing:
                    return
                page = map_page(kind, _fetch_items_by_ids(gql_client, field, fields, list(missing)))
                if page["rows"]:
                    def w(c, page=page):
                        write_page(c, kind, page)
                        _write_meta_counts(c)
                        if kind == "scenes":
                            _bump_agg_version(c)
                    leased_write(feed_conn, own, w)
                    tally["missing_added"] += len(page["rows"])
                del missing[:]

            server = _server_ids(gql_client, kind)
            local = _index_ids(feed_conn, kind)
            s = next(server, None)
            i = next(local, None)
            while s is not None or i is not None:
                if i is None or (s is not None and s < i):
                    missing.append(s)
                    s = next(server, None)
                elif s is None or i < s:
                    extras.append(i)
                    i = next(local, None)
                else:
                    s = next(server, None)
                    i = next(local, None)
                if len(extras) >= CHECK_BATCH:
                    flush_extras()
                if len(missing) >= CHECK_BATCH:
                    flush_missing()
            flush_extras()
            flush_missing()
        leased_write(feed_conn, own, lambda c: c.execute(
            "INSERT OR REPLACE INTO meta VALUES ('last_verify_at', ?)", (utc_now(),)))
        refresh_aggregates(feed_conn, own)
        return dict(out, **tally)
    finally:
        if owner is None:
            release_lease(feed_conn, own)
