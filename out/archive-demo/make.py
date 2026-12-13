"""10 s Archive-style demo built with the Archive Director helpers (atelier.py). Paper plates, an eclipse sky, a star shift.
Demonstration only: drawn from memory, sources not checked. Run with the mapdoc venv (numpy, Pillow)."""
import math, sys, wave, tempfile
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont
sys.path.insert(0, r"C:/Users/moham/Downloads/archive-director/archive-director/scripts")
from atelier import ease, field, paper, brush, project, wipe, finish, foley, export

W, H, FPS, T = 1920, 1080, 30, 10
FONTS = Path(r"C:/Users/moham/projects/youtube money/assets/mapdoc/fonts")
F = lambda n, s: ImageFont.truetype(str(FONTS / n), s)
INK = (58, 44, 32)
OUT = Path(__file__).parent / "archive-demo-10s.mp4"

grain = field((W, H), 13)
desk = paper(grain, (34, 30, 26), 8)

def card_base(seed):
    c = paper(field((1500, 860), seed), (226, 203, 160), 14).convert("RGBA")
    d = ImageDraw.Draw(c)
    for x in range(50, 1500, 50): d.line((x, 28, x, 832), fill=(199, 176, 137), width=1)
    for y in range(50, 860, 50): d.line((28, y, 1472, y), fill=(199, 176, 137), width=1)
    d.rectangle((26, 26, 1474, 834), outline=(110, 86, 60), width=3)
    return c, d

# plate 1: the eclipse plate
card1, d = card_base(5)
cx, cy = 1050, 430
for r in (120, 190, 270, 350):
    d.ellipse((cx-r, cy-r, cx+r, cy+r), outline=(70, 58, 44), width=2)
for i in range(180):
    a = i*math.tau/180; l = 26 if i % 5 == 0 else 12
    d.line((cx+math.cos(a)*350, cy+math.sin(a)*350, cx+math.cos(a)*(350+l), cy+math.sin(a)*(350+l)), fill=(70, 58, 44), width=2)
d.ellipse((cx-120, cy-120, cx+120, cy+120), fill=(172, 66, 33))
d.ellipse((cx-150, cy-96, cx+90, cy+144), fill=(22, 30, 36))
for ang, rad in ((20, 300), (95, 250), (160, 310), (230, 280), (300, 330), (340, 260)):
    px, py = cx+math.cos(math.radians(ang))*rad, cy+math.sin(math.radians(ang))*rad
    d.line((px-9, py, px+9, py), fill=INK, width=2); d.line((px, py-9, px, py+9), fill=INK, width=2)
d.text((90, 110), "29 MAY 1919", font=F("elite.ttf", 74), fill=INK)
d.text((90, 214), "Plate IV", font=F("caslon_i.ttf", 62), fill=INK)
d.text((90, 300), "Príncipe, Gulf of Guinea", font=F("elite.ttf", 36), fill=INK)
d.text((90, 760), "TOTAL ECLIPSE · 5 MIN", font=F("elite.ttf", 30), fill=(104, 80, 56))
stroke = brush((620, 112), "#96391c", 9)
card1.alpha_composite(stroke, (80, 440))
d.text((120, 462), "PRÍNCIPE", font=F("marker.ttf", 62), fill=(238, 222, 190))

# plate 2: the result
card2, d2 = card_base(8)
d2.text((110, 150), "Einstein,", font=F("caslon.ttf", 190), fill=INK)
d2.text((110, 360), "not Newton.", font=F("caslon_i.ttf", 190), fill=(150, 56, 28))
d2.text((116, 640), "STARLIGHT BENT BY ABOUT 1.75 ARCSECONDS", font=F("elite.ttf", 42), fill=INK)
d2.text((116, 712), "Eddington · Príncipe & Sobral · 1919", font=F("elite.ttf", 30), fill=(104, 80, 56))

def lerp(a, b, p): return [(x0+(x1-x0)*p, y0+(y1-y0)*p) for (x0, y0), (x1, y1) in zip(a, b)]
Q1a = [(420, 330), (1500, 296), (1522, 826), (440, 856)]
Q1b = [(100, 60), (1830, 14), (1890, 1050), (150, 1100)]
Q2a = [(190, 90), (1750, 40), (1800, 990), (235, 1020)]
Q2b = [(130, 60), (1790, 20), (1850, 1030), (170, 1060)]

def scene_a(t):
    p = ease(0, 3.6, min(t, 3.6))
    return project(desk, card1, lerp(Q1a, Q1b, p), shadow=22)

def scene_c(t):
    p = ease(6.8, 10, min(max(t, 6.8), 10))
    return project(desk, card2, lerp(Q2a, Q2b, p), shadow=22)

# the eclipse sky
yy, xx = np.mgrid[:H, :W].astype("f")
r = np.hypot(xx-960, yy-540); ang = np.arctan2(yy-540, xx-960)
R = 150
streak = .62 + .38*np.clip(np.sin(5*ang+1.3)+.6*np.sin(11*ang+.4)+.35*np.sin(23*ang), -1, 1)
corona = np.where(r > R, np.exp(-(r-R)/85.0), 1.0) * streak + 1.8*np.exp(-np.abs(r-R)/9.0)
sky_a = np.array([6, 11, 19], "f") + corona[:, :, None]*np.array([150, 112, 72], "f")*(1+.10*grain[:, :, None])
sky_a *= np.clip((r-R+2)/3.0, 0, 1)[:, :, None]
sky = Image.fromarray(np.clip(sky_a, 0, 255).astype("uint8"))
rng = np.random.default_rng(3)
sd = ImageDraw.Draw(sky)
for _ in range(150):
    x, y = rng.uniform(40, W-40), rng.uniform(40, H-40)
    if math.hypot(x-960, y-540) < 330: continue
    b = int(rng.uniform(70, 170)); s = rng.uniform(1.0, 2.2)
    sd.ellipse((x-s, y-s, x+s, y+s), fill=(b, b, b-10))

KEY = [(20, 300), (95, 262), (160, 330), (230, 285), (300, 345), (340, 275)]
def zoom_pt(x, y, z): return (960+(x-960)*z, 540+(y-540)*z)

def scene_b(t):
    z = 1.0 + .16*ease(2.8, 8.0, min(max(t, 2.8), 8.0))
    cw, ch = W/z, H/z
    img = sky.crop((int(960-cw/2), int(540-ch/2), int(960+cw/2), int(540+ch/2))).resize((W, H), Image.Resampling.BICUBIC)
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0)); o = ImageDraw.Draw(ov)
    show = ease(4.5, 5.0, t); move = ease(5.2, 6.8, t)
    for k, (a, rad) in enumerate(KEY):
        x0, y0 = 960+math.cos(math.radians(a))*rad, 540+math.sin(math.radians(a))*rad
        push = 34*move*(300/rad)
        x1, y1 = 960+math.cos(math.radians(a))*(rad+push), 540+math.sin(math.radians(a))*(rad+push)
        px0, py0 = zoom_pt(x0, y0, z); px1, py1 = zoom_pt(x1, y1, z)
        if show > 0:
            o.ellipse((px0-11, py0-11, px0+11, py0+11), outline=(200, 205, 215, int(190*show)), width=2)
        if move > 0.02:
            o.line((px0, py0, px1, py1), fill=(255, 196, 98, int(150*show)), width=2)
        g = int(255*min(1, .35+show))
        for rr, al in ((16, 40), (9, 90)): o.ellipse((px1-rr, py1-rr, px1+rr, py1+rr), fill=(255, 190, 90, int(al*g/255)))
        o.ellipse((px1-5, py1-5, px1+5, py1+5), fill=(255, 226, 160, g))
        if k == 0 and move > .5:
            lab = ease(6.0, 6.5, t)
            o.text((px0+30, py0-62), "WHERE THEY SHOULD BE", font=F("elite.ttf", 24), fill=(205, 210, 220, int(220*lab)))
            o.text((px1+30, py1+22), "WHERE THEY WERE", font=F("elite.ttf", 24), fill=(255, 205, 120, int(230*lab)))
    # intertitles
    def title(text, a0, a1, font, y, fill=(236, 224, 198)):
        al = ease(a0, a0+.4, t)*(1-ease(a1-.4, a1, t))
        if al > 0: o.text((120, y), text, font=font, fill=fill+(int(255*al),))
    title("PRÍNCIPE · SOBRAL", 3.6, 5.2, F("elite.ttf", 34), 910)
    title("The stars seem to move.", 5.0, 7.2, F("caslon_i.ttf", 76), 880)
    out = img.convert("RGBA"); out.alpha_composite(ov)
    return out.convert("RGB")

def tag(img):
    ov = Image.new("RGBA", img.size, (0, 0, 0, 0))
    ImageDraw.Draw(ov).text((W-115, H-62), "DEMONSTRATION · SOURCES NOT CHECKED", font=F("elite.ttf", 20), fill=(200, 188, 165, 130), anchor="rs")
    a = img.convert("RGBA"); a.alpha_composite(ov); return a.convert("RGB")

black = Image.new("RGB", (W, H), (0, 0, 0))
def frames():
    for i in range(T*FPS):
        t = i/FPS
        if t < 3.0: f = scene_a(t)
        elif t < 3.8: f = wipe(scene_a(t), scene_b(t), ease(3.0, 3.8, t) if False else (t-3.0)/.8, grain)
        elif t < 6.9: f = scene_b(t)
        elif t < 7.7: f = wipe(scene_b(t), scene_c(t), (t-6.9)/.8, grain)
        else: f = scene_c(t)
        f = tag(finish(f, i))
        q = ease(9.55, 10.0, t)
        yield Image.blend(f, black, q) if q > 0 else f
        if i % 30 == 0: print("frame", i, "of", T*FPS, flush=True)

def sound(path):
    sr = 48000
    with tempfile.TemporaryDirectory() as tmp:
        fx = Path(tmp)/"fx.wav"
        foley(fx, T, [(.05, "paper", .045, -.3), (1.2, "tick", .06, -.2), (2.9, "rush", .05, .3), (3.35, "sub", .14, 0),
                      (5.55, "tick", .05, .2), (5.95, "tick", .045, -.2), (6.4, "tick", .04, .1), (6.9, "paper", .05, .2), (7.5, "ring", .05, 0)])
        with wave.open(str(fx)) as w: fxd = np.frombuffer(w.readframes(w.getnframes()), "<i2").reshape(-1, 2)/32768.0
    t = np.arange(T*sr)/sr
    env = np.clip(t/1.0, 0, 1)*np.clip((T-.1-t)/.7, 0, 1)
    env *= 1-.75*np.exp(-((t-5.0)/.28)**2)  # a breath of near-silence before the stars move
    swell = .7+.3*np.sin(2*np.pi*t/9.0)
    drone = (.030*np.sin(2*np.pi*55*t)+.018*np.sin(2*np.pi*82.5*t+.7)+.009*np.sin(2*np.pi*110.3*t))*env*swell
    mix = np.stack([drone, drone*.96], 1) + fxd
    mix *= np.clip((T-t)/.35, 0, 1)[:, None]
    pk = np.max(np.abs(mix)); mix *= .72/pk
    with wave.open(str(path), "wb") as o:
        o.setparams((2, 2, sr, 0, "NONE", "NONE")); o.writeframes(np.rint(mix*32767).astype("<i2").tobytes())

if __name__ == "__main__":
    if OUT.exists(): OUT.unlink()
    with tempfile.TemporaryDirectory() as tmp:
        wav = Path(tmp)/"mix.wav"; sound(wav)
        export(OUT, frames(), (W, H), FPS, wav)
    print("saved", OUT)
