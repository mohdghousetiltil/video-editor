// Core's conversation memory: finds the useful parts of the owner's earlier chats (the same 30 days of chats the
// History pill shows, data/core-chats.json) so Core can carry work on across chats. No AI call and no cost: a word
// index (BM25) over each question and its answer, rebuilt only when the chats file changes. Only short excerpts go
// to the model, never whole chats.
const fs = require("fs");

const STOP = new Set(("the a an and or of to in on for with is it its my me i you your this that these those at by from as be are was were " +
  "do did does done can could would should will just so but not no yes ok okay please make made want like get got one some any about " +
  "what which when where who how why there here them they we our us he she his her him have has had then than too very also into out " +
  "up down over again more most other same such only own let lets now new").split(" "));
const stem = (w) => w.replace(/'s$/, "").replace(/(?<=[a-z]{3})(ies)$/, "y").replace(/(?<=[a-z]{3})(es|s)$/, "").replace(/(?<=[a-z]{4})(ing|ed)$/, "");
const words = (t) => (String(t || "").toLowerCase().match(/[a-z0-9]+/g) || []).filter((w) => w.length > 1 && !STOP.has(w)).map(stem);
const clip = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const DAY = 864e5;
const startOfDay = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

// "last Tuesday", "yesterday", "3 days ago", "last week" -> the time range to look in (or null for any time)
function dateRange(text, now = Date.now()) {
  const t = String(text || "").toLowerCase(), today = startOfDay(now);
  if (/\btoday\b|\bearlier today\b|\bthis morning\b/.test(t)) return { from: today, to: now };
  if (/\byesterday\b/.test(t)) return { from: today - DAY, to: today };
  const ago = t.match(/\b(\d{1,2}|a|one|two|three|four|five|six)\s+(day|week)s?\s+ago\b/);
  if (ago) {
    const n = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 }[ago[1]] || +ago[1], span = ago[2] === "week" ? 7 : 1;
    const mid = today - n * span * DAY;
    return { from: mid - span * DAY, to: mid + 2 * DAY };
  }
  if (/\blast week\b/.test(t)) return { from: today - 14 * DAY, to: today - 3 * DAY };
  if (/\bthis week\b/.test(t)) return { from: today - 7 * DAY, to: now };
  if (/\blast month\b/.test(t)) return { from: today - 31 * DAY, to: now };
  const wd = DAYS.findIndex((d) => new RegExp("\\b" + d + "\\b").test(t));
  if (wd >= 0) {
    let back = (new Date(today).getDay() - wd + 7) % 7;
    if (back === 0) back = 7; // "Tuesday" said on a Tuesday means the one before
    const day = today - back * DAY;
    return { from: day, to: day + DAY };
  }
  return null;
}

// the owner points back at earlier work: then Core is given what it finds without having to ask
const BACKREF = /\b(last time|earlier|before|previous(ly)?|again|we (discussed|talked|made|did|wrote|planned)|you (said|wrote|made|suggested)|i (said|told you|asked)|like the one|same as|the one (we|you|i)|continue|carry on|pick up|remember (the|when|that|our)|yesterday|ago|last (week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b/i;

function create({ file, now = () => Date.now() }) {
  let stamp = "", chunks = [], df = new Map(), avg = 1;
  const load = () => {
    let st; try { st = fs.statSync(file); } catch { chunks = []; df = new Map(); stamp = ""; return; }
    const s = st.mtimeMs + ":" + st.size;
    if (s === stamp) return;
    stamp = s;
    let chats = []; try { chats = JSON.parse(fs.readFileSync(file, "utf8")); } catch { chats = []; }
    chunks = [];
    for (const c of Array.isArray(chats) ? chats : []) {
      if (!c || c.del || !Array.isArray(c.msgs)) continue;
      const title = String(c.title || "Chat");
      for (let i = 0; i < c.msgs.length; i++) {
        const m = c.msgs[i];
        if (!m || m.role !== "user" || typeof m.content !== "string" || !m.content.trim()) continue;
        const r = c.msgs[i + 1] && c.msgs[i + 1].role === "assistant" ? String(c.msgs[i + 1].content || "") : "";
        const at = Number(m.at) || Number(c.u) || 0;
        const toks = [...words(m.content), ...words(r.slice(0, 4000)), ...words(title), ...words(title)];
        if (!toks.length) continue;
        const tf = new Map(); for (const w of toks) tf.set(w, (tf.get(w) || 0) + 1);
        chunks.push({ chat: c.id, title, at, ask: m.content, reply: r, tf, len: toks.length });
      }
    }
    df = new Map(); for (const ch of chunks) for (const w of ch.tf.keys()) df.set(w, (df.get(w) || 0) + 1);
    avg = chunks.reduce((t, c) => t + c.len, 0) / Math.max(1, chunks.length);
  };

  // BM25 over question+answer pairs; a date range narrows it, and the current chat is left out
  function search(query, { exclude = null, limit = 4, from = null, to = null, perChat = 2 } = {}) {
    load();
    const q = [...new Set(words(query))];
    const pool = chunks.filter((c) => c.chat !== exclude && (from == null || c.at >= from) && (to == null || c.at < to));
    if (!pool.length) return [];
    const N = chunks.length, k1 = 1.2, b = 0.75;
    const scored = pool.map((c) => {
      let s = 0;
      for (const w of q) {
        const f = c.tf.get(w); if (!f) continue;
        const idf = Math.log(1 + (N - (df.get(w) || 0) + 0.5) / ((df.get(w) || 0) + 0.5));
        s += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * c.len / avg));
      }
      return { c, s };
    });
    // with only a date ("what did we do yesterday?") every chat that day counts, newest first
    const ranked = (q.length && scored.some((x) => x.s > 0) ? scored.filter((x) => x.s > 0).sort((x, y) => y.s - x.s) : from != null ? scored.sort((x, y) => y.c.at - x.c.at) : []);
    const per = new Map(), out = [];
    for (const { c, s } of ranked) {
      if ((per.get(c.chat) || 0) >= perChat) continue;
      per.set(c.chat, (per.get(c.chat) || 0) + 1);
      out.push({ chat_id: c.chat, chat: clip(c.title, 80), when: c.at ? new Date(c.at).toISOString().slice(0, 10) : "", day: c.at ? DAYS[new Date(c.at).getDay()] : "",
        asked: clip(c.ask, 300), answered: clip(c.reply, 700), score: Math.round(s * 100) / 100 });
      if (out.length >= limit) break;
    }
    return out;
  }

  // what Core is given before it answers, when the owner points back at earlier work
  function relevant(message, { exclude = null } = {}) {
    const text = String(message || "");
    if (!BACKREF.test(text)) return [];
    const range = dateRange(text, now());
    let found = search(text, { exclude, limit: 3, ...(range || {}) });
    if (!found.length && range) found = search(text, { exclude, limit: 3 }); // the day was off: look at any time
    return found;
  }

  const contextText = (found) => !found.length ? "" :
    "FROM EARLIER CHATS (found by searching the owner's saved chats for this message; use only what fits). When you use one, say so plainly " +
    "with the chat and day, e.g. \"In our chat on Tuesday about the backpack ad, we went with…\". If they want the same thing again, reuse it as it was; " +
    "if they want one like it, keep the direction and change the specifics. If none of these is what they mean, say so and ask, or call recall_chats with other words.\n" +
    found.map((f, i) => `${i + 1}. "${f.chat}" (${f.day} ${f.when}): they asked: ${f.asked} | you answered: ${f.answered}`).join("\n");

  return { search, relevant, contextText, size: () => (load(), chunks.length) };
}

module.exports = { create, dateRange, words, BACKREF };
