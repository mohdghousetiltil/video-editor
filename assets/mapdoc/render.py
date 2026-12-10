"""Draws a map documentary from a plan.   python render.py <job folder>
The folder holds plan.json (made and checked by lib/formats/mapdoc.js) and one voice file per line, 0.mp3, 1.mp3 …
Writes final.mp4, contact.jpg and prints PROGRESS lines. Layout is fixed screen slots, so pieces never collide:
title top left, date top right, map and places in the middle, cut-outs in the lower band, note or payoff at the bottom."""
import json, math, os, random, re, subprocess, sys
import numpy as np
import cv2
from PIL import Image, ImageDraw, ImageFont
import engine as E
import art
import music
import scenes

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
    for t in beat.get("terrain") or []:
        r = t["radius"] if not t.get("path") else 0
        pts += [(t["lon"] - r, t["lat"] - r / E.SQ), (t["lon"] + r, t["lat"] + r / E.SQ)] + [tuple(p) for p in (t.get("path") or [])]
    lons, lats = [p[0] for p in pts], [p[1] for p in pts]
    spread_x, spread_y = max(lons) - min(lons), (max(lats) - min(lats)) * E.SQ
    z = min(660 / max(spread_x, .1), 560 / max(spread_y, .1))
    z = min(46, max(10.5, z))
    clon, clat = (max(lons) + min(lons)) / 2, (max(lats) + min(lats)) / 2
    half = E.H / 2 / (z * E.SQ)  # keep the top and bottom of the screen on the map
    clat = clat - (E.H / 2 - FOCUS_Y) / (z * E.SQ)
    return clon, max(half - 82, min(82 - half, clat)), z


SHOTS = [shot(b) for b in BEATS]
MAP = PLAN.get("map")


def wide_shot():
    """the whole chosen map on screen: where the film opens"""
    lon0, lon1, lat0, lat1 = MAP["bbox"]
    z = min(E.W * .94 / max(lon1 - lon0, .1), E.H * .55 / max((lat1 - lat0) * E.SQ, .1))
    z = min(30, max(5, z))
    half = E.H / 2 / (z * E.SQ)
    return (lon0 + lon1) / 2, max(half - 82, min(82 - half, (lat0 + lat1) / 2)), z


def zoom_of(i):
    return BEATS[i].get("zoom") or ("in" if i == 0 else "none")


def span(i):
    return (B(i + 1) if i + 1 < len(BEATS) else TOTAL) - B(i)


TR = .5  # a push transition between the map and a close-up


def scene_windows():
    """beats that dive into a place: the map zooms in for a while, pushes through into the paper-wall scene, and pushes back out at the end"""
    out = {}
    for i, b in enumerate(BEATS):
        if not b.get("scene"):
            continue
        s = span(i)
        tmap = 3.0 if i == 0 else max(2.0, .3 * s)
        if s - tmap < 1.8:  # too short to be worth a close-up
            continue
        last = i + 1 >= len(BEATS)
        out[i] = dict(ts=B(i) + tmap, te=(TOTAL + 1 if last else END(i)), last=last)
    return out


def deep_zoom(i):
    z = SHOTS[i][2]
    return min(max(z * 1.9, 70), 150)


def build_keys():
    """start wide, then for every new place: pull out a little, fly, push in. Eased, so the same film always moves the same way."""
    first = SHOTS[0]
    wide = wide_shot() if MAP else (first[0], first[1], first[2] * .6)
    zk = []
    if MAP or zoom_of(0) == "in":
        zk = [(0, *wide), (B(0) + min(2.6, .75 * span(0)), *first)]
    else:
        zk = [(0, first[0], first[1], first[2] * .88)]
    out = list(zk)
    for i, (lon, lat, z) in enumerate(SHOTS):
        if i:
            plon, plat, pz = SHOTS[i - 1]
            tin = min(1.7, .6 * span(i))
            if zoom_of(i) == "in":  # one smooth move to the next place, no pulling back first
                out.append((B(i) + tin, lon, lat, z))
            else:
                out.append((B(i) + min(1.0, .5 * span(i)), lon, lat, z))
        if i in SC:  # keep diving until the push into the scene, then hold deep so the way back out starts from the same view
            zc = deep_zoom(i)
            out.append((SC[i]["ts"], lon, lat, zc))
            out.append((B(i + 1) if i + 1 < len(SHOTS) else TOTAL, lon, lat, zc * 1.02))
            continue
        out.append((B(i + 1) if i + 1 < len(SHOTS) else TOTAL, lon, lat, min(60, z * (1.38 if zoom_of(i) == "close" else 1.06))))
    return out


SC = scene_windows()
CAM = E.Camera(build_keys())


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
PIECES, ARROWS, PAINTS, TERRAIN = [], [], [], []


DIO = {}
TARGET, TARGET_FROM = PIECES, 0
GROUNDS = {}


def build_scene(i, sc):
    """the place stands on the paper wall; the target gets a red circle, every plan step a dashed arrow and a numbered tag"""
    D, ts = DIO[i], SC[i]["ts"]
    until = END(i)
    props, target = scenes.prop_positions(sc["kind"])
    for k, (name, x, fy, h) in enumerate(props):
        fn, w, hh = art.LIBRARY[name]
        im = E.cutout(fn, w, hh, h / hh)
        D["props"].append(dict(img=im, x=x, y=fy - im.height / 2 + 22, at=ts - .2 + .2 * k))
    tx, ty, th, tname = target
    D["target"] = target
    fn, w, hh = art.LIBRARY[tname]
    rx, ry = max(th * w / hh * .5 * .95, th * .42) + 30, th * .55
    screen_(fit(E.tag(sc["place"].upper(), 60, seed=70 + i), 600, 200), 300, 650, ts + .15, until)
    tgt = sc.get("target")
    if tgt:
        at = cue(i, tgt.get("word"), .55)
        D["ink"].append(("circle", max(at, ts + .6), (tx, ty, rx, ry)))
        screen_(fit(E.tag(tgt["text"].upper(), 46, color=E.INK, fg=E.SHEET, seed=90 + i), 520, 150), min(750, max(330, tx)), scenes.GY + 85, max(at, ts + .6) + .5, until)
    plan = sc.get("plan") or []
    for k, (p, pts) in enumerate(zip(plan, scenes.plan_arrows(sc["kind"], len(plan), target))):
        at = max(cue(i, p.get("word"), .2 + .22 * k), ts + .4 + .3 * k)
        D["ink"].append(("arrow", at, pts))
        tag = fit(E.tag(f"{k + 1}. {p['text']}", 42, seed=110 + i * 4 + k), 640, 150)
        screen_(tag, 1020 - tag.width / 2, scenes.GY + 150 + k * 85, at + .35, until)  # plan steps on the right, people on the left


def screen_(img, x, y, at, until, pin=False):
    if TARGET is not PIECES:  # inside a close-up nothing may land before the scene has arrived
        at = max(at, TARGET_FROM)
    TARGET.append(dict(img=img, x=x, y=y, at=at, until=until, pin=pin))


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


def glyph_spots(t, seed):
    """where the little drawings of a forest, range, desert or lake stand: spread over the area, back to front, the same every time"""
    rng = random.Random(seed)
    r, n = t["radius"], {"forest": 15, "mountain": 9, "desert": 12, "lake": 5}.get(t["kind"], 10)
    spots = []
    for _ in range(n * 40):
        a, d = rng.uniform(0, math.tau), math.sqrt(rng.random())
        p = (t["lon"] + r * d * math.cos(a), t["lat"] + r * d * math.sin(a) / E.SQ * .8)
        if all((p[0] - q[0]) ** 2 + ((p[1] - q[1]) * E.SQ) ** 2 > (r * (.3 if t["kind"] == "forest" else .38)) ** 2 for q in spots):
            spots.append(p)
        if len(spots) >= n:
            break
    return sorted(spots, key=lambda q: -q[1])


def blob(lon, lat, r, seed):
    rng = random.Random(seed)
    return [(lon + r * math.cos(a) * rng.uniform(.75, 1.1), lat + r * math.sin(a) * rng.uniform(.75, 1.1) / E.SQ) for a in (k * math.pi / 5 for k in range(10))]


for k, h in enumerate((MAP or {}).get("highlight") or []):
    PAINTS.append((B(0) + .5 + .25 * k, END(0) + .3 if len(BEATS) > 1 else TOTAL, blob(h["lon"], h["lat"], h["radius"], 300 + k)))

for i, beat in enumerate(BEATS):
    until = END(i)
    inside = i in SC
    DIO[i] = dict(pieces=[], props=[], ink=[]) if inside else None
    TARGET = DIO[i]["pieces"] if inside else PIECES
    TARGET_FROM = SC[i]["ts"] + .05 if inside else 0
    fig_y, name_y, note_y = (1370, 1565, 1500) if inside else (1300, 1500, 1500)
    year = beat.get("year")
    if year:
        at = cue(i, year.get("word") or year["text"], .05)
        if i % 3 == 0:
            for k, (im, off) in enumerate(E.ransom(year["text"], 130, 40 + i)):
                screen_(im, 780 + off, 500, at + k * .08, until)
        else:
            screen_(fit(E.tag(year["text"], 112, seed=40 + i, fnt="anton"), 420, 220), 800, 500, at, until)
    figures = (beat.get("figures") or [])[:2]
    slots = [190, 490]  # people always stand on the left, their name right under them
    for k, f in enumerate(figures):
        at = cue(i, f.get("word"), .2 + .35 * k)
        screen_(fit(cutout(f["art"], .85), 280, 300), slots[k], fig_y, at, until)
        pin = beat["places"][k % len(beat["places"])]  # a small copy of the same avatar stands at the place on the map
        if not inside:
            PIECES.append(dict(img=cutout(f["art"], .34), geo=(pin["lon"], pin["lat"]), dx=-100, dy=-60, at=at + .1, until=until))
        if f.get("label"):
            nm = fit(E.tag(f["label"].upper(), 38, seed=60 + i * 3 + k), 290, 110)
            screen_(nm, slots[k], name_y, at + .2, until)
    tags = (beat.get("tags") or [])[:4]
    for k, t in enumerate(tags):
        x, y = ((300, 1260), (780, 1330), (320, 1470), (760, 1540))[k] if not figures else ((250, 640), (800, 700), (260, 1100), (820, 1130))[k]
        if inside:
            x, y = ((230, 800), (860, 880), (240, 980), (850, 1010))[k]
        screen_(label(t["text"], 80 + i * 5 + k, 420), x, y, cue(i, t.get("word"), .15 + .2 * k), until)
    note = beat.get("note")
    payoff = PLAN.get("payoff") if i == len(BEATS) - 1 else None
    if payoff:
        letters = E.ransom(payoff.upper(), 120, 7)
        wide = max(abs(off) for _, off in letters) * 2 + 130
        s = min(1.0, 940 / wide)
        for k, (im, off) in enumerate(letters):
            s2 = s * (.55 if figures else 1)
            screen_(fit(im, im.width * s2, im.height * s2), (760 if figures else 540) + off * s2, note_y + (20 if figures and inside else 0), cue(i, None, .65) + k * .06, until)
    elif note:
        screen_(fit(E.marker(note["text"], 58, i), 560 if figures else 900, 180), 760 if figures else 540, note_y, cue(i, note.get("word"), .55), until)
    # pictures the planner chose for things the line names: a vehicle, weather, a document, a pointing hand...
    pslots = ((860, 1000), (860, 1220)) if not inside else ((880, 700), (900, 940))
    for k, pr in enumerate((beat.get("props") or [])[:2]):
        screen_(fit(cutout(pr["art"], .62), 280, 250), pslots[k][0], pslots[k][1], cue(i, pr.get("word"), .3 + .25 * k), until)
    route = beat.get("route")
    if route and len(route) > 1:
        ARROWS.append((cue(i, beat.get("route_word"), .1), until, route, max(.8, min(2.0, SPANS[i][1] * .5))))
    token = PLAN.get("token")
    if token:
        path = route if route and len(route) > 1 else [[beat["places"][0]["lon"], beat["places"][0]["lat"]]] * 2
        PIECES.append(dict(img=cutout(token, .42), path=path, at=B(i) + .1, until=until, dur=max(.8, SPANS[i][1] * .55)))
    for k, t in enumerate(beat.get("terrain") or []):
        spots = [] if t["kind"] == "river" else glyph_spots(t, 500 + i * 7 + k)
        TERRAIN.append(dict(at=cue(i, t.get("word"), .12 + .2 * k), until=until + .3, t=t, spots=spots, dur=max(.9, SPANS[i][1] * .45)))
    if i == 0 and beat["text"].strip().endswith("?"):  # the hook: a big paper question mark over the wide map
        screen_(E.ransom("?", 300, 5)[0][0], 540, 760, B(0) + .5, until)
    if inside:
        build_scene(i, beat["scene"])
    region = beat.get("region")
    if region:
        shape = blob(region["lon"], region["lat"], region["radius"], 200 + i)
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
    for t in beat.get("terrain") or []:
        if t.get("name"):
            c = t["path"][len(t["path"]) // 2] if t.get("path") else (t["lon"], t["lat"] + t["radius"] / E.SQ * .9)
            LABELS.append((t["name"], c[0], c[1], 44, True))
for beat in BEATS:
    for r in beat.get("regions", []):
        if r["name"].lower() not in said:
            said.add(r["name"].lower())
            sea = bool(re.search(r"\b(sea|ocean|bay|gulf)\b", r["name"], re.I))
            LABELS.append((r["name"] if sea else r["name"].upper(), r["lon"], r["lat"], 50 if sea else 56, sea))


def draw_glyph(img, kind, x, y, size, pop):
    """small engraved drawings, ink on paper like the coastline"""
    s = size * pop
    if s < 3:
        return
    I, P = E.INK, E.SHEET
    if kind == "mountain":
        pts = np.array([(x - s, y), (x - s * .15, y - s * 1.25), (x + s * .35, y - s * .7), (x + s * .62, y - s * .95), (x + s * 1.2, y)], np.int32)
        cv2.fillPoly(img, [pts], P)
        cv2.fillPoly(img, [np.array([(x - s * .15, y - s * 1.25), (x + s * .1, y - s * .2), (x + s * .35, y - s * .7)], np.int32)], I)
        for k in range(1, 4):
            cv2.line(img, (int(x + s * (.3 + k * .24)), int(y - s * (.8 - k * .2))), (int(x + s * (.2 + k * .26)), int(y)), I, 1, cv2.LINE_AA)
        cv2.polylines(img, [pts], False, I, 3, cv2.LINE_AA)
    elif kind == "forest":
        for dx, k in ((-.5, .8), (.45, .9), (0, 1.15)):
            cx, base = x + dx * s, y + (.1 if dx else 0) * s
            h = s * k
            cv2.line(img, (int(cx), int(base)), (int(cx), int(base - h * .35)), I, 3, cv2.LINE_AA)
            for j, w in enumerate((.55, .42)):
                top, bot = base - h * (.5 + j * .45), base - h * (.18 + j * .38)
                tri = np.array([(cx - w * h * .8, bot), (cx, top - h * .35), (cx + w * h * .8, bot)], np.int32)
                cv2.fillPoly(img, [tri], P)
                cv2.polylines(img, [tri], True, I, 2, cv2.LINE_AA)
    elif kind == "desert":
        for k in range(3):
            xs = np.linspace(x - s * 1.1, x + s * 1.1, 14)
            ys = y + k * s * .38 - np.sin(np.linspace(0, math.pi, 14)) * s * (.55 - k * .1)
            cv2.polylines(img, [np.stack([xs, ys], 1).astype(np.int32)], False, I, 2, cv2.LINE_AA)
        for dx, dy in ((-.8, .9), (.2, 1.2), (.9, .8), (-.2, .1)):
            cv2.circle(img, (int(x + dx * s), int(y + dy * s)), 2, I, -1, cv2.LINE_AA)
    elif kind == "lake":
        cv2.ellipse(img, (int(x), int(y)), (int(s * 1.5), int(s * .8)), 0, 0, 360, P, -1, cv2.LINE_AA)
        cv2.ellipse(img, (int(x), int(y)), (int(s * 1.5), int(s * .8)), 0, 0, 360, I, 3, cv2.LINE_AA)
        for k in (-.3, .15):
            cv2.line(img, (int(x - s * .8), int(y + k * s)), (int(x + s * .8), int(y + k * s)), I, 1, cv2.LINE_AA)


def draw_terrain(img, cam, t_now):
    for T in TERRAIN:
        if not (T["at"] <= t_now < T["until"]):
            continue
        t, age = T["t"], t_now - T["at"]
        if t["kind"] == "river":
            line = E.spline([E.screen(cam, *p) for p in t["path"]])
            prog = E.ease(age / T["dur"])
            for off in (-7, 7):
                E.ink_line(img, [(p[0], p[1] + off) for p in line], prog, t_now, width=3, head=False)
            continue
        size = max(16, min(84, t["radius"] * cam[2] * .27))
        n = len(T["spots"])
        for k, (lon, lat) in enumerate(T["spots"]):
            pop = E.ease((age - k * min(.07, 1.1 / max(1, n))) / .28)
            if pop > 0:
                x, y = E.screen(cam, lon, lat)
                if -80 < x < E.W + 80 and -80 < y < E.H + 80:
                    draw_glyph(img, t["kind"], x, y, size * (.85 + .3 * ((k * 37) % 7) / 7), pop)


def subtitle_chunks():
    """the narration as short two-line captions, each shown while its words are spoken. Italic serif, ink with a paper outline."""
    out = []
    f = None  # captions use Courier Bold (a system font, not shipped with the project); Special Elite is the fallback
    for path in ("C:/Windows/Fonts/courbd.ttf", os.path.join(E.HERE, "fonts", "courbd.ttf"), "/usr/share/fonts/truetype/liberation/LiberationMono-Bold.ttf"):
        if os.path.exists(path):
            f = ImageFont.truetype(path, 44)
            break
    f = f or E.font("elite", 42)
    probe = ImageDraw.Draw(Image.new("L", (4, 4)))
    for i, b in enumerate(BEATS):
        words = b["text"].split()
        chunks, cur = [], []
        for w in words:
            if cur and len(" ".join(cur + [w])) > 40:
                chunks.append(cur)
                cur = []
            cur.append(w)
        if cur:
            chunks.append(cur)
        start, dur = SPANS[i]
        weights = [sum(syllables(re.sub(r"\W", "", w)) for w in c) for c in chunks]
        t0 = start
        for c, wt in zip(chunks, weights):
            d = dur * wt / max(1, sum(weights))
            text = " ".join(c)
            if len(text) > 22:  # two balanced lines
                cut = min(range(1, len(c)), key=lambda k: abs(len(" ".join(c[:k])) - len(" ".join(c[k:])))) if len(c) > 1 else 0
                lines = [" ".join(c[:cut]), " ".join(c[cut:])] if cut else [text]
            else:
                lines = [text]
            im = Image.new("RGBA", (1000, 130), (0, 0, 0, 0))
            dr = ImageDraw.Draw(im)
            h = 118 if len(lines) > 1 else 72
            y0 = 65 - h // 2
            dr.rounded_rectangle([20, y0, 980, y0 + h], 14, fill=E.SHEET + (232,), outline=E.INK + (255,), width=3)
            for k, l in enumerate(lines):
                dr.text((500, 34 + k * 62 if len(lines) > 1 else 65), l, font=f, fill=E.INK, anchor="mm")
            out.append((t0 - .05, t0 + d + (.15 if c is chunks[-1] else 0), im))
            t0 += d
    return out


SUBS = subtitle_chunks()


def subtitle(frame, t):
    for a, b, im in SUBS:
        if a <= t < b:
            frame.alpha_composite(im, (40, 1625))
            return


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


def dio_frame(i, t):
    """one frame of a close-up: props slap onto the wall, red and black ink is drawn on, tags land, the camera creeps toward the target"""
    D, s = DIO[i], SC[i]
    kind = BEATS[i]["scene"]["kind"]
    if kind not in GROUNDS:
        GROUNDS[kind] = scenes.ground(kind)
    frame = Image.fromarray(GROUNDS[kind]).convert("RGBA")
    for k, p in enumerate(D["props"]):
        if t >= p["at"]:
            bx, by, ang = E.boil(t, 900 + i * 10 + k)
            E.paste(frame, p["img"], p["x"] + bx, p["y"] + by, E.slap(t - p["at"]), ang)
    arr = np.array(frame.convert("RGB"))
    for what, at, a in D["ink"]:
        if t >= at:
            scenes.red_circle(arr, *a, (t - at) / .9, t) if what == "circle" else scenes.dashed_arrow(arr, a, E.ease((t - at) / 1.1), t)
    frame = Image.fromarray(arr).convert("RGBA")
    for k, p in enumerate(D["pieces"]):
        if p["at"] <= t < p["until"] and not p["pin"]:
            bx, by, ang = E.boil(t, 700 + k)
            E.paste(frame, p["img"], p["x"] + bx, p["y"] + by, E.slap(t - p["at"]), ang)
    out = np.array(frame.convert("RGB"))
    u = E.ease((t - s["ts"]) / max(1, min(s["te"], TOTAL) - s["ts"]))
    z = 1 + .045 * u
    cx, cy = E.W / 2 + (D["target"][0] - E.W / 2) * .3, E.H * .45
    M = np.float32([[z, 0, cx * (1 - z) + 4 * math.sin(t * .9)], [0, z, cy * (1 - z) + 3 * math.cos(t * 1.1)]])
    out = cv2.warpAffine(out, M, (E.W, E.H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
    pinned = [p for p in D["pieces"] if p["pin"] and p["at"] <= t < p["until"]]
    if pinned:
        frame = Image.fromarray(out).convert("RGBA")
        for k, p in enumerate(pinned):
            E.paste(frame, p["img"], p["x"], p["y"], E.slap(t - p["at"]))
        out = np.array(frame.convert("RGB"))
    return out


def zoomed(img, s, cx, cy, blur):
    M = np.float32([[s, 0, cx * (1 - s)], [0, s, cy * (1 - s)]])
    out = cv2.warpAffine(img, M, (E.W, E.H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
    if blur > 1:
        k = int(blur) // 2 * 2 + 1
        out = cv2.GaussianBlur(out, (k, k), 0)
    return out


def mix(a, b, k):
    return (a.astype(np.float32) * (1 - k) + b.astype(np.float32) * k).astype(np.uint8)


def render_frame(atlas, t):
    t = int(t * 15) / 15  # on twos
    i = next((i for i, s in SC.items() if s["ts"] - TR <= t < s["te"]), None)
    if i is None:
        frame = map_frame(atlas, t)
    else:
        s = SC[i]
        if t < s["ts"]:  # push in: the map rushes past, the scene settles
            a = E.ease((t - (s["ts"] - TR)) / TR)
            m = np.array(map_frame(atlas, t).convert("RGB"))
            arr = mix(zoomed(m, 1 + 2.4 * a, E.W / 2, FOCUS_Y, 3 + 16 * a), zoomed(dio_frame(i, t), .62 + .38 * a, E.W / 2, E.H / 2, 12 * (1 - a)), a)
        elif t >= s["te"] - TR and not s["last"]:  # push out: the scene rushes past, the map settles
            a = E.ease((t - (s["te"] - TR)) / TR)
            m = np.array(map_frame(atlas, t).convert("RGB"))
            arr = mix(zoomed(dio_frame(i, t), 1 + 1.6 * a, E.W / 2, E.H / 2, 3 + 16 * a), zoomed(m, .62 + .38 * a, E.W / 2, E.H / 2, 12 * (1 - a)), a)
        else:
            arr = dio_frame(i, t)
        frame = Image.fromarray(arr).convert("RGBA")
    title_card(frame, t)
    subtitle(frame, t)
    return frame.convert("RGB")


def map_frame(atlas, t):
    cam = CAM.at(t)
    img = E.view(atlas, cam)
    for at, until, shape in PAINTS:
        if at <= t < until:
            E.paint(img, [E.screen(cam, *p) for p in shape], (t - at) / .8)
    draw_terrain(img, cam, t)
    for at, until, path, dur in ARROWS:
        if at <= t < until:
            E.ink_line(img, E.spline([E.screen(cam, *p) for p in path]), E.ease((t - at) / dur), t)
    frame = Image.fromarray(img).convert("RGBA")
    for i, p in enumerate(PIECES):
        if not (p["at"] <= t < p["until"]):
            continue
        bx, by, ang = E.boil(t, i)
        if "geo" in p:
            x, y = E.screen(cam, *p["geo"])
            x, y = x + p["dx"], y + p["dy"]
        elif "path" in p:
            line = E.spline(p["path"])
            q = line[int((len(line) - 1) * E.ease((t - p["at"]) / p["dur"]))]
            x, y = E.screen(cam, q[0], q[1])
            y -= 90
        else:
            x, y = p["x"], p["y"]
        E.paste(frame, p["img"], x + bx, y + by, E.slap(t - p["at"]), ang)
    return frame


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
        if "path" not in p and "geo" not in p and p["at"] - last > .12:
            put(E.sfx("slap", int(p["at"] * 100)), p["at"], .24)
            last = p["at"]
    for d in DIO.values():  # close-ups: props and tags land with a slap too
        last = -1
        for p in sorted((d or {}).get("props", []) + (d or {}).get("pieces", []), key=lambda p: p["at"]):
            if p["at"] - last > .12:
                put(E.sfx("slap", int(p["at"] * 100)), p["at"], .22)
                last = p["at"]
    for i in range(1, len(BEATS)):
        put(E.sfx("whoosh", i), B(i), .15)
    for i, s in SC.items():
        put(E.sfx("whoosh", 40 + i), s["ts"] - TR, .2)
        if not s["last"]:
            put(E.sfx("whoosh", 60 + i), s["te"] - TR, .2)
    for at, *_ in ARROWS:
        put(E.sfx("scribble", 5), at, .18)
    mix = mix[: int(TOTAL * E.SR)]
    bed = np.pad(music.theme(len(mix) / E.SR, PLAN.get("mood") or "epic"), (0, 4))[: len(mix)]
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
