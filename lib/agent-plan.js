// This week's plan: a handful of video ideas, each with a day and time, the Agent proposed from what is going viral and what has worked for the owner.
// One plan per week (Monday to Sunday). It only holds ideas: making any of them is a separate step the owner approves.
const path = require("path");
const { persistentMap } = require("./store");

// "2026-W51": the Monday of that week, so a plan lives from Monday to Sunday whatever the time zone
const weekKey = (t) => { const d = new Date(t); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
const clip = (s, n) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, n);

function createPlan(DATA, { now = Date.now } = {}) {
  const m = persistentMap(path.join(DATA, "agent", "plans.json"), { max: 20 });
  return {
    weekKey,
    // replaces this week's plan; 3 to 7 ideas, each with a title, a one-line hook and the reason it should work
    save(ideas, { why = "" } = {}) {
      const list = (Array.isArray(ideas) ? ideas : []).map((x) => ({ title: clip(x && x.title, 90), hook: clip(x && x.hook, 160), why: clip(x && x.why, 200), seconds: Math.max(10, Math.min(90, Math.round(Number(x && x.seconds) || 30))), date: clip(x && x.date, 10), time: clip(x && x.time, 5) }))
        .filter((x) => x.title.length >= 4 && x.hook.length >= 4).slice(0, 7);
      if (list.length < 3) return { ok: false, reason: "a plan needs at least 3 ideas, each with a title and a hook" };
      const key = weekKey(now());
      m.set(key, { week: key, t: now(), summary: clip(why, 240), ideas: list });
      return { ok: true, week: key, ideas: list.length };
    },
    current() { const p = m.get(weekKey(now())); return p || null; },
    // the last plan (this week's or an older one), so the Agent can avoid repeating it
    previous() { const k = [...m.keys()].sort().filter((x) => x !== weekKey(now())).pop(); return k ? m.get(k) : null; },
  };
}
module.exports = { createPlan, weekKey };
