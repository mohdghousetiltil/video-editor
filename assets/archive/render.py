"""Draws an archive documentary from a plan.   python render.py <job folder>
The folder holds plan.json (made and checked by lib/formats/archive.js) and one voice file per line, 0.mp3, 1.mp3 ...
Writes mix.wav, final.mp4, contact.jpg and prints PROGRESS lines. Every beat is one paper plate on a desk: the camera
moves over it, pieces (date, headline, drawing, label, stamp) land on the spoken words, and plates change with a kit
transition. All pieces come from the archive kit in this folder; nothing is downloaded and no video model is used."""
import json, math, os, random, re, subprocess, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
import cv2

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent / "mapdoc"))
import core, surfaces, graphics, motion, plan as kit_plan, audio as kit_audio  # noqa: E402,F401  (importing registers the kit)
from core import get, noise, font  # noqa: E402
import engine as E  # noqa: E402   (the Map film's voice decoding and wav writing)
import music  # noqa: E402

JOB = sys.argv[1]
PLAN = json.load(open(os.path.join(JOB, "plan.json"), encoding="utf-8"))
BEATS = PLAN["beats"]
W, H, FPS = 1080, 1920, 15          # drawn on twos, written out at 30 fps
PW, PH = 900, 1280                  # one plate
LIGHT_STOCKS = ["cream", "vellum", "manila", "parchment", "tracing", "linen", "newsprint", "ledger"]


# ---------- voice and timing (same approach as the Map film) ----------
def load_lines():
    track, spans, t = [np.zeros(int(E.SR * .35), np.float32)], [], .35
    for i in range(len(BEATS)):
        x = E.read_wav(os.path.join(JOB, f"{i}.mp3"))
        loud = np.where(np.abs(x) > 0.01)[0]
        if len(loud):
            x = x[max(0, loud[0] - 400): loud[-1] + 2000]
        spans.append((t, len(x) / E.SR))
        gap = np.zeros(int(E.SR * .22), np.float32)
        track += [x, gap]
        t += (len(x) + len(gap)) / E.SR
    track.append(np.zeros(int(E.SR * 1.4), np.float32))
    return np.concatenate(track), spans, t + 1.4


VOICE, SPANS, TOTAL = load_lines()


def syllables(w):
    if w.isdigit():
        return 5 if len(w) == 4 else 3
    return max(1, len(re.findall(r"[aeiouy]+", w.lower())))


def cue(i, word, default):
    """when the word is spoken; `default` (0..1 through the line) when it is not in the line"""
    words = re.findall(r"[\w'-]+", BEATS[i]["text"])
    start, dur = SPANS[i]
    want = re.sub(r"[^\w'-]", "", str(word or "")).lower()
    for k, w in enumerate(words):
        if want and w.lower() == want:
            return start + dur * sum(map(syllables, words[:k])) / max(1, sum(map(syllables, words))) - .05
    return start + dur * default


def B(i):
    return SPANS[i][0] - .2


def END(i):
    return B(i + 1) if i + 1 < len(BEATS) else TOTAL


# ---------- the world: colours and paper ----------
def rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[k:k + 2], 16) for k in (0, 2, 4))


WORLD = core.REG["world"][PLAN.get("world")]["fn"]() if PLAN.get("world") in core.REG["world"] else core.REG["world"]["clockwork"]["fn"]()
INK = rgb(WORLD["ink"])
if sum(INK) > 330:
    INK = (58, 44, 32)
INK4 = INK + (255,)
ACCENT = rgb(WORLD["accent"])
STOCK = PLAN.get("paper") if PLAN.get("paper") in LIGHT_STOCKS else LIGHT_STOCKS[list(core.REG["world"]).index(PLAN.get("world") if PLAN.get("world") in core.REG["world"] else "clockwork") % len(LIGHT_STOCKS)]
DESK_RGB = tuple(min(255, int(c * 1.9 + 16)) for c in rgb(WORLD["bg"]))
PIGMENT = ["rust", "graphite", "indigo", "olive", "ochre", "plum"][sum(ACCENT) % 6]
RNG = random.Random(11)


def wrap(text, fnt, width, draw):
    words, lines, cur = text.split(), [], ""
    for w in words:
        t = (cur + " " + w).strip()
        if draw.textlength(t, font=fnt) <= width:
            cur = t
        else:
            if cur:
                lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines


# ---------- a plate: a base that never changes and pieces that arrive on words ----------
def build_plate(i, b):
    seed = i * 7 + 3
    r = random.Random(seed)
    srgb, strength = surfaces.STOCKS[STOCK]
    base = surfaces.make_paper((PW, PH), srgb, strength, 2, seed).convert("RGBA")
    base = get("edge", "ruler-rough")(base, seed)
    base.alpha_composite(get("frame", "rule-2")((PW, PH), INK4))
    pieces = []
    probe = ImageDraw.Draw(Image.new("L", (4, 4)))

    # headline: the beat's title, serif, as large as fits
    size, lines = 112, []
    while size > 54:
        f = font("caslon.ttf", size)
        lines = wrap(b["title"], f, PW - 170, probe)
        if len(lines) <= 3:
            break
        size -= 8
    f = font("caslon.ttf", size)
    layer = Image.new("RGBA", (PW, PH), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    y = 230
    for ln in lines:
        d.text((86, y), ln, font=f, fill=INK4)
        y += int(size * 1.08)
    if b.get("kicker"):
        d.text((90, y + 14), b["kicker"].upper(), font=font("elite.ttf", 34), fill=INK + (200,))
        y += 70
    pieces.append(dict(img=layer, xy=(0, 0), at=B(i) + .05, dur=.45, kind="fade"))

    # date: a stamp, on the word
    date = b.get("date")
    if date:
        words = date["text"].split()
        shape = "datebox" if len(words) == 3 else "oval"
        stamp = get("stamp", f"{shape}-red")((460, 140) if shape == "datebox" else (320, 140), seed, date["text"].upper())
        pieces.append(dict(img=stamp, xy=(66, 70), at=cue(i, date.get("word"), .08), dur=.2, kind="slap", sfx="typewriter"))

    # drawing
    top = max(y + 50, 520)
    dh = min(560, PH - top - 330)
    if b.get("diagram") and dh > 160:
        dg = get("diagram", b["diagram"] + "-" + ("a" if seed % 2 else "b"))((PW - 170, dh), INK4, seed)
        pieces.append(dict(img=dg, xy=(85, top), at=cue(i, b.get("diagram_word"), .22), dur=.9, kind="wipe", sfx="pencil"))

    # label on a brush stroke
    lab = b.get("label")
    if lab:
        sw, sh = 600, 104
        stroke = get("stroke", f"flat-{PIGMENT}")((sw, sh), seed + 5)
        ld = ImageDraw.Draw(stroke)
        lf = font("marker.ttf", 54)
        ld.text((sw // 2, sh // 2), lab["text"].upper(), font=lf, fill=(238, 222, 190), anchor="mm")
        pieces.append(dict(img=stroke, xy=(60, PH - 300), at=cue(i, lab.get("word"), .4), dur=.55, kind="wipe", sfx="brush-swish"))

    # stamp, on the word
    st = b.get("stamp")
    if st:
        shape = st["shape"]
        sw2, sh2 = {"ring": (260, 260), "ring2": (260, 260), "punch": (260, 260), "seal": (260, 260)}.get(shape, (340, 150))
        s_img = get("stamp", f"{shape}-{r.choice(['red', 'blue', 'black', 'green'])}")((sw2, sh2), seed + 2, st["text"].upper())
        pieces.append(dict(img=s_img, xy=(PW - sw2 - 70, PH - sh2 - 120), at=cue(i, st.get("word"), .6), dur=.2, kind="slap", sfx="stamp-thud"))

    # decoration that is always there: tape on top, a pin in a corner
    tape = get("prop", "tape-masking")((220, 62), seed)
    base.alpha_composite(tape.rotate(r.uniform(-4, 4), expand=True), (PW // 2 - 110, 8))
    pin = get("prop", "pin-" + r.choice(["red", "brass", "blue"]))((72, 72), seed)
    base.alpha_composite(pin, (PW - 130, 36))
    return base, pieces


def show(plate, pieces, t):
    out = plate.copy()
    for p in pieces:
        q = (t - p["at"]) / p["dur"]
        if q <= 0:
            continue
        q = min(1.0, q)
        im, (x, y) = p["img"], p["xy"]
        if p["kind"] == "fade":
            a = im.getchannel("A").point(lambda v, q=q: int(v * q))
            im = im.copy(); im.putalpha(a)
            out.alpha_composite(im, (x, y))
        elif p["kind"] == "wipe":
            w = max(1, int(im.width * q * q * (3 - 2 * q)))
            out.alpha_composite(im.crop((0, 0, w, im.height)), (x, y))
        else:  # slap: lands from a little larger
            s = 1 + .35 * (1 - q) ** 2
            w, h = int(im.width * s), int(im.height * s)
            big = im.resize((w, h), Image.BILINEAR)
            a = big.getchannel("A").point(lambda v, q=q: int(v * min(1, q * 3)))
            big.putalpha(a)
            out.alpha_composite(big, (x - (w - im.width) // 2, y - (h - im.height) // 2))
    return out


# ---------- the camera ----------
def project(base, layer, quad, shadow=20):
    w, h = layer.size
    A, Bv = [], []
    for (x, y), (u, v) in zip(quad, [(0, 0), (w, 0), (w, h), (0, h)]):
        A += [[x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]]
        Bv += [u, v]
    coef = tuple(np.linalg.solve(np.array(A, float), Bv))
    obj = layer.transform(base.size, Image.PERSPECTIVE, coef, Image.BILINEAR, fillcolor=(0, 0, 0, 0))
    out = base.copy()
    if shadow:
        a = obj.getchannel("A").resize((base.width // 4, base.height // 4), Image.BILINEAR).filter(ImageFilter.GaussianBlur(shadow / 4))
        sh = Image.new("L", base.size, 0)
        sh.paste(a.resize(base.size, Image.BILINEAR).point(lambda v: int(v * .55)), (0, int(shadow * .7)))
        out = Image.composite(Image.new("RGB", base.size, (8, 6, 5)), out, sh)
    out.paste(obj, (0, 0), obj)
    return out


DESK = surfaces.make_paper((W, H), DESK_RGB, 9, 2, 21).convert("RGB")
GRAIN = noise((W, H), 13)

# ---------- Vox style and the evidence board: no plate, the pieces lie on the desk ----------
STYLE = PLAN.get("style") if PLAN.get("style") in ("board", "vox") else "plates"
if STYLE != "plates":
    import vox
    from PIL import ImageFont  # noqa: F401
    DESK_LIGHT = surfaces.make_paper((W, H), (226, 222, 212), 5, 1, 31).convert("RGBA")
    SIZES = {"ship": (760, 240), "iceberg": (430, 390), "moon": (190, 190), "person": (300, 520), "building": (390, 520), "plane": (720, 270),
             "tree": (360, 460), "gear": (340, 340), "tower": (300, 560), "train": (840, 280)}
    SPRITES = {}
    PHOTOS = set()


def sprite(i, k, c):
    key = (i, k)
    if key in SPRITES:
        return SPRITES[key]
    img = None
    f = os.path.join(JOB, f"cut{i}_{k}.png")
    if os.path.exists(f):
        try:
            if c.get("kind") == "person":      # a person is a photograph, not a cut-out
                ph = Image.open(f).convert("RGB")
                s_ = min(ph.size)
                ph = ph.crop(((ph.width - s_) // 2, 0, (ph.width - s_) // 2 + s_, s_)).resize((420, 420), Image.LANCZOS)
                img = ph.convert("RGBA")
                PHOTOS.add(key)
            else:
                img = vox.keyout(f)
        except Exception:
            img = None
    if img is None:
        w, h = SIZES.get(c.get("kind"), (340, 340))
        img = vox.sil(c.get("kind") if c.get("kind") in SIZES else "gear", w, h, i * 5 + k)
    else:
        if key not in PHOTOS:
            img.thumbnail((700, 600), Image.LANCZOS)
    SPRITES[key] = img
    return img


def mk(img, xy, at, dur=.4, kind="fade", sfx=None, fn=None):
    return dict(img=img, xy=xy, at=at, dur=dur, kind=kind, sfx=sfx, fn=fn)


def build_vox(i, b):
    els, r = [], random.Random(i * 13 + 5)
    cuts = b.get("cutouts") or []
    hl = b.get("highlight") or b.get("date")
    top = 200
    if hl:
        im = vox.highlighter(hl["text"].upper() if len(hl["text"]) < 16 else hl["text"], 66, i)
        els.append(mk(im, ((W - im.width) // 2, top), cue(i, hl.get("word"), .05), .45, "wipe", "typewriter"))
        top += 120
    if b.get("big"):
        im = vox.big_text(b["big"]["text"], 250 if STYLE == "vox" else 170)
        els.append(mk(im, ((W - im.width) // 2, top), cue(i, b["big"].get("word"), .15), .5, "fade"))
        top += im.height - 10
    elif not hl:
        sz = 110
        f = font("caslon.ttf", sz)
        while ImageDraw.Draw(Image.new("L", (4, 4))).textlength(b["title"], font=f) > W - 90 and sz > 40:
            sz -= 6
            f = font("caslon.ttf", sz)
        im = Image.new("RGBA", (W, 140), (0, 0, 0, 0))
        ImageDraw.Draw(im).text((W // 2, 70), b["title"], font=f, fill=INK4, anchor="mm")
        els.append(mk(im, (0, top), B(i) + .05, .45, "fade"))
        top += 150
    first = None   # (x, y, w, h) of the picture the circle goes round
    if STYLE == "board":
        pol = []
        for k in range(i, -1, -1):
            c0 = (BEATS[k].get("cutouts") or [{"kind": vox.KINDS[(k * 3) % len(vox.KINDS)]}])[0]
            pol.append((k, c0))
            if len(pol) == 5:
                break
        cx, cy = W // 2, 1000
        slots = [(200, 530), (880, 560), (200, 1480), (880, 1450)]
        for n, (k, c0) in enumerate(pol):
            art = sprite(k, 0, c0)
            lab = (BEATS[k].get("label") or {}).get("text") or BEATS[k]["title"]
            if n == 0:
                im = vox.polaroid(art, lab, k, (440, 540))
                xy = (cx - im.width // 2, cy - im.height // 2)
                els.append(mk(im, xy, B(i) + .2, .35, "slap", "paper-slide"))
                first = (xy[0] + 40, xy[1] + 30, 400, 440)
            else:
                im = vox.polaroid(art, lab, k, (320, 400))
                sx, sy = slots[n - 1]
                xy = (sx - im.width // 2, sy - im.height // 2)
                els.append(mk(im, xy, B(i) - .05, .01, "fade"))
                a_, b_ = (sx, sy), (cx, cy)
                els.append(mk(None, (0, 0), B(i) + .35 + n * .12, .5, "live",
                              fn=(lambda q, a_=a_, b_=b_: (vox.string_line(a_, b_, q, (W, H)), (0, 0)))))
    else:
        mp = b.get("map")
        stage_y = top + 30
        if mp and mp.get("places"):
            mw, mh = 860, 620
            art, kproj = vox.map_art(mp["places"], (1500, 1080), i + 3)
            sheet = vox.torn_window(Image.new("RGBA", (mw, mh), (200, 200, 200, 255)), i + 9)
            places = mp["places"]
            t0 = cue(i, mp.get("word"), .12)
            last = kproj(places[-1]["lon"], places[-1]["lat"])

            def live_map(q, art=art, kproj=kproj, places=places, last=last, sheet=sheet, t0=t0):
                tt = t0 + q * 6
                marks = vox.map_marks(art, kproj, places, min(1, q * 1.6), tt)
                z = 1 - .34 * min(1, q * 1.1)
                cw, ch = 1500 * z, 1080 * z
                fx = 750 + (last[0] - 750) * (1 - z) * 1.2
                fy = 540 + (last[1] - 540) * (1 - z) * 1.2
                x0 = min(max(0, fx - cw / 2), 1500 - cw)
                y0 = min(max(0, fy - ch / 2), 1080 - ch)
                crop = marks.crop((int(x0), int(y0), int(x0 + cw), int(y0 + ch))).resize((mw, mh), Image.LANCZOS)
                out = sheet.copy()
                out.alpha_composite(crop, (44, 44))
                return out, ((W - out.width) // 2, stage_y)
            els.append(mk(None, (0, 0), t0, 1.0, "live", "paper-slide", fn=live_map))
            first = ((W - 920) // 2, stage_y + 40, 920, 640)
            ground_y = stage_y + 640 + 40
            small = .55
        else:
            ground_y = max(stage_y + 480, 1250)
            small = 1.0
            if cuts and (cuts[0].get("ground") or "sea") == "sea" and cuts[0].get("kind") in ("ship", "iceberg"):
                strip = Image.new("RGBA", (W, 420), (0, 0, 0, 0))
                sd = ImageDraw.Draw(strip)
                for yy in range(420):
                    c = int(70 + yy * .05)
                    sd.line([(0, yy), (W, yy)], fill=(40, 90 + yy // 12, 150 + yy // 9, 255))
                for n in range(26):
                    x, y = r.uniform(0, W), r.uniform(30, 400)
                    sd.line([(x, y), (x + r.uniform(40, 90), y)], fill=(200, 224, 240, 140), width=3)
                strip.putalpha(vox.torn_mask((W, 420), i + 40, 6).point(lambda v: v))
                els.append(mk(strip, (0, ground_y - 80), B(i) + .1, .5, "wipe", "paper-slide"))
        for k, c in enumerate(cuts[:3]):
            art = sprite(i, k, c)
            if (i, k) in PHOTOS:
                art = vox.polaroid(art, (b.get("label") or {}).get("text") or None, i + k, (470, 560))
            sc = small * (1.0 if k == 0 else .62)
            if art.height * sc > 640 or art.width * sc > 900:
                sc *= min(640 / (art.height * sc), 900 / (art.width * sc))
            im = art.resize((max(8, int(art.width * sc)), max(8, int(art.height * sc))), Image.LANCZOS)
            xc = {"left": 290, "right": 790}.get(c.get("x"), 540)
            if k == 0 and not c.get("x"):
                xc = 540
            yb = ground_y if c.get("kind") not in ("moon", "plane") else top + 80
            xy = (xc - im.width // 2, yb - im.height)
            at = cue(i, c.get("word"), .25 + .15 * k)
            bob = (lambda q, im=im, xy=xy: (im.rotate(math.sin(q * 5) * 1.2, resample=Image.BICUBIC, expand=True), (xy[0], xy[1] + int(math.sin(q * 3.4) * 9)))) if c.get("kind") in ("ship", "plane", "iceberg") else None
            els.append(mk(im, xy, at, .35, "pop", "paper-slide", fn=bob))
            if k == 0 and first is None:
                first = (xy[0], xy[1], im.width, im.height)
    # a number that counts up
    ct = b.get("counter")
    if ct:
        t0 = cue(i, ct.get("word"), .5)
        target = ct["to"]
        big, small_f = font("caslon.ttf", 190), font("elite.ttf", 48)

        def live_count(q, target=target, label=ct.get("label") or "", big=big, small_f=small_f):
            e = 1 - (1 - min(1, q * 1.4)) ** 3
            im = Image.new("RGBA", (W, 330), (0, 0, 0, 0))
            d = ImageDraw.Draw(im)
            d.text((W // 2, 120), f"{int(target * e):,}", font=big, fill=vox.RED, anchor="mm")
            if label:
                d.text((W // 2, 262), label.upper(), font=small_f, fill=INK4, anchor="mm")
            return im, (0, 1360 if STYLE == "vox" else 1420)
        els.append(mk(None, (0, 0), t0, 1.4, "live", "typewriter", fn=live_count))
    if b.get("label"):
        lab = b["label"]
        stroke = get("stroke", f"flat-{PIGMENT}")((620, 104), i + 5)
        ImageDraw.Draw(stroke).text((310, 52), lab["text"].upper(), font=font("marker.ttf", 54), fill=(238, 222, 190), anchor="mm")
        els.append(mk(stroke, (50, 1545), cue(i, lab.get("word"), .4), .55, "wipe", "brush-swish"))
    if b.get("stamp"):
        st = b["stamp"]
        sw, sh = ((260, 260) if st["shape"] in ("ring", "ring2", "punch", "seal") else (340, 150))
        els.append(mk(get("stamp", f"{st['shape']}-red")((sw, sh), i + 2, st["text"].upper()), (W - sw - 70, 1500), cue(i, st.get("word"), .6), .2, "slap", "stamp-thud"))
    if b.get("circle") is not None and first and (b.get("circle") or b.get("circle") == {}):
        wd = (b["circle"] or {}).get("word") if isinstance(b["circle"], dict) else None
        x, y, w_, h_ = first
        pad = 40
        cw_, ch_ = w_ + pad * 2, h_ + pad * 2
        t0 = cue(i, wd, .55)
        els.append(mk(None, (0, 0), t0, .7, "live", "pencil", fn=lambda q, cw_=cw_, ch_=ch_, x=x, y=y: (vox.scribble((cw_, ch_), i, min(1, q)), (x - pad - 20, y - pad - 20))))
    if b.get("splat"):
        els.append(mk(vox.splatter((300, 300), i), (W - 380 if i % 2 else 70, 160), cue(i, None, .5), .15, "slap", "stamp-thud"))
    return None, els


def show_vox(canvas, els, t):
    out = canvas.copy()
    for p in els:
        q = (t - p["at"]) / p["dur"]
        if q <= 0:
            continue
        q = min(1.0, q)
        if p["kind"] == "live":
            got = p["fn"](q if p["dur"] > 0 else 1)
            if got is None:
                continue
            im, xy = got
        else:
            im, xy = p["img"], p["xy"]
            if p["fn"] is not None:
                im, xy = p["fn"]((t - p["at"]))
        if p["kind"] == "fade":
            a = im.getchannel("A").point(lambda v, q=q: int(v * q))
            im = im.copy(); im.putalpha(a)
        elif p["kind"] == "wipe":
            im = im.crop((0, 0, max(1, int(im.width * q * q * (3 - 2 * q))), im.height))
        elif p["kind"] in ("slap", "pop"):
            s = (1 + .3 * (1 - q) ** 2) if p["kind"] == "slap" else (.82 + .18 * (1 - (1 - q) ** 3))
            w, h = int(im.width * s), int(im.height * s)
            big = im.resize((max(1, w), max(1, h)), Image.BILINEAR)
            a = big.getchannel("A").point(lambda v, q=q: int(v * min(1, q * 3)))
            big.putalpha(a)
            xy = (xy[0] - (w - im.width) // 2, xy[1] - (h - im.height) // 2)
            im = big
        # a soft contact shadow under pieces that are cut-outs or papers
        out.alpha_composite(im, (int(xy[0]), int(xy[1])))
    return out


def scene_vox(i, t):
    base, els = VOX[i]
    span = max(.5, END(i) - B(i))
    p = max(0.0, min(1.0, (t - B(i)) / span))
    img = show_vox(DESK_LIGHT, els, t).convert("RGB")
    a = np.asarray(img, "f") * vox.light_bands((W, H), t)
    z = 1 + .06 * p
    M = np.float32([[z, 0, W * (1 - z) / 2], [0, z, H * (1 - z) / 2]])
    a = cv2.warpAffine(a, M, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
    return Image.fromarray(np.clip(a, 0, 255).astype("uint8"))

PLATES = [build_plate(i, b) for i, b in enumerate(BEATS)] if STYLE == "plates" else None
if STYLE != "plates":
    VOX = [build_vox(i, b) for i, b in enumerate(BEATS)]
    PLATES = VOX


def scene(i, t):
    if STYLE != "plates":
        return scene_vox(i, t)
    plate, pieces = PLATES[i]
    span = max(.5, END(i) - B(i))
    p = max(0.0, min(1.0, (t - B(i)) / span))
    quad = motion.camera_quad(p, (W, H), PW / PH, BEATS[i].get("camera") or "push-in", 3)
    return project(DESK, show(plate, pieces, t), quad)


XIN = .25  # a plate change takes half a second around the start of the next line


def frame_at(t):
    i = max([k for k in range(len(BEATS)) if t >= B(k) - XIN] or [0])
    if i > 0 and t < B(i) + XIN:
        tr = BEATS[i].get("transition") or "torn-lr"
        return get("transition", tr)(scene(i - 1, t), scene(i, t), (t - (B(i) - XIN)) / (2 * XIN), GRAIN)
    return scene(i, t)


# ---------- finish: grain, edge falloff, captions ----------
yy, xx = np.mgrid[:H, :W].astype("f")
VIG = (1 - .34 * (((xx / W * 2 - 1) ** 2 + (yy / H * 2 - 1) ** 2) * .5) ** 1.55)[:, :, None].astype("f")
NRNG = np.random.default_rng(5)


def finish(img):
    a = np.asarray(img, "f") * VIG + NRNG.standard_normal((H, W, 1)).astype("f") * 2.4
    return Image.fromarray(np.clip(a, 0, 255).astype("uint8"))


def caption_chunks():
    out, f = [], font("elite.ttf", 46)
    probe = ImageDraw.Draw(Image.new("L", (4, 4)))
    for i, b in enumerate(BEATS):
        words, chunks, cur = b["text"].split(), [], []
        for w in words:
            if cur and len(" ".join(cur + [w])) > 34:
                chunks.append(cur); cur = []
            cur.append(w)
        if cur:
            chunks.append(cur)
        start, dur = SPANS[i]
        weights = [sum(syllables(re.sub(r"\W", "", w)) for w in c) for c in chunks]
        t0 = start
        for c, wt in zip(chunks, weights):
            d = dur * wt / max(1, sum(weights))
            lines = wrap(" ".join(c), f, 900, probe)
            im = Image.new("RGBA", (1000, 70 + 58 * (len(lines) - 1) + 30), (0, 0, 0, 0))
            dr = ImageDraw.Draw(im)
            dr.rounded_rectangle([20, 0, 980, im.height - 1], 12, fill=(238, 228, 206, 238), outline=INK4, width=3)
            for k, ln in enumerate(lines):
                dr.text((500, 36 + k * 58), ln, font=f, fill=INK4, anchor="mm")
            out.append((t0 - .05, t0 + d + (.15 if c is chunks[-1] else 0), im))
            t0 += d
    return out


SUBS = caption_chunks()


def with_caption(img, t):
    for a, b, im in SUBS:
        if a <= t < b:
            img = img.convert("RGBA")
            img.alpha_composite(im, (40, 1672))
            return img.convert("RGB")
    return img


# ---------- sound ----------
def foley_at(name, seed=1):
    x = kit_audio.synth(name, seed).astype(np.float32)
    n = int(len(x) * E.SR / kit_audio.SR)
    return np.interp(np.linspace(0, len(x) - 1, n), np.arange(len(x)), x).astype(np.float32)


def audio():
    mix = np.zeros(int(TOTAL * E.SR) + E.SR, np.float32)
    mix[: len(VOICE)] += VOICE
    peak = float(np.abs(VOICE).max()) or 1

    def put(x, at, level):
        i = int(max(0, at) * E.SR)
        x = x / (np.abs(x).max() or 1) * peak * level
        mix[i: i + len(x)] += x[: max(0, len(mix) - i)]

    for i in range(len(BEATS)):
        if i:
            put(foley_at(BEATS[i].get("transition") and "paper-slide" or "paper-slide", i), B(i) - XIN, .2)
        for p in PLATES[i][1]:
            if p.get("sfx"):
                put(foley_at(p["sfx"], i), p["at"], .3 if p["sfx"] == "stamp-thud" else .2)
    mix = mix[: int(TOTAL * E.SR)]
    bed = np.pad(music.theme(len(mix) / E.SR, PLAN.get("mood") or "mystery"), (0, 4))[: len(mix)]
    talk = np.zeros(len(mix), np.float32)
    for start, dur in SPANS:
        talk[int(start * E.SR): int((start + dur) * E.SR)] = 1
    win = int(E.SR * .25)
    c = np.cumsum(np.concatenate([np.zeros(win // 2), talk, np.zeros(win - win // 2)]))
    talk = np.pad((c[win:] - c[:-win]) / win, (0, 4))[: len(mix)]
    mix += (bed * peak * (.12 - .07 * talk)).astype(np.float32)
    E.write_wav(os.path.join(JOB, "mix.wav"), mix / max(1, np.abs(mix).max()))


def main():
    print("PROGRESS 0.02", flush=True)
    audio()
    print("PROGRESS 0.1", flush=True)
    n = int(TOTAL * FPS)
    out = os.path.join(JOB, "final.mp4")
    ff = subprocess.Popen([E.FFMPEG, "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                           "-i", os.path.join(JOB, "mix.wav"), "-vf", "fps=30,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p",
                           "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-threads", "2", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
                           "-af", "loudnorm=I=-15:TP=-1.5,afade=t=out:st=%.2f:d=0.5" % max(0, TOTAL - .6), "-ar", "48000", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", out], stdin=subprocess.PIPE)
    sheet = Image.new("RGB", (5 * 276, 4 * 486), "white")
    picks = {int((k + .5) * n / 20): k for k in range(20)}
    fade = lambda t: max(0.0, 1 - max(0.0, t - (TOTAL - .5)) / .5)
    for k in range(n):
        t = k / FPS + 1e-6
        frame = with_caption(finish(frame_at(t)), t)
        if fade(t) < 1:
            frame = Image.blend(Image.new("RGB", frame.size, (0, 0, 0)), frame, fade(t))
        ff.stdin.write(frame.tobytes())
        if k in picks:
            q = picks[k]
            sheet.paste(frame.resize((270, 480), Image.LANCZOS), ((q % 5) * 276, (q // 5) * 486))
        if k % 15 == 0:
            print(f"PROGRESS {0.1 + 0.89 * k / n:.2f}", flush=True)
    ff.stdin.close()
    if ff.wait():
        sys.exit("ffmpeg could not write the video")
    sheet.save(os.path.join(JOB, "contact.jpg"), quality=88)
    print("PROGRESS 1", flush=True)


main()
