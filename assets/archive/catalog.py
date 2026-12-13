"""Archive kit catalog. `python catalog.py` runs every item once (a failure stops it), prints the count per category,
and writes contact sheets, a foley wav and catalog.json to out/archive-kit/.  `python catalog.py --check` only runs the items."""
import json
import sys
import time
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).parent))
import core, surfaces, graphics, motion, plan, audio  # noqa: F401  (importing registers the items)
from core import REG, font, noise, get

OUT = Path(__file__).resolve().parents[2] / "out" / "archive-kit"
BG = (38, 34, 30)


def label(img, text):
    d = ImageDraw.Draw(img)
    d.text((4, 2), text, font=font("elite.ttf", 11), fill=(235, 225, 200), stroke_width=2, stroke_fill=(20, 18, 16))


def sheet(tiles, cols, tile, title):
    rows = (len(tiles) + cols - 1) // cols
    img = Image.new("RGB", (cols * tile[0], rows * tile[1] + 28), BG)
    d = ImageDraw.Draw(img)
    d.text((8, 6), title, font=font("elite.ttf", 15), fill=(235, 225, 200))
    for i, (name, im) in enumerate(tiles):
        t = im.convert("RGB").resize((tile[0] - 4, tile[1] - 4))
        label(t, name)
        img.paste(t, ((i % cols) * tile[0] + 2, 28 + (i // cols) * tile[1] + 2))
    return img


def desk(size=(320, 180), seed=2):
    return get("paper", "cream-wear1")(size, seed).convert("RGB")


def run(write=True):
    t0 = time.time()
    tiles = {k: [] for k in ("paper", "stroke", "stamp", "prop", "edge", "frame", "diagram", "overlay", "layout", "transition", "camera", "world")}
    base = desk()
    a = Image.new("RGB", base.size, (28, 40, 70))
    b = Image.new("RGB", base.size, (226, 203, 160))
    ImageDraw.Draw(a).ellipse((90, 40, 230, 140), fill=(200, 150, 80))
    ImageDraw.Draw(b).rectangle((60, 40, 260, 140), outline=(90, 60, 40), width=6)
    grain = noise(base.size, 13)
    dark = Image.new("RGB", (480, 270), (30, 33, 40))
    dd = ImageDraw.Draw(dark)
    for k in range(40):
        dd.ellipse((40 + k * 11, 60 + (k * 37) % 150, 44 + k * 11, 64 + (k * 37) % 150), fill=(200, 200, 190))
    for cat, items in REG.items():
        for name, it in items.items():
            fn = it["fn"]
            if cat == "paper": tiles[cat].append((name, fn((320, 180), 3)))
            elif cat == "stroke": tiles[cat].append((name, Image.alpha_composite(desk((360, 80)).convert("RGBA"), fn((360, 80), 7))))
            elif cat == "stamp": tiles[cat].append((name, Image.alpha_composite(desk((320, 160)).convert("RGBA"), fn((320, 160), 3))))
            elif cat == "prop":
                p = fn(); canvas = desk((max(p.width + 40, 160), max(p.height + 40, 120))).convert("RGBA"); canvas.alpha_composite(p, (20, 20)); tiles[cat].append((name, canvas))
            elif cat == "edge":
                src = Image.new("RGBA", (320, 180), (226, 203, 160, 255)); ImageDraw.Draw(src).text((120, 80), "EDGE", font=font("elite.ttf", 30), fill=(60, 45, 30, 255))
                bg = Image.new("RGBA", (320, 180), (40, 36, 32, 255)); bg.alpha_composite(fn(src, 5)); tiles[cat].append((name, bg))
            elif cat == "frame":
                canvas = desk((320, 180)).convert("RGBA"); canvas.alpha_composite(fn((320, 180))); tiles[cat].append((name, canvas))
            elif cat == "diagram":
                canvas = desk((320, 200)).convert("RGBA"); canvas.alpha_composite(fn((320, 200), (58, 44, 32, 255), 4)); tiles[cat].append((name, canvas))
            elif cat == "overlay": tiles[cat].append((name, fn(Image.open(OUT / "_sample.png") if False else _sample(), 3, 1)))
            elif cat == "layout": tiles[cat].append((name, fn(dark.copy(), "Príncipe", "29 MAY 1919")))
            elif cat == "transition": tiles[cat].append((name, fn(a, b, .5, grain)))
            elif cat == "camera":
                c = Image.new("RGB", (320, 180), (30, 28, 26)); d = ImageDraw.Draw(c)
                for t in (0, .5, 1):
                    q = fn(t, (320, 180)); d.polygon(q, outline=(255, int(220 - 100 * t), 120))
                tiles[cat].append((name, c))
            elif cat == "world":
                w = fn(); c = Image.new("RGB", (320, 80), w["bg"]); d = ImageDraw.Draw(c)
                for i, k in enumerate(("paper", "ink", "accent", "light")): d.rectangle((10 + i * 70, 10, 70 + i * 70, 50), fill=w[k])
                tiles[cat].append((name, c))
            elif cat == "foley":
                x = fn(); assert np.isfinite(x).all() and len(x) > 100 and 0.05 < np.abs(x).max() <= 1.0, name
            elif cat == "beats":
                p = fn(30); assert abs(p[-1][2] - 30) < .01 and all(p[i][2] == p[i + 1][1] for i in range(len(p) - 1)), name
    counts = {k: len(v) for k, v in REG.items()}
    total = sum(counts.values())
    if not write:
        return counts, total, time.time() - t0
    OUT.mkdir(parents=True, exist_ok=True)
    layout_spec = {"paper": ((320, 180), 6), "stroke": ((360, 80), 6), "stamp": ((320, 160), 6), "prop": ((200, 140), 7), "edge": ((320, 180), 4),
                   "frame": ((320, 180), 5), "diagram": ((320, 200), 5), "overlay": ((320, 180), 6), "layout": ((320, 180), 6),
                   "transition": ((320, 180), 6), "camera": ((320, 180), 6), "world": ((320, 80), 5)}
    for cat, (tile, cols) in layout_spec.items():
        sheet(tiles[cat], cols, tile, f"{cat}: {counts[cat]} items").save(OUT / f"sheet-{cat}.png")
    mix = np.concatenate([np.concatenate([REG["foley"][n]["fn"](), np.zeros(int(.15 * audio.SR))]) for n in REG["foley"]])
    audio.write_wav(OUT / "foley-all.wav", mix)
    (OUT / "catalog.json").write_text(json.dumps({"total": total, "counts": counts, "items": {k: list(v) for k, v in REG.items()}}, indent=1), encoding="utf-8")
    return counts, total, time.time() - t0


_S = None


def _sample():
    global _S
    if _S is None:
        im = Image.new("RGB", (320, 180), (60, 70, 90)); d = ImageDraw.Draw(im)
        d.ellipse((100, 40, 220, 140), fill=(230, 190, 120)); d.rectangle((20, 130, 300, 170), fill=(30, 30, 36))
        _S = im
    return _S.copy()


if __name__ == "__main__":
    counts, total, secs = run(write="--check" not in sys.argv)
    for k, v in counts.items():
        print(f"{k:11s} {v}")
    print(f"TOTAL {total} items, all ran ({secs:.1f}s)")
