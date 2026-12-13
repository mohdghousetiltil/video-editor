"""Writes vocab.json: the names lib/formats/archive.js lets a plan use. Run after changing the kit."""
import json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
import catalog  # noqa: F401
from core import REG
from graphics import DIAGRAMS
from surfaces import STOCKS
from motion import MOVES
v = {
    "worlds": list(REG["world"]),
    "diagrams": list(DIAGRAMS),
    "transitions": list(REG["transition"]),
    "moves": list(MOVES),
    "stamps": ["ring", "ring2", "rect", "rect2", "oval", "punch", "banner", "seal", "corner"],
    "papers": ["cream", "vellum", "manila", "parchment", "tracing", "linen", "newsprint", "ledger"],
    "kinds": ["ship", "iceberg", "moon", "person", "building", "plane", "tree", "gear", "tower", "train"],
    "worldNotes": {k: REG["world"][k]["fn"]()["materials"] for k in REG["world"]},
}
Path(__file__).with_name("vocab.json").write_text(json.dumps(v, indent=1), encoding="utf-8")
print({k: len(x) for k, x in v.items()})
