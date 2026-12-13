"""Archive kit: shared helpers and the registry. Every item in the kit is registered here so it can be listed, drawn and tested.
Pure Pillow + NumPy (the same libraries the Map film already uses); nothing here downloads or calls a service."""
import math
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = Path(__file__).parent
FONTS = HERE.parent / "mapdoc" / "fonts"
REG = {}   # category -> {name: {"fn": callable, ...meta}}


def reg(cat, name, fn, **meta):
    bucket = REG.setdefault(cat, {})
    if name in bucket:
        raise KeyError(f"duplicate {cat}/{name}")
    bucket[name] = dict(fn=fn, **meta)


def get(cat, name):
    return REG[cat][name]["fn"]


def font(name, size):
    return ImageFont.truetype(str(FONTS / name), int(size))


def ease(a, b, t):
    x = max(0., min(1., (t - a) / (b - a)))
    return x * x * (3 - 2 * x)


def noise(size, seed=1, scales=((96, .45), (28, .24), (7, .16), (2, .09), (1, .06))):
    """Multiscale value noise, HxW float32, roughly +-1. Same idea as the paper fibre field."""
    w, h = size
    r = np.random.default_rng(seed)
    q = np.zeros((h, w), np.float32)
    for step, gain in scales:
        g = r.standard_normal((max(2, h // step), max(2, w // step))).astype("f")
        q += gain * np.asarray(Image.fromarray(g).resize((w, h), Image.Resampling.BICUBIC))
    return q


def hsl(h, s, l):
    import colorsys
    r, g, b = colorsys.hls_to_rgb((h % 360) / 360., max(0, min(1, l)), max(0, min(1, s)))
    return (int(r * 255), int(g * 255), int(b * 255))


def hexc(c):
    return "#%02x%02x%02x" % tuple(int(v) for v in c[:3])


def wob(draw, pts, fill, width, rng, jitter=1.5, closed=False):
    """Hand-drawn polyline: small random offsets so no two strokes are identical."""
    p = [(x + rng.uniform(-jitter, jitter), y + rng.uniform(-jitter, jitter)) for x, y in pts]
    if closed:
        p.append(p[0])
    draw.line(p, fill=fill, width=max(1, int(width)), joint="curve")
