# 2.5D Story Explainer

A narrator-led short: flat, expressive 2D characters in detailed, 3D-looking worlds, cut quickly, captioned and mixed.
It has its own page under the Story tab, switched with the sparkles icon beside the title (`/story?format=2.5d`). Both pages are the
same file; the 2.5D page keeps its own draft, form and saved stories, and does not use the Look picker.

## How it works

1. **Script** (`POST /api/explainer/script`): one request writes a narration with its factual claims.
2. **Sources**: each claim is `needs checking`, `found` (a URL the web search really returned) or `verified` (only you
   can set this). URLs the search did not return are dropped. Web search is off unless ticked.
3. **Plan** (`POST /api/explainer/plan`): characters, 3–5 locations, a hero object, and a shot plan with acting,
   timed motion, framing, a reason for every camera move, and sounds tied to a physical event. The approved narration
   is split into numbered phrases, so planning cannot change the words.
4. **References**: a picture for each character, location and hero object. Edit, redraw, approve; characters can be
   saved for later episodes.
5. **Generate**: each clip's first frame is drawn from those references, then animated by the video model. One clip
   can hold up to three shots.
6. **Stitch**: clips are cut into shots, closer framings are crops, push-ins and pans are drawn in the edit, captions
   and graphics are drawn on top, then narration and the format's own quiet mix (below). The clips' own sound is not
   used unless you choose it.
7. **Review**: a timeline (`explainer.json`), a contact sheet (1 per second), a phone-size sheet, and a free report of
   timestamped corrections. Nothing is regenerated unless you press Remake.

## Sound

This format has its own audio policy (`lib/formats/explainer-sound.js`); other formats keep theirs. Everything is
mixed once, on the merged film, by fixed rules: no model is asked.

- **Narration** leads. **Music** is one soft bed for the whole film, chosen from the story (documentary, mystery,
  curious, reflective, action), 15 dB under the voice and lowered further while it speaks.
- **Ambience** only when one kind of place fills most of the film, 27 dB under the voice; otherwise none.
- **Sound effects** only for a physical event named in the plan and visible in that shot's action: something breaks,
  falls, splashes, a door moves, and so on. Cuts, camera moves, ticking, dings and whooshes are left out. At most
  about one per 12 s, never two close together. A film with none is normal.
- The film is levelled once to about -16 LUFS with a -2 dB ceiling.
- **Sound** setting: Quiet (default), More effects, No effects, Voice only, Keep clip sound. Saying "sound-rich" or
  "more sound effects" in the idea selects More effects. The page's Music, Ambience and Sound effects controls win
  when you move them off the Director's pick.

`explainer.json` holds the sound plan: every proposed event with its action, time, type, whether it is essential,
whether it overlaps the narration, and why it was used or left out.

## Visual direction and graphics

**Visual direction** (Cinematic, Educational, Balanced; default Balanced) sets how much the plan explains: how many
graphics it may propose and how lively the background is asked to be. It never changes the number of shots or clips.

Each shot's plan can hold what the eye goes to, one or two background movements, a gesture (with its target) and up to
three graphics. Four layers stay separate:

| Layer | Made by |
|---|---|
| Character and background motion | the video model, asked in the clip prompt |
| Graphics: ring, arrow, label, number, magnified window, outline, measurement, connecting line, path, comparison, title, counting number, steps | the edit (libass; the magnified window is an FFmpeg crop) |
| Captions | the edit: each line slides in, one word is highlighted |
| Narration, music, effects | the sound mix; a graphic never adds a sound |

- A graphic appears on its narration word and leaves before the next shot. Timing is estimated from the captions.
- **Anything that points is drawn only where you put it** (Graphics on the page: pick the clip's moment, tap the
  thing). The planner never sees the picture, so it proposes the target and never the place. Titles, counting numbers
  and steps need no place.
- A placed graphic follows its spot through the clip by matching the pixels around it, free. It does not recognise
  objects: if the picture changes too much, the report says so.
- Changing graphics and stitching again needs no new video. **Suggest from the narration** adds graphics to an older
  plan for free.
- The report warns about graphics with no place, outside the framing, too brief, lost or drifting, over the caption
  area, overlapping, and clips whose background hardly moves. Nothing is remade by itself.

## Directing (planning and prompts)

- **Entrances**: a character new to a place stands near a side edge in the first frame and is asked to walk in along
  the floor (sides alternate); one already there keeps their spot. Close shots cannot show walking, so there the person
  is simply in place. Prompts forbid dropping in from above, flying, floating, jumping or popping in.
- **Scale**: each framing says how big a person is in it, and neighbouring shots of one place may differ by about half
  at most (wide, full, medium, close-up in steps).
- **Variety**: the same framing and side of the same place is not repeated; the subject moves to the other side.
- **Places**: a change of place should carry a "link" (walks through a door, a matching shape). Without one the plan
  says it is a plain cut.
- **Ending**: the last shot is the payoff: the hero object, calm and held.
- **Integration**: frame prompts ask for the location's key light, cast shadows, rim light and depth of field on the
  figures, and for feet on a floor line.

These are instructions to the image and video models. They are not checked in the generated clips.

## Diagrams

Gears turning together, orbits and timelines are drawn in the edit as small schematic animations in a panel (the upper
picture; "Move panel" places it elsewhere). They illustrate an idea from the names given. They are not a model of the
real object: its true tooth counts, ratios and orbits are not drawn.

Each part of a diagram appears on its own spoken word and the part being said is highlighted gold. Labels are cut at a
word (about 11 characters). Any shot that would sit still for 2.2 s or more gets a slow push in or pull out made in the
edit (a crop, free); shots the video model moves are left alone. The report warns about shots with no camera move,
graphic or action, and about shots that repeat the one before. The video model still returns one flat picture: character
motion inside a clip is only as good as the model makes it.

## Picture rules

- Neighbouring shots that would look the same get another framing at planning time; the same camera move is never made
  twice running, and no more than half the shots move.
- Frame prompts ask for one copy of each figure, grounded with a contact shadow, at a steady size beside the hero
  object, with the bottom quarter clear for captions. A character's hair is part of the identity.
- Every scene has one soft shade under the caption area, so the captions keep one place and one look.
- Captions are short pieces (about five words), in one fixed low place, with at most one highlighted word on every
  other clip.
- The report adds warnings (sound, repeated compositions, unapproved characters, captions over a subject). Nothing is
  changed or remade because of them.

## Defaults

9:16, 65 s (20–120), about 150–170 words, one narrator, shots of about 1.5–6 s, 1080×1920 at 30 fps, phrase captions.

## Where the code is

| File | What it does |
|---|---|
| `lib/formats/explainer.js` | Prompts, sources, identities, shot and motion plan, clip prompts |
| `lib/formats/explainer-edit.js` | Cuts, captions, timeline, report, sheets |
| `lib/formats/explainer-graphics.js` | Graphics plan, timing, drawing, tracking, background and graphics warnings |
| `lib/formats/explainer-sound.js` | Sound plan, effect rules, music beds, mix levels, sound warnings |
| `routes/explainer.js` | `/api/explainer/*` |
| `public/explainer.js` | The 2.5D page's panel |
| `public/shell.html` | The 2.5D page (`/story?format=2.5d`) is opened fresh when you pick it; no page is kept alive |

Intelligence records these clips under their own task, `explainer`, so lessons and model ranking never mix with other
formats. Learning adds no paid requests.

## Cost

Paid, each only from your own button: script, plan, reference pictures (about $0.01 each), one first frame per clip
(about $0.02), the video clips, and the narration. Video is nearly all of it. In a test with the app's built-in prices
and **Quality: Auto**, the Director chose Google Veo 3.1 Fast / Lite and estimated 1.84 credits for a 29 s film, so a
65 s film is likely around 4. That is above the default daily video limit (1.5), which stops the run part-way, and
above the $1.50-a-minute target. A cheaper Quality choice, or a higher limit in Settings, avoids that.

## Limits

- The video provider returns one flat picture. Foreground, character and background are asked for in the prompt; they
  are not separate layers, so there is no real parallax.
- Background movement and gestures are requests to the model. Movement is measured roughly afterwards; whether a
  gesture matches the words is yours to judge.
- The edit cannot make cutaways, maps or real before-and-after imagery. It can only mark what the model drew.
- The panel of a diagram can cover part of the picture, including a face: move it if it does.
- Labels do not know where faces are: check that one does not cover a face.
- No 3D geometry, camera or character rig. The 3D look is drawn by the image and video models.
- Likeness across shots depends on the reference pictures; only you (or an AI review) can judge it.
- 30 fps is converted from the clips' own rate (usually 24) by repeating frames. 1080×1920 is upscaled.
- Captions are timed to the pauses in the voice. There are no word timestamps; "1–2 words" timing is estimated.
- Sound effects sit at the planned contact time, not one detected in the picture, and "visible" means named in the
  shot plan: the rules cannot look at the generated clip.
- The music beds are simple synthesised pads. Judge them by ear.
- The picture rules are instructions to the image and video models; they can still be ignored. Remaking a clip reuses
  its first frame, so a fault that starts in the frame returns.
- Crops tighter than about 1.7× can look soft (the report says so).
- The AI Judge has no questions specific to this format.

## Tested

`node --test test/explainer.test.js` runs offline: planning, sources, narration preservation, continuity references,
motion plans, graphics planning, timing, drawing and tracking, captions, pacing, the routes against a fake provider, Intelligence separation, and a real ffmpeg stitch
with made-up clips and voices. The page flow was also run in a browser against a fake provider.

Not tested, needs real generations: picture and video quality, character consistency, how well models follow timed
actions, real narration pacing, and the shape of the web search's citations.
