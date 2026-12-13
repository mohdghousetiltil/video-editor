"""Documentary cards: the paper-and-ink graphics that sit between footage shots (16:9, 1920x1080).
Four kinds, all drawn from the archive kit with Pillow and NumPy:
  map      a real coastline map with a pin and a close-up photo          {"place", "lon", "lat", "caption", "tag"}
  badge    a compass rose with a red paint splash and a name            {"name", "role"}
  clock    a flip clock that counts up, with a line under it            {"number", "unit"}
  callout  a fact plate on dark blueprint paper with a red tag            {"text", "tag"}
  mood     a dark plate with drifting light and a title (stands in for footage that could not be made)
card_frame(card, t, dur, seed) -> RGB PIL image at time t."""
import math
import random
from functools import lru_cache
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

import core
import surfaces
from core import get, font, noise, ease

W, H = 1920, 1080
CREAM = (232, 222, 194)
INK = (52, 40, 30)
RED = (176, 48, 32)
DEEP = (10, 30, 34)          # the dark teal of the footage grade
PROBE = ImageDraw.Draw(Image.new("L", (4, 4)))


def wrap(text, fnt, width):
    words, lines, cur = str(text).split(), [], ""
    for w in words:
        t = (cur + " " + w).strip()
        if PROBE.textlength(t, font=fnt) <= width:
            cur = t
        else:
            if cur:
                lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines


@lru_cache(maxsize=16)
def paper(seed, stock="parchment", size=(W, H)):
    rgb, strength = surfaces.STOCKS[stock]
    return surfaces.make_paper(size, rgb, strength, 3, seed).convert("RGBA")


@lru_cache(maxsize=8)
def dark_bg(seed):
    """Deep teal with slow cloudy light and grain, the colour of the footage."""
    n = noise((W // 4, H // 4), seed, ((60, .6), (18, .3), (5, .1)))
    n = np.asarray(Image.fromarray(n).resize((W, H), Image.Resampling.BICUBIC))
    base = np.zeros((H, W, 3), np.float32)
    base[:] = DEEP
    y, x = np.mgrid[0:H, 0:W]
    glow = np.exp(-(((x - W * .62) / (W * .5)) ** 2 + ((y - H * .38) / (H * .55)) ** 2))
    base += (glow[..., None] * np.array([18, 46, 48], np.float32)) + n[..., None] * 7
    return Image.fromarray(np.clip(base, 0, 255).astype(np.uint8)).convert("RGBA")


def shadow(img, off=(14, 18), blur=18, alpha=120):
    a = img.getchannel("A").point(lambda v: int(v * alpha / 255))
    sh = Image.new("RGBA", img.size, (0, 0, 0, 0))
    sh.putalpha(a)
    pad = blur * 3
    out = Image.new("RGBA", (img.width + pad * 2, img.height + pad * 2), (0, 0, 0, 0))
    out.alpha_composite(sh, (pad + off[0], pad + off[1]))
    return out.filter(ImageFilter.GaussianBlur(blur)), pad


def put(canvas, img, xy, angle=0, scale=1.0, alpha=1.0, drop=True):
    """Lays a picture on the canvas centred on xy, with a soft shadow, rotated and scaled."""
    if scale != 1.0:
        img = img.resize((max(1, int(img.width * scale)), max(1, int(img.height * scale))), Image.BILINEAR)
    if angle:
        img = img.rotate(angle, expand=True, resample=Image.BICUBIC)
    if alpha < 1.0:
        img = img.copy()
        img.putalpha(img.getchannel("A").point(lambda v: int(v * alpha)))
    x, y = int(xy[0] - img.width / 2), int(xy[1] - img.height / 2)
    if drop:
        sh, pad = shadow(img)
        paste(canvas, sh, x - pad, y - pad)
    paste(canvas, img, x, y)


def paste(canvas, img, x, y):
    """alpha_composite that tolerates a picture hanging over the edge."""
    if x >= canvas.width or y >= canvas.height or x + img.width <= 0 or y + img.height <= 0:
        return
    if x < 0 or y < 0:
        img = img.crop((max(0, -x), max(0, -y), img.width, img.height))
        x, y = max(0, x), max(0, y)
    canvas.alpha_composite(img, (x, y))


def text_img(text, fnt, fill, spacing=0):
    w = int(PROBE.textlength(text, font=fnt)) + spacing * len(text) + 12
    img = Image.new("RGBA", (w, int(fnt.size * 1.35)), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if not spacing:
        d.text((6, 2), text, font=fnt, fill=fill)
    else:
        x = 6
        for ch in text:
            d.text((x, 2), ch, font=fnt, fill=fill)
            x += PROBE.textlength(ch, font=fnt) + spacing
    return img


def ribbon(text, size=54, color=RED, tail="notch", seed=3):
    """A red paper ribbon with cream lettering."""
    f = font("caslon.ttf", size)
    t = text_img(text, f, CREAM + (255,))
    w, h = t.width + 80, int(size * 1.7)
    img = Image.new("RGBA", (w + 36, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    pts = [(0, 0), (w, 0), (w + 36, h // 2), (w, h), (0, h)] if tail == "notch" else [(0, 0), (w, 0), (w, h), (0, h)]
    d.polygon(pts, fill=color + (255,))
    grain = (np.random.default_rng(seed).standard_normal((h, w + 36)) * 9).astype(np.int16)
    arr = np.asarray(img).astype(np.int16)
    arr[..., :3] = np.clip(arr[..., :3] + grain[..., None], 0, 255)
    img = Image.fromarray(arr.astype(np.uint8), "RGBA")
    img.alpha_composite(t, (40, (h - t.height) // 2))
    return img


def splash(size, seed, color=RED):
    """A paint splash: a blotchy disc with flicks, made from thresholded noise."""
    w, h = size
    r = random.Random(seed)
    n = noise((w, h), seed, ((40, .5), (12, .35), (4, .25)))
    y, x = np.mgrid[0:h, 0:w]
    d = np.sqrt(((x - w / 2) / (w / 2)) ** 2 + ((y - h / 2) / (h / 2)) ** 2)
    body = (d + n * .14) < .66
    a = (body * 255).astype(np.uint8)
    img = Image.new("RGBA", size, color + (255,))
    img.putalpha(Image.fromarray(a).filter(ImageFilter.GaussianBlur(1.2)))
    drops = ImageDraw.Draw(img)
    for _ in range(14):
        ang = r.uniform(0, math.tau)
        rr = r.uniform(.72, .9) * min(w, h) / 2
        cx, cy = w / 2 + math.cos(ang) * rr, h / 2 + math.sin(ang) * rr
        s = r.uniform(3, 10)
        drops.ellipse((cx - s, cy - s, cx + s, cy + s), fill=color + (255,))
    arr = np.asarray(img).astype(np.int16)
    arr[..., :3] = np.clip(arr[..., :3] + (n[..., None] * 22).astype(np.int16), 0, 255)
    return Image.fromarray(arr.astype(np.uint8), "RGBA")


def fit(text, name, width, start, floor, lines_max=2):
    size = start
    while size > floor:
        f = font(name, size)
        ls = wrap(text, f, width)
        if len(ls) <= lines_max:
            return f, ls
        size -= 6
    f = font(name, floor)
    return f, wrap(text, f, width)


def zoom(img, k, cx=.5, cy=.5):
    """A slow push: crop a smaller window of the frame and scale it back up."""
    if k <= 1.0001:
        return img
    w, h = int(W / k), int(H / k)
    x = int((W - w) * cx)
    y = int((H - h) * cy)
    return img.crop((x, y, x + w, y + h)).resize((W, H), Image.BILINEAR)


# ---------- the cards ----------
# ---------- real maps: the coastline of the place, from the Natural Earth land outlines ----------
_LAND = None


def land():
    """Outer land rings as (lon/lat array, bounding box), read once."""
    global _LAND
    if _LAND is None:
        import json, os
        _LAND = []
        try:
            with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "mapdoc", "geo", "ne_50m_land.geojson"), encoding="utf-8") as fh:
                data = json.load(fh)
            for f in data.get("features", []):
                g = f.get("geometry") or {}
                polys = [g["coordinates"]] if g.get("type") == "Polygon" else g.get("coordinates", []) if g.get("type") == "MultiPolygon" else []
                for poly in polys:
                    if poly:
                        a = np.asarray(poly[0], np.float64)[:, :2]
                        _LAND.append((a, (a[:, 0].min(), a[:, 1].min(), a[:, 0].max(), a[:, 1].max())))
        except (OSError, ValueError, KeyError):
            pass
    return _LAND


@lru_cache(maxsize=12)
def region_map(lon, lat, span, w, h, sea, ground, coast, at=(.5, .5), ss=2):
    """The land around (lon, lat), `span` degrees of longitude wide, the place at fraction `at` of the picture."""
    cosl = max(.3, math.cos(math.radians(lat)))
    W2, H2 = w * ss, h * ss
    sx = W2 / span
    sy = sx / cosl
    lon0 = lon - at[0] * W2 / sx
    lat0 = lat + at[1] * H2 / sy
    img = Image.new("RGBA", (W2, H2), sea)
    d = ImageDraw.Draw(img)
    step = 1 if span <= 8 else 2 if span <= 16 else 5 if span <= 40 else 10
    for g in range(int(math.floor(lon0 / step)) * step, int(lon0 + W2 / sx) + step, step):
        x = (g - lon0) * sx
        d.line((x, 0, x, H2), fill=coast[:3] + (28,), width=ss)
    for g in range(int(math.floor((lat0 - H2 / sy) / step)) * step, int(lat0) + step, step):
        y = (lat0 - g) * sy
        d.line((0, y, W2, y), fill=coast[:3] + (28,), width=ss)
    lw = (lon0, lon0 + W2 / sx, lat0 - H2 / sy, lat0)
    for ring, (bx0, by0, bx1, by1) in land():
        if bx1 < lw[0] or bx0 > lw[1] or by1 < lw[2] or by0 > lw[3]:
            continue
        pts = list(zip(((ring[:, 0] - lon0) * sx).tolist(), ((lat0 - ring[:, 1]) * sy).tolist()))
        if len(pts) < 3:
            continue
        d.polygon(pts, fill=ground)
        d.line(pts + [pts[0]], fill=coast, width=3 * ss, joint="curve")
    return img.resize((w, h), Image.Resampling.LANCZOS)


def has_coords(c):
    return isinstance(c.get("lon"), (int, float)) and isinstance(c.get("lat"), (int, float)) and not isinstance(c.get("lon"), bool)


def num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def card_route(c, t, dur, seed):
    """A journey: both ends pinned on the real coastline, a dashed route drawing itself from one to the other."""
    lon, lat = float(c["lon"]), max(-80.0, min(80.0, float(c["lat"])))
    lon2, lat2 = float(c["lon2"]), max(-80.0, min(80.0, float(c["lat2"])))
    lc, tc = (lon + lon2) / 2, (lat + lat2) / 2
    cosl = max(.3, math.cos(math.radians(tc)))
    span = max(abs(lon - lon2) * 1.5, abs(lat - lat2) * W / (H * .55 * cosl), 8.0)
    span = min(span, 150.0)
    bg = paper(seed).copy()
    reg = region_map(round(lc, 2), round(tc, 2), round(span, 1), W, H, (96, 128, 138, 70), (0, 0, 0, 0), INK + (205,))
    q0 = ease(0, .7, t)
    bg.alpha_composite(reg if q0 >= 1 else Image.blend(Image.new("RGBA", reg.size, (0, 0, 0, 0)), reg, q0))
    sx = W / span
    sy = sx / cosl
    P = lambda lo, la: (W / 2 + (lo - lc) * sx, H / 2 - (la - tc) * sy)
    a, b = P(lon, lat), P(lon2, lat2)
    ln = math.hypot(b[0] - a[0], b[1] - a[1]) or 1
    ctrl = ((a[0] + b[0]) / 2 - (b[1] - a[1]) * .22, (a[1] + b[1]) / 2 + (b[0] - a[0]) * .22 - ln * .06)
    pts = []
    for k in range(121):
        u = k / 120
        pts.append(((1 - u) ** 2 * a[0] + 2 * (1 - u) * u * ctrl[0] + u * u * b[0], (1 - u) ** 2 * a[1] + 2 * (1 - u) * u * ctrl[1] + u * u * b[1]))
    d = ImageDraw.Draw(bg)
    prog = ease(.5, 2.4, t)
    n = int(120 * prog)
    for k in range(0, max(0, n - 1), 3):
        d.line((pts[k], pts[min(n, k + 2)]), fill=RED + (235,), width=7)
    comp = get("diagram", "compass-a")((240, 240), INK + (255,), seed)
    bg.alpha_composite(comp, (W - 320, H - 320))
    for (pt, name, k0) in ((a, c.get("place", ""), .2), (b, c.get("to", ""), 2.2)):
        q = ease(k0, k0 + .4, t)
        if q <= 0:
            continue
        pn = get("prop", "pin-red")((84, 84), seed)
        put(bg, pn, (pt[0] + 4, pt[1] - 36 + (1 - q) * -160), drop=True)
        if name:
            lab = text_img(str(name), font("caslon_i.ttf", 64), INK + (255,), spacing=2)
            halo = Image.new("RGBA", (lab.width + 50, lab.height + 20), CREAM + (190,))
            halo.alpha_composite(lab, (25, 10))
            put(bg, halo, (pt[0], pt[1] + 70), alpha=q, drop=False)
    if n > 2:   # the head of the route pulses
        hx, hy = pts[n]
        r = 14 + 5 * math.sin(t * 7)
        d.ellipse((hx - r, hy - r, hx + r, hy + r), fill=RED + (255,), outline=(255, 240, 220, 255), width=3)
    if c.get("tag"):
        rb = ribbon(str(c["tag"]).upper(), 58)
        qr = ease(.9, 1.5, t)
        if qr > 0:
            w = max(1, int(rb.width * qr))
            bg.alpha_composite(rb.crop((0, 0, w, rb.height)), (110, 80))
    if c.get("caption"):
        cf, cl = fit(str(c["caption"]), "marker.ttf", 900, 54, 34, 1)
        cap = text_img(" ".join(cl), cf, INK + (255,))
        bg.alpha_composite(cap, (116, 190))
    return bg, 1.0 + .05 * (t / max(dur, .1)), (.5, .5)


def card_map(c, t, dur, seed):
    if has_coords(c) and num(c.get("lon2")) and num(c.get("lat2")):
        return card_route(c, t, dur, seed)
    bg = paper(seed).copy()
    d = ImageDraw.Draw(bg)
    ink = INK + (255,)
    has = has_coords(c)
    pin = (W * .68, H * .5)
    if has:
        lon, lat = float(c["lon"]), max(-80.0, min(80.0, float(c["lat"])))
        reg = region_map(round(lon, 2), round(lat, 2), 26.0, W, H, (96, 128, 138, 70), (0, 0, 0, 0), INK + (205,), (pin[0] / W, pin[1] / H))
        q0 = ease(0, .7, t)
        if q0 < 1:
            reg = Image.blend(Image.new("RGBA", reg.size, (0, 0, 0, 0)), reg, q0)
        bg.alpha_composite(reg)
    else:
        cont = get("diagram", "contour-a")((W - 160, H - 160), INK + (255,), seed)
        cont.putalpha(cont.getchannel("A").point(lambda v: int(v * .2)))
        bg.alpha_composite(cont, (80, 80))
        pin = (W * .5, H * .62)
    d = ImageDraw.Draw(bg)
    for gx in range(0, W, 160):
        d.line((gx, 0, gx, H), fill=INK + (14,), width=1)
    for gy in range(0, H, 160):
        d.line((0, gy, W, gy), fill=INK + (14,), width=1)
    comp = get("diagram", "compass-a")((260, 260), INK + (255,), seed)
    bg.alpha_composite(comp, (W - 340, H - 340))
    out = bg
    # the place: a pulsing ring, a red pin and its name in the margin
    qp = ease(.2, .6, t)
    if qp > 0:
        px, py = pin
        for k in range(2):
            ph = ((t * .8) + k * .5) % 1
            r = 14 + ph * 70
            d2 = ImageDraw.Draw(out)
            d2.ellipse((px - r, py - r, px + r, py + r), outline=RED + (int(190 * (1 - ph) * qp),), width=4)
        pn = get("prop", "pin-red")((92, 92), seed)
        put(out, pn, (px + 4, py - 40 + (1 - qp) * -200), drop=True)
        pf = font("caslon_i.ttf", 76)
        lab = text_img(str(c.get("place", "")), pf, INK + (255,), spacing=2)
        halo = Image.new("RGBA", (lab.width + 60, lab.height + 24), CREAM + (170,))
        halo.alpha_composite(lab, (30, 12))
        put(out, halo, (px, py + 78), alpha=qp, drop=False)
    # the pinned photo drops in: a close-up of the same coast
    if has:
        q = ease(.25, .85, t)
        ph = Image.new("RGBA", (560, 640), (240, 233, 214, 255))
        close = region_map(round(lon, 2), round(lat, 2), 3.2, 480, 470, (22, 52, 58, 255), (70, 92, 84, 255), (190, 214, 200, 255))
        photo = close.copy()
        pd = ImageDraw.Draw(photo)
        cx, cy = 240, 235
        pd.ellipse((cx - 9, cy - 9, cx + 9, cy + 9), fill=RED + (255,), outline=(255, 240, 220, 255), width=3)
        ph.paste(photo.convert("RGB"), (40, 40))
        cf, cl = fit(str(c.get("caption", "")), "marker.ttf", 480, 46, 26, 1)
        cap = text_img(" ".join(cl), cf, INK + (255,))
        ph.alpha_composite(cap, ((560 - cap.width) // 2, 540))
        sway = 1.2 * math.sin(t * 1.3)                      # the pinned photo keeps swaying a little
        put(out, ph, (W * .27, H * .5 + (1 - q) * -240), angle=-4 + (1 - q) * 6 + sway * q, alpha=min(1, q * 2))
        pin2 = get("prop", "pin-red")((92, 92), seed)
        if q > .9:
            put(out, pin2, (W * .27 + 6, H * .5 - 318 + (1 - q) * -240), drop=True)
    if c.get("tag"):
        rb = ribbon(str(c["tag"]).upper(), 58)
        qr = ease(.9, 1.5, t)
        if qr > 0:
            w = max(1, int(rb.width * qr))
            out.alpha_composite(rb.crop((0, 0, w, rb.height)), (int(W * (.27 if has else .5) - rb.width / 2 + (150 if has else 0)), int(H * .5 + 330 if has else H * .2)))
    return out, 1.0 + .05 * (t / max(dur, .1)), (.62, .5)


def card_badge(c, t, dur, seed):
    bg = dark_bg(seed).copy()
    comp = get("diagram", "compass-a")((980, 980), CREAM + (255,), seed)
    comp.putalpha(comp.getchannel("A").point(lambda v: int(v * .32)))
    rot = comp.rotate(-8 + 10 * (t / max(dur, .1)), resample=Image.BICUBIC)
    bg.alpha_composite(rot, (int(W * .5 - 490), int(H * .5 - 490)))
    qs = ease(.05, .5, t)
    sp = splash((1000, 860), seed)
    if qs > 0:
        s = .55 + .45 * qs
        put(bg, sp, (W * .5, H * .5), scale=s, alpha=qs, drop=False)
    name = str(c.get("name", ""))
    f, lines = fit(name, "caslon.ttf", 900, 170, 90, 2)
    qn = ease(.35, .8, t)
    y = H * .5 - 70 * len(lines) + 20
    for ln in lines:
        ti = text_img(ln, f, CREAM + (255,))
        put(bg, ti, (W * .5, y + f.size * .55 + (1 - qn) * 24), alpha=qn, drop=True)
        y += f.size * 1.05
    if c.get("role"):
        rb = ribbon(str(c["role"]), 52, color=(150, 38, 26), tail="none")
        qr = ease(.7, 1.2, t)
        if qr > 0:
            w = max(1, int(rb.width * qr))
            bg.alpha_composite(rb.crop((0, 0, w, rb.height)), (int(W * .5 - rb.width / 2), int(y + 20)))
    return bg, 1.0 + .05 * (t / max(dur, .1)), (.5, .5)


def card_clock(c, t, dur, seed):
    bg = paper(seed + 1).copy()
    cont = get("diagram", "contour-b")((W - 160, H - 160), INK + (255,), seed + 1)
    cont.putalpha(cont.getchannel("A").point(lambda v: int(v * .22)))
    bg.alpha_composite(cont, (80, 80))
    try:
        target = int(str(c.get("number", "0")).strip().split()[0])
    except ValueError:
        target = 0
    target = max(0, min(999, target))
    count = ease(.15, 1.4, t)
    shown = int(round(target * count))
    digits = str(shown).rjust(len(str(target)), "0")
    unit = str(c.get("unit", "hours earlier"))
    uf = font("caslon_i.ttf", 84)
    room = int(W * .86) - (260 * len(digits) + 150)       # the label gets what the plate can hold, smaller type when it is long
    sz = 84
    while sz > 40 and PROBE.textlength(unit, font=font("caslon_i.ttf", sz)) > room:
        sz -= 4
    uf = font("caslon_i.ttf", sz)
    plank = Image.new("RGBA", (260 * len(digits) + 150 + int(max(360, min(room, PROBE.textlength(unit, font=uf) + 40))), 330), (38, 36, 34, 255))
    pd = ImageDraw.Draw(plank)
    pd.rounded_rectangle((0, 0, plank.width - 1, plank.height - 1), radius=16, outline=(90, 86, 80, 255), width=5)
    fd = font("anton.ttf", 250)
    for k, ch in enumerate(digits):
        x0 = 60 + k * 270
        pd.rounded_rectangle((x0, 38, x0 + 240, 292), radius=14, fill=(18, 18, 18, 255))
        pd.text((x0 + 120, 168), ch, font=fd, fill=(238, 234, 222, 255), anchor="mm")
        pd.line((x0, 166, x0 + 240, 166), fill=(0, 0, 0, 255), width=6)
    pd.text((60 + len(digits) * 270 + 60, 175), unit, font=uf, fill=(236, 226, 198, 255), anchor="lm")
    qq = ease(0, .35, t)
    put(bg, plank, (W / 2, H * .5 + (1 - qq) * 60), alpha=qq, angle=-1.5)
    return bg, 1.0 + .05 * (t / max(dur, .1)), (.5, .5)


def card_callout(c, t, dur, seed):
    """A fact plate: the one fact the narration states, set large on blueprint paper under a red tag."""
    bg = dark_bg(seed + 2).copy()
    d = ImageDraw.Draw(bg)
    for gx in range(0, W, 120):
        d.line((gx, 0, gx, H), fill=(120, 190, 190, 16), width=1)
    for gy in range(0, H, 120):
        d.line((0, gy, W, gy), fill=(120, 190, 190, 16), width=1)
    line = (178, 226, 220, 255)
    # corner brackets draw themselves around the text
    x0, y0, x1, y1 = 230, 250, W - 230, H - 250
    qb = ease(0, .8, t)
    L = 120 * qb
    for (cx, cy, dx, dy) in ((x0, y0, 1, 1), (x1, y0, -1, 1), (x0, y1, 1, -1), (x1, y1, -1, -1)):
        d.line((cx, cy, cx + dx * L, cy), fill=line, width=6)
        d.line((cx, cy, cx, cy + dy * L), fill=line, width=6)
    words = str(c.get("text", "")).split()
    f, lines = fit(" ".join(words), "caslon.ttf", x1 - x0 - 140, 130, 62, 3)
    lh = int(f.size * 1.18)
    top = (H - lh * len(lines)) // 2 + 20
    shown = len(words) * ease(.35, 1.6, t)
    k = 0
    for i, ln in enumerate(lines):
        ws = ln.split()
        wid = PROBE.textlength(ln, font=f)
        x = (W - wid) / 2
        for w in ws:
            a = max(0.0, min(1.0, shown - k))
            k += 1
            if a > 0:
                im = text_img(w, f, (238, 240, 232, int(255 * a)))
                bg.alpha_composite(im, (int(x), top + i * lh + int((1 - a) * 14)))
            x += PROBE.textlength(w + " ", font=f)
    qr = ease(1.5, 2.0, t)
    if qr > 0:
        d.line((W // 2 - 220 * qr, top + lh * len(lines) + 34, W // 2 + 220 * qr, top + lh * len(lines) + 34), fill=RED + (255,), width=5)
    if c.get("tag"):
        qt = ease(.1, .6, t)
        rb = ribbon(str(c["tag"]), 56)
        put(bg, rb, (W / 2, y0 - 10 + (1 - qt) * -40), alpha=qt, drop=True)
    return bg, 1.0 + .04 * (t / max(dur, .1)), (.5, .5)


def card_mood(c, t, dur, seed):
    bg = dark_bg(seed + 5).copy()
    # drifting dust in a light shaft
    r = random.Random(seed)
    d = ImageDraw.Draw(bg)
    for _ in range(90):
        x0, y0, sp = r.uniform(0, W), r.uniform(0, H), r.uniform(8, 34)
        x = (x0 + t * sp) % W
        y = (y0 - t * sp * .4) % H
        s = r.uniform(1, 3.2)
        d.ellipse((x - s, y - s, x + s, y + s), fill=(190, 230, 225, int(r.uniform(30, 110))))
    title = str(c.get("title", ""))
    if title:
        f, lines = fit(title, "caslon.ttf", 1300, 120, 70, 2)
        qn = ease(.3, 1.0, t)
        y = H * .74
        for ln in lines:
            ti = text_img(ln, f, CREAM + (255,))
            put(bg, ti, (W * .5, y + (1 - qn) * 20), alpha=qn, drop=True)
            y += f.size * 1.05
    return bg, 1.0 + .05 * (t / max(dur, .1)), (.5, .5)


KINDS = {"map": card_map, "badge": card_badge, "clock": card_clock, "callout": card_callout, "mood": card_mood}


def card_frame(card, t, dur, seed=1):
    fn = KINDS.get(card.get("type"), card_mood)
    img, k, (cx, cy) = fn(card, t, dur, seed)
    return zoom(img.convert("RGB"), k, cx, cy)
