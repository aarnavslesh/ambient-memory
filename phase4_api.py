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
import json
from datetime import datetime, timezone
from typing import Annotated, Literal

from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator, model_validator

import phase3_database as db
import phase3_hotzones as hz
import phase3_search as search_db

# PID file the detector writes to so the API can track it
DETECTOR_PID_FILE = "/tmp/ambient_detector.pid"
# Heartbeat status file: writer runs in the detector; reader is the API + UI
DETECTOR_STATUS_FILE = "/tmp/ambient_detector_status.json"
def _is_detector_running() -> bool:
    """Check whether the detector process (as recorded by its PID file) is still alive."""
    if not os.path.exists(DETECTOR_PID_FILE):
        return False
    try:
        with open(DETECTOR_PID_FILE) as f:
            pid = int(f.read().strip())
        os.kill(pid, 0)  # signal 0 = exists check, doesn't send a signal
        return True
    except (ValueError, OSError):
        return False

app = FastAPI(title="Ambient Memory API", version="0.1.1")

# Serve saved detection snapshots so the browser can show them from image_path.
SNAPSHOTS_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "snapshots")
if os.path.isdir(SNAPSHOTS_DIR):
    app.mount("/snapshots", StaticFiles(directory=SNAPSHOTS_DIR), name="snapshots")

# Serve user-uploaded zone photos.
PHOTO_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "zone-photos")
os.makedirs(PHOTO_DIR, exist_ok=True)
app.mount("/zone-photos", StaticFiles(directory=PHOTO_DIR), name="zone-photos")

# Local dev: the frontend may run on any origin/port, so allow all. Tighten
# this if the API ever leaves localhost.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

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
        age = time.time() - datetime.strptime(status["last_detection"], "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc).timestamp()
        if not _is_detector_running() or not 0 <= age <= 30:
            raise ValueError("stale heartbeat")
        return status
    except (OSError, ValueError, KeyError, TypeError):
        return {"is_active": False, "fps": 0.0, "objects": 0, "labels": []}


@app.get("/stats")
def stats():
    """Summary: total detections, unique objects, most frequent, first/last."""
    return db.get_stats()


@app.get("/detections")
def detections(limit: Annotated[int, Query(ge=1, le=500)] = 50, label: str | None = None,
               since: str | None = None):
    """Recent raw detections, newest first. Optional label substring + since."""
    rows = db.get_recent_detections(limit, label, since)
    return rows


@app.get("/latest-images")
def latest_images():
    """Newest saved photo path per object label, for UI thumbnails."""
    return db.get_latest_images()


@app.get("/appearances")
def appearances(limit: Annotated[int, Query(ge=1, le=500)] = 50, label: str | None = None,
                active: bool = False, merged: bool = True):
    """Object visits (the movement trail). Each row gains a friendly zone name
    for its first and last box."""
    rows = db.get_appearances(label=label, active_only=active,
                              limit=limit, merged=merged)
    for r in rows:
        first_box = (r["first_x1"], r["first_y1"], r["first_x2"], r["first_y2"])
        last_box = (r["last_x1"], r["last_y1"], r["last_x2"], r["last_y2"])
        r["zone_first"] = r.get("corrected_zone") or db.zone_for_box(first_box)
        r["zone_last"] = r.get("corrected_zone") or db.zone_for_box(last_box)
    return rows


@app.get("/search")
def search(label: str = Query(..., min_length=1), since: str | None = Query(default=None)):
    """Find detections whose label contains `label` (partial, case-insensitive).

    If `since` is given, only return detections at or after that timestamp.
    """
    return db.search_by_label(label, since)


@app.get("/find")
def find(label: str | None = Query(None, max_length=120),
         zone: str | None = Query(None, max_length=120),
         since: str | None = None, until: str | None = None,
         limit: int = Query(100, ge=1, le=500)):
    """Search labels, named places and UTC observation times; corrections apply first."""
    try:
        for value in (since, until):
            if value:
                if datetime.strptime(value, "%Y-%m-%d %H:%M:%S").strftime("%Y-%m-%d %H:%M:%S") != value:
                    raise ValueError()
        if since and until and since >= until:
            raise ValueError()
    except ValueError:
        raise HTTPException(422, "Use UTC YYYY-MM-DD HH:MM:SS timestamps with since before until")
    return search_db.find_sightings(label=label, zone=zone, since=since, until=until, limit=limit)


class CorrectionIn(BaseModel):
    label: str | None = Field(None, max_length=120)
    zone: str | None = Field(None, max_length=120)
    dismissed: bool = False

    @field_validator("label", "zone")
    @classmethod
    def clean_text(cls, value):
        if value is not None:
            value = " ".join(value.split())
            if not value:
                raise ValueError("Use null to retain the original value")
        return value


@app.get("/corrections")
def corrections():
    return search_db.find_sightings(limit=500, corrections_only=True)


@app.put("/corrections/{kind}/{target_id}", status_code=204)
def correct_sighting(kind: Literal["detection", "appearance"], target_id: int, correction: CorrectionIn):
    try:
        search_db.save_correction(kind, target_id, **correction.model_dump())
    except LookupError as exc:
        raise HTTPException(404, str(exc))


@app.delete("/corrections/{kind}/{target_id}", status_code=204)
def undo_correction(kind: Literal["detection", "appearance"], target_id: int):
    search_db.undo_correction(kind, target_id)


@app.get("/zones")
def zones():
    return db.get_zones()


class ZoneIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    x1: int = Field(ge=0, le=1280)
    y1: int = Field(ge=0, le=720)
    x2: int = Field(ge=0, le=1280)
    y2: int = Field(ge=0, le=720)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value):
        value = value.strip()
        if not value:
            raise ValueError("Zone name is required")
        return value

    @model_validator(mode="after")
    def nonempty(self):
        if self.x1 == self.x2 or self.y1 == self.y2:
            raise ValueError("Draw a rectangle with nonzero width and height")
        return self


@app.post("/zones")
def add_zone(zone: ZoneIn):
    """Add (or update) a named zone. Coordinates are pixels in 1280x720 space."""
    db.add_zone(zone.name, (zone.x1, zone.y1, zone.x2, zone.y2))
    hz._zones_cache = None
    return {"added": zone.name}


@app.delete("/zones/{name}")
def remove_zone(name: str):
    ok = db.remove_zone(name)
    hz._zones_cache = None
    if not ok:
        raise HTTPException(status_code=404, detail=f"No zone named '{name}'")
    return {"removed": name}


@app.post("/zones/upload-photo")
async def upload_zone_photo(file: UploadFile = File(...)):
    """Upload a room photo. Creates a photo-only zone named after the file
    (or updates that zone's photo). Returns the relative path."""
    import secrets
    ext = os.path.splitext(file.filename or "")[1].lower() or ".jpg"
    if ext not in {".jpg", ".jpeg", ".png", ".webp", ".gif"}:
        raise HTTPException(400, "Only image files are allowed")
    token = secrets.token_hex(4)
    stamp = int(time.time())
    rel = f"zone-photos/{stamp}_{token}{ext}"
    dest = os.path.join(PHOTO_DIR, os.path.basename(rel))
    data = await file.read()
    with open(dest, "wb") as f:
        f.write(data)
    # Derive a zone name from the original filename (without extension)
    stem = os.path.splitext(os.path.basename(file.filename or "photo"))[0] or "photo"
    db.add_zone(stem, None, photo_path=rel)
    hz._zones_cache = None
    return {"photo_path": rel, "original_name": file.filename}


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
        if z is not None and z.get("nx1") is not None and z.get("nx2") is not None \
           and z.get("ny1") is not None and z.get("ny2") is not None:
            r["zone_x"] = z["nx1"]
            r["zone_y"] = z["ny1"]
            r["zone_w"] = z["nx2"] - z["nx1"]
            r["zone_h"] = z["ny2"] - z["ny1"]
        else:
            # Grid zone or photo-only zone: map back to rough frame fractions.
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
