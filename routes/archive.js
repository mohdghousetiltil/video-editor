// HTTP for the Archive documentary (a look of the 2.5D page). The script and its sources come from /api/explainer/script; here the
// approved script is planned as paper plates, narrated and drawn. Paid requests happen only from the user's own buttons.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawn } = require("child_process");
const md = require("../lib/formats/archive");
const { TTS_PER_SEC } = require("../lib/spend");
const space = require("../lib/space");

const HOME = path.join(__dirname, "..", "assets", "archive");

const { findPython } = require("./mapdoc");

function draw(python, dir, ffmpeg, onProgress) {
  return new Promise((resolve, reject) => {
    const p = spawn(python, [path.join(HOME, "render.py"), dir], { cwd: HOME, env: { ...process.env, FFMPEG: ffmpeg || "ffmpeg", PYTHONDONTWRITEBYTECODE: "1" } });
    let err = "";
    const timer = setTimeout(() => p.kill("SIGKILL"), 15 * 60000);
    p.stdout.on("data", (d) => { const m = String(d).match(/PROGRESS ([\d.]+)(?![\s\S]*PROGRESS)/); if (m) onProgress(Number(m[1])); });
    p.stderr.on("data", (d) => (err = (err + d).slice(-2000)));
    p.on("error", (e) => { clearTimeout(timer); reject(e); });
    p.on("close", (code) => { clearTimeout(timer); if (code === 0) return resolve(); console.error("archive render:", err); reject(new Error("The archive film could not be drawn." + (((err.trim().split(/\r?\n/).filter(Boolean).pop() || "").slice(0, 220)) ? " (" + err.trim().split(/\r?\n/).filter(Boolean).pop().slice(0, 220) + ")" : ""))); });
  });
}

module.exports = function archiveRoutes(ctx) {
  const { STORE, API, getKey, orFetch, orHeaders, send, readBody, spend, settings, tts, history, serveMp4, serveThumb, renderSlot } = ctx;
  const ROOT = path.join(STORE, "work", "archive-films");
  const jobs = new Map(); // id -> { status, step, progress, error }
  let python;
  const py = () => python || (python = (ctx.findPython || findPython)());
  const drawFilm = ctx.drawFilm || draw;
  const dirOf = (id) => path.join(ROOT, id);

  const styleOf = (v) => (md.STYLES[v] ? v : "plates");
  const PICTURE_CAP = 12, PICTURE_GUESS = 0.04; // a rough price per cut-out picture; the real cost is logged as each one is bought

  // the cut-out pictures the plan wants: the main one of each scene first
  function wantedPictures(filmPlan) {
    if (filmPlan.style === "plates") return [];
    const all = [];
    filmPlan.beats.forEach((b, i) => b.cutouts.forEach((c, k) => { if (c.prompt) all.push({ i, k, prompt: c.prompt, kind: c.kind, rank: k }); }));
    return all.sort((a, b2) => a.rank - b2.rank || a.i - b2.i).slice(0, PICTURE_CAP);
  }

  async function buyPicture(dir, w) {
    const file = path.join(dir, `cut${w.i}_${w.k}.png`);
    if (fs.existsSync(file)) return;
    const model = settings.get().imageModel;
    const prompt = w.kind === "person" ? `${w.prompt}. A vintage black and white archival photograph, head and shoulders, plain background, photographic grain, no text.` : `${w.prompt}. A realistic high quality image of one subject, seen from the side or above, centered, cut out on a plain pure white background, no shadow, no text, no border.`;
    const r = await orFetch(`${API}/images`, { method: "POST", headers: orHeaders(), body: JSON.stringify({ model, prompt, n: 1, aspect_ratio: "1:1" }) }, { safe: false });
    const j = await r.json().catch(() => ({}));
    const d = j.data?.[0];
    if (!r.ok || !d?.b64_json) throw new Error(j.error?.message || `Image failed (${r.status})`);
    spend.log("Archive documentary", j.usage?.cost, model);
    fs.writeFileSync(file, Buffer.from(d.b64_json, "base64"));
  }

  async function plan(b) {
    const style = styleOf(b.style);
    const lines = md.sentences(b.script), title = String(b.title || "").slice(0, 80);
    const st = settings.get(), model = st.orchestratorModel || st.textModel;
    const asked = md.planPrompt({ title, lines, style });
    const r = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(),
      body: JSON.stringify({ model, max_tokens: 12000, reasoning: { effort: "low" }, response_format: { type: "json_object" }, messages: [{ role: "system", content: asked.system }, { role: "user", content: asked.user }] }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw Object.assign(new Error(require("../lib/unreadable").providerWhy(j.error, "Planning the plates failed")), { status: r.ok ? 502 : r.status });
    spend.log("Archive documentary", j.usage?.cost, model);
    const txt = j.choices?.[0]?.message?.content || "";
    let data;
    try { data = JSON.parse(txt.slice(txt.indexOf("{"), txt.lastIndexOf("}") + 1)); } catch { throw Object.assign(new Error(require("../lib/unreadable").unreadable(j, model, txt)), { status: 502 }); }
    return md.cleanPlan(data, { title, lines, style });
  }

  async function make(id, filmPlan, voice, pictures = false, again = false) {
    const job = jobs.get(id), dir = dirOf(id), who = job.who;
    const note = (more) => { try { history && space.run(who, () => history.put("archive-" + id, { kind: "story", url: `/api/archive/${id}/final.mp4`, thumb: `/api/archive/${id}/thumb.jpg`, title: filmPlan.title, ...more })); } catch (e) { console.error("mapdoc history:", e.message); } };
    try {
      note({ status: "pending", error: null, retry: null });
      if (pictures && !again) {
        const want = wantedPictures(filmPlan).slice(0, job.pictureCap ?? PICTURE_CAP);
        for (const [n, w] of want.entries()) {
          job.step = `Making picture ${n + 1} of ${want.length}`; job.progress = 0.15 * (n / want.length);
          try { await buyPicture(dir, w); } catch (e) { console.error("archive picture:", e.message); job.note = "Some pictures could not be made and were drawn instead."; }
        }
      }
      if (!again) for (const [i, beat] of filmPlan.beats.entries()) {
        job.step = `Narrating line ${i + 1} of ${filmPlan.beats.length}`; job.progress = 0.15 + 0.15 * (i / filmPlan.beats.length);
        fs.writeFileSync(path.join(dir, `${i}.mp3`), await tts({ model: md.MODEL, voice, text: beat.text }));
      }
      job.step = "Waiting for the renderer";
      await renderSlot(async () => {
        job.step = "Drawing the film";
        await drawFilm(py(), dir, ctx.FFMPEG, (p) => (job.progress = 0.3 + 0.7 * p));
      });
      for (let i = 0; i < filmPlan.beats.length; i++) fs.rmSync(path.join(dir, `${i}.mp3`), { force: true });
      for (const f of fs.readdirSync(dir)) if (/^cut\d+_\d+\.png$/.test(f)) fs.rmSync(path.join(dir, f), { force: true });
      fs.rmSync(path.join(dir, "mix.wav"), { force: true });
      Object.assign(job, { status: "done", progress: 1, step: "Ready" });
      note({ status: "completed", error: null, retry: null, cost: md.voiceCost(filmPlan.beats.map((x) => x.text), TTS_PER_SEC[md.MODEL]) });
    } catch (e) {
      Object.assign(job, { status: "failed", error: e.message });
      note({ status: "failed", error: e.message, retry: { endpoint: `/api/archive/${id}/retry`, body: {} } }); // the voice and pictures are kept, so a retry only draws again
    }
  }

  return async function handle(req, res, url) {
    if (!url.pathname.startsWith("/api/archive")) return false;
    const p = url.pathname.slice("/api/archive".length).replace(/^\//, "");
    const done = (code, body) => { send(res, code, body); return true; };
    try {
      let m;
      if (req.method === "GET" && !p) return done(200, { available: !!py(), voices: md.VOICES, worlds: md.V.worlds, styles: md.STYLES, perSecond: TTS_PER_SEC[md.MODEL] });
      if (req.method === "GET" && (m = p.match(/^([a-f0-9]{12})(?:\/(final\.mp4|thumb\.jpg|contact\.jpg))?$/))) {
        const [, id, file] = m, dir = dirOf(id), video = path.join(dir, "final.mp4");
        if (!file) {
          const job = jobs.get(id);
          if (job) return done(200, { status: job.status, step: job.step, progress: job.progress, error: job.error, note: job.note });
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
        fs.rmSync(path.join(dir, "final.mp4"), { force: true });
        jobs.set(id, { status: "running", step: "Starting", progress: 0, who: space.current() });
        make(id, filmPlan, undefined, false, true);
        return done(200, { id });
      }
      if (req.method !== "POST" || (p !== "plan" && p !== "render")) return done(404, { error: "Not found." });
      const b = await readBody(req, 200000);
      // nothing is bought for a film this server cannot draw
      if (!py()) return done(503, { error: "This server cannot draw archive films yet: Python with numpy, opencv and pillow is missing." + (findPython.why ? " (" + findPython.why + ")" : "") });
      if (!getKey()) return done(500, { error: "OPENROUTER_API_KEY missing. Put it in .env and restart." });
      const blocked = await spend.capBlock();
      if (blocked) return done(429, { error: blocked, limit: true });
      if (p === "plan") {
        const lines = md.sentences(b.script);
        if (lines.length < 3) return done(400, { error: "The script needs at least three sentences." });
        if (String(b.script).length > 3000) return done(400, { error: "The script is too long for an archive film. Keep it under 3000 characters." });
        const out = await plan(b);
        const pictures = wantedPictures(out).length;
        return done(200, { plan: out, cost: md.voiceCost(lines, TTS_PER_SEC[md.MODEL]), pictures, pictureEach: PICTURE_GUESS });
      }
      const raw = b.plan || {};
      const lines = (Array.isArray(raw.beats) ? raw.beats : []).slice(0, md.MAX_BEATS).map((x) => String(x?.text || "").slice(0, 600).trim()).filter(Boolean);
      if (lines.length < 3 || lines.join(" ").length > 3500) return done(400, { error: "Plan the film first." });
      if ([...jobs.values()].some((j) => j.status === "running")) return done(409, { error: "An archive film is already being made. Wait for it to finish." });
      const id = crypto.randomBytes(6).toString("hex");
      fs.mkdirSync(dirOf(id), { recursive: true });
      const filmPlan = md.cleanPlan(raw, { title: raw.title, lines, style: styleOf(raw.style) });
      const voice = md.VOICES.includes(b.voice) ? b.voice : md.VOICES[0];
      fs.writeFileSync(path.join(dirOf(id), "plan.json"), JSON.stringify(filmPlan));
      jobs.set(id, { status: "running", step: "Starting", progress: 0, who: space.current(), pictureCap: Number.isFinite(Number(b.pictureCap)) ? Math.max(0, Math.min(PICTURE_CAP, Math.round(Number(b.pictureCap)))) : PICTURE_CAP }); // the credits slider can buy fewer pictures
      make(id, filmPlan, voice, filmPlan.style !== "plates" && b.pictures !== false);
      return done(200, { id });
    } catch (e) {
      return done(e.status || 500, { error: e.message });
    }
  };
};
