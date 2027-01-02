// HTTP for the Director's shot check (lib/shot-director.js) and the film records (lib/film-record.js).
const space = require("../lib/space");
const activity = require("../lib/agent-activity");
const ID = /^[\w-]{1,80}$/;

module.exports = function filmRoutes({ director, producer, films, send, readBody, adMaker = null, effectMaker = null }) {
  return async function handle(req, res, url) {
    const p = url.pathname, who = space.current();
    // paid (about a credit at most): behind the same spending caps as every other paid call (PAID in server.js)
    if (p === "/api/film/check" && req.method === "POST") {
      const b = await readBody(req, 60000), id = (v) => (typeof v === "string" && ID.test(v) ? v : null);
      if (!id(b.job)) return send(res, 400, { error: "Which clip should be checked?" }), true;
      const w = b.want && typeof b.want === "object" ? b.want : {};
      if (!String(w.prompt || "").trim()) return send(res, 400, { error: "Say what the shot was meant to show." }), true;
      const me = activity.begin("director", "working", "Checking a shot" + (Number(b.shot) > 0 ? " (" + Math.round(Number(b.shot)) + ")" : ""));
      try { return send(res, 200, await director.check({ job: b.job, want: w, stillId: id(b.still), prev: id(b.prev), base: id(b.base) })), true; }
      catch (e) { return send(res, e.status || 502, { error: e.name === "TimeoutError" ? "The check took too long." : e.message }), true; }
      finally { me.end(3000); }
    }
    if (p === "/api/film/rewrite" && req.method === "POST") { // paid, a fraction of a credit
      const b = await readBody(req, 60000);
      if (!String((b.want || {}).prompt || "").trim()) return send(res, 400, { error: "Which shot should be written again?" }), true;
      const me = activity.begin("orchestrator", "working", "Staging a shot again");
      try { return send(res, 200, await director.rewrite({ want: b.want, problems: Array.isArray(b.problems) ? b.problems : [] })), true; }
      catch (e) { return send(res, e.status || 502, { error: e.message }), true; }
      finally { me.end(3000); }
    }
    // the Orchestrator makes a whole film by itself, inside one budget (lib/film-producer.js). The owner only: it spends their credits
    if (p === "/api/film/run" && req.method === "POST") {
      if (space.isGuest()) return send(res, 403, { error: "Sign in to have films made for you.", guest: true }), true;
      const b = await readBody(req, 60000);
      try { return send(res, 202, await producer.start(b, { who, headers: req.headers })), true; } catch (e) { return send(res, e.status || 500, { error: e.message }), true; }
    }
    const r = p.match(/^\/api\/film\/run\/(f[a-f0-9]{12})(\/stop)?$/);
    if (r && req.method === (r[2] ? "POST" : "GET")) {
      const j = r[2] ? await producer.stop(r[1], who) : producer.get(r[1], who);
      return send(res, j ? 200 : 404, j || { error: "No such film." }), true;
    }
    // the Ad Maker: a product link or photo -> a finished UGC ad, inside one budget (lib/ad-maker.js). The owner only: it spends their credits
    if (adMaker && p === "/api/ad/run" && req.method === "POST") {
      if (space.isGuest()) return send(res, 403, { error: "Sign in to have ads made for you.", guest: true }), true;
      const b = await readBody(req, 4000000);
      try { return send(res, 202, await adMaker.start({ ...b, photo: adMaker.held(b.photoToken) || b.photo || null }, { who, headers: req.headers })), true; } catch (e) { return send(res, e.status || 500, { error: e.message }), true; }
    }
    // Effects (lib/effects.js): one named effect, one clip, inside one budget. The owner only
    if (effectMaker && p === "/api/effect/run" && req.method === "POST") {
      if (space.isGuest()) return send(res, 403, { error: "Sign in to have effects made for you.", guest: true }), true;
      const b = await readBody(req, 100000);
      try { return send(res, 202, await effectMaker.start({ ...b, photo: adMaker ? adMaker.held(b.photoToken) : null }, { who, headers: req.headers })), true; } catch (e) { return send(res, e.status || 500, { error: e.message }), true; }
    }
    const fx = effectMaker && req.method === "GET" && p.match(/^\/api\/effect\/run\/(e[a-f0-9]{12})$/);
    if (fx) { const j = effectMaker.get(fx[1], who); return send(res, j ? 200 : 404, j || { error: "No such effect." }), true; }
    // the owner's answer to a shot or the pictures an ad waits on (an ad started with review: true)
    const ans = adMaker && req.method === "POST" && p.match(/^\/api\/ad\/run\/(a[a-f0-9]{12})\/answer$/);
    if (ans) { try { const j = adMaker.answer(ans[1], who, await readBody(req, 4000)); return send(res, j ? 200 : 404, j || { error: "No such ad." }), true; } catch (e) { return send(res, e.status || 500, { error: e.message }), true; } }
    // join anyway: only when the owner asks, after the checks stopped an ad. The clips that were made are joined as they are, free;
    // the cut is marked as not passing the checks, with what failed
    const frc = adMaker && req.method === "POST" && p.match(/^\/api\/ad\/run\/(a[a-f0-9]{12})\/force$/);
    if (frc) {
      if (space.isGuest()) return send(res, 403, { error: "Sign in first.", guest: true }), true;
      try { const j = await adMaker.force(frc[1], who, { headers: req.headers }); return send(res, j ? 200 : 404, j || { error: "No such ad." }), true; } catch (e) { return send(res, e.status || 500, { error: e.message }), true; }
    }
    const ad = adMaker && p.match(/^\/api\/ad\/run\/(a[a-f0-9]{12})(\/stop)?$/);
    if (ad && req.method === (ad[2] ? "POST" : "GET")) {
      const j = ad[2] ? adMaker.stop(ad[1], who) : adMaker.get(ad[1], who);
      return send(res, j ? 200 : 404, j || { error: "No such ad." }), true;
    }
    if (p === "/api/films" && req.method === "GET") return send(res, 200, { films: films.list(who) }), true;
    const m = p.match(/^\/api\/films\/([\w-]{1,60})$/);
    if (m && req.method === "GET") { const f = films.get(who, m[1]); return send(res, f ? 200 : 404, f || { error: "No record of that film." }), true; }
    return false;
  };
};
