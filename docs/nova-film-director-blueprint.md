# Nova Commercial Film Director: unified implementation blueprint

Date: 2 January 2027. This blueprint builds on the audit (`docs/nova-film-director-audit.md`), your decisions on its seven
clashes, and the eight capabilities you added. **Nothing is built until you approve it.** No paid runs, commits or pushes.

## 0. Decisions this blueprint follows

| # | Decision (yours) | What it means in the build |
|---|---|---|
| 1 | Files are the working store | New records are JSON files through `lib/store.js`; PostgreSQL mirroring only if you ask; no migration |
| 2 | Keep Nova's experience, contextual cards | No new page or tab. Stages, approvals, budget, progress, QC and delivery appear as cards in Nova's chat; finished work goes to History |
| 3 | Three approval milestones | **A** concept; **B** production plan and budget; **C** final cut. Publishing is a separate, fourth permission, never automatic |
| 4 | Never bypass a refusal by switching providers | Decision C as built: only a refused *persona face* (a capability limit) may move model; a policy refusal stops that shot and Nova tells you |
| 5 | Departments as skills on existing agents | No new running agents. New `SKILL.md` files under `agent/skills/` for the existing Writer, Researcher, Orchestrator, Director and Reviewer |
| 6 | Three ingestion methods, upload first | Upload; official platform access where a platform gives it; an external link is checked for an authorised route, otherwise Nova asks for the file. yt-dlp is not the foundation of reference research |
| 7 | Reuse ffmpeg and existing transcription | Shot detection with ffmpeg's scene filter; speech through the existing ElevenLabs Scribe path; no PySceneDetect, no Whisper, no new paid model |
| — | Nova's look | Unchanged: the original orb. No particle orb, no face |

Standing rules that also apply: no new options in Settings (everything automatic), phone buttons are icons only, provider
names are never shown in the app, 1 credit = A$0.01, R2 never causes charges, and no paid test without your yes.

## 1. The pipeline Nova will run, with who does each stage

Each stage lists what already exists, what is new, and the gate before the next stage. "Skill" means a new `SKILL.md` on an
existing agent. "Tool" means a new entry in `lib/agent-tools.js`.

| # | Stage | Agent / code | Exists | New | Gate |
|---|---|---|---|---|---|
| 1 | **Discovery and research** | Researcher | Trend store, live search, transcripts, web search, competitor scan, product page reading (`lib/ugc/research.js`) | Reference collections from uploads (section 4) | — |
| 2 | **Pre-production brief** (capability 1) | Nova + Writer skill `brief` | Ad Maker reads the product and facts | A **brief record**: objective, audience, intended feeling, platform, aspect, length, deliverables, constraints. Missing facts are filled with stated assumptions, not asked (at most one question, only when a wrong guess would waste money) | — |
| 3 | **Creative development** | Writer skill `treatment` | Ads: three concepts with reasons (`lib/ad-maker.js`) | The same for films and for any commercial: 3 directions, one recommended, with hook, story, visual identity, feeling and ending | **Approval A: concept** |
| 4 | **Script and storyboard** | Writer, Orchestrator | Beats (`lib/narrative.js`), dialogue owners (`lib/screenplay.js`), shot specs (`lib/shots.js`), storyboard check (ads) | Scene purpose and character objective on beats; the **shot specification** on every shot (section 3) | — |
| 5 | **Production planning** | Director, Orchestrator skill `schedule` | Model router, price table, budget fitting (`lib/director.js`, `lib/intelligence/model-router.js`) | A **risk list** (shots likely to fail, from the lesson store) and the **budget card** (estimated, contingency, total, against the tightest limit from `lib/budget-view.js`) | **Approval B: plan and budget** |
| 6 | **Asset development** | Director, UGC Studio | Creator identity pack, product sheet, brand and world bible (`lib/ugc/*`), persona pictures, voices | **Film bible** with the same shape (section 2); reference pictures tied to each character, product, location and prop | — (inside approved budget) |
| 7 | **Production** | Background runner, Director | Restart-safe runs that never pay twice (`lib/bgrun.js`), per-shot check (`lib/shot-director.js`), ad shot flow (`lib/ugc/service.js`) | Continuity check before and after each shot against the bible; **failure recovery** (section 5) | automatic, inside the approved money |
| 8 | **Post-production** (capability 5) | Orchestrator skill `editor` | Timeline (`lib/timeline.js`), stitch (`lib/stitch.js`), grading (`lib/grade.js`), captions (`lib/captions.js`), music and SFX, loudness (`lib/sound.js`, `lib/ugc/post.js`), best take kept (`lib/bgrun.js`) | Editor decisions written as an **edit decision list**: take choice with reason, shot lengths from pacing, transitions only where they mean something, music cut points; **platform cuts** (9:16, 1:1, 16:9) from one edit | — |
| 9 | **Quality assurance** (capability 6) | Reviewer skills `qc`, `commercial-review` | Technical QC (`lib/clipcheck.js`, `lib/review.js`), creative QC (`lib/story-review.js`), QC report (`lib/qcreport.js`), label check and critical hold (ads) | **VD0 Film Quality Index** (100 points, section 6) with hard fails; the **commercial effectiveness** review; critical hold extended to films | **Approval C: final cut** |
| 10 | **Delivery** (capability 7) | Publisher | Posting card (`lib/core-social.js`), History | The **delivery package** (section 7) | Publishing is its own tap |
| 11 | **Learning** | CORE | Experiences, lessons (approval-gated), model ranking, owner lessons, four memory layers | The three-way split of memory with promotion rules (section 8) | your approval for any rule |

## 2. Production Bible and continuity (capability 2)

**One bible per production**, built on the existing ad bible (`lib/ugc/bible.js`) so films and ads share one shape:

| Part | Holds | Source today |
|---|---|---|
| Characters | Look, clothing per scene, age presentation, build, voice, manner; reference pictures | Creator pack (ads); cast refs (`lib/cast-refs.js`, `routes/castrefs.js`) |
| Product | Packaging, label text, colours, size | Product sheet and size (`lib/ugc/product.js`, `lib/product-size.js`) |
| Brand | Colours, logo, allowed and forbidden claims | Brand bible (release 3) |
| Locations and props | Description, reference picture, state changes | World bible (ads), scene state (`lib/story-state.js`) |
| Look | Lighting, grade, camera language | `lib/grade.js` looks, `lib/cinematic.js` |
| Space | Screen direction, positions, start and end of each shot | `lib/shots.js` blocking, `lib/story-state.js` |

**Rules:**
- A change such as a black jacket becoming red is allowed only when a beat says why. Otherwise the pre-shot check flags it
  and the prompt is corrected before paying.
- After each shot, the existing per-shot vision check compares the clip with the bible pictures and the previous shot.

Files: `lib/ugc/bible.js` (shared shape); `lib/story-state.js` and `lib/intelligence/continuity.js` (checks). New file:
`lib/production-bible.js`, only if the shared shape can't live in `bible.js` cleanly.

## 3. The shot specification (capability 3)

Every shot, film or ad, carries this. It extends the ad shot contract (release 2) into `lib/shots.js`:

`purpose · subject and action · camera position and movement · shot size and composition · lens look and depth of field ·
lighting and atmosphere · start frame and end frame · dialogue, sound and performance · continuity dependencies (which
shots and bible entries it relies on) · acceptance checks (what QC must see) · why it exists and what the audience should
feel`

- The model prompt is **written from** the specification. The specification, not the prompt, is what is kept and reviewed.
- A free check refuses a plan in which any shot has no purpose or no acceptance checks. Two same-framed shots in a row are
  flagged, as the storyboard check already does.

## 4. Social Video Intelligence (research, deconstruction, fusion)

**Ingestion, in this order:**
1. **Upload** (primary). One to ten files per collection.
2. **Official access:** a platform's own API, where one exists and you have connected it.
3. **External link:** Nova checks for an authorised route. If there is none, she asks for the file.

The current `watch_link_video` tool (yt-dlp) stays as it is for quick one-off looks. It is not used to build the reference
library.

**Deconstruction.** The first steps are free ffmpeg work:
- duration, frame rate, resolution and audio;
- shot boundaries (scene filter);
- cut rate, average shot length and hook length;
- a keyframe contact sheet.

Then two paid steps, each priced first:
- a timed transcript through the existing Scribe path, about 1 credit per minute;
- one vision pass per group of keyframes for framing, movement, light and on-screen text, about 1–3 credits per video.

Outputs keep four things apart: what was heard verbatim, what is paraphrased, what is inferred, and what is shown on screen.
Unclear speech is marked unclear.

**Production DNA** is one file per video, with an evidence link and a confidence for every field. It covers:
- style and hook;
- narrative;
- camera and light;
- editing and sound;
- colour and feeling;
- message;
- reusable techniques.

**Fusion** takes a collection of 3 to 10 references and the brief. It picks compatible techniques, names conflicts, and
gives its reasons. The result is a **new treatment** that feeds stage 3.

An **originality check** runs before the fused treatment is shown. It rejects a copied shot sequence, script lines, or a
real creator's face or voice.

**Performance:** views and other numbers are kept with the time they were read. Nova says "may be linked", never "caused
by".

Files, all new:
- `lib/reference/ingest.js`;
- `lib/reference/analyse.js`;
- `lib/reference/dna.js`;
- `lib/reference/fusion.js`;
- tools `analyse_references` and `fuse_references`, given to the Researcher and Writer.

Storage: `data/references/<collection>/`, with frames under `work/references/`.

## 5. Failure recovery (capability 4)

The classes extend `lib/ugc/failure.js` and are shared with films:

`model (refused person, outage, timeout) · policy refusal (STOP) · prompt (the shot shows the wrong thing) · motion (frozen,
warped) · continuity (identity, costume, prop) · rendering (join, export) · audio (missing line, clipping) · technical (file)`

**Loop per shot:**
1. QC names the fault.
2. The class is recorded, with its likely cause.
3. A **strategy table** picks a *different* fix from the one already tried. For example:
   - use the real product photo for a label fault;
   - try a steadier move or a shorter clip for motion;
   - use the bible reference frame as the start picture for continuity;
   - re-join only for rendering;
   - re-voice only the line for audio.
4. Only the failed part is remade.
5. The new take is checked against the specification. A worse take never replaces a passed one.
6. The loop escalates to you when a per-shot limit is reached (2 remakes by default, as today), the contingency is used up,
   or a policy refusal happens.

Every attempt is written to the film record and to the Intelligence store, so a failure becomes a lesson candidate.

Files: `lib/ugc/failure.js`, `lib/shot-director.js`, `lib/bgrun.js`, `lib/ugc/service.js`.

## 6. Quality: the VD0 Film Quality Index and commercial review (capability 6)

**Score weights (100 points):**

| Part | Points |
|---|---|
| Creative and narrative | 20 |
| Cinematography and composition | 20 |
| Visual realism and motion | 15 |
| Continuity | 15 |
| Editing and pacing | 10 |
| Audio | 10 |
| Commercial effectiveness | 10 |

Each part has its own minimum.

- **Technical score:** measured only, from `clipcheck`, `review` and `stitch` checks.
- **Creative score:** from `story-review` and the vision review. AI opinion is never more than a warning on technical
  items, as it is now.

**Hard fails** override any score: wrong branding or label, broken face, identity change, missing critical line or scene,
broken or incomplete export. A hard fail **holds export and posting**, for films as well as ads.

**Commercial review** answers, with evidence per answer:
- Is the product clear in the first seconds?
- Does the opening earn attention?
- Is the value clear?
- Does the story build desire or trust?
- Is the call to action right?
- Does it fit the audience?
- Is the product accurate and attractive?

For social campaigns it compares the film with the reference DNA, marking evidence apart from assumption.

Files: `lib/qcreport.js`, `lib/story-review.js`, `lib/ugc/qc.js`, a new Reviewer skill `commercial-review`.

## 7. Delivery package (capability 7)

Built after Approval C, all free, from what the pipeline already made:

| Item | Made by |
|---|---|
| Master video | `lib/stitch.js` / `lib/ugc/post.js` |
| Platform cuts (9:16, 1:1, 16:9) | The same timeline re-framed: `lib/timeline.js` plus crop and pad |
| Captions burned in and a `.srt` file | `lib/captions.js` (the SRT writer exists in `lib/studio/assemble.js`) |
| Thumbnail and cover | The best-scoring keyframe with the title (`lib/studio/renderers.js` pattern) |
| Script, storyboard, shot list | The production record |
| Music and asset attribution | Music is generated or CC0 (`lib/music.js`); stock 3D is CC0; the record lists each source |
| Cost report | Spend log plus film record: estimated, reserved, spent, failed-but-paid |
| QC report | Section 6 |
| Version history | The production record |

The package shows as one card in Nova's chat, with a zip download, and is kept in History. **Publishing** stays the existing
posting card with its own tap.

## 8. Production memory (the three sources you named)

| Memory | What it keeps | Lives in | Promotion rule |
|---|---|---|---|
| Project memory | Brief, treatment, script, bible, decisions, assets, every take | Production record, film record, `lib/core-projects.js` | Never leaves the project |
| Creative intelligence | Techniques from references and from our own results; model performance | Reference DNA, `lib/intelligence/*` | Experimental → **validated** only with evidence across several productions, and your approval (the existing lesson gate) |
| Your preferences | Approved styles, pacing, quality bar, working patterns | `lib/core-brain.js` (user layer) | Saved as a preference only when you repeat it or say "always". A one-time instruction stays in that project |

Each stored item is labelled with its kind: *preference*, *one-time instruction*, *experimental technique* or *validated
technique*. An unusual single request can't leak into every future film.

## 9. Observability and recovery (capability 8)

| Need | Exists | New |
|---|---|---|
| Persistent job state | `lib/store.js`, `lib/bgrun.js`, `lib/jobqueue.js` | Production record holds the stage and the last good step |
| Idempotency and retry limits | Marked before sending, never resent; per-shot limit | Applied to every new paid step (analysis, re-voice) |
| Provider timeout and failure tracking | `lib/outcomes.js`, Intelligence experiences | Failure class on every attempt |
| Resume from the last good stage | Runs survive restarts; join resumes | Every stage resumes from the record, so a restart mid-plan does not replan or repay |
| Asset integrity | ffmpeg file checks (`lib/clipcheck.js`, `check_video`) | A checksum and size check on every kept asset in the package |
| Budget reservation and reconciliation | Money held before sending (`lib/bgrun.js`) | After the run, reserved vs actual vs failed-paid, written to the cost report |
| Audit trail | Spend log, film record, History | One append-only `events` list in each production record: approvals (who, when, version), spends, remakes, holds |
| Version history | Bible versions (ads) | Versions for brief, treatment, script, storyboard, plan and cut, with "made from" links so a change marks only its dependants stale |

## 10. Cost and permission boundaries

- **The server decides spending, never the model.** Every paid step is priced from the price table. It is refused when it
  would pass the smallest of:
  - the approved production budget;
  - the monthly cap;
  - the daily and weekly video limits;
  - the credit bank balances.
- **Approval B** fixes the budget, including a contingency line (default 15%). Remakes come only from the contingency. More
  money means a new card with the reason and the amount.
- **A failed but paid attempt** counts against the budget and is shown in the cost report.
- **Nova may do on her own, inside Approval B:**
  - change a failed prompt;
  - pick another take;
  - try another move within the approved look;
  - reorder shots without changing the story;
  - fix edit and audio problems;
  - remake from the contingency.
- **Nova may not:**
  - exceed the money;
  - change the approved concept, length or format;
  - add a new paid service;
  - bypass a refusal;
  - publish.
- **Research costs** are shown before they run: about 1 credit per minute of transcript and 1–3 credits per video for
  vision. The free ffmpeg steps always run first.
- **Database:** the Database agent keeps its read-only copy. No production code writes to the app's real database.

## 11. Build order and dependencies

```
P1 Production record + 3 approvals + events + versions/staleness + budget card   (everything depends on this)
 ├─ P2 Brief + treatment (films) + beat purpose + shot specification + film bible
 │    └─ P3 Failure classes for films + strategy table + continuity checks + critical hold
 │         └─ P4 Editor EDL + platform cuts + Quality Index + commercial review + delivery package
 └─ P5 Reference ingestion (upload/official/link-check) + free ffmpeg analysis + transcript + vision pass
      └─ P6 Production DNA + fusion + originality + memory labels and promotion rules
P7 Acceptance run (paid, your yes)
```

- P2 and P5 can proceed in parallel after P1.
- Every phase is free to build: tests only, with fixtures and synthetic clips.
- Each phase ends with the full test suite and a report, and waits for your go.

## 12. Acceptance tests for every stage (all free, automated)

| Stage | Test passes when |
|---|---|
| Brief | A vague brief yields a complete brief record with marked assumptions and at most one question |
| Creative | 3 directions, each with a reason; one recommended; nothing paid before Approval A |
| Script/storyboard | Every shot has a purpose and acceptance checks; a plan with a purpose-less shot is refused |
| Planning | The budget card sums correctly; a plan above the tightest limit is refused before Approval B |
| Bible | A red jacket in scene 4 without a beat reason is flagged before paying |
| Production | A restart mid-run resends nothing; only the failed shot is remade |
| Recovery | A label fault uses the product photo; the second attempt uses a different strategy; a policy refusal stops with no model switch; the limit escalates |
| Editing | The EDL has a reason for each take and transition; 3 platform cuts share one edit |
| QC | A score of 92 with a wrong logo fails and holds export |
| Commercial | Each question has evidence; assumptions are marked |
| Delivery | The package has every item; checksums match; nothing is posted without the tap |
| Memory | A one-time instruction is not saved as a preference; an experimental technique is not used as a rule |
| References | An upload gives shots at the right timestamps (a synthetic clip with known cuts); an inaccessible link asks for an upload; unclear speech is marked; the fusion rejects a copied sequence |
| Money | Across a simulated run with failures, spend never passes the approved budget |
| Existing | All 117 existing test files pass, apart from the known earlier failures |

## 13. The first real acceptance test (paid, only with your yes)

This is your flow, run once on the live app with a real commercial brief, for example the 30-second luxury watch:
1. You give the brief.
2. **Approval A:** concept.
3. **Approval B:** plan and budget.
4. Nova produces the film on her own, remaking within the contingency.
5. **Approval C:** final cut.
6. You receive the delivery package and production report.

**Pass** means:
- no hard fail;
- a Quality Index of at least 80;
- spend at or under the approved budget;
- continuity held across the shots;
- at least one failure recovered without you;
- you judge it a directed film, not a set of clips.

Before running it I'll give you the estimated price and wait for your yes. At today's prices a 30-second, 6–8 shot film at
720p is roughly 300–900 credits, depending on the models the Director picks.

## 14. Advanced Studio capabilities (added 2 January 2027, with your P0/P1/P2 priorities)

All follow the decisions in section 0: files as the store, cards not pages, three approvals, refusals never bypassed,
skills on existing agents, no new libraries.

| Priority | Capability | Where it lands | Builds on |
|---|---|---|---|
| P0 | Unified lifecycle and state recovery | Phase 1 (this phase): `lib/production.js` | `lib/store.js`, `lib/bgrun.js` |
| P0 | Production Bible and continuity | Phase 2 (section 2) | `lib/ugc/bible.js`, `lib/story-state.js` |
| P0 | Shot direction **and coverage** | Phase 2: the shot specification (section 3) plus a free **coverage check**: each scene is checked for an establishing or wide shot, medium, close-up, insert and reaction as its story needs, with reverse angles for dialogue. Gaps are flagged before Approval B | `lib/shots.js` (coverage for speech already exists) |
| P0 | Product and brand fidelity | Phase 3: label text line by line, colours against the product photo, proportions against the product size, duplicated or extra parts, the same product look across shots, claims checked against the product sheet's approved claims. A fidelity fault is a hard fail | `lib/ugc/fidelity.js`, `lib/ugc/bible.js` (claims), `lib/product-size.js` |
| P0 | Editing and audio finishing | Phase 4 (section 7) plus **sound direction**: voice consistency per character, ambience and foley from the SFX catalog under each scene, music cut to the edit, dialogue kept clear over the bed, loudness to each platform's target | `lib/sound.js`, `lib/sfx-catalog.js`, `lib/ugc/post.js`, `lib/music.js` |
| P0 | **Live supervision** (the six-shot example) | Phase 3: after each shot the runner keeps a per-shot status (approved, warning, failed with class). Repairs run in dependency order, then the **sequence** is rechecked (neighbours, continuity), not only each clip. The status card shows stage, queued and running jobs, done and failed shots, QC, budget used, provider reliability, estimated finish, and Nova's current decision or blocker, in Nova's chat | `lib/bgrun.js`, `lib/shot-director.js`, `lib/outcomes.js` |
| P0 | **Model independence** | Already the principle of `lib/intelligence/model-router.js`. Phase 3 adds per-task scores (faces, hands, packaging, multi-person, landscape) from measured results, and a **pre-spend suitability check**: a model weak at what a shot needs is skipped before paying. Safety refusals and your permissions still override | `lib/intelligence/model-router.js`, `model-ranking.js` |
| P1 | Casting and performance direction | Phase 2: a **performance line** in each shot's specification (expression, pause, gesture, posture, eye line, where the product is held, reaction of others). The cast is chosen from your personas by brief fit; face and voice stay locked through the bible | `lib/shots.js` performance, `lib/ugc/creator.js`, `lib/voices.js` |
| P1 | Advanced cinematography | Phase 2 skill `cinematography` on the Orchestrator: shot-reverse-shot, eye lines, the 180-degree rule, screen direction, match cuts, motivated transitions and light, foreground/mid/background, lens look, movement continuity. A free check flags a broken screen direction or a crossed line. Each choice carries its reason | `lib/shots.js`, `lib/orchestrator.js` |
| P1 | Creative experimentation | Phase 2: up to 4 directions made and scored internally (emotional, premium luxury, fast social, documentary) against brief, audience and budget. You see the recommended one with 2 alternatives at Approval A. **Alternative hooks** remake only the opening shots | `lib/ad-maker.js` concepts |
| P1 | Rights and compliance | Phase 4: an **asset provenance record** in each production. Music (generated or CC0), voices (ElevenLabs, licensed), personas (generated, no real likeness without your OK), product pictures (from the brand's own page), reference videos (research only, never reused as footage), and an AI disclosure note where a platform requires it. Advertising claims come only from the approved claims. Missing rights is a hard fail for delivery | `lib/ugc/bible.js` claims, `lib/music.js`, `lib/real-person.js` |
| P2 | Localisation | Later: adapted script (not word-for-word translation) per language and market, a local voice, subtitles, regional claims, the same edit re-cut per platform | `lib/hinglish.js` pattern, `lib/captions.js` |
| P2 | Commercial analytics | Later: estimated vs actual cost, cost per approved shot, remake rate, time to finish, QC pass rate, revisions, approval rate, post results from `track_video` and YouTube analytics | `lib/outcomes.js`, `lib/core-social.js` |
| P2 | Campaign optimisation | Later, once analytics have data | — |

Phase 1 stays as planned: it is the P0 lifecycle and recovery foundation everything above hangs on.
