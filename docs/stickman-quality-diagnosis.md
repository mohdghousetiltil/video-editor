# Stickman animation: diagnosis and overhaul (VD0)

## Root causes found (before any change)
- The "weight" film was three scenes with one `drag` step each and the same item list; only colours differed. 210 frames all differed, but they were one ~1.1 s limb loop.
- The block was drawn at a fixed offset from the figure (it was carried, so it could not resist); the rope was a fixed curve.
- The camera was a slow `track` only; headings were world-space banners that clipped in portrait; scene changes were colour fades.
- The film cache ignored engine changes (fixed: manifest `VERSION` 3).

## What changed (incremental, no new dependencies, no extra AI calls)
- `lib/studio/stickman.js`: simulated load (stick, creep, break free, slip), figure placed from the load, rope sag/tension, hold/slack steps, new actions (grab, brace, exhaust, flex), 11 expressions, story camera shots (follow, medium, close, wide, low, reveal, dolly), parallax far layers, dust/confetti/flash, safe-margin chapter overlay, `probe(t)` for QC.
- `lib/studio/templates.js`: "weight" is now five scenes (see, pull, repeat, trip, arrive) with different places, light, shots and events.
- `lib/studio/motion-qc.js` (new): free checks from `probe()`, wired into `assemble` as warnings.
- `lib/studio/director.js` / `manifest.js`: optional `camera` and `story` per beat, same single Gemini call.

## Limits
Two-bone IK with torso lean and head tilt, not a full neck/shoulder rig. No true slide/zoom scene transitions (fades). 3D-looking rooms would need generated pictures.
