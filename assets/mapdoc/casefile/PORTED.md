# case-file-story, used by the Map film

This folder is the unmodified `case-file-story` skill (SKILL.md and its reference scripts). The Map film does not import it;
it carries its look into `scenes.py` and `art.py` using the Map film's own engine (no pycairo needed):

| case-file idea | where it lives in the Map film |
|---|---|
| grey paper wall with one soft beam | `scenes.wall()` / `scenes.ground()` |
| halftone cut-out props with a white scissor edge | `engine.cutout()`, props in `art.py` (dome, wall, houses, tents, cannon, flag, lighthouse) |
| felt-marker red circle on the target | `scenes.red_circle()` |
| dashed black arrows for the plan | `scenes.dashed_arrow()` |
| yellow paper tags, black typed tags, FIG card | `engine.tag()`, `render.title_card()` |
| push transition between shots | `render.render_frame()` (map <-> close-up) |

A beat with a `scene` in its plan dives from the map into that place and is explained there. See `lib/formats/mapdoc.js`.
