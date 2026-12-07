# AI video restyling: status and model qualification

## Status (7 December 2026): switched off

AI restyling is not a production feature. The Clipper shows its styles as unavailable, the server refuses an AI request with HTTP 409,
and no filter is used in its place. The free filters are separate and are not AI restyling.

Do not try to fix the results below with more prompt changes. Re-open this only for a new or materially changed video-to-video model.

## Benchmark so far

One source: 5 s of the textile-workshop film. Judged from still frames only, so none of this counts as a qualification run.

| Model | Result |
|---|---|
| `black-forest-labs/flux-video-edit` | Fails. Partial transformation (photographic background, voxel mostly on heads, comic look for anime) and changed expressions. Two prompt versions, $0.60. |
| `bytedance/seedance-2.0-mini` | Refused the input as possibly showing a real person. Not charged. |

## Qualification criteria

A model passes a style only if **every** criterion passes on **every** source video.

1. **Full-frame transformation:** no photographic areas remain, including background, crowd, furniture and sky.
2. **Foreground and background consistency:** both are drawn in the same style at the same grain (block size, pixel size, line weight).
3. **Faces and expressions:** each person stays recognisable and every expression matches the source at every moment.
4. **Clothing and objects:** same outfits, colours, props and printed designs; nothing added or removed.
5. **Motion and camera:** same actions, gestures, framing and camera movement.
6. **Temporal consistency:** no flicker, drifting identity or style changes between frames.
7. **Audio:** the original audio is restored and stays in sync, including lip movement and impacts; length matches the source.

## How to run it

- At least **three representative sources**: close-up dialogue, a wide scene with a crowd, and fast action or camera movement. Use only footage you have the rights to.
- For each source, dry run first (free), then a paid run with a spending limit:

  ```
  node scripts/bench-restyle.js --clip source1.mp4 --models <id> --out data/bench-restyle/source1
  node scripts/bench-restyle.js --clip source1.mp4 --models <id> --out data/bench-restyle/source1 --run --max 1.00
  ```

- **A person plays each exported MP4 from start to end, with sound**, next to its source. Still frames can fail a model but can never pass one.
- Record pass or fail per criterion, per source and style, with the model id, date and actual cost.

## Enabling a model

Only after it passes: wire that model and the passed styles into the Clipper, show provider, model, estimated cost, length and limits before
anything is generated, and set `AI.available` in `lib/restyle-profiles.js`. No automatic remakes and no paid calls the person did not approve.
