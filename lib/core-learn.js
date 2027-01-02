// Core learns from what actually happens, not from guesses. Every approval, stop, post, finished video and failed video
// is one signal (data/agent/signals.jsonl). When the same thing repeats often enough, it becomes a line in brain.md with
// how often it was seen: one anime video is not a preference, five approved realistic ads are. It can also be unlearnt:
// when later signals go the other way, the line is taken out again. Also learns how the owner writes from their chats.
//
// Personalisation (the Intelligence map's "Quality and personalisation"): the same store, nothing kept twice.
// - Changes the owner asks for again and again ("make it shorter", "closer shots", "less talking") are signals too (kind
//   "changed"), and three of the same become a preference.
// - Every learnt line carries how sure CORE is: what the owner said in so many words (their brain file's own lines) is
//   "very high", their repeated choices and changes "high", what results suggest "medium". Only high and above is shared.
// - Preferences evolve: signals older than six months no longer count, so an old habit fades; of two opposite changes
//   (shorter / longer, closer / wider) the newer one wins and the pair is flagged; a learnt line that goes against something
//   the owner said is flagged and never written (their words win); a line they delete is never learnt again.
// - shared() is the owner's taste as one short brief for Nova's writer, the director and the video requests, so no agent
//   ignores what another learnt; each use is counted, and knowledge() says what happened to approvals after a line was learnt.
const fs = require("fs");
const path = require("path");

const KEEP = 2000, MIN = 3, SHARE = 0.75, DAY = 86400e3, WINDOW = 180 * DAY;
const short = (s, n) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, n);
const KINDS = ["approved", "stopped", "posted", "made", "failed", "changed"];
const RANK = { "very high": 4, high: 3, medium: 2, low: 1 };
// lines learnt before confidence was kept: how sure follows what kind of line it is
const SOURCE_OF = (key) => /^(model|failed)-/.test(key) ? "results" : /^attitude-/.test(key) ? "chats" : /^change-/.test(key) ? "changes" : "choices";
const SURE_OF = { results: "medium", chats: "medium", changes: "high", choices: "high" };

// what the owner asks to change, in their words; each is specific enough that a passing word does not count
const CHANGES = [
  { id: "shorter", re: /\b(make it shorter|shorter|too long|cut it down|trim it)\b/, text: "They often ask for it shorter: keep scripts and videos tight." },
  { id: "longer", re: /\b(make it longer|too short|longer video|more time)\b/, text: "They often ask for it longer: give the story room." },
  { id: "faster", re: /\b(faster|punchier|speed it up|too slow|quicker pace)\b/, text: "They often ask for a faster, punchier pace: a quick hook and no slow build." },
  { id: "slower", re: /\b(rushed|too fast|slow it down|slower|take (its|more) time)\b/, text: "They often say it feels rushed: give each moment time, one action per shot." },
  { id: "more-dialogue", re: /\bmore (dialogue|talking|conversation)\b/, text: "They like more dialogue between the characters." },
  { id: "less-dialogue", re: /\b((less|fewer) (dialogue|talking|lines)|too (much|many) (dialogue|talking|lines))\b/, text: "They prefer less talking: let the pictures tell more of it." },
  { id: "closer", re: /\b(closer|close-?ups?|tighter shots?)\b/, text: "They like closer shots: faces and the product fill the frame." },
  { id: "wider", re: /\b(wider|wide shots?|show more of the (room|place|scene))\b/, text: "They like wider shots that show the place." },
  { id: "more-cuts", re: /\b(more cuts|quicker cuts|cut faster)\b/, text: "They like quicker cuts." },
  { id: "longer-shots", re: /\b(longer shots?|fewer cuts|hold (the|each) shot)\b/, text: "They like longer shots and fewer cuts." },
  { id: "funnier", re: /\b(funnier|more (humou?r|jokes))\b/, text: "They often ask for more humour." },
  { id: "emotional", re: /\b(more (emotion(al)?|heart|feeling)|sweeter)\b/, text: "They often ask for more emotion." },
  { id: "simpler", re: /\b(simpler (words|language)|easier to understand|plain(er)? words)\b/, text: "They like simple, plain words." },
  { id: "realistic", re: /\b(more realistic|look(s)? real|photo-?real)\b/, text: "They want it to look real, not animated or painted." },
  { id: "cinematic", re: /\b(more cinematic|film look)\b/, text: "They like a cinematic, film look." },
  { id: "brighter", re: /\b(brighter|too dark)\b/, text: "They like bright, well-lit pictures." },
  { id: "moodier", re: /\b(moodier|darker mood|more dramatic light(ing)?)\b/, text: "They like moody, dramatic light." },
  { id: "calmer-music", re: /\b((calmer|softer|quieter) music|music (is )?too loud)\b/, text: "They like the music calm and low under the voice." },
  { id: "no-music", re: /\b(no music|without music)\b/, text: "They often ask for no music." },
];
const OPPOSITE = { shorter: "longer", longer: "shorter", faster: "slower", slower: "faster", "more-dialogue": "less-dialogue", "less-dialogue": "more-dialogue",
  closer: "wider", wider: "closer", "more-cuts": "longer-shots", "longer-shots": "more-cuts", brighter: "moodier", moodier: "brighter" };
const changesIn = (text) => { const t = String(text || "").toLowerCase(); return CHANGES.filter((c) => c.re.test(t)).map((c) => c.id); };
// a learnt line that goes against what the owner said: "approving anime" against "never anime", "stopping X" against "always X"
const NEG = /\b(never|no|don'?t|do not|avoid|not|stop)\b/, POS = /\b(always|prefer|love|like|want|only)\b/;
const VISUAL = /\b(look|style|realistic|real|anime|cartoon|cinematic|shot|shots|close|wide|frame|light|lit|bright|dark|moody|camera|colou?r|face|faces|character|product|cuts?)\b/i;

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
  /** The owner asked for a change ("make it shorter", "closer shots"): one "changed" signal for each kind of change in their words. */
  function noteChange(text) {
    const ids = changesIn(text);
    for (const id of ids) record({ kind: "changed", what: id, detail: text });
    return ids;
  }

  // the owner's own lines in their brain file (what they said; not the lines learnt here)
  const stated = (m) => { let all = []; try { all = brain ? brain.list() : []; } catch { all = []; } const mine = new Set(Object.values(m.lines || {}).map((x) => x.text)); return all.filter((x) => x.section !== "log" && !mine.has(x.text)); };
  function clash(text, said) {
    const t = text.toLowerCase(), m = /keep (approving|stopping) ([a-z0-9 -]+?) [a-z]+s \(/.exec(t) || /want it to (look real)/.exec(t);
    const words = (m ? m[2] || "realistic" : t.replace(/^they (often |like |want )?/, "")).split(/\s+/).filter((w) => w.length > 3);
    const positive = !/stopping|prefer less|no music/.test(t);
    for (const s of said) {
      const x = s.text.toLowerCase();
      if (!words.some((w) => x.includes(w))) continue;
      if (positive ? NEG.test(x) && !POS.test(x) : POS.test(x) && !NEG.test(x)) return s.text;
    }
    return null;
  }

  // a lesson is written once it is seen MIN times and holds for SHARE of the cases; it is taken back if it stops holding
  function consolidate() {
    if (!brain) return [];
    const sigs = read().filter((s) => now() - (s.at || 0) <= WINDOW), m = meta(); m.lines = m.lines || {};
    const want = {}, conflicts = [];
    const add = (key, text, section, info) => { want[key] = { text, section, ...info }; };
    const group = (f) => { const g = {}; for (const s of sigs) { const k = f(s); if (k) (g[k] = g[k] || []).push(s); } return g; };
    // styles of video they approve or stop
    for (const [k, list] of Object.entries(group((s) => s.style && ["approved", "stopped"].includes(s.kind) ? s.what + "|" + s.style : null))) {
      const [what, style] = k.split("|"), yes = list.filter((s) => s.kind === "approved").length, no = list.length - yes;
      if (yes >= MIN && yes / list.length >= SHARE) add("style+" + k, `They keep approving ${style} ${what}s (${yes} of ${list.length} times): offer that first.`, "works", { confidence: "high", source: "choices", count: yes });
      if (no >= MIN && no / list.length >= SHARE) add("style-" + k, `They keep stopping ${style} ${what}s (${no} of ${list.length} times): don't offer that unless asked.`, "avoid", { confidence: "high", source: "choices", count: no });
    }
    // models that fail for them
    for (const [model, list] of Object.entries(group((s) => s.model && ["made", "failed"].includes(s.kind) ? s.model : null))) {
      const bad = list.filter((s) => s.kind === "failed").length;
      if (bad >= MIN && bad / list.length >= 0.5) add("model-" + model, `${model} failed ${bad} of ${list.length} times for their videos: prefer another model.`, "avoid", { confidence: "medium", source: "results", count: bad });
    }
    // what they post, and what never gets finished
    for (const [what, list] of Object.entries(group((s) => ["made", "failed", "posted"].includes(s.kind) ? s.what : null))) {
      const posted = list.filter((s) => s.kind === "posted").length, failed = list.filter((s) => s.kind === "failed").length, made = list.filter((s) => s.kind === "made").length;
      if (posted >= MIN) add("posted-" + what, `They post their ${what}s (${posted} posted so far): offer to post when one is made.`, "works", { confidence: "high", source: "choices", count: posted });
      if (failed >= MIN && failed / (failed + made) >= 0.5) add("failed-" + what, `${what}s often fail for them (${failed} of ${failed + made}): check the plan and price before starting one.`, "avoid", { confidence: "medium", source: "results", count: failed });
    }
    // the changes they keep asking for; of two opposite ones, the newer wins and the pair is flagged
    const ch = group((s) => s.kind === "changed" ? s.what : null);
    for (const [id, list] of Object.entries(ch)) {
      const c = CHANGES.find((x) => x.id === id); if (!c || list.length < MIN) continue;
      const opp = ch[OPPOSITE[id]], last = Math.max(...list.map((s) => s.at));
      if (opp && opp.length >= MIN) {
        const oppLast = Math.max(...opp.map((s) => s.at));
        if (oppLast > last) continue;
        conflicts.push({ key: "change-" + id, with: "change-" + OPPOSITE[id], why: `They asked for both "${id}" and "${OPPOSITE[id]}"; the newer one is followed.`, at: now() });
      }
      const [head, ...rest] = c.text.split(": ");
      add("change-" + id, rest.length ? `${head} (${list.length} times): ${rest.join(": ")}` : `${head.replace(/\.$/, "")} (${list.length} times).`, "works", { confidence: "high", source: "changes", count: list.length });
    }
    // how they write to Core, from their own chats
    const style = writingStyle();
    if (style) add("attitude-length", style, "attitude", { confidence: "medium", source: "chats", count: 0 });

    // a learnt line that goes against what the owner said is not written: their words win; the clash is flagged
    const said = stated(m);
    for (const [key, w] of Object.entries(want)) { const c = clash(w.text, said); if (c) { conflicts.push({ key, with: "said", why: `Learnt "${short(w.text, 80)}" but they said "${short(c, 80)}": their words win.`, at: now() }); delete want[key]; } }

    const changed = [];
    m.blocked = m.blocked || {};
    for (const [key, w] of Object.entries(want)) {
      if (m.blocked[key]) continue; // the owner deleted it in the memory panel: never learnt again
      const had = m.lines[key], info = { confidence: w.confidence, source: w.source, count: w.count };
      if (had && had.text === w.text) { m.lines[key] = { ...had, ...info }; continue; }
      if (had) brain.forget(had.text);
      const r = brain.add(w.text, w.section);
      if (r.ok || r.reason === "already remembered") { m.lines[key] = { text: w.text, at: now(), since: had ? had.since || had.at : now(), uses: had ? had.uses || 0 : 0, ...info }; changed.push(w.text); }
    }
    for (const [key, had] of Object.entries(m.lines)) if (!want[key]) { brain.forget(had.text); delete m.lines[key]; changed.push("unlearnt: " + had.text); }
    m.conflicts = conflicts;
    saveMeta(m);
    if (changed.length) for (const c of changed) try { brain.log("Learnt from results: " + c); } catch {}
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

  /** Everything CORE knows about the owner's taste, for the map: what they said, what was learnt, how sure, what it changed. */
  function knowledge() {
    const m = meta(), sigs = read();
    const said = stated(m).filter((x) => ["rules", "works", "avoid", "attitude"].includes(x.section))
      .map((x) => ({ key: "said:" + x.text.slice(0, 40), text: x.text, confidence: "very high", source: "said", section: x.section }));
    const learnt = Object.entries(m.lines || {}).map(([key, l]) => {
      const after = sigs.filter((s) => s.at > (l.since || l.at) && ["approved", "stopped"].includes(s.kind));
      const flagged = (m.conflicts || []).find((c) => c.key === key); // a newer change that won over an older opposite one: followed, and noted
      return { key, text: l.text, confidence: l.confidence || SURE_OF[SOURCE_OF(key)], source: l.source || SOURCE_OF(key), count: l.count || 0, at: l.since || l.at, uses: l.uses || 0, lastUsed: l.lastUsed || null,
        after: { approved: after.filter((s) => s.kind === "approved").length, stopped: after.filter((s) => s.kind === "stopped").length }, note: flagged ? flagged.why : null, agents: l.agents || [] };
    });
    return { said, learnt, conflicts: m.conflicts || [] };
  }

  /** The owner's taste as one brief every agent shares (Nova's writer, the director, the video requests). Newest and surest first;
   *  what they said outranks what was learnt; nothing flagged. Short for a video request (only what shows in the picture). */
  function shared({ agent = "", short: brief = false, max } = {}) {
    const k = knowledge(), m = meta();
    let lines = [...k.said.filter((x) => /\b(always|never|prefer|don'?t|do not|no |like|love|want|only|avoid|keep)\b/i.test(x.text)), ...k.learnt.filter((x) => RANK[x.confidence] >= RANK.high)];
    if (brief) lines = lines.filter((x) => VISUAL.test(x.text));
    lines = lines.sort((a, b) => RANK[b.confidence] - RANK[a.confidence] || (b.at || 0) - (a.at || 0)).slice(0, max || (brief ? 2 : 8));
    if (!lines.length) return "";
    // each use is counted on the learnt line: which agent, when (the map's impact numbers)
    let touched = false;
    for (const l of lines) if (m.lines && m.lines[l.key]) { const x = m.lines[l.key]; x.uses = (x.uses || 0) + 1; x.lastUsed = now(); x.agents = [...new Set([...(x.agents || []), String(agent || "agent")])].slice(0, 8); touched = true; }
    if (touched) try { saveMeta(m); } catch {}
    return brief ? "The owner's taste: " + lines.map((l) => l.text.replace(/\s*\(\d+[^)]*\)/, "").replace(/:.*$/, "").replace(/\.$/, "")).join("; ") + "."
      : "THE OWNER'S TASTE (shared by every agent; what they said outranks what was learnt from their choices; follow it):\n" + lines.map((l) => "- " + l.text).join("\n");
  }
  const summary = () => { const sigs = read(), c = {}; for (const s of sigs) c[s.kind] = (c[s.kind] || 0) + 1; return { signals: sigs.length, by_kind: c, learnt: Object.values(meta().lines || {}).map((x) => x.text) }; };
  return { record, noteChange, consolidate, summary, writingStyle, blocked, knowledge, shared };
}

module.exports = { createLearn, KINDS, CHANGES, changesIn };
