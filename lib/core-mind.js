// CORE, the one mind of the app (Nova is its voice in the chat). agent/soul.md says who it is; agent/skills/<name>/SKILL.md hold how it does each kind of work.
// Its learning loop (lib/intelligence/agent-learning.js) is its memory. wrap() joins the two, so every brief any part of it
// gets (the chat, a team agent, the UGC shots, the video models) carries the right skills and then the lessons learnt.
// No AI call and no cost: skills are picked by agent, task and the words of the request.
const fs = require("fs");
const path = require("path");

const words = (t) => String(t || "").toLowerCase().match(/[a-z0-9-]+/g) || [];
const list = (v) => String(v || "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);

/** One SKILL.md: frontmatter (name, description, agents, tasks, triggers) and its Rules and Guidance sections. */
function parseSkill(text, fallback = "") {
  const m = String(text || "").replace(/^\uFEFF/, "").match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  const head = {}, body = m ? m[2] : String(text || "");
  if (m) for (const line of m[1].split(/\r?\n/)) { const kv = line.match(/^([a-z_]+)\s*:\s*(.*)$/i); if (kv) head[kv[1].toLowerCase()] = kv[2].trim(); }
  const sections = {}; let at = "intro";
  for (const line of body.split(/\r?\n/)) {
    const h = line.match(/^##\s+(.+?)\s*$/); if (h) { at = h[1].toLowerCase(); continue; }
    (sections[at] = sections[at] || []).push(line);
  }
  const bullets = (k) => (sections[k] || []).map((l) => l.trim()).filter((l) => /^[-*]\s+/.test(l)).map((l) => l.replace(/^[-*]\s+/, ""));
  return { name: head.name || fallback, description: head.description || "", agents: list(head.agents), tasks: list(head.tasks), triggers: list(head.triggers),
    always: /^(true|yes)$/i.test(head.always || ""), primary: list(head.primary), rules: bullets("rules"), guidance: bullets("guidance") };
}

/** What CORE has measured about one model in this app (from Intelligence's records), as one short line; nothing until it has judged enough shots. */
function modelLine(model, perf, { min = 3 } = {}) {
  const p = perf && model ? perf[model] : null;
  if (!p || !(p.judged >= min)) return "";
  const bits = [`${p.judged} judged shots here, ${Math.round((p.successRate || 0) * 100)}% good`];
  if (p.motion && p.motion.problems) bits.push(`${p.motion.problems} with weak or unnatural motion`);
  if (p.consistency && p.consistency.problems) bits.push(`${p.consistency.problems} where a face, outfit or place changed`);
  const tip = p.consistency && p.consistency.problems >= 2 ? " Keep faces, clothes and the place exactly as in the references." : p.motion && p.motion.problems >= 2 ? " Ask for one clear, visible movement." : "";
  return `WHAT CORE KNOWS ABOUT THIS MODEL (${String(model).split("/").pop()}): ${bits.join("; ")}.${tip}`;
}

function createMind({ dir = path.join(__dirname, "..", "agent"), now = Date.now, ttl = 60000, models = () => null, developed = () => [] } = {}) {
  let cache = null, at = 0;
  const load = () => {
    if (cache && now() - at < ttl) return cache;
    let soul = "", skills = [];
    const read = (...names) => { for (const n of names) { try { return fs.readFileSync(path.join(dir, n), "utf8").trim(); } catch { /* next name */ } } return ""; };
    soul = read("SOUL.md", "soul.md");
    const governance = read("AGENTS.md"), registry = read("SKILLS.md"), roles = {};
    try { for (const d of fs.readdirSync(path.join(dir, "agents"), { withFileTypes: true })) if (d.isDirectory()) roles[d.name] = read(path.join("agents", d.name, "AGENT.md")); } catch { /* no agent files */ }
    // one version for the whole constitution, so a reply can say which rules it was made under
    let version = "none"; try { const h = require("crypto").createHash("sha1"); const walk = (p) => { for (const d of fs.readdirSync(p, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) { const f = path.join(p, d.name); if (d.isDirectory()) walk(f); else if (/\.md$/i.test(d.name)) h.update(d.name + fs.readFileSync(f)); } }; walk(dir); version = h.digest("hex").slice(0, 8); } catch { version = "none"; }
    try {
      for (const d of fs.readdirSync(path.join(dir, "skills"), { withFileTypes: true })) {
        if (!d.isDirectory()) continue;
        try { const s = parseSkill(fs.readFileSync(path.join(dir, "skills", d.name, "SKILL.md"), "utf8"), d.name); if (s.agents.length && (s.rules.length || s.guidance.length)) skills.push(s); }
        catch { /* a folder without a SKILL.md is skipped */ }
      }
    } catch { skills = []; }
    // the playbooks beside the soul (AGENTS.md, LEARNING.md, RESEARCH.md, QUALITY.md) load the same way as skills
    try {
      for (const f of fs.readdirSync(dir)) {
        if (!/\.md$/i.test(f) || /^(soul|agents|skills)\.md$/i.test(f)) continue; // the constitution itself is not a skill
        try { const s = parseSkill(fs.readFileSync(path.join(dir, f), "utf8"), f.replace(/\.md$/i, "").toLowerCase()); if (s.agents.length && (s.rules.length || s.guidance.length)) skills.push(s); } catch { /* unreadable: skipped */ }
      }
    } catch { /* no folder */ }
    skills.sort((a, b) => a.name.localeCompare(b.name));
    cache = { soul, skills, governance, registry, roles, version }; at = now();
    return cache;
  };

  /** The skills that ship with the app, plus the ones CORE developed from reports: a rule for a shipped skill joins that skill's rules. */
  function allSkills() {
    const base = load().skills; let extra = []; try { extra = developed() || []; } catch { extra = []; }
    if (!extra.length) return base;
    const out = base.map((s) => { const add = extra.filter((x) => x.extends && x.name === s.name); return add.length ? { ...s, agents: [...new Set([...s.agents, ...add.flatMap((x) => x.agents)])], rules: [...s.rules, ...add.flatMap((x) => x.rules)] } : s; });
    for (const x of extra) if (!x.extends && !base.some((s) => s.name === x.name) && x.agents.length && x.rules.length) out.push(x);
    return out;
  }

  /** The skills for one job, best first. mode "rules" gives only the short rules (for a video model's prompt). */
  function pick({ agent = "", task = "", text = "" } = {}, { max = 3 } = {}) {
    const a = String(agent).toLowerCase(), t = String(task || "").toLowerCase(), w = new Set(words(text));
    const hits = [];
    for (const s of allSkills()) {
      if (!s.agents.includes(a)) continue;
      if (s.tasks.length && t && !s.tasks.some((x) => t === x || t.includes(x))) continue;
      const score = s.triggers.filter((x) => w.has(x)).length;
      if (text && s.triggers.length && !score && !s.always && !(s.tasks.length && t)) continue; // a chat message has to be about it
      hits.push({ s, score: score + (s.tasks.length && t ? (s.tasks.includes(t) ? 3 : 1) : 0) + (!text && s.primary.includes(a) ? 3 : 0) }); // with no request words, an agent's main skill comes first
    }
    return hits.sort((x, y) => y.score - x.score || x.s.name.localeCompare(y.s.name)).slice(0, max).map((x) => x.s);
  }
  function skillsFor(q = {}, { mode = "full", max, cap } = {}) {
    const rules = mode === "rules", got = pick(q, { max: max || (rules ? 2 : 3) });
    if (!got.length) return "";
    const text = rules
      ? "HOW TO DO IT WELL: " + got.flatMap((s) => s.rules).join(" ")
      : "CORE SKILLS (how to do this well):\n" + got.map((s) => `[${s.name}] ${s.description}\n` + [...s.rules, ...s.guidance].map((l) => "- " + l).join("\n")).join("\n");
    const limit = cap || (rules ? 600 : 2600);
    return text.length > limit ? text.slice(0, text.lastIndexOf(" ", limit - 1) > 0 ? text.lastIndexOf(" ", limit - 1) : limit).trim() : text;
  }
  const join = (...parts) => parts.filter(Boolean).join("\n");

  /** Give Intelligence's briefs Core's skills too. The same object comes back, so every place that holds it gets them. */
  function wrap(learning) {
    if (!learning || learning._mind) return learning;
    const brief = learning.brief, briefFor = learning.briefFor, requestLine = learning.requestLine;
    // brief(): the UGC shots, whose text goes into a video prompt, so only the short rules
    const known = (q) => { try { return modelLine(q.model, models()); } catch { return ""; } };
    if (brief) learning.brief = (q = {}) => join(skillsFor(q, { mode: "rules" }), known(q), brief(q));
    // briefFor(): agents that think in words (Core's chat, the ad writer)
    if (briefFor) learning.briefFor = async (q = {}) => join(skillsFor(q), known(q), await briefFor(q));
    // requestLine(): one line added to a video model's request, kept short
    if (requestLine) learning.requestLine = async (q = {}) => { const s = skillsFor(q, { mode: "rules", max: 1, cap: 300 }).replace(/^HOW TO DO IT WELL: /, ""); const k = known(q).replace(/^WHAT CORE KNOWS ABOUT THIS MODEL \([^)]*\): [^.]*\.\s*/, ""); const l = await requestLine(q); return [s, k, l].filter(Boolean).join(" "); };
    learning._mind = true;
    return learning;
  }

  /** The shared constitution every agent works under: SOUL.md, AGENTS.md, SKILLS.md, then its own AGENT.md (Nova is the chat agent, id "core"). */
  const ROLE = { core: "nova", nova: "nova", director: "director", orchestrator: "orchestrator" };
  function constitution(agent = "") {
    const c = load(), role = c.roles[ROLE[String(agent).toLowerCase()] || String(agent).toLowerCase()] || "";
    return [c.soul, c.governance, c.registry, role].filter(Boolean).join("\n\n");
  }

  /** What the CORE page and Nova can show about the mind. */
  const summary = () => { const { soul } = load(), skills = allSkills(); let measured = 0; try { measured = Object.values(models() || {}).filter((p) => p.judged >= 3).length; } catch { /* no records */ } return { soul: !!soul, version: load().version, governed: ["nova", ...Object.keys(load().roles).filter((r) => r !== "nova")], models_known: measured, skills: skills.map((s) => ({ name: s.name, description: s.description, agents: s.agents, rules: s.rules.length, guidance: s.guidance.length })) }; };

  return { constitution, version: () => load().version, soul: () => load().soul, skills: allSkills, shipped: () => load().skills.map((s) => s.name), pick, skillsFor, wrap, summary, reload: () => { cache = null; } };
}

module.exports = { createMind, parseSkill, modelLine };
