# Ambient Memory — Project Overview

> **One-liner:** A privacy-first, on-device "remember where everything is" system. A webcam watches a room, AI identifies objects in real time, and a dashboard lets you search *what was seen, when, and where* — without any video ever leaving your machine.

> **Search update:** Find now supports aliases and simple object/place/date queries, plus reversible sighting corrections. See [Search and corrections](SEARCH_AND_CORRECTIONS.md) for the current behavior, API, limitations, and verification commands. The older four-page description below predates the Find, My objects, Hotzones, and Corrections screens.

---

## 1. The Problem It Solves

Everyone knows the frustration: *"Where did I leave my keys / charger / inhaler?"*

Ambient Memory answers that question with software. It:

- **Watches a room** through a standard webcam.
- **Recognizes everyday objects** — keys, chargers, bottles, medicines, boxes, furniture — in real time.
- **Remembers events, not video.** It stores *facts* ("keys appeared at the desk at 14:32, left at 14:45"), never images or recordings.
- **Lets you search the past** — "when was the vape last seen?" or "where did the person go after the desk?"

### Key design principles

| Principle | What it means here |
|---|---|
| **Privacy-first** | All AI runs **locally** (Apple Silicon GPU). Nothing is uploaded; no cloud APIs, no stored video frames. |
| **Events, not footage** | Only text rows (label, time, position, confidence) go into the database. |
| **Always works** | The dashboard auto-falls back to a built-in **demo simulator** when the detector isn't running, so the UI is never a blank screen. |
| **Explainable** | The terminal shows a live "diary" of what the AI saw and why, and the DB can be inspected with plain CLI commands. |

---

## 2. What It Does (User-Facing Features)

### Live detection window (Python desktop app)
- Real-time object boxes + labels + confidence overlaid on the webcam feed.
- **~90 object classes** out of the box: people & wearables, electronics & chargers (the vocabulary is notably rich in cables/adapters), desk & carried items (keys, wallet), linen, kitchen items, boxes, furniture, and a **health & personal-care family** (vapes, inhalers, medicine bottles, first-aid kits…).
- **Night Mode** — one click enables CLAHE contrast enhancement for dim rooms.
- **Named zones** — draw a rectangle on the feed, name it ("my desk", "door"), and every detection gets translated into human-friendly locations ("middle-center", "my desk").

### Web dashboard (local web app)
Four pages, all live-polling:

| Page | What you see |
|---|---|
| **Dashboard** (`/`) | Stat cards (total detections, unique objects, most frequent, active now) + a scrolling live detection feed. |
| **Catalog** (`/catalog`) | Every object ever seen, grouped by label, with a search box. |
| **Diary** (`/appearances`) | The "movement diary": each object **visit** with first seen → last seen → when it left, and the zones it moved between. |
| **Zones** (`/zones`) | Draw, name, and delete zones on a 640×480 camera-space canvas. This is the app's **only write path**. |

---

## 3. Architecture (How the Pieces Fit)

```
┌────────────────────────── Your Mac ──────────────────────────┐
│                                                              │
│  Webcam                                                      │
│    │  frames                                                 │
│    ▼                                                         │
│  phase2_detector.py ──(confidence)──► clip_reclass.py        │
│  YOLO-World vision AI        verify/fix labels               │
│    │  confirmed events                                       │
│    ▼                                                         │
│  phase3_database.py  →  memory.db (SQLite)                   │
│    │  reads/writes                                           │
│    ▼                                                         │
│  phase4_api.py (FastAPI, http://127.0.0.1:8000)              │
│    │  JSON over HTTP                                         │
│    ▼                                                         │
│  frontend/ (React + Vite, http://localhost:5173)             │
│    live ⇄ demo-simulator fallback                            │
└──────────────────────────────────────────────────────────────┘
```

**Data flow in one sentence:** the webcam feed is scanned by an open-vocabulary vision model up to 5×/second; detections pass through a filter pipeline (plausibility → CLIP verification → stability tracking), confirmed events are written to a local SQLite database, and a FastAPI server exposes that history as JSON to a React dashboard.

### The pipeline in detail (phase2_detector.py)

Raw model output is deliberately **not** trusted. Four defenses run in sequence:

1. **Plausibility filter** — rejects boxes that are absurdly tiny (< 0.05% of the frame) or suspiciously full-frame.
2. **Situational CLIP re-classification** (`clip_reclass.py`) — CLIP (OpenAI's image-text model) re-checks crops **only within confused families** (e.g., towel vs curtain vs blanket). It can only swap a label to a sibling in the same family — it can never turn a towel into a "person". This is a cheap, targeted accuracy boost.
3. **Stability tracking** — boxes are tracked across scans by IoU (spatial overlap). A detection is only shown/logged once one label **dominates its recent history** (≥ 60% over 10 scans, minimum 5 scans). This kills flicker and random one-off mislabels.
4. **Motion plausibility** — things that shouldn't move (cupboard, shelf, table…) are rejected if their box "teleports" between scans.

Additional smoothing: confirmed objects linger for a grace period after leaving view, so boxes don't blink in and out.

---

## 4. Tech Stack

| Layer | Technology | Why |
|---|---|---|
| **Vision model** | YOLO-World (`yolov8s-world.pt`) via Ultralytics | **Open-vocabulary** detection — we define the class list in plain English, no retraining needed. |
| **Verification model** | OpenAI CLIP (`ViT-B/32`) | Zero-shot re-labeling of confused object families, also no training. |
| **Accelerator** | Apple Metal (MPS) | Runs both models on Mac GPU, fully offline. |
| **Camera** | OpenCV | 1280×720 capture; robust camera-open logic with timeout + macOS permission hints. |
| **Contrast enhancement** | CLAHE (OpenCV) | Makes detection viable in dim/night conditions. |
| **Storage** | SQLite (`memory.db`) | Zero-config local file DB; tables: `detections`, `appearances`, `zones`, `track_seq`. |
| **API** | FastAPI + Uvicorn | Auto-documented REST API (Swagger at `/docs`), CORS open for local dev. |
| **Frontend** | React 18 + TypeScript + Vite | Fast dev loop; typed API contract. |
| **Routing** | react-router v7 | Dashboard / Catalog / Diary / Zones. |
| **Styling** | Tailwind CSS v4 + Radix UI + shadcn-style components | Dark "neobrutalist" design system: hard black borders, offset shadows, signal orange + acid lime. |
| **Charts/motion** | Recharts, Framer Motion, lucide-react icons | Animated stats and transitions. |

**Language split:** Python 3 (detector + DB + API) and TypeScript/React (dashboard).

---

## 5. Repo Map (What Lives Where)

```
├── phase1_webcam.py        Phase 1 — bare webcam feed (proof camera works)
├── phase2_detector.py      Phase 2 — the main app: YOLO-World detection + filter pipeline + UI
├── clip_reclass.py         CLIP zero-shot re-classification (family-targeted)
├── phase3_database.py      Phase 3 — SQLite layer + CLI inspector (--stats/--recent/--search/--appearances)
├── phase4_api.py           Phase 4 — FastAPI server (health, stats, detections, appearances, search, zones)
├── diag_camera.py          Camera diagnostic helper
├── requirements.txt        Python dependencies
├── memory.db               The local event database (gitignored data file)
├── yolov8s-world.pt        Detector weights (checked in)
├── weights/                CLIP text-encoder weights (~338 MB, downloaded once)
└── frontend/
    ├── src/
    │   ├── ambient/        The backend contract layer
    │   │   ├── types.ts       Backend interface + all API types
    │   │   ├── api.ts         Real HTTP client (with defensive payload normalizers)
    │   │   ├── simulator.ts   In-browser fake backend (deterministic demo data)
    │   │   └── use-backend.tsx  Live ⇄ sim switcher (probes /health every 8 s)
    │   ├── pages/          Dashboard · Catalog · Diary · Zones
    │   ├── components/     AppShell + neobrutalist UI kit (StatCard, Panel, ZoneTrail…)
    │   └── hooks/use-poll.ts  Polling that pauses when the tab is hidden
    └── package.json
```

**Notable engineering details worth mentioning in a review:**

- **Clean contract layer.** Pages never know which backend they're talking to — both the real HTTP client and the simulator implement the same `Backend` TypeScript interface (`types.ts`).
- **Event diary, not a log dump.** The detector writes an "appearance" row per object *visit* (first seen / last seen / left at / where), not a row per frame. Read-time merging collapses brief flickers into one visit.
- **Zones are stored normalized** (0–1 fractions of frame), so they survive resolution changes.
- **Failure containment everywhere** — DB errors never break detection; camera open has an 8 s timeout with human-readable macOS guidance; API normalizers defend against malformed payloads.
- **No video, no cloud, no auth** — deliberately local, single-user, and auth-free.

---

## 6. How to Run It

### Backend (detector + API)

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt

# 1) Run the live detector (opens a window with boxes + labels)
.venv/bin/python phase2_detector.py

# 2) In a second terminal, serve the API for the dashboard
.venv/bin/python phase4_api.py          # → http://127.0.0.1:8000 (docs at /docs)
```

- Keyboard: `q` quit · `c` toggle Night Mode (CLAHE) · `z` add a zone.
- Inspect history without SQL: `.venv/bin/python phase3_database.py --stats` (also `--recent 20`, `--search keys`, `--appearances --active`).

### Frontend (dashboard)

```bash
cd frontend
npm install
npm run dev               # → http://localhost:5173
npx tsc -b --noEmit       # typecheck
```

The dashboard probes `http://127.0.0.1:8000/health`. **LIVE** pill = detector API running; **DEMO** pill = simulator with believable fake data (every feature still works). You can explore the full UI with zero Python running.

---

## 7. Current Status & Honest Limitations

**Status:** End-to-end MVP is working — camera → detection → filtering → DB → API → dashboard, including the demo fallback.

**Known limitations / next steps:**

- **macOS-only today** (MPS acceleration, AVFoundation camera backend). Linux/Windows would need device strings adjusted.
- **Single camera, single room.** No multi-cam support yet.
- **Open-vocabulary models trade precision for flexibility** — the CLIP + stability pipeline mitigates this, but mislabels are still possible. Tune `CONFIDENCE_THRESHOLD`, `CONFIRM_SCANS`, etc. in `phase2_detector.py` (all dials are at the top of the file).
- **CORS is open and there's no auth** — fine for localhost by design, but the API must not be exposed off-machine as-is.
- **`detections` table grows unbounded** — a retention policy would be a natural next step.
- **Automated coverage is focused on search and corrections** — camera/model accuracy still requires real-world validation.

---

## 8. Glossary (for non-ML folks)

- **YOLO-World** — a vision model that finds objects in an image and names them, without needing to be retrained for new object types.
- **CLIP** — a model that compares images to text; here used to double-check "is this crop really a towel and not a curtain?"
- **IoU (Intersection over Union)** — a measure of how much two rectangles overlap; used to follow the same object across frames.
- **CLAHE** — an image-contrast enhancement technique; the "Night Mode" of this project.
- **Appearance / visit** — one continuous period an object was visible, stored once instead of once per frame.
- **Zone** — a user-named region of the camera view used to translate pixel positions into human words like "my desk".
