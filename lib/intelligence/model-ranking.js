// How each model has actually done in this app, per kind of shot, and a small nudge to the Director's score when (and
// only when) there is enough judged history. "Judged" means the user, or a clear failure, decided; unrated shots never
// count as successes.
const evidence = require("./evidence");
const { kindOf } = require("./taxonomy");
const MIN_JUDGED = evidence.MIN_JUDGED, MAX_NUDGE = 1.5;
// archived records, offline results and other workflows (stills, Clipper) never count as video results
const counted = (x) => !x.archived && evidence.isProduction(x) && ["video", "swap"].includes(kindOf(x));
const rate = (n, of) => (of ? +(n / of).toFixed(3) : null);
const avg = (list) => (list.length ? +(list.reduce((a, b) => a + b, 0) / list.length).toFixed(4) : null);
const has = (x, ...cats) => (x.failures || []).some((f) => cats.includes(f.category));
const isJudged = (x) => x.outcome === "success" || x.outcome === "failed";
function group(list, key) {
  const m = new Map();
  for (const x of list) { const k = key(x); (m.get(k) || m.set(k, []).get(k)).push(x); }
  return m;
}

function stats(list) {
  const done = list.filter((x) => x.status === "completed"), judged = list.filter(isJudged);
  const good = judged.filter((x) => x.outcome === "success").length;
  const moving = done.filter((x) => x.qc && x.qc.status !== "unchecked" && x.task === "action");
  return {
    shots: list.length, completed: done.length, failedToGenerate: list.filter((x) => x.status === "failed").length,
    judged: judged.length, success: good, successRate: rate(good, judged.length), enough: judged.length >= MIN_JUDGED,
    // technical results and your own word are separate numbers, never one score
    tech: (() => { const l = done.filter((x) => x.qc && x.qc.status !== "unchecked"); return { checked: l.length, passed: l.filter((x) => x.qc.status === "pass").length }; })(),
    user: (() => { const l = list.filter((x) => x.feedback); return { rated: l.length, positive: l.filter((x) => ["excellent", "acceptable"].includes(x.feedback.rating)).length }; })(),
    avgCost: avg(done.map((x) => x.cost).filter(Number.isFinite)), avgSeconds: avg(done.map((x) => x.latencyMs / 1000).filter((n) => n > 0)),
    motion: { measured: moving.length, problems: moving.filter((x) => has(x, "weak-motion", "frozen-subject", "unnatural-motion", "repeated-frames")).length },
    consistency: { judged: judged.length, problems: judged.filter((x) => has(x, "wrong-character", "wrong-clothing", "wrong-environment")).length },
  };
}
function performance(experiences) {
  const live = experiences.filter(counted);
  return [...group(live, (x) => x.model)].map(([model, list]) => ({ model, ...stats(list),
    tasks: Object.fromEntries([...group(list, (x) => x.task)].map(([t, l]) => [t, stats(l)])) })).sort((a, b) => b.shots - a.shots);
}
// per task, the model with the best measured success rate, only among those with enough judged shots
function bestByTask(perf) {
  const out = {};
  for (const p of perf) for (const [task, s] of Object.entries(p.tasks)) if (s.enough && (!out[task] || s.successRate > out[task].successRate)) out[task] = { model: p.model, successRate: s.successRate, judged: s.judged, avgCost: s.avgCost };
  return out;
}
// { modelId: { task: { delta, judged, successRate, typical } } }: how far a model sits above or below the usual for that
// kind of shot. Nothing for a model without enough judged shots, so an untried model is neither helped nor hurt.
function nudges(experiences) {
  const live = experiences.filter((x) => counted(x) && isJudged(x));
  const share = (l) => l.filter((x) => x.outcome === "success").length / l.length;
  const typical = new Map([...group(live, (x) => x.task)].map(([t, l]) => [t, share(l)]));
  const out = {};
  for (const [k, l] of group(live, (x) => x.model + "|" + x.task)) {
    if (l.length < MIN_JUDGED) continue;
    const [model, task] = k.split("|"), r = share(l);
    const delta = +Math.max(-MAX_NUDGE, Math.min(MAX_NUDGE, (r - typical.get(task)) * 3)).toFixed(2);
    (out[model] || (out[model] = {}))[task] = { delta, judged: l.length, successRate: +r.toFixed(2), typical: +typical.get(task).toFixed(2) };
  }
  return out;
}
// success by prompt template, so a change in how prompts are built can be compared with what came before
function promptVersions(experiences) {
  const live = experiences.filter(counted);
  return [...group(live, (x) => (x.prompting?.template || "none") + ((x.prompting?.lessons || []).length ? " + lessons" : ""))]
    .map(([template, l]) => ({ template, ...stats(l) })).sort((a, b) => b.shots - a.shots);
}

module.exports = { performance, bestByTask, nudges, promptVersions, stats, counted, MIN_JUDGED, MAX_NUDGE };
