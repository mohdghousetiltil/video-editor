// HTTP for Ink Motion: stickman films drawn entirely in code (lib/formats/ink.js). Making a film costs nothing; the
// only paid step is the optional text call that picks a scene and its words for a topic.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const ink = require("../lib/formats/ink");
const space = require("../lib/space");

module.exports = function inkRoutes(ctx) {
  const { STORE, API, getKey, orFetch, orHeaders, send, readBody, spend, settings, history, serveMp4, serveThumb, renderSlot } = ctx;
  const ROOT = path.join(STORE, "work", "ink-films");
  const jobs = new Map(); // id -> { status, progress, step, error, who }
  const dirOf = (id) => path.join(ROOT, id);

  async function plan(topic) {
    const st = settings.get(), model = st.orchestratorModel || st.textModel, asked = ink.planPrompt(topic);
    const r = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(),
      body: JSON.stringify({ model, max_tokens: 800, response_format: { type: "json_object" }, messages: [{ role: "system", content: asked.system }, { role: "user", content: asked.user }] }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw Object.assign(new Error(require("../lib/unreadable").providerWhy(j.error, "Planning the animation failed")), { status: r.ok ? 502 : r.status });
    spend.log("Ink motion", j.usage?.cost, model);
    const txt = j.choices?.[0]?.message?.content || "";
    let data; try { data = JSON.parse(txt.slice(txt.indexOf("{"), txt.lastIndexOf("}") + 1)); } catch { throw Object.assign(new Error(require("../lib/unreadable").unreadable(j, model, txt)), { status: 502 }); }
    return ink.cleanPlan(data);
  }

  async function make(id, filmPlan) {
    const job = jobs.get(id), dir = dirOf(id), who = job.who;
    const note = (more) => { try { history && space.run(who, () => history.put("ink-" + id, { kind: "story", url: `/api/ink/${id}/final.mp4`, thumb: `/api/ink/${id}/thumb.jpg`, title: filmPlan.title, ...more })); } catch (e) { console.error("ink history:", e.message); } };
    try {
      note({ status: "pending" });
      job.step = "Waiting for the renderer";
      await renderSlot(async () => {
        job.step = "Drawing the animation";
        await ink.render({ plan: filmPlan, dir, onProgress: (p) => (job.progress = p) });
      });
      Object.assign(job, { status: "done", progress: 1, step: "Ready" });
      note({ status: "completed" });
    } catch (e) {
      Object.assign(job, { status: "failed", error: e.message });
      note({ status: "failed", error: e.message });
    }
  }

  return async function handle(req, res, url) {
    if (!url.pathname.startsWith("/api/ink")) return false;
    const p = url.pathname.slice("/api/ink".length).replace(/^\//, "");
    const done = (code, body) => { send(res, code, body); return true; };
    try {
      let m;
      if (req.method === "GET" && !p) return done(200, { available: true, templates: ink.TEMPLATES, accents: Object.keys(ink.ACCENTS), seconds: 22 });
      if (req.method === "GET" && (m = p.match(/^([a-f0-9]{12})(?:\/(final\.mp4|thumb\.jpg))?$/))) {
        const [, id, file] = m, dir = dirOf(id), video = path.join(dir, "final.mp4");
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
      if (req.method !== "POST" || (p !== "plan" && p !== "render")) return done(404, { error: "Not found." });
      const b = await readBody(req, 20000);
      if (p === "plan") { // one cheap text call
        const topic = String(b.topic || "").trim();
        if (topic.length < 3) return done(400, { error: "Describe the topic first." });
        if (!getKey()) return done(500, { error: "OPENROUTER_API_KEY missing. Put it in .env and restart." });
        const blocked = await spend.capBlock();
        if (blocked) return done(429, { error: blocked, limit: true });
        return done(200, { plan: await plan(topic) });
      }
      if ([...jobs.values()].some((j) => j.status === "running")) return done(409, { error: "A film is already being made. Wait for it to finish." });
      const filmPlan = ink.cleanPlan(b.plan); // free: nothing in it can cost money
      const id = crypto.randomBytes(6).toString("hex");
      fs.mkdirSync(dirOf(id), { recursive: true });
      jobs.set(id, { status: "running", step: "Starting", progress: 0, who: space.current() });
      make(id, filmPlan);
      return done(200, { id });
    } catch (e) {
      return done(e.status || 500, { error: e.message });
    }
  };
};
