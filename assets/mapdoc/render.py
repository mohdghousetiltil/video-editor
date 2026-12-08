"""Draws a map documentary from a plan.   python render.py <job folder>
The folder holds plan.json (made and checked by lib/formats/mapdoc.js) and one voice file per line, 0.mp3, 1.mp3 …
Writes final.mp4, contact.jpg and prints PROGRESS lines. Layout is fixed screen slots, so pieces never collide:
title top left, date top right, map and places in the middle, cut-outs in the lower band, note or payoff at the bottom."""
import json, math, os, random, re, subprocess, sys
import numpy as np
from PIL import Image, ImageDraw
import engine as E
import art
import music

JOB = sys.argv[1]
PLAN = json.load(open(os.path.join(JOB, "plan.json"), encoding="utf-8"))
BEATS = PLAN["beats"]
FOCUS_Y = 840


# ---------- voice and timing ----------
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


def cue(beat, word, default):
    """when the word is spoken; `default` (0..1 through the line) when it is not in the line"""
    words = re.findall(r"[\w'-]+", BEATS[beat]["text"])
    start, dur = SPANS[beat]
    want = re.sub(r"[^\w'-]", "", str(word or "")).lower()
    for i, w in enumerate(words):
        if want and w.lower() == want:
            return start + dur * sum(map(syllables, words[:i])) / max(1, sum(map(syllables, words))) - .05
    return start + dur * default


def B(i):
    return SPANS[i][0] - .2


def END(i):
    return B(i + 1) if i + 1 < len(BEATS) else 1e9


# ---------- camera: fit each beat's places into the middle of the screen ----------
def shot(beat):
    pts = [(p["lon"], p["lat"]) for p in beat["places"]] + [tuple(p) for p in (beat.get("route") or [])]
    lons, lats = [p[0] for p in pts], [p[1] for p in pts]
    spread_x, spread_y = max(lons) - min(lons), (max(lats) - min(lats)) * E.SQ
    z = min(660 / max(spread_x, .1), 560 / max(spread_y, .1))
    z = min(46, max(10.5, z))
    clon, clat = (max(lons) + min(lons)) / 2, (max(lats) + min(lats)) / 2
    half = E.H / 2 / (z * E.SQ)  # keep the top and bottom of the screen on the map
    clat = clat - (E.H / 2 - FOCUS_Y) / (z * E.SQ)
    return clon, max(half - 82, min(82 - half, clat)), z


SHOTS = [shot(b) for b in BEATS]
keys = [(0, SHOTS[0][0], SHOTS[0][1], SHOTS[0][2] * .88)]
for i, (lon, lat, z) in enumerate(SHOTS):
    if i:
        keys.append((B(i) + 1.0, lon, lat, z))
    keys.append((B(i + 1) if i + 1 < len(SHOTS) else TOTAL, lon, lat, z * 1.06))
CAM = E.Camera(keys)


def window():
    """everything the camera can see, with a margin"""
    lon0 = lat0 = 1e9
    lon1 = lat1 = -1e9
    for k in range(int(TOTAL * 2) + 1):
        clon, clat, z = CAM.at(k / 2)
        dx, dy = E.W / 2 / z, E.H / 2 / (z * E.SQ)
        lon0, lon1, lat0, lat1 = min(lon0, clon - dx), max(lon1, clon + dx), min(lat0, clat - dy), max(lat1, clat + dy)
    return lon0 - 3, lon1 + 3, lat0 - 3, lat1 + 3


E.set_window(*window())

# ---------- pieces ----------
PIECES, ARROWS, PAINTS = [], [], []


def screen_(img, x, y, at, until):
    PIECES.append(dict(img=img, x=x, y=y, at=at, until=until))


def fit(img, w, h):
    s = min(1.0, w / img.width, h / img.height)
    return img if s == 1 else img.resize((int(img.width * s), int(img.height * s)), Image.LANCZOS)


def cutout(name, scale):
    fn, w, h = art.LIBRARY.get(name, art.LIBRARY["man"])
    return E.cutout(fn, w, h, scale)


def label(text, seed, width):
    words, lines = text.upper().split(), [""]
    for w in words:
        if lines[-1] and len(lines[-1]) + len(w) > 15 and len(lines) < 2:
            lines.append(w)
        else:
            lines[-1] = (lines[-1] + " " + w).strip()
    return fit(E.tag("\n".join(lines), 46, seed=seed), width, 220)


for i, beat in enumerate(BEATS):
    until = END(i)
    year = beat.get("year")
    if year:
        at = cue(i, year.get("word") or year["text"], .05)
        if i % 3 == 0:
            for k, (im, off) in enumerate(E.ransom(year["text"], 130, 40 + i)):
                screen_(im, 780 + off, 500, at + k * .08, until)
        else:
            screen_(fit(E.tag(year["text"], 112, seed=40 + i, fnt="anton"), 420, 220), 800, 500, at, until)
    figures = (beat.get("figures") or [])[:2]
    slots = [540] if len(figures) == 1 else [300, 780]
    for k, f in enumerate(figures):
        at = cue(i, f.get("word"), .2 + .35 * k)
        screen_(fit(cutout(f["art"], .85), 400, 340), slots[k], 1340, at, until)
        if f.get("label"):
            screen_(label(f["label"], 60 + i * 3 + k, 440), slots[k], 1575, at + .2, until)
    tags = (beat.get("tags") or [])[:4]
    for k, t in enumerate(tags):
        x, y = ((300, 1260), (780, 1330), (320, 1470), (760, 1540))[k] if not figures else ((250, 640), (800, 700), (260, 1100), (820, 1130))[k]
        screen_(label(t["text"], 80 + i * 5 + k, 420), x, y, cue(i, t.get("word"), .15 + .2 * k), until)
    note = beat.get("note")
    payoff = PLAN.get("payoff") if i == len(BEATS) - 1 else None
    if payoff:
        letters = E.ransom(payoff.upper(), 120, 7)
        wide = max(abs(off) for _, off in letters) * 2 + 130
        s = min(1.0, 940 / wide)
        for k, (im, off) in enumerate(letters):
            screen_(fit(im, im.width * s, im.height * s), 540 + off * s, 1730, cue(i, None, .65) + k * .06, until)
    elif note:
        screen_(fit(E.marker(note["text"], 58, i), 900, 180), 540, 1730, cue(i, note.get("word"), .55), until)
    route = beat.get("route")
    if route and len(route) > 1:
        ARROWS.append((cue(i, beat.get("route_word"), .1), until, route, max(.8, min(2.0, SPANS[i][1] * .5))))
    token = PLAN.get("token")
    if token:
        path = route if route and len(route) > 1 else [[beat["places"][0]["lon"], beat["places"][0]["lat"]]] * 2
        PIECES.append(dict(img=cutout(token, .42), path=path, at=B(i) + .1, until=until, dur=max(.8, SPANS[i][1] * .55)))
    region = beat.get("region")
    if region:
        rng = random.Random(200 + i)
        r = region["radius"]
        shape = [(region["lon"] + r * math.cos(a) * rng.uniform(.75, 1.1), region["lat"] + r * math.sin(a) * rng.uniform(.75, 1.1) / E.SQ)
                 for a in (k * math.pi / 5 for k in range(10))]
        PAINTS.append((cue(i, region.get("word"), .35), until + .3, shape))

# the places and region names are engraved into the map itself
CITIES, seen = [], []
for beat in BEATS:
    for p in beat["places"]:
        if all(abs(p["lon"] - a) > 1.2 or abs(p["lat"] - b) > .8 for a, b in seen):
            seen.append((p["lon"], p["lat"]))
            CITIES.append((p["name"], p["lon"], p["lat"], 14, -10))
LABELS, said = [], set()
for beat in BEATS:
    for r in beat.get("regions", []):
        if r["name"].lower() not in said:
            said.add(r["name"].lower())
            sea = bool(re.search(r"\b(sea|ocean|bay|gulf)\b", r["name"], re.I))
            LABELS.append((r["name"] if sea else r["name"].upper(), r["lon"], r["lat"], 50 if sea else 56, sea))


def title_card(frame, t):
    n = max([i for i in range(len(BEATS)) if t >= max(0, B(i))] or [0])
    text = PLAN["title"] if n == 0 else BEATS[n]["title"]
    words, lines = text.split(), [""]
    for w in words:
        if lines[-1] and len(lines[-1]) + len(w) > 16 and len(lines) < 2:
            lines.append(w)
        else:
            lines[-1] = (lines[-1] + " " + w).strip()
    text = "\n".join(lines)
    card = E.paper(640, 250 if len(lines) > 1 else 180, E.SHEET, random.Random(n))
    d = ImageDraw.Draw(card)
    d.rectangle([48, 44, 190, 86], fill=E.YELLOW)
    d.text((119, 65), f"FIG. {n + 1:02d}", font=E.font("elite", 32), fill=E.INK, anchor="mm")
    size = 66
    while size > 36 and max(d.textlength(l, font=E.font("caslon", size)) for l in lines) > 590:
        size -= 4
    d.multiline_text((50, 100), text[: int((t - max(0, B(n))) * 30)], font=E.font("caslon", size), fill=E.INK, spacing=4)
    E.paste(frame, card, 400, 230 if len(lines) > 1 else 195, E.slap(t - max(0, B(n))))


def render_frame(atlas, t):
    t = int(t * 15) / 15  # on twos
    cam = CAM.at(t)
    img = E.view(atlas, cam)
    for at, until, shape in PAINTS:
        if at <= t < until:
            E.paint(img, [E.screen(cam, *p) for p in shape], (t - at) / .8)
    for at, until, path, dur in ARROWS:
        if at <= t < until:
            E.ink_line(img, E.spline([E.screen(cam, *p) for p in path]), E.ease((t - at) / dur), t)
    frame = Image.fromarray(img).convert("RGBA")
    for i, p in enumerate(PIECES):
        if not (p["at"] <= t < p["until"]):
            continue
        bx, by, ang = E.boil(t, i)
        if "path" in p:
            line = E.spline(p["path"])
            q = line[int((len(line) - 1) * E.ease((t - p["at"]) / p["dur"]))]
            x, y = E.screen(cam, q[0], q[1])
            y -= 90
        else:
            x, y = p["x"], p["y"]
        E.paste(frame, p["img"], x + bx, y + by, E.slap(t - p["at"]), ang)
    title_card(frame, t)
    return frame.convert("RGB")


def audio():
    mix = np.zeros(int(TOTAL * E.SR) + E.SR, np.float32)
    mix[: len(VOICE)] += VOICE
    peak = float(np.abs(VOICE).max()) or 1

    def put(x, at, level):
        i = int(max(0, at) * E.SR)
        x = x / (np.abs(x).max() or 1) * peak * level
        mix[i: i + len(x)] += x[: max(0, len(mix) - i)]

    last = -1
    for p in sorted(PIECES, key=lambda p: p["at"]):
        if "path" not in p and p["at"] - last > .12:
            put(E.sfx("slap", int(p["at"] * 100)), p["at"], .24)
            last = p["at"]
    for i in range(1, len(BEATS)):
        put(E.sfx("whoosh", i), B(i), .15)
    for at, *_ in ARROWS:
        put(E.sfx("scribble", 5), at, .18)
    mix = mix[: int(TOTAL * E.SR)]
    bed = music.theme(len(mix) / E.SR)[: len(mix)]
    talk = np.zeros(len(mix), np.float32)
    for start, dur in SPANS:
        talk[int(start * E.SR): int((start + dur) * E.SR)] = 1
    win = int(E.SR * .25)
    c = np.cumsum(np.concatenate([np.zeros(win // 2), talk, np.zeros(win - win // 2)]))
    talk = ((c[win:] - c[:-win]) / win)[: len(mix)]
    mix += (bed * peak * (.12 - .07 * talk)).astype(np.float32)
    E.write_wav(os.path.join(JOB, "mix.wav"), mix / max(1, np.abs(mix).max()))


def main():
    print("PROGRESS 0.02", flush=True)
    atlas = E.build_atlas(LABELS, CITIES)
    audio()
    print("PROGRESS 0.15", flush=True)
    n = int(TOTAL * 15)
    out = os.path.join(JOB, "final.mp4")
    ff = subprocess.Popen([E.FFMPEG, "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{E.W}x{E.H}", "-r", "15", "-i", "-",
                           "-i", os.path.join(JOB, "mix.wav"), "-vf", "fps=30,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p",
                           "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-threads", "2", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
                           "-af", "loudnorm=I=-15:TP=-1.5", "-ar", "48000", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", out], stdin=subprocess.PIPE)
    sheet = Image.new("RGB", (5 * 276, 4 * 486), "white")
    picks = {int((k + .5) * n / 20): k for k in range(20)}
    for i in range(n):
        frame = render_frame(atlas, i / 15 + 1e-6)
        ff.stdin.write(frame.tobytes())
        if i in picks:
            k = picks[i]
            sheet.paste(frame.resize((270, 480), Image.LANCZOS), ((k % 5) * 276, (k // 5) * 486))
        if i % 30 == 0:
            print(f"PROGRESS {0.15 + 0.84 * i / n:.2f}", flush=True)
    ff.stdin.close()
    if ff.wait():
        sys.exit("ffmpeg could not write the video")
    sheet.save(os.path.join(JOB, "contact.jpg"), quality=88)
    print("PROGRESS 1", flush=True)


main()
