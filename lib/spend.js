// Spend tracker + monthly cap (resets on the 9th) + daily / weekly (resets Wednesday) video limits. Every AI call's cost goes into data/spend-YYYY-MM.json (one file per calendar month,
// UTC). OpenRouter's own monthly figure (GET /key) stays the authoritative total and is what the cap checks.
const fs = require("fs");
const path = require("path");

const monthKey = (d = new Date()) => d.toISOString().slice(0, 7);
// "today" and "this week" follow the user's time zone, not UTC: a day is YYYY-MM-DD there, a week starts on Wednesday
const localDay = (t, tz) => { try { return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t)); } catch { return new Date(t).toISOString().slice(0, 10); } };
function weekStart(t, tz) {
  let wd = "Wed"; try { wd = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" }).format(new Date(t)); } catch {}
  const idx = Math.max(0, ["Wed", "Thu", "Fri", "Sat", "Sun", "Mon", "Tue"].indexOf(wd));
  const [y, m, d] = localDay(t, tz).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d - idx)).toISOString().slice(0, 10);
}
function periodStart(t, tz) {
  const [y, m, d] = localDay(t, tz).split("-").map(Number);
  return new Date(Date.UTC(y, d >= 9 ? m - 1 : m - 2, 9)).toISOString().slice(0, 10);
}
const OVERRIDE_USD = 2, OVERRIDE_MS = 10 * 60000;
const HOW = "To go on anyway, type 0verride in the Monthly cap box in Settings: $2 more for 10 minutes.";
// a ledger row for a finished video (new rows say kind:"video"; older ones are the rows with a job id that are not Shorts)
const isVideoRow = (r) => r.kind === "video" || (!!r.id && !/^short-/.test(r.id));
// text-to-speech responses carry no cost, so it's estimated from the text (~15 characters per second of speech)
const TTS_PER_SEC = { "hexgrad/kokoro-82m": 0.00003, "elevenlabs/eleven-turbo-v2.5": 0.0006, "elevenlabs/eleven-flash-v2.5": 0.0006, "elevenlabs/eleven-v3": 0.001 };

// totals by feature and by day for a list of ledger rows
function summarise(rows) {
  const by = {}, days = {}, prov = {};
  for (const r of rows) {
    prov[r.provider || "openrouter"] = (prov[r.provider || "openrouter"] || 0) + r.cost;
    (by[r.feature] ||= { feature: r.feature, cost: 0, count: 0 }).cost += r.cost;
    by[r.feature].count++;
    const d = new Date(r.t).toISOString().slice(0, 10);
    days[d] = (days[d] || 0) + r.cost;
  }
  return {
    total: +rows.reduce((a, r) => a + r.cost, 0).toFixed(6),
    byFeature: Object.values(by).map((x) => ({ ...x, cost: +x.cost.toFixed(6) })).sort((a, b) => b.cost - a.cost),
    byDay: Object.entries(days).sort().map(([day, cost]) => ({ day, cost: +cost.toFixed(6) })),
    since: rows[0]?.t || null,
    byProvider: Object.fromEntries(Object.entries(prov).map(([k, v]) => [k, +v.toFixed(6)])),
  };
}

function createSpend({ DATA, API, getKey, getCap, getLimits = () => ({}), getPending = () => 0, bank = null }) {
  // the credit bank (lib/credit-bank.js): every cost logged here is charged there, and every limit check here also asks it
  const who = () => require("./space").current();
  const file = (m) => path.join(DATA, `spend-${m}.json`);
  const read = (m) => { try { return JSON.parse(fs.readFileSync(file(m), "utf8")); } catch { return []; } };
  // provider: "openrouter" (default), "fal" or "byteplus" — the cap and the tracker count them separately
  function log(feature, cost, model, id, provider, kind) {
    cost = Number(cost);
    if (!(cost > 0)) return;
    if (!provider) provider = require("./falbackup").claim(cost, model); // made by the fal.ai backup
    try {
      const m = monthKey(), all = read(m);
      if (id && all.some((r) => r.id === id)) return; // e.g. a finished video polled again after a restart
      all.push({ t: Date.now(), feature, model: model || null, cost: +cost.toFixed(6), ...(id ? { id } : {}), ...(provider && provider !== "openrouter" ? { provider } : {}), ...(kind ? { kind } : {}), ...(require("./space").runId() ? { run: require("./space").runId() } : {}), ...(require("./space").isGuest() ? { who: "guest" } : {}) });
      fs.mkdirSync(DATA, { recursive: true });
      fs.writeFileSync(file(m), JSON.stringify(all));
    } catch (e) { console.error("spend log failed:", e.message); }
    try { if (bank) bank.charge(who(), provider || "openrouter", cost, id); } catch (e) { console.error("credit bank charge failed:", e.message); }
  }
  // what one paid run (an ad or a film, tagged by lib/space.js withRun) really cost, from this month's and last month's log, in US dollars.
  // Only rows made by the same space count, so a guest can never move an owner's run
  function runTotal(id, guest = false) {
    if (!id) return 0;
    const d = new Date(), prev = monthKey(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 15)));
    const rows = [...read(prev), ...read(monthKey())].filter((r) => r.run === id && (r.who === "guest") === !!guest);
    return +rows.reduce((a, r) => a + (Number(r.cost) || 0), 0).toFixed(6);
  }
  let cache = null;
  async function openrouter(force) {
    if (!force && cache && Date.now() - cache.t < 60000) return cache.v;
    const h = { Authorization: `Bearer ${getKey()}` };
    const get = (p) => fetch(`${API}${p}`, { headers: h, signal: AbortSignal.timeout(10000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const [k, c] = await Promise.all([get("/key"), get("/credits")]);
    const d = k?.data || {};
    const v = {
      total: d.usage ?? null, month: d.usage_monthly ?? null, week: d.usage_weekly ?? null, day: d.usage_daily ?? null,
      keyLimit: d.limit ?? null, keyRemaining: d.limit_remaining ?? null, keyReset: d.limit_reset ?? null,
      balance: c?.data ? +(c.data.total_credits - c.data.total_usage).toFixed(4) : null,
    };
    if (k) cache = { t: Date.now(), v };
    return v;
  }
  // This month so far: OpenRouter's figure when reachable (it includes spend from anywhere), else the local log.
  async function monthTotal() {
    const or = getKey() ? await openrouter() : null;
    const rows = read(monthKey()), ext = rows.filter((r) => r.provider), own = rows.filter((r) => !r.provider);
    // OpenRouter's own figure (or the log, whichever is higher) + what other providers (fal.ai) charged
    return Math.max(or?.month ?? 0, summarise(own).total) + summarise(ext).total;
  }
  // The monthly cap runs from the 9th of one month to the 9th of the next (user's time zone). OpenRouter only reports calendar
  // months, so its all-time figure is noted at the first check of each period and counted from there (spend from anywhere).
  const baseFile = path.join(DATA, "cap-base.json");
  const zone = () => (getLimits() || {}).tz || "Australia/Sydney";
  const rowsSince = (now, keep) => [...new Set([monthKey(new Date(now - 31 * 864e5)), monthKey(new Date(now))])].flatMap(read).filter(keep);
  const sum = (rows) => rows.reduce((a, r) => a + r.cost, 0);
  async function capUsed(now = Date.now()) {
    const tz = zone(), period = periodStart(now, tz);
    const rows = rowsSince(now, (r) => localDay(r.t, tz) >= period);
    const own = sum(rows.filter((r) => !r.provider)), ext = sum(rows.filter((r) => r.provider));
    const total = getKey() ? (await openrouter())?.total : null;
    if (total == null) return own + ext;
    let saved = null; try { saved = JSON.parse(fs.readFileSync(baseFile, "utf8")); } catch {}
    if (saved?.period !== period) {
      saved = { period, base: total - own };
      fs.mkdirSync(DATA, { recursive: true });
      fs.writeFileSync(baseFile, JSON.stringify(saved));
    }
    return Math.max(total - saved.base, own) + ext;
  }
  // Override (typing 0verride in the Monthly cap box): up to $2 past any cap, for 10 minutes. Guests never get it.
  const overFile = path.join(DATA, "cap-override.json");
  function override(now = Date.now()) {
    let o = null; try { o = JSON.parse(fs.readFileSync(overFile, "utf8")); } catch {}
    if (!o || !(now >= o.at && now < o.at + OVERRIDE_MS)) return null;
    const spent = sum(rowsSince(now, (r) => r.t >= o.at));
    return { until: o.at + OVERRIDE_MS, spent: +spent.toFixed(4), max: OVERRIDE_USD, left: +Math.max(0, OVERRIDE_USD - spent).toFixed(4) };
  }
  // a second one cannot be stacked on a running one
  function startOverride(now = Date.now()) {
    if (!override(now)) {
      fs.mkdirSync(DATA, { recursive: true });
      fs.writeFileSync(overFile, JSON.stringify({ at: now }));
    }
    return override(now);
  }
  const overrideAllows = (estimate, now = Date.now()) => {
    const o = require("./space").isGuest() ? null : override(now);
    return !!o && o.left > 0 && estimate <= o.left + 0.005;
  };
  // null when allowed, else a message saying why not
  async function capBlock() {
    const out = bank ? await bank.block(who(), "ai", 0, 0) : null; // the bank's AI credits nearly out stops paid work too
    if (out) return out;
    const cap = Number(getCap()) || 0;
    if (!cap) return null;
    const used = await capUsed();
    if (used < cap || overrideAllows(Math.max(0, Number(getPending()) || 0))) return null;
    return `Monthly spending cap reached: $${used.toFixed(2)} of $${cap.toFixed(2)} used. It resets on the 9th. ${HOW}`;
  }
  // Video spend today and this week (user's time zone), plus videos still being made (their estimated price)
  function limits(now = Date.now()) {
    const L = getLimits() || {}, tz = L.tz || "Australia/Sydney";
    const months = [...new Set([monthKey(new Date(now)), monthKey(new Date(now - 8 * 864e5))])];
    const rows = months.flatMap((m) => read(m)).filter(isVideoRow);
    const today = localDay(now, tz), ws = weekStart(now, tz);
    let day = 0, week = 0;
    for (const r of rows) { const d = localDay(r.t, tz); if (d === today) day += r.cost; if (d >= ws) week += r.cost; }
    return { tz, dailyCap: Number(L.dailyCap) || 0, weeklyCap: Number(L.weeklyCap) || 0, today: +day.toFixed(4), week: +week.toFixed(4), pending: +Math.max(0, Number(getPending()) || 0).toFixed(4), weekStart: ws };
  }
  // null when this video may start, else a message saying why not. estimate = what it should cost; extra = videos being
  // submitted right now that are not in the pending count yet.
  function videoBlock(estimate = 0, extra = 0, now = Date.now()) {
    const u = limits(now), e = Math.max(0, Number(estimate) || 0), pend = u.pending + Math.max(0, Number(extra) || 0), eps = 0.005;
    const city = u.tz.split("/").pop().replace(/_/g, " "), $ = (n) => "$" + n.toFixed(2);
    const check = (cap, used, Name, name, when, resets) => {
      if (!(cap > 0)) return null;
      if (e > cap + eps) return `This video costs about ${$(e)}, more than the whole ${name} video limit of ${$(cap)}. Pick a cheaper model or a shorter clip, or raise the limit in Settings.`;
      if (used + pend + e > cap + eps || used + pend >= cap - eps)
        return `${Name} video limit reached: ${$(used)} of ${$(cap)} used ${when}${pend > 0.005 ? ` (plus about ${$(pend)} for videos still being made)` : ""}. This one costs about ${$(e)}. ${resets} You can change the limit in Settings.`;
      return null;
    };
    const why = check(u.dailyCap, u.today, "Daily", "daily", "today", `It resets at midnight (${city} time).`) ||
      check(u.weeklyCap, u.week, "Weekly", "weekly", "this week", `It resets on Wednesday (${city} time).`);
    if (why && !overrideAllows(pend + e, now)) return `${why} ${HOW}`;
    return bank ? bank.blockAnyNow(who(), e, pend) : null; // a video never starts when the bank can't pay for it
  }
  // the smallest room any limit still leaves, for work that should not start unless it can finish: { usd, name } or null (no limit, or overridden)
  async function room() {
    if (overrideAllows(Math.max(0, Number(getPending()) || 0))) return null;
    const x = limits(), cap = Number(getCap()) || 0, all = [];
    if (x.dailyCap) all.push({ name: "daily video limit", usd: x.dailyCap - x.today - x.pending });
    if (x.weeklyCap) all.push({ name: "weekly video limit", usd: x.weeklyCap - x.week - x.pending });
    if (cap) all.push({ name: "monthly cap", usd: cap - await capUsed() - x.pending });
    if (bank) { await bank.pool(); const r = bank.roomUsd(); if (r != null) all.push({ name: "credits in the bank", usd: r - x.pending }); }
    return all.sort((a, b) => a.usd - b.usd)[0] || null;
  }
  return { log, runTotal, room, read, openrouter, monthTotal, capUsed, override, startOverride, capBlock, summarise, monthKey, limits, videoBlock };
}

module.exports = { createSpend, summarise, monthKey, TTS_PER_SEC, localDay, weekStart, periodStart };
