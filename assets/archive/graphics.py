"""Graphics: frames (20), diagrams (40), overlays (30), text layouts (54)."""
import math
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from core import reg, noise, font

INK = (58, 44, 32, 255)

# ---------------------------------------------------------------- frames
FRAME_SPECS = {
    "rule-1": dict(rules=[(.04, 3)]), "rule-2": dict(rules=[(.04, 3), (.055, 1)]), "rule-3": dict(rules=[(.03, 2), (.042, 1), (.054, 1)]),
    "rule-heavy-thin": dict(rules=[(.035, 7), (.058, 1)]), "dashed": dict(rules=[(.04, 2)], dash=True),
    "rounded": dict(rules=[(.04, 3)], round=True), "double-rounded": dict(rules=[(.035, 3), (.05, 1)], round=True),
    "corner-ticks": dict(ticks=True), "crop-marks": dict(crop=True), "neatline-ticks": dict(rules=[(.05, 2)], ticks=True),
    "passe-partout": dict(mat=.07), "ledger": dict(rules=[(.04, 2)], ledger=True), "film-strip": dict(film=True),
    "polaroid": dict(mat=.05, bottom=.16), "ticket": dict(rules=[(.04, 2)], notch=True), "brackets": dict(brackets=True),
    "ornate-corners": dict(rules=[(.04, 2)], ornate=True), "label-plate": dict(rules=[(.04, 2)], plate=True),
    "grid-margin": dict(rules=[(.05, 1)], margin_ticks=True), "scan-frame": dict(rules=[(.012, 2), (.03, 1)]),
}


def make_frame(spec, size, ink=INK):
    w, h = size
    im = Image.new("RGBA", size, (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    m = min(w, h)
    for inset, wd in spec.get("rules", []):
        i = inset * m
        box = (i, i, w - i, h - i)
        if spec.get("round"):
            d.rounded_rectangle(box, radius=m * .04, outline=ink, width=max(1, int(wd * m / 300)))
        elif spec.get("dash"):
            for x in range(int(i), int(w - i), 18):
                d.line((x, i, x + 10, i), fill=ink, width=2)
                d.line((x, h - i, x + 10, h - i), fill=ink, width=2)
            for y in range(int(i), int(h - i), 18):
                d.line((i, y, i, y + 10), fill=ink, width=2)
                d.line((w - i, y, w - i, y + 10), fill=ink, width=2)
        else:
            d.rectangle(box, outline=ink, width=max(1, int(wd * m / 300)))
    if spec.get("ticks"):
        i, L = .05 * m, .04 * m
        for cx, cy, sx, sy in ((i, i, 1, 1), (w - i, i, -1, 1), (i, h - i, 1, -1), (w - i, h - i, -1, -1)):
            d.line((cx, cy, cx + sx * L, cy), fill=ink, width=2)
            d.line((cx, cy, cx, cy + sy * L), fill=ink, width=2)
        for k in range(1, 20):
            x = i + (w - 2 * i) * k / 20
            d.line((x, i, x, i + (L * .5 if k % 5 else L * .9)), fill=ink, width=1)
    if spec.get("crop"):
        i, L = .06 * m, .05 * m
        for cx, cy, sx, sy in ((i, i, -1, -1), (w - i, i, 1, -1), (i, h - i, -1, 1), (w - i, h - i, 1, 1)):
            d.line((cx, cy, cx + sx * L, cy), fill=ink, width=1)
            d.line((cx, cy, cx, cy + sy * L), fill=ink, width=1)
    if spec.get("mat"):
        t = spec["mat"] * m
        b = spec.get("bottom", spec["mat"]) * m
        col = (236, 228, 208, 255)
        d.rectangle((0, 0, w, t), fill=col)
        d.rectangle((0, 0, t, h), fill=col)
        d.rectangle((w - t, 0, w, h), fill=col)
        d.rectangle((0, h - b, w, h), fill=col)
        d.rectangle((t, t, w - t, h - b), outline=(150, 130, 100, 255), width=1)
    if spec.get("ledger"):
        i = .04 * m
        d.line((i, h * .14, w - i, h * .14), fill=ink, width=2)
        for k in range(1, 5):
            x = i + (w - 2 * i) * k / 5
            d.line((x, i, x, h - i), fill=ink, width=1)
    if spec.get("film"):
        band = .1 * h
        d.rectangle((0, 0, w, band), fill=(24, 22, 22, 255))
        d.rectangle((0, h - band, w, h), fill=(24, 22, 22, 255))
        for k in range(0, w, int(band * 1.1)):
            for y0 in (band * .3, h - band * .7):
                d.rounded_rectangle((k + band * .3, y0, k + band * .7, y0 + band * .4), radius=3, fill=(210, 200, 180, 255))
    if spec.get("notch"):
        i, r = .04 * m, .035 * m
        for cx, cy in ((i, h / 2), (w - i, h / 2)):
            d.ellipse((cx - r, cy - r, cx + r, cy + r), outline=ink, width=2)
    if spec.get("brackets"):
        i, L = .05 * m, .12 * m
        for cx, cy, sx, sy in ((i, i, 1, 1), (w - i, i, -1, 1), (i, h - i, 1, -1), (w - i, h - i, -1, -1)):
            d.line((cx + sx * L, cy, cx, cy, cx, cy + sy * L), fill=ink, width=4)
    if spec.get("ornate"):
        i, r = .04 * m, .05 * m
        for cx, cy, a in ((i, i, 0), (w - i, i, 90), (i, h - i, 270), (w - i, h - i, 180)):
            d.arc((cx - r, cy - r, cx + r, cy + r), a, a + 90, fill=ink, width=2)
    if spec.get("plate"):
        d.rectangle((w * .3, h * .88, w * .7, h * .96), outline=ink, width=2)
    if spec.get("margin_ticks"):
        i = .05 * m
        for k in range(1, 40):
            y = i + (h - 2 * i) * k / 40
            d.line((i - 8, y, i, y), fill=ink, width=1)
            d.line((w - i, y, w - i + 8, y), fill=ink, width=1)
    return im


def _frame(sp):
    return lambda size=(480, 270), ink=INK: make_frame(sp, size, ink)


for _n, _sp in FRAME_SPECS.items():
    reg("frame", _n, _frame(_sp))

# ---------------------------------------------------------------- diagrams: 20 drawings x 2 variants


def _small_noise(w, h, r):
    g = r.standard_normal((max(2, h // 60), max(2, w // 60))).astype("f")
    n = np.asarray(Image.fromarray(g).resize((w, h), Image.Resampling.BICUBIC))
    return n / (np.abs(n).max() + 1e-6)


def d_rings(d, w, h, ink, r, v):
    n = 3 + v * 2
    for k in range(n):
        rad = min(w, h) * (.1 + .38 * (k + 1) / n)
        d.ellipse((w / 2 - rad, h / 2 - rad, w / 2 + rad, h / 2 + rad), outline=ink, width=2)


def d_grid(d, w, h, ink, r, v):
    n = 6 + 6 * v
    for k in range(1, n):
        d.line((w * k / n, 0, w * k / n, h), fill=ink, width=1)
        d.line((0, h * k / n, w, h * k / n), fill=ink, width=1)


def d_scale(d, w, h, ink, r, v):
    n = 40 + 20 * v
    for k in range(n + 1):
        x = w * .05 + w * .9 * k / n
        d.line((x, h * .5, x, h * .5 + (h * .3 if k % 10 == 0 else h * .15 if k % 5 == 0 else h * .08)), fill=ink, width=2)
    d.line((w * .05, h * .5, w * .95, h * .5), fill=ink, width=2)


def d_compass(d, w, h, ink, r, v):
    cx, cy, R = w / 2, h / 2, min(w, h) * .42
    d.ellipse((cx - R, cy - R, cx + R, cy + R), outline=ink, width=2)
    for a in range(0, 360, 45 // (1 + v)):
        t = math.radians(a)
        k = 1 if a % 90 == 0 else .6
        d.line((cx, cy, cx + math.cos(t) * R * k, cy + math.sin(t) * R * k), fill=ink, width=2 if a % 90 == 0 else 1)


def d_bars(d, w, h, ink, r, v):
    n = 6 + 4 * v
    for k in range(n):
        bh = r.uniform(.15, .85) * h
        x = w * (.08 + .84 * k / n)
        d.rectangle((x, h - bh, x + w * .6 / n, h), outline=ink, width=2)


def d_line_graph(d, w, h, ink, r, v):
    y, pts, n = h * .5, [], 12 + 8 * v
    for k in range(n):
        y = min(h * .9, max(h * .1, y + r.uniform(-.13, .13) * h))
        pts.append((w * (.05 + .9 * k / (n - 1)), y))
    d.line(pts, fill=ink, width=3)
    d.line((w * .05, h * .92, w * .95, h * .92), fill=ink, width=1)
    d.line((w * .05, h * .08, w * .05, h * .92), fill=ink, width=1)


def d_pie(d, w, h, ink, r, v):
    cx, cy, R, a = w / 2, h / 2, min(w, h) * .42, 0
    for _ in range(4 + v * 2):
        s = r.uniform(30, 90)
        d.pieslice((cx - R, cy - R, cx + R, cy + R), a, a + s, outline=ink, width=2)
        a += s


def d_timeline(d, w, h, ink, r, v):
    d.line((w * .04, h * .5, w * .96, h * .5), fill=ink, width=3)
    n = 5 + 3 * v
    for k in range(n):
        x = w * (.08 + .84 * k / (n - 1))
        d.ellipse((x - 7, h * .5 - 7, x + 7, h * .5 + 7), outline=ink, width=2)
        d.line((x, h * .5, x, h * (.3 if k % 2 else .7)), fill=ink, width=1)


def d_pins(d, w, h, ink, r, v):
    pts = [(r.uniform(.1, .9) * w, r.uniform(.15, .85) * h) for _ in range(5 + 3 * v)]
    d.line(pts, fill=ink, width=1)
    for x, y in pts:
        d.ellipse((x - 6, y - 6, x + 6, y + 6), outline=ink, width=2)


def d_hatch(d, w, h, ink, r, v):
    d.rectangle((w * .1, h * .1, w * .9, h * .9), outline=ink, width=2)
    for k in range(-int(h), int(w), 14 - 4 * v):
        d.line((w * .1 + k, h * .9, w * .1 + k + h * .8, h * .1), fill=ink, width=1)


def d_contour(d, w, h, ink, r, v):
    n = _small_noise(w, h, r)
    for lvl in np.linspace(-.8, .8, 7 + 4 * v):
        ys, xs = np.where(np.abs(n - lvl) < .011)
        for y, x in zip(ys[::2], xs[::2]):
            d.point((x, y), fill=ink)


def d_orbit(d, w, h, ink, r, v):
    cx, cy = w / 2, h / 2
    for k in range(3 + v):
        a, b = w * (.15 + .1 * k), h * (.1 + .08 * k)
        d.ellipse((cx - a, cy - b, cx + a, cy + b), outline=ink, width=1)
    d.ellipse((cx - 8, cy - 8, cx + 8, cy + 8), fill=ink)


def d_spiral(d, w, h, ink, r, v):
    k = min(w, h) * .028 * (1 + v * .3)
    d.line([(w / 2 + math.cos(t) * t * k, h / 2 + math.sin(t) * t * k) for t in np.linspace(0, 14, 300)], fill=ink, width=2)


def d_radar(d, w, h, ink, r, v):
    cx, cy, R, n = w / 2, h / 2, min(w, h) * .42, 5 + v
    for k in (.33, .66, 1):
        d.polygon([(cx + math.cos(2 * math.pi * i / n) * R * k, cy + math.sin(2 * math.pi * i / n) * R * k) for i in range(n)], outline=ink)
    d.polygon([(cx + math.cos(2 * math.pi * i / n) * R * r.uniform(.3, 1), cy + math.sin(2 * math.pi * i / n) * R * r.uniform(.3, 1)) for i in range(n)], outline=ink, width=3)


def d_nodes(d, w, h, ink, r, v):
    pts = [(r.uniform(.1, .9) * w, r.uniform(.1, .9) * h) for _ in range(7 + 4 * v)]
    for k, p in enumerate(pts):
        for q in pts[k + 1:k + 3]:
            d.line((p, q), fill=ink, width=1)
    for x, y in pts:
        d.ellipse((x - 7, y - 7, x + 7, y + 7), outline=ink, width=2)


def d_stairs(d, w, h, ink, r, v):
    n, pts = 6 + 3 * v, []
    for k in range(n):
        pts += [(w * (.08 + .84 * k / n), h * (.85 - .7 * k / n)), (w * (.08 + .84 * (k + 1) / n), h * (.85 - .7 * k / n))]
    d.line(pts, fill=ink, width=3)


def d_flow(d, w, h, ink, r, v):
    for k in range(3 + v):
        y = h * (.2 + .6 * k / (2 + v))
        d.line((w * .1, y, w * .85, y), fill=ink, width=3)
        d.polygon([(w * .85, y - 10), (w * .93, y), (w * .85, y + 10)], fill=ink)


def d_stars(d, w, h, ink, r, v):
    for _ in range(30 + 30 * v):
        x, y, s = r.uniform(0, w), r.uniform(0, h), r.uniform(1, 3.2)
        d.ellipse((x - s, y - s, x + s, y + s), outline=ink)
    d.line([(r.uniform(.2, .8) * w, r.uniform(.2, .8) * h) for _ in range(4)], fill=ink, width=1)


def d_tubes(d, w, h, ink, r, v):
    for k in range(2 + v):
        y = h * (.25 + .5 * k / (1 + v))
        d.rounded_rectangle((w * .08, y - 16, w * .92, y + 16), radius=16, outline=ink, width=3)


def d_gauge(d, w, h, ink, r, v):
    cx, cy, R = w / 2, h * .8, min(w * .45, h * .75)
    d.arc((cx - R, cy - R, cx + R, cy + R), 180, 360, fill=ink, width=3)
    n = 10 + 10 * v
    for k in range(n + 1):
        a = math.pi + math.pi * k / n
        d.line((cx + math.cos(a) * R * .88, cy + math.sin(a) * R * .88, cx + math.cos(a) * R, cy + math.sin(a) * R), fill=ink, width=2)
    a = math.pi + math.pi * r.uniform(.2, .8)
    d.line((cx, cy, cx + math.cos(a) * R * .85, cy + math.sin(a) * R * .85), fill=ink, width=4)


DIAGRAMS = dict(rings=d_rings, grid=d_grid, scale=d_scale, compass=d_compass, bars=d_bars, line_graph=d_line_graph, pie=d_pie, timeline=d_timeline,
                pins=d_pins, hatch=d_hatch, contour=d_contour, orbit=d_orbit, spiral=d_spiral, radar=d_radar, nodes=d_nodes, stairs=d_stairs,
                flow=d_flow, stars=d_stars, tubes=d_tubes, gauge=d_gauge)


def make_diagram(fn, size, ink, seed, variant):
    im = Image.new("RGBA", size, (0, 0, 0, 0))
    fn(ImageDraw.Draw(im), size[0], size[1], ink, np.random.default_rng(seed), variant)
    return im


def _diagram(fn, v):
    return lambda size=(360, 240), ink=INK, seed=1: make_diagram(fn, size, ink, seed, v)


for _n, _fn in DIAGRAMS.items():
    for _v in (0, 1):
        reg("diagram", f"{_n}-{'ab'[_v]}", _diagram(_fn, _v), drawing=_n)

# ---------------------------------------------------------------- overlays: 30 (RGB frame, frame number, seed) -> RGB frame


def _arr(img):
    return np.asarray(img.convert("RGB"), "f")


def _img(a):
    return Image.fromarray(np.clip(a, 0, 255).astype("uint8"))


def ov_grain(s):
    return lambda img, i=0, seed=0: _img(_arr(img) + np.random.default_rng(seed * 1000 + i).standard_normal(img.size[::-1] + (1,)).astype("f") * s)


def ov_vig(k):
    def f(img, i=0, seed=0):
        w, h = img.size
        x = np.linspace(-1, 1, w, dtype="f")[None, :]
        y = np.linspace(-1, 1, h, dtype="f")[:, None]
        return _img(_arr(img) * (1 - k * ((x * x + y * y) * .5) ** 1.55)[:, :, None])
    return f


def ov_dust(n):
    def f(img, i=0, seed=0):
        im = img.convert("RGB").copy()
        d = ImageDraw.Draw(im, "RGBA")
        r = np.random.default_rng(seed * 1000 + i // 2)
        for _ in range(n):
            x, y, s = r.uniform(0, im.width), r.uniform(0, im.height), r.uniform(.6, 2.2)
            d.ellipse((x - s, y - s, x + s, y + s), fill=(240, 236, 224, int(r.uniform(40, 120))) if r.random() > .4 else (20, 18, 16, int(r.uniform(40, 120))))
        return im
    return f


def ov_scratch(n):
    def f(img, i=0, seed=0):
        im = img.convert("RGB").copy()
        d = ImageDraw.Draw(im, "RGBA")
        r = np.random.default_rng(seed * 1000 + i)
        for _ in range(n):
            x = r.uniform(0, im.width)
            d.line((x, 0, x + r.uniform(-4, 4), im.height * r.uniform(.3, 1)), fill=(240, 236, 224, int(r.uniform(30, 90))), width=1)
        return im
    return f


def ov_leak(col):
    def f(img, i=0, seed=0):
        w, h = img.size
        x = np.linspace(0, 1, w, dtype="f")[None, :, None]
        g = np.exp(-x * 4.5) * np.asarray(col, "f") * .55 * (.75 + .25 * math.sin(i / 9.0 + seed))
        return _img(_arr(img) + np.broadcast_to(g, (h, w, 3)))
    return f


def ov_bloom(k):
    def f(img, i=0, seed=0):
        a = _arr(img)
        b = np.asarray(_img(np.clip(a - 170, 0, None)).filter(ImageFilter.GaussianBlur(max(2, img.width / 90))), "f")
        return _img(a + b * k)
    return f


def ov_fibre(k):
    return lambda img, i=0, seed=0: _img(_arr(img) * (1 + noise(img.size, 99 + seed, ((3, 1.), (1, .7)))[:, :, None] * .012 * k))


def ov_burn(k):
    def f(img, i=0, seed=0):
        w, h = img.size
        n = noise(img.size, 5 + seed, ((90, 1.), (20, .4)))
        yy, xx = np.mgrid[:h, :w].astype("f")
        d = np.minimum(np.minimum(xx, w - 1 - xx), np.minimum(yy, h - 1 - yy)) / min(w, h)
        m = np.exp(-np.clip(d * 9 + n * .5, 0, None)) * k
        return _img(_arr(img) * (1 - m)[:, :, None] * np.array([1, .9, .8])[None, None, :])
    return f


def ov_grade(kind):
    def f(img, i=0, seed=0):
        a = _arr(img)
        if kind == "sepia": a = a @ np.array([[.39, .35, .27], [.77, .69, .53], [.19, .17, .13]])
        elif kind == "cool": a = a * np.array([.92, 1.0, 1.1])
        elif kind == "faded": a = a * .86 + 30
        elif kind == "contrast": a = (a - 128) * 1.22 + 128
        elif kind == "warm": a = a * np.array([1.08, 1.0, .88])
        return _img(a)
    return f


for _s in (1.5, 3, 5, 8): reg("overlay", f"grain-{_s}", ov_grain(_s))
for _k in (.15, .3, .45, .6): reg("overlay", f"vignette-{_k}", ov_vig(_k))
for _n in (14, 40, 90): reg("overlay", f"dust-{_n}", ov_dust(_n))
for _n in (1, 3, 6): reg("overlay", f"scratches-{_n}", ov_scratch(_n))
for _n, _c in (("amber", (255, 150, 40)), ("magenta", (220, 60, 140)), ("teal", (40, 190, 180)), ("white", (255, 245, 230))): reg("overlay", f"leak-{_n}", ov_leak(_c))
for _k in (.3, .6, 1.0): reg("overlay", f"bloom-{_k}", ov_bloom(_k))
for _k in (1, 3): reg("overlay", f"fibre-{_k}", ov_fibre(_k))
for _k in (.4, .8): reg("overlay", f"burn-{_k}", ov_burn(_k))
for _g in ("sepia", "cool", "faded", "contrast", "warm"): reg("overlay", f"grade-{_g}", ov_grade(_g))

# ---------------------------------------------------------------- layouts: 9 anchors x 6 text styles
ANCHORS = {"tl": (0, 0), "tc": (.5, 0), "tr": (1, 0), "ml": (0, .5), "mc": (.5, .5), "mr": (1, .5), "bl": (0, 1), "bc": (.5, 1), "br": (1, 1)}
TEXT_STYLES = {"serif-title": ("caslon.ttf", .085, (236, 224, 198)), "italic-title": ("caslon_i.ttf", .085, (236, 224, 198)),
               "mono-label": ("elite.ttf", .032, (226, 214, 188)), "stroke-label": ("marker.ttf", .06, (238, 222, 190)),
               "big-number": ("caslon.ttf", .2, (236, 224, 198)), "caption-bar": ("elite.ttf", .04, (240, 232, 214))}


def layout(img, anchor, style, text, sub=None, alpha=1.0, color=None):
    img = img.convert("RGBA")
    w, h = img.size
    fn, rel, col = TEXT_STYLES[style]
    col = color or col
    ov = Image.new("RGBA", img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    f = font(fn, h * rel)
    ax, ay = ANCHORS[anchor]
    mx, my = w * .06, h * .06
    bb = d.textbbox((0, 0), text, font=f)
    tw, th = bb[2] - bb[0], bb[3] - bb[1]
    sf = font("elite.ttf", h * .028)
    sbb = d.textbbox((0, 0), sub or " ", font=sf)
    sw, sh = sbb[2] - sbb[0], sbb[3] - sbb[1]
    bw = max(tw, sw if sub else 0)
    bh = th + (sh + h * .012 if sub else 0)
    x = mx + (w - 2 * mx - bw) * ax
    y = my + (h - 2 * my - bh) * ay
    a = int(255 * alpha)
    if style == "caption-bar":
        d.rectangle((x - 16, y - 10, x + bw + 16, y + bh + 14), fill=(14, 12, 10, int(170 * alpha)))
    if style == "stroke-label":
        d.rectangle((x - 18, y - 6, x + bw + 18, y + th + 18), fill=(150, 57, 28, int(230 * alpha)))
    d.text((x - bb[0], y - bb[1]), text, font=f, fill=col + (a,))
    if sub:
        d.text((x - sbb[0], y + th + h * .012 - sbb[1] + 4), sub, font=sf, fill=(200, 190, 168, a))
    return Image.alpha_composite(img, ov).convert("RGB")


def _layout(a, s):
    return lambda img, text="Príncipe", sub=None, alpha=1.0: layout(img, a, s, text, sub, alpha)


for _a in ANCHORS:
    for _s in TEXT_STYLES:
        reg("layout", f"{_a}-{_s}", _layout(_a, _s), anchor=_a, style=_s)
