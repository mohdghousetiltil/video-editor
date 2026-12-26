// CORE's intelligence reports: Nova discovers, CORE validates, CORE develops skills, every agent benefits.
//
// 1. Collect: every team agent may end its report to Nova with a FINDINGS block (what it learnt, with evidence and confidence).
//    Nova strips the block from what the owner sees, merges duplicates, keeps disagreements and the agents that could not answer,
//    and sends ONE report to CORE. No extra AI call: the findings travel inside the agents' own replies.
// 2. Study: in CORE's nightly study (the same one that writes lessons), one AI call judges the open findings with
//    agent/intelligence/VALIDATION.md and SKILL_DEVELOPMENT.md: validated, investigate, existing, rejected, or owner.
//    The code checks the AI: thin evidence is never validated, and anything about money, approvals or safety waits for the owner.
// 3. Develop: a validated finding becomes a lesson (measured like every lesson), a rule added to a skill, or a new skill.
//    New skills and rules start "being tested" and are measured on their agents' work: approved when they did not make it
//    worse, deprecated when they did. Every skill keeps the report it came from and a version.
const path = require("path");
const crypto = require("crypto");
const fs = require("fs");
const { persistentMap } = require("../store");

const CATEGORIES = ["model", "mistake", "enhancement", "prompt", "production", "cost", "research", "feedback", "skill"];
const OUTCOMES = ["validated", "investigate", "existing", "rejected", "owner"];
const STUDY_EST = 0.08; // a rough dollar guess for one study on CORE's stronger model, shown before the owner agrees
const MIN_TESTED = 12;  // attempts by a skill's agents after it before it is judged
const clean = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);
const SECRET = /(sk-[\w-]{10,}|api[-_]?key\s*[:=]\s*\S+|bearer\s+\S+|password\s*[:=]\s*\S+)/gi;
const safe = (v, n) => clean(v, n).replace(SECRET, "[hidden]");
const hash = (v) => crypto.createHash("sha1").update(String(v)).digest("hex").slice(0, 10);
const norm = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length > 3).sort().join(" ");
const kebab = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
// money, approvals, posting, safety and the constitution: never changed without the owner
const HIGH_IMPACT = /\b(credit|credits|price|prices|pricing|spend|spending|budget|cap|caps|limit|limits|approv\w*|refund|payment|post(ing)? (it|without)|auto-?post|safety|soul|constitution|governance|delete|password|key)\b/i;

/** The agent's report without its FINDINGS block, and the findings in it. A broken block is dropped, never shown to the owner. */
function parseFindings(text) {
  const s = String(text || ""), at = s.search(/\n?\s*FINDINGS\s*:/i);
  if (at < 0) return { text: s, findings: [] };
  const rest = s.slice(at), open = rest.indexOf("["), close = rest.lastIndexOf("]");
  let list = [];
  if (open >= 0 && close > open) { try { const j = JSON.parse(rest.slice(open, close + 1)); if (Array.isArray(j)) list = j; } catch { /* unreadable: no findings */ } }
  const findings = list.slice(0, 5).map((f) => ({
    category: CATEGORIES.includes(String(f && f.category).toLowerCase()) ? String(f.category).toLowerCase() : "enhancement",
    text: safe(f && (f.text || f.discovery), 300), evidence: safe(f && f.evidence, 300), context: safe(f && f.context, 200),
    confidence: ["low", "medium", "high"].includes(String(f && f.confidence).toLowerCase()) ? String(f.confidence).toLowerCase() : "low",
    model: clean(f && f.model, 80) || null, skill: kebab(f && f.skill) || null,
  })).filter((f) => f.text.length >= 12);
  return { text: s.slice(0, at).trimEnd(), findings };
}

/** The line added to every team agent's instructions. */
const ASK = 'If this job taught you something reusable (a model\'s strength or weakness for a kind of shot, a mistake and its cause, a better prompt or workflow, a cheaper way, a research fact, the owner\'s feedback, or a skill the team is missing), end your report with one line: FINDINGS: [{"category":"model|mistake|enhancement|prompt|production|cost|research|feedback|skill","text":"what you found, one sentence","evidence":"what you actually saw or measured","confidence":"low|medium|high","model":"model id or empty","skill":"skill it affects or suggests, or empty"}]. ' +
  "At most three, only real ones, with evidence you really collected; if nothing new, write no FINDINGS line. Nova sends them to CORE; the owner never sees this line.";

const STUDY = "You are CORE, the governing intelligence of VD0, a video app. Below are findings that VD0's agents reported to you, with how often each was reported and the measurements you hold. " +
  "Judge each one as a researcher: understand it, check what is already known, look for the real cause (model limit, prompt, reference picture or pipeline) and other explanations, then decide. " +
  'Reply with ONLY JSON: {"decisions":[{"finding":number,"outcome":"validated|investigate|existing|rejected|owner","why":"short reason","cause":"model|prompt|reference|pipeline|other","action":{"kind":"lesson|rule|skill|none","agent":"the agent it applies to","task":"task or empty","model":"model id or empty","when":"situation, short","do":"one concrete sentence","skill":"existing skill name for a rule, or a new kebab-case name","description":"one line, for a new skill","agents":["agents that use it"],"rules":["two to five concrete rules"]}}]}';

function createReports({ dir, ask = null, learning = null, rules = "", skillNames = () => [], models = () => null, now = Date.now } = {}) {
  const reports = persistentMap(path.join(dir, "core-reports.json"), { max: 400 });
  const findings = persistentMap(path.join(dir, "core-findings.json"), { max: 1500 });
  const skills = persistentMap(path.join(dir, "core-skills.json"), { max: 200 });
  const meta = persistentMap(path.join(dir, "core-reports-meta.json"), { max: 20 });
  const all = (m) => [...m.values()];
  const guide = () => { if (rules) return rules; try { const d = path.join(__dirname, "..", "..", "agent", "intelligence"); return ["VALIDATION.md", "SKILL_DEVELOPMENT.md"].map((f) => fs.readFileSync(path.join(d, f), "utf8")).join("\n\n"); } catch { return ""; } };

  /** Nova's consolidated report: the findings each consulted agent returned, merged. Returns the report id, or null when nothing was found. */
  function collect({ by = "core", task = "", consulted = [], unavailable = [], found = [] } = {}) {
    const list = found.filter((f) => f && f.text);
    if (!list.length) return null;
    const id = "cr" + hash(by + task + now() + Math.random()), ids = [], merged = new Map();
    for (const f of list) { // the same finding from two agents is one finding with both agents; different confidences are kept as a disagreement
      const k = norm(f.text), m = merged.get(k);
      if (m) { if (!m.agents.includes(f.agent)) m.agents.push(f.agent); if (m.confidence !== f.confidence) m.disagree = true; if (f.evidence && !m.evidence.includes(f.evidence)) m.evidence = clean(m.evidence + " | " + f.evidence, 500); }
      else merged.set(k, { ...f, agents: [f.agent || by], disagree: false });
    }
    for (const [k, f] of merged) {
      const fid = "cf" + hash(k), old = findings.get(fid);
      if (old) { // seen before: counted on the first one, never filed twice; a closed finding seen again is looked at again
        const reopen = old.outcome === "investigate" || (old.outcome === "rejected" && !old.reopened);
        findings.set(fid, { ...old, seen: old.seen + 1, reports: [...old.reports, id].slice(-20), agents: [...new Set([...old.agents, ...f.agents])], evidence: clean([old.evidence, f.evidence].filter(Boolean).join(" | "), 600),
          ...(reopen ? { status: "open", reopened: old.outcome === "rejected" ? true : old.reopened } : {}) });
      } else findings.set(fid, { id: fid, at: now(), category: f.category, text: f.text, evidence: f.evidence || "", context: f.context || clean(task, 200), confidence: f.confidence, model: f.model, skill: f.skill,
        agents: f.agents, disagree: f.disagree, seen: 1, reports: [id], status: "open", outcome: null });
      ids.push(fid);
    }
    reports.set(id, { id, at: now(), by, task: clean(task, 200), consulted: [...new Set(consulted)], unavailable: [...new Set(unavailable)], findings: ids, status: "sent" });
    return id;
  }
  /** An urgent finding straight from one agent, without waiting for Nova's next report. */
  const submit = (agent, f) => collect({ by: agent, task: f.context || "", consulted: [agent], found: [{ ...f, agent }] });

  const open = () => all(findings).filter((f) => f.status === "open");
  const rate = (agents, from, to) => { // the failure rate of these agents' work between two times
    const xs = (learning && learning.events ? learning.events() : []).filter((e) => e.t >= from && e.t < to && agents.includes(e.agent));
    return { n: xs.length, failed: xs.filter((e) => !e.ok).length, rate: xs.length ? +(xs.filter((e) => !e.ok).length / xs.length).toFixed(3) : null };
  };

  /** Turn one validated decision into knowledge. Returns what was made. */
  function develop(f, d, reportIds) {
    const a = d.action || {}, kind = String(a.kind || "none");
    if (kind === "lesson" && learning && learning.adopt && clean(a.do, 300)) {
      const id = learning.adopt({ agent: a.agent || f.agents[0], task: a.task, model: a.model || f.model, when: a.when, do: a.do, why: clean(d.why, 200), from: f.id });
      return id ? { kind: "lesson", id } : null;
    }
    const rulesIn = (Array.isArray(a.rules) ? a.rules : [a.do]).map((r) => safe(r, 220)).filter((r) => r.length > 8).slice(0, 5);
    if (!rulesIn.length || !["rule", "skill"].includes(kind)) return null;
    const known = new Set(skillNames()), name = kebab(a.skill) || kebab(f.skill) || kebab(f.text.split(" ").slice(0, 3).join(" "));
    const agents = [...new Set((Array.isArray(a.agents) && a.agents.length ? a.agents : [a.agent || f.agents[0]]).map((x) => clean(x, 30).toLowerCase()).filter(Boolean))];
    const extendsFile = known.has(name) && !skills.get(name);
    const old = skills.get(name);
    const next = old
      ? { ...old, rules: [...new Set([...old.rules, ...rulesIn])].slice(-8), agents: [...new Set([...old.agents, ...agents])], version: old.version + 1, status: "testing", from: [...new Set([...old.from, f.id, ...reportIds])].slice(-20), updated: now(), tested: now(), before: rate([...new Set([...old.agents, ...agents])], 0, now() + 1), why: clean(d.why, 200) }
      : { name, extends: extendsFile, description: clean(a.description, 160) || clean(f.text, 160), agents, triggers: [...new Set(norm(f.text + " " + (a.when || "")).split(" "))].slice(0, 10), rules: rulesIn,
        version: 1, status: "testing", from: [f.id, ...reportIds], created: now(), updated: now(), tested: now(), before: rate(agents, 0, now() + 1), why: clean(d.why, 200) };
    skills.set(name, next);
    return { kind: next.extends ? "rule" : "skill", name, version: next.version };
  }

  /** CORE's study of the open findings: one AI call, guarded by the code. Returns { judged, made, cost }. */
  async function study({ maxCost = null } = {}) {
    const list = open().sort((a, b) => b.seen - a.seen || a.at - b.at).slice(0, 15);
    if (!list.length) return { judged: 0, made: [], cost: 0 };
    if (!ask) return { judged: 0, made: [], cost: 0, skipped: "no AI to study with" };
    if (maxCost != null && maxCost <= 0) return { judged: 0, made: [], cost: 0, skipped: "no money for the study" };
    let perf = ""; try { perf = Object.entries(models() || {}).filter(([, p]) => p.judged >= 3).slice(0, 12).map(([m, p]) => `${m}: ${p.judged} judged, ${Math.round((p.successRate || 0) * 100)}% good`).join("; "); } catch { perf = ""; }
    const lessons = learning && learning.lessons ? learning.lessons().filter((l) => l.status === "active").slice(0, 30).map((l) => `- ${l.agent}: ${l.when ? l.when + ": " : ""}${l.do}`).join("\n") : "";
    const text = list.map((f, i) => `FINDING ${i + 1} [${f.category}] from ${f.agents.join(", ")}, reported ${f.seen} time${f.seen > 1 ? "s" : ""}, confidence ${f.confidence}${f.disagree ? " (the agents disagreed on how sure it is)" : ""}${f.model ? ", model " + f.model : ""}: ${f.text}\nEvidence: ${f.evidence || "none given"}\nContext: ${f.context || "none"}`).join("\n\n");
    let r; try {
      r = await ask({ messages: [{ role: "system", content: STUDY + "\n\n" + guide() }, { role: "user", content: `SKILLS ALREADY HELD: ${skillNames().concat(all(skills).filter((s) => s.status !== "deprecated").map((s) => s.name)).join(", ")}\n\n${lessons ? "ACTIVE LESSONS:\n" + lessons + "\n\n" : ""}${perf ? "MODELS MEASURED IN THIS APP: " + perf + "\n\n" : ""}${text}` }] });
    } catch (e) { console.error("core reports study:", e.message); return { judged: 0, made: [], cost: 0, error: e.message }; }
    let j = null; try { const t = String(r.text); j = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)); } catch { /* unreadable: the findings stay open */ }
    const made = []; let judged = 0;
    for (const d of (j && Array.isArray(j.decisions) ? j.decisions : [])) {
      const f = list[Number(d.finding) - 1]; if (!f || f.status !== "open") continue;
      let outcome = OUTCOMES.includes(d.outcome) ? d.outcome : "investigate";
      const strong = !!f.evidence && (f.confidence === "high" || f.seen >= 2 || f.agents.length >= 2);
      if (outcome === "validated" && !strong) outcome = "investigate"; // thin evidence is never validated
      if (outcome === "validated" && HIGH_IMPACT.test(`${f.text} ${(d.action && (d.action.do || (d.action.rules || []).join(" "))) || ""}`)) outcome = "owner";
      const result = outcome === "validated" ? develop(f, d, f.reports) : null;
      findings.set(f.id, { ...f, status: outcome === "investigate" ? "open-later" : "closed", outcome, why: clean(d.why, 240), cause: clean(d.cause, 20) || null, result, decided: now(),
        proposal: outcome === "owner" ? d.action || null : null });
      if (result) made.push(result);
      judged++;
    }
    // an "investigate" finding is looked at again only when it is reported again (collect() reopens it)
    for (const f of all(findings)) if (f.status === "open-later") findings.set(f.id, { ...f, status: "waiting" });
    for (const rp of all(reports)) if (rp.status === "sent" && rp.findings.every((id) => (findings.get(id) || {}).status !== "open")) reports.set(rp.id, { ...rp, status: "studied" });
    meta.set("studied", { t: now() });
    return { judged, made, cost: Number(r.cost) || 0 };
  }

  /** Measure the skills being tested: approved when their agents' work did not get worse, deprecated when it did. */
  function prove() {
    const changes = [];
    for (const s of all(skills).filter((x) => x.status === "testing")) {
      const after = rate(s.agents, s.tested + 1, now() + 1), before = s.before || { rate: null };
      const next = { ...s, after };
      if (after.n >= MIN_TESTED) {
        if (before.rate == null || after.rate <= before.rate + 0.02) { next.status = "approved"; next.approved = now(); changes.push({ name: s.name, to: "approved" }); }
        else if (after.rate > before.rate + 0.15) { next.status = "deprecated"; next.ended = now(); next.endWhy = "made its agents' work worse"; changes.push({ name: s.name, to: "deprecated" }); }
      }
      skills.set(s.name, next);
    }
    return changes;
  }

  /** The owner's yes or no to a finding marked owner (only from the owner's own message). */
  function decide(id, yes) {
    const f = findings.get(String(id)); if (!f || f.outcome !== "owner") throw Object.assign(new Error("No finding waiting for the owner with that id."), { status: 404 });
    const result = yes ? develop(f, { action: f.proposal || {}, why: "the owner approved it" }, f.reports) : null;
    findings.set(f.id, { ...f, outcome: yes ? "validated" : "rejected", why: yes ? "the owner approved it" : "the owner said no", result, decided: now(), byOwner: true });
    return result || { kind: "none" };
  }

  /** Skills for the mind: the ones being tested and the approved ones (deprecated ones are no longer used). */
  const forMind = () => all(skills).filter((s) => s.status !== "deprecated").map((s) => ({ name: s.name, extends: !!s.extends, description: s.description + (s.status === "testing" ? " (being tested)" : ""),
    agents: s.agents, tasks: [], triggers: s.triggers || [], always: false, primary: [], rules: s.rules, guidance: [], status: s.status, version: s.version, developed: true }));

  /** Join the nightly study: plan() counts the open findings, nightly() studies them after the lessons and measures the skills. */
  function wrap(l) {
    if (!l || l._reports) return l;
    const plan = l.plan, nightly = l.nightly;
    if (plan) l.plan = async (...a) => { const p = await plan(...a), n = open().length; return n ? { ...p, groups: p.groups + 1, est: +(p.est + STUDY_EST).toFixed(3), reports: n } : { ...p, reports: 0 }; };
    if (nightly) l.nightly = async (opts = {}) => {
      const r = await nightly(opts);
      if (r.skipped === "learnt today" && !opts.force) return r;
      const left = opts.maxCost != null ? Math.max(0, Number(opts.maxCost) - (r.cost || 0)) : null;
      const s = await study({ maxCost: left }), skillChanges = prove();
      return { ...r, cost: +((r.cost || 0) + (s.cost || 0)).toFixed(4), reports: s, skillChanges };
    };
    l._reports = true;
    return l;
  }

  function summary() {
    const fs_ = all(findings), ss = all(skills), by = (o) => fs_.filter((f) => f.outcome === o).length;
    return { reports: all(reports).length, findings: fs_.length, open: fs_.filter((f) => ["open", "waiting"].includes(f.status)).length, validated: by("validated"), existing: by("existing"), rejected: by("rejected"), owner: fs_.filter((f) => f.outcome === "owner" && !f.byOwner).length,
      skills: { testing: ss.filter((s) => s.status === "testing").length, approved: ss.filter((s) => s.status === "approved").length, deprecated: ss.filter((s) => s.status === "deprecated").length },
      latest: all(reports).sort((a, b) => b.at - a.at).slice(0, 3).map((r) => ({ at: r.at, by: r.by, consulted: r.consulted, unavailable: r.unavailable, status: r.status,
        findings: r.findings.map((id) => findings.get(id)).filter(Boolean).map((f) => ({ id: f.id, agents: f.agents, category: f.category, text: f.text, outcome: f.outcome, result: f.result })) })) };
  }
  /** For Nova: the findings and what CORE made of them, newest first. */
  const list = ({ outcome = "" } = {}) => all(findings).filter((f) => !outcome || f.outcome === outcome || (outcome === "open" && !f.outcome)).sort((a, b) => (b.decided || b.at) - (a.decided || a.at)).slice(0, 20)
    .map((f) => ({ id: f.id, category: f.category, from: f.agents, finding: f.text, evidence: f.evidence, seen: f.seen, outcome: f.outcome || "not studied yet", why: f.why || null, made: f.result || null, waiting_for_owner: f.outcome === "owner" && !f.byOwner ? f.proposal : undefined }));

  return { collect, submit, study, prove, decide, wrap, summary, list, forMind, skills: () => all(skills), findings: () => all(findings), reports: () => all(reports),
    flush: () => { reports.flush(); findings.flush(); skills.flush(); meta.flush(); } };
}

module.exports = { createReports, parseFindings, ASK, CATEGORIES, HIGH_IMPACT };
