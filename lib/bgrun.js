// Full background run: the server makes the whole Story (every scene, then the stitch) so the phone can be locked or the
// page closed. The page hands over a plan (each scene's request exactly as it would have sent it, plus the stitch request);
// this runner then does what the page did, through the app's own endpoints on this server, with the asker's identity, so
// every rule still applies (the monthly and guest spending caps, Intelligence, History, checks). It never pays twice:
//   - a scene is marked "submitting" on disk BEFORE it is sent; after a restart such a scene is reported, never resent;
//   - a scene that already has a job id is only polled; scenes that were done before the run started are reused;
//   - Stop sends nothing new and cancels what the provider lets it cancel (the rest finishes and is kept).
// State lives in data/bgruns.json, so a restart carries on where it was.
const { persistentMap } = require("./store");

const END = ["done", "failed", "skipped", "stopped"];
const sleep = (ms) => new Promise((r) => { const t = setTimeout(r, ms); t.unref?.(); }); // never keeps the process alive by itself
const HEADERS = ["cookie", "x-vd0-role", "x-lang", "referer", "accept-language"];

function createBgRun({ file, base, proxyKey = () => "", notify = async () => {}, fetchImpl = fetch, pollMs = 4000, stitchPollMs = 2000, maxHours = 8 }) {
  const runs = persistentMap(file, { max: 60 });
  const live = new Set(); // run ids being driven in this process

  async function call(run, method, p, body) {
    const h = { "Content-Type": "application/json", ...run.headers };
    const k = proxyKey(); if (k) h["x-proxy-key"] = k;
    try {
      const r = await fetchImpl(base() + p, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(180000) });
      const j = await r.json().catch(() => ({}));
      return { ok: r.ok, status: r.status, j };
    } catch (e) { return { ok: false, status: 0, j: { error: e.message } }; }
  }
  const save = (run) => { runs.set(run.id, run); };
  const now = (run) => { save(run); runs.flush(); }; // written to disk at once: before paying, and when something ends
  const fail = (run, s, msg, state = "failed") => { s.state = state; s.error = String(msg || "failed").slice(0, 400); delete s.body; save(run); };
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
    if (!s.id) {
      if (run.stop) return fail(run, s, "stopped, not started (not paid)", "stopped");
      if (s.state === "submitting") return fail(run, s, "The server restarted while this scene was being sent, so it was not sent again. Check History, then remake it from the Story page.");
      s.state = "submitting"; now(run);
      const r = await call(run, "POST", "/api/generate", s.body);
      if (!r.ok || !r.j.id) return fail(run, s, r.j.error || "The scene could not be started.");
      s.id = r.j.id; s.ownVoice = !!r.j.ownVoice; s.note = r.j.note || ""; s.state = "generating"; delete s.body; now(run);
    }
    s.state = s.state === "done" ? "done" : "generating";
    let bad = 0;
    for (;;) {
      await sleep(pollMs);
      if (over(run)) return fail(run, s, "Took longer than " + maxHours + " hours, so the run gave up on this scene.");
      const r = await call(run, "GET", "/api/jobs/" + s.id);
      if (!r.ok) { if (++bad > 40) return fail(run, s, "Lost contact with this scene: " + (r.j.error || r.status)); continue; }
      bad = 0;
      const d = r.j;
      if (d.status === "cancelled") { s.id = null; return fail(run, s, "stopped (cancelled, not paid)", "stopped"); }
      if (d.status === "failed") return fail(run, s, d.error || "failed");
      if (d.status === "completed") { s.state = "done"; s.cost = d.cost != null ? +d.cost : null; s.estimated = !!d.estimated; s.quality = d.quality || null; s.live = null; now(run); return; }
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
      run.scenes.forEach((_, i) => { tasks[i] = sceneTask(run, i, tasks).catch((e) => fail(run, run.scenes[i], e.message)); });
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
    run.endedAt = Date.now(); run.headers = {}; now(run); // the asker's sign-in is not kept once the run is over
    live.delete(run.id);
    try { await notify(run); } catch (e) { console.error("run notification:", e.message); }
  }

  const view = (run) => ({ id: run.id, title: run.title, status: run.status, step: run.step || null, error: run.error || null, note: run.note || null, createdAt: run.createdAt, endedAt: run.endedAt || null,
    stopping: !!run.stop && run.status === "running", final: run.final || null,
    scenes: run.scenes.map((s) => ({ state: s.state, id: s.id || null, ownVoice: !!s.ownVoice, cost: s.cost ?? null, estimated: !!s.estimated, quality: s.quality || null, error: s.error || null, note: s.note || "", live: s.live || null })) });

  function validate(plan) {
    const bad = (m) => { throw Object.assign(new Error(m), { status: 400 }); };
    if (!plan || !Array.isArray(plan.scenes) || !plan.scenes.length || plan.scenes.length > 40) bad("The plan needs between 1 and 40 scenes.");
    if (!plan.stitch || typeof plan.stitch !== "object") bad("The plan has no stitch settings.");
    return plan.scenes.map((s) => {
      if (s && s.have && /^[\w-]+$/.test(String(s.have.id || ""))) return { state: "done", id: String(s.have.id), ownVoice: !!s.have.ownVoice };
      if (!s || !s.body || typeof s.body !== "object" || !String(s.body.prompt || "").trim()) bad("A scene in the plan has no prompt.");
      return { state: "waiting", chain: !!s.chain, body: s.body };
    });
  }

  function start(plan, { who, headers = {} }) {
    const scenes = validate(plan);
    if ([...runs.values()].filter((r) => r.who === who && r.status === "running").length >= 3) throw Object.assign(new Error("Three runs are already going. Wait for one to finish or stop it."), { status: 429 });
    const id = "g" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
    const h = {}; for (const k of HEADERS) if (headers[k]) h[k] = String(headers[k]);
    const run = { id, who, title: String(plan.title || "Story").slice(0, 140), createdAt: Date.now(), status: "running", headers: h, scenes, stitch: plan.stitch };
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
