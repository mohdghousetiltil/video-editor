// Backend: proxies OpenRouter (video, images, text, voice) so the API key stays server-side, renders with ffmpeg.
// Run: node server.js   (Node 18+, no dependencies). Tests: node --test
// Route files: routes/story.js (Story mode), routes/system.js (settings, spend, prices), shorts.js (Shorts maker).
const http = require("http");
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { glitchFilter } = require("./glitch");
const crypto = require("crypto");
const { orFetch } = require("./lib/openrouter");
const faceMatch = require("./lib/face");
const influencerBio = require("./lib/influencer-bio");
const { createAiJudge } = require("./lib/ai-judge");
const { createLimiter } = require("./lib/queue");
const { createRenderer } = require("./lib/render");
const { createJobQueue, connect: connectDb } = require("./lib/jobqueue");
const { createStorage } = require("./lib/objstore");
const { createSpend, TTS_PER_SEC } = require("./lib/spend");
const { createPrices } = require("./lib/prices");
const { persistentMap } = require("./lib/store");
const { viewPrompt, realisticPrompt } = require("./lib/identity-prompt");
const { checkClip, STILL_SHOTS } = require("./lib/clipcheck");
const shots = require("./lib/shots"), capability = require("./lib/capability");
const { mixStory } = require("./lib/sound");
const { MOODS } = require("./lib/music");
const productSize = require("./lib/product-size");
const cameraLib = require("./lib/camera");
const refsLib = require("./lib/references");
const motions = require("./lib/motion-behaviours"), { motionPlan } = motions;
const identity = require("./lib/identity-package");
const ugcDirector = require("./lib/ugc-director"), PHOTO_MASTER = require("./lib/photo-master");
const house = require("./lib/prompt-library"); // the owner's prompt standard
const scriptWriter = require("./lib/script-writer");
const scriptKit = require("./public/script-kit");
const voiceTurn = require("./lib/voice-turn"); // Nova's spoken turns: the light path, shorter history, cache-friendly prompt order
const scriptAgent = require("./lib/script-agent"); // the Scripts writer's tools: viral trends, live search, measuring its draft
const { startCleanup } = require("./lib/cleanup");
const modelsLib = require("./lib/models");
const { createHistory } = require("./lib/history");
const providers = require("./lib/providers");
const { fetchLink } = require("./lib/fetchlink");
// How Nova talks when the owner is speaking to her (the owner's "human voice" skill, kept short so replies stay fast)
const VOICE_MANNER = "\nHOW YOU TALK: like a real person in a relaxed conversation, not an assistant reading a document. Use contractions and connected thoughts; a natural connector now and then (\"Yeah, so...\", \"Well, actually...\", \"Right, and...\", \"The thing is...\") but never the same one twice in a row and never forced. Do not start replies with \"Sure\", \"Absolutely\", \"Of course\" or \"Great question\", and never say \"I understand\". Keep it short: one idea and at most one question at a time, no monologue, no repeating what they said back. Match their mood: excited with excitement, calm and direct if they are frustrated, slower and simpler if they are confused, quick and clear if it is urgent; never fake feelings, laughs or stutters. Follow \"that\" or \"the other one\" from what was just said, never make them repeat themselves, and if they change direction, follow the new direction. Never narrate what you are doing (\"let me check\", \"searching\", \"one moment\", \"hmm\"): the app says that itself, and only when it is true. A greeting, thanks or goodbye gets one short friendly line and no tools.";
const director = require("./lib/director");
const { createIntelligence } = require("./lib/intelligence"), promptEngine = require("./lib/intelligence/prompt-engine");
const directorCache = new Map(); // same request within 10 minutes = same plan
const googleLogin = require("./lib/google-login");
const { createThemes, themeText, qualityText, NEGATIVE, cameraRule, CONTINUITY, APPEAL, APPEAL_SHORT } = require("./lib/themes");
const hing = require("./lib/hinglish"); // Hinglish mode (X-Lang: hinglish)

// Tiny .env loader (first, so every setting below can come from .env)
try {
  for (const line of fs.readFileSync(path.join(__dirname, ".env"), "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/i);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
} catch {}

// DATA_DIR: where influencers + generated files live. On Railway point it at a mounted volume (e.g. /data).
const STORE = process.env.DATA_DIR || __dirname;
// money is shown in Australian dollars, 1 credit = A$0.01 (lib/money.js); costs stay recorded in US dollars as billed
const money = require("./lib/money");
const DATA = path.join(STORE, "data");
money.init(DATA);
// owner and guest spaces (lib/space.js): influencers, History, Stories and the Look live per space
const space = require("./lib/space");
const imgDir = () => path.join(space.dirFor(DATA), "img");
const dbFile = () => path.join(space.dirFor(DATA), "influencers.json");
// a half-written file (another request saving at the same moment) must never look like "no influencers": keep the last good list per file and use it
const infGood = new Map();
const readInf = () => {
  const f = dbFile();
  try { const a = JSON.parse(fs.readFileSync(f, "utf8")); if (Array.isArray(a)) { infGood.set(f, a); return a; } } catch (e) { if (e.code === "ENOENT") return []; }
  return infGood.get(f) || [];
};
const writeInf = (a) => { fs.mkdirSync(imgDir(), { recursive: true }); const f = dbFile(), tmp = f + "." + process.pid + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(a, null, 2)); fs.renameSync(tmp, f); infGood.set(f, a); };
const imgFile = (id) => ["jpg", "png", "webp"].map((e) => path.join(imgDir(), `${id}.${e}`)).find((f) => fs.existsSync(f));
// Body profiles of an influencer (face front, face turned left and right, face side profile, back, back of the head, half body, full body front and side), generated from the main picture: data/img/<id>.views/<view>.<ext>
const INF_VIEWS = ["front", "left", "right", "back", "half", "full", "side", "side_left", "profile", "profile_right", "backhead"]; // both sides of the body and the face, so a turn either way keeps the same person
const profileTasks = new Map(); // influencer id -> body-profile task running in the background (see POST …/profiles)
const portraitJobs = new Map(); // job id -> pictures being made in the background for the influencer form (see POST /api/portraits)
const viewDir = (id) => path.join(imgDir(), `${id}.views`);
const viewFile = (id, v) => INF_VIEWS.includes(v) ? ["jpg", "png", "webp"].map((e) => path.join(viewDir(id), `${v}.${e}`)).find((f) => fs.existsSync(f)) : undefined;
// a view the user rejected is kept on disk but never used to make anything
const okViewFile = (id, v) => readInf().find((x) => x.id === id)?.approval?.[v] === "rejected" ? undefined : viewFile(id, v);
// the user's own extra reference photos: data/img/<id>.refs/<ref>.<ext>
const refDir = (id) => path.join(imgDir(), `${id}.refs`);
const refFile = (id, rid) => ["jpg", "png", "webp"].map((e) => path.join(refDir(id), `${rid}.${e}`)).find((f) => fs.existsSync(f));
// Looks the user saved (outfit + makeup pictures): data/img/<id>.looks/<look>.<ext>. They stay when the main picture changes.
const MAX_LOOKS = 24;
const lookDir = (id) => path.join(imgDir(), `${id}.looks`);
const lookFile = (id, l) => /^[a-f0-9]{8}$/.test(l) ? ["jpg", "png", "webp"].map((e) => path.join(lookDir(id), `${l}.${e}`)).find((f) => fs.existsSync(f)) : undefined;

// which page asked (from the Referer), so video costs can be split by feature
const pageFeature = (req) => {
  let p = "";
  try { p = new URL(req.headers.referer || "").pathname.replace(/\.html$/, ""); } catch {}
  return ({ "/story": "Story", "/ugc": "UGC", "/ugc-studio": "UGC", "/motion": "Poses & motion", "/influencers": "Personas" })[p] || "Single clips";
};
const FEATURE_KIND = { "Story": "scene", "UGC": "ugc", "Poses & motion": "motion", "Face swap": "swap", "Personas": "influencer", "Influencers": "influencer", "Single clips": "clip" };
// the request as it can be sent again from History: large pictures are dropped (a saved influencer id still works)
const retryBody = (b) => Object.fromEntries(Object.entries(b).filter(([k, v]) => !(typeof v === "string" && v.length > 4000) && !(Array.isArray(v) && JSON.stringify(v).length > 4000)));
// ---- ffmpeg helpers for Story mode (stitch clips from different models into one MP4) ----
const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
// Rendering limits: at most FFMPEG_SLOTS ffmpeg processes at once, and at most RENDER_JOBS whole jobs (a Short, a
// Story stitch) at once; the rest wait in line. Keeps a small server from running out of memory.
// On a public server (PUBLIC_URL set) defaults are for a small machine: one ffmpeg at a time, 2 threads each.
const SMALL = !!(process.env.PUBLIC_URL || "").trim();
const ffSlot = createLimiter(Math.max(1, Number(process.env.FFMPEG_SLOTS) || (SMALL ? 1 : 2)));
const FF_THREADS = process.env.FFMPEG_THREADS != null && process.env.FFMPEG_THREADS !== "" ? Math.max(0, Number(process.env.FFMPEG_THREADS) || 0) : SMALL ? 2 : 0;
// a whole job (Short, Story stitch, Enhance) gets 20 minutes before its slot is given to the next one in line.
// Where renders run (lib/render.js): in this process, as always, unless RENDER_QUEUE=on (and DATABASE_URL is set). A
// database address alone doesn't change anything, so renders never wait for a worker that isn't there. With the queue
// on, the web service only
// queues them (Postgres table render_jobs) and render workers (`node server.js --worker` or RENDER_ROLE=worker, same
// image) claim and run them; their files travel through S3_BUCKET (Cloudflare R2 / S3), or a shared DATA_DIR.
const ROLE = process.argv.includes("--worker") || process.env.RENDER_ROLE === "worker" ? "worker" : "web";
const QUEUE_WANTED = ROLE === "worker" || /^(on|1|true)$/i.test((process.env.RENDER_QUEUE || "").trim());
const QUEUE_ON = !!process.env.DATABASE_URL && QUEUE_WANTED;
if (QUEUE_WANTED && !process.env.DATABASE_URL && ROLE === "web") console.error("RENDER_QUEUE is on but DATABASE_URL is not set: rendering in this process.");
if (ROLE === "worker" && !QUEUE_ON) { console.error("A render worker needs DATABASE_URL (the job queue). Exiting."); process.exit(1); }
// Fair share between users: at most RENDER_USER_RUNNING renders running and RENDER_USER_QUEUED waiting or running per
// user (0 = no limit). Until accounts exist every job belongs to the one owner, so these cap the whole app.
const envInt = (k, d) => (process.env[k] != null && process.env[k] !== "" && !isNaN(+process.env[k]) ? Math.max(0, Math.floor(+process.env[k])) : d);
const renderQueue = QUEUE_ON ? createJobQueue(connectDb(process.env.DATABASE_URL, { name: `video-studio-${ROLE}` }), {
  staleSec: envInt("RENDER_STALE_SEC", 90) || 90,
  maxRunningPerOwner: envInt("RENDER_USER_RUNNING", 3), maxQueuedPerOwner: envInt("RENDER_USER_QUEUED", 20),
}) : null;
const renderSlot = createRenderer({
  slots: Math.max(1, Number(process.env.RENDER_JOBS) || (process.env.PUBLIC_URL ? 1 : 2)),
  timeoutMs: (Number(process.env.RENDER_TIMEOUT_MIN) || 20) * 60000, label: "Rendering",
  queue: renderQueue, storage: createStorage(process.env, { root: STORE }), role: ROLE,
  maxAttempts: Math.max(1, Number(process.env.RENDER_MAX_ATTEMPTS) || 2),
});
// one ffmpeg step may run 10 minutes at most; a hung one is killed instead of holding its slot forever
const FF_TIMEOUT = (Number(process.env.FFMPEG_TIMEOUT_MIN) || 10) * 60000;
// a 14 second sample of each music mood, for the Agent's chat. It runs beside the video queue (not in it), so a film that is
// building never makes the sample wait; each sample is made once, kept on disk and shared by everyone who asks at the same time.
const sampleJobs = new Map();
const sampleRun = (args, cwd) => new Promise((resolve, reject) => {
  const p = spawn(FFMPEG, ["-hide_banner", "-nostats", ...args.slice(0, -1), "-threads", "2", args[args.length - 1]], { cwd }); // the output name is relative to cwd
  let err = ""; const kill = setTimeout(() => { try { p.kill("SIGKILL"); } catch {} }, 60000);
  p.stderr.on("data", (d) => { err = (err + d).slice(-4000); });
  p.on("error", (e) => { clearTimeout(kill); reject(e); });
  p.on("close", (c) => { clearTimeout(kill); c === 0 ? resolve(err) : reject(new Error("ffmpeg " + c + ": " + err.slice(-300))); });
});
function musicSample(mood) {
  const dir = path.join(DATA, "music-preview"); fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, mood === "lofi" ? "music-lofi.m4a" : `music-${mood === "pad" ? "chill" : mood}.m4a`);
  if (fs.existsSync(f) && fs.statSync(f).size > 5000) return Promise.resolve(f);
  if (!sampleJobs.has(mood)) sampleJobs.set(mood, require("./lib/music").renderMood(sampleRun, mood, dir, 14).then((x) => { if (!x || !fs.existsSync(x)) throw new Error("no sample"); return x; }).finally(() => sampleJobs.delete(mood)));
  return sampleJobs.get(mood);
}
if (ROLE === "web") setTimeout(async () => { for (const m of require("./lib/music").MOODS) { try { await musicSample(m); } catch {} } }, 20000).unref(); // all samples ready before anyone asks
const run = (args, cwd) => ffSlot(() =>
  new Promise((resolve, reject) => {
    // -nostats: no "frame= … speed=" progress lines, so a failure shows ffmpeg's real error instead of them.
    // Threads: x264 and the filters start one thread per CPU core and each holds frames; at 1080x1920 that alone
    // reached 600-800 MB per process. Capped, a step stays under ~500 MB (FFMPEG_THREADS, 0 = no cap).
    const th = FF_THREADS ? ["-filter_threads", String(FF_THREADS), "-filter_complex_threads", String(FF_THREADS)] : [];
    const out = FF_THREADS ? [...args.slice(0, -1), "-threads", String(FF_THREADS), args[args.length - 1]] : args;
    const p = spawn(FFMPEG, ["-hide_banner", "-nostats", ...th, ...out], { cwd });
    let err = "", timedOut = false;
    const kill = setTimeout(() => { timedOut = true; try { p.kill("SIGKILL"); } catch {} }, FF_TIMEOUT);
    p.stderr.on("data", (d) => { err += d; if (err.length > 200000) err = err.slice(-100000); });
    p.on("error", (e) => { clearTimeout(kill); reject(new Error("ffmpeg not found. Install it or set FFMPEG_PATH in .env (" + e.message + ")")); });
    p.on("close", (code, signal) => {
      clearTimeout(kill);
      if (code === 0) return resolve(err);
      if (timedOut) return reject(new Error(`A video render step got stuck for ${Math.round(FF_TIMEOUT / 60000)} minutes and was stopped. Try again.`));
      if (signal || code === 137 || code === -9) // stopped from outside: on a server that's almost always the memory limit
        return reject(new Error(`The video renderer was stopped by the server (${signal || "code " + code}), most likely because it ran out of memory. Try a shorter clip, "Clean" editing, or give the server more memory.`));
      const lines = err.split(/\r?\n/).filter((l) => l.trim() && !/^\s*(frame=|size=|Press \[q\]|Stream mapping|  Stream #|Input #|Output #|  Metadata|  Duration|\s{4})/.test(l));
      reject(new Error("Video render failed: " + (lines.slice(-6).join(" · ") || err.slice(-300)).slice(-500)));
    });
  }));
// Download a finished job's video and return its last frame as a JPEG data URL
async function lastFrame(id) {
  const dir = path.join(STORE, "work", "frames");
  fs.mkdirSync(dir, { recursive: true });
  await ensureVideo(id);
  fs.copyFileSync(path.join(VIDEO_CACHE, id + ".mp4"), path.join(dir, `${id}.mp4`));
  await run(["-y", "-sseof", "-0.1", "-i", `${id}.mp4`, "-update", "1", "-frames:v", "1", "-vf", "scale='min(1024,iw)':-2", "-q:v", "2", `${id}.jpg`], dir);
  return "data:image/jpeg;base64," + fs.readFileSync(path.join(dir, `${id}.jpg`)).toString("base64");
}
// Text-to-speech through OpenRouter's /audio/speech (returns mp3 bytes)
async function tts({ model, voice, text, instructions, lang }) {
  if (lang === "hinglish") { const v = hing.hingVoice({ model, voice, instructions }); model = v.model; voice = v.voice; instructions = v.instructions; text = hing.scrub(String(text)); }
  // the same line in the same voice is bought once: kept on disk, so a re-stitch after a failed render is never charged again
  const cached = path.join(STORE, "work", "tts-cache", crypto.createHash("sha1").update(JSON.stringify([model, voice || "", instructions || "", String(text)])).digest("hex") + ".mp3");
  try { const hit = fs.readFileSync(cached); if (hit.length > 200) return hit; } catch {}
  const body = { model, input: text, response_format: "mp3" };
  if (voice) body.voice = voice;
  if (instructions) body.instructions = instructions;
  const r = await orFetch(`${API}/audio/speech`, { method: "POST", headers: orHeaders(), body: JSON.stringify(body) });
  if (!r.ok) throw new Error("Narration failed: " + (await r.text()).slice(0, 200));
  spend.log("Voiceover", (String(text).length / 15) * (TTS_PER_SEC[model] ?? 0.0005), model);
  const audio = Buffer.from(await r.arrayBuffer());
  try { fs.mkdirSync(path.dirname(cached), { recursive: true }); fs.writeFileSync(cached, audio); } catch {}
  return audio;
}
// Video models take JPEG or PNG start frames: a WebP (or GIF...) picture is converted to JPEG first
async function frameToJpeg(dataUrl) {
  const m = /^data:image\/([a-z0-9.+-]+);base64,(.+)$/is.exec(String(dataUrl));
  if (!m || /^(jpeg|jpg|png)$/i.test(m[1])) return dataUrl;
  const dir = fs.mkdtempSync(path.join(require("os").tmpdir(), "frame-"));
  try {
    fs.writeFileSync(path.join(dir, "in.img"), Buffer.from(m[2], "base64"));
    await run(["-y", "-i", "in.img", "-frames:v", "1", "-q:v", "2", "-pix_fmt", "yuvj420p", "out.jpg"], dir);
    return "data:image/jpeg;base64," + fs.readFileSync(path.join(dir, "out.jpg")).toString("base64");
  } finally { fs.rm(dir, { recursive: true, force: true }, () => {}); }
}
const mediaDuration = (file) =>
  new Promise((resolve) => {
    const p = spawn(FFMPEG, ["-hide_banner", "-i", file]);
    let err = "";
    p.stderr.on("data", (d) => (err += d));
    p.on("error", () => resolve(0));
    p.on("close", () => {
      const m = err.match(/Duration: (\d+):(\d+):(\d+\.?\d*)/);
      resolve(m ? +m[1] * 3600 + +m[2] * 60 + parseFloat(m[3]) : 0);
    });
  });
const hasAudio = (file) =>
  new Promise((resolve) => {
    const p = spawn(FFMPEG, ["-hide_banner", "-i", file]);
    let err = "";
    p.stderr.on("data", (d) => (err += d));
    p.on("error", () => resolve(false));
    p.on("close", () => resolve(/Audio:/.test(err)));
  });

const KEY = process.env.OPENROUTER_API_KEY;
const MODEL = process.env.VIDEO_MODEL || "bytedance/seedance-2.0-fast";
const PORT = process.env.PORT || 3000;
const ENHANCE_MODEL = process.env.ENHANCE_MODEL || "nvidia/nemotron-3-super-120b-a12b";
const API = "https://openrouter.ai/api/v1";
const ownerSettings = require("./lib/settings")(DATA), guestSettings = require("./lib/settings")(path.join(DATA, "guest"));
const GUEST_KEYS = ["themeId", "themeLock", "character", "camera"];
const settings = {
  get: () => (space.isGuest() ? { ...ownerSettings.get(), profileName: "", ...Object.fromEntries(GUEST_KEYS.map((k) => [k, guestSettings.get()[k]])), character: "" } : { ...ownerSettings.get(), character: "" }), // the Character box is gone: an old saved text must not slip into new videos
  set: (patch) => {
    if (!space.isGuest()) return ownerSettings.set(patch);
    guestSettings.set(Object.fromEntries(Object.entries(patch || {}).filter(([k]) => GUEST_KEYS.includes(k))));
    return settings.get();
  },
};
for (const k of Object.keys(ownerSettings)) if (!(k in settings)) settings[k] = ownerSettings[k];
// the model for each text and vision job (lib/intelligence/text-router.js): scripts get a strong writer, summaries the cheapest good one,
// learning from results. A text model the owner chose in Settings (anything but the preset default) is honoured as their choice
const textRouter = require("./lib/intelligence/text-router").createTextRouter({ file: path.join(DATA, "model-jobs.json") });
const ownerTextModel = () => { const t = settings.get().textModel; return t && t !== require("./lib/settings").PRESETS.default.textModel ? t : null; };
// the VD0 credit bank (lib/credit-bank.js): AI credits and Persona credits, backed by what the two services still hold. The admin draws on
// it directly; users will get a monthly share later. Every logged cost is charged to it and every limit check asks it.
const creditBank = require("./lib/credit-bank").createBank({ DATA,
  readPool: async () => ({ ai: KEY ? ((await spend.openrouter()) || {}).balance ?? null : null, persona: ((await require("./lib/fal-balance").falCredit()) || {}).balance ?? null }),
  notify: (n) => videoNews("owner", n) });
const spend = createSpend({ DATA, API, getKey: () => KEY, getCap: () => settings.get().monthlyCap,
  getLimits: () => ({ dailyCap: settings.get().dailyVideoCap, weeklyCap: settings.get().weeklyVideoCap, tz: settings.get().tz }),
  getPending: () => pendingVideoCost(), bank: creditBank });
if (!process.env.NODE_TEST_CONTEXT) creditBank.start();
// on a render worker, spend inside a job is recorded with the job and logged by the web service (one ledger)
spend.log = renderSlot.capture("spend.log", spend.log);
// price of videos that were submitted but are not finished yet (they are only logged as spend once they complete)
const pendingVideoCost = () => { let s = 0; for (const j of jobs.values()) if (j && j.estimate > 0 && !["completed", "failed", "cancelled", "expired"].includes(j.status) && Date.now() - j.startedAt < 3 * 3600000) s += j.estimate; return s; };
let videoReserved = 0; // being submitted right now (a few seconds), so two quick requests cannot both slip under the limit
const logSpend = spend.log;
// one writer call for the Scripts page: the reply as plain text, and what it cost
const DAILY_IDEAS_MODEL = process.env.DAILY_IDEAS_MODEL || "nvidia/nemotron-3.5-lightning"; // $0.05 / $0.16 per million tokens
const dailyIdeas = { list: null, making: null };
async function scriptCall(model, messages, ms, extra = {}) {
  const r = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(), signal: AbortSignal.timeout(Math.max(1000, ms)),
    body: JSON.stringify({ model, max_tokens: 4000, temperature: 0.9, reasoning: { effort: "low" }, messages, ...extra }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error?.message || "The writer failed, try again."), { status: r.status });
  logSpend("Scripts", j.usage?.cost, model);
  // plain spaces only: models sometimes send %20, non-breaking or zero-width spaces, which paste as %20 or junk
  const text = hing.scrub(j.choices?.[0]?.message?.content || "").replace(/%20/g, " ").replace(/[  -   　]/g, " ").replace(/[​-‍⁠﻿]/g, "").trim();
  return { text, cost: j.usage?.cost || 0 };
}
// the Scripts agent's model call: like scriptCall, but it may be offered tools and answers the whole message (with any tool calls)
const cleanScript = (t) => hing.scrub(t || "").replace(/%20/g, " ").replace(/[\u00a0\u2000-\u200a\u202f\u205f\u3000]/g, " ").replace(/[\u200b-\u200d\u2060\ufeff]/g, "").trim();
async function agentCall(model, messages, ms, tools, extra = {}, onText = null) {
  const r = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(), signal: AbortSignal.timeout(Math.max(1000, ms)),
    body: JSON.stringify({ model, max_tokens: 4000, temperature: 0.8, reasoning: { effort: "low" }, messages, ...(tools ? { tools, tool_choice: "auto" } : {}), ...extra, ...(onText ? { stream: true, stream_options: { include_usage: true } } : {}) }) });
  if (onText && r.ok && r.body && /event-stream/i.test(r.headers.get("content-type") || "")) return streamedCall(r, model, onText); // a backup that answered in one piece is read as usual
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error?.message || "The writer failed, try again."), { status: r.status });
  logSpend("Scripts", j.usage?.cost, model);
  const m = j.choices?.[0]?.message || {};
  return { message: { ...m, content: cleanScript(m.content) }, cost: j.usage?.cost || 0 };
}
// A spoken turn: the reply comes in as it is written (server-sent events), and each piece is handed on so Nova's voice can start
// on the first sentence. Tool calls are put back together from their pieces; the result is the same shape as a normal call.
async function streamedCall(r, model, onText) {
  const dec = new TextDecoder(), calls = [];
  let buf = "", content = "", usage = null;
  for await (const chunk of r.body) {
    buf += dec.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim(); if (!data || data === "[DONE]") continue;
      let j; try { j = JSON.parse(data); } catch { continue; }
      if (j.error) throw Object.assign(new Error(j.error.message || "The writer failed, try again."), { status: j.error.code || 502 });
      if (j.usage) usage = j.usage;
      const d = j.choices?.[0]?.delta || {};
      if (d.content) { content += d.content; try { onText(content); } catch {} }
      for (const t of d.tool_calls || []) {
        const c = calls[t.index ?? calls.length] || (calls[t.index ?? calls.length] = { id: "", type: "function", function: { name: "", arguments: "" } });
        if (t.id) c.id = t.id; if (t.function?.name && t.function.name !== c.function.name) c.function.name += t.function.name; /* some providers repeat the whole name */ if (t.function?.arguments) c.function.arguments += t.function.arguments;
      }
    }
  }
  logSpend("Scripts", usage?.cost, model);
  const message = { role: "assistant", content: cleanScript(content) };
  if (calls.filter(Boolean).length) message.tool_calls = calls.filter(Boolean);
  return { message, cost: usage?.cost || 0 };
}
const prices = createPrices({ API, getKey: () => KEY });
const history = space.perSpace((who) => {
  const h = createHistory(space.dirFor(DATA, who)), del = h.del;
  if (who === "owner") h.del = (id) => { filmVault.forget(id); return del(id); }; // deleted from History: out of the bucket too
  return h;
});
// the owner's finished films are also kept in Cloudflare R2, under its free limits (lib/filmvault.js); off without its keys
const filmVault = require("./lib/filmvault").create({ root: STORE, data: DATA, films: () => space.run("owner", () => history.list({ status: "completed", limit: 1000 })), makeThumb: (video, thumb) => ensureThumb(video, thumb) });
history.put = renderSlot.capture("history.put", history.put); // same for History records
// The Intelligence Core (lib/intelligence): remembers every generated shot per space, in data/intelligence/ (and in
// PostgreSQL as well when DATABASE_URL is set). It makes no AI calls (see aiJudge below for the optional paid judge).
// DATABASE_URL is the main database (the render queue uses only this one); DATABASE_URL_MIRROR, when set, gets a copy of
// the Intelligence records too (for example the local database as the main one and Railway as the mirror)
const intelDb = ROLE === "web" ? [["primary", process.env.DATABASE_URL], ["mirror", process.env.DATABASE_URL_MIRROR]].filter(([, u]) => u)
  .map(([name, u]) => ({ name, db: connectDb(u, { name: "video-studio-intelligence", max: 2 }) })) : [];
require("./lib/outcomes").init({ dir: DATA, database: intelDb[0]?.db || null }); // how every AI call went
require("./lib/falbackup").init({ dir: DATA }); // films the fal.ai backup is making
// the model router (lib/intelligence/model-router.js) and the picks it would have made, owner only, in shadow mode
const modelRouter = require("./lib/intelligence/model-router");
const routerLog = modelRouter.createLog(path.join(DATA, "model-router.json"));
const intel = space.perSpace((who) => createIntelligence(space.dirFor(DATA, who), { db: intelDb.length ? intelDb : null, space: who, settings: () => settings.get() }));
// what a render job learns (a stitched film's findings, a Clipper render) goes to the space that asked for it; from a
// render worker it is replayed by the web service. Recording never makes a job fail.
// lessons are learnt every night at 12 (server clock); a night the server was off is caught up when it next runs. Free: no AI calls.
// every agent's mistakes and fixes, learnt from once a night (lib/intelligence/agent-learning.js): a few cents of AI a night
const learning = require("./lib/intelligence/agent-learning").createAgentLearning({ dir: path.join(DATA, "intelligence"), ask: (q) => adAsk(q), embed: (texts) => embedTexts(texts) });
// the lessons the owner taught from real tests: added once, then they live like every other lesson (lib/intelligence/owner-lessons.js)
for (const x of require("./lib/intelligence/owner-lessons")) { try { learning.teach(x); } catch (e) { console.error("owner lesson:", e.message); } }
// CORE: one mind. Its soul (agent/soul.md) and skills (agent/skills/*/SKILL.md) join the lessons above in every brief (lib/core-mind.js)
// CORE's intelligence reports: the team's findings, gathered by Nova, judged in CORE's nightly study, proven ones made into skills (lib/intelligence/reports.js)
// CORE judges findings and writes skills with a stronger model than the nightly lessons: accuracy over cost here (about US$0.05-0.10 a study, only when findings are waiting)
const CORE_MODEL = process.env.CORE_MODEL || "anthropic/claude-sonnet-5.5";
const coreAsk = async ({ messages }) => {
  const r = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(), signal: AbortSignal.timeout(180000),
    body: JSON.stringify({ model: CORE_MODEL, max_tokens: 6000, temperature: 0.2, reasoning: { effort: "medium" }, messages }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(String(j.error?.message || "CORE's model answered " + r.status).slice(0, 200));
  logSpend("CORE", j.usage?.cost, "studying the team's reports");
  return { text: String(j.choices?.[0]?.message?.content || ""), cost: Number(j.usage?.cost) || 0 };
};
const reports = require("./lib/intelligence/reports").createReports({ dir: path.join(DATA, "intelligence"), ask: (q) => coreAsk(q), learning, skillNames: () => mind.shipped(), models: () => intel.performance() });
reports.wrap(learning);
const mind = require("./lib/core-mind").createMind({ dir: path.join(__dirname, "agent"), models: () => intel.performance(), developed: () => reports.forMind() }); mind.wrap(learning); // models: what CORE measured about each model
const learnSafe = (e) => {
  // a change the owner asked for on a picture or a shot ("closer", "it is rushed") also counts toward their taste (lib/core-learn.js)
  if (e && e.by === "owner" && e.ok === false && e.what && e.agent !== "core") try { coreLearn.noteChange(String(e.what).split(": ").slice(1).join(": ")); } catch {} // only the owner's note, never the shot's own lines
  try { return learning.record(e); } catch (err) { console.error("agent learning:", err.message); return null; }
};
const learnNightly = () => space.run("owner", () => {
  try { intel.nightly(); } catch (e) { console.error("nightly lessons:", e.message); }
  if (ROLE === "web" && KEY) learning.nightly().catch((e) => console.error("agent learning nightly:", e.message));
  if (ROLE === "web") perfRefresh().catch((e) => console.error("performance:", e.message));
});
setTimeout(learnNightly, 30000).unref();
setInterval(learnNightly, 5 * 60000).unref();
const intelFilm = renderSlot.capture("intel.film", (a) => space.run(a.who || "owner", () => { try { intel.film(a); } catch (e) { console.error("intelligence film:", e.message); } }));
const intelWork = renderSlot.capture("intel.capture", (who, rec) => space.run(who, () => { try { intel.capture(rec); } catch (e) { console.error("intelligence capture:", e.message); } }));
// every still picture is remembered with the settings it was really made with, never the picture itself
const intelStill = (feature, body, { status = "completed", error = null, cost, latencyMs = null, settings: made = {} } = {}) => {
  try {
    intel.capture({ kind: "still", task: "still", feature, provider: "openrouter", model: body.model, prompt: body.prompt, aspect: body.aspect_ratio, refImages: (body.input_references || []).length,
      settings: { picturesAsked: body.n || 1, ...made }, latencyMs, result: { status, error, cost: Number.isFinite(cost) ? cost : undefined } });
  } catch (e) { console.error("intelligence capture:", e.message); }
};
const themes = createThemes();
// storyboard stills: one picture per scene, approved before any video is paid for (work/stills/<id>.<ext>)
const STILLS = path.join(STORE, "work", "stills");
fs.mkdirSync(STILLS, { recursive: true });
const stillFile = (id) => /^s[a-f0-9]{16}$/.test(id || "") && ["jpg", "png", "webp"].map((e) => path.join(STILLS, `${id}.${e}`)).find((f) => fs.existsSync(f));
const fileDataUrl = (f) => `data:image/${path.extname(f).slice(1).replace("jpg", "jpeg")};base64,` + fs.readFileSync(f).toString("base64");
// every video model with live capabilities and prices merged in (see lib/models.js)
const liveModels = async () => modelsLib.merge(await prices.live().catch(() => null), await prices().catch(() => ({})));
const textModel = () => settings.get().textModel || ENHANCE_MODEL;
// every offered video model as the pages show it: the provider it would go to and that provider's price
async function routedModels() {
  const all = await liveModels();
  return Object.values(all).filter((x) => !x.hidden).map((x) => {
    const rt = providers.pickRoute(x.id, { orAvailable: x.live !== false, orPerSec: (x.price && x.price[(x.res || [])[0]] || [])[0] || null });
    // a flat provider price only replaces OpenRouter's where it is lower (sound on / sound off are priced separately)
    const price = rt.price != null ? Object.fromEntries(x.res.map((r) => [r, (x.price[r] || [rt.price, rt.price]).map((v) => (x.live === false ? rt.price : Math.min(v, rt.price)))])) : rt.factor !== 1 ? Object.fromEntries(Object.entries(x.price).map(([r, p]) => [r, p.map((v) => +(v * rt.factor).toFixed(4))])) : x.price;
    return { ...x, price, defaultDur: modelsLib.defaultDur(x), notes: modelsLib.notes(x), route: rt.provider, hindi: hing.hindiSpeech(x.id) };
  })
    // a model OpenRouter no longer lists (and no other provider has a key for) can't be generated: leave it out
    .filter((x) => x.live !== false || x.route !== "openrouter");
}
// Gemini (the Hinglish writer) will not run with reasoning switched off, so it gets a little, and room to think
const reasoningFor = (req) => (hing.isHinglish(req) ? { effort: "low" } : { enabled: false });
const textModelFor = (req) => (hing.isHinglish(req) ? settings.get().directorModel || "google/gemini-3.5-flash" : textModel());
// Backend locked to the Cloudflare proxy: a public server (PUBLIC_URL) without PROXY_KEY would let anyone who finds
// its address spend your OpenRouter credit, so then every /api call is refused until PROXY_KEY is set.
const PROXY_KEY = (process.env.PROXY_KEY || "").trim().replace(/^["']|["']$/g, "");
const UNLOCKED = !!PROXY_KEY || !PUBLIC_URL_RAW() || process.env.ALLOW_OPEN === "1";
const cameraMode = (b) => (b && (b.camera === "locked" || b.camera === "look" || b.camera === "auto") ? b.camera : settings.get().camera === "look" ? "look" : "locked");
function PUBLIC_URL_RAW() { return (process.env.PUBLIC_URL || "").trim(); }
// Password screen (APP_PASSWORD): /login page, /auth/login and /auth/logout; see lib/auth.js
const { createAuth, safeNext } = require("./lib/auth");
const auth = createAuth({ password: process.env.APP_PASSWORD, user: process.env.APP_USER, secret: process.env.AUTH_SECRET });
const OPEN_FILES = /^\/(login(\.html)?|terms(\.html)?|privacy(\.html)?|manifest\.webmanifest|icon[\w-]*\.(svg|png)|favicon-32\.png|apple-touch-icon\.png|orb-voice\.mp3)$/;
if (!UNLOCKED) console.error("PROXY_KEY is not set but PUBLIC_URL is: the API is locked. Set PROXY_KEY (same value as in Cloudflare).");
// Paid endpoints are refused once the monthly cap (Settings) is reached.
// Orchestrator prompt composer for Single clip (see lib/orchestrator.js): the same request is composed once (cache)
const orch = require("./lib/orchestrator");
const composed = new Map();
async function composePrompt(input) {
  const key = crypto.createHash("sha1").update(JSON.stringify(input)).digest("hex");
  if (composed.has(key)) return composed.get(key);
  const model = settings.get().orchestratorModel || "openai/gpt-5.6-luna-pro";
  const r = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(),
    body: JSON.stringify({ model, max_tokens: 700, reasoning: { effort: "none" }, messages: [{ role: "system", content: orch.COMPOSE_SYS }, { role: "user", content: orch.composeRequest(input) }] }),
    signal: AbortSignal.timeout(25000) }, { retries: 1 });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error?.message || "compose failed " + r.status);
  logSpend("Orchestrator (prompt)", j.usage?.cost, model);
  const parts = orch.splitComposed(String(j.choices?.[0]?.message?.content || "").trim());
  const out = { prompt: parts.prompt.replace(/^["'\s]+|["'\s]+$/g, "").replace(/\s+/g, " ").slice(0, 1600), narration: parts.narration };
  if (out.prompt.length < 60) throw new Error("composer returned too little");
  composed.set(key, out); if (composed.size > 300) composed.delete(composed.keys().next().value);
  return out;
}
// what the describe step asks a vision model about a person's picture (Influencers, and the Story main character)
const DESCRIBE_PROMPT = "Describe the person in this picture so an AI image or video generator can recreate the same look. Write 2 to 3 plain sentences covering: apparent age range, gender presentation, skin tone, face shape, hair color, length and style, facial hair if any, eye color, notable features, and clothing and accessories. No names, no opinions, no background description.";
// A saved influencer as a story's main character: their name and exact look. An influencer saved without a written
// description gets one from their picture once (the vision model), saved on the influencer so it is never paid twice.
async function influencerProfile(id) {
  if (!/^[\w-]+$/.test(id || "")) return null;
  const all = readInf(), p = all.find((x) => x.id === id);
  if (!p) return null;
  if (!String(p.desc || "").trim()) {
    const f = imgFile(id);
    if (f) try {
      const img = `data:image/${path.extname(f).slice(1).replace("jpg", "jpeg")};base64,` + fs.readFileSync(f).toString("base64");
      const r = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(),
        body: JSON.stringify({ model: process.env.DESCRIBE_MODEL || "nvidia/nemotron-3.5-super-vl", max_tokens: 600, reasoning: { enabled: false },
          messages: [{ role: "user", content: [{ type: "text", text: DESCRIBE_PROMPT }, { type: "image_url", image_url: { url: img } }] }] }) });
      const j = await r.json().catch(() => ({}));
      if (r.ok) { logSpend("Personas", j.usage?.cost, "describe"); const text = String(j.choices?.[0]?.message?.content || "").trim(); if (text) { p.desc = text.slice(0, 1500); writeInf(all); } }
    } catch (e) { console.error("persona describe:", e.message); }
  }
  return { id: p.id, name: p.name || "the main character", desc: String(p.desc || "").trim() };
}
// a vision model's look at the product photo: how big is it really? size is null when it can't tell
async function lookSize(product) {
  try {
    const r = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(), body: JSON.stringify({ model: process.env.DESCRIBE_MODEL || "nvidia/nemotron-3.5-super-vl", max_tokens: 300, reasoning: { enabled: false },
      messages: [{ role: "user", content: [{ type: "text", text: productSize.SIZE_PROMPT }, { type: "image_url", image_url: { url: product } }] }] }) });
    const j = await r.json().catch(() => ({}));
    if (r.ok) { logSpend("UGC", j.usage?.cost, "product size"); return { size: productSize.parseSize(j.choices?.[0]?.message?.content), cost: Number(j.usage?.cost) || 0 }; }
  } catch {}
  return { size: null, cost: 0 };
}
// an influencer described as a drawing or animation is not asked to look photographed
const DRAWN = /\b(cartoon|anime|claymation|plasticine|illustrat\w*|3d animated|animated character|comic|pixar|ghibli)\b/i;
// the Motion Director: plans one clip's movement as timed steps the user can edit. p: the saved influencer, if any
async function planMotion(req, res, b, p, page) {
  if (!KEY) return send(res, 500, { error: "OPENROUTER_API_KEY missing." });
  const action = String(b.action || "").trim().slice(0, 800), secs = Math.max(2, Math.min(15, Number(b.seconds) || 6));
  if (!action) return send(res, 400, { error: "Say what they should do first." });
  const seen = p?.analysis?.data ? ["pose", "body", "clothing", "background", "missing"].map((k) => `${k}: ${p.analysis.data[k]}`).join("; ") : "";
  const ask = `Clip length: ${secs} seconds. Movement style: ${motions.BEHAVIOURS[b.behaviour]?.label || "as the action needs"}, ${b.intensity || "medium"} intensity.` + (seen ? ` The starting photograph: ${seen}.` : "") + motions.speechRule(action, secs) + `\nWhat they should do: ${action}`;
  const r = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(), body: JSON.stringify({ model: textModel(), max_tokens: 1200, reasoning: reasoningFor(req), messages: [{ role: "system", content: motions.PLAN_PROMPT }, { role: "user", content: ask }] }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return send(res, r.status, { error: j.error?.message || "Planning failed" });
  logSpend(page, j.usage?.cost, "motion plan");
  const plan = motions.parsePlan(j.choices?.[0]?.message?.content, secs);
  return plan ? send(res, 200, { ...plan, seconds: secs, cost: Number(j.usage?.cost) || 0 }) : send(res, 502, { error: "The plan came back unreadable. Try again." });
}
const PAID = /^\/api\/(explainer\/(script|plan|ref|frame)|generate|swap|swap\/gender|swap\/check|swap\/add(\/[a-f0-9]{16}\/(edit|previews|approve))?|plan|cast|keyframe|tts|stitch|lookframe|startframe|productsize|motionplan|describe|portraits|caption|enhance|still|film\/(check|rewrite|run)|director|scripts(\/ideas)?|shorts(\/upload|\/pictures)?|shorts\/\w+\/retry|influencers\/[\w-]+\/(check|profiles|analyse|motionplan))$/;

const MODELS = modelsLib.VIDEO; // capabilities per model; lib/models.js
// ---- Motion page: share uploaded driving clips with the video provider (it needs a public HTTPS link) ----
// A tiny separate server exposes ONLY ./work/share/<random>.mp4. A Cloudflare quick tunnel to that port is started
// only when the user clicks the button on the Motion page, and can be stopped from there.
const SHARE_DIR = path.join(STORE, "work", "share");
// the original sound of a driving clip (first 15 s), kept as <token>.m4a; the clip the provider sees stays silent. No sound = no file.
async function keepDriverSound(raw, token) {
  try { await run(["-y", "-i", raw, "-t", "15", "-vn", "-c:a", "aac", "-b:a", "128k", path.join(SHARE_DIR, token + ".m4a")], SHARE_DIR); } catch { fs.unlink(path.join(SHARE_DIR, token + ".m4a"), () => {}); }
}
// puts the driving clip's sound under a finished Copy motion video (once per job)
// Single clip on a model with no sound: after the clip is made it gets its voiceover (the Orchestrator's line) and music,
// mixed and mastered on the finished file (lib/sound.js), so the result is never a silent video.
async function finishSilent(id, job) {
  const f = job.finish || {}, vid = await ensureVideo(id), dir = path.dirname(vid), base = path.basename(vid), total = await mediaDuration(vid);
  if (!(total > 0)) return;
  const tmp = (x) => path.join(dir, `${id}.${x}`);
  try {
    if (!(await hasAudio(vid).catch(() => false))) { // a silent file has no sound track at all: give it an empty one to mix on
      await run(["-y", "-i", base, "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-shortest", path.basename(tmp("snd.mp4"))], dir);
      fs.renameSync(tmp("snd.mp4"), vid);
    }
    let narration = null;
    if (f.narration) {
      fs.writeFileSync(tmp("nar.mp3"), await tts({ model: "hexgrad/kokoro-82m", voice: settings.get().voice || "am_michael", text: f.narration }));
      await run(["-y", "-i", path.basename(tmp("nar.mp3")), "-af", `adelay=300:all=1,apad=whole_dur=${total.toFixed(3)},atrim=0:${total.toFixed(3)}`, "-c:a", "aac", "-b:a", "160k", path.basename(tmp("nar.m4a"))], dir);
      narration = path.basename(tmp("nar.m4a"));
    }
    if (await mixStory(run, dir, { input: base, output: path.basename(tmp("mix.mp4")), total, music: f.music || "cinematic", ambience: "none", cues: [], hasVoice: !!narration, narration }))
      fs.renameSync(tmp("mix.mp4"), vid);
    job.finishNote = narration ? "voiceover and music added (the model makes no sound)" : "music added (the model makes no sound)";
  } finally { for (const x of ["snd.mp4", "nar.mp3", "nar.m4a", "mix.mp4"]) fs.unlink(tmp(x), () => {}); }
}
async function muxDriverSound(id, job) {
  if (!job.muxAudio || job.muxed) return;
  job.muxed = true;
  try {
    const vid = await ensureVideo(id), aud = path.join(SHARE_DIR, job.muxAudio + ".m4a");
    if (!fs.existsSync(aud)) return;
    const tmp = vid + ".mux.mp4";
    await run(["-y", "-i", vid, "-i", aud, "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac", "-b:a", "128k", "-shortest", "-movflags", "+faststart", tmp], path.dirname(vid));
    fs.renameSync(tmp, vid);
  } catch (e) { console.error("copy-motion sound:", e.message); }
}
const SHARE_PORT = Number(process.env.SHARE_PORT || 3101);
fs.mkdirSync(SHARE_DIR, { recursive: true });
// finished generations, downloaded once from OpenRouter so they can be served with proper range support
const VIDEO_CACHE = path.join(STORE, "work", "videos");
fs.mkdirSync(VIDEO_CACHE, { recursive: true });
const videoFetches = new Map(); // id -> in-flight download, so parallel range requests share one fetch
// videos the provider no longer has (their links expire): remembered so a persona's Meet button is not shown for them
const GONE_FILE = path.join(VIDEO_CACHE, "gone.json");
const goneVideos = new Set((() => { try { return JSON.parse(fs.readFileSync(GONE_FILE, "utf8")); } catch { return []; } })());
const videoGone = (id) => !!id && goneVideos.has(id) && !fs.existsSync(path.join(VIDEO_CACHE, id + ".mp4"));
function markGone(id, e) {
  if (!(e && ([404, 410].includes(e.status) || /expired|not found|no longer|not available|does not exist/i.test(e.message || "")))) return;
  goneVideos.add(id); try { fs.writeFileSync(GONE_FILE, JSON.stringify([...goneVideos].slice(-5000))); } catch {}
}
// a persona's clips not on disk yet are fetched once in the background, so the next list knows which are gone
const videoChecked = new Set();
function checkVideos(ids) {
  const todo = ids.filter((id) => id && !videoChecked.has(id) && !goneVideos.has(id) && !fs.existsSync(path.join(VIDEO_CACHE, id + ".mp4")));
  todo.forEach((id) => videoChecked.add(id));
  (async () => { for (const id of todo) await ensureVideo(id).catch(() => {}); })(); // one at a time
}
function ensureVideo(id) {
  const f = path.join(VIDEO_CACHE, id + ".mp4");
  if (fs.existsSync(f)) return Promise.resolve(f);
  let p = videoFetches.get(id);
  if (!p) {
    p = (async () => {
      if (await filmVault.bring(`work/videos/${id}.mp4`)) return f;
      const ext = providers.isExternal(id) && jobs.get(id)?.videoUrl;
      // 2 minutes at most: a stalled download must not hold a render slot forever
      const signal = AbortSignal.timeout(120000);
      const r = ext ? await fetch(ext, { signal }) : await orFetch(`${API}/videos/${id}/content?index=0`, { headers: { Authorization: `Bearer ${KEY}` }, signal });
      if (!r.ok) { const t = await r.text().catch(() => ""); const e = Object.assign(new Error(t.slice(0, 300) || "video not available"), { status: r.status }); markGone(id, e); throw e; }
      const tmp = f + "." + process.pid + ".part";
      fs.writeFileSync(tmp, Buffer.from(await r.arrayBuffer()));
      fs.renameSync(tmp, f);
      return f;
    })().finally(() => videoFetches.delete(id));
    videoFetches.set(id, p);
  }
  return p;
}
// a JPEG frame (1 s in) for sharing alongside a video; made once and kept next to it
const thumbMaking = new Map();
async function ensureThumb(video, thumb) {
  if (fs.existsSync(thumb)) return;
  let p = thumbMaking.get(thumb);
  if (!p) {
    const d = await mediaDuration(video);
    p = run(["-y", "-ss", String(Math.min(1, d / 3)), "-i", video, "-frames:v", "1", "-vf", "scale='min(1080,iw)':-2", "-q:v", "3", thumb], path.dirname(thumb)).finally(() => thumbMaking.delete(thumb));
    thumbMaking.set(thumb, p);
  }
  await p;
}
async function serveThumb(res, video, thumb) {
  try {
    if (!fs.existsSync(thumb)) {
      if (!fs.existsSync(video)) { res.writeHead(404); return res.end("Not found"); }
      await ensureThumb(video, thumb);
    }
    res.writeHead(200, { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=86400" });
    fs.createReadStream(thumb).pipe(res);
  } catch (e) { send(res, 500, { error: "Thumbnail failed: " + e.message.slice(-200) }); }
}
function serveMp4(req, res, f, download, type) {
  if (!f || !fs.existsSync(f)) { res.writeHead(404); return res.end("Not found"); }
  const size = fs.statSync(f).size, rg = (req.headers.range || "").match(/bytes=(\d*)-(\d*)/);
  const h = { "Content-Type": type || "video/mp4", "Accept-Ranges": "bytes", "Cache-Control": "private, max-age=86400" };
  if (req.method === "HEAD") { res.writeHead(200, { ...h, "Content-Length": size }); return res.end(); }
  if (download) h["Content-Disposition"] = `attachment; filename="${typeof download === "string" ? download : "motion-source.mp4"}"`;
  if (rg && (rg[1] || rg[2])) {
    // "bytes=500-" (from 500), "bytes=-500" (last 500), "bytes=0-1" (Safari's first probe)
    let s = rg[1] ? +rg[1] : Math.max(0, size - +rg[2]), e = rg[1] && rg[2] ? Math.min(+rg[2], size - 1) : size - 1;
    if (s >= size || s > e) { res.writeHead(416, { "Content-Range": `bytes */${size}` }); return res.end(); }
    res.writeHead(206, { ...h, "Content-Range": `bytes ${s}-${e}/${size}`, "Content-Length": e - s + 1 });
    return fs.createReadStream(f, { start: s, end: e }).pipe(res);
  }
  res.writeHead(200, { ...h, "Content-Length": size });
  return fs.createReadStream(f).pipe(res);
}
if (ROLE === "web") http.createServer((req, res) => {
  const m = req.url.split("?")[0].match(/^\/s\/([a-f0-9]{24})\.mp4$/);
  serveMp4(req, res, m && path.join(SHARE_DIR, m[1] + ".mp4"));
}).listen(SHARE_PORT, "127.0.0.1");

// PUBLIC_URL (e.g. https://your-app.up.railway.app): the server itself is already public, so no tunnel is needed.
const PUBLIC_URL = (process.env.PUBLIC_URL || "").replace(/\/$/, "");
const tunnel = PUBLIC_URL ? { status: "ready", url: PUBLIC_URL, proc: null, error: null } : { status: "off", url: null, proc: null, error: null };
function startTunnel() {
  if (PUBLIC_URL || tunnel.proc) return;
  tunnel.status = "starting"; tunnel.url = null; tunnel.error = null;
  const win = "C:\\Program Files (x86)\\cloudflared\\cloudflared.exe";
  const exe = process.env.CLOUDFLARED_PATH || (fs.existsSync(win) ? win : "cloudflared");
  const p = spawn(exe, ["tunnel", "--no-autoupdate", "--url", `http://127.0.0.1:${SHARE_PORT}`]);
  tunnel.proc = p;
  // Ready = we know the public address AND cloudflared reports a registered connection to Cloudflare.
  // (We don't test the address from this PC: local DNS can lag behind for new trycloudflare names.)
  let registered = false;
  const onData = (d) => {
    const s = String(d);
    const m = s.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
    if (m && !tunnel.url) tunnel.url = m[0];
    if (/Registered tunnel connection/.test(s)) registered = true;
    if (tunnel.url && registered && tunnel.status === "starting") setTimeout(() => { if (tunnel.proc === p) tunnel.status = "ready"; }, 2500);
  };
  p.stdout.on("data", onData);
  p.stderr.on("data", onData);
  p.on("error", (e) => { tunnel.status = "off"; tunnel.url = null; tunnel.proc = null; tunnel.error = "Could not start cloudflared: " + e.message; });
  p.on("close", () => { if (tunnel.proc === p) { tunnel.status = "off"; tunnel.url = null; tunnel.proc = null; } });
}
function stopTunnel() { if (PUBLIC_URL) return; if (tunnel.proc) tunnel.proc.kill(); tunnel.status = "off"; tunnel.url = null; tunnel.proc = null; }
process.on("exit", () => { try { tunnel.proc && tunnel.proc.kill(); } catch {} });
// a redeploy or Ctrl+C: leave through process.exit, so anything still waiting to be saved is written first
if (ROLE === "web") for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => { stopTunnel(); process.exit(0); });

// A pasted link must be a direct MP4 file. Video pages (YouTube, TikTok, Instagram...) are web pages, not video files.
async function checkVideoLink(u) {
  let host = "";
  try { host = new URL(u).hostname.replace(/^www\./, ""); } catch { return "That isn't a valid link."; }
  if (/(^|\.)(youtube\.com|youtu\.be|tiktok\.com|instagram\.com|facebook\.com|fb\.watch|x\.com|twitter\.com|vimeo\.com)$/.test(host))
    return "That link is a video PAGE (" + host + "), not a video file, so the provider can't read it. Save the clip as an MP4 on your computer (only footage you have the rights to use), then upload the file here instead.";
  try {
    const r = await fetch(u, { headers: { Range: "bytes=0-1023" }, redirect: "follow", signal: AbortSignal.timeout(10000) });
    const ct = (r.headers.get("content-type") || "").toLowerCase();
    if (!r.ok && r.status !== 206) return `The link answered with an error (${r.status}).`;
    if (!/^video\//.test(ct) && !/\.mp4(\?|$)/i.test(u)) return "That link doesn't point to an MP4 video file (it returned " + (ct || "an unknown type") + "). Upload the MP4 instead.";
  } catch { return "Couldn't reach that link. Upload the MP4 file instead."; }
  return null;
}

// video jobs (id -> { startedAt, status, model, feature, error }), kept in data/jobs.json so a restart doesn't lose them
const jobs = persistentMap(path.join(DATA, "jobs.json"), { max: 400 });
// A job with no result after 3 hours is closed: the provider is told to stop (free; a finished one cannot be stopped and
// is never fetched again, so nothing more is spent), and it shows as failed instead of "in progress" for ever.
const STUCK_MS = 3 * 3600e3;
function closeStuck(now = Date.now()) {
  for (const [id, job] of jobs.entries()) {
    if (!job || !['pending', 'in_progress', 'queued'].includes(job.status) || !(now - (job.startedAt || now) > STUCK_MS)) continue;
    providers.cancel(id, job).catch(() => {});
    job.status = 'failed'; job.timedOut = true; job.error = 'Stopped waiting: no result after 3 hours. Nothing more is charged for it.'; jobs.set(id, job);
    try { if (history.get(id)) history.put(id, { status: 'failed', error: job.error }); } catch {}
  }
}
setTimeout(() => { Promise.resolve(space.run('owner', () => closeStuck())).catch((e) => console.error('stuck jobs:', e.message)); }, 60000).unref();
setInterval(() => { Promise.resolve(space.run('owner', () => closeStuck())).catch((e) => console.error('stuck jobs:', e.message)); }, 10 * 60000).unref();

const send = (res, code, obj) => {
  res.writeHead(code, { "Content-Type": "application/json" });
  res.end(JSON.stringify(require("./lib/hide-services").scrub(obj))); // the services behind the credits are never named to a person
};
// JSON body, refused past `max` bytes (pictures arrive as data URLs, so the default allows ~25 MB)
const readBody = (req, max = 25e6) =>
  new Promise((resolve, reject) => {
    let d = "", n = 0;
    // past the limit: answer 413 straight away and let the rest of the upload drain into nothing
    req.on("data", (c) => { n += c.length; if (n > max) { if (d !== null) reject(Object.assign(new Error("Request too large."), { status: 413 })); d = null; } else if (d !== null) d += c; });
    req.on("end", () => { try { resolve(JSON.parse(d || "{}")); } catch (e) { reject(Object.assign(new Error("Bad JSON in request."), { status: 400 })); } });
    req.on("error", reject);
  });
const orHeaders = () => ({ Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" });
// Reads an influencer's real pictures once (under a cent; unchanged pictures are never read twice): what they show, and the bio.
// Used by the Identity page's Analyse button, and on its own when a picture is saved.
async function analyseInfluencer(id) {
  if (!KEY) return { status: 500, body: { error: "OPENROUTER_API_KEY missing." } };
  const p = readInf().find((x) => x.id === id); if (!p) return { status: 404, body: { error: "No such persona." } };
  if (!imgFile(id)) return { status: 400, body: { error: "Save a main picture for this persona first." } };
  // only real photos are analysed: never the generated views
  const files = [imgFile(id), ...(p.refs || []).map((r) => refFile(id, r.id))].filter(Boolean);
  const bytes = files.map((f) => fs.readFileSync(f)), hash = identity.hashOf(bytes);
  if (p.analysis?.hash === hash && p.bioAuto) return { status: 200, body: { ...pub(p), cost: 0, cached: true } };
  const mimeOf = (f) => "image/" + path.extname(f).slice(1).replace("jpg", "jpeg");
  const model = process.env.DESCRIBE_MODEL || "nvidia/nemotron-3.5-super-vl";
  const r = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(), body: JSON.stringify({ model, max_tokens: 1500, reasoning: { enabled: false },
    messages: [{ role: "user", content: [{ type: "text", text: identity.ANALYSIS_PROMPT }, ...files.map((f, i) => ({ type: "image_url", image_url: { url: `data:${mimeOf(f)};base64,` + bytes[i].toString("base64") } }))] }] }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return { status: r.status, body: { error: j.error?.message || "Analysis failed" } };
  logSpend("Personas", j.usage?.cost, "identity analysis");
  const content = j.choices?.[0]?.message?.content, data = identity.parseAnalysis(content);
  if (!data) return { status: 502, body: { error: "The analysis came back unreadable. Try again." } };
  const latest = readInf(), me = latest.find((x) => x.id === id); if (!me) return { status: 404, body: { error: "No such persona." } };
  me.analysis = { hash, model, data, cost: Number(j.usage?.cost) || 0, t: Date.now() };
  me.bioAuto = influencerBio.fromVision(content); // the bio read from the pictures; what the owner typed in Identity still wins
  writeInf(latest); return { status: 200, body: { ...pub(me), cost: me.analysis.cost } };
}
// Shorts maker (long video -> analysed, cut, captioned 9:16 Short + thumbnail + title); see shorts.js
const shorts = require("./shorts")({ STORE, FFMPEG, API, getKey: () => KEY, run, send, serveMp4, tts, logSpend, orFetch, renderSlot, getModel: () => settings.get().visionModel, serveThumb, history,
  readInf, imgFile, viewFile: okViewFile, getImageModel: () => settings.get().imageModel, remember: intelWork });
const shortsRoutes = shorts.handle;
const agentMemory = require("./lib/agent-memory").createMemory(DATA); // what the Agent remembers about its owner
const agentPlan = require("./lib/agent-plan").createPlan(DATA); // this week's plan of ideas
const agentNotes = require("./lib/agent-notes").createNotes(DATA); // what the Agent suggests Intelligence should learn (waits for approval)
const trends = require("./lib/trends")(DATA, { providers: [require("./lib/trends/providers/monid").createMonid()] }); // viral-post collection (read-only)
const agentTracker = require("./lib/agent-tracker").createTracker(DATA, { trends, notes: agentNotes }); // posted videos the owner follows: numbers now, at 1 and 7 days
setInterval(() => { agentTracker.checkDue().catch((e) => console.error("tracking posted videos failed:", e.message)); }, 3 * 3600e3).unref();
const ctx = { creditBank, influencerProfile, STORE, DATA, API, getKey: () => KEY, orFetch, orHeaders, send, readBody, run, tts, spend, settings, serveMp4, serveThumb, mediaDuration, hasAudio, glitchFilter, renderSlot, prices, imgFile, viewFile: okViewFile, history, trends, agentNotes, liveModels, jobs, ensureVideo, themes, themeText, readInf, STILLS, stillFile, fileDataUrl, frameToJpeg, providers, fetchLink, FFMPEG, takes: filmVault, isGuest: () => space.isGuest() };
ctx.intelFilm = intelFilm;
ctx.intel = intel;
ctx.intelStill = intelStill; ctx.textRouter = textRouter; // the 3D scene writer is picked by the code3d job
const story = require("./routes/story")(ctx);
const explainerRoutes = require("./routes/explainer")(ctx); // the 2.5D Story Explainer format
const mapdocRoutes = require("./routes/mapdoc")(ctx); // its Map documentary look
const guide3dRoutes = require("./routes/guide3d")(ctx); // Story's second mode: a 3D guide animation, cinematic stills, then the film
const archiveRoutes = require("./routes/archive")(ctx); // its Archive documentary look
const documentaryRoutes = require("./routes/documentary")(ctx); // its Documentary film look (footage and paper cards)
const illusRoutes = require("./routes/illus")(ctx); // its Illustrated Story look
const inkRoutes = require("./routes/ink")(ctx); // Ink Motion: stickman films drawn in code
const agentActivity = require("./lib/agent-activity"); // who is doing what, for the Intelligence page
const coreTeam = require("./lib/core-team"); // Core talks to the owner and hands the work to these agents
const scriptProgress = new Map(); // progress id -> { events, at }: live steps of one Agent reply
const estudioRoutes = require("./routes/estudio")(ctx); // Explainer Studio: scenes drawn in code from a manifest
const motionStudioRoutes = require("./routes/motion-studio")(ctx); // Illustrated & Motion Studio: one manifest, one Director, one assembly
// the optional AI judge (off by default): paid only from its button, within the monthly cap
const aiJudge = createAiJudge({ intel, videoDir: VIDEO_CACHE, cacheDir: path.join(DATA, "intelligence", "ai-verdicts"), run, mediaDuration,
  settings: () => settings.get(), getKey: () => KEY, API, orFetch, orHeaders, spend });
const cameraRefs = require("./lib/camera-refs").create({ dir: path.join(DATA, "camera-refs"), FFMPEG });
const castStore = require("./lib/cast-refs").create({ dir: path.join(DATA, "cast-refs"), FFMPEG });
const castRoutes = require("./routes/castrefs")({ send, readBody, store: castStore });
const cameraRoutes = require("./routes/camera")({ send, readBody, refs: cameraRefs }); // Camera Direction lookups (no AI, no cost)
const intelRoutes = require("./routes/intelligence")({ routerLog, learning, mind, reports, intel, judge: aiJudge, send, readBody, liveModels, isGuest: space.isGuest,
  taste: () => coreLearn.knowledge(), strategic: () => novaMem.items(), performance: () => perfSum(), advice: () => novaMem.score() }); // read when the map is asked for, so coreLearn and novaMem exist by then
const systemRoutes = require("./routes/system")(ctx);
// full background run: the server makes the whole Story, and tells the phone when it is ready (lib/bgrun.js, lib/webpush.js)
const webPush = require("./lib/webpush").createWebPush({ dir: DATA, subject: PUBLIC_URL_RAW() || "https://localhost" });
// one shared record per film (what each shot was for, every take, what the Director thought of it, what it cost)
const films = require("./lib/film-record").createFilms({ file: path.join(DATA, "films.json") });
// the Director's look at a finished shot: one small vision request, kept by the clip. It only advises; lib/bgrun.js decides
const shotDirector = require("./lib/shot-director").createShotDirector({ run, mediaDuration, ensureVideo, stillFile, cacheDir: path.join(DATA, "film-checks"), model: () => settings.get().visionModel,
  ask: async ({ model, messages, what = "Director shot check" }) => {
    // never retried: a second try could be a second charge
    const r = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(), signal: AbortSignal.timeout(90000),
      body: JSON.stringify({ model, max_tokens: 1500, reasoning: { effort: "low" }, response_format: { type: "json_object" }, messages }) }, { retries: 0, safe: false });
    const j = await r.json().catch(() => ({})), cost = typeof j.usage?.cost === "number" ? j.usage.cost : null;
    if (cost !== null || r.ok) logSpend(what, cost ?? require("./lib/shot-director").UNKNOWN_COST, model);
    if (!r.ok) throw Object.assign(new Error(j.error?.message || `The check failed (${r.status}).`), { status: r.status >= 400 && r.status < 500 && cost === null ? 422 : 502 });
    return { text: j.choices?.[0]?.message?.content || "", cost };
  },
  // Intelligence learns from it, the same way as from the AI judge
  onVerdict: (id, v) => { if (v.verdict !== "unsure") learnSafe({ agent: "video", task: "film shot", model: v.shotModel || (history.get(id) || {}).model || null, ok: v.verdict === "keep", what: v.verdict === "keep" ? null : [v.summary, ...(v.issues || []).map((i) => i.reason)].filter(Boolean).join("; ") }); if (intel.get(id) && v.verdict !== "unsure") intel.verdict(id, { verdict: v.verdict === "keep" ? "good" : "bad", summary: v.summary, issues: v.issues, model: v.model, method: v.method, cost: v.cost, t: Date.now() }); } });
const bgRunner = require("./lib/bgrun").createBgRun({ films,
  // another model for a shot that keeps failing: from the same catalog, prices and track record the Director plans with
  swap: async (body, how) => {
    const measured = intel.adjustments(), catalog = Object.fromEntries(Object.entries(await liveModels()).map(([id, m]) => [id, measured[id] ? { ...m, history: measured[id] } : m]));
    return require("./lib/director").alternative(catalog, body, { ...how, available: (m) => m.live !== false || providers.pickRoute(m.id, { orAvailable: false }).provider !== "openrouter" });
  }, file: path.join(DATA, "bgruns.json"), base: () => `http://127.0.0.1:${PORT}`, headers: selfHeaders,
  notify: (run) => videoNews(run.who, { ...(run.note || {}), url: "/story" }) });
if (ROLE === "web") bgRunner.resume();
// phone notification when any finished video is ready, whatever made it: the Story film (also 2.5D), a Short, an enhanced
// video. Every final render goes through renderSlot.submit, so this one place covers them all (the push itself carries
// no words; the service worker asks /api/push/note for them).
// A finished or failed VIDEO (never a single shot of a bigger one): the phone is told, and for the owner Core also
// says it in the chat, with what to do next. Shots inside a film, a UGC video, an ad or an effect don't call this.
function videoNews(who, n) { return require("./lib/video-news").videoNews(who, n, { push: webPush, core: (() => { try { return coreAuto; } catch { return null; } })(), learn: (() => { try { return coreLearn; } catch { return null; } })() }); } // coreAuto is made further down
const RENDER_NOTE = { stitch: (j) => ["story-" + j.sid, "film", "/story"], short: (j) => ["short-" + j.id, "Short", "/shorts"], enhance: (j) => ["enh-" + j.id, "enhanced video", "/history"] };
const notifyOnce = new Set();
const tellDone = (who, key, rec, what, url) => {
  if (notifyOnce.has(key)) return; notifyOnce.add(key); if (notifyOnce.size > 500) notifyOnce.delete(notifyOnce.values().next().value);
  const failed = rec && rec.status === "failed", title = String((rec && rec.title) || "").slice(0, 80);
  videoNews(who, failed ? { title: "Your " + what + " could not be finished", body: String(rec.error || "Open VD0 to see why.").slice(0, 120), url } : { title: "Your " + what + " is ready", body: title || "Open VD0 to watch it.", url }).catch((e) => console.error("done notification:", e.message));
};
{
  const submit = renderSlot.submit.bind(renderSlot);
  renderSlot.submit = (kind, payload, opts) => {
    const out = submit(kind, payload, opts), mk = RENDER_NOTE[kind], who = space.current();
    if (mk) Promise.resolve(out).then(() => {
      const [id, what, url] = mk(payload), rec = history.get(id);
      if (rec && rec.status !== "running" && rec.status !== "pending") tellDone(who, id, rec, what, url);
    }).catch(() => {});
    return out;
  };
}
// a clip made on its own (influencer animation, single clip, UGC, face swap, poses) tells the phone when the provider is done,
// even if the page was closed; story scenes don't (the finished film does)
function watchClip(id, who, label) {
  let n = 0;
  const t = setInterval(async () => {
    const job = jobs.get(id); if (!job || ++n > 240) return clearInterval(t);
    try {
      let st = job.status;
      if (!["completed", "failed", "cancelled"].includes(st)) {
        const j = providers.isExternal(id) ? await providers.poll(id, job) : await (await orFetch(`${API}/videos/${id}`, { headers: orHeaders() })).json().catch(() => ({}));
        st = j.status;
      }
      if (st !== "completed" && st !== "failed") return;
      clearInterval(t);
      const rec = history.get(id) || {};
      tellDone(who, "clip-" + id, { status: st === "failed" ? "failed" : "completed", title: rec.title || label, error: job.error }, "video", "/history");
    } catch {}
  }, 20000);
  t.unref && t.unref();
}
const bgrunRoutes = require("./routes/bgrun")({ runner: bgRunner, push: webPush, send, readBody });
const themeRoutes = require("./routes/themes")(ctx);
const trendRoutes = require("./routes/trends")(ctx);
const agentRoutes = require("./routes/agent")({ send, readBody, notes: agentNotes, plan: agentPlan, tracker: agentTracker, isGuest: () => space.isGuest() });
const studioRoutes = require("./lib/ugc/wiring")({ videoNews: (n) => videoNews(space.current(), n), learning, trends, textRouter, ownerTextModel, DATA, FFMPEG, PORT: () => PORT, PUBLIC_URL: () => PUBLIC_URL, run, tts, mediaDuration, hasAudio, send, readBody, serveMp4, ensureVideo, readInf, imgFile, viewFile: okViewFile, refFile, spend, settings, history, routedModels, guestBlock, API, getKey: () => KEY, orFetch, orHeaders, textModel });
const swapRoutes = require("./routes/faceswap")(ctx);
const coreDb = require("./lib/core-db").createCoreDb({ logFile: path.join(DATA, "core-db-changes.jsonl") });
const coreSocial = require("./lib/core-social").createSocial({ file: path.join(DATA, "connections.json"), send, readBody, isGuest: () => space.isGuest(), user: () => space.current(), history, base: () => `http://127.0.0.1:${PORT}`, headers: selfHeaders });
// Core's brain (data/agent/brain.md) and its clock: reminders, scheduled videos and posts, the low-credit alert
// how the owner usually works, learnt from what they made (lib/user-profile.js): counted, never sent anywhere, kept 10 minutes
const userProfile = require("./lib/user-profile");
let habitsCache = { t: 0, text: "", profile: null };
function ownerProfile() {
  if (Date.now() - habitsCache.t < 600000 && habitsCache.profile) return habitsCache.profile;
  try {
    const recs = space.run("owner", () => history.list({ limit: 1000 }));
    const names = (id) => (require("./lib/models").VIDEO[id] || {}).name || id;
    const profile = userProfile.build(recs, { ads: typeof adMaker !== "undefined" ? [...adMaker.jobs.values()].filter((j) => j.who === "owner") : [], names });
    habitsCache = { t: Date.now(), profile, text: userProfile.promptText(profile) };
  } catch (e) { habitsCache = { t: Date.now(), profile: null, text: "" }; }
  return habitsCache.profile;
}
const ownerHabits = () => (ownerProfile(), habitsCache.text);
// a product link the owner made an ad for before: what Core already knows about it (UGC Studio's product, its research and earlier ads)
function productMemoryLine(text) {
  try {
    const links = String(text || "").match(/https?:\/\/[^\s<>"')]+/g) || [];
    if (!links.length || !studioRoutes.studio) return "";
    const { sameLink } = require("./lib/ad-maker");
    const pr = studioRoutes.studio.products().find((p) => (p.links || []).some((l) => links.some((u) => sameLink(l, u))));
    if (!pr) return "";
    const h = pr.adHistory || [], ok = h.filter((x) => x.outcome === "ready"), cut = (t, n) => String(t || "").slice(0, n);
    return [`PRODUCT YOU ALREADY KNOW (from that link): ${cut(pr.name, 80)}${pr.category ? " (" + cut(pr.category, 40) + ")" : ""}. Facts kept: ${(pr.features || []).slice(0, 5).map((f) => cut(f, 60)).join("; ") || cut(pr.description, 160)}.`,
      pr.research && pr.research.notes ? `Ad research kept from ${new Date(pr.research.at).toDateString()}: it is reused, nothing is paid to read those videos again.` : "",
      h.length ? `Earlier ads for it: ${h.length} (${ok.length} finished)${ok.length ? "; they opened with: " + ok.slice(-2).map((x) => "\"" + cut(x.hook, 90) + "\"").join(", ") : ""}${h.length > ok.length ? "; went wrong before: " + [...new Set(h.filter((x) => x.outcome !== "ready").map((x) => cut(x.error || (x.issues || [])[0], 90)))].filter(Boolean).slice(0, 2).join("; ") : ""}.` : "",
      "Tell the owner in one short line that you have worked with this product and will reuse what you know; propose a new angle rather than repeating an earlier hook."].filter(Boolean).join(" ");
  } catch { return ""; }
}
const coreBrain = require("./lib/core-brain").createBrain(DATA, { seed: () => agentMemory.list().map((x) => x.text) });
const coreProjects = require("./lib/core-projects").createProjects(DATA); // stage 2: a running record per piece of work
const coreLearn = require("./lib/core-learn").createLearn(DATA, { brain: coreBrain, chatsFile: path.join(DATA, "core-chats.json") }); // stages 4-5
// the owner's taste (lib/core-learn.js shared()) reaches every agent, not only Nova: the writer and the team get the full brief,
// the video requests a short one about what shows in the picture. Nova's chat already reads it from the brain. Never for a guest.
// what performs on the owner's channel (lib/intelligence/performance.js): read from History, where each posted video keeps
// its YouTube numbers; read once a day with their own connection (free). Nova's advice is then judged by those numbers.
const perfLib = require("./lib/intelligence/performance");
let perfCache = null;
const perfSum = () => { if (perfCache && Date.now() - perfCache.at < 600000) return perfCache.sum; const sum = space.run("owner", () => perfLib.summarize(history.list({ limit: 1000 }))); perfCache = { at: Date.now(), sum }; return sum; };
const perfFor = (agent) => { try { return space.isGuest() || ["video", "ugc-shots"].includes(String(agent || "").toLowerCase()) ? "" : perfLib.brief(perfSum()); } catch { return ""; } };
let perfAt = 0;
async function perfRefresh() {
  if (Date.now() - perfAt < 6 * 3600e3) return; perfAt = Date.now();
  if (!coreSocial.connected("youtube")) return;
  const r = await perfLib.refresh({ history, stats: (id) => coreSocial.videoStats(id) });
  if (!r.read) return;
  perfCache = null; const sum = perfSum();
  if (sum.measured >= 3) for (const v of sum.videos) { const rec = history.get(v.id); if (!rec || rec.judged) continue;
    try { novaMem.judge({ text: [rec.title, rec.hook, rec.format].filter(Boolean).join(" "), at: v.posted, good: v.score > 0, score: v.score, video: v.id }); } catch {}
    history.put(v.id, { judged: Date.now() }); }
}
const tasteFor = (agent, short = false) => { try { return space.isGuest() || ["core", "nova"].includes(String(agent || "").toLowerCase()) ? "" : coreLearn.shared({ agent, short }); } catch { return ""; } };
{ const bf = learning.briefFor, br = learning.brief, rl = learning.requestLine;
  learning.briefFor = async (q = {}) => [tasteFor(q.agent), perfFor(q.agent), await bf(q)].filter(Boolean).join("\n");
  learning.brief = (q = {}) => [tasteFor(q.agent, true), br(q)].filter(Boolean).join("\n");
  learning.requestLine = async (q = {}) => [tasteFor(q.agent, true), await rl(q)].filter(Boolean).join(" "); }
// Nova's memory in four layers (docs/NOVA_UPGRADE.md): per message only what it is about; its advice is judged by what actually happened
const novaMem = require("./lib/nova-memory").createNovaMemory(DATA, { brain: coreBrain, learning });
{ const rec0 = coreLearn.record; coreLearn.record = (sig) => { const r = rec0(sig); try { if (r && r.ok) novaMem.outcome(sig); } catch (e) { console.error("nova memory:", e.message); } return r; }; }
const novaVoiceRoutes = require("./lib/nova-voice").createVoiceRoutes({ API, orFetch, orHeaders, tts, spend, send, readBody, isGuest: () => space.isGuest() });
const coreMemoryRoutes = require("./lib/core-memory-routes").createMemoryRoutes({ brain: coreBrain, projects: coreProjects, learn: coreLearn, chatsFile: path.join(DATA, "core-chats.json"), sections: require("./lib/core-brain").SECTIONS, send, readBody, isGuest: () => space.isGuest() });
// a finished film's file, measured with ffmpeg (no AI, no cost) before it may be called done or posted
const checkFinished = async (id, expect) => {
    const rec = history.get(id);
    if (!rec || !/^\/api\//.test(String(rec.url || ""))) return { ok: false, why: "the finished file is missing" };
    const r = await fetch(`http://127.0.0.1:${PORT}` + rec.url, { headers: selfHeaders(), signal: AbortSignal.timeout(120000) });
    if (!r.ok) return { ok: false, why: "the finished file could not be read" };
    const file = path.join(require("os").tmpdir(), "vd0-auto-check-" + crypto.randomBytes(6).toString("hex") + ".mp4");
    fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
    try { return require("./lib/core-auto").verdict(await require("./lib/clipcheck").checkClip(file, { FFMPEG, expect })); }
    finally { fs.unlink(file, () => {}); }
  };
const creditsLeft = async () => { const o = await spend.openrouter(true); return o && o.balance != null ? money.aud(o.balance) * 100 : null; };
// the Orchestrator makes a whole film by itself, inside one budget (Core's Make it card)
// one production record per film or ad (lib/production.js, Nova Film Director Phase 1): stages, approvals, versions, money, events
const productions = require("./lib/production").createStore({ file: path.join(DATA, "productions.json") });
ctx.productions = productions;
const producer = require("./lib/film-producer").createProducer({ productions, file: path.join(DATA, "film-jobs.json"), base: () => `http://127.0.0.1:${PORT}`, runner: bgRunner, balance: creditsLeft, limits: () => spend.room(), check: checkFinished, notify: (who, n) => videoNews(who, n) });
// the Ad Maker turns a product link or photo into a finished UGC ad, inside one budget (Core's "Make the ad" card, lib/ad-maker.js).
// Its text calls: a picture goes to the vision model, research goes out with web search; every call is logged as spending.
// meaning vectors for the Intelligence agent (grouping failures, picking lessons); a fraction of a cent, each text once
const embedTexts = async (input) => {
  if (!KEY) return null;
  const model = process.env.EMBED_MODEL || "openai/text-embedding-3-small";
  const r = await orFetch(`${API}/embeddings`, { method: "POST", headers: orHeaders(), signal: AbortSignal.timeout(30000), body: JSON.stringify({ model, input }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !Array.isArray(j.data)) throw new Error(j.error?.message || "embeddings " + r.status);
  spend.log("CORE", j.usage?.cost, model);
  return j.data.sort((a, b) => a.index - b.index).map((d) => d.embedding);
};
const adAsk = async ({ messages, web = false, job = null, budgetLeft = null }) => {
  const seesPicture = messages.some((m) => Array.isArray(m.content) && m.content.some((c) => c && c.type === "image_url"));
  // a named job gets the model picked for it (lib/intelligence/text-router.js); otherwise pictures go to a strong multimodal model,
  // which judges whether an effect looks real, not just what is in it
  const picked = job ? textRouter.pick(seesPicture && !["label_check", "clip_check", "describe"].includes(job) ? "clip_check" : job, { budgetLeft }) : null;
  const model = picked ? picked.model : seesPicture ? process.env.JUDGE_MODEL || "google/gemini-3.5-flash" : settings.get().directorModel || "google/gemini-3.5-flash";
  const r = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(), signal: AbortSignal.timeout(90000),
    body: JSON.stringify({ model, max_tokens: 900, temperature: 0.3, reasoning: { enabled: false }, ...(web ? { plugins: [{ id: "web", max_results: 5 }] } : {}), messages }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(String(j.error?.message || "The text model answered " + r.status).slice(0, 200));
  logSpend("UGC", j.usage?.cost, web ? "ad research" : "ad product reading");
  if (picked) textRouter.record(picked.job, model, { cost: j.usage?.cost });
  return { text: String(j.choices?.[0]?.message?.content || ""), cost: Number(j.usage?.cost) || 0, model };
};
const adMaker = require("./lib/ad-maker").createAdMaker({ productions, file: path.join(DATA, "ad-jobs.json"), base: () => `http://127.0.0.1:${PORT}`, ask: adAsk, learn: (e) => learnSafe(e), balance: creditsLeft, limits: () => spend.room(), notify: (who, n) => videoNews(who, n), spentFor: (id) => spend.runTotal(id, space.isGuest()) });
ctx.adRuns = () => [...adMaker.jobs.values()].filter((j) => j.who === space.current()); ctx.space = space; // the budget view (lib/budget-view.js) counts ads already running
// Effects: named recipes (lib/effects.js) Core picks from what the owner says; each is one clip through /api/generate
// n frames spread through a finished clip, as small JPEG data URLs (the director's look at an effect)
const clipFrames = async (id, n = 4) => {
  const file = await ensureVideo(id), out = [];
  const secs = Number(await new Promise((res) => require("child_process").execFile(FFMPEG, ["-i", file], (e, so, se) => { const m = String(se).match(/Duration: (\d+):(\d+):([\d.]+)/); res(m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 5); }))) || 5;
  for (let k = 0; k < n; k++) {
    const at = (secs * (k + 0.5)) / n;
    const buf = await new Promise((res) => require("child_process").execFile(FFMPEG, ["-v", "error", "-ss", at.toFixed(2), "-i", file, "-frames:v", "1", "-vf", "scale=512:-2", "-f", "image2pipe", "-vcodec", "mjpeg", "-"], { encoding: "buffer", maxBuffer: 8e6, timeout: 30000 }, (e, so) => res(e ? null : so)));
    if (buf && buf.length) out.push("data:image/jpeg;base64," + buf.toString("base64"));
  }
  return out;
};
const effectMaker = require("./lib/effects").createEffectMaker({ file: path.join(DATA, "effect-jobs.json"), base: () => `http://127.0.0.1:${PORT}`, ask: adAsk, frames: clipFrames, learning, models: liveModels, limits: () => spend.room(), notify: (who, n) => videoNews(who, n) });
const filmRoutes = require("./routes/film")({ director: shotDirector, producer, films, send, readBody, adMaker, effectMaker });
const coreAuto = require("./lib/core-auto").createAuto({ dir: path.join(DATA, "agent"), base: () => `http://127.0.0.1:${PORT}`, headers: selfHeaders, runner: bgRunner, push: webPush, brain: coreBrain,
  ideas: () => (agentPlan.current() || { ideas: [] }).ideas,
  check: checkFinished,
  balance: creditsLeft, limits: () => spend.room(),
  tz: () => settings.get().tz || "Australia/Sydney", inOwner: (f) => space.run("owner", f), send, readBody, isGuest: () => space.isGuest() });
if (ROLE === "web") setInterval(() => space.run("owner", () => coreAuto.tick()).catch((e) => console.error("core schedule:", e.message)), 30000).unref();
const convMemory = require("./lib/conversation-memory").create({ file: path.join(DATA, "core-chats.json") }); // Core finds earlier chats
const coreChatRoutes = require("./lib/core-chats").createCoreChats({ file: path.join(DATA, "core-chats.json"), send, readBody, isGuest: () => space.isGuest() });
const enhanceRoutes = require("./lib/enhance").createEnhance({ ...ctx, FFMPEG, VIDEO_CACHE });
// old films are saved to the bucket first, then the clean-up starts
if (ROLE === "web") filmVault.start().catch(() => {}).then(() => startCleanup(STORE, () => settings.get(), (id) => story.busy(id) || shorts.busy(id)));

// OpenRouter reports only a status, never a percentage, so pages show the stage and the time elapsed (no countdown).
function stage(job) {
  if (job.status === "completed") return "done";
  if (job.status === "failed") return "failed";
  return job.status === "pending" || job.status === "queued" ? "queued" : "generating";
}

// what the server sends when it calls its own API (Core's tools, a background film run): without these the proxy lock or the password screen turns it away
function selfHeaders() {
  return { ...(PROXY_KEY ? { "x-proxy-key": PROXY_KEY } : {}), ...(auth.on && !PROXY_KEY ? { cookie: "vd0_auth=" + auth.issue(Date.now(), space.isGuest() ? "guest" : "owner") } : {}), ...(PROXY_KEY && space.isGuest() ? { "x-vd0-role": "guest" } : {}) };
}
const whoOf = (req) => {
  if (PROXY_KEY) return String(req.headers["x-proxy-key"] || "").trim() === PROXY_KEY && req.headers["x-vd0-role"] === "guest" ? "guest" : "owner";
  return auth.on && auth.authed(req) === "guest" ? "guest" : "owner";
};
// Guests share one small daily spending cap (Settings, default $1): what guests spent today (the owner's time zone)
function guestUsedToday() {
  const tz = settings.get().tz || "Australia/Sydney", day = (t) => new Date(t).toLocaleDateString("en-CA", { timeZone: tz }), today = day(Date.now());
  return spend.read(spend.monthKey()).filter((r) => r.who === "guest" && day(r.t) === today).reduce((a, r) => a + (Number(r.cost) || 0), 0);
}
const guestCap = () => Math.max(0, Number(settings.get().guestDailyCap ?? 1));
// null when a guest may spend `estimate` more, else the message to show
function guestBlock(estimate = 0) {
  if (!space.isGuest()) return null;
  const used = guestUsedToday(), cap = guestCap();
  if (used + Math.max(0, Number(estimate) || 0) <= cap + 0.0001 && used < cap) return null;
  return `Guest limit reached for today ($${used.toFixed(2)} of $${cap.toFixed(2)}). Sign in with the password to keep creating.`;
}
// what a guest's pages may read (their own space, and lists that hold nothing of the owner's)
const GUEST_READS = /^\/api\/(history|influencers(\/[\w-]+\/image)?|models|themes?|stories|capabilities|camera\/options|shorts\/voices|studio\/meta)$/;
const server = http.createServer((req, res) => space.run(whoOf(req), () => handleRequest(req, res), req.headers["x-vd0-run"]));
async function handleRequest(req, res) {
  const url = new URL(req.url, "http://x");
  try {
    // Clips shared with the video provider: public, but only by their random 24-hex name.
    const sm0 = url.pathname.match(/^\/s\/([a-f0-9]{24})\.mp4$/);
    if (sm0) return serveMp4(req, res, path.join(SHARE_DIR, sm0[1] + ".mp4"));
    if (url.pathname === "/healthz") return send(res, 200, { ok: true }); // Railway health check (no key needed)
    // When PROXY_KEY is set, only the Cloudflare proxy (which adds this header) may use the backend.
    if (PROXY_KEY && String(req.headers["x-proxy-key"] || "").trim() !== PROXY_KEY) { res.writeHead(401); return res.end("Unauthorized"); }
    // Password screen for the server itself. Skipped behind the proxy: there PROXY_KEY already proved the request passed
    // Cloudflare's own password screen (functions/_middleware.js). The login page, manifest and app icons stay open.
    // no password set: the password screen and sign-out just lead into the app
    if (!auth.on && /^\/(login(\.html)?|auth\/(login|logout))$/.test(url.pathname) && req.method === "GET") { res.writeHead(302, { Location: "/" }); return res.end(); }
    if (auth.on && !PROXY_KEY) {
      if (url.pathname === "/auth/login" && req.method === "POST") {
        const ip = req.socket.remoteAddress || "?", body = (await readBody(req, 4096).catch(() => null)) || {};
        const r = auth.check(ip, body.password);
        if (!r.ok) { await new Promise((ok) => setTimeout(ok, 400)); return send(res, r.status, { error: r.error }); } // a small pause slows guessing
        res.setHeader("Set-Cookie", auth.signInCookies(req));
        return send(res, 200, { ok: true, next: safeNext(body.next) });
      }
      // "Continue without passcode": a guest sign-in (own space, small daily spending cap)
      if (url.pathname === "/auth/guest" && req.method === "POST" && require("./lib/auth").GUESTS) {
        const body = (await readBody(req, 4096).catch(() => null)) || {};
        res.setHeader("Set-Cookie", auth.signInCookies(req, Date.now(), "guest"));
        return send(res, 200, { ok: true, next: safeNext(body.next) });
      }
      // "Continue with Google" (lib/google-login.js): only the e-mails in GOOGLE_ALLOWED_EMAILS get in
      if (url.pathname === "/auth/providers" && req.method === "GET") return send(res, 200, { google: googleLogin.enabled(process.env) });
      if (/^\/auth\/google(\/callback)?$/.test(url.pathname) && req.method === "GET") {
        const secure = req.headers["x-forwarded-proto"] === "https" || req.socket?.encrypted ? "; Secure" : "";
        const redirectUri = String(process.env.GOOGLE_REDIRECT_URI || "").trim() || `${req.headers["x-forwarded-proto"] === "https" || req.socket?.encrypted ? "https" : "http"}://${req.headers.host}/auth/google/callback`;
        const ck = (n) => { const m = String(req.headers.cookie || "").match(new RegExp("(?:^|;\\s*)" + n + "=([^;]*)")); return m ? decodeURIComponent(m[1]) : ""; };
        const back = (err) => { res.writeHead(302, { Location: "/login?err=" + encodeURIComponent(err), "Cache-Control": "no-store" }); return res.end(); };
        if (!googleLogin.enabled(process.env)) return back("Google sign-in is not set up.");
        if (url.pathname === "/auth/google") {
          const state = googleLogin.newState();
          res.writeHead(302, { Location: googleLogin.authUrl({ clientId: String(process.env.GOOGLE_CLIENT_ID).trim(), redirectUri, state }), "Cache-Control": "no-store",
            "Set-Cookie": [`vd0_gstate=${state}; Path=/auth/google; Max-Age=600; HttpOnly; SameSite=Lax${secure}`, `vd0_gnext=${encodeURIComponent(safeNext(url.searchParams.get("next")))}; Path=/auth/google; Max-Age=600; HttpOnly; SameSite=Lax${secure}`] });
          return res.end();
        }
        const clear = [`vd0_gstate=; Path=/auth/google; Max-Age=0`, `vd0_gnext=; Path=/auth/google; Max-Age=0`];
        const state = url.searchParams.get("state") || "", code = url.searchParams.get("code") || "";
        if (url.searchParams.get("error") || !code || !state || state !== ck("vd0_gstate")) { res.setHeader("Set-Cookie", clear); return back("Google sign-in was cancelled or expired. Try again."); }
        try {
          const c = await googleLogin.exchange({ code, clientId: String(process.env.GOOGLE_CLIENT_ID).trim(), clientSecret: String(process.env.GOOGLE_CLIENT_SECRET).trim(), redirectUri });
          const v = googleLogin.verdict(c, process.env);
          if (!v.ok) { res.setHeader("Set-Cookie", clear); return back(v.error); }
          res.writeHead(302, { Location: safeNext(ck("vd0_gnext")), "Cache-Control": "no-store", "Set-Cookie": [...auth.signInCookies(req), ...clear] });
          return res.end();
        } catch (e) { res.setHeader("Set-Cookie", clear); return back(e.message || "Google sign-in failed."); }
      }
      if (url.pathname === "/auth/logout") { res.writeHead(302, { "Set-Cookie": auth.signOutCookies(req), Location: "/login", "Cache-Control": "no-store" }); return res.end(); }
      if (url.pathname === "/login" && auth.authed(req) === "owner") { res.writeHead(302, { Location: safeNext(url.searchParams.get("next")) }); return res.end(); }
      if (!OPEN_FILES.test(url.pathname) && !auth.authed(req)) {
        // a page (or the shell) goes to the password screen and comes back after; everything else just gets 401
        if (req.method === "GET" && /text\/html/.test(req.headers.accept || "") && !url.pathname.startsWith("/api/")) {
          res.writeHead(302, { Location: "/login" + (url.pathname === "/" ? "" : "?next=" + encodeURIComponent(url.pathname + url.search)), "Cache-Control": "no-store" }); return res.end();
        }
        return send(res, 401, { error: "Signed out. Open the app again and enter the password.", signedOut: true });
      }
    }
    // who is signed in (the pages use it to show "Guest · Sign in" and hide Settings)
    if (url.pathname === "/auth/me") return send(res, 200, space.isGuest() ? { role: "guest", cap: guestCap(), used: +guestUsedToday().toFixed(4) } : { role: "owner" });
    // owner-only: Settings, the system reset and the spend dashboard (a guest is shown the sign-in instead)
    if (space.isGuest()) {
      // view only: a guest can open pages and read their own empty space. Anything that makes, changes or spends is refused here,
      // whatever the page shows. New API routes are closed to guests until they are added to GUEST_READS.
      if (!["GET", "HEAD", "OPTIONS"].includes(req.method) || (url.pathname.startsWith("/api/") && !GUEST_READS.test(url.pathname)))
        return send(res, 403, { error: "Sign in please", guest: true });
      if (req.method === "GET" && /^\/settings(\.html)?$/.test(url.pathname)) { res.writeHead(302, { Location: "/login?next=%2Fsettings", "Cache-Control": "no-store" }); return res.end(); }
      if ((url.pathname === "/api/settings" && req.method !== "GET") || /^\/api\/(settings\/test|system\/override|spend)$/.test(url.pathname))
        return send(res, 403, { error: "Only the owner can do this. Sign in with the password.", guest: true });
    }
    if (!UNLOCKED && url.pathname.startsWith("/api/")) return send(res, 503, { error: "This server is public (PUBLIC_URL is set) but PROXY_KEY isn't, so the API is locked to protect your credit. Set PROXY_KEY on the server and in Cloudflare." });
    if (req.method === "POST" && PAID.test(url.pathname)) {
      if (!KEY) return send(res, 500, { error: "OPENROUTER_API_KEY missing. Put it in .env and restart." });
      const blocked = await spend.capBlock();
      if (blocked) return send(res, 402, { error: blocked, cap: true });
      const gb = guestBlock(0);
      if (gb) return send(res, 402, { error: gb, cap: true, guestLimit: true });
    }
    if (await filmVault.handle(req, res, url)) return; // a film no longer on this disk comes back from the bucket first
    if (req.method === "GET" && url.pathname === "/api/film-storage") return send(res, 200, filmVault.status());
    if (req.method === "GET" && url.pathname === "/api/fx") return send(res, 200, { currency: "AUD", rate: money.rate(), perCredit: 0.01 }); // 1 USD in AUD, for the pages
    if (req.method === "GET" && url.pathname === "/api/agents/activity") return send(res, 200, { agents: agentActivity.snapshot() });
    if (await intelRoutes(req, res, url)) return;
    if (await cameraRoutes(req, res, url)) return;
    if (await castRoutes(req, res, url)) return;
    if (await systemRoutes(req, res, url)) return;
    if (await themeRoutes(req, res, url)) return;
    if (await trendRoutes(req, res, url)) return;
    if (await agentRoutes(req, res, url)) return;
    if (await studioRoutes(req, res, url)) return;
    if (await swapRoutes(req, res, url)) return;
    if (await coreChatRoutes(req, res, url)) return;
    if (await coreMemoryRoutes(req, res, url)) return;
    if (await novaVoiceRoutes(req, res, url)) return;
    if (await coreSocial.handle(req, res, url)) return;
    if (await coreAuto.handle(req, res, url)) return;
    if (await enhanceRoutes(req, res, url)) return;
    if (await explainerRoutes(req, res, url)) return;
    if (await mapdocRoutes(req, res, url)) return;
    if (await guide3dRoutes(req, res, url)) return;
    if (await archiveRoutes(req, res, url)) return;
    if (await documentaryRoutes(req, res, url)) return;
    if (await illusRoutes(req, res, url)) return;
    if (await inkRoutes(req, res, url)) return;
    if (await estudioRoutes(req, res, url)) return;
    if (await motionStudioRoutes(req, res, url)) return;
    if (await story.handle(req, res, url)) return;
    if (await bgrunRoutes(req, res, url)) return;
    if (await filmRoutes(req, res, url)) return;
    if (await shortsRoutes(req, res, url)) return;
    if (req.method === "POST" && url.pathname === "/api/generate") {
      if (!KEY) return send(res, 500, { error: "OPENROUTER_API_KEY missing. Put it in .env and restart." });
      const b = await readBody(req);
      if (!b.prompt || !b.prompt.trim()) return send(res, 400, { error: "Script/prompt is empty." });
      const model = MODELS[b.model] ? b.model : MODEL;
      const live = (await liveModels())[model];
      // a Story shot: its blocking and performance are written into the prompt here, and a long bible gives way to
      // them. The body is kept as sent in History (retry builds the same prompt again).
      const sent = { ...b };
      let ownVoice = false; // the model speaks the lines itself, with its own sound on
      const idea = String(b.prompt).trim(); // the user's own words, before anything is added
      // 2.5D Story Explainer: its own art direction replaces the Look, and every clip starts from its drawn first frame
      const explainer = b.format === "explainer";
      if (explainer && live && !(live.frames || []).includes("first_frame")) return send(res, 400, { error: `${live.name || model} can't start a clip from a picture, which the 2.5D Story Explainer needs. Pick another model.` });
      const storyShot = !!(b.shot && typeof b.shot === "object");
      let shot = storyShot ? { ...b.shot, lines: Array.isArray(b.shot.lines) ? b.shot.lines.slice(0, 4) : [] } : null;
      if (shot && cameraMode(b) === "locked") ({ shot, prompt: b.prompt } = shots.still(shot, b.prompt));
      // what the app has learnt that fits this shot: approved lessons, continuity with the shot before, the motion plan.
      // No AI call; if anything goes wrong the shot is made exactly as without it.
      let smart = null;
      if (!MODELS[model]?.bare) {
        try {
          smart = intel.prepare({ prompt: b.prompt, shot, model, feature: pageFeature(req), cameraMode: cameraMode(b), seconds: Number(b.duration) || 5,
            previous: Array.isArray(b.prev_shots) ? b.prev_shots.slice(-6).filter((p) => p && typeof p === "object") : [], cast: Array.isArray(b.cast_names) ? b.cast_names.slice(0, 20).map((n) => String(n).slice(0, 40)) : [],
            refVideos: b.driver_token || b.video_url ? 1 : 0, index: Number.isInteger(b.production?.index) ? b.production.index : null, format: explainer ? "explainer" : null });
        } catch (e) { console.error("intelligence prepare:", e.message); }
      }
      if (storyShot && !explainer) { // an explainer clip's prompt already carries its framing and timed action
        ownVoice = capability.route(shot, live, { observed: capability.read(DATA), mode: ["clip", "native", "external"].includes(b.voice_mode) ? b.voice_mode : "auto", narrated: !!b.narrated }).route === "native";
        // keeping the shot's own sound never asks for speech a model can't do in Hindi: the cast voice speaks there
        if (b.voice_mode === "clip" && hing.isHinglish(req) && !hing.hindiSpeech(model)) ownVoice = false;
        b.prompt = shots.clipPrompt({ bible: b.bible, prompt: b.prompt, shot, native: ownVoice, narrated: !!b.narrated, boost: b.boost, notes: [smart?.notes, typeof b.story_state === "string" ? b.story_state.slice(0, 900) : ""].filter(Boolean).join(" ") });
        if (ownVoice) b.generate_audio = true;
      }
      // what the Intelligence agent learnt from this model's earlier mistakes on this kind of work, added to the request
      if (!MODELS[model]?.bare) { const learnt = await learning.requestLine({ agent: "video", task: pageFeature(req).toLowerCase(), model, text: b.prompt }).catch(() => ""); if (learnt) b.prompt = String(b.prompt).slice(0, 2500 - learnt.length - 1) + " " + learnt; }
      b.prompt = String(b.prompt).slice(0, 2500);
      if (b.duration && !MODELS[model]?.bare) {
        const d = modelsLib.allowedDuration(live, b.duration);
        if (!d) return send(res, 400, { error: `${live.name} can't make a ${b.duration} s clip. Allowed: ${live.durs.length < 8 ? live.durs.join(", ") : live.durs[0] + "–" + live.durs[live.durs.length - 1]} s.` });
        b.duration = d;
      }
      if (b.resolution && live.res.length && !live.res.includes(b.resolution)) b.resolution = live.res[0];
      // Models sometimes turn a prompt with several beats (or a cartoon style) into a comic page or split screen,
      // e.g. three small panels next to one big one inside a 9:16 frame. Ask for one full-frame shot every time.
      const ar = String(b.aspect_ratio || "");
      const strictCamera = !b.no_theme && ["Story", "Single clips"].includes(pageFeature(req));
      // a camera move the user chose for this one shot (lib/camera.js); it takes the place of the Fixed / Moving rule for that shot
      let camRefNotes = [];
      const camPick = !MODELS[model]?.bare && b.camera_dir ? cameraLib.parse(b.camera_dir).camera || null : null;
      const frameRule = " Framing: one single continuous full-frame shot" + (ar ? ` composed for ${ar}${ar === "9:16" ? " vertical" : ""}` : "") +
        ". No split screen, no comic panels, no collage, no grid, no picture-in-picture, no borders or letterboxing." +
        // the Camera choice next to the Look. On the pages that show it, Fixed shot overrides every camera word above;
        // elsewhere (UGC, motion…) a prompt may still ask for its own move
        cameraRule(cameraMode(b), strictCamera);
      // The chosen look (one of the 20 in lib/themes.js) and the character description go into every prompt.
      // A page can pass theme_id to use a look once, or no_theme to skip both (e.g. copying a real video's motion).
      const st = settings.get();
      const theme = b.no_theme || explainer ? null : themes.get(typeof b.theme_id === "string" ? b.theme_id : st.themeId);
      const charDesc = b.no_theme || explainer ? "" : typeof b.character === "string" ? b.character : st.character;
      let extra = MODELS[model]?.bare ? "" : themeText(theme, charDesc, { fixed: strictCamera && cameraMode(b) === "locked" && !camPick }) + qualityText({ booster: !explainer && b.quality !== false, negative: b.negative }) + (explainer ? "" : APPEAL_SHORT) + CONTINUITY +
        // Folk-tale look: sound effects only (models slip music in), and the guide's negatives
        (theme && theme.id === "folktale" ? " AUDIO: sound effects only that fit each shot. " + require("./lib/formats/folktale").NO_MUSIC + " " + require("./lib/formats/folktale").NEGATIVE : "");
      // Single clip: the Orchestrator writes the whole prompt from the idea, the Look, the character and the camera
      // choice (in the background; the long rule blocks above are then not needed). Story scenes are already written
      // by it, so they are left alone. Any failure falls back to the old assembly, so a clip is never blocked.
      let directed = null, voiceLine = "", finishPlan = null;
      // capability check: a model with no sound at all must not give a silent clip, so it gets a voiceover and music after
      const silentModel = live ? live.audio === false : MODELS[model]?.audio === false;
      if (!MODELS[model]?.bare && pageFeature(req) === "Single clips" && b.compose !== false && !hing.isHinglish(req)) {
        try {
          const c = await composePrompt({ idea: b.prompt.trim(), look: theme ? theme.style : "", character: charDesc || "", camera: cameraMode(b), aspect: b.aspect_ratio, seconds: b.duration || null, narrate: silentModel });
          directed = c.prompt; voiceLine = c.narration || "";
          extra = qualityText({ booster: false, negative: b.negative }); // only the user's own "never show" list is added
        } catch (e) { console.error("orchestrator compose:", e.message); }
      }
      // Hinglish mode: a clip with sound needs a model that can speak Hindi (Story clips are silent: narration is a separate voice)
      // Where nothing else speaks (Single clip, UGC, or a Story with its narration off) the clip itself has to speak Hindi
      const mustTalk = hing.isHinglish(req) && b.speech === true;
      if (mustTalk) {
        if (!(live && live.audio)) return send(res, 400, { error: `${(live && live.name) || model} makes silent clips, so it can't speak Hindi. Turn the narration on for silent models, or pick a Google Veo model.` });
        b.generate_audio = true;
      }
      const hingSpeech = hing.isHinglish(req) && b.generate_audio !== false && !!(live && live.audio);
      if (hingSpeech && !hing.hindiSpeech(model)) return send(res, 400, { error: `${live.name || model} can't speak Hindi / Hinglish. Pick a Google Veo model, or turn the sound off.` });
      const learnt = (!storyShot || explainer) && smart?.notes ? " " + smart.notes : ""; // a story shot already carries them
      // the chosen motion behaviour; added after the length cut above, so it never pushes the locks off the end
      const drawn = DRAWN.test(readInf().find((x) => x.id === (b.influencer_id || b.pose_of))?.desc || "");
      const moving = !MODELS[model]?.bare && b.motion && typeof b.motion === "object" ? motionPlan({ ...b.motion, photo: drawn ? "" : b.motion.photo, seconds: b.duration }) : "";
      const body = { model, prompt: (directed || b.prompt.trim()) + moving + learnt + (MODELS[model]?.bare ? "" : camPick ? frameRule.replace(cameraRule(cameraMode(b), strictCamera), "") : frameRule) + extra + (hingSpeech ? hing.SPEECH_RULE : "") };
      // a Story with narration off: the scene's narration line is spoken by the clip itself, as a Hinglish voiceover
      if (mustTalk && hingSpeech && typeof b.speech_line === "string" && b.speech_line.trim()) body.prompt += ` A narrator's voiceover, in Hinglish, says: "${hing.scrub(b.speech_line.trim().slice(0, 400))}"`;
      if (Array.isArray(b.input_references) && b.input_references.length) body.input_references = b.input_references.slice(0, 4);
      if (camPick) {
        // an optional camera-reference clip (lib/camera-refs.js): used only for a model proven to follow it, with a public address to fetch it from,
        // and never together with a start frame (the video route drops reference clips then). Otherwise the written direction is used and the reason is kept.
        const hasStart = !!(b.still_id || b.frame_image || b.frame_from_job || (b.influencer_id && b.use_frame));
        const ref = typeof b.camera_ref === "string" ? cameraRefs.get(b.camera_ref) : null;
        const caps = capability.describe(live || { id: model }, capability.read(DATA));
        // the written direction is always in the prompt; the clip travels only for a model proven to follow it (or one test the owner approved), and, with a start frame, only past the combined-input gate below
        const can = ref && PUBLIC_URL && (cameraLib.referenceUsable(caps).ok || b.allow_combined_refs === true);
        const built = cameraLib.prompt(camPick, { hasStartFrame: hasStart, replaces: true });
        body.prompt += " " + built.text;
        if (can) { const item = { type: "video_url", video_url: { url: PUBLIC_URL + "/api/camera/refs/" + ref.id + ".mp4" } }; Object.defineProperty(item, "_ref", { value: { id: ref.id, role: "camera_motion" } }); body.input_references = [...(body.input_references || []), item]; }
        camRefNotes = ref && !can ? [...built.notes, cameraLib.referenceUsable(caps).why, ...(!PUBLIC_URL ? ["the server has no public address for the clip (PUBLIC_URL)"] : [])].filter(Boolean) : built.notes;
      }
      // the shot's characters and place (lib/cast-refs.js): approved ones only, each under its own role; the rest are reported, never dropped silently
      let castHeld = [], castUsed = [];
      if (Array.isArray(b.cast_refs) && b.cast_refs.length && !MODELS[model]?.bare) {
        const r = castStore.forShot(b.cast_refs.filter((x) => typeof x === "string"));
        castHeld = r.held; castUsed = r.used;
        for (const x of r.refs) { const item = { type: "image_url", image_url: { url: fileDataUrl(x.file) } }; Object.defineProperty(item, "_ref", { value: { id: x.id, role: x.role } }); body.input_references = [...(body.input_references || []), item]; }
      }
      if (b.duration) body.duration = Number(b.duration);
      if (b.resolution) body.resolution = b.resolution;
      if (b.aspect_ratio) body.aspect_ratio = b.aspect_ratio;
      if ((MODELS[model]?.audio || ownVoice) && typeof b.generate_audio === "boolean") body.generate_audio = b.generate_audio;
      if (Number.isInteger(b.seed) && live.seed !== false) body.seed = b.seed;
      // Story mode chaining: start this clip from the last frame of a previous clip
      let note;
      if (b.frame_from_job && /^[\w-]+$/.test(b.frame_from_job)) {
        try {
          const frameUrl = await lastFrame(b.frame_from_job);
          body.frame_images = [{ type: "image_url", image_url: { url: frameUrl }, frame_type: "first_frame" }];
        } catch (e) { note = "Couldn't grab previous end frame, generated without it (" + e.message.slice(0, 80) + ")"; }
      }
      // Motion page: driving video (HTTPS link) and optionally the influencer picture as a reference
      let refImageAdded = false;
      {
        const refs = body.input_references || [];
        if (/^[a-f0-9]{24}$/.test(b.driver_token || "")) {
          if (tunnel.status !== "ready") return send(res, 400, { error: "Start the secure public link first, so the video provider can reach your uploaded clip." });
          refs.push({ type: "video_url", video_url: { url: `${tunnel.url}/s/${b.driver_token}.mp4` } });
        } else if (typeof b.video_url === "string" && /^https:\/\//.test(b.video_url)) {
          const bad = await checkVideoLink(b.video_url);
          if (bad) return send(res, 400, { error: bad });
          refs.push({ type: "video_url", video_url: { url: b.video_url } });
        }
        const rf = /^[\w-]+$/.test(b.ref_influencer_id || "") && imgFile(b.ref_influencer_id);
        if (typeof b.ref_image === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(b.ref_image) && !MODELS[model]?.bare) {
          refs.push({ type: "image_url", image_url: { url: b.ref_image } });
          refImageAdded = true;
        } else if (rf && !MODELS[model]?.bare) {
          refs.push({ type: "image_url", image_url: { url: `data:image/${path.extname(rf).slice(1).replace("jpg", "jpeg")};base64,` + fs.readFileSync(rf).toString("base64") } });
          refImageAdded = true;
        }
        if (refs.length) body.input_references = refs;
        if (MODELS[model]?.bare) { delete body.duration; delete body.resolution; delete body.aspect_ratio; delete body.seed; delete body.generate_audio; }
      }
      // Storyboard stills: the approved picture is the first frame; the next scene's picture can be the last frame
      const sf = stillFile(b.still_id), lf = stillFile(b.last_still_id);
      if (sf && !body.frame_images) { body.frame_images = [{ type: "image_url", image_url: { url: fileDataUrl(sf) }, frame_type: "first_frame" }]; }
      if (lf && (live.frames || []).includes("last_frame")) body.frame_images = [...(body.frame_images || []), { type: "image_url", image_url: { url: fileDataUrl(lf) }, frame_type: "last_frame" }];
      // A start frame composed on the UGC page (influencer + product)
      if (typeof b.frame_image === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(b.frame_image) && !body.frame_images) {
        body.frame_images = [{ type: "image_url", image_url: { url: b.frame_image }, frame_type: "first_frame" }];
        note = typeof b.frame_note === "string" ? b.frame_note.slice(0, 200) : "Started from your start frame (persona holding the product).";
      }
      // Saved influencer picture as the first frame (keeps the same face)
      if (b.influencer_id && b.use_frame && /^[\w-]+$/.test(b.influencer_id) && !body.frame_images) {
        const [kind, pick] = String(b.frame_ref || "").split(":");
        const f = kind === "ref" && /^[a-f0-9]{8}$/.test(pick) ? refFile(b.influencer_id, pick) : kind === "view" ? okViewFile(b.influencer_id, pick) : imgFile(b.influencer_id);
        if (!f && b.frame_ref) return send(res, 400, { error: "That start picture is no longer there. Pick another." });
        if (f) {
          const mime = "image/" + path.extname(f).slice(1).replace("jpg", "jpeg");
          body.frame_images = [{ type: "image_url", image_url: { url: `data:${mime};base64,` + fs.readFileSync(f).toString("base64") }, frame_type: "first_frame" }];
          note = "Started from the saved persona picture.";
          const lock = house.videoLock(); // keep it the same person for the whole clip (skipped when the prompt is already very long)
          if (String(body.prompt).length - moving.length + lock.length < 2400) body.prompt += " " + lock;
        }
      }
      // cheapest configured provider for this model (fal.ai / BytePlus when their keys are set, else OpenRouter)
      // end frame (Kling, Seedance, Veo, Wan…): the clip ends on this picture, so the next scene can start from it
      if (typeof b.last_frame_image === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(b.last_frame_image) && (live.frames || []).includes("last_frame"))
        body.frame_images = [...(body.frame_images || []), { type: "image_url", image_url: { url: b.last_frame_image }, frame_type: "last_frame" }];
      // a start frame together with references: what may travel is decided by lib/references.js, and whatever is held back is reported, never dropped silently.
      // (Before, three deletes above removed every reference whenever a start frame was set: an old assumption, not a provider rule. See docs/zelva-audit.md.)
      let refReport = null;
      if ((body.input_references || []).length) {
        const first = (body.frame_images || []).some((f) => f.frame_type === "first_frame");
        const legacy = body.input_references.map((it, i) => ({ id: it._ref?.id || "ref" + (i + 1), role: it._ref?.role || "unlabelled", type: it.type === "video_url" ? "video" : "image", item: it }));
        const g = refsLib.gate({ model: live || { id: model }, observed: capability.read(DATA), frames: first ? [{ role: "starting_frame", id: "start" }] : [], inputs: legacy, allowCombined: b.allow_combined_refs === true });
        body.input_references = g.send.map((r) => r.item); if (!body.input_references.length) delete body.input_references;
        const tagged = g.send.filter((r) => r.role !== "unlabelled");
        if (tagged.length) body.prompt += " " + refsLib.instructions(tagged);
        refReport = { combined: first ? g.combined.state : "n/a", sent: g.send.map((r) => ({ id: r.id, role: r.role })), dropped: g.dropped, held: castHeld, characters: castUsed.filter((x) => x[0] === "c"), location: castUsed.find((x) => x[0] === "l") || null, unverifiedTest: g.tried };
        if (g.notes.length) { note = [note, ...g.notes].filter(Boolean).join(" "); camRefNotes = [...camRefNotes, ...g.notes]; }
      }
      if (castHeld.length) { refReport = refReport || { combined: "n/a", sent: [], dropped: [], characters: [], location: null }; refReport.held = castHeld; note = [note, ...castHeld.map((h) => h.reason)].filter(Boolean).join(" "); }
      // every picture handed to the video model is JPEG or PNG
      for (const list of [body.frame_images, body.input_references]) for (const it of list || []) {
        const u = it && it.image_url && it.image_url.url;
        if (typeof u === "string" && u.startsWith("data:image/")) { try { it.image_url.url = await frameToJpeg(u); } catch (e) { return send(res, 400, { error: "Couldn't prepare the start picture for the video model (" + String(e.message).slice(0, 120) + ")." }); } }
      }
      // Daily and weekly video limits (Settings): refused here, before anything is charged
      {
        const perSec = (live.price && live.price[body.resolution || (live.res || [])[0]] || [0, 0])[body.generate_audio === false ? 1 : 0] || 0;
        const est = perSec * (body.duration || modelsLib.defaultDur(live) || 0);
        const lim = guestBlock(est) || spend.videoBlock(est, videoReserved);
        if (lim) return send(res, 429, { error: lim, limit: true });
        videoReserved += est; res.once("close", () => { videoReserved = Math.max(0, videoReserved - est); });
      }
      // cheapest route for this exact request, in dollars per second; when OpenRouter's credit is nearly gone, another provider is preferred
      const orPerSec = (live.price && live.price[body.resolution || (live.res || [])[0]] || [0, 0])[body.generate_audio === false ? 1 : 0] || null;
      const orInfo = KEY ? await spend.openrouter().catch(() => null) : null;
      const orLow = !!orInfo && orInfo.balance != null && orInfo.balance < (orPerSec || 0) * (body.duration || modelsLib.defaultDur(live) || 5) + 0.25;
      const route = providers.pickRoute(model, { orAvailable: live.live !== false, orPerSec, orLow });
      let extJob = null;
      const submit = async () => {
        if (route.provider !== "openrouter") {
          try {
            const out = await providers.submit(route, body, fetch, { negative: [b.quality !== false && NEGATIVE, b.negative].filter(Boolean).join(", ") });
            extJob = out.job;
            return { r: { ok: true, status: 202 }, j: { id: out.id, status: "pending" } };
          } catch (e) {
            // refused at submit (no balance, model not activated, bad key): nothing was charged, so fall back to
            // OpenRouter when it still has the model
            if (live.live === false || b.strict) return { r: { ok: false, status: e.status || 502 }, j: { error: { message: `${route.provider}: ${e.message}` } } };
            note = `${route.provider === "byteplus" ? "BytePlus" : "fal.ai"} refused this job (${String(e.message).slice(0, 120)}), so it was made through OpenRouter instead.`;
            console.error("provider fallback:", route.provider, e.message);
            route.provider = "openrouter"; route.factor = 1; route.price = null; extJob = null;
          }
        }
        const r = await orFetch(`${API}/videos`, { method: "POST", headers: orHeaders(), body: JSON.stringify(body) }, { safe: false });
        return { r, j: await r.json().catch(() => ({})) };
      };
      let { r, j } = await submit();
      if (!r.ok && body.frame_images && !explainer && !b.strict && /real person|sensitive/i.test(JSON.stringify(j))) {
        delete body.frame_images; // provider rejected the start frame, retry as plain text-to-video
        note = "Start frame was rejected by the provider (looks like a real person), generated without it. The look may change.";
        ({ r, j } = await submit());
      }
      if (!r.ok && refImageAdded && !b.strict && /real person|sensitive/i.test(JSON.stringify(j))) {
        body.input_references = body.input_references.filter((x) => x.type !== "image_url");
        note = "A reference picture was rejected by the provider (it looks like a real person), so this was made without it.";
        ({ r, j } = await submit());
      }
      const prod = b.production && typeof b.production === "object" ? b.production : {};
      const experienceOf = (extra) => {
        try {
          intel.record({ feature: pageFeature(req), provider: route.provider, model, prompt: body.prompt, idea, negativePrompt: b.negative, shot, task: smart?.task,
            productionId: prod.id, shotId: prod.shot, index: prod.index, remakeOf: prod.remake_of, duration: body.duration, resolution: body.resolution, aspect: body.aspect_ratio, seed: body.seed, audio: body.generate_audio,
            format: explainer ? "explainer" : null, formatData: explainer && b.format_data && typeof b.format_data === "object" ? b.format_data : null,
            look: b.no_theme || explainer ? null : (themes.get(typeof b.theme_id === "string" ? b.theme_id : settings.get().themeId) || {}).name,
            camera: { mode: cameraMode(b), type: smart?.motion?.camera?.type || null, instruction: cameraRule(cameraMode(b), strictCamera).trim(), ...(camPick ? { direction: camPick, referenceNotes: camRefNotes } : {}) },
            ...(refReport ? { references: refReport } : {}),
            motion: smart?.motion && { mode: smart.motion.mode, subject: smart.motion.subject, mechanics: smart.motion.mechanics, timeline: smart.motion.timeline },
            characterRefs: [b.influencer_id, b.ref_influencer_id].filter(Boolean), sceneRefs: [b.still_id, b.last_still_id, b.frame_from_job].filter(Boolean),
            refImages: (body.input_references || []).filter((x) => x.type === "image_url").length, refVideos: (body.input_references || []).filter((x) => x.type === "video_url").length,
            startFrame: (body.frame_images || []).some((x) => x.frame_type === "first_frame"), endFrame: (body.frame_images || []).some((x) => x.frame_type === "last_frame"),
            cast: Array.isArray(b.cast_names) ? b.cast_names.slice(0, 20).map((n) => String(n).slice(0, 40)) : [],
            settings: { motionCopy: !!(b.driver_token || b.video_url), boost: !!b.boost, voiceMode: b.voice_mode || null, narrated: !!b.narrated, ownVoice, themeOff: !!b.no_theme },
            prompting: { ...promptEngine.version(body.prompt, smart?.template), lessons: smart?.lessonIds || [], added: smart?.parts?.map((p) => p.kind) || [],
              ...(smart && shot ? { keys: smart.keys, omitted: smart.omitted.map((o) => o.key) } : {}) }, ...extra });
        } catch (e) { console.error("intelligence record:", e.message); }
      };
      if (!r.ok) {
        const message = j.error?.message || JSON.stringify(j);
        const refused = "x" + crypto.randomBytes(9).toString("hex");
        experienceOf({ id: refused, jobId: refused });
        try { intel.finish(refused, { status: "failed", error: message, cost: 0 }); } catch (e) { console.error("intelligence record:", e.message); }
        return send(res, r.status, { error: message });
      }
      const feature = pageFeature(req);
      // estimated price for routes that don't report cost (OpenRouter's own figure replaces it when it does)
      const rate = route.price != null ? route.price : (live.price[body.resolution || live.res[0]] || [0, 0])[body.generate_audio === false ? 1 : 0] * (route.factor || 1);
      // Copy motion: the provider only sees the silent copy of the driving clip; its own sound is put back when the result is ready
      const muxAudio = /^[a-f0-9]{24}$/.test(b.driver_token || "") && fs.existsSync(path.join(SHARE_DIR, b.driver_token + ".m4a")) ? b.driver_token : undefined;
      if (silentModel && feature === "Single clips") { const mood = theme && MOODS.includes(theme.music) ? theme.music : "cinematic"; finishPlan = { narration: voiceLine, music: mood }; }
      jobs.set(j.id, { startedAt: Date.now(), status: j.status || "pending", polling_url: j.polling_url, model, feature, ...(finishPlan ? { finish: finishPlan } : {}), ...(muxAudio ? { muxAudio, muxSeconds: body.duration } : {}), ...(extJob || {}), expect: { ...(camPick ? { camera: camPick } : {}), seconds: body.duration, resolution: body.resolution, aspect: body.aspect_ratio, audio: ownVoice || sent.speech === true, still: !!sent.shot && (STILL_SHOTS.includes(sent.shot.shot) || !!(sent.shot.lines || []).length || (sent.format === "explainer" && sent.format_data?.motion === "still")) }, estimate: +(rate * (body.duration || modelsLib.defaultDur(live))).toFixed(4) });
      // only a clip a person started from a page; the server's own shots (UGC, effects, ads, films) report as whole videos
      const fromPage = /mozilla/i.test(req.headers["user-agent"] || "") && !req.headers["x-vd0-part"];
      if (feature !== "Story" && fromPage) watchClip(j.id, space.current(), String(b.title || b.prompt || "").slice(0, 80));
      const personas = [...new Set([b.influencer_id, b.ref_influencer_id, b.pose_of, b.persona_id].filter((x) => /^[\w-]+$/.test(x || "")))]; // counted to rank the Personas list
      history.put(j.id, { kind: FEATURE_KIND[feature] || "clip", title: String(b.title || b.prompt).slice(0, 140), ...(directed ? { directed } : {}), ...(personas.length ? { personas } : {}), model, duration: body.duration, res: body.resolution, status: "pending", provider: route.provider,
        url: `/api/video/${j.id}`, thumb: `/api/video/${j.id}/thumb.jpg`, retry: { endpoint: "/api/generate", body: retryBody(sent) } });
      if (theme) history.put(j.id, { theme: theme.name });
      if (/^[\w-]+$/.test(b.pose_of || "")) { // a Poses clip: kept on the influencer so Meet can play it
        const all = readInf(), p = all.find((x) => x.id === b.pose_of);
        if (p) { p.clips = [...(p.clips || []), { id: j.id, name: String(b.title || "Pose").replace(/<[^>]*>/g, "").replace(/^Pose:\s*/, "").trim().slice(0, 60) || "Pose" }].slice(-40); writeInf(all); }
      }
      experienceOf({ id: j.id, jobId: j.id, estimate: rate * (body.duration || 0) });
      return send(res, 202, { id: j.id, note, references: refReport, provider: route.provider, seed: body.seed ?? null, theme: theme ? theme.name : null, directed, ownVoice });
    }

    // ---- Motion page: upload a driving video, prepare it, and manage the public link ----
    if (url.pathname === "/api/tunnel" && req.method === "GET") return send(res, 200, { status: tunnel.status, url: tunnel.url, error: tunnel.error });
    if (url.pathname === "/api/tunnel/start" && req.method === "POST") { startTunnel(); return send(res, 200, { status: tunnel.status }); }
    if (url.pathname === "/api/tunnel/stop" && req.method === "POST") { stopTunnel(); return send(res, 200, { status: tunnel.status }); }
    if (url.pathname === "/api/driver" && req.method === "POST") {
      const chunks = []; let size = 0;
      for await (const c of req) { size += c.length; if (size > 120 * 1024 * 1024) return send(res, 413, { error: "Video too large (max 120 MB)." }); chunks.push(c); }
      if (!size) return send(res, 400, { error: "Empty upload." });
      const token = crypto.randomBytes(12).toString("hex");
      const raw = path.join(SHARE_DIR, token + ".src");
      fs.writeFileSync(raw, Buffer.concat(chunks));
      try {
        // first 15 s, audio removed, upscaled so the short side is 720px (providers require a minimum resolution)
        await run(["-y", "-i", raw, "-t", "15", "-an", "-vf", "scale='if(lt(iw,ih),720,-2)':'if(lt(iw,ih),-2,720)',fps=24,format=yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-movflags", "+faststart", path.join(SHARE_DIR, token + ".mp4")], SHARE_DIR);
      } catch (e) { fs.unlink(raw, () => {}); return send(res, 400, { error: "Couldn't read that video: " + e.message.slice(-160) }); }
      await keepDriverSound(raw, token);
      fs.unlink(raw, () => {});
      return send(res, 200, { token, duration: await mediaDuration(path.join(SHARE_DIR, token + ".mp4")), previewUrl: `/api/driver/${token}.mp4`, hasSound: fs.existsSync(path.join(SHARE_DIR, token + ".m4a")) });
    }
    // Copy motion from a link (Instagram, X, TikTok, YouTube, a direct MP4 ...): the server fetches the video itself, then prepares it like an upload
    if (url.pathname === "/api/driver/link" && req.method === "POST") {
      const b = await readBody(req);
      const token = crypto.randomBytes(12).toString("hex"), dir = path.join(SHARE_DIR, "dl-" + token);
      try {
        const raw = await fetchLink(b.url, dir, { maxMb: 150, ffmpeg: FFMPEG });
        await run(["-y", "-i", raw, "-t", "15", "-an", "-vf", "scale='if(lt(iw,ih),720,-2)':'if(lt(iw,ih),-2,720)',fps=24,format=yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-movflags", "+faststart", path.join(SHARE_DIR, token + ".mp4")], SHARE_DIR);
        await keepDriverSound(raw, token);
      } catch (e) { fs.rm(dir, { recursive: true, force: true }, () => {}); return send(res, e.status || 400, { error: String(e.message).slice(-300) }); }
      fs.rm(dir, { recursive: true, force: true }, () => {});
      return send(res, 200, { token, duration: await mediaDuration(path.join(SHARE_DIR, token + ".mp4")), previewUrl: `/api/driver/${token}.mp4`, hasSound: fs.existsSync(path.join(SHARE_DIR, token + ".m4a")) });
    }
    let dm;
    if (req.method === "GET" && (dm = url.pathname.match(/^\/api\/driver\/([a-f0-9]{24})\.mp4$/))) return serveMp4(req, res, path.join(SHARE_DIR, dm[1] + ".mp4"));

    // ---- New look: same influencer, different outfit and/or makeup (used as the first frame of pose clips) ----
    if (req.method === "POST" && url.pathname === "/api/lookframe") {
      if (!KEY) return send(res, 500, { error: "OPENROUTER_API_KEY missing." });
      const b = await readBody(req);
      const f = /^[\w-]+$/.test(b.influencer_id || "") && imgFile(b.influencer_id);
      if (!f) return send(res, 400, { error: "That persona has no saved picture." });
      const outfit = String(b.outfit || "").trim().slice(0, 300), makeup = String(b.makeup || "").trim().slice(0, 300);
      const outfitImg = typeof b.outfit_image === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(b.outfit_image) ? b.outfit_image : null;
      if (!outfit && !makeup && !outfitImg) return send(res, 400, { error: "Choose an outfit or makeup first." });
      const FRAME_MODELS = ["google/gemini-3.1-flash-image", "openai/gpt-image-2", "bytedance-seed/seedream-5-0-lite"];
      const model = FRAME_MODELS.includes(b.model) ? b.model : FRAME_MODELS[0];
      const person = `data:image/${path.extname(f).slice(1).replace("jpg", "jpeg")};base64,` + fs.readFileSync(f).toString("base64");
      const prompt = "Edit image 1. Keep exactly the same person: identical face, facial features, hair, skin tone, body proportions, pose, framing and the same background. " +
        (outfitImg ? "Image 2 shows an outfit. Dress the person from image 1 in exactly that outfit (same garments, colors, patterns, fit and accessories as image 2); do not copy the face, body or background of image 2. Change ONLY their clothing. " : outfit ? `Change ONLY their clothing to: ${outfit}. ` : "Keep the clothing exactly the same. ") +
        (makeup ? `Change ONLY their makeup to: ${makeup}. ` : "Keep the makeup exactly the same. ") +
        "Realistic vertical 9:16 smartphone selfie photo, natural skin texture, no beauty filter, nothing else changed." +
        "\n\n" + house.RECONSTRUCTION + "\n\n" + house.PHOTO_REALISM + "\n\n" + house.KEEP_MEDIUM;
      const asked = { model, prompt, n: 1, aspect_ratio: "9:16", input_references: [{ type: "image_url", image_url: { url: person } }, ...(outfitImg ? [{ type: "image_url", image_url: { url: outfitImg } }] : [])] }, t0 = Date.now();
      try {
        const r = await orFetch(`${API}/images`, { method: "POST", headers: orHeaders(), body: JSON.stringify(asked) }, { safe: false });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) { intelStill("New look", asked, { status: "failed", error: j.error?.message || String(r.status), latencyMs: Date.now() - t0 }); return send(res, r.status, { error: j.error?.message || "Look change failed (" + r.status + ")" }); }
        const d = j.data?.[0];
        if (!d?.b64_json) { intelStill("New look", asked, { status: "failed", error: "The image model returned no picture.", cost: j.usage?.cost, latencyMs: Date.now() - t0 }); return send(res, 502, { error: "The image model returned no picture." }); }
        intelStill("New look", asked, { cost: j.usage?.cost, latencyMs: Date.now() - t0 });
        logSpend("Images", j.usage?.cost, model);
        return send(res, 200, { image: `data:${d.media_type || "image/png"};base64,${d.b64_json}`, cost: j.usage?.cost || 0 });
      } catch (e) { intelStill("New look", asked, { status: "failed", error: e.message, latencyMs: Date.now() - t0 }); return send(res, 502, { error: e.message }); }
    }

    // ---- how big is the product? asked before a UGC prompt is written, so a car is never "unboxed" ----
    if (req.method === "POST" && url.pathname === "/api/productsize") {
      if (!KEY) return send(res, 500, { error: "OPENROUTER_API_KEY missing." });
      const b = await readBody(req);
      if (typeof b.product !== "string" || !/^data:image\/(jpeg|png|webp);base64,/.test(b.product)) return send(res, 400, { error: "Add the product photo first." });
      return send(res, 200, { size: (await lookSize(b.product)).size });
    }

    // ---- UGC product pictures: design a product from words, or show a real product photo from another side ----
    if (req.method === "POST" && url.pathname === "/api/product-image") {
      if (!KEY) return send(res, 500, { error: "OPENROUTER_API_KEY missing." });
      const b = await readBody(req, 12e6);
      const prompt = String(b.prompt || "").trim().slice(0, 1500);
      if (!prompt) return send(res, 400, { error: "Say what the product is." });
      const refs = (Array.isArray(b.refs) ? b.refs : []).filter((a) => typeof a === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(a) && a.length < 8e6).slice(0, 3);
      const model = "google/gemini-3.1-flash-image";
      const asked = { model, prompt, n: 1, aspect_ratio: b.aspect === "9:16" ? "9:16" : "3:4", ...(refs.length ? { input_references: refs.map((u) => ({ type: "image_url", image_url: { url: u } })) } : {}) }, t0 = Date.now();
      try {
        const r = await orFetch(`${API}/images`, { method: "POST", headers: orHeaders(), body: JSON.stringify(asked) }, { safe: false });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) { intelStill("UGC product picture", asked, { status: "failed", error: j.error?.message || String(r.status), latencyMs: Date.now() - t0 }); return send(res, r.status, { error: j.error?.message || "Picture failed (" + r.status + ")" }); }
        const d = j.data?.[0];
        if (!d?.b64_json) { intelStill("UGC product picture", asked, { status: "failed", error: "The image model returned no picture.", cost: j.usage?.cost, latencyMs: Date.now() - t0 }); return send(res, 502, { error: "The image model returned no picture." }); }
        intelStill("UGC product picture", asked, { cost: j.usage?.cost, latencyMs: Date.now() - t0 });
        logSpend("Images", j.usage?.cost, model);
        return send(res, 200, { image: `data:${d.media_type || "image/png"};base64,${d.b64_json}`, cost: Number(j.usage?.cost) || 0 });
      } catch (e) { intelStill("UGC product picture", asked, { status: "failed", error: e.message, latencyMs: Date.now() - t0 }); return send(res, 502, { error: e.message }); }
    }
    // ---- fill the product form for the user: from the photo, from a few words, or both ----
    if (req.method === "POST" && url.pathname === "/api/product-autofill") {
      if (!KEY) return send(res, 500, { error: "OPENROUTER_API_KEY missing." });
      const b = await readBody(req, 12e6);
      const img = typeof b.image === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(b.image) && b.image.length < 8e6 ? b.image : null;
      const idea = String(b.idea || "").trim().slice(0, 600);
      if (!img && !idea) return send(res, 400, { error: "Add a photo or a few words first." });
      const ask = 'Fill in a product listing for a UGC video ad. ' + (idea ? 'The seller says: "' + idea + '". ' : "") + (img ? "Look at the product photo. " : "") + 'Answer with JSON only: {"name":"a short product name, at most 6 words","description":"one or two plain sentences: what it is, what it looks like and what it does, using only what you can see or were told, no invented claims, numbers or ingredients","category":"one or two words"}';
      try {
        const r = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(), body: JSON.stringify({ model: img ? (process.env.DESCRIBE_MODEL || "nvidia/nemotron-3.5-super-vl") : textModel(), max_tokens: 600, reasoning: { enabled: false }, response_format: { type: "json_object" },
          messages: [{ role: "user", content: img ? [{ type: "text", text: ask }, { type: "image_url", image_url: { url: img } }] : ask }] }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) return send(res, r.status, { error: j.error?.message || "Could not fill it in (" + r.status + ")" });
        logSpend("UGC", j.usage?.cost, "product autofill");
        let o = {}; try { o = JSON.parse(String(j.choices?.[0]?.message?.content || "").match(/\{[\s\S]*\}/)[0]); } catch {}
        const clean = (v, n) => String(v || "").replace(/\s+/g, " ").trim().slice(0, n);
        if (!clean(o.name, 80)) return send(res, 502, { error: "Could not read the picture, try another." });
        return send(res, 200, { name: clean(o.name, 80), description: clean(o.description, 500), category: clean(o.category, 40), cost: Number(j.usage?.cost) || 0 });
      } catch (e) { return send(res, 502, { error: e.message }); }
    }

    // ---- UGC start frame: saved influencer + uploaded product photo -> one image of them holding it ----
    if (req.method === "POST" && url.pathname === "/api/startframe") {
      if (!KEY) return send(res, 500, { error: "OPENROUTER_API_KEY missing." });
      const b = await readBody(req);
      const f = /^[\w-]+$/.test(b.influencer_id || "") && imgFile(b.influencer_id);
      if (!f) return send(res, 400, { error: "That persona has no saved picture." });
      if (typeof b.product !== "string" || !/^data:image\/(jpeg|png|webp);base64,/.test(b.product)) return send(res, 400, { error: "Add the product photo first." });
      const FRAME_MODELS = ["google/gemini-3.1-flash-image", "openai/gpt-image-2", "bytedance-seed/seedream-5-0-lite"];
      const model = FRAME_MODELS.includes(b.model) ? b.model : FRAME_MODELS[0];
      const mime = "image/" + path.extname(f).slice(1).replace("jpg", "jpeg");
      const person = `data:${mime};base64,` + fs.readFileSync(f).toString("base64");
      // the same person from other angles (her side profile and a turned face, when made and not rejected): the picture keeps her nose, jaw and hair right from any angle
      const turned = ["profile", "right", "left", "side"].map((v) => okViewFile(b.influencer_id, v)).filter(Boolean).slice(0, 2)
        .map((x) => ({ type: "image_url", image_url: { url: `data:image/${path.extname(x).slice(1).replace("jpg", "jpeg")};base64,` + fs.readFileSync(x).toString("base64") } }));
      const TURNED = turned.length ? "\n\nTHE SAME PERSON FROM OTHER ANGLES: the " + (turned.length > 1 ? turned.length + " pictures of a person" : "picture of a person") + " after the product pictures show the person in image 1 from the side or turned. Use them only to keep the face, nose, jaw, hair and body identical from whatever angle this picture shows; take the pose, place and clothes from this request." : "";
      // how big is it really? the user's choice, or a vision model's look at the product photo
      // the real size in cm always reaches the picture (a lipstick saved as "in one hand" was drawn as long as the hand): the product's own
      // cm when known, else the vision model's look, measured once and sent back to be kept on the product; a chosen place still wins
      const given = b.size_cm && Number(b.size_cm.height) > 0 && Number(b.size_cm.height) < 1000 ? { height: Math.round(+b.size_cm.height * 10) / 10, ...(Number(b.size_cm.width) > 0 ? { width: Math.round(+b.size_cm.width * 10) / 10 } : {}) } : null;
      let size = null, sizeCost = 0;
      if (given && productSize.PLACES[b.place]) size = { place: b.place, ...given };
      else {
        const seen = await lookSize(b.product);
        sizeCost = seen.cost;
        size = seen.size ? { ...seen.size, ...(productSize.PLACES[b.place] ? { place: b.place } : {}), ...(given || {}) } : productSize.PLACES[b.place] ? { place: b.place, ...(given || {}) } : null;
        if (!size) return send(res, 502, { error: "Couldn't work out the product's size. Choose it under Product size and try again." });
      }
      const big = productSize.LARGE.includes(size.place);
      const angles = (Array.isArray(b.angles) ? b.angles : []).filter((a) => typeof a === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(a)).slice(0, 2);
      // a scene picture (one shot of a product ad): the same person in that shot's place and moment, using the product, or without it (bare) for a hook before the reveal
      const scene = typeof b.scene === "string" ? b.scene.replace(/\s+/g, " ").trim().slice(0, 400) : "";
      if (scene) {
        const bare = b.bare === true, faceless = b.faceless === true;
        let sp = (bare ? "Image 1 shows a person. Create one realistic vertical 9:16 smartphone photo of exactly the same person as image 1 (identical face, hair, skin tone and outfit) in this moment: " + scene + ". The product is NOT in this picture.\n"
          : (angles.length ? "Images 2 onwards are all the SAME single product seen from different angles: use them to get it right and show only one of it. " : "") +
            "Image 1 shows a person. Image 2 is the real product being advertised. Create one realistic vertical 9:16 smartphone photo, like a frame from a real creator's video, of exactly the same person as image 1 (identical face, hair, skin tone and outfit) in this moment: " + scene + ".\n" +
            productSize.sizeLines(size) + "\n" +
            "PRODUCT FIDELITY (the most important requirement): the product is the exact same physical item as in image 2: exact silhouette, proportions, material, colours, finish, logo and artwork. Copy every word on the label letter for letter in the same font, size and position. Never redesign, restyle, simplify, translate or invent a label, and never swap it for a similar product. The label side is turned towards the camera wherever the moment allows, sharp and readable.\n") +
          "No other brand anywhere in the picture: no logos, no rival products, no computer, phone or app screen interface (no Windows dialogs or error boxes); any other device or screen is plain, unbranded and turned so its screen is not readable. " +
          (faceless ? "HANDS ONLY: only the hands and the body below the shoulders of the person in image 1 are in the picture (the same skin tone, nails, rings and bangles, and the sleeves of the same outfit); the face is never in the frame. A close, calm, shallow-focus shot, like a premium product video. "
            : "FACE: the person's face is turned towards the camera, straight on or three-quarter at most, fully visible and sharp, so they are clearly the person in image 1. Never in side profile, never from behind, never hidden by hands, hair or the product; if the moment has them looking at something, they glance at it with the face still towards the camera. ") +
          "ONE single natural photograph: never a collage, split screen, double exposure, frame inside the frame, or the product photo pasted onto the scene. " +
          "A real lived-in place that fits the moment, natural light of that place and time, candid and mid-action (not posing), natural skin texture, no beauty filter, no glam makeup, no text, captions or watermarks, no extra people unless the moment needs them. " +
          "\n\n" + house.RECONSTRUCTION + "\n\n" + house.PHOTO_REALISM + "\n\n" + house.KEEP_MEDIUM;
        const room = typeof b.room === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(b.room) && b.room.length < 8e6 ? b.room : null; // the ad's first scene: every later picture is in that same room
        const refs = [{ type: "image_url", image_url: { url: person } }, ...(bare ? [] : [{ type: "image_url", image_url: { url: b.product } }, ...angles.map((url) => ({ type: "image_url", image_url: { url } }))]), ...turned, ...(room ? [{ type: "image_url", image_url: { url: room } }] : [])];
        if (turned.length) sp = sp + TURNED.replace("after the product pictures", bare ? "after image 1" : "after the product pictures");
        if (room) sp = sp + "\n\nTHE ROOM: the LAST image shows the room this ad is filmed in. Use exactly that room: the same walls, window, furniture, surface, objects and light, seen from a fitting angle. Never a different room.";
        b.__scene = { prompt: sp, refs };
      }
      const prompt = (angles.length ? "Images 2 onwards are all the SAME single product seen from different angles: use them to get it right and show only one of it. " : "") + "Image 1 shows a person. Image 2 is the real product being advertised. Create one realistic vertical 9:16 " + (big ? "smartphone photo, taken by a friend a few steps back," : "smartphone selfie photo") + " of exactly the same person as image 1 (identical face, hair, skin tone and outfit) presenting the product from image 2.\n" +
        productSize.sizeLines(size) + "\n" +
        "PRODUCT FIDELITY (the most important requirement): the product is the exact same physical item as in image 2, as if cut out of that photo and placed " + (big ? "beside the person" : "in the person's hand") + ". Keep its exact silhouette, proportions, cap, material, colours, finish, logo and artwork. Copy every word on the label letter for letter in the same font, size and position. " +
        "Never redesign, restyle, simplify, translate or invent a label, and never swap it for a similar product. Do not add or remove any part, box or sticker.\n" +
        "FRAMING: the product is upright, its front facing the lens straight on, in sharp focus and evenly lit, clearly visible and not covered by hands.\n" +
        (size.place === "vehicle" ? "Natural outdoor daylight," : "Natural window light, casual home setting,") + " natural skin," + " natural skin texture, no beauty filter, relaxed friendly expression, mouth closed or just about to speak, eyes on the camera, no glam makeup, no other props or objects in the frame besides the product. " + String(b.extra || "").slice(0, 300) +
        "\n\n" + house.RECONSTRUCTION + "\n\n" + house.PHOTO_REALISM + "\n\n" + house.KEEP_MEDIUM;
      const asked = b.__scene ? { model, prompt: b.__scene.prompt, n: 1, aspect_ratio: "9:16", input_references: b.__scene.refs } : { model, prompt: prompt + TURNED, n: 1, aspect_ratio: "9:16", input_references: [{ type: "image_url", image_url: { url: person } }, { type: "image_url", image_url: { url: b.product } }, ...angles.map((url) => ({ type: "image_url", image_url: { url } })), ...turned] }, t0 = Date.now();
      try {
        const r = await orFetch(`${API}/images`, { method: "POST", headers: orHeaders(), body: JSON.stringify(asked) }, { safe: false });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) { intelStill("UGC start frame", asked, { status: "failed", error: j.error?.message || String(r.status), latencyMs: Date.now() - t0 }); return send(res, r.status, { error: j.error?.message || "Start frame failed (" + r.status + ")" }); }
        const d = j.data?.[0];
        if (!d?.b64_json) { intelStill("UGC start frame", asked, { status: "failed", error: "The image model returned no picture.", cost: j.usage?.cost, latencyMs: Date.now() - t0 }); return send(res, 502, { error: "The image model returned no picture." }); }
        intelStill(b.__scene ? "UGC scene picture" : "UGC start frame", asked, { cost: j.usage?.cost, latencyMs: Date.now() - t0 });
        logSpend("Images", j.usage?.cost, model);
        return send(res, 200, { image: `data:${d.media_type || "image/png"};base64,${d.b64_json}`, cost: (Number(j.usage?.cost) || 0) + sizeCost, size });
      } catch (e) { intelStill("UGC start frame", asked, { status: "failed", error: e.message, latencyMs: Date.now() - t0 }); return send(res, 502, { error: e.message }); }
    }

    // ---- Write a text description of an influencer from their picture (used by text-only edit models) ----
    if (req.method === "POST" && url.pathname === "/api/describe") {
      if (!KEY) return send(res, 500, { error: "OPENROUTER_API_KEY missing." });
      const b = await readBody(req);
      let img = typeof b.image === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(b.image) ? b.image : null;
      if (!img && /^[\w-]+$/.test(b.influencer_id || "")) {
        const f = imgFile(b.influencer_id);
        if (f) img = `data:image/${path.extname(f).slice(1).replace("jpg", "jpeg")};base64,` + fs.readFileSync(f).toString("base64");
      }
      if (!img) return send(res, 400, { error: "That persona has no picture to describe." });
      const prompt = DESCRIBE_PROMPT;
      const r = await orFetch(`${API}/chat/completions`, {
        method: "POST", headers: orHeaders(),
        body: JSON.stringify({ model: process.env.DESCRIBE_MODEL || "nvidia/nemotron-3.5-super-vl", max_tokens: 600, reasoning: { enabled: false },
          messages: [{ role: "user", content: [{ type: "text", text: prompt }, { type: "image_url", image_url: { url: img } }] }] }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return send(res, r.status, { error: j.error?.message || "Describe failed" });
      logSpend("Personas", j.usage?.cost, "describe");
      const text = j.choices?.[0]?.message?.content?.trim();
      return text ? send(res, 200, { description: text }) : send(res, 502, { error: "The model returned no description. Try again." });
    }

    // ---- Generate candidate pictures for an AI influencer from a description ----
    if (req.method === "POST" && url.pathname === "/api/portraits") {
      if (!KEY) return send(res, 500, { error: "OPENROUTER_API_KEY missing." });
      const b = await readBody(req);
      // ref: your own photo; the new pictures keep that person's look and turn it into a clean influencer portrait
      const ref = typeof b.ref === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(b.ref) && b.ref.length < 8e6 ? b.ref : null;
      const desc = String(b.desc || "").trim().slice(0, 1200) || (ref ? "the person in the reference photo" : "");
      if (!desc) return send(res, 400, { error: "Write a description first." });
      const IMAGE_MODELS = ["qwen/qwen-image-3", "x-ai/grok-imagine-image-2.0", "bytedance-seed/seedream-5-0-lite", "google/gemini-3.1-flash-image"];
      const model = IMAGE_MODELS.includes(b.model) ? b.model : IMAGE_MODELS[0];
      const lead = { photo: "Candid, unedited straight-out-of-camera front-phone portrait photo of ", studio: "Professional studio portrait photograph, 85mm lens, soft key light from the side with a subtle rim light, sharp eyes, of ", cartoon3d: "High-quality 3D animated character render in a Pixar-like style of ", anime: "Anime style illustration portrait of ", stylized: "Semi-realistic digital painting portrait, clearly an illustration and not a photograph, of ",
        glam: "Glamorous beauty-campaign portrait photograph, flawless polished make-up, glossy retouched skin, soft beauty-dish lighting, of ",
        cinematic: "Cinematic film still shot on 35mm anamorphic, moody teal-and-amber colour grade, shallow depth of field, soft film grain, of ",
        editorial: "High-fashion magazine editorial photograph, styled outfit, confident pose, crisp studio strobe lighting, of ",
        clay: "Handmade stop-motion claymation figure, visible fingerprints in the plasticine, miniature set lighting, of ",
        comic: "Bold comic-book illustration, thick ink outlines, halftone shading, flat vivid colours, of ",
        neon: "Cyberpunk digital illustration lit by pink and cyan neon signs, glowing rim light, rainy night city behind, of " }[b.style] || "Realistic smartphone selfie portrait photo of ";
      // Realistic (photo): the master photo is a frame from a real phone video, so the clips made from it look like phone videos too (creator prompt library)
      const phoneFrame = "A frame from a real phone video, front camera, phone propped at chest height, framed mid-chest up and slightly off-centre. Looking into the lens, relaxed neutral expression, mouth closed. Plain everyday clothes. A normal lived-in room in the morning, window light from one side, a few everyday objects in the background, everything in focus, no background blur. Uneven natural skin tone, visible pores and fine peach fuzz, slight natural asymmetry, a few flyaway hairs. Phone-camera look: mild compression, auto exposure, flat everyday colours. No beauty filter, no studio light, no text, no logos";
      const prompt = `${lead}${desc}. ${(b.style || "photo") === "photo" ? phoneFrame : "Head and shoulders, looking at the camera, front-facing, relaxed expression with a slight smile, soft natural light, clean simple background"}. Vertical 9:16 framing.` + ((b.style || "photo") === "photo" ? "\n\n" + house.PHOTO_REALISM : "");
      // from your photo: a NEW character in the chosen style that keeps your look (video models refuse real people's photos)
      const REF_STYLE = {
        // real = true to the photo: the same face, nothing beautified (it used to idealise the face; the polished look is now "glam")
        real: "a true-to-life photograph of THE SAME person as in the photo: keep their exact face, facial structure, nose, eyes, lips, jawline, skin tone, skin texture with pores, freckles, moles, blemishes and wrinkles, natural asymmetry, hairline, body shape and age exactly as they are. Do NOT beautify, retouch, slim, smooth the skin, enlarge the eyes, whiten the teeth, add make-up or make them look younger or more attractive. No beauty filter, no plastic AI look. A normal candid phone-camera photo in natural daylight",
        glam: "a glamorous, polished photorealistic AI persona inspired by the photo: same hair colour and style, skin tone, eye colour, age range and overall look, but an idealised, beautified face with flawless make-up and smooth retouched skin, soft flattering beauty lighting",
        cinematic: "a photorealistic cinematic film still of the person in the photo: the same face, hair, skin tone and age, shot on 35mm anamorphic with a moody teal-and-amber colour grade, shallow depth of field and soft film grain, not retouched",
        editorial: "a high-fashion magazine editorial photograph of the person in the photo: the same face, hair, skin tone and age, a styled fashionable outfit in the colours of their clothes, confident pose, crisp studio strobe lighting",
        clay: "a handmade stop-motion claymation figure: plasticine textures with faint fingerprints, rounded simplified features, miniature set lighting, keeping the photo's hair colour and style, skin tone, eye colour, outfit colours and accessories",
        comic: "a bold comic-book character: thick ink outlines, halftone dot shading, flat vivid colours, keeping the photo's hair colour and style, skin tone, eye colour, outfit colours and accessories",
        neon: "a cyberpunk digital-illustration character lit by pink and cyan neon, glowing rim light, a blurred rainy neon city behind, keeping the photo's hair colour and style, skin tone, eye colour, outfit colours and accessories",
        pixar: "a high-end 3D animated feature-film character: stylised proportions, big expressive eyes, soft subsurface skin, rich detailed textures, keeping the photo's hair colour and style, skin tone, eye colour, outfit colours and accessories",
        disney: "a classic hand-drawn 2D animated fairy-tale character: clean expressive linework, big eyes, painterly backdrop, keeping the photo's hair colour and style, skin tone, eye colour, outfit colours and accessories",
        ghibli: "a soft hand-painted Japanese animated-film character: gentle watercolour shading, simple warm features, pastel painted background, keeping the photo's hair colour and style, skin tone, eye colour, outfit colours and accessories",
        anime: "a modern anime character: cel shading, crisp line art, expressive eyes, vivid colours, keeping the photo's hair colour and style, skin tone, eye colour, outfit colours and accessories",
      };
      const refStyle = REF_STYLE[b.style] || REF_STYLE.real;
      const style = b.style || "real", PHOTO_STYLES = ["real", "glam", "cinematic", "editorial"];
      const redraw = !PHOTO_STYLES.includes(style)
        ? "Completely redraw the character from scratch as a fully stylised illustration with simplified, cartoon proportions: it must NOT look like a filtered or traced photo. Use a new pose and a new plain background; do not keep the photo's framing. "
        : style === "real"
          ? "The same person in a new photo: a new pose, new framing and a new clean background, but the face and body exactly as in the reference. "
          : "Do not copy the photo: a new pose, new framing and a new clean background. ";
      // Realistic: the full identity-preservation prompt (the same person, nothing beautified); the other looks restyle the person
      const refPrompt = style === "real" ? realisticPrompt(String(b.desc || "").trim() ? desc : "") + "\n\n" + PHOTO_MASTER
        : `Image 1 is a reference photo of a person, used only for their look. Create ${refStyle}. ${redraw}${String(b.desc || "").trim() ? "Extra details: " + desc + ". " : ""}` +
        "Made to be animated by an AI video model: one person only, head and shoulders, front-facing and looking straight into the camera, eyes open, both hands relaxed and out of frame or clearly visible, neutral friendly expression with a slight smile, even soft lighting, plain uncluttered background, sharp focus, no text, logos or watermark. Vertical 9:16 framing.";
      const n = Math.max(1, Math.min(4, Number(b.count) || 4));
      // an invented person (from a description) is good-looking; a real person's photo keeps its own face
      const textPrompt = prompt + " " + APPEAL + ((b.style || "photo") === "photo" ? "\n\n" + PHOTO_MASTER : "");
      const call = async (k) => {
        const asked = { model, prompt: ref ? refPrompt : textPrompt, n: k, aspect_ratio: "9:16", ...(ref ? { input_references: [{ type: "image_url", image_url: { url: ref } }] } : {}) };
        const t0 = Date.now(), r = await orFetch(`${API}/images`, { method: "POST", headers: orHeaders(), body: JSON.stringify(asked) }, { safe: false });
        const j = await r.json().catch(() => ({}));
        const made = { style: b.style || null, fromPhoto: !!ref };
        if (!r.ok) { intelStill("Persona pictures", asked, { status: "failed", error: j.error?.message || String(r.status), latencyMs: Date.now() - t0, settings: made }); throw new Error(j.error?.message || "Image generation failed (" + r.status + ")"); }
        const got = (j.data || []).filter(picOf).length;
        intelStill("Persona pictures", asked, { ...(got ? {} : { status: "failed", error: "No picture came back." }), cost: j.usage?.cost, latencyMs: Date.now() - t0, settings: { ...made, picturesMade: got } });
        return j;
      };
      // a picture comes back as base64 data or as a link: both work; anything else is skipped rather than shown broken
      const picOf = (d) => d?.b64_json ? `data:${d.media_type || "image/png"};base64,${d.b64_json}` : /^https?:\/\//.test(d?.url || "") ? d.url : null;
      // Made in the background: four pictures can take over a minute, and a request held open that long is dropped between
      // Cloudflare and Railway (the page then got an HTML error page, "not valid JSON"). The page polls GET /api/portraits/<job>.
      const job = crypto.randomBytes(8).toString("hex");
      const task = { running: true, started: Date.now() };
      portraitJobs.set(job, task);
      setTimeout(() => portraitJobs.delete(job), 15 * 60000); // results are kept for 15 minutes at most
      (async () => {
        let parts;
        try { parts = [await call(n)]; } catch (e) { if (n === 1) throw e; parts = (await Promise.allSettled(Array.from({ length: n }, () => call(1)))).map((x) => x.status === "fulfilled" ? x.value : { error: x.reason }); }
        const images = parts.flatMap((j) => (j.data || []).map(picOf).filter(Boolean));
        const cost = parts.reduce((a, j) => a + (j.usage?.cost || 0), 0);
        if (cost) logSpend("Personas", cost, model);
        if (!images.length) {
          const why = parts.map((j) => j.error?.message || j.error).find(Boolean);
          throw new Error(why ? "No picture came back: " + String(why).slice(0, 200) : "The model sent no picture back (it may have refused this photo). Try another look or picture model.");
        }
        Object.assign(task, { running: false, images, cost });
      })().catch((e) => Object.assign(task, { running: false, error: String(e.message || e).slice(0, 300) }));
      return send(res, 202, { job });
    }
    let pj;
    if (req.method === "GET" && (pj = url.pathname.match(/^\/api\/portraits\/([0-9a-f]{16})$/))) {
      const t = portraitJobs.get(pj[1]);
      if (!t) return send(res, 404, { error: "These pictures are no longer available (the server restarted or they expired). Press the button again." });
      if (t.running) return send(res, 200, { running: true });
      portraitJobs.delete(pj[1]); // handed over once
      return send(res, 200, t.error ? { error: t.error } : { images: t.images, cost: t.cost });
    }

    // ---- Scripts: a chat with a story writer (genres and craft in lib/script-writer.js) ----
    // what the Agent is doing right now (the chat page asks every second while it waits for the answer)
    if (req.method === "GET" && url.pathname === "/api/scripts/progress") {
      const p = scriptProgress.get(String(url.searchParams.get("id") || "").slice(0, 40));
      return send(res, 200, { known: !!p, events: p ? p.events : [], ...(p && p.say ? { say: p.say } : {}), ...(p && p.result ? { done: p.result } : {}) }), true;
    }
    if (req.method === "POST" && url.pathname === "/api/scripts") {
      if (!KEY) return send(res, 500, { error: "OPENROUTER_API_KEY missing." });
      const b = await readBody(req, 12e6); // text is cut to 9,000 characters a message; a few small picture frames are the only big part
      const msgs = (Array.isArray(b.messages) ? b.messages : []).filter((m) => m && ["user", "assistant"].includes(m.role) && typeof m.content === "string")
        .slice(-16).map((m) => ({ role: m.role, content: m.content.slice(0, 9000) }));
      if (!msgs.length || msgs[msgs.length - 1].role !== "user") return send(res, 400, { error: "Write a message first." });
      // the owner correcting Core is a mistake to learn from, kept with what Core had said
      if (!space.isGuest() && msgs.length > 1 && msgs[msgs.length - 2].role === "assistant" && learning.isCorrection(msgs[msgs.length - 1].content))
        learnSafe({ agent: "core", task: "chat", ok: false, what: "The owner corrected Nova: " + msgs[msgs.length - 1].content, text: msgs[msgs.length - 2].content, by: "owner" });
      // asking Nova to change what she just made ("make it shorter", "closer shots") is a taste signal; three of the same become a preference
      if (!space.isGuest() && msgs.length > 1 && msgs[msgs.length - 2].role === "assistant" && /\b(make it|make the|change|redo|again|too|more|less|instead|can you|please)\b/i.test(msgs[msgs.length - 1].content))
        try { coreLearn.noteChange(msgs[msgs.length - 1].content); } catch {}
      const quickVoice = b.voice === true && !voiceTurn.needsFull(msgs[msgs.length - 1].content, msgs.length > 1 ? msgs[msgs.length - 2].content : ""); // no lesson lookup: she starts sooner
      const learnt = space.isGuest() || quickVoice ? "" : await learning.briefFor({ agent: "core", task: "chat", text: msgs[msgs.length - 1].content }).catch(() => "");
      // a length asked for in the message ("15 sec") wins over the page's Length choice
      const asked = scriptKit.askedSecs(msgs[msgs.length - 1].content);
      const secs = asked || (Number(b.length) ? scriptKit.clampSecs(Number(b.length)) : 60);
      const model = settings.get().directorModel || "google/gemini-3.5-flash";
      const sys = scriptWriter.systemPrompt({ genre: b.genre, format: b.format, secs }) +
        (hing.isHinglish(req) ? "\n" + hing.RULE + " The layout labels (TITLE, GENRE, HOOK, STORY, VISUALS, ENDING, TITLE IDEAS) and the [0-5 s] times stay exactly as shown." : "");
      // web search is a tool the agent may call (a few cents each), offered only when the page's Search is on
      const webOn = b.web === true && !space.isGuest();
      const webSearch = async (query) => {
        if (!query) return { error: "Say what to search for." };
        const wr = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(), signal: AbortSignal.timeout(45000),
          body: JSON.stringify({ model, max_tokens: 700, temperature: 0.2, reasoning: { effort: "low" }, plugins: [{ id: "web", max_results: 4 }],
            messages: [{ role: "system", content: "Answer from the web results in under 160 words. Give concrete facts only and say if the results disagree or are thin." }, { role: "user", content: query }] }) });
        const wj = await wr.json().catch(() => ({}));
        if (!wr.ok) return { error: String(wj.error?.message || "The web search failed.").slice(0, 160) };
        logSpend("Agent web search", wj.usage?.cost, model);
        const m = wj.choices?.[0]?.message || {}, srcs = (m.annotations || []).map((x) => x.url_citation).filter(Boolean).slice(0, 5);
        return { answer: cleanScript(m.content).slice(0, 1400), sources: srcs.map((x) => ({ title: String(x.title || "").slice(0, 90), url: String(x.url || "").slice(0, 160) })), count: srcs.length };
      };
      // product picks: one web search names real products and their pages, then each page is read for its own photo. Offered to
      // the owner whether or not Search is on: a recommendation can't be made without looking (a few cents, logged as spend)
      const productSearch = space.isGuest() ? null : require("./lib/product-picks").createProductSearch({
        peek: (u) => require("./lib/ad-maker").peek(u),
        ask: async (need, n, sys) => {
          const pr = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(), signal: AbortSignal.timeout(45000),
            body: JSON.stringify({ model, max_tokens: 2000, temperature: 0.2, reasoning: { effort: "low" }, response_format: { type: "json_object" }, plugins: [{ id: "web", max_results: 8 }],
              messages: [{ role: "system", content: sys }, { role: "user", content: need }] }) });
          const pj = await pr.json().catch(() => ({}));
          if (!pr.ok) return { error: String(pj.error?.message || "The product search failed.") };
          logSpend("Nova product picks", pj.usage?.cost, model);
          return { text: String(pj.choices?.[0]?.message?.content || "") };
        } });
      // pictures and video frames the owner attached (the page sends small JPEGs): they go to the model with the last message
      const media = (Array.isArray(b.attachments) ? b.attachments : []).slice(0, 4).map((a) => ({
        kind: a && a.kind === "video" ? "video" : "image", name: String((a && a.name) || "file").slice(0, 80), seconds: Number(a && a.seconds) || null, width: Number(a && a.width) || null, height: Number(a && a.height) || null, mb: Number(a && a.mb) || null,
        frames: (Array.isArray(a && a.frames) ? a.frames : []).filter((f) => typeof f === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(f) && f.length < 700000).slice(0, 6),
      })).filter((a) => a.frames.length);
      const withMedia = (messages) => {
        if (!media.length) return messages;
        const out = messages.slice(), i = out.map((m) => m.role).lastIndexOf("user"); if (i < 0) return messages;
        const parts = [{ type: "text", text: typeof out[i].content === "string" ? out[i].content : "" }];
        let n = 0; for (const a of media) {
          parts.push({ type: "text", text: a.kind === "video" ? `[Attached VIDEO "${a.name}"${a.seconds ? `, ${a.seconds} s` : ""}${a.width ? `, ${a.width}x${a.height}` : ""}${a.mb ? `, ${a.mb} MB` : ""}. The next ${a.frames.length} picture(s) are frames of it in time order.]` : `[Attached PICTURE "${a.name}"${a.width ? `, ${a.width}x${a.height}` : ""}.]` });
          for (const f of a.frames) { parts.push({ type: "image_url", image_url: { url: f } }); n++; }
        }
        out[i] = { ...out[i], content: parts }; return out;
      };
      // what the page knows: the options on screen and what was attached, so the agent answers for this story
      const ctxLine = `PAGE CONTEXT: genre ${b.genre && b.genre !== "mix" ? b.genre : "not fixed (mix)"}; length ${secs} seconds${asked ? " (asked in the message)" : ""}; format ${b.format || "narrated story"}; web search ${webOn ? "ON (web_search is available)" : "OFF"}; ` +
        (media.length ? "attached: " + media.map((a) => (a.kind === "video" ? "a video" : "a picture") + ` "${a.name}"`).join(", ") : "nothing attached") + ".";
      // price a story film the way the Director does, and the cheaper ways to make it (free: no AI call)
      const estimateFilm = async ({ seconds, scenes, aspect }) => {
        const secs = Math.max(6, Math.min(300, Math.round(seconds))), n = Math.max(2, Math.min(40, scenes || Math.round(secs / 5))), per = secs / n;
        const catalog = Object.fromEntries(Object.entries(await liveModels()).map(([id, m]) => [id, m]));
        const reqBase = { page: "story", aspect: aspect || "9:16", scenes: Array.from({ length: n }, (_, i) => ({ title: "Scene " + (i + 1), prompt: "", seconds: per, key: i === 0 || i === n - 1 })) };
        const cands = director.candidates(catalog, reqBase, (m) => m.live !== false);
        if (!cands.length) return { error: "No video model is available for that shape." };
        const cr = (usd) => money.credits(usd);
        // priced the way the Story page plans a film: the standard 100-credit film, then bigger budgets (lib/director.js)
        const price = ({ budget, film, cut = 1 }) => {
          const req2 = { ...reqBase, resolution: film ? "480p" : "720p", ...(budget ? { budget } : {}), ...(film ? { film: { length: Math.round(secs * cut) } } : {}), scenes: reqBase.scenes.slice(0, Math.max(1, Math.round(n * cut))).map((s) => ({ ...s })) };
          const plan = director.rulesStory(req2, cands);
          const policy = budget ? director.filmDefault(plan, catalog, cands, req2) || director.seedanceFirst(plan, catalog, cands, req2) : null;
          if (!policy && budget) director.fitStory(plan, catalog, cands, req2);
          const c = director.costStory(plan, catalog, req2);
          const names = [...new Set(plan.scenes.map((s) => (catalog[s.model] || {}).name).filter(Boolean))].slice(0, 3).join(", ");
          return { credits: cr(c.total), models: names, scenes: plan.scenes.length, video_seconds: Math.round(plan.scenes.reduce((t, s) => t + (s.duration || 0), 0)), resolution: plan.resolution };
        };
        const opts = [
          { name: `The standard film (what Story makes by default, about ${money.credits(1)} credits)`, ...price({ budget: 1, film: true }) },
          { name: "Shorter cut, about 70% of the scenes", ...price({ budget: 1, film: true, cut: 0.7 }) },
          { name: `A bigger budget of about ${money.credits(2.5)} credits (Seedance where people speak)`, ...price({ budget: 2.5 }) },
          { name: `A budget of about ${money.credits(5)} credits (better models on the key scenes)`, ...price({ budget: 5 }) },
          { name: "The director's own pick with no budget (very good models where they show)", ...price({}) },
        ];
        const top = Math.max(...opts.map((o) => o.credits));
        opts.forEach((o) => { o.saves_credits = Math.max(0, top - o.credits); });
        return { seconds: secs, scenes: n, aspect: reqBase.aspect, note: "Estimates from the live price table; the final plan is made on the Story page.", options: opts };
      };
      // six frames of a finished video go to the vision model for an honest edit review
      const visionReview = async (frames, facts) => {
        const r = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(), signal: AbortSignal.timeout(50000),
          body: JSON.stringify({ model, max_tokens: 700, temperature: 0.3, messages: [
            { role: "system", content: "You review a finished short video from six frames in time order plus its file facts. Be honest and specific, plain words, no markdown. Give: one line on what works, then at most 3 fixes (hook, faces or hands drifting, repeated shots, text or captions, pacing, look). Under 110 words." },
            { role: "user", content: [{ type: "text", text: "File facts: " + JSON.stringify(facts) }, ...frames.map((f) => ({ type: "image_url", image_url: { url: f } }))] }] }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(String(j.error?.message || "The review failed.").slice(0, 160));
        logSpend("Agent video review", j.usage?.cost, model);
        return cleanScript(j.choices?.[0]?.message?.content || "");
      };
      const visionWatch = async (frames, facts) => { // a video the owner shared from social media: what it is and why it works
        const r = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(), signal: AbortSignal.timeout(50000),
          body: JSON.stringify({ model, max_tokens: 600, temperature: 0.4, messages: [
            { role: "system", content: "You watch a short social media video from six frames in time order plus a few facts. Plain words, no markdown, no lists of more than 4 items. Say: what happens in it and the format (talking head, skit, tutorial, trend, product demo...); the hook in the first seconds; why it works or not (idea, pacing, face, emotion, text on screen); and whether a similar video made with an AI persona for a short-video channel is likely to do well, with the one thing that would make or break it. Do not name or guess who the real person in it is." },
            { role: "user", content: [{ type: "text", text: "Facts: " + JSON.stringify(facts) }, ...frames.map((f) => ({ type: "image_url", image_url: { url: f } }))] }] }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(String(j.error?.message || "Watching the video failed.").slice(0, 160));
        logSpend("Nova watched a shared video", j.usage?.cost, model);
        return cleanScript(j.choices?.[0]?.message?.content || "");
      };
      const extras = {}; // things the page shows beside the reply (the suggested music tracks)
      const web = {};
      let answer = (code, body) => send(res, code, body);
      try {
        // Agent mode: the writer may study what is going viral (saved posts, a live search, a transcript) before it writes.
        // Off when the page says agent:false, or when there is no trend data and no provider to get any.
        const st = trends.status(), useAgent = b.agent !== false; // always: credits, video checks, pictures and the web need no trend data
        let steps = [], first = true;
        const pid = /^[\w-]{6,40}$/.test(String(b.progressId || "")) ? String(b.progressId) : null, track = pid ? { events: [], at: Date.now() } : null;
        if (track) { scriptProgress.set(pid, track); setTimeout(() => scriptProgress.delete(pid), 10 * 60000).unref(); }
        // the owner's Core does its own work and can hand bigger jobs to a team of agents (lib/core-team.js); a guest keeps the one read-only writer
        const team = useAgent && !space.isGuest() && b.scheduled !== true; // a scheduled run is one agent, so every part of its task is answered
        const habits = space.isGuest() ? "" : [ownerHabits(), productMemoryLine(msgs[msgs.length - 1].content)].filter(Boolean).join("\n");
        const chatNow = typeof b.chatId === "string" ? b.chatId.slice(0, 40) : null;
        const earlier = space.isGuest() ? "" : [coreProjects.contextText(coreProjects.relevant(msgs[msgs.length - 1].content)), convMemory.contextText(convMemory.relevant(msgs[msgs.length - 1].content, { exclude: chatNow }))].filter(Boolean).join("\n");
        const known = (learnt ? learnt + "\n" : "") + ctxLine + (!space.isGuest() && agentNotes.approvedText() ? "\n" + agentNotes.approvedText() : "") + (!space.isGuest() ? "\n" + coreAuto.nowLine() + (() => { const m = novaMem.contextText(msgs[msgs.length - 1].content); return m ? "\n" + m : ""; })() + (habits ? "\n" + habits : "") + (earlier ? "\n" + earlier : "") : "");
        const hinglish = hing.isHinglish(req) ? "\n" + hing.RULE : "";
        const spoken = b.voice === true ? "\nThe owner is TALKING to you (voice) and will hear your reply read aloud: answer like you speak, in one to three short sentences, no lists, no markdown, no links. If they ask for a script or long text, write it in full as usual and start with one short spoken line about it. Treat a spoken request to post, publish, delete or spend as a request to show the card, never as their confirmation." + VOICE_MANNER : "";
        const cutLine = b.voice === true ? (typeof b.cut === "string" && b.cut.trim() ? "\nThey talked over you just now; the last thing they heard you say was: \"" + b.cut.trim().slice(-400).replace(/"/g, "'") + "\". Do not repeat or restart that. Answer what they just said, picking up from there (for example \"Oh, you already did that? Then...\")." : "") : ""; // changes every turn: kept out of the cached part
        // a quick spoken question takes the light path (lib/voice-turn.js): short voice rules, a few tools, at most two calls, no team.
        // Asking her to make, post, change or pay for something, or a yes to her offer, takes the full path as before.
        const lightVoice = b.voice === true && useAgent && !space.isGuest() && !media.length && !voiceTurn.needsFull(msgs[msgs.length - 1].content, msgs.length > 1 ? msgs[msgs.length - 2].content : "");
        const hist = b.voice === true ? voiceTurn.trimHistory(msgs) : msgs; // spoken: the last 6 messages, older long ones shortened
        // several agents can take longer than a proxy holds a request open, so the page may collect the answer by polling
        if (team && track && b.async === true) { send(res, 202, { pending: true }); answer = (code, body) => { track.result = { code, body }; }; }
        const deps = { novaMem: space.isGuest() ? null : novaMem, reports: space.isGuest() ? null : reports, projects: space.isGuest() ? null : coreProjects, chats: space.isGuest() ? null : convMemory, chatId: chatNow, learning: space.isGuest() ? null : learning, trends, history, intel, spend, notes: agentNotes, memory: space.isGuest() ? null : coreBrain, auto: space.isGuest() || b.scheduled === true ? null : coreAuto, tracker: agentTracker, plan: agentPlan, film: (words) => films.find(space.current(), words), guest: space.isGuest(), coreDb, social: coreSocial, clipcheck: require("./lib/clipcheck"), FFMPEG, base: `http://127.0.0.1:${PORT}`, headers: selfHeaders, webSearch: webOn ? webSearch : null, productSearch, estimateFilm, visionReview, visionWatch, extras, adMaker, productions, who: space.current(), effectModels: liveModels, adPhoto: (media.find((a) => a.kind === "image") || { frames: [] }).frames[0] || null };
        const trackProgress = (e) => { if (!track) return; if (e.phase === "done") { const o = track.events.findLast((x) => x.phase === "tool" && x.tool === e.tool && !x.done); if (o) { Object.assign(o, { done: true, found: e.found, error: e.error }); return; } } track.events.push({ ...e, at: Date.now() }); };
        const call = useAgent ? async (messages, ms) => {
          if (!first) return scriptCall(model, messages, ms); // the length fix: no tools
          first = false;
          // a spoken turn streams Nova's own reply into the progress the page reads (track.say), so her voice starts on the first
          // sentence; each new round of hers starts a new piece. Her team's agents use chat.quiet: their words are never read aloud.
          let round = 0;
          const chat = (m, tools) => { const rd = ++round; return agentCall(model, m, Math.min(60000, ms), tools, web, b.voice === true && track ? (t) => { track.say = { round: rd, text: t }; } : null); };
          chat.quiet = (m, tools) => agentCall(model, m, Math.min(60000, ms), tools, web);
          const r = lightVoice
            ? await scriptAgent.runAgent({ onProgress: trackProgress, chat, messages: withMedia(messages), deps, tools: voiceTurn.lightTools(scriptAgent.TOOLS, webOn ? scriptAgent.WEB_TOOL : null), maxRounds: 1, limit: ms })
            : team
            ? await coreTeam.runCore({ skills: (id, task) => [mind.constitution(id), mind.skillsFor({ agent: id, text: task }), tasteFor(id), perfFor(id), learning.plainBrief({ agent: id })].filter(Boolean).join("\n\n"), onProgress: trackProgress, chat, messages: withMedia(messages), deps, extra: known + hinglish + spoken + cutLine, writerSystem: sys, web: webOn, limit: ms })
            : await scriptAgent.runAgent({ onProgress: trackProgress, chat, messages: withMedia(messages), deps, tools: space.isGuest() ? scriptAgent.BASE_TOOLS : (webOn ? [...scriptAgent.TOOLS, scriptAgent.WEB_TOOL] : undefined), limit: ms });
          steps = r.steps;
          if (team && r.found && r.found.length) { try { reports.collect({ by: "core", task: String((messages.filter((x) => x.role === "user").pop() || {}).content || "").slice(0, 200), consulted: r.consulted, unavailable: r.unavailable, found: r.found }); } catch (e) { console.error("core report:", e.message); } }
          return { text: r.text, cost: r.cost };
        } : (messages, ms) => scriptCall(model, withMedia(messages), ms, web);
        // the part that is the same every turn goes first and what changes (memory, page context, the time) last, so it can be cached
        const system = lightVoice ? voiceTurn.systemMessages(voiceTurn.VOICE_SYSTEM + hinglish + spoken, known + cutLine, model)
          : team ? voiceTurn.systemMessages((mind.constitution("nova") ? mind.constitution("nova") + "\n\n" : "") + sys + "\n" + scriptAgent.AGENT_RULES + "\n" + coreTeam.coreSystem() + hinglish + spoken, known + cutLine, model)
          : useAgent ? voiceTurn.systemMessages(sys + "\n" + scriptAgent.AGENT_RULES + spoken, known + cutLine, model) : voiceTurn.systemMessages(sys + spoken, cutLine, model);
        const out = await scriptWriter.write({ call, system, messages: hist, secs, ...(team && !lightVoice ? { limit: 240000 } : {}) });
        // the model sometimes answers with its own working notes ("bailout ... handled by card_shown tool") instead of a sentence for the owner:
        // when a card is on screen and the reply reads like that, say plainly what the card is for
        if (out.reply && extras.social && /\b(bailout|card_shown|tool call|handled by|user requested action)\b/i.test(out.reply)) {
          const so = extras.social; out.reply = so.post ? `Here's "${so.post.video}" ready for ${so.post.platform === "tiktok" ? "TikTok" : "YouTube"}. Tap Post${so.post.platform === "tiktok" && !so.post.direct ? " and it lands in your TikTok inbox as a draft" : ""}.` : `Tap Connect ${so.connect === "tiktok" ? "TikTok" : "YouTube"} below, then ask me again.`; }
        return out.reply ? answer(200, { ...out, core: mind.version(), secs, asked: !!asked, model, agent: useAgent, steps, music: extras.music || null, proposal: extras.proposal || null, life: extras.life || null, explainer: extras.explainer || null, social: extras.social || null, auto: extras.auto || null, planSaved: extras.plan_saved || null, ad: extras.ad || null, products: extras.products || null, studied: scriptAgent.summary(steps) }) : answer(502, { error: "The writer returned nothing, try again." });
      } catch (e) {
        // a provider's own words ("Provider returned error", account details) are logged, not shown
        const own = !e.status || e.status < 400 || e.status === 400 || e.status === 413 || e.status === 400;
        if (!own || e.name === "TimeoutError") console.error("scripts:", e.status || "", String(e.message).slice(0, 300));
        const msg = e.name === "TimeoutError" ? "The writer took too long, try again." : e.status === 429 ? "The writer is busy right now, try again in a moment." : e.status === 401 || e.status === 402 || e.status === 403 ? "The writer's account needs attention (key or credit)." : e.status >= 500 ? "The writer's service had a problem, try again." : e.message;
        return answer(e.status || 502, { error: msg });
      }
    }
    // a 14 second sample of one music mood, so the Agent's suggested track can be played in the chat (made once, then kept)
    if (req.method === "GET" && url.pathname === "/api/music/preview") {
      const mood = String(url.searchParams.get("mood") || ""), music = require("./lib/music");
      if (!music.MOODS.includes(mood)) return send(res, 400, { error: "Unknown music mood." });
      try { return serveMp4(req, res, await musicSample(mood), false, "audio/mp4"); } catch (e) { console.error("music preview:", e.message); return send(res, 500, { error: "Could not make the sample." }); }
    }
    // new story ideas from the writer, each with a character, a want, an obstacle and a turn
    // Nova's idea chips for signed-in people: one fresh list a day, shared by everyone, from the cheapest Nemotron (well under a
    // tenth of a cent a day). Any failure, or no key, sends back nothing and the page keeps its own built-in ideas.
    if (req.method === "GET" && url.pathname === "/api/scripts/daily-ideas") {
      const day = new Date().toISOString().slice(0, 10), file = path.join(STORE, "daily-ideas.json");
      if (!dailyIdeas.list) { try { dailyIdeas.list = JSON.parse(fs.readFileSync(file, "utf8")); } catch {} }
      if (dailyIdeas.list && dailyIdeas.list.day === day) return send(res, 200, { day, ideas: dailyIdeas.list.ideas });
      if (!KEY) return send(res, 200, { day, ideas: [] });
      if (!dailyIdeas.making || dailyIdeas.making.day !== day) {
        const job = (async () => {
          const q = scriptWriter.ideasRequest({ secs: 30, count: 12 });
          const r = await scriptCall(DAILY_IDEAS_MODEL, [{ role: "system", content: q.system }, { role: "user", content: q.user }], 45000, { max_tokens: 3000, response_format: { type: "json_object" } });
          const ideas = scriptWriter.cleanIdeas(r.text, {});
          if (ideas.length < 6) { console.warn("[daily-ideas] only " + ideas.length + " usable ideas from " + DAILY_IDEAS_MODEL + "; reply starts: " + JSON.stringify(String(r.text).slice(0, 200))); throw new Error("too few ideas"); }
          dailyIdeas.list = { day, ideas }; try { fs.writeFileSync(file, JSON.stringify(dailyIdeas.list)); } catch {}
          return ideas;
        })();
        dailyIdeas.making = { day, job };
        job.catch((e) => { if (e && e.message !== "too few ideas") console.warn("[daily-ideas] failed: " + e.message); if (dailyIdeas.making && dailyIdeas.making.job === job) dailyIdeas.making = { day, job, failed: true }; });
      }
      if (dailyIdeas.making.failed) return send(res, 200, { day, ideas: [] }); // one try a day: a failure is not retried on every visit
      try { return send(res, 200, { day, ideas: await dailyIdeas.making.job }); } catch { return send(res, 200, { day, ideas: [] }); }
    }
    if (req.method === "POST" && url.pathname === "/api/scripts/ideas") {
      if (!KEY) return send(res, 500, { error: "OPENROUTER_API_KEY missing." });
      const b = await readBody(req);
      const dice = require("./lib/dice");
      const avoid = dice.avoidList(b.avoid, 40);
      const secs = Number(b.length) ? scriptKit.clampSecs(Number(b.length)) : 30;
      const model = settings.get().directorModel || "google/gemini-3.5-flash";
      const q = scriptWriter.ideasRequest({ genre: b.genre, secs, avoid });
      const sys = q.system + (hing.isHinglish(req) ? "\n" + hing.RULE + " The JSON keys and genre keys stay English." : "");
      // what the page knows: the look chosen, the main character, the picture shape, and what the person has already written
      const lk = b.look && typeof b.look === "object" ? { id: String(b.look.id || "").slice(0, 30), name: String(b.look.name || "").slice(0, 40), desc: String(b.look.desc || "").slice(0, 160) } : null;
      const ctx = dice.context({ text: b.text, look: lk, character: typeof b.character === "string" ? b.character : "", aspect: b.aspect });
      const mine = dice.started(b.text);
      // the page's context outranks the random genre, place and thing the request lists: a typed idea or a chosen look must be followed
      const ctxBlock = ctx ? "\nPAGE CONTEXT. This takes priority over the genre, place and thing listed above wherever they clash; keep to the typed idea or the look, and use the list only to vary the details:\n" + ctx : "";
      const idText = (x) => [x.title, x.hook, x.who, x.want].filter(Boolean).join(" ");
      try {
        const ask = (user) => scriptCall(model, [{ role: "system", content: sys }, { role: "user", content: user }], 60000, { max_tokens: 2500, response_format: { type: "json_object" } });
        const r = await ask(q.user + ctxBlock);
        let ideas = dice.fresh(scriptWriter.cleanIdeas(r.text, { genre: b.genre, avoid }), { avoid, current: b.text, text: idText }), cost = r.cost || 0;
        if (ideas.length < 3) { // too few new ones: one more ask, naming what to stay away from
          try {
            const q2 = scriptWriter.ideasRequest({ genre: b.genre, secs, avoid: [...avoid, ...ideas.map((x) => x.title), ...(mine ? [mine.slice(0, 60)] : [])] });
            const r2 = await ask(q2.user + ctxBlock);
            ideas = dice.fresh([...ideas, ...scriptWriter.cleanIdeas(r2.text, { genre: b.genre, avoid })], { avoid, current: b.text, text: idText }); cost += r2.cost || 0;
          } catch { /* the first answer is still used */ }
        }
        ideas = ideas.slice(0, 6);
        return ideas.length ? send(res, 200, { ideas, cost, model }) : send(res, 502, { error: "No new ideas came back, try again." });
      } catch (e) { return send(res, e.status || 502, { error: e.name === "TimeoutError" ? "The writer took too long, try again." : e.message }); }
    }

    // ---- Influencer library (saved on disk in ./data so every page can use it) ----
    const pub = (p) => ({ id: p.id, name: p.name, desc: p.desc, bio: influencerBio.ofInfluencer(p), bioSaved: influencerBio.clean(p.bio || {}), seed: p.seed, seedance: p.seedance || null, image: imgFile(p.id) ? `/api/influencers/${p.id}/image?v=${p.updated || 0}` : null,
      views: Object.fromEntries(INF_VIEWS.map((v) => [v, viewFile(p.id, v)]).filter(([, f]) => f).map(([v, f]) => [v, `/api/influencers/${p.id}/view/${v}?v=${Math.round(fs.statSync(f).mtimeMs)}`])),
      looks: (p.looks || []).map((l) => ({ id: l.id, name: l.name, image: `/api/influencers/${p.id}/looks/${l.id}` })),
      look: (p.looks || []).some((l) => l.id === p.look) ? p.look : null,
      refs: (p.refs || []).map((r) => ({ id: r.id, role: r.role, image: `/api/influencers/${p.id}/refs/${r.id}` })),
      approval: p.approval || {}, analysis: p.analysis?.data || null, canMatch: faceMatch.available(),
      face: Object.fromEntries(Object.entries(p.face || {}).map(([v, m]) => [v, { percent: faceMatch.percent(m.identity), structure: faceMatch.percent(m.structure), verdict: faceMatch.verdict(m.identity), tries: m.tries || 1 }])),
      // Meet: the finished clips made on Poses, newest first
      clips: (p.clips || []).filter((c) => history.get(c.id)?.status === "completed" && !videoGone(c.id)).reverse().map((c) => ({ id: c.id, name: c.name, video: `/api/video/${c.id}`, thumb: `/api/video/${c.id}/thumb.jpg` })),
      voice: p.voice || null, video: p.video && !videoGone(p.video) ? `/api/video/${p.video}` : null });
    // Visitor location: on the live site the Cloudflare proxy answers this itself (from its own request data); reaching the
    // server directly (running locally) there is no such data
    if (url.pathname === "/api/geo" && req.method === "GET") return send(res, 200, { country: req.headers["cf-ipcountry"] || null, region: null, city: null, local: true });
    if (url.pathname === "/api/influencers" && req.method === "GET") {
      // clips animated before Meet existed: link the newest finished "Animate <name>" from History (made after the current picture)
      const all = readInf(); let changed = false;
      for (const p of all) {
        if (p.video || p.noVideo) continue;
        const f = imgFile(p.id), pic = f ? fs.statSync(f).mtimeMs - 60000 : 0; // a clip of an older picture would show someone else
        const h = history.list({ kind: "influencer", status: "completed", limit: 1000 }).find((r) => r.title === "Animate " + p.name && r.id && !/^short-/.test(r.id) && (!pic || !r.t || r.t >= pic));
        if (h) { p.video = h.id; changed = true; }
      }
      if (changed) writeInf(all);
      checkVideos(all.flatMap((p) => [p.video, ...(p.clips || []).map((c) => c.id)])); // expired ones drop off the next list
      // the most used persona first: finished videos made with each one (ties keep their saved order)
      const made = history.list({ status: "completed", limit: 1000 }), uses = {};
      for (const p of all) {
        const mine = new Set([p.video, ...(p.clips || []).map((c) => c.id)].filter(Boolean));
        uses[p.id] = made.filter((r) => (r.personas || []).includes(p.id) || r.persona === p.id || mine.has(r.id) ||
          (p.name && (r.title === "Animate " + p.name || String(r.title || "").startsWith("Add " + p.name + ":")))).length;
      }
      const ranked = all.map((p, i) => [p, i]).sort((a, b) => uses[b[0].id] - uses[a[0].id] || a[1] - b[1]).map(([p]) => p);
      return send(res, 200, { influencers: ranked.map((p) => ({ ...pub(p), uses: uses[p.id] })) });
    }
    // the bio a description says (free, no AI): the form fills its blanks from this while the description is typed
    if (url.pathname === "/api/influencers/bio" && req.method === "POST") { const b = await readBody(req, 20000); return send(res, 200, { bio: influencerBio.fromText(String(b.desc || "").slice(0, 1500)) }); }
    if (url.pathname === "/api/influencers" && req.method === "POST") {
      const b = await readBody(req);
      const name = String(b.name || "").trim().slice(0, 60), desc = String(b.desc || "").trim().slice(0, 1500);
      if (!name) return send(res, 400, { error: "Name is required." });
      const all = readInf();
      let p = b.id && all.find((x) => x.id === b.id);
      if (!p) { p = { id: crypto.randomBytes(5).toString("hex") }; all.push(p); }
      Object.assign(p, { name, desc, seed: Number.isInteger(b.seed) ? b.seed : p.seed ?? Math.floor(Math.random() * 2e9), updated: Date.now() });
      // the bio (gender, age, ethnicity, skin, hair...): what was typed is kept; any blank is read from the description each time it is shown
      if (b.bio && typeof b.bio === "object") p.bio = influencerBio.clean(b.bio);
      // the influencer's own voice (a narrator voice id from the Shorts list); "" clears it
      if (typeof b.voice === "string") { if (/^[\w-]{1,40}$/.test(b.voice)) p.voice = b.voice; else delete p.voice; }
      writeInf(all);
      if (b.removeImage) { const f = imgFile(p.id); if (f) fs.unlinkSync(f); }
      const m = typeof b.image === "string" && b.image.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
      if (m) {
        const old = imgFile(p.id); if (old) fs.unlinkSync(old);
        p.seedance = null; delete p.video; delete p.clips; delete p.look; delete p.analysis; delete p.bioAuto; delete p.approval; delete p.refs; writeInf(all);
        fs.rmSync(refDir(p.id), { recursive: true, force: true }); // new picture: earlier Seedance test and Meet clip no longer apply
        fs.rmSync(viewDir(p.id), { recursive: true, force: true }); // and the old body profiles would show someone else now
        fs.writeFileSync(path.join(imgDir(), `${p.id}.${m[1] === "jpeg" ? "jpg" : m[1]}`), Buffer.from(m[2], "base64"));
        // a new picture is read once, in the background (under a cent): the bio in Identity fills itself in
        analyseInfluencer(p.id).catch(() => {});
      }
      return send(res, 200, pub(p));
    }
    // ---- Body profiles: front, left, right, back, half body and full body of the SAME person, made from the main picture ----
    // Video models keep a character far better with these (turning around, walking away, full-body shots, replacing a whole person).
    let pm;
    if (req.method === "POST" && (pm = url.pathname.match(/^\/api\/influencers\/([\w-]+)\/profiles$/))) {
      if (!KEY) return send(res, 500, { error: "OPENROUTER_API_KEY missing." });
      const b = await readBody(req);
      const p = readInf().find((x) => x.id === pm[1]), f = p && imgFile(p.id);
      if (!f) return send(res, 400, { error: "Save a main picture for this persona first." });
      const want = (Array.isArray(b.views) ? b.views : INF_VIEWS).filter((v) => INF_VIEWS.includes(v));
      if (!want.length) return send(res, 400, { error: "Choose which profiles to make." });
      const FRAME_MODELS = ["google/gemini-3.1-flash-image", "openai/gpt-image-2", "bytedance-seed/seedream-5-0-lite"];
      const model = FRAME_MODELS.includes(b.model) ? b.model : FRAME_MODELS[0];
      const person = `data:image/${path.extname(f).slice(1).replace("jpg", "jpeg")};base64,` + fs.readFileSync(f).toString("base64");
      // the real pictures the result is compared with: the main picture and the extra photos the user added
      const realFiles = [f, ...(p.refs || []).map((r) => refFile(p.id, r.id))].filter(Boolean);
      // views where the face is seen from the front are worth another try when it does not look like the person
      const TRIES = faceMatch.available() ? { front: 2, left: 2, right: 2, half: 2, full: 2 } : {};
      const one = async (v) => {
        // identity first, then the camera angle for this pose (see lib/identity-prompt.js)
        const prompt = viewPrompt(v, p.desc);
        const asked = { model, prompt, n: 1, aspect_ratio: "9:16", input_references: [{ type: "image_url", image_url: { url: person } }] };
        let best = null, cost = 0, lastError = null, tries = 0;
        for (let k = 0; k < (TRIES[v] || 1); k++) {
          const t0 = Date.now();
          const r = await orFetch(`${API}/images`, { method: "POST", headers: orHeaders(), body: JSON.stringify(asked) }, { safe: false });
          const j = await r.json().catch(() => ({}));
          const d = j.data?.[0], error = !r.ok ? j.error?.message || `failed (${r.status})` : !d?.b64_json ? "no picture returned" : null;
          intelStill("Body profile", asked, { ...(error ? { status: "failed", error } : {}), cost: j.usage?.cost, latencyMs: Date.now() - t0, settings: { view: v, try: k + 1 } });
          cost += j.usage?.cost || 0;
          if (error) { lastError = error; if (best) break; throw new Error(error); }
          tries++;
          const ext = /png/.test(d.media_type || "") ? "png" : /webp/.test(d.media_type || "") ? "webp" : "jpg", buf = Buffer.from(d.b64_json, "base64");
          const [m] = faceMatch.available() ? await faceMatch.scoreBuffers(realFiles, [buf], ext) : [{ error: "off" }];
          const id = m?.identity ?? -1;
          if (!best || id > best.id) best = { buf, ext, id, match: m };
          if (id >= faceMatch.STRONG || m?.error) break; // good enough, or no face to judge (back view): no more tries
        }
        if (!best) throw new Error(lastError || "no picture returned");
        fs.mkdirSync(viewDir(p.id), { recursive: true });
        const old = viewFile(p.id, v); if (old) fs.unlinkSync(old);
        fs.writeFileSync(path.join(viewDir(p.id), `${v}.${best.ext}`), best.buf);
        const now = readInf(), me = now.find((x) => x.id === p.id);
        if (me) {
          if (me.approval?.[v]) delete me.approval[v];
          me.face = { ...(me.face || {}) };
          if (TRIES[v] && best.match && !best.match.error) me.face[v] = { identity: best.match.identity, structure: best.match.structure, tries, t: Date.now() }; else delete me.face[v];
          writeInf(now);
        }
        return cost;
      };
      // Runs in the background: six pictures can take over a minute, and a request held open that long gets
      // dropped between Cloudflare and Railway (the page saw a bare 502). The page polls GET …/profiles instead.
      if (profileTasks.get(p.id)?.running) return send(res, 202, { running: true, views: profileTasks.get(p.id).views });
      const task = { running: true, views: want, started: Date.now() };
      profileTasks.set(p.id, task);
      (async () => {
        const results = await Promise.allSettled(want.map((v) => Promise.race([one(v),
          new Promise((_, rej) => setTimeout(() => rej(new Error("timed out after 3 minutes")), 180000))])));
        const cost = results.reduce((a, r) => a + (r.status === "fulfilled" ? r.value : 0), 0);
        if (cost) logSpend("Personas", cost, model);
        const failed = want.map((v, i) => results[i].status === "rejected" ? { view: v, error: String(results[i].reason?.message || results[i].reason).slice(0, 200) } : null).filter(Boolean);
        Object.assign(task, { running: false, cost, failed, error: failed.length === want.length ? "No profile could be made: " + failed[0].error : null });
      })().catch((e) => Object.assign(task, { running: false, cost: 0, failed: [], error: String(e.message || e).slice(0, 200) }));
      return send(res, 202, { running: true, views: want });
    }
    if (req.method === "GET" && (pm = url.pathname.match(/^\/api\/influencers\/([\w-]+)\/profiles$/))) {
      const t = profileTasks.get(pm[1]);
      if (!t) return send(res, 200, { running: false, none: true });
      return send(res, 200, { running: t.running, views: t.views, cost: t.cost || 0, failed: t.failed || [], error: t.error || null });
    }
    let vm;
    if (req.method === "GET" && (vm = url.pathname.match(/^\/api\/influencers\/([\w-]+)\/view\/(\w+)$/))) {
      const f = viewFile(vm[1], vm[2]);
      if (!f) { res.writeHead(404); return res.end("No such profile"); }
      res.writeHead(200, { "Content-Type": "image/" + path.extname(f).slice(1).replace("jpg", "jpeg"), "Cache-Control": "private, max-age=31536000, immutable" });
      return fs.createReadStream(f).pipe(res);
    }
    // Remove one body profile (a bad one); the main picture and the other profiles stay. It can be made again on its own.
    if (req.method === "DELETE" && (vm = url.pathname.match(/^\/api\/influencers\/([\w-]+)\/view\/(\w+)$/))) {
      if (!INF_VIEWS.includes(vm[2])) return send(res, 400, { error: "Unknown pose." });
      const p = readInf().find((x) => x.id === vm[1]);
      if (!p) return send(res, 404, { error: "No such persona." });
      if (profileTasks.get(p.id)?.running) return send(res, 409, { error: "Poses are being made right now. Try again when they finish." });
      const f = viewFile(p.id, vm[2]);
      if (f) fs.unlinkSync(f);
      return send(res, 200, pub(p));
    }
    // Does Seedance accept this influencer's picture? A rejection costs nothing; an acceptance makes a real 4 s clip.
    let cm;
    if (req.method === "POST" && (cm = url.pathname.match(/^\/api\/influencers\/([\w-]+)\/check$/))) {
      if (!KEY) return send(res, 500, { error: "OPENROUTER_API_KEY missing." });
      const all = readInf(), p = all.find((x) => x.id === cm[1]), f = p && imgFile(p.id);
      if (!f) return send(res, 400, { error: "This persona has no picture to test." });
      const dataUrl = `data:image/${path.extname(f).slice(1).replace("jpg", "jpeg")};base64,` + fs.readFileSync(f).toString("base64");
      const r = await orFetch(`${API}/videos`, { method: "POST", headers: orHeaders(), body: JSON.stringify({
        model: "bytedance/seedance-2.0-mini", prompt: "The person smiles and waves at the camera, natural handheld selfie video.",
        duration: 4, resolution: "480p", aspect_ratio: "9:16", generate_audio: false,
        input_references: [{ type: "image_url", image_url: { url: dataUrl } }] }) }, { safe: false });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        if (/real person|sensitive/i.test(JSON.stringify(j))) { p.seedance = "blocked"; writeInf(all); return send(res, 200, { result: "blocked" }); }
        return send(res, r.status, { error: j.error?.message || JSON.stringify(j).slice(0, 200) });
      }
      p.seedance = "ok"; writeInf(all);
      jobs.set(j.id, { startedAt: Date.now(), status: j.status || "pending", polling_url: j.polling_url, model: "bytedance/seedance-2.0-mini", feature: "Personas" });
      return send(res, 200, { result: "ok", id: j.id });
    }
    // Meet: the clip made with Animate is kept on the influencer, so the card can play it (job id of a finished video)
    let mv;
    if (req.method === "POST" && (mv = url.pathname.match(/^\/api\/influencers\/([\w-]+)\/video$/))) {
      const b = await readBody(req), all = readInf(), p = all.find((x) => x.id === mv[1]);
      if (!p) return send(res, 404, { error: "No such persona." });
      if (b.job === null) { delete p.video; p.noVideo = true; } // removed on purpose: don't link it again from History
      else if (/^[\w-]+$/.test(String(b.job || "")) && jobs.get(b.job)?.status === "completed") { p.video = b.job; delete p.noVideo; }
      else return send(res, 400, { error: "That clip isn't finished yet." });
      writeInf(all);
      return send(res, 200, pub(p));
    }
    // ---- identity package: analysis of the pictures, the user's extra photos, and which views are approved ----
    let ident;
    // the movement plan for a clip made on a page with no saved influencer chosen (UGC with an uploaded photo)
    if (req.method === "POST" && url.pathname === "/api/motionplan") return planMotion(req, res, await readBody(req), null, "UGC");
    if ((ident = url.pathname.match(/^\/api\/influencers\/([\w-]+)\/(identity|analyse|bio|approve|refs|motionplan|facecheck)(?:\/([a-f0-9]{8}))?$/))) {
      const [, id, what, rid] = ident;
      let all = readInf(), p = all.find((x) => x.id === id);
      if (!p) return send(res, 404, { error: "No such persona." });
      const mimeOf = (f) => "image/" + path.extname(f).slice(1).replace("jpg", "jpeg");
      if (what === "identity" && req.method === "GET") return send(res, 200, identity.identityPackage(p, { views: INF_VIEWS.filter((v) => viewFile(id, v)) }));
      // free: scores every saved profile against the real pictures (no picture is made)
      if (what === "facecheck" && req.method === "POST") {
        if (!faceMatch.available()) return send(res, 501, { error: "Face matching is not set up on this server." });
        const real = [imgFile(id), ...(p.refs || []).map((r) => refFile(id, r.id))].filter(Boolean);
        if (!real.length) return send(res, 400, { error: "Save a main picture for this persona first." });
        const vs = ["front", "half", "full"].filter((v) => viewFile(id, v)), scores = await faceMatch.score(real, vs.map((v) => viewFile(id, v)));
        p.face = Object.fromEntries(vs.map((v, i) => [v, scores[i] && !scores[i].error ? { identity: scores[i].identity, structure: scores[i].structure, tries: p.face?.[v]?.tries || 1, t: Date.now() } : null]).filter(([, m]) => m));
        writeInf(all); return send(res, 200, pub(p));
      }
      if (what === "refs" && rid && req.method === "GET") {
        const f = refFile(id, rid);
        if (!f) { res.writeHead(404); return res.end("No such photo"); }
        res.writeHead(200, { "Content-Type": mimeOf(f), "Cache-Control": "private, max-age=31536000, immutable" });
        return fs.createReadStream(f).pipe(res);
      }
      if (what === "refs" && rid && req.method === "DELETE") {
        const f = refFile(id, rid); if (f) fs.unlinkSync(f);
        p.refs = (p.refs || []).filter((r) => r.id !== rid);
        writeInf(all); return send(res, 200, pub(p));
      }
      if (req.method !== "POST") return send(res, 405, { error: "Not allowed" });
      const b = await readBody(req);
      all = readInf(); p = all.find((x) => x.id === id);
      if (what === "refs") {
        const m = typeof b.image === "string" && b.image.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
        if (!m || !Object.hasOwn(identity.ROLES, b.role)) return send(res, 400, { error: "Choose a photo and what it shows." });
        if ((p.refs || []).length >= identity.MAX_REFS) return send(res, 400, { error: `Up to ${identity.MAX_REFS} extra photos. Delete one first.` });
        const nid = crypto.randomBytes(4).toString("hex");
        fs.mkdirSync(refDir(id), { recursive: true });
        fs.writeFileSync(path.join(refDir(id), `${nid}.${m[1] === "jpeg" ? "jpg" : m[1]}`), Buffer.from(m[2], "base64"));
        p.refs = [...(p.refs || []), { id: nid, role: b.role, w: Number(b.w) || null, h: Number(b.h) || null, t: Date.now() }];
        writeInf(all); return send(res, 200, pub(p));
      }
      if (what === "approve") {
        if (!viewFile(id, b.view) || !["approved", "rejected", "unreviewed"].includes(b.status)) return send(res, 400, { error: "No such view." });
        p.approval = { ...p.approval, [b.view]: b.status };
        if (b.status === "unreviewed") delete p.approval[b.view];
        writeInf(all); return send(res, 200, pub(p));
      }
      if (what === "motionplan") return planMotion(req, res, b, p, "Personas");
      if (what === "analyse") { const out = await analyseInfluencer(id); return send(res, out.status, out.body); }
      // the owner's own edits to the bio, kept in Identity. A field left empty goes back to what the pictures show.
      if (what === "bio" && req.method === "POST") {
        p.bio = influencerBio.clean(b.bio || {}); p.updated = Date.now();
        writeInf(all); return send(res, 200, pub(p));
      }
      return send(res, 405, { error: "Not allowed" });
    }
    let wear;
    if ((wear = url.pathname.match(/^\/api\/influencers\/([\w-]+)\/look$/)) && req.method === "POST") { // wear a saved look (null = original)
      const b = await readBody(req), all = readInf(), p = all.find((x) => x.id === wear[1]);
      if (!p) return send(res, 404, { error: "No such persona." });
      if (b.look === null) delete p.look;
      else if ((p.looks || []).some((l) => l.id === b.look)) p.look = b.look;
      else return send(res, 400, { error: "No such look." });
      writeInf(all);
      return send(res, 200, pub(p));
    }
    let lk;
    if ((lk = url.pathname.match(/^\/api\/influencers\/([\w-]+)\/looks(?:\/([a-f0-9]{8}))?$/))) {
      const [, id, look] = lk;
      if (look && req.method === "GET") {
        const f = readInf().some((x) => x.id === id) && lookFile(id, look);
        if (!f) { res.writeHead(404); return res.end("No such look"); }
        res.writeHead(200, { "Content-Type": "image/" + path.extname(f).slice(1).replace("jpg", "jpeg"), "Cache-Control": "private, max-age=31536000, immutable" });
        return fs.createReadStream(f).pipe(res);
      }
      if (req.method === "POST" || req.method === "DELETE") {
        const b = req.method === "POST" ? await readBody(req) : {};
        const all = readInf(), p = all.find((x) => x.id === id);
        if (!p) return send(res, 404, { error: "No such persona." });
        if (look && req.method === "DELETE") {
          const f = lookFile(id, look); if (f) fs.unlinkSync(f);
          p.looks = (p.looks || []).filter((l) => l.id !== look);
        } else if (!look && req.method === "POST") {
          const m = typeof b.image === "string" && b.image.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
          if (!m) return send(res, 400, { error: "No picture to save." });
          if ((p.looks || []).length >= MAX_LOOKS) return send(res, 400, { error: `${p.name} already has ${MAX_LOOKS} looks. Delete one on the Personas page.` });
          const lid = crypto.randomBytes(4).toString("hex");
          fs.mkdirSync(lookDir(id), { recursive: true });
          fs.writeFileSync(path.join(lookDir(id), `${lid}.${m[1] === "jpeg" ? "jpg" : m[1]}`), Buffer.from(m[2], "base64"));
          p.looks = [...(p.looks || []), { id: lid, name: String(b.name || "").trim().slice(0, 80) || "Look", t: Date.now() }];
        } else return send(res, 405, { error: "Not allowed" });
        writeInf(all);
        return send(res, 200, pub(p));
      }
    }
    let im;
    if ((im = url.pathname.match(/^\/api\/influencers\/([\w-]+)(\/image)?$/))) {
      const id = im[1];
      if (im[2] && req.method === "GET") {
        const f = imgFile(id);
        if (!f) { res.writeHead(404); return res.end("No image"); }
        res.writeHead(200, { "Content-Type": "image/" + path.extname(f).slice(1).replace("jpg", "jpeg") });
        return fs.createReadStream(f).pipe(res);
      }
      if (!im[2] && req.method === "DELETE") {
        const all = readInf();
        if (!all.some((x) => x.id === id)) return send(res, 404, { error: "Not found" });
        writeInf(all.filter((x) => x.id !== id));
        const f = imgFile(id); if (f) fs.unlinkSync(f);
        fs.rmSync(viewDir(id), { recursive: true, force: true });
        fs.rmSync(lookDir(id), { recursive: true, force: true });
        fs.rmSync(refDir(id), { recursive: true, force: true });
        return send(res, 200, { ok: true });
      }
    }

    // Social caption for a finished video, written from the prompt that made it (used by the Share box)
    if (req.method === "POST" && url.pathname === "/api/caption") {
      if (!KEY) return send(res, 500, { error: "OPENROUTER_API_KEY missing." });
      const b = await readBody(req);
      const p = String(b.prompt || "").trim().slice(0, 3000);
      if (!p) return send(res, 400, { error: "No prompt to write a caption from." });
      const sys = "You write captions for short vertical videos posted on TikTok, Instagram Reels and YouTube Shorts. " +
        "The user gives you the prompt that was used to generate the video. Write: one or two short, punchy sentences that make people want to watch (a hook, not a description of the prompt; max 1 emoji), " +
        "then a blank line, then 4 to 6 relevant hashtags on one line (always include #shorts). Write in the language of the prompt. " +
        "Never mention AI prompts, models or 'this video was generated'. Output ONLY the caption text." + (hing.isHinglish(req) ? " " + hing.RULE + " (This replaces the line about writing in the language of the prompt.)" : "");
      const r = await orFetch(`${API}/chat/completions`, {
        method: "POST", headers: orHeaders(),
        body: JSON.stringify({ model: textModelFor(req), max_tokens: hing.isHinglish(req) ? 1500 : 400, reasoning: reasoningFor(req), messages: [{ role: "system", content: sys }, { role: "user", content: p }] }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return send(res, r.status, { error: j.error?.message || "Caption failed" });
      logSpend("Captions", j.usage?.cost, textModel());
      const caption = hing.scrub((j.choices?.[0]?.message?.content || "").replace(/^["']|["']$/g, "").trim());
      if (!caption) return send(res, 502, { error: "No caption came back, write your own." });
      return send(res, 200, { caption });
    }

    if (req.method === "POST" && url.pathname === "/api/enhance") {
      if (!KEY) return send(res, 500, { error: "OPENROUTER_API_KEY missing." });
      const b = await readBody(req);
      if (!b.prompt || !b.prompt.trim()) return send(res, 400, { error: "Write something first." });
      const look = themes.get(typeof b.look === "string" ? b.look : settings.get().themeId);
      // character box: turn a rough idea into one exact, reusable description (the same words go into every clip)
      if (b.kind === "character" || b.kind === "bible") {
        const bible = b.kind === "bible";
        const sys = "You write character descriptions for an AI video model. The same description is pasted into every shot of a series, so it must pin down one consistent look. " +
          (bible ? "The user gives a story's character and setting notes: rewrite them so EVERY character gets one compact description (under 50 words each), then one sentence for the main setting. Under 220 words in total, plain text, one line per character. For each character: "
            : "Write ONE compact paragraph, under 70 words.") + " Present tense, no names of real people or brands: who they are (kind of being, age range, build), face (shape, eyes, eyebrows, notable features), hair (colour, length, style), skin or fur tone, " +
          "outfit with exact colours and items, and 1-2 distinctive details (accessory, mark, posture). Only visible traits, no personality or backstory, no scene or action. Keep everything the user gave. " +
          "Pin down permanent physical characteristics (facial geometry, eye shape and spacing, eyebrows, nose, lips, jawline, skin tone, hair texture and density, body proportions) rather than lighting, pose or lens effects. " + APPEAL + " Say it in the physical description (for example: striking almond eyes, a warm bright smile, glowing skin, glossy well-kept hair). " +
          (look ? `The video look is ${look.name}: ${look.style}. Describe the character so it fits that look. ` : "") + "Output ONLY the description, no preamble or quotes.";
        const r = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(),
          body: JSON.stringify({ model: textModel(), max_tokens: bible ? 1200 : 600, reasoning: { enabled: false }, messages: [{ role: "system", content: sys }, { role: "user", content: b.prompt.trim().slice(0, 1500) }] }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) return send(res, r.status, { error: j.error?.message || "Enhance failed" });
        logSpend("Prompt writing", j.usage?.cost, textModel());
        const out = (j.choices?.[0]?.message?.content || "").replace(/^["'\s]+|["'\s]+$/g, "").trim();
        return out ? send(res, 200, { prompt: out.slice(0, 1500) }) : send(res, 502, { error: "Enhancer returned nothing, try again." });
      }
      if (b.kind === "ugc-concepts") {
        const r = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(), body: JSON.stringify({ model: textModel(), max_tokens: 2000, reasoning: { enabled: false },
          messages: [{ role: "system", content: ugcDirector.MASTER + "\n\n" + ugcDirector.conceptsFor(b.place) }, { role: "user", content: b.prompt.trim().slice(0, 1500) }] }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) return send(res, r.status, { error: j.error?.message || "Could not write concepts" });
        logSpend("Prompt writing", j.usage?.cost, textModel());
        const concepts = ugcDirector.parseConcepts(j.choices?.[0]?.message?.content);
        return concepts.length ? send(res, 200, { concepts, cost: j.usage?.cost || 0 }) : send(res, 502, { error: "No concepts came back. Try again." });
      }
      const charNote = settings.get().character && !b.no_character
        ? "A fixed main-character description is added to the prompt separately: call them 'the main character', never describe their face, hair or outfit differently. " : "";
      // No duration given: let the enhancer choose one the selected model accepts (e.g. Veo only does 4, 6 or 8 s).
      const allowed = (Array.isArray(b.durations) ? b.durations : []).map(Number).filter((n) => n > 0 && n <= 60).sort((x, y) => x - y);
      const auto = !(Number(b.duration) > 0);
      const lenRule = auto
        ? "Choose the clip length yourself: just long enough for the action to play out naturally without rushing or dead time" +
          (allowed.length ? ", and it MUST be one of these numbers of seconds: " + allowed.join(", ") : ", between 4 and 15 seconds") +
          '. Reply with ONLY JSON, no markdown: {"seconds":N,"prompt":"..."} where prompt is the final prompt written for exactly that length. '
        : "Clip length: " + b.duration + " seconds. ";
      const sys = "You rewrite rough ideas into prompts for an AI text-to-video model. " +
        (auto ? "" : "Output ONLY the final prompt, no preamble or quotes. ") +
        "Write one vivid paragraph in present tense: subject and consistent appearance (hair, clothes, colors), setting, lighting, concrete visible action in time order that fits the clip length, camera shot (one fixed angle, no camera movement unless the idea asks for it), mood. Only the main and supporting characters move; the background stays still unless the idea says otherwise. " +
        "Describe only what can be seen and heard in one continuous shot, following any timed beats given at the end; no abstract story, no on-screen text unless essential. " +
        "Never describe split screens, comic panels, multiple frames or a storyboard: the whole frame shows one scene. " +
        "End with a short 'Sound:' line (ambience, effects, any short spoken line in quotes). Keep under " + (Number(b.max_words) || 180) + " words. " +
        "\n\n" + house.enhancerGuide() + "\n\n" + (b.ugc === true ? ugcDirector.MASTER + "\nThis clip is one continuous take: apply the story and camera ideas inside it, without cuts.\n\n" : "") +
        lenRule + "Aspect ratio: " + (b.aspect_ratio || "9:16") + ". " +
        (b.style ? "Visual style to respect: " + b.style + " " : look ? `Visual style to respect (${look.name} look): ${look.style}. ` : "") + charNote + (b.extra || "") +
        (hing.isHinglish(req) ? " Every line a person SAYS inside the prompt (spoken dialogue in quotes, or a voiceover) is written in Hinglish: modern Hindi mixed with English, in English letters only, never Devanagari. Everything else in the prompt stays in English." : "");
      const r = await orFetch(`${API}/chat/completions`, {
        method: "POST", headers: orHeaders(),
        body: JSON.stringify({ model: textModelFor(req), max_tokens: hing.isHinglish(req) ? 4000 : 2000, reasoning: reasoningFor(req), messages: [{ role: "system", content: sys }, { role: "user", content: b.prompt.trim() }] }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return send(res, r.status, { error: j.error?.message || "Enhance failed" });
      logSpend("Prompt writing", j.usage?.cost, textModel());
      const out = hing.scrub(j.choices?.[0]?.message?.content?.trim());
      if (!out) return send(res, 502, { error: "Enhancer returned nothing, try again." });
      if (!auto) return send(res, 200, { prompt: out });
      const raw = out.replace(/```(json)?/g, "").trim();
      let pj = null;
      try { pj = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1)); } catch {}
      const text = (pj && typeof pj.prompt === "string" && pj.prompt.trim()) || raw;
      let secs = Math.round(Number(pj && pj.seconds)) || 0;
      if (!secs) secs = allowed.length ? allowed[Math.floor(allowed.length / 2)] : 6;
      // snap to the nearest length the model supports
      if (allowed.length) secs = allowed.reduce((best, n) => (Math.abs(n - secs) < Math.abs(best - secs) ? n : best), allowed[0]);
      return send(res, 200, { prompt: text, duration: secs });
    }

    if (req.method === "GET" && url.pathname === "/api/jobs") {
      const list = [...jobs.entries()].map(([id, j]) => ({ id, status: j.status, stage: stage(j), model: j.model, feature: j.feature, startedAt: j.startedAt, videoUrl: `/api/video/${id}` })).sort((a, b) => b.startedAt - a.startedAt);
      return send(res, 200, { jobs: list });
    }

    let m;
    if (req.method === "GET" && (m = url.pathname.match(/^\/api\/jobs\/([\w-]+)$/))) {
      const id = m[1];
      const known = jobs.get(id);
      if (known && known.timedOut) return send(res, 200, { status: 'failed', stage: 'failed', error: known.error, videoUrl: null }); // closed after 3 hours: never fetched again
      let j;
      try {
        if (providers.isExternal(id)) {
          if (!known) return send(res, 404, { error: "No job with that ID on this server." });
          j = await providers.poll(id, known);
        } else {
          const r = await orFetch(`${API}/videos/${id}`, { headers: orHeaders() });
          j = await r.json().catch(() => ({}));
          // unknown or malformed id: say so and remember nothing (it used to be saved as a stuck "pending" job)
          if (r.status === 404 || r.status === 400 || r.status === 422) return send(res, 404, { error: "No job with that ID. Check it and try again." });
          if (!r.ok) return send(res, r.status, { error: j.error?.message || "Couldn't check the job (" + r.status + ")" });
        }
      } catch (e) { return send(res, e.status === 404 ? 404 : 502, { error: e.status === 404 ? "No job with that ID." : "Couldn't check the job: " + e.message }); }
      const job = known || { startedAt: j.created_at ? Date.parse(j.created_at) || Date.now() : Date.now(), status: "pending" };
      // Face swap: the clip is ready, but it still gets the right voice first; until then the job reports "in progress"
      if (j.status === "completed" && (job.voicePlan || job.crop || job.faceCheck || job.addCheck) && !job.voiceDone) { // voice, paste-back and the measured face check
        if (j.videoUrl) job.videoUrl = j.videoUrl; // the finishing step downloads the clip from here
        if (!job.voiceTask) job.voiceTask = swapRoutes.finish(id, job).catch((e) => { job.voiceError = e.message; console.error("face swap voice:", e.message); }).finally(() => { job.voiceDone = true; });
        j = { ...j, status: "in_progress" };
      }
      if (j.status === "completed" && job.finish && !job.finishDone) {
        if (j.videoUrl) job.videoUrl = j.videoUrl;
        if (!job.finishTask) job.finishTask = finishSilent(id, job).catch((e) => { job.finishError = e.message; console.error("silent clip finish:", e.message); }).finally(() => { job.finishDone = true; delete job.finishTask; });
        j = { ...j, status: "in_progress" };
      }
      // a face swap that came back unchanged (measured by the face check) is a failure, not a finished video. The provider
      // has already been paid for it, so that cost is still logged (the spending cap must see it), under its own name.
      let tookNothing = false;
      if (j.status === "completed" && job.didNotTake) { tookNothing = true; j = { ...j, status: "failed", error: job.didNotTake }; }
      job.status = j.status;
      if (j.videoUrl) job.videoUrl = j.videoUrl;
      if (j.status === "failed") job.error = typeof j.error === "string" ? j.error : j.error?.message || "Generation failed";
      const cost = j.usage?.cost ?? ((j.status === "completed" || tookNothing) && job.provider ? (job.swapVideoCost ?? job.estimate) : undefined);
      if (tookNothing && !job.loggedNothing) { job.loggedNothing = true; logSpend("Face swap (did not take)", cost, job.model, id, job.provider, "video"); }
      if (j.status === "completed") { logSpend(job.feature || "Video clips", cost, job.model, id, job.provider, "video"); await muxDriverSound(id, job); }
      // quality control: "completed" is not "good". Each finished clip is measured once with ffmpeg (free, cached by the
      // clip's content; lib/clipcheck.js). It only reports: nothing is ever remade because of the result.
      if (j.status === "completed" && !job.quality && settings.get().qcTechnical !== false) {
        try { job.quality = await checkClip(await ensureVideo(id), { FFMPEG, cacheDir: path.join(STORE, "work", "qc"), expect: job.expect }); }
        catch (e) { job.quality = { status: "unchecked", verdict: "ok", issues: [], error: e.message }; }
        history.put(id, { quality: job.quality });
      }
      // remember how it went (once; face swaps and other jobs not recorded at submit are recorded here)
      if (j.status === "completed" || j.status === "failed") {
        { const q = job.quality, bad = j.status === "failed" || (q && q.status === "fail"); // the video model's attempt, for the Intelligence agent
          learnSafe({ agent: "video", task: job.feature || "clip", model: job.model, ok: !bad, cost, what: bad ? (job.error || (q.issues || []).filter((i) => i.severity !== "info").map((i) => i.problem).join("; ") || "the clip check failed") : null }); }
        try { intel.finish(id, { status: j.status, error: job.error, cost, quality: job.quality }, { feature: job.feature, model: job.model, provider: job.provider, prompt: history.get(id)?.title, duration: history.get(id)?.duration, resolution: history.get(id)?.res, t: job.startedAt }); }
        catch (e) { console.error("intelligence finish:", e.message); }
      }
      jobs.set(id, job);
      if (history.get(id) || j.status === "completed") history.put(id, { kind: history.get(id)?.kind || FEATURE_KIND[job.feature] || "clip", model: job.model, status: j.status, error: job.error, cost, url: `/api/video/${id}`, thumb: `/api/video/${id}/thumb.jpg`, ...(history.get(id) ? {} : { title: "Fetched job " + id.slice(-8) }) });
      const ty = MODELS[job.model]?.typical;
      return send(res, 200, {
        status: job.status,
        stage: stage(job),
        elapsed: Math.round((Date.now() - job.startedAt) / 1000),
        typical: ty || null,
        cost,
        estimated: !j.usage?.cost && cost != null,
        error: job.error,
        videoUrl: job.status === "completed" ? `/api/video/${id}` : null,
        quality: job.quality || null,
      });
    }

    // ---- stop a clip that is still being made (Story's Stop button) ----
    if (req.method === "POST" && (m = url.pathname.match(/^\/api\/jobs\/([\w-]+)\/cancel$/))) {
      const id = m[1], job = jobs.get(id);
      if (!job) return send(res, 404, { error: "No job with that ID." });
      if (["completed", "failed", "cancelled"].includes(job.status)) return send(res, 200, { cancelled: false, status: job.status, note: "It had already finished." });
      const out = await providers.cancel(id, job).catch((e) => ({ cancelled: false, note: e.message }));
      if (out.cancelled) { job.status = "cancelled"; job.error = "Stopped"; jobs.set(id, job); if (history.get(id)) history.put(id, { status: "cancelled", error: "Stopped before it finished" }); try { intel.finish(id, { status: "cancelled", cost: 0 }); } catch {} }
      return send(res, 200, out);
    }
    // ---- the Director: picks the model and the process for the best quality within the budget ----
    if (req.method === "POST" && url.pathname === "/api/director") {
      const b = await readBody(req);
      const st = settings.get();
      const page = String(b.page || "clip");
      const budget = Number(b.budget) > 0 ? Math.min(50, Number(b.budget)) : (st.directorBudget || {})[page] ?? null;
      const theme = ["clip", "story"].includes(page) ? themes.get(st.themeId) : null; // the look is only used on Single clip and Story
      const talkH = hing.isHinglish(req) && b.speech === true; // Hindi mode, Story with narration off: the clips speak
      const reqD = {
        page, prompt: String(b.prompt || "").slice(0, 2000), aspect: ["9:16", "16:9", "1:1"].includes(b.aspect) ? b.aspect : "9:16",
        duration: Number(b.duration) || null, resolution: ["480p", "720p", "1080p"].includes(b.resolution) ? b.resolution : "720p",
        audio: b.audio === false ? false : b.audio === true ? true : undefined, startPicture: !!b.startPicture, budget, hinglish: hing.isHinglish(req), speech: talkH,
        film: page === "story" && b.film && typeof b.film === "object" ? { length: Number(b.film.length) || null } : undefined,
        theme: [theme ? `${theme.name} look: ${theme.style}` : typeof b.style === "string" ? b.style.slice(0, 200) : "", ["clip", "story"].includes(page) && st.character ? "main character: " + st.character.slice(0, 200) : ""].filter(Boolean).join("; ") || null,
        scenes: Array.isArray(b.scenes) ? b.scenes.slice(0, 40).map((s) => ({ title: String(s.title || "").slice(0, 80), prompt: String(s.prompt || "").slice(0, 600), seconds: Number(s.seconds) || 4, key: !!s.key,
          ...(shots.SHOT_TYPES[s.shot] ? { shot: s.shot } : {}), ...(s.speaking ? { speaking: true } : {}), ...(s.sound ? { sound: true } : {}), ...(s.energy === "high" ? { energy: "high" } : {}), ...(Number(s.minSeconds) > 0 ? { minSeconds: Math.min(15, Math.ceil(Number(s.minSeconds))) } : {}) })) : undefined,
      };
      // models that have enough judged shots here carry their measured record, so the choice can use it
      const measured = intel.adjustments();
      const catalog = Object.fromEntries(Object.entries(await liveModels()).map(([id, m]) => [id, measured[id] ? { ...m, history: measured[id] } : m]));
      const available = (m) => m.live !== false || providers.pickRoute(m.id, { orAvailable: false }).provider !== "openrouter";
      const brainModel = st.directorModel || "google/gemini-3.5-flash";
      const callBrain = async (messages) => {
        const r = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(),
          body: JSON.stringify({ model: brainModel, max_tokens: 6000, temperature: 0, reasoning: { effort: "low" }, response_format: { type: "json_object" }, messages }),
          signal: AbortSignal.timeout(45000) }, { retries: 1 }).catch((e) => { throw new Error(e.name === "TimeoutError" ? "Director brain timed out" : e.message); });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error?.message || `Director brain failed (${r.status})`);
        logSpend("Director", j.usage?.cost, brainModel);
        return { text: j.choices?.[0]?.message?.content || "", cost: j.usage?.cost || 0 };
      };
      try {
        const out = await director.decide(reqD, { catalog, available, callBrain, cache: b.fresh ? null : directorCache });
        // shadow mode: what the model router would pick for the same request, recorded beside the Director's plan. It
        // changes nothing that is made (lib/intelligence/model-router.js)
        if (reqD.page === "story" && (reqD.scenes || []).length) {
          try {
            const shadow = modelRouter.planScenes(catalog, reqD, { perf: intel.performance(), available });
            routerLog.add({ page: reqD.page, scenes: reqD.scenes.length, seconds: Math.round(reqD.scenes.reduce((t, s) => t + (s.seconds || 4), 0)), director: out.cost && out.cost.total,
              directorModels: [...new Set(out.plan.scenes.map((s) => s.model))], router: shadow.expected, max: shadow.max, premium: shadow.premium, needsDecision: shadow.needsDecision,
              picks: shadow.scenes.map((s) => ({ model: s.model, cost: s.cost, difficulty: s.difficulty, category: s.category, source: s.source, reason: s.reason })) });
            out.shadow = { expected: shadow.expected, max: shadow.max, premium: shadow.premium };
          } catch (e) { console.warn("model router (shadow):", e.message); }
        }
        return send(res, 200, { ...out, brain: brainModel });
      } catch (e) { return send(res, e.status || 502, { error: e.message }); }
    }

    // ---- History: everything made, across features ----
    if (req.method === "GET" && url.pathname === "/api/history") {
      const q = url.searchParams, ts = (k) => (q.get(k) ? Date.parse(q.get(k)) || undefined : undefined);
      return send(res, 200, { items: history.list({ q: q.get("q"), kind: q.get("kind") || undefined, status: q.get("status") || undefined, from: ts("from"), to: ts("to") && ts("to") + 86399999, limit: Number(q.get("limit")) || 200, replaced: false }) }); // a remade shot shows once
    }
    if ((m = url.pathname.match(/^\/api\/history\/([\w-]+)$/))) {
      const rec = history.get(m[1]);
      if (!rec) return send(res, 404, { error: "Not in history." });
      if (req.method === "DELETE") {
        history.del(m[1]);
        jobs.delete(m[1]);
        for (const f of [path.join(VIDEO_CACHE, m[1] + ".mp4"), path.join(VIDEO_CACHE, m[1] + ".jpg")]) { try { fs.unlinkSync(f); } catch {} }
        return send(res, 200, { ok: true });
      }
      if (req.method === "PATCH") { // rename, or a 1-5 rating for later model suggestions
        const b = await readBody(req);
        const rating = Number.isInteger(b.rating) && b.rating >= 1 && b.rating <= 5 ? b.rating : undefined, kept = typeof b.kept === "boolean" ? b.kept : undefined;
        if (rating || kept !== undefined) { try { intel.rate(rec.kind === "story" ? rec.retry?.body?.ids || [] : [rec.id], { rating, kept }); } catch (e) { console.error("intelligence rate:", e.message); } }
        // Next part on a video that has no story yet: it becomes part 1 of a new one
        const startStory = b.story === true && !rec.story ? { story: "ST-" + crypto.randomBytes(4).toString("hex").toUpperCase(), part: 1 } : {};
        return send(res, 200, history.put(m[1], { title: typeof b.title === "string" ? b.title : undefined, rating, kept, ...startStory }));
      }
    }
    if (req.method === "GET" && url.pathname === "/api/models") {
      const out = (await routedModels())
        .filter((x) => !(hing.isHinglish(req) && url.searchParams.has("speech")) || !x.audio || x.hindi); // Hindi mode + a talking clip: silent models stay, sound models must be Hindi-capable
      return send(res, 200, { models: out, default: modelsLib.DEFAULT_MODEL, providers: providers.configured() });
    }

    if ((req.method === "GET" || req.method === "HEAD") && (m = url.pathname.match(/^\/api\/video\/([\w-]+)$/))) {
      // iPhone Safari only plays video that answers byte-range requests with 206 + Content-Range. OpenRouter's
      // content endpoint doesn't reliably do that, so keep one copy on disk and serve ranges from it ourselves.
      let f;
      try { f = await ensureVideo(m[1]); } catch (e) { return send(res, e.status || 502, { error: "Couldn't load the video: " + e.message }); }
      return serveMp4(req, res, f, url.searchParams.has("download") ? "video.mp4" : false);
    }
    if (req.method === "GET" && (m = url.pathname.match(/^\/api\/video\/([\w-]+)\/thumb\.jpg$/))) {
      try { await ensureVideo(m[1]); } catch (e) { return send(res, e.status || 502, { error: e.message }); }
      return serveThumb(res, path.join(VIDEO_CACHE, m[1] + ".mp4"), path.join(VIDEO_CACHE, m[1] + ".jpg"));
    }

    // static files
    let file = path.join(__dirname, "public", url.pathname === "/" ? "index.html" : path.normalize(url.pathname));
    if (!path.extname(file) && fs.existsSync(file + ".html")) file += ".html"; // clean URLs: /shorts -> shorts.html (same as Cloudflare)
    if (!file.startsWith(path.join(__dirname, "public")) || !fs.existsSync(file)) { res.writeHead(404); return res.end("Not found"); }
    const MIME = { ".webp": "image/webp", ".ico": "image/x-icon", ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webmanifest": "application/manifest+json", ".mp3": "audio/mpeg", ".mjs": "text/javascript; charset=utf-8", ".wasm": "application/wasm" };
    // the 3D guide runs AI-written scene code in a sandboxed frame (no origin): it may read the public Three.js files, nothing else
    const open = url.pathname.startsWith("/vendor/three/") ? { "Access-Control-Allow-Origin": "*" } : {};
    // the camera's on-device AI (MediaPipe): the version or model name is in the path, so it is kept for a year
    const forever = /^\/(vendor\/mediapipe|models\/mediapipe)\//.test(url.pathname);
    res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream", "Cache-Control": forever ? "public, max-age=31536000, immutable" : "no-cache", ...open });
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    if (!(e.status < 500)) learnSafe({ agent: "server", task: url.pathname.replace(/\b[0-9a-f]{8,}\b|\/\d+/g, "/:id"), ok: false, what: e.message }); // a bug report when seen twice
    if (!res.headersSent) send(res, e.status || 500, { error: e.message });
  }
}

// The render_jobs table is created on first start (IF NOT EXISTS). Until the database answers (it may start after this
// service, or be briefly unreachable), keep trying with back-off instead of giving up.
async function whenQueueReady() {
  for (let wait = 1000; ; wait = Math.min(wait * 2, 30000)) {
    try { await renderQueue.migrate(); return; } catch (e) { console.error(`Render queue not reachable (${e.message}); trying again in ${wait / 1000} s`); }
    await new Promise((r) => setTimeout(r, wait));
  }
}
if (ROLE === "worker") {
  // a render worker serves /healthz (process up, for Railway's health check) and /health (queue health, from the
  // database) and pulls render jobs from the queue; it needs nothing else from the web service
  http.createServer(async (req, res) => {
    if (req.url.startsWith("/healthz")) return send(res, 200, { ok: true, role: "worker", rendering: renderSlot.activeJobs() });
    if (req.url.startsWith("/health")) return renderSlot.health().then((h) => send(res, 200, h), (e) => send(res, 503, { ok: false, error: e.message }));
    send(res, 404, { error: "This is a render worker." });
  }).listen(PORT, () => console.log(`Render worker (health on :${PORT}/healthz and /health)`));
  whenQueueReady().then(() => renderSlot.startWorker({ concurrency: Math.max(1, Number(process.env.RENDER_JOBS) || 2) }));
  // SIGTERM (redeploy, scale down): stop taking jobs, let running ones finish for RENDER_DRAIN_SEC, hand the rest back
  let stopping = null;
  const stop = () => stopping || (stopping = (async () => {
    console.log("Render worker stopping…");
    const left = await renderSlot.stopWorker(envInt("RENDER_DRAIN_SEC", 10) * 1000);
    if (left) console.log(`Render worker: ${left} job(s) handed back to the queue`);
    process.exit(0);
  })());
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
} else {
  server.listen(PORT, () => console.log(`Dashboard: http://localhost:${PORT}  (model: ${MODEL}, key ${KEY ? "loaded" : "MISSING"}, renders: ${QUEUE_ON ? "queued for render workers" : "in this process"})`));
  if (renderQueue) whenQueueReady().then(() => renderSlot.startWatcher());
}
