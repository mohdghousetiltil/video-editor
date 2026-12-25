"""Tracks one face through a video, frame by frame, with plain measurements (no AI judgement, no fee).
Usage: face_track.py MODEL_DIR VIDEO [--fps N] [--max N] [REF ...]

For every sampled frame: the face box, the five landmarks (eyes, nose tip, mouth corners), head roll and turn, how open the eyes
look, whether something dark covers them (sunglasses), the identity fingerprint compared with the reference pictures (when given)
and with the face's own average through the clip, and how much the band across the eyes looks like it does in the rest of the clip
(glasses that change shape between frames show up here).

Prints one JSON object: {"fps", "frames": [...], "summary": {...}}. Landmark distances are divided by the distance between the
eyes, so they do not depend on how big the face is."""
import json, sys, os
import cv2, numpy as np


def args():
    a = sys.argv[1:]
    model_dir, video, rest = a[0], a[1], a[2:]
    fps, cap, refs, i = 8.0, 240, [], 0
    while i < len(rest):
        if rest[i] == "--fps":
            fps = float(rest[i + 1]); i += 2
        elif rest[i] == "--max":
            cap = int(rest[i + 1]); i += 2
        else:
            refs.append(rest[i]); i += 1
    return model_dir, video, fps, cap, refs


def load_image(path):
    try:
        img = cv2.imdecode(np.fromfile(path, dtype=np.uint8), cv2.IMREAD_COLOR)
    except Exception:
        return None
    if img is None:
        return None
    h, w = img.shape[:2]
    s = 1280 / max(h, w)
    return cv2.resize(img, (int(w * s), int(h * s))) if s < 1 else img


def eye_patch(img, c, eye):
    """the area around one eye, sized by the distance between the eyes (grey or colour)"""
    w, h = int(eye * 0.42), int(eye * 0.26)
    x0, y0 = int(c[0] - w / 2), int(c[1] - h / 2)
    H, W = img.shape[:2]
    x0, y0 = max(0, x0), max(0, y0)
    p = img[y0:min(H, y0 + h), x0:min(W, x0 + w)]
    return p if p.shape[0] * p.shape[1] > 20 else None


def warm_share(bgr):
    """the share of skin-coloured pixels (red above blue): ~1 round a visible eye, ~0 inside dark or mirrored lenses"""
    p = bgr.astype(np.int32)
    return float(np.mean(((p[:, :, 2] - p[:, :, 0]) > 12) & (p[:, :, 2] > 60)))


def eye_state(img, gray, l, eye, skin, cheek_warm):
    """openness 0..1 from what an open eye has and a shut or covered one lacks: a bright white beside a dark iris.
    covered: sunglasses. Measured on a real clip: visible eyes are 95-100 % skin-coloured round the eye, glossy black
    lenses 0-2 % even with sky reflections on them. A clip without skin colour (black and white) falls back to darkness."""
    vals = []
    covered = 0
    for c in (l[0], l[1]):
        p = eye_patch(gray, c, eye)
        cp = eye_patch(img, c, eye)
        if p is None or cp is None:
            continue
        if cheek_warm > 0.5 and warm_share(cp) < 0.35:
            covered += 1; continue
        p = p.astype(np.float32)
        lo, hi = np.percentile(p, 8), np.percentile(p, 92)
        spread = (hi - lo) / 255.0                      # white of the eye against the iris and lashes
        # a dark lens: most of the area far darker than the cheek. Counted as a share, so bright reflections on glossy lenses don't hide it
        dark = float(np.mean(p < 0.42 * skin))
        flat = float(np.std(cv2.Laplacian(p, cv2.CV_32F)))
        if dark > 0.5:
            covered += 1; continue
        vals.append(min(1.0, max(0.0, (spread - 0.18) / 0.42)) * min(1.0, flat / 18.0 + 0.3))
    if covered == 2:
        return 0.0, True
    return (float(np.mean(vals)) if vals else None), False


def mouth_gap(gray, l, skin):
    """how open the mouth is: the mouth area lined up on the two mouth corners (and the nose above), then the share of it that is much
    darker than the cheek (the open mouth and the shadow behind the teeth). Read against the same face through the clip, not as an absolute."""
    src = np.float32([l[3], l[4], l[2]])
    dst = np.float32([[14, 18], [50, 18], [32, -16]])
    m = cv2.getAffineTransform(src, dst)
    patch = cv2.warpAffine(gray, m, (64, 40)).astype(np.float32)
    core = patch[8:32, 20:44]
    return float(np.mean(core < 0.5 * skin)) if core.size else None


def eyeband(img, l, eye):
    """the band across both eyes, lined up so the eyes sit in the same place every frame: 96x32 grey"""
    src = np.float32([l[0], l[1], l[2]])
    dst = np.float32([[28, 14], [68, 14], [48, 34]])
    m = cv2.getAffineTransform(src, dst)
    band = cv2.warpAffine(img, m, (96, 32))
    g = cv2.cvtColor(band, cv2.COLOR_BGR2GRAY).astype(np.float32)
    return (g - g.mean()) / (g.std() + 1e-6)


def main():
    model_dir, video, want_fps, cap_n, refs = args()
    det = cv2.FaceDetectorYN.create(os.path.join(model_dir, "face_detection_yunet_2023mar.onnx"), "", (320, 320), 0.7, 0.3, 5000)
    rec = cv2.FaceRecognizerSF.create(os.path.join(model_dir, "face_recognition_sface_2021dec.onnx"), "")

    def detect(img):
        det.setInputSize((img.shape[1], img.shape[0]))
        _, f = det.detect(img)
        if f is None or not len(f):
            return None, 0
        return max(f, key=lambda r: r[2] * r[3]), int(len(f))

    R = []
    for p in refs:
        img = load_image(p)
        if img is None:
            continue
        f, _ = detect(img)
        if f is not None:
            R.append(rec.feature(rec.alignCrop(img, f)))

    vc = cv2.VideoCapture(video)
    if not vc.isOpened():
        print(json.dumps({"error": "The video could not be read."})); return
    src_fps = vc.get(cv2.CAP_PROP_FPS) or 24.0
    step = max(1, int(round(src_fps / max(0.5, want_fps))))
    frames, feats, bands, n = [], [], [], 0
    while len(frames) < cap_n:
        ok, img = vc.read()
        if not ok:
            break
        if n % step:
            n += 1; continue
        t = n / src_fps
        n += 1
        h, w = img.shape[:2]
        s = 960 / max(h, w)
        if s < 1:
            img = cv2.resize(img, (int(w * s), int(h * s)))
        f, count = detect(img)
        if f is None:
            frames.append({"frame": n - 1, "t": round(t, 3), "found": False}); feats.append(None); bands.append(None); continue
        l = f[4:14].reshape(5, 2)
        eye = float(np.linalg.norm(l[0] - l[1])) or 1.0
        mid_eye, mid_mouth = (l[0] + l[1]) / 2, (l[3] + l[4]) / 2
        roll = float(np.degrees(np.arctan2(l[1][1] - l[0][1], l[1][0] - l[0][0])))
        turn = float((l[2][0] - mid_eye[0]) / eye)              # nose left or right of the eyes' middle: the head turning
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        cheek = gray[int(min(gray.shape[0] - 1, l[2][1])):int(min(gray.shape[0], l[2][1] + eye * 0.25)),
                     int(max(0, l[2][0] - eye * 0.6)):int(max(1, l[2][0] - eye * 0.25))]
        skin = float(np.mean(cheek)) if cheek.size else float(np.mean(gray))
        cheek_c = img[int(min(img.shape[0] - 1, l[2][1])):int(min(img.shape[0], l[2][1] + eye * 0.25)),
                      int(max(0, l[2][0] - eye * 0.6)):int(max(1, l[2][0] - eye * 0.25))]
        openness, covered = eye_state(img, gray, l, eye, skin, warm_share(cheek_c) if cheek_c.size else 0.0)
        feat = rec.feature(rec.alignCrop(img, f))
        gap = mouth_gap(gray, l, skin)
        up = (mid_mouth - mid_eye) / (np.linalg.norm(mid_mouth - mid_eye) or 1.0)    # the face's own downward direction
        lift = float(np.dot(l[2] - (l[3] + l[4]) / 2, up) / eye) * -1.0             # mouth corners rising towards the nose: a smile
        frames.append({
            "frame": n - 1, "t": round(t, 3), "found": True, "faces": count, "score": round(float(f[14]), 3),
            "box": [round(float(v) / img.shape[1 if i % 2 == 0 else 0], 4) for i, v in enumerate(f[:4])],
            "eye": round(eye / img.shape[1], 4), "roll": round(roll, 1), "turn": round(turn, 3),
            "mouth": round(float(np.linalg.norm(l[3] - l[4]) / eye), 3),               # mouth width: smiles and speech
            "face": round(float(np.linalg.norm(mid_eye - mid_mouth) / eye), 3),        # eyes-to-mouth length: face shape
            "nose": round(float(np.linalg.norm(mid_eye - l[2]) / eye), 3),
            "gap": None if gap is None else round(gap, 3), "lift": round(lift, 3),       # expressions: mouth open, smile
            "open": None if openness is None else round(openness, 3), "covered": covered,
            "identity": round(max(float(rec.match(r, feat, cv2.FaceRecognizerSF_FR_COSINE)) for r in R), 4) if R else None,
            "lm": [[round(float(x) / img.shape[1], 4), round(float(y) / img.shape[0], 4)] for x, y in l],
        })
        feats.append(feat); bands.append(eyeband(img, l, eye))

    found = [i for i, f in enumerate(frames) if f["found"]]
    summary = {"sampled": len(frames), "found": len(found), "refs": len(R)}
    if found:
        # the face's own average through the clip: how far each frame drifts from it
        F = np.array([feats[i][0] for i in found], dtype=np.float32)
        F /= np.linalg.norm(F, axis=1, keepdims=True) + 1e-9
        mean = F.mean(axis=0); mean /= np.linalg.norm(mean) + 1e-9
        B = np.array([bands[i].ravel() for i in found])
        med = np.median(B, axis=0)
        for k, i in enumerate(found):
            frames[i]["self"] = round(float(F[k] @ mean), 4)
            frames[i]["band"] = round(float(np.corrcoef(B[k], med)[0, 1]), 4)
            if k:
                frames[i]["bandStep"] = round(float(np.corrcoef(B[k], B[k - 1])[0, 1]), 4)   # the eye band against the frame before
                frames[i]["idStep"] = round(float(F[k] @ F[k - 1]), 4)                       # the face against the frame before
        num = lambda key: np.array([frames[i][key] for i in found if frames[i].get(key) is not None], dtype=np.float32)
        selfs, bandc, faces, noses = num("self"), num("band"), num("face"), num("nose")
        # shape jitter: frame-to-frame change of the face's proportions, which a real face keeps (expressions move the mouth, not the nose)
        shape = np.stack([faces, noses], axis=1) if len(faces) == len(noses) else None
        jitter = float(np.median(np.abs(np.diff(shape, axis=0)))) if shape is not None and len(shape) > 1 else 0.0
        # jumps: a frame whose face or eye band changes far more than the clip's usual step, while the head barely turned
        steps = [(i, frames[i].get("idStep"), frames[i].get("bandStep")) for i in found[1:]]
        id_med = float(np.median([x[1] for x in steps])) if steps else 1.0
        band_med = float(np.median([x[2] for x in steps])) if steps else 1.0
        jumps, drift = [], []
        for k, (i, ids, bs) in enumerate(steps):
            turned = abs(frames[i]["turn"] - frames[found[k]]["turn"]) > 0.08 or abs(frames[i]["roll"] - frames[found[k]]["roll"]) > 6
            if not turned and ids < min(0.8, id_med - 0.12):
                jumps.append(frames[i]["frame"])
            if not turned and bs < min(0.75, band_med - 0.2):
                drift.append(frames[i]["frame"])
        ident = num("identity")
        opens = num("open")
        summary.update({
            "self": {"min": round(float(selfs.min()), 4), "median": round(float(np.median(selfs)), 4)},
            "band": {"min": round(float(bandc.min()), 4), "median": round(float(np.median(bandc)), 4)},
            "shapeJitter": round(jitter, 4), "idStep": round(id_med, 4), "bandStep": round(band_med, 4),
            "identityJumps": jumps, "accessoryDrift": drift,
            "covered": round(sum(1 for i in found if frames[i]["covered"]) / len(found), 3),
            "identity": {"min": round(float(ident.min()), 4), "median": round(float(np.median(ident)), 4)} if len(ident) else None,
            "openBest": None if not len(opens) or max(opens) < 0.35 else max((frames[i] for i in found if frames[i]["open"] is not None), key=lambda f: f["open"])["frame"],
            "worst": [frames[i]["frame"] for i in sorted(found, key=lambda i: frames[i]["identity"] if frames[i].get("identity") is not None else frames[i]["self"])[:3]],
        })
    print(json.dumps(summary_first(frames, summary, src_fps)))


def summary_first(frames, summary, fps):
    return {"fps": round(float(fps), 3), "summary": summary, "frames": frames}


main()
