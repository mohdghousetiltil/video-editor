// Core's project memory: a running record for each piece of work that lasts longer than one chat (a campaign, an
// influencer's look, a product's research, a series). Core writes to it with project_note; before it answers, the
// projects the message is about are put in its instructions, so work carries on across chats. One JSON file, no AI call.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const TYPES = ["note", "decision", "open", "resolved"];
const KINDS = ["campaign", "influencer", "product", "series", "other"];
const MAX_PROJECTS = 40, MAX_ENTRIES = 60, DONE_KEEP = 30 * 864e5;
const STOP = new Set("the a an and or of to in on for with my our your this that ad ads video videos campaign project new".split(" "));
const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const keyWords = (s) => norm(s).split(" ").filter((w) => w.length >= 3 && !STOP.has(w));
const short = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };

function createProjects(DATA, { now = () => Date.now() } = {}) {
  const file = path.join(DATA, "agent", "projects.json");
  const load = () => { try { const v = JSON.parse(fs.readFileSync(file, "utf8")); return Array.isArray(v) ? v : []; } catch { return []; } };
  const write = (list) => {
    const t = now();
    list = list.filter((p) => p.status !== "done" || t - (p.updated || 0) < DONE_KEEP).sort((a, b) => b.updated - a.updated).slice(0, MAX_PROJECTS);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + ".tmp", JSON.stringify(list, null, 1)); fs.renameSync(file + ".tmp", file);
  };
  // the same project whatever words it is called by: exact name first, then all of its key words in the given name
  const find = (list, name) => {
    const n = norm(name); if (!n) return null;
    return list.find((p) => p.id === name) || list.find((p) => norm(p.name) === n)
      || list.find((p) => { const k = keyWords(p.name); return k.length && k.every((w) => n.includes(w)); })
      || list.find((p) => { const k = keyWords(name); return k.length && k.every((w) => norm(p.name).includes(w)); }) || null;
  };

  function note({ project, text, type = "note", kind = "other" } = {}) {
    const name = short(project, 80), t = short(text, 400);
    if (name.length < 3) return { ok: false, reason: "Give the project a name (for example \"Backpack campaign\")." };
    if (t.length < 4) return { ok: false, reason: "Nothing to write down." };
    const list = load(); let p = find(list, name);
    if (!p) { p = { id: "p" + crypto.randomBytes(5).toString("hex"), name, kind: KINDS.includes(kind) ? kind : "other", status: "active", created: now(), updated: now(), entries: [] }; list.push(p); }
    const ty = TYPES.includes(type) ? type : "note";
    // a resolved item closes the open item it is about
    if (ty === "resolved") { const k = keyWords(t); const o = p.entries.find((e) => e.type === "open" && !e.closed && k.some((w) => norm(e.text).includes(w))); if (o) o.closed = now(); }
    // a decision that changes an earlier one keeps the old one, marked replaced, so the history stays
    if (ty === "decision") { const k = keyWords(t).slice(0, 3); for (const e of p.entries) if (e.type === "decision" && !e.replaced && k.length && k.filter((w) => norm(e.text).includes(w)).length >= 2) e.replaced = now(); }
    if (!p.entries.some((e) => e.type === ty && norm(e.text) === norm(t))) p.entries.push({ at: now(), type: ty, text: t });
    p.entries = p.entries.slice(-MAX_ENTRIES); p.updated = now(); p.status = "active";
    write(list);
    return { ok: true, project: p.name, id: p.id, entries: p.entries.length };
  }

  const view = (p, n = 6) => ({ id: p.id, name: p.name, kind: p.kind, status: p.status, updated: new Date(p.updated).toISOString().slice(0, 10),
    decisions: p.entries.filter((e) => e.type === "decision" && !e.replaced).slice(-n).map((e) => e.text),
    open: p.entries.filter((e) => e.type === "open" && !e.closed).slice(-n).map((e) => e.text),
    notes: p.entries.filter((e) => e.type === "note").slice(-n).map((e) => e.text) });
  const get = (name) => { const p = find(load(), name); return p ? { ...view(p, 20), entries: p.entries } : null; };
  const list = ({ all = false } = {}) => load().filter((p) => all || p.status === "active").sort((a, b) => b.updated - a.updated).map((p) => view(p, 3));

  // what Core is given before it answers: the projects this message is about, briefly, and the names of the others
  function relevant(message) {
    const m = norm(message), active = load().filter((p) => p.status === "active");
    const about = active.filter((p) => keyWords(p.name).some((w) => w.length >= 4 && m.includes(w))).slice(0, 2);
    return { about: about.map((p) => view(p, 4)), others: active.filter((p) => !about.includes(p)).slice(0, 8).map((p) => p.name) };
  }
  const contextText = ({ about, others }) => {
    if (!about.length && !others.length) return "";
    const lines = ["ONGOING PROJECTS (your running record across chats; keep it current with project_note: decisions, open problems, what was resolved)."];
    for (const p of about) {
      lines.push(`- ${p.name} (${p.kind}, last touched ${p.updated})`);
      if (p.decisions.length) lines.push("  decided: " + p.decisions.join(" | "));
      if (p.open.length) lines.push("  still open: " + p.open.join(" | "));
      if (p.notes.length) lines.push("  notes: " + p.notes.join(" | "));
    }
    if (others.length) lines.push("Other active projects: " + others.join(", ") + ". Call project_open for one when the owner means it.");
    return lines.join("\n");
  };

  // the memory panel: the owner can close a project, delete one, or remove one line from it
  function change({ id, action, at }) {
    const all = load(), p = all.find((x) => x.id === id);
    if (!p) return { ok: false, reason: "That project is gone." };
    if (action === "done") { p.status = "done"; p.updated = now(); }
    else if (action === "reopen") { p.status = "active"; p.updated = now(); }
    else if (action === "delete") all.splice(all.indexOf(p), 1);
    else if (action === "remove") { const i = p.entries.findIndex((e) => e.at === Number(at)); if (i < 0) return { ok: false, reason: "That line is gone." }; p.entries.splice(i, 1); }
    else return { ok: false, reason: "Unknown change." };
    write(all); return { ok: true };
  }

  return { note, get, list, relevant, contextText, change };
}

module.exports = { createProjects, TYPES, KINDS };
