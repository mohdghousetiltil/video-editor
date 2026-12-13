# Archive kit

509 reusable pieces for paper-collage documentary films, all drawn or synthesized in code (Pillow + NumPy; no downloads, no services).
Run `python catalog.py` (use the mapdoc venv) to execute every item, print the count per category, and write contact sheets, a foley wav and `catalog.json` to `out/archive-kit/`.
`python demo.py` builds one plate from kit items only.

| Category | Items | What it is |
| --- | --- | --- |
| paper | 60 | 12 stocks x 5 wear levels |
| stroke | 60 | 10 brush shapes x 6 pigments |
| stamp | 40 | 10 shapes x 4 inks |
| prop | 20 | tape, pins, clips, photo corners, staple, tags |
| edge | 12 | torn, deckle, scalloped, perforated, burnt, rounded... |
| frame | 20 | rules, ticks, crop marks, mats, film strip, ledger... |
| diagram | 40 | 20 drawings x 2 densities |
| overlay | 30 | grain, vignette, dust, scratches, light leaks, bloom, grades |
| layout | 54 | 9 anchors x 6 text styles |
| transition | 24 | torn wipes, ink bloom, iris, blinds, pushes, page turn... |
| camera | 40 | 8 moves x 5 strengths (plate corners over time) |
| world | 40 | palette + materials + sound per subject |
| beats | 30 | story structures with timed roles |
| foley | 39 | synthesized sounds (paper, stamp, clock, bells, wind...) |

Every item is registered in `core.REG`; `core.get(category, name)` returns its function.
