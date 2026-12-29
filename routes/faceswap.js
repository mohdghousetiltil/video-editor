// Face swap from video (Poses & motion page, "Face swap" tab).
//
//   1. POST /api/swap/source   the user's video is cut to 15 s, shrunk to 720p and kept (with its sound) in work/swap/<token>.mp4
//   2. POST /api/swap          the video + a face picture (a saved influencer or an uploaded picture) go to a fal.ai video model that
//                              puts that person in place of the person in the video. The job is an ordinary external job (fal_...), so
//                              /api/jobs/<id>, /api/video/<id>, the spend log and History handle it like any other clip.
//
// Rules built in (this feature can be misused, so they are part of the mechanism, not an afterthought):
//   - the request must say the face is the user's own or used with the person's permission, and that the video may be used (consent:true)
//   - the provider's safety checkers are switched ON for the input and the output
//   - the monthly cap, the daily / weekly video limits and the confirm-spend dialog apply like for any video
//   - History records every swap as kind "swap" with the consent flag, and the output is never published anywhere by this app
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

// engines: what each fal.ai model does, what it costs and what it keeps
const ENGINES = {
  pixverse: { app: "fal-ai/pixverse/swap", name: "PixVerse Swap", perSec: () => Number(process.env.SWAP_PIXVERSE_PRICE || 0.05), keepsSound: true,   // measured: billed per second of video, not per video
    // keyframe_id: the frame the new face is lined up on; the page picks one with the person's eyes open (frame 1 is often a blink)
    input: (v, f, o = {}) => ({ video_url: v, image_url: f, mode: "person", resolution: "720p", original_sound_switch: true, keyframe_id: o.keyframe || 1, enable_safety_checker: true }) },
  // Kling O3 Edit: rebuilds the clip with the new person (real hair and skin, the clip's own light), keeps the sound, and can
  // also take things out of the shot when the user asks in their message. Tested 2026-12-25: far more real than PixVerse.
  // It takes 3 to 15 second clips of at least 720 px; anything else goes to PixVerse instead.
  kling: { app: "fal-ai/kling-video/o3/standard/video-to-video/edit", name: "Kling O3 Edit", perSec: () => Number(process.env.SWAP_KLING_PRICE || 0.126), keepsSound: true, minSecs: 3, minPx: 720,
    // a saved influencer goes in as a Kling "element" (a character): the front face picture plus the full-body and half-body
    // profiles, which keeps the face and body far closer to the real person than one picture does. An uploaded picture stays @Image1.
    input: (v, f, o = {}) => o.front ? { video_url: v, elements: [{ frontal_image_url: o.front, reference_image_urls: [f, ...(o.refs || [])].slice(0, 3) }], keep_audio: true, prompt: klingPrompt({ ...o, who: "@Element1" }) }
      : { video_url: v, image_urls: [f], keep_audio: true, prompt: klingPrompt(o) } },
  wan: { app: "fal-ai/wan/v2.2-14b/animate/replace", name: "Wan Animate Replace", perSec: () => Number(process.env.SWAP_WAN_PRICE || 0.08), keepsSound: false,
    input: (v, f) => ({ video_url: v, image_url: f, resolution: "720p", video_quality: "high", enable_safety_checker: true, enable_output_safety_checker: true }) },
};
const eyeVerdict = require("../lib/eye-verdict");
const faceLib = require("../lib/face");
const swapCheck = require("../lib/face/swap-check");
const FACE_PIC_COST = Number(process.env.SWAP_FACE_PIC_PRICE || 0.07); // the extra picture a face-only swap draws first
// what Kling is told: the person from the picture in place of the one in the clip, everything else as it was, plus what the user asked for
function klingPrompt(o = {}) {
  // Short, and the change first, the way the model's own examples are written: a long list of "keep everything exactly as in
  // the video" outweighed the one "replace" line, and the swap came back unchanged (27 Dec, the face still matched the owner).
  const keep = ["the movement, expressions and lip movement", "the camera and the room"];
  if (o.holding && !o.note) keep.push("the " + o.holding + " in the hand");
  if (o.sunglasses) keep.push("the sunglasses");
  const note = String(o.note || "").replace(/\s+/g, " ").trim().slice(0, 200);
  const ownClothes = /\bkeep\b[^.]{0,20}\b(clothes|outfit|dress|shirt|top)\b/i.test(note), who = o.who || "@Image1";
  return "Change the whole person in @Video1 into the person from " + who + ". Replace their face, hair, skin tone and body shape completely with " + who + "'s, " +
    (ownClothes ? "wearing the same clothes as the person in @Video1" : "wearing the clothes the person in " + who + " wears") + ". The original person's face must not remain in any frame. " +
    "Keep " + keep.join(", ") + ". It must look like real, unedited phone-camera footage: natural skin texture, no beauty filter." +
    (note ? " The user also asked: \"" + note + "\"." : "");
}
const estimate = (engine, secs) => { const e = ENGINES[engine]; return +(e.flat ? e.flat() : e.perSec() * Math.max(1, Math.ceil(secs))).toFixed(3); };

// Voice: the swapped person should sound like the new character, not like the person in the original video. It is the SAME voice (same
// words, timing, breathing, so the lips still match), with its pitch moved up for a woman or down for a man. Free: ffmpeg only, no model, no fee.
// Where the pitch lands comes from the influencer, inside a natural range, so the same influencer always sounds the same.
// "Real voice": a speech-to-speech voice changer (ElevenLabs on fal.ai). Same words, timing and feeling, but an actual woman's or man's voice, the
// same one every time for the same character. It costs about 0.3 dollars a minute (about 0.02 for a 4 second clip); nothing is generated from text.
const VOICES = {
  female: ["Rachel", "Bella", "Domi", "Elli", "Sarah", "Charlotte", "Alice", "Matilda", "Jessica", "Lily"],
  male: ["Adam", "Antoni", "Josh", "Arnold", "Sam", "Daniel", "Brian", "George", "Charlie", "Will"],
};
const VOICE_PER_MIN = () => Number(process.env.SWAP_VOICE_PRICE || 0.3);
// A character keeps ONE voice: the choice comes from a number made from the influencer (or the face picture), so every
// video of the same influencer gets the same voice and the same pitch, and a different influencer gets a different one.
function seededRnd(key) {
  let h = 2166136261;
  for (const ch of String(key)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return () => { h = (Math.imul(h ^ (h >>> 15), 2246822507) + 0x9e3779b9) >>> 0; return (h >>> 8) / 16777216; };
}
const pickVoice = (gender, rnd = Math.random) => { const pool = VOICES[gender] || VOICES.female; return pool[Math.floor(rnd() * pool.length)]; };
const voiceCostFor = (secs) => +(VOICE_PER_MIN() * Math.max(secs, 1) / 60).toFixed(4);

const RANGE_HZ = { female: [185, 230], male: [105, 138] };   // typical speaking pitch of the target voice
const MAX_SEMITONES = 8;                                      // further than this stops sounding like a person
const median = (a) => { a = a.slice().sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : null; };
// speaking pitch (Hz) of 16 kHz mono signed 16-bit audio: the median over the loud frames; null when nothing voiced
function estimateF0(pcm) {
  const s = new Int16Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.length / 2)), FR = 640, hits = [];
  for (let st = 0; st + FR * 2 <= s.length; st += FR) {
    let e = 0; for (let i = 0; i < FR; i++) e += s[st + i] * s[st + i];
    if (e / FR < 4e5) continue;                               // quiet frame
    let bl = 0, bv = 0, e0 = 0; for (let i = 0; i < FR; i += 2) e0 += s[st + i] * s[st + i];
    for (let lag = 40; lag < 320; lag++) { let c = 0; for (let i = 0; i + lag < FR; i += 2) c += s[st + i] * s[st + i + lag]; if (c > bv) { bv = c; bl = lag; } }
    if (bl && bv > 0.35 * e0) hits.push(16000 / bl);          // clearly periodic = voiced
  }
  return hits.length >= 5 ? median(hits) : null;
}
// how many semitones to move a voice at srcHz so it lands in the target gender's range (0 = leave it); jitter makes each run different
function pitchShift(srcHz, gender, rnd = Math.random) {
  const [lo, hi] = RANGE_HZ[gender] || RANGE_HZ.female, target = lo + rnd() * (hi - lo);
  // use 80 to 100 percent of the move, so two videos never get the same pitch even when the move is at its limit
  const k = 0.8 + 0.2 * rnd();
  if (!srcHz) return (gender === "male" ? -5 : 6) * k;                                      // unknown voice: a typical shift
  return Math.max(-MAX_SEMITONES, Math.min(MAX_SEMITONES, 12 * Math.log2(target / srcHz))) * k;
}
// the audio filter: rubberband (pitch and formants move together, which is what makes it read as another person); asetrate when it is missing
const pitchFilter = (st, hasRubberband = true) => {
  const r = Math.pow(2, st / 12);
  return hasRubberband ? `rubberband=pitch=${r.toFixed(4)}:formant=shifted:transients=smooth` : `asetrate=44100*${r.toFixed(4)},aresample=44100,atempo=${(1 / r).toFixed(4)}`;
};
// "female" / "male" from the influencer's description, else null
const genderFromText = (t) => { t = String(t || "").toLowerCase(); const f = /\b(woman|girl|female|lady|she|her|feminine)\b/.test(t), m = /\b(man|boy|male|guy|he|his|masculine)\b/.test(t); return f && !m ? "female" : m && !f ? "male" : null; };

// The person to swap, as a box in the frame (0..1, chosen on the page). Only that part of the video goes to the model, so the
// model sees one person and cannot pick the wrong one; the result is pasted back over the original with a soft edge.
// Returns pixel numbers (even, as x264 needs) or null when the box is missing or not sensible.
function cropPixels(c, W, H) {
  if (!c || typeof c !== "object" || !W || !H) return null;
  const n = ["x", "y", "w", "h"].map((k) => Number(c[k]));
  if (n.some((v) => !Number.isFinite(v) || v < 0 || v > 1)) return null;
  const [x, y, w, h] = n;
  if (w < 0.15 || h < 0.15 || x + w > 1.001 || y + h > 1.001) return null;
  const ev = (v) => Math.max(0, Math.floor(v / 2) * 2);
  const px = { x: ev(x * W), y: ev(y * H), w: ev(w * W), h: ev(h * H) };
  px.w = Math.min(px.w, ev(W - px.x)); px.h = Math.min(px.h, ev(H - px.y));
  return px.w >= 64 && px.h >= 64 ? px : null;
}
// Size of the cut-out sent to the model: short side 720 (enough pixels for a face), but never past 1920 on the long side
// (PixVerse refuses anything larger) and never below 360 on the short side. Even numbers, as x264 needs.
function cutScale(w, h) {
  const short = Math.min(w, h), long = Math.max(w, h);
  const k = Math.max(360 / short, Math.min(720 / short, 1920 / long));
  const ev = (v) => Math.max(2, Math.round((v * k) / 2) * 2);
  return `scale=${ev(w)}:${ev(h)}`;
}
// The other people (boxes 0..1 of the frame, found on the page) to cover in the clip the model sees. Pixels, at most 6.
function hidePixels(list, W, H) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 6).map((c) => {
    const n = ["x", "y", "w", "h"].map((k) => Number(c && c[k]));
    if (n.some((v) => !Number.isFinite(v) || v < 0 || v > 1)) return null;
    const x = Math.round(n[0] * W), y = Math.round(n[1] * H), w = Math.min(W - x, Math.round(n[2] * W)), h = Math.min(H - y, Math.round(n[3] * H));
    return w >= 8 && h >= 8 ? { x, y, w, h } : null;
  }).filter(Boolean);
}
// the ffmpeg filter that pastes the swapped clip (input 1) back into the original (input 0) at the box, with a feathered edge
// on the sides that are inside the frame (an edge that touches the frame border stays hard, nothing to blend there).
// hide: the covered people (frame pixels); the original stays there, the model only saw a grey box. The hole is drawn at its
// exact size AFTER the wide soft edge of the swap area is made, with only a narrow soft edge of its own (a few pixels): a wide one
// shows a see-through ghost of what the model drew there over the covered person.
// Captions: inside each caption box (frame pixels), the original's letter pixels (the bright fill, grown by 4 px to take the
// dark outline too) are put back on top, so burned-in subtitles read exactly as before instead of being redrawn.
const LETTER = (() => {
  // bright caption colours: near-white, or yellow / orange. Inside a caption box only, so a white thing in the scene there is
  // simply the original background coming back, which is what was there anyway.
  const F = `(gt(r(X,Y),185)*gt(g(X,Y),185)*gt(b(X,Y),185)+gt(r(X,Y),170)*gt(g(X,Y),90)*lt(b(X,Y),120)*gt(r(X,Y)-b(X,Y),90))`;
  return `255*gt(${F},0)`;
})();
function captionStage(boxes, inLabel, origLabels, outLabel) {
  return boxes.map((t, k) => {
    const from = k ? `c${k}` : inLabel, to = k === boxes.length - 1 ? outLabel : `c${k + 1}`;
    return `[${origLabels[k]}]crop=${t.w}:${t.h}:${t.x}:${t.y},format=gbrp,split[tc${k}][tq${k}];` +
      `[tq${k}]geq=r='${LETTER}':g='${LETTER}':b='${LETTER}',format=gray,dilation,dilation,dilation,dilation,gblur=sigma=0.8[tm${k}];` +
      `[tc${k}][tm${k}]alphamerge[ta${k}];[${from}][ta${k}]overlay=${t.x}:${t.y}[${to}]`;
  }).join(";");
}
function pasteFilter(b, W, H, fps = 24, hide = [], text = []) {
  const F = Math.max(4, Math.round(Math.min(b.w, b.h) * 0.06));
  const L = b.x > 0 ? F : 0, T = b.y > 0 ? F : 0, R = b.x + b.w < W ? F : 0, B = b.y + b.h < H ? F : 0;
  const holes = hide.map((r) => ({ x: r.x - b.x, y: r.y - b.y, w: r.w, h: r.h })).filter((r) => r.x < b.w && r.y < b.h && r.x + r.w > 0 && r.y + r.h > 0)
    .map((r) => `,drawbox=x=${r.x}:y=${r.y}:w=${r.w}:h=${r.h}:color=black:t=fill`).join("");
  return `[1:v]fps=${fps},scale=${b.w}:${b.h},setsar=1,format=yuva420p[s];` +
    `color=c=black:s=${b.w}x${b.h}:r=${fps},format=gray,drawbox=x=${L}:y=${T}:w=${b.w - L - R}:h=${b.h - T - B}:color=white:t=fill,boxblur=${Math.max(1, Math.floor(F / 2))}:2${holes}${holes ? ",gblur=sigma=2.5" : ""}[m];` +
    (text.length
      ? `[0:v]split=${text.length + 1}[base]${text.map((_, k) => `[o${k}]`).join("")};[s][m]alphamerge[sa];[base][sa]overlay=${b.x}:${b.y}:shortest=1:format=auto[comp];` +
        captionStage(text, "comp", text.map((_, k) => `o${k}`), "capt") + `;[capt]format=yuv420p[v]`
      : `[s][m]alphamerge[sa];[0:v][sa]overlay=${b.x}:${b.y}:shortest=1:format=auto,format=yuv420p[v]`);
}

module.exports = function swapRoutes(ctx) {
  const { spawn } = require("child_process");
  const { STORE, API, send, readBody, run, spend, serveMp4, mediaDuration, history, jobs, imgFile, viewFile, frameToJpeg, providers, fetchLink, FFMPEG, orFetch, orHeaders, ensureVideo, readInf, hasAudio, takes, isGuest } = ctx;
  const genderCache = new Map();
  // who is speaking now: the influencer's description first, else a quick look at the picture (a fraction of a cent)
  async function faceGender(influencerId, faceDataUrl) {
    const key = influencerId || String(faceDataUrl).slice(-64);
    if (genderCache.has(key)) return genderCache.get(key);
    let g = null;
    try { const inf = influencerId && readInf().find((x) => x.id === influencerId); g = genderFromText(inf && (inf.gender || inf.desc)); } catch {}
    if (!g) {
      try {
        const r = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(), body: JSON.stringify({ model: process.env.DESCRIBE_MODEL || "nvidia/nemotron-3.5-super-vl", max_tokens: 20, reasoning: { enabled: false },
          messages: [{ role: "user", content: [{ type: "text", text: "Does the person in this picture present as female or male? Answer with exactly one word: female or male." }, { type: "image_url", image_url: { url: faceDataUrl } }] }] }) });
        const j = await r.json().catch(() => ({}));
        if (r.ok) { spend.log("Face swap", j.usage?.cost, "face-gender"); g = /\bmale\b/i.test(j.choices?.[0]?.message?.content || "") && !/female/i.test(j.choices?.[0]?.message?.content || "") ? "male" : "female"; }
      } catch {}
    }
    g = g || "female";
    genderCache.set(key, g);
    return g;
  }
  const DIR = path.join(STORE, "work", "swap");
  fs.mkdirSync(DIR, { recursive: true });
  const MAX_UPLOAD = 100 * 1024 * 1024, MAX_VIDEO_FILE = 24 * 1024 * 1024; // the file travels to fal.ai inside the request
  const file = (t) => path.join(DIR, t + ".mp4");
  // width x height of a video, from ffmpeg's description of it
  const videoDims = (f) => new Promise((resolve) => {
    const pr = spawn(FFMPEG, ["-hide_banner", "-i", f]); let err = "";
    pr.stderr.on("data", (d) => (err += d)); pr.on("error", () => resolve(null));
    pr.on("close", () => { const m = err.match(/Video:.*?, (\d{2,5})x(\d{2,5})/); resolve(m ? { W: +m[1], H: +m[2] } : null); });
  });
  const dataUrlOf = (f) => `data:image/${path.extname(f).slice(1).replace("jpg", "jpeg")};base64,` + fs.readFileSync(f).toString("base64");

  // a look at a few frames before a swap: which one to build the new face on (the model copies closed eyes from it),
  // whether sunglasses hide the eyes, and what is in the person's hand (the model invents it otherwise)
  // the source video's face, followed frame by frame (lib/face/face_track.py), measured once and kept beside the video
  const trackFile = (token) => path.join(DIR, token + ".track.json");
  async function sourceTrack(token) {
    try { return JSON.parse(fs.readFileSync(trackFile(token), "utf8")); } catch {}
    const t = await faceLib.track(file(token), [], { fps: 6, max: 120 });
    if (!t.error) fs.writeFile(trackFile(token), JSON.stringify(t), () => {});
    return t;
  }
  async function lookAt(token) {
    const measuring = sourceTrack(token).catch(() => null); // runs beside the AI look, free
    const secs = await mediaDuration(file(token)), n = Math.min(8, Math.max(1, Math.floor(secs * 3))), frames = [];
    for (let i = 0; i < n; i++) {
      const no = Math.min(Math.max(1, Math.floor(secs * 24) - 1), 1 + Math.floor(((i + 0.5) * secs * 24) / n));
      const jpg = path.join(DIR, token + ".look-" + i + "-" + crypto.randomBytes(3).toString("hex") + ".jpg");
      try {
        await run(["-y", "-ss", ((no - 1) / 24).toFixed(3), "-i", file(token), "-frames:v", "1", "-update", "1", "-vf", "scale=384:-2", "-q:v", "5", jpg], DIR);
        frames.push({ no, url: dataUrlOf(jpg) });
      } catch { /* that moment is skipped */ } finally { fs.unlink(jpg, () => {}); }
    }
    if (!frames.length) throw new Error("no frames could be read");
    const content = [{ type: "text", text: `These are ${frames.length} numbered frames from one selfie video. Look at every frame, including the eyelids: eyes that look down or are half shut are not open. Answer with JSON only: {"eyes": [<one entry for EVERY frame: {"frame": <number>, "openness": <0 to 1, 0 = shut or hidden, 1 = both eyes wide open and looking at the camera>, "confidence": <0 to 1, how sure you are, low if the face is small, blurred, turned away or covered>}>], "sunglasses": <true if the person wears sunglasses or dark glasses that hide the eyes, in most frames>, "holding": "<food, drink or any other object the person holds in their hand in ANY of the frames, even only one, in a few words with its colour; empty if their hands are empty in all of them>", "holdingFrame": <number of the frame where that object and the person's face are both most clearly visible, or 0>, "hands": <true if a hand or arm of the person shows in ANY frame, also one reaching in from the edge of the picture>, "handsFrame": <number of the frame where the face and the most of that hand and arm, with its sleeve, are visible together, or 0>}` }];
    frames.forEach((f, i) => content.push({ type: "text", text: `Frame ${i + 1}:` }, { type: "image_url", image_url: { url: f.url } }));
    const r = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(), body: JSON.stringify({ model: process.env.SWAP_CHECK_MODEL || "google/gemini-3.1-flash-lite", max_tokens: 700, reasoning: { effort: "low" }, messages: [{ role: "user", content }] }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error?.message || "check failed " + r.status);
    spend.log("Face swap", j.usage?.cost, "frame-check");
    const got = JSON.parse((String(j.choices?.[0]?.message?.content || "").match(/\{[\s\S]*\}/) || ["{}"])[0]);
    let holding = String(got.holding || "").replace(/\s+/g, " ").trim().slice(0, 100);
    if (/^(|none|nothing|empty|n\/a|no( object| item)?|nothing held|hands? (is |are )?empty)\.?$/i.test(holding)) holding = "";
    const hands = got.hands === true;
    // with something in the hand, or hands in the shot, the new person is built on a frame that shows them
    // the frame with the surest open eyes; used when nothing is held, and also reported so a weak result can fall back to sunglasses
    const eye = eyeVerdict.bestFrame(got.eyes, frames.length);
    // measured: the frame with the eyes most open and the face toward the camera (eye contrast and the five landmarks), and
    // sunglasses from the colour round the eyes. The AI's look is kept where measuring can't see (what is in the hand)
    const tr = await measuring, kf = tr && !tr.error ? swapCheck.keyframes(tr) : { measured: false, frames: [] };
    const sunglasses = got.sunglasses === true || kf.sunglasses === true;
    const best = kf.frames[0];
    const f = (holding && frames[Math.round(Number(got.holdingFrame)) - 1]) || (hands && frames[Math.round(Number(got.handsFrame)) - 1]) || (best && { no: best.frame }) || frames[eye.frame - 1] || frames[Math.floor(frames.length / 2)];
    // eyesUnsure: no frame shows the eyes open with enough confidence, so the model could only invent them (and often draws them shut)
    const eyesUnsure = !sunglasses && (kf.measured ? kf.eyesUnsure && !eye.confident : !eye.confident);
    // checked before anything is paid: a swap only works when the face is clearly in the video, so a take where it mostly is not
    // is stopped here with the reason (measured on the device's frames, free), instead of paying for a swap that comes back unchanged
    const seen = kf.measured && tr && tr.summary ? tr.summary.found / Math.max(1, tr.summary.sampled) : null;
    const blocked = seen === null ? null : seen < 0.15 ? "No face was found in this video. Record again facing the camera, in good light, with nothing in front of your face. Nothing was charged."
      : seen < 0.5 ? "Your face is visible in only " + Math.round(seen * 100) + "% of this video, so the swap would likely come back unchanged. Record again with your face in view the whole time. Nothing was charged." : null;
    return { keyframe: f.no, sunglasses, eyesUnsure, eyes: { openness: eye.openness, confidence: eye.confidence }, holding, hands, ...(blocked ? { blocked } : {}),
      measured: kf.measured ? { frame: best ? best.frame : null, open: best ? best.open : null, covered: kf.covered, faces: tr.summary.found + " of " + tr.summary.sampled } : null };
  }

  // looks at the picture the model drew: are both eyes open, and how sure is that? null when the check itself failed
  async function eyesIn(pic) {
    try {
      const r = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(), body: JSON.stringify({ model: process.env.SWAP_CHECK_MODEL || "google/gemini-3.1-flash-lite", max_tokens: 120, reasoning: { effort: "low" },
        messages: [{ role: "user", content: [{ type: "text", text: 'Look at the main person\'s eyes in this picture. Answer with JSON only: {"openness": <0 to 1, 0 = shut, hidden or looking down, 1 = both eyes clearly and fully open>, "confidence": <0 to 1, how sure you are; low if the face is small, blurred or turned away>}' }, { type: "image_url", image_url: { url: pic } }] }] }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return null;
      spend.log("Face swap", j.usage?.cost, "eye-check");
      return JSON.parse((String(j.choices?.[0]?.message?.content || "").match(/\{[\s\S]*\}/) || ["{}"])[0]);
    } catch { return null; }
  }
  // draws the frame; when the eyes in it are not confidently open (and no sunglasses were asked for), it is drawn once more with sunglasses
  async function drawChecked(token, at, face, part, holding, shades) {
    const pic = await faceOnBody(token, at, face, part, holding, shades);
    if (shades) return { pic, shaded: true };
    const e = await eyesIn(pic);
    if (!e || eyeVerdict.confident(e)) return { pic, shaded: false };
    console.warn("face swap: eyes not confidently open (" + eyeVerdict.unit(e.openness).toFixed(2) + " / " + eyeVerdict.unit(e.confidence).toFixed(2) + "), redrawing with sunglasses");
    return { pic: await faceOnBody(token, at, face, part, holding, true), shaded: true };
  }

  // one frame of the video with the new person drawn in: only their face, or (holding) all of them with the object kept as it is
  async function faceOnBody(token, at, face, part = "face", holding = "", shades = false) {
    const jpg = path.join(DIR, token + ".frame-" + crypto.randomBytes(4).toString("hex") + ".jpg");
    let frame, dims;
    try {
      await run(["-y", "-ss", at.toFixed(3), "-i", file(token), "-frames:v", "1", "-update", "1", "-q:v", "3", jpg], DIR);
      frame = dataUrlOf(jpg); dims = await videoDims(file(token));
    } finally { fs.unlink(jpg, () => {}); }
    const model = process.env.FACE_PIC_MODEL || "google/gemini-3.1-flash-image";
    // when the eyes cannot be shown open with confidence, the new person wears dark sunglasses instead of having eyes that come out shut
    const shadesText = shades ? " The person wears dark sunglasses that fully cover both eyes, the same pair in every frame; do not draw their eyes." : "";
    const prompt = (part !== "face" ? "Edit image 1. Replace the main person with the person in image 2: their face, hair, body and clothes. Image 1 decides the pose: the result must line up with image 1 when laid over it, with the same gesture, the same head angle, framing, lighting and background. Image 2 is only for how the person looks; never copy its pose. " +
      "Every hand and arm in image 1 belongs to the main person, also one reaching in from the edge of the picture or close to the lens. Each stays exactly where it is, same size, same fingers, same gesture, also when blurred; never remove or lower one. Only change what it looks like: the skin tone and nails of the person in image 2, and their sleeve or bare arm as their clothes in image 2 have it. No sleeve, cuff, jacket, watch or ring from image 1 may remain. " +
      (holding ? `The person is holding: ${holding}. That object stays exactly as it is in image 1: same object, same shape, colours and texture, in the same place in the hand. ` : "") + (shades ? "Realistic smartphone photo." : "Realistic smartphone photo, eyes open.") :
      "Edit image 1. Image 2 is only a reference for a face. Replace only the face of the main person in image 1 with the face of the person in image 2 (same facial features, eyes, nose, mouth and face shape as image 2), matched to the head angle, expression and lighting of image 1. " +
      "Keep everything else from image 1 exactly as it is: the head and hair, the neck, body, body shape, clothes, hands, pose, framing and background. Take nothing else from image 2: not the body, not the clothes, not the hair, not the background. The result must look like image 1 with a different face and nothing else changed. Realistic photo, natural skin texture.") + shadesText;
    const r = await orFetch(`${API}/images`, { method: "POST", headers: orHeaders(), body: JSON.stringify({ model, prompt, n: 1, aspect_ratio: dims && dims.W > dims.H ? "16:9" : "9:16", input_references: [frame, face].map((url) => ({ type: "image_url", image_url: { url } })) }) }, { safe: false });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error?.message || "image model error " + r.status);
    spend.log("Face swap", j.usage?.cost, "face-picture");
    const d = j.data?.[0];
    if (!d?.b64_json) throw new Error("the image model returned no picture");
    return `data:${d.media_type || "image/png"};base64,${d.b64_json}`;
  }

  // ---------- Add Persona ----------
  const addLib = require("../lib/add-persona");
  const addFile = (id) => path.join(DIR, id + ".add.json");
  const addRead = (id) => { try { return /^[a-f0-9]{16}$/.test(id) ? JSON.parse(fs.readFileSync(addFile(id), "utf8")) : null; } catch { return null; } };
  const addSave = (r) => { r.updatedAt = Date.now(); fs.writeFileSync(addFile(r.id), JSON.stringify(r)); return r; };
  const addRunning = new Set();
  // what the page is shown: never the prompts or the model names (the owner sees what happens, not how it is asked)
  const addPublic = (r) => ({ id: r.id, token: r.token, influencerId: r.influencerId, name: r.name, action: r.action, secs: r.secs, stage: r.stage, previewsDone: r.previewsDone || 0,
    previewCount: r.n, W: r.W || null, H: r.H || null, error: r.error || null, plan: r.plan || null, rev: r.rev || 0, costs: { plan: addLib.planCost(r.secs), previews: addLib.previewsCost(r.secs), video: addLib.videoCost(r.secs) },
    storyboard: (r.board || []).map((f, k) => ({ at: f.at, moment: f.moment, persona: f.persona, frame: `/api/swap/add/${r.id}/frame/${k}.jpg?v=${r.rev || 0}`, preview: f.preview ? `/api/swap/add/${r.id}/preview/${k}.jpg?v=${r.rev || 0}` : null })),
    jobId: r.jobId || null, approvedAt: r.approvedAt || null, trimmed: (r.fullSecs || r.secs) > 15, check: r.check || null });
  const grab = (token, at, out, width) => run(["-y", "-ss", Math.max(0, at).toFixed(3), "-i", file(token), "-frames:v", "1", "-update", "1", ...(width ? ["-vf", `scale=${width}:-2`] : []), "-q:v", width ? "5" : "3", out], DIR);
  async function addPersonaPics(id) { // the persona's own pictures: the front face and the full body (the body tells the scene agent their size and build)
    const pics = [viewFile && viewFile(id, "front"), viewFile && viewFile(id, "full"), imgFile(id)].filter((f, i, a) => f && fs.existsSync(f) && a.indexOf(f) === i).slice(0, 2);
    return Promise.all(pics.map((f) => frameToJpeg(dataUrlOf(f))));
  }
  // the vision model's answer, from the same API the rest of the app uses
  async function addAsk(messages, label) {
    const model = process.env.ADD_PLAN_MODEL || (ctx.settings && ctx.settings.get().directorModel) || "google/gemini-3.5-flash";
    const r = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(), body: JSON.stringify({ model, max_tokens: 4000, reasoning: { effort: "medium" }, messages }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error?.message || "the scene model answered " + r.status);
    spend.log("Place persona", j.usage?.cost, label);
    return String(j.choices?.[0]?.message?.content || "");
  }
  // one storyboard picture: the real frame with the persona drawn in (the first one drawn is shown to the others, so all look like one person)
  async function addDraw(r, k, frameUrl, pics, first) {
    const model = process.env.FACE_PIC_MODEL || "google/gemini-3.1-flash-image";
    const refs = [frameUrl, pics[pics.length - 1] || pics[0], ...(first ? [first] : [])];
    const prompt = addLib.previewPrompt(r.plan, r.board[k], { name: r.name }) + (first ? " Image 3 shows the same person in another moment of this scene: keep them identical to it." : "");
    const res = await orFetch(`${API}/images`, { method: "POST", headers: orHeaders(), body: JSON.stringify({ model, prompt, n: 1, aspect_ratio: r.W > r.H ? "16:9" : "9:16", input_references: refs.map((url) => ({ type: "image_url", image_url: { url } })) }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error?.message || "the picture model answered " + res.status);
    spend.log("Place persona", j.usage?.cost, "storyboard");
    const d = j.data?.[0];
    if (!d?.b64_json) throw new Error("the picture model returned no picture");
    const out = path.join(DIR, `${r.id}.prev-${k}.jpg`);
    fs.writeFileSync(out, Buffer.from(d.b64_json, "base64"));
    return out;
  }
  async function addPreviews(r) {
    r.stage = "previews"; r.previewsDone = 0; r.board.forEach((f) => { delete f.preview; }); addSave(r);
    const pics = await addPersonaPics(r.influencerId), urls = r.board.map((f, k) => dataUrlOf(path.join(DIR, `${r.id}.orig-${k}.jpg`)));
    const key = Math.min(r.board.length - 1, 1); // the main moment is drawn first; the others follow it
    r.board[key].preview = await addDraw(r, key, urls[key], pics, null); r.previewsDone = 1; addSave(r);
    const first = dataUrlOf(r.board[key].preview);
    await Promise.all(r.board.map(async (f, k) => { if (k === key) return; f.preview = await addDraw(r, k, urls[k], pics, first); r.previewsDone++; addSave(r); }));
    r.rev = (r.rev || 0) + 1; r.stage = "ready"; addSave(r);
  }
  // the whole plan, in its real order; each stage is saved as it starts, so the page shows what is actually happening
  async function addPlan(r) {
    if (addRunning.has(r.id)) return; addRunning.add(r.id);
    try {
      r.error = null; r.stage = "frames"; r.plan = null; r.board = []; addSave(r);
      const times = addLib.sampleTimes(r.secs), frames = [], files = [];
      for (const at of times) { const f = path.join(DIR, `${r.id}.look-${frames.length}.jpg`); await grab(r.token, at, f, 448); files.push(f); frames.push({ at, url: dataUrlOf(f) }); }
      r.stage = "people"; addSave(r);
      const pics = await addPersonaPics(r.influencerId);
      if (!pics.length) throw new Error("this persona has no picture yet");
      let faces = null; // how many faces in each sampled frame (free; skipped when face matching is not set up here)
      try { const tmp = path.join(DIR, `${r.id}.ref.jpg`); fs.writeFileSync(tmp, Buffer.from(pics[0].split(",")[1], "base64")); const sc = await faceLib.score([tmp], files, { any: true }); fs.unlink(tmp, () => {}); if (sc.some((x) => !x.error || /No face/.test(x.error))) faces = sc.map((x) => x.faces || 0); } catch {}
      r.faces = faces;
      r.stage = "scene"; addSave(r);
      const inf = readInf().find((x) => x.id === r.influencerId) || {}, bioLine = (() => { try { return require("../lib/influencer-bio").line(inf.bio || {}); } catch { return ""; } })();
      const answer = await addAsk(addLib.agentMessages({ secs: r.secs, frames, persona: { name: r.name, bio: bioLine, pictures: pics }, action: r.action, faces, n: r.n, W: r.W, H: r.H }), "scene plan");
      files.forEach((f) => fs.unlink(f, () => {}));
      r.plan = addLib.readPlan(answer, r.secs, r.n);
      r.board = r.plan.storyboard.map((f) => ({ ...f }));
      for (let k = 0; k < r.board.length; k++) await grab(r.token, r.board[k].at, path.join(DIR, `${r.id}.orig-${k}.jpg`));
      if (!r.plan.feasible) { r.rev = (r.rev || 0) + 1; r.stage = "ready"; addSave(r); return; } // the problem and a realistic alternative are shown; nothing is drawn
      await addPreviews(r);
    } catch (e) { r.stage = "failed"; r.error = String(e.message || e).slice(0, 300); addSave(r); console.error("add persona:", e.message); }
    finally { addRunning.delete(r.id); }
  }
  async function addRoutes(req, res, url) {
    const m = url.pathname.match(/^\/api\/swap\/add(?:\/([a-f0-9]{16}))?(?:\/(edit|previews|approve|frame|preview)(?:\/(\d)\.jpg)?)?$/);
    if (!m) return send(res, 404, { error: "Not found." });
    const [, id, act, k] = m;
    // the prices for a clip of this length, before anything is planned (the same numbers the steps charge against)
    if (req.method === "GET" && !id && !act) { const secs = Math.min(15, Math.max(3, Number(url.searchParams.get("secs")) || 10)); return send(res, 200, { plan: addLib.planCost(secs), previews: addLib.previewsCost(secs), video: addLib.videoCost(secs), previewCount: addLib.previewCount(secs) }); }
    if (req.method === "POST" && !id) {
      const b = await readBody(req);
      if (b.consent !== true) return send(res, 400, { error: "Confirm first that you may use this video and that the persona is yours." });
      if (!/^[a-f0-9]{24}$/.test(b.token || "") || !fs.existsSync(file(b.token))) return send(res, 400, { error: "Upload the video first." });
      const inf = /^[\w-]+$/.test(b.influencer_id || "") && readInf().find((x) => x.id === b.influencer_id);
      if (!inf || !imgFile(inf.id)) return send(res, 400, { error: "Choose one of your personas with a picture." });
      const action = String(b.action || "").replace(/\s+/g, " ").trim().slice(0, 600);
      if (action.length < 4) return send(res, 400, { error: "Say what the persona should do in the video." });
      const secs = await mediaDuration(file(b.token)), dims = await videoDims(file(b.token));
      if (!(secs >= 3)) return send(res, 400, { error: "That video is too short: it needs at least 3 seconds." });
      const lim = spend.videoBlock(addLib.planCost(Math.min(15, secs)), 0);
      if (lim) return send(res, 429, { error: lim, limit: true });
      const r = addSave({ id: crypto.randomBytes(8).toString("hex"), token: b.token, influencerId: inf.id, name: String(inf.name || "your persona").slice(0, 60), action, secs: +Math.min(15, secs).toFixed(2), fullSecs: +secs.toFixed(2), W: dims && dims.W, H: dims && dims.H, n: addLib.previewCount(Math.min(15, secs)), consent: true, createdAt: Date.now(), stage: "queued" });
      addPlan(r);
      return send(res, 202, addPublic(r));
    }
    const r = id && addRead(id);
    if (!r) return send(res, 404, { error: "That plan is no longer on the server. Start again." });
    if (req.method === "GET" && !act) return send(res, 200, addPublic(r));
    if (req.method === "GET" && (act === "frame" || act === "preview") && k != null) {
      const f = act === "frame" ? path.join(DIR, `${r.id}.orig-${k}.jpg`) : r.board?.[k]?.preview;
      if (!f || !fs.existsSync(f)) return send(res, 404, { error: "Not found." });
      res.writeHead(200, { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600" }); return fs.createReadStream(f).pipe(res);
    }
    if (req.method !== "POST") return send(res, 405, { error: "Not allowed." });
    if (addRunning.has(r.id)) return send(res, 409, { error: "Still working on the last step." });
    if (r.jobId && act !== "approve") { r.jobId = null; r.approvedAt = null; } // changing an approved plan unlocks it; the made video stays in History
    if (act === "edit") {
      const b = await readBody(req), action = String(b.action || "").replace(/\s+/g, " ").trim().slice(0, 600);
      if (action.length < 4) return send(res, 400, { error: "Say what the persona should do in the video." });
      const lim = spend.videoBlock(addLib.planCost(r.secs), 0); if (lim) return send(res, 429, { error: lim, limit: true });
      r.action = action; addSave(r); addPlan(r); return send(res, 202, addPublic(r));
    }
    if (act === "previews") {
      if (!r.plan || !r.plan.feasible) return send(res, 400, { error: "Make a plan that works first." });
      const lim = spend.videoBlock(addLib.previewsCost(r.secs), 0); if (lim) return send(res, 429, { error: lim, limit: true });
      addRunning.add(r.id);
      addPreviews(r).catch((e) => { r.stage = "failed"; r.error = String(e.message || e).slice(0, 300); addSave(r); }).finally(() => addRunning.delete(r.id));
      return send(res, 202, addPublic(r));
    }
    // approve: the plan is locked as it is and the video is made from it
    if (r.stage !== "ready" || !r.plan || !r.plan.feasible || !(r.board || []).every((f) => f.preview)) return send(res, 400, { error: "Wait for the storyboard first." });
    const ab = await readBody(req).catch(() => ({}));
    if (r.jobId && !(ab && ab.again === true)) return send(res, 200, addPublic(r)); // already approved: the same job, never a second one unless asked
    if (!providers.configured().fal) return send(res, 400, { error: "Making the video runs on fal.ai: add FAL_KEY on the server first." });
    const secs = Math.min(15, r.secs), est = addLib.videoCost(secs);
    const lim = spend.videoBlock(est, 0); if (lim) return send(res, 429, { error: lim, limit: true });
    // the persona's own picture, checked before anything is uploaded or paid (a persona deleted since the plan was made stops here)
    const fr = (viewFile && viewFile(r.influencerId, "front")) || imgFile(r.influencerId);
    if (!fr || !fs.existsSync(fr)) return send(res, 400, { error: r.name + " no longer has a picture, so the video can't be made. Pick the persona again. Nothing was charged." });
    let sendFile = file(r.token);
    try {
      // Kling takes 3 to 15 s of at least 720 px: a longer clip is its first 15 s (the plan covers only those), a smaller one is scaled up (free, ffmpeg)
      const small = r.W && r.H && Math.min(r.W, r.H) < 720;
      if (small || (r.fullSecs || r.secs) > 15) {
        sendFile = path.join(DIR, r.id + ".send.mp4");
        const vf = small ? (r.W < r.H ? "scale=720:-2:flags=lanczos" : "scale=-2:720:flags=lanczos") : "null";
        await run(["-y", "-i", file(r.token), "-vf", vf, "-t", secs.toFixed(3), "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-c:a", "aac", "-movflags", "+faststart", sendFile], DIR);
      }
      const up = async (f) => { const j = await frameToJpeg(dataUrlOf(f)); return providers.falUpload(Buffer.from(j.split(",")[1], "base64"), "image/jpeg", "ref.jpg"); };
      const more = ["full", "half"].map((v) => viewFile && viewFile(r.influencerId, v)).filter((f) => f && fs.existsSync(f));
      const [video, front, ...refs] = await Promise.all([providers.falUpload(fs.readFileSync(sendFile), "video/mp4", "source.mp4"), up(fr), ...more.slice(0, 2).map(up)]);
      const prompt = addLib.videoPrompt(r.plan, r.action, { name: r.name });
      // the same input Kling O3 Edit takes for a swap with a saved persona (ENGINES.kling): the clip, the persona as @Element1, the sound kept
      const out = await providers.submitFalApp(ENGINES.kling.app, { video_url: video, elements: [{ frontal_image_url: front, reference_image_urls: [front, ...refs].slice(0, 3) }], keep_audio: true, prompt });
      const hasSound = await hasAudio(file(r.token)).catch(() => false);
      const faceRef = path.join(DIR, r.id + ".qcref.jpg"); try { fs.copyFileSync(fr, faceRef); } catch {}
      jobs.set(out.id, { startedAt: Date.now(), status: "pending", model: ENGINES.kling.app, feature: "Place persona", ...out.job, ...(hasSound ? { voicePlan: { mode: "restore", source: file(r.token), seconds: secs } } : {}),
        addCheck: { plan: r.id, token: r.token, face: faceRef, at: r.board.map((f) => f.at).filter((t) => t < secs), secs, sound: hasSound }, estimate: est });
      history.put(out.id, { kind: "swap", mode: "add", persona: r.influencerId, title: ("Add " + r.name + ": " + r.action).slice(0, 140), model: ENGINES.kling.app, duration: Math.round(secs), status: "pending", provider: "fal", url: `/api/video/${out.id}`, thumb: `/api/video/${out.id}/thumb.jpg`, consent: true });
      try { ctx.intel && ctx.intel.record({ id: out.id, jobId: out.id, kind: "swap", task: "add-persona", feature: "Place persona", provider: "fal", model: ENGINES.kling.app, duration: Math.round(secs * 10) / 10, resolution: "720p", estimate: est, characterRefs: [r.influencerId], refVideos: 1, refImages: 1 + refs.length, settings: { previews: r.board.length, feasible: true, confidence: r.plan.confidence } }); } catch (e) { console.error("intelligence record:", e.message); }
      r.jobId = out.id; r.approvedAt = Date.now(); r.approvedRev = r.rev; addSave(r);
      return send(res, 202, addPublic(r));
    } catch (e) { return send(res, e.status || 502, { error: "The video could not be started: " + String(e.message).slice(0, 200) + ". Nothing was charged for the video." }); }
    finally { if (sendFile !== file(r.token)) fs.unlink(sendFile, () => {}); }
  }
  // after the video is made: measured, never judged by eye (lib/add-persona.js judge). Nothing is remade without the owner asking.
  async function addCheckStep(id, job) {
    const c = job.addCheck, vid = await ensureVideo(id), tmp = [];
    try {
      const at = c.at.length ? c.at : [c.secs / 2], outs = [], origs = [];
      for (const [i, t] of at.entries()) {
        const o = path.join(DIR, `${id.replace(/[^\w-]/g, "").slice(-20)}.qc-o-${i}.jpg`), s0 = path.join(DIR, `${id.replace(/[^\w-]/g, "").slice(-20)}.qc-s-${i}.jpg`);
        tmp.push(o, s0);
        await run(["-y", "-ss", t.toFixed(3), "-i", vid, "-frames:v", "1", "-update", "1", "-q:v", "3", o], DIR); outs.push(o);
        await run(["-y", "-ss", t.toFixed(3), "-i", file(c.token), "-frames:v", "1", "-update", "1", "-q:v", "3", s0], DIR); origs.push(s0);
      }
      const [now, was] = await Promise.all([faceLib.score([c.face], outs, { any: true }), faceLib.score([c.face], origs, { any: true })]);
      const frames = at.map((t, i) => ({ at: t, identity: now[i] && !now[i].error ? now[i].identity : null, faces: (now[i] && now[i].faces) || 0, was: (was[i] && was[i].faces) || 0 }));
      // how alike the two videos are overall (ffmpeg's SSIM on small copies): adding one person should leave most of the picture as it was
      let ssim = null;
      try {
        const log = await new Promise((resolve) => { const pr = spawn(FFMPEG, ["-hide_banner", "-i", vid, "-i", file(c.token), "-t", String(c.secs), "-lavfi", "[0:v]scale=320:-2,setsar=1[a];[1:v]scale=320:-2,setsar=1[b];[a][b]scale2ref[a2][b2];[a2][b2]ssim", "-f", "null", "-"]); let e = ""; pr.stderr.on("data", (d) => (e += d)); pr.on("close", () => resolve(e)); pr.on("error", () => resolve("")); });
        const mm = log.match(/All:([\d.]+)/); if (mm) ssim = Number(mm[1]);
      } catch {}
      const result = addLib.judge({ frames, ssim, secs: c.secs, outSecs: await mediaDuration(vid).catch(() => 0), sound: c.sound, outSound: await hasAudio(vid).catch(() => false) });
      c.result = result;
      try { history.put(id, { addCheck: result }); } catch {}
      const r = addRead(c.plan); if (r) { r.check = { job: id, ...result }; addSave(r); }
    } finally { for (const f of tmp) fs.unlink(f, () => {}); }
  }

  const handle = async function handle(req, res, url) {
    let m;
    // info for the page: which engines exist, what they cost, whether fal.ai is set up
    // Face swap page: is the person in this small picture a woman or a man? (only for people whose face the detector was unsure about)
    if (req.method === "POST" && url.pathname === "/api/swap/gender") {
      const b = await readBody(req);
      if (typeof b.image !== "string" || !/^data:image\/(jpeg|png|webp);base64,/.test(b.image) || b.image.length > 400000) return send(res, 400, { error: "Send a small picture." }), true;
      try {
        const r = await orFetch(`${API}/chat/completions`, { method: "POST", headers: orHeaders(), body: JSON.stringify({ model: process.env.DESCRIBE_MODEL || "nvidia/nemotron-3.5-super-vl", max_tokens: 20, reasoning: { enabled: false },
          messages: [{ role: "user", content: [{ type: "text", text: "Does the person in this picture present as female or male? Answer with exactly one word: female or male." }, { type: "image_url", image_url: { url: b.image } }] }] }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) return send(res, 502, { error: j.error?.message || "check failed" }), true;
        spend.log("Face swap", j.usage?.cost, "who-is-who");
        const t = String(j.choices?.[0]?.message?.content || "").toLowerCase();
        return send(res, 200, { gender: /female|woman/.test(t) ? "female" : /\bmale\b|\bman\b/.test(t) ? "male" : null }), true;
      } catch (e) { return send(res, 502, { error: e.message }), true; }
    }
    if (req.method === "POST" && url.pathname === "/api/swap/check") {
      const b = await readBody(req);
      if (!/^[a-f0-9]{24}$/.test(b.token || "") || !fs.existsSync(file(b.token))) return send(res, 400, { error: "Upload the video first." }), true;
      try { return send(res, 200, await lookAt(b.token)), true; } catch (e) { return send(res, 502, { error: String(e.message).slice(0, 200) }), true; }
    }
    if (req.method === "GET" && url.pathname === "/api/swap/engines") {
      return send(res, 200, { ready: !!providers.configured().fal, engines: Object.entries(ENGINES).map(([id, e]) => ({ id, name: e.name, keepsSound: e.keepsSound, price: e.flat ? { flat: e.flat() } : { perSecond: e.perSec() } })) }), true;
    }
    // the camera's recording goes from the browser straight to the bucket (lib/filmvault.js takeUpload), never through
    // this server; { direct: false } when the bucket is off or for a guest, and the page then uploads here as before
    if (req.method === "POST" && url.pathname === "/api/swap/upload") {
      const b = await readBody(req);
      if (!takes || (isGuest && isGuest())) return send(res, 200, { direct: false }), true;
      try {
        const up = await takes.takeUpload({ size: b.size, type: b.type });
        return send(res, 200, up ? { direct: true, ...up } : { direct: false }), true;
      } catch (e) { return send(res, e.status && e.status < 600 ? e.status : 502, { error: String(e.message).slice(0, 200) }), true; }
    }
    // the video: an upload, a take already in the bucket (?key=), or a link (Instagram, X, TikTok, YouTube, a direct MP4 ...) that the server fetches itself
    if (req.method === "POST" && (url.pathname === "/api/swap/source" || url.pathname === "/api/swap/link")) {
      const token = crypto.randomBytes(12).toString("hex");
      let raw = path.join(DIR, token + ".src"), dl = null, remote = false;
      const key = url.pathname === "/api/swap/source" ? url.searchParams.get("key") : null;
      if (key) {
        req.resume();
        const src = takes && !(isGuest && isGuest()) ? takes.takeSource(key) : null;
        if (!src) return send(res, 400, { error: "That recording is no longer there. Record it again." }), true;
        raw = src; remote = true;
      } else if (url.pathname === "/api/swap/link") {
        const b = await readBody(req);
        dl = path.join(DIR, "dl-" + token);
        try { raw = await fetchLink(b.url, dl, { maxMb: 150, ffmpeg: FFMPEG }); } catch (e) { fs.rm(dl, { recursive: true, force: true }, () => {}); return send(res, e.status || 400, { error: String(e.message).slice(-300) }), true; }
      } else {
        const chunks = []; let size = 0;
        for await (const c of req) { size += c.length; if (size > MAX_UPLOAD) return send(res, 413, { error: "Video too large (max 100 MB)." }), true; chunks.push(c); }
        if (!size) return send(res, 400, { error: "Empty upload." }), true;
        fs.writeFileSync(raw, Buffer.concat(chunks));
      }
      const whole = url.pathname === "/api/swap/link" && url.searchParams.get("whole") === "1"; // the owner's own posted video, kept whole (up to 60 s) for the camera
      const cleanup = () => {
        if (remote) { if (url.searchParams.get("last") === "1") takes.dropTake(key).catch(() => {}); } // the last part read: the take leaves the bucket
        else if (dl) fs.rm(dl, { recursive: true, force: true }, () => {}); else fs.unlink(raw, () => {});
      };
      try {
        // first 15 s, short side at most 720 px, the sound is kept (PixVerse hands it back), a size small enough to send inline
        // ?start=&len= takes one part of a longer recording (Core swaps those in parts of up to 15 s and joins them)
        const start = Math.min(600, Math.max(0, Number(url.searchParams.get("start")) || 0)), len = Math.min(whole ? 60 : 15, Math.max(1, Number(url.searchParams.get("len")) || (whole ? 60 : 15))); // whole: the owner's own posted video, up to 60 s, handed to the camera to swap in parts
        // from the bucket ffmpeg seeks before reading, so only the part it needs is fetched
        await run(["-y", ...(remote && start ? ["-ss", start.toFixed(3)] : []), "-i", raw, ...(!remote && start ? ["-ss", start.toFixed(3)] : []), "-t", len.toFixed(3), "-vf", "scale='if(lt(iw,ih),min(iw,720),-2)':'if(lt(iw,ih),-2,min(ih,720))',fps=24,format=yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-crf", "25", "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", file(token)], DIR);
      } catch (e) { cleanup(); return send(res, 400, { error: "Couldn't read that video: " + String(e.message).split(raw).join("the recording").slice(-160) }), true; }
      cleanup();
      if (fs.statSync(file(token)).size > (whole ? MAX_UPLOAD : MAX_VIDEO_FILE)) { fs.unlink(file(token), () => {}); return send(res, 413, { error: "That video is too heavy even after shrinking it. Try a shorter one." }), true; }
      return send(res, 200, { token, duration: await mediaDuration(file(token)), previewUrl: `/api/swap/source/${token}.mp4` }), true;
    }
    if (req.method === "GET" && (m = url.pathname.match(/^\/api\/swap\/source\/([a-f0-9]{24})\.mp4$/))) return serveMp4(req, res, file(m[1])), true;

    // the finished parts of a longer swap become one video
    if (req.method === "POST" && url.pathname === "/api/swap/join") {
      const b = await readBody(req), ids = Array.isArray(b.ids) ? b.ids.map(String) : [];
      if (ids.length < 2 || ids.length > 6 || ids.some((id) => !/^[\w-]+$/.test(id) || !jobs.has(id) || jobs.get(id).feature !== "Face swap")) return send(res, 400, { error: "Those are not the parts of one swap." }), true;
      const key = crypto.createHash("sha1").update(ids.join("|")).digest("hex").slice(0, 24), out = path.join(DIR, "joined-" + key + ".mp4");
      if (!fs.existsSync(out)) {
        const tmp = out + "." + crypto.randomBytes(3).toString("hex") + ".mp4";
        try {
          const files = [];
          for (const id of ids) files.push(await ensureVideo(id));
          const dims = (await videoDims(files[0])) || { W: 720, H: 1280 }, sound = [];
          for (const f of files) sound.push(await hasAudio(f).catch(() => false));
          const all = sound.every(Boolean);
          const graph = files.map((_, i) => `[${i}:v]scale=${dims.W}:${dims.H}:force_original_aspect_ratio=increase,crop=${dims.W}:${dims.H},fps=24,setsar=1,format=yuv420p[v${i}];` + (all ? `[${i}:a]aresample=44100[a${i}];` : "")).join("") +
            files.map((_, i) => `[v${i}]` + (all ? `[a${i}]` : "")).join("") + `concat=n=${files.length}:v=1:a=${all ? 1 : 0}[v]` + (all ? "[a]" : "");
          await run(["-y", ...files.flatMap((f) => ["-i", f]), "-filter_complex", graph, "-map", "[v]", ...(all ? ["-map", "[a]", "-c:a", "aac", "-b:a", "128k"] : []), "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-movflags", "+faststart", tmp], DIR);
          fs.renameSync(tmp, out);
        } catch (e) { fs.unlink(tmp, () => {}); return send(res, 502, { error: "The parts could not be joined: " + String(e.message).slice(-200) }), true; }
        history.put("swap_" + key, { kind: "swap", title: String(b.title || "Face swap").slice(0, 140), duration: Math.round((await mediaDuration(out)) || 0), status: "completed", url: `/api/swap/joined/${key}.mp4`, consent: true });
      }
      return send(res, 200, { url: `/api/swap/joined/${key}.mp4` }), true;
    }
    if (req.method === "GET" && (m = url.pathname.match(/^\/api\/swap\/joined\/([a-f0-9]{24})\.mp4$/))) return serveMp4(req, res, path.join(DIR, "joined-" + m[1] + ".mp4")), true;

    // ---------- Add Persona: bring a persona INTO the video (lib/add-persona.js has the steps and why) ----------
    // POST /api/swap/add                 {token, influencer_id, action, consent}  starts the plan: frames, people, scene, 2-4 previews
    // GET  /api/swap/add/<id>            where it is, and the plan and storyboard once ready
    // POST /api/swap/add/<id>/edit       {action}  new instructions: the plan and previews are made again
    // POST /api/swap/add/<id>/previews   new previews for the same plan
    // POST /api/swap/add/<id>/approve    the owner approved: the video is made (nothing is made before this)
    // GET  /api/swap/add/<id>/frame/<k>.jpg and /preview/<k>.jpg   the storyboard's real frame and its preview
    if (url.pathname === "/api/swap/add" || url.pathname.startsWith("/api/swap/add/")) return (await addRoutes(req, res, url)), true;
    if (req.method === "POST" && url.pathname === "/api/swap") {
      const b = await readBody(req);
      if (!providers.configured().fal) return send(res, 400, { error: "Face swap runs on fal.ai: add FAL_KEY on the server first." }), true;
      if (b.consent !== true) return send(res, 400, { error: "Confirm first that the face is yours (or you have that person's permission) and that you may use this video." }), true;
      let engine = ENGINES[b.engine] ? b.engine : "pixverse", E = ENGINES[engine];
      if (!/^[a-f0-9]{24}$/.test(b.token || "") || !fs.existsSync(file(b.token))) return send(res, 400, { error: "Upload the video first." }), true;
      // the face picture: a saved influencer, or an uploaded picture
      let face = null;
      // both engines replace the whole person, so the full-body profile (when made) shows them far better than a head-and-shoulders picture.
      // A face-only swap is the opposite: the reference must be the face alone. Given the full-body picture, the picture model copies
      // that body and its clothes onto the video's person and leaves the original face, which is the wrong half of the swap.
      if (/^[\w-]+$/.test(b.influencer_id || "") && imgFile(b.influencer_id)) face = dataUrlOf((viewFile && viewFile(b.influencer_id, b.part === "face" ? "front" : "full")) || imgFile(b.influencer_id));
      else if (typeof b.face === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(b.face) && b.face.length < 12e6) face = b.face;
      if (!face) return send(res, 400, { error: "Choose a saved persona with a picture, or upload a clear face picture." }), true;
      const secs = await mediaDuration(file(b.token));
      if (E.minSecs) { // a clip Kling cannot take (too short, too small) is swapped on PixVerse instead
        const dims = await videoDims(file(b.token));
        if (secs < E.minSecs || secs > 15 || (dims && Math.min(dims.W, dims.H) < E.minPx)) { engine = "pixverse"; E = ENGINES.pixverse; }
      }
      const note = engine === "kling" ? String(b.note || "").replace(/\s+/g, " ").trim().slice(0, 200) : "";
      // voice: "auto" (match the character, the same voice every time for the same influencer), "female", "male", or "keep" (the original voice)
      // the original video's sound is the default: the finished swap gets the exact original track back, whatever the engine
      const voiceMode = ["real", "auto", "female", "male", "keep"].includes(b.voice) ? b.voice : "keep";
      const hasSound = await hasAudio(file(b.token)).catch(() => false);
      let voicePlan = null, voiceCost = 0;
      const voiceKey = b.influencer_id && /^[\w-]+$/.test(b.influencer_id) ? "inf:" + b.influencer_id : "pic:" + crypto.createHash("sha1").update(face).digest("hex");
      if (hasSound && voiceMode === "real") {
        const gender = await faceGender(b.influencer_id, face);
        voicePlan = { mode: "real", gender, voice: pickVoice(gender, seededRnd(voiceKey)), source: file(b.token), seconds: secs };
        voiceCost = voiceCostFor(secs);
      } else if (hasSound && voiceMode !== "keep") {
        const gender = voiceMode === "auto" ? await faceGender(b.influencer_id, face) : voiceMode;
        voicePlan = { mode: "pitch", gender, key: voiceKey, source: file(b.token), seconds: secs };   // the pitch itself is worked out when the clip is ready
      } else if (hasSound) voicePlan = { mode: "restore", source: file(b.token), seconds: secs }; // the original sound, untouched (Wan returns silence; PixVerse re-encodes it)
      // part "face": only the face changes. A picture of the person from the video wearing the new face is drawn first,
      // and the swap is made with that picture, so the body and the clothes stay theirs.
      const faceOnly = b.part === "face";
      // something in the hand: a full-body swap is also made from a picture of this very frame, or the model invents the object
      const holding = String(b.holding || "").replace(/\s+/g, " ").trim().slice(0, 100);
      // sunglasses on the new person hide eyes the model cannot be trusted to open: asked for, or found by the frame check
      const shades = b.sunglasses === true;
      const drawFirst = engine !== "kling" && (faceOnly || !!holding || b.hands === true || shades); // Kling works from the influencer's own picture
      const est = estimate(engine, secs) + voiceCost + (drawFirst ? FACE_PIC_COST * (shades ? 1 : 2) : 0); // a picture with doubtful eyes is drawn once more, with sunglasses
      const lim = spend.videoBlock(est, 0);
      if (lim) return send(res, 429, { error: lim, limit: true }), true;
      // the chosen person: cut their part out of the video (scaled up so the model gets enough pixels), the rest stays as it is
      let crop = null, sendFile = file(b.token);
      if (b.crop || (Array.isArray(b.hide) && b.hide.length)) {
        const dims = await videoDims(file(b.token)), px = dims && cropPixels(b.crop || { x: 0, y: 0, w: 1, h: 1 }, dims.W, dims.H);
        const hide = dims ? hidePixels(b.hide, dims.W, dims.H) : [], text = dims ? hidePixels(b.text, dims.W, dims.H).slice(0, 4) : [];
        if (px) {
          const cut = path.join(DIR, b.token + ".crop-" + crypto.randomBytes(4).toString("hex") + ".mp4");
          const scale = cutScale(px.w, px.h);
          try {
            // everyone else is covered with plain grey first, so the model sees one person only
            const cover = hide.map((r) => `drawbox=x=${r.x}:y=${r.y}:w=${r.w}:h=${r.h}:color=0x808080:t=fill,`).join("");
            await run(["-y", "-i", file(b.token), "-vf", `${cover}crop=${px.w}:${px.h}:${px.x}:${px.y},${scale},setsar=1,format=yuv420p`, "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-c:a", "copy", "-movflags", "+faststart", cut], DIR);
            crop = { ...px, W: dims.W, H: dims.H, hide, text, source: file(b.token) }; sendFile = cut;
          } catch (e) { console.error("face swap crop:", e.message); } // the whole video is sent instead
        }
      }
      let frameNo = null;
      if (drawFirst) {
        frameNo = Number.isInteger(b.keyframe) && b.keyframe >= 1 && b.keyframe <= Math.ceil(secs * 24) ? b.keyframe : Math.min(12, Math.max(1, Math.floor(secs * 24)));
        try { face = (await drawChecked(b.token, (frameNo - 1) / 24, face, faceOnly ? "face" : "person", holding, shades)).pic; }
        catch (e) { if (sendFile !== file(b.token)) fs.unlink(sendFile, () => {}); return send(res, 502, { error: "The face picture could not be made, so nothing was swapped: " + String(e.message).slice(0, 200) }), true; }
      }
      let out, keyframeUsed = 1;
      // what this swap is really made with, remembered whether it is taken or refused (never the face or the video)
      const learn = (id, more) => {
        try {
          ctx.intel && ctx.intel.record({ id, jobId: id, kind: "swap", task: "swap", feature: "Face swap", provider: "fal", model: E.app, duration: Math.round(secs * 10) / 10, resolution: "720p", estimate: est,
            characterRefs: voiceKey.startsWith("inf:") ? [b.influencer_id] : [], refVideos: 1, refImages: 1,
            settings: { engine, engineName: E.name, seconds: +secs.toFixed(2), faceFrom: voiceKey.startsWith("inf:") ? "saved persona" : "uploaded picture", voiceAsked: voiceMode, voiceApplied: voicePlan ? voicePlan.mode : "none",
              voiceGender: voicePlan?.gender || null, voiceName: voicePlan?.voice || null, voiceCost, keyframe: engine === "pixverse" ? keyframeUsed : null, cropped: !!crop, coveredAreas: crop?.hide?.length || 0, keepsSound: E.keepsSound, safetyChecker: true }, ...more });
        } catch (e) { console.error("intelligence record:", e.message); }
      };
      try {
        face = await frameToJpeg(face); // the models take JPEG or PNG
        // both files go to fal.ai's storage first: its models download them by link
        const [video, faceUrl] = await Promise.all([
          providers.falUpload(fs.readFileSync(sendFile), "video/mp4", "source.mp4"),
          providers.falUpload(Buffer.from(face.split(",")[1], "base64"), face.slice(5, face.indexOf(";")), "face." + (face.includes("png") ? "png" : "jpg")),
        ]);
        const keyframe = frameNo || (Number.isInteger(b.keyframe) && b.keyframe >= 1 && b.keyframe <= Math.ceil(secs * 24) ? b.keyframe : 1);
        keyframeUsed = keyframe;
        // Kling with a saved influencer: their front face picture and half-body profile go along too (see ENGINES.kling)
        let front = null, refs = [];
        if (engine === "kling" && voiceKey.startsWith("inf:") && viewFile) {
          const up = async (f) => { const j = await frameToJpeg(dataUrlOf(f)); return providers.falUpload(Buffer.from(j.split(",")[1], "base64"), "image/jpeg", "ref.jpg"); };
          try {
            const fr = viewFile(b.influencer_id, "front") || imgFile(b.influencer_id), half = viewFile(b.influencer_id, "half");
            [front, ...refs] = await Promise.all([fr, ...(half ? [half] : [])].map(up));
          } catch (e) { front = null; refs = []; console.error("swap element pictures:", e.message); } // the single picture is used instead
        }
        out = await providers.submitFalApp(E.app, E.input(video, faceUrl, { keyframe, holding, sunglasses: shades, note, front, refs }));
        // the face it was made with, kept for the measured check when the swap is ready (deleted with the work files)
        const faceFile = path.join(DIR, b.token + ".face-" + out.id.replace(/[^\w-]/g, "").slice(-24) + ".jpg");
        try { fs.writeFileSync(faceFile, Buffer.from(face.split(",")[1], "base64")); } catch {}
        out.check = { face: faceFile, token: b.token, engine, video, faceUrl, front, refs, keyframe, holding, sunglasses: shades, note, cropped: !!crop, estimate: estimate(engine, secs) };
      } catch (e) {
        const refused = "x" + crypto.randomBytes(9).toString("hex");
        learn(refused);
        try { ctx.intel && ctx.intel.finish(refused, { status: "failed", error: String(e.message).slice(0, 300), cost: 0 }); } catch {}
        return send(res, e.status || 502, { error: `${E.name} refused the job: ${String(e.message).slice(0, 200)}` }), true;
      }
      finally { if (sendFile !== file(b.token)) fs.unlink(sendFile, () => {}); }
      jobs.set(out.id, { startedAt: Date.now(), status: "pending", model: E.app, feature: "Face swap", ...out.job, ...(voicePlan ? { voicePlan } : {}), ...(crop ? { crop } : {}), faceCheck: out.check, swapVideoCost: estimate(engine, secs), estimate: est });
      history.put(out.id, { kind: "swap", ...(/^[\w-]+$/.test(b.influencer_id || "") ? { persona: b.influencer_id } : {}), title: String(b.title || "Face swap").slice(0, 140), model: E.app, duration: Math.round(secs), status: "pending", provider: "fal",
        url: `/api/video/${out.id}`, thumb: `/api/video/${out.id}/thumb.jpg`, consent: true });
      learn(out.id);
      return send(res, 202, { id: out.id, engine: E.name, estimate: est, cropped: !!crop, keepsSound: E.keepsSound, voice: voicePlan ? (voicePlan.mode === "real" ? `a real ${voicePlan.gender === "male" ? "man's" : "woman's"} voice (${voicePlan.voice})` : voicePlan.mode === "pitch" ? `the original voice, pitch moved for a ${voicePlan.gender === "male" ? "man" : "woman"} (free)` : "original sound") : "no sound", voiceCost }), true;
    }
    return false;
  };
  // After the swap is ready: give it the right voice (or put the original sound back). Called once from /api/jobs; the job stays "in progress" meanwhile.
  handle.finish = async (id, job) => {
    // 1. the model only saw the chosen person: put its result back into the full original frame
    const c = job.crop;
    if (c && !job.cropDone && fs.existsSync(c.source)) {
      const vid = await ensureVideo(id), tmp = vid + ".paste.mp4";
      try {
        await run(["-y", "-i", c.source, "-i", vid, "-filter_complex", pasteFilter(c, c.W, c.H, 24, c.hide || [], c.text || []), "-map", "[v]", "-map", "1:a?", "-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", tmp], path.dirname(vid));
        fs.renameSync(tmp, vid);
      } catch (e) { fs.unlink(tmp, () => {}); console.error("face swap paste-back:", e.message); }
      job.cropDone = true;
    }
    // 2. the voice
    const p = job.voicePlan;
    if (p && fs.existsSync(p.source)) await voiceStep(id, job, p);
    // 3. the new face measured in every frame, and one remake when it fails on many frames
    if (job.faceCheck && !job.faceCheck.result) await checkStep(id, job).catch((e) => { job.faceCheck.result = { verdict: "unmeasured", notes: [String(e.message).slice(0, 160)] }; });
    // Add persona: is the persona there at the planned moments, are the original people still there (measured, free)
    if (job.addCheck && !job.addCheck.result) await addCheckStep(id, job).catch((e) => { job.addCheck.result = { verdict: "unmeasured", notes: [String(e.message).slice(0, 160)] }; });
  };
  async function checkStep(id, job) {
    const c = job.faceCheck, vid = await ensureVideo(id);
    const [out, src] = await Promise.all([faceLib.track(vid, c.face ? [c.face] : [], { fps: 6, max: 120 }), c.token && fs.existsSync(file(c.token)) ? sourceTrack(c.token) : null]);
    const r = swapCheck.judge(out, src && !src.error ? src : null);
    c.result = r;
    // No automatic remake: it was a second paid swap the owner never asked for, run on the same video and pictures, so it
    // usually failed the same way. When the new face is missing from almost every frame the swap did not take (the video
    // came back as it was): the job is reported failed with the reason, never as done, and nothing more is paid for.
    const remake = null;
    if (r.verdict === "remake" && r.identity && r.identity.low >= 0.8) {
      job.didNotTake = "The swap did not take: the video came back with your own face (the new face was found on only " + Math.round((1 - r.identity.low) * 100) + "% of the frames). Nothing more was charged. Try a clip where your face is clear, well lit and not covered.";
      r.notes.push("The swap did not take.");
    } else if (r.verdict === "remake") r.notes.push("Not remade automatically: record again or retry from History if it looks wrong.");
    try { history.put(id, { faceCheck: { verdict: r.verdict, identity: r.identity, steady: r.steady, changes: r.changes, follows: r.follows, worst: r.worst, notes: r.notes, ...(remake ? { remake } : {}) } }); } catch {}
    if (!remake && c.face) fs.unlink(c.face, () => {}); // a remake still needs the face picture; otherwise it is gone
  }
  async function voiceStep(id, job, p) {
    const vid = await ensureVideo(id), dir = path.dirname(vid), tmpA = path.join(dir, id + ".src.m4a"), tmpV = path.join(dir, id + ".voice.m4a"), out = vid + ".voice.mp4";
    const pcm = () => new Promise((resolve) => {
      const chunks = [], pr = spawn(FFMPEG, ["-v", "error", "-i", p.source, "-vn", "-t", String(Math.max(1, p.seconds)), "-ac", "1", "-ar", "16000", "-f", "s16le", "-"]);
      pr.stdout.on("data", (d) => chunks.push(d)); pr.on("error", () => resolve(Buffer.alloc(0))); pr.on("close", () => resolve(Buffer.concat(chunks)));
    });
    try {
      await run(["-y", "-i", p.source, "-vn", "-t", String(Math.max(1, p.seconds)), "-c:a", "aac", "-b:a", "128k", tmpA], dir);
      let audio = tmpA;
      if (p.mode === "real") {
        const url = await providers.falUpload(fs.readFileSync(tmpA), "audio/mp4", "speech.m4a");
        const r = await fetch("https://fal.run/fal-ai/elevenlabs/voice-changer", { method: "POST", headers: { Authorization: `Key ${process.env.FAL_KEY}`, "Content-Type": "application/json" },
          body: JSON.stringify({ audio_url: url, voice: p.voice, remove_background_noise: true, model_id: "eleven_multilingual_sts_v2", output_format: "mp3_44100_128" }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.audio?.url) throw new Error(j.detail?.[0]?.msg || j.detail || j.error || `voice changer error ${r.status}`);
        const a = await fetch(j.audio.url); fs.writeFileSync(tmpV, Buffer.from(await a.arrayBuffer())); audio = tmpV;
        spend.log("Face swap voice", voiceCostFor(p.seconds), "elevenlabs/voice-changer", id + "-voice", "fal", "other");
        job.voiceNote = `real ${p.gender} voice (${p.voice})`;
      } else if (p.mode === "pitch") {
        const f0 = estimateF0(await pcm()), st = pitchShift(f0, p.gender, p.key ? seededRnd(p.key) : Math.random);
        job.voiceNote = `${f0 ? Math.round(f0) + " Hz" : "unknown pitch"} -> ${st >= 0 ? "+" : ""}${st.toFixed(1)} semitones`;
        if (Math.abs(st) >= 0.4) {
          const src = ["-y", "-i", p.source, "-vn", "-t", String(Math.max(1, p.seconds)), "-af"];
          try { await run([...src, pitchFilter(st, true), "-c:a", "aac", "-b:a", "128k", tmpV], dir); }
          catch { await run([...src, pitchFilter(st, false), "-c:a", "aac", "-b:a", "128k", tmpV], dir); }   // ffmpeg without rubberband
          audio = tmpV;
        }
      }
      await run(["-y", "-i", vid, "-i", audio, "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac", "-b:a", "128k", "-shortest", "-movflags", "+faststart", out], dir);
      fs.renameSync(out, vid);
    } finally { for (const f of [tmpA, tmpV, out]) fs.unlink(f, () => {}); }
  }
  return handle;
};
module.exports.ENGINES = ENGINES;
module.exports.cropPixels = cropPixels;
module.exports.pasteFilter = pasteFilter;
module.exports.hidePixels = hidePixels;
module.exports.cutScale = cutScale;
module.exports.captionStage = captionStage;
module.exports.seededRnd = seededRnd;
module.exports.estimate = estimate;
module.exports.genderFromText = genderFromText;
module.exports.VOICES = VOICES;
module.exports.pickVoice = pickVoice;
module.exports.voiceCostFor = voiceCostFor;
module.exports.estimateF0 = estimateF0;
module.exports.pitchShift = pitchShift;
module.exports.pitchFilter = pitchFilter;
module.exports.RANGE_HZ = RANGE_HZ;
