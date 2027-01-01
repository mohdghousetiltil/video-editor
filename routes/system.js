// App-wide routes: settings, spend tracker, live prices, render queue status.
const fs = require("fs");

module.exports = function systemRoutes(ctx) {
  const { DATA, send, readBody, settings, spend, prices, renderSlot, getKey, creditBank } = ctx;
  const { falCredit } = require("../lib/fal-balance"); // the image and video service's balance, shared with the credit bank
  return async function handle(req, res, url) {
    if (url.pathname === "/api/settings") {
      if (req.method === "GET") return send(res, 200, { settings: settings.get(), choices: settings.CHOICES, presets: settings.PRESETS }), true;
      if (req.method === "PUT") {
        const b = await readBody(req);
        return send(res, 200, { settings: settings.set(b || {}) }), true;
      }
    }
    // "Test connection": one tiny call to the chosen text model (a fraction of a cent) to prove it answers
    if (req.method === "POST" && url.pathname === "/api/settings/test") {
      const b = await readBody(req);
      const model = settings.CHOICES.textModel.concat(settings.CHOICES.visionModel).some(([id]) => id === b.model) ? b.model : settings.get().textModel;
      const t = Date.now();
      try {
        const r = await ctx.orFetch(`${ctx.API}/chat/completions`, { method: "POST", headers: ctx.orHeaders(),
          body: JSON.stringify({ model, max_tokens: 400, messages: [{ role: "user", content: "Reply with exactly: ONLINE" }] }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) return send(res, 200, { ok: false, model, error: j.error?.message || `HTTP ${r.status}` }), true;
        const answered = j.provider === "Google Gemini" ? j.model : model; // name who really answered
        spend.log("Settings test", j.usage?.cost, answered);
        return send(res, 200, { ok: true, model: answered, ms: Date.now() - t, reply: String(j.choices?.[0]?.message?.content || "").trim().slice(0, 40), cost: j.usage?.cost || 0 }), true;
      } catch (e) { return send(res, 200, { ok: false, model, error: e.message }), true; }
    }
    // every spending limit in one place (lib/budget-view.js): the monthly cap, the two credit balances, ads already running; read only
    if (req.method === "GET" && url.pathname === "/api/budget") {
      const cap = Number(settings.get().monthlyCap) || 0;
      const bank = creditBank ? await creditBank.balance(ctx.space ? ctx.space.current() : "owner").catch(() => null) : null;
      const ads = ctx.adRuns ? ctx.adRuns() : [];
      return send(res, 200, require("../lib/budget-view").budgetView({ capUsd: cap, capUsedUsd: cap ? await spend.capUsed() : 0, bank, ads, video: spend.limits() })), true;
    }
    if (req.method === "GET" && url.pathname === "/api/spend") {
      const m = /^\d{4}-\d{2}$/.test(url.searchParams.get("month") || "") ? url.searchParams.get("month") : spend.monthKey();
      const current = m === spend.monthKey();
      const months = fs.existsSync(DATA) ? fs.readdirSync(DATA).map((f) => (f.match(/^spend-(\d{4}-\d{2})\.json$/) || [])[1]).filter(Boolean).sort().reverse() : [];
      const or = current && getKey() ? await spend.openrouter(url.searchParams.has("fresh")) : null;
      const cap = Number(settings.get().monthlyCap) || 0;
      const fal = current && process.env.FAL_KEY ? await falCredit(url.searchParams.has("fresh")) : null;
      return send(res, 200, { month: m, current, openrouter: or, fal, local: spend.summarise(spend.read(m)), months, cap, capUsed: current ? await spend.capUsed() : null, override: current ? spend.override() : null, limits: current ? spend.limits() : null }), true;
    }
    // the credit bank: everyone sees their own balance (the admin sees the bank itself); only the admin changes its settings,
    // gives a user their monthly credits, or reads the ledger. The services behind the two kinds are never named here.
    if (creditBank && url.pathname.startsWith("/api/bank")) {
      const space = require("../lib/space"), admin = space.current() === "owner";
      if (space.isGuest()) return send(res, 403, { error: "Sign in to see credits.", guest: true }), true; // a guest never sees the bank
      if (req.method === "GET" && url.pathname === "/api/bank") return send(res, 200, { ...(await creditBank.balance(space.current(), url.searchParams.has("fresh"))), ...(admin ? { config: creditBank.config() } : {}) }), true;
      if (!admin) return send(res, 403, { error: "Only the admin can do that." }), true;
      if (req.method === "PUT" && url.pathname === "/api/bank/config") return send(res, 200, { config: creditBank.configure((await readBody(req)) || {}) }), true;
      if (req.method === "GET" && url.pathname === "/api/bank/ledger") return send(res, 200, { rows: creditBank.ledger({ who: url.searchParams.get("who") || undefined, limit: Number(url.searchParams.get("limit")) || 200 }) }), true;
      if (req.method === "POST" && url.pathname === "/api/bank/allocate") {
        const b = (await readBody(req)) || {};
        if (!/^[\w.@-]{2,80}$/.test(b.who || "")) return send(res, 400, { error: "Say who the credits are for." }), true;
        try { return send(res, 200, await creditBank.allocate(b.who, { ai: b.ai, persona: b.persona }, { plan: b.plan || null, renews: b.renews || null })), true; }
        catch (e) { return send(res, e.status || 500, { error: e.message }), true; }
      }
    }
    // typing 0verride in the Monthly cap box: $2 past the caps for 10 minutes (owner only)
    if (req.method === "POST" && url.pathname === "/api/system/override") return send(res, 200, { ok: true, override: spend.startOverride() }), true;
    if (req.method === "GET" && url.pathname === "/api/prices") return send(res, 200, { prices: await prices() }), true;
    // what's running and waiting: render slots (Story stitches, Shorts) plus video generations still in progress
    // render queue health for monitoring: depth, oldest waiting job, live workers, stuck jobs, per-user load
    if (req.method === "GET" && url.pathname === "/api/render/health") {
      try { return send(res, 200, await renderSlot.health()), true; } catch (e) { return send(res, 503, { ok: false, error: e.message }), true; }
    }
    if (req.method === "GET" && url.pathname === "/api/queue") {
      const running = ctx.history ? ctx.history.list({ status: "running", limit: 30 }).filter((r) => Date.now() - r.t < 3 * 3600000) : [];
      const items = running.map((r) => ({ id: r.id, kind: r.kind, title: r.title, model: r.model, status: r.status, t: r.t }));
      return send(res, 200, { ...renderSlot.stats(), items }), true;
    }
    return false;
  };
};
