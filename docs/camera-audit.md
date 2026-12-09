# Camera Intelligence: audit (2026-12-09)

Read-only. Nothing was generated, no money was spent, no code was changed. This is the audit step of roadmap section 21.

## 1. What VD0 already has

| Area | Where | What it does today |
|---|---|---|
| Camera choice | `routes/story.js:515`, `lib/orchestrator.js:127`, settings `camera` | Two settings: Fixed shot or Moving shot. When moving, the planner is told to give "most scenes one smooth, motivated camera move". The move is words in a prompt, not a structured field. |
| Camera wording | `lib/motion-behaviours.js:24` (`CAMERA`) | Eight phrases: fixed, controlled, handheld, tracking, pan, tilt, push-in, pull-back. Used for influencer motion on the Poses and Motion pages only. |
| Transitions | `lib/orchestrator.js:8` | Cut, fade, dissolve, whip (`smoothleft`), zoom, flash, applied when stitching with ffmpeg xfade. |
| Start frames | `server.js:783-842`, `lib/providers.js:45` | First and last frame images are sent as `frame_images`. Used by Storyboard stills, UGC and saved influencer pictures. |
| Reference pictures and video | `server.js:795-813` | Up to 4 `input_references`; a video reference is accepted only as a driver clip or video link on the Motion page. |
| Camera measuring | `lib/clipcheck.js:92-134` | For each pair of frames, finds the best pan and zoom that explains the change, and reports how much movement is the camera's and how much is left for the subject. Raises a "camera-only" note when little else moves. |
| AI review | `lib/review.js:14` | Scores "camera" 1–10 and flags a shot that looks the same as an earlier one. Optional and paid. |
| Capability table | `lib/capability.js` | `videoReference`, `firstFrame`, `lastFrame` per model, each marked listed, described, measured or unverified. |

## 2. What blocks the proposed technique

The technique is one start frame (what the shot looks like) plus a camera-only reference clip (how the camera moves).

1. **A start frame deletes the reference list.** `server.js:817`, `:822` and `:833` run `delete body.input_references` whenever a start frame is set ("frame_images takes precedence anyway"). So VD0 can never send a start frame and a reference video together. This is the first thing to change, and only for models proven to accept both.
2. **Reference videos have no camera role.** The only video reference is a driver clip for a person's movement, taken from an upload or a link. There is no library of camera clips and no "use this only for the camera" prompt.
3. **No structured camera field.** The shot schema carries a camera angle and a free-text move, with no type, direction, speed, duration or framing. Nothing can be matched to a library clip or checked afterwards.
4. **The camera measurement throws away direction.** `pairMotion` finds the best shift (`dx`, `dy`) and zoom (`z`) but only the amount is returned. The direction needed to check "did it track left?" is already computed and simply not kept.
5. **Camera clips would need public hosting.** A video reference must be a link the provider can reach. Today that means the secure tunnel (`server.js:777`), so clips in R2 would need signed links.

## 3. Which models could take it (OpenRouter's live list, today)

Models that list video as an input, a first frame, and are not edit-only or avatar models:

| Model | Inputs | First / last frame | Notes from the listing |
|---|---|---|---|
| alibaba/happywan, happywan-prime | text, image, video, audio | both | Description says reference-to-video guided by up to 50 references. Tasks: generate, edit, extend. Extra parameter: `reference_task_type`. Video input is billed per second. |
| alibaba/wan-3.0, wan-3.0-prime | text, image, video, audio | both | No extra parameters. |
| bytedance/seedance-2.0, fast, mini, 2.5, 2.5-flash | text, image, video, audio | both | VD0 already notes Seedance takes stylised, not realistic, faces. |
| google/gemini-omni-1.2-flash | text, image, video | both | Tasks: generate, edit, extend. |
| minimax/hailuo-3 | text, image, video, audio | both | |
| black-forest-labs/flux-3-video | text, image, video | both | Most expensive. |
| x-ai/grok-imagine-video | text, image, video | first only | |

**This is only what the listings say.** None of them says a start frame and a video reference can be sent together, or that the video is read as camera movement only. That has to be tested per model. In VD0's own capability table every one of these is "unverified" or "described" for video reference.

## 4. Gaps against the roadmap

- Camera vocabulary (track, crane, push, whip, dolly, orbit, low follow) with direction, speed and framing: not built.
- Camera-reference library in R2 with metadata and licences: not built (R2 exists only as `lib/objstore.js`, shared render files).
- Camera adherence check: partly possible, see 2.4. Needs the direction kept and a planned move to compare against.
- Consistency checks of characters and locations between generated clips: not built (only the optional AI review).
- Candidate, upscale and larger remake as separate priced steps: not built; today one resolution is chosen per job.

## 5. Suggested order, smallest and cheapest first

1. **Free, no models:** keep `dx`, `dy`, `z` from `pairMotion` and report the dominant move (left, right, up, push, pull, still) per clip. Show it in QC and History. Build a small test from synthetic clips made with ffmpeg.
2. **Free:** a structured camera field on each shot (type, direction, speed, size) written by the Director, with the existing eight phrases extended. The words in the prompt are generated from it. No change to generation.
3. **Free:** a few original camera-only reference clips made with ffmpeg from our own pictures (pan, push, crane), kept in R2 or the data folder, with licence "ours".
4. **Paid, needs your approval:** one small test per candidate model (about $0.30–$1.00 at 480p), start frame plus camera clip, to see whether it works. Only a model that passes gets the "start frame with reference video" path switched on. Nothing is switched on for a model by default.
5. **After step 4:** the camera QC against the planned move, character and location checks, and the priced candidate, upscale and remake steps.

## 6. Risks

- The technique is one person's result with one model; it may not carry over, or may copy the reference clip's contents.
- Reference video is billed per input second on HappyWan, so camera clips should be short (2–4 s).
- Real faces: some models refuse or distort real people in reference footage (Seedance did in our Clipper test). Camera clips should contain no people.
- No automatic regeneration or model switching at any step.

## 7. Phase 1 result (2026-12-09)

Built, free, no AI calls, no changes to any generation request:

- **`lib/camera.js`**: the structured camera description (33 moves, speed, intensity, distance, height, angle, framing, tracking, foreground, background, depth, duration, start and end composition, purpose, with checks and clear errors); `recommend()` picks a move from the story beat and can be overridden; `prompt()` writes the camera part of a prompt from the structure, one movement sentence, with the "camera clip is for movement only" clause added only when the model's support is proven, otherwise a visible fallback note; `adherence()` compares a planned move with a measured one.
- **`lib/clipcheck.js`**: the clip check now keeps where the camera went (sideways, up or down, in or out), how steady it was and where a hard cut happened. `assess()` accepts `expect.camera` and adds findings with confidence and evidence; a deliberately static shot is not a defect. Measurement version raised, so cached clip checks are measured again once, for free.
- **`lib/capability.js`**: `cameraReference` and `startFrameWithVideoReference` exist for every model and read "unverified"; `referenceUsable()` refuses them until a model is measured.
- **`test/camera.test.js`**: 8 tests, 3 of them on real ffmpeg-made clips with known moves (track left and right, crane up and down, push and pull, still, shake, a moving subject with a still camera, a hard cut).

**Not connected yet:** nothing writes a camera description into a shot, nothing passes `expect.camera` to the clip check, and nothing shows the result. Those are Phases 2 and 5. No reference-video path exists; Phase 3 needs the paid model test first.

**Limits:** a sideways track and a pan, or a dolly-in and a digital zoom, look the same to this measure. It reports direction and rough speed, not how the camera was built. Tested on synthetic clips, not yet on real generated footage. Speed bands (slow, medium, fast) are first guesses.

## 8. Phase 3 result (2026-12-10)

Built: `lib/camera-refs.js` (free, original camera-only clips made with ffmpeg from a generated texture, each measured by the clip check and kept only if it reads as its move; stored in `data/camera-refs/`), routes `GET /api/camera/refs`, `POST /api/camera/refs/make`, `GET /api/camera/refs/<id>.mp4`, a reference picker in the Story shot editor, and the server path that attaches a reference clip as `input_references` only when the model's support is proven AND the server has a public address AND no start frame is set. Otherwise the written direction is used and the reason is stored in the shot's history record.

Not done / unverified: no model has been shown to follow a camera-only reference (the attach path has never run against a real provider); uploading your own reference clip, and a rights check for it, is not built; clips are on local disk, not R2; the server still drops reference clips whenever a start frame is set; only moves made of sideways, up/down or in/out are drawn (no orbit, handheld or whip).

## 9. Phase 4 and 5 result (2026-12-10)

Phase 4: the Story page sends each shot's planned camera to the stitch-time clip check; the QC report shows planned move, measured move and a 0 to 100 score per clip, plus findings (wrong way, no move, too strong, too weak, shaky, a cut) with severity, confidence and evidence. Phase 5: the planned move and the measured result are stored with each shot's Intelligence record, and Intelligence shows, per move and per model, how many shots, the mean measured score, wrong-way and no-move counts, and how you rated them (a separate number, shown only with at least the minimum number of ratings).

Limits: a dolly-in and a digital zoom, and a pan and a track, look the same to the measure; findings carry no timestamp inside the clip; only shots with a planned move are counted; nothing here has been checked against real generated footage, only ffmpeg-made clips; no AI is used to judge camera movement.
