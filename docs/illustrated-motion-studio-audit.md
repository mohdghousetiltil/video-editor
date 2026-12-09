# Illustrated & Motion Studio: Phase 1 audit and consolidation plan

Status: audit only. No behaviour changed. Based on a targeted read of the files named below, not a line-by-line read of every file.

## 1. Existing architecture

| | Story pictures (look `book`, "Illustrated") | Ink Motion | Explainer Studio (`/estudio`) |
|---|---|---|---|
| UI | Look of the Story page, `public/explainer.js` (`drawBook`, `planBook`) | Inline sub-mode in the Stickman look (`drawInk`), old `/ink` page still served | `public/estudio.html` |
| Routes | `routes/illus.js` (`/api/illus`) plus `/api/explainer/script` for the script | `routes/ink.js` (`/api/ink`, `/plan`, `/render`, `/:id`) | `routes/estudio.js` |
| Engine | `lib/formats/illus.js` (225 lines), `illus-cards.js`, `illus-story.js` | `lib/formats/ink.js` (375), `ink-font.js` | `lib/estudio/*` (engine 601, manifest 142, director 124, render 162, audio 124, edit 39, check 38) |
| Planner | One text call through OpenRouter (`orFetch`), model from settings | Optional one text call (about 0.01 cr) | Gemini direct, no OpenRouter, injectable for tests |
| Visuals | Image model per scene (up to `MAX_IMAGES` 80, `MAX_SCENES` 110), 5 styles (stick, comic, sketch, paint, flat) | SVG per frame, rasterised by `sharp`, piped as raw video to ffmpeg. Three hard-coded scene builders: `comfort`, `wall`, `climb` | Canvas scenes in a headless page (bar, column, line, versus, stack, maps, diagrams) |
| Timing | Sentence based: `scenesOf`, `timeline`, narration length per sentence, `WPS` 2.45, `PAUSE` 0.35 | Fixed 22 s, 30 fps, 1080x1920 | Per-scene seconds 2 to 40, film up to 900 s |
| Camera | `moveFilter` (ffmpeg zoom and pan per scene) | none (fixed frame) | scene based |
| Cards / graphics | `illus-cards.js`: title, stat, points, steps, compare, definition, drawn with libass, number must appear in narration | `hud`, `endCard` inside `ink.js` | built into the scenes |
| Audio | TTS narration per sentence, mix in `assemble`, loudness target -14 | `synth()` writes `sound.wav` (server made effects) | `audio.js` |
| Storage | `work/illus-films/<id>`, history key `illus-<id>` | `work/ink-films/<id>`, history key `ink-<id>` | its own manifest and cache dir |
| Cost gate | `spend.capBlock()`, user's own buttons, only missing pictures are bought | `spend.capBlock()` | none needed (free) |
| Tests | `test/illus.test.js` | `test/ink.test.js` | `test/estudio.test.js` |

## 2. Duplicate functionality

- Two job maps and two render slots with the same progress/poll shape (`jobs`, `/:id` status).
- Two history registrations (`ink-` and `illus-`) with the same `kind: "story"`.
- Two plan cleaners (`il.cleanPlan`, `ink.cleanPlan`) and two planners.
- Two ffmpeg encode paths (assemble filter graph, rawvideo pipe) and a third in `estudio/render.js`.
- Two sound paths (narration mix, synthesised effects) and a third in `estudio/audio.js`.
- Two on-screen text systems (libass cards, SVG HUD) and a third in the Studio scenes.

## 3. Unique to Story pictures

Script, research and story mode, sentence-to-scene planning, image prompts with a world "bible" and recurring character, image cache that only buys what is missing, five styles, narration per sentence, camera moves, libass explanation cards with the "number must be in the narration" rule, the free timeline report.

## 4. Unique to Ink Motion

Two-bone IK skeleton (`ik`, `figure`, `walkFeet`), backdrop, particles and bursts, the three scene builders, synthesised effects, the block font in `ink-font.js`, frame-by-frame deterministic rendering (`rnd` is a seeded function, no `Math.random` in frames).

## 5. Reuse, adapt, replace

- **Reuse as is:** `ik/figure/walkFeet`, `backdrop`, `particles`, `burst`, `synth`, `ink-font`, `illus.scenesOf/cleanPlan/timeline/moveFilter/assemble`, `illus-cards`, `spend`, `history`, `qcreport`, `clipcheck`, `serveMp4/serveThumb`, `renderSlot`.
- **Adapt:** `ink.scene(plan)` returns `{duration, frame(t), events}`. That is already a renderer interface. It needs fixed W/H lifted to a parameter, and the three builders turned into scene sequences driven by a manifest. `illus.assemble` takes `rows` that are a scene list in all but name.
- **Replace later, not now:** the two planners (merge into one Director), the two job maps, the two history writers.

## 6. Key finding

`lib/estudio/manifest.js` already is a validated scene manifest (`normalise()`, per-scene content hash cache key, limits, aspects) with a Director (`director.js`) that is injectable for tests, plus a renderer, audio and cache. It is the closest thing to the shared manifest the brief asks for. The consolidation should extend it, not invent a fourth one.

## 7. Recommended unified architecture

One project record and one manifest (extending `estudio/manifest.js`):

- Scene fields from the brief (`scene_id`, order, beat, narration text and times, duration, `renderer_type`, `render_configuration`, character and environment ids, camera, captions, card, sound effects, transitions, QC and render status).
- Renderer registry with a common interface `{ id, canRender(scene), cost(scene), render(scene, ctx) -> clip }`, starting with:
  - `procedural_stickman`: wraps `ink.js` figure/IK/backdrop, new generic actions (walk, sit, climb, slip, talk, point...) as reusable functions, the three templates become scene sequences.
  - `generated_illustration`: wraps `illus` image path and cache.
  - `code_graphic`, `animated_diagram`: wrap Studio engine scenes.
  - `explanation_card`: wraps `illus-cards`.
  - `composite_scene`: illustration or procedural background plus a stickman layer (needs the stickman layer to render with transparency, which the SVG path already supports).
- One Director (Gemini direct, injectable) that outputs the manifest, choosing a renderer per scene by clarity, cost and continuity. Rule enforced in code: never choose a paid renderer when a procedural one can show the scene.
- One timeline: narration timing from `illus.timeline`, camera from `moveFilter` generalised to all clips, one audio mix (narration, effects, ducking).
- One export through the existing ffmpeg assembly, per-scene clip cache keyed by the manifest hash.
- QC V2 and Intelligence extended with per-renderer checks (frozen character, missing object, scene timing for procedural; missing image, aspect for illustrated).

## 8. Conflicts with the brief that need your decision

1. **OpenRouter.** The brief says route planning away from OpenRouter if a direct provider exists. Story pictures currently plans through OpenRouter. Estudio's Director uses Gemini direct. The unified Director would use Gemini direct (the approved direct provider). That changes which provider answers Story pictures planning.
2. **Paid pictures stay user-approved.** Kept as is: no auto-generate, no auto-regenerate.
3. **22 s limit.** Lifted by taking duration from the manifest. Ink's 22 s stays as a template.
4. **Narration optional.** Story pictures currently needs narration for timing. Silent mode needs a text-length based timing fallback.
5. **Hybrid compositing.** Only illustration background plus stickman layer plus card is realistic in the first pass. Arbitrary layering is not promised.

## 9. Data migration risks

- History entries `ink-<id>` and `illus-<id>` and their folders must keep working. Plan: read-only adapters that turn a saved plan into a manifest on open; folders and ids untouched.
- Saved Story page state (`X.opts`, `bookStyle`, `bookStory`, `bookCards`, `bookAspect`) must map to manifest settings without loss.
- Ink saved plans (`template`, `accent`, `title`, `mindsets`, `ending`) map one to one to a template sequence.

## 10. Regression risks

- `explainer.js` is 719 lines and is shared by the 2.5D, Map and Stickman looks. Changes need to stay inside the Stickman branch.
- Estudio tests (`estudio.test.js`) and Ink and Illus tests must stay green; the full suite was 396 of 398 last run (the 2 failures belong to another session's work).
- Rendering cost: composite scenes multiply frame work. Needs the per-scene clip cache first.

## 11. Suggested order (each step shippable, old paths kept until the end)

1. Manifest extension and adapters (read-only, no UI change), with tests.
2. Renderer registry and the `procedural_stickman` renderer wrapping `ink.js`, three templates as sequences, deterministic frame test.
3. Wrap `illus` as `generated_illustration` and `illus-cards` as `explanation_card`.
4. Unified Director (Gemini direct, mocked in tests) with the renderer-choice rules.
5. Timeline, camera and audio through one path; per-scene cache; export.
6. One studio UI inside the Stickman look (scene list editor, preview, cost approval).
7. QC V2 and Intelligence hooks; migration adapters in History; regression pass.
8. Only then remove the duplicate paths.

Nothing here is built yet.
