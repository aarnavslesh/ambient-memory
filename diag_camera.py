"""One-shot camera detection diagnostic.

Runs the app's exact detection path (CLAHE preprocess + YOLO-World predict at
imgsz 960) on a single webcam frame and prints the RAW detections before any
filtering — so we can see whether the model sees anything from the live camera.

Run:  .venv/bin/python diag_camera.py
"""
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cv2

import phase2_detector as p

p.ENABLE_DB_LOG = False

cap, status = p.open_camera()
if cap is None:
    print(f"CAMERA FAILED TO OPEN ({status})")
    sys.exit(1)
ok, frame = cap.read()
cap.release()
if not ok:
    print("FRAME READ FAILED")
    sys.exit(1)

print("frame:", frame.shape, "| brightness: %.0f" % frame.mean())

p.get_world_model()
t0 = time.time()
pp = p.preprocess(frame)
res = p.get_world_model().predict(pp, device=p.DEVICE, imgsz=p.IMG_SIZE,
                                  verbose=False, max_det=20)
print("predict in %.1fs" % (time.time() - t0))

n = 0
for r in res:
    for box in r.boxes:
        label = r.names[int(box.cls[0])]
        conf = float(box.conf[0])
        n += 1
        print(f"  RAW: {label!r} conf={conf:.2f}")
print("raw boxes:", n)
