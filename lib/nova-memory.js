// Nova's memory in four layers (docs/NOVA_UPGRADE.md section 4). Nothing is loaded wholesale: for each message only what it is about.
//   user        the brain (lib/core-brain.js): rules and how the owner works always; facts only when the message touches them
//   project     lib/core-projects.js, unchanged (server.js already picks the projects a message is about)
//   operational what happened lately: agent-learning events (mistakes, fixes) that match the message
//   strategic   new here: Nova's recommendations, their outcomes, open questions (data/agent/memory/strategic.json)
// Nova may keep context in any layer; a rule for every agent still goes to CORE as a finding (CORE validates, Nova proposes).
// No AI call and no cost.
const fs = require("fs");
const path = require("path");

const STOP = new Set("a an and are as at be but by can do for from has have how i if in is it its me my no not of on or our so that the their them then there these this to up was we what when which who why will with you your just like make made get want need".split(" "));
const words = (t) => [...new Set((String(t || "").toLowerCase().match(/[a-z0-9]+/g) || []).filter((w) => w.length > 2 && !STOP.has(w)))];
const overlap = (a, b) => { const B = new Set(words(b)); return words(a).filter((w) => B.has(w)).length; };
const clip = (t, n) => { const s = String(t || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const id = () => "r" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const DAY = 86400000;
const KINDS = ["recommendation", "opportunity", "pattern", "question"];
const GOOD = ["approve", "post", "finished"], BAD = ["stop", "failed"];

function createNovaMemory(DATA, { brain = null, learning = null, now = () => Date.now(), budget = 6000 } = {}) {
  const file = path.join(DATA, "agent", "memory", "strategic.json");
  const read = () => { try { const j = JSON.parse(fs.readFileSync(file, "utf8")); return Array.isArray(j.items) ? j : { items: [], events: [] }; } catch { return { items: [], events: [] }; } };
  const write = (j) => { fs.mkdirSync(path.dirname(file), { recursive: true }); j.items = j.items.slice(-300); j.events = (j.events || []).slice(-500); fs.writeFileSync(file + ".tmp", JSON.stringify(j)); fs.renameSync(file + ".tmp", file); };
  const event = (j, type, data) => { (j.events = j.events || []).push({ type, at: now(), ...data }); };

  /** Strategic memory: something Nova advised (or noticed, or could not answer), to be judged later by what actually happened. */
  function note({ kind = "recommendation", text, objective = "", alternatives = [], agents = [], confidence = "medium", project = null } = {}) {
    const t = clip(text, 400); if (t.length < 8) return { ok: false, reason: "too short to be useful" };
    const j = read(), k = KINDS.includes(kind) ? kind : "recommendation";
    const same = j.items.find((x) => x.status === "open" && x.kind === k && overlap(x.text, t) >= Math.max(4, words(t).length * 0.7));
    if (same) { same.seen = (same.seen || 1) + 1; same.at = now(); write(j); return { ok: true, id: same.id, repeated: true }; }
    const item = { id: id(), kind: k, text: t, objective: clip(objective, 200), alternatives: (alternatives || []).slice(0, 4).map((a) => clip(a, 160)),
      agents: (agents || []).slice(0, 6).map(String), confidence: ["low", "medium", "high"].includes(confidence) ? confidence : "medium", project: project ? String(project).slice(0, 60) : null,
      at: now(), status: "open", outcomes: [] };
    j.items.push(item); event(j, "nova." + k, { id: item.id }); write(j);
    return { ok: true, id: item.id };
  }

  /** An outcome (a core-learn signal: approve, stop, post, finished, failed) joins the open recommendation it most likely came from:
   *  one made in the last 2 days that shares at least two words with it, or, failing that, the only one made in the last 6 hours. */
  function outcome(sig) {
    if (!sig || ![...GOOD, ...BAD].includes(sig.kind)) return null;
    const j = read(), t = now(), text = [sig.what, sig.style, sig.model, sig.detail].filter(Boolean).join(" ");
    const open = j.items.filter((x) => x.kind === "recommendation" && x.status === "open" && t - x.at < 2 * DAY);
    let hit = open.map((x) => ({ x, s: overlap(x.text + " " + x.objective, text) })).filter((o) => o.s >= 2).sort((a, b) => b.s - a.s || b.x.at - a.x.at)[0]?.x;
    if (!hit) { const recent = open.filter((x) => t - x.at < 6 * 3600000); if (recent.length === 1) hit = recent[0]; }
    if (!hit) return null;
    const good = GOOD.includes(sig.kind);
    hit.outcomes.push({ kind: sig.kind, at: t, good });
    if (sig.kind !== "approve") hit.status = good ? "worked" : "failed"; // an approval is a start; a post, a finished or failed video settles it
    event(j, "nova.outcome", { id: hit.id, kind: sig.kind, good }); write(j);
    return hit.id;
  }

  /** A posted video's real numbers settle the advice it came from (lib/intelligence/performance.js): advice made in the two weeks
   *  before it was posted that shares at least two words with its title, hook or format, or failing that the only advice in the
   *  6 hours before. good: it did better than the owner's usual video. Performance outranks the earlier "it was posted". */
  function judge({ text, at, good, score, video } = {}) {
    const j = read(), t = Number(at) || now();
    const pool = j.items.filter((x) => x.kind === "recommendation" && x.at <= t && t - x.at < 14 * DAY && !(x.performance && x.performance.video === video));
    let hit = pool.map((x) => ({ x, s: overlap(x.text + " " + x.objective, text) })).filter((o) => o.s >= 2).sort((a, b) => b.s - a.s || b.x.at - a.x.at)[0]?.x;
    if (!hit) { const recent = pool.filter((x) => t - x.at < 6 * 3600000); if (recent.length === 1) hit = recent[0]; }
    if (!hit) return null;
    hit.performance = { video: video || null, good: !!good, score: Number(score) || 0, at: now() };
    hit.outcomes.push({ kind: good ? "performed" : "underperformed", at: now(), good: !!good });
    hit.status = good ? "worked" : "failed";
    event(j, "nova.performance", { id: hit.id, good: !!good }); write(j);
    return hit.id;
  }

  /** How Nova's advice has done: settled recommendations and the share that worked. */
  function score() {
    const it = read().items.filter((x) => x.kind === "recommendation"), done = it.filter((x) => x.status === "worked" || x.status === "failed");
    return { recommendations: it.length, settled: done.length, worked: done.filter((x) => x.status === "worked").length,
      hit_rate: done.length ? Math.round((done.filter((x) => x.status === "worked").length / done.length) * 100) : null,
      open: it.filter((x) => x.status === "open").length,
      // her predictions against real numbers: the advice a posted video's performance settled, and how sure she said she was
      judged: it.filter((x) => x.performance).length, performed: it.filter((x) => x.performance && x.performance.good).length,
      sure_and_right: it.filter((x) => x.performance && x.confidence === "high" && x.performance.good).length, sure: it.filter((x) => x.performance && x.confidence === "high").length };
  }

  // ---- retrieval: what goes into the prompt for one message ----
  function userLayer(msg) {
    if (!brain) return "";
    const all = brain.list(), keep = [], rest = [];
    for (const f of all) (f.section === "rules" || f.section === "attitude" ? keep : rest).push(f);
    const ranked = rest.length <= 12 ? rest : rest.map((f) => ({ f, s: overlap(f.text, msg) })).filter((o) => o.s > 0).sort((a, b) => b.s - a.s).slice(0, 10).map((o) => o.f);
    const names = { about: "About the owner", attitude: "How they like to work", works: "What works", avoid: "What to avoid", rules: "Rules" };
    const lines = [];
    for (const k of ["rules", "attitude", "about", "works", "avoid"]) { const xs = [...keep, ...ranked].filter((f) => f.section === k); if (xs.length) lines.push(names[k] + ":", ...xs.map((f) => "- " + f.text)); }
    let log = []; try { const m = String(brain.text()).split(/^## Log\s*$/m)[1] || ""; log = m.split(/\r?\n/).map((l) => l.replace(/^\s*-\s+/, "").trim()).filter(Boolean).slice(-4); } catch {}
    if (log.length) lines.push("What you did lately:", ...log.map((l) => "- " + l));
    const hidden = all.length - keep.length - ranked.length;
    return lines.length ? "USER MEMORY (what you know about the owner; follow the Rules, do not ask for any of this again" + (hidden > 0 ? `; ${hidden} other facts are stored and not about this message` : "") + "):\n" + lines.join("\n") : "";
  }
  function operationalLayer(msg) {
    if (!learning || typeof learning.events !== "function") return "";
    let evs = []; try { evs = learning.events() || []; } catch { return ""; }
    const t = now(), recent = evs.filter((e) => e && e.agent !== "server" && t - (e.t || 0) < 14 * DAY && e.what);
    const hits = recent.map((e) => ({ e, s: overlap(e.what + " " + (e.task || "") + " " + (e.agent || ""), msg) })).filter((o) => o.s >= 2).sort((a, b) => b.s - a.s || b.e.t - a.e.t).slice(0, 3);
    if (!hits.length) return "";
    return "WHAT HAPPENED LATELY (records, not guesses):\n" + hits.map(({ e }) => `- ${new Date(e.t).toISOString().slice(0, 10)} ${e.ok === false ? "mistake" : "done"} in ${e.agent}${e.task ? " (" + clip(e.task, 40) + ")" : ""}: ${clip(e.what, 160)}${e.fix ? " Fixed: " + clip(e.fix, 100) : ""}`).join("\n");
  }
  function strategicLayer(msg) {
    const it = read().items, t = now();
    const ranked = it.map((x) => ({ x, s: overlap(x.text + " " + x.objective, msg) + (x.status === "open" && t - x.at < 7 * DAY ? 0.5 : 0) })).filter((o) => o.s >= 1.5).sort((a, b) => b.s - a.s || b.x.at - a.x.at).slice(0, 3);
    if (!ranked.length) return "";
    const st = { open: "no outcome yet", worked: "it worked", failed: "it did not work" };
    return "YOUR EARLIER ADVICE ON THIS (use it; say so if you change your mind):\n" + ranked.map(({ x }) => `- ${new Date(x.at).toISOString().slice(0, 10)} ${x.kind}: ${x.text} (${st[x.status] || x.status}${x.confidence ? ", you were " + x.confidence + " confidence" : ""})`).join("\n");
  }
  /** Memory for one message, in a fixed order, cut to the budget (about 1,500 tokens). */
  function contextText(msg) {
    const parts = [userLayer(msg), operationalLayer(msg), strategicLayer(msg)].filter(Boolean);
    let out = "";
    for (const p of parts) { if (out.length + p.length + 1 > budget) { out += (out ? "\n" : "") + p.slice(0, Math.max(0, budget - out.length - 1)); break; } out += (out ? "\n" : "") + p; }
    return out;
  }

  return { file, note, outcome, judge, score, contextText, userLayer, operationalLayer, strategicLayer, items: () => read().items, events: () => read().events || [] };
}

module.exports = { createNovaMemory, words, overlap };
