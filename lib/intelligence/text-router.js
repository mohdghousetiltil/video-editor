// The text and vision half of the model router (lib/intelligence/model-router.js picks video models): every AI call names its
// job, and this picks the model for it. Plain code, no AI call, so the same job, prices and measurements give the same answer.
//
//   1. Eligible: a candidate the job lists (a vision job only lists models that see pictures).
//   2. Quality for this job: the starting score below, marked "unverified", until enough calls are judged; then half of it is the
//      measured success rate (a script the writer could use, a plan that parsed, a check that was not overturned).
//   3. The cheapest model that reaches the job's bar. A dearer one only when the job needs it: scripts and concepts get a strong
//      creative writer, summaries the cheapest that is good enough.
//
// The owner's own choice of model (Settings, or a lasting lesson) always wins. A budget that can't carry the pick steps down to the
// best model that fits, and says so. It never spends, and it never moves to another model after a safety refusal: only an outage,
// a timeout or an empty answer may try the next one (the same rule as lib/recovery.js).
const { persistentMap } = require("../store");

// prices per million tokens, input and output, from the provider's public model list on 2 January 2027; the measured average cost of a
// job on a model replaces the estimate once there are three calls
const PRICE = {
  "anthropic/claude-sonnet-5.6": [2, 10], "anthropic/claude-sonnet-5.5": [2, 10], "google/gemini-3.5-flash": [1.5, 9],
  "google/gemini-3.5-flash-lite": [0.3, 2.5], "openai/gpt-5.6-luna-pro": [0.2, 1.2], "nvidia/nemotron-3-super-120b-a12b": [0.075, 0.4],
  "nvidia/nemotron-3.5-lightning": [0.05, 0.16], "nvidia/nemotron-3.5-super-vl": [0.15, 0.47], "meta/muse-spark-1.3": [1.25, 4.25], "meta/muse-ember": [0.1, 0.5],
};
const VISION = new Set(["anthropic/claude-sonnet-5.6", "anthropic/claude-sonnet-5.5", "google/gemini-3.5-flash", "google/gemini-3.5-flash-lite", "openai/gpt-5.6-luna-pro", "nvidia/nemotron-3.5-super-vl", "meta/muse-spark-1.3", "meta/muse-ember"]);

// what each job needs: the score it must reach, a typical size (input, output tokens) and its candidates with a starting score (0-100,
// our own judgement, unverified until measured)
const WRITERS = [["anthropic/claude-sonnet-5.6", 92], ["anthropic/claude-sonnet-5.5", 90], ["google/gemini-3.5-flash", 80], ["openai/gpt-5.6-luna-pro", 70], ["nvidia/nemotron-3-super-120b-a12b", 55]];
const CHECKERS = [["google/gemini-3.5-flash", 88], ["anthropic/claude-sonnet-5.6", 85], ["google/gemini-3.5-flash-lite", 68]];
const JOBS = {
  script: { what: "ad scripts, story and dialogue", bar: 85, tokens: [6000, 3000], candidates: WRITERS },
  concept: { what: "creative directions, hooks and treatments", bar: 85, tokens: [4000, 2000], candidates: WRITERS },
  plan: { what: "shot lists, schedules and JSON plans", bar: 60, tokens: [4000, 1500], candidates: [["openai/gpt-5.6-luna-pro", 75], ["google/gemini-3.5-flash-lite", 65], ["google/gemini-3.5-flash", 82], ["anthropic/claude-sonnet-5.6", 88]] },
  summary: { what: "titles, recaps and short summaries", bar: 40, tokens: [1500, 300], candidates: [["nvidia/nemotron-3.5-lightning", 50], ["openai/gpt-5.6-luna-pro", 70], ["google/gemini-3.5-flash-lite", 62]] },
  research: { what: "reading product pages and the web", bar: 70, tokens: [6000, 1500], candidates: [["google/gemini-3.5-flash", 85], ["openai/gpt-5.6-luna-pro", 72], ["anthropic/claude-sonnet-5.6", 88]] },
  label_check: { what: "product fidelity and label text", bar: 75, tokens: [3000, 400], vision: true, candidates: CHECKERS },
  clip_check: { what: "frames of a clip: faces, hands, the product", bar: 75, tokens: [4000, 800], vision: true, candidates: CHECKERS },
  // three.js scene code for Story's 3D mode: the owner picked Muse Spark as the writer (2 January 2027), Gemini Flash stays as the fallback
  code3d: { what: "3D scene code (three.js)", bar: 85, tokens: [8000, 15000], candidates: [["meta/muse-spark-1.3", 90], ["google/gemini-3.5-flash", 78]] },
  describe: { what: "what a photo shows", bar: 50, tokens: [1500, 300], vision: true, candidates: [["google/gemini-3.5-flash-lite", 65], ["nvidia/nemotron-3.5-super-vl", 55], ["google/gemini-3.5-flash", 85]] },
};
const MEASURED_AT = 5, COST_AT = 3, BUDGET_SHARE = 0.25;
const round = (n, d = 5) => +Number(n).toFixed(d);

// a refusal on safety or policy grounds: the job stops there and Nova says so; no other model is tried
const REFUSAL = /content[ _-]?(filter|policy|moderation)|safety|policy|refus|not allowed|prohibited|violat/i;
const isRefusal = (e) => REFUSAL.test(String((e && (e.message || e.finish_reason)) || e || "")) || (e && e.finish_reason === "content_filter");
// an outage, a timeout, a rate limit or a model that is gone: the next candidate may be tried
const canMoveOn = (e) => !isRefusal(e) && (!e || !e.status || e.status === 408 || e.status === 429 || e.status >= 500 || e.status === 404 || /timeout|abort|network|fetch failed|ECONN|empty/i.test(String(e.message || "")));

function createTextRouter({ file = null } = {}) {
  const stats = file ? persistentMap(file, { max: 500 }) : new Map();
  const key = (job, model) => `${job}|${model}`;
  const statOf = (job, model) => stats.get(key(job, model)) || { n: 0, ok: 0, calls: 0, cost: 0 };

  function estimate(job, model) {
    const J = JOBS[job], s = statOf(job, model), p = PRICE[model];
    if (s.calls >= COST_AT && s.cost > 0) return round(s.cost / s.calls);
    if (!J || !p) return null;
    return round((J.tokens[0] * p[0] + J.tokens[1] * p[1]) / 1e6);
  }
  function scoreOf(job, model, start) {
    const s = statOf(job, model);
    if (s.n >= MEASURED_AT) return { score: Math.round(0.5 * start + 0.5 * (100 * (s.ok + 1)) / (s.n + 2)), basis: "measured" };
    return { score: start, basis: "unverified" };
  }

  /** The model for one job: { model, job, score, basis, estimate, why, fallbacks }. prefer: the owner's choice; budgetLeft: US dollars. */
  function pick(job, { prefer = null, budgetLeft = null } = {}) {
    const J = JOBS[job];
    if (!J) throw new Error(`Unknown job "${job}"`);
    const rows = J.candidates.filter(([m]) => !J.vision || VISION.has(m)).map(([m, start]) => ({ model: m, ...scoreOf(job, m, start), estimate: estimate(job, m) }));
    const byScore = [...rows].sort((a, b) => b.score - a.score);
    const out = (r, why) => ({ job, model: r.model, score: r.score, basis: r.basis, estimate: r.estimate, why, fallbacks: byScore.filter((x) => x.model !== r.model).map((x) => x.model) });
    if (prefer && (!J.vision || VISION.has(prefer))) {
      const r = rows.find((x) => x.model === prefer) || { model: prefer, score: null, basis: "your choice", estimate: estimate(job, prefer) };
      return out(r, "your choice of model");
    }
    const good = rows.filter((r) => r.score >= J.bar).sort((a, b) => (a.estimate ?? 1) - (b.estimate ?? 1) || b.score - a.score);
    let best = good[0] || byScore[0];
    let why = good[0] ? `the cheapest model good enough for ${J.what} (score ${best.score}${best.basis === "unverified" ? ", not yet measured" : ""})` : `no model reaches the bar for ${J.what}, so the best there is`;
    if (budgetLeft != null && best.estimate != null && best.estimate > BUDGET_SHARE * Math.max(0, budgetLeft)) {
      const fit = byScore.filter((r) => r.estimate != null && r.estimate <= BUDGET_SHARE * Math.max(0, budgetLeft));
      const down = fit[0] || [...rows].sort((a, b) => (a.estimate ?? 1) - (b.estimate ?? 1))[0];
      if (down.model !== best.model) { why = `stepped down from ${best.model} to stay inside the budget`; best = down; }
    }
    return out(best, why);
  }

  /** What a call taught: ok (the answer was usable and not later overturned) and what it really cost. */
  function record(job, model, { ok = null, cost = 0 } = {}) {
    if (!JOBS[job] || !model) return;
    const s = { ...statOf(job, model) };
    if (Number(cost) > 0) { s.calls += 1; s.cost = round(s.cost + Number(cost), 6); }
    if (ok === true || ok === false) { s.n += 1; if (ok) s.ok += 1; }
    stats.set(key(job, model), s);
    if (stats.flush) stats.flush();
  }

  /**
   * One call for a job: the picked model first, then at most two fallbacks, only after an outage, a timeout or an empty answer.
   * tryModel(model) -> { text, cost, finish_reason }. A safety refusal (an error or a content-filter finish) is thrown at once.
   */
  async function call(job, tryModel, opts = {}) {
    const p = pick(job, opts);
    let last = null;
    for (const m of [p.model, ...p.fallbacks].slice(0, 3)) {
      let got;
      try { got = await tryModel(m); } catch (e) { if (!canMoveOn(e)) throw e; last = e; continue; }
      if (isRefusal({ finish_reason: got && got.finish_reason })) throw Object.assign(new Error("The model declined this on safety grounds, so it stopped there. Nothing was switched to get round it."), { status: 422, refused: true });
      const empty = !String((got && got.text) || "").trim();
      record(job, m, { cost: got && got.cost, ...(empty ? { ok: false } : {}) });
      if (!empty) return { ...got, model: got.model || m, picked: p };
      last = Object.assign(new Error("The model gave an empty answer."), { status: 502 });
    }
    throw last || Object.assign(new Error("No model answered."), { status: 502 });
  }

  /** The table as Nova or the status card can show it: each job, its pick and why. */
  function table(opts = {}) { return Object.keys(JOBS).map((job) => { const p = pick(job, opts); return { job, what: JOBS[job].what, model: p.model, basis: p.basis, estimate: p.estimate, why: p.why }; }); }

  return { pick, record, call, estimate, table, stats: (job, model) => statOf(job, model) };
}

module.exports = { createTextRouter, JOBS, PRICE, VISION, isRefusal, canMoveOn };
