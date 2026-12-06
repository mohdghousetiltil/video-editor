// Model production profiles: how one model has done in this app along each dimension of a shot, and which of the added
// motion instructions the evidence says to leave out for it. Measured from records only; capabilities are never guessed
// from this (that is the registry's job, from the catalogue). Pure functions.
const evidence = require("./evidence");
const taxonomy = require("./taxonomy");
const { stats } = require("./model-ranking");

const PARTS = ["body", "timing", "order", "perform"];
const MARGIN = 0.2; // how much worse shots with an instruction must do before it is left out
const judged = (x) => x.outcome === "success" || x.outcome === "failed";
const counted = (list) => list.filter((x) => !x.archived && evidence.isProduction(x) && taxonomy.isVideo(x));

const DIMENSIONS = {
  category: (x) => taxonomy.shape(x).category,
  complexity: (x) => taxonomy.shape(x).complexity,
  camera: (x) => taxonomy.shape(x).camera,
  characters: (x) => taxonomy.shape(x).characters,
  look: (x) => x.look,
  duration: (x) => (x.params?.duration ? x.params.duration + " s" : null),
  resolution: (x) => x.params?.resolution,
  promptVersion: (x) => x.prompting?.template,
  rating: (x) => x.feedback?.rating,
  remake: (x) => (x.remakeOf ? "replacement" : x.signals?.remade ? "replaced" : null),
};

function profile(experiences, model) {
  const list = counted(experiences).filter((x) => x.model === model);
  const dimensions = {};
  for (const [name, pick] of Object.entries(DIMENSIONS)) {
    const groups = new Map();
    for (const x of list) { const v = pick(x); if (v != null && v !== "") (groups.get(v) || groups.set(v, []).get(v)).push(x); }
    dimensions[name] = [...groups].map(([value, l]) => { const s = stats(l); return { value: String(value), ...s, level: evidence.forSample(s.judged), successRate: s.enough ? s.successRate : null }; })
      .sort((a, b) => b.shots - a.shots);
  }
  const s = stats(list);
  return { model, modelVersion: list[0]?.modelVersion || null, ...s, level: evidence.forSample(s.judged), dimensions };
}

// instructions to leave out for this model and category: only when shots without one have done clearly better than shots
// with it, with enough judged examples on both sides. -> [{ key, why, with, without }]
function omissions(experiences, { model, category }) {
  const list = counted(experiences).filter((x) => judged(x) && x.model === model && Array.isArray(x.prompting?.keys) && taxonomy.shape(x).category === category);
  const rate = (l) => l.filter((x) => x.outcome === "success").length / l.length;
  const out = [];
  for (const key of PARTS) {
    const yes = list.filter((x) => x.prompting.keys.includes(key)), no = list.filter((x) => !x.prompting.keys.includes(key));
    if (yes.length < evidence.MIN_JUDGED || no.length < evidence.MIN_JUDGED || rate(no) - rate(yes) < MARGIN) continue;
    out.push({ key, with: { judged: yes.length, successRate: +rate(yes).toFixed(2) }, without: { judged: no.length, successRate: +rate(no).toFixed(2) },
      why: `left out on evidence: ${Math.round(rate(no) * 100)}% of ${no.length} judged ${category} shots succeeded without it, ${Math.round(rate(yes) * 100)}% of ${yes.length} with it` });
  }
  return out;
}

module.exports = { profile, omissions, DIMENSIONS, PARTS, MARGIN };
