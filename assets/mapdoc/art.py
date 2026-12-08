"""Cut-out drawings for the map documentary (grey value, alpha)."""
import math


def g(v):
    return (v, 255)


def poly(d, S, pts, v):
    d.polygon([(x * S, y * S) for x, y in pts], fill=g(v), outline=g(20), width=3 * S)


def ell(d, S, box, v, w=3):
    d.ellipse([c * S for c in box], fill=g(v), outline=g(20), width=w * S)


def diamond(d, S):
    top = [(60, 60), (130, 20), (230, 20), (300, 60)]
    poly(d, S, top + [(180, 250)], 215)
    poly(d, S, [(60, 60), (125, 95), (180, 250)], 150)
    poly(d, S, [(125, 95), (235, 95), (180, 250)], 235)
    poly(d, S, [(235, 95), (300, 60), (180, 250)], 105)
    poly(d, S, [(60, 60), (130, 20), (125, 95)], 245)
    poly(d, S, [(130, 20), (230, 20), (235, 95), (125, 95)], 190)
    poly(d, S, [(230, 20), (300, 60), (235, 95)], 140)


def throne(d, S):
    poly(d, S, [(40, 300), (40, 70), (80, 40), (120, 70), (180, 20), (240, 70), (280, 40), (320, 70), (320, 300)], 135)
    ell(d, S, (110, 80, 250, 220), 200)
    for a in range(-80, 81, 20):
        x, y = 180 + 66 * math.sin(math.radians(a)), 150 - 66 * math.cos(math.radians(a))
        d.line([(180 * S, 190 * S), (x * S, y * S)], fill=g(60), width=4 * S)
        ell(d, S, (x - 9, y - 9, x + 9, y + 9), 90, 2)
    poly(d, S, [(20, 230), (340, 230), (340, 280), (20, 280)], 175)
    for x in (45, 285):
        poly(d, S, [(x, 280), (x + 30, 280), (x + 22, 350), (x + 8, 350)], 90)


def person(robe, hat, child=False, sad=False):
    def draw(d, S):
        poly(d, S, [(60, 380), (90, 200), (130, 170), (210, 170), (250, 200), (280, 380)], robe)
        poly(d, S, [(150, 175), (190, 175), (175, 380), (165, 380)], 220)
        r = 72 if child else 62
        ell(d, S, (170 - r, 108 - r, 170 + r, 108 + r), 215)
        for x in (146, 194):
            ell(d, S, (x - 8, 98, x + 8, 114), 20, 1)
        d.arc([145 * S, (140 if sad else 118) * S, 195 * S, (170 if sad else 150) * S], 200 if sad else 20, 340 if sad else 160, fill=g(20), width=5 * S)
        if not child:
            d.arc([135 * S, 118 * S, 205 * S, 190 * S], 20, 160, fill=g(40), width=14 * S)
        if hat == "turban":
            d.chord([95 * S, 10 * S, 245 * S, 130 * S], 180, 360, fill=g(240 if child else 110), outline=g(20), width=3 * S)
            ell(d, S, (158, 20, 182, 48), 60)
        else:
            poly(d, S, [(112, 62), (108, 6), (142, 34), (170, 0), (198, 34), (232, 6), (228, 62)], 120)
    return draw


def crown(d, S):
    poly(d, S, [(30, 220), (20, 60), (90, 130), (130, 30), (170, 120), (210, 30), (250, 130), (320, 60), (310, 220)], 150)
    poly(d, S, [(30, 220), (310, 220), (310, 270), (30, 270)], 100)
    for x, y in ((20, 60), (130, 30), (210, 30), (320, 60)):
        ell(d, S, (x - 18, y - 18, x + 18, y + 18), 225)
    for x in (80, 170, 260):
        ell(d, S, (x - 20, 226, x + 20, 264), 235)


def ship(d, S):
    poly(d, S, [(20, 220), (380, 220), (330, 290), (80, 290)], 80)
    for x, h in ((110, 40), (210, 10), (300, 55)):
        d.line([(x * S, h * S), (x * S, 220 * S)], fill=g(20), width=7 * S)
        poly(d, S, [(x - 50, h + 25), (x + 45, h + 25), (x + 55, h + 90), (x - 40, h + 90)], 235)
        poly(d, S, [(x - 55, h + 105), (x + 50, h + 105), (x + 60, h + 165), (x - 45, h + 165)], 200)


def treaty(d, S):
    poly(d, S, [(40, 30), (270, 20), (290, 340), (55, 350)], 242)
    for i in range(9):
        d.line([(75 * S, (75 + i * 24) * S), ((245 - (i % 3) * 25) * S, (70 + i * 24) * S)], fill=g(90), width=5 * S)
    ell(d, S, (190, 275, 250, 335), 85)
    poly(d, S, [(330, 20), (350, 60), (215, 300), (200, 310), (205, 280)], 170)


def tower(d, S):
    poly(d, S, [(70, 340), (70, 130), (330, 130), (330, 340)], 195)
    for x in (40, 150, 215, 320):
        poly(d, S, [(x, 340), (x, 90), (x + 55, 90), (x + 55, 340)], 165)
        poly(d, S, [(x - 4, 92), (x + 27, 34), (x + 59, 92)], 85)
    for x in (95, 135, 250, 290):
        ell(d, S, (x - 10, 190, x + 10, 235), 40, 1)
    d.chord([170 * S, 270 * S, 235 * S, 400 * S], 180, 360, fill=g(40))


def woman(d, S):
    poly(d, S, [(70, 380), (110, 200), (140, 172), (200, 172), (230, 200), (270, 380)], 120)
    d.chord([92 * S, 30 * S, 248 * S, 250 * S], 150, 390, fill=g(55))
    ell(d, S, (112, 50, 228, 170), 220)
    for x in (146, 194):
        ell(d, S, (x - 7, 100, x + 7, 114), 20, 1)
    d.arc([148 * S, 120 * S, 192 * S, 150 * S], 20, 160, fill=g(20), width=5 * S)


def soldier(d, S):
    person(110, "turban")(d, S)
    d.chord([98 * S, 14 * S, 242 * S, 140 * S], 180, 360, fill=g(70), outline=g(20), width=3 * S)
    poly(d, S, [(92, 76), (248, 76), (248, 92), (92, 92)], 50)
    d.line([(285 * S, 60 * S), (285 * S, 380 * S)], fill=g(20), width=9 * S)
    poly(d, S, [(270, 70), (285, 10), (300, 70)], 200)


def sword(d, S):
    poly(d, S, [(165, 20), (195, 20), (190, 260), (170, 260)], 220)
    poly(d, S, [(100, 258), (260, 258), (260, 285), (100, 285)], 90)
    poly(d, S, [(165, 285), (195, 285), (195, 345), (165, 345)], 60)
    ell(d, S, (158, 338, 202, 378), 120)


def coins(d, S):
    for cx, top, n in ((100, 190, 5), (250, 140, 8), (175, 250, 3)):
        for i in range(n, -1, -1):
            ell(d, S, (cx - 70, top + i * 22, cx + 70, top + i * 22 + 50), 170 if i else 225)


def temple(d, S):
    poly(d, S, [(30, 120), (190, 20), (350, 120)], 130)
    poly(d, S, [(40, 120), (340, 120), (340, 150), (40, 150)], 200)
    for x in (60, 125, 190, 255, 310):
        poly(d, S, [(x - 14, 150), (x + 14, 150), (x + 14, 310), (x - 14, 310)], 215)
    poly(d, S, [(20, 310), (360, 310), (360, 345), (20, 345)], 110)


def mountain(d, S):
    poly(d, S, [(10, 320), (150, 60), (290, 320)], 110)
    poly(d, S, [(150, 320), (260, 130), (370, 320)], 160)
    poly(d, S, [(112, 130), (150, 60), (188, 130), (165, 115), (150, 140), (132, 115)], 245)


def book(d, S):
    poly(d, S, [(30, 90), (185, 120), (185, 320), (30, 290)], 235)
    poly(d, S, [(185, 120), (340, 90), (340, 290), (185, 320)], 220)
    for i in range(6):
        d.line([(55 * S, (130 + i * 26) * S), (160 * S, (150 + i * 26) * S)], fill=g(90), width=4 * S)
        d.line([(210 * S, (150 + i * 26) * S), (315 * S, (130 + i * 26) * S)], fill=g(90), width=4 * S)


# name: (draw function, design width, design height)
LIBRARY = {
    "king": (person(95, "crown"), 340, 390), "man": (person(160, "turban"), 340, 390), "woman": (woman, 340, 390),
    "child": (person(175, "turban", child=True, sad=True), 340, 390), "soldier": (soldier, 340, 390),
    "gem": (diamond, 360, 280), "crown": (crown, 340, 290), "ship": (ship, 400, 300), "treaty": (treaty, 360, 370),
    "castle": (tower, 380, 350), "throne": (throne, 360, 370), "sword": (sword, 360, 390), "coins": (coins, 360, 390),
    "temple": (temple, 380, 360), "mountain": (mountain, 380, 340), "book": (book, 370, 340),
}
