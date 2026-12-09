# Explainer Studio

A production format that turns structured content (a topic, script, article, URL or repository) into a video drawn by code:
Canvas in headless Chrome, joined by FFmpeg. **No video or image model is used and the engine makes no AI or network call.**
Not to be confused with the "2.5D Story Explainer" (`docs/explainer.md`), which uses generative video.

Status: **phase 3 of 8 (more scenes and styles)**. Not wired into the server or the pages yet.

| Phase | What | State |
|---|---|---|
| 1 | Audit | done (side-session notes, `explainer-studio-audit.md`) |
| 2 | Deterministic scene engine, 1080p, chart / money / timeline | done |
| 3 | Four themes; isometric architecture scene; route map | **done** |
| 4 | Director (Gemini JSON, validated) and editable manifest | |
| 5 | Studio page and navigation | |
| 6 | Voice, captions, music, export through VD0's services | |
| 7 | QC and Intelligence (task `estudio`) | |
| 8 | GitHub quick-project mode | |

## The manifest

One JSON document describes a film; `lib/estudio/manifest.js normalise()` is the only way in.

```json
{ "title": "…", "aspect": "16:9", "theme": "midnight", "seed": 7,
  "scenes": [ { "id": "rank", "type": "chart", "dur": 7, "narration": "(not drawn)", "data": { … } } ] }
```

- `aspect`: `16:9` (1920×1080), `9:16` (1080×1920), `1:1` (1080×1080). 30 fps always. Durations are rounded to whole frames.
- `theme`: `midnight` (dark navy), `paper` (warm light), `blueprint` (cool light, technical), `signal` (black and yellow, bold for Shorts).
- Limits: 60 scenes, 2–40 s a scene, 15 minutes a film, chart 12 bars / 10 columns / 40 points, money 3 cards or 8 segments, timeline 2–8 events, map 8 places, architecture 10 nodes and 16 links.
- Text is cleaned (control characters and `<>` removed, lengths capped) because it is only ever drawn on a canvas, never inserted as HTML.
- Bad input returns `{ ok: false, errors: [...] }` in plain words; it never throws.

### Scene types (`data`)

| type | data |
|---|---|
| `chart` | `kind`: `bar` (ranking), `column`, `line`; `items: [{label, value}]`; `highlight` (index), `annotations: [{index, text}]` (line), `zero:false` (line starts above 0) |
| `money` | `mode: "versus"` (2–3 cards, count-up, a computed ×ratio chip for two) or `"stack"` (one total split into segments with shares); `total`, `totalLabel` |
| `timeline` | `events: [{date, label, detail?}]`; horizontal in 16:9, vertical in 9:16 and 1:1 |
| `map` | `places: [{name, lat, lon, note?}]` (2–8, latitude ±80); a route is drawn place to place on real coastlines (Natural Earth 1:50m, public domain, from `assets/mapdoc/geo`), pins appear on arrival, each leg's distance is **computed from the coordinates**; `showDistance:false` hides it. No tiles, no network. A route across the date line is drawn unwrapped |
| `arch` | `nodes: [{id, label, kind, sub?}]` (2–10; kinds `service`, `database`, `cache`, `queue`, `client`, `gateway`), `links: [{from, to, label?}]` (1–16). Isometric blocks laid out in tiers by the direction of the links (left to right, top to bottom in 9:16), packets flowing along every link. This is the "3D technical explainer" done with Canvas2D, not WebGL |

All scenes: `title` (required), `subtitle`, `kicker`, `source`, and for numbers `prefix`, `suffix`, `decimals`, `locale` (`en` → K/M/B, `in` → lakh/crore grouping and "L"/"Cr").
Numbers are never invented: the ratio chip and the segment shares are computed from the values given.

## How a frame is made

`lib/estudio/engine.js` runs in the render page. A frame is a pure function of `(scene, t)`:
no `Math.random`, `Date`, timers or network (a test fails if those words appear in the file). Randomness is a seeded generator (`prng`);
the seed of a scene comes from its content hash. A slow push on the content gives every scene movement. Space for captions
is reserved at the bottom (130 px landscape, 300 px portrait for platform buttons).

Every text drawn is measured and recorded with its screen box (after the camera transform). `lib/estudio/check.js` turns
sampled frames into a free layout report: cut-off text (fail), text on text (warning, fail above 50 %), outside the safe margin,
under 21 px, in the caption area, and scenes that do not move. It only reports.

## Rendering (`lib/estudio/render.js`)

`renderFilm(manifest, { outDir, cacheDir, workers, onProgress, signal, timeoutMs })`

1. Each scene's key is a SHA-256 of what it draws (engine version, aspect, theme, seed, type, duration, data). Ids, narration and
   order are not in it, so moving or renaming a scene redraws nothing.
2. Scenes not in the cache are drawn by `workers` pages of one headless Chrome; frames go as PNG to FFmpeg (H.264, CRF 16, BT.709, yuv420p).
3. Clips are joined with FFmpeg's concat (stream copy). Progress is reported per frame; an `AbortSignal` cancels and removes the half-written clip.
4. The page has no network (every request except `data:` is aborted); fonts are bundled (`fonts/inter`, SIL OFL, Latin + Latin-Ext so ₹ draws).

It must run outside the web request: as a `render.define("estudio")` job (lib/render.js) in a later phase, or from a script.
Chrome is found via `ESTUDIO_CHROME`, `HYPERFRAMES_BROWSER_PATH`, `CHROME_PATH` or the usual install paths (the Dockerfile already installs Chromium).

## Cost

Zero API calls in the engine. Compute only.

Measured on a 12-core Windows PC (software canvas, no GPU, machine already ~85 % busy with other work), the six-scene sample film,
45 s, 1350 frames, 1080p:

| shape | workers | wall time | frames/s | file |
|---|---|---|---|---|
| 16:9 | 1 | 78 s | 17 | 13.4 MB |
| 16:9 | 3 | 36 s | 38 | 13.4 MB |
| 9:16 | 3 | 37 s | 36 | 13.7 MB |
| 1:1 | 3 | 23 s | 59 | 10.7 MB |

About 0.8 s of rendering per second of film with 3 workers, so a 3-minute film is roughly 2.5 minutes, and a re-render after
editing one scene costs only that scene. Capture dominates, not drawing (drawing is ~2 ms a frame). Railway's shared vCPUs are not
measured: expect slower, so keep films modest on the web service or use the render worker.

## Tests

`node --test test/estudio.test.js`: engine has nothing non-deterministic; number formatting; seeded random; manifest validation and
sanitising; cache-key rules; the layout check; and, when Chrome and FFmpeg exist, real renders: every scene type in all three shapes
with zero layout failures, identical frames from separate browsers, a real 1080p MP4 checked with ffprobe (size, 30 fps, frame count,
yuv420p), cache hits, and cancel.

## Credit

The idea of a seekable, seeded, code-drawn explainer and of a text-collision check comes from kaomei/explainer-video (MIT). No code was copied.
