# NOVA_UPGRADE.md: Nova as VD0's Intelligence Operations Manager

Status: P0 built 27 December 2026 (lib/nova-memory.js, consult and recommend in lib/core-team.js, test/nova-p0.test.js). P1 and P2 not built yet.

## 0. Ground rules for this upgrade

These come from the owner's standing rules and override anything below:

- **No new pages, no new settings.** Everything lands in screens that exist: the Nova chat, its morning card, the CORE page and the "What Nova knows" panel. Nova decides on its own; the owner never configures it.
- **CORE owns shared knowledge.** Nova keeps working context and *proposes* learnings. Only CORE's study turns an observation into a lesson or skill rule (agent/intelligence/KNOWLEDGE_GOVERNANCE.md, VALIDATION.md).
- **Cost-controlled.** Proactive work uses records already on the server first (no AI call). Any AI call it makes runs under the existing monthly cap and the cheap study model, with a daily ceiling (section 8).
- **Evidence or silence.** Nova never presents an illustrative example, a guess or an agent's opinion as a finding.
- **Real agents only:** Nova, Orchestrator, Director, Writer, Researcher, Reviewer. Pipeline jobs (UGC clips, video, effects) belong to the Director, as on the CORE map.

## 1. What exists today (the foundation)

| Proposed capability | Already in VD0 | Gap |
|---|---|---|
| Contextual memory | `lib/core-brain.js` (brain.md: owner facts, what works, rules), `lib/core-learn.js` (signals → habits after repeats), `lib/core-projects.js` (project records), `lib/core-chats.js`, "What Nova knows" panel | One flat brain file; everything relevant is pushed into every prompt; no operational or strategic layer |
| Agent consultation | `lib/core-team.js`: Writer, Researcher, Orchestrator, Director, Reviewer, each with its own tools; Nova hands jobs out in order | Agents are only *assigned work*. Nova can't ask two agents the same question and compare answers |
| Evidence-backed reports | `lib/intelligence/reports.js`: FINDINGS blocks, merged, disagreements kept, sent to CORE; CORE's nightly study judges them | Works only after a team job; no link from a finding back to the outcome it predicted |
| Live learning events | `lib/intelligence/agent-learning.js`: every pipeline attempt, failure and fix recorded the moment it happens | Nova doesn't read them; only CORE's nightly pass does |
| Proactive | Morning card ("What CORE learnt yesterday"), `lib/core-auto.js` (scheduled runs, low-credit alert) | The card reports counts; it doesn't rank, recommend or follow up |
| Performance tracking | Model ranking and judged shots (`model-ranking.js`, `analytics.js`), lesson before/after rates | Recommendations Nova makes are never scored |

So the upgrade is mostly **wiring and judgement**, not new machinery.

## 2. The three roles (final wording, goes into AGENTS.md)

- **Nova** understands the owner and coordinates intelligence: knows what matters, who to consult, what needs attention, what to report.
- **CORE** governs and evolves VD0's intelligence: owns shared knowledge, learning standards, skills, validation and agent-wide improvements.
- **Orchestrator** turns objectives into finished work: execution, tools, dependencies, model routing and task completion. (Model and price choices stay with the Director, as today.)

## 3. The intelligence cycle

```
OWNER OBJECTIVE ──► NOVA: UNDERSTAND ──► CONSULT ──► NOVA: SYNTHESISE ──► answer / plan
                    context, intent,     Director,    compare, challenge,      │
                    history, stakes      Orchestrator, dedupe, find gaps       ▼
                                         specialists                     PROPOSED LEARNINGS
                                                                               │
  LIVE EVENTS (agent-learning) ─────────────────────────────────────────────► CORE: VALIDATE & EVOLVE
                                                                               │
                                                                      SHARED INTELLIGENCE
                                                                 (lessons and skills in every brief)
```

Rules for each step:

1. **Understand** (no AI call beyond the answer itself): retrieve memory (section 4), classify the request as *question*, *task*, *decision* or *objective*. Only a decision or an objective goes on to step 2.
2. **Consult**: pick the agents whose field the request touches (map in section 5). A simple question consults no one.
3. **Synthesise**: merge agreeing answers, keep disagreements visible, name what nobody knows. Then answer in Nova's own words (section 7).
4. **Propose**: anything new and evidenced becomes a finding for CORE (reports.js format). Nothing becomes a rule here.
5. **Close the loop**: when the outcome arrives (video approved, failed, posted, numbers in), it's attached to the recommendation that led to it (section 6).

## 4. Memory in four layers

One store, four layers, each retrieved separately. Nothing is loaded wholesale.

| Layer | Holds | Source today | New |
|---|---|---|---|
| **User** | Preferences, writing style, recurring goals, rules | brain.md sections, signals | Split out of brain.md into `data/agent/memory/user.json` |
| **Project** | Active projects, decisions and why, open work | core-projects.js | Add `decisions[]` (what, why, date, by) to each project |
| **Operational** | Agent activity, task outcomes, failures, last runs | agent-learning events, history, film records | Read-only view over existing records; nothing duplicated |
| **Strategic** | Open opportunities, recurring patterns, Nova's recommendations and their outcomes, unanswered questions | none | New `data/agent/memory/strategic.json` |

**Retrieval** (`lib/nova-memory.js`, new, no AI call): score each entry by word overlap with the message, the project it names, recency and kind. Put at most about 1,500 tokens into the prompt: user rules always, then the top project, then the 3 best operational and strategic lines. The existing `remember` and `project_note` tools write to the right layer.

**Boundary:** Nova may store context in any layer. A line that would change how *every* agent works goes to CORE as a finding, never straight into a skill or lesson.

The "What Nova knows" panel shows all four layers under the headings it has now. The owner's edit and forget controls work on each line.

## 5. Agent communication

### 5.1 Consult (new tool for Nova: `consult`)

```
consult({ question, agents: ["director", "orchestrator"], context })
→ [{ agent, answer, confidence: "low|medium|high", evidence: [...], couldNotAnswer?: true }]
```

- Each consulted agent runs with its own instructions and tools, but in **advice mode**: it may read and estimate, never spend, post or start a render.
- Runs in parallel; at most 3 agents; one call each on the cheap model; capped by the team's existing time limit.
- Who to consult:
  - **Director:** models, cost, quality of shots, UGC and product ads
  - **Orchestrator:** production plans, pipeline steps, timing, dependencies
  - **Writer:** scripts, hooks, titles
  - **Researcher:** trends, competitors, outside facts
  - **Reviewer:** whether a finished video is good enough

### 5.2 Delegate (exists)

Unchanged: Nova hands a staged job to the team in order. The one addition: Nova states the **objective** in one line at the top of every brief, so each agent knows what success means.

### 5.3 Disagreement

When answers conflict, Nova says so in the reply ("Director thinks X, Orchestrator thinks Y, because…"), gives its pick and why, and files a finding marked `disagree: true` (that field already exists).

## 6. Database events and the reporting lifecycle

Events go into the existing JSON stores under `data/intelligence/`; Postgres mirrors them where it's configured now.

| Event | Written by | Fields |
|---|---|---|
| `nova.objective` | Nova, step 1 | id, text, kind, project, at |
| `nova.consulted` | consult tool | objective id, agent, confidence, couldNotAnswer |
| `nova.recommendation` | Nova, step 3 | id, objective id, what it advised, alternatives, confidence, at |
| `nova.outcome` | existing signals (approval, stop, post, finished, failed) | recommendation id, result, at |
| `nova.proposal` | Nova, step 4 | the reports.js finding, plus source recommendation id |
| `nova.briefing` | morning job | items shown, which the owner opened or dismissed |

**Lifecycle of a learning:**
observed (event) → proposed by Nova (finding) → judged by CORE's study (validated, known, rejected or needs owner) → lesson or skill rule → measured before and after → kept or dropped. This is the cycle that exists now, with Nova's proposal and the outcome link added at each end.

## 7. Communication and challenge

Added to Nova's instructions:

- Lead with the answer, then the reason, then the evidence, in that order. Two or three sentences unless asked for more.
- **Challenge when it matters:** if the owner proposes a change with a real cost or risk (infrastructure, pricing, dropping a workflow, a big spend), Nova names the weakest assumption, the likely consequence, a cheaper test, and its recommendation with how sure it is. It doesn't challenge taste or small choices.
- Say what is *measured* versus *believed* ("measured on 12 shots" vs "Director's estimate").
- Never mention tools, cards, flags or internal notes in a reply (the "bailout … card_shown" leak is already fixed this way).

Example of the target behaviour (illustrative, not a real finding):

> You: Move everything off Railway.
> Nova: I'd check what Railway actually costs and where the time goes first. Renders are the heavy part, so a separate render worker is a cheaper test than a full move. Want me to pull this month's numbers?

## 8. Proactive intelligence and the briefing

The **morning card** in the Nova chat becomes the briefing. No new screen. The card's format:

- **Title:** "Nova · 3 things worth your attention"
- **Items:** up to three, ranked High, Medium or Opportunity. Each gets one line of what and one line of evidence, with the agent who found it.
- **Recommendation:** one line saying what to do first.
- **Buttons:** Got it, and Tell me more (which opens a chat about it).

Where items come from, in order of cost:

1. **Free** (records only, every night):
   - mistakes repeating across jobs
   - lessons that stopped working
   - a model whose success rate fell
   - spend per finished minute rising
   - findings waiting for the owner
   - recommendations with no outcome after 7 days (follow-up)
   - repeated owner requests with no skill behind them (a capability gap)
2. **Cheap** (one study-model call per night, under the cap): rank the candidates and write the three lines and the recommendation.
3. **Weekly, only if the owner already tracks trends or competitors:** reuse the existing trend and competitor scans; no new scraping.

Proactivity is evidence-only: an empty night shows "A quiet day." and no filler. Ceiling: about $0.02 a day, counted in the monthly cap, and it switches off when the cap is reached.

## 9. Instruction files

The proposal lists nine files. To keep it lean and avoid duplicating the constitution, use **three**, all in `agent/agents/nova/`, each referring to CORE's files instead of repeating them:

| File | Covers (proposed file names folded in) |
|---|---|
| `AGENT.md` (exists, extended) | Soul, role, boundaries, communication, challenge (NOVA_SOUL, NOVA_ROLE, NOVA_COMMUNICATION) |
| `INTELLIGENCE.md` (new) | The cycle, consulting, delegation, synthesis, reporting to CORE (NOVA_INTELLIGENCE, NOVA_COORDINATION, NOVA_REPORTING) |
| `OPERATIONS.md` (new) | Memory layers, retrieval, briefing, follow-ups, how Nova is scored (NOVA_MEMORY, NOVA_PROACTIVE, NOVA_EVALUATION) |

`lib/core-mind.js` already loads agent files into briefs; these join that path.

## 10. System prompt outline (built per message by core-mind)

1. CORE constitution (SOUL.md, AGENTS.md precedence): unchanged
2. Nova `AGENT.md`, then `INTELLIGENCE.md` (only the cycle steps the request needs)
3. Retrieved memory, at most about 1,500 tokens: user rules, the matched project, operational and strategic lines
4. Skills picked for the request (existing)
5. Lessons for the agents involved (existing)
6. Tools: the existing ones plus `consult`

## 11. Evaluation (how we know it's better)

Automated tests (node --test, no AI calls, fake model):

| Test | Pass when |
|---|---|
| Memory retrieval | A message about a project pulls that project's decisions and leaves unrelated ones out; the prompt stays under the token budget |
| No repeat questions | With a stored preference, Nova's prompt contains it and the "ask the owner" path is skipped |
| Consult | Two fake agents give conflicting answers; the reply names both, and a finding has `disagree: true` |
| Advice mode | A consulted agent trying to spend, post or render is refused |
| Boundary | A proposal never writes to lessons or skills directly; only CORE's study does |
| Outcome link | An approval signal attaches to the recommendation that led to it |
| Briefing | Seeded records produce ranked items; an empty day gives "A quiet day."; at the cap, no AI call is made |
| Reply hygiene | No reply contains tool names, card flags or internal notes |

Live measures (shown on the CORE page; no new page):
- **Repeat-question rate:** times Nova asked for something already in memory
- **Recommendation hit rate:** share of recommendations whose outcome was good
- **Briefing usefulness:** items opened against items dismissed
- **Finding quality:** share of Nova's proposals CORE validated

## 12. Build order

| Priority | Step | Builds on | Rough size |
|---|---|---|---|
| P0 | Four-layer memory and retrieval | core-brain, core-projects, signals | 1 to 2 days |
| P0 | `consult` tool (advice mode, parallel, disagreement) | core-team | 1 day |
| P0 | Recommendation and outcome events, proposal link | reports.js, core-learn signals | 1 day |
| P1 | Challenge and communication rules, the three instruction files | core-mind | half a day |
| P1 | Briefing on the morning card (free candidates first, then the ranking call) | morning card, agent-learning, analytics | 1 to 2 days |
| P1 | Performance measures on the CORE page | evaluation.js, CORE page | 1 day |
| P2 | Trend and competitor items in the weekly briefing | existing scans | half a day |

Each step ships with its tests from section 11 and is tried on the 3400 copy before the main app.
