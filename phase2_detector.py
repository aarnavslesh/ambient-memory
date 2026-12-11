import cv2
import threading
import time
import os
import json
import certifi
from collections import deque

from pathlib import Path

from ultralytics import YOLO

# python.org Python builds lack some root CAs; this lets CLIP weights download
os.environ.setdefault("SSL_CERT_FILE", certifi.where())

# CWD-independent paths: model + CLIP weights live next to this file, so the
# app can be launched from anywhere without re-downloading anything.
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
WORLD_MODEL_PATH = os.path.join(BASE_DIR, "yolov8s-world.pt")

import ultralytics.utils as _u_utils  # noqa: E402  (after env setup above)
# ultralytics resolves WEIGHTS_DIR against the CWD by default; pin it absolute
# so YOLO-World finds its CLIP text-encoder weights (338 MB) from any launch
# directory instead of re-downloading them into the CWD.
_u_utils.WEIGHTS_DIR = Path(BASE_DIR) / "weights"

# --- Settings (the accuracy/speed dial lives here) ---
DEVICE = "mps"                     # Apple Silicon GPU
CONFIDENCE_THRESHOLD = 0.35        # open-vocabulary confidences run lower than COCO's
IMG_SIZE = 960                     # 960 = 1.5x linear res: farther/smaller objects
SCAN_RATE_HZ = 5.0                 # ceiling on scans per second
STATUS_INTERVAL = 1.0              # seconds between terminal status lines
CONFIRM_SCANS = 5                  # consecutive scans a class must appear in before it shows
KEEP_SCANS = 3                     # scans a confirmed class stays visible after disappearing

# --- Autonomous mislabel defenses ---
ENABLE_CLIP_RECLASS = True         # situational CLIP: family-targeted crops only
ENABLE_STABILITY = True            # per-region label-consistency gate
ENABLE_PLAUSIBILITY = True         # size & motion plausibility

STABILITY_WINDOW = 10              # labels remembered per spatial track
STABILITY_MIN = 0.6                # min share of the dominant label for a track to be stable
TRACK_IOU = 0.3                    # IoU threshold to match a detection to a track
MAX_TRACK_AGE = 5                  # scans before an unmatched track expires

MIN_BOX_AREA_FRAC = 0.0005         # reject boxes smaller than 0.05% of the frame
MAX_BOX_AREA_FRAC = 0.95           # reject boxes covering nearly the whole frame
STATIONARY_LABELS = {"cupboard", "cabinet", "kitchen cabinet", "shelf", "wardrobe",
                     "closet", "drawer", "table", "desk", "sofa", "lamp", "chair",
                     "plant", "trash can"}
MOTION_MAX_FRAC = 0.3              # max center displacement per scan for stationary labels
ENABLE_DB_LOG = True               # Phase 3: log confirmed detections to memory.db
DB_HEARTBEAT_S = 10.0              # refresh an appearance's last_seen at most this often
DB_MOVE_FRAC = 0.1                 # center move (frac of frame width) that logs a move
ENABLE_CLAHE = True                # default state; toggle live with the 'c' key
CLAHE_CLIP_LIMIT = 2.0
CLAHE_TILE_GRID = (8, 8)
WINDOW_NAME = "Ambient Memory"

# --- Object vocabulary (YOLO-World open-vocabulary) ---
CLASSES = [
    # people & wearables
    "person", "glasses", "watch", "hat", "shoes", "clothes", "shirt", "jacket",
    # electronics & chargers
    "charger", "power adapter", "usb cable", "cable", "plug", "wire",
    "power brick", "extension cord", "charging cable", "charging cord",
    "power cord", "electrical cord", "headphone wire", "remote", "phone",
    "laptop", "tablet", "keyboard", "mouse", "headphones", "earbuds",
    "light switch", "switch", "lamp", "fan", "tubelight", "ceiling fan",
    "table lamp", "bulb",
    # desk & carried items
    "book", "notebook", "paper", "pen", "keys", "wallet", "bag", "backpack",
    "purse",
    # home & linen
    "towel", "towel rack", "blanket", "pillow", "bed pillow", "cushion",
    "curtain", "t-shirt", "sweater", "sock", "chair", "sofa", "table",
    "desk", "plant",
    # toys
    "teddy bear", "plush toy",
    # furniture & storage
    "cupboard", "cabinet", "kitchen cabinet", "shelf", "wardrobe", "closet",
    "drawer",
    # kitchen
    "bottle", "water bottle", "plastic bottle", "soda can", "cup", "mug",
    "coffee mug", "tea cup", "glass", "plate", "dinner plate", "bowl",
    "kettle", "pan", "pot", "cutting board",
    # containers & cleaning
    "box", "cardboard box", "shipping box", "packaging box", "storage box",
    "moving box", "tissue box", "shoe box", "carton", "plastic bag",
    "trash can", "garbage bag", "toothbrush", "soap", "sponge", "tissue",
    # health & personal (vapes, e-cigs, inhalers, meds)
    "vape", "vape pen", "e-cigarette", "electronic cigarette", "cigarette",
    "cigarette pack", "lighter", "ashtray", "inhaler", "asthma inhaler",
    "asthma pump", "medicine bottle", "pill bottle", "pills", "first aid kit",
    "bandage", "thermometer", "face mask",
]
CLASSES_SET = set(CLASSES)

# --- Situational CLIP: family-targeted re-classification ---
# Each family re-labels only crops whose current label is in `labels`, using its
# own tight `prompts` set — CLIP can only swap within the family, never to
# person/phone/etc. The system calls CLIP; CLIP never calls itself.
CLIP_FAMILIES = {
    "linen": {
        "labels": {"towel", "curtain", "t-shirt", "shirt", "clothes", "jacket",
                   "blanket", "pillow", "bed pillow", "cushion", "sweater",
                   "sock", "teddy bear", "plush toy"},
        "prompts": ["towel", "curtain", "t-shirt", "shirt", "clothes", "jacket",
                    "blanket", "pillow", "bed pillow", "cushion", "sweater",
                    "sock", "teddy bear", "plush toy", "doll", "fabric"],
    },
    "wire": {
        "labels": {"wire", "cable", "usb cable", "charging cable", "charging cord",
                   "power cord", "electrical cord", "headphone wire", "plug",
                   "power brick"},
        "prompts": ["wire", "cable", "usb cable", "power cord", "electrical wire",
                    "charging cable", "string", "rope", "plug", "connector"],
    },
    "box": {
        "labels": {"box", "cardboard box", "shipping box", "packaging box",
                   "storage box", "moving box", "tissue box", "shoe box", "carton",
                   "plastic bag", "garbage bag"},
        "prompts": ["box", "cardboard box", "shipping box", "storage box",
                    "moving box", "tissue box", "shoe box", "carton", "plastic bag",
                    "garbage bag", "container", "package"],
    },
    "carried": {
        "labels": {"keys", "wallet", "purse", "bag", "backpack", "watch"},
        "prompts": ["keys", "keychain", "wallet", "purse", "bag", "backpack",
                    "watch", "bracelet"],
    },
    "electronics": {
        "labels": {"fan", "lamp", "light switch", "switch", "tubelight",
                   "ceiling fan", "table lamp", "bulb"},
        "prompts": ["fan", "ceiling fan", "table fan", "lamp", "table lamp",
                    "floor lamp", "light switch", "switch", "tubelight",
                    "tube light", "fluorescent light", "bulb", "light",
                    "appliance"],
    },
    "kitchen": {
        "labels": {"bottle", "water bottle", "plastic bottle", "cup", "mug",
                   "coffee mug", "tea cup", "glass", "plate", "dinner plate",
                   "bowl", "soda can"},
        "prompts": ["bottle", "water bottle", "plastic bottle", "cup", "mug",
                    "coffee mug", "tea cup", "glass", "plate", "dinner plate",
                    "bowl", "can", "container"],
    },
    "health": {
        "labels": {"vape", "vape pen", "e-cigarette", "electronic cigarette",
                   "cigarette", "cigarette pack", "lighter", "ashtray",
                   "inhaler", "asthma inhaler", "asthma pump", "medicine bottle",
                   "pill bottle", "pills", "first aid kit", "bandage",
                   "thermometer", "face mask"},
        "prompts": ["vape", "vape pen", "e-cigarette", "electronic cigarette",
                    "cigarette", "cigarette pack", "lighter", "ashtray",
                    "inhaler", "asthma inhaler", "asthma pump", "medicine bottle",
                    "pill bottle", "pills", "first aid kit", "bandage",
                    "thermometer", "face mask", "pen", "remote"],
    },
}

clahe_enabled = ENABLE_CLAHE       # runtime flag, flipped by the button or 'c' key

world_model = None                 # the one and only detector


def get_world_model():
    """Load YOLO-World once with the CLASSES prompts."""
    global world_model
    if world_model is None:
        print("Loading YOLO-World model...")
        world_model = YOLO(WORLD_MODEL_PATH)
        world_model.set_classes(CLASSES)
        print(f"YOLO-World ready: {len(CLASSES)} classes")
    return world_model


clahe = cv2.createCLAHE(clipLimit=CLAHE_CLIP_LIMIT, tileGridSize=CLAHE_TILE_GRID)

# --- Shared state between main loop and scan worker ---
# Each entry: (x1, y1, x2, y2, label, confidence)
scan_results = []
scan_rate = 0.0                    # measured scans/sec (updated by worker)
scan_lock = threading.Lock()

latest_frame = None
frame_lock = threading.Lock()

last_reported = None               # label set from the last terminal report
stop_event = threading.Event()

confirm_counts = {}                # label -> consecutive scans seen (worker thread only)
miss_counts = {}                   # label -> consecutive scans missed after confirmation
last_detections = {}               # label -> last-known detection, for grace-period redraw

tracks = []                        # spatial tracks for label-stability (worker thread only)
scan_count = 0                     # monotonically increasing scan counter

btn_rect = (0, 0, 0, 0)            # Night Mode button rect, updated each frame

zone_mode = False                  # 'z' toggles zone placement
zone_drag = None                   # (x1, y1, x2, y2) while dragging
zone_pending = None                # completed rect, waiting for a terminal name


def preprocess(frame):
    """Optional CLAHE contrast enhancement before inference."""
    if not clahe_enabled:
        return frame
    lab = cv2.cvtColor(frame, cv2.COLOR_BGR2LAB)
    l, a, b = cv2.split(lab)
    l = clahe.apply(l)
    return cv2.cvtColor(cv2.merge((l, a, b)), cv2.COLOR_LAB2BGR)


def update_smoothing(found):
    """Flicker filter: only keep classes seen in CONFIRM_SCANS consecutive scans,
    and let confirmed classes linger up to KEEP_SCANS scans after disappearing."""
    seen_labels = {label for *_, label, _ in found}

    for det in found:
        last_detections[det[4]] = det

    for label in seen_labels:
        confirm_counts[label] = confirm_counts.get(label, 0) + 1
        miss_counts[label] = 0

    for label in list(confirm_counts):
        if label not in seen_labels:
            if confirm_counts[label] >= CONFIRM_SCANS:
                miss_counts[label] = miss_counts.get(label, 0) + 1
                if miss_counts[label] > KEEP_SCANS:
                    del confirm_counts[label]
                    del miss_counts[label]
                    last_detections.pop(label, None)
            else:
                confirm_counts[label] = 0  # streak broke before confirmation
                miss_counts[label] = 0

    # Current-scan detections that have confirmed
    shown = {det[4]: det for det in found if confirm_counts.get(det[4], 0) >= CONFIRM_SCANS}
    # Confirmed labels in their grace period, redrawn from the last-known detection
    for label, det in last_detections.items():
        if confirm_counts.get(label, 0) >= CONFIRM_SCANS and label not in shown:
            shown[label] = det

    return list(shown.values())


def log_confirmed(dets, frame_shape, frame=None):
    """Phase 3: write the confirmed detection set to memory.db.

    Fired only when the confirmed label set CHANGES (appearance, label swap,
    or re-confirmation) — never on the 1 s status tick — so the DB reads like
    a diary of events instead of filling with identical rows. A DB failure
    must never break detection, hence the guard.
    """
    if not ENABLE_DB_LOG or not dets:
        return
    try:
        import phase3_database as db
        for x1, y1, x2, y2, label, conf in dets:
            db.log_detection(label, conf, (x1, y1, x2, y2), frame_shape, frame=frame)
    except Exception as e:
        print(f"[db] log error: {e}")


def db_new_track_id():
    """Allocate a globally-unique track id from the DB (across restarts)."""
    try:
        import phase3_database as db
        return db.new_track_id()
    except Exception as e:
        print(f"[db] track id error: {e}")
        return None


def db_upsert_track(track, label, box, conf):
    """Create/refresh the DB appearance row for a stability track."""
    if track.get("id") is None:
        return
    try:
        import phase3_database as db
        db.upsert_appearance(track["id"], label, box, conf=conf)
    except Exception as e:
        print(f"[db] appearance error: {e}")


def db_close_track(track):
    """Mark the track's appearance as left."""
    if track.get("id") is None:
        return
    try:
        import phase3_database as db
        db.close_appearance(track["id"])
    except Exception as e:
        print(f"[db] close error: {e}")


def run_scan(frame):
    """Run one YOLO-World scan on the given frame; cache confirmed detections."""
    global scan_results, last_reported

    frame = preprocess(frame)
    results = get_world_model().predict(frame, device=DEVICE, imgsz=IMG_SIZE,
                                        verbose=False, max_det=20)
    h, w = frame.shape[:2]

    found = []
    for r in results:
        for box in r.boxes:
            label = r.names[int(box.cls[0])]
            conf = float(box.conf[0])
            if label in CLASSES_SET and conf > CONFIDENCE_THRESHOLD:
                # .tolist() pulls coordinates off the MPS tensor explicitly
                x1, y1, x2, y2 = map(int, box.xyxy[0].tolist())

                # Clamp to frame bounds so boxes never draw off-canvas
                x1, y1 = max(0, x1), max(0, y1)
                x2, y2 = min(w, x2), min(h, y2)
                if x2 - x1 < 2 or y2 - y1 < 2:
                    continue

                found.append((x1, y1, x2, y2, label, conf))

    shown = process_detections(frame, found, CONFIDENCE_THRESHOLD)

    with scan_lock:
        scan_results = shown

    # Terminal output only when the confirmed set changes, to avoid spam
    current = {label for *_, label, _ in shown}
    if current != last_reported:
        last_reported = current
        if current:
            summary = ", ".join(f"{label} ({conf:.0%})" for *_, label, conf in shown)
            print(f"[{time.strftime('%H:%M:%S')}] Detected: {summary}")
            log_confirmed(shown, frame.shape, frame=frame)
        else:
            print(f"[{time.strftime('%H:%M:%S')}] Nothing in watchlist")


def _box_iou(a, b):
    """Intersection-over-union of two (x1, y1, x2, y2) boxes."""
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


def _center(box):
    return ((box[0] + box[2]) / 2, (box[1] + box[3]) / 2)


def apply_plausibility(dets, frame_shape):
    """Stage 3 (size): reject absurdly tiny or full-frame boxes."""
    h, w = frame_shape[:2]
    area = h * w
    kept = []
    for x1, y1, x2, y2, label, conf in dets:
        frac = (max(0, x2 - x1) * max(0, y2 - y1)) / area if area else 0.0
        if MIN_BOX_AREA_FRAC <= frac <= MAX_BOX_AREA_FRAC:
            kept.append((x1, y1, x2, y2, label, conf))
    return kept


def update_stability(found, frame_shape):
    """Per-region label-consistency gate with motion check.

    Tracks detections by IoU across scans. A track is trustworthy only when one
    label dominates its recent history (STABILITY_MIN over STABILITY_WINDOW) and
    it has been seen for at least CONFIRM_SCANS scans. 'Stationary' labels that
    teleport between scans (motion check) are not counted and expire.
    """
    global tracks, scan_count
    scan_count += 1
    fw = frame_shape[1]

    used = [False] * len(found)
    for t in tracks:
        t["age"] += 1
        best, best_iou = None, TRACK_IOU
        for i, det in enumerate(found):
            if used[i]:
                continue
            iou = _box_iou(t["box"], det[:4])
            if iou > best_iou:
                best_iou, best = iou, i
        if best is not None:
            used[best] = True
            det = found[best]

            move_ok = True
            if det[4] in STATIONARY_LABELS:
                (cx1, cy1), (cx2, cy2) = _center(t["box"]), _center(det[:4])
                disp = ((cx2 - cx1) ** 2 + (cy2 - cy1) ** 2) ** 0.5
                move_ok = disp <= MOTION_MAX_FRAC * fw

            if move_ok:
                t["box"] = det[:4]
                t["age"] = 0
                t["history"].append(det[4])
                t["last_conf"] = det[5]
            # otherwise the track stalls (no history update) and will expire

    for i, det in enumerate(found):
        if not used[i]:
            new_track = {"box": det[:4], "age": 0,
                         "history": deque([det[4]], maxlen=STABILITY_WINDOW),
                         "last_conf": det[5]}
            if ENABLE_DB_LOG:
                new_track["id"] = db_new_track_id()
            tracks.append(new_track)

    # Phase 3: close DB appearances for trusted tracks that are expiring
    expiring = [t for t in tracks if t["age"] > MAX_TRACK_AGE and t.get("db_open")]
    for t in expiring:
        db_close_track(t)

    tracks[:] = [t for t in tracks if t["age"] <= MAX_TRACK_AGE]

    # Trustworthy labels per track: enough history + dominant label share
    trusted = []  # (label, last_box, last_conf, age)
    for t in tracks:
        hist = t["history"]
        if len(hist) < CONFIRM_SCANS:
            continue
        dominant = max(set(hist), key=hist.count)
        if hist.count(dominant) / len(hist) >= STABILITY_MIN:
            t["dominant"] = dominant
            trusted.append((dominant, t["box"], t.get("last_conf", 0.0), t["age"]))

    # Phase 3: persist trusted tracks into the appearances table — on first
    # trust, on a significant move, or on the heartbeat (keeps last_seen fresh
    # without writing every scan).
    if ENABLE_DB_LOG:
        now_t = time.time()
        for t in tracks:
            dom = t.get("dominant")
            if dom is None:
                continue
            box = t["box"]
            if not t.get("db_open"):
                db_upsert_track(t, dom, box, t.get("last_conf", 0.0))
                t["db_open"], t["db_box"], t["last_db_write"] = True, box, now_t
                continue
            (cx1, cy1), (cx2, cy2) = _center(box), _center(t["db_box"])
            moved = ((cx2 - cx1) ** 2 + (cy2 - cy1) ** 2) ** 0.5 > DB_MOVE_FRAC * fw
            if moved or now_t - t.get("last_db_write", 0) >= DB_HEARTBEAT_S:
                db_upsert_track(t, dom, box, t.get("last_conf", 0.0))
                t["db_box"], t["last_db_write"] = box, now_t

    # Current detections belonging to a trusted (label, region)
    kept = []
    for det in found:
        for label, box, _, _ in trusted:
            if label == det[4] and _box_iou(box, det[:4]) > TRACK_IOU:
                kept.append(det)
                break

    # Grace: trusted tracks not seen this scan stay visible for KEEP_SCANS scans,
    # redrawn from their last-known box (mirrors the smoothing grace period)
    for label, box, conf, age in trusted:
        if 0 < age <= KEEP_SCANS:
            kept.append((box[0], box[1], box[2], box[3], label, conf))

    return kept


def process_detections(frame, found, conf_thresh):
    """Full filter pipeline: plausibility -> situational CLIP -> stability
    (or the label-based smoothing fallback when stability is disabled)."""
    if ENABLE_PLAUSIBILITY:
        found = apply_plausibility(found, frame.shape)

    if ENABLE_CLIP_RECLASS and found:
        from clip_reclass import reclassify_by_family  # local import: feature removable
        for family in CLIP_FAMILIES.values():
            found = reclassify_by_family(frame, found, family["labels"], family["prompts"])

    # Stability subsumes the label-based flicker filter when enabled: it needs the
    # raw per-scan stream to build region history, so it runs on `found` directly
    # and provides its own 5-scan confirmation + grace period.
    if ENABLE_STABILITY:
        return update_stability(found, frame.shape)
    return update_smoothing(found)


DETECTOR_STATUS_FILE = "/tmp/ambient_detector_status.json"

def _write_detector_status(active=True):
    """Publish one atomic snapshot of the actual scan results."""
    with scan_lock:
        dets = list(scan_results) if active else []
        rate = scan_rate if active else 0.0
    labels = list(dict.fromkeys(label for *_, label, _ in dets))
    try:
        status = {
            "is_active": active,
            "fps": round(rate, 1),
            "objects": len(dets),
            "last_detection": time.strftime("%Y-%m-%d %H:%M:%S", time.gmtime()),
            "labels": labels,
        }
        with open(DETECTOR_STATUS_FILE + ".tmp", "w") as f:
            json.dump(status, f)
        os.replace(DETECTOR_STATUS_FILE + ".tmp", DETECTOR_STATUS_FILE)
    except Exception:
        pass  # best-effort only


def scan_worker():
    """Background thread: scans the latest frame at up to SCAN_RATE_HZ."""
    global scan_rate
    min_interval = 1.0 / SCAN_RATE_HZ
    import json

    while not stop_event.is_set():
        start = time.time()

        with frame_lock:
            frame = latest_frame

        if frame is not None:
            run_scan(frame.copy())

        elapsed = time.time() - start
        with scan_lock:
            scan_rate = 1.0 / max(min_interval, elapsed)
        if frame is not None:
            _write_detector_status()

        remaining = min_interval - elapsed
        if remaining > 0:
            time.sleep(remaining)


def draw_detections(frame, dets):
    """Draw cached bounding boxes and labels on a frame."""
    h = frame.shape[0]
    for x1, y1, x2, y2, label, conf in dets:
        cv2.rectangle(frame, (x1, y1), (x2, y2), (0, 255, 0), 3)

        text = f"{label} {conf:.0%}"
        (tw, th), _ = cv2.getTextSize(text, cv2.FONT_HERSHEY_SIMPLEX, 0.7, 2)

        # Label sits above the box; flip below it when the box hugs the top
        # edge, and clamp so the label never draws off-canvas.
        if y1 - th - 10 >= 0:
            ly1 = y1 - th - 10
        else:
            ly1 = y2 + 5
        ly1 = min(max(ly1, 0), max(h - th - 10, 0))
        baseline = min(ly1 + th + 5, max(h - 5, 0))

        cv2.rectangle(frame, (x1, ly1), (x1 + tw + 10, ly1 + th + 10), (0, 255, 0), -1)
        cv2.putText(frame, text, (x1 + 5, baseline),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 0, 0), 2)


def _hit(rect, x, y):
    """True if (x, y) is inside the button rect."""
    bx, by, bw, bh = rect
    return bw > 0 and bx <= x <= bx + bw and by <= y <= by + bh


def draw_button(frame):
    """Draw the clickable Night Mode button in the top-right corner."""
    global btn_rect
    h, w = frame.shape[:2]
    bw, bh = 190, 36
    bx, by = w - bw - 10, 10
    btn_rect = (bx, by, bw, bh)

    if clahe_enabled:
        fill, text_color, label = (0, 180, 255), (0, 0, 0), "Night Mode: ON"
    else:
        fill, text_color, label = (90, 90, 90), (255, 255, 255), "Night Mode: OFF"

    cv2.rectangle(frame, (bx, by), (bx + bw, by + bh), fill, -1)
    cv2.putText(frame, label, (bx + 14, by + 25),
                cv2.FONT_HERSHEY_SIMPLEX, 0.6, text_color, 2)


def on_mouse(event, x, y, flags, param):
    """Handle Night Mode button clicks + zone placement (drag a rectangle)."""
    global clahe_enabled, zone_mode, zone_drag, zone_pending
    if zone_mode:
        if event == cv2.EVENT_LBUTTONDOWN:
            zone_drag = (x, y, x, y)
        elif event == cv2.EVENT_MOUSEMOVE and zone_drag is not None:
            zone_drag = (zone_drag[0], zone_drag[1], x, y)
        elif event == cv2.EVENT_LBUTTONUP and zone_drag is not None:
            x1, y1, x2, y2 = zone_drag
            zone_drag = None
            if abs(x2 - x1) > 5 and abs(y2 - y1) > 5:
                zone_pending = (min(x1, x2), min(y1, y2), max(x1, x2), max(y1, y2))
            else:
                print("Zone too small — drag a real rectangle.")
        return
    if event != cv2.EVENT_LBUTTONDOWN:
        return
    if _hit(btn_rect, x, y):
        clahe_enabled = not clahe_enabled
        print(f"[{time.strftime('%H:%M:%S')}] Night Mode {'on' if clahe_enabled else 'off'}")


def draw_zones(frame):
    """Draw saved zones + the in-progress drag rect (zone mode only)."""
    h, w = frame.shape[:2]
    try:
        import phase3_database as db
        for z in db.get_zones():
            # Skip photo-only zones (no frame rectangle)
            if z.get("nx1") is None or z.get("nx2") is None:
                continue
            x1, y1 = int(z["nx1"] * w), int(z["ny1"] * h)
            x2, y2 = int(z["nx2"] * w), int(z["ny2"] * h)
            cv2.rectangle(frame, (x1, y1), (x2, y2), (255, 128, 0), 2)
            cv2.putText(frame, z["name"], (x1 + 4, max(18, y1 + 18)),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.55, (255, 128, 0), 2)
    except Exception as e:
        print(f"[db] zones draw error: {e}")
    if zone_drag is not None:
        x1, y1, x2, y2 = zone_drag
        cv2.rectangle(frame, (x1, y1), (x2, y2), (0, 200, 255), 2)
        cv2.putText(frame, "release, then type a name in the terminal",
                    (x1, max(0, y1 - 8)), cv2.FONT_HERSHEY_SIMPLEX, 0.55,
                    (0, 200, 255), 2)


def prompt_zone_name(rect, frame_shape):
    """Ask for a zone name in the terminal and save it to the DB."""
    print(f"Zone rectangle: {rect}. Enter a name, or Enter to cancel:")
    try:
        name = input("zone name> ").strip()
    except EOFError:
        print("Zone cancelled (no terminal input available).")
        return
    if not name:
        print("Zone cancelled.")
        return
    try:
        import phase3_database as db
        db.add_zone(name, rect, frame_shape)
        print(f"Zone '{name}' saved — it now appears in --appearances output.")
    except Exception as e:
        print(f"[db] zone error: {e}")


def print_status(dets, fps, scans):
    """Print the live status line."""
    labels = list(dict.fromkeys(label for *_, label, _ in dets))
    label_text = ", ".join(labels) if labels else "None"
    print(f"[{time.strftime('%H:%M:%S')}] Objects: {len(dets)} | {label_text} | "
          f"{fps:.0f} fps | {scans:.1f} scans/s | CLAHE {'on' if clahe_enabled else 'off'}")


CAMERA_INDEXES = (0, 1, 2)     # candidates tried in order; first *live* one wins
BLACK_FRAME_MEAN = 2.0         # pixel mean below this = black frame (dead camera)
CAMERA_PROBES = 8              # frames sampled to decide "live" vs "black"


def _camera_live(cap):
    """Return True only if the camera delivers non-black frames.

    A Continuity Camera (paired iPhone) can take over index 0 and, while
    locked/asleep, opens fine but streams solid-black frames — isOpened()
    can't tell that apart from a working camera, brightness can.
    """
    for _ in range(CAMERA_PROBES):
        ok, frame = cap.read()
        if ok and frame.mean() > BLACK_FRAME_MEAN:
            return True
        time.sleep(0.1)
    return False


def open_camera(timeout=8.0):
    """Open the first webcam that actually delivers real frames; (cap, status).

    cv2.VideoCapture can block indefinitely when the camera is in use by
    another app or when macOS is waiting on a permission prompt, and macOS
    camera order is not stable (a paired iPhone can take index 0 overnight),
    so each candidate index is opened on its own thread with a timeout and
    validated for live (non-black) frames. Set AMBIENT_CAMERA_INDEX to force
    a specific camera.
    status is "ok", "black" (cameras open but every frame is black), "hung"
    (no response in `timeout` s), or "denied" (nothing opened).
    """
    env_index = os.environ.get("AMBIENT_CAMERA_INDEX")
    indexes = ((int(env_index),) if env_index else CAMERA_INDEXES)
    result = {}
    attempted = []

    def _probe(index):
        attempted.append(index)
        try:
            cap = cv2.VideoCapture(index, cv2.CAP_AVFOUNDATION)
            if not cap.isOpened():
                return
            if _camera_live(cap):
                result["cap"] = cap
                result["index"] = index
            else:
                cap.release()
        except Exception as e:
            print(f"[camera] index {index} error: {e}")

    hung = False
    for index in indexes:
        t = threading.Thread(target=_probe, args=(index,), daemon=True)
        t.start()
        t.join(timeout)
        if t.is_alive():
            hung = True          # this index stalled; try the next one
            continue
        if "cap" in result:
            print(f"Using camera {result['index']}.")
            return result["cap"], "ok"

    if hung:
        return None, "hung"
    if attempted:
        return None, "black"
    return None, "denied"


PID_FILE = "/tmp/ambient_detector.pid"

def _write_pid():
    """Write our PID to a file so the API can track us."""
    with open(PID_FILE, "w") as f:
        f.write(str(os.getpid()))


def main():
    global latest_frame, clahe_enabled, zone_mode, zone_drag, zone_pending

    print("Starting Ambient Memory...")
    _write_pid()
    cap = None
    worker = None
    stop_event.clear()
    try:
        print("Opening camera...")
        cap, cam_status = open_camera()
        if cap is None:
            if cam_status == "hung":
                print("Camera did not respond in 8s. It is likely in use by another "
                      "app (FaceTime, Zoom, a browser tab, WhatsApp call) or your "
                      "terminal is waiting on a camera permission prompt. Quit "
                      "camera-using apps, check System Settings > Privacy & Security "
                      "> Camera, then retry.")
            elif cam_status == "black":
                print("Camera(s) opened but every frame came back black. If an "
                      "iPhone is connected (Continuity Camera), unlock/plug it out, "
                      "check for a lens cap, or set AMBIENT_CAMERA_INDEX=1, then "
                      "retry.")
            elif cam_status == "denied":
                print("Camera open failed. Grant camera access to your terminal in "
                      "System Settings > Privacy & Security > Camera, then retry.")
            else:
                print(f"Camera open failed: {cam_status}")
            return

        # Prefer 1280x720 capture for more source pixels (fall back if unsupported)
        cap.set(cv2.CAP_PROP_FRAME_WIDTH, 1280)
        cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 720)
        actual = (int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)),
                  int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT)))
        if actual != (1280, 720):
            print(f"Camera resolution: {actual[0]}x{actual[1]} (1280x720 unsupported, using default)")
        else:
            print("Camera resolution: 1280x720")

        get_world_model()               # the only mode: load once at startup

        worker = threading.Thread(target=scan_worker, daemon=True)
        worker.start()

        print("Ambient Memory - real-time detection.")
        print("  Night Mode (or 'c') toggles CLAHE; 'z' adds a zone; 'q' quits.")
        print(f"Watching {len(CLASSES)} classes (yolov8s-world, imgsz={IMG_SIZE}, "
              f"conf>{CONFIDENCE_THRESHOLD}, CLAHE={'on' if clahe_enabled else 'off'})")
        if ENABLE_DB_LOG:
            print("Memory: confirmed detections + track appearances logged to memory.db")

        cv2.namedWindow(WINDOW_NAME)
        cv2.setMouseCallback(WINDOW_NAME, on_mouse)

        fps = 0.0
        last_t = time.time()
        last_status = 0.0

        while True:
            success, frame = cap.read()
            if not success:
                print("Failed to grab frame")
                break

            now = time.time()
            dt = now - last_t
            last_t = now
            if dt > 0:
                fps = fps * 0.9 + (1.0 / dt) * 0.1  # smoothed display FPS

            with frame_lock:
                latest_frame = frame

            with scan_lock:
                dets = scan_results
                scans = scan_rate

            draw_detections(frame, dets)
            draw_button(frame)
            if zone_mode:
                draw_zones(frame)

            if now - last_status >= STATUS_INTERVAL:
                last_status = now
                print_status(dets, fps, scans)

            cv2.imshow(WINDOW_NAME, frame)
            # Draw heartbeat indicator: a small green pulse when the detector
            # is actively scanning (writes /tmp/ambient_detector_status.json).
            try:
                with open(DETECTOR_STATUS_FILE, "r") as f:
                    status = json.load(f)
                if status.get("is_active"):
                    h, w = frame.shape[:2]
                    # Small green pulse in top-left corner
                    pulse_size = 12
                    cv2.rectangle(frame, (0, 0), (pulse_size, pulse_size), (0, 200, 0), -1)
                    cv2.putText(frame, "L", (3, 12),
                                cv2.FONT_HERSHEY_SIMPLEX, 0.4, (0, 0, 0), 1)
                    # FPS tiny tag
                    cv2.putText(frame, f"{status.get('fps', 0):.1f}fps",
                                (pulse_size + 4, 12),
                                cv2.FONT_HERSHEY_SIMPLEX, 0.3, (0, 0, 0), 1)
                    # Object count
                    cv2.putText(frame, f"{status.get('objects', 0)}",
                                (pulse_size + 4 + 25, 12),
                                cv2.FONT_HERSHEY_SIMPLEX, 0.3, (0, 0, 0), 1)
            except Exception:
                pass  # best-effort visual only
            key = cv2.waitKey(1) & 0xFF
            if key == ord('q'):
                break
            elif key == ord('c'):
                clahe_enabled = not clahe_enabled
                print(f"[{time.strftime('%H:%M:%S')}] Night Mode {'on' if clahe_enabled else 'off'}")
            elif key == ord('z'):
                zone_mode = not zone_mode
                if zone_mode:
                    print("Zone mode ON: drag a rectangle, release, then type a name "
                          "in the terminal. 'z' or ESC exits.")
                else:
                    zone_drag = None
                    print("Zone mode OFF.")
            elif key == 27 and zone_mode:  # ESC cancels zone mode
                zone_mode = False
                zone_drag = None
                print("Zone mode cancelled.")

            if zone_pending is not None:
                rect = zone_pending
                zone_pending = None
                zone_mode = False
                prompt_zone_name(rect, frame.shape)

    finally:
        stop_event.set()
        if worker is not None:
            worker.join(timeout=30)
        for track in tracks:
            if track.get("db_open"):
                db_close_track(track)
        _write_detector_status(active=False)
        try:
            os.remove(PID_FILE)
        except FileNotFoundError:
            pass
        if cap is not None:
            cap.release()
        cv2.destroyAllWindows()
        print("Done!")


if __name__ == "__main__":
    main()
