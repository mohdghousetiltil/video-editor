// Joins UGC Studio to the app: its storage, the app's own paid endpoints, the writer and the voices.
const path = require("path");
const space = require("../space");
const modelsLib = require("../models");
const { createLimiter } = require("../queue");
const { createStudio } = require("./service");
const { VOICES } = require("../voices");
const { TTS_PER_SEC } = require("../spend");

const fail = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra });

module.exports = function wireStudio(app) {
  let cache = {};
  const models = async () => (cache = Object.fromEntries((await app.routedModels()).map((m) => [m.id, m])));
  const oneAtATime = createLimiter(1);

  // call one of the app's own endpoints as the same signed-in user, so its caps, limits and records all apply
  async function self(method, url, body, as) {
    const keep = ["cookie", "x-proxy-key", "x-vd0-role", "x-lang", "authorization"];
    const headers = Object.fromEntries(keep.filter((k) => as?.headers?.[k]).map((k) => [k, as.headers[k]]));
    const r = await fetch(`http://127.0.0.1:${app.PORT()}${url}`, { method, headers: { ...headers, referer: "http://127.0.0.1/ugc-studio", ...(space.runId() ? { "x-vd0-run": space.runId() } : {}), ...(body ? { "content-type": "application/json" } : {}) }, body: body && JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw fail(r.status, j.error || `The request failed (${r.status}).`, { cap: j.cap, limit: j.limit });
    return j;
  }

  // the same as every other page: OpenRouter, with free Gemini behind it (lib/openrouter.js)
  async function ask({ messages, job = null }) {
    const body = { messages, temperature: 0.9, max_tokens: 3000, response_format: { type: "json_object" } };
    if (!app.getKey()) throw fail(500, "OPENROUTER_API_KEY missing.");
    const blocked = (await app.spend.capBlock()) || app.guestBlock(0);
    if (blocked) throw fail(402, blocked, { cap: true });
    // a thinking model can spend every token on its reasoning and answer with nothing: give it room, and if it still does, ask the Director model once
    const tryModel = async (model, max_tokens) => {
      const r = await app.orFetch(`${app.API}/chat/completions`, { method: "POST", headers: app.orHeaders(), body: JSON.stringify({ ...body, max_tokens, model, reasoning: { effort: "low" } }), signal: AbortSignal.timeout(90000) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw fail(r.status, j.error?.message || "The writer failed.");
      app.spend.log("UGC", j.usage?.cost, model);
      return { j, model, text: j.choices?.[0]?.message?.content || "" };
    };
    let got = null;
    if (job && app.textRouter) {
      // the model picked for this job (lib/intelligence/text-router.js); only an outage, a timeout or an empty answer tries the next one,
      // a safety refusal stops here
      const r = await app.textRouter.call(job, async (m) => { const x = await tryModel(m, 8000); return { ...x, cost: x.j.usage?.cost, finish_reason: x.j.choices?.[0]?.finish_reason }; }, { prefer: app.ownerTextModel ? app.ownerTextModel() : null });
      got = { j: r.j, model: r.model, text: r.text };
    } else {
      got = await tryModel(app.textModel(), 8000);
      if (!String(got.text).trim()) { const alt = app.settings?.get?.().directorModel || "google/gemini-3.5-flash"; got = await tryModel(alt, 8000); }
    }
    const { j, model, text } = got;
    // the app answers a failed OpenRouter text call with free Gemini; the record says which one really wrote it
    return { text, cost: Number(j.usage?.cost) || 0, provider: j.provider === "Google Gemini" ? "Google Gemini (backup)" : "OpenRouter", model: j.model || model };
  }

  // the clip check (lib/ugc/clip-look.js): a vision model reads frames of a clip next to the creator's and product's pictures
  async function look({ messages }) {
    if (!app.getKey()) throw fail(500, "OPENROUTER_API_KEY missing.");
    const blocked = (await app.spend.capBlock()) || app.guestBlock(0);
    if (blocked) throw fail(402, blocked, { cap: true });
    const model = process.env.JUDGE_MODEL || (app.textRouter ? app.textRouter.pick("clip_check").model : "google/gemini-3.5-flash");
    const r = await app.orFetch(`${app.API}/chat/completions`, { method: "POST", headers: app.orHeaders(), signal: AbortSignal.timeout(90000),
      body: JSON.stringify({ model, messages, temperature: 0.1, max_tokens: 1200, response_format: { type: "json_object" } }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw fail(r.status, j.error?.message || "The clip check failed.");
    app.spend.log("UGC", j.usage?.cost, model);
    return { text: j.choices?.[0]?.message?.content || "", cost: Number(j.usage?.cost) || 0, model };
  }
  // a short sourced answer from the web (OpenRouter's web search), for research when no trend provider is set up
  async function webFind(query) {
    if (!app.getKey()) return null;
    const model = app.settings?.get?.().directorModel || "google/gemini-3.5-flash";
    const r = await app.orFetch(`${app.API}/chat/completions`, { method: "POST", headers: app.orHeaders(), signal: AbortSignal.timeout(60000),
      body: JSON.stringify({ model, max_tokens: 900, temperature: 0.2, plugins: [{ id: "web", max_results: 6 }], messages: [{ role: "system", content: "Answer from the web results in under 250 words: concrete patterns only, and say if the results are thin." }, { role: "user", content: query }] }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return null;
    app.spend.log("UGC", j.usage?.cost, model);
    const m = j.choices?.[0]?.message || {};
    return { answer: String(m.content || ""), cost: Number(j.usage?.cost) || 0, sources: (m.annotations || []).map((x) => x.url_citation).filter(Boolean).map((x) => ({ title: x.title, url: x.url })) };
  }
  const voiceModel = (v) => (VOICES.find((x) => x.voice === v) || VOICES[0]).model;
  const voicePrice = (model, text) => (String(text).length / 15) * (TTS_PER_SEC[model] ?? 0.0005);

  const studio = createStudio({
    dir: () => path.join(space.dirFor(app.DATA), "ugc"), spaceName: () => space.current(), inSpace: (who, fn) => space.run(who, fn),
    influencers: app.readInf, imgFile: app.imgFile, viewFile: app.viewFile, refFile: app.refFile,
    models, cachedModels: () => cache, defaultModel: modelsLib.DEFAULT_MODEL,
    ask, look, learn: app.learning || null, noteModel: (job, model, ok) => { try { if (app.textRouter) app.textRouter.record(job, model, { ok }); } catch {} },
    startFrame: (body, as) => self("POST", "/api/startframe", body, as),
    productImage: (body, as) => self("POST", "/api/product-image", body, as),
    productAutofill: (body, as) => self("POST", "/api/product-autofill", body, as),
    generate: (body, as) => self("POST", "/api/generate", body, as),
    finished: (n) => app.videoNews && app.videoNews(n), // the whole UGC video is made or failed (never one shot)
    jobStatus: (id, as) => self("GET", `/api/jobs/${id}`, null, as),
    fetchVideo: app.ensureVideo,
    tts: app.tts, voiceModel, voicePrice, defaultVoice: () => app.settings.get().voice || VOICES[0].voice,
    capBlock: async () => (await app.spend.capBlock()) || app.guestBlock(0),
    eleven: (() => { // word check goes through OpenRouter (elevenlabs/scribe-v2); changing a voice needs the owner's own ElevenLabs key
      const el = require("../elevenlabs");
      return { ...el, canCheck: () => !!app.getKey(), scribe: ({ audio }) => el.scribeVia({ audio, API: app.API, orFetch: app.orFetch, orHeaders: app.orHeaders, spend: app.spend }) };
    })(),
    run: app.run, duration: app.mediaDuration, hasAudio: app.hasAudio, FFMPEG: app.FFMPEG,
    publicUrl: () => app.PUBLIC_URL?.() || "", queue: (fn) => oneAtATime(fn), history: () => app.history,
    // research before writing (lib/ugc/research.js): real selling posts from the trend service, the web when it has none
    research: { lookup: app.trends ? (q) => app.trends.lookup(q) : null, transcript: app.trends ? (k) => app.trends.transcriptOf(k) : null, ask, web: webFind },
  });

  // a short sample of a voice, bought once (the same words are kept)
  async function preview(b) {
    const voice = String(b.voice || app.settings.get().voice || VOICES[0].voice).slice(0, 60);
    const text = String(b.text || "Hey, this is how I sound. Pretty natural, right?").slice(0, 200);
    const blocked = (await app.spend.capBlock()) || app.guestBlock(voicePrice(voiceModel(voice), text));
    if (blocked) throw fail(402, blocked, { cap: true });
    return app.tts({ model: voiceModel(voice), voice, text });
  }

  const routes = require("../../routes/studio")({
    studio, send: app.send, readBody: app.readBody, serveMp4: app.serveMp4, models, preview, defaultModel: modelsLib.DEFAULT_MODEL,
    voices: VOICES,
  });
  routes.studio = studio; // Core reads what is known about a product (its memory) from here
  return routes;
};
