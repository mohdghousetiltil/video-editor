// Quality intelligence: what the checks find becomes graded knowledge, kept in the agent-learning store (its events and
// lessons), never in a store of its own. No AI call and no cost.
//
// A finding is one problem a check (the clip check, the final check, the story check) or the owner saw in one video. Findings
// of the same kind (rushed, product looks wrong, lip sync...) are read together, and each kind has a status:
//   detected   an automated check saw it, in one video only: a warning, not yet knowledge
//   confirmed  the owner agreed (asked for a fix, asked for a remake) or the checks saw it again in another video
//   verified   a lesson was learnt from it and later videos came out without it
//   rejected   the owner said it is not a problem more often than they agreed: never taught
// Confidence follows who said so: the owner confirming is high, two videos of automated findings medium, one video low.
// A confirmed kind becomes a lesson for every agent it concerns (a rushed shot is the writer's and the Director's as much as
// the video model's), and the lesson is measured like any other (agent-learning prove()): one that changes nothing retires.
// Newer evidence wins: a kind the owner rejects after it was taught has its lessons retired at once.
const clean = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);

// the kinds, in order: the first that matches a finding is its kind. agents: who is told; do: the lesson they get
const CATEGORIES = [
  { id: "duplicate-dialogue", name: "Duplicate dialogue", re: /\b(duplicate|repeated|repeats?|said twice|same line|same words)\b/, agents: ["writer", "director"],
    do: "Every line says something new: never repeat a line or the same words in two shots." },
  { id: "rushed", name: "Rushed storytelling", re: /\b(rushed|too fast|longer than the shot|cut off|hurried|crammed)\b/, agents: ["writer", "director", "ugc-shots"],
    do: "Give each moment time: one action per shot and a line that fits the shot at a natural pace; split it or give the shot more seconds." },
  { id: "character", name: "Inconsistent characters", re: /\b(face|faces|character|identity|different person|looks different|person changed|hair changed|hair)\b/, kinds: ["face"], agents: ["ugc-shots", "video", "director"],
    do: "Keep the same person in every shot: the same face, hair and clothes as the approved picture." },
  { id: "product", name: "Incorrect product appearance", re: /\b(label|packaging|logo|bottle|pack|product looks|wrong product|small print|brand name)\b/, kinds: ["label"], agents: ["ugc-shots", "director"],
    do: "Show the product exactly as in its photo: the same shape, colours, label and words, never redrawn." },
  { id: "continuity", name: "Missing continuity", re: /\b(continuity|jumps?|outfit|room changed|changed between|previous shot|shot before)\b/, agents: ["director", "ugc-shots"],
    do: "Each shot carries on from the one before: the same place, light, clothes and where things are." },
  { id: "transitions", name: "Poor transitions", re: /\b(transition|abrupt|jarring|hard cut|cut is)\b/, agents: ["director"],
    do: "Plan how each shot hands over to the next: end a shot on a moment the next one picks up." },
  { id: "audio", name: "Audio and lip sync", re: /\b(lip|sync|lip-?sync|mouth|voice|audio|words|mumbl|silent|sound|captions?)\b/, kinds: ["words"], agents: ["ugc-shots"],
    do: "The spoken words match the line exactly and the mouth moves with them; clear, steady sound." },
  { id: "failed-shot", name: "Failed or incomplete shots", re: /\b(frozen|black|still|incomplete|not shown|never shown|did not show|didn'?t show|no foam|no water|missing|hands?|only turned)\b/, kinds: ["action", "motion", "hands"], agents: ["ugc-shots", "video"],
    do: "Show the whole action the line describes, with natural moving hands and no frozen or black frames." },
  { id: "storytelling", name: "Weak story", re: /\b(hook|no problem|slogan|story|call to action|cta)\b/, agents: ["writer"],
    do: "Open on the problem with a spoken hook, show the product solving it, end on a call to action." },
];
const byId = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));

/** The kind of a finding, from its check's own kind (the clip check's words/hands/face/label/action/motion) or its words. */
function categorize(text, kind) {
  const t = String(text || "").toLowerCase().replace(/"[^"]*"|(^|\s)'[^']*'(?=[\s.,;:]|$)/g, " "); // quoted lines are what was said, not the problem
  for (const c of CATEGORIES) if (c.re.test(t)) return c.id;
  if (kind) for (const c of CATEGORIES) if ((c.kinds || []).includes(kind)) return c.id;
  return null;
}
// the clip check writes "hands: what it saw; label: ..."; each part is one finding
const parts = (what) => String(what || "").split(/;\s*/).map((p) => { const m = /^([a-z]+):\s*(.+)$/.exec(p.trim()); return m ? { kind: m[1], text: m[2] } : { kind: null, text: p.trim() }; }).filter((p) => p.text);

/** The events that are check findings, one per problem: [{ cat, event, auto, owner, rejected }]. */
function findingsOf(events = []) {
  const out = [];
  for (const e of events) {
    if (!e || e.agent === "server" || e.agent === "core") continue;
    const auto = e.by === "qc" || (!e.by && e.ok === false && ["ugc-shots", "video", "writer"].includes(e.agent));
    const owner = e.by === "owner" && e.ok === false;
    if (!auto && !owner) continue;
    if (e.qc && byId[e.qc]) { out.push({ cat: e.qc, event: e, auto: auto && !owner, owner: owner || e.verdict === "confirmed", rejected: e.verdict === "rejected" }); continue; }
    if (e.ok !== false) continue;
    const seen = new Set();
    for (const p of parts(String(e.what || "").replace(/^The owner asked for shot \d+ \([^)]*\) to be remade:\s*/i, ""))) {
      const cat = categorize(p.text, p.kind); if (!cat || seen.has(cat)) continue; seen.add(cat);
      out.push({ cat, event: e, auto: !owner, owner: owner || e.verdict === "confirmed", rejected: e.verdict === "rejected" });
    }
  }
  return out;
}

/** Every kind of problem with its status, confidence, evidence and what it changed. lessons: agent-learning's book. */
function summarize({ events = [], lessons = [], now = Date.now() } = {}) {
  const fs = findingsOf(events), out = [];
  for (const c of CATEGORIES) {
    const mine = fs.filter((f) => f.cat === c.id); if (!mine.length) continue;
    const confirmed = mine.filter((f) => f.owner && !f.rejected).length, rejected = mine.filter((f) => f.rejected).length;
    const autoJobs = new Set(mine.filter((f) => f.auto && !f.rejected).map((f) => f.event.job || f.event.id)).size;
    const taught = lessons.filter((l) => l.by === "qc" && l.qc === c.id);
    const since = taught.length ? Math.min(...taught.map((l) => l.created || now)) : null;
    const after = since ? mine.filter((f) => f.event.t > since && !f.rejected) : [];
    const jobsAfter = since ? new Set(events.filter((e) => e.t > since && e.job && c.agents.includes(e.agent)).map((e) => e.job)) : new Set();
    const badJobsAfter = new Set(after.map((f) => f.event.job || f.event.id));
    const cleanAfter = [...jobsAfter].filter((j) => !badJobsAfter.has(j)).length;
    let status, confidence;
    if (rejected && rejected >= confirmed) { status = "rejected"; confidence = "low"; }
    else if (taught.length && (taught.some((l) => l.proven) || (cleanAfter >= 2 && badJobsAfter.size === 0))) { status = "verified"; confidence = confirmed ? "high" : "medium"; }
    else if (confirmed) { status = "confirmed"; confidence = "high"; }
    else if (autoJobs >= 2) { status = "confirmed"; confidence = "medium"; }
    else { status = "detected"; confidence = "low"; }
    const ownerApproved = since ? events.filter((e) => e.t > since && e.by === "owner" && e.ok !== false && c.agents.includes(e.agent)).length : 0;
    out.push({ id: c.id, name: c.name, status, confidence, do: c.do, agents: c.agents, found: mine.length, automated: mine.filter((f) => f.auto).length, confirmed, rejected, videos: new Set(mine.map((f) => f.event.job || f.event.id)).size,
      first: Math.min(...mine.map((f) => f.event.t)), last: Math.max(...mine.map((f) => f.event.t)), evidence: mine.slice(-3).map((f) => f.event.id), examples: mine.slice(-3).map((f) => clean(f.event.what, 160)),
      impact: since ? { learnt: since, agents: [...new Set(taught.filter((l) => l.status === "active").map((l) => l.agent))], used: taught.reduce((n, l) => n + (l.uses || 0), 0), reappeared: after.length, cleanVideos: cleanAfter, approvedAfter: ownerApproved } : null,
      lessons: taught.map((l) => l.id) });
  }
  return out;
}

module.exports = { CATEGORIES, categorize, findingsOf, summarize };
