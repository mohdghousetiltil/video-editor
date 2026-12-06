// Where the Intelligence Core keeps what it knows: three collections (experiences, the lesson rule book, meta) in JSON
// files under data/intelligence/. With DATABASE_URL set they are mirrored to PostgreSQL too; the files stay the working
// copy, so a database that is slow, down or missing never stops the app or loses a record. What could not be sent is
// sent later (also after a restart), a delete made while the database was away is remembered, and an older copy never
// writes over a newer one.
// Several databases can be given (a local one and a hosted one, say): every one gets every write, each keeps its own
// list of what it has not received yet, so one being down never holds back the other, and when it returns it catches up.
// When they disagree the newer record wins in all of them.
const path = require("path");
const { persistentMap } = require("../store");

const TABLE = "vd0_intelligence";
const SCHEMA = `CREATE TABLE IF NOT EXISTS ${TABLE} (space text NOT NULL, kind text NOT NULL, id text NOT NULL, data jsonb NOT NULL, updated_at bigint NOT NULL, PRIMARY KEY (space, kind, id))`;
const MAX_WAIT = 5 * 60000;

// `db` is one database, or a list of them; each may be { db, name } to be named in the status
const targetsOf = (db) => (Array.isArray(db) ? db : [db]).filter(Boolean).map((x, i) => {
  const t = typeof x.query === "function" ? { db: x } : x;
  return { db: t.db, name: t.name || (i ? `mirror${i > 1 ? i : ""}` : "primary"), dirty: new Map(), there: null, ready: null, error: null, failures: 0 };
});

function createStore(dir, { db = null, space = "owner", max = 5000, syncMs = 2000 } = {}) {
  const base = path.join(dir, "intelligence");
  const maps = {
    experience: persistentMap(path.join(base, "experiences.json"), { max }),
    lesson: persistentMap(path.join(base, "lessons.json"), { max: 20 }),
    meta: persistentMap(path.join(base, "meta.json"), { max: 200 }),
  };
  const targets = targetsOf(db);
  // deletes a database has not heard of yet: without this a restart would bring the deleted records back
  const gone = targets.length ? persistentMap(path.join(base, "deleted.json"), { max: 20000 }) : new Map();
  let timer = null, running = null;
  const later = (ms) => { if (!timer) { timer = setTimeout(() => { timer = null; sync(); }, ms); timer.unref?.(); } };
  const mark = (kind, id, only) => {
    if (!targets.length) return;
    for (const t of only ? [only] : targets) t.dirty.set(kind + "\n" + id, [kind, id]);
    later(syncMs);
  };
  // first contact with one database: make the table and take what is newer there (the records it is missing, or has
  // older, are marked for it once every database that is reachable has been read: see reconcile)
  const load = async (t) => {
    await t.db.query(SCHEMA);
    const { rows } = await t.db.query(`SELECT kind, id, data FROM ${TABLE} WHERE space = $1 ORDER BY updated_at`, [space]);
    const there = new Map();
    for (const r of rows) {
      if (!maps[r.kind]) continue;
      let data;
      try { data = typeof r.data === "string" ? JSON.parse(r.data) : r.data; if (!data || typeof data !== "object") throw new Error("empty"); }
      catch (e) { console.error(`intelligence database: skipped an unreadable row (${r.kind} ${r.id}): ${e.message}`); continue; }
      const key = r.kind + "\n" + r.id;
      there.set(key, data.updatedAt || 0);
      if (gone.has(key) && gone.get(key) >= (data.updatedAt || 0)) continue;
      const here = maps[r.kind].get(r.id);
      if (!here || (data.updatedAt || 0) > (here.updatedAt || 0)) maps[r.kind].set(r.id, data);
    }
    t.there = there;
  };
  // after a database has been read, every database that has been read gets what it is missing or has older
  const reconcile = () => {
    for (const t of targets) {
      if (!t.there) continue;
      for (const key of [...gone.keys()]) { const [kind, id] = key.split("\n"); if (maps[kind]) mark(kind, id, t); }
      for (const [kind, m] of Object.entries(maps)) for (const [id, v] of m) if (!((t.there.get(kind + "\n" + id) ?? -1) >= (v.updatedAt || 0))) mark(kind, id, t);
    }
  };
  const start = (t) => t.ready || (t.ready = load(t).then(reconcile).catch((e) => { t.ready = null; throw e; }));
  async function pushTo(t) {
    await start(t);
    for (const [key, [kind, id]] of [...t.dirty]) {
      const v = maps[kind].get(id);
      t.dirty.delete(key);
      try {
        if (v) {
          await t.db.query(`INSERT INTO ${TABLE} (space, kind, id, data, updated_at) VALUES ($1,$2,$3,$4::jsonb,$5) ON CONFLICT (space, kind, id) DO UPDATE SET data = EXCLUDED.data, updated_at = EXCLUDED.updated_at WHERE ${TABLE}.updated_at <= EXCLUDED.updated_at`, [space, kind, id, JSON.stringify(v), v.updatedAt || 0]);
          t.there.set(key, v.updatedAt || 0);
        } else {
          await t.db.query(`DELETE FROM ${TABLE} WHERE space = $1 AND kind = $2 AND id = $3 AND updated_at <= $4`, [space, kind, id, gone.get(key) || Date.now()]);
          t.there.delete(key);
          // the delete is remembered until every database has it (one that has not been reached since the start still
          // holds the record, and would bring it back)
          if (targets.every((o) => o.there && !o.dirty.has(key))) gone.delete(key);
        }
      } catch (e) { t.dirty.set(key, [kind, id]); throw e; }
    }
  }
  async function push() {
    let wait = 0;
    // every database is tried whatever the others do; reading a second database can hand the first more to send, so
    // a database that is fine is gone over again while it has something left (a few rounds at most)
    for (let round = 0, todo = targets; todo.length && round < 3; round++) {
      await Promise.all(todo.map(async (t) => {
        try { await pushTo(t); t.error = null; t.failures = 0; }
        catch (e) {
          t.error = e.message; t.failures++;
          console.error(`intelligence database${targets.length > 1 ? " " + t.name : ""}:`, e.message, "(kept in the local file)");
          wait = wait ? Math.min(wait, backoff(t)) : backoff(t);
        }
      }));
      todo = targets.filter((t) => !t.error && t.dirty.size);
    }
    if (wait) later(wait);
    return { ok: targets.every((t) => !t.error), pending: pending() };
  }
  const backoff = (t) => Math.min(MAX_WAIT, Math.max(1000, syncMs) * 2 ** Math.min(t.failures, 10));
  const pending = () => targets.reduce((n, t) => Math.max(n, t.dirty.size), 0);
  // one sync at a time; a call during one waits for it and then sends what is left
  async function sync() {
    if (!targets.length) return { ok: true, pending: 0 };
    while (running) await running;
    running = push();
    try { return await running; } finally { running = null; }
  }
  if (targets.length) sync();
  return {
    get: (kind, id) => maps[kind].get(id) || null,
    put: (kind, id, value) => { const v = { ...value, updatedAt: Date.now() }; maps[kind].set(id, v); if (gone.has(kind + "\n" + id)) gone.delete(kind + "\n" + id); mark(kind, id); return v; },
    del: (kind, id) => { maps[kind].delete(id); if (targets.length) gone.set(kind + "\n" + id, Date.now()); mark(kind, id); },
    all: (kind) => [...maps[kind].values()],
    flush: () => { Object.values(maps).forEach((m) => m.flush()); if (targets.length) gone.flush(); },
    sync,
    status: () => ({
      file: true, database: !!targets.length, databaseError: targets.filter((t) => t.error).map((t) => (targets.length > 1 ? t.name + ": " : "") + t.error).join("; ") || null, pending: pending(),
      databases: targets.map((t) => ({ name: t.name, ok: !t.error, error: t.error, pending: t.dirty.size })),
    }),
  };
}

module.exports = { createStore, TABLE };
