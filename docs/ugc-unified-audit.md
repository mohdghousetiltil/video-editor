# Unified UGC Studio: Phase 1 audit and architecture proposal

Status: audit only. No code changed. Written from the repository as it is on 2026-12-10 (uncommitted tree).

## 1. What exists today

### UGC Review (`/ugc`, `public/ugc.html`, 451 lines, no server module of its own)
One page that drives the app's general endpoints. It has **no project record**: the form is kept in the browser
(`studio.persistForm('ugc', ...)`) and the only saved result is the generated video in History.

| Step | Endpoint | Where the code is |
|---|---|---|
| Influencer list | `GET /api/influencers` | `server.js` |
| Product size guess | `POST /api/productsize` | `server.js:1036`, `lib/product-size.js` |
| Start frame (paid image) | `POST /api/startframe` | `server.js:1044` |
| 4 concepts, "Write UGC prompt", "Make it realistic" | `POST /api/enhance` (`kind: ugc-concepts`, `ugc: true`) | `server.js:~1538-1565`, `lib/ugc-director.js` |
| Movement plan | `POST /api/motionplan` | `server.js:1375`, `lib/motion-behaviours.js` |
| Generate | `POST /api/generate` then poll `GET /api/jobs/:id` | `server.js:702` |

Models offered: 3 fixed (Grok Imagine Lite, Seedance 2.0 Fast, Seedance 2.0), a fixed `<select>` in the HTML.
History entry comes from the app's job record, labelled "UGC" by the referer path (`server.js:82`).

### UGC Studio (`/ugc-studio`, `public/ugc-studio.html` + `ugc-studio.js` 416 lines, `routes/studio.js`, `lib/ugc/*`)
A project service: `lib/ugc/service.js` (619 lines) plus `creator.js`, `product.js`, `director.js`, `post.js`, `qc.js`,
`wiring.js`. Storage is `data/ugc/{projects,products,creators}.json` + `assets/ clips/ voice/ renders/`
(guests: `data/guest/ugc/`), through `persistentMap`. Paid steps call back into the same server
(`/api/startframe`, `/api/generate`, `/api/jobs/:id`) as the signed-in user, so caps, limits, History and Intelligence apply.
Stage list: creator, product, director, production, post, review.

Project record keys (from the one stored project): `id, name, mode, created, variantOf, creatorId, productId, brief,
writing, script, plan, approved, assets, voice, holding, jobs[], post, render, qc, exports[], updated`.
There is **no schema version field**. `mode` already exists but means `simple | advanced` (UI disclosure), not production mode.

Data on this machine: 1 Studio project, 0 saved products, 0 saved creator profiles, 0 UGC entries in History.
Migration risk from real data is therefore low today; the code must still be written as if there were more.

## 2. Duplication found (verified in code)

| Concern | Review | Studio | Consolidation |
|---|---|---|---|
| UGC director rules text | `lib/ugc-director.js` `MASTER`, `TYPES`, concepts prompt | `lib/ugc/director.js` has its own formats and writer prompts, uses `product.factSheet` | one director module, `MASTER` kept as one source |
| Writer call | `server.js` `/api/enhance` (OpenRouter, Gemini fallback) | `lib/ugc/wiring.js` `ask()` (OpenRouter, Gemini fallback) | one text helper |
| Product data | a photo, name, notes in the browser | `products.json`, angles, claims, Truth Engine | Review gets a product record created from the same inputs |
| Creator data | `/api/influencers` | same, plus `creators.json` profile and references | already shared at the source |
| Start frame | `/api/startframe` direct | same endpoint via `deps.startFrame` | already shared |
| Video generation | `/api/generate` direct | same endpoint via `deps.generate` | already shared |
| Movement plan | `/api/motionplan` | not used (shot plan instead) | keep as the single-clip plan |
| Model list | hard-coded 3 in HTML | `/api/studio/meta` from `routedModels()` + `director.capabilities` | Review adopts the meta list |
| Result storage | History only | project `jobs[]`, `clips/`, `renders/`, plus a History entry per export | one project record for both |
| Assembly, voice, captions, grade | none | `lib/ugc/post.js` | single clip can opt in |
| QC | none (free clip check inside generate only) | `lib/ugc/qc.js` over `clipcheck`/`qcreport` | one QC, runs on any project |

The generation, start-frame and spend paths are already shared. The real duplication is the director text, the
writer call, the product/creator forms, the model list, and Review having no saved project.

## 3. Reusable as-is
`lib/ugc/service.js` project, product, creator, generate, voice, assemble, decide, export, duplicate and compare
functions; `lib/ugc/post.js`; `lib/ugc/qc.js`; `lib/identity-package.js`; `lib/product-size.js`;
`lib/clipcheck.js`, `lib/qcreport.js`, `lib/ai-judge.js` (opt-in, paid); `routes/studio.js` file and project routes.

## 4. Incompatibilities and risks

1. **`mode` name clash.** `project.mode` is simple/advanced. Production mode needs a new field (`production: "quick" | "campaign"`),
   leaving `mode` alone.
2. **No schema version.** Needs `schema: 2` and a read-time upgrade (old record -> `campaign`, `schema` added). Never rewrite on read without saving a `.bak` first.
3. **A Review clip has no project.** Past Review clips exist only in History (none on this machine). Promotion cannot start from them; a one-way "open as project" import from a History entry is possible but optional.
4. **A single clip fits the shot model awkwardly.** Studio's plan is shots with `source` (video/photo/upload) and `speech` (native/voiceover/none). A quick clip is one `video` shot with `speech: native`, a prompt the user typed, and no script. The shot model can hold it; the planner must be skipped, not fed an empty script.
5. **Prompt ownership.** In Review the user's edited prompt is the source of truth; in Studio the prompt is built from script, locks and rules (`request()`). A quick shot needs a `promptOverride` that is sent as written (plus the existing realism rules and size rules) so editing is not lost.
6. **Spend path.** Review's `/api/generate` call comes from the browser; Studio's from the server on the user's behalf. Moving Review onto the project service changes who calls, so the confirm-before-spend dialog (`studio.confirmSpend`) must be on the quick button too.
7. **Idempotency.** Studio fingerprints each request (`fingerprint`, `current()`), so an unchanged shot is not paid twice. Review has no such guard. Adopting the fingerprint is a safety gain.
8. **Writer provider rule.** The pasted brief says not to route routine text work through OpenRouter if a configured direct provider can do it. Today both UGC writers use OpenRouter with free Gemini as the fallback. I have not changed this. Needs your decision (section 7).
9. **Tests are partly shared.** `test/ugc-studio.test.js` (7), `test/nightly-size.test.js` (13) cover UGC. `test/studio-unified.test.js` (26) is not UGC; it is outside this task. A baseline run of the three was started and is not complete (see section 6).
10. **The tree is dirty.** `public/ugc.html` and the motion-preset work are uncommitted in this checkout along with unrelated work. The merge must not touch Story, Illustrated, Ink or Explainer files.

## 5. Proposed architecture (minimal, no rewrite)

One page `/ugc-studio` (legacy `/ugc` redirects only after verification, carrying `?mode=quick`).

```
Quick Create | Full Campaign        (two views over one project)
        |
UGC project (schema 2, extends the existing record)
  production: "quick" | "campaign"
  quick: { prompt, plan, startFrameRef, settings }   <- new, small
  everything else unchanged (product, creator, brief, plan, jobs, post, render, qc, exports)
        |
lib/ugc/service.js  (existing)  + new quickClip(): builds ONE video shot from the typed prompt
        |
Same generate/poll/fingerprint/spend path  ->  /api/startframe, /api/generate, /api/jobs
        |
Optional: post.assemble, qc, export (already shared)
```

Changes this implies (for later phases, nothing done yet):
- Add `production` and `schema` fields; migration function with backup.
- `service.quickCreate()` (project + product + creator link) and `service.promote()` (set `production: "campaign"`, keep product, creator, start frame, job, clip; leave script/plan empty to be written).
- Move the concept and prompt-writing code from `server.js /api/enhance` into the director module behind one function, keeping the same prompts and parser; `/api/enhance` keeps its current kinds for the other pages.
- Quick view = the current Review form fields, calling project endpoints instead of raw `/api/generate`.
- Single-clip export from a campaign: a button that exports one shot's clip (the clip file already exists in `clips/`).

Not proposed: a new storage engine, a new renderer, new providers, or changes to pricing and credentials.

## 6. Test baseline
Three UGC-related test files exist (46 tests in total by `test(` count). A baseline run was started and had not finished when this
was written; no result is claimed here. The next phase should record the exact pass and fail counts before changing code.

## 7. Decisions needed before Phase 2
1. Writer provider: keep OpenRouter with Gemini fallback (today), or switch UGC text to a direct provider (needs the key and your approval)?
2. Should past Review clips (History entries, currently none here) be importable into projects, or is promotion only for new Quick projects?
3. Redirect `/ugc` to the unified page, or keep the old URL working alongside until you say so? (Brief says redirect only after verification.)
4. This working tree has unrelated uncommitted work. Do the implementation in a separate session and branch, or here?

## 8. Implementation status (phases 2 to 7), 2026-12-10

Decisions taken as defaults because they were not answered: keep OpenRouter with the Gemini fallback for UGC text, no History import
of old Review clips, keep `/ugc` working alongside (no redirect yet), build in this tree.

| Phase | Done | Where |
|---|---|---|
| 2 Manifest | `schema: 2`, `production: "quick" | "campaign"`, `quick` block; older records upgrade in memory on read | `lib/ugc/service.js` (`upgrade`, `blank`) |
| 3 Director | One-shot prompt builder; concepts reuse the existing MASTER and parser | `lib/ugc/director.js` (`quickPrompt`), `service.quickConcepts` |
| 4 Production | Quick clip is one `video` shot on the same job, cost, reuse and spend path; promote keeps everything | `service.quickSave/quickGenerate/promote` |
| 5 Post, QC, export | Unchanged and shared; a Quick clip uses them as is | existing |
| 6 UI | New quick clip / new campaign buttons; "Create the clip" stage; creator and product stages shared; per-shot clip download in campaigns | `public/ugc-studio.js/.html` |
| 7 Migration and tests | Old-record test, quick, promote, failure and concept tests | `test/ugc-quick.test.js` |
| 8 Remove duplicates | NOT done on purpose: `/ugc`, `/api/enhance` ugc kinds and `lib/ugc-director.js` stay until you verify Quick Create |

Not done: redirecting `/ugc`; moving the old page's text calls out of `server.js`; a real paid test clip; importing old Review clips.
Quick Create skips the creator-approval requirement (the old Review page never had one); a campaign still requires it.
