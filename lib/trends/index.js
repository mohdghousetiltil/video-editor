// The trend pipeline: plan -> call the social provider within its budget -> normalise -> merge duplicates ->
// score -> save. Nothing here writes to a social account, and a failing call never stops the rest of a run.
const path = require("path");
const crypto = require("crypto");
const { persistentMap } = require("../store");
const { normalize, itemsOf } = require("./normalize");
const { rank } = require("./score");
const { createLimiter } = require("./limiter");

const DEFAULT_NICHES = [
  { name: "stories", platforms: ["tiktok", "youtube"], queries: ["short story twist ending", "ai short film"] },
  { name: "products", platforms: ["tiktok"], queries: ["tiktok made me buy it", "viral product review"] },
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MAX_WAIT_MS = 120000; // a run waits at most this long for budget, then stops with what it has

function createTrends(DATA, { providers = [], limiter, now = Date.now, wait = sleep } = {}) {
  const dir = path.join(DATA, "trends");
  const posts = persistentMap(path.join(dir, "posts.json"), { max: 5000 });
  const runs = persistentMap(path.join(dir, "runs.json"), { max: 100 });
  const cfg = persistentMap(path.join(dir, "config.json"), { max: 5 });
  const lim = limiter || createLimiter(DATA);
  const provider = (platform) => providers.find((p) => p.platforms.includes(platform) && (p.configured ? p.configured() : true));
  let current = null; // the run in progress

  const getConfig = () => ({ niches: cfg.get("niches") || DEFAULT_NICHES, perQuery: cfg.get("perQuery") || 20, competitors: cfg.get("competitors") || [] });
  function setConfig(b) {
    const niches = (Array.isArray(b.niches) ? b.niches : getConfig().niches).slice(0, 12).map((n) => ({
      name: String(n.name || "").trim().slice(0, 40),
      platforms: [...new Set((n.platforms || []).filter((p) => ["tiktok", "youtube", "reddit"].includes(p)))],
      queries: (n.queries || []).map((q) => String(q).trim().slice(0, 100)).filter(Boolean).slice(0, 10),
    })).filter((n) => n.name && n.platforms.length && n.queries.length);
    cfg.set("niches", niches);
    if (Array.isArray(b.competitors)) cfg.set("competitors", [...new Set(b.competitors.map((c) => String(c).trim().slice(0, 60)).filter(Boolean))].slice(0, 10));
    if (b.perQuery) cfg.set("perQuery", Math.max(5, Math.min(50, +b.perQuery || 20)));
    return getConfig();
  }

  // one provider call: budget first, then up to three tries for rate limits and server errors
  async function limited(fn) {
    const w = lim.waitMs();
    if (w > MAX_WAIT_MS) { const e = new Error(`Call budget used up; next call possible in ${Math.ceil(w / 60000)} min`); e.code = "BUDGET"; throw e; }
    if (w > 0) await wait(w + 50);
    let last;
    for (let i = 0; i < 3; i++) {
      if (!lim.take()) { const e = new Error("Call budget used up"); e.code = "BUDGET"; throw e; }
      try { return await fn(); } catch (e) {
        last = e;
        if (["NO_KEY", "AUTH", "BALANCE", "BLOCKED"].includes(e.code) || (e.status && e.status < 500 && e.status !== 429)) throw e; // retrying won't help
        await wait(Math.min(30000, (e.retryAfter || 0) * 1000 || 1000 * 3 ** i));
      }
    }
    throw last;
  }

  function merge(p, t) {
    const old = posts.get(p.key);
    if (!old) { posts.set(p.key, { ...p, firstSeen: t, lastSeen: t, niches: p.niches || [], snaps: [{ t, views: p.views, likes: p.likes }] }); return "new"; }
    const snaps = [...(old.snaps || []), { t, views: p.views, likes: p.likes }].slice(-20);
    posts.set(p.key, { ...old, ...p, transcript: p.transcript || old.transcript || null, firstSeen: old.firstSeen, lastSeen: t,
      niches: [...new Set([...(old.niches || []), ...(p.niches || [])])], snaps, score: old.score, raw: old.raw });
    return "updated";
  }

  async function execute(run, only) {
    const conf = getConfig();
    const tasks = [];
    for (const n of conf.niches) if (!only || only === n.name) for (const platform of n.platforms) for (const query of n.queries) tasks.push({ niche: n.name, platform, query });
    run.tasks = tasks.length;
    for (const task of tasks) {
      const prov = provider(task.platform);
      if (!prov) { run.errors.push({ ...task, error: "No provider is set up for " + task.platform }); run.failed++; continue; }
      try {
        const res = await limited(() => prov.search({ platform: task.platform, query: task.query, limit: conf.perQuery }));
        const list = itemsOf(res).map((r) => normalize(task.platform, r)).filter(Boolean);
        if (!list.length) run.empty++;
        const t = now();
        for (const p of list) run[merge({ ...p, niches: [task.niche] }, t)]++;
        run.ok++;
      } catch (e) {
        run.errors.push({ ...task, error: String(e.message).slice(0, 200) }); run.failed++;
        if (e.code === "BUDGET") { run.stopped = "budget"; break; }
        if (["NO_KEY", "AUTH", "BALANCE"].includes(e.code)) { run.stopped = e.code === "BALANCE" ? "no balance" : e.code === "AUTH" ? "key refused" : "no key"; break; }
      }
    }
    // score everything we hold, so a post's rank always reflects the latest picture
    const all = rank([...posts.values()], now());
    for (const p of all) posts.set(p.key, p);
    // transcripts for the few best YouTube posts that have none (budget permitting)
    const want = all.filter((p) => p.platform === "youtube" && p.score >= 80 && !p.transcript).sort((a, b) => b.score - a.score).slice(0, 3);
    for (const p of want) {
      const prov = providers.find((x) => x.transcript && (x.configured ? x.configured() : true));
      if (!prov || run.stopped) break;
      try { const r = await limited(() => prov.transcript({ id: p.id, url: p.url })); const text = typeof r === "string" ? r : r?.transcript || r?.text || (Array.isArray(r?.items) ? r.items.map((x) => x.text).join(" ") : "");
        if (text) { posts.set(p.key, { ...posts.get(p.key), transcript: String(text).replace(/\s+/g, " ").slice(0, 6000) }); run.transcripts++; } } catch (e) { run.errors.push({ platform: "youtube", id: p.id, error: "transcript: " + String(e.message).slice(0, 120) }); }
    }
  }

  // start a run in the background; a second request while one is running gets the running one back
  function start(only) {
    if (current) return current.run;
    const run = { id: "run-" + crypto.randomBytes(4).toString("hex"), startedAt: now(), status: "running", only: only || null, tasks: 0, ok: 0, failed: 0, empty: 0, new: 0, updated: 0, transcripts: 0, errors: [], stopped: null };
    runs.set(run.id, run);
    current = { run, done: execute(run, only).catch((e) => { run.errors.push({ error: String(e.message).slice(0, 200) }); run.failed++; })
      .finally(() => { run.status = run.stopped ? "partial" : run.failed && !run.ok ? "failed" : "done"; run.endedAt = now(); runs.set(run.id, run); posts.save(); current = null; }) };
    return run;
  }
  const idle = () => (current ? current.done : Promise.resolve());

  function list({ platform, niche, minScore = 0, sort = "score", limit = 50, q } = {}) {
    const needle = String(q || "").toLowerCase();
    const by = { score: (a, b) => b.score - a.score, views: (a, b) => b.views - a.views, new: (a, b) => (b.postedAt || 0) - (a.postedAt || 0) };
    return [...posts.values()]
      .filter((p) => (!platform || p.platform === platform) && (!niche || (p.niches || []).includes(niche)) && (p.score || 0) >= minScore)
      .filter((p) => !needle || [p.title, p.author, ...(p.tags || [])].some((x) => String(x || "").toLowerCase().includes(needle)))
      .sort(by[sort] || by.score).slice(0, Math.max(1, Math.min(500, +limit || 50)))
      .map(({ snaps, raw, ...rest }) => rest);
  }
  function status() {
    const all = [...runs.values()].sort((a, b) => b.startedAt - a.startedAt);
    const last = all[0] ? { ...all[0], errors: all[0].errors.slice(0, 10) } : null;
    return { providers: providers.map((p) => ({ name: p.name, platforms: p.platforms, configured: p.configured ? p.configured() : true })),
      budget: lim.usage(), posts: posts.size, running: current ? current.run.id : null, last, config: getConfig() };
  }
  // one real call, returned untouched next to what the pipeline makes of it: how a provider's format is checked
  async function probe({ platform = "tiktok", query = "story" } = {}) {
    const prov = provider(platform);
    if (!prov) throw Object.assign(new Error("No provider is set up for " + platform), { status: 400 });
    const res = await limited(() => prov.search({ platform, query, limit: 3 }));
    const items = itemsOf(res);
    return { raw: res, found: items.length, normalized: items.slice(0, 3).map((r) => normalize(platform, r)) };
  }
  // one live search for the Scripts agent: saved like any run's results, and counted against the same call budget
  async function lookup({ platform, query, limit = 10 }) {
    const prov = provider(platform);
    if (!prov) throw Object.assign(new Error("No provider is set up for " + platform), { status: 400 });
    const res = await limited(() => prov.search({ platform, query: String(query).slice(0, 200), limit }));
    const t = now(), keys = [];
    for (const r of itemsOf(res)) { const p = normalize(platform, r); if (p) { merge({ ...p, niches: ["lookup"] }, t); keys.push(p.key); } }
    const all = rank([...posts.values()], t);
    for (const p of all) posts.set(p.key, p);
    posts.save();
    return keys.map((k) => posts.get(k)).filter(Boolean).sort((a, b) => b.score - a.score).map(({ snaps, raw, ...rest }) => rest);
  }
  // the words of one post: what is saved, or (YouTube only) fetched once and saved
  async function transcriptOf(key) {
    const p = posts.get(key) || posts.get(`youtube:${key}`);
    if (!p) throw Object.assign(new Error("No saved post with that id"), { status: 404 });
    if (p.transcript) return p.transcript;
    const prov = p.platform === "youtube" && providers.find((x) => x.transcript && (x.configured ? x.configured() : true));
    if (!prov) return null;
    const r = await limited(() => prov.transcript({ id: p.id, url: p.url }));
    const text = String(typeof r === "string" ? r : r?.text || r?.transcript || "").replace(/\s+/g, " ").slice(0, 6000);
    if (text) { posts.set(p.key, { ...p, transcript: text }); posts.save(); }
    return text || null;
  }
  return { getConfig, setConfig, start, idle, list, status, probe, lookup, transcriptOf, runs: () => [...runs.values()].sort((a, b) => b.startedAt - a.startedAt).slice(0, 30), flush: () => { posts.flush(); runs.flush(); cfg.flush(); lim.flush(); } };
}
const make = (DATA, opts) => createTrends(DATA, opts);
module.exports = make; module.exports.createTrends = createTrends; module.exports.DEFAULT_NICHES = DEFAULT_NICHES;
