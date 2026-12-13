"""Draws an archive documentary from a plan.   python render.py <job folder>
The folder holds plan.json (made and checked by lib/formats/archive.js) and one voice file per line, 0.mp3, 1.mp3 ...
Writes mix.wav, final.mp4, contact.jpg and prints PROGRESS lines. Every beat is one paper plate on a desk: the camera
moves over it, pieces (date, headline, drawing, label, stamp) land on the spoken words, and plates change with a kit
transition. All pieces come from the archive kit in this folder; nothing is downloaded and no video model is used."""
import json, math, os, random, re, subprocess, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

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
PLATES = [build_plate(i, b) for i, b in enumerate(BEATS)]


def scene(i, t):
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
