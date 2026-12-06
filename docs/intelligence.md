# VD0 Intelligence V2 (version 0.0.014623)

VD0 remembers what it generates, measures what works, and plans shots better. It does **not** retrain any video model,
and it makes **no AI calls of its own**.

## How it flows

```
Story / Single clip / UGC / Poses  ->  /api/generate
   intel.prepare   motion plan + continuity + approved lessons for this model and kind of shot  (rules, free);
                   a motion line the evidence speaks against is left out for that model and kind of shot
   provider        unchanged (OpenRouter / fal.ai / BytePlus)
   intel.record    one experience per shot
face swap          intel.record at submit, with the settings really sent
still pictures     intel.capture (character sheet, scene frame, storyboard, new look, UGC frame, influencer pictures)
Clipper            intel.capture when a render ends (and its cameo pictures and clips); from a render worker it is
                   replayed by the web service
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
| `lib/intelligence/store.js` | JSON files, mirrored to PostgreSQL when `DATABASE_URL` is set, and to a second database when `DATABASE_URL_MIRROR` is set too |
| `lib/intelligence/experience.js` | The record of one shot; strips keys, pictures and signed links |
| `lib/intelligence/evaluation.js` | Success / failed / flagged / unrated, failure types and likely causes |
| `lib/intelligence/lessons.js` | Evidence-based lessons, approval, versions, rollback, retrieval, success search |
| `lib/intelligence/model-capabilities.js` | Registry from the catalogue only; the rest is "unknown" |
| `lib/intelligence/model-ranking.js` | Measured results per model and kind of shot, Director nudges, prompt versions |
| `lib/intelligence/motion-director.js` | Motion specification and timeline; camera kept apart from subject |
| `lib/intelligence/continuity.js` | Scene graph, state carried within a scene, continuity and story-logic checks |
| `lib/narrative.js` | Story beats (cleaning) and the free pre-generation narrative review; never changes the plan |
| `lib/story-state.js` | Persistent scene state written into each shot's prompt (where the last shot ended, object before/after, what is done, what comes next) |
| `lib/story-review.js` | Post-render story check (eight questions) from the plan plus measured motion; separate from technical QC, the AI review and ratings |
| `lib/intelligence/actions.js` | Local English / Hindi / Hinglish action normaliser (Hindi patterns: `lib/hinglish.js`) |
| `lib/intelligence/taxonomy.js` | Kind of work; shot category, motion complexity, camera, character count |
| `lib/intelligence/evidence.js` | Evidence levels and where examples come from |
| `lib/intelligence/profiles.js` | Model profiles per dimension; which motion lines the evidence leaves out |
| `lib/intelligence/analytics.js` | Dashboard findings, prompt versions and comparison |
| `lib/intelligence/prompt-engine.js` | Adds only relevant, non-contradicting lines; versions the prompt |
| `routes/intelligence.js` | `/api/intel/*` and nothing else |
| `public/intelligence.html`, `public/feedback.js` | The page and the optional rating controls |
| `eval/` | Fixed offline dataset and before/after script (`node eval/intel-eval.js`) |

V2 also changed: `server.js`, `shorts.js`, `routes/story.js`, `routes/faceswap.js`, `routes/intelligence.js`,
`lib/store.js`, `lib/hinglish.js`, `public/intelligence.html`, `public/story.html`.

## Evidence

Records say what kind of work they are (`video`, `swap`, `still`, `clipper`) and their origin. Only production records
are counted; anything marked offline is listed apart and never presented as video quality. Production results, your
ratings, remakes, films and AI-judge verdicts are counted as separate sources.

| Level | A measured rate (judged shots) | A lesson (examples for it) |
|---|---|---|
| Insufficient evidence | under 5 | 1 |
| Preliminary | 5 to 9 | 2 or more |
| Supported | 10 to 19 | 3+ of at least 5 similar judged shots, 60% or more |
| Strong evidence | 20 or more | 8+ of at least 12, 70% or more, 3 confirmed by you |

- A lesson can be approved from two examples (Preliminary) and only by you. A success pattern is never a rule.
- A motion line (body, timing, order, perform) is left out for a model and shot category only with 5+ judged shots both
  with and without it, and 20 points better without. The reason is kept with the shot.
- These are counts from uncontrolled productions, not statistical proof.

## Endpoints (read only)

`/api/intel/analytics`, `/api/intel/prompts?by=prompt|template`, `/api/intel/compare?a=&b=`,
`/api/intel/profile?model=`. `/api/intel/experiences` lists video shots and swaps; `kind=all` or `kind=still|clipper`
lists the others.

## Data

- `data/intelligence/experiences.json` (latest 5000, all kinds together), `lessons.json` (rule book), per space (guests
  are separate), and `deleted.json` (deletes the database has not heard of yet).
- New record fields: `kind`, `origin`, `shape`, `settings`, `film`, `run`, `earlierCost`, `prompting.keys/omitted`.
  Older records are read as before; nothing is migrated.
- Saved JSON files: a file that can't be read is kept as `<name>.corrupt-<time>` and the `.tmp` or `.bak` copy is used;
  failed writes are retried; a deliberate exit writes what is waiting.
- PostgreSQL: one new table, created on first use:
  `vd0_intelligence (space, kind, id, data jsonb, updated_at)`. V2 changes no table; writes and deletes no longer
  replace a newer row, failed syncs are retried with back-off.
- Settings: `intelLearn`, `intelUse`, `intelMotion` (all on by default).
- Older saved stories need no change; a shot gets its own id the next time it is generated.

## Rules the app follows

- Success needs your word (Excellent / Acceptable, a kept film or a 4-5 rating). A clean technical check is "unrated".
- One example is tentative and cannot be approved. Only approved lessons reach a prompt, and only for the same model
  and kind of shot.
- Model results move the Director only after 5 judged shots, by at most 1.5 points on its 10-point scale.
- Nothing is ever regenerated automatically.

## Cost

- New paid API calls: none, in V1 or V2. The AI judge (`lib/ai-judge.js`, off by default, only from its button) is the
  one optional paid call and V2 does not use or extend it.
- Before sending, the judge holds its estimate against the monthly cap (`data/intelligence/ai-verdicts/pending-spend.json`).
  A priced answer is logged as spent; a refusal or an unsent request frees the hold; a timeout, server error or answer
  without a price stays held as possibly charged until the month ends. The hold covers judge requests in one web
  process only. Saved answers are keyed by clip content, model and rubric.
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
| Average prompt length (characters) | 169 | 368 |

This measures what is in the instructions, **not video quality**, and the dataset was written together with the rules.
Whether videos improve can only be shown by paid generations rated by you, compared by prompt version
(`/api/intel/summary`, `promptVersions`).

## Tests

`node --test test/intelligence-v2.test.js` is offline and deterministic: fake providers, fake network. It checks what is
recorded, planned and reported, **not video quality**, which only real productions and your ratings can show.
PostgreSQL tests use PGlite, or the server in `TEST_DATABASE_URL`.

## Known limits

- One web service should write the database. A second machine with an older local copy can bring a deleted record back
  when it restarts.
- The multilingual rules cover common wordings of about a dozen actions. Anything else is left as written and may get
  no motion plan. Continuity reads a fixed list of times, weather, places, objects and garments, and can miss or
  over-ask. Quoted speech is never read as action.
- Likely causes, instruction patterns and failed actions are inferred, not diagnoses. Character likeness and clothing
  in the video are only known from your feedback or the optional AI judge.
- Still pictures and Clipper renders can't be rated yet (only a Clipper render through its History rating), so they are
  counted, not ranked. Text-only calls (planning, descriptions, voices) are not recorded. Cost figures in the dashboard
  are video generation cost; the spend tracker has everything.
- A cost the provider did not report stays empty. A Clipper cost is the app's own total for the render.
- A job whose page is closed before it finishes stays "submitted" until it is checked again.
- The scene graph is returned by the plan and `/api/scene-graph`; the Story page shows the scene summary and checks only.
- The Director's AI plan sees measured results, but only its fixed rules apply the numeric nudge.
- PostgreSQL is tested with PGlite unless `TEST_DATABASE_URL` is set; no live server was used for this version.
- Two databases (`DATABASE_URL` main, `DATABASE_URL_MIRROR` second, e.g. local plus Railway): each gets every write and
  keeps its own list of what it has not received, so one being down never holds back the other or the local files, and
  it catches up when back; the newer record wins in both. A delete is remembered until both have it. Only the
  Intelligence records are mirrored: the render queue uses `DATABASE_URL` alone, because two queues would each claim the
  same job and render (and charge) it twice. The status shows each database (`databases` in the storage status).
- Model version is read from the model id; providers report no other.
