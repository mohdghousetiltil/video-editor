// HTTP for the 2.5D Story Explainer: the script with its sources, the production plan, reference pictures, each clip's
// first frame, saved characters, and the finished film's sheets and record. The video itself is generated and stitched
// by the same endpoints as every other story. Paid requests happen only from the user's own buttons.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const ex = require("../lib/formats/explainer");
const illus = require("../lib/formats/illus"); // the Illustrated Story look writes its own kind of script
const mapdoc = require("../lib/formats/mapdoc"); // the Map film look writes its own kind of script
const archive = require("../lib/formats/archive"); // so does the Archive film look
const docfilm = require("../lib/formats/documentary"); // and the Documentary film look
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
    const st = settings.get(), first = hing.isHinglish(req) ? st.directorModel || "google/gemini-3.5-flash" : st.orchestratorModel || st.textModel;
    // a provider that answers with an error (it happens: "Provider returned error") is tried once more, then the everyday text model takes over
    const tries = [first, first, st.textModel].filter(Boolean);
    let r, j, model;
    for (let i = 0; i < tries.length; i++) {
      model = i === 2 && tries[2] !== first ? tries[2] : extra.model || tries[i]; // only the last try swaps the model
      r = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(),
        body: JSON.stringify({ model, max_tokens: 12000, reasoning: { effort: "low" }, response_format: { type: "json_object" }, messages: [{ role: "system", content: system }, { role: "user", content: user }], ...extra, model }) });
      j = await r.json().catch(() => ({}));
      if (r.ok && !j.error) break;
      if ([401, 402, 429].includes(r.status)) break; // key, money or rate: another model will not help
    }
    if (!r.ok || j.error) throw Object.assign(new Error(require("../lib/unreadable").providerWhy(j.error, label + " failed")), { status: r.ok ? 502 : r.status });
    spend.log(label, j.usage?.cost, model);
    const msg = j.choices?.[0]?.message || {}, txt = msg.content || "";
    let data;
    try { data = JSON.parse(txt.slice(txt.indexOf("{"), txt.lastIndexOf("}") + 1)); } catch { throw Object.assign(new Error(require("../lib/unreadable").unreadable(j, model, txt)), { status: 502 }); }
    return { data: hing.isHinglish(req) ? hing.scrubDeep(data) : data, model, cost: j.usage?.cost ?? null, citations: (msg.annotations || []).filter((a) => a && a.type === "url_citation").map((a) => a.url_citation) };
  }

  // dollars per token of one model from the provider's public list (free to read, kept 6 hours); null when unknown
  let priceList = null;
  async function tokenPrice(model) {
    if (!priceList || Date.now() - priceList.t > 6 * 3600000) {
      try {
        const r = await orFetch(`${API}/models`, { headers: orHeaders() });
        const j = r.ok ? await r.json() : null;
        if (j && Array.isArray(j.data)) priceList = { t: Date.now(), v: new Map(j.data.map((m) => [m.id, m.pricing || {}])) };
      } catch {}
    }
    const p = priceList && priceList.v.get(model), input = Number(p?.prompt), output = Number(p?.completion);
    return p && input >= 0 && output >= 0 ? { input, output } : null;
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
        const base = ex.scriptPrompt({ idea, seconds: opts.seconds, research: opts.research, hinglish: hing.isHinglish(req) });
        if (b.look === "book") { opts.seconds = Math.max(20, Math.min(240, Math.round(Number(b.seconds)) || 120)); Object.assign(base, ex.scriptPrompt({ idea, seconds: opts.seconds, research: opts.research, hinglish: hing.isHinglish(req) })); } // an illustrated story may run to four minutes
        const asked = b.look === "map" ? mapdoc.scriptPrompt(base, opts) : b.look === "archive" && b.archiveStyle === "doc" ? docfilm.scriptPrompt(base, opts) : b.look === "archive" ? archive.scriptPrompt(base, opts) : b.look === "book" ? illus.scriptPrompt(base, { ...opts, story: b.story === true }) : base;
        const a = await think(req, asked, "Explainer script", opts.research ? { plugins: [{ id: "web", max_results: 5 }] } : {});
        const script = mapdoc.unmeta(a.data.script).replace(/\s+/g, " ").trim().slice(0, 4000);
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

      // fresh story ideas, made by the text model on the dice (one small paid request gives five; the page keeps them for the next taps)
      if (p === "idea") {
        need(); if (await overCap(res)) return true;
        const AREAS = ["ancient engineering", "the history of mathematics", "space and astronomy", "the human body", "the deep ocean", "lost or forgotten technology", "materials and inventions", "geology and the Earth", "navigation and maps", "medicine's history", "sound and music", "energy and machines", "animals and nature", "famous mistakes and accidents"];
        const map = b.look === "map";
        const arc = b.look === "archive";
        const book = b.look === "book";
        const areas = (arc ? archive.AREAS : map ? mapdoc.AREAS : book ? illus.AREAS : AREAS).map((x) => [Math.random(), x]).sort((x, y) => x[0] - y[0]).slice(0, 3).map((x) => x[1]);
        const dice = require("../lib/dice");
        const avoid = dice.avoidList(b.avoid, 40), mine = dice.started(b.text); // what was shown before, and what the person has already written
        const BANK = require("../lib/formats/archive_ideas").BANK;
        const fromBank = (n) => dice.fresh(BANK.map((x) => [Math.random(), x]).sort((x, y) => x[0] - y[0]).map((x) => x[1]), { avoid: b.avoid, current: b.text }).slice(0, n);
        if (arc && !mine) { // Archive and Documentary: five stories nobody has seen yet from the bank of 120+ distinct true stories, free and instant
          const bank = fromBank(5);
          if (bank.length >= 5) return done(200, { ideas: bank, cost: 0, model: "story bank" });
        }
        const ideaSystem = arc ? archive.IDEAS : map ? mapdoc.IDEAS : book ? illus.IDEAS : "You suggest topics for narrated 20 to 60 second explainer shorts. Each is one true, surprising, checkable story with one clear question or mystery that a short film can answer, shown with an object, a place and a person. Reply only as JSON {\"ideas\":[\"...\"]}: five ideas, each one sentence of at most 14 words, phrased as a question or a hook, never a generic subject.";
        let a;
        try {
          a = await think(req, {
          system: ideaSystem,
          user: `${mine ? "" : `Subject areas to draw from this time: ${areas.join(", ")}.`}${avoid.length ? ` Do not repeat or closely resemble: ${avoid.join(" | ")}.` : ""}${dice.context({ text: b.text, secs: Number(b.seconds) || null })}${mine ? " Every idea must be about a real, checkable event or fact on that subject: never invent names, dates or numbers; if unsure, keep it general." : ""}` }, "Explainer ideas", { temperature: 1, model: settings.get().textModel, max_tokens: 2500 }); // five short lines: the quick everyday model, not the slow planner (a slow answer made the gateway give up with a 502)
        } catch (e) { // the model could not answer (no credit, no network): the free bank still gives ideas, unless the person is steering by their own words
          const bank = mine ? [] : fromBank(5);
          if (!bank.length) throw e;
          return done(200, { ideas: bank, cost: 0, model: "story bank", offline: true });
        }
        // the answer is checked before it is shown: any list shape, short real lines, nothing like what was shown or like the person's own words
        const pickIdeas = (data) => {
          const raw = Array.isArray(data && data.ideas) ? data.ideas : Object.values(data || {}).find((v) => Array.isArray(v)) || (Array.isArray(data) ? data : []); // the model may name the list anything
          const lines = [...new Set(raw.map((x) => String(typeof x === "string" ? x : x && (x.idea || x.title || x.text || x.question) || "").replace(/\s+/g, " ").trim().slice(0, 140)).filter((x) => x.length > 8))];
          return dice.fresh(lines, { avoid: b.avoid, current: b.text });
        };
        let ideas = pickIdeas(a.data), cost = a.cost, model = a.model;
        if (ideas.length < 3) { // too few new ones: one more ask, naming what to stay away from
          try {
            const a2 = await think(req, { system: ideaSystem, user: `Five more, clearly different from these: ${[...avoid, ...ideas].slice(-30).join(" | ")}.${dice.context({ text: b.text })}` }, "Explainer ideas", { temperature: 1, model: settings.get().textModel, max_tokens: 2500 });
            ideas = dice.fresh([...ideas, ...pickIdeas(a2.data)], { avoid: b.avoid, current: b.text }); cost = (cost || 0) + (a2.cost || 0);
          } catch (e) { /* the first answer is still used */ }
        }
        if (ideas.length < 5 && !mine) ideas = [...ideas, ...fromBank(5 - ideas.length)]; // the free bank fills any gap
        ideas = ideas.slice(0, 5);
        if (!ideas.length) return done(502, { error: "No new ideas came back. Tap the dice again." });
        return done(200, { ideas, cost, model });
      }

      if (p === "plan") {
        const script = String(b.script || "").replace(/\s+/g, " ").trim().slice(0, 4000);
        if (script.split(" ").length < 10) return done(400, { error: "Approve a script first." });
        need(); if (await overCap(res)) return true;
        const opts = ex.options(b), saved = readChars();
        const args = { script, seconds: opts.seconds, opts, effects: EFFECTS, moods: MOODS, saved, style: ex.pickStyle({ title: b.title, category: b.category, script }) };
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

      // graphics proposed by a text model for shots that have none: "cheap" uses the everyday text model, "best" the planner's model.
      // Every proposal goes through the same rules as the planner's (a spoken word, a named target, no invented numbers); places are never guessed.
      if (p === "graphics") {
        const plan = ex.sanitizePlan(b.plan, b.sound);
        if (!plan) return done(400, { error: "That plan can't be read." });
        const tier = b.tier === "best" ? "best" : "cheap", st = settings.get();
        const model = tier === "best" ? st.orchestratorModel || st.textModel : st.textModel || st.orchestratorModel;
        const shots = plan.takes.flatMap((t) => t.shots).filter((s) => !s.marks.length && s.narration);
        if (!shots.length) return done(200, { plan, added: 0, cost: 0 });
        need(); if (await overCap(res)) return true;
        const types = Object.keys(gfx.TYPES).join("|");
        // one tap never costs more than CAP: the question is cut to 8 short shots and the answer is limited to what the model's price allows
        const CAP = 0.01, mine = shots.slice(0, 8).map((s) => `${s.id}: ${s.narration.slice(0, 220)}`).join("\n");
        const sys = `You add explaining graphics to narrated 2.5D explainer shots. Reply only as JSON {"shots":{"<shot id>":[marks]}}. A mark is {"type":"${types}","on":"a word or two copied exactly from that shot's narration at which it appears","target":"the visible thing it points at (required for circle, arrow, label, number, magnify, box, measure, connect, path, compare)","label":"1-4 words"}. "gears" and "orbit" have "items" (2-3 part names said in the narration), "timeline" has "items" (2-4 dates or stages said), "steps" has "items" (2-4 short steps), "count" has "value" (a number said in the narration). At most one mark per shot, none when nothing needs explaining; never invent facts or numbers.`;
        const price = await tokenPrice(model);
        let room = 450; // price unknown: a short answer only
        if (price) {
          room = Math.min(900, Math.floor((CAP * 0.85 - Math.ceil((sys.length + mine.length) / 3) * price.input) / Math.max(price.output, 1e-12)));
          if (room < 200) return done(402, { error: `This model costs too much for a tap worth at most ${CAP}. Use the cheap model.` });
        }
        const a = await think(req, { system: sys, user: mine }, "Explainer graphics", { model, temperature: 0.4, max_tokens: room, reasoning: { effort: "low" } });
        const raw = shots.map((s) => (Array.isArray(a.data.shots?.[s.id]) ? a.data.shots[s.id] : []).slice(0, 1));
        const notes = gfx.planMarks(raw, shots, b.direction || "educational");
        const added = shots.reduce((n, s) => n + s.marks.length, 0);
        plan.shots = plan.takes.flatMap((t) => t.shots);
        return done(200, { plan, added, notes, cost: a.cost, model: a.model });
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
        const { d, cost } = await picture(req, { prompt: ex.referencePrompt(kind === "hero" ? "object" : kind, item, b.change, b.style), aspect: kind === "world" ? "9:16" : "16:9", refs: base ? [base] : [] }, "Explainer reference");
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
