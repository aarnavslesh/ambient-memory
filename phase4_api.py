"""Phase 4 — FastAPI server over memory.db.

Exposes everything the detector and database layer collect, over HTTP, so the
frontend (or any local client) can read live data and manage zones without
touching SQL. All reads/writes go through phase3_database — this file never
contains SQL.

Run:  .venv/bin/python phase4_api.py          # serves http://127.0.0.1:8000
Docs: http://127.0.0.1:8000/docs (Swagger UI, auto-generated)
"""
import time
import os
import sys
import json
import threading

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

import phase3_database as db
import phase3_hotzones as hz

# PID file the detector writes to so the API can track it
DETECTOR_PID_FILE = "/tmp/ambient_detector.pid"
# Heartbeat status file: writer runs in the detector; reader is the API + UI
DETECTOR_STATUS_FILE = "/tmp/ambient_detector_status.json"
def _is_detector_running() -> bool:
    """Check whether the detector process (as recorded by its PID file) is still alive."""
    if not os.path.exists(DETECTOR_PID_FILE):
        return False
    try:
        pid = int(open(DETECTOR_PID_FILE).read().strip())
        os.kill(pid, 0)  # signal 0 = exists check, doesn't send a signal
        return True
    except (ValueError, ProcessLookupError, PermissionError):
        return False

app = FastAPI(title="Ambient Memory API", version="0.1.1")

# Local dev: the frontend may run on any origin/port, so allow all. Tighten
# this if the API ever leaves localhost.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# When the detector exits, auto-shut down the API so the user doesn't
# have to manually kill it. Starts the monitor on uvicorn startup.
_shutdown_requested = False

def _monitor_detector_exit():
    global _shutdown_requested
    while not _shutdown_requested:
        if not _is_detector_running():
            print("[api] Detector process no longer running — shutting down API.")
            _shutdown_requested = True
            # Schedule shutdown after a brief delay so any in-flight requests can complete
            threading.Timer(2.0, _request_api_shutdown).start()
            break
        import time as _time
        _time.sleep(2.0)


def _request_api_shutdown():
    """Request the FastAPI process to shut down cleanly."""
    sys.exit(0)


if __name__ == "__main__":
    # Start the monitor thread when the API server starts running.
    # This way the API can be imported without immediately shutting down,
    # but the monitor activates as soon as uvicorn begins serving.
    monitor = threading.Thread(target=_monitor_detector_exit, daemon=True)
    monitor.start()
    
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=8000, log_level="warning")


@app.get("/health")
def health():
    return {"status": "ok",
            "time": time.strftime("%Y-%m-%d %H:%M:%S", time.gmtime()),
            "database": db.DB_PATH}


@app.get("/detector-status")
def detector_status():
    """Read the detector's heartbeat status file.

    Returns whether the detector is actively scanning, its current FPS,
    object count, and the labels it's currently tracking.
    """
    try:
        with open(DETECTOR_STATUS_FILE, "r") as f:
            status = json.load(f)
        return status
    except (FileNotFoundError, json.JSONDecodeError):
        return {"is_active": False, "fps": 0.0, "objects": 0, "labels": []}


@app.get("/stats")
def stats():
    """Summary: total detections, unique objects, most frequent, first/last."""
    return db.get_stats()


@app.get("/detections")
def detections(limit: int = 50, label: str | None = None,
               since: str | None = None):
    """Recent raw detections, newest first. Optional label substring + since."""
    rows = db.get_recent_detections(limit)
    if label:
        rows = [r for r in rows if label.lower() in r["label"].lower()]
    if since:
        rows = [r for r in rows if r["timestamp"] >= since]
    return rows


@app.get("/appearances")
def appearances(limit: int = 50, label: str | None = None,
                active: bool = False, merged: bool = True):
    """Object visits (the movement trail). Each row gains a friendly zone name
    for its first and last box."""
    rows = db.get_appearances(label=label, active_only=active,
                              limit=limit, merged=merged)
    for r in rows:
        first_box = (r["first_x1"], r["first_y1"], r["first_x2"], r["first_y2"])
        last_box = (r["last_x1"], r["last_y1"], r["last_x2"], r["last_y2"])
        r["zone_first"] = db.zone_for_box(first_box)
        r["zone_last"] = db.zone_for_box(last_box)
    return rows


@app.get("/search")
def search(label: str = Query(..., min_length=1), since: str | None = Query(default=None)):
    """Find detections whose label contains `label` (partial, case-insensitive).

    If `since` is given, only return detections at or after that timestamp.
    """
    return db.search_by_label(label, since)


@app.get("/zones")
def zones():
    return db.get_zones()


class ZoneIn(BaseModel):
    name: str
    x1: int
    y1: int
    x2: int
    y2: int


@app.post("/zones")
def add_zone(zone: ZoneIn):
    """Add (or update) a named zone. Coordinates are pixels in 1280x720 space."""
    db.add_zone(zone.name, (zone.x1, zone.y1, zone.x2, zone.y2))
    return {"added": zone.name}


@app.delete("/zones/{name}")
def remove_zone(name: str):
    ok = db.remove_zone(name)
    if not ok:
        raise HTTPException(status_code=404, detail=f"No zone named '{name}'")
    return {"removed": name}


@app.get("/hotzones")
def hotzones(label: str | None = None, use_appearances: bool = Query(True)):
    """Per-label heatzones: where each object is usually seen on the frame.

    Returns one row per (label, zone) pair, ranked by a recency-weighted count
    of sightings. When `label` is set, returns only that label's hotzones.
    The `use_appearances` flag switches between raw-detection hotzones and
    visit-based hotzones (the latter treat one long visit as one piece of
    evidence instead of many frame detections).
    """
    if use_appearances:
        rows = hz.get_appearances_hotzones(label=label, limit=60)
    else:
        rows = hz.get_label_hotzones(label=label, limit=60)
    # Attach the zone geometry for the frontend heatmap overlay.
    zones = {z["name"]: z for z in db.get_zones()}
    for r in rows:
        z = zones.get(r["zone"]) if r["zone"] in zones else None
        if z is not None:
            r["zone_x"] = z["nx1"]
            r["zone_y"] = z["ny1"]
            r["zone_w"] = z["nx2"] - z["nx1"]
            r["zone_h"] = z["ny2"] - z["ny1"]
        else:
            # Grid zone: map the named grid cell back to rough frame fractions.
            r["zone_x"], r["zone_y"], r["zone_w"], r["zone_h"] = _grid_zone_rect(r["zone"])
    return rows


@app.get("/active-now")
def active_now():
    """Objects currently in view (active appearances) with their present zone."""
    return hz.get_active_now(limit=120)


@app.get("/room-hotzone")
def room_hotzone(label: str = Query(..., min_length=1),
                 current_room: str | None = None,
                 use_appearances: bool = Query(True)):
    """Where is this object likely to be right now?

    Returns the top hotzone for `label`, plus a softly-worded location sentence
    that incorporates the current room when the app has set one. The response
    flags `not_visible_now` when the object is not in the current frame, so the
    frontend can decide whether to present a prediction at all.
    """
    return hz.get_label_room_hotzone(
        label, current_room=current_room, use_appearances=use_appearances,
    )


@app.get("/rooms")
def rooms():
    """Common room vocabulary for the current-room control."""
    return {"rooms": hz.get_room_list()}


def _grid_zone_rect(zone_name: str) -> tuple[float, float, float, float]:
    """Approximate frame-fraction rectangle for a named 3x3 grid zone."""
    try:
        row, col = zone_name.split("-", 1)
    except ValueError:
        return (0.0, 0.0, 1.0, 1.0)
    row_frac = {"top": (0.0, 0.333), "middle": (0.333, 0.667), "bottom": (0.667, 1.0)}
    col_frac = {"left": (0.0, 0.333), "center": (0.333, 0.667), "right": (0.667, 1.0)}
    ry1, ry2 = row_frac.get(row, (0.0, 1.0))
    cx1, cx2 = col_frac.get(col, (0.0, 1.0))
    return (cx1, ry1, cx2 - cx1, ry2 - ry1)


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=8000, log_level="warning")
