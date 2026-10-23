"""
Phase 3b — read-time hotzones for Ambient Memory.

Computes per-label "where is this object usually?" heatzones from the
existing detections + appearances tables, WITHOUT adding any new schema.
Hotzones are expressed as frame zones (named zones preferred, else the
automatic 3x3 grid), weighted by detection count and recency, and they
are deliberately room-agnostic at the storage layer — the room is a
read-time label that the caller supplies (currently the app's current-room
setting). That keeps the data honest: the DB knows where on the frame an
object usually is; the room is a property of where the camera is right now.

Run the sanity checks with:
    python3 phase3_hotzones.py
"""

from __future__ import annotations

import os
import sqlite3
import time
from datetime import datetime
from collections import Counter

import phase3_database as db

DEFAULT_W, DEFAULT_H = db.DEFAULT_FRAME_W, db.DEFAULT_FRAME_H

# Recency half-life in days for weighting a detection/visit toward "now".
# A visit seen today counts fully; one seen HOTTZUES_RECENCY_HALF_LIFE days
# ago counts half as much; older still counts less.
RECENCY_HALF_LIFE_DAYS = 30.0

_NOW = time.time()

# Named zones change rarely (only when the user draws one), so cache the list
# briefly instead of reopening the DB once per appearance/detection row.
_zones_cache: tuple[list, float] | None = None


def _zones_cached(ttl_s: float = 5.0) -> list:
    global _zones_cache
    if _zones_cache is None or time.time() - _zones_cache[1] > ttl_s:
        _zones_cache = (db.get_zones(), time.time())
    return _zones_cache[0]


def _zone_for_box_from_db(box: tuple[int, int, int, int]) -> str:
    """Frame-zone name for a pixel box, using named zones + grid fallback."""
    return db.zone_for_box(box, zones=_zones_cached())


def _grid_zone(fx: float, fy: float) -> str:
    """Automatic 3x3 grid zone name from a normalized center."""
    col = "left" if fx < 1 / 3 else ("center" if fx < 2 / 3 else "right")
    row = "top" if fy < 1 / 3 else ("middle" if fy < 2 / 3 else "bottom")
    return f"{row}-{col}"


def _zone_of_appearance(a: dict) -> str:
    """Most representative zone for one appearance visit (last box, tie-break first)."""
    last = (a["last_x1"], a["last_y1"], a["last_x2"], a["last_y2"])
    return _zone_for_box_from_db(last)


def _zone_of_detection(d: dict) -> str:
    """Zone for one raw detection, from its center."""
    box = (d["x1"], d["y1"], d["x2"], d["y2"])
    return _zone_for_box_from_db(box)


def _parse_ts(ts: str) -> float:
    """'YYYY-MM-DD HH:MM:SS' -> unix seconds (UTC)."""
    return datetime.strptime(ts, "%Y-%m-%d %H:%M:%S").timestamp()


def _recency_weight(ts: str, now: float = _NOW) -> float:
    """Exponential weight with the configured half-life. Newer is heavier."""
    age_days = (now - _parse_ts(ts)) / 86400.0
    if age_days <= 0:
        return 1.0
    return 0.5 ** (age_days / RECENCY_HALF_LIFE_DAYS)


def get_label_hotzones(
    label: str | None = None,
    *,
    limit: int = 40,
    recency_half_life_days: float = RECENCY_HALF_LIFE_DAYS,
) -> list[dict]:
    """Per-label hotzones: the frame zones where an object has most often been.

    Each result is one (label, zone) pair with:
      - label, zone
      - sightings: number of raw detections attributed to that zone for that label
      - weighted_sightings: count after recency weighting
      - last_seen: most recent detection timestamp in that zone for that label
      - first_seen: earliest detection timestamp in that zone for that label
      - avg_conf: average confidence over the detections in that zone
      - typical_box: median/representative box (the most common-ish footprint)
        as (x1, y1, x2, y2); present when data allows, else None

    When label=None, returns hotzones for every label the system has seen,
    each label's zones together, ordered by label then by weighted_sightings.
    """

    create = db.create_database
    conn = db.get_connection()
    try:
        conn.row_factory = sqlite3.Row

        rows = conn.execute(
            """
            SELECT label, timestamp, confidence, x1, y1, x2, y2
            FROM detections
            ORDER BY id
            """
        ).fetchall()
    finally:
        conn.close()

    if not rows:
        return []

    label_to_zones: dict[str, dict[str, dict]] = {}
    for r in rows:
        lab = (r["label"] or "").strip()
        if not lab:
            continue
        if label is not None and lab.lower() != label.lower():
            continue
        zone = _zone_of_detection(dict(r))
        entry = label_to_zones.setdefault(lab, {}).setdefault(zone, {
            "label": lab,
            "zone": zone,
            "sightings": 0,
            "weighted_sightings": 0.0,
            "last_seen": None,
            "first_seen": None,
            "conf_sum": 0.0,
            "conf_count": 0,
            "box_counts": Counter(),
        })
        ts = r["timestamp"]
        w = _recency_weight(ts, now=_NOW) if recency_half_life_days > 0 else 1.0
        entry["sightings"] += 1
        entry["weighted_sightings"] += w
        entry["conf_sum"] += float(r["confidence"] or 0.0)
        entry["conf_count"] += 1
        if entry["last_seen"] is None or ts > entry["last_seen"]:
            entry["last_seen"] = ts
        if entry["first_seen"] is None or ts < entry["first_seen"]:
            entry["first_seen"] = ts
        entry["box_counts"][(int(r["x1"]), int(r["y1"]), int(r["x2"]), int(r["y2"]))] += 1

    out: list[dict] = []
    for lab, zones in label_to_zones.items():
        ranked = sorted(
            zones.values(),
            key=lambda e: (-e["weighted_sightings"], -e["sightings"], e["zone"]),
        )[:limit]
        for e in ranked:
            typical_box = None
            if e["box_counts"]:
                typical_box = e["box_counts"].most_common(1)[0][0]
            out.append({
                "label": e["label"],
                "zone": e["zone"],
                "sightings": e["sightings"],
                "weighted_sightings": round(e["weighted_sightings"], 3),
                "last_seen": e["last_seen"],
                "first_seen": e["first_seen"],
                "avg_conf": (
                    round(e["conf_sum"] / e["conf_count"], 3)
                    if e["conf_count"]
                    else None
                ),
                "typical_box": typical_box,
            })
    return out


def get_appearances_hotzones(
    label: str | None = None,
    *,
    limit: int = 40,
) -> list[dict]:
    """Hotzones computed from object VISITS (appearances) instead of raw detections.

    Visits are more meaningful for 'where does this object usually sit' because
    a single long visit is one piece of evidence, not dozens of frame detections.
    Returns the same shape as get_label_hotzones.
    """

    rows = db.get_appearances(label=label, limit=limit * 5, merged=True)
    if not rows:
        return []

    label_to_zones: dict[str, dict[str, dict]] = {}
    for a in rows:
        lab = (a["label"] or "").strip()
        if not lab:
            continue
        if label is not None and lab.lower() != label.lower():
            continue
        zone = _zone_of_appearance(a)
        entry = label_to_zones.setdefault(lab, {}).setdefault(zone, {
            "label": lab,
            "zone": zone,
            "sightings": 0,
            "weighted_sightings": 0.0,
            "last_seen": None,
            "first_seen": None,
            "avg_conf_sum": 0.0,
            "avg_conf_count": 0,
        })
        ts = a["last_seen"]
        w = _recency_weight(ts)
        entry["sightings"] += 1
        entry["weighted_sightings"] += w
        entry["avg_conf_sum"] += float(a["avg_conf"] or 0.0) * int(a["times_seen"] or 1)
        entry["avg_conf_count"] += int(a["times_seen"] or 1)
        if entry["last_seen"] is None or ts > entry["last_seen"]:
            entry["last_seen"] = ts
        if entry["first_seen"] is None or a["first_seen"] < entry["first_seen"]:
            entry["first_seen"] = a["first_seen"]

    out: list[dict] = []
    for lab, zones in label_to_zones.items():
        ranked = sorted(
            zones.values(),
            key=lambda e: (-e["weighted_sightings"], -e["sightings"], e["zone"]),
        )[:limit]
        for e in ranked:
            out.append({
                "label": e["label"],
                "zone": e["zone"],
                "sightings": e["sightings"],
                "weighted_sightings": round(e["weighted_sightings"], 3),
                "last_seen": e["last_seen"],
                "first_seen": e["first_seen"],
                "avg_conf": (
                    round(e["avg_conf_sum"] / e["avg_conf_count"], 3)
                    if e["avg_conf_count"]
                    else None
                ),
                "typical_box": None,
            })
    return out


def _close_stale_active(max_age_s: float = 300.0) -> None:
    """Close appearances the detector never got to log an exit for.

    When the detector is killed (or crashes) mid-run, its open appearance rows
    keep `left_at = NULL` forever, so they're counted as "in view right now"
    even hours later. Anything not updated for 5 minutes is no longer in front
    of the camera, so stamp `left_at = last_seen` for it. Live rows refresh
    `last_seen` every scan (~10x/s), so genuine current objects are never
    touched.
    """
    cutoff = time.strftime("%Y-%m-%d %H:%M:%S", time.gmtime(time.time() - max_age_s))
    conn = db.get_connection()
    try:
        changed = conn.execute(
            "UPDATE appearances SET left_at = last_seen "
            "WHERE left_at IS NULL AND last_seen < ?",
            (cutoff,),
        ).rowcount
        if changed:
            conn.commit()
    finally:
        conn.close()


def get_active_now(limit: int = 120) -> list[dict]:
    """Objects currently in view (active appearances), with their current zone.

    Shape is a slim version of an appearance row with a current zone attached,
    suitable for the 'is X visible right now?' check the hotzone view uses.
    """
    _close_stale_active()
    rows = db.get_appearances(active_only=True, limit=limit, merged=True)
    out = []
    for a in rows:
        zone = _zone_of_appearance(a)
        out.append({
            "label": a["label"],
            "first_seen": a["first_seen"],
            "last_seen": a["last_seen"],
            "left_at": a["left_at"],
            "zone": zone,
            "times_seen": a["times_seen"],
            "avg_conf": a["avg_conf"],
        })
    return out


def get_label_room_hotzone(
    label: str,
    *,
    current_room: str | None,
    use_appearances: bool = True,
) -> dict | None:
    """The top hotzone for one label, with a human 'likely location' sentence.

    Returns None when the label has never been seen. The returned dict has:
      - label
      - current_room (the room the app thinks the camera is in right now, may be None)
      - likely_zone, likely_room
      - likely_location: a short sentence ("probably in kitchen · bottom-right")
      - not_visible_now: whether the label is not in the current frame
      - confidence_class: "high" / "medium" / "low" for how strong the guess is
      - evidence: a couple of facts backing the sentence
    """
    if use_appearances:
        rows = get_appearances_hotzones(label, limit=1)
    else:
        rows = get_label_hotzones(label, limit=1)

    top = rows[0] if rows else None
    if top is None:
        return None

    likely_zone = top["zone"]
    likely_room = current_room if current_room else None

    if likely_room:
        likely_location = f"probably in {likely_room} · {likely_zone}"
    else:
        likely_location = f"probably {likely_zone} of the frame"

    # Is it visible right now?
    active = get_active_now(limit=200)
    visible_now = any((a["label"] or "").strip().lower() == label.lower() for a in active)

    weight = top["weighted_sightings"]
    sightings = top["sightings"]
    if weight >= 50 or sightings >= 50:
        confidence_class = "high"
    elif weight >= 10 or sightings >= 10:
        confidence_class = "medium"
    else:
        confidence_class = "low"

    evidence = []
    if top["sightings"]:
        evidence.append(f"{top['sightings']}× sighting{'s' if top['sightings'] != 1 else ''} here")
    if top["avg_conf"] is not None:
        evidence.append(f"{round(top['avg_conf'] * 100)}% avg confidence")
    if top["last_seen"]:
        evidence.append(f"last seen {top['last_seen']}")

    return {
        "label": top["label"],
        "current_room": current_room,
        "likely_zone": likely_zone,
        "likely_room": likely_room,
        "likely_location": likely_location,
        "not_visible_now": not visible_now,
        "confidence_class": confidence_class,
        "evidence": evidence,
        "top_hotzone": top,
    }


def get_room_list() -> list[str]:
    """Known room names. Currently this is the app's current-room vocabulary.

    There is no rooms table yet — rooms are a read-time concept tied to the
    current-room setting. This helper exists so the frontend can show the
    current-room control a stable vocabulary to pick from (the labels it has
    seen are a reasonable start, plus any hard-coded common rooms).
    """
    return [
        "kitchen",
        "living room",
        "bedroom",
        "office",
        "hallway",
        "bathroom",
        "dining room",
        "front door",
        "porch",
        "garage",
        "backyard",
        "other",
    ]


def run_checks() -> None:
    """Sanity-check the hotzone helpers against the real memory.db."""
    db.create_database()
    print("Database:", db.DB_PATH)
    print("\n=== Hotzones (by detections) ===")
    for h in get_label_hotzones(limit=12):
        print(f"  {h['label']:10s} {h['zone']:12s} " +
              f"sightings={h['sightings']:4d} weight={h['weighted_sightings']:7.2f} " +
              f"last={h['last_seen']} conf={h['avg_conf']}")
    print("\n=== Hotzones (by appearances) ===")
    for h in get_appearances_hotzones(limit=12):
        print(f"  {h['label']:10s} {h['zone']:12s} " +
              f"visits={h['sightings']:4d} weight={h['weighted_sightings']:7.2f} " +
              f"last={h['last_seen']} conf={h['avg_conf']}")
    print("\n=== Active now ===")
    for a in get_active_now(limit=10):
        print(f"  {a['label']:10s} zone={a['zone']:12s} last={a['last_seen']} n={a['times_seen']}")
    print("\n=== Per-label prediction (kitchen) ===")
    rooms = get_room_list()
    for r in rooms[:3]:
        for label in ("phone", "laptop", "person", "charger", "bottle", "book"):
            p = get_label_room_hotzone(label, current_room=r)
            if p is None:
                continue
            print(f"  room={r:12s} {label:10s} -> {p['likely_location']} " +
                  f"(visible_now={p['not_visible_now']}, confidence={p['confidence_class']}, " +
                  f"sightings={p['top_hotzone']['sightings']})")


if __name__ == "__main__":
    run_checks()
