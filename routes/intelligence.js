// HTTP for the Intelligence page and the per-shot feedback. Everything here reads or writes the local memory only:
// no request to any provider, nothing that costs money, nothing that starts a generation.
const registry = require("../lib/intelligence/model-capabilities");

module.exports = function intelligenceRoutes({ intel, send, readBody, liveModels, isGuest }) {
  return async (req, res, url) => {
    if (!url.pathname.startsWith("/api/intel/")) return false;
    const done = (code, body) => { send(res, code, body); return true; };
    const q = url.searchParams, p = url.pathname.slice("/api/intel/".length);
    try {
      if (req.method === "GET" && p === "summary") return done(200, intel.summary());
      if (req.method === "GET" && p === "lessons") { const b = intel.rules(); return done(200, { lessons: intel.lessons(), version: b.version, history: b.history.map(({ version, t, action, lessonId, active }) => ({ version, t, action, lessonId, rules: active.length })).reverse() }); }
      if (req.method === "GET" && p === "experiences") return done(200, { items: intel.experiences({ outcome: q.get("outcome") || undefined, model: q.get("model") || undefined, task: q.get("task") || undefined, limit: Number(q.get("limit")) || 100 }) });
      if (req.method === "GET" && p === "successes") return done(200, { items: intel.successes({ q: q.get("q"), model: q.get("model") || undefined, task: q.get("task") || undefined }) });
      if (req.method === "GET" && p === "models") return done(200, { models: registry.registry(await liveModels()) });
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
      if (p === "clear") return done(200, { changed: intel.clear(String(b.mode || "")) });
      return done(404, { error: "Not found." });
    } catch (e) { return done(e.status || 500, { error: e.message }); }
  };
};
