"""Surfaces and marks: papers (60), brush labels (60), stamps (40), desk props (20), edges (12)."""
import math
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from core import reg, noise, font, wob

# ---------------------------------------------------------------- papers: 12 stocks x 5 wear levels
STOCKS = {"cream": ((226, 203, 160), 12), "vellum": ((236, 225, 196), 8), "kraft": ((178, 143, 100), 16),
          "newsprint": ((208, 204, 192), 14), "blueprint": ((38, 74, 120), 9), "ledger": ((200, 214, 184), 11),
          "manila": ((222, 190, 140), 13), "grey-card": ((176, 176, 170), 10), "parchment": ((214, 184, 130), 17),
          "tracing": ((232, 230, 222), 6), "cardboard": ((156, 122, 86), 19), "linen": ((218, 210, 192), 15)}


def make_paper(size, rgb, strength, wear, seed=1):
    w, h = size
    a = np.asarray(rgb, "f") + noise(size, seed)[:, :, None] * strength
    if wear:
        yy, xx = np.mgrid[:h, :w]
        d = np.minimum(np.minimum(xx, w - 1 - xx), np.minimum(yy, h - 1 - yy)).astype("f")
        stain = noise(size, seed + 3, ((160, 1.), (60, .5)))
        z = (stain - stain.mean()) / (stain.std() + 1e-6)
        a *= (1 - np.clip(z * .5 - .3, 0, None) * .04 * wear)[:, :, None]
        a *= (1 - .05 * wear * np.exp(-d / (min(w, h) * .06)))[:, :, None]
    img = Image.fromarray(np.clip(a, 0, 255).astype("uint8"))
    if wear:
        r = np.random.default_rng(seed + 7)
        dr = ImageDraw.Draw(img, "RGBA")
        for _ in range(int(wear * w * h / 4200)):
            x, y, s = r.uniform(0, w), r.uniform(0, h), r.uniform(.6, 2.2) * max(1, w / 900)
            dr.ellipse((x - s, y - s, x + s, y + s), fill=(120, 78, 40, int(r.uniform(30, 90))))
        if wear >= 3:
            for _ in range(wear - 2):
                x = r.uniform(.15, .85) * w
                dr.line((x, 0, x + r.uniform(-.06, .06) * w, h), fill=(60, 45, 30, 60), width=1)
                dr.line((x + 2, 0, x + 2 + r.uniform(-.06, .06) * w, h), fill=(255, 250, 235, 70), width=1)
    return img


def _paper(rgb, s, wr):
    return lambda size=(480, 270), seed=1: make_paper(size, rgb, s, wr, seed)


for _n, (_rgb, _s) in STOCKS.items():
    for _w in range(5):
        reg("paper", f"{_n}-wear{_w}", _paper(_rgb, _s, _w), stock=_n, wear=_w)

# ---------------------------------------------------------------- brush labels: 10 shapes x 6 pigments
PIGMENTS = {"rust": "#96391c", "graphite": "#3a3a3d", "indigo": "#2c3a6b", "olive": "#5c6128", "ochre": "#b07a1d", "plum": "#5d2a48"}


def make_stroke(shape, size, color, seed=7):
    w, h = size
    r = np.random.default_rng(seed)
    out = Image.new("RGBA", size)
    d = ImageDraw.Draw(out)

    def bands(n, lo, hi, widths, x0=.012, x1=.97, taper=False, dry=False):
        for _ in range(n):
            y = int(r.uniform(lo, hi) * h)
            x = r.uniform(x0, x0 + .05) * w
            z = r.uniform(x1 - .05, x1) * w
            wd = max(1, int(h * r.uniform(*widths)))
            if taper:
                steps = 14
                for i in range(steps):
                    xa = x + (z - x) * i / steps
                    xb = x + (z - x) * (i + 1) / steps
                    d.line((xa, y, xb, y + r.uniform(-1, 1)), fill=color, width=max(1, int(wd * (1 - i / steps * .85))))
            elif dry:
                xs = np.linspace(x, z, 30)
                for a, b in zip(xs[:-1], xs[1:]):
                    if r.random() > .22:
                        d.line((a, y, b, y + r.uniform(-1.5, 1.5)), fill=color, width=wd)
            else:
                d.line((x, y, z, y + int(r.uniform(-.06, .06) * h)), fill=color, width=wd)

    if shape == "flat": bands(220, .09, .91, (.004, .054))
    elif shape == "thin": bands(90, .38, .62, (.004, .03))
    elif shape == "wide": bands(260, .04, .96, (.01, .07))
    elif shape == "taper": bands(80, .2, .8, (.04, .1), taper=True)
    elif shape == "dry": bands(120, .12, .88, (.012, .06), dry=True)
    elif shape == "double":
        bands(90, .1, .38, (.01, .05))
        bands(90, .62, .9, (.01, .05))
    elif shape == "underline":
        bands(40, .8, .95, (.01, .05))
        bands(20, .84, .9, (.01, .03), x0=.1, x1=.8)
    elif shape == "bracket":
        for _ in range(3):
            wob(d, [(w * .2, h * .08), (w * .06, h * .1), (w * .06, h * .9), (w * .2, h * .92)], color, h * .07, r, 2)
    elif shape == "circle":
        pts = [(w / 2 + math.cos(t) * w * .44 * (1 + .03 * r.uniform(-1, 1)), h / 2 + math.sin(t) * h * .42) for t in np.linspace(0, 2 * math.pi * 1.12, 40)]
        wob(d, pts, color, h * .06, r, 2)
    elif shape == "arrow":
        wob(d, [(w * .04, h * .55), (w * .55, h * .48), (w * .93, h * .5)], color, h * .09, r, 2)
        wob(d, [(w * .78, h * .15), (w * .95, h * .5), (w * .78, h * .85)], color, h * .09, r, 2)
    return out.filter(ImageFilter.GaussianBlur(.6))


def _stroke(s, c):
    return lambda size=(360, 80), seed=7: make_stroke(s, size, c, seed)


for _sh in ("flat", "thin", "wide", "taper", "dry", "double", "underline", "bracket", "circle", "arrow"):
    for _pn, _pc in PIGMENTS.items():
        reg("stroke", f"{_sh}-{_pn}", _stroke(_sh, _pc), shape=_sh, pigment=_pn)

# ---------------------------------------------------------------- stamps: 10 shapes x 4 inks
INKS = {"red": (150, 38, 30), "blue": (36, 56, 120), "black": (30, 28, 28), "green": (44, 94, 58)}
STAMP_TEXT = {"ring": "RECEIVED", "ring2": "CHECKED", "rect": "CANCELLED", "rect2": "FILED", "oval": "PLATE IV", "punch": "NO. 1919",
              "datebox": "29 MAY 1919", "banner": "SPECIMEN", "seal": "OFFICIAL", "corner": "COPY"}


def make_stamp(shape, size, ink, seed=3, text=None):
    w, h = size
    text = text or STAMP_TEXT[shape]
    m = Image.new("L", size, 0)
    d = ImageDraw.Draw(m)

    def centred(t, fnt, y):
        bb = d.textbbox((0, 0), t, font=fnt)
        d.text(((w - (bb[2] - bb[0])) / 2 - bb[0], y), t, font=fnt, fill=255)

    cx, cy = w / 2, h / 2
    if shape in ("ring", "ring2"):
        r = min(w, h) * .46
        d.ellipse((cx - r, cy - r, cx + r, cy + r), outline=255, width=max(2, int(h * .035)))
        if shape == "ring2":
            d.ellipse((cx - r * .82, cy - r * .82, cx + r * .82, cy + r * .82), outline=255, width=max(1, int(h * .02)))
        centred(text, font("elite.ttf", r * .38), cy - r * .2)
    elif shape in ("rect", "rect2"):
        d.rectangle((w * .04, h * .2, w * .96, h * .8), outline=255, width=max(2, int(h * .04)))
        if shape == "rect2":
            d.rectangle((w * .08, h * .27, w * .92, h * .73), outline=255, width=max(1, int(h * .02)))
        centred(text, font("elite.ttf", h * .24), h * .38)
    elif shape == "oval":
        d.ellipse((w * .03, h * .12, w * .97, h * .88), outline=255, width=max(2, int(h * .04)))
        centred(text, font("elite.ttf", h * .24), h * .36)
    elif shape == "punch":
        r = min(w, h) * .44
        d.ellipse((cx - r, cy - r, cx + r, cy + r), outline=255, width=max(2, int(h * .03)))
        d.ellipse((cx - r * .14, cy - r * .14 - r * .5, cx + r * .14, cy + r * .14 - r * .5), fill=255)
        centred(text, font("elite.ttf", r * .3), cy + r * .1)
    elif shape == "datebox":
        for i in range(3):
            x0 = w * (.04 + i * .32)
            d.rectangle((x0, h * .25, x0 + w * .29, h * .75), outline=255, width=max(2, int(h * .03)))
        for i, t in enumerate(text.split(" ")[:3]):
            f = font("elite.ttf", h * .22)
            bb = d.textbbox((0, 0), t, font=f)
            x0 = w * (.04 + i * .32)
            d.text((x0 + (w * .29 - (bb[2] - bb[0])) / 2 - bb[0], h * .37), t, font=f, fill=255)
    elif shape == "banner":
        d.polygon([(w * .02, h * .25), (w * .94, h * .25), (w * .98, h * .5), (w * .94, h * .75), (w * .02, h * .75), (w * .06, h * .5)], outline=255, width=max(2, int(h * .04)))
        centred(text, font("elite.ttf", h * .26), h * .36)
    elif shape == "seal":
        r = min(w, h) * .46
        pts = [(cx + math.cos(a) * r * (1 if i % 2 == 0 else .88), cy + math.sin(a) * r * (1 if i % 2 == 0 else .88)) for i, a in enumerate(np.linspace(0, 2 * math.pi, 49)[:-1])]
        d.polygon(pts, outline=255, width=max(2, int(h * .03)))
        d.ellipse((cx - r * .7, cy - r * .7, cx + r * .7, cy + r * .7), outline=255, width=max(1, int(h * .02)))
        centred(text, font("elite.ttf", r * .26), cy - r * .14)
    else:
        d.polygon([(w * .02, h * .02), (w * .75, h * .02), (w * .98, h * .5), (w * .75, h * .98), (w * .02, h * .98)], outline=255, width=max(2, int(h * .04)))
        centred(text, font("elite.ttf", h * .3), h * .33)
    n = noise(size, seed, ((6, 1.), (2, .6), (1, .5)))
    a = np.asarray(m, "f") * np.clip((n + 1.5) * 1.6, 0, 1)
    out = Image.new("RGBA", size, tuple(ink) + (0,))
    out.putalpha(Image.fromarray(np.clip(a * .92, 0, 255).astype("uint8")))
    return out.rotate((seed % 9) - 4, resample=Image.Resampling.BICUBIC)


def _stamp(s, c):
    return lambda size=(320, 160), seed=3, text=None: make_stamp(s, size, c, seed, text)


for _sh in STAMP_TEXT:
    for _in, _ic in INKS.items():
        reg("stamp", f"{_sh}-{_in}", _stamp(_sh, _ic), shape=_sh, ink=_in)

# ---------------------------------------------------------------- desk props: tape 5, pins 6, clips 3, corners 3, staple 1, tags 2


def _tape(kind):
    def mk(size=(260, 70), seed=1):
        w, h = size
        r = np.random.default_rng(seed)
        base = {"masking": (224, 210, 168, 215), "washi-red": (214, 120, 110, 205), "clear": (235, 240, 240, 110),
                "blue": (120, 150, 190, 210), "torn": (226, 212, 170, 215)}[kind]
        im = Image.new("RGBA", size, (0, 0, 0, 0))
        d = ImageDraw.Draw(im)
        if kind == "torn":
            top = [(0, 4)] + [(x, 4 + r.uniform(-3, 3)) for x in range(8, w - 8, 10)] + [(w, 4)]
            bot = [(w, h - 4)] + [(x, h - 4 + r.uniform(-3, 3)) for x in range(w - 8, 8, -10)] + [(0, h - 4)]
            d.polygon(top + bot, fill=base)
        elif kind == "clear":
            d.polygon([(0, 0), (w, 2), (w, h - 2), (0, h)], fill=base)
        else:
            d.polygon([(0, 2), (w, 0), (w - 4, h), (4, h - 2)], fill=base)
        if kind == "washi-red":
            for x in range(-h, w, 18):
                d.line((x, h, x + h, 0), fill=(255, 240, 230, 120), width=5)
        return im.filter(ImageFilter.GaussianBlur(.5))
    return mk


for _k in ("masking", "washi-red", "clear", "blue", "torn"):
    reg("prop", f"tape-{_k}", _tape(_k), kind="tape")


def _pin(color):
    def mk(size=(72, 72), seed=1):
        w, h = size
        im = Image.new("RGBA", size, (0, 0, 0, 0))
        d = ImageDraw.Draw(im)
        d.ellipse((w * .22, h * .3, w * .86, h * .94), fill=(0, 0, 0, 80))
        d.ellipse((w * .14, h * .14, w * .72, h * .72), fill=color)
        d.ellipse((w * .22, h * .2, w * .42, h * .38), fill=(255, 255, 255, 150))
        return im.filter(ImageFilter.GaussianBlur(.6))
    return mk


for _n, _c in (("red", (176, 42, 36, 255)), ("brass", (190, 150, 62, 255)), ("black", (36, 36, 38, 255)),
               ("blue", (44, 82, 150, 255)), ("green", (52, 112, 70, 255)), ("white", (232, 228, 214, 255))):
    reg("prop", f"pin-{_n}", _pin(_c), kind="pin")


def _clip(color):
    def mk(size=(70, 190), seed=1):
        w, h = size
        im = Image.new("RGBA", size, (0, 0, 0, 0))
        d = ImageDraw.Draw(im)
        t = max(3, w // 12)
        d.rounded_rectangle((w * .18, h * .05, w * .82, h * .95), radius=w * .3, outline=color, width=t)
        d.rounded_rectangle((w * .34, h * .16, w * .66, h * .84), radius=w * .16, outline=color, width=t)
        return im.filter(ImageFilter.GaussianBlur(.5))
    return mk


for _n, _c in (("steel", (150, 154, 160, 255)), ("brass", (186, 146, 60, 255)), ("black", (40, 40, 44, 255))):
    reg("prop", f"clip-{_n}", _clip(_c), kind="clip")


def _corner(color):
    def mk(size=(96, 96), seed=1):
        w, h = size
        im = Image.new("RGBA", size, (0, 0, 0, 0))
        d = ImageDraw.Draw(im)
        d.polygon([(0, 0), (w, 0), (0, h)], fill=color)
        d.line((w * .05, h * .05, w * .8, h * .05), fill=(255, 255, 255, 60), width=2)
        return im
    return mk


for _n, _c in (("black", (28, 26, 26, 255)), ("cream", (232, 220, 190, 255)), ("red", (150, 40, 34, 255))):
    reg("prop", f"corner-{_n}", _corner(_c), kind="corner")


def _staple(size=(80, 30), seed=1):
    w, h = size
    im = Image.new("RGBA", size, (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    col = (150, 154, 160, 255)
    d.line((w * .1, h * .5, w * .9, h * .5), fill=col, width=4)
    d.line((w * .1, h * .5, w * .1, h * .9), fill=col, width=4)
    d.line((w * .9, h * .5, w * .9, h * .9), fill=col, width=4)
    return im


reg("prop", "staple", _staple, kind="staple")


def _tag(color):
    def mk(size=(170, 90), seed=1):
        w, h = size
        im = Image.new("RGBA", size, (0, 0, 0, 0))
        d = ImageDraw.Draw(im)
        d.polygon([(w * .16, h * .04), (w * .98, h * .04), (w * .98, h * .96), (w * .16, h * .96), (w * .02, h * .5)], fill=color, outline=(60, 45, 30, 255))
        d.ellipse((w * .1, h * .42, w * .18, h * .58), fill=(0, 0, 0, 0), outline=(60, 45, 30, 255))
        return im
    return mk


for _n, _c in (("manila", (226, 196, 140, 255)), ("white", (238, 234, 222, 255))):
    reg("prop", f"tag-{_n}", _tag(_c), kind="tag")

# ---------------------------------------------------------------- edges: 12 ways to cut or tear a layer


def edge_mask(size, kind, seed=1):
    w, h = size
    yy, xx = np.mgrid[:h, :w].astype("f")
    stack = np.stack([xx, w - 1 - xx, yy, h - 1 - yy])
    d = stack.min(0)
    idx = stack.argmin(0)
    pos = np.where(idx < 2, yy, xx)
    n = noise(size, seed, ((40, 1.), (9, .5), (2, .2)))
    amp = min(w, h) * .035
    if kind == "deckle": thr = amp * (n + 1.2)
    elif kind == "torn-all": thr = amp * 1.8 * (n + 1.2)
    elif kind == "torn-top": thr = np.where(idx == 2, amp * 2 * (n + 1.2), 1.0)
    elif kind == "torn-bottom": thr = np.where(idx == 3, amp * 2 * (n + 1.2), 1.0)
    elif kind == "ragged-left": thr = np.where(idx == 0, amp * 2.4 * (n + 1.2), 1.0)
    elif kind == "scallop":
        per = max(12, min(w, h) * .06)
        thr = amp * 1.6 * np.abs(np.sin(math.pi * pos / per))
    elif kind == "zigzag":
        per = max(14, min(w, h) * .05)
        thr = amp * 1.4 * np.abs(((pos % per) / per) * 2 - 1)
    elif kind == "perforated":
        per = max(14, min(w, h) * .05)
        cxp = (pos % per) - per / 2
        thr = np.where(np.hypot(cxp, d - amp * 1.8) < per * .28, 1e9, 0.0)
    elif kind == "burnt": thr = amp * 1.5 * (n + 1.1)
    elif kind == "rounded":
        rad = min(w, h) * .06
        cx = np.clip(xx, rad, w - 1 - rad)
        cy = np.clip(yy, rad, h - 1 - rad)
        return (np.hypot(xx - cx, yy - cy) <= rad).astype("f"), d, np.zeros_like(d)
    elif kind == "cut-corners":
        c = min(w, h) * .09
        m = ((xx + yy) > c) & ((w - 1 - xx + yy) > c) & ((xx + h - 1 - yy) > c) & ((w - 1 - xx + h - 1 - yy) > c)
        return m.astype("f"), d, np.zeros_like(d)
    else: thr = amp * .22 * (n + 1.2)  # ruler-rough
    return (d > thr).astype("f"), d, thr


def apply_edge(img, kind, seed=1):
    img = img.convert("RGBA")
    m, d, thr = edge_mask(img.size, kind, seed)
    a = np.asarray(img, "f").copy()
    mm = np.asarray(Image.fromarray((m * 255).astype("uint8")).filter(ImageFilter.GaussianBlur(.7)), "f") / 255
    if kind == "burnt":
        a[:, :, :3] *= (1 - .75 * np.exp(-np.clip(d - thr, 0, None) / 10.0))[:, :, None]
    a[:, :, 3] *= mm
    return Image.fromarray(np.clip(a, 0, 255).astype("uint8"), "RGBA")


def _edge(k):
    return lambda img, seed=1: apply_edge(img, k, seed)


for _k in ("deckle", "torn-all", "torn-top", "torn-bottom", "ragged-left", "scallop", "zigzag", "perforated", "burnt", "rounded", "cut-corners", "ruler-rough"):
    reg("edge", _k, _edge(_k), kind=_k)
