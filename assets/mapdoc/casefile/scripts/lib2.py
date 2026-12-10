"""V2 drawing kit: sprites, placement with shadows, type, highlighter, marker ink, camera, whip pans."""
import os, math, json
import numpy as np, cv2, cairo
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
W, H, FPS = 1920, 1080, 30

# palette
INK = (24, 24, 28)
RED = (178, 24, 30)
YEL = (236, 214, 40)
PAPER = (238, 234, 224)
NAVY = (24, 44, 78)

# ------------------------------------------------------------------ timing
_TP = os.path.join(HERE, "timing.json")
_T = json.load(open(_TP)) if os.path.exists(_TP) else {"words": []}
WORDS = _T["words"]


def cue(line, word, df=0, nth=1):
    """Frame of a word in a script line (0-based line index), plus an offset in frames."""
    k = 0
    for w in WORDS:
        if w["line"] == line and w["w"] == word:
            k += 1
            if k == nth: return w["f"] + df
    raise KeyError((line, word))


def line_start(line): return min(w["f"] for w in WORDS if w["line"] == line)


def line_end(line):
    ws = [w for w in WORDS if w["line"] == line]
    return max(w["f"] for w in ws) + 12


# ------------------------------------------------------------------ easing
def clamp(x, a=0.0, b=1.0): return max(a, min(b, x))
def ease(x): x = clamp(x); return x * x * (3 - 2 * x)
def ease_out(x): x = clamp(x); return 1 - (1 - x) ** 3
def ease_in(x): x = clamp(x); return x ** 3


def spring(t, dur=9):
    """Back-out pop: 0 -> 1.08 -> 1.0 over ~dur frames."""
    if t < 0: return 0.0
    x = clamp(t / dur)
    s = 1.70158 * 1.4
    return 1 + (s + 1) * (x - 1) ** 3 + s * (x - 1) ** 2


def slap(t):
    """Paper slap: lands at 1.12, settles to 1.0 (scale)."""
    if t < 0: return 0
    if t < 3: return 1.12 - 0.14 * t / 3
    if t < 6: return 0.98 + 0.02 * (t - 3) / 3
    return 1.0


# ------------------------------------------------------------------ fonts & text
_FC = {}
FONT_FILES = {"anton": "anton.ttf", "serif": "playfair.ttf", "serif_i": "playfair_i.ttf", "type": "elite.ttf", "marker": "marker.ttf",
              "cond": "oswald.ttf", "hand": "caveat.ttf"}


def font(name, size, wght=None):
    key = (name, int(size), wght)
    if key not in _FC:
        f = ImageFont.truetype(os.path.join(HERE, "fonts", FONT_FILES[name]), int(size))
        if wght is not None:
            try: f.set_variation_by_axes([wght])
            except Exception: pass
        _FC[key] = f
    return _FC[key]


def text_sprite(text, name, size, color=INK, wght=None, pad=8, tracking=0):
    """Text as a premultiplied RGBA sprite (float 0-1)."""
    f = font(name, size, wght)
    widths = [f.getlength(c) for c in text]
    tw = int(sum(widths) + tracking * max(0, len(text) - 1)) + 2 * pad
    asc, desc = f.getmetrics(); th = asc + desc + 2 * pad
    im = Image.new("L", (max(1, tw), th), 0); d = ImageDraw.Draw(im)
    x = pad
    for c, w_ in zip(text, widths):
        d.text((x, pad), c, font=f, fill=255); x += w_ + tracking
    a = np.asarray(im, np.float32) / 255
    spr = np.zeros((th, tw, 4), np.float32)
    for i in range(3): spr[..., i] = color[i] / 255 * a
    spr[..., 3] = a
    return spr


# ------------------------------------------------------------------ cairo sprites
def cairo_sprite(w, h, draw, ss=1):
    """draw(ctx) on a w x h transparent surface; returns premultiplied RGBA float."""
    surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, int(w * ss), int(h * ss))
    ctx = cairo.Context(surf); ctx.scale(ss, ss)
    ctx.set_antialias(cairo.ANTIALIAS_BEST)
    draw(ctx)
    surf.flush()
    a = np.ndarray((surf.get_height(), surf.get_width(), 4), np.uint8, surf.get_data(), strides=(surf.get_stride(), 4, 1)).copy()
    a = a[..., [2, 1, 0, 3]].astype(np.float32) / 255
    if ss != 1: a = cv2.resize(a, (int(w), int(h)), interpolation=cv2.INTER_AREA)
    return a


def rgb(c): return tuple(v / 255 for v in c)


def lin_grad(x0, y0, x1, y1, stops):
    g = cairo.LinearGradient(x0, y0, x1, y1)
    for o, c, *a in stops: g.add_color_stop_rgba(o, *rgb(c), a[0] if a else 1)
    return g


def rad_grad(cx, cy, r0, r1, stops):
    g = cairo.RadialGradient(cx, cy, r0, cx, cy, r1)
    for o, c, *a in stops: g.add_color_stop_rgba(o, *rgb(c), a[0] if a else 1)
    return g


def rrect(ctx, x, y, w, h, r):
    ctx.new_sub_path()
    ctx.arc(x + w - r, y + r, r, -math.pi / 2, 0); ctx.arc(x + w - r, y + h - r, r, 0, math.pi / 2)
    ctx.arc(x + r, y + h - r, r, math.pi / 2, math.pi); ctx.arc(x + r, y + r, r, math.pi, 1.5 * math.pi)
    ctx.close_path()


def gray_photo(spr, seed=1, contrast=1.05):
    """Turn a colour sprite into an old b/w photo: grayscale, grain, soft vignette."""
    a = spr[..., 3:4]
    rgbv = np.where(a > 1e-4, spr[..., :3] / np.maximum(a, 1e-4), 0)
    g = (rgbv @ np.array([0.3, 0.59, 0.11], np.float32))
    g = np.clip((g - 0.5) * contrast + 0.5, 0, 1)
    r = np.random.default_rng(seed)
    g = g + cv2.GaussianBlur(r.normal(0, 0.05, g.shape).astype(np.float32), (0, 0), 0.7)
    hh, ww = g.shape
    yy, xx = np.mgrid[0:hh, 0:ww].astype(np.float32)
    g *= 1 - 0.35 * (((xx - ww / 2) / ww) ** 2 + ((yy - hh / 2) / hh) ** 2) * 2
    g = np.clip(g, 0, 1)
    out = np.zeros_like(spr); out[..., 0] = g * 0.99 * a[..., 0]; out[..., 1] = g * 0.98 * a[..., 0]; out[..., 2] = g * 0.95 * a[..., 0]
    out[..., 3] = a[..., 0]
    return out


# ------------------------------------------------------------------ placing sprites
def shift2d(a, dy, dx):
    """Shift without wrap-around (np.roll wraps a clipped edge's shadow to the other side)."""
    out = np.zeros_like(a); h, w = a.shape[:2]
    dy, dx = int(dy), int(dx)
    if abs(dy) >= h or abs(dx) >= w: return out
    ys, yd = (slice(0, h - dy), slice(dy, h)) if dy >= 0 else (slice(-dy, h), slice(0, h + dy))
    xs, xd = (slice(0, w - dx), slice(dx, w)) if dx >= 0 else (slice(-dx, w), slice(0, w + dx))
    out[yd, xd] = a[ys, xs]
    return out


BOIL_F = None          # set to the frame number to make every placed piece boil (on-twos jitter every 8 frames)


def place(fr, spr, x, y, scale=1.0, rot=0.0, alpha=1.0, shadow=0.35, sh_off=(10, 14), sh_blur=10, anchor=(0.5, 0.5), boil=True):
    """Composite a premultiplied sprite onto the frame (float RGB 0-255), centred (by anchor) at x, y."""
    if alpha <= 0.002 or scale <= 0.001: return
    if boil and BOIL_F is not None and spr.shape[1] < 1300:
        r = np.random.default_rng((id(spr) * 2654435761 + (BOIL_F // 8) * 97) % (2 ** 32))
        x += r.uniform(-1.5, 1.5); y += r.uniform(-1.5, 1.5); rot += r.uniform(-0.4, 0.4)
    h, w = spr.shape[:2]
    ax, ay = anchor[0] * w, anchor[1] * h
    c, s = math.cos(math.radians(rot)) * scale, math.sin(math.radians(rot)) * scale
    M = np.array([[c, -s, x - (c * ax - s * ay)], [s, c, y - (s * ax + c * ay)]], np.float32)
    pts = np.array([[0, 0, 1], [w, 0, 1], [0, h, 1], [w, h, 1]], np.float32) @ M.T
    pad = sh_blur * 3 + max(abs(sh_off[0]), abs(sh_off[1])) + 4
    x0 = int(max(0, math.floor(pts[:, 0].min()) - pad)); x1 = int(min(W, math.ceil(pts[:, 0].max()) + pad))
    y0 = int(max(0, math.floor(pts[:, 1].min()) - pad)); y1 = int(min(H, math.ceil(pts[:, 1].max()) + pad))
    if x1 <= x0 or y1 <= y0: return
    M2 = M.copy(); M2[0, 2] -= x0; M2[1, 2] -= y0
    wp = cv2.warpAffine(spr, M2, (x1 - x0, y1 - y0), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0)
    roi = fr[y0:y1, x0:x1]
    a = wp[..., 3] * alpha
    if shadow > 0:
        sh = cv2.GaussianBlur(a, (0, 0), max(0.5, sh_blur))
        sh = shift2d(sh, sh_off[1], sh_off[0])
        roi *= (1 - shadow * sh)[..., None]
    roi[:] = roi * (1 - a[..., None]) + wp[..., :3] * 255 * alpha


def fill_frame(fr, color, alpha):
    fr[:] = fr * (1 - alpha) + np.array(color, np.float32) * alpha


# ------------------------------------------------------------------ highlighter & marker ink
def highlighter(fr, x, y, w, h, p, color=YEL, seed=3, mul=False):
    """Yellow highlighter swept left->right to progress p, multiplied under existing text."""
    if p <= 0: return
    r = np.random.default_rng(seed)
    ww = int(w * ease_out(p))
    if ww < 2: return
    x1, y1 = min(W, int(x) + ww), min(H, int(y) + int(h))
    x0, y0 = max(0, int(x)), max(0, int(y))
    if x1 <= x0 or y1 <= y0: return
    m = np.ones((y1 - y0, x1 - x0), np.float32)
    edge = r.normal(0, 1, (x1 - x0)).astype(np.float32) if x1 > x0 else np.zeros(1, np.float32); edge = np.convolve(edge, np.ones(15) / 15, "same") * 4
    yy = np.arange(y1 - y0, dtype=np.float32)[:, None]
    m *= np.clip((yy - 2 - edge[None]) / 2, 0, 1) * np.clip(((y1 - y0) - 2 + edge[None] - yy) / 2, 0, 1)
    m *= 0.92
    col = np.array(color, np.float32) / 255
    roi = fr[y0:y1, x0:x1]
    roi[:] = roi * (1 - m[..., None]) + (roi * col[None, None] if mul else col[None, None] * 255) * m[..., None]


def spline(pts, n=24):
    pts = np.asarray(pts, np.float64)
    if len(pts) < 3: return np.linspace(pts[0], pts[-1], n)
    out = []
    p = np.vstack([pts[0], pts, pts[-1]])
    for i in range(1, len(p) - 2):
        for t in np.linspace(0, 1, n, endpoint=False):
            t2, t3 = t * t, t * t * t
            out.append(0.5 * ((2 * p[i]) + (-p[i - 1] + p[i + 1]) * t + (2 * p[i - 1] - 5 * p[i] + 4 * p[i + 1] - p[i + 2]) * t2 + (-p[i - 1] + 3 * p[i] - 3 * p[i + 1] + p[i + 2]) * t3))
    out.append(pts[-1]); return np.array(out)


def marker_ellipse(cx, cy, rx, ry, seed=1, turns=1.25, rot=-8):
    r = np.random.default_rng(seed)
    n = 90; a0 = r.uniform(0, 2 * math.pi)
    ts = np.linspace(0, turns * 2 * math.pi, n)
    wob = 1 + 0.06 * np.sin(ts * 2.3 + r.uniform(0, 6)) + np.linspace(0, 0.08, n)
    x = cx + np.cos(ts + a0) * rx * wob; y = cy + np.sin(ts + a0) * ry * wob
    c, s = math.cos(math.radians(rot)), math.sin(math.radians(rot))
    return np.stack([cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c], 1)


def ink(fr, pts, p, color=RED, width=9, alpha=0.92, rough=True, seed=1):
    """Marker stroke drawn along pts up to progress p, with a dry-brush edge."""
    if p <= 0: return
    pts = np.asarray(pts, np.float32)
    seg = np.hypot(*np.diff(pts, axis=0).T); L = np.concatenate([[0], np.cumsum(seg)])
    n = int(np.searchsorted(L, L[-1] * clamp(p))) + 1
    q = pts[:max(2, n)]
    xs, ys = q[:, 0], q[:, 1]
    x0, y0 = int(max(0, xs.min() - width * 2)), int(max(0, ys.min() - width * 2))
    x1, y1 = int(min(W, xs.max() + width * 2)), int(min(H, ys.max() + width * 2))
    if x1 <= x0 or y1 <= y0: return
    m = np.zeros((y1 - y0, x1 - x0), np.uint8)
    cv2.polylines(m, [np.round((q - [x0, y0]) * 4).astype(np.int32)], False, 255, int(width), cv2.LINE_AA, shift=2)
    mf = m.astype(np.float32) / 255
    if rough:
        r = np.random.default_rng(seed)
        tex = cv2.GaussianBlur(r.random(mf.shape).astype(np.float32), (0, 0), 1.2)
        mf *= np.clip(0.75 + (tex - 0.5) * 1.6, 0.45, 1)
    mf *= alpha
    roi = fr[y0:y1, x0:x1]
    roi[:] = roi * (1 - mf[..., None]) + np.array(color, np.float32) * mf[..., None]


# ------------------------------------------------------------------ camera & transitions
def camera(fr, zoom=1.0, dx=0.0, dy=0.0, rot=0.0):
    """Zoom/pan the finished frame around its centre (a slow push-in on top of everything)."""
    if abs(zoom - 1) < 1e-4 and abs(dx) < 0.01 and abs(dy) < 0.01 and abs(rot) < 1e-3: return fr
    M = cv2.getRotationMatrix2D((W / 2, H / 2), rot, zoom); M[0, 2] += dx; M[1, 2] += dy
    return cv2.warpAffine(fr, M, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)


def motion_blur_x(fr, k):
    k = int(abs(k))
    if k < 2: return fr
    ker = np.ones((1, k), np.float32) / k
    return cv2.filter2D(fr, -1, ker, borderType=cv2.BORDER_REFLECT)


def whip(a, b, p, direction=-1):
    """Whip pan from frame a to frame b, p in 0..1. Both slide sideways with heavy motion blur."""
    e = ease(p)
    off = e * W * direction
    sp = math.sin(math.pi * clamp(p)) * 220
    out = np.empty_like(a)
    Ma = np.float32([[1, 0, off], [0, 1, 0]]); Mb = np.float32([[1, 0, off - direction * W], [0, 1, 0]])
    wa = cv2.warpAffine(a, Ma, (W, H), borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0))
    wb = cv2.warpAffine(b, Mb, (W, H), borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0))
    split = int(W + off) if direction < 0 else int(off)
    out[:, :] = wb
    if direction < 0: out[:, :max(0, split)] = wa[:, :max(0, split)]
    else: out[:, min(W, split):] = wa[:, min(W, split):]
    return motion_blur_x(out, sp)


def vignette_grain(fr, f, strength=0.18, grain=2.2):
    global _VG
    if "_VG" not in globals():
        yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
        globals()["_VG"] = (1 - strength * (((xx - W / 2) / (W * 0.6)) ** 2 + ((yy - H / 2) / (H * 0.6)) ** 2)).astype(np.float32)
        r = np.random.default_rng(11)
        globals()["_GR"] = [r.normal(0, grain, (H, W)).astype(np.float32) for _ in range(4)]
    fr *= _VG[..., None]
    fr += _GR[f % 4][..., None]
    return fr


# ================================================================== V2.1: moving camera + transitions
def cam_matrix(z=1.0, dx=0.0, dy=0.0, rot=0.0):
    M = cv2.getRotationMatrix2D((W / 2, H / 2), rot, z); M[0, 2] += dx; M[1, 2] += dy
    return M


def apply_cam(fr, z=1.0, dx=0.0, dy=0.0, rot=0.0):
    return cv2.warpAffine(fr, cam_matrix(z, dx, dy, rot), (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)


def handheld(f, amp=3.0, rot_amp=0.12, seed=0):
    """Smooth, never-repeating micro drift (sum of incommensurate sines)."""
    t = f / FPS + seed * 17.3
    nx = math.sin(t * 0.91) * 0.6 + math.sin(t * 2.17 + 1.3) * 0.3 + math.sin(t * 4.3 + 0.7) * 0.1
    ny = math.sin(t * 1.13 + 2.1) * 0.6 + math.sin(t * 2.71 + 0.4) * 0.3 + math.sin(t * 3.9 + 2.2) * 0.1
    nr = math.sin(t * 0.67 + 0.9) * 0.7 + math.sin(t * 1.9 + 3.1) * 0.3
    return amp * nx, amp * ny, rot_amp * nr


def keyed(keys, p):
    """keys: [(p, z, dx, dy, rot), ...] -> eased interpolation (zoom in log space)."""
    if p <= keys[0][0]: return keys[0][1:]
    for a, b in zip(keys, keys[1:]):
        if a[0] <= p <= b[0]:
            e = ease((p - a[0]) / max(1e-6, b[0] - a[0]))
            z = math.exp(math.log(a[1]) + (math.log(b[1]) - math.log(a[1])) * e)
            return (z,) + tuple(a[i] + (b[i] - a[i]) * e for i in (2, 3, 4))
    return keys[-1][1:]


def _feather(side, width=240):
    """Alpha for a full frame, fading to 0 over `width` px on one side ('l','r','t','b')."""
    m = np.ones((H, W), np.float32)
    ramp = np.linspace(0, 1, width, dtype=np.float32) ** 1.2
    if side == "r": m[:, W - width:] = ramp[::-1][None]
    if side == "l": m[:, :width] = ramp[None]
    if side == "b": m[H - width:, :] = ramp[::-1][:, None]
    if side == "t": m[:width, :] = ramp[:, None]
    return m


_FE = {}
def feather(side):
    if side not in _FE: _FE[side] = _feather(side)
    return _FE[side]


def _rgba(fr, m): return np.dstack([fr * m[..., None], m * 255])


def _warp(img, M):
    return cv2.warpAffine(img, M, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0, 0))


def _over(out, layer):
    a = layer[..., 3:4] / 255
    out[:] = out * (1 - a) + layer[..., :3]


def dir_blur(img, vx, vy, k=0.8):
    """Smooth motion blur along a velocity (px/frame). Box kernel, 180-degree-ish shutter."""
    L = int(min(260, math.hypot(vx, vy) * k))
    if L < 3: return img
    if abs(vx) >= abs(vy) * 3: return cv2.blur(img, (L, 1))
    if abs(vy) >= abs(vx) * 3: return cv2.blur(img, (1, L))
    ker = np.zeros((L, L), np.float32)
    ang = math.atan2(vy, vx); c, s_ = math.cos(ang), math.sin(ang)
    for i in range(L * 2):
        t = i / (L * 2 - 1) - 0.5
        ker[int(round((L - 1) / 2 + t * (L - 1) * s_)), int(round((L - 1) / 2 + t * (L - 1) * c))] = 1
    return cv2.filter2D(img, -1, ker / ker.sum())


def tr_travel(A, B, p, d=(1, 0), bg=None, frames=16):
    """The camera travels across one continuous wall from A to B (B sits next to A in direction d).
    Pulls back mid-move and tilts into it; blurred along the move by its real speed."""
    dx, dy = d
    gap = (W if dx else H) - 240
    side_a = {(1, 0): "r", (-1, 0): "l", (0, 1): "b", (0, -1): "t"}[d]
    side_b = {"r": "l", "l": "r", "b": "t", "t": "b"}[side_a]
    q = clamp(p); e = ease(q)
    z = 1 - 0.14 * math.sin(math.pi * q)
    rot = -2.0 * math.sin(math.pi * q) * (dx if dx else -dy)
    cx, cy = dx * gap * e, dy * gap * e
    out = None; wsum = None
    for img, side, ox, oy in ((A, side_a, 0, 0), (B, side_b, dx * gap, dy * gap)):
        M = cam_matrix(z, 0, 0, rot); M[:, 2] += M[:, :2] @ np.array([ox - cx, oy - cy], np.float32)
        full = cv2.warpAffine(img, M, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
        wgt = cv2.warpAffine(feather(side), M, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        if out is None: out, wsum = full * wgt[..., None], wgt.copy()
        else: out += full * wgt[..., None]; wsum += wgt
    out /= np.maximum(wsum, 1e-3)[..., None]
    dp = 1.0 / frames
    v = gap * (ease(clamp(q + dp / 2)) - ease(clamp(q - dp / 2))) * z
    return dir_blur(out, dx * v, dy * v)


def tr_slide(A, B, p, frm="b", frames=16):
    """B arrives as a fresh sheet sliding over A, settling from a tilt; A drifts away and dims under its shadow."""
    v = {"b": (0, 1), "t": (0, -1), "r": (1, 0), "l": (-1, 0)}[frm]
    q = clamp(p); dp = 1.0 / frames
    eo = lambda x: ease_out(clamp(x)) if x > 0 else 0.0
    e = eo(q)
    span = (H if v[1] else W) * 1.08
    out = apply_cam(A, 1 + 0.04 * e, -v[0] * 0.14 * W * e, -v[1] * 0.14 * H * e, 0) * (1 - 0.3 * e)
    va = 0.14 * (H if v[1] else W) * (eo(q + dp / 2) - eo(q - dp / 2))
    out = dir_blur(out, -v[0] * va, -v[1] * va)
    off = (1 - e) * span; rot = (1 - e) * 7 * (1 if v[0] >= 0 else -1)
    lb = _warp(_rgba(B, np.ones((H, W), np.float32)), cam_matrix(1.0, v[0] * off, v[1] * off, rot))
    vb = span * (eo(q + dp / 2) - eo(q - dp / 2))
    lb = dir_blur(lb, -v[0] * vb, -v[1] * vb)
    sh = cv2.GaussianBlur(lb[..., 3], (0, 0), 30) / 255
    sh = shift2d(sh, 18, 10)
    out *= (1 - 0.45 * sh)[..., None]
    _over(out, lb)
    return out


def tr_push(A, B, p, point=(W / 2, H / 2), frames=16, samples=10):
    """Fast push into a point of A, landing in B as it settles from a slight zoom-out (zoom blur from fine samples)."""
    acc = np.zeros((H, W, 3), np.float32)
    dp = 1.0 / frames
    px, py = point
    for k in range(samples):
        q = clamp(p + (k / (samples - 1) - 0.5) * dp)
        za = 1 + 2.6 * ease_in(clamp(q / 0.62))
        Ma = cv2.getRotationMatrix2D((px, py), 4 * ease_in(clamp(q / 0.62)), za)
        Ma[0, 2] += (W / 2 - px) * ease(q); Ma[1, 2] += (H / 2 - py) * ease(q)
        a = cv2.warpAffine(A, Ma, (W, H), borderMode=cv2.BORDER_REFLECT)
        zb = 0.72 + 0.28 * ease_out(clamp((q - 0.38) / 0.62))
        b = apply_cam(B, zb, 0, 0, -3 * (1 - ease_out(clamp((q - 0.38) / 0.62))))
        m = ease(clamp((q - 0.36) / 0.3))
        acc += a * (1 - m) + b * m
    out = acc / samples
    sp = abs(ease_in(clamp((p + dp / 2) / 0.62)) - ease_in(clamp((p - dp / 2) / 0.62)))
    return cv2.GaussianBlur(out, (0, 0), 0.5 + 18 * sp) if sp > 0.01 else out
