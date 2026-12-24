// The influencer's identity package (release 1 of the motion engine): what the original picture really shows, the
// extra photos the user adds with their role, and which generated views are approved. The original picture is always
// the anchor: a generated view never outranks it and a rejected one is never used.
const crypto = require("crypto");

const ROLES = { face_front: "Face, front", face_three_quarter: "Face, three-quarter", face_profile: "Face, side", full_body: "Full body", expression: "Expression", clothing: "Clothing" };
const MAX_REFS = 8;
const FIELDS = ["people", "face_visibility", "face_orientation", "face_shape", "features", "skin", "hair", "clothing", "accessories", "body", "pose", "lighting", "background", "camera", "quality", "occlusions", "missing"];

const ANALYSIS_PROMPT = "These pictures are references of one person; the FIRST is the original and wins over the others. Describe only what is visible. " +
  `Answer with JSON only, with these keys, each a short plain sentence: ${FIELDS.map((f) => `"${f}"`).join(", ")}. ` +
  '"people" is how many people are in the first picture, "quality" is "good", "fair" or "poor" and why, "missing" says what cannot be seen (back of head, teeth, legs...). ' +
  'Write "unknown" for anything you cannot see. Never guess and never name anyone. ' + require("./influencer-bio").VISION_ASK;

function parseAnalysis(text) {
  let j; try { j = JSON.parse(String(text).match(/\{[\s\S]*\}/)[0]); } catch { return null; }
  const out = Object.fromEntries(FIELDS.map((f) => [f, String(Array.isArray(j[f]) ? j[f].join(", ") : j[f] ?? "").replace(/\s+/g, " ").trim().slice(0, 300) || "unknown"]));
  return Object.values(out).some((v) => v !== "unknown") ? out : null;
}
// the same pictures are never analysed (and paid for) twice
const hashOf = (buffers) => buffers.reduce((h, b) => h.update(crypto.createHash("sha256").update(b).digest()), crypto.createHash("sha256")).digest("hex").slice(0, 32);

// everything known about who this is, in order of authority
function identityPackage(p, { views = [] } = {}) {
  const approval = p.approval || {};
  return {
    influencer_id: p.id,
    anchor: { id: "original", type: "PRIMARY_IDENTITY", source: "user", status: "approved" },
    references: [
      ...(p.refs || []).map((r) => ({ id: r.id, type: r.role.toUpperCase(), source: "user", status: "approved", width: r.w || null, height: r.h || null, created: r.t })),
      ...views.map((v) => ({ id: "view:" + v, type: "GENERATED_VIEW", view: v, source: "generated", status: approval[v] || "unreviewed" })),
    ],
    analysis: p.analysis?.data || null,
  };
}

module.exports = { ROLES, MAX_REFS, FIELDS, ANALYSIS_PROMPT, parseAnalysis, hashOf, identityPackage };
