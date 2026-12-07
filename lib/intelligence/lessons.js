// Lessons: what the experiences suggest, always with the examples behind them. One example is only tentative. A lesson reaches
// a prompt as a rule when the user approves it, or at night when nightly learning is on (seen at least twice); and every change to the approved rules is a numbered version
// that can be rolled back. Pure functions over experiences and the stored rule book.
const crypto = require("crypto");
const { CATEGORIES } = require("./evaluation");
const { forPattern, isProduction } = require("./evidence");
const { isVideo } = require("./taxonomy");

const SUPPORTED = 3, MIN_APPROVE = 2, KEEP_VERSIONS = 60;
const idOf = (key) => "l" + crypto.createHash("sha1").update(key).digest("hex").slice(0, 14);
const share = (n, against) => +(n / (n + against + 2)).toFixed(2); // two imaginary doubters: few examples never read as certain
const evidence = (n, against) => (n >= SUPPORTED && n / (n + against) >= 0.3 ? "supported" : "tentative");
const newest = (list) => list.slice().sort((a, b) => b.t - a.t);
const bucket = (m, k) => m.get(k) || m.set(k, []).get(k);

function common(list, pick) {
  const count = new Map();
  for (const x of list) { const v = pick(x); if (v != null && v !== "") count.set(v, (count.get(v) || 0) + 1); }
  const top = [...count].sort((a, b) => b[1] - a[1])[0];
  return top && top[1] >= Math.ceil(list.length * 0.6) ? top[0] : null;
}

// every lesson the experiences support right now
function derive(experiences) {
  const failed = new Map(), good = new Map(), totals = new Map();
  for (const x of experiences) {
    if (x.archived || !isProduction(x) || !isVideo(x)) continue;
    const group = x.model + "|" + x.task;
    bucket(totals, group).push(x);
    if (x.outcome === "success") { bucket(good, group).push(x); continue; } // what the user accepted is not a failure, whatever a check said
    for (const f of new Set((x.failures || []).map((v) => v.category))) if (f !== "unspecified" && f !== "generation-failed") bucket(failed, group + "|" + f).push(x);
  }
  const out = [];
  for (const [key, list] of failed) {
    const [model, task, category] = key.split("|"), c = CATEGORIES[category], against = (good.get(model + "|" + task) || []).length;
    if (!c) continue;
    const confirmed = list.filter((x) => x.failures.some((f) => f.category === category && f.source === "user")).length;
    out.push({ id: idOf("avoid|" + key), kind: "avoid", model, modelVersion: list[0].modelVersion, task, category,
      observation: `${c.label} in ${list.length} ${task} shot${list.length > 1 ? "s" : ""} made with ${model}${against ? ` (${against} similar shot${against > 1 ? "s" : ""} succeeded)` : ""}.`,
      cause: c.cause, advice: c.advice, examples: newest(list).slice(0, 8).map((x) => x.id), count: list.length, against, confirmedByUser: confirmed,
      counterExamples: newest(good.get(model + "|" + task) || []).slice(0, 8).map((x) => x.id), level: forPattern({ n: list.length, against, byUser: confirmed }),
      confidence: share(list.length, against), evidence: evidence(list.length, against), t: newest(list)[0].t });
  }
  for (const [group, list] of good) {
    if (list.length < 2) continue;
    const [model, task] = group.split("|"), against = (totals.get(group) || []).filter((x) => x.outcome === "failed").length;
    const traits = [["length", common(list, (x) => x.params?.duration && x.params.duration + " s")], ["resolution", common(list, (x) => x.params?.resolution)],
      ["look", common(list, (x) => x.look)], ["camera", common(list, (x) => x.camera?.type || x.camera?.mode)],
      ["reference", common(list, (x) => (x.refs?.startFrame ? "start picture" : x.refs?.images ? "reference picture" : "text only"))],
      ["motion plan", common(list, (x) => x.motion?.mode || null)]].filter((t) => t[1]);
    out.push({ id: idOf("prefer|" + group), kind: "prefer", model, modelVersion: list[0].modelVersion, task, category: null,
      observation: `${model} succeeded in ${list.length} ${task} shot${list.length > 1 ? "s" : ""}${against ? ` and failed in ${against}` : ""}.`,
      cause: traits.length ? "Common to the successes: " + traits.map(([k, v]) => `${k} ${v}`).join(", ") + "." : "No setting stands out yet.",
      advice: null, examples: newest(list).slice(0, 8).map((x) => x.id), count: list.length, against, confirmedByUser: list.filter((x) => x.feedback).length,
      counterExamples: newest((totals.get(group) || []).filter((x) => x.outcome === "failed")).slice(0, 8).map((x) => x.id), level: forPattern({ n: list.length, against, byUser: list.filter((x) => x.feedback).length }),
      confidence: share(list.length, against), evidence: evidence(list.length, against), t: newest(list)[0].t });
  }
  return out.sort((a, b) => b.count - a.count || b.t - a.t);
}

const emptyBook = () => ({ version: 0, active: [], rejected: [], history: [] });

// the lessons as shown: what the evidence says now, joined with what the user decided
function list(experiences, book = emptyBook()) {
  const now = derive(experiences), seen = new Set(now.map((l) => l.id));
  const state = (id) => (book.active.some((r) => r.id === id) ? "verified" : book.rejected.includes(id) ? "rejected" : "pending");
  // an approved rule stays visible even when its examples were cleared
  const kept = book.active.filter((r) => !seen.has(r.id));
  return [...now, ...kept].map((l) => ({ ...l, status: state(l.id), canApprove: l.kind === "avoid" && !!l.advice && l.count >= MIN_APPROVE }));
}

function commit(book, action, lessonId, active, rejected) {
  const version = book.version + 1;
  const history = [...book.history, { version, t: Date.now(), action, lessonId, active, rejected }].slice(-KEEP_VERSIONS);
  return { version, active, rejected, history };
}
// action: approve | reject | reset
function decide(book, lesson, action) {
  const fail = (message, status) => { throw Object.assign(new Error(message), { status }); };
  if (!["approve", "reject", "reset"].includes(action)) fail("Unknown action.", 400);
  if (!lesson) fail("No such lesson.", 404);
  if (action === "approve" && (lesson.kind !== "avoid" || !lesson.advice)) fail("This is an observation, not a rule that can be added to prompts.", 409);
  if (action === "approve" && lesson.count < MIN_APPROVE) fail("One example is not enough: this lesson needs to be seen again first.", 409);
  const others = book.active.filter((r) => r.id !== lesson.id), rejected = book.rejected.filter((i) => i !== lesson.id);
  const { status, canApprove, ...rule } = lesson;
  return commit(book, action, lesson.id, action === "approve" ? [...others, { ...rule, approvedAt: Date.now() }] : others, action === "reject" ? [...rejected, lesson.id] : rejected);
}
// back to the rules as they were at an earlier version (itself a new version, so it can be undone too)
function rollback(book, version) {
  if (version === 0) return commit(book, "rollback to 0", null, [], []);
  const at = book.history.find((h) => h.version === version);
  if (!at) throw Object.assign(new Error("That version is no longer kept."), { status: 404 });
  return commit(book, "rollback to " + version, null, at.active, at.rejected);
}

// the approved lessons that fit this shot: same model, same kind of shot, most confident first, only a few
function retrieve(book, { model, task }, max = 3) {
  return (book?.active || []).filter((r) => r.kind === "avoid" && r.advice && r.model === model && r.task === task)
    .sort((a, b) => b.confidence - a.confidence || b.count - a.count).slice(0, max);
}

// past shots that worked, searched by words, model or kind of shot
function successes(experiences, { q, model, task, limit = 30 } = {}) {
  const terms = String(q || "").toLowerCase().split(/\s+/).filter(Boolean);
  return experiences.filter((x) => !x.archived && isProduction(x) && isVideo(x) && x.outcome === "success" && (!model || x.model === model) && (!task || x.task === task))
    .map((x) => ({ x, hits: terms.filter((t) => `${x.prompt} ${x.look || ""} ${x.model} ${x.task}`.toLowerCase().includes(t)).length }))
    .filter((v) => !terms.length || v.hits).sort((a, b) => b.hits - a.hits || b.x.t - a.x.t).slice(0, limit).map((v) => v.x);
}

module.exports = { derive, list, decide, rollback, retrieve, successes, emptyBook, SUPPORTED, MIN_APPROVE };
