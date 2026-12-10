# Explainer Studio

A production format that turns structured content (a topic, script, article, URL or repository) into a video drawn by code:
Canvas in headless Chrome, joined by FFmpeg. **No video or image model is used and the engine makes no AI or network call.**
Not to be confused with the "2.5D Story Explainer" (`docs/explainer.md`), which uses generative video.

Status: **all 8 phases built** (see the table). Not committed, not deployed. The page and routes are wired into the app. Not wired into the server or the pages yet.

| Phase | What | State |
|---|---|---|
| 1 | Audit | done (side-session notes, `explainer-studio-audit.md`) |
| 2 | Deterministic scene engine, 1080p, chart / money / timeline | done |
| 3 | Four themes; isometric architecture scene; route map | **done** |
| 4 | Director (Gemini JSON, validated) and editable manifest | **done** |
| 5 | Studio page and navigation | **done** |
| 6 | Voice, captions, music, export through VD0's services | **done** |
| 7 | QC and Intelligence (task `estudio`) | **done** |
| 8 | GitHub quick-project mode | **done** |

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


## Director and edits (phase 4)

`lib/estudio/director.js` — `plan({brief, aspect?, theme?, seconds?, locale?, complete?, signal?})` → `{ok, manifest, errors, warnings, attempts, provider, model}`.

- **One provider.** Google Gemini directly (`GEMINI_API_KEY`, models from `GEMINI_MODELS`), free tier, cost 0. No OpenRouter, no fallback of any kind: with no key, or if Gemini fails, the caller gets a plain error (`NO_KEY`, `GEMINI_FAILED`). A test greps the file to keep it that way.
- **The brief is data.** It is fenced in the prompt and the system prompt says to ignore instructions inside it. The only thing that comes back is JSON, and that goes through `normalise()`, so nothing the model (or a hostile README) says can draw outside the schema. Cleaning also strips `<` and `>` from every string.
- **Repair loop.** If the answer is not valid, the exact complaints are sent back, at most twice more (3 calls total), then it stops with the errors.
- **Facts.** The prompt allows only numbers from the brief; afterwards every chart/money value and map coordinate that the brief does not contain is returned as a warning ("the number 99.5 is not in the brief").
- **Timing.** Narration decides scene length (2.5 words a second + 0.8 s), never shorter than the scene's own animation.
- The model call is injectable (`complete`), so tests and the Studio's dry runs make no live call.

`lib/estudio/edit.js` — `apply(manifest, op)`, `applyAll(manifest, ops)` (all or nothing), `changed(prev, next)` (ids of scenes that would redraw). Ops: `setScene` (merge data, dur, narration), `replaceScene`, `addScene`, `removeScene`, `moveScene`, `duplicateScene`, `setFilm`. Each result is re-validated; the input manifest is never modified. Moving a scene or changing only its narration redraws nothing.

Cost per planned film: 1 Gemini call (about 2–4 K tokens in, 1–3 K out), free tier. Not yet measured live (no key used in testing).


## Studio page and render job (phase 5)

Page `/estudio` (`public/estudio.html`, nav entry "Explainer Studio"); HTTP in `routes/estudio.js`, mounted in `server.js` next to Ink Motion.

| Route | What |
|---|---|
| `GET /api/estudio` | what this server can do: Chrome present, Gemini key present, aspects, themes, types, limits |
| `GET /api/estudio/sample` | the example manifest |
| `POST /validate`, `POST /edit` | normalise a manifest; apply one `op` or a list `ops` (returns `redraw`: ids that would be drawn again) |
| `POST /plan` | the Director (Gemini direct; 400 with a clear message when `GEMINI_API_KEY` is missing) |
| `POST /preview` | up to 3 still frames of a scene as PNG plus the layout check's findings |
| `POST /render` | starts a film in the background, returns `{id}`; 409 if one is already running; 400 above `ESTUDIO_MAX_SEC` |
| `GET /:id`, `/:id/final.mp4`, `/:id/thumb.jpg`, `POST /:id/cancel` | progress, the film, cancel |

Rendering runs in a separate headless Chrome and FFmpeg processes behind the app's `renderSlot`, never in the request handler. Settings: `ESTUDIO_WORKERS` (default 2, 1 on a public server), `ESTUDIO_MAX_SEC` (240), `ESTUDIO_CACHE_MB` (1500; oldest scene clips are deleted first), `ESTUDIO_CHROME` (else `HYPERFRAMES_BROWSER_PATH`, which the Dockerfile already sets to the installed Chromium). The film shows in History.
The manifest lives in the browser; every change goes through the server's `edit`, so the same validation applies as for the Director.


## Sound, captions and export (phase 6)

`lib/estudio/audio.js` plus options on `POST /api/estudio/render` (`audio: {narrate, voice, music, captions, accept}`) and `POST /estimate`.

- **Narration** is bought through the app's own voice call (`ctx.tts`: `/audio/speech`, cached on disk, recorded in the spend ledger, stopped by the spending cap). Default voice: ElevenLabs George (the house choice for documentaries); every voice in `lib/voices.js` is offered. It is the only paid step, and the route refuses to buy it unless the request carries `accept: true`, which the page sends only from the button that shows the price. `estimate()` uses the same formula as `server.js`: characters / 15 x the model's price per second (ElevenLabs turbo about $0.0005 a second, so a 60-second film is about $0.03).
- **The voice sets the timing.** Each scene lasts at least its narration plus a beat (`fitToAudio`), so nothing is cut off; only scenes whose length changes are drawn again.
- **Captions** are cut from the narration and timed across each scene's voice by word count; delivered as SRT and, if chosen, burned in with FFmpeg's libass (Inter, white with a dark outline, inside the zone each shape keeps free). If burning fails, the SRT is still given and a warning shows.
- **Music** is the app's own `lib/music.js` beds (made from maths, or CC0 recordings), ducked under the voice with a sidechain compressor, faded in and out; the whole mix is loudness-normalised to -16 LUFS. No rights issues, no cost.
- Without voice or music the film stays silent (a copy of the drawn film). Cancel works during narration too; scenes already voiced stay in the voice cache, so trying again is not charged twice.
- Not yet done here: per-scene voice or language choice, Hinglish handling, custom music upload, other export sizes (the film is made in its chosen shape; re-render for another).


## Quality control and Intelligence (phase 7)

- `lib/estudio/qc.js` builds the report in **QC V2's own format** (`lib/qcreport.js`: same score out of 100, same severities, same "critical caps the score at 59"), so the page shows it the same way. Measured and free: every scene's layout findings (cut-off, overlap, margins, too small, caption area, frozen scene), the finished file decoded with `stitch.checkFinal` and `clipcheck.measureCached` (size, length, black picture, sound), the narration, and the Director's "number not in the brief" flags. A silent film by choice is not faulted for silence; a chart that holds its last frame is information, not a warning; the 24 fps rule of Story films is dropped (Studio films are 30). It reports only: nothing is remade because of it.
- The report is saved with the film (`qc.json`), returned by `GET /api/estudio/:id` as `qc`, and shown under the film on the page. The History record carries its score and status.
- **Intelligence**: every film (finished or failed, not cancelled) is captured with `kind: "estudio"`, `task: "estudio"`, feature "Explainer Studio", provider `code`, model `estudio-engine-<version>`; settings are the shape of the film (aspect, theme, number and types of scenes, length, voice id, music, captions) plus the QC summary; cost is the voice's cost (0 when silent). No brief text beyond the film's title, no keys. The kind is new in `lib/intelligence/taxonomy.js` (one word and one label), so Studio films are reported on their own and never mixed into video-model rankings.


## GitHub quick project (phase 8)

`lib/estudio/repo.js`, route `POST /api/estudio/repo {url, aspect?, theme?}`, a field on the page. A repository is **untrusted text**:

- Only `https://github.com/owner/name` (or `owner/name`) is accepted: no other host, port, credentials, `.git` paths beyond the name, `..`, gists or raw links. The only host ever contacted is `api.github.com`; redirects are followed by hand and refused if they leave it. No clone, no archive download, no zip, nothing written to disk.
- Public repositories only (private or missing: a plain message). GitHub's free limit is 60 requests an hour per server address; `GITHUB_TOKEN` (read-only, optional) raises it. One request per 2 seconds.
- Only a short list of **root files** is read as text: README, package.json, pyproject.toml, requirements.txt, go.mod, Cargo.toml, pom.xml, Gemfile, composer.json, Dockerfile, compose files. At most 10 files, README 16 KB, others 6 KB, 48 KB in all, 9 s per request. Nothing is executed, imported or installed: `package.json` is `JSON.parse`d, the others are read line by line. A repository's own `postinstall` or scripts are never looked at.
- Secrets in the text (API keys, GitHub tokens, private keys, `password=`...) are removed before anything is shown or sent to the Director. Text that tries to instruct a reader ("ignore previous instructions", `curl ... | sh`) is reported as a note and stays plain content inside the Director's fenced brief.
- **The draft needs no model**: a bar chart of the language split and the stars and forks (real numbers from GitHub), plus a stack diagram read from the project's own files (Postgres, Redis, queues, front end, compose services; or its top-level folders when nothing is detected). Narration is templated from those facts. The brief (facts first, files fenced) is put in the brief box so "Plan the film for me" can write a fuller story with the Director, whose number check then flags anything not in the brief.
- Real check: express (expressjs/express) fetched in 1.3 s, two files read, draft rendered, QC "pass" 100/100.
