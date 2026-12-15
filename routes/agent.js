// The Agent's suggestion box: lessons it proposes for Intelligence, and the owner's decision on each.
module.exports = function agentRoutes({ send, readBody, notes, plan, tracker, isGuest }) {
  return async (req, res, url) => {
    if (!url.pathname.startsWith("/api/agent/")) return false;
    const done = (c, b) => { send(res, c, b); return true; };
    if (isGuest && isGuest()) return done(403, { error: "Only the owner can see this.", guest: true });
    const p = url.pathname.slice("/api/agent/".length);
    if (req.method === "GET" && p === "notes") return done(200, { notes: notes.list({ status: url.searchParams.get("status") || undefined }) });
    if (req.method === "POST" && p === "notes/decide") {
      const b = (await readBody(req)) || {};
      const r = notes.decide(String(b.id || ""), String(b.action || ""));
      return r ? done(200, r) : done(404, { error: "No such suggestion, or an action it doesn't know." });
    }
    if (req.method === "GET" && p === "plan" && plan) return done(200, { plan: plan.current(), week: plan.weekKey(Date.now()) });
    if (p === "tracked" && tracker) {
      if (req.method === "GET") return done(200, { videos: tracker.list() });
      if (req.method === "POST") { const b = (await readBody(req)) || {}; const r = await tracker.add({ url: b.url, title: b.title }); return r.ok ? done(200, r) : done(400, { error: r.reason }); }
      if (req.method === "DELETE") { const b = (await readBody(req)) || {}; return tracker.remove(String(b.id || "")) ? done(200, { ok: true }) : done(404, { error: "Not followed." }); }
    }
    return false;
  };
};
