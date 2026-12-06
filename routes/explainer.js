// HTTP for the 2.5D Story Explainer: the script with its sources, the production plan, reference pictures, each clip's
// first frame, saved characters, and the finished film's sheets and record. The video itself is generated and stitched
// by the same endpoints as every other story. Paid requests happen only from the user's own buttons.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const ex = require("../lib/formats/explainer");
const audio = require("../lib/formats/explainer-sound");
const gfx = require("../lib/formats/explainer-graphics");
const orch = require("../lib/orchestrator");
const { EFFECTS } = require("../lib/sound");
const { MOODS } = require("../lib/music");
const hing = require("../lib/hinglish");
const space = require("../lib/space");

module.exports = function explainerRoutes(ctx) {
  const { STORE, DATA, API, getKey, orFetch, orHeaders, send, readBody, spend, settings } = ctx;
  const WORK = path.join(STORE, "work"), CAST = path.join(WORK, "cast");
  fs.mkdirSync(CAST, { recursive: true });
  const castFile = (id) => /^[a-f0-9]{16}$/.test(id || "") && ["png", "jpg", "webp"].map((e) => path.join(CAST, `${id}.${e}`)).find((f) => fs.existsSync(f));
  const dataUrl = (f) => `data:image/${path.extname(f).slice(1).replace("jpg", "jpeg")};base64,` + fs.readFileSync(f).toString("base64");

  // saved characters, reusable across episodes (per space: guests have their own)
  const CHARS = () => path.join(space.dirFor(DATA), "explainer-characters.json");
  const readChars = () => { try { return JSON.parse(fs.readFileSync(CHARS(), "utf8")); } catch { return []; } };
  const writeChars = (a) => { fs.mkdirSync(space.dirFor(DATA), { recursive: true }); fs.writeFileSync(CHARS(), JSON.stringify(a.slice(0, 60), null, 1)); };

  async function think(req, { system, user }, label, extra = {}) {
    const model = hing.isHinglish(req) ? settings.get().directorModel || "google/gemini-3.5-flash" : settings.get().orchestratorModel || settings.get().textModel;
    const r = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(),
      body: JSON.stringify({ model, max_tokens: 12000, reasoning: { effort: "low" }, response_format: { type: "json_object" }, messages: [{ role: "system", content: system }, { role: "user", content: user }], ...extra }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error?.message || label + " failed"), { status: r.status });
    spend.log(label, j.usage?.cost, model);
    const msg = j.choices?.[0]?.message || {}, txt = msg.content || "";
    let data;
    try { data = JSON.parse(txt.slice(txt.indexOf("{"), txt.lastIndexOf("}") + 1)); } catch { throw Object.assign(new Error("The planner returned an unreadable answer. Try again."), { status: 502 }); }
    return { data: hing.isHinglish(req) ? hing.scrubDeep(data) : data, model, cost: j.usage?.cost ?? null, citations: (msg.annotations || []).filter((a) => a && a.type === "url_citation").map((a) => a.url_citation) };
  }

  async function picture(req, { prompt, aspect, refs = [] }, feature) {
    const model = settings.get().imageModel, t0 = Date.now();
    const body = { model, prompt, n: 1, aspect_ratio: aspect, ...(refs.length ? { input_references: refs.map((f) => ({ type: "image_url", image_url: { url: dataUrl(f) } })) } : {}) };
    const learn = (more) => ctx.intelStill && ctx.intelStill(feature, body, { ...more, latencyMs: Date.now() - t0 });
    const r = await orFetch(`${API}/images`, { method: "POST", headers: orHeaders(), body: JSON.stringify(body) }, { safe: false });
    const j = await r.json().catch(() => ({}));
    const d = j.data?.[0], error = !r.ok ? j.error?.message || `Image failed (${r.status})` : !d?.b64_json ? "The image model returned no picture." : null;
    learn({ ...(error ? { status: "failed", error } : {}), cost: j.usage?.cost });
    if (error) throw Object.assign(new Error(error), { status: r.ok ? 502 : r.status });
    spend.log("Story", j.usage?.cost, model);
    return { d, cost: j.usage?.cost || 0 };
  }

  const overCap = async (res) => { const m = spend.capBlock ? await spend.capBlock() : null; if (m) send(res, 429, { error: m, limit: true }); return !!m; };
  const need = () => { if (!getKey()) throw Object.assign(new Error("OPENROUTER_API_KEY missing. Put it in .env and restart."), { status: 500 }); };

  return async function handle(req, res, url) {
    if (!url.pathname.startsWith("/api/explainer")) return false;
    const p = url.pathname.slice("/api/explainer".length).replace(/^\//, "");
    const done = (code, body) => { send(res, code, body); return true; };
    try {
      if (req.method === "GET" && !p) return done(200, { defaults: ex.DEFAULTS, limits: ex.LIMITS, topics: ex.TOPICS, framings: Object.fromEntries(Object.entries(ex.FRAMINGS).map(([k, v]) => [k, v.label])),
        moves: Object.keys(ex.MOVES), sounds: Object.fromEntries(Object.entries(audio.MODES).map(([k, v]) => [k, v.label])),
        directions: Object.fromEntries(Object.entries(gfx.DIRECTIONS).map(([k, v]) => [k, v.label])), graphics: Object.fromEntries(Object.entries(gfx.TYPES).map(([k, v]) => [k, { label: v.label, points: v.points, diagram: !!v.diagram, spot: !!v.spot }])), statusLabels: ex.STATUS_LABEL, characters: readChars() });
      let m;
      if (req.method === "GET" && (m = p.match(/^sheet\/([a-f0-9]{12})\/(contact|phone)\.jpg$/))) {
        const f = path.join(WORK, m[1], m[2] + ".jpg");
        if (!fs.existsSync(f)) return done(404, { error: "No sheet." });
        res.writeHead(200, { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600" });
        fs.createReadStream(f).pipe(res);
        return true;
      }
      if (req.method === "GET" && (m = p.match(/^record\/([a-f0-9]{12})$/))) {
        try { return done(200, JSON.parse(fs.readFileSync(path.join(WORK, m[1], "explainer.json"), "utf8"))); } catch { return done(404, { error: "No record for that film." }); }
      }
      if (req.method === "GET" && p === "report") return done(200, ctx.intel ? ctx.intel.formatReport(ex.FORMAT) : { shots: 0, models: [] });
      if (req.method === "PUT" && p === "characters") {
        const b = await readBody(req, 100000);
        const c = ex.character(b.character || {}, 0);
        if (!/^[\w-]{1,40}$/.test(c.id)) return done(400, { error: "Bad character." });
        if (/^c\d+$/.test(c.id)) c.id = "ch" + crypto.randomBytes(5).toString("hex"); // plan ids repeat across episodes
        writeChars([c, ...readChars().filter((x) => x.id !== c.id)]);
        return done(200, { characters: readChars(), id: c.id });
      }
      if (req.method === "DELETE" && (m = p.match(/^characters\/([\w-]{1,40})$/))) { writeChars(readChars().filter((x) => x.id !== m[1])); return done(200, { characters: readChars() }); }
      if (req.method !== "POST") return done(404, { error: "Not found." });
      const b = await readBody(req, 1e6);

      if (p === "script") {
        const idea = String(b.idea || "").trim();
        if (!idea) return done(400, { error: "Enter a story or pick a topic first." });
        need(); if (await overCap(res)) return true;
        const opts = ex.options(b);
        const asked = ex.scriptPrompt({ idea, seconds: opts.seconds, research: opts.research, hinglish: hing.isHinglish(req) });
        const a = await think(req, asked, "Explainer script", opts.research ? { plugins: [{ id: "web", max_results: 5 }] } : {});
        const script = String(a.data.script || "").replace(/\s+/g, " ").trim().slice(0, 4000);
        if (!script) return done(502, { error: "The planner returned no script. Try again." });
        const sources = ex.sourceRecords(a.data.claims, a.citations), count = script.split(" ").length, target = ex.wordTarget(opts.seconds);
        const notes = [];
        if (count < target.min * 0.9 || count > target.max * 1.1) notes.push(`${count} words; ${target.min}-${target.max} fill ${opts.seconds} s.`);
        if (!opts.research) notes.push("No web search was used: the sources need checking before you publish.");
        else if (!a.citations.length) notes.push("The web search returned no pages, so every claim needs checking.");
        if (!sources.length) notes.push("No factual claims were listed. Check the script yourself.");
        const sound = opts.sound === audio.DEFAULT_MODE && audio.wantsRich(idea) ? "rich" : opts.sound; // asked for in the idea itself
        return done(200, { sound, title: String(a.data.title || "").slice(0, 80), category: ex.CATEGORIES.includes(a.data.category) ? a.data.category : "other", script, hook: String(a.data.hook || "").slice(0, 300),
          payoff: String(a.data.payoff || "").slice(0, 300), words: count, target, sources, summary: ex.sourceSummary(sources), researched: opts.research && a.citations.length > 0, notes, cost: a.cost, model: a.model });
      }

      if (p === "plan") {
        const script = String(b.script || "").replace(/\s+/g, " ").trim().slice(0, 4000);
        if (script.split(" ").length < 10) return done(400, { error: "Approve a script first." });
        need(); if (await overCap(res)) return true;
        const opts = ex.options(b), saved = readChars();
        const args = { script, seconds: opts.seconds, opts, effects: EFFECTS, moods: MOODS, saved };
        const a = await think(req, ex.planPrompt({ ...args, title: b.title, category: b.category }), "Explainer plan");
        const plan = ex.validatePlan(a.data, args);
        return done(200, { plan, scenes: ex.toScenes(plan), data: plan.takes.map((t) => ex.formatData(plan, t.id, b.category)), voices: orch.NARRATOR_VOICES[String(b.tts_model || "")] || null, cost: a.cost, model: a.model });
      }

      // free: the plan after edits or new reference pictures, turned into scenes again
      if (p === "scenes") {
        const plan = ex.sanitizePlan(b.plan, b.sound);
        if (!plan) return done(400, { error: "That plan can't be read." });
        return done(200, { plan, scenes: ex.toScenes(plan), data: plan.takes.map((t) => ex.formatData(plan, t.id, b.category)) });
      }

      // free: graphics suggested from the narration's own words, for shots that have none (every other shot at most)
      if (p === "suggest") {
        const plan = ex.sanitizePlan(b.plan, b.sound);
        if (!plan) return done(400, { error: "That plan can't be read." });
        let added = 0, last = -2;
        plan.takes.flatMap((t) => t.shots).forEach((s, i) => {
          if (s.marks.length) { last = i; return; }
          if (i - last < 2) return;
          const found = gfx.suggest(s, plan.hero);
          if (found.length) { s.marks = found.slice(0, 1); added++; last = i; }
        });
        plan.shots = plan.takes.flatMap((t) => t.shots);
        return done(200, { plan, added });
      }

      if (p === "ref") {
        const kind = ["character", "world", "hero"].includes(b.kind) ? b.kind : null;
        if (!kind) return done(400, { error: "Unknown reference kind." });
        const item = kind === "character" ? ex.character(b.item || {}, 0) : kind === "world" ? ex.world(b.item || {}, 0) : ex.heroObject(b.item);
        if (!item) return done(400, { error: "Describe it first." });
        need(); if (await overCap(res)) return true;
        const base = b.change ? castFile(item.reference) : null; // a change starts from the current picture
        const { d, cost } = await picture(req, { prompt: ex.referencePrompt(kind === "hero" ? "object" : kind, item, b.change), aspect: kind === "world" ? "9:16" : "16:9", refs: base ? [base] : [] }, "Explainer reference");
        const id = crypto.randomBytes(8).toString("hex"), ext = /jpe?g/.test(d.media_type || "") ? "jpg" : /webp/.test(d.media_type || "") ? "webp" : "png";
        fs.writeFileSync(path.join(CAST, `${id}.${ext}`), Buffer.from(d.b64_json, "base64"));
        return done(200, { id, url: `/api/cast/${id}`, cost });
      }

      if (p === "frame") {
        const plan = ex.sanitizePlan(b.plan), take = plan && plan.takes.find((t) => t.id === b.take);
        if (!take) return done(400, { error: "That clip is not in the plan." });
        const refs = ex.takeReferences(plan, take);
        const files = refs.map((r) => castFile(r.id));
        if (files.some((f) => !f)) return done(400, { error: "A reference picture is no longer on the server. Draw it again." });
        need(); if (await overCap(res)) return true;
        const { d, cost } = await picture(req, { prompt: ex.framePrompt(plan, take.id), aspect: "9:16", refs: files }, "Explainer frame");
        // kept as a still: it survives a reload, and a remake of the clip starts from the same picture
        const id = "s" + crypto.randomBytes(8).toString("hex"), ext = /jpe?g/.test(d.media_type || "") ? "jpg" : /webp/.test(d.media_type || "") ? "webp" : "png";
        fs.mkdirSync(ctx.STILLS, { recursive: true });
        fs.writeFileSync(path.join(ctx.STILLS, `${id}.${ext}`), Buffer.from(d.b64_json, "base64"));
        return done(200, { id, url: `/api/still/${id}`, cost, references: refs.length });
      }
      return done(404, { error: "Not found." });
    } catch (e) { return done(e.status || 502, { error: e.message }); }
  };
};
