"""Code-drawn props for the V2 look (cairo). Every function returns a premultiplied RGBA float sprite."""
import math
import numpy as np, cv2, cairo
from lib2 import cairo_sprite, lin_grad, rad_grad, rrect, rgb, text_sprite, gray_photo, INK, RED, PAPER, NAVY
from PIL import Image, ImageDraw


# ------------------------------------------------------------------ the jet (a generic three-engine T-tail airliner, nose right)
def jet(stairs=0.0, gear=False, lights=True, w=900, h=300):
    """stairs: 0 closed .. 1 fully lowered aft airstair."""
    def draw(c):
        # rear stairs first (behind the belly)
        if stairs > 0.01:
            hx, hy = 236, 182
            ang = math.radians(8 + 52 * stairs)
            L = 120
            ex, ey = hx - math.cos(ang) * L, hy + math.sin(ang) * L
            c.set_line_width(14); c.set_line_cap(cairo.LINE_CAP_ROUND)
            c.set_source_rgb(*rgb((92, 96, 104))); c.move_to(hx, hy); c.line_to(ex, ey); c.stroke()
            c.set_line_width(3); c.set_source_rgb(*rgb((50, 52, 58)))
            for k in range(1, 7):
                t = k / 7; px, py = hx + (ex - hx) * t, hy + (ey - hy) * t
                c.move_to(px - 6 * math.sin(ang), py - 6 * math.cos(ang)); c.line_to(px + 6 * math.sin(ang), py + 6 * math.cos(ang)); c.stroke()
        # tail fin
        c.move_to(236, 120); c.line_to(160, 26); c.line_to(112, 20); c.line_to(104, 30); c.line_to(128, 122); c.close_path()
        c.set_source(lin_grad(100, 0, 240, 0, [(0, (150, 156, 166)), (1, (214, 218, 224))])); c.fill_preserve()
        c.set_source_rgba(0.1, 0.1, 0.12, 0.5); c.set_line_width(1.5); c.stroke()
        # tailplane on top of the fin (T-tail)
        c.move_to(88, 22); c.line_to(176, 20); c.line_to(196, 28); c.line_to(96, 32); c.close_path()
        c.set_source_rgb(*rgb((120, 126, 136))); c.fill()
        # centre engine intake at the fin root
        c.save(); c.translate(244, 112); c.scale(1, 0.55); c.arc(0, 0, 20, 0, 2 * math.pi); c.restore()
        c.set_source_rgb(*rgb((70, 74, 82))); c.fill()
        # fuselage
        c.move_to(872, 160)
        c.curve_to(866, 132, 830, 116, 780, 115)
        c.line_to(210, 115); c.curve_to(150, 116, 96, 124, 52, 138)
        c.line_to(50, 150); c.curve_to(110, 166, 180, 186, 250, 187)
        c.line_to(810, 187); c.curve_to(850, 186, 872, 176, 872, 160); c.close_path()
        c.set_source(lin_grad(0, 112, 0, 190, [(0, (246, 247, 249)), (0.45, (226, 229, 234)), (0.8, (176, 182, 192)), (1, (128, 134, 146))]))
        c.fill_preserve(); c.set_source_rgba(0.08, 0.08, 0.1, 0.55); c.set_line_width(1.6); c.stroke()
        # cheat line
        c.move_to(860, 150); c.line_to(200, 150); c.curve_to(150, 150, 110, 146, 70, 142)
        c.set_source_rgb(*rgb((38, 52, 84))); c.set_line_width(7); c.stroke()
        # windows
        c.set_source_rgb(*rgb((44, 50, 62)))
        for x in range(270, 760, 17):
            rrect(c, x, 129, 8, 11, 3); c.fill()
        if lights:
            c.set_source_rgba(1, 0.86, 0.5, 0.85)
            for x in range(270, 760, 17):
                rrect(c, x + 1.5, 130.5, 5, 8, 2); c.fill()
        # cockpit
        c.move_to(818, 128); c.line_to(846, 128); c.line_to(858, 140); c.line_to(822, 140); c.close_path()
        c.set_source_rgb(*rgb((30, 34, 44))); c.fill()
        # doors
        c.set_source_rgba(0.2, 0.2, 0.25, 0.6); c.set_line_width(1.5)
        for x in (790, 300):
            rrect(c, x, 122, 22, 44, 4); c.stroke()
        # side engine pod (aft fuselage)
        c.save()
        rrect(c, 150, 104, 118, 30, 14)
        c.set_source(lin_grad(0, 104, 0, 134, [(0, (236, 238, 242)), (1, (150, 156, 166))])); c.fill_preserve()
        c.set_source_rgba(0.1, 0.1, 0.12, 0.6); c.set_line_width(1.5); c.stroke()
        c.save(); c.translate(268, 119); c.scale(0.45, 1); c.arc(0, 0, 14, 0, 2 * math.pi); c.restore()
        c.set_source_rgb(*rgb((40, 42, 50))); c.fill()
        c.restore()
        # wing (seen edge-on, slightly below the belly)
        c.move_to(640, 178); c.line_to(420, 176); c.line_to(340, 200); c.line_to(560, 198); c.close_path()
        c.set_source(lin_grad(0, 176, 0, 200, [(0, (168, 172, 180)), (1, (96, 100, 110))])); c.fill()
        # gear
        if gear:
            c.set_source_rgb(*rgb((40, 40, 44)))
            for gx, gy in ((470, 214), (500, 214), (800, 212)):
                c.rectangle(gx - 2, 186, 4, gy - 186); c.fill()
                c.arc(gx, gy, 9, 0, 2 * math.pi); c.fill()
        # nav light
        c.set_source_rgba(1, 0.2, 0.2, 0.9); c.arc(108, 22, 3, 0, 2 * math.pi); c.fill()
    return cairo_sprite(w, h, draw, ss=2)


# ------------------------------------------------------------------ control tower (paper cut-out) with a beacon on top
def tower(w=300, h=560, day=False):
    """Returns (sprite, beacon_xy in sprite px). Base of the tower is the sprite's bottom edge."""
    def draw(c):
        # shaft
        c.move_to(118, h); c.line_to(132, 230); c.line_to(168, 230); c.line_to(182, h); c.close_path()
        c.set_source(lin_grad(118, 0, 182, 0, [(0, (52, 58, 70)), (0.6, (86, 92, 104)), (1, (46, 52, 64))])); c.fill()
        c.set_source_rgba(0, 0, 0, 0.25); c.set_line_width(2)
        for y in range(260, h, 40): c.move_to(128, y); c.line_to(172, y); c.stroke()
        # cab: wider than the shaft, slanted glass
        c.move_to(70, 150); c.line_to(230, 150); c.line_to(212, 232); c.line_to(88, 232); c.close_path()
        c.set_source_rgb(*rgb((40, 44, 54))); c.fill()
        c.move_to(78, 160); c.line_to(222, 160); c.line_to(210, 214); c.line_to(90, 214); c.close_path()
        glass = [(0, (196, 210, 222)), (0.5, (150, 166, 182)), (1, (112, 126, 142))] if day else [(0, (255, 226, 150)), (1, (214, 160, 80))]
        c.set_source(lin_grad(0, 160, 0, 214, glass)); c.fill()
        c.set_source_rgba(0.1, 0.1, 0.14, 0.9); c.set_line_width(4)
        for x in (114, 150, 186): c.move_to(x, 160); c.line_to(x - (x - 150) * 0.1, 214); c.stroke()
        # roof and antenna
        c.move_to(60, 150); c.line_to(240, 150); c.line_to(224, 132); c.line_to(76, 132); c.close_path()
        c.set_source_rgb(*rgb((30, 34, 42))); c.fill()
        c.rectangle(147, 52, 6, 82); c.fill()
        c.arc(150, 48, 11, 0, 2 * math.pi); c.set_source_rgb(*rgb((200, 202, 200) if day else (250, 246, 230))); c.fill()
    return cairo_sprite(w, h, draw, ss=2), (150, 48)


# ------------------------------------------------------------------ money
def bill_face(c, x, y, w, h):
    c.set_source_rgb(*rgb((205, 210, 190))); rrect(c, x, y, w, h, 3); c.fill()
    c.set_source_rgba(0.25, 0.32, 0.24, 0.85); c.set_line_width(2); rrect(c, x + 6, y + 6, w - 12, h - 12, 2); c.stroke()
    c.save(); c.translate(x + w / 2, y + h / 2); c.scale(1, h / w * 1.5); c.arc(0, 0, w * 0.16, 0, 2 * math.pi); c.restore()
    c.set_source_rgba(0.25, 0.32, 0.24, 0.6); c.fill()
    c.set_source_rgba(0.25, 0.32, 0.24, 0.9)
    c.select_font_face("serif", cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD); c.set_font_size(h * 0.3)
    for tx, ty in ((x + 12, y + h * 0.38), (x + w - 12 - h * 0.34, y + h - 12)):
        c.move_to(tx, ty); c.show_text("20")


def cash_bundle(seed=1):
    w, h = 250, 130
    def draw(c):
        for k in range(6, 0, -1):
            c.set_source_rgb(*rgb((150 + k * 4, 158 + k * 4, 138 + k * 4))); rrect(c, 8 + k, 14 + k * 3, 230, 100, 4); c.fill()
        bill_face(c, 8, 10, 230, 100)
        c.set_source(lin_grad(0, 0, 0, 1, [(0, (196, 160, 70)), (1, (196, 160, 70))])); c.rectangle(105, 6, 40, 122); c.fill()
        c.set_source_rgba(0, 0, 0, 0.25); c.rectangle(105, 6, 2, 122); c.fill(); c.rectangle(143, 6, 2, 122); c.fill()
    return cairo_sprite(w, h, draw, ss=2)


def chute_pack():
    w, h = 190, 230
    def draw(c):
        rrect(c, 10, 14, 170, 206, 22)
        c.set_source(lin_grad(10, 0, 180, 0, [(0, (84, 92, 62)), (0.5, (118, 128, 88)), (1, (74, 82, 54))])); c.fill_preserve()
        c.set_source_rgba(0, 0, 0, 0.5); c.set_line_width(2); c.stroke()
        c.set_source_rgb(*rgb((60, 62, 50)))
        for x in (50, 140):
            c.rectangle(x - 7, 0, 14, 230); c.fill()
        c.rectangle(10, 110, 170, 14); c.fill()
        c.set_source_rgb(*rgb((180, 176, 160)))
        for x in (50, 140):
            rrect(c, x - 12, 104, 24, 26, 4); c.set_line_width(4); c.stroke()
        c.set_source_rgba(1, 1, 1, 0.12); rrect(c, 20, 22, 60, 190, 16); c.fill()
    return cairo_sprite(w, h, draw, ss=2)


# ------------------------------------------------------------------ the note and the briefcase
def note(seed=2):
    w, h = 460, 300
    r = np.random.default_rng(seed)
    def draw(c):
        c.move_to(10, 14); c.line_to(450, 8); c.line_to(452, 290); c.line_to(12, 294); c.close_path()
        c.set_source(lin_grad(0, 0, 460, 300, [(0, (246, 244, 236)), (1, (222, 218, 206))])); c.fill()
        c.set_source_rgba(0, 0, 0, 0.08); c.set_line_width(2); c.move_to(230, 10); c.line_to(232, 292); c.stroke()
        c.move_to(12, 150); c.line_to(450, 148); c.stroke()
        # illegible handwriting, a few lines of it
        c.set_source_rgba(0.1, 0.12, 0.2, 0.88); c.set_line_width(3.2); c.set_line_cap(cairo.LINE_CAP_ROUND)
        for row, (x0, x1) in enumerate([(46, 400), (46, 360), (46, 410), (46, 250)]):
            y = 70 + row * 52; x = x0
            while x < x1:
                ln = r.uniform(30, 80); c.move_to(x, y)
                n = int(ln / 9)
                for k in range(n):
                    c.curve_to(x + 3, y - r.uniform(6, 16), x + 6, y - r.uniform(4, 14), x + 9, y + r.uniform(-1, 3)); x += 9
                c.stroke(); x += r.uniform(12, 20)
    return cairo_sprite(w, h, draw, ss=2)


def briefcase():
    w, h = 340, 260
    def draw(c):
        c.set_source_rgb(*rgb((34, 28, 24))); c.set_line_width(14)
        c.move_to(130, 62); c.curve_to(130, 18, 210, 18, 210, 62); c.stroke()
        rrect(c, 14, 56, 312, 190, 16)
        c.set_source(lin_grad(0, 56, 0, 246, [(0, (62, 50, 42)), (1, (26, 20, 18))])); c.fill_preserve()
        c.set_source_rgba(0, 0, 0, 0.6); c.set_line_width(2); c.stroke()
        c.set_source_rgba(1, 1, 1, 0.07); rrect(c, 24, 64, 292, 40, 10); c.fill()
        c.set_source_rgba(0, 0, 0, 0.35); c.set_line_width(2); c.move_to(18, 112); c.line_to(322, 112); c.stroke()
        for x in (70, 270):
            rrect(c, x - 16, 100, 32, 22, 4); c.set_source(lin_grad(0, 100, 0, 122, [(0, (226, 196, 120)), (1, (140, 110, 50))])); c.fill()
    return cairo_sprite(w, h, draw, ss=2)


# ------------------------------------------------------------------ parachute and falling man
def man(fall=True):
    w, h = 80, 130
    def draw(c):
        c.set_source_rgb(*rgb((20, 20, 24)))
        c.arc(40, 18, 11, 0, 2 * math.pi); c.fill()
        c.move_to(28, 30); c.line_to(52, 30); c.line_to(56, 78); c.line_to(24, 78); c.close_path(); c.fill()
        c.set_line_width(9); c.set_line_cap(cairo.LINE_CAP_ROUND)
        arms = [(28, 36, 6, 8), (52, 36, 74, 8)] if fall else [(28, 36, 16, 70), (52, 36, 64, 70)]
        for x0, y0, x1, y1 in arms: c.move_to(x0, y0); c.line_to(x1, y1); c.stroke()
        c.move_to(32, 76); c.line_to(24, 122); c.stroke(); c.move_to(48, 76); c.line_to(58, 122); c.stroke()
    return cairo_sprite(w, h, draw, ss=2)


def canopy():
    w, h = 360, 300
    def draw(c):
        c.move_to(20, 110); c.curve_to(40, 10, 320, 10, 340, 110)
        for k in range(8, -1, -1):
            x = 20 + k * 40; c.curve_to(x + 30, 96, x + 10, 96, x, 110) if False else c.line_to(x, 110 - (6 if k % 2 else 0))
        c.close_path()
        c.set_source(lin_grad(20, 0, 340, 0, [(0, (150, 154, 132)), (0.5, (222, 220, 200)), (1, (140, 144, 124))])); c.fill_preserve()
        c.set_source_rgba(0, 0, 0, 0.45); c.set_line_width(2); c.stroke()
        c.set_source_rgba(0, 0, 0, 0.2)
        for k in range(1, 8):
            x = 20 + k * 40; c.move_to(180, 28); c.line_to(x, 110); c.stroke()
        c.set_source_rgba(0.12, 0.12, 0.14, 0.7); c.set_line_width(1.3)
        for k in range(0, 9):
            c.move_to(20 + k * 40, 110); c.line_to(180, 250); c.stroke()
    return cairo_sprite(w, h, draw, ss=2)


# ------------------------------------------------------------------ storm cloud cut-out
def cloud(seed=1, w=620, h=240, tone=(78, 84, 96)):
    r = np.random.default_rng(seed)
    blobs = [(r.uniform(110, w - 110), r.uniform(h * .45, h * .6), r.uniform(50, 90)) for _ in range(9)]
    def draw(c):
        for x, y, rr in blobs:
            c.new_sub_path(); c.arc(x, y, rr, 0, 2 * math.pi)
        for k in range(7): c.new_sub_path(); c.arc(90 + k * (w - 180) / 6, h * .7, 58, 0, 2 * math.pi)
        c.set_source(lin_grad(0, 0, 0, h, [(0, tuple(min(255, v + 46) for v in tone)), (0.6, tone), (1, tuple(v - 24 for v in tone))]))
        c.fill()
    return cairo_sprite(w, h, draw, ss=1)


# ------------------------------------------------------------------ evidence board pieces
def pushpin():
    w = h = 54
    def draw(c):
        c.set_source_rgba(0, 0, 0, 0.35); c.arc(30, 33, 15, 0, 2 * math.pi); c.fill()
        c.arc(26, 26, 15, 0, 2 * math.pi)
        c.set_source(rad_grad(21, 20, 2, 17, [(0, (255, 140, 130)), (0.35, (214, 40, 38)), (1, (120, 12, 14))])); c.fill()
    return cairo_sprite(w, h, draw, ss=2)


def tape(w=150, h=44, seed=1, rot=0):
    r = np.random.default_rng(seed)
    def draw(c):
        c.move_to(0, 4)
        for x in np.linspace(0, w, 12): c.line_to(x, r.uniform(0, 5))
        c.line_to(w, h - 4)
        for x in np.linspace(w, 0, 12): c.line_to(x, h - r.uniform(0, 5))
        c.close_path()
        c.set_source_rgba(0.86, 0.82, 0.70, 0.82); c.fill()
    return cairo_sprite(w, h, draw, ss=2)


def black_tag(text, size=30):
    t = text_sprite(text, "type", size, color=(242, 240, 232), pad=4, tracking=2)
    th, tw = t.shape[:2]
    w, h = tw + 36, th + 18
    def draw(c):
        c.move_to(4, 2); c.line_to(w - 2, 6); c.line_to(w - 6, h - 2); c.line_to(2, h - 6); c.close_path()
        c.set_source_rgb(*rgb((18, 18, 20))); c.fill()
    s = cairo_sprite(w, h, draw, ss=2)
    y0, x0 = 9, 18
    a = t[..., 3:4]; s[y0:y0 + th, x0:x0 + tw] = s[y0:y0 + th, x0:x0 + tw] * (1 - a) + t
    return s


def polaroid(inner, label=None, w=420, seed=1, label_size=34):
    """inner: RGBA sprite (any size) -> fitted into a square-ish photo window. label typed underneath."""
    ih = int(w * 0.80); iw = int(w - 2 * w * 0.07)
    h = int(ih + w * 0.07 + (w * 0.26 if label else w * 0.18))
    def draw(c):
        c.rectangle(0, 0, w, h)
        c.set_source(lin_grad(0, 0, w, h, [(0, (240, 238, 230)), (1, (214, 208, 192))])); c.fill()
        c.set_source_rgba(0.4, 0.34, 0.2, 0.12); c.set_line_width(6); c.rectangle(3, 3, w - 6, h - 6); c.stroke()
    s = cairo_sprite(w, h, draw, ss=1)
    x0, y0 = int(w * 0.07), int(w * 0.07)
    fit = cv2.resize(inner, (iw, ih), interpolation=cv2.INTER_AREA)
    bg = np.zeros((ih, iw, 4), np.float32); bg[..., :3] = 0.55; bg[..., 3] = 1
    a = fit[..., 3:4]; win = bg * (1 - a) + fit
    s[y0:y0 + ih, x0:x0 + iw] = win
    if label:
        t = text_sprite(label, "type", label_size, color=(30, 28, 26), pad=2, tracking=3)
        th, tw = t.shape[:2]
        tx = (w - tw) // 2; ty = y0 + ih + int(w * 0.06)
        if tx < 4: t = cv2.resize(t, (w - 8, int(th * (w - 8) / tw))); th, tw = t.shape[:2]; tx = 4
        a = t[..., 3:4]; s[ty:ty + th, tx:tx + tw] = s[ty:ty + th, tx:tx + tw] * (1 - a) + t
    return s


def string_pts(p0, p1, sag=18, n=40):
    t = np.linspace(0, 1, n)[:, None]
    p = np.array(p0) * (1 - t) + np.array(p1) * t
    p[:, 1] += np.sin(t[:, 0] * math.pi) * sag
    return p


# ------------------------------------------------------------------ "photos" for the polaroids (drawn, then turned b/w)
def suspect_sketch():
    """A generic man in a dark suit and tie with dark glasses, drawn as a pencil sketch. Not a portrait of anyone."""
    w, h = 400, 400
    r = np.random.default_rng(3)
    def draw(c):
        c.set_source_rgb(0.93, 0.92, 0.89); c.paint()
        c.set_line_cap(cairo.LINE_CAP_ROUND)
        def hatch(path_fn, dens, ang, alpha, lw=1.4):
            c.save(); path_fn(); c.clip()
            c.set_source_rgba(0.15, 0.15, 0.17, alpha); c.set_line_width(lw)
            for k in range(-400, 800, dens):
                c.move_to(k, 0); c.line_to(k + math.tan(math.radians(ang)) * 400, 400)
            c.stroke(); c.restore()
        # suit shoulders
        def suit(): c.move_to(40, 400); c.curve_to(60, 300, 120, 290, 200, 288); c.curve_to(280, 290, 340, 300, 360, 400); c.close_path()
        hatch(suit, 5, 20, 0.6); hatch(suit, 7, -20, 0.35)
        # shirt and tie
        c.move_to(170, 290); c.line_to(200, 350); c.line_to(230, 290); c.close_path(); c.set_source_rgb(0.95, 0.95, 0.93); c.fill()
        c.move_to(193, 300); c.line_to(207, 300); c.line_to(212, 380); c.line_to(200, 395); c.line_to(188, 380); c.close_path()
        c.set_source_rgba(0.12, 0.12, 0.14, 0.9); c.fill()
        # neck
        c.rectangle(172, 240, 56, 56); c.set_source_rgba(0.55, 0.55, 0.56, 0.35); c.fill()
        # head
        def head(): c.save(); c.translate(200, 175); c.scale(1, 1.25); c.arc(0, 0, 64, 0, 2 * math.pi); c.restore()
        c.save(); head(); c.set_source_rgb(0.86, 0.85, 0.83); c.fill(); c.restore()
        hatch(head, 9, 30, 0.18)
        c.save(); head(); c.set_source_rgba(0.1, 0.1, 0.12, 0.85); c.set_line_width(2.2); c.stroke(); c.restore()
        # ears
        for ex in (136, 264):
            c.save(); c.translate(ex, 182); c.scale(0.5, 1); c.arc(0, 0, 14, 0, 2 * math.pi); c.restore()
            c.set_source_rgba(0.1, 0.1, 0.12, 0.7); c.set_line_width(2); c.stroke()
        # hair: dark, parted on one side
        def hair():
            c.move_to(134, 178); c.curve_to(120, 96, 180, 82, 210, 86); c.curve_to(262, 90, 282, 130, 266, 178)
            c.curve_to(262, 146, 246, 128, 222, 122); c.curve_to(196, 118, 170, 124, 156, 138); c.curve_to(144, 150, 138, 164, 134, 178); c.close_path()
        c.save(); hair(); c.set_source_rgba(0.16, 0.16, 0.18, 0.9); c.fill(); c.restore()
        hatch(hair, 3, 70, 0.5, 1.2)
        # dark glasses
        for gx in (172, 228):
            rrect(c, gx - 24, 160, 48, 30, 9); c.set_source_rgba(0.08, 0.08, 0.1, 0.95); c.fill()
        c.move_to(196, 170); c.line_to(204, 170); c.set_line_width(3); c.stroke()
        # nose, mouth, jaw
        c.set_source_rgba(0.1, 0.1, 0.12, 0.75); c.set_line_width(2)
        c.move_to(200, 196); c.curve_to(196, 215, 192, 222, 200, 228); c.stroke()
        c.move_to(180, 250); c.curve_to(195, 254, 207, 254, 222, 249); c.stroke()
        # loose sketch strokes
        c.set_line_width(1); c.set_source_rgba(0.1, 0.1, 0.12, 0.25)
        for _ in range(40):
            x, y = r.uniform(40, 360), r.uniform(280, 400); c.move_to(x, y); c.line_to(x + r.uniform(-30, 30), y + r.uniform(-8, 8)); c.stroke()
    return gray_photo(cairo_sprite(w, h, draw, ss=2), seed=4, contrast=1.15)


def photo_of(spr, bg=(160, 166, 172), size=(420, 340), scale=0.42, seed=5, sky=True):
    w, h = size
    def draw(c):
        c.set_source(lin_grad(0, 0, 0, h, [(0, tuple(v + 30 for v in bg)), (1, bg)])) if sky else c.set_source_rgb(*rgb(bg)); c.paint()
    b = cairo_sprite(w, h, draw)
    sh, sw = spr.shape[:2]
    s = cv2.resize(spr, (int(sw * scale), int(sh * scale)), interpolation=cv2.INTER_AREA)
    y0 = (h - s.shape[0]) // 2; x0 = (w - s.shape[1]) // 2
    a = s[..., 3:4]; b[y0:y0 + s.shape[0], x0:x0 + s.shape[1]] = b[y0:y0 + s.shape[0], x0:x0 + s.shape[1]] * (1 - a) + s
    return gray_photo(b, seed=seed)


def sand_bills():
    w, h = 420, 340
    r = np.random.default_rng(8)
    def draw(c):
        c.set_source_rgb(*rgb((176, 168, 150))); c.paint()
        for _ in range(500):
            c.arc(r.uniform(0, w), r.uniform(0, h), r.uniform(1, 4), 0, 2 * math.pi)
            v = r.uniform(120, 210); c.set_source_rgba(v / 255, v / 255, v / 255 * .95, 0.5); c.fill()
        for k, (x, y, a) in enumerate([(120, 150, -12), (230, 190, 8), (180, 110, 20)]):
            c.save(); c.translate(x, y); c.rotate(math.radians(a))
            c.move_to(-90, -40)
            for t in np.linspace(-90, 90, 9): c.line_to(t, -40 + r.uniform(-6, 6))
            for t in np.linspace(-40, 40, 5): c.line_to(90 + r.uniform(-10, 4), t)
            for t in np.linspace(90, -90, 9): c.line_to(t, 40 + r.uniform(-6, 6))
            c.close_path(); c.set_source_rgb(*rgb((150, 156, 140))); c.fill_preserve()
            c.set_source_rgba(0.2, 0.24, 0.18, 0.7); c.set_line_width(2); c.stroke()
            c.select_font_face("serif", cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD); c.set_font_size(26)
            c.move_to(-80, -10); c.show_text("20"); c.restore()
    return gray_photo(cairo_sprite(w, h, draw, ss=1), seed=9)


def river_map():
    w, h = 420, 340
    def draw(c):
        c.set_source_rgb(*rgb((200, 198, 188))); c.paint()
        c.set_source_rgba(0, 0, 0, 0.12); c.set_line_width(1)
        for k in range(0, 420, 30): c.move_to(k, 0); c.line_to(k, 340); c.stroke()
        for k in range(0, 340, 30): c.move_to(0, k); c.line_to(420, k); c.stroke()
        c.move_to(-10, 90); c.curve_to(120, 60, 180, 200, 260, 190); c.curve_to(330, 182, 380, 250, 440, 240)
        c.set_source_rgb(*rgb((90, 96, 104))); c.set_line_width(26); c.stroke()
        c.set_source_rgb(0.1, 0.1, 0.1); c.arc(250, 176, 9, 0, 2 * math.pi); c.fill()
    return gray_photo(cairo_sprite(w, h, draw, ss=1), seed=10)


def photo_from_file(path, size=(420, 340), seed=11):
    """A user-supplied (public-domain / their own) image, centre-cropped and aged into an old b/w photo for a polaroid."""
    im = cv2.cvtColor(cv2.imread(path, cv2.IMREAD_COLOR), cv2.COLOR_BGR2RGB).astype(np.float32) / 255
    h, w = im.shape[:2]; tw, th = size
    s = max(tw / w, th / h); im = cv2.resize(im, (int(w * s + 1), int(h * s + 1)), interpolation=cv2.INTER_AREA)
    y0 = (im.shape[0] - th) // 2; x0 = (im.shape[1] - tw) // 2; im = im[y0:y0 + th, x0:x0 + tw]
    spr = np.concatenate([im, np.ones((th, tw, 1), np.float32)], 2)
    return gray_photo(spr, seed=seed, contrast=1.1)
