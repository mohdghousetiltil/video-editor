"""The print-collage layer (the 'Vox' look): halftone cut-outs with scissor edges, paper texture and specks,
ransom-note letters, felt-marker ink with boil, yellow paper tags and FIG cards.
Sprites here use the V2 convention: premultiplied RGBA float 0-1 (see lib2.place)."""
import math, functools
import numpy as np, cv2
import lib2 as L
from lib2 import W, H

INK = np.array([24, 24, 28], np.float32)
PAPERW = np.array([246, 244, 238], np.float32)
BEIGE = np.array([241, 237, 228], np.float32)
YEL = np.array(L.YEL, np.float32)
RED = np.array(L.RED, np.float32)


def rng(*key): return np.random.default_rng(abs(hash(key)) % (2 ** 32))


# ------------------------------------------------------------------ format helpers
def pm(rgba):
    """Non-premultiplied (rgb 0-255, a 0-1) -> premultiplied float 0-1."""
    out = np.empty(rgba.shape, np.float32)
    out[..., :3] = rgba[..., :3] / 255 * rgba[..., 3:4]; out[..., 3] = rgba[..., 3]
    return out


# ------------------------------------------------------------------ halftone cut-outs
def halftone(gray, pitch=5.0, mix=0.36, contrast=1.3, seed=11):
    g = np.clip((gray - 0.5) * contrast + 0.5, 0, 1)
    h, w = g.shape; yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    a = math.radians(45)
    u = (xx * math.cos(a) + yy * math.sin(a)) / pitch; v = (-xx * math.sin(a) + yy * math.cos(a)) / pitch
    d = np.hypot(u - np.round(u), v - np.round(v))
    r = 0.72 * np.sqrt(1 - g)
    ht = np.clip((d - r) * pitch * 1.2 + 0.5, 0, 1)
    out = g * (1 - mix) + ht * mix + np.random.default_rng(seed).normal(0, 0.03, g.shape)
    return np.clip(out, 0, 1)


def cutout(spr, edge=7, ht=True, seed=1, keep=None, pitch=5.0):
    """Turn any premultiplied sprite into a printed paper cut-out: b/w halftone, a rough white scissor edge.
    keep: optional colour (r,g,b) to keep where the sprite is close to it (e.g. a yellow band), else pure b/w."""
    a = spr[..., 3]
    rgbv = np.where(a[..., None] > 1e-4, spr[..., :3] / np.maximum(a[..., None], 1e-4), 1.0)
    gray = rgbv @ np.array([0.3, 0.59, 0.11], np.float32)
    pad = edge + 6
    g = np.pad(gray, pad, constant_values=1.0); m = np.pad(a, pad).astype(np.float32)
    col = np.pad(rgbv, ((pad, pad), (pad, pad), (0, 0)), constant_values=1.0)
    if ht: g = halftone(g, pitch=pitch, seed=seed)
    rgb = PAPERW[None, None] / 255 * g[..., None] + INK[None, None] / 255 * (1 - g[..., None])
    if keep is not None:
        k = np.array(keep, np.float32) / 255
        near = np.clip(1 - np.linalg.norm(col - k[None, None], axis=2) / 0.35, 0, 1)
        rgb = rgb * (1 - near[..., None]) + (col * (0.75 + 0.25 * g[..., None])) * near[..., None]
    kk = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (edge * 2 + 1, edge * 2 + 1))
    dil = cv2.dilate((m > 0.5).astype(np.uint8), kk).astype(np.float32)
    n = cv2.GaussianBlur(np.random.default_rng(seed + 5).normal(0, 1, m.shape).astype(np.float32), (0, 0), 6)
    dil = np.clip((cv2.GaussianBlur(dil, (0, 0), 2.2) + n * 0.6 - 0.5) * 6 + 0.5, 0, 1)
    body = np.clip(cv2.GaussianBlur(m, (0, 0), 0.8), 0, 1)
    out_rgb = PAPERW[None, None] / 255 * (1 - body[..., None]) + rgb * body[..., None]
    out_a = np.maximum(dil, body)
    out = np.empty(out_rgb.shape[:2] + (4,), np.float32)
    out[..., :3] = out_rgb * out_a[..., None]; out[..., 3] = out_a
    return out


# ------------------------------------------------------------------ paper sheets, tags, cards
def rough_poly(pts, seed, amp=6, n=14):
    r = np.random.default_rng(seed); out = []
    for i in range(len(pts)):
        a, b = np.array(pts[i], float), np.array(pts[(i + 1) % len(pts)], float)
        for t in np.linspace(0, 1, n, endpoint=False):
            p = a + (b - a) * t; nrm = np.array([-(b - a)[1], (b - a)[0]]); nrm /= (np.linalg.norm(nrm) + 1e-6)
            out.append(p + nrm * r.normal(0, amp * 0.5))
    return np.array(out)


def sheet(w, h, color, seed, deckle=2.5, pad=8):
    """A paper scrap with a slightly torn edge (premultiplied, no shadow - place() adds one)."""
    Wd, Hd = int(w + pad * 2), int(h + pad * 2)
    m = np.zeros((Hd, Wd), np.uint8)
    cv2.fillPoly(m, [rough_poly([(pad, pad), (pad + w, pad), (pad + w, pad + h), (pad, pad + h)], seed, deckle, 20).astype(np.int32)], 1)
    m = cv2.GaussianBlur(m.astype(np.float32), (0, 0), 0.7)
    r = np.random.default_rng(seed)
    tex = 1 + 0.06 * cv2.GaussianBlur(r.normal(0, 1, (Hd, Wd)).astype(np.float32), (0, 0), 3) + r.normal(0, 0.01, (Hd, Wd))
    out = np.empty((Hd, Wd, 4), np.float32)
    out[..., :3] = (np.asarray(color, np.float32) / 255)[None, None] * tex[..., None] * m[..., None]; out[..., 3] = m
    return np.clip(out, 0, 1)


def stamp_text(dst, t, x, y):
    """Composite a premultiplied text sprite into a premultiplied sprite at (x, y)."""
    h, w = t.shape[:2]; x, y = int(x), int(y)
    x0, y0, x1, y1 = max(0, x), max(0, y), min(dst.shape[1], x + w), min(dst.shape[0], y + h)
    if x0 >= x1 or y0 >= y1: return dst
    s = t[y0 - y:y1 - y, x0 - x:x1 - x]; d = dst[y0:y1, x0:x1]
    d[..., :3] = d[..., :3] * (1 - s[..., 3:4]) + s[..., :3]
    d[..., 3] = np.maximum(d[..., 3], s[..., 3])
    return dst


@functools.lru_cache(64)
def yellow_tag(text, size=28):
    t = L.text_sprite(text, "type", size, color=tuple(INK.astype(int)), pad=2, tracking=2)
    th, tw = t.shape[:2]
    s = sheet(tw + 30, th + 14, YEL, seed=len(text) * 7 + size, deckle=1.8)
    return stamp_text(s, t, 8 + 15, 8 + 7)


@functools.lru_cache(64)
def fig_card(n, title):
    """V1-style card: beige sheet, a small yellow 'FIG. 0n' tag, typed title."""
    tt = L.text_sprite(title, "serif", 46, color=tuple(INK.astype(int)), wght=700, pad=2)
    th, tw = tt.shape[:2]
    w, h = max(300, tw + 60), th + 74
    s = sheet(w, h, BEIGE, seed=40 + n, deckle=2.2)
    tag = yellow_tag(f"FIG. {n:02d}", 18)
    s = stamp_text(s, tag, 18, 6)
    return stamp_text(s, tt, 8 + 30, 8 + 52)


# ------------------------------------------------------------------ ransom letters
STYLES = [("serif", INK, BEIGE, 800), ("anton", BEIGE, INK, None), ("serif", YEL, INK, 800), ("type", BEIGE, INK, None), ("anton", INK, YEL, None)]


def _font_name(n): return n


@functools.lru_cache(512)
def ransom_char(ch, size, idx, seed, red=False):
    r = np.random.default_rng(seed * 97 + idx)
    fname, bg, fg, wg = STYLES[(idx * 3 + seed) % len(STYLES)]
    if red and idx % 2 == 0: bg, fg = RED, BEIGE
    s = int(size * (0.88 + r.random() * 0.24))
    fn = {"anton": "anton"}.get(fname, fname)
    if fn == "anton" and "anton" not in L.FONT_FILES: L.FONT_FILES["anton"] = "anton.ttf"
    t = L.text_sprite(ch, fn, s, color=tuple(int(v) for v in fg), wght=wg, pad=0)
    th, tw = t.shape[:2]; px, py = int(s * 0.12), int(s * 0.02)
    piece = sheet(tw + px * 2, th + py * 2, bg, seed * 13 + idx, deckle=2.0)
    piece = stamp_text(piece, t, 8 + px, 8 + py)
    return piece, float(r.uniform(-7, 7)), float(r.uniform(-8, 8))


def ransom(fr, text, x, y, size, f, start, seed=3, every=3, red=False, scale=1.0):
    """One cut paper letter slapped down every `every` frames from `start`, centred on x."""
    if f < start: return
    pieces = [ransom_char(c, size, i, seed, red) if c != " " else None for i, c in enumerate(text)]
    widths = [(p[0].shape[1] - 12) * scale if p else size * 0.35 * scale for p in pieces]
    total = sum(widths) + 4 * scale * (len(text) - 1)
    cx = x - total / 2
    for i, p in enumerate(pieces):
        at = start + i * every
        if p and f >= at:
            img, ang, dy = p
            L.place(fr, img, cx + widths[i] / 2, y + dy * scale, scale * L.slap(f - at), ang, shadow=0.35, sh_off=(5, 7), sh_blur=5)
        cx += widths[i] + 4 * scale


def ransom_len(text, size): return len([c for c in text if c != " "])


# ------------------------------------------------------------------ felt-marker ink (V1), with boil
def resample(pts, step=1.6):
    pts = np.asarray(pts, np.float32)
    seg = np.hypot(*np.diff(pts, axis=0).T); Lc = np.concatenate([[0], np.cumsum(seg)])
    if Lc[-1] < 1: return pts[:1], Lc
    s = np.arange(0, Lc[-1], step)
    return np.stack([np.interp(s, Lc, pts[:, 0]), np.interp(s, Lc, pts[:, 1])], 1), s


def arrow_strokes(body, head=30, spread=0.5):
    b = np.asarray(body, np.float32); tip = b[-1]; k = len(b) - 1
    while k > 0 and np.hypot(*(b[k] - tip)) < 22: k -= 1
    d = tip - b[k]; d /= np.linalg.norm(d) + 1e-6; ang = math.atan2(d[1], d[0])
    hs = [np.array([tip + np.array([math.cos(ang + math.pi + s), math.sin(ang + math.pi + s)]) * head, tip]) for s in (spread, -spread)]
    return [b] + hs


def marker(fr, strokes, frac, f, weight=7.0, key="ink", color=RED, dashed=False):
    """Felt-marker strokes revealed up to `frac` of their length; boils every 8 frames (3 variants), dry crayon edge."""
    if frac <= 0: return
    if isinstance(strokes, np.ndarray) and strokes.ndim == 2: strokes = [strokes]
    seed = (f // 8) % 3
    res = [resample(s) for s in strokes]
    total = sum(r[1][-1] if len(r[1]) else 0 for r in res); budget = min(1, frac) * total
    allp = np.vstack([r[0] for r in res])
    x0, y0 = allp.min(0) - weight * 3 - 8; x1, y1 = allp.max(0) + weight * 3 + 8
    x0, y0 = int(max(0, x0)), int(max(0, y0)); x1, y1 = int(min(W, x1)), int(min(H, y1))
    if x1 <= x0 or y1 <= y0: return
    m = np.zeros((y1 - y0, x1 - x0), np.float32)
    for si, (pts, Lc) in enumerate(res):
        if budget <= 0: break
        n = int(np.searchsorted(Lc, budget)); budget -= (Lc[-1] if len(Lc) else 0)
        if n < 2: continue
        r = rng(key, si, seed); N = len(pts); ph = r.uniform(0, 6, 3); tt = np.arange(N) / 40.0
        jx = 1.3 * np.sin(tt * 1.3 + ph[0]) + 0.6 * np.sin(tt * 3.1 + ph[1])
        jy = 1.3 * np.sin(tt * 1.1 + ph[2]) + 0.6 * np.cos(tt * 2.7 + ph[0])
        wv = weight * (0.85 + 0.15 * np.sin(tt * 0.9 + ph[1]) + 0.08 * np.sin(tt * 4 + ph[2]))
        ramp = np.minimum(1, np.minimum(np.arange(N) + 3, N - np.arange(N) + 3) / 10.0); wv *= 0.55 + 0.45 * ramp
        on = (Lc % 46) < 27 if dashed else np.ones(N, bool)
        for k in range(n):
            if on[k]: cv2.circle(m, (int(pts[k, 0] + jx[k] - x0), int(pts[k, 1] + jy[k] - y0)), max(1, int(wv[k] / 2)), 1.0, -1, cv2.LINE_AA)
        drop = r.random(N); m2 = np.zeros_like(m)
        for k in range(0, n, 2):
            if on[k] and drop[k] >= 0.35:
                cv2.circle(m2, (int(pts[k, 0] - jx[k] * 1.6 - x0 + 1), int(pts[k, 1] - jy[k] * 1.6 - y0)), max(1, int(wv[k] * 0.32)), 0.85, -1, cv2.LINE_AA)
        m = np.maximum(m, m2)
    a = np.clip(m, 0, 1) * (1 - 0.18 * (rng(key, "g", seed).random(m.shape) > 0.86))
    roi = fr[y0:y1, x0:x1]
    roi[:] = roi * (1 - a[..., None]) + np.asarray(color, np.float32) * a[..., None]


def ellipse_pts(cx, cy, rx, ry, start=-100, turns=1.12, rot=-6, n=90, wobble=0.05, seed=1):
    r = np.random.default_rng(seed); t = np.linspace(0, turns * 2 * np.pi, n) + math.radians(start)
    k = 1 + wobble * np.sin(t * 1.7 + r.uniform(0, 6)) + np.linspace(0, 0.08, n)
    x, y = rx * k * np.cos(t), ry * k * np.sin(t); a = math.radians(rot)
    return np.stack([cx + x * math.cos(a) - y * math.sin(a), cy + x * math.sin(a) + y * math.cos(a)], 1)


# ------------------------------------------------------------------ paper texture over the whole frame
_PAPER = None; _SPECKS = None


def paper():
    global _PAPER
    if _PAPER is None:
        r = np.random.default_rng(7)
        low = cv2.resize(r.normal(0, 1, (H // 90 + 1, W // 90 + 1)).astype(np.float32), (W, H), interpolation=cv2.INTER_CUBIC)
        mid = cv2.GaussianBlur(r.normal(0, 1, (H, W)).astype(np.float32), (0, 0), 9); mid /= mid.std()
        g = 1.0 + 0.014 * low / low.std() + 0.008 * mid
        fib = np.zeros((H, W), np.float32)
        for _ in range(9000):
            x, y = r.integers(0, W), r.integers(0, H); a = r.uniform(0, np.pi); l = r.uniform(4, 22)
            cv2.line(fib, (int(x), int(y)), (int(x + np.cos(a) * l), int(y + np.sin(a) * l)), float(r.choice([-1, 1]) * r.uniform(.2, 1)), 1)
        g += 0.022 * cv2.GaussianBlur(fib, (0, 0), .7)
        cr = np.zeros((H, W), np.float32)
        for _ in range(5):
            p0 = r.integers(0, [W, H]); p1 = r.integers(0, [W, H])
            cv2.line(cr, tuple(int(v) for v in p0), tuple(int(v) for v in p1), 1.0, 2)
        g -= 0.03 * cv2.GaussianBlur(cr, (0, 0), 2.5)
        g += r.normal(0, .014, (H, W)).astype(np.float32)
        _PAPER = np.clip(g, 0.8, 1.04).astype(np.float32)
    return _PAPER


def specks(f):
    global _SPECKS
    if _SPECKS is None:
        _SPECKS = []
        for seed in (1, 2, 3):
            r = np.random.default_rng(seed); s = np.ones((H, W), np.float32)
            for _ in range(900):
                cv2.circle(s, (int(r.integers(0, W)), int(r.integers(0, H))), int(r.choice([0, 1, 1, 2])), float(r.uniform(.35, .8)), -1)
            for _ in range(35):
                pts = [r.integers(0, [W, H])]
                for _ in range(6): pts.append(pts[-1] + r.integers(-14, 15, 2))
                cv2.polylines(s, [np.array(pts, np.int32)], False, float(r.uniform(.45, .8)), 1)
            _SPECKS.append(cv2.GaussianBlur(s, (0, 0), .6))
    return _SPECKS[(f // 8) % 3]


def print_finish(fr, f):
    """Paper fibres + creases multiplied over everything, and dust specks that boil every 8 frames."""
    fr *= paper()[..., None]
    fr *= (specks(f) * 0.35 + 0.65)[..., None]
    return fr
