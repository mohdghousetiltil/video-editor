"""Grey paper wall lit through a window: soft diagonal light beams that drift slowly."""
import numpy as np, cv2
from lib2 import W, H
rng = np.random.default_rng(7)

def _noise(scale, seed):
    r = np.random.default_rng(seed)
    n = r.normal(0, 1, (H // scale + 3, W // scale + 3)).astype(np.float32)
    return cv2.resize(n, (W + 3 * scale, H + 3 * scale), interpolation=cv2.INTER_CUBIC)[:H, :W]

# the wall itself: cool grey, big soft mottling + fine paper tooth
MOTTLE = (_noise(240, 1) * 0.55 + _noise(90, 2) * 0.3)
TOOTH = cv2.GaussianBlur(rng.normal(0, 1, (H, W)).astype(np.float32), (0, 0), 0.8)
FIBRE = cv2.blur(rng.normal(0, 1, (H, W)).astype(np.float32), (25, 1))
yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
VIG = 1 - 0.22 * (((xx - W / 2) / (W * 0.62)) ** 2 + ((yy - H / 2) / (H * 0.7)) ** 2)

S = 8
ys, xs = np.mgrid[0:H // S, 0:W // S].astype(np.float32) * S


def gobo(t, angle=-30, period=820, beam=560, bar=70, blur=26, drift=22):
    """Window light: wide beams split by mullion bars, sliding slowly. Computed at 1/8 res, then upscaled."""
    a = np.radians(angle)
    u = xs * np.cos(a) + ys * np.sin(a) + t * drift
    v = -xs * np.sin(a) + ys * np.cos(a)
    ph = np.mod(u, period)
    m = ((ph > 0) & (ph < beam)).astype(np.float32)
    m[np.mod(v + 260, 1100) < bar] = 0                      # the window's cross-bar
    m = cv2.GaussianBlur(m, (0, 0), blur / S)
    return cv2.resize(m, (W, H), interpolation=cv2.INTER_CUBIC)

def beam(t, angle=-32, centre=975, width=750, soft=90, drift=6):
    """The default light: ONE wide, very soft diagonal beam that drifts slowly (wall option 2)."""
    a = np.radians(angle); u = xs * np.cos(a) + ys * np.sin(a) - t * drift
    m = ((u > centre - width / 2) & (u < centre + width / 2)).astype(np.float32)
    m = cv2.GaussianBlur(m, (0, 0), soft / S)
    return cv2.resize(m, (W, H), interpolation=cv2.INTER_CUBIC)


def wall(t, light=1.0, lit=(206, 206, 205), shadow=(160, 163, 168), bars=False):
    """Grey paper wall. Default: one soft beam. bars=True gives the window-bar light."""
    g = (gobo(t) if bars else beam(t)) * light
    lit = np.array(lit, np.float32); sh = np.array(shadow, np.float32)
    col = sh[None, None] + (lit - sh)[None, None] * g[..., None]           # shadow is cool, light is neutral
    col *= (1 + 0.012 * MOTTLE)[..., None]
    col += (2.5 * TOOTH + 1.2 * FIBRE)[..., None]
    col *= VIG[..., None]
    return np.clip(col, 0, 255)

if __name__ == "__main__":
    import subprocess, sys
    cv2.imwrite("wall_test.png", cv2.cvtColor(wall(0).astype(np.uint8), cv2.COLOR_RGB2BGR))
    p = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", "30", "-i", "-",
                          "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p", "wall_test.mp4"], stdin=subprocess.PIPE)
    for f in range(150):
        p.stdin.write(wall(f / 30 * 3).astype(np.uint8).tobytes())
    p.stdin.close(); p.wait()
