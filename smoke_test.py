"""One-off smoke test: load models, run one scan + CLIP on a synthetic frame.
Safe to delete. Run: .venv/bin/python smoke_test.py
"""
import sys
import time

import numpy as np

print("=== Smoke test start ===")
t0 = time.time()

# 1) Import detector module (also sets SSL/weights paths)
import phase2_detector as det
print(f"[ok] imported phase2_detector in {time.time() - t0:.1f}s")

# 2) Load YOLO-World once
t = time.time()
model = det.get_world_model()
print(f"[ok] YOLO-World loaded with {len(det.CLASSES)} classes in {time.time() - t:.1f}s")

# 3) Build a synthetic 1280x720 frame with some structure (not pure noise,
#    so plausibility/CLAHE paths run realistically)
rng = np.random.default_rng(42)
frame = np.full((720, 1280, 3), 90, dtype=np.uint8)
cv2 = det.cv2
cv2.rectangle(frame, (100, 100), (400, 400), (40, 40, 200), -1)   # big blob
cv2.rectangle(frame, (600, 300), (700, 500), (200, 200, 40), -1)  # smaller blob
cv2.circle(frame, (1000, 200), 80, (40, 200, 40), -1)

# 4) Run one full scan (model inference + filter pipeline + DB write path)
t = time.time()
det.run_scan(frame.copy())
print(f"[ok] run_scan completed in {time.time() - t:.1f}s "
      f"(detections shown: {len(det.scan_results)})")
for x1, y1, x2, y2, label, conf in det.scan_results:
    print(f"     - {label} {conf:.0%} box=({x1},{y1})-({x2},{y2})")

# 5) CLIP re-classification module: import + classify a synthetic crop
t = time.time()
from clip_reclass import classify_crop, load_clip
load_clip()
print(f"[ok] CLIP loaded in {time.time() - t:.1f}s")

t = time.time()
crop = frame[100:400, 100:400]  # the big blue blob
labels = ["towel", "curtain", "t-shirt", "blanket", "fabric"]
best = classify_crop(crop, labels)
print(f"[ok] CLIP classify_crop completed in {time.time() - t:.1f}s -> {best}")

# 6) DB read-back: confirm the scan wrote something queryable
import phase3_database as db
stats = db.get_stats()
print(f"[ok] DB stats after scan: total={stats['total_detections']} "
      f"unique={stats['unique_objects']} last={stats['last_detection']}")

print("=== Smoke test PASSED ===")
