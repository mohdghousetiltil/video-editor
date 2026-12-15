// HTTP for Anime Anatomy: muscle explainer films drawn in code (lib/anatomy). Writing the episode is one cheap text call,
// the preview sheet is free, and the only paid step of making the film is the narrator's voice (one speech call per line).
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const an = require("../lib/anatomy");
const space = require("../lib/space");
const { TTS_PER_SEC } = require("../lib/spend");

module.exports = function anatomyRoutes(ctx) {
  const { STORE, API, getKey, orFetch, orHeaders, send, readBody, spend, settings, tts, history, serveMp4, serveThumb, renderSlot } = ctx;
  const ROOT = path.join(STORE, "work", "anatomy-films");
  const jobs = new Map(); // id -> { status, progress, step, error, who }
  const dirOf = (id) => path.join(ROOT, id);
  const spoken = (b) => (b.tts || b.say.replace(/(^|\s)[+\-^](?=\S)/g, "$1")).trim();

  async function write(topic) {
    const st = settings.get(), model = st.orchestratorModel || st.textModel, asked = an.planPrompt(topic);
    const r = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(),
      body: JSON.stringify({ model, max_tokens: 3500, response_format: { type: "json_object" }, messages: [{ role: "system", content: asked.system }, { role: "user", content: asked.user }] }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw Object.assign(new Error(require("../lib/unreadable").providerWhy(j.error, "Writing the episode failed")), { status: r.ok ? 502 : r.status });
    spend.log("Anime anatomy", j.usage?.cost, model);
    const txt = j.choices?.[0]?.message?.content || "";
    let data; try { data = JSON.parse(txt.slice(txt.indexOf("{"), txt.lastIndexOf("}") + 1)); } catch { throw Object.assign(new Error(require("../lib/unreadable").unreadable(j, model, txt)), { status: 502 }); }
    return an.cleanPlan(data);
  }

  async function make(id, plan, voice) {
    const job = jobs.get(id), dir = dirOf(id), who = job.who, beatDir = path.join(dir, "voice");
    const note = (more) => { try { history && space.run(who, () => history.put("anat-" + id, { kind: "story", url: `/api/anatomy/${id}/final.mp4`, thumb: `/api/anatomy/${id}/thumb.jpg`, title: plan.title, ...more })); } catch (e) { console.error("anatomy history:", e.message); } };
    try {
      note({ status: "pending" });
      fs.mkdirSync(beatDir, { recursive: true });
      for (const [i, b] of plan.beats.entries()) {
        job.step = `Narrating line ${i + 1} of ${plan.beats.length}`; job.progress = 0.2 * (i / plan.beats.length);
        fs.writeFileSync(path.join(beatDir, `${i}.mp3`), await tts({ model: an.MODEL, voice, text: spoken(b) }));
      }
      job.step = "Waiting for the renderer";
      await renderSlot(async () => {
        job.step = "Drawing the film";
        await an.render({ plan, dir, beatDir, out: path.join(dir, "final.mp4"), onProgress: (p) => (job.progress = 0.2 + 0.8 * p) });
      });
      Object.assign(job, { status: "done", progress: 1, step: "Ready" });
      note({ status: "completed", cost: an.voiceCost(plan, TTS_PER_SEC[an.MODEL]) });
    } catch (e) {
      Object.assign(job, { status: "failed", error: e.message });
      note({ status: "failed", error: e.message });
    }
  }

  return async function handle(req, res, url) {
    if (!url.pathname.startsWith("/api/anatomy")) return false;
    const p = url.pathname.slice("/api/anatomy".length).replace(/^\//, "");
    const done = (code, body) => { send(res, code, body); return true; };
    try {
      let m;
      if (req.method === "GET" && !p) return done(200, { available: true, voices: an.VOICES, perSecond: TTS_PER_SEC[an.MODEL], example: JSON.parse(fs.readFileSync(path.join(__dirname, "..", "lib", "anatomy", "examples", "arms.json"), "utf8")) });
      if (req.method === "GET" && (m = p.match(/^([a-f0-9]{12})(?:\/(final\.mp4|thumb\.jpg|sheet\.jpg))?$/))) {
        const [, id, file] = m, dir = dirOf(id), video = path.join(dir, "final.mp4");
        if (file === "sheet.jpg") {
          if (!fs.existsSync(path.join(dir, "sheet.jpg"))) return done(404, { error: "No preview." });
          res.writeHead(200, { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=600" });
          fs.createReadStream(path.join(dir, "sheet.jpg")).pipe(res);
          return true;
        }
        if (!file) {
          const job = jobs.get(id);
          if (job) return done(200, { status: job.status, step: job.step, progress: job.progress, error: job.error });
          return fs.existsSync(video) ? done(200, { status: "done", progress: 1 }) : done(404, { error: "That film is no longer being made. Make it again." });
        }
        if (!fs.existsSync(video)) return done(404, { error: "No film." });
        if (file === "final.mp4") { serveMp4(req, res, video, url.searchParams.has("download")); return true; }
        await serveThumb(res, video, path.join(dir, "thumb.jpg"));
        return true;
      }
      if (req.method !== "POST" || !["write", "preview", "render"].includes(p)) return done(404, { error: "Not found." });
      const b = await readBody(req, 120000);
      if (p === "write") { // one cheap text call
        const topic = String(b.topic || "").trim();
        if (topic.length < 3) return done(400, { error: "Say which muscle or topic the episode is about." });
        if (!getKey()) return done(500, { error: "OPENROUTER_API_KEY missing. Put it in .env and restart." });
        const blocked = await spend.capBlock();
        if (blocked) return done(429, { error: blocked, limit: true });
        const plan = await write(topic);
        return done(200, { plan, cost: an.voiceCost(plan, TTS_PER_SEC[an.MODEL]) });
      }
      const plan = an.cleanPlan(b.plan);
      if (p === "preview") { // free: one picture per shot, no voice
        const id = crypto.randomBytes(6).toString("hex");
        await renderSlot(() => an.render({ plan, dir: dirOf(id), out: path.join(dirOf(id), "sheet.jpg"), sheet: true }));
        return done(200, { id, sheet: `/api/anatomy/${id}/sheet.jpg`, cost: an.voiceCost(plan, TTS_PER_SEC[an.MODEL]) });
      }
      if (!getKey()) return done(500, { error: "OPENROUTER_API_KEY missing. Put it in .env and restart." });
      const blocked = await spend.capBlock();
      if (blocked) return done(429, { error: blocked, limit: true });
      if ([...jobs.values()].some((j) => j.status === "running")) return done(409, { error: "A film is already being made. Wait for it to finish." });
      const id = crypto.randomBytes(6).toString("hex");
      fs.mkdirSync(dirOf(id), { recursive: true });
      const voice = an.VOICES.includes(b.voice) ? b.voice : an.VOICES[0];
      jobs.set(id, { status: "running", step: "Starting", progress: 0, who: space.current() });
      make(id, plan, voice);
      return done(200, { id });
    } catch (e) {
      return done(e.status || 500, { error: e.message });
    }
  };
};
