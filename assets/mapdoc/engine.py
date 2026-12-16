"""Map story engine: one engraved paper map, a flying camera, cut-outs, ink and ransom letters. 1080x1920."""
import json, math, random, subprocess, wave, os
import numpy as np, cv2
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageOps

HERE = os.path.dirname(os.path.abspath(__file__))
W, H, FPS = 1080, 1920, 30
BOARD, INK, SHEET, YELLOW = (239, 235, 227), (29, 28, 32), (241, 237, 228), (237, 189, 46)
LON0, LON1, LAT0, LAT1, K, SQ = -55, 140, -48, 88, 34.0, 1.25  # map window, px per degree, vertical stretch
FFMPEG = os.environ.get("FFMPEG") or "ffmpeg"


def set_window(lon0, lon1, lat0, lat1, max_pixels=24e6):
    """only the part of the world this film visits is drawn, at a size that fits in memory"""
    global LON0, LON1, LAT0, LAT1, K
    LON0, LON1, LAT0, LAT1 = max(-180, lon0), min(180, lon1), max(-85, lat0), min(85, lat1)
    K = min(34.0, math.sqrt(max_pixels / ((LON1 - LON0) * (LAT1 - LAT0) * SQ)))


def font(name, size):
    return ImageFont.truetype(os.path.join(HERE, "fonts", name + ".ttf"), size)


def mxy(lon, lat):
    return ((lon - LON0) * K, (LAT1 - lat) * SQ * K)


# ---------- the map ----------
def geo(name):
    return json.load(open(os.path.join(HERE, "geo", name + ".geojson"), encoding="utf-8"))["features"]


def build_atlas(labels, cities):
    mw, mh = int((LON1 - LON0) * K), int((LAT1 - LAT0) * SQ * K)
    land = np.zeros((mh, mw), np.uint8)
    coast = []
    for f in geo("ne_50m_land"):
        g = f["geometry"]
        polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
        for poly in polys:
            for r, ring in enumerate(poly):
                pts = np.array([mxy(*p[:2]) for p in ring])
                if pts[:, 0].max() < 0 or pts[:, 0].min() > mw:
                    continue
                ip = pts.astype(np.int32)
                cv2.fillPoly(land, [ip], 0 if r else 255)
                coast.append(ip)
    img = np.full((mh, mw, 3), BOARD, np.uint8)
    img[land > 0] = SHEET
    ink = np.array(INK, np.float32)

    def tint(mask, a):
        img[mask] = (img[mask] * (1 - a) + ink * a).astype(np.uint8)

    yy, xx = np.mgrid[0:mh, 0:mw].astype(np.float32)
    tint((land > 0) & (np.mod(xx + yy, 22) < 1.6), 0.20)
    dist = cv2.distanceTransform(255 - land, cv2.DIST_L2, 5)
    sea = land == 0
    for d, a in ((8, .62), (19, .45), (32, .3), (48, .2)):
        tint(sea & (np.abs(dist - d) < 1.3), a)
    tint(sea & (dist > 60) & (np.mod(yy + 3.0 * np.sin(xx / 17.0), 22) < 1.4), 0.17)
    del xx, yy, dist
    cv2.polylines(img, coast, True, INK, 5, cv2.LINE_AA)
    for lon in range(int(LON0 // 10) * 10, int(LON1) + 1, 10):
        x = int(mxy(lon, 0)[0])
        for y in range(0, mh, 14):
            cv2.circle(img, (x, y), 1, (150, 146, 140), -1)
    for lat in range(int(LAT0 // 10) * 10, int(LAT1) + 1, 10):
        y = int(mxy(0, lat)[1])
        for x in range(0, mw, 14):
            cv2.circle(img, (x, y), 1, (150, 146, 140), -1)
    pim = Image.fromarray(img)
    d = ImageDraw.Draw(pim)
    # no name is engraved on top of another: places come first, a region name moves up or down to a free spot or is left out
    taken = []
    free = lambda b: all(b[2] < t[0] or b[0] > t[2] or b[3] < t[1] or b[1] > t[3] for t in taken)
    regions = {t.lower() for t, _, _, _, it in labels if not it}
    for name, lon, lat, dx, dy in cities:
        x, y = mxy(lon, lat)
        d.ellipse([x - 7, y - 7, x + 7, y + 7], fill=INK, outline=SHEET, width=2)
        taken.append((x - 60, y - 60, x + 60, y + 60))  # room for the dot and whatever stands on it
    for name, lon, lat, dx, dy in cities:
        if name.lower() in regions:
            continue  # the country's own name is already engraved
        x, y = mxy(lon, lat)
        f = font("caslon_i", 26)
        w = d.textlength(name, font=f)
        for px, py in ((x + 66, y - 14), (x - w - 66, y - 14), (x - w / 2, y + 66), (x - w / 2, y - 100)):
            b = (px, py, px + w, py + 32)
            if free(b):
                break
        else:
            px, py = x + dx, y + dy
            b = (px, py, px + w, py + 32)
        taken.append(b)
        d.text((px, py), name, font=f, fill=INK, stroke_width=4, stroke_fill=SHEET)
    said = []
    for text, lon, lat, size, italic in sorted(labels, key=lambda l: (not l[4], len(l[0]))):
        low = text.lower()
        if any((low in o or o in low) and abs(lon - a) < 8 and abs(lat - b_) < 8 for o, a, b_ in said):
            continue  # "Kingdom of England" beside "England" says the same thing twice
        f = font("caslon_i" if italic else "caslon", size)
        spaced = (" " if italic else "  ").join(text)
        x, y = mxy(lon, lat)
        w = d.textlength(spaced, font=f)
        for off in (0, -1.7, 1.7, -3.2, 3.2, -4.8, 4.8):
            b = (x - w / 2, y + off * size, x + w / 2, y + off * size + size * 1.2)
            if free(b):
                taken.append(b)
                said.append((low, lon, lat))
                d.text((b[0], b[1]), spaced, font=f, fill=INK, stroke_width=4, stroke_fill=SHEET if not italic else BOARD)
                break
    levels = [np.array(pim)]
    for _ in range(2):
        levels.append(cv2.resize(levels[-1], None, fx=0.5, fy=0.5, interpolation=cv2.INTER_AREA))
    return levels


# ---------- camera ----------
def ease(t):
    t = min(1, max(0, t))
    return t * t * (3 - 2 * t)


class Camera:
    """keys: (time, lon, lat, screen px per degree of longitude)"""
    def __init__(self, keys):
        self.keys = keys

    def at(self, t):
        k = self.keys
        if t <= k[0][0]:
            return k[0][1:]
        for a, b in zip(k, k[1:]):
            if a[0] <= t <= b[0]:
                e = ease((t - a[0]) / (b[0] - a[0] or 1))
                return (a[1] + (b[1] - a[1]) * e, a[2] + (b[2] - a[2]) * e, math.exp(math.log(a[3]) * (1 - e) + math.log(b[3]) * e))
        lon, lat, z = k[-1][1:]
        return (lon, lat, z * (1 + (t - k[-1][0]) * 0.008))


def screen(cam, lon, lat):
    clon, clat, z = cam
    return (W / 2 + (lon - clon) * z, H / 2 - (lat - clat) * SQ * z)


def view(levels, cam):
    clon, clat, z = cam
    s = z / K
    lvl = 0 if s > 0.62 else (1 if s > 0.31 else 2)
    f = 1 / (1 << lvl)
    cx, cy = mxy(clon, clat)
    a = f / s  # source pixels per screen pixel
    M = np.float32([[a, 0, cx * f - W / 2 * a], [0, a, cy * f - H / 2 * a]])
    return cv2.warpAffine(levels[lvl], M, (W, H), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP, borderValue=BOARD)


# ---------- paper pieces ----------
def paper(w, h, color, rng, torn=3):
    pad = 24
    im = Image.new("RGBA", (w + pad * 2, h + pad * 2), (0, 0, 0, 0))
    pts = []
    for i in range(9):
        pts.append((pad + w * i / 8, pad + rng.uniform(-torn, torn)))
    pts.append((pad + w + rng.uniform(-torn, torn), pad + h / 2))
    for i in range(9):
        pts.append((pad + w - w * i / 8, pad + h + rng.uniform(-torn, torn)))
    pts.append((pad + rng.uniform(-torn, torn), pad + h / 2))
    m = Image.new("L", im.size, 0)
    ImageDraw.Draw(m).polygon(pts, fill=255)
    shadow = Image.new("RGBA", im.size, INK + (0,))
    shadow.putalpha(m.point(lambda v: v * 0.35).filter(ImageFilter.GaussianBlur(7)))
    im.alpha_composite(shadow, (4, 8))
    face = np.full((im.size[1], im.size[0], 3), color, np.int16)
    noise = np.random.default_rng(rng.randrange(1 << 30)).integers(-6, 7, face.shape[:2])
    face = np.clip(face + noise[..., None], 0, 255).astype(np.uint8)
    fim = Image.fromarray(face).convert("RGBA")
    fim.putalpha(m)
    im.alpha_composite(fim)
    return im


def tag(text, size=52, color=YELLOW, fnt="elite", seed=1, fg=INK):
    rng = random.Random(seed)
    f = font(fnt, size)
    lines = text.split("\n")
    probe = ImageDraw.Draw(Image.new("L", (4, 4)))
    w = int(max(probe.textlength(l, font=f) for l in lines)) + 44
    lh = int(size * 1.18)
    im = paper(w, lh * len(lines) + 22, color, rng)
    d = ImageDraw.Draw(im)
    for i, l in enumerate(lines):
        d.text((24 + w / 2, 24 + 11 + lh * i + lh / 2), l, font=f, fill=fg, anchor="mm")
    return im


def ransom(text, size=150, seed=3):
    """cut-out letters; returns a list of (image, x offset) so they can land one by one"""
    rng = random.Random(seed)
    out, x = [], 0
    for ch in text:
        if ch == " ":
            x += int(size * 0.35)
            continue
        color, fg = rng.choice([(SHEET, INK), (INK, SHEET), (YELLOW, INK), (SHEET, INK)])
        f = font(rng.choice(["anton", "caslon", "elite"] if ch.isdigit() else ["anton", "caslon", "elite", "marker"]), int(size * rng.uniform(.82, .98)))
        probe = ImageDraw.Draw(Image.new("L", (4, 4)))
        w = int(probe.textlength(ch, font=f)) + int(size * .24)
        im = paper(w, int(size * 1.15), color, rng, 5)
        d = ImageDraw.Draw(im)
        d.text((im.size[0] / 2, im.size[1] / 2), ch, font=f, fill=fg, anchor="mm")
        im = im.rotate(rng.uniform(-6, 6), expand=True, resample=Image.BICUBIC)
        out.append((im, x + w // 2))
        x += w + 6
    return [(im, cx - x // 2) for im, cx in out]


def marker(text, size=58, seed=5):
    f = font("marker", size)
    probe = ImageDraw.Draw(Image.new("L", (4, 4)))
    lines = text.split("\n")
    w = int(max(probe.textlength(l, font=f) for l in lines)) + 30
    im = Image.new("RGBA", (w, int(size * 1.3) * len(lines) + 20), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    for i, l in enumerate(lines):
        d.text((w / 2, 10 + int(size * 1.3) * i), l, font=f, fill=INK, anchor="ma", stroke_width=6, stroke_fill=SHEET)
    return im.rotate(random.Random(seed).uniform(-4, 4), expand=True, resample=Image.BICUBIC)


def cutout(draw_fn, w, h, scale=1.0):
    """grey shapes -> 45 degree halftone -> white scissor edge -> soft shadow"""
    S = 2
    art = Image.new("LA", (w * S, h * S), (0, 0))
    draw_fn(ImageDraw.Draw(art), S)
    return cutout_la(art, (int(w * scale), int(h * scale)))


def cutout_la(art, size, cell=6.0):
    art = art.resize(size, Image.LANCZOS)
    grey, alpha = np.array(art.getchannel("L"), np.float32), np.array(art.getchannel("A"))
    pad = 22
    grey = np.pad(grey, pad)
    alpha = np.pad(alpha, pad)
    yy, xx = np.mgrid[0:grey.shape[0], 0:grey.shape[1]]
    u, v = (xx + yy) / math.sqrt(2), (xx - yy) / math.sqrt(2)
    du, dv = np.mod(u, cell) - cell / 2, np.mod(v, cell) - cell / 2
    r = np.sqrt(np.clip(1 - grey / 255.0, 0, 1)) * cell * 0.68
    dot = np.clip(r - np.sqrt(du * du + dv * dv) + 0.5, 0, 1)[..., None]
    face = (np.array(SHEET, np.float32) * (1 - dot) + np.array(INK, np.float32) * dot)
    face[grey < 45] = INK
    edge = cv2.dilate(alpha, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15)))
    rgb = np.where(alpha[..., None] > 127, face, np.array((250, 248, 243), np.float32)).astype(np.uint8)
    piece = Image.fromarray(rgb).convert("RGBA")
    piece.putalpha(Image.fromarray(edge))
    out = Image.new("RGBA", piece.size, (0, 0, 0, 0))
    sh = Image.new("RGBA", piece.size, INK + (0,))
    sh.putalpha(Image.fromarray((edge * 0.4).astype(np.uint8)).filter(ImageFilter.GaussianBlur(6)))
    out.alpha_composite(sh, (3, 7))
    out.alpha_composite(piece)
    return out


def paste(frame, im, cx, cy, scale=1.0, angle=0.0):
    if scale != 1 or angle:
        im = im.rotate(angle, expand=True, resample=Image.BICUBIC)
        if scale != 1:
            im = im.resize((max(1, int(im.width * scale)), max(1, int(im.height * scale))), Image.BILINEAR)
    frame.alpha_composite(im, (int(cx - im.width / 2), int(cy - im.height / 2))) if (
        0 <= cx - im.width / 2 and 0 <= cy - im.height / 2) else clip_paste(frame, im, int(cx - im.width / 2), int(cy - im.height / 2))


def clip_paste(frame, im, x, y):
    sx, sy = max(0, -x), max(0, -y)
    if sx >= im.width or sy >= im.height or x >= frame.width or y >= frame.height:
        return
    frame.alpha_composite(im, (max(0, x), max(0, y)), (sx, sy))


def slap(age):
    """a small settle, 1.05 -> 1.0, no bounce"""
    return 1.05 if age < 0.08 else 1.0


def boil(t, seed):
    r = random.Random(seed * 997 + int(t * FPS / 8))
    return r.uniform(-.8, .8), r.uniform(-.8, .8), r.uniform(-.25, .25)


# ---------- ink ----------
def spline(pts, n=90):
    p = [pts[0]] + list(pts) + [pts[-1]]
    out = []
    segs = len(pts) - 1
    for i in range(segs):
        p0, p1, p2, p3 = (np.array(p[i + j], float) for j in range(4))
        for k in range(n // segs):
            t = k / (n // segs)
            out.append(0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
    out.append(np.array(pts[-1], float))
    return out


def ink_line(img, pts, progress, t, width=7, head=True, dashed=False):
    rng = random.Random(int(t * FPS / 8) % 3 + 11)
    n = max(2, int(len(pts) * min(1, max(0, progress))))
    q = [(int(p[0] + rng.uniform(-1.6, 1.6)), int(p[1] + rng.uniform(-1.6, 1.6))) for p in pts[:n]]
    for i in range(1, len(q)):
        if dashed and (i // 3) % 2:
            continue
        cv2.line(img, q[i - 1], q[i], SHEET, width + 7, cv2.LINE_AA)
    for i in range(1, len(q)):
        if dashed and (i // 3) % 2:
            continue
        cv2.line(img, q[i - 1], q[i], INK, width, cv2.LINE_AA)
    if head and progress > 0.15 and len(q) > 5:
        a = math.atan2(q[-1][1] - q[-5][1], q[-1][0] - q[-5][0])
        for da in (2.55, -2.55):
            e = (int(q[-1][0] + 34 * math.cos(a + da)), int(q[-1][1] + 34 * math.sin(a + da)))
            cv2.line(img, q[-1], e, INK, width, cv2.LINE_AA)


def paint(img, poly_screen, progress):
    """yellow, multiplied, sweeping from south to north"""
    pts = np.array(poly_screen, np.int32)
    mask = np.zeros((H, W), np.uint8)
    cv2.fillPoly(mask, [pts], 255, cv2.LINE_AA)
    top, bottom = pts[:, 1].min(), pts[:, 1].max()
    edge = int(bottom - (bottom - top) * ease(progress))
    mask[:max(0, min(H, edge))] = 0
    a = (mask.astype(np.float32) / 255.0 * 0.9)[..., None]
    mult = img.astype(np.float32) * np.array(YELLOW, np.float32) / 255.0
    img[:] = (img * (1 - a) + mult * a).astype(np.uint8)


# ---------- sound ----------
SR = 44100


def read_wav(path):
    raw = subprocess.run([FFMPEG, "-v", "error", "-i", path, "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).copy()


def sfx(kind, seed=0):
    rng = np.random.default_rng(seed)
    if kind == "slap":
        n = int(SR * .09)
        x = rng.standard_normal(n) * np.exp(-np.linspace(0, 9, n))
        return np.convolve(x, np.ones(6) / 6, "same").astype(np.float32)
    if kind == "whoosh":
        n = int(SR * .55)
        x = np.convolve(rng.standard_normal(n), np.ones(40) / 40, "same") * np.sin(np.linspace(0, math.pi, n)) ** 2
        return (x * 2.5).astype(np.float32)
    n = int(SR * .5)  # scratch of a marker
    x = np.diff(rng.standard_normal(n + 1)) * (0.5 + 0.5 * np.sin(np.linspace(0, 40, n))) * np.exp(-np.linspace(0, 2, n))
    return (x * 0.35).astype(np.float32)


def write_wav(path, x):
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((np.clip(x, -1, 1) * 32767).astype(np.int16).tobytes())
