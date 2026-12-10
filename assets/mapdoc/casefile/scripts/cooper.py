"""The Man Who Jumped - D.B. Cooper demo for the V2 'case file' look."""
import math
import numpy as np, cv2
import lib2 as L
from lib2 import W, H, FPS, cue, ease, ease_out, ease_in, clamp, spring, slap, place, ink, highlighter, text_sprite
import props as P
import wall as WL
import collage as C

SFX = []                      # (name, frame, volume)
def sfx(name, f, vol=1.0): SFX.append((name, int(f), vol))

END = int(round((34.88 + 1.45) * FPS))          # hold after the last word
# cut points (whip pans) - a few frames before each scene's first word
CUTS = [0, L.line_start(2) - 5, L.line_start(3) - 5, L.line_start(4) - 5, L.line_start(5) - 5, L.line_start(6) - 5, END]
WHIP = 12

# ------------------------------------------------------------------ cached sprites
S = {}
def build():
    S["jet_g"] = C.cutout(P.jet(gear=True), seed=1); S["jet"] = C.cutout(P.jet(), seed=2)
    S["jet_st"] = [C.cutout(P.jet(stairs=k / 8), seed=3) for k in range(9)]
    tw_, S["beacon"] = P.tower(day=True); S["tower"] = C.cutout(tw_, seed=4)
    S["bg"] = WL.wall(0, lit=(150, 150, 154), shadow=(116, 118, 124)).astype(np.float32)
    S["cash"] = C.cutout(P.cash_bundle(), seed=5, keep=(196, 160, 70)); S["pack"] = C.cutout(P.chute_pack(), seed=6)
    S["note"] = C.cutout(P.note(), seed=7, ht=False); S["case"] = C.cutout(P.briefcase(), seed=8)
    S["man"] = C.cutout(P.man(True), seed=9, edge=5); S["man_chute"] = C.cutout(P.man(False), seed=10, edge=5)
    S["canopy"] = C.cutout(P.canopy(), seed=11)
    S["clouds"] = [C.cutout(P.cloud(seed=k, tone=(70 + k * 3, 76 + k * 3, 90 + k * 3)), seed=20 + k, pitch=7) for k in range(5)]
    S["pin"] = P.pushpin(); S["tapes"] = [P.tape(seed=k) for k in range(6)]
    S["pol_sketch"] = P.polaroid(P.suspect_sketch(), "DAN COOPER", w=420)
    S["pol_jet"] = P.polaroid(P.photo_of(P.jet(), scale=0.44), "FLIGHT 305", w=360, label_size=28)
    S["pol_chute"] = P.polaroid(P.photo_of(P.canopy(), scale=0.8, bg=(150, 156, 164)), "4 PARACHUTES", w=360, label_size=28)
    S["pol_map"] = P.polaroid(P.river_map(), "TENA BAR", w=360, label_size=28)
    S["pol_bills"] = P.polaroid(P.sand_bills(), "$5,800", w=360, label_size=28)
    S["tag_hij"] = P.black_tag("HIJACKER", 30)
    S["tag_pdx"] = C.yellow_tag("PORTLAND, OREGON", 30)
    S["tag_sea"] = C.yellow_tag("SEATTLE", 30)
    S["tag_note"] = C.yellow_tag("THE NOTE", 30)
    S["tag_wa"] = C.yellow_tag("SOMEWHERE OVER WASHINGTON", 30)
    S["tag_305"] = P.black_tag("NORTHWEST ORIENT FLIGHT 305", 26)
    S["tag_river"] = C.yellow_tag("COLUMBIA RIVER, 1980", 30)
    S["tag_chutes"] = C.yellow_tag("+ 4 PARACHUTES", 30)
    S["tag_missing"] = C.yellow_tag("STILL MISSING", 30)
    S["ground"] = ground_strip()
    S["ground_day"] = ground_strip(day=True)


def ground_strip(day=False):
    h = 280
    g = np.zeros((h, W + 400, 4), np.float32)
    col = np.linspace(0.46, 0.34, h)[:, None] if day else np.linspace(0.22, 0.12, h)[:, None]
    g[..., 0] = col * 0.62; g[..., 1] = col * 0.72; g[..., 2] = col * 1.0; g[..., 3] = 1
    g[:3, :, :3] = 0.42                      # bright edge where the strip meets the wall
    for x in range(0, W + 400, 140):          # dashed centre line
        g[118:124, x:x + 70, :3] = (0.78, 0.74, 0.5)
    # printed look: a halftone dot screen over the strip
    lum = g[..., :3].mean(2)
    g[..., :3] *= (0.8 + 0.2 * C.halftone(np.clip(lum * 1.6, 0, 1), pitch=6, mix=0.5))[..., None]
    for x in range(30, W + 400, 110):         # runway edge lights (unlit by day)
        cv2.circle(g, (x, 26), 5, (0.82, 0.8, 0.72, 1.0) if day else (1.0, 0.86, 0.45, 1.0), -1, cv2.LINE_AA)
    return g


def lit_wall(g, lit, shadow):
    lit = np.array(lit, np.float32); sh = np.array(shadow, np.float32)
    col = sh[None, None] + (lit - sh)[None, None] * g[..., None]
    col *= (1 + 0.012 * WL.MOTTLE)[..., None]
    col += (2.5 * WL.TOOTH + 1.2 * WL.FIBRE)[..., None]
    col *= WL.VIG[..., None]
    return col.astype(np.float32)


def typed(text, name, size, n, color=L.INK, wght=None, tracking=0):
    key = (text[:max(0, n)], name, size, color, wght, tracking)
    if key not in S: S[key] = text_sprite(text[:max(1, n)], name, size, color, wght, tracking=tracking) if n > 0 else None
    return S[key]


def put_text(fr, text, name, size, x, y, n=None, color=L.INK, wght=None, scale=1.0, rot=0, anchor=(0.5, 0.5), shadow=0.18, tracking=0):
    n = len(text) if n is None else n
    if n <= 0: return None
    # anchor the FULL text so typing grows from the left in place
    full = typed(text, name, size, len(text), color, wght, tracking)
    part = typed(text, name, size, n, color, wght, tracking)
    fw, fh = full.shape[1], full.shape[0]
    x0 = x - anchor[0] * fw * scale; y0 = y - anchor[1] * fh * scale
    place(fr, part, x0, y0, scale, rot, anchor=(0, 0), shadow=shadow, sh_off=(4, 6), sh_blur=4)
    return (x0, y0, fw * scale, fh * scale)


def pop(fr, spr, x, y, t, scale=1.0, rot=0.0, kind="slap", **kw):
    if t < 0: return
    k = slap(t) if kind == "slap" else spring(t)
    place(fr, spr, x, y, scale * k, rot, **kw)


def drop_in(t, dur=8):
    """Piece slides down 60 px while landing."""
    return -60 * (1 - ease_out(t / dur)) if t >= 0 else -60


# ================================================================== scene 1: the date and the runway at night
TOWER = (1580, 836)          # base of the control tower on the runway strip


def beacon_beam(f):
    """A rotating airport beacon: a soft wedge of light sweeping across the wall from the tower top."""
    bx, by = TOWER[0] - 150 + S["beacon"][0], TOWER[1] - 560 + S["beacon"][1]
    th = math.radians(198 + 20 * math.sin(f / FPS * 1.25))
    half = math.radians(7.5)
    m = np.zeros((H // 8, W // 8), np.float32)
    pts = np.array([(bx, by), (bx + math.cos(th - half) * 2600, by + math.sin(th - half) * 2600),
                    (bx + math.cos(th + half) * 2600, by + math.sin(th + half) * 2600)], np.float32) / 8
    cv2.fillConvexPoly(m, pts.astype(np.int32), 1.0, cv2.LINE_AA)
    m = cv2.GaussianBlur(m, (0, 0), 3.5)
    yy, xx = np.mgrid[0:H // 8, 0:W // 8].astype(np.float32)
    d = np.hypot(xx - bx / 8, yy - by / 8)
    m *= np.clip(1.15 - d / 240, 0.25, 1)                     # fades with distance
    m += np.exp(-(d / 7) ** 2) * 0.9                          # glow at the lamp
    return cv2.resize(m, (W, H), interpolation=cv2.INTER_CUBIC), (bx, by)


def scene1(f):
    """2:50 p.m. in Portland: afternoon daylight on the grey wall."""
    t = f / FPS
    fr = WL.wall(t).astype(np.float32)
    # date: "November 24th" typed, highlighter, then "1971"
    t0 = 4
    n = int((f - t0) / 1.6) + 1 if f >= t0 else 0
    box = put_text(fr, "November 24th", "serif", 70, 760, 300, n=min(n, 13), wght=700)
    if box and f >= t0 + 24:
        p = (f - t0 - 24) / 8
        highlighter(fr, box[0] - 6, box[1] + 18, box[2] + 12, box[3] - 22, p)
        put_text(fr, "November 24th", "serif", 70, 760, 300, wght=700, shadow=0)
    ty = t0 + 30
    if f >= ty:
        C.ransom(fr, "1971", 760, 470, 150, f, ty, seed=2, every=3)
    # runway strip and the control tower (the beacon lamp blinks with the sweep)
    gx = -((f * 3) % 140)
    place(fr, S["ground_day"], gx, 812, anchor=(0, 0), shadow=0)
    place(fr, S["tower"], TOWER[0], TOWER[1] + 13, 1.0, anchor=(0.5, 1.0), shadow=0.3, sh_off=(14, 0), sh_blur=14)
    # the jet taxis in on "boards"
    tb = cue(1, "boards") - 10
    if f >= tb:
        p = ease_out((f - tb) / 26)
        x = -520 + (880 - -520) * p + max(0, f - tb - 26) * 1.2
        place(fr, S["jet_g"], x, 735, 0.95, shadow=0.3, sh_off=(0, 40), sh_blur=16)
    tp = cue(1, "portland") - 2
    if f >= tp:
        pop(fr, S["tag_pdx"], 900, 905, f - tp, rot=-4, kind="spring")
    return fr


# ================================================================== scene 2: the note, the briefcase
def scene2(f):
    fr = WL.wall(f / FPS).astype(np.float32)
    th = cue(2, "hands") - 4
    if f >= th:
        t = f - th
        sy = clamp(t / 7) ; sy = 0.15 + 0.85 * ease_out(sy)
        k = slap(t)
        place(fr, np.ascontiguousarray(cv2.resize(S["note"], (460, max(2, int(300 * sy))))), 760, 520 + drop_in(t), 1.35 * k, -4, shadow=0.4, sh_off=(14, 20), sh_blur=14)
    tn = cue(2, "note") - 2
    if f >= tn: pop(fr, S["tag_note"], 520, 760, f - tn, rot=-6, kind="spring")
    tb = cue(2, "bomb") - 10
    if f >= tb:
        pop(fr, S["case"], 1420, 560 + drop_in(f - tb), f - tb, scale=1.0, rot=5, shadow=0.45, sh_off=(16, 22), sh_blur=16)
    tw = cue(2, "bomb") - 2
    if f >= tw:
        put_text(fr, "A BOMB", "serif", 120, 1420, 300, n=min(6, int((f - tw) / 2) + 1), wght=800)
        C.marker(fr, C.ellipse_pts(1420, 560, 230, 165, seed=4), (f - tw - 6) / 12, f, weight=8, key="bomb")
        C.marker(fr, C.arrow_strokes(L.spline([(1060, 470), (1150, 420), (1220, 470)])), (f - tw) / 8, f, weight=6, key="arw", color=C.INK)
    return fr


# ================================================================== scene 3: the ransom
def scene3(f):
    fr = WL.wall(f / FPS + 3).astype(np.float32)
    td = cue(3, "demand") - 8
    if f >= td: put_text(fr, "His demand:", "serif_i", 64, 960, 150, n=int((f - td) / 1.5) + 1, wght=500)
    t0, t1 = cue(3, "two") - 2, cue(3, "dollars") + 10
    if f >= t0:
        C.ransom(fr, "$200,000", 760, 340, 150, f, t0, seed=4, every=3)
        # bundles pile up as the number lands
        for k in range(10):
            tk = t0 + k * 3
            if f >= tk:
                x = 470 + (k % 5) * 150 + (k // 5) * 40; y = 760 - (k // 5) * 56
                pop(fr, S["cash"], x, y + drop_in(f - tk, 6), f - tk, scale=0.82, rot=(k * 7 % 11) - 5, shadow=0.35, sh_off=(8, 12), sh_blur=8)
    # four parachutes
    t4 = cue(3, "four") - 2
    for k in range(4):
        tk = t4 + k * 4
        if f >= tk:
            pop(fr, S["pack"], 1330 + k * 150, 600 + (k % 2) * 30 + drop_in(f - tk, 6), f - tk, scale=0.78, rot=(-6, 4, -2, 7)[k], shadow=0.4, sh_off=(10, 14), sh_blur=10)
    tp = cue(3, "parachutes") + 2
    if f >= tp: pop(fr, S["tag_chutes"], 1560, 820, f - tp, rot=-3, kind="spring")
    return fr


# ================================================================== scene 4: Seattle, take-off, into the storm
def storm_layers(fr, f, dark, rain, cloud_speed=1.5, top=True):
    # clouds drifting
    if top:
        for k, cl in enumerate(S["clouds"]):
            x = (k * 470 - f * cloud_speed * (0.6 + k * 0.15)) % (W + 700) - 350
            place(fr, cl, x, 80 + (k % 3) * 60, 1.1 + (k % 2) * 0.3, shadow=0.25, sh_off=(0, 20), sh_blur=20)
    # rain streaks
    if rain > 0:
        r = np.random.default_rng(f)
        n = int(220 * rain)
        xs = r.uniform(-200, W, n); ys = r.uniform(-50, H, n); ln = r.uniform(30, 70, n)
        m = np.zeros((H, W), np.float32)
        for x, y, l in zip(xs, ys, ln):
            cv2.line(m, (int(x), int(y)), (int(x + l * 0.35), int(y + l)), 1.0, 1, cv2.LINE_AA)
        fr[:] = fr * (1 - 0.35 * m[..., None]) + 215 * 0.35 * m[..., None]


def lightning(fr, f, at, x0=1300, seed=2):
    t = f - at
    if t < 0 or t > 9: return
    a = [1.0, 0.3, 0.9, 0.5, 0.25, 0.15, 0.1, 0.05, 0.02, 0][t]
    fr += 70 * a
    if t < 5:
        r = np.random.default_rng(seed)
        pts = [(x0, 0)]
        for k in range(10): pts.append((pts[-1][0] + r.uniform(-60, 60), pts[-1][1] + r.uniform(40, 70)))
        m = np.zeros((H, W), np.float32)
        cv2.polylines(m, [np.array(pts, np.int32)], False, 1.0, 5, cv2.LINE_AA)
        glow = cv2.GaussianBlur(m, (0, 0), 12) * 3
        mm = np.clip(m + glow, 0, 1) * a
        fr[:] = fr * (1 - mm[..., None]) + 250 * mm[..., None]


def scene4(f):
    g = np.full((H, W), 0.15, np.float32)
    fr = lit_wall(g + 0.18 * WL.beam(f / FPS, angle=-28), (150, 154, 162), (64, 70, 84))
    ts, tt = cue(4, "seattle") - 4, cue(4, "takes") - 4
    # ground strip scrolls away once the jet leaves
    gy = 812 + max(0, f - tt) * 7
    place(fr, S["ground"], -((f * 3) % 140), gy, anchor=(0, 0), shadow=0)
    # the jet waits, then takes off and climbs out to the right
    if f < tt:
        place(fr, S["jet_g"], 760, 735, 0.95, shadow=0.3, sh_off=(0, 40), sh_blur=16)
    else:
        p = ease((f - tt) / 74)
        x = 760 + p * 740; y = 735 - p * 405
        place(fr, S["jet"], x, y, 0.95, rot=-14 * clamp((f - tt) / 12) + 8 * clamp((f - tt - 50) / 24), shadow=0.3, sh_off=(0, 40), sh_blur=18)
    if f >= ts: pop(fr, S["tag_sea"], 380, gy + 88, f - ts, rot=-5, kind="spring")
    if f >= tt + 4:
        # dashed flight path trailing behind the climbing jet
        p = ease((f - tt) / 74)
        ex, ey = 760 + p * 740 - 300, 735 - p * 405 + 95
        if ex > 640:
            pts = L.spline([(560, 790), (ex * 0.55 + 560 * 0.45, (ey + 790) / 2 + 30), (ex, ey)])
            C.marker(fr, C.arrow_strokes(pts, head=24), 1.0, f, weight=5, key="climb", color=C.INK, dashed=True)
    # "he gets both": a bundle and a pack slap down by the door
    tb = cue(4, "gets") - 2
    for k, nm in enumerate(["cash", "pack"]):
        tk = tb + k * 5
        if tk <= f < tt + 6:
            pop(fr, S[nm], 1280 + k * 170, 900 + drop_in(f - tk, 6), f - tk, scale=0.5, rot=(-6, 5)[k], shadow=0.4)
    # the storm builds
    ti = cue(4, "into") - 4
    rain = clamp((f - ti) / 15) if f >= ti else 0.15
    storm_layers(fr, f, 0, rain, top=f >= ti - 30)
    lightning(fr, f, cue(4, "storm") + 2, 1380)
    return fr


# ================================================================== scene 5: the jump
def scene5(f):
    g = np.full((H, W), 0.12, np.float32)
    fr = lit_wall(g + 0.15 * WL.beam(f / FPS + 2, angle=-28), (140, 145, 154), (56, 62, 76))
    s0 = CUTS[4]
    # clouds rush past (we fly right)
    for k, cl in enumerate(S["clouds"]):
        x = (k * 520 - (f - s0) * (9 + k * 2)) % (W + 900) - 450
        place(fr, cl, x, 820 + (k % 3) * 70, 1.3, shadow=0.2, sh_off=(0, 20), sh_blur=20)
    tl, tj = cue(5, "lowers") - 4, cue(5, "jumps") - 2
    st = clamp((f - tl) / 22) if f >= tl else 0
    jx = 930 + max(0, f - tj - 4) * 16; jy = 470 + math.sin(f / 9) * 6
    k = int(round(st * 8))
    place(fr, S["jet_st"][k], jx, jy, 1.25, shadow=0.25, sh_off=(0, 50), sh_blur=22)
    # stair tip, in screen space (sprite coords 176,286 at full deploy)
    sc = 1.25
    hx, hy = jx + (236 - 450) * sc, jy + (182 - 150) * sc
    ang = math.radians(8 + 52 * st)
    tipx, tipy = hx - math.cos(ang) * 120 * sc, hy + math.sin(ang) * 120 * sc
    if f < tj:
        pass
    else:
        t = f - tj
        # free fall drifting back (the plane flies on), then the canopy opens
        fx = tipx - 40 - t * 6 if t < 18 else (tipx - 40 - 18 * 6) - (t - 18) * 2.5
        if not hasattr(scene5, "tip"): scene5.tip = (tipx, tipy)
        x0, y0 = scene5.tip if f > tj else (tipx, tipy)
        FF = 9
        fx = x0 - 30 - min(t, FF) * 7 - max(0, t - FF) * 2.0
        fy = y0 + 20 + (min(t, FF) ** 2) * 1.8 + max(0, t - FF) * 2.6
        if t < FF:
            place(fr, S["man"], fx, fy, 1.3, rot=t * 12, shadow=0.0)
        else:
            k2 = spring(t - FF, 8)
            place(fr, S["canopy"], fx, fy - 150 * k2, 0.95 * k2, rot=math.sin(t / 7) * 5, shadow=0.0)
            place(fr, S["man_chute"], fx, fy, 1.15, rot=math.sin(t / 7) * 5, shadow=0.0)
    if f < tj: scene5.tip = (tipx, tipy)
    if f >= tj:
        x0, y0 = scene5.tip
        C.marker(fr, C.arrow_strokes(L.spline([(x0 - 10, y0 + 30), (x0 - 70, y0 + 150), (x0 - 120, y0 + 260)])), (f - tj) / 10, f, weight=5, key="fall", color=C.INK, dashed=True)
    tw = cue(5, "somewhere") - 2
    if f >= tw: pop(fr, S["tag_wa"], 960, 900, f - tw, rot=-3, kind="spring")
    lightning(fr, f, tj + 4, 1600, seed=5)
    return fr


# ================================================================== scene 6: the evidence board
BOARD = {  # world positions (the board is laid out at 1920x1080 for zoom 1)
    "sketch": (960, 510, 1.0, -2), "jet": (330, 270, 1.0, -4), "chute": (330, 800, 1.0, 3),
    "map": (1590, 270, 1.0, 3), "bills": (1590, 800, 1.0, -3)}
PINS = {k: (v[0] + (-8 if k != "sketch" else 0), v[1] - (230 if k == "sketch" else 200)) for k, v in BOARD.items()}


def board_cam(f):
    keys = [(CUTS[5], (960, 540, 1.0)), (L.line_start(7) - 4, (960, 540, 1.04)), (L.line_start(7) + 14, (1500, 760, 1.55)),
            (L.line_start(8) - 4, (1530, 770, 1.62)), (L.line_start(8) + 12, (960, 600, 1.0)), (L.line_start(9) - 4, (960, 600, 1.03)),
            (L.line_start(9) + 16, (960, 470, 1.55)), (END, (960, 470, 1.66))]
    for (f0, a), (f1, b) in zip(keys, keys[1:]):
        if f0 <= f <= f1:
            p = ease((f - f0) / max(1, f1 - f0))
            z = math.exp(math.log(a[2]) + (math.log(b[2]) - math.log(a[2])) * p)
            return (a[0] + (b[0] - a[0]) * p, a[1] + (b[1] - a[1]) * p, z)
    return keys[-1][1] if f > keys[-1][0] else keys[0][1]


def scene6(f):
    fr = WL.wall(f / FPS + 5, lit=(214, 212, 210), shadow=(170, 172, 176)).astype(np.float32)
    cx, cy, z = board_cam(f)
    def SC(wx, wy): return ((wx - cx) * z + W / 2, (wy - cy) * z + H / 2)
    s0 = CUTS[5]
    order = ["sketch", "jet", "map", "chute", "bills"]
    starts = {"sketch": s0 - 3, "jet": s0 + 14, "map": s0 + 18, "chute": s0 + 22, "bills": s0 + 26}
    # strings first (under the photos)
    ts = s0 + 30
    if f >= ts:
        for k, other in enumerate(["jet", "map", "chute", "bills"]):
            p = clamp((f - ts - k * 4) / 12)
            if p <= 0: continue
            a = PINS["sketch"]; b = PINS[other]
            pts = np.array([SC(*q) for q in P.string_pts(a, b, sag=24)])
            n = max(2, int(len(pts) * p))
            for wdt, col, off in [(int(5 * z) + 1, (120, 20, 26), 0), (max(1, int(2 * z)), (200, 60, 64), -1)]:
                cv2.polylines(fr, [np.round(pts[:n] * 4 + [0, off * 4]).astype(np.int32)], False, col, wdt, cv2.LINE_AA, shift=2)
        # outer frame of string, like the reference
        loop = [PINS["jet"], PINS["map"], (PINS["bills"][0], PINS["bills"][1]), (PINS["chute"][0], PINS["chute"][1]), PINS["jet"]]
        for k in range(4):
            p = clamp((f - ts - 16 - k * 4) / 12)
            if p <= 0: continue
            pts = np.array([SC(*q) for q in P.string_pts(loop[k], loop[k + 1], sag=10)])
            n = max(2, int(len(pts) * p))
            cv2.polylines(fr, [np.round(pts[:n] * 4).astype(np.int32)], False, (120, 20, 26), int(4 * z) + 1, cv2.LINE_AA, shift=2)
    spr = {"sketch": S["pol_sketch"], "jet": S["pol_jet"], "chute": S["pol_chute"], "map": S["pol_map"], "bills": S["pol_bills"]}
    for k in order:
        t = f - starts[k]
        if t < 0: continue
        wx, wy, sc, rot = BOARD[k]
        x, y = SC(wx, wy)
        place(fr, spr[k], x, y + drop_in(t, 6) * z, sc * z * slap(t), rot, shadow=0.38, sh_off=(10 * z, 16 * z), sh_blur=10 * z)
        tx, ty = SC(wx + (0 if k == "sketch" else 0), wy - (238 if k == "sketch" else 205))
        if t > 3: place(fr, S["tapes"][order.index(k)], tx, ty, z * (0.9 if k != "sketch" else 1.1), rot - 4 + order.index(k) * 3, shadow=0.08, sh_blur=3)
    for k in order:
        if f - starts[k] > 6:
            px, py = SC(*PINS[k]); place(fr, S["pin"], px, py, z * 0.9, shadow=0.0)
    # tag under the sketch
    th = cue(6, "seen") - 2
    if f >= th and not (L.line_start(7) - 2 <= f < L.line_start(9) + 6):
        x, y = SC(1100, 820); pop(fr, S["tag_hij"], x, y, f - th, scale=z, rot=-10, kind="spring")
    # red question mark: never seen again
    tq = cue(6, "again")
    if f >= tq and f < L.line_start(9) + 10:
        x, y = SC(1260, 420)
        put_text(fr, "?", "marker", int(170), x, y, color=L.RED, scale=z * spring(f - tq), rot=8, shadow=0.1)
    # 1980: river tag + the $5,800 counter
    t80 = cue(7, "1980") - 2
    if f >= t80:
        x, y = SC(1590, 1000); pop(fr, S["tag_river"], x, y, f - t80, scale=z * 0.8, rot=-4, kind="spring")
    tc0, tc1 = cue(7, "five") - 2, cue(7, "dollars") + 6
    if tc0 <= f < L.line_start(8) + 10:
        C.ransom(fr, "$5,800", 500, 790, 120, f, tc0, seed=6, every=3)
    # the rest: $194,200 in red
    tr = cue(8, "rest") - 4
    if tr <= f < L.line_start(9) + 4:
        C.ransom(fr, "$194,200", 960, 900, 120, f, tr, seed=5, every=2, red=True)
        tm = cue(8, "missing") - 2
        if f >= tm:
            C.marker(fr, C.ellipse_pts(960, 905, 440, 125, seed=12, rot=-3), (f - tm) / 12, f, weight=8, key="rest")
            pop(fr, S["tag_missing"], 960, 755, f - tm, rot=-3, kind="spring")
    # and so is Dan Cooper: circle the face, stamp MISSING
    tso = cue(9, "so") - 2
    if f >= tso:
        x, y = SC(960, 455)
        C.marker(fr, C.ellipse_pts(x, y, 175 * z, 160 * z, seed=21, turns=1.25), (f - tso) / 14, f, weight=6 + 3 * z, key="face")
    tst = cue(9, "cooper") + 2
    if f >= tst:
        x, y = SC(1110, 590)
        stamp(fr, x, y, f - tst, z)
    return fr


def stamp(fr, x, y, t, z):
    if "stamp" not in S:
        tx = text_sprite("MISSING", "cond", 120, color=L.RED, wght=700, pad=10, tracking=8)
        h, w = tx.shape[:2]
        s = np.zeros((h + 40, w + 40, 4), np.float32); s[20:20 + h, 20:20 + w] = tx
        cv2.rectangle(s, (6, 6), (w + 33, h + 33), (L.RED[0] / 255, L.RED[1] / 255, L.RED[2] / 255, 1), 8, cv2.LINE_AA)
        r = np.random.default_rng(3); holes = cv2.GaussianBlur(r.random(s.shape[:2]).astype(np.float32), (0, 0), 1.6)
        s *= np.clip((holes - 0.32) * 5, 0, 1)[..., None] * 0.9 + 0.0
        S["stamp"] = s
    k = 1.5 - 0.5 * ease_out(t / 5) if t < 5 else 1.0
    place(fr, S["stamp"], x, y, z * 0.55 * k, -12, alpha=min(1, t / 2), shadow=0.0)


SCENES = [scene1, scene2, scene3, scene4, scene5, scene6]


def scene_index(f):
    for i in range(len(CUTS) - 1):
        if CUTS[i] <= f < CUTS[i + 1]: return i
    return len(CUTS) - 2


def _p(line, word, df=0):
    return cue(line, word, df)


def cam_keys(i):
    """Per-scene camera moves: (progress 0..1, zoom, dx, dy, rot). dx<0 looks right, dy>0 looks up."""
    a, b = CUTS[i], CUTS[i + 1]
    P_ = lambda fr_: (fr_ - a) / (b - a)
    if i == 0: return [(0, 1.22, 60, 30, -0.7), (1, 1.06, -30, -10, 0.5)]
    if i == 1: return [(0, 1.06, 50, 10, 0.6), (P_(_p(2, "bomb", -12)), 1.11, 10, 0, 0.0), (1, 1.17, -90, -10, -0.6)]
    if i == 2: return [(0, 1.17, 140, 40, -0.7), (0.6, 1.08, 40, 10, 0.2), (1, 1.05, -40, 0, 0.6)]
    if i == 3:
        pt = P_(_p(4, "takes", -4))
        return [(0, 1.08, 40, 0, 0.4), (pt, 1.10, 0, 0, 0.0), (min(0.97, pt + 0.25), 1.18, -150, 80, -1.0), (1, 1.14, -70, 50, -0.5)]
    if i == 4:
        pj = P_(_p(5, "jumps", -2))
        return [(0, 1.10, 0, 40, 0.5), (pj, 1.13, 40, 0, 0.0), (1, 1.26, 180, -120, -1.3)]
    return [(0, 1.03, 0, 0, -0.5), (1, 1.06, 0, 0, 0.6)]


def push(i, f, fr):
    a, b = CUTS[i], CUTS[i + 1]
    z, dx, dy, rot = L.keyed(cam_keys(i), (f - a) / max(1, b - a))
    hx, hy, hr = L.handheld(f, 3.0, 0.12, seed=i)
    return L.apply_cam(fr, z, dx + hx, dy + hy, rot + hr)


def render_scene(i, f):
    """Scene content animates on twos; the camera stays smooth."""
    return push(i, f, SCENES[i]((f // 2) * 2))


FIGS = {0: "The flight", 1: "The note", 2: "The ransom", 3: "Seattle", 4: "The jump"}


def fig_overlay(fr, f):
    i = scene_index(f)
    if i not in FIGS: return
    t = f - CUTS[i] - (TLEN // 2 if i else 4)
    if t < 0: return
    card = C.fig_card(i + 1, FIGS[i])
    place(fr, card, 40 + card.shape[1] / 2, 34 + card.shape[0] / 2, slap((t // 2) * 2), -1.2, shadow=0.3, sh_off=(6, 9), sh_blur=7)


TRANS = {1: ("travel", (1, 0)), 2: ("slide", "b"), 3: ("travel", (0, 1)), 4: ("push", (1505, 350)), 5: ("slide", "r")}
TLEN = 16


def transition(k, f):
    c = CUTS[k]; p = (f - (c - TLEN // 2)) / TLEN
    A = render_scene(k - 1, f); B = render_scene(k, f)
    kind, arg = TRANS[k]
    if kind == "travel": return L.tr_travel(A, B, p, arg, bg=S["bg"], frames=TLEN)
    if kind == "slide": return L.tr_slide(A, B, p, arg, frames=TLEN)
    return L.tr_push(A, B, p, arg, frames=TLEN)


def frame(f):
    L.BOIL_F = f
    fr = None
    for k in range(1, len(CUTS) - 1):
        if CUTS[k] - TLEN // 2 <= f < CUTS[k] + TLEN // 2:
            fr = transition(k, f); break
    if fr is None: fr = render_scene(scene_index(f), f)
    fig_overlay(fr, f)
    fr = C.print_finish(fr, f)
    fr = L.vignette_grain(fr, f)
    if f < 10: fr *= f / 10
    if f > END - 16: fr *= max(0, (END - f) / 16)
    return np.clip(fr, 0, 255).astype(np.uint8)


def plan_sfx():
    SFX.clear()
    # whooshes on whip pans
    for k, c in enumerate(CUTS[1:-1], 1):
        kind = TRANS[k][0]
        sfx({"travel": "whoosh", "slide": "sheet", "push": "push"}[kind], c, 0.6)
    # type on title text
    for k in range(13): sfx("type", 4 + k * 1.6, 0.35)
    for k in range(4): sfx("pop", 34 + k * 3, 0.45)
    sfx("marker", 28, 0.3)
    sfx("jet_taxi", cue(1, "boards") - 10, 0.35)
    sfx("pop", cue(1, "portland") - 2, 0.45)
    sfx("paper", cue(2, "hands") - 4, 0.6)
    sfx("pop", cue(2, "note") - 2, 0.4)
    sfx("thud", cue(2, "bomb") - 10, 0.55)
    for k in range(6): sfx("type_heavy", cue(2, "bomb") - 2 + k * 2, 0.4)
    sfx("marker", cue(2, "bomb") + 4, 0.45)
    for k in range(8): sfx("pop", cue(3, "two") - 2 + k * 3, 0.4)
    for k in range(10): sfx("cash", cue(3, "two") - 2 + k * 3, 0.25)
    for k in range(4): sfx("thud", cue(3, "four") - 2 + k * 4, 0.35)
    sfx("pop", cue(3, "parachutes") + 2, 0.4)
    sfx("pop", cue(4, "seattle") - 4, 0.4)
    sfx("jet_takeoff", cue(4, "takes") - 6, 0.55)
    sfx("rain", cue(4, "into") - 4, 0.35)
    sfx("thunder", cue(4, "storm") + 2, 0.6)
    sfx("pop", cue(5, "somewhere") - 2, 0.4)
    sfx("wind", CUTS[4], 0.35)
    sfx("stairs", cue(5, "lowers") - 4, 0.45)
    sfx("thunder", cue(5, "jumps") + 4, 0.45)
    sfx("chute", cue(5, "jumps") + 16, 0.5)
    for k, d in enumerate([0, 14, 18, 22, 26]): sfx("paper", CUTS[5] + d - (3 if k == 0 else 0), 0.45)
    sfx("pin", CUTS[5] + 34, 0.35)
    sfx("pop", cue(6, "seen") - 2, 0.4)
    sfx("marker", cue(6, "again"), 0.45)
    sfx("pop", cue(7, "1980") - 2, 0.4)
    for k in range(6): sfx("pop", cue(7, "five") - 2 + k * 3, 0.4)
    for k in range(8): sfx("pop", cue(8, "rest") - 4 + k * 2, 0.4)
    sfx("marker", cue(4, "takes") + 2, 0.35)
    sfx("marker", cue(5, "jumps") - 2, 0.3)
    sfx("marker", cue(2, "bomb"), 0.3)
    for i in FIGS: sfx("paper", CUTS[i] + (TLEN // 2 if i else 4), 0.35)
    sfx("marker", cue(8, "missing") - 2, 0.45)
    sfx("marker", cue(9, "so") - 2, 0.45)
    sfx("stamp", cue(9, "cooper") + 2, 0.7)
    sfx("sting", cue(9, "cooper") + 4, 0.5)
    return SFX
