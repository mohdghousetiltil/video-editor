// The film record: one shared file per film that says what it is for, what every shot was meant to show, every take of it
// (what it cost, what the Director thought of it, why it was made), which take is in the film and how much was spent.
// The runner (lib/bgrun.js) writes it while a film is made; the Director, the Orchestrator and Core read it. It holds
// words, ids and prices only, never pictures. A story keeps one record through all its runs and remakes.
const { persistentMap } = require("./store");

const txt = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);
const usd = (v) => +(Number(v) || 0).toFixed(5);
const MAX_TAKES = 12, MAX_LOG = 80;

function createFilms({ file, max = 300, now = Date.now }) {
  const films = persistentMap(file, { max });
  const idOf = (who, project, run) => (/^[\w-]{1,60}$/.test(String(project || "")) ? `${who}:${project}` : `${who}:${run}`);
  const save = (f) => { f.updatedAt = now(); films.set(f.id, f); };

  // a run begins: a new film, or the next run of one that is already known. shots: [{ sid, want, from, to, seconds, model, have }]
  function open({ who, project, run, title, goal, mode, limit, shots }) {
    const id = idOf(who, project, run), old = films.get(id), f = old || { id, who, project: project || null, createdAt: now(), shots: [], spent: { video: 0, checks: 0 }, log: [] };
    f.title = txt(title, 140) || f.title || "Untitled film";
    if (goal) f.goal = txt(goal, 600);
    f.run = run; f.status = "running"; f.film = null; f.mode = mode || "off"; f.limit = limit == null ? null : usd(limit);
    const before = new Map(f.shots.map((s) => [s.sid, s]));
    f.shots = shots.map((s, i) => {
      const sid = txt(s.sid, 40) || "n" + i, was = before.get(sid) || { sid, takes: [], chosen: null };
      return { ...was, no: i + 1, ...(s.have ? { chosen: s.have } : { want: txt(s.want, 600), from: txt(s.from, 200), to: txt(s.to, 200), seconds: Number(s.seconds) || null, model: txt(s.model, 80) }) };
    });
    note(f, old ? "Started again" : "Started");
    save(f);
    return id;
  }
  const note = (f, text) => { f.log = [...f.log, { t: now(), text: txt(text, 240) }].slice(-MAX_LOG); };
  const change = (id, fn) => { const f = films.get(id); if (!f) return; fn(f); save(f); };
  // a finished take of shot i, with what the Director said about it
  const take = (id, i, t) => change(id, (f) => {
    const s = f.shots[i]; if (!s || s.takes.some((x) => x.id === t.id)) return;
    s.takes = [...s.takes, { id: t.id, t: now(), by: t.by || "first", model: txt(t.model, 80) || null, cost: t.cost == null ? null : usd(t.cost), asked: txt(t.asked, 400) || null, verdict: null }].slice(-MAX_TAKES);
    f.spent.video = usd(f.spent.video + (Number(t.cost) || 0));
  });
  const judged = (id, i, takeId, v) => change(id, (f) => {
    const s = f.shots[i], t = s && s.takes.find((x) => x.id === takeId); if (!t || t.verdict) return;
    Object.assign(t, { verdict: v.verdict, score: v.score ?? null, summary: txt(v.summary, 240), problems: (v.issues || []).map((x) => txt(x.reason, 200)).slice(0, 4), fix: txt(v.fix, 400) || null });
    f.spent.checks = usd(f.spent.checks + (Number(v.cost) || 0));
    note(f, `Shot ${i + 1}: ${v.verdict === "remake" ? "needs a remake" : v.verdict === "keep" ? "kept" : "not sure"}${v.summary ? ". " + v.summary : ""}`);
  });
  const chose = (id, i, takeId, why) => change(id, (f) => { const s = f.shots[i]; if (!s) return; s.chosen = takeId; if (why) note(f, `Shot ${i + 1}: ${why}`); });
  const say = (id, text) => change(id, (f) => note(f, text));
  const close = (id, { status, film, error }) => change(id, (f) => { f.status = status; f.film = film || f.film || null; f.error = error ? txt(error, 240) : null; note(f, status === "done" ? "Film finished" : status === "stopped" ? "Stopped" : "Did not finish" + (error ? ": " + error : "")); });

  const mine = (who) => [...films.values()].filter((f) => f.who === who).sort((a, b) => b.updatedAt - a.updatedAt);
  const view = (f) => { const { who, ...x } = f; return { ...structuredClone(x), id: f.id.slice(who.length + 1) }; };
  return {
    open, take, judged, chose, say, close,
    get: (who, key) => { const f = films.get(`${who}:${key}`) || mine(who).find((x) => x.run === key); return f ? view(f) : null; },
    find: (who, words) => { const q = txt(words, 100).toLowerCase(), f = q ? mine(who).find((x) => x.title.toLowerCase().includes(q)) : mine(who)[0]; return f ? view(f) : null; },
    list: (who, n = 20) => mine(who).slice(0, n).map((f) => ({ id: f.id.slice(who.length + 1), title: f.title, status: f.status, shots: f.shots.length, takes: f.shots.reduce((a, s) => a + s.takes.length, 0), spent: f.spent, updatedAt: f.updatedAt })),
    films,
  };
}
module.exports = { createFilms };
