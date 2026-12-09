# Zelva-inspired cinematic production: Phase 1 audit (2026-12-10)

Read-only audit. No production behaviour was changed. No paid call was made, and HappyWan has not been tested.

## 1. Start frame plus camera-only reference: why it is dropped

**Behaviour:** when a shot has a start frame, any reference clip or reference image is removed from the provider request.

**Exact code (`server.js`, the `/api/generate` handler):**
- Storyboard still as start frame: `if (sf && !body.frame_images) { body.frame_images = [...]; delete body.input_references; }`
- UGC composed start frame: `body.frame_images = [...]; delete body.input_references;`
- Saved influencer picture as start frame: `delete body.input_references; // frame_images takes precedence anyway`
- Chained shot (`frame_from_job`): sets `frame_images` and keeps references, so this one path does not drop them.

**Why it exists:** none of the three deletes is a provider validation. The comment says "frame_images takes precedence anyway", an assumption from the first commit (git history: "Initial commit", then "Theme Lock, storyboard pictures"). It is an old workaround, not a documented limit. It sits in the backend, so fixing the frontend alone would change nothing. The Story page also sends the start frame as a still id, so every Story shot with a picture hits the first delete.

**What providers say (OpenRouter's public video-model listing, read today, free):** several models list both `first_frame` / `last_frame` roles for images and a `video` input type: HappyWan, HappyWan Prime, Wan 3.0, Wan 3.0 Prime, Seedance 2.0 / 2.0 Fast / 2.0 Mini / 2.5 / 2.5 Flash, Gemini Omni 1.1 / 1.2 Flash, Flux 3 Video. HappyWan and Prime also list an `audio` input and an `allowed_passthrough_parameters` entry `reference_task_type`, which may decide what a reference video is used for. Models listing no video input at all (Veo 3.1, Hailuo 2.3, Runway Gen-4.5, HappyHorse, Grok 1.5) cannot take a camera reference.

**Not verified:** a model listing both inputs does not prove the API accepts them in one request, or that the video is read as camera-only. The listing says what each input type is; it does not say the combination works. Nothing here has been run.

**Tests needed:** request-construction tests with a mocked provider (no spend) for: start frame alone, reference alone, both on a model listing both, both on a model that does not, an unverified model. One approved paid test per candidate model for real behaviour.

## 2. Other findings

| Area | Today | Gap |
|---|---|---|
| Transitions | 8 in `lib/orchestrator.js` (`cut, fade, dissolve, whip, zoom, flash, dip, glitch`), made with ffmpeg `xfade` in `lib/stitch.js`. `whip` is `smoothleft`, 0.3 s | Left only, a plain wipe, no motion blur, no direction choice, no matching to the camera move of the shots either side. Whole-frame lengths and "never a 0.04 s xfade" rules must be kept |
| Captions | One caption or title per scene (`routes/story.js`, ffmpeg `drawtext`, white, 5 words max, Anton font), chosen by the Orchestrator | No word-by-word captions, no yellow style, no word timing |
| Word timing | None. The only speech check asks a text model what words were said (a paid call); `lib/narration-graphics.js` times cards by an estimated 2.45 words a second | Whisper is not installed here (no `whisper`, `faster-whisper` or `demucs`). Word times need a local Whisper (free, a large install), a TTS provider that returns word times, or an estimate. Needs your decision |
| Characters | A Story keeps a cast of characters with a locked reference picture, a bible text, voices and a character-update step | No labelled multi-view character sheet (front, 3/4, expressions), no per-shot character ids sent as roles, no approval status per view |
| Locations | One shared world and style text; Map and Illustrated looks have their own scene pictures | No per-location reference, no location ids on shots |
| Reference roles | Generic `input_references` (image or video) | No role field; the camera clip, character sheet and environment are not told apart in the request |
| Resolution | Per-model `res` lists in `lib/models.js`. 480p exists for HappyWan, HappyWan Prime, Wan 3.0, Seedance 2.0 / Fast / Mini / 2.5 / Flash, Grok, Hailuo 3 Max. Veo 3.1 and HappyHorse have no 480p | The Story page has one resolution picker (480p / 720p) for the whole film. No preview-then-approve-then-upgrade flow per shot |
| Camera | Done: structured camera, free QC, reference library, Intelligence (docs/camera-audit.md) | Whip direction does not use it yet |
| Push-in limit | Zoom is measured by QC (about 0.012 per second threshold) | No 2x limit in planning |

## 3. Capability matrix (from the listing, unverified in use)

| Model | Start frame | Video input | 480p | Combination verified |
|---|---|---|---|---|
| HappyWan, HappyWan Prime | yes (first, last) | yes | yes | No (never tested; paid test not authorised) |
| Wan 3.0, Wan 3.0 Prime | yes | yes | yes | No |
| Seedance 2.0, Fast, Mini, 2.5, 2.5 Flash | yes | yes | yes | No |
| Gemini Omni 1.1 / 1.2 Flash, Flux 3 Video | yes | yes | no 480p listed | No |
| Veo 3.1 family, Hailuo 2.3, Runway Gen-4.5, HappyHorse, Grok 1.5 | yes | no | varies | Cannot |

## 4. Plan, in your priority order

1. **Reference roles and the combined input (free to build, mocked tests).** A role field on every reference; the three deletes replaced by a capability gate that keeps both inputs for a model that lists both, and says so out loud for one that does not. Nothing is sent to a real model until you approve a test, and the capability stays "unverified" until then.
2. **Zelva Director preset (free).** Story-wide camera plan from story beats, using the existing camera engine.
3. **Whips (free).** Left, right, up, down, with blur, picked from the camera move on each side. ffmpeg only.
4. **Yellow captions (free once word times exist).** Needs a word-time source: your decision.
5. **Character sheet and location references (free to build, image generation costs money when used).**
6. **Preview-first (free to build).** Per-shot approve, then upgrade; honest about models without 480p.

Stopped here, as the brief says, for your go-ahead before any change to production generation.

## 5. Phase 2 result (2026-12-10)

Built (free, mocked): `lib/references.js` (ten reference roles, each with a stated job and file type; `gate()` for what may travel with a start frame; `instructions()` for the role wording in the prompt). `server.js`: the three silent `delete body.input_references` lines are gone; a start frame together with references now goes through the gate. By default nothing changes for a shot (references are still held back), but each held-back reference is now reported in the response `note`, `references` and the shot's Intelligence record. A camera-motion clip, or character images, travel with a start frame only when that exact model-and-mix has been measured, or when the owner sets `allow_combined_refs` on one request (an approved test, marked "unverified test" in the report). A model with no video input or no start frame can never get the combination.

Verified: 9 new tests with mocked providers. Not verified: no real model has received both inputs; the gate's "measured" path needs a record under `<model>#startframe+video` that nothing writes yet (it will be written by an approved test); the Story page has no switch for `allow_combined_refs` yet; character sheets and environments are not yet created as roles by the UI (Phase 5).

## 6. Phase 3 result (2026-12-10)

Built (free, deterministic): `lib/cinematic.js` (story-wide camera plan from each shot's story beat, with settings for intensity, rhythm, tracking, whip, framing, opening, ending and push-in limit), `POST /api/camera/cinematic`, and a "Director style" panel on the Story page (Standard / Zelva Cinematic: plan, review, Apply). The plan changes nothing until Apply, and Apply writes only each shot's Camera move, which stays editable. Rules checked while planning: no more than the push-in limit (default 2x; slows the move, or warns when even the slowest goes past), no pull-back for a close-up, no same move three times in a row, sideways tracks alternate but keep direction inside a scene, a long shot for the chosen rhythm is noted. Whip suggestions are made (direction matched to the shot's move, none into or between dialogue, none inside a carrying-on scene) but are only shown; they are applied by Phase 4.

Not done: the plan is not saved with the story; "use camera reference" is a setting only, the shot still decides; visual rhythm is a note, not an automatic split; nothing here has been judged on real films.

## 7. Phase 4 result (2026-12-10)

**Whips (built, free):** four directional transitions (`whip_right`, `whip_left`, `whip_up`, `whip_down`, 0.33 s) in `lib/orchestrator.js`, drawn with ffmpeg `xfade` and a directional blur (`dblur`) only while the swing lasts (`lib/stitch.js`). Tested on real clips: the old shot leaves the way the name says, frame counts are exact, no black flash, audio matches picture. Applying the Zelva plan sets the transition into the next shot from the plan's whip hint (direction matched to the shot's move; never into a conversation or a scene that carries on). The existing 8 transitions are unchanged.

**Yellow word-by-word captions (built, free):** `lib/captions.js` and a "Captions: Yellow word-by-word" choice in the Director panel. Groups of 1 to 4 words, never across a sentence end, the spoken word in yellow and the rest white, Anton font, low on the picture (9:16 at 78% of the height, 16:9 at 84%, 1:1 at 82%), movable out of bands that must stay clear, readable minimum hold, burned in once with libass during stitching, checked like every other step, and skipped with a warning if it fails.

**Timing is the honest limit:** no word-level timestamps exist in VD0 (Whisper is not installed and the voice provider returns none). Captions take word times from a cue when one carries them (measured), otherwise the words of each line are spread over the time that line is heard, by word length with pauses at punctuation, and the film's warnings say the captions are "estimated". To get exact timing, a speech-alignment tool has to be installed (decision pending); the caption code already accepts its output.

**Not done:** captions follow narration and dialogue lines, not face positions (an avoid-band can be given but nothing detects faces); no whoosh sound is added to a whip; the AI planner may also choose a whip on its own; no sample film was rendered end to end (tests use short generated clips).
