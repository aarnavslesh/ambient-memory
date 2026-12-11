"""Phase 3 — SQLite database for Ambient Memory.

Stores every detection the model makes (or, later, only confirmed ones) so
the system has a searchable history it can answer questions from later.

Run the demo at the bottom with:  python3 phase3_database.py
"""
import os
import sqlite3
import time
from datetime import datetime

# memory.db lives next to this file, so it works from any launch directory.
DB_PATH = os.environ.get("AMBIENT_DB_PATH") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "memory.db")

# Read-time visit merging: consecutive appearances of the same label at the
# same spot, separated by a short gap, are shown as ONE visit ("the trash can
# sat here 14:43-14:45") instead of a fragmented log. The raw rows stay intact.
MERGE_WINDOW_S = 30      # max gap between visits that still counts as one
MERGE_IOU = 0.3          # box overlap needed to consider them the same spot

_SCHEMA = """
CREATE TABLE IF NOT EXISTS detections (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    label         TEXT NOT NULL,          -- what object was detected
    confidence    REAL NOT NULL,          -- how sure the model was (0.0 to 1.0)
    x1            INTEGER,                -- bounding box top-left
    y1            INTEGER,
    x2            INTEGER,                -- bounding box bottom-right
    y2            INTEGER,
    timestamp     TEXT NOT NULL,          -- YYYY-MM-DD HH:MM:SS (UTC)
    frame_width   INTEGER,                -- webcam frame size
    frame_height  INTEGER,
    image_path    TEXT                    -- relative path: 'snapshots/label_YYYYMMDD_HHMMSS.jpg'
);

-- One row per object "visit": a stability track from the detector.
-- first/last box answer "where was it", left_at answers "when did it leave",
-- so the DB can answer when/where an object moved.
CREATE TABLE IF NOT EXISTS appearances (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    track_id    INTEGER NOT NULL UNIQUE,
    label       TEXT NOT NULL,
    first_seen  TEXT NOT NULL,
    last_seen   TEXT NOT NULL,
    left_at     TEXT,
    first_x1    INTEGER, first_y1 INTEGER,
    first_x2    INTEGER, first_y2 INTEGER,
    last_x1     INTEGER, last_y1 INTEGER,
    last_x2     INTEGER, last_y2 INTEGER,
    times_seen  INTEGER NOT NULL DEFAULT 1,
    avg_conf    REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_appearances_label   ON appearances(label);
CREATE INDEX IF NOT EXISTS idx_appearances_left_at ON appearances(left_at);

-- Allocates globally-unique track ids (safe even when several tracks are
-- created in one scan before any appearance row exists).
CREATE TABLE IF NOT EXISTS track_seq (
    id INTEGER PRIMARY KEY AUTOINCREMENT
);

-- User-named zones: regions of the frame the user labels once ("my desk",
-- "the shelf"). Stored NORMALIZED (0..1 fractions of the frame) so they stay
-- valid if the capture resolution changes. Appearance output translates box
-- centers into zone names instead of raw pixels.
CREATE TABLE IF NOT EXISTS zones (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT NOT NULL UNIQUE,
    nx1 REAL, ny1 REAL, nx2 REAL, ny2 REAL,
    photo_path  TEXT,
    created_at  TEXT NOT NULL
);

-- Corrections overlay original observations; the detector keeps its raw evidence.
CREATE TABLE IF NOT EXISTS sighting_corrections (
    kind TEXT NOT NULL CHECK (kind IN ('detection', 'appearance')),
    target_id INTEGER NOT NULL,
    label TEXT,
    zone TEXT,
    dismissed INTEGER NOT NULL DEFAULT 0 CHECK (dismissed IN (0, 1)),
    updated_at TEXT NOT NULL,
    PRIMARY KEY (kind, target_id)
);

DROP VIEW IF EXISTS effective_detections;
CREATE VIEW effective_detections AS
SELECT d.id, COALESCE(c.label, d.label) AS label, d.confidence,
       d.x1, d.y1, d.x2, d.y2, d.timestamp, d.frame_width, d.frame_height,
       d.image_path,
       d.label AS original_label, c.zone AS corrected_zone,
       c.target_id IS NOT NULL AS corrected
FROM detections d LEFT JOIN sighting_corrections c
ON c.kind = 'detection' AND c.target_id = d.id
WHERE COALESCE(c.dismissed, 0) = 0;

CREATE VIEW IF NOT EXISTS effective_appearances AS
SELECT a.id, a.track_id, COALESCE(c.label, a.label) AS label,
       a.first_seen, a.last_seen, a.left_at,
       a.first_x1, a.first_y1, a.first_x2, a.first_y2,
       a.last_x1, a.last_y1, a.last_x2, a.last_y2,
       a.times_seen, a.avg_conf, a.label AS original_label,
       c.zone AS corrected_zone, c.target_id IS NOT NULL AS corrected
FROM appearances a LEFT JOIN sighting_corrections c
ON c.kind = 'appearance' AND c.target_id = a.id
WHERE COALESCE(c.dismissed, 0) = 0;
"""


def get_connection():
    """Open a connection to memory.db (creates the file if needed)."""
    conn = sqlite3.connect(DB_PATH)
    # Wait briefly for the writer (or a reader) instead of failing instantly
    # with 'database is locked' — the detector writes while the API reads.
    conn.execute("PRAGMA busy_timeout = 3000")
    return conn


# The schema script is expensive to run under concurrent reads/writes; it only
# needs to happen once per process. Everything after this is a no-op check.
_SCHEMA_READY = False


def _now():
    return time.strftime("%Y-%m-%d %H:%M:%S", time.gmtime())


# Assumed capture size when no frame_shape is given (the detector runs 1280x720).
DEFAULT_FRAME_W, DEFAULT_FRAME_H = 1280, 720


def add_zone(name, bbox, frame_shape=None, photo_path=None):
    """Save a named zone. bbox is (x1, y1, x2, y2) in pixels; it is stored
    normalized against frame_shape (or the default 1280x720). Re-adding an
    existing name updates its rectangle. Pass bbox=None for a photo-only
    zone (no frame rectangle); photo_path is stored when given."""
    create_database()
    if bbox is None:
        nx1 = ny1 = nx2 = ny2 = None
    else:
        x1, y1, x2, y2 = (int(v) for v in bbox)
        w = frame_shape[1] if frame_shape else DEFAULT_FRAME_W
        h = frame_shape[0] if frame_shape else DEFAULT_FRAME_H
        nx1, ny1 = min(x1, x2) / w, min(y1, y2) / h
        nx2, ny2 = max(x1, x2) / w, max(y1, y2) / h
    conn = get_connection()
    try:
        conn.execute(
            """INSERT INTO zones (name, nx1, ny1, nx2, ny2, photo_path, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(name) DO UPDATE SET
                 nx1 = COALESCE(excluded.nx1, zones.nx1),
                 ny1 = COALESCE(excluded.ny1, zones.ny1),
                 nx2 = COALESCE(excluded.nx2, zones.nx2),
                 ny2 = COALESCE(excluded.ny2, zones.ny2),
                 photo_path = COALESCE(excluded.photo_path, zones.photo_path)""",
            (name, nx1, ny1, nx2, ny2, photo_path, _now()),
        )
        conn.commit()
    finally:
        conn.close()


def set_zone_photo(name, photo_path):
    """Attach a photo to an existing zone. Returns True if the zone exists."""
    create_database()
    conn = get_connection()
    try:
        cur = conn.execute("UPDATE zones SET photo_path = ? WHERE name = ?", (photo_path, name))
        conn.commit()
        return cur.rowcount > 0
    finally:
        conn.close()


def get_zones():
    """All named zones as dicts."""
    create_database()
    conn = get_connection()
    try:
        conn.row_factory = sqlite3.Row
        return [dict(r) for r in conn.execute("SELECT * FROM zones ORDER BY name")]
    finally:
        conn.close()


def remove_zone(name):
    """Delete a named zone. Returns True if one was removed."""
    create_database()
    conn = get_connection()
    try:
        cur = conn.execute("DELETE FROM zones WHERE name = ?", (name,))
        conn.commit()
        return cur.rowcount > 0
    finally:
        conn.close()


def _grid_zone(fx, fy):
    """Automatic fallback: 3x3 grid zone name from normalized coords."""
    col = "left" if fx < 1 / 3 else ("center" if fx < 2 / 3 else "right")
    row = "top" if fy < 1 / 3 else ("middle" if fy < 2 / 3 else "bottom")
    return f"{row}-{col}"


def zone_for_box(box, frame_shape=None, zones=None):
    """Human-friendly zone for a box: the smallest named zone containing its
    center, else an automatic grid zone name. Never returns raw coordinates.

    `zones` lets batch callers pass a pre-fetched get_zones() list so a
    per-row loop doesn't reopen the database for every row.
    """
    w = frame_shape[1] if frame_shape else DEFAULT_FRAME_W
    h = frame_shape[0] if frame_shape else DEFAULT_FRAME_H
    cx, cy = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
    fx, fy = cx / w, cy / h

    best, best_area = None, None
    for z in (zones if zones is not None else get_zones()):
        # Skip photo-only zones (no frame rectangle) — they have no bounds to compare against
        if z["nx1"] is None or z["nx2"] is None or z["ny1"] is None or z["ny2"] is None:
            continue
        if z["nx1"] <= fx <= z["nx2"] and z["ny1"] <= fy <= z["ny2"]:
            area = (z["nx2"] - z["nx1"]) * (z["ny2"] - z["ny1"])
            if best is None or area < best_area:
                best, best_area = z["name"], area
    return best if best else _grid_zone(fx, fy)


def new_track_id():
    """Next globally-unique track id (unique across app restarts)."""
    create_database()
    conn = get_connection()
    try:
        cur = conn.execute("INSERT INTO track_seq DEFAULT VALUES")
        conn.commit()
        return cur.lastrowid
    finally:
        conn.close()


def upsert_appearance(track_id, label, bbox, timestamp=None, conf=None):
    """Create or update one object appearance (keyed by track_id).

    On first write the row records first_seen + first box; on later writes it
    refreshes last_seen + last box and accumulates times_seen / avg_conf.
    """
    create_database()
    x1, y1, x2, y2 = (int(v) for v in bbox)
    ts = timestamp or _now()
    conn = get_connection()
    try:
        conn.execute(
            """INSERT INTO appearances
               (track_id, label, first_seen, last_seen,
                first_x1, first_y1, first_x2, first_y2,
                last_x1, last_y1, last_x2, last_y2,
                times_seen, avg_conf)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
               ON CONFLICT(track_id) DO UPDATE SET
                 label     = excluded.label,
                 last_seen = excluded.last_seen,
                 last_x1   = excluded.last_x1,
                 last_y1   = excluded.last_y1,
                 last_x2   = excluded.last_x2,
                 last_y2   = excluded.last_y2,
                 times_seen = appearances.times_seen + 1,
                 avg_conf   = (appearances.avg_conf * appearances.times_seen
                               + excluded.avg_conf)
                              / (appearances.times_seen + 1)""",
            (track_id, label, ts, ts, x1, y1, x2, y2, x1, y1, x2, y2,
             float(conf or 0.0)),
        )
        conn.commit()
    finally:
        conn.close()


def close_appearance(track_id, timestamp=None):
    """Mark an appearance as left (track no longer visible)."""
    create_database()
    ts = timestamp or _now()
    conn = get_connection()
    try:
        conn.execute(
            "UPDATE appearances SET left_at = ? WHERE track_id = ? AND left_at IS NULL",
            (ts, track_id),
        )
        conn.commit()
    finally:
        conn.close()


def _box_iou(a, b):
    """Intersection-over-union of two (x1, y1, x2, y2) boxes."""
    if not a or not b:
        return 0.0
    ax1, ay1, ax2, ay2 = a
    bx1, by1, bx2, by2 = b
    ix1, iy1 = max(ax1, bx1), max(ay1, by1)
    ix2, iy2 = min(ax2, bx2), min(ay2, by2)
    inter = max(0, ix2 - ix1) * max(0, iy2 - iy1)
    if inter == 0:
        return 0.0
    area_a = max(0, ax2 - ax1) * max(0, ay2 - ay1)
    area_b = max(0, bx2 - bx1) * max(0, by2 - by1)
    return inter / (area_a + area_b - inter)


def _gap_seconds(t1, t2):
    """Seconds between two 'YYYY-MM-DD HH:MM:SS' timestamps."""
    fmt = "%Y-%m-%d %H:%M:%S"
    return abs((datetime.strptime(t1, fmt) - datetime.strptime(t2, fmt)).total_seconds())


def _merge_visits(rows):
    """Collapse consecutive same-label visits at the same spot into one.

    rows must be chronological (first_seen ascending). Two visits merge when:
    same label, the earlier one already left, the gap between them is within
    MERGE_WINDOW_S, and their boxes overlap (MERGE_IOU).
    """
    if not rows:
        return []
    merged = []
    latest = {}
    for r in rows:
        label = r["label"].lower()
        if label in latest:
            prev = latest[label]
            prev_box = (prev["last_x1"], prev["last_y1"],
                        prev["last_x2"], prev["last_y2"])
            next_box = (r["first_x1"], r["first_y1"],
                        r["first_x2"], r["first_y2"])
            if (prev["label"].lower() == r["label"].lower()
                    and prev["left_at"] is not None
                    and r["left_at"] is not None  # both ended: true revisit
                    and prev["left_at"] <= r["first_seen"]
                    and prev.get("corrected_zone") == r.get("corrected_zone")
                    and _gap_seconds(prev["left_at"], r["first_seen"]) <= MERGE_WINDOW_S
                    and _box_iou(prev_box, next_box) > MERGE_IOU):
                total = prev["times_seen"] + r["times_seen"]
                prev["last_seen"] = r["last_seen"]
                prev["left_at"] = r["left_at"]
                prev["last_x1"], prev["last_y1"] = r["last_x1"], r["last_y1"]
                prev["last_x2"], prev["last_y2"] = r["last_x2"], r["last_y2"]
                prev["avg_conf"] = ((prev["avg_conf"] * prev["times_seen"]
                                      + r["avg_conf"] * r["times_seen"]) / total)
                prev["times_seen"] = total
                continue
        item = dict(r)
        merged.append(item)
        latest[label] = item
    return merged


def get_appearances(label=None, active_only=False, limit=100, merged=True):
    """Appearance rows as dicts, most recently seen first.

    merged=True (default) collapses brief revisits at the same spot into one
    visit; merged=False returns the raw rows.
    """
    create_database()
    cutoff = time.strftime("%Y-%m-%d %H:%M:%S", time.gmtime(time.time() - 300))
    q = "SELECT * FROM effective_appearances"
    conds, args = [], []
    if label:
        conds.append("label = ? COLLATE NOCASE")
        args.append(label)
    if active_only:
        conds.append("left_at IS NULL AND last_seen >= ?")
        args.append(cutoff)
    if conds:
        q += " WHERE " + " AND ".join(conds)

    # Merging collapses multiple raw rows into one visit, so when merged we
    # fetch extra raw rows and trim AFTER merging — otherwise `limit` would
    # silently drop visits whose raw rows fell outside the window.
    fetch_limit = limit * 5 if merged and limit is not None else limit
    q += " ORDER BY last_seen DESC, id DESC"
    if fetch_limit is not None:
        q += " LIMIT ?"
        args.append(fetch_limit)

    conn = get_connection()
    try:
        conn.row_factory = sqlite3.Row
        rows = [dict(r) for r in conn.execute(q, args)]
    finally:
        conn.close()

    for row in rows:
        if row["left_at"] is None and row["last_seen"] < cutoff:
            row["left_at"] = row["last_seen"]

    if merged and len(rows) > 1:
        rows.sort(key=lambda r: r["first_seen"])           # chronological
        rows = _merge_visits(rows)
        rows.sort(key=lambda r: r["last_seen"], reverse=True)  # newest first
        return rows[:limit]
    return rows


def create_database():
    """Create memory.db and the tables if they don't exist.

    Runs the schema script at most once per process — callers call this on
    every read, and re-running executescript while the detector is writing
    caused 'database is locked' storms and multi-second stalls.
    """
    global _SCHEMA_READY
    if _SCHEMA_READY:
        return
    conn = get_connection()
    try:
        conn.executescript(_SCHEMA)
        # Migrate existing zones table: photo_path may be missing on older DBs.
        cols = {row[1] for row in conn.execute("PRAGMA table_info(zones)")}
        if "photo_path" not in cols:
            conn.execute("ALTER TABLE zones ADD COLUMN photo_path TEXT")
        conn.commit()
        _SCHEMA_READY = True
    finally:
        conn.close()


def log_detection(label, confidence, bbox, frame_shape, timestamp=None, frame=None):
    """Insert one detection row.

    Args:
        label:       object name the model detected, e.g. "person"
        confidence:  model confidence, 0.0 to 1.0
        bbox:        bounding box as (x1, y1, x2, y2)
        frame_shape: cv2-style frame size (height, width, ...)
        timestamp:   optional "YYYY-MM-DD HH:MM:SS" (defaults to now, UTC)
        frame:       optional cv2 frame to save as JPEG snapshot
    """
    create_database()
    x1, y1, x2, y2 = bbox
    frame_width = int(frame_shape[1])
    frame_height = int(frame_shape[0])
    ts = timestamp or time.strftime("%Y-%m-%d %H:%M:%S", time.gmtime())

    conn = get_connection()
    try:
        # Derive a filename from label + timestamp to avoid collisions
        import datetime as dt_module
        ts_dt = dt_module.datetime.strptime(ts, "%Y-%m-%d %H:%M:%S")
        fname = f'{label.lower()}_{ts_dt.strftime("%Y%m%d_%H%M%S")}.jpg'
        image_rel = f"snapshots/{fname}"

        # Save JPEG frame if provided (absolute path, so cwd does not matter)
        if frame is not None:
            import cv2
            h, w = int(frame_shape[0]), int(frame_shape[1])
            small_frame = cv2.resize(frame, (w, h)) if frame.shape[1] != w or frame.shape[0] != h else frame
            snap_abs = os.path.join(os.path.dirname(os.path.abspath(__file__)), image_rel)
            os.makedirs(os.path.dirname(snap_abs), exist_ok=True)
            cv2.imwrite(snap_abs, small_frame)

        conn.execute(
            """INSERT INTO detections
               (label, confidence, x1, y1, x2, y2, timestamp, frame_width, frame_height, image_path)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (label, float(confidence), int(x1), int(y1), int(x2), int(y2),
             ts, frame_width, frame_height, image_rel),
        )
        conn.commit()
    finally:
        conn.close()


def get_recent_detections(limit=50, label=None, since=None):
    """Return the last `limit` detections (most recent first)."""
    create_database()
    conn = get_connection()
    try:
        conn.row_factory = sqlite3.Row
        conditions, args = [], []
        if label:
            conditions.append("instr(lower(label), lower(?)) > 0")
            args.append(label)
        if since:
            conditions.append("timestamp >= ?")
            args.append(since)
        where = " WHERE " + " AND ".join(conditions) if conditions else ""
        rows = conn.execute("SELECT * FROM effective_detections" + where + " ORDER BY id DESC LIMIT ?", [*args, limit]).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


def search_by_label(label, since: str | None = None):
    """Find detections whose label contains `label` (case-insensitive).

    `%` and `_` in the search term are treated literally.
    If `since` is given, only return detections at or after that timestamp.
    """
    create_database()
    escaped = label.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")

    conn = get_connection()
    try:
        conn.row_factory = sqlite3.Row
        if since:
            rows = conn.execute(
                """SELECT * FROM effective_detections
                   WHERE label LIKE ? ESCAPE '\\' COLLATE NOCASE
                     AND timestamp >= ?
                   ORDER BY id DESC""",
                (f"%{escaped}%", since),
            ).fetchall()
        else:
            rows = conn.execute(
                """SELECT * FROM effective_detections
                   WHERE label LIKE ? ESCAPE '\\' COLLATE NOCASE
                   ORDER BY id DESC""",
                (f"%{escaped}%",),
            ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


def get_stats():
    """Summary stats across all detections."""
    create_database()
    conn = get_connection()
    try:
        total = conn.execute("SELECT COUNT(*) FROM effective_detections").fetchone()[0]
        if total == 0:
            return {
                "total_detections": 0,
                "unique_objects": 0,
                "most_frequent": None,
                "most_frequent_count": 0,
                "first_detection": None,
                "last_detection": None,
            }

        unique = conn.execute("SELECT COUNT(DISTINCT label) FROM effective_detections").fetchone()[0]
        top = conn.execute(
            """SELECT label, COUNT(*) AS c FROM effective_detections
               GROUP BY label ORDER BY c DESC, label LIMIT 1"""
        ).fetchone()
        first, last = conn.execute(
            "SELECT MIN(timestamp), MAX(timestamp) FROM effective_detections"
        ).fetchone()

        return {
            "total_detections": total,
            "unique_objects": unique,
            "most_frequent": top[0],
            "most_frequent_count": top[1],
            "first_detection": first,
            "last_detection": last,
        }
    finally:
        conn.close()


def get_latest_images():
    """Newest saved photo path per label, for UI thumbnails."""
    create_database()
    conn = get_connection()
    try:
        rows = conn.execute(
            """SELECT label, image_path FROM detections
               WHERE image_path IS NOT NULL AND image_path <> ''
               ORDER BY timestamp DESC, id DESC"""
        ).fetchall()
        out = {}
        for label, path in rows:
            if label not in out:
                out[label] = path
        return out
    finally:
        conn.close()


# --- CLI: inspect the DB without writing --------------------------------------
#   python3 phase3_database.py --stats
#   python3 phase3_database.py --recent 10
#   python3 phase3_database.py --search charger
#
# Running with NO flags runs the demo below (inserts fake rows).


def _print_stats():
    print("=== Stats ===")
    for key, value in get_stats().items():
        print(f"  {key}: {value}")


def _print_recent(n):
    print(f"=== {n} most recent detections ===")
    rows = get_recent_detections(n)
    if not rows:
        print("  (no detections yet)")
        return
    for det in rows:
        print(f"  [{det['timestamp']}] {det['label']:8s} "
              f"conf={det['confidence']:.2f} box=({det['x1']},{det['y1']})-"
              f"({det['x2']},{det['y2']})")


def _print_search(term):
    print(f"=== Search: '{term}' ===")
    rows = search_by_label(term)
    if not rows:
        print("  (no matches)")
        return
    for det in rows:
        print(f"  [{det['timestamp']}] {det['label']} conf={det['confidence']:.2f}")


def _print_appearances(n, active_only, label=None, merged=True):
    title = f"=== {'active ' if active_only else ''}appearances"
    if label:
        title += f" for '{label}'"
    title += f" (last {n}, {'merged' if merged else 'raw'}) ==="
    print(title)
    rows = get_appearances(label=label, active_only=active_only, limit=n,
                           merged=merged)
    if not rows:
        print("  (none)")
        return
    for a in rows:
        state = "ACTIVE" if a["left_at"] is None else f"left {a['left_at']}"
        first_box = (a["first_x1"], a["first_y1"], a["first_x2"], a["first_y2"])
        last_box = (a["last_x1"], a["last_y1"], a["last_x2"], a["last_y2"])
        fc = ((a["first_x1"] + a["first_x2"]) // 2,
              (a["first_y1"] + a["first_y2"]) // 2)
        lc = ((a["last_x1"] + a["last_x2"]) // 2,
              (a["last_y1"] + a["last_y2"]) // 2)
        z1, z2 = zone_for_box(first_box), zone_for_box(last_box)
        zone = f"{z1} {fc}" if z1 == z2 else f"{z1} {fc} -> {z2} {lc}"
        print(f"  [{a['label']:10s}] {a['first_seen']} -> {a['last_seen']} "
              f"| {state} | {zone} | n={a['times_seen']}")


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(
        description="Inspect memory.db (Ambient Memory detection history).")
    parser.add_argument("--stats", action="store_true", help="print summary stats")
    parser.add_argument("--recent", type=int, nargs="?", const=50, metavar="N",
                        help="print the last N detections (default 50)")
    parser.add_argument("--search", metavar="LABEL",
                        help="find detections by label (partial, case-insensitive)")
    parser.add_argument("--appearances", type=int, nargs="?", const=20, metavar="N",
                        help="print the last N object appearances (default 20)")
    parser.add_argument("--label", metavar="LABEL",
                        help="with --appearances: only objects matching this label")
    parser.add_argument("--active", action="store_true",
                        help="with --appearances: only objects still in view")
    parser.add_argument("--raw", action="store_true",
                        help="with --appearances: show unmerged visits")
    parser.add_argument("--zones", action="store_true", help="list named zones")
    parser.add_argument("--add-zone", nargs=5,
                        metavar=("NAME", "X1", "Y1", "X2", "Y2"),
                        help="add a named zone (pixels, 1280x720 space)")
    parser.add_argument("--remove-zone", metavar="NAME",
                        help="delete a named zone")
    args = parser.parse_args()

    if (args.stats or args.recent is not None or args.search
            or args.appearances is not None or args.active or args.label
            or args.raw or args.zones or args.add_zone or args.remove_zone):
        create_database()
        print(f"Database: {DB_PATH}")
        if args.stats:
            _print_stats()
            print()
        if args.recent is not None:
            _print_recent(args.recent)
            print()
        if args.search:
            _print_search(args.search)
            print()
        if args.zones:
            print("=== Zones ===")
            zs = get_zones()
            if not zs:
                print("  (none — press 'z' in the detector window or use --add-zone)")
            for z in zs:
                if z.get('nx1') is None:
                    print(f"  {z['name']}: photo-only zone")
                else:
                    print(f"  {z['name']}: ({z['nx1']:.3f},{z['ny1']:.3f})-({z['nx2']:.3f},{z['ny2']:.3f})")
            print()
        if args.add_zone:
            name, x1, y1, x2, y2 = args.add_zone
            add_zone(name, (int(x1), int(y1), int(x2), int(y2)))
            print(f"Added zone '{name}' at ({x1},{y1})-({x2},{y2}) @1280x720\n")
        if args.remove_zone:
            removed = remove_zone(args.remove_zone)
            print(f"Removed zone '{args.remove_zone}'" if removed
                  else f"No zone named '{args.remove_zone}'")
            print()
        if args.appearances is not None or args.active or args.label or args.raw:
            n = args.appearances if args.appearances is not None else 20
            _print_appearances(n, args.active, label=args.label, merged=not args.raw)
    else:
        # No query flags: run the demo (inserts fake rows to exercise the API).
        create_database()
        print(f"Database ready: {DB_PATH}")
        print("(demo mode: inserting fake detections — use --stats/--recent/--search/"
              "--appearances to inspect without writing)\n")

        demo = [
            ("person", 0.92, (48, 397, 246, 902), (720, 1280, 3)),
            ("person", 0.88, (223, 404, 344, 859), (720, 1280, 3)),
            ("laptop", 0.81, (500, 300, 900, 600), (720, 1280, 3)),
            ("person", 0.76, (668, 397, 809, 877), (720, 1280, 3)),
            ("book", 0.64, (150, 500, 260, 580), (720, 1280, 3)),
            ("charger", 0.57, (900, 550, 1100, 650), (720, 1280, 3)),
            ("bottle", 0.71, (80, 600, 160, 700), (720, 1280, 3)),
            ("laptop", 0.69, (490, 310, 890, 590), (720, 1280, 3)),
        ]
        for label, conf, bbox, shape in demo:
            log_detection(label, conf, bbox, shape)
        print(f"Inserted {len(demo)} demo detections.\n")
        _print_stats()
        print()
        _print_recent(5)
        print()
        _print_search("lap")
