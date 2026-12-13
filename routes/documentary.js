// HTTP for the Documentary film (a look of the 2.5D page). The script and its sources come from /api/explainer/script; here the
// approved script is planned as footage shots and paper cards, narrated, the footage generated, and everything cut together.
// Paid requests (plan, narration, footage) happen only from the user's own buttons, at the price shown first.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawn } = require("child_process");
const md = require("../lib/formats/documentary");
const { TTS_PER_SEC } = require("../lib/spend");
const space = require("../lib/space");

const HOME = path.join(__dirname, "..", "assets", "archive");

const { findPython } = require("./mapdoc");

function draw(python, dir, ffmpeg, onProgress) {
  return new Promise((resolve, reject) => {
    const p = spawn(python, [path.join(HOME, "doc_render.py"), dir], { cwd: HOME, env: { ...process.env, FFMPEG: ffmpeg || "ffmpeg", PYTHONDONTWRITEBYTECODE: "1" } });
    let err = "";
    const timer = setTimeout(() => p.kill("SIGKILL"), 15 * 60000);
    p.stdout.on("data", (d) => { const m = String(d).match(/PROGRESS ([\d.]+)(?![\s\S]*PROGRESS)/); if (m) onProgress(Number(m[1])); });
    p.stderr.on("data", (d) => (err = (err + d).slice(-2000)));
    p.on("error", (e) => { clearTimeout(timer); reject(e); });
    p.on("close", (code) => { clearTimeout(timer); if (code === 0) return resolve(); console.error("documentary render:", err); reject(new Error("The documentary could not be put together." + (((err.trim().split(/\r?\n/).filter(Boolean).pop() || "").slice(0, 220)) ? " (" + err.trim().split(/\r?\n/).filter(Boolean).pop().slice(0, 220) + ")" : ""))); });
  });
}

module.exports = function documentaryRoutes(ctx) {
  const { STORE, API, getKey, orFetch, orHeaders, send, readBody, spend, settings, tts, history, serveMp4, serveThumb, renderSlot } = ctx;
  const ROOT = path.join(STORE, "work", "documentary-films");
  const jobs = new Map(); // id -> { status, step, progress, error }
  let python;
  const py = () => python || (python = (ctx.findPython || findPython)());
  const drawFilm = ctx.drawFilm || draw;
  const dirOf = (id) => path.join(ROOT, id);

    async function plan(b) {
    const lines = md.sentences(b.script), title = String(b.title || "").slice(0, 80);
    const st = settings.get(), model = st.orchestratorModel || st.textModel;
    const asked = md.planPrompt({ title, lines });
    const r = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(),
      body: JSON.stringify({ model, max_tokens: 12000, reasoning: { effort: "low" }, response_format: { type: "json_object" }, messages: [{ role: "system", content: asked.system }, { role: "user", content: asked.user }] }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw Object.assign(new Error(require("../lib/unreadable").providerWhy(j.error, "Planning the documentary failed")), { status: r.ok ? 502 : r.status });
    spend.log("Documentary film", j.usage?.cost, model);
    const txt = j.choices?.[0]?.message?.content || "";
    let data;
    try { data = JSON.parse(txt.slice(txt.indexOf("{"), txt.lastIndexOf("}") + 1)); } catch { throw Object.assign(new Error(require("../lib/unreadable").unreadable(j, model, txt)), { status: 502 }); }
    return md.cleanPlan(data, { title, lines });
  }

  // one footage clip: submit, wait, download. Returns the file or null; a failure costs nothing and the beat becomes a title plate.
  async function footage(id, beat, i, job) {
    const dir = dirOf(id), seconds = md.clipSeconds(beat.text), est = +(seconds * md.FOOTAGE_RATE).toFixed(4);
    const blocked = spend.videoBlock ? spend.videoBlock(est, 0) : null;
    if (blocked) { job.notes.push(`Shot ${i + 1}: ${blocked}`); return null; }
    try {
      const body = { model: md.FOOTAGE_MODEL, prompt: beat.shot, duration: seconds, resolution: md.FOOTAGE_RES, aspect_ratio: "16:9", generate_audio: false };
      const r = await orFetch(`${API}/videos`, { method: "POST", headers: orHeaders(), body: JSON.stringify(body) }, { safe: false });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.id) throw new Error(require("../lib/unreadable").providerWhy(j.error, `The video model refused shot ${i + 1}`));
      for (let n = 0; n < 90; n++) { // up to about 7 minutes
        await new Promise((ok) => setTimeout(ok, 5000));
        const q = await (await orFetch(`${API}/videos/${j.id}`, { headers: orHeaders() })).json().catch(() => ({}));
        if (q.status === "failed" || q.status === "cancelled") throw new Error(q.error?.message || q.error || "The clip failed.");
        if (q.status !== "completed") continue;
        const c = await orFetch(`${API}/videos/${j.id}/content?index=0`, { headers: { Authorization: `Bearer ${getKey()}` } });
        if (!c.ok) throw new Error("The clip could not be downloaded.");
        fs.writeFileSync(path.join(dir, `f${i}.mp4`), Buffer.from(await c.arrayBuffer()));
        const cost = Number(q.usage?.cost) || est;
        spend.log("Documentary footage", cost, md.FOOTAGE_MODEL);
        job.footageCost += cost;
        return path.join(dir, `f${i}.mp4`);
      }
      throw new Error("The clip took too long.");
    } catch (e) {
      job.notes.push(`Shot ${i + 1} became a title plate: ${String(e.message).slice(0, 140)}`);
      return null;
    }
  }

  async function make(id, filmPlan, voice, again = false) {
    const job = jobs.get(id), dir = dirOf(id), who = job.who;
    const note = (more) => { try { history && space.run(who, () => history.put("documentary-" + id, { kind: "story", url: `/api/documentary/${id}/final.mp4`, thumb: `/api/documentary/${id}/thumb.jpg`, title: filmPlan.title, ...more })); } catch (e) { console.error("mapdoc history:", e.message); } };
    try {
      note({ status: "pending", error: null, retry: null });
      if (!again) for (const [i, beat] of filmPlan.beats.entries()) {
        job.step = `Narrating line ${i + 1} of ${filmPlan.beats.length}`; job.progress = 0.3 * (i / filmPlan.beats.length);
        fs.writeFileSync(path.join(dir, `${i}.mp3`), await tts({ model: md.MODEL, voice, text: beat.text }));
      }
      const shots = filmPlan.beats.map((b, i) => (b.kind === "footage" ? i : -1)).filter((i) => i >= 0);
      let made = 0;
      const queue = again ? [] : [...shots]; // a redraw reuses the footage already bought
      // two clips at a time keeps the provider's own limits happy
      await Promise.all([0, 1].map(async () => {
        while (queue.length) {
          const i = queue.shift();
          job.step = `Making footage, shot ${made + 1} of ${shots.length}`;
          await footage(id, filmPlan.beats[i], i, job);
          job.progress = 0.3 + 0.45 * (++made / Math.max(1, shots.length));
        }
      }));
      if (!again) fs.writeFileSync(path.join(dir, "cost.json"), JSON.stringify({ footage: job.footageCost }));
      job.step = "Waiting for the renderer";
      await renderSlot(async () => {
        job.step = "Drawing the film";
        await drawFilm(py(), dir, ctx.FFMPEG, (p) => (job.progress = 0.75 + 0.25 * p));
      });
      for (let i = 0; i < filmPlan.beats.length; i++) { fs.rmSync(path.join(dir, `${i}.mp3`), { force: true }); fs.rmSync(path.join(dir, `f${i}.mp4`), { force: true }); }
      fs.rmSync(path.join(dir, "mix.wav"), { force: true });
      Object.assign(job, { status: "done", progress: 1, step: "Ready" });
      note({ status: "completed", error: null, retry: null, cost: +(md.voiceCost(filmPlan.beats.map((x) => x.text), TTS_PER_SEC[md.MODEL]) + job.footageCost).toFixed(4) });
    } catch (e) {
      Object.assign(job, { status: "failed", error: e.message });
      note({ status: "failed", error: e.message, retry: { endpoint: `/api/documentary/${id}/retry`, body: {} } }); // the voice and pictures are kept, so a retry only draws again
    }
  }

  return async function handle(req, res, url) {
    if (!url.pathname.startsWith("/api/documentary")) return false;
    const p = url.pathname.slice("/api/documentary".length).replace(/^\//, "");
    const done = (code, body) => { send(res, code, body); return true; };
    try {
      let m;
      if (req.method === "GET" && !p) return done(200, { available: !!py(), voices: md.VOICES, perSecond: TTS_PER_SEC[md.MODEL], footageRate: md.FOOTAGE_RATE, footageModel: md.FOOTAGE_MODEL });
      if (req.method === "GET" && (m = p.match(/^([a-f0-9]{12})(?:\/(final\.mp4|thumb\.jpg|contact\.jpg))?$/))) {
        const [, id, file] = m, dir = dirOf(id), video = path.join(dir, "final.mp4");
        if (!file) {
          const job = jobs.get(id);
          if (job) return done(200, { status: job.status, step: job.step, progress: job.progress, error: job.error, notes: job.notes, footageCost: +job.footageCost.toFixed(4) });
          return fs.existsSync(video) ? done(200, { status: "done", progress: 1 }) : done(404, { error: "That film is no longer being made. Press Make the film again." });
        }
        if (!fs.existsSync(video)) return done(404, { error: "No film." });
        if (file === "final.mp4") { serveMp4(req, res, video, url.searchParams.has("download")); return true; }
        if (file === "thumb.jpg") { await serveThumb(res, video, path.join(dir, "thumb.jpg")); return true; }
        res.writeHead(200, { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600" });
        fs.createReadStream(path.join(dir, "contact.jpg")).pipe(res);
        return true;
      }
      let again;
      if (req.method === "POST" && (again = p.match(/^([a-f0-9]{12})\/retry$/))) { // draw a failed film again from the voice and pictures it already has: nothing is bought twice
        const id = again[1], dir = dirOf(id);
        if (!py()) return done(503, { error: "This server cannot draw films yet." + (findPython.why ? " (" + findPython.why + ")" : "") });
        if ([...jobs.values()].some((j) => j.status === "running")) return done(409, { error: "A film is already being made. Wait for it to finish." });
        if (!fs.existsSync(path.join(dir, "plan.json")) || !fs.existsSync(path.join(dir, "0.mp3"))) return done(410, { error: "This film's working files are gone, so it cannot be drawn again. Make it again." });
        let filmPlan; try { filmPlan = JSON.parse(fs.readFileSync(path.join(dir, "plan.json"), "utf8")); } catch { return done(410, { error: "This film's plan is unreadable. Make it again." }); }
        let foot = 0; try { foot = Number(JSON.parse(fs.readFileSync(path.join(dir, "cost.json"), "utf8")).footage) || 0; } catch {}
        fs.rmSync(path.join(dir, "final.mp4"), { force: true });
        jobs.set(id, { status: "running", step: "Starting", progress: 0, who: space.current(), notes: [], footageCost: foot });
        make(id, filmPlan, undefined, true);
        return done(200, { id });
      }
      if (req.method !== "POST" || (p !== "plan" && p !== "render")) return done(404, { error: "Not found." });
      const b = await readBody(req, 200000);
      // nothing is bought for a film this server cannot draw
      if (!py()) return done(503, { error: "This server cannot make documentaries yet: Python with numpy, opencv and pillow is missing." + (findPython.why ? " (" + findPython.why + ")" : "") });
      if (!getKey()) return done(500, { error: "OPENROUTER_API_KEY missing. Put it in .env and restart." });
      const blocked = await spend.capBlock();
      if (blocked) return done(429, { error: blocked, limit: true });
      if (p === "plan") {
        const lines = md.sentences(b.script);
        if (lines.length < 3) return done(400, { error: "The script needs at least three sentences." });
        if (String(b.script).length > 3000) return done(400, { error: "The script is too long for a documentary. Keep it under 3000 characters." });
        const out = await plan(b);
        const fc = md.footageCost(out);
        return done(200, { plan: out, cost: +(md.voiceCost(lines, TTS_PER_SEC[md.MODEL]) + fc.cost).toFixed(4), footage: fc, voice: md.voiceCost(lines, TTS_PER_SEC[md.MODEL]) });
      }
      const raw = b.plan || {};
      const lines = (Array.isArray(raw.beats) ? raw.beats : []).slice(0, md.MAX_BEATS).map((x) => String(x?.text || "").slice(0, 600).trim()).filter(Boolean);
      if (lines.length < 3 || lines.join(" ").length > 3500) return done(400, { error: "Plan the film first." });
      if ([...jobs.values()].some((j) => j.status === "running")) return done(409, { error: "A documentary is already being made. Wait for it to finish." });
      const id = crypto.randomBytes(6).toString("hex");
      fs.mkdirSync(dirOf(id), { recursive: true });
      const filmPlan = md.cleanPlan(raw, { title: raw.title, lines, maxFootage: b.footageClips }); // the page's credits slider can buy fewer clips
      // the footage price is shown before the plan is accepted; stop here when it would pass the spending cap
      const fcost = md.footageCost(filmPlan).cost, over = spend.videoBlock ? spend.videoBlock(fcost, 0) : null;
      if (over) { fs.rmSync(dirOf(id), { recursive: true, force: true }); return done(429, { error: over, limit: true }); }
      const voice = md.VOICES.includes(b.voice) ? b.voice : md.VOICES[0];
      fs.writeFileSync(path.join(dirOf(id), "plan.json"), JSON.stringify(filmPlan));
      jobs.set(id, { status: "running", step: "Starting", progress: 0, who: space.current(), notes: [], footageCost: 0 });
      make(id, filmPlan, voice);
      return done(200, { id });
    } catch (e) {
      return done(e.status || 500, { error: e.message });
    }
  };
};
