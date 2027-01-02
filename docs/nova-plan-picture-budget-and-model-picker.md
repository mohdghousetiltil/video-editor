# Two plans: the picture-budget fix and Nova's model picker

2 January 2027. **Status:** both plans are built and tested locally, but not committed, pushed or tried on a paid run.

What was built differs from the plan in these places:
- The future kinds' first tries are kept at the estimated price, so a remake only happens when earlier pictures came in well under it.
- The Film Producer wasn't changed. It has no budget count of its own to reconcile.
- The picker's scores start from our own judgement and are marked "not yet measured".
- Only the studio writer, concepts, research, the Ad Maker's page reading and the clip/label checks use the picker so far. Other call sites keep their models for now.
- The scripts writer is Claude Sonnet 5.6 (US$2 / US$10 per million tokens, about 4 US cents a script).

---

## Plan 1: the product-pictures budget leak

### What the capped test found

On 2 January a real 10-second ad ran on the test copy with a 150-credit cap.

- The product-pictures step really cost **US$0.55 (about 88 credits)**. The ad's budget counted only **US$0.20 (35 credits)**.
- The ad then stopped before video, because its own estimate (157 credits) was over 150. With the real spend counted, the true total would have been about 210 credits.
- The production record shows the same wrong figure: US$0.22 spent instead of the real US$0.58.

### Why it happened (three causes)

| # | Cause | Where |
|---|---|---|
| 1 | Each picture is priced at 5 US cents. The image model it really uses (Gemini 3.1 Flash Image) costs about 6.8 cents. | `lib/ugc/service.js` `PRODUCT_PICTURE_ESTIMATE = 0.05`, `server.js` `/api/product-image` |
| 2 | Each picture is checked against the real photo by a paid vision call (about 1 cent). That call isn't in the price at all. | `productAngles`, `lib/ugc/fidelity.js` via `deps.look` |
| 3 | A picture that fails the check is made again, once per kind. This can double the cost, and the agreed amount never limits it. In the test, 3 of the 4 kinds failed twice: 7 pictures were made and only 2 were kept. | `productAngles` loop `for (k < 2 …)` |

On top of these, the Ad Maker adds up its own costs (`j.spent`) from prices it *expects*. It never reads what was *really* charged. So any step that spends more than expected goes unseen, and the production record gets its figure from `j.spent`.

### The fix (no new options, no new pages)

1. **True price per picture.** Set one constant to the real cost of one picture plus its check: about 0.068 + 0.012 = **0.08 USD**. Use it in both places: `PRODUCT_PICTURE_ESTIMATE` in the studio and `PICTURE` in `lib/ad-maker.js`, so they can't drift apart again. `estimate()` for the Core card then shows the true figure.
2. **The agreed amount is a hard limit inside the step.** `productAngles` adds up the real cost each call returns (`/api/product-image` already returns `cost`, and `look` returns `cost`).
   - Before each make or remake, it checks: *spent so far + one more picture and check > agreed amount → stop*.
   - The first try of every kind is covered by the price. A remake happens only while leftover money from earlier kinds covers it.
   - The step returns `{ cost }`, the real amount it spent.
3. **The Ad Maker pays the real figure.** After the step, the Ad Maker sets `j.spent` to the true cost (`pay(real - agreed)` when it's higher, or a refund of the difference when it's lower).
4. **Reconcile with the ledger, for every step.** This is the general fix, so the gap can't come back through another step.
   - Each ad run passes its id on its internal calls (a header such as `x-vd0-run`).
   - `spend.log` stamps that id on each ledger row.
   - After each stage, the Ad Maker sets `j.spent` to the larger of its own count and the ledger total for its id. The budget check then always sees real money.
   - The Film Producer gets the same change, since it uses the same pattern.
5. **The production record shows real spend.** `P.finish(... spentUsd)` and `budgetCard` use the reconciled figure, and the record notes `{ estimated, actual }` for each stage. That is also the "estimated vs actual cost" number the blueprint's P2 analytics asks for.
6. **Cheaper when the check keeps failing.** If the same kind fails twice, the failure is remembered on the product, and later ads don't try that kind again unless asked. The `packaging` back-of-pack shot is the usual failure, because the model has to invent a back it has never seen.

### Tests (free)

- `productAngles` with a fake image model costing 0.07 and a check that always fails: it stops at the agreed amount and returns the real cost.
- An ad run with a fake studio that overspends: `j.spent` follows the ledger, the budget refuses the next step, and the record shows the real figure.
- `estimate(10)` matches the new constants.
- The existing ad, commercial and UGC suites still pass.

**Size:** about half a day. **Cost:** nothing.

---

## Plan 2: a CORE skill that picks the right model for each job

### What happens today

Video models are already picked well: `lib/intelligence/model-router.js` scores each shot by kind, quality, price and measured results.

Text and vision models are not. They are called from about **50 places** in the code:

- Settings `textModel` has Nemotron 3 Super as the default, and UGC scripts, prompts, captions and story text all use it. That is how Nemotron wrote the test ad's scripts.
- Settings also has `directorModel` and `orchestratorModel`.
- Eleven environment fallbacks are spread through the server (`DESCRIBE_MODEL`, `JUDGE_MODEL`, `ENHANCE_MODEL`, `DAILY_IDEAS_MODEL`, …).
- Some models are fixed in the code, such as the product picture model in `/api/product-image`.

So no single place knows what each job needs, what each choice costs, or how well it did.

### The design: one job table, one picker, learning from results

It goes **inside the existing model router**, as the text and vision half of the "Model independence" P0 in blueprint section 14. It is not a new system and adds no new settings.

**1. Jobs, not settings.** Every AI call names its job. A fixed table says what each job needs:

| Job | Needs | Starting pick (unverified until measured) |
|---|---|---|
| `script` (ad scripts, story, dialogue) | best creative writing, follows a brief | a strong creative model (Claude Sonnet 5.5 class) |
| `concept` (directions, hooks, treatment) | taste, variety | same tier as script |
| `plan` (shot lists, schedules, JSON plans) | reliable structure, cheap | GPT-5.6 Luna Pro / Gemini 3.5 Flash Lite class |
| `summary` (chat titles, recaps, daily ideas) | fast and cheapest | Nemotron 3.5 Lightning class |
| `research` (web reading, product facts) | accurate reading, web access | Gemini 3.5 Flash |
| `label_check` (product fidelity, label text) | sharp vision, reads small print | Gemini 3.5 Flash |
| `clip_check` (frames of a clip, QC) | vision, faces and hands | Gemini 3.5 Flash |
| `describe` (what a photo shows) | cheap vision | Gemini 3.5 Flash Lite |
| `product_picture` (angles, hero shot) | keeps the real label | Gemini 3.1 Flash Image |
| `chat` (Nova's replies) | the current CORE choice | unchanged |

**2. The picker (plain code, no AI call), in the same three steps as the video router:**

1. **Eligible:** the model can do the job (vision, JSON, web, context length), has a live price from the model list, and is on offer.
2. **Quality for this job:** the measured score once there are enough results, otherwise the starting tier marked *unverified*.
3. **Cheapest that reaches the job's bar.** `script` and `concept` have a high bar, so they get the strong model even though it costs more. `summary` has a low bar, so it gets the cheapest.

**3. Learning from evidence.** Every call already goes through `spend.log`. The new part adds the job and the outcome:

- **Script and concept:** whether your approval A accepted it, needed a change, or rejected it. Also the commercial-review part of the Quality Index.
- **Plan:** whether the JSON parsed and whether the coverage check passed the plan.
- **Label and clip checks:** whether their verdicts were later overturned (a passed clip you rejected, or a failed one you accepted).
- **Product picture:** the first-try pass rate of the fidelity check. Today's test would have scored it low for `packaging`.

Scores live in `model-ranking.js` next to the video scores, with the same rule: *experimental* until enough results, then *validated*. Your own "use X for scripts" remains a lasting owner lesson and always wins.

**4. Inside the budget.**

- Each pick is priced before the call with the live token price and a size estimate for the job.
- If the strong model would push a run past its budget, the picker steps down one tier and says so in the stage note. It never silently overspends.
- The budget check itself stays in server code, as the blueprint requires ("the server decides spending, never the model").

**5. Safety.**

- A refusal on policy grounds **stops** the job and Nova tells you. The picker never tries another model to get around it.
- Only outages and timeouts may move to the next eligible model. This is the same rule as Decision C and `lib/recovery.js`.

**6. How it's switched over, without breaking anything.**

- Add `pickModel(job, {budgetLeft, needs})` to the router, plus one helper `askFor(job, messages)` that wraps the existing OpenRouter call, spend log and backup.
- Move call sites over one group at a time: UGC writer → ad think → story → checks → the rest.
- Each site keeps its current model as the fallback, so a site not yet moved behaves exactly as today.
- The Settings text and vision choices stay where they are, but read as *your preference*: a lasting owner lesson the picker honours. No new settings and no new page.
- Nova gets no new tool. `production_status` shows which model did each stage and why.

### Tests (free)

- The picker picks the strong model for `script` and the cheap one for `summary`.
- It steps down when the budget is tight.
- It never moves on a policy refusal, but does move on a timeout.
- A measured score beats the starting tier once there are enough results.
- An owner lesson wins.
- The UGC writer asks for the `script` job.
- The existing suites still pass.

**Size:** about 2 days: 1 for the picker, job table and learning, and 1 for moving the call sites. **Cost:** nothing to build.

Running costs change:

- Scripts on a strong model cost about 2 to 4 cents more per ad (about 3 to 6 credits).
- Summaries and plans get cheaper.
- Later picks follow the measured results.

---

## Order

1. Plan 1 first. It is small, and it makes every later real test's spend figure true.
2. Then Plan 2. It uses Plan 1's ledger-by-run figures for its cost evidence.
3. A real test of both (a 10-second ad, about 100 credits now that this product's pictures are saved) only with your yes.
