---
name: case-file-story
description: Turn a topic into a researched script, then the user's voiceover into a Vox-style collage explainer drawn fully in code - halftone paper cut-outs, ransom-note numbers, felt-marker ink, yellow paper tags and FIG cards on a grey paper wall, a moving camera, travel/slide/push transitions, an evidence board with polaroids and red string, CC0 sound effects and a faint music bed. For true crime, mysteries, disasters and history.
---

# Case file story

A Vox-style print collage with a calm documentary mood: everything sits on a cool grey paper wall lit by one soft beam of light, and every object on it is a printed cut-out - black-and-white halftone with a white scissor edge - that slaps down and jitters slightly, animated on twos. Big numbers land as ransom-note letters, felt-marker arrows and circles are drawn on live, and places get yellow paper tags. Scenes are paper dioramas built for each story (in the example: a jet taxiing past a control tower in afternoon daylight), big editorial dates and numbers typed in a high-contrast serif with yellow highlighter, and an evidence board of polaroids, tape, pushpins and red string where a red marker circles the key face. The camera is always moving, and scenes are joined by three motion-blurred transitions: travel along the wall, a new sheet sliding over, and a push into the next shot. Under the voice: soft paper, tape, marker and whoosh effects and a faint dark music bed.

Everything is drawn in code (Python, pycairo, numpy, OpenCV, Pillow, FFmpeg). No AI images, no stock footage. `scripts/` holds a complete working example, "The Man Who Jumped" (D.B. Cooper, 36 s, 16:9). Copy it into the working folder and adapt it; do not rewrite the kit from scratch. Copy its structure, not its story or shots.

## 1. Topic -> script (the user can stop here)

- The user sends a topic, or asks for pitches. If asked, pitch 3 true stories that suit the look (a mystery, a crime, a disaster, a vanished person, an unsolved case), each with its hook, the main person, the one big TRUE number, the scenes it would give the evidence board, and a title that hides the ending.
- Ask, if not already said: frame (16:9 or 9:16) and length (Short ~30-40 s, the default, or long 2-4 min). Ask every time; there is no default frame.
- Research with web searches before writing. Prefer primary sources and reputable institutions (FBI, museums, national archives, encyclopaedias, major newspapers). Separate facts from claims ("he says he has a bomb"), hedge anything disputed, and do any arithmetic yourself (say so if a number on screen is your subtraction).
- Write the script: one short sentence or two per line, one line = one scene. A dated opening line ("November 24th, 1971.") works as an on-screen title card even if the voice skips it. No AI-sounding phrasing: no "not X but Y", no forced lists of three, no one-line morals. No invented quotes, dialogue, numbers or details.
- Show: the script one line per scene; word count and estimated duration (about 2.6-2.9 words per second for this calm read); a table of what each line becomes on screen; facts and notes (disputes, what you left out and why); sources with links; recording tips (calm, slightly dark documentary pace; a pause between lines; a longer beat before the big moment). Then wait for the voiceover.

## 2. Setup (after the voiceover arrives)

Copy `scripts/` into the working folder, put the voiceover there as `vo.mp3` and the script as `script.txt` (one line per scene, exactly as shown to the user). Then:

```bash
pip install --break-system-packages pycairo pocketsphinx numpy opencv-python Pillow
mkdir -p fonts && cd fonts && B=https://raw.githubusercontent.com/google/fonts/main
curl -sfL -o playfair.ttf "$B/ofl/playfairdisplay/PlayfairDisplay%5Bwght%5D.ttf"
curl -sfL -o playfair_i.ttf "$B/ofl/playfairdisplay/PlayfairDisplay-Italic%5Bwght%5D.ttf"
curl -sfL -o elite.ttf "$B/apache/specialelite/SpecialElite-Regular.ttf"
curl -sfL -o marker.ttf "$B/apache/permanentmarker/PermanentMarker-Regular.ttf"
curl -sfL -o oswald.ttf "$B/ofl/oswald/Oswald%5Bwght%5D.ttf"
curl -sfL -o caveat.ttf "$B/ofl/caveat/Caveat%5Bwght%5D.ttf"
curl -sfL -o anton.ttf "$B/ofl/anton/Anton-Regular.ttf"
cd .. && npm pack @fastmotion/sfx --silent && mkdir -p sfxkit && tar xzf fastmotion-sfx-*.tgz -C sfxkit --strip-components=1
```

`sfxkit/` is SFX Kit by Wyzowl, 320 sounds, CC0 (read `sfxkit/LICENSE-SOUNDS` to confirm). `sfxkit/sounds.json` describes every sound: what it is for, its loudness and its sync point.

## 3. Files

| File | What it does | Change for a new story |
|---|---|---|
| `align.py` | `python3 align.py vo.mp3 script.txt` -> `timing.json` (word times; lines the voice never says are marked on-screen only) | nothing |
| `lib2.py` | frame size (`W, H`), palette, `cue()`, sprites, `place()` with shadows, typed text, highlighter, red marker ink, `apply_cam`/`keyed`/`handheld` camera, `tr_travel`/`tr_slide`/`tr_push` transitions, vignette | `W, H` for 9:16 |
| `collage.py` | the print-collage layer: `cutout()` (halftone + scissor edge, optional kept accent colour), `ransom()`, `marker()` felt-marker ink with boil (+ `arrow_strokes`, `ellipse_pts`, dashed paths), `yellow_tag()`, `fig_card()`, `print_finish()` (paper fibres, creases, boiling specks) | normally nothing |
| `wall.py` | the grey paper wall with one soft drifting beam (`wall(t)`); `beam()` and `gobo()` (window bars) for variations | normally nothing |
| `props.py` | code-drawn props: three-engine jet with lowering rear stairs, control tower with beacon, cash bundles, parachute packs, note, briefcase, falling man, canopy, storm clouds, pushpin, tape, black typed tag, polaroid, red string, pencil-sketch suspect, b/w "photos" of props, `photo_from_file()` for user uploads | add the story's props |
| `cooper.py` | the example: cut points, six scene functions, per-scene camera keys, the transition plan (`TRANS`), the evidence-board camera, `frame(f)`, `plan_sfx()` | copy as `<story>.py`, write the new scenes |
| `audio.py` | places SFX Kit sounds on events (`MAP`), an original ambient music bed, ducking, loudnorm to -14 LUFS / -1.5 dBTP | add event names to `MAP` |
| `render.py` | `SCENE=<story> python3 render.py` -> `out/<story>.mp4` (2 workers) | nothing |
| `sheet.py` | QC contact sheet: `python3 sheet.py 40,300,700 sheet.png <story>` | nothing |

## 4. The look (keep it)

The collage layer is what makes it Vox-style. Never ship clean flat vector:
- Every prop and character is a printed cut-out: draw it in cairo, then `C.cutout()` it (b/w halftone, 45-degree dot screen, rough white scissor edge). Keep one accent colour only where it carries meaning (`keep=` e.g. the yellow cash bands).
- Big numbers and years land as ransom-note letters (`C.ransom`, one paper letter every 2-3 frames; `red=True` for losses and missing things). Use the serif headline type for words, ransom letters for numbers.
- Felt-marker ink (`C.marker`): red circles and underlines for emphasis, black dashed arrows for paths and movement (a flight path trailing a plane, a fall line). The ink boils (3 variants, every 8 frames).
- Places and facts get yellow paper tags (`C.yellow_tag`, typewriter font). Typed black tags only for evidence labels ("HIJACKER").
- Each scene (except the board) gets a small `FIG. 0n` card top-left (`C.fig_card`), drawn after the camera so it stays pinned to the screen.
- Content animates on twos (scenes are rendered at even frames) and every placed piece boils +/-1.5 px / 0.4 degrees every 8 frames (`L.BOIL_F = f`); the camera and transitions stay smooth.
- Finish every frame with `C.print_finish()` (paper fibres, creases, dust specks) before the vignette.

- Palette: cool slate greys, navy, ink black (24,24,28), highlighter yellow (236,214,40), and blood red (178,24,30) as the ONLY accent. Never bright colours, never a pure black background.
- The wall: smooth grey paper, one wide soft diagonal beam drifting slowly, cool tint in shadow, light vignette. The default is this daylight grey wall. Do not default to night: a darker wall (`lit_wall`) is only for a moment the story actually sets at night or in a storm, and the rest of the video stays in daylight grey. The evidence board is the brightest scene. Never strong window bars unless the user asks.
- Type: Playfair Display (heavy, 700-800) for dates, numbers and headlines, typed letter by letter; Playfair italic for small lead-ins ("His demand:"); Special Elite for polaroid labels and black tags; Permanent Marker only for the red "?".
- Highlighter: yellow swept left-to-right behind a key date or number, then the text redrawn on top.
- Red marker: rough circles and underlines drawn on, around the key face, object or number.
- Dioramas: set at the time of day the story happened (most scenes are daytime grey), a flat strip of ground at the bottom, props standing on it with soft contact shadows, clouds as soft cut-outs, rain as thin streaks, lightning as a flash plus a jagged bolt. A practical light in the scene (a lamp, headlights, a searchlight, the airport beacon in `cooper.py`'s unused `beacon_beam()`) is optional: use one only when the story has it, not as a default. Invent the set for each story; never copy another video's scenes or motifs. Check the real time of day for each scene during research (the example's flight left Portland at 2:50 p.m., so it opens in daylight, and only the Seattle take-off and the jump after 7:40 p.m. are at night).
- Evidence board: polaroids (off-white frame, b/w photo, typed label), strips of tape, red pushpins, red string from the main photo to the others plus an outer loop, a black typed tag ("HIJACKER", "CAPTAIN"), a red marker circle on the face, a rubber stamp at the end.
- Camera: never static. Every scene has its own keyframed move in `cam_keys()` (zoom about 1.05-1.25, pans of 40-180 px, tilts of 0.5-1.3 degrees) that follows the action: track the vehicle, drift toward what lands next, pull back to reveal. On top, `handheld()` adds a small, never-repeating drift. The evidence board has its own camera that travels between photos. Keep pans within the zoom's overscan ((zoom - 1) x half the frame).
- Transitions (16 frames, real motion blur from the move's speed), varied every cut, never the same twice in a row:
  - `tr_travel`: the camera travels along one continuous wall to the next scene (left, right, up or down), pulling back and tilting into the move.
  - `tr_slide`: the next scene arrives as a fresh sheet sliding over the last one, settling from a tilt and casting a shadow.
  - `tr_push`: a fast push into a point of the scene (aim it at the subject - the example pushes into the jet and lands on the next shot of it, a match cut).
- Pieces slap in (1.12 -> 0.98 -> 1.0) or spring in, never fade. Counters count up. Fade in at the start, fade out at the end. Make sure the next scene already has something on screen when its transition lands.
- Photos: drawn in code and turned b/w with `gray_photo()`. If the user uploads public-domain or their own images, use `photo_from_file()` for the polaroids. Never download photos of real people yourself, never trace a real portrait. Real people are generic drawn figures named with a tag; an unidentified person can be a generic pencil "suspect sketch".
- Newspapers: generic period papers with factual headlines, never a real masthead or logo.
- Banned: clean flat vector props without the cut-out treatment, AI images or video, stock photos, real mastheads and logos, copyrighted characters, copying another creator's scenes or motifs, invented quotes, numbers or details, text running off the frame, a locked-off camera, a frozen frame.

## 5. Scene types

Date title (the date typed over a small diorama, an object on the wall, or the plain lit wall) / object close-up on the wall (a note, a briefcase) with a tag and a big serif word / number beat (counter + highlighter + props piling up) / journey diorama (a vehicle on the move; weather only when the story has it) / the big moment (a dramatic action in one shot) / evidence board (camera moves between polaroids for the last few lines) / payoff (push in on the key face, red circle, stamp).
Never the same layout twice in a row. Vary the opening from video to video too: open on whatever pictures the hook best (a date, an object, a number, a face on the board), not on the same kind of shot every time. One scene per script line, cut a few frames before each line's first word.

## 6. Build loop

1. `python3 align.py vo.mp3 script.txt`. Read its report: lines marked "on screen only" have no times, so show them as title cards over the first spoken line. Check the line start times look right.
2. Plan: a table with one row per scene (line, set, what lands on which word). Show it before building unless the user already approved the scene table from the script step.
3. Write `<story>.py` from `cooper.py`: `CUTS` from `line_start()`, cut-out sprites in `build()`, one function per scene, `FIGS` titles, `cam_keys()` for every scene, `TRANS` (vary the kinds and directions), the board layout and its camera keys, `plan_sfx()` (a paper touch per ransom letter and per tag). Cue everything with `cue(line, "word", ±frames)`.
4. QC: `python3 sheet.py <12 frames> sheet.png <story>` and LOOK, including frames inside every transition (cut-6, cut, cut+6). Fix overlaps, text off the edge, cards over faces, props lost against the background, empty moments. Re-check the fixed frames.
5. `SCENE=<story> python3 render.py` (about 2 min for 36 s on 2 cores). Make a contact sheet from the MP4 and check loudness (`ffmpeg -i out/<story>.mp4 -af ebur128=peak=true -f null -`).
6. Deliver the MP4 with a one-line caption (resolution, fps, length, audio) and the title.

## 7. Sound

- Effects: one quiet sound per on-screen event from SFX Kit: a whoosh on travel transitions, paper slide on slide-overs, a harder whoosh on push-throughs, keyboard letters for typing, paper slide for polaroids and notes, paper touch for tags, tape, marker draw, highlighter, money notes, impacts for heavy objects, count-up for counters, thunder for lightning, a heavy impact for the stamp, a low drum hit to end. No booms on every cut. Gain about 0.35 x the catalogue-normalised level.
- Music: `audio.music_bed()` is an original dark ambient bed (drone, slow minor chords, sparse low piano) generated in code, so there is no licence to worry about. It sits about 14 dB under the voice and ducks under speech. If the user uploads their own free-licence track, use it instead at the same level and give them the credit line if it is CC BY. Avoid NC licences and covers.
- Mix: -14 LUFS integrated, true peak -1.5 dB. Never time-stretch or re-pitch the voice.

## 8. Gotchas

- Whisper's model download is usually blocked in the sandbox; `align.py` uses PocketSphinx, whose model installs with pip. It mishears some words; it maps one-to-one replacements and interpolates the rest, which is enough for cueing.
- Voice generators sometimes skip a line (often the date). `align.py` reports it; show it on screen instead.
- In cairo, call `new_sub_path()` before each `arc()` in a filled shape, or stray connecting lines appear.
- The highlighter and any screen-space overlay must clamp to the frame (negative x crashes slicing).
- Text sprites anchor the FULL string, so typing grows in place; keep counters and big numbers clear of photos the board camera zooms toward.
- The board camera zooms 1.5-1.7x: check every label and counter at each camera key.
- Hide a tag while the camera is zoomed somewhere it would collide.
- 9:16: set `W, H = 1080, 1920` in `lib2.py`, stack dioramas vertically (date top, scene middle, tags low), scale tags up ~1.4x, keep tag centres 140 px from the sides, and lay the board out in a 2x3 grid.
- Shift shadows with `shift2d`, never `np.roll`: roll wraps a cut-off sprite's shadow to the opposite edge and leaves a dark band.
- Motion blur must come from the move's speed (`dir_blur`), not from a few stacked copies, or it reads as ghosting.
- During a travel, scenes extend past their edges (reflect) and blend by world position, so the wall never shows a seam or a backdrop.
- Render stills first; a 36 s 1080p render takes two to three minutes.
