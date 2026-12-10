"""Close-up scenes in the case-file collage style: a grey paper wall, halftone cut-outs of the place standing on the ground,
a red marker circle round the target and dashed black arrows for the plan. Ported from the case-file-story kit (see casefile/).
Everything here is deterministic: the same plan always draws the same scene."""
import math, random
import numpy as np
import cv2
import engine as E

W, H = E.W, E.H
GY = 1090          # where the ground starts
RED = (178, 24, 30)
SLATE = (66, 74, 90)

# kind -> props, back to front: (art name, x centre, height in px, is the target)
LAYOUT = {
    "city":     [("houses", 150, 200, 0), ("wall", 900, 270, 0), ("dome", 560, 470, 1)],
    "port":     [("houses", 930, 190, 0), ("lighthouse", 130, 400, 0), ("ship", 330, 300, 1), ("ship", 760, 240, 0)],
    "fortress": [("flag", 960, 330, 0), ("wall", 520, 340, 1), ("cannon", 880, 190, 0), ("castle", 150, 330, 0)],
    "camp":     [("flag", 110, 380, 0), ("tents", 560, 300, 1), ("soldier", 930, 250, 0)],
    "field":    [("mountain", 230, 300, 0), ("mountain", 850, 330, 0), ("soldier", 200, 250, 0), ("soldier", 340, 250, 0),
                 ("flag", 540, 340, 1), ("soldier", 760, 250, 0), ("soldier", 910, 250, 0)],
    "palace":   [("castle", 160, 320, 0), ("castle", 920, 320, 0), ("temple", 540, 400, 1)],
    "pyramids": [("pyramid", 540, 330, 1), ("mountain", 120, 200, 0), ("soldier", 930, 230, 0)],
    "market":   [("houses", 150, 210, 0), ("market", 560, 260, 1), ("houses", 940, 190, 0)],
    "bridge":   [("houses", 130, 200, 0), ("bridge", 560, 300, 1), ("ship", 900, 190, 0)],
    "church":   [("houses", 140, 190, 0), ("church", 560, 470, 1), ("wall", 930, 230, 0)],
    "pagoda":   [("mountain", 130, 260, 0), ("pagoda", 560, 480, 1), ("houses", 930, 190, 0)],
}


def wall():
    """cool grey paper with soft blotches and one wide diagonal beam of light"""
    rng = np.random.default_rng(7)
    low = rng.random((12, 7)).astype(np.float32)
    low = cv2.resize(low, (W, H), interpolation=cv2.INTER_CUBIC)
    low = cv2.GaussianBlur(low, (0, 0), 60)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    beam = np.exp(-(((xx * .55 + yy * .83) - 900) / 650) ** 2)
    shade = 150 + 22 * (low - low.mean()) / (low.std() + 1e-6) * .6 + 30 * beam
    grain = rng.normal(0, 2.2, (H, W)).astype(np.float32)
    vig = 1 - .22 * (((xx - W / 2) / (W * .72)) ** 2 + ((yy - H / 2) / (H * .72)) ** 2)
    g = np.clip((shade + grain) * vig, 0, 255)
    return np.stack([g * .96, g * 1.0, g * 1.06], -1).clip(0, 255).astype(np.uint8)


WALL = None


def ground(kind):
    """the wall with the ground strip the props stand on"""
    global WALL
    if WALL is None:
        WALL = wall()
    img = WALL.copy()
    water = kind == "port"
    top = GY + 8
    base = (58, 76, 104) if water else SLATE
    img[top:] = (np.array(base, np.float32) * (.82 + .18 * np.linspace(0, 1, H - top))[:, None, None] * np.ones((1, W, 1))).astype(np.uint8)
    cv2.line(img, (0, top), (W, top), (24, 26, 32), 4, cv2.LINE_AA)
    if water:
        rng = random.Random(9)
        for k in range(46):
            x, y = rng.randint(0, W), rng.randint(top + 30, H - 40)
            w = rng.randint(50, 130)
            cv2.ellipse(img, (x, y), (w, 12), 0, 200, 340, (150, 170, 196), 3, cv2.LINE_AA)
    else:
        for x in range(10, W, 150):  # dashed road line
            cv2.line(img, (x, top + 56), (x + 80, top + 56), (200, 178, 52), 5, cv2.LINE_AA)
        rng = random.Random(3)
        for k in range(60):
            x, y = rng.randint(0, W), rng.randint(top + 20, H - 20)
            cv2.circle(img, (x, y), rng.randint(1, 3), (40, 46, 58), -1, cv2.LINE_AA)
    return img


def red_circle(img, cx, cy, rx, ry, prog, t):
    """a rough red marker loop, drawn on; it boils every 8 frames like the rest of the ink"""
    rng = random.Random(int(t * E.FPS / 8) % 3 + 31)
    n = int(90 * min(1, max(0, prog)))
    if n < 3:
        return
    pts = []
    for k in range(n):
        a = math.radians(-100 + 405 * k / 90)
        wob = 1 + .05 * math.sin(a * 3 + 1) + rng.uniform(-.012, .012)
        pts.append((int(cx + rx * wob * math.cos(a) + k * .35), int(cy + ry * wob * math.sin(a) - k * .25)))
    for i in range(1, len(pts)):
        cv2.line(img, pts[i - 1], pts[i], RED, 9, cv2.LINE_AA)


def dashed_arrow(img, pts, prog, t):
    """black felt-marker dashes, an arrow head once it has arrived"""
    rng = random.Random(int(t * E.FPS / 8) % 3 + 17)
    line = E.spline(pts)
    n = max(2, int(len(line) * min(1, max(0, prog))))
    q = [(int(p[0] + rng.uniform(-1.5, 1.5)), int(p[1] + rng.uniform(-1.5, 1.5))) for p in line[:n]]
    for i in range(1, len(q)):
        if (i // 4) % 2 == 0:
            cv2.line(img, q[i - 1], q[i], (241, 237, 228), 15, cv2.LINE_AA)
    for i in range(1, len(q)):
        if (i // 4) % 2 == 0:
            cv2.line(img, q[i - 1], q[i], E.INK, 8, cv2.LINE_AA)
    if prog > .2 and len(q) > 6:
        a = math.atan2(q[-1][1] - q[-6][1], q[-1][0] - q[-6][0])
        for da in (2.5, -2.5):
            cv2.line(img, q[-1], (int(q[-1][0] + 46 * math.cos(a + da)), int(q[-1][1] + 46 * math.sin(a + da))), E.INK, 8, cv2.LINE_AA)


def prop_positions(kind):
    """feet of every prop on the ground line, and where the target is"""
    out, target = [], None
    for name, x, h, is_target in LAYOUT[kind]:
        out.append((name, x, GY + 24, h))
        if is_target:
            target = (x, GY + 24 - h * .52, h, name)
    return out, target


def plan_arrows(kind, n, target):
    """one curved arrow per plan step, coming in from alternating sides and ending at the target"""
    tx, ty, h = target[:3]
    arrows = []
    for k in range(n):
        side = -1 if k % 2 == 0 else 1
        sx = W / 2 + side * (W * .5 - 40)
        sy = GY + 50 + (k // 2) * 40
        arrows.append([(sx, sy), (sx - side * 170, sy - 150 - 70 * k), (tx + side * h * .55, ty + h * .12)])
    return arrows
