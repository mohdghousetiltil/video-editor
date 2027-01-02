// HTTP for the 3D guide (the second mode of Story). The 3D animation and the guide pictures are drawn in the browser for free; here each guide
// picture becomes a cinematic still (image model) and the approved stills become the film (video model). Paid requests happen only from the
// user's own buttons, one still or one film per request, and every one checks the monthly cap first.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const g3 = require("../lib/guide3d");
const assetLib = require("../lib/asset-library"); // ready 3D models from the CC0 library, picked per idea
const space = require("../lib/space");

module.exports = function guide3dRoutes(ctx) {
  const { STORE, API, getKey, orFetch, orHeaders, send, readBody, spend, history, serveMp4, serveThumb, textRouter } = ctx;
  const ROOT = path.join(STORE, "work", "guide3d");
  const jobs = new Map(); // id -> { status, step, error, cost }
  const dirOf = (id) => path.join(ROOT, id);

  async function still(b) {
    const prompt = g3.stillPrompt(b.scene, b.shot, b.subject, b.fix, b.idea, b.cameo, b.camera, b.style, g3.isPicture(b.look));
    if (!prompt) throw Object.assign(new Error("Pick a scene and a shot."), { status: 400 });
    if (!g3.isPicture(b.frame)) throw Object.assign(new Error("The guide picture is missing or too large."), { status: 400 });
    const faces = (Array.isArray(b.cameo?.images) ? b.cameo.images : []).filter(g3.isPicture).slice(0, 3);
    const asked = { model: g3.STILL_MODEL, prompt, n: 1, aspect_ratio: "16:9", input_references: [b.frame, ...(g3.cleanCameo(b.cameo) ? faces : []), ...(g3.isPicture(b.look) ? [b.look] : [])].map((u) => ({ type: "image_url", image_url: { url: u } })) };
    const r = await orFetch(`${API}/images`, { method: "POST", headers: orHeaders(), body: JSON.stringify(asked) }, { safe: false });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error?.message || `Picture failed (${r.status})`), { status: r.status });
    const d = j.data?.[0];
    if (!d?.b64_json) throw Object.assign(new Error("The image model returned no picture."), { status: 502 });
    const cost = Number(j.usage?.cost) || g3.STILL_COST;
    spend.log("3D guide picture", cost, g3.STILL_MODEL);
    return { image: `data:${d.media_type || "image/png"};base64,${d.b64_json}`, cost };
  }

  // the automatic flow looks at each still before it is used: exactly one horse and rider, sound anatomy, sharp. A check that cannot run does not block.
  async function check(b) {
    if (!g3.isPicture(b.image)) throw Object.assign(new Error("The picture is missing or too large."), { status: 400 });
    const r = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(), body: JSON.stringify({ model: g3.CHECK_MODEL, max_tokens: 300, temperature: 0, messages: [{ role: "user", content: [{ type: "text", text: (b.scene === "world" ? g3.CHECK_PROMPT_WORLD : g3.CHECK_PROMPT) + (g3.isPicture(b.look) ? g3.CHECK_LOOK : "") }, { type: "image_url", image_url: { url: b.image } }, ...(g3.isPicture(b.face) ? [{ type: "image_url", image_url: { url: b.face } }] : []), ...(g3.isPicture(b.look) ? [{ type: "image_url", image_url: { url: b.look } }] : [])] }] }) }, { safe: false });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: true, unchecked: true };
    spend.log("3D guide check", Number(j.usage?.cost) || g3.CHECK_COST, g3.CHECK_MODEL);
    const txt = String(j.choices?.[0]?.message?.content || ""), m = txt.match(/\{[\s\S]*\}/);
    try { const v = JSON.parse(m ? m[0] : txt); const same = v.same !== false; if (b.scene === "world") return { ok: v.ok === true && same, onlyLook: v.ok === true && !same, problems: String(v.problems || "").slice(0, 200) }; const fine = v.ok === true && v.face !== false && Number(v.horses) === 1 && Number(v.riders) === 1; return { ok: fine && same, onlyLook: fine && !same, horses: v.horses, riders: v.riders, problems: String(v.problems || "").slice(0, 200) }; } catch (e) { return { ok: true, unchecked: true }; }
  }

  // after the 3D render: the vision model looks at the four shots and names clear faults. Never blocks: a look that cannot run says everything is fine.
  async function review(b) {
    const imgs = (Array.isArray(b.images) ? b.images : []).filter(g3.isPicture).slice(0, 4);
    if (imgs.length < 2) return { ok: true, problems: [], unchecked: true };
    let r; try {
      r = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(), body: JSON.stringify({ model: g3.CHECK_MODEL, max_tokens: 1500, temperature: 0, reasoning: { effort: "low" }, messages: [{ role: "user", content: [{ type: "text", text: g3.reviewPrompt(b.idea, (Array.isArray(b.models) ? b.models : []).filter((m) => m && typeof m.name === "string"), (Array.isArray(b.errors) ? b.errors : []).map((e) => String(e || "").slice(0, 200)).filter(Boolean)) }, ...imgs.map((u) => ({ type: "image_url", image_url: { url: u } }))] }] }) });
    } catch { return { ok: true, problems: [], unchecked: true }; }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: true, problems: [], unchecked: true };
    spend.log("3D guide review", Number(j.usage?.cost) || g3.REVIEW_COST, g3.CHECK_MODEL);
    const c = j.choices?.[0]?.message?.content, text = Array.isArray(c) ? c.map((x) => (typeof x === "string" ? x : x?.text || "")).join("") : String(c || "");
    return g3.cleanReview(text);
  }

  // write the scene from the idea: one cheap text call. If it is unavailable the director's own words are used as they are.
  async function writeScene(b) {
    const idea = g3.cleanIdea(b.idea);
    if (!idea) return { scene: "" };
    const res = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(), body: JSON.stringify({ model: g3.CHECK_MODEL, max_tokens: 500, temperature: 0.8, messages: [{ role: "user", content: g3.scenePrompt(idea, b.cameo) }] }) }, { safe: false });
    const j = await res.json().catch(() => ({}));
    const text = g3.cleanScene(String(j.choices?.[0]?.message?.content || "").replace(/^["'\s]+|["'\s]+$/g, ""));
    if (!res.ok || text.length < 40) return { scene: idea, unwritten: true };
    spend.log("3D guide scene", Number(j.usage?.cost) || g3.SCENE_COST, g3.CHECK_MODEL);
    return { scene: text };
  }

  // the dice: one fresh idea (a fraction of a cent). If the AI cannot be reached the page uses its own saved ideas.
  // the dice (lib/guide3d.js ideaPrompt): ideas come in AI-written batches, each roll takes the next one that is unlike anything handed out
  // lately (this page's recent rolls plus the last 200 the server gave), and an empty queue asks the AI for a fresh batch
  const ideaQueue = [], ideaSeen = [];
  async function writeIdea(b) {
    const recent = [...(Array.isArray(b.recent) ? b.recent : []).slice(-30).map((x) => g3.cleanIdea(x, 300)), ...ideaSeen];
    const fresh = (x) => !recent.some((y) => g3.sameIdea(x, y));
    let idea = "";
    while (ideaQueue.length && !idea) { const x = ideaQueue.shift(); if (fresh(x)) idea = x; }
    if (!idea) {
      const res = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(), body: JSON.stringify({ model: g3.CHECK_MODEL, max_tokens: 700, temperature: 1.1, messages: [{ role: "user", content: g3.ideaPrompt(recent) }] }) }, { safe: false });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) return { idea: "", saved: true };
      spend.log("3D guide ideas", Number(j.usage?.cost) || g3.IDEA_COST, g3.CHECK_MODEL);
      const list = g3.cleanIdeaList(j.choices?.[0]?.message?.content).filter(fresh);
      for (let i = list.length - 1; i > 0; i--) { const k = Math.floor(Math.random() * (i + 1)); [list[i], list[k]] = [list[k], list[i]]; }
      idea = list.shift() || ""; ideaQueue.push(...list);
    }
    if (!idea) return { idea: "", saved: true };
    ideaSeen.push(idea); if (ideaSeen.length > 200) ideaSeen.shift();
    return { idea };
  }

  // write the Three.js scene for the idea (one text call, a few cents). The reply is checked here, then only ever run in the browser's locked sandbox.
  async function writeWorld(b) {
    const idea = g3.cleanIdea(b.idea, 600);
    if (!idea) throw Object.assign(new Error("Write the idea first."), { status: 400 });
    let last = "The 3D scene could not be written.", kept1 = null; const secs = g3.sceneSecondsOf(idea, b.secs); /* an edit keeps the scene's length */
    const kept = b.edit && b.code ? assetLib.byName(g3.modelNamesIn(b.code).filter((x) => x.startsWith("lib-"))) : [];
    const lib = [...kept, ...assetLib.pick(idea + " " + (b.edit ? g3.cleanIdea(b.edit, 400) : ""), 40).filter((m) => !kept.some((k) => k.name === m.name))];
    // the writer: the code3d job of the text router (Muse Spark 1.3 first, Gemini 3.5 Flash only after an outage, a timeout or an empty answer).
    // A new scene thinks harder (medium); a fix or a change by words only rewrites what it must (low).
    const effort = b.edit && b.code ? "low" : "medium";
    const ask1 = async (model, content) => {
      const res = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(), body: JSON.stringify({ model, max_tokens: 24000, temperature: 0.6, reasoning: { effort }, messages: [{ role: "user", content }] }) }, { safe: false });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw Object.assign(new Error(j.error?.message || `The 3D scene could not be written (${res.status}).`), { status: res.status });
      const cost = Number(j.usage?.cost) || g3.WORLD_COST; spend.log("3D guide world", cost, model);
      const msg = j.choices?.[0]?.message || {}, c = msg.content;
      return { j, msg, model, cost, finish_reason: j.choices?.[0]?.finish_reason, text: Array.isArray(c) ? c.map((x) => (typeof x === "string" ? x : x?.text || "")).join("") : String(c || "") };
    };
    const write = (content) => (textRouter ? textRouter.call(g3.CODE_JOB, (m) => ask1(m, content)) : ask1(g3.CHECK_MODEL, content));
    for (let n = 0; n < 2; n++) {
      const got = await write((b.edit && b.code ? g3.worldEditPrompt(idea, b.code, b.edit, b.style, lib, secs) : g3.worldPrompt(idea, b.style, lib, secs)) + (n ? " The last answer failed: " + last + " Answer again, fixing that." : ""));
      const { j, msg, text } = got;
      const w = g3.cleanWorld(text);
      if (textRouter && got.model) textRouter.record(g3.CODE_JOB, got.model, { ok: !w.error }); /* the router learns how often each writer's code is usable */
      if (!w.error) w.writer = got.model; if (!w.error) w.code = g3.addTints(idea, w.code);
      if (!w.error) {
        const used = new Set(g3.modelNamesIn(w.code)), done = { ...w, secs, ...g3.seasonOf(idea + " " + (b.edit ? g3.cleanIdea(b.edit, 400) : "")), library: lib.filter((m) => used.has(m.name)), sky: assetLib.pickSky(idea + " " + (b.edit ? g3.cleanIdea(b.edit, 400) : "")) };
        // the idea names a thing that has a realistic library model here, but the code built it from shapes: one more try naming the model (the first scene stays as the fallback)
        const miss = n ? [] : g3.missingThings(idea, w.code, lib);
        if (!miss.length) return done;
        kept1 = done; last = "It built " + miss.map((x) => "the " + x.word + " from shapes although " + x.name + " is listed").join(" and ") + ". Load " + miss.map((x) => "K.model('" + x.name + "')").join(" and ") + " for " + (miss.length > 1 ? "them" : "it") + " instead and keep the rest.";
        console.log("3D guide world: retry for library models", miss.map((x) => x.name).join(", "));
        continue;
      }
      if (kept1) return kept1;
      // say what came back (the finish reason and the start of the reply) so a failure can be understood instead of guessed at
      last = `${w.error} (${j.choices?.[0]?.finish_reason || "no finish reason"}, ${text.length} characters: ${text.replace(/\s+/g, " ").slice(0, 90) || "empty"})`;
      console.error("3D guide world: unusable reply", last, "| reasoning chars:", String(msg.reasoning || "").length);
    }
    if (kept1) return kept1;
    throw Object.assign(new Error(last), { status: 422 });
  }

  // the guide animation as a real video: the page draws each frame, sends them in small batches, and ffmpeg joins them (free, no AI)
  async function exportGuide(b) {
    const sid = String(b.sid || "");
    if (!/^[a-f0-9]{12}$/.test(sid)) throw Object.assign(new Error("Bad export id."), { status: 400 });
    const dir = path.join(ROOT, "export-" + sid); fs.mkdirSync(dir, { recursive: true });
    if (Array.isArray(b.frames)) {
      const start = Math.max(0, Math.floor(Number(b.index) || 0));
      if (b.frames.length > 40 || start + b.frames.length > 760) throw Object.assign(new Error("Too many frames."), { status: 400 });
      b.frames.forEach((u, i) => { const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(u)); if (!m) throw Object.assign(new Error("Frame " + (start + i) + " is not a JPEG picture."), { status: 400 }); fs.writeFileSync(path.join(dir, "f" + String(start + i).padStart(5, "0") + ".jpg"), Buffer.from(m[1], "base64")); });
      return { ok: true };
    }
    // how many frames are already here, in order from the first: an export cut off (a phone that crashed or reloaded) carries on from there
    if (b.status) { let have = 0; while (have < 760 && fs.existsSync(path.join(dir, "f" + String(have).padStart(5, "0") + ".jpg"))) have++; return { have, joined: fs.existsSync(path.join(dir, "guide.mp4")) }; }
    if (!b.done) throw Object.assign(new Error("Nothing to do."), { status: 400 });
    const out = path.join(dir, "guide.mp4"), fps = 24;
    await new Promise((res, rej) => {
      const p = require("child_process").spawn(ctx.FFMPEG || "ffmpeg", ["-y", "-framerate", String(fps), "-i", path.join(dir, "f%05d.jpg"), "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-crf", "21", "-movflags", "+faststart", out], { stdio: "ignore" });
      p.on("error", rej); p.on("close", (c) => (c === 0 ? res() : rej(new Error("Could not join the frames into a video."))));
    });
    for (const f of fs.readdirSync(dir)) if (f.endsWith(".jpg")) fs.unlinkSync(path.join(dir, f));
    return { ok: true, url: "/api/guide3d/export-" + sid + ".mp4" };
  }

  // every film belongs to a story: a short unique value shared by all its parts, plus the part number and the idea behind it
  function storyOf(b) {
    const story = /^ST-[0-9A-F]{8}$/.test(String(b.story || "")) ? String(b.story) : "ST-" + crypto.randomBytes(4).toString("hex").toUpperCase();
    const part = Math.max(1, Math.min(99, Math.floor(Number(b.part)) || 1));
    return { story, part, idea: g3.cleanIdea ? g3.cleanIdea(b.idea, 300) : String(b.idea || "").slice(0, 300) };
  }
  async function make(id, request, title, modelId, meta = {}) {
    const job = jobs.get(id), dir = dirOf(id), who = job.who;
    const note = (more) => { try { history && space.run(who, () => history.put("guide3d-" + id, { kind: "story", url: `/api/guide3d/${id}/final.mp4`, thumb: `/api/guide3d/${id}/thumb.jpg`, title: meta.part > 1 ? `${title} · Part ${meta.part}` : title, ...(meta.story ? { story: meta.story, part: meta.part, idea: meta.idea } : {}), ...more })); } catch (e) { console.error("guide3d history:", e.message); } };
    try {
      note({ status: "pending", error: null });
      job.step = "Sending the pictures to the video model";
      const r = await orFetch(`${API}/videos`, { method: "POST", headers: orHeaders(), body: JSON.stringify(request.body) }, { safe: false });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.id) throw new Error(j.error?.message || `The video model refused the request (${r.status}).`);
      job.step = "The video model is drawing the film";
      for (let n = 0; n < 120; n++) { // up to about 16 minutes
        await new Promise((s) => setTimeout(s, ctx.POLL_MS || 8000));
        const p = await (await orFetch(`${API}/videos/${j.id}`, { headers: orHeaders() })).json().catch(() => ({}));
        if (p.status === "failed" || p.status === "cancelled" || p.status === "expired") throw new Error(p.error?.message || (typeof p.error === "string" ? p.error : "") || "The video model could not make this film. You were not charged.");
        if (p.status === "completed") {
          const c = await orFetch(`${API}/videos/${j.id}/content?index=0`, { headers: { Authorization: `Bearer ${getKey()}` } });
          if (!c.ok) throw new Error(`Could not download the film (${c.status}).`);
          fs.writeFileSync(path.join(dir, "final.mp4"), Buffer.from(await c.arrayBuffer()));
          const cost = Number(p.usage?.cost) || request.video;
          spend.log("3D guide video", cost, modelId);
          Object.assign(job, { status: "done", step: "Ready", cost });
          note({ status: "completed", error: null, cost });
          return;
        }
      }
      throw new Error("The film is taking too long. Check the Videos list in a few minutes.");
    } catch (e) {
      Object.assign(job, { status: "failed", error: e.message });
      note({ status: "failed", error: e.message });
    }
  }

  // a paid scene step (writing the scene, the vision check) is kept here for 20 minutes under the page's own id, so a page that was
  // reloaded or closed while it waited collects the answer instead of losing it and paying again
  const kept = new Map();
  const keepFor = (rid) => space.current() + ":" + rid;
  const keepRun = async (rid, work) => {
    const k = keepFor(rid), e = { at: Date.now() }; kept.set(k, e);
    for (const [key, v] of kept) if (Date.now() - v.at > 20 * 60000) kept.delete(key);
    try { e.done = { code: 200, body: await work() }; } catch (err) { e.done = { code: err.status || 500, body: { error: err.message } }; }
    return e.done;
  };

  return async function handle(req, res, url) {
    if (!url.pathname.startsWith("/api/guide3d")) return false;
    const p = url.pathname.slice("/api/guide3d".length).replace(/^\//, "");
    const done = (code, body) => { send(res, code, body); return true; };
    try {
      let m;
      if (req.method === "GET" && !p) {
        return done(200, {
          scenes: Object.values(g3.SCENES).map((s) => ({ id: s.id, name: s.name, subject: s.subject, shots: s.shots })),
          models: Object.entries(g3.MODELS).map(([id, x]) => ({ id, name: x.name, resolution: x.resolution, perSecond: x.guidePerSecond || x.perSecond, needs: x.needs, note: x.note, cheapest: !!x.cheapest })),
          seconds: g3.SECONDS, defaultSeconds: g3.DEFAULT_SECONDS, stillCost: g3.STILL_COST, checkCost: g3.CHECK_COST, reviewCost: g3.REVIEW_COST, fixRounds: g3.FIX_ROUNDS, goodScore: g3.GOOD_SCORE, worldCost: g3.WORLD_COST, models3d: g3.MODELS3D, styles: g3.STYLES.map((x) => ({ id: x.id, name: x.name, look: x.look })), editRate: g3.GUIDE_MODELS.guided.perSecond, guideModels: Object.entries(g3.GUIDE_MODELS).map(([id, x]) => ({ id, name: x.name, perSecond: x.perSecond, note: x.note })), cameras: g3.CAMERAS.map((c) => ({ id: c.id, name: c.name, labels: c.labels })),
        });
      }
      if (req.method === "GET" && p === "result") { // the kept answer of a paid scene step (see keepRun)
        const e = kept.get(keepFor(String(url.searchParams.get("rid") || "").slice(0, 40)));
        return done(200, { known: !!e, ...(e && e.done ? { done: e.done } : {}) });
      }
      if (req.method === "GET" && p === "last") { // the newest finished film of this person (their History keeps every one)
        const rec = history ? history.list({ kind: "story", status: "completed", limit: 200 }).find((x) => /^guide3d-[a-f0-9]{12}$/.test(x.id || "") && fs.existsSync(path.join(dirOf(x.id.slice(8)), "final.mp4"))) : null;
        // a film still being made (the page was closed, or the phone crashed, while it waited): the page picks it up again instead of starting another
        const newest = history ? history.list({ kind: "story", limit: 20 }).find((x) => /^guide3d-[a-f0-9]{12}$/.test(x.id || "")) : null, live = newest && jobs.get(newest.id.slice(8));
        const making = newest && ["pending", "in_progress", "running"].includes(newest.status) && (live ? !["done", "failed"].includes(live.status) : false) ? newest.id.slice(8) : null;
        return done(200, { ...(rec ? { id: rec.id.slice(8), title: rec.title || "" } : {}), ...(making ? { making } : {}) });
      }
      if (req.method === "GET" && (m = p.match(/^export-([a-f0-9]{12})\.mp4$/))) {
        const f = path.join(ROOT, "export-" + m[1], "guide.mp4");
        if (!fs.existsSync(f)) return done(404, { error: "No guide video." });
        serveMp4(req, res, f, url.searchParams.has("download")); return true;
      }
      if (req.method === "GET" && (m = p.match(/^([a-f0-9]{12})(?:\/(final\.mp4|thumb\.jpg))?$/))) {
        const [, id, file] = m, video = path.join(dirOf(id), "final.mp4");
        if (!file) {
          const job = jobs.get(id);
          if (job) return done(200, { status: job.status, step: job.step, error: job.error, cost: job.cost });
          return fs.existsSync(video) ? done(200, { status: "done" }) : done(404, { error: "That film is no longer being made." });
        }
        if (!fs.existsSync(video)) return done(404, { error: "No film." });
        if (file === "final.mp4") { serveMp4(req, res, video, url.searchParams.has("download")); return true; }
        await serveThumb(res, video, path.join(dirOf(id), "thumb.jpg")); return true;
      }
      if (req.method === "POST" && p === "export") return done(200, await exportGuide(await readBody(req, 40e6)));
      if (req.method !== "POST" || (p !== "still" && p !== "video" && p !== "check" && p !== "scene" && p !== "world" && p !== "idea" && p !== "review")) return done(404, { error: "Not found." });
      const b = await readBody(req, 40e6);
      if (!getKey()) return done(500, { error: "OPENROUTER_API_KEY missing. Put it in .env and restart." });
      const blocked = await spend.capBlock();
      if (blocked) return done(429, { error: blocked, limit: true });
      if (p === "still") return done(200, await still(b));
      if (p === "check") return done(200, await check(b));
      const rid = typeof b.rid === "string" && /^[a-z0-9]{6,40}$/.test(b.rid) ? b.rid : null;
      if (rid && (p === "review" || p === "world")) { const r = await keepRun(rid, () => (p === "review" ? review(b) : writeWorld(b))); return done(r.code, r.body); }
      if (p === "review") return done(200, await review(b));
      if (p === "scene") return done(200, await writeScene(b));
      if (p === "idea") return done(200, await writeIdea(b));
      if (p === "world") return done(200, await writeWorld(b));
      if (b.edit) { // change a finished film by words: the film goes to fal storage for a public link and the model gets it with the change asked for
        const src = String(b.edit), file = path.join(dirOf(src), "final.mp4");
        if (!/^[a-f0-9]{12}$/.test(src) || !fs.existsSync(file)) return done(400, { error: "That film is not there any more." });
        if ([...jobs.values()].some((j) => j.status === "running")) return done(409, { error: "A 3D guide film is already being made. Wait for it to finish." });
        const secs = ctx.mediaDuration ? await ctx.mediaDuration(file) : 0;
        const probe = g3.editVideoRequest(secs, "https://x.invalid/f.mp4", b.instruction); if (probe.error) return done(400, { error: probe.error });
        const id = crypto.randomBytes(6).toString("hex"); fs.mkdirSync(dirOf(id), { recursive: true });
        jobs.set(id, { status: "running", step: "Sending the film", who: space.current() });
        (async () => {
          try {
            const url = await ctx.providers.falUpload(fs.readFileSync(file), "video/mp4", "film.mp4");
            await make(id, g3.editVideoRequest(secs, url, b.instruction), "3D guide film (edited)", g3.GUIDE_MODELS.guided.id);
          } catch (e) { const j = jobs.get(id); if (j) Object.assign(j, { status: "failed", error: e.message }); }
        })();
        return done(200, { id, estimate: { video: probe.video, seconds: probe.seconds } });
      }
      if (b.guide) { // film from the guide video: it is put on fal storage for a public link, then sent as a reference video
        const sid = String(b.guide), file = path.join(ROOT, "export-" + sid, "guide.mp4");
        if (!/^[a-f0-9]{12}$/.test(sid) || !fs.existsSync(file)) return done(400, { error: "Make the guide video first." });
        if ([...jobs.values()].some((j) => j.status === "running")) return done(409, { error: "A 3D guide film is already being made. Wait for it to finish." });
        const id = crypto.randomBytes(6).toString("hex"); fs.mkdirSync(dirOf(id), { recursive: true });
        // with approved pictures: the guide sets the camera and the movement, the pictures set the look
        const ask = (link) => (b.stills ? g3.videoRequest(b.model, b.scene, b.seconds, b.subject, b.stills, b.idea, b.cameo, b.camera, b.style, link) : g3.guideVideoRequest(b.model, b.seconds, link, b.idea, b.style, b.camera));
        const probe = ask("https://x.invalid/g.mp4"); if (probe.error) return done(400, { error: probe.error });
        const meta = storyOf(b);
        jobs.set(id, { status: "running", step: "Sending the guide video", who: space.current() });
        (async () => {
          try {
            const url = await ctx.providers.falUpload(fs.readFileSync(file), "video/mp4", "guide.mp4").catch((e) => { throw new Error("The 3D guide could not be sent, so no film was made and nothing was charged for it (" + e.message + "). Check the fal.ai key in Settings."); });
            const request = ask(url);
            await make(id, request, "3D guide film", request.body.model, meta);
          } catch (e) { const j = jobs.get(id); if (j) Object.assign(j, { status: "failed", error: e.message }); }
        })();
        return done(200, { id, story: meta.story, part: meta.part, estimate: { video: probe.video, seconds: probe.seconds } });
      }
      const request = g3.videoRequest(b.model, b.scene, b.seconds, b.subject, b.stills || {}, b.idea, b.cameo, b.camera, b.style);
      if (request.error) return done(400, { error: request.error });
      if ([...jobs.values()].some((j) => j.status === "running")) return done(409, { error: "A 3D guide film is already being made. Wait for it to finish." });
      const id = crypto.randomBytes(6).toString("hex");
      fs.mkdirSync(dirOf(id), { recursive: true });
      const sc = g3.scene(b.scene), model = g3.MODELS[b.model];
      jobs.set(id, { status: "running", step: "Starting", who: space.current() });
      const meta = storyOf(b);
      make(id, request, `3D guide: ${sc.name}`, model.id, meta);
      return done(200, { id, story: meta.story, part: meta.part, estimate: { video: request.video, seconds: request.seconds } });
    } catch (e) {
      return done(e.status || 500, { error: e.message });
    }
  };
};
