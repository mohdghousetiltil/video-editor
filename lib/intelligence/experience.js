// One experience per generated shot: what was asked, with which model and settings, what it cost, what the free checks
// and the user said about it. Pure functions: making, cleaning and updating records. Nothing secret is ever kept.
const crypto = require("crypto");
const taxonomy = require("./taxonomy");

const SECRET_KEY = /(api[-_]?key|token|secret|password|passcode|authorization|cookie|credential)/i;
const SECRET_VALUE = /\b(sk-[A-Za-z0-9_-]{12,}|Bearer\s+[A-Za-z0-9._-]{12,}|fal-[A-Za-z0-9_-]{16,}|AIza[A-Za-z0-9_-]{20,})/g;
const text = (v, n = 2600) => String(v ?? "").replace(/data:[a-z]+\/[\w.+-]+;base64,[A-Za-z0-9+/=]+/g, "[file]").replace(SECRET_VALUE, "[removed]")
  .replace(/(https?:\/\/[^\s?"']+)\?[^\s"']*/g, "$1").slice(0, n);
// a copy safe to store: no keys, no pictures, no signed links, nothing deep or huge
function clean(v, depth = 0) {
  if (v == null || typeof v === "number" || typeof v === "boolean") return v ?? null;
  if (typeof v === "string") return text(v);
  if (depth > 3) return null;
  if (Array.isArray(v)) return v.slice(0, 40).map((x) => clean(x, depth + 1));
  return Object.fromEntries(Object.entries(v).slice(0, 60).filter(([k, x]) => !SECRET_KEY.test(k) && x !== undefined).map(([k, x]) => [k, clean(x, depth + 1)]));
}
const newId = (p) => p + Date.now().toString(36) + crypto.randomBytes(4).toString("hex");
const idOf = (v) => (typeof v === "string" && /^[\w-]{1,60}$/.test(v) ? v : null);

// the version the model id itself states; providers report no other
const modelVersion = (id) => (String(id || "").split("/").pop().match(/\d+(\.\d+)*/) || ["not reported"])[0];

function create(i) {
  const id = idOf(i.id) || newId("x");
  const kind = taxonomy.kindOf(i);
  return {
    format: i.format ? text(i.format, 30) : null, formatData: i.format ? clean(i.formatData || null) : null,
    // kind: video, swap, still or clipper, never compared with each other. origin: real production unless marked offline
    kind, origin: i.origin === "offline" ? "offline" : "production",
    shape: taxonomy.shapeOf({ ...i, kind }), settings: clean(i.settings || null),
    id, jobId: idOf(i.jobId) || id, productionId: idOf(i.productionId) || "prod-" + id, shotId: idOf(i.shotId) || "shot-" + id,
    index: Number.isInteger(i.index) ? i.index : null,
    feature: text(i.feature || "Video clips", 40), task: text(i.task || "general", 20), provider: text(i.provider || "openrouter", 30),
    model: text(i.model, 100), modelVersion: modelVersion(i.model),
    prompt: text(i.prompt), negativePrompt: text(i.negativePrompt, 600), idea: text(i.idea, 1200),
    params: clean({ duration: i.duration ?? null, resolution: i.resolution ?? null, aspect: i.aspect ?? null, fps: null, seed: i.seed ?? null, audio: i.audio ?? null }),
    look: i.look ? text(i.look, 60) : null,
    camera: clean(i.camera || null), references: clean(i.references || null), motion: clean(i.motion || null),
    refs: clean({ character: i.characterRefs || [], scene: i.sceneRefs || [], images: i.refImages || 0, videos: i.refVideos || 0, startFrame: !!i.startFrame, endFrame: !!i.endFrame }),
    prompting: clean(i.prompting || { template: null, version: null, lessons: [] }),
    estimate: Number(i.estimate) > 0 ? +Number(i.estimate).toFixed(4) : null, cost: null, latencyMs: null,
    status: "submitted", error: null, qc: null, filmIssues: [], feedback: null,
    signals: { remade: false, editedPrompt: false, changedModel: false, accepted: false, filmRating: null },
    remakeOf: idOf(i.remakeOf), outcome: "unrated", failures: [], t: i.t || Date.now(), completedAt: null,
  };
}

const qcSummary = (q) => (q ? clean({ status: q.status, motion: q.motionStatus ?? null, audio: q.audioStatus ?? null, duration: q.duration ?? null, fps: q.fps ?? null,
  width: q.width ?? null, height: q.height ?? null,
  camera: q.cameraAdherence != null ? { planned: q.cameraPlanned ?? null, saw: q.cameraSaw ?? null, score: q.cameraAdherence } : null, issues: (q.issues || []).map((x) => ({ code: x.code, severity: x.severity, problem: x.problem })) }) : null);

// the job finished (or failed)
function complete(x, r) {
  const t = r.t || Date.now(), qc = qcSummary(r.quality) || x.qc;
  return { ...x, status: r.status || x.status, error: r.error ? text(r.error, 400) : x.error,
    cost: Number.isFinite(r.cost) ? +r.cost.toFixed(4) : x.cost, latencyMs: x.latencyMs ?? Math.max(0, t - x.t), completedAt: x.completedAt ?? t,
    qc, params: { ...x.params, fps: qc?.fps ?? x.params.fps } };
}

const words = (s) => new Set(String(s || "").toLowerCase().match(/[a-z']{3,}/g) || []);
// did the user change what was asked, not just ask again?
function changedPrompt(a, b) {
  const p = words(a), q = words(b);
  if (!p.size && !q.size) return false;
  let same = 0; for (const w of p) if (q.has(w)) same++;
  return same / (p.size + q.size - same) < 0.92;
}

module.exports = { create, complete, clean, text, newId, idOf, modelVersion, changedPrompt, qcSummary };
