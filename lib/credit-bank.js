// The VD0 credit bank. Two kinds of credit, never named after the services behind them:
//   AI credits      - writing, research, checks, voices (the text and speech models)
//   Persona credits - pictures, video clips, face swaps (the image and video models)
// 1 credit = A$0.01 (lib/money.js). The company pool is the real balance left with each service, read live; it tops itself up through
// each service's own automatic top-up (set in their billing pages, never by this app). The bank watches the pool: it tells the admin
// when a kind runs low and stops new paid work before it runs out.
// The admin draws straight from the pool. Later, a subscription gives each user a monthly amount of each kind, moved out of the pool;
// their paid work is held against it before it starts (the run's price, like today's limits) and charged at its real cost after.
// Settings (admin only, data/credit-bank.json): show the two kinds apart or as one VD0 balance; unused monthly credits roll over or expire.
const fs = require("fs");
const path = require("path");
const money = require("./money");

const KINDS = ["ai", "persona"];
const NAMES = { ai: "AI credits", persona: "Persona credits" };
// which kind a cost is: everything that is not the text/speech service is image or video work
const kindOf = (provider) => (!provider || provider === "openrouter" ? "ai" : "persona");
const DEFAULTS = {
  combined: false, // false: users see AI credits and Persona credits; true: one VD0 credit balance (the split stays inside)
  rollover: true, // unused monthly credits carry over to the next month (false: they expire when the month renews)
  floor: { ai: 500, persona: 1500 }, // below this many credits the admin is told the kind is low (the services' own top-up should refill it)
  reserve: { ai: 50, persona: 150 }, // below this nothing new starts, so a run is never left half paid
};
const ADMINS = new Set(["owner"]);
const MAX_LEDGER = 5000;

function createBank({ DATA, readPool, notify = async () => {}, now = () => Date.now(), credits = money.credits }) {
  const file = path.join(DATA, "credit-bank.json");
  let st = { config: { ...DEFAULTS }, users: {}, ledger: [], told: {} };
  try { const s = JSON.parse(fs.readFileSync(file, "utf8")); st = { ...st, ...s, config: { ...DEFAULTS, ...(s.config || {}), floor: { ...DEFAULTS.floor, ...((s.config || {}).floor || {}) }, reserve: { ...DEFAULTS.reserve, ...((s.config || {}).reserve || {}) } } }; } catch {}
  const save = () => { try { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(file, JSON.stringify(st)); } catch (e) { console.error("credit bank save failed:", e.message); } };
  const write = (row) => { st.ledger.push({ t: now(), ...row }); if (st.ledger.length > MAX_LEDGER) st.ledger.splice(0, st.ledger.length - MAX_LEDGER); };
  const isAdmin = (who) => ADMINS.has(who || "owner") || who === "guest"; // the guest space shares the admin's pool, as it does today

  // ---------- the pool: what the services still hold, in credits ----------
  let cache = null;
  async function pool(force) {
    if (!force && cache && now() - cache.t < 60000) return cache.v;
    let raw = {}; try { raw = (await readPool()) || {}; } catch {}
    const v = {};
    for (const k of KINDS) {
      const usd = raw[k];
      const have = usd == null || !isFinite(usd) ? null : Math.floor(money.aud(Math.max(0, usd)) * 100); // rounded down: the pool is never shown bigger than it is
      const given = allocatedOut(k); // credits promised to users and not yet spent: they still sit in the pool
      const free = have == null ? null : have - given;
      v[k] = { name: NAMES[k], credits: have, allocated: given, free, floor: st.config.floor[k], reserve: st.config.reserve[k],
        state: free == null ? "unknown" : free <= st.config.reserve[k] ? "empty" : free <= st.config.floor[k] ? "low" : "ok" };
    }
    cache = { t: now(), v };
    watch(v);
    return v;
  }
  // tell the admin once a day per kind when it is low or empty (the services' own top-up should refill it)
  function watch(v) {
    const day = new Date(now()).toISOString().slice(0, 10);
    for (const k of KINDS) {
      const p = v[k]; if (p.state !== "low" && p.state !== "empty") continue;
      const key = `${k}:${p.state}:${day}`; if (st.told[k] === key) continue;
      st.told[k] = key; save();
      notify({ title: `${NAMES[k]} are ${p.state === "empty" ? "nearly out" : "running low"}`, body: `${p.free.toLocaleString()} credits left in the bank${p.state === "empty" ? ": new paid work is paused until it refills" : ""}. Check the automatic top-up.`, url: "/settings" }).catch(() => {});
    }
  }

  // ---------- user balances (subscriptions, later) ----------
  const userOf = (who) => (st.users[who] ||= { ai: 0, persona: 0, plan: null, renews: null });
  function allocatedOut(k) { return Object.entries(st.users).reduce((a, [w, u]) => a + (isAdmin(w) ? 0 : Math.max(0, u[k] || 0)), 0); }
  // a subscription's monthly credits move from the pool to the user; refused when the pool can't back them
  async function allocate(who, amounts = {}, { plan = null, renews = null, reason = "subscription" } = {}) {
    if (isAdmin(who)) throw Object.assign(new Error("The admin uses the bank directly."), { status: 400 });
    const p = await pool(true), u = userOf(who);
    for (const k of KINDS) {
      const n = Math.max(0, Math.round(Number(amounts[k]) || 0)); if (!n) continue;
      if (p[k].free != null && p[k].free - p[k].reserve < n) throw Object.assign(new Error(`The bank can't back ${n.toLocaleString()} ${NAMES[k]} right now.`), { status: 409 });
      if (!st.config.rollover && u.renews && plan) { write({ who, kind: k, type: "expire", credits: -u[k], reason: "month renewed" }); u[k] = 0; }
      u[k] += n; write({ who, kind: k, type: "allocate", credits: n, reason });
    }
    if (plan) u.plan = plan; if (renews) u.renews = renews;
    cache = null; save();
    return balance(who);
  }

  // ---------- charging ----------
  // every real cost the app logs (lib/spend.js log) lands here: the admin's draws the pool down, a user's comes off their balance
  function charge(who, provider, usd, ref) {
    usd = Number(usd); if (!(usd > 0)) return;
    const k = kindOf(provider), n = money.creditsExact ? +money.creditsExact(usd).toFixed(2) : credits(usd);
    if (ref && st.ledger.some((r) => r.ref === ref && r.type === "charge" && r.kind === k)) return; // logged twice (a restart) is charged once
    if (!isAdmin(who)) userOf(who)[k] -= n;
    write({ who: who || "owner", kind: k, type: "charge", credits: -n, ...(ref ? { ref } : {}) });
    if (cache && cache.v[k].credits != null && isAdmin(who)) { cache.v[k].credits -= n; cache.v[k].free -= n; }
    save();
  }

  // null when paid work of this kind may start, else why not. usd: what it should cost (held); pendingUsd: work already running.
  // blockNow answers at once from the last pool reading (kept fresh every minute), for the places that check synchronously
  async function block(who, kind = "ai", usd = 0, pendingUsd = 0) { await pool(); return blockNow(who, kind, usd, pendingUsd); }
  function blockNow(who, kind = "ai", usd = 0, pendingUsd = 0) {
    const need = credits(Math.max(0, Number(usd) || 0) + Math.max(0, Number(pendingUsd) || 0));
    const kp = cache && cache.v[kind];
    if (kp && kp.free != null && kp.free - need <= kp.reserve) return `${NAMES[kind]} are nearly out in the bank (${Math.max(0, kp.free).toLocaleString()} left). New paid work is paused until it refills.`;
    if (isAdmin(who)) return null;
    const have = userOf(who)[kind];
    if (have < need) return `This needs about ${need.toLocaleString()} ${NAMES[kind]}; you have ${Math.max(0, Math.floor(have)).toLocaleString()} left.`;
    return null;
  }

  // what a person sees: the admin the pool, a user their own balance; one figure when the kinds are shown together
  async function balance(who, fresh) {
    if (fresh) await pool(true);
    const out = { combined: !!st.config.combined, rollover: !!st.config.rollover, kinds: {} };
    if (isAdmin(who)) {
      const p = await pool();
      const m0 = new Date(now()); m0.setUTCDate(1); m0.setUTCHours(0, 0, 0, 0); // used this month, from the ledger
      for (const k of KINDS) out.kinds[k] = { name: NAMES[k], credits: p[k].free, state: p[k].state, floor: p[k].floor, allocated: p[k].allocated,
        month: Math.round(-st.ledger.filter((r) => r.kind === k && r.type === "charge" && r.t >= +m0).reduce((a, r) => a + r.credits, 0)) };
      out.admin = true;
    } else {
      const u = userOf(who);
      for (const k of KINDS) out.kinds[k] = { name: NAMES[k], credits: Math.floor(u[k]), state: u[k] <= 0 ? "empty" : "ok" };
      out.plan = u.plan; out.renews = u.renews;
    }
    const known = KINDS.map((k) => out.kinds[k].credits).filter((x) => x != null);
    out.total = known.length ? known.reduce((a, b) => a + b, 0) : null;
    return out;
  }
  function configure(c = {}) {
    if (typeof c.combined === "boolean") st.config.combined = c.combined;
    if (typeof c.rollover === "boolean") st.config.rollover = c.rollover;
    for (const f of ["floor", "reserve"]) if (c[f]) for (const k of KINDS) if (Number(c[f][k]) >= 0) st.config[f][k] = Math.round(Number(c[f][k]));
    cache = null; save();
    return { ...st.config };
  }
  const ledger = ({ who, limit = 200 } = {}) => st.ledger.filter((r) => !who || r.who === who).slice(-Math.max(1, Math.min(MAX_LEDGER, limit))).reverse();
  // a video's kind depends on the model it goes to (the text service also sells some video models), so before the model is known
  // it may start when either kind can pay for it
  function blockAnyNow(who, usd = 0, pendingUsd = 0) {
    const a = blockNow(who, "ai", usd, pendingUsd), p = blockNow(who, "persona", usd, pendingUsd);
    return a && p ? `Neither AI credits nor Persona credits can pay for this right now. ${p}` : null;
  }
  function roomUsd() { // the most either kind still allows, in US dollars (null when unknown)
    if (!cache) return null; const r = KINDS.map((k) => cache.v[k]).filter((k) => k && k.free != null).map((k) => money.usdOf(Math.max(0, k.free - k.reserve)));
    return r.length ? Math.max(...r) : null;
  }
  // keep the pool reading fresh so blockNow and the low-credit note never wait on the services
  function start(every = 60000) { pool(true).catch(() => {}); const t = setInterval(() => pool(true).catch(() => {}), every); if (t.unref) t.unref(); return t; }
  return { pool, charge, block, blockNow, blockAnyNow, roomUsd, balance, allocate, configure, ledger, kindOf, start, config: () => ({ ...st.config }), NAMES };
}

module.exports = { createBank, kindOf, KINDS, NAMES, DEFAULTS };
