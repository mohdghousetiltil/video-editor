// Full background run: the server makes the whole Story (every scene, then the stitch) so the phone can be locked or the
// page closed. The page hands over a plan (each scene's request exactly as it would have sent it, plus the stitch request);
// this runner then does what the page did, through the app's own endpoints on this server, with the asker's identity, so
// every rule still applies (the monthly and guest spending caps, Intelligence, History, checks). It never pays twice:
//   - a scene is marked "submitting" on disk BEFORE it is sent; after a restart such a scene is reported, never resent;
//   - a scene that already has a job id is only polled; scenes that were done before the run started are reused;
//   - Stop sends nothing new and cancels what the provider lets it cancel (the rest finishes and is kept).
// With the Director on (plan.director), every finished scene is looked at before the film is joined (lib/shot-director.js):
//   - "suggest": it only says which scenes it would make again; nothing is remade;
//   - "fix": it makes them again itself, at most PER_SHOT times each, and keeps the best take. Checks and remakes are paid out
//     of the limit the owner set for this film; the money is held back BEFORE anything is sent, so the limit can't be passed,
//     and when it runs out, or a price is unknown, it only suggests. A remake that fails never costs you the take you had.
//   - a second remake is staged more simply by the Orchestrator and goes to another model when one can do the job for the money
//     left; so does a scene the first model could not make at all (never to get round a refusal for what is in it).
// State lives in data/bgruns.json, so a restart carries on where it was.
const { persistentMap } = require("./store");

const END = ["done", "failed", "skipped", "stopped"];
const sleep = (ms) => new Promise((r) => { const t = setTimeout(r, ms); t.unref?.(); }); // never keeps the process alive by itself
const REWRITE_HOLD = 0.01;
// refused for what is in it, or for the owner's caps: another model is not the answer
const REFUSED = /safety|moderat|polic(y|ies)|sensitive|real (person|people)|likeness|celebrit|prohibited|flagged|blocked|\bcap\b|credit|balance|limit/i;
const PER_SHOT = 2, CHECK_HOLD = 0.02, MAX_LIMIT = 20; // remakes per scene; dollars held for one check; the highest limit a film can have
const HEADERS = ["cookie", "x-vd0-role", "x-lang", "referer", "accept-language"];

function createBgRun({ file, base, headers = () => ({}), notify = async () => {}, films = null, swap = null, fetchImpl = fetch, pollMs = 4000, stitchPollMs = 2000, maxHours = 8 }) {
  const runs = persistentMap(file, { max: 60 });
  const live = new Set(); // run ids being driven in this process

  async function call(run, method, p, body) {
    const h = { "Content-Type": "application/json", ...run.headers };
    Object.assign(h, headers());
    try {
      const r = await fetchImpl(base() + p, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(180000) });
      const j = await r.json().catch(() => ({}));
      return { ok: r.ok, status: r.status, j };
    } catch (e) { return { ok: false, status: 0, j: { error: e.message } }; }
  }
  const save = (run) => { runs.set(run.id, run); };
  const now = (run) => { save(run); runs.flush(); }; // written to disk at once: before paying, and when something ends
  const fail = (run, s, msg, state = "failed") => { s.state = state; s.error = String(msg || "failed").slice(0, 400); delete s.body; save(run); };
  const usd = (n) => +Number(n || 0).toFixed(5);
  // ---- the Director's purse ----
  const held = (run) => run.scenes.reduce((a, s) => a + (s.hold || 0), 0);
  // what is left for the Director: its own limit, and for a film with one budget (d.cap) whatever the scenes themselves leave
  const scenesCost = (run) => run.scenes.reduce((a, s) => a + (s.rescued ? 0 : (s.takes || [])[0] && s.takes[0].cost != null ? s.takes[0].cost : s.est || 0), 0);
  const room = (run) => { const d = run.director; return Math.min(d.limit, d.cap == null ? Infinity : d.cap - scenesCost(run)) - d.spent - held(run); };
  // a remake never eats the money for looking at the shots that were not checked yet
  const unseen = (run, s) => run.scenes.filter((x) => x !== s && x.body && !x.hold && !END.includes(x.state) && !((x.takes || []).slice(-1)[0] || {}).verdict).length * CHECK_HOLD;
  const hold = (run, s, amount) => { const d = run.director; if (amount > room(run) + 1e-9) return false; s.hold = usd(amount); now(run); return true; };
  const pay = (run, s, amount) => { run.director.spent = usd(run.director.spent + (amount == null ? s.hold || 0 : Number(amount) || 0)); s.hold = 0; };
  const rec = (run, fn) => { if (films && run.film) try { fn(films, run.film); } catch (e) { console.error("film record:", e.message); } };

  // free: what the technical check already proved is broken needs no opinion
  const BROKEN = { frozen: "The subject performs the whole action with clear full-body movement from the first frame to the last, and the background keeps moving.", black: "A clear, well lit picture from the first frame to the last.", damaged: "A clean, steady picture from the first frame to the last." };
  function broken(q) {
    const x = ((q && q.issues) || []).find((y) => BROKEN[y.code] && y.severity === "fail"); if (!x) return null;
    return { verdict: "remake", score: 1, summary: x.problem, issues: [{ category: x.code, severity: "fail", reason: x.problem }], fix: BROKEN[x.code], broken: true, cost: 0 };
  }
  async function look(run, i, t) {
    const s = run.scenes[i], bad = broken(t.quality); if (bad) return bad;
    if (run.stop) return { verdict: "unchecked", summary: "Not checked: the run was stopped.", issues: [], cost: 0 };
    if (!hold(run, s, CHECK_HOLD)) return { verdict: "unchecked", summary: "Not checked: the Director's limit for this film is used up.", issues: [], cost: 0 };
    const done = (k) => run.scenes[k] && run.scenes[k].state === "done" && run.scenes[k].id;
    const base = run.scenes.findIndex((_, k) => k !== i && k !== i - 1 && done(k));
    const r = await call(run, "POST", "/api/film/check", { job: t.id, shot: i + 1, want: s.want, still: s.want.still || undefined, prev: done(i - 1) || undefined, base: base >= 0 ? done(base) : undefined });
    if (!r.ok) {
      if (r.status >= 400 && r.status < 500) pay(run, s, 0); else pay(run, s, null); // turned away: not paid. No answer: it may have been
      return { verdict: "unchecked", summary: "Not checked: " + (r.j.error || "no answer"), issues: [], cost: 0 };
    }
    pay(run, s, r.j.cost); run.director.checks = usd((run.director.checks || 0) + (r.j.cost || 0));
    return { verdict: r.j.verdict, score: r.j.score ?? null, summary: String(r.j.summary || "").slice(0, 240), issues: (r.j.issues || []).slice(0, 4), fix: String(r.j.fix || "").slice(0, 400), cost: r.j.cost || 0 };
  }
  // the take that goes in the film: the Director's favourite, the newest one when it has none
  const RANK = { keep: 3, unchecked: 2, unsure: 2, remake: 1 };
  function settle(run, i, why) {
    const s = run.scenes[i], best = s.takes.reduce((a, b) => { const x = RANK[a.verdict] || 2, y = RANK[b.verdict] || 2; return y > x || (y === x && (b.score ?? 5) >= (a.score ?? 5)) ? b : a; });
    const list = s.takes;
    Object.assign(s, { id: best.id, ownVoice: best.ownVoice, quality: best.quality, estimated: best.estimated, state: "done", live: null, error: null, hold: 0,
      cost: list.some((t) => t.cost != null) ? usd(list.reduce((a, t) => a + (t.cost || 0), 0)) : null,
      note: "", report: { verdict: best.verdict, score: best.score ?? null, summary: best.summary || "", issues: best.issues || [], fix: best.verdict === "remake" ? best.fix || "" : "", remakes: list.length - 1, ...(s.switched && best.model === s.body?.model ? { model: s.switched } : {}), why: why || "", others: list.filter((t) => t !== best).map((t) => ({ id: t.id, ownVoice: t.ownVoice })) } });
    delete s.body;
    rec(run, (f, id) => f.chose(id, i, best.id, why || (list.length > 1 ? `the best of ${list.length} takes goes in the film` : "")));
    now(run);
  }
  // another model for this scene, or null. The price comes from the same table the Director plans with
  const other = async (run, s, how) => {
    const max = room(run) - unseen(run, s);
    if (!swap || !s.body || max <= 0) return null;
    try { return await swap(s.body, { ...how, tried: s.tried || [], max }); } catch (e) { console.error("other model:", e.message); return null; }
  };
  function use(s, alt, d) {
    s.tried = [...(s.tried || []), s.body.model];
    Object.assign(s.body, { model: alt.model, duration: alt.duration, resolution: alt.resolution });
    s.switched = alt.name; d.switches = (d.switches || 0) + 1;
  }
  // the first model could not make the scene at all: one other model may try, paid out of the Director's limit
  async function rescue(run, i, why) {
    const s = run.scenes[i], d = run.director;
    if (!d || d.mode !== "fix" || run.stop || s.rescued || !s.body || (s.takes || []).length || REFUSED.test(why)) return false;
    const alt = await other(run, s, { remake: false });
    if (!alt || run.stop || !hold(run, s, alt.price)) return false;
    s.rescued = true; use(s, alt, d); s.id = null; s.state = "waiting"; s.error = null; s.note = `The first model could not make this scene, so ${alt.name} is making it.`;
    rec(run, (f, id) => f.say(id, `Shot ${i + 1}: the first model could not make it (${String(why).slice(0, 100)}), so ${alt.name} tries`));
    now(run);
    return true;
  }
  // after a take is finished: true = make the scene again
  async function direct(run, i) {
    const s = run.scenes[i], d = run.director, t = s.takes[s.takes.length - 1];
    if (s.hold) pay(run, s, null); // a check cut off by a restart may have been charged
    if (!t.verdict) { s.state = "checking"; save(run); const { cost: checkCost, ...said } = await look(run, i, t); Object.assign(t, said, { checkCost }); rec(run, (f, id) => f.judged(id, i, t.id, { ...said, cost: checkCost })); } // t.cost stays the price of the clip
    if (t.verdict !== "remake") return settle(run, i), false;
    // nothing is remade by itself any more (it paid again without a tap): the shot is reported, and the owner taps Remake
    if (true) return settle(run, i, "it needs a remake: tap Remake on the shot to make it again"), false;
    if (run.stop) return settle(run, i, "stopped before it was made again"), false;
    if (s.takes.length > PER_SHOT) return settle(run, i, `already made again ${PER_SHOT} times`), false;
    if (!s.body) return settle(run, i, "its request is no longer here, so it was not made again"), false;
    const last = s.takes.length === PER_SHOT, alt = last || t.broken ? await other(run, s, { remake: true }) : null;
    if (!alt && !(t.cost > 0)) return settle(run, i, "its price is not known, so it was not made again by itself"), false;
    const price = alt ? alt.price : t.cost;
    let staged = null;
    if (last && s.body.format !== "explainer" && room(run) - unseen(run, s) >= price + REWRITE_HOLD && hold(run, s, REWRITE_HOLD)) {
      const r = await call(run, "POST", "/api/film/rewrite", { want: s.want, problems: s.takes.flatMap((x) => [x.summary, ...(x.issues || []).map((y) => y.reason)]).filter(Boolean).slice(0, 4) });
      pay(run, s, r.ok ? r.j.cost : r.status >= 400 && r.status < 500 ? 0 : null);
      if (r.ok) { run.director.checks = usd((run.director.checks || 0) + (r.j.cost || 0)); staged = r.j.prompt || null; }
      if (run.stop) return settle(run, i, "stopped before it was made again"), false;
    }
    if (room(run) - unseen(run, s) < price - 1e-9 || !hold(run, s, price)) return settle(run, i, "making it again would pass the Director's limit"), false;
    const b = s.body, first = s.takes[0];
    b.seed = Number.isFinite(Number(b.seed)) ? (Number(b.seed) + 7919 * s.takes.length) % 2000000000 : b.seed; // the same seed would give the same mistake
    s.plain ??= { prompt: b.prompt, boost: b.boost || "" };
    if (staged) s.plain.prompt = b.prompt = staged;
    if (alt) use(s, alt, d);
    if (b.shot && b.format !== "explainer") b.boost = t.fix.slice(0, 400); else b.prompt = (s.plain.prompt.slice(0, 2000) + " " + t.fix).trim();
    if (b.production) b.production = { ...b.production, remake_of: first.id };
    s.id = null; s.state = "waiting"; s.fixing = t.fix; s.note = "The Director is making it again: " + t.summary;
    d.remakes = (d.remakes || 0) + 1;
    rec(run, (f, id) => f.say(id, `Shot ${i + 1}: making it again${staged ? ", staged more simply" : ""}${alt ? " with " + alt.name : ""}. ${t.fix}`));
    now(run);
    return true;
  }
  const over = (run) => Date.now() - run.createdAt > maxHours * 3600000;

  async function sceneTask(run, i, tasks) {
    const s = run.scenes[i];
    if (END.includes(s.state)) return;
    if (s.chain && i > 0 && !s.id) { // starts from the previous scene's last frame, so it waits for it
      await tasks[i - 1];
      const p = run.scenes[i - 1];
      if (p.state !== "done") return fail(run, s, run.stop || p.state === "stopped" ? "stopped, not started (not paid)" : "skipped because the previous scene failed", run.stop || p.state === "stopped" ? "stopped" : "skipped");
      s.body.frame_from_job = p.id;
    }
    // a take that did not work out: with an earlier take the scene still has a clip, without one it has failed
    const lost = (msg, state) => { if (!(s.takes || []).length) return fail(run, s, msg, state); return settle(run, i, "making it again did not work (" + String(msg).slice(0, 120) + "), so the earlier take is used"); };
    for (;;) {
      if (!s.id) {
        if (run.stop) { pay0(run, s, 0); return lost("stopped, not started (not paid)", "stopped"); }
        if (s.state === "submitting") { pay0(run, s, null); return lost("The server restarted while this scene was being sent, so it was not sent again. Check History, then remake it from the Story page."); }
        s.state = "submitting"; now(run);
        const r = await call(run, "POST", "/api/generate", s.body);
        if (!r.ok || !r.j.id) { pay0(run, s, r.status >= 400 && r.status < 500 ? 0 : null); if ([400, 422].includes(r.status) && await rescue(run, i, r.j.error || "")) continue; return lost(r.j.error || "The scene could not be started."); }
        s.id = r.j.id; s.ownVoice = !!r.j.ownVoice; s.state = "generating"; if (!(s.takes || []).length) s.note = r.j.note || ""; if (!run.director) delete s.body; now(run);
      }
      const end = await finished(run, s);
      if (end.error) { pay0(run, s, end.paid ? null : 0); if (!end.paid && !end.state && await rescue(run, i, end.error)) continue; return lost(end.error, end.state); }
      if (!run.director) return rec(run, (f, id) => { f.take(id, i, { id: s.id, cost: s.cost }); f.chose(id, i, s.id); });
      const t = { id: s.id, cost: s.cost, estimated: s.estimated, ownVoice: s.ownVoice, quality: s.quality, by: (s.takes || []).length || s.rescued ? "director" : "first", model: (s.body || {}).model };
      if (!(s.takes || []).some((x) => x.id === t.id)) {
        if (s.hold) pay(run, s, t.cost); // a remake comes out of the Director's limit; the first take is the film's own price
        s.takes = [...(s.takes || []), t]; now(run);
        rec(run, (f, id) => f.take(id, i, { ...t, asked: s.fixing || "" }));
      }
      if (!(await direct(run, i))) return;
    }
  }
  const pay0 = (run, s, amount) => { if (run.director && s.hold) pay(run, s, amount); };
  // waits for the clip being made: {} when it is there, { error, state, paid } when it is not (paid: it may still be charged)
  async function finished(run, s) {
    s.state = "generating";
    let bad = 0;
    for (;;) {
      await sleep(pollMs);
      if (over(run)) return { error: "Took longer than " + maxHours + " hours, so the run gave up on this scene.", paid: true };
      const r = await call(run, "GET", "/api/jobs/" + s.id);
      if (!r.ok) { if (++bad > 40) return { error: "Lost contact with this scene: " + (r.j.error || r.status), paid: true }; continue; }
      bad = 0;
      const d = r.j;
      if (d.status === "cancelled") { s.id = null; return { error: "stopped (cancelled, not paid)", state: "stopped" }; }
      if (d.status === "failed") return { error: d.error || "failed" };
      if (d.status === "completed") {
        Object.assign(s, { cost: d.cost != null ? +d.cost : null, estimated: !!d.estimated, quality: d.quality || null, live: null, state: run.director ? "checking" : "done" });
        now(run); return {};
      }
      s.live = { stage: d.stage, elapsed: d.elapsed, typical: d.typical }; save(run);
    }
  }

  async function stitchStep(run) {
    const ids = run.scenes.map((s) => s.id);
    for (let tries = 0; tries < 2; tries++) {
      if (!run.stitchId) {
        const r = await call(run, "POST", "/api/stitch", { ...run.stitch, ids, native: run.scenes.map((s) => !!s.ownVoice) });
        if (!r.ok || !r.j.id) return { status: "failed", error: r.j.error || "Stitching could not start." };
        run.stitchId = r.j.id; run.step = "Stitching…"; now(run);
      }
      for (let bad = 0; ;) {
        await sleep(stitchPollMs);
        if (over(run)) return { status: "failed", error: "Stitching took too long." };
        const r = await call(run, "GET", "/api/stitch/" + run.stitchId);
        if (!r.ok) { if (++bad > 60) return { status: "failed", error: "Lost contact with the stitch." }; continue; }
        bad = 0;
        if (r.j.status === "running") { if (run.step !== r.j.step) { run.step = r.j.step; save(run); } continue; }
        if (r.j.status === "failed") return r.j;
        if (r.j.status === "completed" && r.j.url) return r.j;
        break; // the server restarted while stitching: the clips are kept, joining them again costs nothing new
      }
      run.stitchId = null;
    }
    return { status: "failed", error: "The server restarted while stitching, so the video was not finished. The clips are safe." };
  }

  async function drive(run) {
    if (live.has(run.id)) return;
    live.add(run.id);
    try {
      const tasks = [];
      run.scenes.forEach((_, i) => { tasks[i] = sceneTask(run, i, tasks).catch((e) => { const s = run.scenes[i]; if ((s.takes || []).length) settle(run, i, "something went wrong: " + String(e.message).slice(0, 100)); else fail(run, s, e.message); }); });
      await Promise.all(tasks);
      const sc = run.scenes, bad = sc.filter((s) => s.state === "failed" || s.state === "skipped").length;
      if (run.stop || sc.some((s) => s.state === "stopped")) {
        run.status = "stopped"; run.note = { title: "Your video run was stopped", body: "Finished scenes are kept." };
      } else if (bad || sc.some((s) => s.state !== "done")) {
        run.status = "failed"; run.note = { title: "A scene failed", body: "Nothing was stitched; your finished scenes are kept." };
      } else {
        const d = await stitchStep(run);
        if (d.status === "completed" && d.url) { run.status = "done"; run.final = d; run.note = { title: "Your video is ready", body: run.title }; }
        else { run.status = "failed"; run.error = d.error || "Stitch failed"; run.note = { title: "Stitching failed", body: "Your clips are kept; open the Story to stitch again." }; }
      }
    } catch (e) {
      run.status = "failed"; run.error = e.message; run.note = { title: "The video run stopped", body: e.message.slice(0, 120) };
    }
    rec(run, (f, id) => f.close(id, { status: run.status, film: run.stitchId ? "story-" + run.stitchId : null, error: run.error }));
    run.endedAt = Date.now(); run.headers = {}; now(run); // the asker's sign-in is not kept once the run is over
    live.delete(run.id);
    try { await notify(run); } catch (e) { console.error("run notification:", e.message); }
  }

  const view = (run) => ({ id: run.id, title: run.title, status: run.status, step: run.step || null, error: run.error || null, note: run.note || null, createdAt: run.createdAt, endedAt: run.endedAt || null,
    stopping: !!run.stop && run.status === "running", final: run.final || null,
    ...(run.director ? { director: { mode: run.director.mode, limit: run.director.limit, spent: run.director.spent, remakes: run.director.remakes || 0, switches: run.director.switches || 0 } } : {}),
    scenes: run.scenes.map((s) => ({ state: s.state, id: s.id || null, ownVoice: !!s.ownVoice, cost: s.cost ?? null, estimated: !!s.estimated, quality: s.quality || null, error: s.error || null, note: s.note || "", live: s.live || null, ...(s.report ? { director: s.report } : {}), ...((s.takes || []).length && s.state !== "done" ? { remaking: s.takes.length } : {}) })) });

  // what the Director compares the clip with: the shot's own words, without any pictures
  const cut = (v, n) => (typeof v === "string" ? v.slice(0, n) : "");
  const wantOf = (b) => { const h = b.shot && typeof b.shot === "object" ? b.shot : {}; return { prompt: cut(b.prompt, 1400), from: cut(h.from, 200), to: cut(h.to, 200), action: cut(h.action, 300), character: cut(b.character, 400), bible: cut(b.bible, 700), still: /^s[a-f0-9]{16}$/.test(b.still_id || "") ? b.still_id : null }; };
  function purse(plan) {
    const d = plan.director; if (!d || !["suggest", "fix"].includes(d.mode)) return null;
    const limit = Math.min(MAX_LIMIT, Number(d.limit));
    if (d.mode === "fix" && !(limit > 0)) throw Object.assign(new Error("Set how many credits the Director may use before it fixes shots."), { status: 400 });
    const checks = usd(plan.scenes.length * CHECK_HOLD);
    return { mode: d.mode, limit: usd(d.mode === "fix" ? limit : checks), spent: 0, checks: 0, remakes: 0, ...(Number(d.cap) > 0 ? { cap: usd(Math.min(MAX_LIMIT, Number(d.cap))) } : {}) };
  }

  function validate(plan) {
    const bad = (m) => { throw Object.assign(new Error(m), { status: 400 }); };
    if (!plan || !Array.isArray(plan.scenes) || !plan.scenes.length || plan.scenes.length > 40) bad("The plan needs between 1 and 40 scenes.");
    if (!plan.stitch || typeof plan.stitch !== "object") bad("The plan has no stitch settings.");
    return plan.scenes.map((s) => {
      if (s && s.have && /^[\w-]+$/.test(String(s.have.id || ""))) return { state: "done", id: String(s.have.id), ownVoice: !!s.have.ownVoice };
      if (!s || !s.body || typeof s.body !== "object" || !String(s.body.prompt || "").trim()) bad("A scene in the plan has no prompt.");
      return { state: "waiting", chain: !!s.chain, body: s.body, want: wantOf(s.body), ...(Number(s.est) > 0 ? { est: usd(s.est) } : {}) };
    });
  }

  function start(plan, { who, headers = {} }) {
    const scenes = validate(plan), director = purse(plan);
    if ([...runs.values()].filter((r) => r.who === who && r.status === "running").length >= 3) throw Object.assign(new Error("Three runs are already going. Wait for one to finish or stop it."), { status: 429 });
    const id = "g" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
    const h = {}; for (const k of HEADERS) if (headers[k]) h[k] = String(headers[k]);
    const run = { id, who, title: String(plan.title || "Story").slice(0, 140), createdAt: Date.now(), status: "running", headers: h, scenes, stitch: plan.stitch, ...(director ? { director } : {}) };
    if (films) try {
      const f = plan.film && typeof plan.film === "object" ? plan.film : {};
      run.film = films.open({ who, project: f.project, run: id, title: run.title, goal: f.goal, mode: director ? director.mode : "off", limit: director ? director.limit : null,
        shots: plan.scenes.map((s, i) => (s.have ? { sid: s.sid, have: String(s.have.id) } : { sid: s.sid || (s.body.production || {}).shot, ...scenes[i].want, want: scenes[i].want.prompt, seconds: s.body.duration, model: s.body.model })) });
    } catch (e) { console.error("film record:", e.message); }
    now(run);
    drive(run);
    return view(run);
  }

  const get = (id, who) => { const r = runs.get(id); return r && r.who === who ? r : null; };
  async function stop(id, who) {
    const run = get(id, who); if (!run) return null;
    if (run.status !== "running") return view(run);
    run.stop = true; save(run);
    await Promise.all(run.scenes.map(async (s) => { if (s.id && s.state === "generating") { const r = await call(run, "POST", "/api/jobs/" + s.id + "/cancel"); if (r.j && r.j.cancelled) { s.cancelling = true; } else if (r.j && r.j.note) s.note = r.j.note; } }));
    save(run);
    return view(run);
  }
  // after a restart: carry on every unfinished run once the server is listening
  function resume(delayMs = 3000) {
    const t = setTimeout(() => { for (const r of runs.values()) if (r.status === "running") drive(r); }, delayMs); t.unref?.();
  }
  const latest = (who) => [...runs.values()].filter((r) => r.who === who && r.endedAt).sort((a, b) => b.endedAt - a.endedAt)[0] || null;

  return { start, get: (id, who) => { const r = get(id, who); return r ? view(r) : null; }, stop, resume, latest: (who) => { const r = latest(who); return r ? view(r) : null; }, runs };
}

module.exports = { createBgRun };
