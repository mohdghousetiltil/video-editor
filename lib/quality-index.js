// The VD0 Film Quality Index (Nova Film Director blueprint, Phase 3, capability 6): one score out of 100 from seven parts, each
// with its own minimum, plus hard fails that override any score and hold export and posting, and the commercial review's
// seven questions with the evidence for each answer. Rules only: it reads what the checks already found.
//
// Measured results decide the technical parts (integrity, motion, picture, audio, rendering: the qcreport technical score).
// The AI's opinion (story review, vision review) feeds the creative parts only and is never more than a warning on a
// technical item, as everywhere else in VD0.

const PARTS = {
  creative: { name: "Creative and narrative", max: 20, min: 10 },
  camera: { name: "Cinematography and composition", max: 20, min: 10 },
  realism: { name: "Visual realism and motion", max: 15, min: 8 },
  continuity: { name: "Continuity", max: 15, min: 9 },
  editing: { name: "Editing and pacing", max: 10, min: 5 },
  audio: { name: "Audio", max: 10, min: 6 },
  commercial: { name: "Commercial effectiveness", max: 10, min: 5 },
};
const HARD = {
  label: "The product's name, label or logo is wrong",
  face: "A face is broken",
  identity: "A person's identity changes between shots",
  missing: "A critical line or scene is missing",
  export: "The export is broken or incomplete",
};

const clamp01 = (x) => Math.max(0, Math.min(1, Number(x)));
const part = (key, share) => { const p = PARTS[key]; return { key, name: p.name, max: p.max, min: p.min, points: Math.round(p.max * clamp01(share)) }; };

/**
 * inputs (every one optional; a part with nothing to go on gets its minimum-passing share and says so):
 *   technical   { score 0-100, parts: [{ key, points, max }] }   from qcreport.score (measured)
 *   story       { score 0-100 }                                  story review (AI, creative only)
 *   camera      { score 0-100 }                                  vision review of framing and composition (AI)
 *   coverage    { problems: n, coverage: n }                     lib/film-direction check (rules)
 *   continuity  { faults: n, shots: n }                          bible / identity checks
 *   pacing      { seconds, asked, cuts }                         the finished cut
 *   commercial  answers from commercialReview()
 *   hard        [keys of HARD]                                   anything that must hold export
 */
function index(inp = {}) {
  const notes = [];
  const tech = inp.technical && Array.isArray(inp.technical.parts) ? Object.fromEntries(inp.technical.parts.map((p) => [p.key, p.max ? p.points / p.max : 1])) : null;
  const avg = (...xs) => { const v = xs.filter((x) => Number.isFinite(x)); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const guess = (key) => { notes.push(`${PARTS[key].name}: nothing measured it, so it is not counted for or against.`); return (PARTS[key].min + 1) / PARTS[key].max; };

  const creative = inp.story && Number.isFinite(inp.story.score) ? inp.story.score / 100 : guess("creative");
  let cam = inp.camera && Number.isFinite(inp.camera.score) ? inp.camera.score / 100 : null;
  if (inp.coverage) { const faults = (inp.coverage.problems || 0) + (inp.coverage.coverage || 0); const rules = Math.max(0, 1 - 0.12 * faults); cam = cam == null ? rules : (cam + rules) / 2; }
  if (cam == null) cam = guess("camera");
  const realism = tech ? avg(tech.motion, tech.picture, tech.repeats) : guess("realism");
  const cont = inp.continuity && inp.continuity.shots ? Math.max(0, 1 - (inp.continuity.faults || 0) / inp.continuity.shots * 1.5) : tech && Number.isFinite(tech.transitions) ? tech.transitions : guess("continuity");
  let edit = tech ? avg(tech.transitions, tech.rendering) : null;
  if (inp.pacing && inp.pacing.asked) { const off = Math.abs((inp.pacing.seconds || 0) - inp.pacing.asked) / inp.pacing.asked; const fit = Math.max(0, 1 - off * 2); edit = edit == null ? fit : (edit + fit) / 2; }
  if (edit == null) edit = guess("editing");
  const audio = tech && Number.isFinite(tech.audio) ? tech.audio : guess("audio");
  const answered = (inp.commercial || []).filter((a) => a.answer !== "unknown"); // an unknown is neither for nor against
  const com = answered.length ? answered.filter((a) => a.answer === "yes").length / answered.length : guess("commercial");

  const parts = [part("creative", creative), part("camera", cam), part("realism", realism), part("continuity", cont), part("editing", edit), part("audio", audio), part("commercial", com)];
  const total = parts.reduce((a, p) => a + p.points, 0);
  const below = parts.filter((p) => p.points < p.min);
  const hard = [...new Set((inp.hard || []).filter((k) => HARD[k]))];
  // a technical fail measured by qcreport is a hard stop for the export only when it is a broken file
  if (inp.technical && inp.technical.parts && inp.technical.parts.some((p) => p.key === "integrity" && p.points === 0)) hard.push("export");
  const held = [...new Set(hard)];
  return {
    score: held.length ? Math.min(total, 49) : total, parts, below: below.map((p) => p.key), hard: held.map((k) => ({ key: k, why: HARD[k] })),
    pass: !held.length && !below.length, hold: held.length > 0, notes,
  };
}

// ---- the commercial review: seven questions, each answered with its evidence (or "unknown" with no evidence) ----
const QUESTIONS = [
  ["product_early", "Is the product clear in the first seconds?"],
  ["hook", "Does the opening earn attention?"],
  ["value", "Is the value clear?"],
  ["desire", "Does the story build desire or trust?"],
  ["cta", "Is the call to action right?"],
  ["audience", "Does it fit the audience?"],
  ["accurate", "Is the product accurate and attractive?"],
];
/**
 * facts: { productFirstSeen (s), hookWords (first line), valueLine, lines: [text], cta, audience, brief: { audience },
 *          labelOk (bool), productShots (n) }. Each answer says where it came from; guesses are never written as evidence.
 */
function commercialReview(f = {}) {
  const lines = (f.lines || []).map((x) => String(x || "")); const all = lines.join(" ").toLowerCase();
  const a = [];
  const say = (key, answer, evidence) => a.push({ key, question: QUESTIONS.find((q) => q[0] === key)[1], answer, evidence: evidence || "no evidence yet" });
  if (Number.isFinite(f.productFirstSeen)) say("product_early", f.productFirstSeen <= 3 ? "yes" : "no", `the product is first seen at ${f.productFirstSeen.toFixed(1)} s`); else say("product_early", "unknown");
  const hook = String(f.hookWords || lines[0] || "");
  if (hook) say("hook", /\?|\b(you|your|stop|wait|secret|never|why|how|this)\b/i.test(hook) && hook.split(/\s+/).length <= 14 ? "yes" : "no", `opening line: "${hook.slice(0, 80)}"`); else say("hook", "unknown");
  if (f.valueLine || /\b(because|so you|helps?|saves?|makes?|keeps?|without)\b/.test(all)) say("value", "yes", f.valueLine ? `"${String(f.valueLine).slice(0, 80)}"` : "a line says what it does for the viewer"); else say("value", lines.length ? "no" : "unknown", lines.length ? "no line says what it does for the viewer" : "");
  if (/\b(i (love|use|trust)|every day|finally|results?|real|honest|tried)\b/.test(all)) say("desire", "yes", "a line gives a reason to want or trust it"); else say("desire", lines.length ? "no" : "unknown", lines.length ? "no line builds desire or trust" : "");
  const cta = String(f.cta || (lines.length ? lines[lines.length - 1] : ""));
  if (cta) say("cta", /\b(get|try|shop|buy|tap|link|order|grab|find|visit|download|book)\b/i.test(cta) ? "yes" : "no", `last line: "${cta.slice(0, 80)}"`); else say("cta", "unknown");
  const aud = String((f.brief && f.brief.audience) || f.audience || "");
  if (aud && f.audienceMatch != null) say("audience", f.audienceMatch ? "yes" : "no", `audience: ${aud.slice(0, 60)}`); else say("audience", "unknown", aud ? `audience: ${aud.slice(0, 60)} (not yet compared)` : "");
  if (f.labelOk != null) say("accurate", f.labelOk && (f.productShots || 0) > 0 ? "yes" : "no", f.labelOk ? `${f.productShots || 0} shot(s) show the product, label checked` : "the label check found a fault"); else say("accurate", "unknown");
  return a;
}

module.exports = { PARTS, HARD, QUESTIONS, index, commercialReview };
