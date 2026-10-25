"""CLIP zero-shot re-classification (situational, family-targeted).

Re-labels object crops with CLIP only for specific label families (linen, wire,
box, carried, kitchen...), using a tight per-family prompt set so CLIP can only
swap labels within the family — never to person/phone/etc. The system calls
CLIP; CLIP never calls itself.

Self-test:  python clip_reclass.py
"""
import os
import certifi

# python.org Python builds lack some root CAs; needed if CLIP weights re-download
os.environ.setdefault("SSL_CERT_FILE", certifi.where())

import cv2
import numpy as np
import torch
from PIL import Image

# CWD-independent paths: weights live next to this file, not wherever the app
# happens to be launched from (otherwise the 353 MB CLIP weights re-download).
_BASE_DIR = os.path.dirname(os.path.abspath(__file__))

_clip = None
_model = None
_preprocess = None
_device = None
_text_cache = {}                  # tuple(labels) -> cached text embeddings


def load_clip():
    """Load CLIP once (ultralytics' fork is already installed with ultralytics)."""
    global _clip, _model, _preprocess, _device
    if _model is not None:
        return

    import clip  # noqa: PLC0415 - heavy import, lazy

    _clip = clip
    _device = "mps" if torch.backends.mps.is_available() else "cpu"

    # Reuse the weights ultralytics already downloaded for YOLO-World
    download_root = os.path.join(_BASE_DIR, "weights", "clip")
    _model, _preprocess = clip.load("ViT-B/32", device=_device, download_root=download_root)
    _model.eval()


def _text_embeddings(candidate_labels):
    """Text embeddings for the prompt set, cached (encoding 80+ prompts is ~1.8 s)."""
    key = tuple(candidate_labels)
    if key not in _text_cache:
        text = _clip.tokenize([f"a photo of a {label}" for label in candidate_labels]).to(_device)
        with torch.no_grad():
            features = _model.encode_text(text)
            _text_cache[key] = features / features.norm(dim=-1, keepdim=True).clamp_min(1e-8)
    return _text_cache[key]


def classify_crop(crop_bgr, candidate_labels):
    """Zero-shot classify a BGR crop against candidate_labels.

    Returns (best_label, confidence) where confidence is the softmax
    probability of the best label across the candidate set.
    """
    load_clip()

    if crop_bgr is None or crop_bgr.size == 0:
        return candidate_labels[0], 0.0

    rgb = cv2.cvtColor(crop_bgr, cv2.COLOR_BGR2RGB)
    img = _preprocess(Image.fromarray(rgb)).unsqueeze(0).to(_device)

    with torch.no_grad():
        img_feat = _model.encode_image(img)
        txt_feat = _text_embeddings(candidate_labels)
        img_feat = img_feat / img_feat.norm(dim=-1, keepdim=True).clamp_min(1e-8)
        logits = 100.0 * img_feat @ txt_feat.T
        probs = logits.softmax(dim=-1)

    probs = probs[0].tolist()
    best = int(np.argmax(probs))
    return candidate_labels[best], probs[best]


def reclassify_by_family(frame, dets, family_labels, family_prompts, min_conf=0.3):
    """Targeted CLIP pass for one label family.

    Only crops whose current label is in `family_labels` get reclassified, using
    the tight `family_prompts` set — CLIP can only swap labels within the family.
    All other detections pass through untouched. Returns a list parallel to `dets`.
    """
    h, w = frame.shape[:2]
    out = []
    for x1, y1, x2, y2, label, conf in dets:
        if label not in family_labels:
            out.append((x1, y1, x2, y2, label, conf))
            continue
        crop = frame[max(0, y1):min(h, y2), max(0, x1):min(w, x2)]
        new_label, new_conf = classify_crop(crop, family_prompts)
        if new_conf >= min_conf and new_label != label:
            out.append((x1, y1, x2, y2, new_label, new_conf))
        else:
            out.append((x1, y1, x2, y2, label, conf))
    return out


if __name__ == "__main__":
    from ultralytics import YOLO
    from ultralytics.utils import ASSETS

    print("Loading yolov8s-world for region proposals...")
    detector = YOLO(os.path.join(_BASE_DIR, "yolov8s-world.pt"))
    detector.set_classes(["person", "bus", "car", "truck", "bicycle",
                          "traffic light"])
    img_path = str(ASSETS / "bus.jpg")
    results = detector(img_path, device="mps", imgsz=640, verbose=False)[0]

    candidates = ["person", "bus", "car", "truck", "bicycle", "traffic light",
                  "building", "tree", "wire", "cup", "bottle", "charger"]
    frame = cv2.imread(img_path)

    print(f"Classifying {len(results.boxes)} crops from {img_path}...")
    for box in results.boxes:
        x1, y1, x2, y2 = map(int, box.xyxy[0].tolist())
        yolo_label = results.names[int(box.cls[0])]
        crop = frame[y1:y2, x1:x2]
        label, conf = classify_crop(crop, candidates)
        verdict = "MATCH" if label == yolo_label else "DIFFER"
        print(f"  YOLO={yolo_label:12s} CLIP={label:12s} ({conf:.2f})  {verdict}")

    print("Stage 1 self-test complete.")
