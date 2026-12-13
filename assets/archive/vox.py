"""Vox-style pieces for the Archive film: torn-paper map windows, flat cut-outs, highlighter, red scribble, evidence board.
Pure Pillow + NumPy + OpenCV. Nothing here calls a service; cut-out pictures bought by the app are keyed out by `keyout`."""
import json, math, random
from pathlib import Path
import numpy as np
import cv2
from PIL import Image, ImageDraw, ImageFilter
from core import font, noise

HERE = Path(__file__).resolve().parent
LAND = HERE.parent / "mapdoc" / "geo" / "ne_50m_land.geojson"
INK = (36, 32, 32, 255)
RED = (196, 38, 38, 255)
YELLOW = (240, 224, 64, 255)
KINDS = ["ship", "iceberg", "moon", "person", "building", "plane", "tree", "gear", "tower", "train"]
_land = None


def _polys():
    global _land
    if _land is None:
        out = []
        for f in json.load(open(LAND, encoding="utf-8"))["features"]:
            g = f["geometry"]
            for poly in (g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]):
                ring = np.array(poly[0], np.float32)
                out.append((ring, ring[:, 0].min(), ring[:, 0].max(), ring[:, 1].min(), ring[:, 1].max()))
        _land = out
    return _land


# ---------- torn paper ----------
def torn_mask(size, seed, amp=9):
    w, h = size
    n = noise((w, h), seed, scales=((40, .5), (9, .3), (3, .2)))
    yy, xx = np.mgrid[:h, :w].astype("f")
    d = np.minimum.reduce([xx, w - 1 - xx, yy, h - 1 - yy])
    m = np.clip((d - amp * (1.4 + n * 1.2)) / 2.2, 0, 1)
    return Image.fromarray((m * 255).astype("uint8"))


def torn_window(art, seed, border=14):
    """a picture on a torn sheet of paper, with a soft shadow"""
    w, h = art.size
    sheet = Image.new("RGBA", (w + border * 2, h + border * 2), (236, 232, 222, 255))
    sheet.alpha_composite(art.convert("RGBA"), (border, border))
    sheet.putalpha(torn_mask(sheet.size, seed))
    sh = Image.new("RGBA", (sheet.width + 60, sheet.height + 60), (0, 0, 0, 0))
    a = sheet.getchannel("A").point(lambda v: int(v * .5))
    sh.paste((20, 16, 14, 255), (34, 42), a)
    sh = sh.filter(ImageFilter.GaussianBlur(11))
    sh.alpha_composite(sheet, (30, 30))
    return sh


# ---------- the map ----------
def map_art(places, size, seed=1, span_min=18.0):
    """land from the Natural Earth file around the places; returns (image, project) where project(lon, lat) -> px"""
    w, h = size
    lons = [p["lon"] for p in places] or [0]
    lats = [p["lat"] for p in places] or [0]
    cx, cy = (min(lons) + max(lons)) / 2, (min(lats) + max(lats)) / 2
    spanx = max(span_min, (max(lons) - min(lons)) * 1.6)
    spany = max(span_min * h / w, (max(lats) - min(lats)) * 1.6)
    sc = min(w / spanx, h / spany)           # px per degree (equirectangular, good enough at story scale)
    k = lambda lon, lat: ((lon - cx) * sc + w / 2, (cy - lat) * sc + h / 2)
    img = np.zeros((h, w, 3), np.uint8)
    img[:] = (150, 104, 54)                   # sea, BGR
    n = noise((w, h), seed, scales=((120, .5), (30, .3)))
    img = np.clip(img + (n[:, :, None] * 9), 0, 255).astype(np.uint8)
    land = np.zeros((h, w), np.uint8)
    x0, x1, y0, y1 = cx - w / 2 / sc - 2, cx + w / 2 / sc + 2, cy - h / 2 / sc - 2, cy + h / 2 / sc + 2
    for ring, a, b, c, d in _polys():
        if b < x0 or a > x1 or d < y0 or c > y1:
            continue
        pts = np.stack([(ring[:, 0] - cx) * sc + w / 2, (cy - ring[:, 1]) * sc + h / 2], 1).astype(np.int32)
        cv2.fillPoly(land, [pts], 255, lineType=cv2.LINE_AA)
    m = (land > 127)[:, :, None]
    paper = np.array((150, 190, 214), np.uint8) + (noise((w, h), seed + 1)[:, :, None] * 7).astype(np.int16)
    img = np.where(m, np.clip(paper, 0, 255).astype(np.uint8), img)
    edge = cv2.morphologyEx(land, cv2.MORPH_GRADIENT, np.ones((5, 5), np.uint8))
    img[edge > 100] = (60, 78, 92)
    out = Image.fromarray(img[:, :, ::-1]).convert("RGBA")
    d = ImageDraw.Draw(out)
    r = random.Random(seed)
    for _ in range(14):                       # soft clouds over the sea
        x, y, s = r.uniform(0, w), r.uniform(0, h), r.uniform(50, 110)
        c = Image.new("RGBA", out.size, (0, 0, 0, 0))
        ImageDraw.Draw(c).ellipse([x - s, y - s * .45, x + s, y + s * .45], fill=(255, 255, 255, 70))
        out.alpha_composite(c.filter(ImageFilter.GaussianBlur(14)))
    return out, k


def map_marks(img, k, places, progress, t=0.0):
    """dots, a dashed route and yellow name tags, drawn on a copy; progress 0..1 reveals them in order"""
    out = img.copy()
    d = ImageDraw.Draw(out)
    pts = [k(p["lon"], p["lat"]) for p in places]
    n = len(pts)
    shown = progress * max(1, n)
    for a, b in zip(pts, pts[1:]):
        pass
    for i in range(n - 1):
        q = max(0, min(1, shown - i - .3))
        if q <= 0:
            continue
        (x0, y0), (x1, y1) = pts[i], pts[i + 1]
        steps = 40
        for s in range(0, int(steps * q), 2):
            u0, u1 = s / steps, min(q, (s + 1) / steps)
            d.line([(x0 + (x1 - x0) * u0, y0 + (y1 - y0) * u0), (x0 + (x1 - x0) * u1, y0 + (y1 - y0) * u1)], fill=RED, width=6)
    f = font("elite.ttf", 34)
    for i, (p, (x, y)) in enumerate(zip(places, pts)):
        q = max(0, min(1, shown - i + .2))
        if q <= 0:
            continue
        pulse = 1 + .22 * math.sin(t * 6 + i)
        r = 13 * min(1, q * 2) * pulse
        d.ellipse([x - r * 1.9, y - r * 1.9, x + r * 1.9, y + r * 1.9], outline=RED[:3] + (110,), width=3)
        d.ellipse([x - r, y - r, x + r, y + r], fill=RED, outline=(255, 255, 255, 255), width=3)
        if p.get("name"):
            tw = d.textlength(p["name"].upper(), font=f)
            bx = min(max(8, x + 22), out.width - tw - 28)
            by = min(max(8, y - 54), out.height - 52)
            d.rectangle([bx, by, bx + tw + 20, by + 44], fill=YELLOW)
            d.text((bx + 10, by + 4), p["name"].upper(), font=f, fill=INK)
    return out


# ---------- flat cut-outs ----------
def sil(kind, w, h, seed=1):
    S = 3
    im = Image.new("RGBA", (w * S, h * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    X = lambda v: v * w * S
    Y = lambda v: v * h * S
    P = lambda pts: [(X(a), Y(b)) for a, b in pts]
    dark, mid, light = (34, 32, 36, 255), (92, 66, 52, 255), (236, 230, 216, 255)
    if kind == "ship":
        d.polygon(P([(.02, .62), (.98, .62), (.9, .86), (.1, .86)]), fill=dark)
        d.rectangle([X(.04), Y(.6), X(.96), Y(.66)], fill=(196, 46, 40, 255))
        d.rectangle([X(.1), Y(.46), X(.9), Y(.62)], fill=light)
        d.rectangle([X(.2), Y(.38), X(.8), Y(.46)], fill=(214, 206, 188, 255))
        for i in range(4):
            x = .26 + i * .14
            d.rectangle([X(x), Y(.12), X(x + .07), Y(.4)], fill=(222, 170, 70, 255))
            d.rectangle([X(x), Y(.12), X(x + .07), Y(.19)], fill=dark)
        for i in range(18):
            d.rectangle([X(.12 + i * .043), Y(.5), X(.14 + i * .043), Y(.54)], fill=dark)
    elif kind == "iceberg":
        d.polygon(P([(0, 1), (.12, .6), (.3, .5), (.42, .18), (.52, .3), (.62, .05), (.78, .42), (.9, .5), (1, 1)]), fill=(214, 232, 240, 255))
        d.polygon(P([(.42, .18), (.52, .3), (.45, .5), (.3, .5)]), fill=(168, 200, 218, 255))
        d.polygon(P([(.62, .05), (.78, .42), (.6, .55), (.52, .3)]), fill=(240, 248, 252, 255))
        d.polygon(P([(.45, .5), (.6, .55), (.9, .5), (1, 1), (.3, 1)]), fill=(150, 186, 206, 255))
    elif kind == "moon":
        d.ellipse([X(.05), Y(.05), X(.95), Y(.95)], fill=(206, 204, 198, 255))
        for cx, cy, r in [(.35, .35, .12), (.62, .55, .17), (.42, .72, .08), (.7, .25, .06)]:
            d.ellipse([X(cx - r), Y(cy - r), X(cx + r), Y(cy + r)], fill=(168, 166, 162, 255))
    elif kind == "person":
        d.ellipse([X(.38), Y(.02), X(.62), Y(.26)], fill=(226, 184, 150, 255))
        d.polygon(P([(.3, .3), (.7, .3), (.78, .7), (.22, .7)]), fill=dark)
        d.rectangle([X(.3), Y(.68), X(.44), Y(.98)], fill=(54, 52, 62, 255))
        d.rectangle([X(.56), Y(.68), X(.7), Y(.98)], fill=(54, 52, 62, 255))
        d.polygon(P([(.45, .3), (.55, .3), (.5, .5)]), fill=light)
    elif kind == "building":
        d.rectangle([X(.15), Y(.15), X(.85), Y(1)], fill=(150, 120, 98, 255))
        d.polygon(P([(.1, .15), (.5, 0), (.9, .15)]), fill=dark)
        for r in range(5):
            for c in range(4):
                d.rectangle([X(.22 + c * .16), Y(.24 + r * .14), X(.3 + c * .16), Y(.32 + r * .14)], fill=(244, 216, 120, 255) if (r + c + seed) % 3 else dark)
        d.rectangle([X(.42), Y(.86), X(.58), Y(1)], fill=dark)
    elif kind == "plane":
        d.ellipse([X(.05), Y(.38), X(.95), Y(.62)], fill=light, outline=dark, width=S * 2)
        d.polygon(P([(.4, .5), (.62, .5), (.5, .05), (.34, .05)]), fill=(196, 46, 40, 255))
        d.polygon(P([(.4, .5), (.62, .5), (.52, .95), (.36, .95)]), fill=(196, 46, 40, 255))
        d.polygon(P([(.08, .5), (.2, .5), (.12, .2), (.04, .2)]), fill=dark)
    elif kind == "tree":
        d.rectangle([X(.45), Y(.55), X(.55), Y(1)], fill=mid)
        for cx, cy, r in [(.5, .3, .3), (.3, .45, .22), (.7, .45, .22)]:
            d.ellipse([X(cx - r), Y(cy - r), X(cx + r), Y(cy + r)], fill=(70, 120, 76, 255))
    elif kind == "gear":
        cx, cy = X(.5), Y(.5)
        R = min(X(.5), Y(.5))
        pts = []
        for i in range(24):
            a = i * math.pi / 12
            r = R * (.98 if i % 2 == 0 else .78)
            pts += [(cx + math.cos(a - .1) * r, cy + math.sin(a - .1) * r), (cx + math.cos(a + .1) * r, cy + math.sin(a + .1) * r)]
        d.polygon(pts, fill=(120, 124, 132, 255))
        d.ellipse([cx - R * .3, cy - R * .3, cx + R * .3, cy + R * .3], fill=(0, 0, 0, 0))
    elif kind == "tower":
        d.polygon(P([(.42, .1), (.58, .1), (.7, 1), (.3, 1)]), fill=(110, 96, 90, 255))
        d.rectangle([X(.49), Y(0), X(.51), Y(.12)], fill=dark)
        for i in range(6):
            d.rectangle([X(.36 + i * .0), Y(.2 + i * .13), X(.64), Y(.22 + i * .13)], fill=dark)
    else:  # train
        for i in range(3):
            x = .03 + i * .32
            d.rectangle([X(x), Y(.3), X(x + .3), Y(.72)], fill=(150, 56, 48, 255) if i else dark)
            if i:
                for j in range(3):
                    d.rectangle([X(x + .04 + j * .08), Y(.38), X(x + .08 + j * .08), Y(.5)], fill=(244, 216, 120, 255))
        d.rectangle([X(.03), Y(.1), X(.12), Y(.3)], fill=dark)
        for i in range(8):
            x = .08 + i * .12
            d.ellipse([X(x), Y(.68), X(x + .08), Y(.88)], fill=dark)
    out = im.resize((w, h), Image.LANCZOS)
    # a thin white paper rim, like a cut-out
    a = out.getchannel("A")
    rim = a.filter(ImageFilter.MaxFilter(7)).filter(ImageFilter.GaussianBlur(1))
    base = Image.new("RGBA", out.size, (246, 242, 232, 255))
    base.putalpha(rim)
    base.alpha_composite(out)
    return base


def keyout(path):
    """a bought picture on a plain light background -> a cut-out with a transparent background"""
    im = cv2.imread(str(path), cv2.IMREAD_COLOR)
    if im is None:
        return None
    h, w = im.shape[:2]
    scale = 900 / max(h, w)
    if scale < 1:
        im = cv2.resize(im, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)
        h, w = im.shape[:2]
    bg = np.median(np.concatenate([im[:6].reshape(-1, 3), im[-6:].reshape(-1, 3), im[:, :6].reshape(-1, 3), im[:, -6:].reshape(-1, 3)]), 0)
    dist = np.linalg.norm(im.astype(np.float32) - bg.astype(np.float32), axis=2)
    cand = (dist < 38).astype(np.uint8)
    lab = np.zeros((h + 2, w + 2), np.uint8)
    flood = cand.copy()
    seeds = [(x, 0) for x in range(0, w, 8)] + [(x, h - 1) for x in range(0, w, 8)] + [(0, y) for y in range(0, h, 8)] + [(w - 1, y) for y in range(0, h, 8)]
    mask = np.zeros((h + 2, w + 2), np.uint8)
    for (x, y) in seeds:
        if cand[y, x] and not mask[y + 1, x + 1]:
            cv2.floodFill(flood, mask, (x, y), 2, flags=4 | cv2.FLOODFILL_MASK_ONLY | (255 << 8))
    bgm = mask[1:-1, 1:-1] > 0
    alpha = np.where(bgm, 0, 255).astype(np.uint8)
    alpha = cv2.GaussianBlur(cv2.erode(alpha, np.ones((3, 3), np.uint8)), (0, 0), 1.2)
    rgba = np.dstack([im[:, :, ::-1], alpha])
    out = Image.fromarray(rgba, "RGBA")
    box = out.getchannel("A").point(lambda v: 255 if v > 20 else 0).getbbox()
    return out.crop(box) if box else out


# ---------- type, highlighter, scribbles ----------
def highlighter(text, size=70, seed=1):
    f = font("elite.ttf", size)
    probe = ImageDraw.Draw(Image.new("L", (4, 4)))
    tw = int(probe.textlength(text, font=f))
    w, h = tw + 70, int(size * 1.5)
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    r = random.Random(seed)
    d.polygon([(4, h * .16 + r.uniform(-3, 3)), (w - 6, h * .1), (w - 2, h * .88), (8, h * .92)], fill=YELLOW)
    d.text((35, h * .15), text, font=f, fill=INK)
    return im


def big_text(text, size=230):
    f = font("caslon.ttf", size)
    probe = ImageDraw.Draw(Image.new("L", (4, 4)))
    while probe.textlength(text, font=f) > 960 and size > 60:
        size -= 10
        f = font("caslon.ttf", size)
    w = int(probe.textlength(text, font=f)) + 40
    im = Image.new("RGBA", (w, int(size * 1.3)), (0, 0, 0, 0))
    ImageDraw.Draw(im).text((20, 0), text, font=f, fill=INK)
    return im


def scribble_points(w, h, seed=1, loops=2.15):
    r = random.Random(seed)
    pts = []
    n = 90
    for i in range(n + 1):
        a = -2.2 + loops * 2 * math.pi * i / n
        k = 1 + .09 * math.sin(i * .7) + i / n * .1
        pts.append((w / 2 + math.cos(a) * w / 2 * k * (1 - .04 * r.random()), h / 2 + math.sin(a) * h / 2 * k * (1 - .04 * r.random())))
    return pts


def scribble(size, seed, progress, width=9):
    w, h = size
    im = Image.new("RGBA", (w + 40, h + 40), (0, 0, 0, 0))
    pts = scribble_points(w, h, seed)
    k = max(2, int(len(pts) * progress))
    d = ImageDraw.Draw(im)
    d.line([(x + 20, y + 20) for x, y in pts[:k]], fill=RED, width=width, joint="curve")
    return im


def splatter(size, seed):
    w, h = size
    r = random.Random(seed)
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    for _ in range(5):
        x, y, s = r.uniform(.2, .8) * w, r.uniform(.2, .8) * h, r.uniform(16, 36)
        d.ellipse([x - s, y - s * .8, x + s, y + s * .8], fill=RED)
        for _ in range(7):
            a = r.uniform(0, 6.28)
            L = r.uniform(s, s * 3)
            d.ellipse([x + math.cos(a) * L - 5, y + math.sin(a) * L - 5, x + math.cos(a) * L + 5, y + math.sin(a) * L + 5], fill=RED)
    return im.filter(ImageFilter.GaussianBlur(.8))


def polaroid(art, label, seed, size=(380, 460)):
    w, h = size
    im = Image.new("RGBA", (w, h), (244, 240, 230, 255))
    d = ImageDraw.Draw(im)
    pw, ph = w - 44, h - 120
    d.rectangle([22, 22, 22 + pw, 22 + ph], fill=(198, 192, 180, 255))
    if art is not None:
        a = art.copy()
        a.thumbnail((pw - 20, ph - 20), Image.LANCZOS)
        im.alpha_composite(a, (22 + (pw - a.width) // 2, 22 + (ph - a.height) // 2))
    if label:
        sz = 40
        f = font("marker.ttf", sz)
        txt = label[:24].upper()
        while d.textlength(txt, font=f) > w - 36 and sz > 18:
            sz -= 3
            f = font("marker.ttf", sz)
        d.text((w // 2, h - 48), txt, font=f, fill=INK, anchor="mm")
    n = noise((w, h), seed, scales=((30, .4), (3, .2)))
    arr = np.asarray(im, "f")
    arr[:, :, :3] = np.clip(arr[:, :, :3] + n[:, :, None] * 5, 0, 255)
    im = Image.fromarray(arr.astype("uint8"), "RGBA")
    tape = Image.new("RGBA", (130, 40), (226, 214, 170, 200))
    im.alpha_composite(tape.rotate(random.Random(seed).uniform(-8, 8), expand=True), (w // 2 - 65, -6))
    sh = Image.new("RGBA", (w + 50, h + 50), (0, 0, 0, 0))
    sh.paste((20, 16, 14, 150), (30, 36), Image.new("L", (w, h), 255))
    sh = sh.filter(ImageFilter.GaussianBlur(9))
    sh.alpha_composite(im, (16, 16))
    return sh


def string_line(a, b, progress, size, sag=24):
    """a red string between two points with a little sag; progress draws it from a to b"""
    im = Image.new("RGBA", size, (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    n = 36
    pts = []
    for i in range(int(n * progress) + 1):
        u = i / n
        pts.append((a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u + math.sin(u * math.pi) * sag))
    if len(pts) > 1:
        d.line(pts, fill=(186, 30, 36, 235), width=5)
    return im


def light_bands(size, t, strength=.2):
    """window light and shadow drifting slowly over the desk; multiply the frame by the result"""
    w, h = size
    yy, xx = np.mgrid[:h, :w].astype("f")
    u = (xx * .8 + yy * .6 + t * 16) / 300.0
    band = 1 / (1 + np.exp(-(np.sin(u * math.pi) * 3.2)))
    g = np.clip(1 - strength * (1 - band), 0, 1) * (1 - .06 * ((xx / w - .5) ** 2 + (yy / h - .5) ** 2))
    return g[:, :, None].astype("f")
