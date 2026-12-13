"""Motion: transitions (24) and camera moves (40)."""
import math
import numpy as np
from PIL import Image
from core import reg, noise, ease

# ---------------------------------------------------------------- transitions: fn(a, b, p, grain) -> RGB image
# a, b: equal-sized RGB images. p: 0..1 (exact endpoints). grain: HxW noise field from core.noise (same size).


def _grid(img):
    w, h = img.size
    yy, xx = np.mgrid[:h, :w].astype("f")
    return xx, yy, w, h


def _mix(a, b, m):
    A = np.asarray(a.convert("RGB"), "f")
    B = np.asarray(b.convert("RGB"), "f")
    return Image.fromarray(np.clip(A * (1 - m[:, :, None]) + B * m[:, :, None], 0, 255).astype("uint8"))


def _ends(fn):
    def wrapped(a, b, p, grain=None):
        if p <= 0:
            return a.convert("RGB").copy()
        if p >= 1:
            return b.convert("RGB").copy()
        if grain is None:
            grain = np.zeros((a.height, a.width), "f")
        return fn(a, b, p, grain)
    return wrapped


def _torn(axis, rev=False, diag=False):
    @_ends
    def f(a, b, p, grain):
        xx, yy, w, h = _grid(a)
        if diag: c = (xx / w + yy / h) / 2
        elif axis == "x": c = xx / w
        else: c = yy / h
        if rev: c = 1 - c
        d = p * 1.22 - .11 - c + .108 * grain * (4 * p * (1 - p))
        return _mix(a, b, np.clip(.5 + 16 * d, 0, 1))
    return f


for _n, _f in (("torn-lr", _torn("x")), ("torn-rl", _torn("x", True)), ("torn-tb", _torn("y")), ("torn-bt", _torn("y", True)), ("torn-diag", _torn("x", diag=True))):
    reg("transition", _n, _f)


@_ends
def t_ink(a, b, p, grain):
    xx, yy, w, h = _grid(a)
    r = np.hypot(xx - w / 2, yy - h / 2) / (math.hypot(w, h) / 2)
    d = p * 1.3 - .15 - r + .2 * grain * (4 * p * (1 - p))
    return _mix(a, b, np.clip(.5 + 12 * d, 0, 1))


@_ends
def t_iris_in(a, b, p, grain):
    xx, yy, w, h = _grid(a)
    R = math.hypot(w, h) / 2 * 1.05
    return _mix(a, b, np.clip((p * R - np.hypot(xx - w / 2, yy - h / 2)) / 3 + .5, 0, 1))


@_ends
def t_iris_out(a, b, p, grain):
    xx, yy, w, h = _grid(a)
    R = math.hypot(w, h) / 2 * 1.05
    return _mix(a, b, 1 - np.clip((R * (1 - p) - np.hypot(xx - w / 2, yy - h / 2)) / 3 + .5, 0, 1))


def _blinds(axis):
    @_ends
    def f(a, b, p, grain):
        xx, yy, w, h = _grid(a)
        local = ((yy * 8 / h) if axis == "h" else (xx * 8 / w)) % 1
        return _mix(a, b, np.clip((p * 1.15 - local) * 8 + .5, 0, 1))
    return f


@_ends
def t_shutter(a, b, p, grain):
    xx, yy, w, h = _grid(a)
    return _mix(a, b, np.clip((p - np.abs(yy - h / 2) / (h / 2)) * 14 + .5, 0, 1))


@_ends
def t_dissolve(a, b, p, grain):
    n = (grain - grain.min()) / (grain.max() - grain.min() + 1e-6)
    return _mix(a, b, np.clip((p * 1.4 - .2 - n) * 8 + .5, 0, 1))


@_ends
def t_burn(a, b, p, grain):
    xx, yy, w, h = _grid(a)
    d = p * 1.22 - .11 - xx / w + .108 * grain * (4 * p * (1 - p))
    m = np.clip(.5 + 16 * d, 0, 1)
    out = np.asarray(_mix(a, b, m), "f") + (m * (1 - m) * 4)[:, :, None] * np.array([150, 80, 20])
    return Image.fromarray(np.clip(out, 0, 255).astype("uint8"))


def _push(dx, dy):
    @_ends
    def f(a, b, p, grain):
        A, B = np.asarray(a.convert("RGB")), np.asarray(b.convert("RGB"))
        h, w = A.shape[:2]
        sx, sy = int(round(p * w)) * dx, int(round(p * h)) * dy
        out = np.empty_like(A)
        canvas = np.concatenate([A, B], axis=1) if dx else np.concatenate([A, B], axis=0)
        if dx > 0: out = canvas[:, sx:sx + w]
        elif dx < 0: out = np.concatenate([B, A], axis=1)[:, w + sx:w + sx + w]
        elif dy > 0: out = canvas[sy:sy + h]
        else: out = np.concatenate([B, A], axis=0)[h + sy:h + sy + h]
        return Image.fromarray(np.ascontiguousarray(out))
    return f


@_ends
def t_slide_over(a, b, p, grain):
    A, B = np.asarray(a.convert("RGB"), "f").copy(), np.asarray(b.convert("RGB"), "f")
    h, w = A.shape[:2]
    x0 = int((1 - p) * w)
    band = np.clip((np.arange(w) - (x0 - 60)) / 60.0, 0, 1)
    A *= (1 - .45 * band * (np.arange(w) < x0))[None, :, None]
    A[:, x0:] = B[:, :w - x0]
    return Image.fromarray(np.clip(A, 0, 255).astype("uint8"))


@_ends
def t_clock(a, b, p, grain):
    xx, yy, w, h = _grid(a)
    ang = (np.arctan2(xx - w / 2, -(yy - h / 2)) % (2 * math.pi)) / (2 * math.pi)
    return _mix(a, b, np.clip((p * 1.02 - ang) * 40 + .5, 0, 1))


@_ends
def t_checker(a, b, p, grain):
    xx, yy, w, h = _grid(a)
    tx, ty = (xx * 12 / w).astype(int), (yy * 7 / h).astype(int)
    thr = ((tx * 7 + ty * 13) % 17) / 17.0
    return _mix(a, b, np.clip((p * 1.3 - .15 - thr) * 10 + .5, 0, 1))


@_ends
def t_page(a, b, p, grain):
    xx, yy, w, h = _grid(a)
    edge = p * w * 1.02
    m = np.clip((edge - xx) / 3 + .5, 0, 1)
    out = np.asarray(_mix(a, b, m), "f")
    sh = np.exp(-np.abs(xx - edge) / 14) * .4
    return Image.fromarray(np.clip(out * (1 - sh[:, :, None]), 0, 255).astype("uint8"))


def _split(axis):
    @_ends
    def f(a, b, p, grain):
        xx, yy, w, h = _grid(a)
        d = np.abs(xx - w / 2) / (w / 2) if axis == "h" else np.abs(yy - h / 2) / (h / 2)
        return _mix(a, b, np.clip((p - d) * 14 + .5, 0, 1))
    return f


@_ends
def t_flash(a, b, p, grain):
    white = np.full((a.height, a.width, 3), 255.0, "f")
    A, B = np.asarray(a.convert("RGB"), "f"), np.asarray(b.convert("RGB"), "f")
    out = A + (white - A) * (p * 2) if p < .5 else white + (B - white) * ((p - .5) * 2)
    return Image.fromarray(np.clip(out, 0, 255).astype("uint8"))


for _n, _f in (("ink-bloom", t_ink), ("iris-in", t_iris_in), ("iris-out", t_iris_out), ("blinds-h", _blinds("h")), ("blinds-v", _blinds("v")),
               ("shutter", t_shutter), ("grain-dissolve", t_dissolve), ("burn", t_burn), ("push-left", _push(1, 0)), ("push-right", _push(-1, 0)),
               ("push-up", _push(0, 1)), ("push-down", _push(0, -1)), ("slide-over", t_slide_over), ("clock-wipe", t_clock),
               ("checker", t_checker), ("page-turn", t_page), ("split-h", _split("h")), ("split-v", _split("v")), ("flash", t_flash)):
    reg("transition", _n, _f)

# ---------------------------------------------------------------- camera moves: 8 moves x 5 strengths
# A camera move returns the four corners (clockwise from top left) of a plate on the canvas at time t in 0..1.
MOVES = {  # name: (start pose, end pose); pose = (cx, cy, width as share of canvas, rotation degrees, keystone)
    "push-in": ((.50, .52, .62, -2, 0), (.50, .50, .95, 0, 0)),
    "pull-out": ((.50, .50, .95, 0, 0), (.50, .52, .62, -2, 0)),
    "pan-right": ((.62, .50, .80, 0, 0), (.38, .50, .80, 0, 0)),
    "pan-left": ((.38, .50, .80, 0, 0), (.62, .50, .80, 0, 0)),
    "tilt-up": ((.50, .64, .82, 0, 0), (.50, .36, .82, 0, 0)),
    "drift": ((.44, .56, .76, -3, 0), (.56, .46, .84, 2, 0)),
    "rotate-push": ((.50, .50, .66, 6, 0), (.50, .50, .92, -2, 0)),
    "keystone-push": ((.50, .52, .66, 0, -.06), (.50, .50, .92, 0, .02)),
}
STRENGTH = {1: .3, 2: .6, 3: 1.0, 4: 1.4, 5: 1.9}


def camera_quad(t, size, aspect, move, strength=3):
    W, H = size
    (a, b), k = MOVES[move], STRENGTH[strength]
    u = t * t * (3 - 2 * t)
    mid = tuple((x + y) / 2 for x, y in zip(a, b))
    pose = [m + (y - m) * k * u + (x - m) * k * (1 - u) for x, y, m in zip(a, b, mid)] if False else [x + (y - x) * u * k for x, y in zip(a, b)]
    cx, cy, wf, rot, key = pose
    wp = wf * W
    hp = wp / aspect
    top, bot = wp * (1 - key) / 2, wp * (1 + key) / 2
    pts = [(-top, -hp / 2), (top, -hp / 2), (bot, hp / 2), (-bot, hp / 2)]
    c, s = math.cos(math.radians(rot)), math.sin(math.radians(rot))
    return [(cx * W + x * c - y * s, cy * H + x * s + y * c) for x, y in pts]


def _cam(move, strength):
    return lambda t, size=(1920, 1080), aspect=1500 / 860: camera_quad(t, size, aspect, move, strength)


for _m in MOVES:
    for _s in STRENGTH:
        reg("camera", f"{_m}-{_s}", _cam(_m, _s), move=_m, strength=_s)
