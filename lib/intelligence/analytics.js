// What the production records show: rankings by kind of shot and look, instruction patterns, failed actions, remakes,
// prompt versions, costs. Every finding carries its sample size and evidence level. "measured" is counted from jobs and
// free checks, "user" is what you said, "inferred" is a pattern seen in the records that nothing proves. Technical
// results and your ratings are always separate numbers. Nothing here changes anything.
const evidence = require("./evidence");
const taxonomy = require("./taxonomy");
const actions = require("./actions");
const { stats } = require("./model-ranking");
const { PARTS } = require("./profiles");

const { MIN_JUDGED, forSample } = evidence;
const judged = (x) => x.outcome === "success" || x.outcome === "failed";
const good = (x) => x.outcome === "success";
const rate = (n, of) => (of ? +(n / of).toFixed(3) : null);
const mean = (l) => (l.length ? +(l.reduce((a, b) => a + b, 0) / l.length).toFixed(4) : null);
const sum = (l) => +l.reduce((a, x) => a + (Number(x.cost) || 0), 0).toFixed(4);
const group = (list, key) => { const m = new Map(); for (const x of list) for (const k of [].concat(key(x) ?? [])) (m.get(k) || m.set(k, []).get(k)).push(x); return m; };
const MOTION = ["weak-motion", "frozen-subject", "unnatural-motion", "repeated-frames"];
const CONTINUITY = ["wrong-transition", "wrong-clothing", "wrong-character", "wrong-environment"];
const has = (x, cats) => (x.failures || []).some((f) => cats.includes(f.category));

const live = (list) => list.filter((x) => !x.archived && evidence.isProduction(x));
const videos = (list) => live(list).filter(taxonomy.isVideo);

// models ranked within one slice; those with too few judged examples are listed, never ranked
function ranking(list) {
  const rows = [...group(list, (x) => x.model)].map(([model, l]) => { const s = stats(l);
    return { model, shots: s.shots, judged: s.judged, successRate: s.enough ? s.successRate : null, level: forSample(s.judged), tech: s.tech, user: s.user, avgCost: s.avgCost }; });
  return { ranked: rows.filter((r) => r.judged >= MIN_JUDGED).sort((a, b) => b.successRate - a.successRate || b.judged - a.judged),
    tooFew: rows.filter((r) => r.judged < MIN_JUDGED).sort((a, b) => b.judged - a.judged) };
}
const slices = (list, key, name) => [...group(list, key)].map(([k, l]) => ({ id: k, label: name ? name(k) : k, shots: l.length, ...ranking(l) })).sort((a, b) => b.shots - a.shots);

// did shots whose prompt carried an instruction do better than those without it?
function instructionPatterns(list) {
  const known = list.filter((x) => judged(x) && Array.isArray(x.prompting?.keys) && taxonomy.shape(x).complexity && taxonomy.shape(x).complexity !== "still");
  return PARTS.map((key) => {
    const yes = known.filter((x) => x.prompting.keys.includes(key)), no = known.filter((x) => !x.prompting.keys.includes(key));
    const side = (l) => ({ judged: l.length, successRate: l.length >= MIN_JUDGED ? rate(l.filter(good).length, l.length) : null });
    return { key, with: side(yes), without: side(no), level: forSample(Math.min(yes.length, no.length)), basis: "inferred" };
  }).filter((p) => p.with.judged || p.without.judged);
}
function failedActions(list) {
  return [...group(list.filter(judged), (x) => taxonomy.shape(x).actions)].map(([id, l]) => {
    const failed = l.filter((x) => !good(x)).length;
    return { id, label: actions.label(id), judged: l.length, failed, failRate: l.length >= MIN_JUDGED ? rate(failed, l.length) : null, level: forSample(l.length), basis: "inferred" };
  }).filter((a) => a.failed).sort((a, b) => b.failed - a.failed || b.judged - a.judged);
}

// replaced takes and their replacements
function remakes(list) {
  const byId = new Map(list.map((x) => [x.id, x]));
  const pairs = list.filter((x) => x.remakeOf && byId.has(x.remakeOf)).map((x) => [byId.get(x.remakeOf), x]);
  const done = pairs.filter(([, b]) => judged(b));
  const ratings = (side) => { const out = { excellent: 0, acceptable: 0, needs: 0, incorrect: 0, unrated: 0 }; for (const p of pairs) out[p[side].feedback?.rating || "unrated"]++; return out; };
  return { pairs: pairs.length, judged: done.length, successRate: done.length >= MIN_JUDGED ? rate(done.filter(([, b]) => good(b)).length, done.length) : null,
    succeeded: done.filter(([, b]) => good(b)).length, changedModel: pairs.filter(([a, b]) => a.model !== b.model).length,
    originalRatings: ratings(0), replacementRatings: ratings(1), level: forSample(done.length), basis: "measured" };
}

// video generation cost only: voices, stills, planning and other calls are in the spend tracker
function costs(list) {
  const accepted = list.filter((x) => good(x) && Number.isFinite(x.cost));
  const films = [...group(list.filter((x) => x.filmId), (x) => x.filmId)].map(([id, l]) => ({ id, cost: sum(l), rating: Math.max(0, ...l.map((x) => x.signals?.filmRating || 0)) }));
  const liked = films.filter((f) => f.rating >= 4);
  return { acceptedShots: accepted.length, avgCostOfAcceptedShot: mean(accepted.map((x) => x.cost)), spentPerAcceptedShot: accepted.length ? +(sum(list) / accepted.length).toFixed(4) : null,
    shotLevel: forSample(accepted.length), ratedFilms: films.filter((f) => f.rating).length, likedFilms: liked.length, avgCostPerLikedFilm: mean(liked.map((f) => f.cost)), filmLevel: forSample(liked.length), basis: "measured" };
}
function issueRates(list) {
  const done = list.filter((x) => x.status === "completed");
  const checked = done.filter((x) => (x.qc && x.qc.status !== "unchecked") || x.feedback || x.ai || x.filmIssues?.length);
  const motion = checked.filter((x) => taxonomy.shape(x).complexity && taxonomy.shape(x).complexity !== "still");
  const one = (l, cats) => { const n = l.filter((x) => has(x, cats)).length; return { shots: n, of: l.length, rate: rate(n, l.length), level: forSample(l.length), basis: "measured and user" }; };
  return { continuity: one(checked, CONTINUITY), motion: one(motion, MOTION) };
}
// other workflows, each on its own: a still picture and a video shot are not comparable
function workflows(list) {
  return [...group(live(list), taxonomy.kindOf)].map(([kind, l]) => ({ kind, records: l.length, completed: l.filter((x) => x.status === "completed").length,
    failed: l.filter((x) => x.status === "failed").length, cost: sum(l), unknownCost: l.filter((x) => x.status === "completed" && x.cost == null).length,
    features: [...group(l, (x) => x.feature)].map(([feature, v]) => ({ feature, records: v.length, failed: v.filter((x) => x.status === "failed").length, cost: sum(v) })).sort((a, b) => b.records - a.records) }))
    .sort((a, b) => b.records - a.records);
}
function sources(list) {
  const out = { production: 0, offline: 0, user: 0, remake: 0, film: 0, "ai-judge": 0 };
  for (const x of list.filter((v) => !v.archived)) for (const s of evidence.sourcesOf(x)) out[s]++;
  return out;
}

// camera direction: what was planned for a shot against what the free clip check measured, per move and per model.
// "measured" is the clip check; the rating is a separate number, what you said. Shots with no planned move are not counted.
function cameraStats(list) {
  const planned = list.filter((x) => x.camera?.direction?.move && x.qc?.camera && Number.isFinite(x.qc.camera.score));
  const row = (l) => { const rated = l.filter((x) => x.feedback?.rating), liked = rated.filter((x) => x.feedback.rating === "excellent" || x.feedback.rating === "acceptable");
    return { shots: l.length, meanScore: mean(l.map((x) => x.qc.camera.score)), wrongWay: l.filter((x) => (x.qc.issues || []).some((i) => i.code === "camera-direction")).length,
      noMove: l.filter((x) => (x.qc.issues || []).some((i) => i.code === "camera-missing")).length,
      rated: rated.length, ratedWell: rated.length >= MIN_JUDGED ? rate(liked.length, rated.length) : null, level: forSample(l.length) }; };
  return { shots: planned.length,
    byMove: [...group(planned, (x) => x.camera.direction.move)].map(([move, l]) => ({ move, ...row(l) })).sort((a, b) => b.shots - a.shots),
    byModel: [...group(planned, (x) => x.model)].map(([model, l]) => ({ model, ...row(l) })).sort((a, b) => b.shots - a.shots),
    basis: "measured from the picture by the free clip check; ratings are yours and separate" };
}

// characters and places (approved pictures sent with a shot) against the plain prompt: how often each was remade and rated well.
// Only shots that recorded their references are counted. Pictures held back (not approved) are counted separately, never as "used".
function castStats(list) {
  const rec = list.filter((x) => x.references && typeof x.references === "object");
  const used = rec.filter((x) => (x.references.characters || []).length || x.references.location), plain = rec.filter((x) => !((x.references.characters || []).length || x.references.location));
  const row = (l) => { const rated = l.filter((x) => x.feedback?.rating), liked = rated.filter((x) => x.feedback.rating === "excellent" || x.feedback.rating === "acceptable");
    return { shots: l.length, remade: l.filter((x) => x.signals?.remade).length, remakeRate: l.length ? rate(l.filter((x) => x.signals?.remade).length, l.length) : null, rated: rated.length, ratedWell: rated.length >= MIN_JUDGED ? rate(liked.length, rated.length) : null, level: forSample(l.length) }; };
  return { shots: rec.length, withCast: row(used), withoutCast: row(plain), held: rec.filter((x) => (x.references.held || []).length).length, droppedByGate: rec.filter((x) => (x.references.dropped || []).length).length,
    basis: "from the shots' recorded references; ratings are yours and separate; too few shots means no conclusion" };
}

function insights(all) {
  const v = videos(all);
  return { minJudged: MIN_JUDGED, levels: evidence.LABELS, sources: sources(all),
    byCategory: slices(v, (x) => taxonomy.shape(x).category, (k) => taxonomy.CATEGORY_LABELS[k] || k),
    byLook: slices(v.filter((x) => x.look), (x) => x.look),
    patterns: instructionPatterns(v), failedActions: failedActions(v), remakes: remakes(v), camera: cameraStats(v), cast: castStats(v), costs: costs(v), issues: issueRates(v), workflows: workflows(all) };
}

// ---------- prompt versions ----------
const keyOf = (x, by) => (by === "template" ? [x.prompting?.template || "none", x.model, taxonomy.shape(x).category] : [x.prompting?.version, x.model, taxonomy.shape(x).category]).join("|");
// every version that was really sent, newest first. by: "prompt" (the exact text) or "template" (how it was built)
function promptVersions(all, { by = "prompt", model, category, limit = 100 } = {}) {
  const list = videos(all).filter((x) => x.prompting?.version && (!model || x.model === model) && (!category || taxonomy.shape(x).category === category));
  return [...group(list, (x) => keyOf(x, by))].map(([key, l]) => {
    const newest = l.slice().sort((a, b) => b.t - a.t)[0], s = stats(l);
    const count = (pick) => { const m = {}; for (const x of l) { const k = pick(x); m[k] = (m[k] || 0) + 1; } return m; };
    return { key, version: by === "prompt" ? newest.prompting.version : null, template: newest.prompting.template || "none", lessons: (newest.prompting.lessons || []).length,
      prompt: newest.prompt, versions: new Set(l.map((x) => x.prompting.version)).size, model: newest.model, category: taxonomy.shape(newest).category,
      complexity: count((x) => taxonomy.shape(x).complexity || "unknown"), shots: s.shots, judged: s.judged, successRate: s.enough ? s.successRate : null, level: forSample(s.judged),
      cost: sum(l), avgCost: s.avgCost, technical: count((x) => x.qc?.status || "unchecked"), ratings: count((x) => x.feedback?.rating || "unrated"),
      remade: l.filter((x) => x.signals?.remade).length, t: newest.t };
  }).sort((a, b) => b.t - a.t).slice(0, Math.max(1, Math.min(500, limit)));
}
function compare(all, a, b, by = "prompt") {
  const list = promptVersions(all, { by, limit: 500 }), A = list.find((v) => v.key === a), B = list.find((v) => v.key === b);
  if (!A || !B) throw Object.assign(new Error("That prompt version is not in the records."), { status: 404 });
  const comparable = A.model === B.model && A.category === B.category;
  let verdict;
  if (A.judged < MIN_JUDGED || B.judged < MIN_JUDGED) verdict = `Insufficient evidence: ${MIN_JUDGED} judged shots are needed on each side (${A.judged} and ${B.judged}).`;
  else {
    const d = Math.round((A.successRate - B.successRate) * 100);
    verdict = d === 0 ? "No difference in success rate." : `${d > 0 ? "A" : "B"} succeeded ${Math.abs(d)} points more often.`;
  }
  return { a: A, b: B, comparable, verdict, note: (comparable ? "" : "These differ in model or kind of shot, so the difference may not come from the prompt. ") + "Observed in past productions, not a controlled test. Nothing is changed or promoted." };
}

module.exports = { castStats, cameraStats, insights, promptVersions, compare, ranking, remakes, costs, workflows, sources };
