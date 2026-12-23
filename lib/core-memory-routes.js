// The Core memory panel's API (owner only): what Core knows and uses, and the owner's fixes to it.
//   GET  /api/core/memory          -> { facts, sections, projects, chats, learnt }
//   POST /api/core/memory          -> { action: "forget", n } | { action: "edit", n, text } | { action: "project", id, change, at }
//   POST /api/core/memory/signal   -> { kind, what, style, model, detail }  (the page reports an approval, a stop or a post)
const fs = require("fs");

function createMemoryRoutes({ brain, projects, learn, chatsFile, sections, send, readBody, isGuest }) {
  const recentChats = () => {
    let chats = []; try { chats = JSON.parse(fs.readFileSync(chatsFile, "utf8")); } catch {}
    return (Array.isArray(chats) ? chats : []).filter((c) => c && !c.del && c.msgs && c.msgs.length).sort((a, b) => b.u - a.u).slice(0, 8)
      .map((c) => ({ id: c.id, title: String(c.title || "Chat").slice(0, 80), when: new Date(c.u).toISOString().slice(0, 10), messages: c.msgs.length }));
  };
  const view = () => ({ facts: brain.list(), sections, projects: projects.list({ all: true }).map((p) => ({ ...p, entries: (projects.get(p.id) || {}).entries || [] })),
    chats: recentChats(), learnt: learn.summary() });

  return async function handle(req, res, url) {
    if (url.pathname !== "/api/core/memory" && url.pathname !== "/api/core/memory/signal") return false;
    if (isGuest()) return send(res, 403, { error: "Core's memory is only for the owner." }), true;
    if (req.method === "GET" && url.pathname === "/api/core/memory") return send(res, 200, view()), true;
    if (req.method !== "POST") return send(res, 405, { error: "Not allowed" }), true;
    let b; try { b = await readBody(req, 20000); } catch { return send(res, 413, { error: "Too big." }), true; }
    b = b || {};
    if (url.pathname === "/api/core/memory/signal") return send(res, 200, learn.record(b)), true;
    if (b.action === "forget" || b.action === "edit") {
      const fact = brain.list().find((f) => f.n === Number(b.n));
      if (!fact) return send(res, 404, { error: "That line is gone already." }), true;
      if (b.action === "edit") {
        const text = String(b.text || "").trim();
        if (text.length < 8) return send(res, 400, { error: "Write a bit more, or delete the line instead." }), true;
        brain.forget(String(fact.n)); learn.blocked(fact.text);
        const r = brain.add(text, fact.section);
        if (!r.ok && r.reason !== "already remembered") { brain.add(fact.text, fact.section); return send(res, 400, { error: "Not saved: " + r.reason }), true; }
      } else { brain.forget(String(fact.n)); learn.blocked(fact.text); }
      try { brain.log((b.action === "edit" ? "The owner corrected: " : "The owner deleted: ") + fact.text); } catch {}
      return send(res, 200, view()), true;
    }
    if (b.action === "project") {
      const r = projects.change({ id: String(b.id || ""), action: String(b.change || ""), at: b.at });
      if (!r.ok) return send(res, 400, { error: r.reason }), true;
      return send(res, 200, view()), true;
    }
    return send(res, 400, { error: "Unknown change." }), true;
  };
}

module.exports = { createMemoryRoutes };
