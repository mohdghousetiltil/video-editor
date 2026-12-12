// HTTP for Illustrated Story (a look of the 2.5D page). The script and its sources come from /api/explainer/script; here the
// approved script is planned into pictures, narrated and put together. Paid requests happen only from the user's own buttons,
// and a picture that was made is kept: pressing Make again only buys what is missing.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const il = require("../lib/formats/illus");
const { TTS_PER_SEC } = require("../lib/spend");
const space = require("../lib/space");

const SIZES = { "16:9": [1920, 1080], "9:16": [1080, 1920] };
const EXT = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

module.exports = function illusRoutes(ctx) {
  const { STORE, API, getKey, orFetch, orHeaders, send, readBody, spend, settings, tts, history, serveMp4, serveThumb, renderSlot, run, mediaDuration } = ctx;
  const ROOT = path.join(STORE, "work", "illus-films");
  const jobs = new Map(); // id -> { status, step, progress, error, who }
  const dirOf = (id) => path.join(ROOT, id);
  const perSecond = TTS_PER_SEC[il.MODEL];

  async function plan(b, aspect) {
    const { lines, scenes } = il.scenesOf(b.script, 3, b.story === true);
    if (!scenes.length) throw Object.assign(new Error("That script is too long to plan. Shorten it."), { status: 400 });
    const title = String(b.title || "").slice(0, 80), style = il.STYLES[b.style] ? b.style : "stick";
    const st = settings.get(), model = st.orchestratorModel || st.textModel;
    const asked = il.planPrompt({ title, style, scenes, cards: b.cards !== false, story: b.story === true });
    const r = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(),
      body: JSON.stringify({ model, max_tokens: 16000, reasoning: { effort: "low" }, response_format: { type: "json_object" }, messages: [{ role: "system", content: asked.system }, { role: "user", content: asked.user }] }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw Object.assign(new Error(require("../lib/unreadable").providerWhy(j.error, "Planning the pictures failed")), { status: r.ok ? 502 : r.status });
    spend.log("Illustrated story", j.usage?.cost, model);
    const txt = j.choices?.[0]?.message?.content || "";
    let data;
    try { data = JSON.parse(txt.slice(txt.indexOf("{"), txt.lastIndexOf("}") + 1)); } catch { throw Object.assign(new Error(require("../lib/unreadable").unreadable(j, model, txt)), { status: 502 }); }
    const out = il.cleanPlan(data, { title, style, scenes, story: b.story === true });
    return { ...out, aspect, lines };
  }

  const dataUrl = (f) => `data:image/${path.extname(f).slice(1) === "jpg" ? "jpeg" : path.extname(f).slice(1)};base64,${fs.readFileSync(f).toString("base64")}`;
  const found = (dir, base) => ["png", "jpg", "webp"].map((e) => path.join(dir, `${base}.${e}`)).find((f) => fs.existsSync(f));

  // one picture, bought once; the file is kept
  async function picture(dir, base, prompt, aspect, refs = []) {
    const have = found(dir, base);
    if (have) return have;
    const blocked = await spend.capBlock();
    if (blocked) throw Object.assign(new Error(blocked), { status: 429 });
    const model = settings.get().imageModel;
    const body = { model, prompt, n: 1, aspect_ratio: aspect, ...(refs.length ? { input_references: refs.map((f) => ({ type: "image_url", image_url: { url: dataUrl(f) } })) } : {}) };
    const r = await orFetch(`${API}/images`, { method: "POST", headers: orHeaders(), body: JSON.stringify(body) }, { safe: false });
    const j = await r.json().catch(() => ({}));
    const d = j.data?.[0];
    if (!r.ok || !d?.b64_json) throw Object.assign(new Error(!r.ok ? j.error?.message || `Image failed (${r.status})` : "The image model returned no picture."), { status: r.ok ? 502 : r.status });
    spend.log("Illustrated story", j.usage?.cost, model);
    const file = path.join(dir, `${base}.${EXT[d.media_type] || "png"}`);
    fs.writeFileSync(file, Buffer.from(d.b64_json, "base64"));
    return file;
  }

  // an animated scene: the finished clip is copied next to the pictures so the film does not depend on the video cache
  async function takeClips(dir, filmPlan, wanted) {
    const out = {}, notes = [];
    for (const [n, jobId] of Object.entries(wanted || {})) {
      if (!filmPlan.scenes.some((s) => String(s.n) === String(n)) || !/^[\w-]{3,80}$/.test(String(jobId))) continue;
      try { fs.copyFileSync(await ctx.ensureVideo(String(jobId)), path.join(dir, `anim${n}.mp4`)); out[n] = path.join(dir, `anim${n}.mp4`); } catch (e) { notes.push(`Scene ${n}: the animated clip could not be used (${e.message}); it stays a still picture.`); }
    }
    return { out, notes };
  }

  async function make(id, filmPlan, voice, opts = {}) {
    const job = jobs.get(id), dir = dirOf(id), who = job.who;
    const note = (more) => { try { history && space.run(who, () => history.put("illus-" + id, { kind: "story", url: `/api/illus/${id}/final.mp4`, thumb: `/api/illus/${id}/thumb.jpg`, title: filmPlan.title, ...more })); } catch (e) { console.error("illus history:", e.message); } };
    const [W, H] = SIZES[filmPlan.aspect] || SIZES["16:9"];
    try {
      if (!opts.picturesOnly) note({ status: "pending" });
      // 1. the narration, one request per sentence (kept when the film is made again)
      const lines = filmPlan.lines, spoken = [];
      for (const [i, text] of lines.entries()) {
        job.step = `Narrating line ${i + 1} of ${lines.length}`; job.progress = 0.2 * (i / lines.length);
        const f = path.join(dir, `s${i}.mp3`);
        if (!fs.existsSync(f)) fs.writeFileSync(f, await tts({ model: il.MODEL, voice, text }));
        spoken.push(f);
      }
      // 2. one character sheet that every later picture is shown, so the hero stays the same
      let sheet = null;
      if (filmPlan.bible.character) { job.step = "Drawing the character sheet"; sheet = await picture(dir, "sheet", il.sheetPrompt(filmPlan), "16:9"); }
      // 3. the pictures, three at a time; every finished one is kept even when another fails
      const firstOf = new Map();
      filmPlan.scenes.forEach((s) => { if (!s.same && !firstOf.has(s.image)) firstOf.set(s.image, s); });
      const todo = [...firstOf.entries()], files = [], failed = [];
      let next = 0, finished = 0;
      await Promise.all([0, 1, 2].map(async () => {
        while (next < todo.length) {
          const [idx, scene] = todo[next++];
          job.step = `Drawing picture ${Math.min(finished + 1, todo.length)} of ${todo.length}`;
          try { files[idx] = await picture(dir, `p${idx}`, il.imagePrompt(filmPlan, scene), filmPlan.aspect, sheet ? [sheet] : []); } catch (e) { failed.push(e); }
          finished++; job.progress = 0.2 + 0.5 * (finished / todo.length);
        }
      }));
      if (failed.length) throw Object.assign(new Error(`${failed.length} of ${todo.length} pictures could not be made (${failed[0].message}). The others are kept: press Make the film again to finish only the missing ones.`), { kept: true });
      // 4. the timeline from the real length of every spoken line, then the film
      const lengths = [];
      for (const f of spoken) lengths.push(await mediaDuration(f));
      const rows = il.timeline(filmPlan, lengths);
      if (opts.cards === false) rows.forEach((r) => delete r.card); // the user turned the cards off
      const report = filmPlan.story ? il.story.check(rows, lines) : null;
      const kept = opts.clips ? await takeClips(dir, filmPlan, opts.clips) : { out: {}, notes: [] };
      rows.forEach((r) => { if (kept.out[r.scene]) r.animated = true; });
      fs.writeFileSync(path.join(dir, "timeline.json"), JSON.stringify({ title: filmPlan.title, style: filmPlan.style, aspect: filmPlan.aspect, scenes: rows, ...(report ? { story: report } : {}), pictures: files.map((f, i) => ({ image: i, file: path.basename(f), prompt: firstOf.get(i)?.prompt })), review: [...rows.filter((r) => r.flags.length).map((r) => ({ scene: r.scene, flags: r.flags })), ...kept.notes.map((t) => ({ note: t }))] }, null, 1));
      if (opts.picturesOnly) { Object.assign(job, { status: "pictures", progress: 1, step: "Pictures ready" }); return; }
      job.step = "Waiting for the renderer";
      await renderSlot(async () => {
        job.step = "Putting the film together";
        await il.assemble({ dir, rows, files, sentenceFiles: spoken, W, H, fps: 30, run, clips: kept.out, story: !!filmPlan.story, onProgress: (p) => (job.progress = 0.7 + 0.3 * p) });
      });
      Object.assign(job, { status: "done", progress: 1, step: "Ready", report });
      note({ status: "completed" });
    } catch (e) {
      Object.assign(job, { status: "failed", error: e.message, kept: !!e.kept });
      note({ status: "failed", error: e.message });
    }
  }

  return async function handle(req, res, url) {
    if (!url.pathname.startsWith("/api/illus")) return false;
    const p = url.pathname.slice("/api/illus".length).replace(/^\//, "");
    const done = (code, body) => { send(res, code, body); return true; };
    try {
      let m;
      if (req.method === "GET" && (m = p.match(/^([a-f0-9]{12})\/pic\/(\d{1,3})$/))) { // a drawn picture, for choosing which scenes move
        const f = found(dirOf(m[1]), "p" + m[2]);
        if (!f) return done(404, { error: "No picture." });
        res.writeHead(200, { "Content-Type": "image/" + (path.extname(f).slice(1) === "jpg" ? "jpeg" : path.extname(f).slice(1)), "Cache-Control": "private, max-age=3600" });
        fs.createReadStream(f).pipe(res);
        return true;
      }
      if (req.method === "GET" && (m = p.match(/^([a-f0-9]{12})\/scenes$/))) { // each scene with its place in the narration, once the pictures are ready
        try { return done(200, JSON.parse(fs.readFileSync(path.join(dirOf(m[1]), "timeline.json"), "utf8"))); } catch { return done(404, { error: "The pictures are not ready yet." }); }
      }
      if (req.method === "GET" && !p) return done(200, { available: true, voices: il.VOICES, styles: Object.fromEntries(Object.entries(il.STYLES).map(([k, v]) => [k, { label: v.label, sub: v.sub }])), perSecond, maxImages: il.MAX_IMAGES });
      if (req.method === "GET" && (m = p.match(/^([a-f0-9]{12})(?:\/(final\.mp4|thumb\.jpg|timeline\.json))?$/))) {
        const [, id, file] = m, dir = dirOf(id), video = path.join(dir, "final.mp4");
        if (!file) {
          const job = jobs.get(id);
          if (job) return done(200, { status: job.status, step: job.step, progress: job.progress, error: job.error, kept: job.kept, report: job.report });
          if (fs.existsSync(path.join(dir, "timeline.json")) && !fs.existsSync(video)) return done(200, { status: "pictures", progress: 1, step: "Pictures ready" });
          return fs.existsSync(video) ? done(200, { status: "done", progress: 1 }) : done(404, { error: "That film is no longer being made. Press Make the film again." });
        }
        if (file === "timeline.json") {
          if (!fs.existsSync(path.join(dir, file))) return done(404, { error: "No timeline." });
          res.writeHead(200, { "Content-Type": "application/json", "Content-Disposition": "attachment; filename=Scene_Timeline.json" });
          fs.createReadStream(path.join(dir, file)).pipe(res);
          return true;
        }
        if (!fs.existsSync(video)) return done(404, { error: "No film." });
        if (file === "final.mp4") { serveMp4(req, res, video, url.searchParams.has("download")); return true; }
        await serveThumb(res, video, path.join(dir, "thumb.jpg"));
        return true;
      }
      if (req.method !== "POST" || (p !== "plan" && p !== "render" && p !== "pictures")) return done(404, { error: "Not found." });
      const b = await readBody(req, 200000);
      if (!getKey()) return done(500, { error: "OPENROUTER_API_KEY missing. Put it in .env and restart." });
      const blocked = await spend.capBlock();
      if (blocked) return done(429, { error: blocked, limit: true });
      if (p === "plan") {
        const script = String(b.script || "").replace(/\s+/g, " ").trim();
        if (script.split(" ").length < 20) return done(400, { error: "The script needs at least 20 words." });
        if (script.length > 4500) return done(400, { error: "The script is too long. Keep it under 4500 characters." });
        const aspect = SIZES[b.aspect] ? b.aspect : "16:9";
        const out = await plan({ ...b, script }, aspect);
        return done(200, { plan: out, estimate: il.estimate(out, perSecond) });
      }
      if ([...jobs.values()].some((j) => j.status === "running")) return done(409, { error: "A film is already being made. Wait for it to finish." });
      const voice = il.VOICES.includes(b.voice) ? b.voice : il.VOICES[0];
      let id = String(b.id || ""), filmPlan;
      if (id) { // making the same film again: the plan and its pictures on disk are used, nothing already bought is bought twice
        if (!/^[a-f0-9]{12}$/.test(id) || !fs.existsSync(path.join(dirOf(id), "plan.json"))) return done(404, { error: "That film is gone. Plan it again." });
        filmPlan = JSON.parse(fs.readFileSync(path.join(dirOf(id), "plan.json"), "utf8"));
      } else {
        const raw = b.plan || {};
        const scenes = (Array.isArray(raw.scenes) ? raw.scenes : []).slice(0, il.MAX_SCENES).map((s, i) => ({ n: i + 1, sentence: Number(s?.sentence) || 0, text: String(s?.text || "").slice(0, 400).trim() })).filter((s) => s.text);
        const lines = (Array.isArray(raw.lines) ? raw.lines : []).slice(0, 80).map((x) => String(x).slice(0, 600).trim()).filter(Boolean);
        if (scenes.length < 3 || !lines.length || scenes.some((s) => s.sentence >= lines.length || s.sentence < 0)) return done(400, { error: "Plan the film first." });
        filmPlan = { ...il.cleanPlan({ ...raw, scenes: raw.scenes }, { title: raw.title, style: raw.style, scenes, story: raw.story === true }), aspect: SIZES[raw.aspect] ? raw.aspect : "16:9", lines };
        id = crypto.randomBytes(6).toString("hex");
        fs.mkdirSync(dirOf(id), { recursive: true });
        fs.writeFileSync(path.join(dirOf(id), "plan.json"), JSON.stringify(filmPlan));
      }
      jobs.set(id, { status: "running", step: "Starting", progress: 0, who: space.current() });
      make(id, filmPlan, voice, p === "pictures" ? { picturesOnly: true, cards: b.cards } : { cards: b.cards, clips: b.clips && typeof b.clips === "object" ? b.clips : null });
      return done(200, { id });
    } catch (e) {
      return done(e.status || 500, { error: e.message });
    }
  };
};
