// Core's own database. It only ever connects to CORE_DATABASE_URL, a copy the owner makes for it, and refuses to run when
// that points at the app's real database. Reads run in a read-only transaction; a change is one statement, in a
// transaction that is rolled back when it touches too many rows, and every change is written to a log file.
const fs = require("fs");
const path = require("path");

const MAX_ROWS = 100, MAX_CHANGED = 500;
function target(url) {
  try {
    const u = new URL(String(url).trim());
    // Neon and Supabase reach one database through a pooled and a direct host name
    const host = u.hostname.toLowerCase().replace(/-pooler(?=\.)/, "");
    return `${host}${decodeURIComponent(u.pathname).replace(/\/+$/, "")}`;
  } catch { return null; }
}
function problem(env = process.env) {
  const url = String(env.CORE_DATABASE_URL || "").trim();
  if (!url) return "No database is connected for Core yet. The owner adds a copy of their database as CORE_DATABASE_URL on the server.";
  const t = target(url);
  if (!t) return "CORE_DATABASE_URL is not a valid postgres:// address.";
  for (const k of ["DATABASE_URL", "DATABASE_URL_MIRROR"]) if (env[k] && target(env[k]) === t) return `CORE_DATABASE_URL points at the same database as ${k}. Core will not touch the real database: give it a separate copy.`;
  return null;
}
// what a statement is allowed to be, judged without its comments and quoted text
function refuse(sql, write) {
  const bare = String(sql || "").replace(/--[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^']|'')*'|"(?:[^"]|"")*"/g, " ").trim().replace(/;\s*$/, "");
  if (!bare) return "Send one SQL statement.";
  if (bare.includes(";") || /\$\w*\$/.test(bare)) return "One plain statement at a time.";
  if (!write) return /^(select|with|explain|show)\b/i.test(bare) ? null : "db_query only reads. Use db_change to change data.";
  if (!/^(insert\s+into|update|delete\s+from|create\s+table|create\s+index|alter\s+table)\b/i.test(bare)) return "Allowed changes: INSERT, UPDATE, DELETE, CREATE TABLE, CREATE INDEX, ALTER TABLE ... ADD.";
  if (/^(update|delete)/i.test(bare) && !/\bwhere\b/i.test(bare)) return "An UPDATE or DELETE needs a WHERE, so it can't hit the whole table.";
  if (/^alter/i.test(bare) && /\b(drop|rename)\b/i.test(bare)) return "Core may add to a table's shape but not drop or rename parts of it.";
  if (/\b(truncate|drop|grant|revoke|copy)\b/i.test(bare)) return "That statement is not allowed for Core.";
  return null;
}

function createCoreDb({ env = process.env, logFile, connect } = {}) {
  let pool = null;
  const get = () => {
    if (!pool) {
      if (connect) pool = connect(env.CORE_DATABASE_URL);
      else {
        const { Pool } = require("pg");
        pool = new Pool({ connectionString: String(env.CORE_DATABASE_URL).trim(), max: 2, idleTimeoutMillis: 30000, connectionTimeoutMillis: 10000 });
        pool.on("error", (e) => console.error("core database:", e.message));
      }
    }
    return pool;
  };
  async function tx(readOnly, work) {
    const c = await get().connect();
    try {
      await c.query(readOnly ? "BEGIN TRANSACTION READ ONLY" : "BEGIN");
      await c.query("SET LOCAL statement_timeout = '10s'");
      const r = await work(c);
      await c.query(readOnly || r.rollback ? "ROLLBACK" : "COMMIT");
      return r.out;
    } catch (e) { await c.query("ROLLBACK").catch(() => {}); throw e; }
    finally { c.release(); }
  }
  const run = async (name, a) => {
    const no = problem(env);
    if (no) return { error: no };
    try {
      if (name === "db_tables") return await tx(true, async (c) => {
        const r = await c.query("SELECT table_schema, table_name, column_name, data_type FROM information_schema.columns WHERE table_schema NOT IN ('pg_catalog','information_schema') ORDER BY 1, 2, ordinal_position LIMIT 800");
        const t = {};
        for (const x of r.rows) (t[x.table_schema === "public" ? x.table_name : x.table_schema + "." + x.table_name] ||= []).push(x.column_name + " " + x.data_type);
        return { out: { count: Object.keys(t).length, tables: t } };
      });
      const sql = String(a.sql || ""), write = name === "db_change", bad = refuse(sql, write);
      if (bad) return { error: bad };
      if (!write) return await tx(true, async (c) => {
        const r = await c.query({ text: sql, values: [], queryMode: "extended" });
        return { out: { count: r.rows.length, rows: r.rows.slice(0, MAX_ROWS), note: r.rows.length > MAX_ROWS ? `Only the first ${MAX_ROWS} rows are shown.` : undefined } };
      });
      return await tx(false, async (c) => {
        const r = await c.query({ text: sql, values: [], queryMode: "extended" }), n = r.rowCount || 0;
        if (n > MAX_CHANGED) return { rollback: true, out: { error: `That would change ${n} rows (the limit is ${MAX_CHANGED}), so nothing was changed. Narrow the WHERE.` } };
        if (logFile) { try { fs.mkdirSync(path.dirname(logFile), { recursive: true }); fs.appendFileSync(logFile, JSON.stringify({ t: new Date().toISOString(), why: String(a.why || "").slice(0, 300), sql: sql.slice(0, 4000), rows: n }) + "\n"); } catch (e) { console.error("core database log:", e.message); } }
        return { out: { done: true, command: r.command, rows_changed: n } };
      });
    } catch (e) { return { error: String(e.message || e).slice(0, 300) }; }
  };
  return { run, problem: () => problem(env) };
}

const fn = (name, description, properties = {}, required = []) => ({ type: "function", function: { name, description, parameters: { type: "object", properties, required } } });
const TOOLS = [
  fn("db_tables", "List the tables and columns in your own copy of the owner's database. Call it before db_query or db_change so you use real names."),
  fn("db_query", "Read from your own copy of the owner's database with one SELECT. Up to 100 rows come back.", { sql: { type: "string" } }, ["sql"]),
  fn("db_change", "Change your own copy of the owner's database with one statement (INSERT, UPDATE or DELETE with a WHERE, CREATE TABLE, CREATE INDEX, ALTER TABLE ADD). It never touches their real database. Only when the owner asked for the change; say afterwards what you changed and how many rows.", { sql: { type: "string" }, why: { type: "string", description: "the owner's request, in a few words" } }, ["sql", "why"]),
];

module.exports = { createCoreDb, TOOLS, problem, refuse, target };
