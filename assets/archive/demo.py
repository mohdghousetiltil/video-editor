"""One plate built only from kit items: paper, edge, frame, stamp, tape, pin, diagram, layout, overlays. Writes out/archive-kit/demo-plate.png"""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
import catalog  # noqa: F401  (registers everything)
from core import get
from PIL import Image

W, H = 1280, 720
desk = get("paper", "grey-card-wear3")((W, H), 4).convert("RGBA")
plate = get("edge", "ruler-rough")(get("paper", "cream-wear2")((1000, 560), 9), 6)
plate.alpha_composite(get("frame", "rule-2")((1000, 560)))
plate.alpha_composite(get("diagram", "compass-a")((420, 420), (58, 44, 32, 255), 3), (540, 70))
plate.alpha_composite(get("stroke", "flat-rust")((420, 90), 5), (60, 80))
plate.alpha_composite(get("stamp", "datebox-red")((380, 120), 3), (70, 380))
desk.alpha_composite(plate, (140, 80))
desk.alpha_composite(get("prop", "tape-masking")((220, 62), 2), (560, 52))
desk.alpha_composite(get("prop", "pin-red")((72, 72), 1), (1080, 130))
img = get("layout", "bl-serif-title")(desk, "Príncipe, 1919", "TOTAL ECLIPSE · PLATE IV")
for name in ("grade-warm", "bloom-0.3", "vignette-0.45", "grain-3"):
    img = get("overlay", name)(img, 3, 1)
out = Path(__file__).resolve().parents[2] / "out" / "archive-kit" / "demo-plate.png"
img.save(out); print("saved", out)
