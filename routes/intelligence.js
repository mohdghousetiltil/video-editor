// HTTP for the Intelligence page and the per-shot feedback. Everything here reads or writes the local memory only,
// except POST judge: the owner's confirmed, paid request to the AI judge. Nothing here starts a generation.
const outcomes = require("../lib/outcomes");
const registry = require("../lib/intelligence/model-capabilities");
const router = require("../lib/intelligence/model-router");
const { buildNetwork } = require("../lib/intelligence/network");

module.exports = function intelligenceRoutes({ routerLog = null, learning = null, mind = null, reports = null, intel, judge, send, readBody, liveModels, isGuest, taste = null, strategic = null, performance = null, advice = null }) {
  return async (req, res, url) => {
    if (!url.pathname.startsWith("/api/intel/")) return false;
    const done = (code, body) => { send(res, code, body); return true; };
    const q = url.searchParams, p = url.pathname.slice("/api/intel/".length);
    try {
      if (req.method === "GET" && p === "summary") return done(200, intel.summary());
      // CORE in one line: its soul, its skills, what it has learnt and how many models it has measured (lib/core-mind.js)
      if (req.method === "GET" && p === "mind") { const m = mind ? mind.summary() : { soul: false, skills: [], models_known: 0 }; let lessons = 0; try { lessons = learning ? ((learning.stats().lessons || {}).active || 0) : 0; } catch { lessons = 0; } let rep = null; try { rep = reports && !isGuest() ? reports.summary() : null; } catch { rep = null; } return done(200, { ...m, lessons, reports: rep }); }
      // the Intelligence agent's lessons for every agent (lib/intelligence/agent-learning.js); the owner's only
      // what pressing the brain would do: the repeated mistakes waiting to be studied and the rough price (reading it spends nothing)
      if (learning && req.method === "GET" && p === "learn") return isGuest() ? done(403, { error: "Only the owner can do this.", guest: true }) : done(200, await learning.plan());
      // CORE's knowledge network: agents, the knowledge they brought, the domains it belongs to, how far CORE trusts it and the skills it became (lib/intelligence/network.js)
      if (req.method === "GET" && p === "network") {
        if (isGuest()) return done(403, { error: "Only the owner can see what the app has learnt.", guest: true });
        let registry = ""; try { registry = require("fs").readFileSync(require("path").join(__dirname, "..", "agent", "SKILLS.md"), "utf8"); } catch { registry = ""; }
        const safe = (f, d) => { try { return f() || d; } catch { return d; } };
        return done(200, buildNetwork({ skills: safe(() => mind && mind.skills(), []), registry, lessons: safe(() => learning && learning.lessons(), []), events: safe(() => learning && learning.events(), []),
          findings: safe(() => reports && reports.findings(), []), devSkills: safe(() => reports && reports.skills(), []), agents: safe(() => learning && learning.stats().agents, []),
          governed: safe(() => mind && mind.summary().governed, ["nova", "director", "orchestrator"]),
          taste: safe(() => taste && taste(), null), quality: safe(() => learning && learning.quality(), []), strategic: safe(() => strategic && strategic(), []),
          performance: safe(() => performance && performance(), null), advice: safe(() => advice && advice(), null) }));
      }
      if (learning && req.method === "GET" && ["agents", "morning", "learning"].includes(p)) {
        if (isGuest()) return done(403, { error: "Only the owner can see what the app has learnt.", guest: true });
        if (p === "morning") return done(200, learning.morning());
        if (p === "learning") { const s = learning.stats(); return done(200, { ...s, since: Number.isFinite(s.since) ? s.since : null }); }
        return done(200, { version: learning.version(), lessons: learning.lessons().sort((a, b) => b.created - a.created).slice(0, 200), bugs: learning.bugs(), history: learning.history().map(({ n, at, why }) => ({ n, at, why })).reverse() });
      }
      if (req.method === "GET" && p === "lessons") { const b = intel.rules(); return done(200, { lessons: intel.lessons(), version: b.version, history: b.history.map(({ version, t, action, lessonId, active }) => ({ version, t, action, lessonId, rules: active.length })).reverse() }); }
      if (req.method === "GET" && p === "experiences") return done(200, { items: intel.experiences({ outcome: q.get("outcome") || undefined, model: q.get("model") || undefined, task: q.get("task") || undefined, kind: q.get("kind") === "all" ? undefined : q.get("kind") || "shots", limit: Number(q.get("limit")) || 100 }) });
      if (req.method === "GET" && p === "successes") return done(200, { items: intel.successes({ q: q.get("q"), model: q.get("model") || undefined, task: q.get("task") || undefined }) });
      if (req.method === "GET" && p === "models") return done(200, { models: registry.registry(await liveModels()) });
      // Model Intelligence: every model's price, starting tier and measured quality kept apart, and the router's shadow picks
      if (req.method === "GET" && p === "router") {
        if (isGuest()) return done(403, { error: "Only the owner can see this.", guest: true });
        const perf = intel.performance ? intel.performance() : {}, models = router.registry(await liveModels(), perf), picks = routerLog ? routerLog.list() : [];
        const sum = (k) => +picks.reduce((t, x) => t + (Number(x[k]) || 0), 0).toFixed(2);
        return done(200, { models, active: models.filter((m) => m.status === "active").length, measured: models.filter((m) => m.quality != null).length,
          films: picks.length, director: sum("director"), router: sum("router"), premium: sum("premium"), recent: picks.slice(-12).reverse() });
      }
      if (req.method === "GET" && p === "analytics") return done(200, intel.insights());
      const by = q.get("by") === "template" ? "template" : "prompt";
      if (req.method === "GET" && p === "prompts") return done(200, { by, items: intel.versions({ by, model: q.get("model") || undefined, category: q.get("category") || undefined, limit: Number(q.get("limit")) || 100 }) });
      if (req.method === "GET" && p === "compare") return done(200, intel.compare(q.get("a"), q.get("b"), by));
      if (req.method === "GET" && p === "profile") return done(200, intel.profile(String(q.get("model") || "")));
      // what the AI judge would send and cost; reading it spends nothing
      if (req.method === "GET" && p === "judge") return isGuest() ? done(403, { error: "Only the owner can use the AI judge.", guest: true }) : done(200, await judge.plan());
      if (req.method === "GET" && p === "health") return isGuest() ? done(403, { error: "Only the owner can see this.", guest: true }) : done(200, await outcomes.summary());
      let m;
      if (req.method === "GET" && (m = p.match(/^shot\/([\w-]+)$/))) {
        const x = intel.get(m[1]);
        return done(200, { found: !!x, ...(x ? { feedback: x.feedback, outcome: x.outcome, failures: x.failures, motion: x.motion, prompting: x.prompting, model: x.model, task: x.task } : {}) });
      }
      if (req.method !== "POST") return done(404, { error: "Not found." });
      const b = await readBody(req, 20000);
      if (p === "feedback") { const x = intel.feedback(String(b.id || ""), { rating: b.rating ?? null, reason: b.reason }); return done(200, { feedback: x.feedback, outcome: x.outcome, failures: x.failures }); }
      // the rules and the memory belong to the owner
      if (isGuest()) return done(403, { error: "Only the owner can change what the app has learnt.", guest: true });
      if (p === "lessons") { intel.decide(String(b.id || ""), String(b.action || "")); return done(200, { version: intel.rules().version }); }
      if (p === "rollback") { intel.rollback(b.version); return done(200, { version: intel.rules().version }); }
      // study now: prove the lessons already held, and learn from the repeated mistakes since the last study, within the cost the owner accepted
      if (learning && p === "learn") {
        const pl = await learning.plan();
        if (pl.groups > 0 && (b.confirm !== true || !(Number(b.maxCost) >= 0))) return done(400, { error: "Confirm the estimated cost first." });
        try { intel.nightly(); } catch (e) { /* the free rules pass never blocks the study */ }
        const r = await learning.nightly({ force: true, maxCost: pl.groups > 0 ? Number(b.maxCost) : 0 });
        return done(200, { ...r, plan: pl, lessons: learning.stats().lessons });
      }
      if (learning && p === "agents/decide") return done(200, { version: learning.decide(String(b.id || ""), String(b.action || "")) });
      if (learning && p === "agents/rollback") return done(200, { version: learning.rollback(b.version) });
      // one shot per request, and only with the cost the user accepted
      if (p === "judge") {
        if (b.confirm !== true || !(Number(b.maxCost) >= 0)) return done(400, { error: "Confirm the estimated cost first." });
        return done(200, await judge.judgeShot(String(b.id || ""), { maxCost: Number(b.maxCost) }));
      }
      if (p === "clear") return done(200, { changed: intel.clear(String(b.mode || "")) });
      return done(404, { error: "Not found." });
    } catch (e) { return done(e.status || 500, { error: e.message, ...(e.cap ? { cap: true } : {}) }); }
  };
};
