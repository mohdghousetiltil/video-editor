# Plan: a stronger three.js scene agent for Nova

Plan only. Nothing here is built, paid or pushed. It rebuilds what Story's 3D mode already has. It adds no new page and no new option; everything runs by itself.

## 1. What writes the 3D scenes today

- **Writer:** `google/gemini-3.5-flash`, with reasoning set to **low**. This is the app's cheap checking model, not a coding model.
  - The prompt is in `lib/guide3d.js` (`worldPrompt`), and `routes/guide3d.js` `/world` sends it.
  - It is estimated at $0.03 a scene.
- **The text model picker does not cover this job.** `lib/intelligence/text-router.js` has jobs for script, concept, plan, summary, research and clip check, but none for code. `/world` calls the model directly.
- **The prompt holds the model back:**
  - "build the whole world with built-in geometry only" (boxes, cylinders, spheres, cones);
  - "Keep the code under 9000 characters";
  - "No comments".
  - Free CC0 models come in only through `K.model('lib-…')`, when the library has a match for the idea.
- **What the renderer already does well** (`public/guide3d/box.html`): ACES tone mapping, soft shadows, an HDR sky used as light (PMREM), `K.mood` light sets, bloom and grade effects, the season and weather added by themselves, and CC0 models at their real size.
- **Its limits:** pixel ratio is fixed at 1, there is no supersampling for the final file, and the preview size is the export size.
- **The check and fix loop:**
  - Gemini 3.5 Flash looks at the 4 shots and names faults.
  - The writer fixes them once, and a second look keeps the fix only if it has fewer faults.
  - There is one round only, and the same weak model does the fix.
- **Video:** the browser draws each frame and makes a free 24 fps MP4. Today that MP4 is only a guide: stills from an image model and a video model (Muse Video 2, Seedance) make the real film.

**Why it looks like a potato:** a fast model at low reasoning, told to build everything from primitive shapes in under 9000 characters, fixed once by the same model. Good three.js work, like the demos Muse Spark writes in a chat, comes from a strong model given room, proper materials and real models.

## 2. The upgrade

### 2.1 A real coding model, picked by the router
- Add a `code3d` job to the text router, with candidates rated for three.js:
  - `anthropic/claude-sonnet-5.6`, the strongest code writer in the catalogue;
  - `meta/muse-spark-1.3`, already in the catalogue and in Settings;
  - Gemini 3.5 Flash as the fallback.
- The router keeps measuring each model on this job and moves to the one that passes the vision check most often for the money.
- Reasoning goes to **medium** for new scenes and **low** for small fixes, and the code limit rises to about 20 000 characters.
- Before building, a head-to-head test decides the starting order (see 4).

### 2.2 A built-in look, so every scene starts pretty
The kit `K` gets a few finished pieces, so the model writes the story and never has to fight the lighting:
- `K.stage(look)`:
  - the HDR sky as light and reflections;
  - a soft key light with shadows sized to the subject;
  - contact shadows under things that stand on the ground;
  - a matching fog colour.
- `K.mat(kind, colour)`: realistic physical materials for metal, glass, plastic, skin-like, fabric, wood, stone, water, car paint and wet ground. It uses roughness, clearcoat, sheen and transmission, set once and well.
- `K.post`:
  - SMAA anti-aliasing;
  - bloom only on bright things;
  - a light depth of field on the subject;
  - film grain, vignette and a colour grade that follows the style.
  - All of these are on by default; the model never has to switch them on.
- The prompt changes from "built-in geometry only" to "use library models first, `K.mat` for every surface, shapes only for simple things".

### 2.3 Real 3D assets
- The CC0 library (`lib/asset-library.js`) is already picked per idea. Widen it with more free CC0 sets: people and animals with walk and run cycles, vehicles, props, food, furniture and plants. Every one is stored with its licence.
- When the idea names something the library lacks, the scene uses the nearest library model and never builds it from boxes. The current "missing things" retry already points the way.
- **For products:** a real product is a 3D model only when one exists (a GLB from the maker, or the user's own). A product from a photo stays with the video models (see 3).

### 2.4 Render, look, fix: up to 3 rounds
1. Write the scene, then render 4 frames at key times (start, two middle points, end).
2. The vision model checks the frames against a fixed list:
   - the subject is in frame and in focus;
   - nothing floats or sinks into the ground;
   - the sizes are right;
   - the light is readable;
   - nothing is a grey placeholder box;
   - it matches the idea;
   - it scores 1 to 10 for looks.
3. The coding model gets the pictures and the faults, and rewrites only what is wrong.
4. It stops when the score is 8 or more, after 3 rounds, or when a round gets worse. The best round is kept, so it never ends worse than it started.
- **Console errors count as faults too:** the sandbox already catches them, and they go to the fix step.

### 2.5 From scene to video
- The final file renders at **1080p with 2x supersampling**: it draws at 2x, then scales down. Each frame is drawn at its exact time (the scenes are deterministic), so speed is not a problem and the result has no dropped frames.
- It stays free: it is drawn on the device, as now, through the existing MP4 maker (mediabunny).
- The voice, music and captions are added by the existing Story finish, in the same way as other films.

## 3. Honest: what three.js suits, and what still needs the video models

| Good in three.js (cheap, free to render, fully controllable) | Still needs the video models |
|---|---|
| Explainers, diagrams, maps, data and timelines | Real people, faces, speaking and lip sync |
| Motion graphics, logos, kinetic text and titles | A real product from a photo, looking photoreal |
| Stylised or cartoon worlds and characters (rigged library models) | Photoreal nature: water, fire, smoke, hair, fur, cloth close up |
| Product spins and reveals **when a 3D model of the product exists** | UGC-style ads and lifestyle shots with a creator |
| Space, architecture, vehicles, games and abstract visuals | Anything that must look filmed by a real camera |

**The middle path:** three.js plans the camera and layout, and a video model paints it real. The app already does this with Muse Video 2 guided.

So three.js can carry explainers, motion graphics and stylised stories on its own, nearly free. Ads with people and photoreal product shots stay on the video models.

## 4. Cost per video

The prices are from the router table (US$ per million tokens in / out). A new scene is about 8k tokens in and 15k out with medium reasoning; a fix is about 14k in, with the pictures, and 10k out.

| Writer | One scene | A fix round (writer + vision look) | A whole video (scene + up to 2 fixes) | In credits |
|---|---|---|---|---|
| Gemini 3.5 Flash, today's short low-reasoning setting, one fix | ~$0.03 | ~$0.04 | ~$0.07 | ~11 cr |
| Muse Spark 1.3 | ~$0.07 | ~$0.07 | ~$0.21 | ~32 cr |
| Claude Sonnet 5.6 | ~$0.17 | ~$0.14 | ~$0.45 | ~70 cr |

- Drawing and the MP4 are free. Voice with Kokoro is free; with ElevenLabs it is priced as now.
- Given the same room as the others (15k tokens out), Gemini Flash would cost about $0.15 a scene, about the same as Sonnet. So staying on it saves nothing once the quality is raised.
- For comparison, the 3 short video model clips in the last ad test cost $0.35.

**The test before building**, which is paid and only with your yes:
- Run the same 3 ideas through each of the 3 writers, with the fix loop.
- The vision check scores them, and you see the 9 videos side by side.
- It costs about $2.30, around 360 credits. A smaller version (2 ideas, Muse Spark against Sonnet) is about $1.30, around 200 credits.

## 5. Build order (about 2 to 3 days)
1. The `code3d` router job, the new prompt, the 20k limit and medium reasoning (half a day).
2. `K.stage`, `K.mat` and `K.post`, tested on the existing sample scenes with no paid calls (1 day).
3. The 3-round render, look and fix loop with scores, and console errors sent to the fix step (half a day).
4. The 1080p supersampled export (a few hours).
5. More CC0 models in the library, with their licences (half a day).
6. Tests for each part with fake model answers, no spending. After that, the paid head-to-head only with your yes.
