// fal.ai as the backup for OpenRouter. Used only when OpenRouter is down, out of credit or refuses the key, and only when FAL_KEY is set.
// It answers in OpenRouter's own shape, so no page or route needs to know. Every call goes through lib/openrouter.js.
// Rules: the same model or nothing (a request that cannot be made faithfully is not sent), never after a safety refusal, and never
// when OpenRouter may already have started paid work. The real charge (units billed x fal's unit price) is logged as fal.ai spending.
const fs = require("fs"), path = require("path");
const OR = "https://openrouter.ai/api/v1", QUEUE = "https://queue.fal.run/", RUN = "https://fal.run/";
const key = () => (process.env.FAL_KEY || "").trim();
const auth = () => ({ Authorization: `Key ${key()}`, "Content-Type": "application/json" });
const parse = (t) => { try { return JSON.parse(t); } catch { return null; } };
const json = (status, o) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });
const why = (j, status) => { const d = j?.detail; return String((Array.isArray(d) ? d.map((x) => [x.loc && x.loc.at(-1), x.msg].filter(Boolean).join(": ")).join("; ") : d) || j?.error?.message || j?.error || "error " + status).slice(0, 220); };

// ---------- video: OpenRouter model -> fal.ai app and how its inputs are called ----------
const T = "/text-to-video", I = "/image-to-video", R = "/reference-to-video";
const std = (base, kind, extra = {}) => ({ t: base + T, i: base + I, r: base + R, kind, ...extra });
const VIDEO = {
  "x-ai/grok-imagine-video-1.5-lite": std("xai/grok-imagine-video/v1.5/lite", "grok", { r: null }),
  "x-ai/grok-imagine-video-1.5": std("xai/grok-imagine-video/v1.5", "grok"),
  "x-ai/grok-imagine-video": std("xai/grok-imagine-video", "grok", { r: null, end: false, sound: false }),
  "google/veo-3.1-lite": { t: "fal-ai/veo3.1/lite", i: "fal-ai/veo3.1/lite/image-to-video", f: "fal-ai/veo3.1/lite/first-last-frame-to-video", kind: "veo" },
  "google/veo-3.1-fast": { t: "fal-ai/veo3.1/fast", i: "fal-ai/veo3.1/fast/image-to-video", f: "fal-ai/veo3.1/fast/first-last-frame-to-video", r: "fal-ai/veo3.1/fast/reference-to-video", kind: "veo" },
  "bytedance/seedance-2.0-mini": std("bytedance/seedance-2.0/mini", "seedance"),
  "bytedance/seedance-2.0-fast": std("bytedance/seedance-2.0/fast", "seedance"),
  "bytedance/seedance-2.0": std("bytedance/seedance-2.0", "seedance"),
  "bytedance/seedance-2.5": std("bytedance/seedance-2.5", "seedance"),
  "alibaba/wan-3.0": std("alibaba/wan-3.0", "wan"),
  "alibaba/wan-3.0-prime": std("alibaba/wan-3.0-prime", "wan"),
  "alibaba/happywan": std("alibaba/happy-wan", "wan"),
  "alibaba/happywan-prime": std("alibaba/happy-wan/prime", "wan"),
  "heygen/heygen-video-1": std("heygen/heygen-video", "heygen"),
  "google/gemini-omni-1.2-flash": std("google/gemini-omni-flash/v1.2", "omni"),
  "meta/muse-video-2": std("meta/muse-video-2", "muse", { v: "meta/muse-video-2/video-to-video" }),
};
const urlOf = (x) => x?.image_url?.url || x?.video_url?.url || x?.audio_url?.url || null;

// -> { app, input } or null when this model or this mix of inputs has no faithful match on fal.ai
function videoRequest(b) {
  const m = VIDEO[b.model]; if (!m || !b.prompt) return null;
  const frame = (t) => urlOf((b.frame_images || []).find((f) => f.frame_type === t));
  const first = frame("first_frame"), last = frame("last_frame"), refs = b.input_references || [];
  const pics = refs.filter((x) => x.type === "image_url").map(urlOf), vids = refs.filter((x) => x.type === "video_url").map(urlOf);
  if (refs.length !== pics.length + vids.length || [...pics, ...vids].some((u) => !u)) return null;
  if ((refs.length && (first || last)) || (last && !first)) return null; // fal.ai takes frames or references, not both
  if (vids.some((u) => !/^https:/.test(u))) return null;
  const k = m.kind, secs = Number(b.duration) || 5, sound = typeof b.generate_audio === "boolean" ? b.generate_audio : null;
  const app = refs.length ? (vids.length && m.v) || m.r : last && m.f ? m.f : first ? m.i : m.t;
  if (!app) return null;
  if (refs.length && k === "grok" && b.resolution === "1080p") return null; // references stop at 720p there
  const input = { prompt: b.prompt, resolution: String(b.resolution || "720p").toLowerCase(), duration: k === "veo" ? secs + "s" : k === "seedance" ? String(secs) : secs };
  if (b.aspect_ratio && !(first && (k === "grok" || k === "heygen"))) input.aspect_ratio = b.aspect_ratio; // those two take the shape from the picture
  if (sound !== null && m.sound !== false && k !== "heygen" && k !== "omni" && k !== "muse") input[k === "wan" ? "audio" : "generate_audio"] = sound;
  if (first) {
    if (last && (m.end === false || k === "heygen" || k === "muse")) return null;
    if (last && k === "veo") Object.assign(input, { first_frame_url: first, last_frame_url: last });
    else { input[k === "wan" ? "start_image_url" : "image_url"] = first; if (last) input.end_image_url = last; }
  }
  if (pics.length) input[k === "veo" || k === "seedance" || k === "omni" ? "image_urls" : "reference_image_urls"] = pics;
  if (vids.length) {
    if (k === "veo" || k === "grok") return null;
    if (k === "muse") { if (vids.length > 1) return null; input.video_url = vids[0]; } else input[k === "seedance" ? "video_urls" : "reference_video_urls"] = vids;
  }
  return { app, input };
}

// ---------- pictures ----------
const IMAGE = {
  "google/gemini-3.1-flash-image": ["fal-ai/nano-banana-2", "fal-ai/nano-banana-2/edit"],
  "openai/gpt-image-2": ["openai/gpt-image-2", "openai/gpt-image-2/edit", "size", { quality: "medium" }],
  "bytedance-seed/seedream-5-0-lite": ["bytedance/seedream/v5/lite/text-to-image", "bytedance/seedream/v5/lite/edit", "size"],
  "meta/muse-image": ["meta/muse-image/text-to-image", "meta/muse-image/edit"],
  "x-ai/grok-imagine-image-2.0": ["xai/grok-imagine-image/v2.0/text-to-image", "xai/grok-imagine-image/v2.0/edit"],
};
const SIZE = { "9:16": "portrait_16_9", "16:9": "landscape_16_9", "3:4": "portrait_4_3", "4:3": "landscape_4_3", "1:1": "square_hd" };
function imageRequest(b) {
  const m = IMAGE[b.model]; if (!m || !b.prompt) return null;
  const refs = (b.input_references || []).map(urlOf); if (refs.some((u) => !u)) return null;
  const input = { prompt: b.prompt, num_images: b.n || 1, output_format: "png", ...(m[3] || {}) };
  if (m[2] === "size") { if (b.aspect_ratio) { if (!SIZE[b.aspect_ratio]) return null; input.image_size = SIZE[b.aspect_ratio]; } } else if (b.aspect_ratio) input.aspect_ratio = b.aspect_ratio;
  if (refs.length) input.image_urls = refs;
  return { app: m[refs.length ? 1 : 0], input };
}

// ---------- voice ----------
const cap = (s) => String(s || "").replace(/^[a-z]/, (c) => c.toUpperCase());
function speechRequest(b) {
  if (!b.input) return null;
  if (b.model === "hexgrad/kokoro-82m") return { app: "fal-ai/kokoro", input: { prompt: b.input, ...(b.voice ? { voice: b.voice } : {}) } };
  const app = { "elevenlabs/eleven-turbo-v2.5": "fal-ai/elevenlabs/tts/turbo-v2.5", "elevenlabs/eleven-v3": "fal-ai/elevenlabs/tts/eleven-v3" }[b.model];
  return app ? { app, input: { text: b.input, ...(b.voice ? { voice: cap(b.voice) } : {}) } } : null;
}
const scribeRequest = (b) => (b.model === "elevenlabs/scribe-v2" && b.input_audio?.data
  ? { app: "fal-ai/elevenlabs/speech-to-text/scribe-v2", input: { audio_url: `data:audio/mpeg;base64,${b.input_audio.data}`, diarize: false } } : null);

// ---------- what it really cost ----------
const unitPrice = new Map(); // app -> US$ per billed unit
async function costOf(app, r) {
  const units = Number(r.headers.get("x-fal-billable-units")); if (!(units > 0)) return null;
  if (!unitPrice.has(app)) {
    const j = await fetch("https://api.fal.ai/v1/models/pricing?endpoint_id=" + encodeURIComponent(app), { headers: auth(), signal: AbortSignal.timeout(10000) }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
    const p = Number(j?.prices?.[0]?.unit_price); if (!(p > 0)) return null;
    unitPrice.set(app, p);
  }
  return +(units * unitPrice.get(app)).toFixed(6);
}
// the pages log spending themselves; claim() tells the spending log which of those rows fal.ai charged (cost null = the page's own estimate)
let charged = [];
const charge = (model, cost) => { charged = [...charged.filter((x) => Date.now() - x.t < 3600000), { t: Date.now(), model, cost }].slice(-300); };
function claim(cost, model) {
  const i = charged.findIndex((x) => x.model === model && (x.cost === null || Math.abs(x.cost - cost) < 1e-6));
  if (i < 0) return undefined;
  charged.splice(i, 1); return "fal";
}

// ---------- films being made (kept on disk, so a restart never loses a paid film) ----------
let jobs = new Map(), file = null;
function init({ dir }) { file = path.join(dir, "fal-backup-jobs.json"); jobs = new Map(Object.entries((fs.existsSync(file) && parse(fs.readFileSync(file, "utf8"))) || {})); }
function keep(id, j) {
  jobs.set(id, j);
  while (jobs.size > 300) jobs.delete(jobs.keys().next().value);
  if (file) try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(Object.fromEntries(jobs))); } catch (e) { console.error("fal backup jobs:", e.message); }
}
function estimate(b) {
  const p = require("./models").VIDEO[b.model]?.price || {}, row = p[b.resolution] || p["720p"] || Object.values(p)[0];
  return row ? +((b.generate_audio === false ? row[1] : row[0]) * (Number(b.duration) || 5)).toFixed(4) : null;
}
const ID = /^https:\/\/openrouter\.ai\/api\/v1\/videos\/(fb-[\w-]+)(\/content)?(\?|$)/;
const mine = (url) => ID.test(String(url));
async function follow(url, opts = {}) {
  const [, id, content] = ID.exec(String(url)), job = jobs.get(id);
  if (!job) return json(404, { error: { message: "No job with that ID." } });
  if (content) return job.url ? fetch(job.url, { signal: opts.signal }) : json(409, { error: { message: "The film is not ready yet." } });
  const done = (more) => json(200, { id, model: job.model, provider: "fal.ai", ...more });
  if (job.url) return done({ status: "completed", usage: { cost: job.cost } });
  if (job.error) return done({ status: "failed", error: { message: job.error } });
  const r = await fetch(job.status, { headers: auth(), signal: opts.signal }), s = await r.json().catch(() => ({}));
  if (!r.ok) return json(r.status, { error: { message: "fal.ai: " + why(s, r.status) } });
  if (s.status !== "COMPLETED") return done({ status: s.status === "IN_PROGRESS" ? "in_progress" : "pending" });
  const o = await fetch(job.response, { headers: auth(), signal: opts.signal }), v = await o.json().catch(() => null);
  if (v?.video?.url) {
    job.cost = (await costOf(job.app, o)) ?? job.estimate; job.url = v.video.url; keep(id, job);
    if (job.cost > 0) charge(job.model, job.cost);
    return done({ status: "completed", usage: { cost: job.cost } });
  }
  if (o.status >= 500 || !v) return json(502, { error: { message: "fal.ai: " + why(v, o.status) } }); // ask again: the film may be fine
  job.error = "fal.ai: " + why(v, o.status); keep(id, job);
  return done({ status: "failed", error: { message: job.error } });
}

// ---------- when to step in ----------
// failed: the request threw; paid: a call that starts paid work (then only when OpenRouter surely did not start it)
async function down({ r, failed, paid }) {
  if (failed) return !paid ? failed.name !== "AbortError" && failed.name !== "TimeoutError" : /ECONNREFUSED|ENOTFOUND|EAI_AGAIN/i.test(String(failed.cause?.code || failed.message));
  if ([401, 402, 429, 503].includes(r.status)) return true;
  if (r.status === 403) return /credit|limit|quota|balance/i.test(await r.clone().text().catch(() => "")); // 403 is also a safety refusal: those stay refused
  return !paid && r.status >= 500;
}
function plan(url, opts) {
  if (!key() || opts.method !== "POST" || !String(url).startsWith(OR)) return null;
  const p = String(url).slice(OR.length), b = parse(opts.body); if (!b) return null;
  if (p === "/chat/completions") return b.stream ? null : { what: "chat", b, app: "openrouter/router/openai/v1/chat/completions", input: b };
  const kind = { "/videos": ["video", videoRequest], "/images": ["image", imageRequest], "/audio/speech": ["speech", speechRequest], "/audio/transcriptions": ["scribe", scribeRequest] }[p];
  const q = kind && kind[1](b);
  return q ? { what: kind[0], b, ...q } : null;
}
// -> { res } an answer in OpenRouter's shape, or { error } why fal.ai could not help either
async function serve({ what, b, app, input }, signal) {
  const limit = AbortSignal.timeout(what === "chat" ? 90000 : 180000);
  try {
    const r = await fetch((what === "video" ? QUEUE : RUN) + app, { method: "POST", headers: auth(), body: JSON.stringify(input), signal: signal ? AbortSignal.any([signal, limit]) : limit });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j) return { error: why(j, r.status) };
    if (what === "video") {
      if (!j.request_id || !j.status_url || !j.response_url) return { error: "no job came back" };
      const id = "fb-" + j.request_id;
      keep(id, { app, model: b.model, status: j.status_url, response: j.response_url, estimate: estimate(b), t: Date.now() });
      return { res: json(202, { id, status: "pending", model: b.model, provider: "fal.ai" }) };
    }
    if (what === "chat") {
      if (!j.choices?.length) return { error: why(j, r.status) };
      const cost = Number(j.usage?.cost) || (await costOf(app, r)) || 0; if (cost > 0) charge(b.model, cost);
      return { res: json(200, { ...j, provider: "fal.ai", usage: { ...j.usage, cost } }) };
    }
    const cost = (await costOf(app, r)) || 0;
    if (what === "image") {
      const pics = (j.images || []).filter((x) => x.url); if (!pics.length) return { error: "no picture came back" };
      if (cost > 0) charge(b.model, cost);
      const data = await Promise.all(pics.map(async (x) => {
        const d = /^data:([^;]+);base64,(.+)$/s.exec(x.url); if (d) return { b64_json: d[2], media_type: d[1] };
        const f = await fetch(x.url, { signal: limit }); if (!f.ok) throw new Error("the picture could not be downloaded");
        return { b64_json: Buffer.from(await f.arrayBuffer()).toString("base64"), media_type: (x.content_type || f.headers.get("content-type") || "image/png").split(";")[0] };
      }));
      return { res: json(200, { data, model: b.model, provider: "fal.ai", usage: { cost } }) };
    }
    if (what === "scribe") { if (cost > 0) charge(b.model, cost); return { res: json(200, { ...j, provider: "fal.ai", usage: { cost } }) }; }
    const f = j.audio?.url && (await fetch(j.audio.url, { signal: limit })); if (!f || !f.ok) return { error: "no voice came back" };
    charge(b.model, null);
    return { res: new Response(Buffer.from(await f.arrayBuffer()), { status: 200, headers: { "Content-Type": j.audio.content_type || "audio/mpeg" } }) };
  } catch (e) { if (signal?.aborted) throw e; return { error: e.message }; }
}

module.exports = { init, plan, serve, down, mine, follow, claim, videoRequest, imageRequest, speechRequest, VIDEO, IMAGE };
