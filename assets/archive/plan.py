"""Planning data: 40 story worlds (palette + props + sound) and 30 beat structures, plus 40 foley recipes in audio form."""
import numpy as np
from core import reg, hsl, hexc

# ---------------------------------------------------------------- worlds: 40 palettes with the materials, props and sound that belong to them
WORLDS = [
    ("rail", "enamel, punched tickets, signal lamp", "ticket punch tick"), ("botany", "tracing paper, leaf veins, graphite", "page rustle"),
    ("astronomy", "brass, glass, almanac plates", "ring of a bell"), ("maritime", "chart paper, rope, tide tables", "water drop"),
    ("mining", "assay cards, lamp soot, rock samples", "pick strike"), ("aviation", "doped fabric, blueprints, logbooks", "propeller flutter"),
    ("medicine", "case notes, glass slides, plaster", "pen scratch"), ("chemistry", "lab labels, glass, litmus strips", "glass ping"),
    ("cartography", "survey sheets, dividers, ink", "compass tick"), ("printing", "type blocks, proofs, ink pads", "stamp thud"),
    ("textile", "swatches, thread spools, patterns", "loom clack"), ("clockwork", "escapements, brass wheels, dials", "clock tick"),
    ("volcano", "ash paper, basalt, sulphur", "low rumble"), ("glacier", "pale vellum, ice cores, field notes", "ice creak"),
    ("desert", "sun-bleached card, sand, caravan maps", "wind rush"), ("jungle", "pressed leaves, field sketches, string", "insect hum"),
    ("ocean", "depth charts, brass fittings, salt", "swell"), ("electricity", "copper, insulation tape, diagrams", "spark crackle"),
    ("radio", "valves, dial cards, call logs", "static burst"), ("space", "star charts, foil, mission patches", "sub hit"),
    ("architecture", "elevation drawings, scale rules", "pencil on card"), ("bridges", "iron rivets, stress diagrams", "metal ring"),
    ("agriculture", "seed packets, ledgers, twine", "page flip"), ("spices", "sacks, burlap, shipping labels", "scoop"),
    ("silk", "bolts, trade routes, wax seals", "cloth slide"), ("glass", "slides, prisms, lens tissue", "glass ping"),
    ("steel", "foundry records, ingot stamps", "hammer"), ("paper", "fibre samples, watermark plates", "paper tear"),
    ("ink", "ink wells, nibs, blotters", "pen nib"), ("coal", "ledger sheets, soot, lamp tags", "coal slide"),
    ("salt", "crystal plates, barrels, customs stamps", "grain pour"), ("tea", "chests, tasting cards, clipper charts", "pour"),
    ("coffee", "sack stencils, bean samples", "grind"), ("sugar", "ledgers, crates, refinery plans", "pour"),
    ("lighthouse", "lens plans, signal books, brass", "bell toll"), ("telegraph", "cable maps, message slips, keys", "key tap"),
    ("telescope", "plates, lens caps, observing logs", "ring"), ("compass", "dials, needles, bearings", "needle tick"),
    ("loom", "punch cards, warps, pattern books", "card clack"), ("anvil", "forge tickets, tongs, scale", "hammer ring"),
]
for _i, (_name, _mat, _snd) in enumerate(WORLDS):
    def _mk(i=_i, mat=_mat, snd=_snd):
        h = (i * 360 / len(WORLDS) + 14) % 360
        return dict(bg=hexc(hsl(h, .25, .08)), paper=hexc(hsl(h + 24, .38, .78)), ink=hexc(hsl(h, .3, .15)),
                    accent=hexc(hsl(h + 180 + (i % 5) * 7, .62, .44)), light=hexc(hsl(h + 18, .85, .68)), materials=mat, sound=snd)
    reg("world", _name, _mk)

# ---------------------------------------------------------------- beat structures: 30. Each is (role, weight); weights become shares of the runtime.
BEATS = {
    "paradox-reveal": [("hook", 7), ("setting", 15), ("cause", 25), ("clue", 25), ("turn", 13), ("aftermath", 15)],
    "mystery-clue-turn": [("hook", 8), ("question", 14), ("wrong-answer", 22), ("clue", 22), ("answer", 20), ("meaning", 14)],
    "before-after": [("after-glimpse", 8), ("before", 25), ("change", 27), ("after", 25), ("echo", 15)],
    "countdown": [("hook", 6), ("clock-starts", 14), ("rising-1", 20), ("rising-2", 20), ("zero", 20), ("what-remained", 20)],
    "object-biography": [("object", 10), ("maker", 18), ("use", 24), ("loss", 18), ("found", 16), ("now", 14)],
    "map-journey": [("start", 10), ("route", 25), ("obstacle", 22), ("detour", 18), ("arrival", 15), ("cost", 10)],
    "expert-was-wrong": [("claim", 12), ("reasons", 20), ("doubt", 20), ("test", 22), ("result", 16), ("lesson", 10)],
    "small-cause": [("big-event", 10), ("zoom-in", 15), ("tiny-detail", 25), ("chain", 25), ("payoff", 15), ("return", 10)],
    "two-stories": [("story-a", 20), ("story-b", 20), ("link", 20), ("collision", 25), ("outcome", 15)],
    "rescue": [("danger", 12), ("plan", 18), ("attempt", 22), ("setback", 18), ("fix", 18), ("saved", 12)],
    "invention": [("problem", 14), ("failed-tries", 22), ("insight", 20), ("build", 22), ("test", 12), ("use", 10)],
    "disaster-cause": [("moment", 8), ("normal-day", 15), ("weak-point", 25), ("trigger", 20), ("collapse", 17), ("rule-changed", 15)],
    "discovery": [("clue-found", 10), ("who", 15), ("doubt", 20), ("dig", 25), ("find", 18), ("meaning", 12)],
    "ritual-explained": [("odd-sight", 10), ("ask-why", 15), ("history", 30), ("function", 25), ("today", 20)],
    "numbers-turn": [("quiet-number", 10), ("context", 22), ("pattern", 25), ("break", 18), ("reason", 15), ("human", 10)],
    "race": [("start", 10), ("rivals", 20), ("lead-change", 22), ("crisis", 20), ("finish", 18), ("history", 10)],
    "recovery": [("damage", 14), ("first-step", 18), ("slow-work", 26), ("test", 16), ("return", 16), ("scar", 10)],
    "forgotten-person": [("place", 10), ("name", 15), ("work", 28), ("erased", 17), ("recovered", 18), ("credit", 12)],
    "mechanism": [("whole", 10), ("section", 20), ("part-1", 18), ("part-2", 18), ("failure-mode", 20), ("whole-again", 14)],
    "ritual-vs-reason": [("custom", 12), ("myth", 22), ("source", 26), ("surprise", 20), ("keep-or-drop", 20)],
    "last-day": [("morning", 12), ("routine", 20), ("change", 20), ("event", 22), ("evening", 16), ("after", 10)],
    "supply-chain": [("object", 8), ("origin", 20), ("route", 24), ("hand-off", 20), ("shelf", 16), ("price", 12)],
    "weather-event": [("calm", 12), ("signs", 18), ("arrival", 22), ("peak", 22), ("clearing", 14), ("changes", 12)],
    "experiment": [("question", 12), ("setup", 18), ("run", 22), ("surprise", 18), ("repeat", 18), ("meaning", 12)],
    "treasure-hunt": [("legend", 12), ("map", 18), ("search", 26), ("dead-end", 14), ("break", 18), ("find", 12)],
    "rivalry": [("pair", 10), ("grievance", 20), ("escalation", 24), ("peak", 20), ("truce", 14), ("legacy", 12)],
    "city-layers": [("street", 10), ("layer-1", 20), ("layer-2", 20), ("layer-3", 20), ("street-again", 15), ("question", 15)],
    "short-hook": [("hook", 20), ("fact", 30), ("turn", 30), ("close", 20)],
    "cold-open-explain": [("cold-open", 12), ("explain", 38), ("turn", 22), ("close", 28)],
    "loop": [("image", 20), ("question", 20), ("answer", 30), ("same-image-new-meaning", 30)],
}


def beat_plan(name, seconds):
    roles = BEATS[name]
    total = sum(w for _, w in roles)
    t, out = 0.0, []
    for role, w in roles:
        d = seconds * w / total
        out.append((role, round(t, 3), round(t + d, 3)))
        t += d
    return out


for _n in BEATS:
    reg("beats", _n, (lambda n: lambda seconds=60: beat_plan(n, seconds))(_n))
