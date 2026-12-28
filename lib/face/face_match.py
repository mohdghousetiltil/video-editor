"""Compares faces. Usage: face_match.py MODEL_DIR REF [REF ...] -- CANDIDATE [CANDIDATE ...]
Prints one JSON list, one entry per candidate: identity (cosine similarity against the best-matching reference, SFace),
structure (how close the eye/nose/mouth proportions are, from the detector's five landmarks), faces found, and a note on failure.
With --any as the first argument, every face in a candidate is compared and the best match is reported (a person who is not the
biggest face in the picture, such as someone added further back in a scene); the references still use their biggest face."""
import json, sys, os
import cv2, numpy as np

def load(path):
    try:
        img = cv2.imdecode(np.fromfile(path, dtype=np.uint8), cv2.IMREAD_COLOR)
    except Exception:
        return None
    if img is None:
        return None
    h, w = img.shape[:2]
    s = 1280 / max(h, w)
    return cv2.resize(img, (int(w * s), int(h * s))) if s < 1 else img

def main():
    a = sys.argv[1:]
    anyface = bool(a) and a[0] == "--any"
    if anyface:
        a = a[1:]
    model_dir, rest = a[0], a[1:]
    cut = rest.index("--")
    refs, cands = rest[:cut], rest[cut + 1:]
    det = cv2.FaceDetectorYN.create(os.path.join(model_dir, "face_detection_yunet_2023mar.onnx"), "", (320, 320), 0.8, 0.3, 5000)
    rec = cv2.FaceRecognizerSF.create(os.path.join(model_dir, "face_recognition_sface_2021dec.onnx"), "")

    def face(path, every=False):
        img = load(path)
        if img is None:
            return None, "The picture could not be read."
        det.setInputSize((img.shape[1], img.shape[0]))
        _, f = det.detect(img)
        if f is None or not len(f):
            return None, "No face found."
        best = max(f, key=lambda r: r[2] * r[3])  # the biggest face
        feat = rec.feature(rec.alignCrop(img, best))
        if every:  # every face's fingerprint, compared one by one below
            return {"feats": [rec.feature(rec.alignCrop(img, r)) for r in f], "feat": feat, "faces": int(len(f))}, None
        l = best[4:14].reshape(5, 2)  # right eye, left eye, nose, right mouth corner, left mouth corner
        eye = np.linalg.norm(l[0] - l[1]) or 1.0
        mid_eye, mid_mouth = (l[0] + l[1]) / 2, (l[3] + l[4]) / 2
        ratios = np.array([np.linalg.norm(mid_eye - l[2]) / eye, np.linalg.norm(l[2] - mid_mouth) / eye, np.linalg.norm(l[3] - l[4]) / eye,
                           np.linalg.norm(mid_eye - mid_mouth) / eye, best[2] / eye])
        return {"feat": feat, "ratios": ratios, "faces": int(len(f))}, None

    R = []
    for p in refs:
        f, _ = face(p)
        if f:
            R.append(f)
    out = []
    for p in cands:
        f, err = face(p, anyface)
        if not R:
            out.append({"error": "No face found in the uploaded pictures."}); continue
        if not f:
            out.append({"error": err}); continue
        if anyface:
            ident = max(float(rec.match(r["feat"], g, cv2.FaceRecognizerSF_FR_COSINE)) for r in R for g in f["feats"])
            out.append({"identity": round(ident, 4), "faces": f["faces"], "refs": len(R)}); continue
        ident = max(float(rec.match(r["feat"], f["feat"], cv2.FaceRecognizerSF_FR_COSINE)) for r in R)
        refr = np.mean([r["ratios"] for r in R], axis=0)
        struct = float(max(0.0, 1.0 - np.mean(np.abs(f["ratios"] - refr) / refr)))
        out.append({"identity": round(ident, 4), "structure": round(struct, 4), "faces": f["faces"], "refs": len(R)})
    print(json.dumps(out))

main()
