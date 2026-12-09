// What each video model can do for a film, and where VD0 knows it from. Nothing is assumed:
//   "listed"     the provider's live model list says so
//   "described"  the provider's own description says so; VD0 has not measured it
//   "measured"   VD0 generated clips with it, listened to them and counted how often the lines came out right
//   "unverified" nobody has shown it; VD0 does not rely on it
// The measured record (data/capabilities.json) is what lets a model's own voices be chosen automatically.
const fs = require("fs");
const path = require("path");

const NEED_TRIES = 3, NEED_RATE = 0.8, PASS = 0.7;
const file = (dir) => path.join(dir, "capabilities.json");
const read = (dir) => { try { return JSON.parse(fs.readFileSync(file(dir), "utf8")); } catch { return {}; } };
// one clip counts once, however often the film is stitched again
function record(dir, model, pass, clip) {
  const all = read(dir), x = all[model] || { tried: 0, passed: 0 };
  if (clip) { x.clips = x.clips || []; if (x.clips.includes(clip)) return x; x.clips = [...x.clips, clip].slice(-200); }
  x.tried++; if (pass) x.passed++; x.last = new Date().toISOString().slice(0, 10);
  all[model] = x;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file(dir), JSON.stringify(all, null, 1));
  return x;
}
const measuredGood = (o) => !!o && o.tried >= NEED_TRIES && o.passed / o.tried >= NEED_RATE;

const yes = (value, source) => ({ value, source });
function describe(m, observed = {}) {
  const o = observed[m.id] || null;
  const native = typeof m.nativeAudio === "boolean" ? yes(m.nativeAudio, "listed") : yes(null, "unverified");
  const dialogue = o && o.tried >= NEED_TRIES ? yes(measuredGood(o), "measured") : (m.tags || []).includes("dialogue+audio") ? yes(true, "described") : yes(null, "unverified");
  const inputs = m.inputs || [], vref = (m.tags || []).includes("video-reference");
  return {
    id: m.id, name: m.name,
    nativeAudio: native, dialogue, multipleSpeakers: yes(null, "unverified"),
    voiceReference: yes(null, "unverified"),
    audioInput: inputs.includes("audio") ? yes(true, "listed") : yes(null, "unverified"), // VD0 does not send audio to video models yet
    videoReference: inputs.includes("video") ? yes(true, "listed") : vref ? yes(true, "described") : yes(null, "unverified"),
    // a camera-only reference clip with a start frame: nobody has shown it for any model yet (lib/camera.js refuses it until it is measured)
    cameraReference: yes(null, "unverified"), startFrameWithVideoReference: yes(null, "unverified"),
    firstFrame: yes((m.frames || []).includes("first_frame"), "listed"), lastFrame: yes((m.frames || []).includes("last_frame"), "listed"),
    durations: m.durs, resolutions: m.res, record: o,
  };
}

// How one shot gets its sound. mode: "clip" (keep the shot's own sound whenever the model makes any), "auto" (the model's own voice only once it has proved itself), "external"
// (always the cast's voices), "native" (try the model's own voices; checked after generation, ours used if it fails)
function route(shot, model, { observed = {}, mode = "auto", narrated = false } = {}) {
  const lines = shot.lines || [], who = [...new Set(lines.map((l) => l.who))];
  const narration = narrated && String(shot.narration || "").trim();
  if (!lines.length) return narration ? { route: "narration", why: "narrator over the picture" } : { route: "ambient", why: "no one speaks" };
  const external = (why) => ({ route: "voice", why });
  if (mode === "external") return external("your choice: the cast's own voices");
  if (!model || describe(model, observed).nativeAudio.value !== true) return external(`${(model && model.name) || "this model"} is not listed as making sound`);
  if (narration) return external("the shot also has narration, which stays on its own track");
  if (mode === "native" || mode === "clip") return { route: "native", why: `trying ${model.name}'s own voices; checked after generation` };
  if (who.length === 1 && measuredGood(observed[model.id])) return { route: "native", why: `${model.name} said the lines correctly in ${observed[model.id].passed} of ${observed[model.id].tried} measured shots` };
  return external("keeps the same voice for a character in every shot");
}

// ---------- did the clip actually say the lines? ----------
const words = (t) => String(t || "").toLowerCase().replace(/[^\p{L}\p{M}\p{N} ']/gu, " ").split(/\s+/).filter(Boolean);
// share of the expected words that were heard, in order (longest common subsequence)
function heardShare(expected, heard) {
  const a = words(expected), b = words(heard);
  if (!a.length) return 1;
  let row = new Array(b.length + 1).fill(0);
  for (const w of a) { const next = [0]; for (let j = 1; j <= b.length; j++) next[j] = w === b[j - 1] ? row[j - 1] + 1 : Math.max(next[j - 1], row[j]); row = next; }
  return row[b.length] / a.length;
}

module.exports = { describe, route, record, read, heardShare, measuredGood, PASS, NEED_TRIES };
