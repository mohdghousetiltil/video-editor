// The Orchestrator runs a whole film by itself: script, shots, models, pictures, then the background run (lib/bgrun.js) with
// the Director checking and fixing every shot, the join, and a last check of the finished file. One budget covers all of it:
// the film is planned below it, and what the film leaves is the most the Director may use. The AI makes the creative
// choices; the money is worked out and held here and in the runner, so the budget can't be talked past.
// Used by Core's "Make it" card (routes/film.js) and by scheduled films (lib/core-auto.js).
const crypto = require("crypto");
const { persistentMap } = require("./store");
const activity = require("./agent-activity");
const { STILL } = require("./director");

const NARRATORS = ["sarah", "jessica", "alice", "lily", "george", "brian", "daniel", "will"];
const WORDS = 0.06; // dollars kept for the writing and planning calls
const COMPOSE = 0.006; // dollars a shot for writing its final prompt (remakes included)
const VOICE = 0.0001; // dollars a letter of narration, rounded up
const CHECK = 0.02; // what the runner holds for one check
// a limit in Settings that would stop the film half way stops it before anything is paid
const money = require("./money");
const tooTight = (r, credits) => (r && money.aud(r.usd) * 100 < credits - 0.5 ? `your ${r.name} leaves ${Math.max(0, Math.floor(money.aud(r.usd) * 100))} credits and this film may use up to ${credits}. Nothing was made. Raise the limit in Settings, or use a smaller budget` : null);
const short = (v, n) => String(v == null ? "" : v).slice(0, n);
const cr = (usd) => money.credits(usd);

/** Plans a film inside `credits` and draws its pictures. call(method, path, body) is the app's own API.
 *  Nothing is drawn or filmed when the plan does not fit. Returns { title, plan } for runner.start(). */
async function prepareFilm({ call, script, seconds, credits, aspect = "9:16", project, filmDefault = true, alive = () => true, step = () => {} }) {
  const budget = money.usdOf(credits);
  step("The Orchestrator is planning the shots", "orchestrator");
  const plan = await call("POST", "/api/plan", { script: script + "\n\nTell it with a narrator: every shot has its narration line.", total: seconds, aspect, look: "auto", coverage: "budget" });
  // a line a character speaks is told by the narrator here: nobody talks on screen in these films
  for (const s of plan.scenes) if (!String(s.narration || "").trim() && Array.isArray(s.lines)) s.narration = s.lines.map((l) => (l && l.text) || "").filter(Boolean).join(" ");
  const letters = plan.scenes.reduce((a, s) => a + String(s.narration || "").length, 0), fixed = WORDS + plan.scenes.length * COMPOSE + letters * VOICE;
  if (!alive()) return null;
  step("The Director is choosing the models", "director");
  const d = await call("POST", "/api/director", { page: "story", aspect, budget: +(budget * 0.75).toFixed(3), ...(filmDefault ? { film: {} } : {}),
    scenes: plan.scenes.map((s) => ({ title: s.title, prompt: s.prompt, seconds: s.seconds, key: !!s.key })) });
  const picked = d.plan && d.plan.scenes;
  if (!Array.isArray(picked) || !picked.length) throw new Error("the Director could not choose models");
  const total = d.cost && d.cost.total != null ? d.cost.total : null;
  if (total != null && total + fixed > budget * 0.95) throw new Error(`the video would cost about ${cr(total + fixed)} credits, too close to your ${credits} limit. Nothing was made`);
  const scenes = plan.scenes.slice(0, picked.length), draw = !!d.plan.pictureFirst, bible = plan.bible || "";
  // pictures: one sheet of the characters, then a first frame per shot drawn from it. A picture that can't be drawn is left out
  let pics = 0, sheet = null;
  const room = () => budget - fixed - (total != null ? total - ((d.cost && d.cost.still) || 0) : 0) - pics;
  const still = scenes.map(() => null);
  if (draw && alive()) {
    step("Drawing the characters", "orchestrator");
    if (bible && room() >= STILL * (scenes.length + 2)) try { const c = await call("POST", "/api/cast", { bible }); sheet = c.id; pics += c.cost || STILL; } catch (e) { console.error("film sheet:", e.message); }
    step("Drawing the first frame of each shot", "orchestrator");
    let next = 0, held = 0;
    const worker = async () => { while (alive()) {
      const i = next++; if (i >= scenes.length) return;
      if (picked[i].picture === false || room() - held < STILL * 2) continue; // twice the usual price is set aside
      held += STILL * 2;
      try { const s = await call("POST", "/api/still", { prompt: scenes[i].prompt, aspect_ratio: aspect, ...(sheet ? { cast: sheet } : {}) }); still[i] = s.id; pics += s.cost || STILL; }
      catch (e) { console.error("film picture:", e.message); } finally { held -= STILL * 2; }
    } };
    await Promise.all([worker(), worker(), worker()]);
  }
  if (!alive()) return null;
  const cost = (i) => (Number(picked[i].cost) > 0 ? Number(picked[i].cost) : total != null ? (total - ((d.cost && d.cost.still) || 0)) / picked.length : 0);
  const video = scenes.reduce((a, _, i) => a + cost(i), 0), cap = budget - fixed - pics, purse = +Math.max(0, cap - video).toFixed(4), need = scenes.length * CHECK;
  // without known prices nothing may be remade by itself
  const mode = total == null || purse < need ? "off" : purse < need + 0.05 ? "suggest" : "fix";
  const title = short(plan.title || "Untitled film", 100), states = Array.isArray(plan.states) ? plan.states : [];
  return { title, plan: { title, film: { project, goal: script },
    director: { mode, limit: purse, cap: +cap.toFixed(4) },
    scenes: scenes.map((s, i) => ({ sid: "o" + (i + 1), est: cost(i), body: { prompt: s.prompt, bible, model: picked[i].model, duration: picked[i].duration || s.seconds, resolution: picked[i].resolution || d.plan.resolution || "720p",
      aspect_ratio: aspect, generate_audio: false, narrated: true, shot: { shot: s.shot, scene: s.scene, from: s.from, to: s.to, reaction: s.reaction, energy: s.energy, lines: [] },
      ...(typeof states[i] === "string" ? { story_state: states[i] } : {}), ...(still[i] ? { still_id: still[i] } : {}),
      prev_shots: scenes.slice(Math.max(0, i - 6), i).map((p) => ({ scene: p.scene, prompt: p.prompt, from: p.from, to: p.to })),
      ...(project ? { production: { id: project, shot: "o" + (i + 1), index: i } } : {}), title: "Scene " + (i + 1) + ": " + (s.title || "") } })),
    stitch: { title, aspect, sound: plan.sound || undefined, prompts: scenes.map((s) => s.prompt), meta: scenes.map((s) => ({ seconds: s.seconds, title: s.title })), extend: true,
      narration: { model: "elevenlabs/eleven-turbo-v2.5", voice: NARRATORS.includes(plan.narratorVoice) ? plan.narratorVoice : NARRATORS[crypto.randomInt(NARRATORS.length)], lines: scenes.map((s) => s.narration || "") } } } };
}

// what the Director did in a finished run, in a sentence
function directorLine(r) {
  if (!r.director) return "";
  const seen = r.scenes.filter((s) => s.director && s.director.verdict !== "unchecked").length, left = r.scenes.map((s, i) => (s.director && s.director.verdict === "remake" ? i + 1 : 0)).filter(Boolean), d = r.director;
  return `The Director checked ${seen} of ${r.scenes.length} shots` + (d.remakes ? ` and made ${d.remakes} remake${d.remakes > 1 ? "s" : ""}` : "") + (left.length ? `. It would still remake shot ${left.join(", ")}` : "") + ".";
}

function createProducer({ file, base, runner, balance = async () => null, limits = async () => null, check = async () => ({ ok: true }), notify = async () => {}, fetchImpl = fetch, pollMs = 3000, now = Date.now, productions = null }) {
  const jobs = persistentMap(file, { max: 100 });
  // the production record (lib/production.js, Nova Film Director Phase 1) follows the film; it never changes what the film does
  const P = require("./production");
  const followRecord = (j, fn) => { if (!productions) return; try { productions.change(j.id, fn); } catch (e) { console.warn("production record:", e.message); } };
  const save = (j) => { jobs.set(j.id, j); jobs.flush(); };
  for (const j of jobs.values()) if (j.status === "planning" && !j.bg) { j.status = "failed"; j.error = "The server restarted while the film was being planned. No shot was filmed."; jobs.set(j.id, j); }

  const view = (j) => {
    const r = j.bg ? runner.get(j.bg, j.who) : null;
    return { id: j.id, title: j.title, status: j.status, step: j.status === "filming" && r ? stepOf(r) : j.step, credits: j.credits, seconds: j.seconds, error: j.error || null, url: j.url || null, note: j.note || "", project: j.id, ...(r && r.director ? { director: r.director } : {}) };
  };
  const stepOf = (r) => {
    if (r.stopping) return "Stopping";
    const n = r.scenes.filter((s) => s.state === "done").length, i = r.scenes.findIndex((s) => s.state === "checking"), k = r.scenes.findIndex((s) => s.remaking && s.state !== "checking");
    if (n === r.scenes.length) return r.step || "Joining the film";
    return `${n} of ${r.scenes.length} shots ready` + (k >= 0 ? ` · remaking shot ${k + 1}` : i >= 0 ? ` · the Director is checking shot ${i + 1}` : "");
  };
  function end(j, status, x = {}) { Object.assign(j, { status, endedAt: now(), step: "" }, x); delete j.script; save(j); followRecord(j, (r) => { r.title = j.title || r.title; P.finish(r, status, { note: x.error || x.note || "" }); }); }

  async function start(b, { who, headers = {} }) {
    const script = short(b.script, 12000).trim(), key = /^[\w-]{6,80}$/.test(b.key || "") ? b.key : null;
    const old = key && [...jobs.values()].find((j) => j.who === who && j.key === key); if (old) return view(old); // the same tap twice makes one film
    const credits = Math.round(Number(b.credits)), seconds = Math.max(6, Math.min(180, Math.round(Number(b.seconds) || 30)));
    if (!script) throw Object.assign(new Error("There is no script to film."), { status: 400 });
    if (!(credits >= 20 && credits <= 2000)) throw Object.assign(new Error("Set a budget between 20 and 2,000 credits."), { status: 400 });
    if ([...jobs.values()].filter((j) => j.who === who && ["planning", "filming"].includes(j.status)).length >= 2) throw Object.assign(new Error("Two films are already being made. Wait for one to finish."), { status: 429 });
    const j = { id: "f" + crypto.randomBytes(6).toString("hex"), who, key, credits, seconds, title: short(b.title, 100) || "Your film", status: "planning", step: "Starting", createdAt: now(), aspect: ["9:16", "16:9", "1:1"].includes(b.aspect) ? b.aspect : "9:16" };
    save(j);
    if (productions) { try { productions.open({ ref: j.id, kind: "film", who, title: j.title }); } catch (e) { console.warn("production record:", e.message); } }
    followRecord(j, (r) => { const D = require("./film-direction"), br = D.brief({ kind: "film", seconds, aspect: j.aspect, text: j.title + " " + script.slice(0, 2000) }), dir = D.directions(br); P.putArtefact(r, "brief", { ...br, credits, title: j.title }, { by: "owner" }); P.putArtefact(r, "treatment", { direction: dir.recommended.name, why: dir.recommended.why, alternatives: dir.alternatives.map((d) => d.name) }, { by: "nova" }); P.putArtefact(r, "script", { words: script.split(/\s+/).length }, { by: "owner" }); P.note(r, "started", { via: "card", credits }); });
    const own = {}; for (const k of ["x-proxy-key", "cookie", "x-vd0-role"]) if (headers[k]) own[k] = String(headers[k]);
    make(j, script, own).catch((e) => console.error("film producer:", e.message));
    return view(j);
  }
  async function make(j, script, headers) {
    let me = null;
    const call = async (method, p, body) => {
      const r = await fetchImpl(base() + p, { method, headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(200000) });
      const x = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(short(x.error || p + " answered " + r.status, 240));
      return x;
    };
    try {
      const have = await balance().catch(() => null);
      if (have != null && have < j.credits) throw new Error(`Only ${Math.floor(have)} credits are left and this film may use up to ${j.credits}. Nothing was made.`);
      const tight = tooTight(await limits().catch(() => null), j.credits); if (tight) throw new Error(tight + ".");
      const p = await prepareFilm({ call, script, seconds: j.seconds, credits: j.credits, aspect: j.aspect, project: j.id, filmDefault: j.credits <= 100, alive: () => !j.stop,
        step: (text, agent) => { if (me) me.end(); me = activity.begin(agent, "working", text); j.step = text; save(j); } });
      if (!p || j.stop) return end(j, "stopped", { note: "Stopped before any shot was filmed." });
      j.title = p.title; j.bg = runner.start(p.plan, { who: j.who, headers }).id; j.status = "filming"; save(j);
      followRecord(j, (r) => { r.title = j.title; const dr = p.plan && p.plan.direction; if (dr && Array.isArray(dr.specs)) P.putArtefact(r, "storyboard", { shots: dr.specs.length, notes: dr.notes || [] }, { by: "nova" }); P.putArtefact(r, "plan", { shots: (p.plan && Array.isArray(p.plan.scenes) ? p.plan.scenes.length : null) }, { by: "nova" }); P.note(r, "run_stage", { name: "Filming" }); });
    } catch (e) {
      const t = short(e.message, 240);
      end(j, "failed", { error: t.charAt(0).toUpperCase() + t.slice(1) });
      notify(j.who, { title: "Your film could not be started", body: j.error, url: "/scripts" }).catch(() => {});
    } finally { if (me) me.end(); }
  }
  const busy = new Set();
  async function tick() {
    for (const j of jobs.values()) {
      if (j.status !== "filming" || busy.has(j.id)) continue;
      const r = runner.get(j.bg, j.who);
      if (r && r.status === "running") continue;
      busy.add(j.id);
      try {
        if (!r) { end(j, "failed", { error: "The server lost this run. Finished shots are in History." }); continue; }
        if (r.status === "stopped") { end(j, "stopped", { note: "Stopped. Finished shots are in History." }); continue; }
        if (r.status !== "done") { end(j, "failed", { error: (r.scenes.find((s) => s.error) || {}).error || r.error || "A shot failed. Finished shots are in History." }); continue; }
        let v; try { v = await check("story-" + (runner.runs.get(j.bg) || {}).stitchId, { seconds: j.seconds, aspect: j.aspect, audio: true }); } catch (e) { v = { ok: false, why: "the file could not be checked (" + e.message + ")" }; }
        end(j, "done", { url: (r.final && r.final.url) || null, note: [v.ok ? "" : `Look at it before you post it: ${v.why}.`, directorLine(r)].filter(Boolean).join(" ") });
      } finally { busy.delete(j.id); }
    }
  }
  setInterval(() => tick().catch((e) => console.error("film producer:", e.message)), pollMs).unref();
  const mine = (id, who) => { const j = jobs.get(id); return j && j.who === who ? j : null; };
  return { start, tick, jobs,
    get: (id, who) => { const j = mine(id, who); return j ? view(j) : null; },
    stop: async (id, who) => { const j = mine(id, who); if (!j) return null; if (j.status === "planning") { j.stop = true; j.step = "Stopping"; save(j); } else if (j.status === "filming") await runner.stop(j.bg, who); return view(j); } };
}

module.exports = { createProducer, prepareFilm, directorLine, tooTight, NARRATORS };
