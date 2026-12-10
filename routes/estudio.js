// HTTP for Explainer Studio (lib/estudio): scenes drawn in code from a manifest. Making a film costs nothing (no generative
// video or image model). The only outside call is the optional Director, which asks Google Gemini directly (never OpenRouter).
// Films render in a separate Chrome process behind the app's render slot, one at a time, with progress, cancel and size limits.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const space = require("../lib/space");
const { createLimiter } = require("../lib/queue");
const manifestLib = require("../lib/estudio/manifest");
const edit = require("../lib/estudio/edit");
const director = require("../lib/estudio/director");
const render = require("../lib/estudio/render");
const check = require("../lib/estudio/check");
const samples = require("../lib/estudio/samples");
const audio = require("../lib/estudio/audio");
const estQc = require("../lib/estudio/qc");
const repoLib = require("../lib/estudio/repo");
const { VOICES } = require("../lib/voices");
const { MOODS } = require("../lib/music");

module.exports = function estudioRoutes(ctx, hooks = {}) {
  const { STORE, FFMPEG, send, readBody, history, serveMp4, serveThumb, renderSlot, tts, run, mediaDuration, spend, intel } = ctx;
  const ROOT = path.join(STORE, "work", "estudio"), CACHE = path.join(ROOT, "cache"), FILMS = path.join(ROOT, "films");
  const SMALL = !!(process.env.PUBLIC_URL || "").trim();
  const WORKERS = Math.max(1, Math.min(4, Number(process.env.ESTUDIO_WORKERS) || (SMALL ? 1 : 2)));
  const MAX_SEC = Math.max(10, Number(process.env.ESTUDIO_MAX_SEC) || 240); // longest film one request may ask for
  // a small shared server draws far fewer frames a second than a PC, so it draws 20 a second instead of 30 (set ESTUDIO_FPS to change it)
  const FPS = Math.max(10, Math.min(30, Number(process.env.ESTUDIO_FPS) || (SMALL ? 20 : 30)));
  const CACHE_MB = Math.max(100, Number(process.env.ESTUDIO_CACHE_MB) || 1500);
  const jobs = new Map(); // id -> { status, progress, step, error, who, abort, issues, seconds }
  const oneStill = createLimiter(1);
  let lastRepo = 0;
  const dirOf = (id) => path.join(FILMS, id);
  const fail = (status, message) => Object.assign(new Error(message), { status });

  // oldest scene clips go first when the cache is over its size
  function prune() {
    try {
      const files = fs.readdirSync(CACHE).filter((f) => f.endsWith(".mp4")).map((f) => { const p = path.join(CACHE, f), s = fs.statSync(p); return { p, m: path.join(CACHE, f.replace(/\.mp4$/, ".json")), size: s.size, t: s.mtimeMs }; }).sort((a, b) => a.t - b.t);
      let total = files.reduce((a, f) => a + f.size, 0);
      for (const f of files) { if (total <= CACHE_MB * 1048576) break; fs.rmSync(f.p, { force: true }); fs.rmSync(f.m, { force: true }); total -= f.size; }
    } catch { /* nothing to prune */ }
  }

  // what Intelligence keeps about a film: the shape of it, what it cost and how QC saw it. Never the brief's words beyond a short title, never a key.
  const film_for_learn = (m, opt) => ({ aspect: m.aspect, theme: m.theme, scenes: m.scenes.length, types: [...new Set(m.scenes.map((s) => s.type))], seconds: Math.round(m.scenes.reduce((a, s) => a + s.dur, 0)), voice: opt.narrate ? opt.voice.voice : null, music: opt.music, captions: opt.captions, title: m.title });
  function learn(id, f, job, brief, status) {
    try {
      if (!intel) return;
      space.run(job.who, () => intel.capture({ id: "estudio-" + id, kind: "estudio", task: "estudio", feature: "Explainer Studio", format: "estudio", provider: "code", model: "estudio-engine-" + require("../lib/estudio/engine").VERSION,
        prompt: String(f.title || "").slice(0, 120), aspect: f.aspect, duration: f.seconds, settings: { ...f, planned: !!brief, qc: job.qc ? estQc.summary(job.qc) : null },
        result: { status, error: status === "failed" ? job.error : null, cost: job.voiceCost || 0 }, latencyMs: job.ms || null }));
    } catch (e) { console.error("estudio intelligence:", e.message); }
  }

  async function make(id, manifest, opt, facts = [], brief = "") {
    const job = jobs.get(id), dir = dirOf(id), who = job.who;
    const note = (more) => { try { history && space.run(who, () => history.put("estudio-" + id, { kind: "story", url: `/api/estudio/${id}/final.mp4`, thumb: `/api/estudio/${id}/thumb.jpg`, title: manifest.title || "Explainer", ...more })); } catch (e) { console.error("estudio history:", e.message); } };
    try {
      note({ status: "pending" });
      let film = manifest, tracks = [];
      if (opt.narrate) { // the only paid step, and only when the person accepted its price
        job.step = "Recording the narration";
        tracks = await audio.narrate(manifest, { tts, voice: opt.voice, dir, duration: mediaDuration, signal: job.abort.signal });
        film = audio.fitToAudio(manifest, tracks); job.voiceCost = audio.estimate(manifest, opt.voice.model).cost;
      }
      job.step = "Waiting for the renderer";
      await renderSlot(async () => {
        job.step = "Drawing the scenes";
        film = { ...film, fps: Math.min(film.fps || 30, FPS) };
        const began = Date.now();
        const r = await render.renderFilm(film, { outDir: dir, cacheDir: CACHE, ffmpeg: FFMPEG, workers: WORKERS, signal: job.abort.signal, timeoutMs: 15 * 60000,
          onProgress: (p) => {
            job.progress = p.total ? (p.done / p.total) * 0.92 : 0;
            if (p.total && p.done > 30) { const left = Math.round(((Date.now() - began) / p.done) * (p.total - p.done) / 60000); job.step = "Drawing the scenes · " + p.done + " of " + p.total + " frames" + (left >= 1 ? " · about " + left + " min left" : ""); }
          } });
        job.step = tracks.length || opt.music ? "Mixing the sound" : "Finishing";
        const out = await audio.assemble({ video: r.file, manifest: film, tracks, music: opt.music, captions: opt.captions, out: path.join(dir, "final.mp4"), dir, run, duration: mediaDuration, fontsDir: path.join(__dirname, "..", "fonts", "inter") });
        let qc = null;
        try { job.step = "Checking the film"; qc = await estQc.report({ file: out.file, manifest: film, result: r, voiced: tracks.length > 0, facts, FFMPEG, cacheDir: path.join(ROOT, "qc") }); fs.writeFileSync(path.join(dir, "qc.json"), JSON.stringify(qc)); } catch (e) { console.error("estudio qc:", e.message); }
        job.qc = qc;
        Object.assign(job, { issues: r.issues, seconds: r.seconds, ms: r.ms, scenes: r.scenes, warnings: out.warnings, captions: !!out.srt, burned: out.captionsBurned, voiced: tracks.length > 0 });
      });
      Object.assign(job, { status: "done", progress: 1, step: "Ready" });
      note({ status: "completed", ...(job.qc ? { qc: { score: job.qc.score, status: job.qc.status } } : {}) });
      learn(id, film_for_learn(manifest, opt), job, brief, "completed");
      prune();
    } catch (e) {
      const cancelled = job.abort.signal.aborted;
      Object.assign(job, { status: cancelled ? "cancelled" : "failed", error: cancelled ? "Cancelled." : e.message });
      note({ status: "failed", error: job.error });
      if (!cancelled) learn(id, film_for_learn(manifest, opt), job, brief, "failed");
    }
  }

  return async function handle(req, res, url) {
    if (!url.pathname.startsWith("/api/estudio")) return false;
    const p = url.pathname.slice("/api/estudio".length).replace(/^\//, "");
    const done = (code, body) => { send(res, code, body); return true; };
    try {
      let m;
      if (req.method === "GET" && !p) return done(200, { available: render.available(), gemini: !!(process.env.GEMINI_API_KEY || "").trim(), aspects: manifestLib.ASPECTS, themes: manifestLib.THEMES, types: manifestLib.TYPES, limits: { ...manifestLib.LIMITS, maxSec: MAX_SEC }, engine: require("../lib/estudio/engine").VERSION, voices: VOICES, defaultVoice: audio.DEFAULT_VOICE, moods: MOODS });
      if (req.method === "GET" && p === "sample") return done(200, { manifest: samples.sample(manifestLib.ASPECTS.includes(url.searchParams.get("aspect")) ? url.searchParams.get("aspect") : "16:9", manifestLib.THEMES.includes(url.searchParams.get("theme")) ? url.searchParams.get("theme") : "midnight") });
      if (req.method === "GET" && (m = p.match(/^([a-f0-9]{12})(?:\/(final\.mp4|thumb\.jpg|captions\.srt))?$/))) {
        const [, id, file] = m, dir = dirOf(id), video = path.join(dir, "final.mp4");
        if (!file) {
          const j = jobs.get(id);
          if (j) return done(200, { status: j.status, step: j.step, progress: j.progress, error: j.error, issues: j.issues, qc: j.qc, warnings: j.warnings, captions: j.captions, burned: j.burned, voiced: j.voiced, seconds: j.seconds, ms: j.ms, scenes: j.scenes });
          return fs.existsSync(video) ? done(200, { status: "done", progress: 1 }) : done(404, { error: "That film is no longer being made. Make it again." });
        }
        if (!fs.existsSync(video)) return done(404, { error: "No film." });
        if (file === "captions.srt") { const f = path.join(dir, "captions.srt"); if (!fs.existsSync(f)) return done(404, { error: "No captions." }); res.writeHead(200, { "Content-Type": "application/x-subrip; charset=utf-8", "Content-Disposition": 'attachment; filename="captions.srt"' }); res.end(fs.readFileSync(f)); return true; }
        if (file === "final.mp4") { serveMp4(req, res, video, url.searchParams.has("download")); return true; }
        await serveThumb(res, video, path.join(dir, "thumb.jpg"));
        return true;
      }
      if (req.method !== "POST") return done(404, { error: "Not found." });
      if ((m = p.match(/^([a-f0-9]{12})\/cancel$/))) {
        const j = jobs.get(m[1]); if (!j) return done(404, { error: "No such film." });
        if (j.status === "running") j.abort.abort();
        return done(200, { ok: true });
      }
      const b = await readBody(req, 400000);
      if (p === "validate") { const n = manifestLib.normalise(b.manifest); return done(200, { ok: n.ok, manifest: n.manifest, errors: n.errors, seconds: n.manifest.scenes.reduce((a, s) => a + s.dur, 0) }); }
      if (p === "edit") { const r = Array.isArray(b.ops) ? edit.applyAll(manifestLib.normalise(b.manifest).manifest, b.ops) : edit.apply(manifestLib.normalise(b.manifest).manifest, b.op); return done(r.ok ? 200 : 400, { ok: r.ok, manifest: r.manifest, errors: r.errors, redraw: r.ok ? edit.changed(manifestLib.normalise(b.manifest).manifest, r.manifest) : [] }); }
      const pickVoice = (id) => VOICES.find((v) => v.model + "|" + v.voice === id) || audio.DEFAULT_VOICE;
      if (p === "estimate") return done(200, audio.estimate(manifestLib.normalise(b.manifest).manifest, pickVoice(b.voice).model));
      if (p === "repo") { // GitHub quick project: read-only, text only, github.com only (lib/estudio/repo.js)
        if (Date.now() - lastRepo < 2000) return done(429, { error: "One repository at a time. Wait a moment." });
        lastRepo = Date.now();
        const info = await repoLib.fetchRepo(b.url, { client: hooks.githubClient });
        const q = repoLib.quickManifest(info, { aspect: manifestLib.ASPECTS.includes(b.aspect) ? b.aspect : "16:9", theme: manifestLib.THEMES.includes(b.theme) ? b.theme : "blueprint" });
        return done(200, { ok: q.ok, errors: q.errors, manifest: q.manifest, brief: repoLib.brief(info), notes: info.notes, repo: { name: info.meta.name, owner: info.repo.owner, stars: info.meta.stars, language: info.meta.language, files: info.files.map((f) => f.name) } });
      }
      if (p === "plan") { // the Director: one Gemini call, free tier
        if (!(process.env.GEMINI_API_KEY || "").trim()) return done(400, { error: "The Director needs GEMINI_API_KEY (Google Gemini, free tier) in .env. OpenRouter is not used for this." });
        const r = await director.plan({ brief: b.brief, aspect: b.aspect, theme: b.theme, seconds: Number(b.seconds) || undefined, locale: b.locale === "in" ? "in" : undefined });
        return done(r.ok ? 200 : 422, r);
      }
      if (!render.available()) return done(503, { error: "This server has no Chrome to draw with (set ESTUDIO_CHROME or HYPERFRAMES_BROWSER_PATH)." });
      if (p === "preview") { // up to 3 still frames, with the layout check's findings
        const n = manifestLib.normalise(b.manifest); if (!n.ok) return done(400, { ok: false, errors: n.errors });
        const asks = (Array.isArray(b.frames) ? b.frames : []).slice(0, 3).map((f) => ({ scene: Math.max(0, Math.min(n.manifest.scenes.length - 1, Math.floor(Number(f.scene) || 0))), t: Math.max(0, Math.min(n.manifest.scenes[Math.max(0, Math.min(n.manifest.scenes.length - 1, Math.floor(Number(f.scene) || 0)))].dur - 0.04, Number(f.t) || 0)) }));
        if (!asks.length) return done(400, { error: "Ask for at least one frame." });
        const out = await oneStill(() => render.stills(n.manifest, asks));
        return done(200, { frames: out.map((o, i) => ({ scene: asks[i].scene, t: asks[i].t, image: "data:image/png;base64," + Buffer.from(o.png).toString("base64"), issues: check.analyse([{ t: asks[i].t, reg: o.reg }], n.manifest.aspect) })) });
      }
      if (p === "render") {
        const n = manifestLib.normalise(b.manifest); if (!n.ok) return done(400, { error: n.errors[0], errors: n.errors });
        const seconds = n.manifest.scenes.reduce((a, s) => a + s.dur, 0);
        if (seconds > MAX_SEC) return done(400, { error: `That film is ${Math.round(seconds)} s; this server makes up to ${MAX_SEC} s at a time.` });
        const a = b.audio && typeof b.audio === "object" ? b.audio : {}, opt = { narrate: !!a.narrate, voice: pickVoice(a.voice), music: MOODS.includes(a.music) ? a.music : null, captions: ["burn", "srt", "none"].includes(a.captions) ? a.captions : "none" };
        if (opt.narrate) {
          const est = audio.estimate(n.manifest, opt.voice.model);
          if (!est.scenes) return done(400, { error: "No scene has narration to record. Write some, or turn the voice off." });
          if (a.accept !== true) return done(400, { error: `Narration costs about $${est.cost.toFixed(3)} with this voice. Confirm the price first.`, estimate: est });
          const blocked = await spend.capBlock(); if (blocked) return done(429, { error: blocked, limit: true });
        }
        if ([...jobs.values()].some((j) => j.status === "running")) return done(409, { error: "A film is already being made. Wait for it to finish." });
        const id = crypto.randomBytes(6).toString("hex");
        fs.mkdirSync(dirOf(id), { recursive: true });
        jobs.set(id, { status: "running", step: "Starting", progress: 0, who: space.current(), abort: new AbortController() });
        make(id, n.manifest, opt, (Array.isArray(b.facts) ? b.facts : []).slice(0, 10).map((x) => manifestLib.clean(x, 200)).filter(Boolean), b.planned ? "planned" : "");
        return done(200, { id, seconds });
      }
      return done(404, { error: "Not found." });
    } catch (e) {
      return done(e.status || (e.code === "NO_KEY" ? 400 : e.code === "GEMINI_FAILED" ? 502 : 500), { error: e.message });
    }
  };
};
