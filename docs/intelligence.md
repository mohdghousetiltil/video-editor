# VD0 Intelligence (version 0.0.014620)

VD0 remembers what it generates, measures what works, and plans shots better. It does **not** retrain any video model,
and it makes **no AI calls of its own**.

## How it flows

```
Story / Single clip / UGC / Poses  ->  /api/generate
   intel.prepare   motion plan + continuity + approved lessons for this model and kind of shot  (rules, free)
   provider        unchanged (OpenRouter / fal.ai / BytePlus)
   intel.record    one experience per shot
job ends           intel.finish   cost, time, free ffmpeg checks
stitch             intel.film     motion and transition findings per shot
you                rate a shot, rate a film, remake a shot
Intelligence page  lessons -> approve / reject -> numbered rule versions -> roll back
Director           models with 5+ judged shots of a kind get a bounded score nudge, and the reason says so
```

## Files

| File | Job |
|---|---|
| `lib/intelligence/index.js` | The core: prepare, record, finish, film, feedback, lessons, summary |
| `lib/intelligence/store.js` | JSON files, mirrored to PostgreSQL when `DATABASE_URL` is set |
| `lib/intelligence/experience.js` | The record of one shot; strips keys, pictures and signed links |
| `lib/intelligence/evaluation.js` | Success / failed / flagged / unrated, failure types and likely causes |
| `lib/intelligence/lessons.js` | Evidence-based lessons, approval, versions, rollback, retrieval, success search |
| `lib/intelligence/model-capabilities.js` | Registry from the catalogue only; the rest is "unknown" |
| `lib/intelligence/model-ranking.js` | Measured results per model and kind of shot, Director nudges, prompt versions |
| `lib/intelligence/motion-director.js` | Motion specification and timeline; camera kept apart from subject |
| `lib/intelligence/continuity.js` | Scene graph, state carried within a scene, story-logic checks |
| `lib/intelligence/prompt-engine.js` | Adds only relevant, non-contradicting lines; versions the prompt |
| `routes/intelligence.js` | `/api/intel/*` and nothing else |
| `public/intelligence.html`, `public/feedback.js` | The page and the optional rating controls |
| `eval/` | Fixed offline dataset and before/after script (`node eval/intel-eval.js`) |

Changed: `server.js`, `routes/story.js`, `lib/director.js`, `lib/shots.js`, `lib/settings.js`, `public/story.html`,
`public/history.html`, `public/app.js`, `public/app.css`.

## Data

- `data/intelligence/experiences.json` (latest 5000), `lessons.json` (rule book), per space (guests are separate).
- PostgreSQL: one new table, created on first use:
  `vd0_intelligence (space, kind, id, data jsonb, updated_at)`.
- Settings: `intelLearn`, `intelUse`, `intelMotion` (all on by default).
- Older saved stories need no change; a shot gets its own id the next time it is generated.

## Rules the app follows

- Success needs your word (Excellent / Acceptable, a kept film or a 4-5 rating). A clean technical check is "unrated".
- One example is tentative and cannot be approved. Only approved lessons reach a prompt, and only for the same model
  and kind of shot.
- Model results move the Director only after 5 judged shots, by at most 1.5 points on its 10-point scale.
- Nothing is ever regenerated automatically.

## Cost

- New paid API calls: none.
- The Story planner's instructions gained one sentence about story logic (a negligible number of input tokens).
- Video prompts get a few hundred extra characters; video is priced by the second, so the price is unchanged.

## Offline before and after (`eval/intel-dataset.json`, 15 shots, 5 plans)

| Measure | Before | After |
|---|---|---|
| Action shots with timing | 0 / 8 | 8 / 8 |
| Action shots with body movement described | 0 / 8 | 8 / 8 |
| Expected state carried within a scene | 0 / 8 | 8 / 8 |
| Quiet or speaking shots given movement | 0 / 7 | 0 / 7 |
| Dialogue lines preserved | 3 / 3 | 3 / 3 |
| Labelled story-logic defects found | 0 / 4 | 4 / 4 (1 extra question raised) |
| Average prompt length (characters) | 169 | 358 |

This measures what is in the instructions, **not video quality**, and the dataset was written together with the rules.
Whether videos improve can only be shown by paid generations rated by you, compared by prompt version
(`/api/intel/summary`, `promptVersions`).

## Known limits

- Motion, continuity and story checks read English words by rule. They miss unusual phrasing and Hindi or Hinglish
  actions, and can raise a question that is not a problem.
- Likely causes are possibilities, not diagnoses. Character likeness and clothing are only known from your feedback.
- Clipper renders and still pictures are not recorded. A face swap is recorded when it finishes, without its settings.
- A job whose page is closed before it finishes stays "submitted" until it is checked again.
- The storyboard fields (angle, lighting, composition and so on) are derived from the prompt and returned by
  `/api/scene-graph`; the Story page shows the scene summary and the checks only. No new preview pictures are made.
- The Director's AI plan sees measured results, but only its fixed rules apply the numeric nudge.
- PostgreSQL mirroring is tested with PGlite, not a live server; the render-worker path is not tested end to end.
- Model version is read from the model id; providers report no other.
