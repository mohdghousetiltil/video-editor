// HTTP for the Illustrated & Motion Studio (lib/studio), served under /api/stickman because /api/studio belongs to UGC Studio: one project manifest, one Director, one assembly. Free by default: stickman
// scenes are drawn by code. The only outside calls are the optional Director (Google Gemini directly, never OpenRouter) and the
// optional narration, which is refused until the caller says it accepted the price. Nothing here buys a picture or a video.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const space = require("../lib/space");
const { createLimiter } = require("../lib/queue");
const M = require("../lib/studio/manifest");
const D = require("../lib/studio/director");
const T = require("../lib/studio/templates");
const sk = require("../lib/studio/stickman");
const R = require("../lib/studio/renderers");
const asm = require("../lib/studio/assemble");
const audio = require("../lib/estudio/audio");
const estQc = require("../lib/estudio/qc");
const render = require("../lib/estudio/render");
const estManifest = require("../lib/estudio/manifest");
const il = require("../lib/formats/illus");
const { VOICES } = require("../lib/voices");
const { MOODS } = require("../lib/music");

module.exports = function studioRoutes(ctx) {
  const { STORE, API, getKey, orFetch, orHeaders, settings, FFMPEG, send, readBody, history, serveMp4, serveThumb, renderSlot, tts, run, mediaDuration, spend, intel } = ctx;
  const ROOT = path.join(STORE, "work", "studio"), FILMS = path.join(ROOT, "films"), PROJECTS = path.join(ROOT, "projects");
  const PICS = path.join(ROOT, "pictures"); // generated pictures, kept by what they show, shared by every film
  const EXT = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
  const jobs = new Map();
  const caps = () => ({ image: !!getKey() && !!(settings.get().imageModel), graphic: render.available() });
  const oneStill = createLimiter(2);
  const dirOf = (id) => path.join(FILMS, id);
  const pickVoice = (id) => VOICES.find((v) => v.model + "|" + v.voice === id) || audio.DEFAULT_VOICE;
  const hasGemini = () => !!(process.env.GEMINI_API_KEY || "").trim();

  // one picture from the app's approved image provider (the same call Story pictures makes). Only reached after the price was accepted.
  async function fetchPicture({ key, prompt, aspect, dir }) {
    const blocked = await spend.capBlock(); if (blocked) throw Object.assign(new Error(blocked), { status: 429 });
    const model = settings.get().imageModel;
    const r = await orFetch(`${API}/images`, { method: "POST", headers: orHeaders(), body: JSON.stringify({ model, prompt, n: 1, aspect_ratio: aspect }) }, { safe: false });
    const j = await r.json().catch(() => ({})), d = j.data && j.data[0];
    if (!r.ok || !d || !d.b64_json) throw Object.assign(new Error(!r.ok ? (j.error && j.error.message) || `Image failed (${r.status})` : "The image model returned no picture."), { status: r.ok ? 502 : r.status });
    spend.log("Stickman studio", j.usage && j.usage.cost, model);
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${key}.${EXT[d.media_type] || "png"}`);
    fs.writeFileSync(file, Buffer.from(d.b64_json, "base64"));
    return file;
  }
  // one chart, map, timeline or diagram scene, drawn by the Explainer Studio engine
  async function graphicClip(scene, film, dir) {
    const n = estManifest.normalise({ aspect: film.aspect, scenes: [{ id: scene.scene_id, type: scene.render_configuration.type, dur: Math.max(2, scene.duration), data: scene.render_configuration.data }] });
    if (!n.ok) throw new Error("That graphic is not valid: " + n.errors[0]);
    const r = await render.renderFilm(n.manifest, { outDir: path.join(dir, "gfx-" + scene.scene_id.replace(/[^\w-]/g, "")), cacheDir: path.join(ROOT, "gfx-cache"), ffmpeg: FFMPEG, workers: 1, timeoutMs: 10 * 60000 });
    return r.file;
  }

  // the pictures of a film: how many are drawn already, how many would be bought, and the estimate (asking buys nothing)
  const picInfo = (manifest) => {
    const all = asm.pictureList(manifest, PICS), buy = asm.cuts(all), per = il.IMAGE_EST;
    return { total: all.length, cached: all.filter((x) => x.cached).length, toBuy: buy.length, price: per, cost: +(buy.length * per).toFixed(3), provider: caps().image ? settings.get().imageModel : null };
  };
  const assetsOf = (manifest) => { const out = {}, sharp = require("sharp"); return Promise.all(asm.pictureList(manifest, PICS).filter((x) => x.file).map(async (x) => { out[x.key] = "data:image/jpeg;base64," + (await sharp(x.file).resize(640, 640, { fit: "inside" }).jpeg({ quality: 80 }).toBuffer()).toString("base64"); })).then(() => out); };

  function learn(id, film, job, status) {
    try {
      if (!intel) return;
      space.run(job.who, () => intel.capture({ id: "studio-" + id, kind: "studio", task: "studio", feature: "Illustrated & Motion Studio", format: "studio", provider: "code", model: "studio-engine-" + M.VERSION,
        prompt: String(film.title || "").slice(0, 120), aspect: film.aspect, duration: job.seconds || null,
        settings: { aspect: film.aspect, scenes: film.scenes.length, renderers: [...new Set(film.scenes.map((s) => s.renderer_type))], narration: film.narration.enabled, audio: film.audio.mode, style: film.style, approach: film.approach, cached: (job.scenes || []).filter((x) => x.cached).length, pictures: job.pictures ? { drawn: job.pictures.drawn, reused: job.pictures.reused } : null, qc: job.qc ? estQc.summary(job.qc) : null },
        result: { status, error: status === "failed" ? job.error : null, cost: (job.voiceCost || 0) + (job.pictureCost || 0) }, latencyMs: job.ms || null }));
    } catch (e) { console.error("studio intelligence:", e.message); }
  }

  async function make(id, manifest, opt) {
    const job = jobs.get(id), dir = dirOf(id), who = job.who, t0 = Date.now();
    const note = (more) => { try { history && space.run(who, () => history.put("studio-" + id, { kind: "story", url: `/api/stickman/${id}/final.mp4`, thumb: `/api/stickman/${id}/thumb.jpg`, title: manifest.title || "Stickman film", ...more })); } catch (e) { console.error("studio history:", e.message); } };
    try {
      note({ status: "pending" });
      job.step = "Waiting for the renderer";
      await renderSlot(async () => {
        const r = await asm.assemble(manifest, { dir, run, duration: mediaDuration, tts, voice: opt.voice, approvedVoice: opt.approvedVoice, music: opt.music, captions: opt.captions, pictures: { dir: PICS, price: il.IMAGE_EST, approved: opt.approvedPictures, fetch: caps().image ? fetchPicture : null }, graphic: caps().graphic ? graphicClip : null, fontsDir: path.join(__dirname, "..", "fonts", "inter"), signal: job.abort.signal,
          onStep: (s) => (job.step = s), onProgress: (p) => (job.progress = p * 0.96) });
        job.seconds = r.seconds; job.scenes = r.scenes; job.warnings = r.warnings.concat(r.notes); job.voiced = r.voiced; job.pictures = r.pictures; job.pictureCost = r.pictures ? +(r.pictures.drawn * il.IMAGE_EST).toFixed(3) : 0; job.voiceCost = r.voiced ? audio.estimate(asm.view(r.film), opt.voice.model).cost : 0;
        try { job.step = "Checking the film"; job.qc = await estQc.report({ file: r.file, manifest: asm.view(r.film), result: { issues: [], scenes: r.scenes }, voiced: r.voiced, facts: [], FFMPEG, cacheDir: path.join(ROOT, "qc") }); fs.writeFileSync(path.join(dir, "qc.json"), JSON.stringify(job.qc)); } catch (e) { console.error("studio qc:", e.message); }
        fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(r.film));
      });
      job.ms = Date.now() - t0;
      Object.assign(job, { status: "done", progress: 1, step: "Ready" });
      note({ status: "completed", ...(job.qc ? { qc: { score: job.qc.score, status: job.qc.status } } : {}) });
      learn(id, manifest, job, "completed");
    } catch (e) {
      const cancelled = job.abort.signal.aborted;
      Object.assign(job, { status: cancelled ? "cancelled" : "failed", error: cancelled ? "Cancelled." : e.message, blockers: e.blockers, ask: e.status === 402 ? e.message : undefined });
      note({ status: "failed", error: job.error });
      if (!cancelled) learn(id, manifest, job, "failed");
    }
  }

  return async function handle(req, res, url) {
    if (url.pathname !== "/api/stickman" && !url.pathname.startsWith("/api/stickman/")) return false;
    const p = url.pathname.slice("/api/stickman".length).replace(/^\//, "");
    const done = (code, body) => { send(res, code, body); return true; };
    try {
      let m;
      if (req.method === "GET" && !p) return done(200, { available: true, gemini: hasGemini(), templates: T.TEMPLATES, accents: Object.keys(require("../lib/formats/ink").ACCENTS), aspects: Object.keys(M.ASPECTS), actions: sk.ACTIONS, cameras: M.CAMERA, renderers: M.RENDERERS, local: [...asm.LOCAL], voices: VOICES.map((v) => ({ id: v.model + "|" + v.voice, name: v.voice })), moods: MOODS, limits: M.LIMITS });
      if (req.method === "GET" && p === "projects") {
        fs.mkdirSync(PROJECTS, { recursive: true });
        const list = fs.readdirSync(PROJECTS).filter((f) => /^[a-f0-9]{12}\.json$/.test(f)).map((f) => { try { const j = JSON.parse(fs.readFileSync(path.join(PROJECTS, f), "utf8")); return { id: f.slice(0, 12), title: j.manifest.title || "Untitled", updated: j.updated, scenes: j.manifest.scenes.length, aspect: j.manifest.aspect }; } catch { return null; } }).filter(Boolean).sort((a, b) => b.updated - a.updated).slice(0, 40);
        return done(200, { projects: list });
      }
      if (req.method === "GET" && (m = p.match(/^project\/([a-f0-9]{12})$/))) {
        const f = path.join(PROJECTS, m[1] + ".json");
        return fs.existsSync(f) ? done(200, JSON.parse(fs.readFileSync(f, "utf8"))) : done(404, { error: "No such project." });
      }
      if (req.method === "GET" && (m = p.match(/^([a-f0-9]{12})(?:\/(final\.mp4|thumb\.jpg|captions\.srt|qc\.json|manifest\.json))?$/))) {
        const [, id, file] = m, dir = dirOf(id), video = path.join(dir, "final.mp4");
        if (!file) {
          const j = jobs.get(id);
          if (j) return done(200, { status: j.status, step: j.step, progress: j.progress, error: j.error, blockers: j.blockers, ask: j.ask, pictures: j.pictures, qc: j.qc, warnings: j.warnings, scenes: j.scenes, seconds: j.seconds, voiced: j.voiced });
          return fs.existsSync(video) ? done(200, { status: "done", progress: 1 }) : done(404, { error: "That film is no longer being made. Make it again." });
        }
        if (file === "qc.json" || file === "manifest.json" || file === "captions.srt") { const f = path.join(dir, file); return fs.existsSync(f) ? (res.writeHead(200, { "Content-Type": file === "captions.srt" ? "application/x-subrip" : "application/json" }), res.end(fs.readFileSync(f)), true) : done(404, { error: "Not found." }); }
        if (!fs.existsSync(video)) return done(404, { error: "No film." });
        if (file === "final.mp4") { serveMp4(req, res, video, url.searchParams.has("download")); return true; }
        await serveThumb(res, video, path.join(dir, "thumb.jpg"));
        return true;
      }
      if (req.method !== "POST") return done(404, { error: "Not found." });
      if ((m = p.match(/^([a-f0-9]{12})\/cancel$/))) { const j = jobs.get(m[1]); if (!j) return done(404, { error: "No such film." }); if (j.status === "running") j.abort.abort(); return done(200, { ok: true }); }
      const b = await readBody(req, 600000);

      if (p === "import") { // an old project opens as a Studio project; the old files stay where they are, its paid pictures are reused
        const AD = require("../lib/studio/adapters");
        if (b.kind === "ink") {
          const n = AD.fromInk(b.plan || {}, { id: "", title: b.title });
          return done(n.ok ? 200 : 422, { ok: n.ok, manifest: n.manifest, errors: n.errors, imported: { kind: "ink", pictures: 0 }, blockers: [], pictures: picInfo(n.manifest) });
        }
        if (b.kind === "illus" && /^[a-f0-9]{12}$/.test(String(b.id))) {
          const od = path.join(STORE, "work", "illus-films", b.id), pf = path.join(od, "plan.json");
          if (!fs.existsSync(pf)) return done(404, { error: "That Story pictures project is gone." });
          const plan = JSON.parse(fs.readFileSync(pf, "utf8")), n = AD.fromIllus(plan, { id: b.id, narrated: b.narrated !== false });
          if (!n.ok) return done(422, { ok: false, errors: n.errors });
          let reused = 0; fs.mkdirSync(PICS, { recursive: true });
          n.manifest.scenes.forEach((sc, i) => { // the pictures already bought for this story become this project's pictures: the same picture is never paid for twice
            const key = R.imageKey(sc, n.manifest), src = ["png", "jpg", "webp"].map((e) => path.join(od, `p${plan.scenes[i] ? plan.scenes[i].image ?? i + 1 : i + 1}.${e}`)).concat(["png", "jpg", "webp"].map((e) => path.join(od, `p${i + 1}.${e}`))).find((f) => fs.existsSync(f));
            const dst = src && path.join(PICS, key + path.extname(src));
            if (src && !fs.existsSync(dst)) { fs.copyFileSync(src, dst); reused++; }
          });
          return done(200, { ok: true, manifest: n.manifest, warnings: n.warnings, imported: { kind: "illus", pictures: reused }, blockers: asm.blockers(n.manifest, caps()), pictures: picInfo(n.manifest) });
        }
        return done(400, { error: "Say which project to import: kind \"ink\" with its plan, or kind \"illus\" with its id." });
      }
      if (p === "template") { // a ready-made film as native scenes, composed for the chosen aspect ratio
        if (!T.TEMPLATES.includes(b.template)) return done(400, { error: "Unknown template." });
        const n = M.normalise(T.build(b.template, { title: b.title, accent: b.accent, mindsets: b.mindsets, ending: b.ending }, M.ASPECTS[b.aspect] ? b.aspect : "9:16"));
        return done(n.ok ? 200 : 422, { ok: n.ok, manifest: n.manifest, errors: n.errors, estimate: M.estimate(n.manifest), blockers: asm.blockers(n.manifest, caps()), pictures: picInfo(n.manifest) });
      }
      if (p === "validate") {
        const n = M.normalise(b.manifest), v = n.ok ? asm.view(n.manifest) : null, voice = pickVoice(b.voice);
        return done(200, { ok: n.ok, manifest: n.manifest, errors: n.errors, warnings: n.warnings, estimate: M.estimate(n.manifest), blockers: asm.blockers(n.manifest, caps()), pictures: n.ok ? picInfo(n.manifest) : null, voice: v && n.manifest.narration.enabled ? audio.estimate(v, voice.model) : null });
      }
      if (p === "plan") { // the Director: one Gemini call, free tier
        if (!hasGemini()) return done(400, { error: "The Director needs GEMINI_API_KEY (Google Gemini, free tier) in .env. OpenRouter is not used for this." });
        const r = await D.plan({ brief: b.brief, aspect: M.ASPECTS[b.aspect] ? b.aspect : "16:9", seconds: Number(b.seconds) || undefined, narration: b.narration === true, approach: M.APPROACHES.includes(b.approach) ? b.approach : "auto", style: M.STYLES.includes(b.style) ? b.style : "stick", accent: undefined });
        return done(r.ok ? 200 : 422, { ...r, blockers: r.ok ? asm.blockers(r.manifest, caps()) : [], pictures: r.ok ? picInfo(r.manifest) : null });
      }
      if (p === "preview") { // one still frame of one scene, drawn by code (free)
        const n = M.normalise(b.manifest); if (!n.ok) return done(400, { ok: false, errors: n.errors });
        const i = Math.max(0, Math.min(n.manifest.scenes.length - 1, Math.floor(Number(b.scene) || 0))), s = n.manifest.scenes[i];
        if (s.renderer_type === "code_graphic" || s.renderer_type === "animated_diagram") return done(422, { error: `Scene ${i + 1} is a ${s.renderer_type.replace("_", " ")} scene; the chart engine draws it when the film is made, so it has no still preview.` });
        const d = R.prepare(s, n.manifest, await assetsOf(n.manifest));
        if (d.needs) return done(422, { error: `Scene ${i + 1} needs its picture drawn first (about $${il.IMAGE_EST.toFixed(2)}); previews never buy one.`, needs: "image" });
        const t = Math.max(0, Math.min(s.duration, Number(b.t) >= 0 ? Number(b.t) : s.duration * 0.55)), sharp = require("sharp");
        const png = await oneStill(() => sharp(Buffer.from(R.svg(d.W, d.H, asm.dressed(d, s, n.manifest).frame(t))), { limitInputPixels: false }).resize({ width: 640 }).png().toBuffer());
        return done(200, { scene: i, t, image: "data:image/png;base64," + png.toString("base64") });
      }
      if (p === "project") { // save: the same project opens in Quick Create or the Full Story Studio
        const n = M.normalise(b.manifest); if (!n.ok) return done(400, { error: n.errors[0], errors: n.errors });
        fs.mkdirSync(PROJECTS, { recursive: true });
        const id = /^[a-f0-9]{12}$/.test(b.id || "") ? b.id : crypto.randomBytes(6).toString("hex");
        fs.writeFileSync(path.join(PROJECTS, id + ".json"), JSON.stringify({ id, version: M.VERSION, updated: Date.now(), mode: b.mode === "full" ? "full" : "quick", manifest: n.manifest }));
        return done(200, { id });
      }
      if (p === "render") {
        const n = M.normalise(b.manifest); if (!n.ok) return done(400, { error: n.errors[0], errors: n.errors });
        const seconds = n.manifest.scenes.reduce((a, s) => a + s.duration, 0);
        const stop = asm.blockers(n.manifest, caps());
        if (stop.length) return done(422, { error: `Scene ${stop[0].scene} cannot be made: ${stop[0].why}.`, blockers: stop });
        const a = b.audio && typeof b.audio === "object" ? b.audio : {}, opt = { voice: pickVoice(a.voice), music: MOODS.includes(a.music) ? a.music : null, captions: ["burn", "none"].includes(a.captions) ? a.captions : "burn", approvedVoice: a.accept === true };
        const pi = picInfo(n.manifest);
        if (pi.toBuy) {
          if (!(Number(a.pictures) >= pi.toBuy)) return done(402, { error: `${pi.toBuy} picture(s) must be drawn by ${pi.provider || "the image model"}, about $${pi.cost.toFixed(2)} (${pi.cached} already drawn are reused). Approve the price first.`, pictures: pi });
          const blockedP = await spend.capBlock(); if (blockedP) return done(429, { error: blockedP, limit: true });
        }
        opt.approvedPictures = pi.toBuy > 0;
        if (n.manifest.narration.enabled) {
          const est = audio.estimate(asm.view(n.manifest), opt.voice.model);
          if (!est.scenes) return done(400, { error: "No scene has narration to record. Write some, or turn the narrator off." });
          if (!opt.approvedVoice) return done(402, { error: `The narrator costs about $${est.cost.toFixed(3)} with this voice. Confirm the price first.`, estimate: est });
          const blocked = await spend.capBlock(); if (blocked) return done(429, { error: blocked, limit: true });
        }
        if ([...jobs.values()].some((j) => j.status === "running")) return done(409, { error: "A film is already being made. Wait for it to finish." });
        const id = crypto.randomBytes(6).toString("hex");
        fs.mkdirSync(dirOf(id), { recursive: true });
        // a film that was drawn before keeps its scenes: reuse the clip folder of the project when there is one
        if (/^[a-f0-9]{12}$/.test(b.reuse || "") && fs.existsSync(path.join(dirOf(b.reuse), "clips"))) fs.cpSync(path.join(dirOf(b.reuse), "clips"), path.join(dirOf(id), "clips"), { recursive: true });
        jobs.set(id, { status: "running", step: "Starting", progress: 0, who: space.current(), abort: new AbortController() });
        make(id, n.manifest, opt);
        return done(200, { id, seconds });
      }
      return done(404, { error: "Not found." });
    } catch (e) {
      return done(e.status || 500, { error: e.message });
    }
  };
};
