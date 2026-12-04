// Where the Intelligence Core keeps what it knows: three collections (experiences, the lesson rule book, meta) in JSON
// files under data/intelligence/. With DATABASE_URL set they are mirrored to PostgreSQL too; the files stay the working
// copy, so a database that is slow, down or missing never stops the app or loses a record.
const path = require("path");
const { persistentMap } = require("../store");

const TABLE = "vd0_intelligence";
const SCHEMA = `CREATE TABLE IF NOT EXISTS ${TABLE} (space text NOT NULL, kind text NOT NULL, id text NOT NULL, data jsonb NOT NULL, updated_at bigint NOT NULL, PRIMARY KEY (space, kind, id))`;

function createStore(dir, { db = null, space = "owner", max = 5000, syncMs = 2000 } = {}) {
  const base = path.join(dir, "intelligence");
  const maps = {
    experience: persistentMap(path.join(base, "experiences.json"), { max }),
    lesson: persistentMap(path.join(base, "lessons.json"), { max: 20 }),
    meta: persistentMap(path.join(base, "meta.json"), { max: 200 }),
  };
  const dirty = new Map(); // "kind\nid" -> [kind, id]
  let timer = null, dbError = null, ready = null, running = null;
  const mark = (kind, id) => {
    if (!db) return;
    dirty.set(kind + "\n" + id, [kind, id]);
    if (!timer) { timer = setTimeout(() => { timer = null; sync(); }, syncMs); timer.unref?.(); }
  };
  // first contact: make the table, take what is newer there, and send what is newer here
  const load = async () => {
    await db.query(SCHEMA);
    const { rows } = await db.query(`SELECT kind, id, data FROM ${TABLE} WHERE space = $1 ORDER BY updated_at`, [space]);
    const there = new Map();
    for (const r of rows) {
      if (!maps[r.kind]) continue;
      const data = typeof r.data === "string" ? JSON.parse(r.data) : r.data;
      there.set(r.kind + "\n" + r.id, data.updatedAt || 0);
      const here = maps[r.kind].get(r.id);
      if (!here || (data.updatedAt || 0) > (here.updatedAt || 0)) maps[r.kind].set(r.id, data);
    }
    for (const [kind, m] of Object.entries(maps)) for (const [id, v] of m) if (!((there.get(kind + "\n" + id) ?? -1) >= (v.updatedAt || 0))) mark(kind, id);
  };
  const start = () => ready || (ready = load().catch((e) => { ready = null; throw e; }));
  async function push() {
    try {
      await start();
      for (const [key, [kind, id]] of [...dirty]) {
        const v = maps[kind].get(id);
        dirty.delete(key);
        try {
          if (v) await db.query(`INSERT INTO ${TABLE} (space, kind, id, data, updated_at) VALUES ($1,$2,$3,$4::jsonb,$5) ON CONFLICT (space, kind, id) DO UPDATE SET data = EXCLUDED.data, updated_at = EXCLUDED.updated_at`, [space, kind, id, JSON.stringify(v), v.updatedAt || 0]);
          else await db.query(`DELETE FROM ${TABLE} WHERE space = $1 AND kind = $2 AND id = $3`, [space, kind, id]);
        } catch (e) { dirty.set(key, [kind, id]); throw e; }
      }
      dbError = null;
    } catch (e) { dbError = e.message; console.error("intelligence database:", e.message, "(kept in the local file)"); }
    return { ok: !dbError, pending: dirty.size };
  }
  // one sync at a time; a call during one waits for it and then sends what is left
  async function sync() {
    if (!db) return { ok: true, pending: 0 };
    while (running) await running;
    running = push();
    try { return await running; } finally { running = null; }
  }
  if (db) sync();
  return {
    get: (kind, id) => maps[kind].get(id) || null,
    put: (kind, id, value) => { const v = { ...value, updatedAt: Date.now() }; maps[kind].set(id, v); mark(kind, id); return v; },
    del: (kind, id) => { maps[kind].delete(id); mark(kind, id); },
    all: (kind) => [...maps[kind].values()],
    flush: () => Object.values(maps).forEach((m) => m.flush()),
    sync,
    status: () => ({ file: true, database: !!db, databaseError: dbError, pending: dirty.size }),
  };
}

module.exports = { createStore, TABLE };
