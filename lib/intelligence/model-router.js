// The model router: one place that picks a video model for a shot, for every mode. Plain code, no AI call, so the same
// request, prices and measurements always give the same answer.
//
//   1. Eligibility: drop every model that cannot do the job (frame, length, resolution, sound, start/end picture,
//      reference video), has no confirmed price, or is not on offer.
//   2. Quality: a 0-100 score for THIS kind of shot. Measured in VD0 when there are enough judged shots (technical checks,
//      judged success and your ratings, kept apart and weighted by the task). Before that, the model's starting tier,
//      marked "unverified": it is never presented as a measurement.
//   3. Cost: the cheapest model whose score reaches the shot's threshold wins. A dearer model only when the shot needs it.
//
// It does not spend, retry or switch anything by itself. It returns the pick, its cost, the alternatives and the reason.
const caps = require("./model-capabilities");
const RES_ORDER = ["480p", "720p", "1080p"];
const round = (n, d = 4) => +Number(n).toFixed(d);

// what counts most for each kind of shot (the measured parts; weights add to 1)
const PROFILES = {
  character: { consistency: 0.35, motion: 0.25, adherence: 0.2, technical: 0.1, reliability: 0.1 },
  dialogue: { consistency: 0.35, adherence: 0.3, technical: 0.15, motion: 0.1, reliability: 0.1 },
  action: { motion: 0.4, consistency: 0.2, adherence: 0.2, technical: 0.1, reliability: 0.1 },
  cinematic: { technical: 0.35, adherence: 0.3, motion: 0.15, reliability: 0.2 },
  product: { adherence: 0.4, technical: 0.3, consistency: 0.2, reliability: 0.1 },
  swap: { consistency: 0.5, technical: 0.35, reliability: 0.15 },
};
// the shot categories VD0 records (lib/intelligence/taxonomy.js), each read with one of the profiles above
const PROFILE_OF = { introduction: "character", walking: "character", interaction: "character", closeup: "character", object: "action",
  dialogue: "dialogue", running: "action", complex: "action", "motion-copy": "action", tracking: "cinematic", "push-pull": "cinematic",
  establishing: "cinematic", environment: "cinematic", general: "cinematic", action: "action", swap: "swap", product: "product" };
// the score a shot needs, by how hard it is
const THRESHOLD = { simple: 40, moderate: 60, complex: 70, hero: 80 };

const rateOf = (m, res, audio) => { const p = m.price && m.price[res]; return p ? p[audio && m.audio ? 0 : 1] : null; };
const reach = (m, want) => (m.res.includes(want) ? want : null);
// the clip length the provider bills: the model's nearest length that is not shorter than the shot
function billed(m, seconds) {
  const s = Math.max(1, Number(seconds) || 5);
  if (!m.durs || !m.durs.length) return s;
  const up = m.durs.filter((d) => d >= s - 0.5).sort((a, b) => a - b)[0];
  return up ?? null;
}

// what a shot needs, read from what the planner knows about it
function requirementsOf(shot = {}, base = {}) {
  const words = String(shot.prompt || "").toLowerCase();
  const faces = !!(shot.speaking || ["closeup", "extreme", "ots", "reaction"].includes(shot.shot) || /\b(face|woman|man|girl|boy|person|people|she|he|smil|talk|character)\b/.test(words));
  const motion = shot.energy === "high" || shot.shot === "tracking" || /\b(run|jump|dance|fight|chase|ride|race|fly|picks? up|grabs?|throws?)\b/.test(words);
  const category = shot.category || (shot.speaking ? "dialogue" : shot.shot === "establishing" || shot.shot === "wide" ? "establishing"
    : /\b(picks? up|grabs?|holds?|opens?|pours?)\b/.test(words) ? "object" : motion ? "action" : faces ? (["closeup", "extreme"].includes(shot.shot) ? "closeup" : "introduction") : "general");
  const difficulty = shot.difficulty || (shot.key && (faces || shot.last) ? "hero" : category === "object" || category === "complex" || (faces && ["closeup", "extreme"].includes(shot.shot)) ? "complex"
    : faces || motion || category === "dialogue" ? "moderate" : "simple");
  return {
    category, difficulty, faces, motion, dialogue: category === "dialogue",
    cartoon: /\b(cartoon|pixar|anime|animated|clay|toon|kids)\b/.test(words + " " + String(base.theme || "").toLowerCase()),
    seconds: Math.max(shot.seconds || base.seconds || 5, shot.minSeconds || 0), resolution: base.resolution || "720p", aspect: base.aspect || null,
    audio: !!(shot.sound || base.audio), startFrame: !!(shot.startFrame || base.startFrame), endFrame: !!shot.endFrame, referenceVideo: !!base.referenceVideo,
    minQuality: shot.minQuality ?? THRESHOLD[difficulty],
  };
}

// 0-100 from what VD0 measured for this model on this kind of shot; null until there are enough judged shots
function measuredScore(perf, category) {
  if (!perf) return null;
  const s = (perf.tasks && perf.tasks[category] && perf.tasks[category].enough ? perf.tasks[category] : null) || (perf.enough ? perf : null);
  if (!s) return null;
  const share = (a, b) => (b ? a / b : null);
  const parts = {
    adherence: s.successRate, reliability: share(s.completed, s.shots), technical: share(s.tech.passed, s.tech.checked),
    motion: s.motion.measured ? 1 - s.motion.problems / s.motion.measured : null, consistency: s.consistency.judged ? 1 - s.consistency.problems / s.consistency.judged : null,
  };
  const w = PROFILES[PROFILE_OF[category] || "cinematic"];
  let sum = 0, wsum = 0;
  for (const [k, v] of Object.entries(w)) if (parts[k] != null) { sum += parts[k] * v; wsum += v; }
  if (!wsum) return null;
  // your own ratings count beside the checks, never replace them
  const user = s.user && s.user.rated >= 3 ? s.user.positive / s.user.rated : null;
  const score = user == null ? sum / wsum : 0.7 * (sum / wsum) + 0.3 * user;
  return { score: Math.round(score * 100), judged: s.judged, parts };
}
// before enough shots are judged: the model's starting tier, with the strengths its catalogue entry states for this shot
function startingScore(m, need) {
  if (!Number.isFinite(m.q)) return null;
  let s = m.q * 10;
  const t = m.tags || [];
  if (need.faces && t.includes("faces")) s += 10;
  if (need.dialogue && (t.includes("dialogue+audio") || t.includes("talking-head"))) s += 10;
  if (need.motion && t.includes("motion")) s += 5;
  if (need.cartoon && (t.includes("cartoon") || t.includes("anime"))) s += 10;
  return Math.min(100, s);
}
function qualityFor(m, need, perf) {
  const measured = measuredScore(perf, need.category);
  if (measured) return { score: measured.score, source: "measured", judged: measured.judged };
  const s = startingScore(m, need);
  return s == null ? { score: null, source: "none" } : { score: s, source: "unverified" };
}

// can this model do the job at all? [] when it can
function blockers(m, need, available) {
  const out = [];
  if (m.hidden || m.bare) out.push("not used for generation");
  if (m.live === false && !available(m)) out.push("not on offer right now");
  if (!m.price || !Object.keys(m.price).length) out.push("no confirmed price");
  const res = reach(m, need.resolution);
  if (!res) out.push(`no ${need.resolution}`);
  else if (rateOf(m, res, need.audio) == null) out.push(`no price at ${need.resolution}`);
  if (billed(m, need.seconds) == null) out.push(`can't make ${Math.round(need.seconds)} s`);
  const c = caps.supports(m, { startFrame: need.startFrame, endFrame: need.endFrame, referenceVideo: need.referenceVideo, audio: need.audio, aspect: need.aspect });
  out.push(...c.missing.filter((x) => !/ s clips$/.test(x)).map((x) => "no " + x));
  return out;
}

// pick a model for one shot. perf: { modelId: performance row } from lib/intelligence/model-ranking.js
// prefer: models a recipe was written and tested for; before anything is measured they count 10 points better for that job
// Premium routing (Commercial Director, release 4): the strongest eligible model for the shot inside the budget, not the cheapest
// good-enough one. Where VD0 has measured a model it is scored S = 0.30 V + 0.25 R + 0.20 M + 0.15 C + 0.10 L (visual quality,
// reference adherence, motion, continuity, latency/reliability), from its measured parts; an unmeasured model keeps its starting tier,
// marked unverified. Cost stays a limit (the budget) and the tie-break, never the reason a weaker model wins. Weights can be set.
const PREMIUM_WEIGHTS = { visual: 0.3, adherence: 0.25, motion: 0.2, consistency: 0.15, latency: 0.1 };
function premiumScore(parts, weights = PREMIUM_WEIGHTS) {
  if (!parts) return null;
  const map = { visual: parts.technical, adherence: parts.adherence, motion: parts.motion, consistency: parts.consistency, latency: parts.reliability };
  let sum = 0, wsum = 0;
  for (const [k, w] of Object.entries(weights)) if (map[k] != null && w > 0) { sum += map[k] * w; wsum += w; }
  return wsum ? Math.round((sum / wsum) * 100) : null;
}
function select(catalog, need, { perf = {}, budget = Infinity, available = () => true, prefer = [], mode = "value", weights } = {}) {
  const rows = Object.values(catalog).map((m) => {
    const why = blockers(m, need, available);
    if (why.length) return { id: m.id, name: m.name, eligible: false, why };
    const res = reach(m, need.resolution), secs = billed(m, need.seconds), rate = rateOf(m, res, need.audio);
    const q = qualityFor(m, need, perf[m.id]);
    if (q.source === "unverified" && prefer.includes(m.id)) q.score = Math.min(100, q.score + 10);
    if (mode === "premium" && q.source === "measured") { const ms = measuredScore(perf[m.id], need.category), ps = ms && premiumScore(ms.parts, weights); if (ps != null) q.score = ps; }
    return { id: m.id, name: m.name, eligible: true, resolution: res, seconds: secs, rate, cost: round(rate * secs), quality: q.score, source: q.source, judged: q.judged || 0 };
  });
  const able = rows.filter((r) => r.eligible && r.quality != null);
  const good = able.filter((r) => r.quality >= need.minQuality);
  const byCost = (a, b) => a.cost - b.cost || b.quality - a.quality || (a.id < b.id ? -1 : 1);
  const byQuality = (a, b) => b.quality - a.quality || a.cost - b.cost || (a.id < b.id ? -1 : 1);
  const fits = good.filter((r) => r.cost <= budget + 1e-9).sort(mode === "premium" ? byQuality : byCost);
  const pick = fits[0] || null;
  const alternatives = good.filter((r) => !pick || r.id !== pick.id).sort(byCost).slice(0, 3);
  const premium = able.slice().sort((a, b) => b.quality - a.quality || a.cost - b.cost)[0] || null;
  if (!pick) {
    // nothing good enough inside the budget: say so, with the best it could do, and let the person decide
    const affordable = able.filter((r) => r.cost <= budget + 1e-9).sort((a, b) => b.quality - a.quality || a.cost - b.cost)[0] || null;
    return { status: "no_eligible_model", requiresBudgetDecision: true, need, fallback: affordable, cheapestGood: good.sort(byCost)[0] || null, premium, rejected: rows.filter((r) => !r.eligible).length,
      reason: good.length ? `No model good enough for this shot fits $${budget.toFixed(2)}; the cheapest that is costs $${good.sort(byCost)[0].cost.toFixed(2)}.` : "No model on offer reaches the quality this shot needs." };
  }
  const label = { simple: "a simple shot", moderate: "an ordinary shot", complex: "a difficult shot", hero: "a key shot" }[need.difficulty];
  const cheaperBelow = able.filter((r) => r.cost < pick.cost).sort((a, b) => b.quality - a.quality)[0];
  return {
    status: "selected", need, model: pick.id, name: pick.name, resolution: pick.resolution, seconds: pick.seconds, cost: pick.cost, quality: pick.quality, source: pick.source,
    alternatives, premium, rejected: rows.filter((r) => !r.eligible).length,
    mode,
    reason: (mode === "premium" ? `${pick.name}: the strongest model for ${label} (${need.category}) inside the budget, scoring ${pick.quality}/100` : `${pick.name}: the cheapest model that reaches ${need.minQuality}/100 for ${label} (${need.category})`) +
      (pick.source === "measured" ? `, measured on ${pick.judged} judged shots here.` : `; its score is its starting tier, not yet measured here.`) +
      (cheaperBelow && mode !== "premium" ? ` ${cheaperBelow.name} is cheaper but scores ${cheaperBelow.quality}.` : ""),
  };
}

// a whole film, scene by scene: each scene gets the cheapest model good enough for it, so one hard scene never makes the
// others dearer. expected = the plan; max = expected plus one remake for every four shots (the dearest ones), nothing hidden.
function planScenes(catalog, req, opts = {}) {
  const scenes = req.scenes || [];
  const base = { resolution: req.resolution || "720p", aspect: req.aspect, theme: req.theme, startFrame: req.startPicture };
  const picks = scenes.map((s, i) => ({ i, ...select(catalog, requirementsOf({ ...s, last: i === scenes.length - 1 }, base), opts) }));
  const expected = round(picks.reduce((t, p) => t + (p.cost || 0), 0));
  const remakes = picks.map((p) => p.cost || 0).sort((a, b) => b - a).slice(0, Math.ceil(picks.length / 4));
  const premium = round(picks.reduce((t, p) => t + ((p.premium && p.premium.cost) || 0), 0));
  const open = picks.filter((p) => p.status !== "selected").length;
  const total = req.budget > 0 ? req.budget : null;
  return {
    scenes: picks.map((p) => ({ i: p.i, status: p.status, model: p.model || null, name: p.name || null, seconds: p.seconds || null, cost: p.cost ?? null, quality: p.quality ?? null,
      source: p.source || null, difficulty: p.need.difficulty, category: p.need.category, reason: p.reason })),
    expected, max: round(expected + remakes.reduce((a, b) => a + b, 0)), premium, savedVsPremium: round(Math.max(0, premium - expected)),
    overBudget: total != null && expected > total + 1e-9, needsDecision: open > 0 || (total != null && expected > total + 1e-9),
  };
}

// the decisions it would have made, kept for the Intelligence page (shadow mode: they change nothing yet)
function createLog(file, { max = 300, fs = require("fs") } = {}) {
  let list = null;
  const load = () => { if (list) return list; try { list = JSON.parse(fs.readFileSync(file, "utf8")); } catch { list = []; } return list; };
  return {
    add(entry) { const l = load(); l.push({ t: Date.now(), ...entry }); if (l.length > max) l.splice(0, l.length - max); try { fs.writeFileSync(file, JSON.stringify(l)); } catch {} },
    list: () => load().slice(),
  };
}

// one row per model for the Intelligence page: price, capabilities, starting tier and measured quality kept apart
function registry(catalog, perf = {}) {
  return Object.values(catalog).filter((m) => !m.hidden && !m.bare).map((m) => {
    const p = perf[m.id], measured = p && p.enough ? measuredScore(p, "general") : null;
    const r720 = m.price && (m.price["720p"] || m.price[m.res[0]]);
    return { id: m.id, name: m.name, tier: m.tier || null, startingTier: Number.isFinite(m.q) ? m.q * 10 : null,
      quality: measured ? measured.score : null, judged: p ? p.judged : 0, rate720: r720 ? r720[1] : null, rate720Sound: r720 && m.audio ? r720[0] : null,
      status: !m.price || !Object.keys(m.price).length ? "no price" : m.live === false ? "not on offer" : "active",
      durations: m.durs || [], resolutions: m.res || [], audio: !!m.audio };
  }).sort((a, b) => (a.rate720 ?? 99) - (b.rate720 ?? 99));
}

module.exports = { premiumScore, PREMIUM_WEIGHTS, select, planScenes, requirementsOf, qualityFor, measuredScore, startingScore, blockers, billed, registry, createLog, PROFILES, PROFILE_OF, THRESHOLD };
