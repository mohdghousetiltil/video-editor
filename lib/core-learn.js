// Core learns from what actually happens, not from guesses. Every approval, stop, post, finished video and failed video
// is one signal (data/agent/signals.jsonl). When the same thing repeats often enough, it becomes a line in brain.md with
// how often it was seen: one anime video is not a preference, five approved realistic ads are. It can also be unlearnt:
// when later signals go the other way, the line is taken out again. Also learns how the owner writes from their chats.
const fs = require("fs");
const path = require("path");

const KEEP = 2000, MIN = 3, SHARE = 0.75;
const short = (s, n) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, n);
const KINDS = ["approved", "stopped", "posted", "made", "failed"];

function createLearn(DATA, { brain, chatsFile = null, now = () => Date.now() } = {}) {
  const file = path.join(DATA, "agent", "signals.jsonl"), metaFile = path.join(DATA, "agent", "learnt.json");
  const read = () => { try { return fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { return []; } };
  const meta = () => { try { return JSON.parse(fs.readFileSync(metaFile, "utf8")) || {}; } catch { return {}; } };
  const saveMeta = (m) => { fs.mkdirSync(path.dirname(metaFile), { recursive: true }); fs.writeFileSync(metaFile, JSON.stringify(m, null, 1)); };

  function record(sig) {
    const s = { at: now(), kind: KINDS.includes(sig && sig.kind) ? sig.kind : null, what: short(sig && sig.what, 30).toLowerCase() || "video",
      style: short(sig && sig.style, 40).toLowerCase(), model: short(sig && sig.model, 60), detail: short(sig && sig.detail, 200) };
    if (!s.kind) return { ok: false };
    fs.mkdirSync(path.dirname(file), { recursive: true });
    let lines = read(); lines.push(s); if (lines.length > KEEP) lines = lines.slice(-KEEP);
    fs.writeFileSync(file, lines.map((x) => JSON.stringify(x)).join("\n") + "\n");
    try { consolidate(); } catch (e) { console.error("core learn:", e.message); }
    return { ok: true };
  }

  // a lesson is written once it is seen MIN times and holds for SHARE of the cases; it is taken back if it stops holding
  function consolidate() {
    if (!brain) return [];
    const sigs = read(), m = meta(); m.lines = m.lines || {};
    const want = {};
    const add = (key, text, section) => { want[key] = { text, section }; };
    const group = (f) => { const g = {}; for (const s of sigs) { const k = f(s); if (k) (g[k] = g[k] || []).push(s); } return g; };
    // styles of video they approve or stop
    for (const [k, list] of Object.entries(group((s) => s.style && ["approved", "stopped"].includes(s.kind) ? s.what + "|" + s.style : null))) {
      const [what, style] = k.split("|"), yes = list.filter((s) => s.kind === "approved").length, no = list.length - yes;
      if (yes >= MIN && yes / list.length >= SHARE) add("style+" + k, `They keep approving ${style} ${what}s (${yes} of ${list.length} times): offer that first.`, "works");
      if (no >= MIN && no / list.length >= SHARE) add("style-" + k, `They keep stopping ${style} ${what}s (${no} of ${list.length} times): don't offer that unless asked.`, "avoid");
    }
    // models that fail for them
    for (const [model, list] of Object.entries(group((s) => s.model && ["made", "failed"].includes(s.kind) ? s.model : null))) {
      const bad = list.filter((s) => s.kind === "failed").length;
      if (bad >= MIN && bad / list.length >= 0.5) add("model-" + model, `${model} failed ${bad} of ${list.length} times for their videos: prefer another model.`, "avoid");
    }
    // what they post, and what never gets finished
    for (const [what, list] of Object.entries(group((s) => ["made", "failed", "posted"].includes(s.kind) ? s.what : null))) {
      const posted = list.filter((s) => s.kind === "posted").length, failed = list.filter((s) => s.kind === "failed").length, made = list.filter((s) => s.kind === "made").length;
      if (posted >= MIN) add("posted-" + what, `They post their ${what}s (${posted} posted so far): offer to post when one is made.`, "works");
      if (failed >= MIN && failed / (failed + made) >= 0.5) add("failed-" + what, `${what}s often fail for them (${failed} of ${failed + made}): check the plan and price before starting one.`, "avoid");
    }
    // how they write to Core, from their own chats
    const style = writingStyle();
    if (style) add("attitude-length", style, "attitude");

    const changed = [];
    m.blocked = m.blocked || {};
    for (const [key, w] of Object.entries(want)) {
      if (m.blocked[key]) continue; // the owner deleted it in the memory panel: never learnt again
      const had = m.lines[key];
      if (had && had.text === w.text) continue;
      if (had) brain.forget(had.text);
      const r = brain.add(w.text, w.section);
      if (r.ok || r.reason === "already remembered") { m.lines[key] = { text: w.text, at: now() }; changed.push(w.text); }
    }
    for (const [key, had] of Object.entries(m.lines)) if (!want[key]) { brain.forget(had.text); delete m.lines[key]; changed.push("unlearnt: " + had.text); }
    if (changed.length) { saveMeta(m); for (const c of changed) try { brain.log("Learnt from results: " + c); } catch {} }
    return changed;
  }

  function writingStyle() {
    if (!chatsFile) return null;
    let chats = []; try { chats = JSON.parse(fs.readFileSync(chatsFile, "utf8")); } catch { return null; }
    const mine = chats.filter((c) => c && !c.del && Array.isArray(c.msgs)).flatMap((c) => c.msgs.filter((x) => x && x.role === "user" && typeof x.content === "string").map((x) => x.content));
    if (mine.length < 20) return null;
    const words = mine.map((t) => t.trim().split(/\s+/).length).sort((a, b) => a - b), med = words[Math.floor(words.length / 2)];
    if (med <= 12) return `Writes short, direct messages (usually about ${med} words): keep replies short, do it rather than ask.`;
    if (med >= 60) return `Writes long, detailed messages (usually about ${med} words): answer every point they raise.`;
    return null;
  }

  // the owner deleted a learnt line: keep it deleted
  function blocked(text) {
    const m = meta(); m.lines = m.lines || {}; m.blocked = m.blocked || {};
    const key = Object.keys(m.lines).find((k) => m.lines[k].text === text); if (!key) return false;
    m.blocked[key] = text; delete m.lines[key]; saveMeta(m); return true;
  }
  const summary = () => { const sigs = read(), c = {}; for (const s of sigs) c[s.kind] = (c[s.kind] || 0) + 1; return { signals: sigs.length, by_kind: c, learnt: Object.values(meta().lines || {}).map((x) => x.text) }; };
  return { record, consolidate, summary, writingStyle, blocked };
}

module.exports = { createLearn, KINDS };
