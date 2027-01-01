# Nova Film Director: build progress

Written 2 January 2027, while you were away. Each phase is committed locally only. **Nothing is pushed, and nothing was paid for.**

## What happened, phase by phase

**Phase 1: the production record** (commit `bea6a38`)
- Every film and ad now keeps one record in `data/productions.json` (`lib/production.js`). The record holds:
  - the stage it is at;
  - your three approvals (A concept, B plan and budget, C final cut), with posting as its own fourth permission;
  - versioned script, storyboard and plan. A change marks whatever depends on it as needing a redo, and cancels any approval that covered it;
  - the budget: the estimate plus 15% contingency. A paid step is refused past the total, and attempts that were paid for but failed are counted apart;
  - holds, a log of every event, and where to resume after a restart.
- The ad and film runs write to it without changing what they do. Nova can read it with the new `production_status` tool.

**Phase 2: pre-production direction** (commit `eb2df8a`, `lib/film-direction.js`)
- **Brief:** anything you left out is filled with a stated assumption, not asked about. Nova asks at most one question, and only when a wrong guess would waste money.
- **Creative directions:** four directions (emotional, premium, fast social, documentary) are scored against your brief. One is recommended, with two alternatives and a reason for each.
- **Shot spec:** every shot gets a full spec: purpose, camera, size, lens, light, start and end frame, performance, what it depends on, what QC must see, and why the shot exists.
- **Plan check:** before you approve a plan, the check flags:
  - shots with no purpose;
  - missing establishing, reverse, reaction or product-insert shots;
  - jump cuts;
  - broken screen direction;
  - costume changes the story doesn't explain.

  Real faults show up in the existing plan notes.

**Phase 3: recovery, quality and supervision** (commit `750c4de`)
- **Recovery (`lib/recovery.js`):** each fault gets one class: model, policy, prompt, motion, continuity, label, rendering, audio, technical or budget.
  - Each attempt uses a different fix, and free fixes are tried first.
  - Only the failed part is remade, and a worse take never replaces one that passed.
  - A safety refusal stops that shot and never switches model. After 2 remakes, or when the contingency runs out, you decide.
- **Quality Index (`lib/quality-index.js`):** 100 points across seven parts, each with its own minimum.
  - A hard fail (wrong label, broken face, identity change, missing line, broken export) overrides the score and holds export.
  - The commercial review answers seven questions, each with its evidence, or "unknown" where there is none.
- **Supervisor (`lib/supervisor.js`):** after each shot it decides one of: continue, fix, hold, pause (spending running ahead of plan), hand over to you, or stop.
- In the ad run, a failed final gate now puts a hold on the record, and a finished ad records its score and commercial review.

**Phase 4: delivery** (commit `3c6ca70`, `lib/delivery.js`)
- **Edit list:** every take and every transition has a reason.
- **Platform cuts:** one edit as 9:16, 1:1 and 16:9.
- **Captions:** the .srt file writer.
- **Sound direction:** one voice per character, room sound under every scene, music kept under dialogue, and loudness to each platform's target.
- **Provenance:** a record of where every asset came from. Missing rights blocks delivery, a reference is never footage, and a real person's likeness needs consent.
- **Claims:** claims are checked against the product's approved claims.
- **Package:** the delivery package lists what is ready and what blocks it. Posting stays its own tap.

**Phase 5: reference videos** (commit `00e1955`)
- **Three ways in (`lib/reference/ingest.js`):** upload first, then your own connected account. A link from anywhere else gets "please upload the file". Nothing is downloaded from other people's links.
- **Free analysis (`lib/reference/analyse.js`):** ffmpeg only. It measures length, size, sound, every cut, cuts per minute, average shot, hook length and pace, and makes a contact sheet.
- **Priced, not run:** the two paid steps (transcript about 1 credit a minute, vision look about 3 credits).
- **Nova's Researcher:** has the new `analyse_references` tool.

**Phase 6: DNA, fusion, originality, memory kinds** (commit below)
- **Production DNA (`lib/reference/dna.js`):** every field records where it came from (measured, heard, paraphrased, shown or inferred), with its evidence and a confidence. A field with no support says "unknown".
- **Fusion (`lib/reference/fusion.js`):** 3 to 10 references become a new treatment. It takes what most references share, names the conflicts, gives a reason for every choice, lets the brief win over the references, and says "may be linked", never "caused by".
- **Originality check:** rejects a copied shot sequence, copied script lines, or a real creator's face or voice.
- **Memory kinds (`lib/memory-kinds.js`):** each memory is a preference, a one-time instruction, or an experimental or validated technique. Nova's `remember` now refuses to turn "make this one purple" into a lasting rule.

## Tests

- **New tests:** 7 files, about 70 tests, all passing.
- **Full suite, after Phase 1:** 1,125 pass, 6 fail, 10 skipped; after Phase 6: 1,162 pass, the same 6 fail, 10 skipped. All 6 failures are older page-text checks in scripts.html, shell.html and influencers.html, plus the 3 known voice tests. None of those files were touched.

## What is not done yet (being honest)

- **Live flows unchanged:** they still run as before. The record follows them, but does not yet make the ad or film wait for approvals A/B/C. Enforcing those waits inside the live flows is the next step. It changes how runs behave, so it needs your go.
- **Built but not wired in:** the supervisor and recovery rules are built and tested but not yet connected to `bgrun` / shot-director. Reference collections are not yet connected to chat uploads.
- **Phase 3 items not done:** brand-fidelity depth (label line by line, colours) and the model pre-spend suitability check.
- **Later (P2):** localisation, analytics and optimisation.
- **Not checked for real:** nothing has been tried on a real paid run.

## Waiting for you

- Push these six commits live.
- A paid acceptance test (the blueprint guessed about 300 to 900 credits).
- The go-ahead to make the live flows wait for approvals A/B/C.
