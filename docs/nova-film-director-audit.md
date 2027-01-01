# Nova Film Director + Social Video Intelligence: read-only audit

Date: 2 January 2027. Covers the two documents "NOVA — VD0 Film Director Architecture" (6 parts) and "NOVA Social Video
Intelligence" (4 parts). Read-only: nothing was built, changed, paid for, committed or pushed. It follows section 14 of the
first document and section 13 of the second.

## 1. The short answer

Most of what the Film Director document asks for **already exists in VD0**, but it is split across two lines that grew
apart:
- **Story films:** Orchestrator, Director, background run, shot check, stitch and QC.
- **Product ads:** Ad Maker, UGC Studio and Commercial Director releases 1 to 7.

The product ads line already has most of the document's ideas:
- three concepts, each with a reason;
- approval points;
- a shot contract;
- a Production Bible;
- failure classes;
- a hold on critical faults;
- a label check;
- budgets held in code.

The film line has:
- beat planning;
- shot specs;
- continuity state;
- a per-shot Director check;
- technical and creative QC kept apart;
- colour grading;
- a restart-safe runner that never pays twice.

What is really missing:
1. **One production record** with explicit stages and approvals for *films*, the way ads already have. Versioned
   treatment, script, storyboard and plan, with dependency tracking when something changes.
2. **A reason on every film shot** (purpose, lens, movement and why), as the ad shot contract already has.
3. **One quality verdict** that combines the scores where a critical defect always fails. Ads already hold on a critical
   fault; films only report.
4. **Diagnose-then-retry for films** using the ad failure classes, with a different fix on each attempt.
5. **The whole Social Video department.** Today Nova can watch one link (6 frames and one vision call, about 1 cent) and read
   saved viral transcripts. There is no shot detection, contact sheet, Production DNA, reference library or fusion of
   several references.

The right build is to **join and extend** what exists, not to add a new layer beside it. Seven points in the documents
clash with your earlier choices or with the code (section 6) and need your answer before any building.

## 2. Existing architecture map (who does what today)

| Document's role | What VD0 has now | File |
|---|---|---|
| Nova (director, user-facing) | Nova = CORE's voice in chat and voice, one identity, 56 tools | `server.js` /api/scripts, `lib/core-mind.js`, `lib/voice-turn.js` |
| Director Core (reasoning) | Nova's own turn plus `coreTeam.runCore` | `lib/core-team.js` |
| Specialists (controlled delegation) | 8 agents, each with its own tools: Writer, Researcher, Orchestrator, Director, Reviewer, Analyst, Publisher, Database; `consult` asks up to 3 at once; structured findings go to CORE | `lib/core-team.js`, `lib/intelligence/reports.js` |
| Orchestrator (executes) | Story planner plus post plan (transitions, titles, SFX, music); film producer runs the whole film; background runner executes | `lib/orchestrator.js`, `lib/film-producer.js`, `lib/bgrun.js` |
| Core validates knowledge | Lessons wait for owner approval; reports validated into lessons or skills; skills per agent | `lib/agent-notes.js`, `lib/intelligence/*`, `agent/skills/` |
| Production control (money) | Monthly cap and daily/weekly video limits, credit bank, one budget view, budgets held in code, nothing starts without a card tap | `lib/spend.js`, `lib/credit-bank.js`, `lib/budget-view.js`, `lib/film-producer.js`, `lib/ad-maker.js` |

The "never a second orchestrator" rule is already how it works. Nova's model never decides spending: server code prices
every step, and the owner's tap starts it.

**Naming clash:** in VD0, "Director" (`lib/director.js`) is the model and price chooser. The document's "Director" is Nova
herself. I'd keep the code names and call the new part "Nova directing", so two things don't share one name.

## 3. Current Nova capability inventory (short)

- **Chat and voice:** one memory and one runtime, as the document wants. Also "Hey Nova" on the device, talking over her,
  and a light voice path.
- **Research:** saved viral posts (TikTok, YouTube, Reddit), live search, transcripts, competitor scans, web search, and
  watching a shared link.
- **Writing:** scripts checked for length, pacing and hook, against your best videos and what you've already made.
- **Making, behind cards:**
  - story film (`propose_film`);
  - product ad (`make_product_ad`);
  - life video;
  - explainer;
  - effect;
  - scheduled videos.
- **Checking:** file check, honest video review, film record.
- **Memory:** four layers (your facts, projects, recent mistakes, her recommendations and their outcomes).

## 4. Reuse map: document section → existing code

| Document asks for | Exists | Where | Gap |
|---|---|---|---|
| Creative treatment (Dept A) | Ads: 3 concepts with reasons, owner picks | `lib/ad-maker.js` concept approval | Films have no treatment object |
| Beat Planner extension (Dept B) | Beats (what happens, why, what the audience learns, what changes) and story questions before paying | `lib/narrative.js`, `lib/script-writer.js` | Add scene purpose and character objective fields |
| Dialogue ownership | Every line has a named character and voice | `lib/screenplay.js` | — |
| Cinematography engine (Dept C) | Film shot specs (framing, blocking, performance); ad shot contract (sequence, purpose, product state, lens, angle, focus) | `lib/shots.js`, `lib/ugc/director.js` | Films lack lens, movement and **why**; take the ad contract into `shots.js` |
| Model choice (Dept D) | Director plus model router (eligibility, quality, price, measured success) | `lib/director.js`, `lib/intelligence/model-router.js` | — |
| Cost estimate and budget | Prices from the price table, fit to budget, held before sending | `lib/director.js`, `lib/bgrun.js`, `lib/prices.js` | Show estimated, reserved, actual, failed-paid and contingency separately on one card |
| Production Bible (Dept E) | Ads: creator identity pack, product sheet, brand and world bible with versions. Films: scene state carried shot to shot | `lib/ugc/bible.js`, `lib/ugc/creator.js`, `lib/ugc/product.js`, `lib/story-state.js`, `lib/intelligence/continuity.js` | Films have no character and prop references tied to pictures |
| Edit decision list (Dept F) | One shared timeline, frame-exact; Orchestrator plans transitions, titles and sound | `lib/timeline.js`, `lib/orchestrator.js`, `lib/stitch.js` | Already an EDL in practice; give it a name and show it |
| Colour grading | LUT grading and shot matching, free | `lib/grade.js` | — |
| Audio | ElevenLabs voices, music moods, SFX catalog, sound mix | `lib/elevenlabs.js`, `lib/music.js`, `lib/sfx-catalog.js`, `lib/sound.js` | — |
| Technical QC (Dept G) | ffmpeg measures motion, frozen and duplicate shots, audio and clipping | `lib/clipcheck.js`, `lib/review.js` | — |
| Creative QC, kept apart | Did the film tell its story; AI opinion never changes the technical score | `lib/story-review.js`, `lib/qcreport.js` | — |
| Pass / Warning / Fail | Used in QC reports | `lib/qcreport.js`, `lib/ugc/qc.js` | — |
| Critical defect overrides average | Ads: a critical fault holds export and posting | `lib/ugc/service.js` (release 1) | Films only report; add the same hold and the 100-point index |
| Shot review against plan and neighbours | One small vision call per clip; face or coat changes noticed | `lib/shot-director.js` | — |
| Idempotent jobs, restart recovery | Marked on disk before sending, never resent; join continues after restart | `lib/bgrun.js`, `lib/store.js`, `lib/jobqueue.js` | — |
| Failure diagnosis (sec 13) | Ads: refusal classes, a worse remake never replaces a pass, label remade from the real photo | `lib/ugc/failure.js`, `lib/ugc/fidelity.js` | Films: rotate the correction strategy per attempt |
| Production history | One record per film (every take, cost, verdict, why); History page | `lib/film-record.js`, `lib/history.js` | — |
| Model intelligence and learning (sec 6) | Experiences, lessons, model ranking, evidence; lessons need approval | `lib/intelligence/*` | Promotion rule ("evidence sufficient?") exists only partly; make it explicit |
| Creative preferences | Your rules and facts, your best-rated videos | `lib/core-brain.js`, `my_best` tool | — |
| Nova's status in plain words (sec 11) | She already narrates steps ("Director is choosing models") | `lib/core-team.js` | Production status answers like "8 of 10 shots done" |

**Social Video document:**

| Asks for | Exists | Gap |
|---|---|---|
| Accept TikTok, Reels, Shorts and YouTube links | `lib/fetchlink.js` (yt-dlp) and `watch_link_video` | See clash 6 on access method |
| Uploaded video files | Upload paths exist (face swap, copy motion) | None for research |
| Metadata and engagement with timestamps | Trend store keeps `firstSeen`/`lastSeen`; `track_video` keeps day 1 and day 7 numbers | Reference videos are not recorded this way |
| Keyframes | 6 evenly spaced frames | **Shot-boundary detection** (ffmpeg `scdet`, free, no new library) and a contact sheet |
| Transcription | ElevenLabs Scribe through the existing speech path; saved YouTube transcripts | Timestamps per line; verbatim vs inferred labels |
| On-screen text (OCR) | Label check reads printed text (ads) | Use the same vision call on keyframes |
| Cinematography and editing analysis | One vision summary (hook, why it works) | Cut rate, average shot length, hook length: **measured free with ffmpeg** |
| Production DNA, technique library | — | New, stored as files with the intelligence store |
| Reference fusion (3 or 5–10 references) | — | New |
| Learning across collections | Lesson system (approval-gated) | Feed DNA patterns in as *experimental* until validated |

## 5. What is missing (the real build list)

1. **Film production record and stages.** One record per Nova production: brief, treatment, script and storyboard, plan
   and budget, shots, cut, delivery. Each has versions and "made from" links, so a story change marks only what depends on
   it as stale. The ad run already has a waiting and approval mechanism; films reuse that pattern.
2. **Film shot contract with reasons:** purpose, lens, angle, movement, focus, and why, in `lib/shots.js`, matching the ad
   contract.
3. **One quality verdict:** the 100-point VD0 Film Quality Index over the existing technical and creative checks. Hard
   failures (wrong branding, broken face, identity change, missing line or scene, broken export) always fail.
4. **Critical-fault hold for films,** as ads already have.
5. **Diagnose before retrying, for films:** the failure classes, a different strategy each attempt, a per-shot limit, and
   never over the approved money.
6. **Budget card detail:** estimated, reserved, actually spent, failed-but-paid, and a contingency line.
7. **Social Video department:** link or upload, free ffmpeg shot detection and measurements, keyframe contact sheet, timed
   transcript, one vision pass per shot group, Production DNA file, reference collections, and fusion into a new original
   treatment that feeds stage 1.
8. **Originality check** before a fused plan is shown: no shot-for-shot sequence, script or creator likeness copied.

## 6. Clashes with your earlier choices (your answer needed)

1. **Storage (decision A).** Both documents want new PostgreSQL tables (13 `director_*` and 12 `nova_*`). Your decision A
   was: files are the working copy, mirrored to PostgreSQL the way Intelligence is. R2 is used only for sharing files with
   render workers.
   *Recommendation:* keep decision A. The new records are JSON files through `lib/store.js`, with optional mirroring.
   Reference videos and frames stay on disk, with R2 only where it is already used. R2 must never cause charges.
2. **New screens (decision B and the "no new pages" rule).** "Director Workspace", "Production Monitor" and "Nova
   Intelligence → Reference Library" would be new pages or sections.
   *Recommendation:* no new pages. Stages, approvals, budget and progress appear as cards in Nova's chat. Finished work goes
   to History. Reference analyses are chat cards and live in the existing CORE page's data, with no new tab unless you say
   so.
3. **Number of approvals vs "make everything auto".** The document has 6 user approvals (M0, M1, M2, M3, M5, M6). Ads today
   have 3 (concept; pictures and shots; final), and only when a run asks for them.
   *Recommendation:* 3 taps. Brief and treatment on one card, script, storyboard and plan with budget on one card, final cut
   and delivery on one card. Everything between is automatic.
4. **Safety refusals (decision C).** Section 13's retry loop must not switch model or reword a shot to get past a policy
   refusal. Decision C stays: only a refused persona face moves to another model, and a safety refusal stops that shot and
   tells you.
5. **"Eight departments" vs the existing 8 agents.** They are different lists. *Recommendation:* map the departments onto
   the current agents and skills (Creative Director and Screenwriter → Writer; Cinematographer and Planner → Orchestrator
   and Director; Continuity, Editor and QC → Reviewer; Research → Researcher). Add at most skills, not new running agents.
   The document itself says not to create permanent agents.
6. **How reference videos are fetched.** The Social document says official APIs only and "never bypass platform
   restrictions". Today `fetchlink.js` uses yt-dlp for public TikTok, Instagram and YouTube pages. That is a download
   route, not an official API, and may be against those platforms' terms.
   *Your call:* (a) keep yt-dlp for public links as today; or (b) research references by **upload first**, with links used
   only where the platform allows it. For a reference library I'd lean to (b).
7. **New libraries and models.** The document suggests PySceneDetect and Whisper. *Recommendation:* neither. ffmpeg's scene
   filter does shot detection for free, and transcription already goes through the existing ElevenLabs Scribe path. No new
   expensive model is needed.

Already agreed and matching: Nova keeps her current look, with no particle orb or face (reverted today). Voice and text stay
one Nova. Provider names are never shown in the app.

## 7. Database and migration requirements

With decision A kept, **no database migration is needed.** New files:
- `data/productions/<id>.json` (one production: stages, versions, approvals with who, when and which version, links);
- `data/references/<collection>/<video>.json` (metadata with retrieval times, shots, transcript, DNA);
- frames under `work/references/…`.

They are mirrored to PostgreSQL only if you want, as Intelligence is. The unused tables in `db/schema.sql`
(`director_budgets`, `stories`, `story_scenes`, `spend_ledger`) are left alone.

## 8. Proposed implementation file map (extend first, add only where nothing fits)

| Change | Files |
|---|---|
| Production record, stages, versions, staleness | **new** `lib/production.js` (pure, tested); hooks in `lib/film-producer.js`, `lib/ad-maker.js` |
| Treatment for films (3 directions, one recommended) | `lib/orchestrator.js` (plan step), `lib/script-writer.js` |
| Scene purpose and character objective | `lib/narrative.js` |
| Film shot contract with reasons | `lib/shots.js` (reuse the contract shape from `lib/ugc/director.js`) |
| Film bible (characters, props, references) | `lib/story-state.js`, `lib/ugc/bible.js` (shared shape) |
| Quality Index and hard fails | `lib/qcreport.js`, `lib/story-review.js` |
| Critical hold for films | `lib/bgrun.js`, `lib/stitch.js` |
| Diagnose-then-retry for films | `lib/shot-director.js`, `lib/bgrun.js`, `lib/ugc/failure.js` (shared) |
| Budget card detail | `lib/budget-view.js`, `lib/film-producer.js` |
| Nova's stage cards and plain-words status | `lib/agent-tools.js` (a `production_status` tool), `public/scripts.html` cards |
| Social: ingest, free measurements, contact sheet | **new** `lib/reference/ingest.js` (ffmpeg `scdet`, cut rate, hook length), reuse `lib/fetchlink.js` and upload |
| Social: transcript with times, OCR, vision pass | **new** `lib/reference/analyse.js` (reuse `lib/elevenlabs.js` transcription and `watch_link_video`'s vision call) |
| Production DNA, library, fusion, originality check | **new** `lib/reference/dna.js`, `lib/reference/fusion.js`; tools `analyse_references`, `fuse_references` in `lib/agent-tools.js`, given to the Researcher and Writer |

## 9. Phased plan

| Phase | What | Paid? |
|---|---|---|
| 0 | This audit | No |
| 1 | Production record, stages (3 taps), versions and staleness, budget card detail, status tool. Tests only. | No |
| 2 | Film treatment (3 directions), scene purpose, film shot contract with reasons, film bible | No (planning uses existing cheap text calls only when you run it) |
| 3 | Diagnose-then-retry for films, critical hold, Quality Index | No to build; a real test needs your yes |
| 4 | Social A and B: upload or link, free ffmpeg measurements, contact sheet, timed transcript, one vision pass, report | No to build; an analysis costs about 1–3 cents per video, shown first |
| 5 | Social C and D: DNA library, fusion of 3 to 10 references, originality check, experimental-to-validated learning | No to build |
| 6 | The acceptance run: the 30-second luxury watch brief end to end | **Yes.** Priced and asked first |

Each phase: a plan, focused changes, tests, a full regression run, a report, then your go for the next phase.

## 10. Test and acceptance strategy

- **Unit tests** (free, fixtures and synthetic media):
  - stage transitions and the 3-tap approval rule;
  - "cannot start without approval";
  - staleness after a story change;
  - budget never exceeded, with failed-but-paid counted;
  - hard fail overriding a high score;
  - retry strategy rotation and limits;
  - a safety refusal stopping the shot;
  - ffmpeg shot detection on a generated test clip with known cuts;
  - timestamps;
  - "unclear speech is marked, not invented";
  - DNA shape;
  - fusion rejecting conflicting techniques;
  - originality check;
  - recovery after a restart.
- **Existing suite:** all 117 test files stay green, apart from the known pre-existing failures.
- **Document section 16 table:** each row maps to one of the tests above. Rows "Generation" and "Editing" are already
  covered by the ad and film tests.
- **End to end (paid, only with your yes):** the 30-second watch brief. Success means a coherent, directed film, judged by
  the Quality Index with no hard fail, and by you watching it.
