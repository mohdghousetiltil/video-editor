# Commercial Director: Existing Infrastructure Integration Audit

Date: 1 January 2027. Status: **approved by the owner on 1 January 2027, with decisions A, B and C as recommended.**

References: the owner's *VD0 Commercial Director: Architecture & Implementation Blueprint* (sections 1 to 15) and *VD0 as an AI Commercial Filmmaker* (12 intelligence systems, phases 1 to 5). Section numbers below are the blueprint's.

How this was made: by reading the code at commit bf8e773. No paid calls, no real ad run. "Works" means the code does it and free tests cover it, not that a real paid ad has proved it.

---

## 1. The short answer

VD0 already has most of the blueprint's layers, though under other names and split across two products:

| Blueprint layer | What VD0 already has |
|---|---|
| VD0 Core | `lib/core-mind.js`, `lib/core-team.js`, `lib/core-brain.js`, Nova (chat and voice) |
| Commercial Director | `lib/ad-maker.js` (a product link in, a finished ad out, inside one budget) driving UGC Studio (`lib/ugc/*`) |
| Film Director (the second document) | `lib/orchestrator.js` (Story planner), `lib/director.js` (model and length plan), `lib/film-producer.js` (whole film by itself), `lib/bgrun.js` (server-side run) |
| Generation Orchestrator | `lib/intelligence/model-router.js`, `model-capabilities.js`, `model-ranking.js`, `lib/models.js`, `lib/providers.js`, `lib/prices.js` |
| Quality Director | `lib/ugc/story-check.js`, `clip-look.js`, `fidelity.js`, `qc.js`, `lib/clipcheck.js`, `lib/shot-director.js`, `lib/review.js`, `lib/story-review.js`, `lib/qcreport.js` |
| Post-production | `lib/ugc/post.js`, `lib/ugc/ad-graphics.js`, `lib/timeline.js`, `lib/stitch.js`, `lib/render.js`, phone render |
| Learning | `lib/intelligence/*` (experiences, lessons, rankings, profiles, analytics), product memory in the Ad Maker |
| Budget | `lib/spend.js` (cap), `lib/credit-bank.js`, the Ad Maker's per-ad budget, `lib/money.js` |

**Recommendation: do not build a new `commercial/` tree, orchestrator, asset store or credit controller.** Make `lib/ad-maker.js` the Commercial Director, and grow the missing parts as small modules inside `lib/ugc/` and `lib/intelligence/`. This follows the blueprint's own section 15 warning about building second copies, and it keeps to your standing rule of rebuilding what exists without adding pages.

Three parts of the blueprint don't match the codebase and need your decision before Release 1 (section 5 below):
- the database,
- the new `/commercial` page,
- the refusal fallback rule.

---

## 2. What happens today when Nova makes a product ad

1. **Card.** The Nova chat tool `make_product_ad` shows a price card. "Make the ad" calls `POST /api/ad/run`. The same tap twice gives one ad, by its request key.
2. **Product.** The Ad Maker reads the page (JSON-LD, Open Graph, Amazon markup), looks on the web when the page says too little, and recognises a product it has seen before (product memory). A vision model reads the facts *from the photo too*.
3. **Product sheet.** It builds the product in UGC Studio with up to four more pictures made from the real photo (angle, packaging, detail, studio hero). Each is checked against the real photo by `fidelity.js`.
4. **Creator.** It picks the chosen creator, or the one that suits the product. Products that aren't personal (anything but beauty, hair, fashion and so on) are shot faceless: hands only.
5. **Scripts.** Research on real selling videos (`ugc/research.js`), then three scripts. The best one is kept by `pickScript`, which rules out false claims and picks the closest length.
6. **Plan.** `ugc/director.js` turns the script into shots. A plan that doesn't fit the length or fails the story check is swapped for another script, or rewritten once. Nothing is paid before this point.
7. **Price.** Every shot must have a price. If the plan is over budget, a lower resolution is tried first, with room kept for remaking a third of the shots.
8. **Pictures.** The creator holding the product, then one scene picture per shot with the person.
9. **Filming.** Up to three shots at a time. A refused shot moves to the next model (at most two). Each clip gets a word check (speech against script) and a look check (hands, face, label, motion). The smallest fix is used: cut a bad last second for free, or one remake with one added sentence.
10. **One voice.** Every talking clip is re-voiced into one ElevenLabs voice.
11. **Join.** The server joins, captions, grades and checks the ad.
12. **Ready gate.** `readyCheck` runs last. The ad is called ready only if it's the right length, every shot has a clip, no line is said twice, the product is shown in use, and nothing critical is left.

---

## 3. Stage audit (the UGC pipeline, Phase 1 of the second document)

| Stage | Verdict | Evidence |
|---|---|---|
| Script and six-beat story | **Implemented, partly enforced** | `director.js` ARC (hook 3, reveal 3, demo, review 5, result, CTA 2) is set only in the writer's instructions. Code enforces the total length (`fits`, with `overBy` allowance) and the story shape (`story-check.js`). **Nothing checks the count or order of beats.** Ads of 12 s or less use four beats (SHORT). |
| Persona and product consistency | **Implemented, unverified** | Per-shot scene pictures from the creator-with-product picture; a "same face, hair, outfit, jewellery" rule; continuity text per shot; real size in cm (`product-size.js`); the fidelity check on every made picture; the clip look check against the creator's and product's pictures. **No real paid ad has proved it.** |
| Voice and brand pronunciation | **Implemented, unverified** | `say-name.js` (Macximal as one word, with the reader's `sayAs` taking priority); speech-to-speech re-voicing to one voice; gender and language check on stock voices. If re-voicing fails, the ad is marked, not stopped. |
| Duplicates, retries, fallback | **Implemented** | One remake per shot, and the remake replaces the take; whole-ad regeneration never happens; a refused shot moves model (up to two) inside the budget; the final gate catches a line said twice; same-tap dedupe. **A provider outage or timeout doesn't fall back.** |
| Story, visual, audio, dialogue checks | **Partial** | The story check blocks before any spending. After filming, the checks cause one remake, then mark the ad "not ready". **A critical fault doesn't block export or posting.** No sound check beyond the word check and voice matching (no clipping or sync check on UGC ads; `review.js` has these for Story films). |
| Assembly | **Works (server)** | Nova's ads join on the server (`post.js`, with HyperFrames captions and FFmpeg as fallback, music ducked, loudness set). Joining on the phone exists only when you press join in UGC Studio, with the server as fallback. |

---

## 4. Gap analysis against the blueprint

Status key: **Have** (exists and fits), **Part** (exists, needs growing), **Miss** (not there), **Conflict** (the blueprint and your rules or the code disagree).

### 2. Creative intelligence
| Department | Status | Where / what's missing |
|---|---|---|
| 2.1 Strategy | Part | The Ad Maker's fact reader (audience, pain, moments, segments, kind) plus `ugc/research.js` plus `ugc/product.js` (the Product Truth Engine: verified, claimed, mentioned, never say). Missing: USPs and competitive positioning as named outputs. |
| 2.2 Three concepts | Part | Three scripts are written, but they aren't three *kinds* (emotional, premium showcase, direct response) with a rationale and price each. Five ad styles exist (`STYLES`), chosen one at a time. |
| 2.3 Scriptwriter formats | Part | Story ad, talking, first impressions, demo, problem-solution. Missing: before/after, luxury reveal, comparison, humour, corporate, and 60 s structures. |
| 2.4 Cinematography | Part | Shots carry framing, movement, camera, lighting, transition. Missing: lens, angle and focus target as fields, and any camera-grammar rules. |
| 2.5 Performance | Part | `applyPerformance`, plus expression, body, gestures, start and end pose per shot. |
| 2.6 Art and lighting | Part | Look presets and grade (`grade.js`, `look.scene`). Missing: a set palette held across a campaign. |
| 2.7 Audience | Part | The hook check in `story-check.js`. Missing: product-visibility and CTA-clarity review of the *finished* ad. |

### 3. Production Bible
| Part | Status | Where / what's missing |
|---|---|---|
| Character Bible | Have | `ugc/creator.js` (Creator Identity Pack with approval), `lib/identity-package.js`, the creator's ElevenLabs voice |
| Product Bible | Have | `ugc/product.js`, four made views plus fidelity check, real size, how it's said, product memory |
| World Bible | Part | `ugc/life.js` PLACES, the shot's environment field; Story has `story-state.js` and `intelligence/continuity.js`. Missing: one saved world per campaign. |
| Brand Bible | Miss | No logo, colours, typography or approved-claims record per brand (claims sit on the product) |
| Versioning with scope (this shot / rest / whole) | Miss | Approval remembers the approved picture, nothing more |
| Storage in PostgreSQL + R2 | **Conflict** | See decision A |

### 4. Shot Director
- The UGC shot object already holds most of the proposed schema: type, source, duration, framing, movement, camera, lighting, environment, continuity, creatorRef, productRef, dialogue, model, transition. Missing: `purpose`, `product_state`, `qc_profile`, `sequence`. **Part.**
- Shot categories: `talking_head`, `demo`, `unboxing`, `closeup`, `detail`, `reaction`, `cta`, `endcard`, `broll`, `environment`, `activity`. Product hero and macro exist as movements on `closeup` and `detail` (`REVEAL_MOVE`, `slowLook`), not as their own classes. Motion graphics live in the overlay layer, not as shots. **Part.**

### 5. Product cinematography
| Technique | Status |
|---|---|
| Hero reveal | Part: a 20° orbit with a light sweep, from the real photo |
| Macro | Part: a slow macro push-in on the detail picture |
| Motion, material, demonstration | Part: in prompts only |
| Studio hero end card | Have: made from the studio picture |
| Packaging composited over generated video | **Miss**: the real photo is only the start frame and the graphic layer |
| Geometry from several views, rendered in Three.js | **Miss**: Three.js exists only for Story's 3D guide (`guide3d.js`) and the asset library |
| 2.5D fallback for a distorted label (real photo moved with parallax, free) | Miss, but cheap: FFmpeg already animates stills |

### 6. Generation Orchestrator
| Rule | Status | Where |
|---|---|---|
| Capability registry | Have | `intelligence/model-capabilities.js`, where "unknown" stays unknown |
| Routing by shot profile | Have | `model-router.js`: eligibility, then quality for *that kind of shot*, then the cheapest that reaches the bar |
| History from real results | Have | `model-ranking.js`, `profiles.js` |
| Premium weighted score S = 0.30V + … | Part | The router weights per shot kind but picks **cheapest-above-threshold**; the blueprint wants cost only as a limit. A premium mode could be a setting on the router, not a new router. |
| One job per attempt, idempotency | Part | Ad request key; the render queue allows one job per ref; Story's `bgrun` marks "submitting" before sending and never resends. A UGC shot has an in-memory active set only. |
| Failure classes | Part | Refusal is told apart; timeout, outage and bad output aren't classified |
| Outage fallback | Miss | UGC Studio never moves provider except on refusal |
| Failed remake never overwrites an approved shot | Part | A remake replaces the take. If the remake is worse, the old take isn't kept as the winner. |
| Every attempt and cost recorded | Have | UGC job records, the spend log, Story's film record |
| Central budget | Part | Three places: the spend cap (`spend.js`), the credit bank, the Ad Maker's per-ad budget. They agree today but aren't one controller. |
| Switching provider never used to get round safety | **Conflict** | See decision C |

### 7. Post-production
| Item | Status |
|---|---|
| FFmpeg assembly, frame-exact | Have (`stitch.js`, `post.js`, `timeline.js`) |
| Captions, product name, label chip, end card | Have (`ad-graphics.js`) |
| Music ducked under voice, loudness | Have (`post.js`) |
| Foley, ambience, sound effects on ads | Part (`sfx-catalog.js` is used by Story, not by UGC) |
| Aspect-ratio versions | Part (set per project; no one-click set of three) |
| Intelligent editing (do the cuts make sense) | Miss (only the ready gate's checks) |
| Phone join with server fallback | Have |

### 8. Independent QC
| Category | Status | Where |
|---|---|---|
| Story | Have | `story-check.js`, `narrative.js`, `story-review.js` |
| Visual | Have | `clip-look.js`, `clipcheck.js` |
| Identity | Have | `fidelity.js`, `shot-director.js` (compares with earlier shots) |
| Motion | Part | `clipcheck.js` motion measure; no start/middle/end continuity compare on UGC |
| Audio | Part | `voice-check.js`, word compare; no clipping or sync check on UGC |
| Brand | Part | Claim check plus label in fidelity; no logo or typography check |
| Critical blocks export | **Miss**: it blocks only the "ready" label |

### 9. Learning
- Model-performance memory: Have (`lib/intelligence`).
- User creative memory: Part (`core-brain.js`, agent learning).
- Brand memory: Part (product memory).
- They're separate already; a brand memory record is missing.

### 10 to 13. Database, page, services, money
- **Database tables:** see decision A.
- **Lifecycle states:** Part. Ad runs have a status plus per-stage results. A restart **fails** an ad run, where Story's `bgrun` carries on.
- **/commercial page:** see decision B.
- **Server owns production:** Have. The Ad Maker and `bgrun` run on the server; the browser only shows.
- **Budget with contingency:** Have (room for one remake of a third of the shots). Estimate against actual per ad: Part. The three spend levels: Miss.

---

## 5. Decisions needed before any building

**A. Where production records live.** The blueprint assumes PostgreSQL holds production data. In VD0 it doesn't:
- All working data is JSON files on the server (`data/ugc/`, `data/bgruns.json`, `data/spend-*.json`, `data/intelligence/`), written safely by `lib/store.js`.
- PostgreSQL is used only for the render job queue (when `DATABASE_URL` is set), a mirror of Intelligence, the outcomes log, and Core's read-only copy.
- `db/schema.sql` lists 22 tables that the running app mostly doesn't use.
- R2 (`lib/objstore.js`) is used only to share files with render workers.

My recommendation: keep files as the working copy and mirror new records to PostgreSQL, the way `intelligence/store.js` already does. A move to database-first storage would be a large migration with no gain to ad quality now.

**B. The `/commercial` workspace.** It conflicts with your standing rule: *"dont add anything new pages, rebuilt what is already made and dont add any extra options make everything auto"*. My recommendation: no new page. The Commercial Director runs from Nova's ad card and UGC Studio, with your three approval points (concept, storyboard, final) shown on the existing card.

**C. Refusal fallback.** Today any refusal whose message matches words like "safety", "violat", "prohibit" or "moderat" moves the shot to another model. Both documents say switching provider must never be used to get round a safety block. This exists for one real case: Veo refusing a generated persona's face, which is a capability limit. My recommendation: switch only on person-generation and likeness refusals; any other policy refusal stops that shot and tells you.

---

## 6. Dependency graph

```
                 Nova card / UGC Studio (existing UI, no new page)
                                 |
                  lib/ad-maker.js = Commercial Director
                  /          |               |            \
     creative layer     production bible   shot plan      budget
  (ugc/research,        (ugc/creator,     (ugc/director   (spend.js +
   ugc/product,          ugc/product,      shot contract)  credit-bank +
   new: concepts.js)     new: bible.js)         |          per-ad budget)
                                                 |
                      intelligence/model-router (+ premium mode)
                                                 |
                   ugc/service generate -> providers (unchanged adapters)
                                                 |
                QC: fidelity, clip-look, voice-check, clipcheck (+ audio, motion)
                                                 |
                post: ugc/post, ad-graphics, timeline, stitch (+ product cine, sfx)
                                                 |
                final gate (readyCheck -> blocks export) -> intelligence records
```

What depends on what (left must come first):
1. Shot contract → product-cinematography shot classes → 2.5D and composite fallback.
2. Failure classes → outage fallback → premium routing.
3. Run state on disk → restart recovery → acceptance test "restart".
4. Brand bible → brand QC (logo and typography).
5. Concept types → creative approval point on the card.

---

## 7. Proposed incremental releases (files to extend)

All free to build and test with fakes. Any paid proof run would be priced and asked for first.

**Release 1: Foundation (reliability first, as both documents say)**
| Step | File(s) extended | Change |
|---|---|---|
| 1.1 Shot contract | `lib/ugc/director.js` | Write the existing shot shape down as a versioned contract; add `purpose`, `productState`, `qcProfile`; a test that every plan meets it |
| 1.2 Beat enforcement | `lib/ugc/director.js`, `lib/ad-maker.js` | Check the plan has the beats in order (four or six by length); a plan that doesn't is treated like one that doesn't fit |
| 1.3 Restart recovery | `lib/ad-maker.js` | Save run state per step and carry on after a restart (the `bgrun` way: a shot being sent is reported, never resent) |
| 1.4 Failure classes | `lib/ugc/service.js` | Refusal (person), refusal (policy), timeout, outage, bad output; decision C applied |
| 1.5 Critical blocks export | `lib/ad-maker.js`, `routes/studio.js` | A critical fault stops export and posting, not only the "ready" label |
| 1.6 Keep the better take | `lib/ugc/service.js` | A remake that checks worse doesn't replace a take that passed |
| 1.7 Ad record | new `lib/ugc/ad-record.js` (copy of the `film-record.js` pattern) | One file per ad: every attempt, check, cost, estimate against actual |

**Release 2: Creative intelligence.** Three concept types with rationale and price (`lib/ugc/concepts.js`, a new module inside UGC), USPs and positioning in the fact reader, more formats in `ugc/director.js`, and the concept approval on the existing card.

**Release 3: Production Bible.** `lib/ugc/bible.js` (brand, world, version and scope) over the existing creator and product records, and camera fields (lens, angle, focus) on the shot.

**Release 4: Generation intelligence.** A premium mode in `model-router.js` (quality first, cost as a limit), outage fallback, one central budget view over the three money places.

**Release 5: Cinematic production.** Product cinematography shot classes (hero, macro, motion, texture) placed by beat; a free 2.5D shot from the real or studio photo when a label distorts; packaging composited over generated video where text must be read; Three.js geometry only for simple shapes, with a reliability flag.

**Release 6: Post and QC.** Sound effects and ambience on ads (`sfx-catalog.js`), audio sync and clipping check on UGC (from `review.js`), motion start/middle/end compare, cut review, three aspect-ratio exports.

**Release 7: Learning and benchmarks.** A brand memory record, a fixed benchmark set of products (cosmetics, electronics, food, clothing) run with fakes in tests, and the same few products run for real only when you approve each run and its price.

### Files to leave untouched
`lib/providers.js`, `lib/openrouter.js`, `lib/models.js`, `lib/prices.js` (adapters and prices), `lib/spend.js` and `lib/credit-bank.js` (money rules; only read from), `lib/store.js`, `lib/objstore.js`, `lib/jobqueue.js`, `lib/stitch.js`, `lib/timeline.js`, the Story modules (`orchestrator.js`, `director.js`, `film-producer.js`, `bgrun.js`), which share the router and QC but not the ad flow.

### Files to replace
None.

---

## 8. Acceptance tests (blueprint section 14) against today

| Test | Today |
|---|---|
| No duplicate jobs from repeated requests | Ad request key: yes. Per shot: in memory only |
| Only failed shots replaced | Yes |
| Jobs resume after restart | Story: yes. Ads: no, the run fails (step 1.3) |
| No unauthorised overspend | Yes (budget, cap, credit bank) |
| Product continuity | Fidelity check on pictures; look check on clips; unproven on a real ad |
| Character continuity | Same as product continuity |
| Audio timing | Word check only (Release 6) |
| Final edit complete | Yes (ready gate) |
| Critical failures block export | No (step 1.5) |
| Learning traceable | Yes (`lib/intelligence`) |

The free UGC and ad tests (`test/ugc-*.test.js`, `test/ad-maker.test.js`) were started for this audit but didn't finish within 10 minutes. Their result isn't part of this report.
