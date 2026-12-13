"""Documentary cards: the paper-and-ink graphics that sit between footage shots (16:9, 1920x1080).
Four kinds, all drawn from the archive kit with Pillow and NumPy:
  map      a parchment map with a pinned photo and a red callout        {"place", "caption", "tag"}
  badge    a compass rose with a red paint splash and a name            {"name", "role"}
  clock    a flip clock that counts up, with a line under it            {"number", "unit"}
  callout  a drawing on dark blueprint paper with a red tag             {"drawing", "tag"}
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
def card_map(c, t, dur, seed):
    bg = paper(seed).copy()
    ink = INK + (255,)
    # faint map: contour lines and a grid
    cont = get("diagram", "contour-a")((W - 160, H - 160), INK + (255,), seed)
    cont.putalpha(cont.getchannel("A").point(lambda v: int(v * .3)))
    bg.alpha_composite(cont, (80, 80))
    d = ImageDraw.Draw(bg)
    for gx in range(0, W, 160):
        d.line((gx, 0, gx, H), fill=INK + (22,), width=1)
    for gy in range(0, H, 160):
        d.line((0, gy, W, gy), fill=INK + (22,), width=1)
    pf = font("caslon_i.ttf", 120)
    place = text_img(str(c.get("place", "")).upper(), pf, INK + (70,), spacing=18)
    bg.alpha_composite(place.rotate(-3, expand=True, resample=Image.BICUBIC), (W // 2 - place.width // 2, int(H * .12)))
    comp = get("diagram", "compass-a")((300, 300), INK + (255,), seed)
    bg.alpha_composite(comp, (W - 400, H - 400))
    out = bg
    # the pinned photo drops in
    q = ease(.25, .85, t)
    ph = Image.new("RGBA", (560, 640), (240, 233, 214, 255))
    pd = ImageDraw.Draw(ph)
    photo = dark_bg(seed + 9).crop((300, 100, 300 + 480, 100 + 470)).convert("RGBA")
    gr = Image.fromarray((noise((480, 470), seed + 3) * 14 + 40).clip(0, 255).astype(np.uint8)).convert("RGBA")
    photo = Image.blend(photo, gr, .25)
    art = get("diagram", {"pins": "pins-a", "map": "pins-a"}.get(c.get("art"), "pins-a"))((440, 380), CREAM + (255,), seed + 4)
    photo.alpha_composite(art, (20, 40))
    ph.paste(photo, (40, 40))
    cap = text_img(str(c.get("caption", "")), font("marker.ttf", 46), INK + (255,))
    ph.alpha_composite(cap, ((560 - cap.width) // 2, 540))
    put(out, ph, (W * .36, H * .52 + (1 - q) * -240), angle=-4 + (1 - q) * 6, alpha=min(1, q * 2))
    pin = get("prop", "pin-red")((92, 92), seed)
    if q > .9:
        put(out, pin, (W * .36 + 6, H * .52 - 318 + (1 - q) * -240), drop=True)
    # callout ribbon wipes in
    if c.get("tag"):
        rb = ribbon(str(c["tag"]).upper(), 58)
        qr = ease(.9, 1.5, t)
        if qr > 0:
            w = max(1, int(rb.width * qr))
            out.alpha_composite(rb.crop((0, 0, w, rb.height)), (int(W * .36 + 250), int(H * .52 - 120)))
    return out, 1.0 + .06 * (t / max(dur, .1)), (.36, .5)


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
    plank = Image.new("RGBA", (260 * len(digits) + 150 + 560, 330), (38, 36, 34, 255))
    pd = ImageDraw.Draw(plank)
    pd.rounded_rectangle((0, 0, plank.width - 1, plank.height - 1), radius=16, outline=(90, 86, 80, 255), width=5)
    fd = font("anton.ttf", 250)
    for k, ch in enumerate(digits):
        x0 = 60 + k * 270
        pd.rounded_rectangle((x0, 38, x0 + 240, 292), radius=14, fill=(18, 18, 18, 255))
        pd.text((x0 + 120, 168), ch, font=fd, fill=(238, 234, 222, 255), anchor="mm")
        pd.line((x0, 166, x0 + 240, 166), fill=(0, 0, 0, 255), width=6)
    unit = str(c.get("unit", "hours earlier"))
    uf = font("caslon_i.ttf", 84)
    pd.text((60 + len(digits) * 270 + 60, 175), unit, font=uf, fill=(236, 226, 198, 255), anchor="lm")
    qq = ease(0, .35, t)
    put(bg, plank, (W / 2, H * .5 + (1 - qq) * 60), alpha=qq, angle=-1.5)
    return bg, 1.0 + .05 * (t / max(dur, .1)), (.5, .5)


def chambers(t, seed, size=(1500, 640)):
    """A cross-section of a hull: five chambers, the sea rising inside, one pocket of air kept at the top."""
    w, h = size
    img = Image.new("RGBA", size, (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    line = (178, 226, 220, 255)
    x0, y0, x1, y1 = 20, 60, w - 20, h - 60
    draw = ease(.05, .9, t)
    xe = x0 + (x1 - x0) * draw
    d.line((x0, y0, xe, y0), fill=line, width=6)
    d.line((x0, y1, xe, y1), fill=line, width=6)
    d.line((x0, y0, x0, y1), fill=line, width=6)
    n = 5
    for k in range(1, n):
        x = x0 + (x1 - x0) * k / n
        if x <= xe:
            d.line((x, y0, x, y1), fill=line + (), width=4)
    if xe >= x1:
        d.line((x1, y0, x1, y1), fill=line, width=6)
    # the sea rises, with a little swell, and leaves one chamber's top dry
    rise = ease(.9, 1.9, t)
    level = y1 - (y1 - y0) * (.78 * rise)
    cw = (x1 - x0) / n
    pk = 1
    sea = Image.new("RGBA", size, (0, 0, 0, 0))
    sd = ImageDraw.Draw(sea)
    for k in range(n):
        left, right = x0 + cw * k + 3, x0 + cw * (k + 1) - 3
        top = level if k != pk else y0 + (y1 - y0) * .5 - 0 * rise
        top = max(top, y0 + 8) if k != pk else max(level + 0, y0 + (y1 - y0) * .5)
        pts = [(left, y1 - 3)]
        for xx in range(int(left), int(right) + 1, 12):
            pts.append((xx, top + math.sin(xx / 38 + t * 2.2 + k) * 5))
        pts += [(right, y1 - 3)]
        sd.polygon(pts, fill=(70, 150, 190, 120))
    img.alpha_composite(sea)
    # the pocket of air
    pa = ease(1.7, 2.2, t)
    if pa > 0:
        pl, pr = x0 + cw * pk + 8, x0 + cw * (pk + 1) - 8
        glow = .55 + .25 * math.sin(t * 3)
        d.rectangle((pl, y0 + 8, pr, y0 + (y1 - y0) * .5), fill=(236, 150, 60, int(120 * pa * glow + 40 * pa)))
    return img, (x0 + cw * (pk + .5), y0 + 20)


def card_callout(c, t, dur, seed):
    bg = dark_bg(seed + 2).copy()
    d = ImageDraw.Draw(bg)
    for gx in range(0, W, 120):
        d.line((gx, 0, gx, H), fill=(120, 190, 190, 16), width=1)
    for gy in range(0, H, 120):
        d.line((0, gy, W, gy), fill=(120, 190, 190, 16), width=1)
    name = c.get("drawing")
    ox, oy = 210, 330
    if name in {k.rsplit("-", 1)[0] for k in core.REG["diagram"]}:
        dg = get("diagram", name + "-a")((1500, 700), (178, 226, 220, 255), seed)
        q = ease(.1, 1.3, t)
        bg.alpha_composite(dg.crop((0, 0, max(1, int(dg.width * q)), dg.height)), (ox, oy))
        anchor = (ox + 760, oy + 120)
    else:
        dg, (px, py) = chambers(t, seed)
        bg.alpha_composite(dg, (ox, oy))
        anchor = (ox + px, oy + py + 40)
    if c.get("tag"):
        qt = ease(2.0, 2.5, t) if not name else ease(1.2, 1.7, t)
        if qt > 0:
            ax, ay = int(anchor[0]), int(anchor[1])
            d.line((ax, ay, ax, ay - 150 * qt), fill=RED + (255,), width=5)
            rb = ribbon(str(c["tag"]), 56)
            put(bg, rb, (ax + rb.width / 2 - 20, ay - 160 * qt), alpha=qt, drop=True)
            d.ellipse((ax - 12, ay - 12, ax + 12, ay + 12), fill=RED + (255,))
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
