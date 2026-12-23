// Core's brain: one markdown file (data/agent/brain.md) with what it knows about the owner, what works, what to avoid,
// their rules and a log of what it did on its own. Core reads it before every answer and writes to it when it learns
// something. It lives on the server only; the app never shows it.
const fs = require("fs");
const path = require("path");

const SECTIONS = { about: "About you", attitude: "How you like to work", works: "What works", avoid: "What to avoid", rules: "Rules", log: "Log" };
const MAX_FACTS = 120, MAX_LOG = 60, MAX_BYTES = 60000;
const norm = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

function parse(text) {
  const out = Object.fromEntries(Object.keys(SECTIONS).map((k) => [k, []]));
  let at = "about";
  for (const raw of String(text || "").split(/\r?\n/)) {
    const h = raw.match(/^##\s+(.+?)\s*$/);
    if (h) { at = Object.keys(SECTIONS).find((k) => norm(SECTIONS[k]) === norm(h[1])) || "about"; continue; }
    const t = raw.replace(/^\s*[-*]\s+/, "").trim();
    if (!t || /^#/.test(t)) continue;
    out[at].push(t);
  }
  return out;
}
const render = (s) => "# Core's brain\n\n" + Object.entries(SECTIONS).map(([k, name]) => `## ${name}\n${s[k].map((t) => "- " + t + "\n").join("")}`).join("\n");

function createBrain(DATA, { seed = () => [], now = () => new Date() } = {}) {
  const file = path.join(DATA, "agent", "brain.md");
  const load = () => {
    try { return parse(fs.readFileSync(file, "utf8")); }
    catch { const s = parse(""); s.about = seed(); return s; } // first use: what Core already remembered moves in
  };
  const write = (text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file + ".tmp", text); fs.renameSync(file + ".tmp", file); };
  const facts = (s) => Object.keys(SECTIONS).filter((k) => k !== "log").flatMap((k) => s[k].map((text, i) => ({ section: k, i, text })));
  return {
    file,
    text: () => render(load()),
    replace(text) {
      const t = String(text || "");
      if (Buffer.byteLength(t) > MAX_BYTES) throw Object.assign(new Error("That is too long for the brain file (60 KB)."), { status: 400 });
      write(render(parse(t)));
    },
    add(text, section = "about") {
      const t = String(text || "").replace(/\s+/g, " ").trim().slice(0, 300);
      if (t.length < 8) return { ok: false, reason: "too short to be useful" };
      const k = SECTIONS[section] && section !== "log" ? section : "about", s = load(), all = facts(s);
      if (all.some((x) => norm(x.text) === norm(t))) return { ok: false, reason: "already remembered" };
      if (all.length >= MAX_FACTS) return { ok: false, reason: `the brain is full (${MAX_FACTS} lines): forget one first` };
      s[k].push(t); write(render(s));
      return { ok: true };
    },
    log(line) {
      const s = load();
      s.log.push(now().toISOString().slice(0, 16).replace("T", " ") + " UTC: " + String(line).replace(/\s+/g, " ").trim().slice(0, 300));
      s.log = s.log.slice(-MAX_LOG); write(render(s));
    },
    list: () => facts(load()).map((x, n) => ({ n: n + 1, text: x.text, section: x.section })),
    forget(which) {
      const s = load(), all = facts(s), k = String(which ?? "").trim();
      let hit = /^\d+$/.test(k) ? all[Number(k) - 1] : null;
      if (!hit) hit = all.find((x) => k.length >= 4 && norm(x.text).includes(norm(k)));
      if (!hit) return { ok: false, reason: "nothing matches that" };
      s[hit.section].splice(hit.i, 1); write(render(s));
      return { ok: true, forgot: hit.text };
    },
    promptText() {
      const s = load(), lines = [];
      let n = 0;
      for (const [k, name] of Object.entries(SECTIONS)) {
        if (k === "log") { if (s.log.length) lines.push("What you did lately:", ...s.log.slice(-8).map((t) => "- " + t)); continue; }
        if (s[k].length) lines.push(name + ":", ...s[k].map((t) => `${++n}. ${t}`));
      }
      return lines.length ? "YOUR BRAIN (brain.md: what you know about the owner and have learnt; use it, follow the Rules, do not ask for it again):\n" + lines.join("\n").slice(0, 9000) : "";
    },
  };
}

module.exports = { createBrain, SECTIONS };
