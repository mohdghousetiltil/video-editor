// HTTP for the full background run and phone notifications (see lib/bgrun.js and lib/webpush.js).
const space = require("../lib/space");

module.exports = function bgrunRoutes({ runner, push, send, readBody }) {
  return async function handle(req, res, url) {
    const p = url.pathname, who = space.current();
    let m;
    if (p === "/api/push/key" && req.method === "GET") return send(res, 200, { key: push.publicKey(), subscribed: push.count(who) > 0 }), true;
    if (p === "/api/push/subscribe" && req.method === "POST") {
      const b = await readBody(req, 20000);
      push.add(who, b.subscription);
      return send(res, 200, { ok: true }), true;
    }
    if (p === "/api/push/unsubscribe" && req.method === "POST") {
      const b = await readBody(req, 20000);
      if (typeof b.endpoint === "string") push.remove(who, b.endpoint);
      return send(res, 200, { ok: true }), true;
    }
    // the words for the notification the phone just received (the push itself carries none)
    if (p === "/api/push/note" && req.method === "GET") {
      const n = push.note(who); if (n) return send(res, 200, { title: n.title, body: n.body, url: n.url || "/story", at: n.at }), true;
      const r = runner.latest(who);
      return send(res, 200, r && r.note ? { ...r.note, url: "/story", at: r.endedAt } : { title: "VD0", body: "Your video run has an update.", url: "/story" }), true;
    }
    if (p === "/api/bgrun" && req.method === "POST") {
      const b = await readBody(req, 5e6);
      try { return send(res, 200, runner.start(b, { who, headers: req.headers })), true; }
      catch (e) { return send(res, e.status || 500, { error: e.message }), true; }
    }
    if ((m = p.match(/^\/api\/bgrun\/(g[a-z0-9]{6,24})(\/stop)?$/))) {
      if (m[2] && req.method === "POST") { const r = await runner.stop(m[1], who); return r ? send(res, 200, r) : send(res, 404, { error: "No such run." }), true; }
      if (!m[2] && req.method === "GET") { const r = runner.get(m[1], who); return r ? send(res, 200, r) : send(res, 404, { error: "No such run (the server may have been reset)." }), true; }
    }
    return false;
  };
};
