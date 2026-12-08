// Every AI text/vision call and every test run, with how it went, so we can see what to improve.
// Kept in data/outcomes.jsonl and, with DATABASE_URL, in the vd0_outcomes table. No prompts, pictures or keys are stored.
// It only records and reports: it never changes a model or provider by itself.
const fs = require("fs");
const path = require("path");

const TABLE = "vd0_outcomes";
let file = null, db = null, ready = null, queue = Promise.resolve();

function init({ dir, database = null }) {
  fs.mkdirSync(dir, { recursive: true });
  file = path.join(dir, "outcomes.jsonl"); db = database; ready = null;
}
const table = () => (ready ||= db.query(`CREATE TABLE IF NOT EXISTS ${TABLE} (id BIGSERIAL PRIMARY KEY, t BIGINT NOT NULL, kind TEXT NOT NULL, data JSONB NOT NULL)`).catch((e) => { ready = null; throw e; }));

// never throws and never makes the caller wait
function record(kind, data) {
  if (!file) return queue;
  const row = { t: Date.now(), kind, ...data };
  try { fs.appendFileSync(file, JSON.stringify(row) + "\n"); } catch (e) { console.error("outcomes:", e.message); }
  if (db) queue = queue.then(async () => { await table(); await db.query(`INSERT INTO ${TABLE} (t, kind, data) VALUES ($1,$2,$3::jsonb)`, [row.t, kind, JSON.stringify(row)]); })
    .catch((e) => console.error("outcomes database:", e.message, "(kept in the local file)"));
  return queue;
}

async function rows(limit = 3000) {
  if (db) {
    try {
      await table();
      const r = await db.query(`SELECT data FROM ${TABLE} ORDER BY t DESC LIMIT $1`, [limit]);
      return { from: "database", items: r.rows.map((x) => x.data).reverse() };
    } catch (e) { console.error("outcomes database:", e.message); }
  }
  let lines = [];
  try { lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean).slice(-limit); } catch {}
  return { from: "this computer", items: lines.flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }) };
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
function report(items) {
  const groups = new Map();
  for (const r of items.filter((x) => x.kind === "call")) {
    const k = [r.task, r.provider, r.model].join("|");
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  const calls = [...groups.values()].map((g) => {
    const ok = g.filter((r) => r.ok), why = {};
    for (const r of g) if (!r.ok && r.why) why[r.why] = (why[r.why] || 0) + 1;
    return { task: g[0].task, provider: g[0].provider, model: g[0].model, calls: g.length, success: Math.round((100 * ok.length) / g.length),
      ms: median(ok.map((r) => r.ms)), cost: +g.reduce((a, r) => a + (r.cost || 0), 0).toFixed(5), why: Object.entries(why).sort((a, b) => b[1] - a[1])[0]?.[0] || "" };
  }).sort((a, b) => a.task.localeCompare(b.task) || b.calls - a.calls);
  const run = items.filter((x) => x.kind === "test").at(-1) || null;
  const improve = [];
  if (run?.failed) improve.push(`Fix ${run.failed} failing test${run.failed > 1 ? "s" : ""}: ${run.failures.slice(0, 3).join("; ")}.`);
  // nothing is judged on fewer than 5 calls
  for (const c of calls.filter((x) => x.calls >= 5)) {
    if (c.success < 90) improve.push(`${c.model} (${c.task}) fails ${100 - c.success}% of the time${c.why ? `, mostly ${c.why}` : ""}.`);
    const best = calls.filter((x) => x.task === c.task && x.calls >= 5 && x.success >= 90 && x.ms != null).sort((a, b) => a.ms - b.ms)[0];
    if (best && best !== c && c.ms > best.ms * 2) improve.push(`${c.model} is slow for ${c.task}: ${(c.ms / 1000).toFixed(1)}s, against ${(best.ms / 1000).toFixed(1)}s for ${best.model}.`);
  }
  return { calls, tests: run && { t: run.t, passed: run.passed, failed: run.failed, skipped: run.skipped }, improve };
}
async function summary() {
  const { from, items } = await rows();
  return { from, ...report(items) };
}

module.exports = { init, record, rows, report, summary };
