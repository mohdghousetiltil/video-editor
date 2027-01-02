// CORE's knowledge network: what VD0 knows, where it learnt it, how far CORE trusts it, and what has improved because of it.
// Built only from real records: the agents' lessons and the mistakes behind them (agent-learning), the findings the team reported to Nova
// and what CORE decided (reports), and the skills (shipped SKILL.md files and the ones CORE developed). Nothing here is made up or sampled.
"use strict";

// the skill registry's domains (agent/SKILLS.md "## Registry"); the VD0 craft skills are filed under the domain they serve
const DOMAINS = [
  { id: "intelligence", name: "Intelligence", short: "Intelligence" },
  { id: "creative", name: "Creative production", short: "Creative" },
  { id: "marketing", name: "Content and marketing", short: "Marketing" },
  { id: "commercial", name: "Commercial", short: "Commercial" },
  { id: "execution", name: "Execution", short: "Execution" },
  { id: "quality", name: "Quality and personalisation", short: "Quality" },
];
const CRAFT = {
  "ugc-ad-shots": "commercial", "ugc-ad-script": "commercial", "short-story-script": "creative", "explainer-videos": "creative", "map-documentary": "creative",
  "3d-scenes": "creative", "life-videos": "creative", effects: "creative", "voice-and-music": "creative", "video-prompting": "creative", "character-identity": "creative",
  "face-swap": "creative", "film-money": "execution", "video-review": "quality", publishing: "marketing", "phone-format": "marketing", "channel-growth": "marketing",
};
// when no skill matches: the agent's own field, then the kind of finding
const AGENT_DOMAIN = { core: "intelligence", nova: "intelligence", researcher: "intelligence", writer: "creative", video: "creative", effects: "creative", "ugc-shots": "commercial",
  director: "commercial", orchestrator: "execution", reviewer: "quality" };
const CATEGORY_DOMAIN = { model: "execution", cost: "execution", production: "execution", enhancement: "execution", prompt: "creative", research: "intelligence", skill: "intelligence",
  feedback: "quality", mistake: "quality" };

const words = (t) => String(t || "").toLowerCase().match(/[a-z0-9-]+/g) || [];
const clip = (t, n) => { const s = String(t || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, s.lastIndexOf(" ", n - 1) > n * 0.6 ? s.lastIndexOf(" ", n - 1) : n - 1) + "…" : s; };
const agentId = (a) => { const s = String(a || "").toLowerCase(); return s === "core" ? "nova" : s; }; // the chat agent's id is "core"; it is Nova
// The team, as the agents strip shows it: these are the only agents on the map. Lessons and stats are filed by the kind of work
// ("writer", "video", "effects", "ugc-shots"), which are jobs, not agents: each job belongs to the agent that does it.
const TEAM = ["nova", "orchestrator", "director", "writer", "researcher", "reviewer"];
const JOB_OWNER = { writer: "writer", video: "director", effects: "director", "ugc-shots": "director", "3d": "director", film: "director", review: "reviewer", research: "researcher" };
const JOB_NAME = { writer: "Script writing", video: "Video", effects: "Effects", "ugc-shots": "UGC clips", "3d": "3D", film: "Film", review: "Review", research: "Research" };
const ownerOf = (a) => { const id = agentId(a); return TEAM.includes(id) ? id : JOB_OWNER[id] || null; };

/** The domain of each skill: the registry's lines, then the craft map. */
function domainsOf(registryText) {
  const of = { ...CRAFT };
  for (const line of String(registryText || "").split(/\r?\n/)) {
    const m = /^-\s*([^:]+):\s*(.+)$/.exec(line.trim()); if (!m) continue;
    const d = DOMAINS.find((x) => x.name.toLowerCase() === m[1].trim().toLowerCase()); if (!d) continue;
    for (const s of m[2].split(",")) { const n = s.trim(); if (n) of[n] = d.id; }
  }
  return of;
}

/** The skill a piece of knowledge is about: the skill it names, its task, and the skill's trigger words in its text. null when nothing really matches. */
function bestSkill(item, skills) {
  const w = new Set(words(item.text)), task = String(item.task || "").toLowerCase(); let best = null, bs = 0;
  for (const s of skills) {
    let sc = 0;
    if (item.skill && item.skill === s.name) sc += 10;
    if (task && (s.tasks || []).some((x) => task === x || task.includes(x))) sc += 2;
    sc += (s.triggers || []).filter((x) => w.has(String(x).toLowerCase())).length;
    if (!sc) continue;
    if ((s.agents || []).includes(item.agent)) sc += 0.5; // a tie goes to the agent's own skill
    if (sc > bs) { bs = sc; best = s; }
  }
  return bs >= 1 ? best : null;
}

function lessonStatus(l) { return l.status !== "active" ? "dropped" : l.proven ? "validated" : "testing"; }
function findingStatus(f) { return { validated: "validated", existing: "known", rejected: "rejected", owner: "owner" }[f.outcome] || "open"; }

/**
 * @param {object} o
 * @param {Array} o.skills   every skill (core-mind allSkills: shipped and developed)
 * @param {string} o.registry the SKILLS.md text (for the domains)
 * @param {Array} o.lessons  agent-learning lessons
 * @param {Array} o.events   agent-learning events (the mistakes behind the lessons)
 * @param {Array} o.findings reports' findings
 * @param {Array} o.devSkills skills CORE developed from reports (with status)
 * @param {Array} o.agents   agent-learning stats().agents
 * @param {Array} o.governed agents under the constitution (nova, director, orchestrator)
 * @param {object} o.taste    the owner's taste (core-learn knowledge(): what they said, what was learnt, how sure, what it changed)
 * @param {Array} o.quality  graded check findings (agent-learning quality(): detected, confirmed, verified, rejected)
 * @param {Array} o.strategic Nova's advice and how it turned out (nova-memory items())
 * @param {object} o.performance what performs on the owner's channel (performance summarize(): from History's posted videos)
 * @param {object} o.advice   Nova's advice against real results (nova-memory score())
 */
function buildNetwork({ skills = [], registry = "", lessons = [], events = [], findings = [], devSkills = [], agents = [], governed = [], taste = null, quality = [], strategic = [], performance = null, advice = null, now = Date.now() } = {}) {
  const nodes = new Map(), edges = [], seen = new Set();
  const node = (n) => { if (!nodes.has(n.id)) nodes.set(n.id, n); return nodes.get(n.id); };
  const edge = (a, b, kind) => { const k = a + ">" + b + ">" + kind; if (a === b || seen.has(k)) return; seen.add(k); edges.push({ a, b, kind }); };
  const domOf = domainsOf(registry), evById = new Map(events.map((e) => [e.id, e]));
  const stat = new Map(); // each agent's week, summed over the jobs it does
  for (const a of agents) { const o = ownerOf(a.agent), w = a.week; if (!o || !w || !w.attempts) continue; const s = stat.get(o) || { week: { attempts: 0, ok: 0 } };
    s.week.attempts += w.attempts; s.week.ok += (w.success || 0) * w.attempts / 100; s.week.success = Math.round((s.week.ok / s.week.attempts) * 100); stat.set(o, s); }

  node({ id: "core", type: "core", label: "CORE" });
  DOMAINS.forEach((d) => node({ id: "d:" + d.id, type: "domain", label: d.short, name: d.name, items: 0, validated: 0, open: 0, skills: [] }));
  const agentNode = (a) => { const id = ownerOf(a); if (!id) return null; const wk = (stat.get(id) || {}).week; const n = node({ id: "a:" + id, type: "agent", agent: id, items: 0, week: wk ? { attempts: wk.attempts, success: wk.success } : null }); edge("core", n.id, "governs"); return n; };
  for (const a of TEAM) agentNode(a); // the whole team is always on the map, busy or not
  void governed;

  const skillNode = (s, domain) => {
    const dev = devSkills.find((x) => x.name === s.name);
    const n = node({ id: "s:" + s.name, type: "skill", label: s.name.replace(/-/g, " "), name: s.name, description: s.description || "", agents: s.agents || [], domain,
      status: dev ? dev.status : "shipped", version: dev ? dev.version : null, developed: !!dev, items: 0 });
    edge(n.id, "d:" + domain, "in"); const dn = nodes.get("d:" + domain); if (dn && !dn.skills.includes(s.name)) dn.skills.push(s.name);
    if (dev) edge("core", n.id, dev.status === "deprecated" ? "dropped" : "improved");
    return n;
  };
  const place = (item, agent, category) => { // the skill and domain a piece of knowledge belongs to
    const s = bestSkill(item, skills), domain = (s && domOf[s.name]) || AGENT_DOMAIN[agentId(agent)] || CATEGORY_DOMAIN[category] || "intelligence";
    return { s, domain };
  };
  const activity = [];

  for (const l of lessons) {
    const status = lessonStatus(l), text = `${l.when ? l.when + ": " : ""}${l.do}`, a = agentNode(l.agent);
    const { s, domain } = place({ text: text + " " + (l.why || ""), task: l.task, agent: l.agent }, l.agent, l.type);
    const k = node({ id: "k:" + l.id, type: "knowledge", source: "lesson", label: clip(l.do, 34), text, why: l.why || "", status, domain, skill: s ? s.name : null, agent: ownerOf(l.agent), job: JOB_NAME[agentId(l.agent)] || null,
      contributors: [ownerOf(l.agent) || "nova", ...(l.by === "owner" ? ["owner"] : l.by === "core-report" ? ["core"] : [])], model: l.model || null, task: l.task || null,
      created: l.created || 0, before: l.before || null, after: l.after || null, endWhy: l.endWhy || null, evidence: [] });
    if (a) { edge(a.id, k.id, "learnt"); a.items++; }
    edge(k.id, "d:" + domain, "in");
    if (s) { const sn = skillNode(s, domOf[s.name] || domain); sn.items++; edge(k.id, sn.id, "informs"); }
    for (const id of (l.evidence || []).slice(0, 3)) { const e = evById.get(id); const en = node({ id: "e:" + id, type: "evidence", label: "Mistake", text: e ? clip(e.what || e.task || "a recorded mistake", 160) : "a recorded mistake", task: e && e.task, model: e && e.model, at: e ? e.t : null });
      edge(en.id, k.id, "evidence"); k.evidence.push(en.text); }
    k.evidenceTotal = (l.evidence || []).length;
    activity.push({ at: l.created || 0, kind: "lesson", node: k.id, text: (l.by === "owner" ? "You taught " : "CORE learnt a lesson for ") + agentName(ownerOf(l.agent) || "nova") + (JOB_NAME[agentId(l.agent)] ? " (" + JOB_NAME[agentId(l.agent)] + ")" : "") + ": " + clip(text, 110) });
    if (l.proven && l.after) activity.push({ at: l.provenAt || l.after.at || l.created || 0, kind: "validated", node: k.id, text: "CORE validated a lesson: " + clip(l.do, 90) });
    if (status === "dropped") activity.push({ at: l.ended || l.created || 0, kind: "dropped", node: k.id, text: "A lesson was dropped" + (l.endWhy ? " (" + clip(l.endWhy, 60) + ")" : "") + ": " + clip(l.do, 80) });
  }
  for (const f of findings) {
    const status = findingStatus(f), ags = [...new Set((f.agents || []).map((a) => ownerOf(a) || agentId(a)))];
    const { s, domain } = place({ text: f.text + " " + (f.context || ""), skill: f.skill, agent: ags[0] }, ags[0], f.category);
    const k = node({ id: "k:" + f.id, type: "knowledge", source: "finding", label: clip(f.text, 34), text: f.text, why: f.why || "", status, domain, skill: s ? s.name : null, category: f.category,
      contributors: ags, seen: f.seen || 1, confidence: f.confidence || null, disagree: !!f.disagree, created: f.at || 0, decided: f.decided || null, made: f.result || null, evidence: [] });
    for (const a of ags) { const an = agentNode(a); if (an) { edge(an.id, k.id, "reported"); an.items++; } }
    edge(k.id, "d:" + domain, "in");
    if (s) { const sn = skillNode(s, domOf[s.name] || domain); sn.items++; edge(k.id, sn.id, "informs"); }
    String(f.evidence || "").split(" | ").map((x) => x.trim()).filter(Boolean).slice(0, 3).forEach((t, i) => { const en = node({ id: "e:" + f.id + ":" + i, type: "evidence", label: "Evidence", text: clip(t, 160) }); edge(en.id, k.id, "evidence"); k.evidence.push(en.text); });
    activity.push({ at: f.at || 0, kind: "finding", node: k.id, text: (ags.length > 1 ? ags.map(agentName).join(" and ") + " found the same thing" : agentName(ags[0] || "nova") + " reported a finding") + ": " + clip(f.text, 100) });
    if (f.decided) activity.push({ at: f.decided, kind: status === "rejected" ? "rejected" : status === "validated" || status === "known" ? "validated" : "finding", node: k.id,
      text: { validated: "CORE validated a finding", known: "CORE found it already knew this", rejected: "CORE rejected a finding after checking it", owner: "CORE asked you to decide on a finding", open: "CORE wants more evidence on a finding" }[status] + ": " + clip(f.text, 90) });
  }
  // the owner's taste: personalisation, from their brain file and the choices and changes behind each learnt line
  const skillByName = (n) => skills.find((x) => x.name === n) || null;
  const CONF = { "very high": "validated", high: "validated", medium: "testing", low: "open" };
  if (taste) for (const t of [...(taste.said || []), ...(taste.learnt || [])]) {
    const said = t.source === "said", s = skillByName("user-personalisation");
    const k = node({ id: "k:t:" + (said ? "s" : "l") + ":" + String(t.key || t.text).replace(/[^a-z0-9+|-]+/gi, "-").slice(0, 60), type: "knowledge", source: "taste", label: clip(t.text, 34), text: t.text,
      why: said ? "The owner said so." : `Learnt from their ${t.source === "changes" ? "change requests" : t.source === "results" ? "results" : t.source === "chats" ? "messages" : "approvals and stops"}${t.count ? " (" + t.count + " times)" : ""}.`,
      status: CONF[t.confidence] || "testing", domain: "quality", skill: s ? s.name : null, confidence: t.confidence, contributors: ["owner"], created: t.at || 0, note: t.note || null,
      impact: said ? null : { uses: t.uses || 0, agents: (t.agents || []).map((a) => ownerOf(a) || a), approvedAfter: (t.after || {}).approved || 0, stoppedAfter: (t.after || {}).stopped || 0 }, evidence: [] });
    edge(k.id, "d:quality", "in");
    if (s) { const sn = skillNode(s, "quality"); sn.items++; edge(k.id, sn.id, "informs"); }
    for (const a of (t.agents || [])) { const an = agentNode(a); if (an) edge(k.id, an.id, "shared"); }
    if (!said && t.at) activity.push({ at: t.at, kind: "lesson", node: k.id, text: "CORE learnt the owner's taste: " + clip(t.text, 110) });
  }
  // what the checks found, graded: a warning is not knowledge until it is confirmed
  const QSTATUS = { detected: "open", confirmed: "testing", verified: "validated", rejected: "rejected" };
  for (const q of quality) {
    const s = skillByName("quality-evaluation");
    const k = node({ id: "k:q:" + q.id, type: "knowledge", source: "quality", label: q.name, text: q.name + ": " + q.do, why: `${q.status}: found ${q.found} times in ${q.videos} video${q.videos === 1 ? "" : "s"}` +
      (q.confirmed ? `, the owner agreed ${q.confirmed} times` : "") + (q.rejected ? `, said it was not a problem ${q.rejected} times` : "") + ".", status: QSTATUS[q.status] || "open", grade: q.status, domain: "quality",
      skill: s ? s.name : null, confidence: q.confidence, contributors: [...new Set(q.agents.map((a) => ownerOf(a) || a)), ...(q.confirmed ? ["owner"] : [])], created: q.first || 0, impact: q.impact, evidence: [] });
    edge(k.id, "d:quality", "in");
    if (s) { const sn = skillNode(s, "quality"); sn.items++; edge(k.id, sn.id, "informs"); }
    for (const a of q.agents) { const an = agentNode(a); if (an) { edge(an.id, k.id, q.lessons.length ? "learnt" : "reported"); an.items++; } }
    for (const id of q.lessons) if (nodes.has("k:" + id)) edge("k:" + id, k.id, "evidence");
    (q.evidence || []).slice(0, 3).forEach((id, i) => { const e = evById.get(id); const en = node({ id: "e:" + id, type: "evidence", label: "Found", text: clip(e ? e.what : q.examples[i] || "", 160), task: e && e.task, at: e ? e.t : null }); edge(en.id, k.id, "evidence"); k.evidence.push(en.text); });
    activity.push({ at: q.last || 0, kind: q.status === "verified" ? "validated" : q.status === "rejected" ? "rejected" : "finding", node: k.id,
      text: { detected: "A check found", confirmed: "Confirmed problem", verified: "Fixed for good", rejected: "Not a real problem" }[q.status] + ": " + q.name.toLowerCase() });
  }
  // Nova's advice and what happened to it: her strategic memory
  for (const x of strategic.filter((i) => i && ["recommendation", "pattern", "opportunity"].includes(i.kind)).slice(-40)) {
    const s = skillByName("strategic-reasoning");
    const k = node({ id: "k:n:" + x.id, type: "knowledge", source: "nova", label: clip(x.text, 34), text: x.text, why: x.objective || "", status: { worked: "validated", failed: "rejected" }[x.status] || "open",
      domain: "intelligence", skill: s ? s.name : null, confidence: x.confidence, contributors: ["nova"], created: x.at || 0, evidence: [] });
    edge(k.id, "d:intelligence", "in");
    if (s) { const sn = skillNode(s, "intelligence"); sn.items++; edge(k.id, sn.id, "informs"); }
    const an = agentNode("nova"); if (an) { edge(an.id, k.id, "reported"); an.items++; }
    activity.push({ at: x.at || 0, kind: "finding", node: k.id, text: "Nova advised: " + clip(x.text, 100) });
  }
  // what performs on the owner's channel, from their real YouTube numbers: performance intelligence
  const PSTATUS = { high: "validated", medium: "testing", low: "open" };
  for (const f of (performance && performance.findings) || []) {
    const s = skillByName("social-platform-intelligence");
    const k = node({ id: "k:p:" + f.id, type: "knowledge", source: "performance", label: clip(f.label, 34), text: f.text, why: f.advice, status: PSTATUS[f.confidence] || "open", domain: "marketing",
      skill: s ? s.name : null, confidence: f.confidence, contributors: ["researcher"], created: now, impact: { videos: f.n, others: f.others, effect: f.effect, agree: f.agree }, evidence: [] });
    edge(k.id, "d:marketing", "in");
    if (s) { const sn = skillNode(s, "marketing"); sn.items++; edge(k.id, sn.id, "informs"); }
    const an = agentNode("researcher"); if (an) { edge(an.id, k.id, "reported"); an.items++; }
    (f.evidence || []).forEach((t, i) => { const en = node({ id: "e:" + f.id + ":" + i, type: "evidence", label: "Video", text: clip(t, 160) }); edge(en.id, k.id, "evidence"); k.evidence.push(en.text); });
    if (f.confidence !== "low") activity.push({ at: now - 1, kind: f.confidence === "high" ? "validated" : "finding", node: k.id, text: "Channel results: " + clip(f.text, 110) });
  }
  // how Nova's predictions have done against real numbers: one node in Intelligence, once any advice has been judged
  if (advice && (advice.judged || advice.settled)) {
    const s = skillByName("strategic-reasoning"), judged = advice.judged || 0, rate = judged ? Math.round((advice.performed / judged) * 100) : advice.hit_rate;
    const k = node({ id: "k:n:accuracy", type: "knowledge", source: "nova", label: "Nova's advice record", status: rate != null && rate >= 50 ? "validated" : "open", domain: "intelligence", skill: s ? s.name : null,
      text: judged ? `Of ${judged} recommendation${judged === 1 ? "" : "s"} judged by real numbers, ${advice.performed} did better than the usual video (${rate}%).` + (advice.sure ? ` When she was sure, ${advice.sure_and_right} of ${advice.sure} did.` : "")
        : `${advice.worked} of ${advice.settled} recommendations worked out (${advice.hit_rate}%); none judged by real numbers yet.`,
      why: "Her predictions against what actually happened.", contributors: ["nova"], created: now, evidence: [] });
    edge(k.id, "d:intelligence", "in"); if (s) { const sn = skillNode(s, "intelligence"); sn.items++; edge(k.id, sn.id, "informs"); }
    const an = agentNode("nova"); if (an) edge(an.id, k.id, "reported");
  }
  for (const d of devSkills) { // skills CORE developed, even before any knowledge links to them
    const s = skills.find((x) => x.name === d.name) || { name: d.name, description: d.description, agents: d.agents };
    const domain = domOf[d.name] || AGENT_DOMAIN[(d.agents || [])[0]] || "intelligence"; skillNode(s, domain);
    activity.push({ at: d.created || d.updated || 0, kind: "skill", node: "s:" + d.name, text: (d.extends ? "CORE added rules to the " : "CORE made a new skill, ") + d.name.replace(/-/g, " ") + (d.extends ? " skill" : "") + " (being tested)" });
    if (d.approved) activity.push({ at: d.approved, kind: "validated", node: "s:" + d.name, text: "The " + d.name.replace(/-/g, " ") + " skill was approved: its agents' work did not get worse" });
    if (d.ended) activity.push({ at: d.ended, kind: "dropped", node: "s:" + d.name, text: "The " + d.name.replace(/-/g, " ") + " skill was dropped: " + (d.endWhy || "it did not help") });
  }
  for (const n of nodes.values()) if (n.type === "knowledge") { const d = nodes.get("d:" + n.domain); d.items++; if (["validated", "known"].includes(n.status)) d.validated++; if (["testing", "open", "owner"].includes(n.status)) d.open++; }
  for (const d of DOMAINS) { const n = nodes.get("d:" + d.id); n.gap = n.items === 0 ? "no evidence yet" : n.validated === 0 ? "nothing validated yet" : null; edge("d:" + d.id, "core", n.items ? "feeds" : "gap"); }

  const ks = [...nodes.values()].filter((n) => n.type === "knowledge");
  const counts = {
    knowledge: ks.length,
    validated: ks.filter((k) => ["validated", "known"].includes(k.status)).length,
    awaiting: ks.filter((k) => ["testing", "open", "owner"].includes(k.status)).length,
    improved: devSkills.filter((d) => d.status !== "deprecated").length,
    skills: skills.length, agents: [...nodes.values()].filter((n) => n.type === "agent").length,
    gaps: DOMAINS.filter((d) => nodes.get("d:" + d.id).items === 0).length,
    corroborated: ks.filter((k) => (k.contributors || []).filter((c) => c !== "owner" && c !== "core").length > 1).length,
  };
  return { nodes: [...nodes.values()], edges, counts, activity: activity.filter((x) => x.at).sort((a, b) => b.at - a.at).slice(0, 30), domains: DOMAINS, at: now };
}

const NAMES = { nova: "Nova", core: "Nova", writer: "Writer", video: "Video", effects: "Effects", "ugc-shots": "UGC clips", director: "Director", orchestrator: "Orchestrator", researcher: "Researcher", reviewer: "Reviewer", owner: "You" };
function agentName(a) { const s = String(a || ""); return NAMES[s] || s.replace(/[-_]/g, " ").replace(/^./, (c) => c.toUpperCase()); }

module.exports = { buildNetwork, bestSkill, domainsOf, DOMAINS, agentName, TEAM, ownerOf };
