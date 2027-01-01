// UGC post-production with the existing free engine: voice track, assembly, silence trim, product inserts, grading,
// captions, music ducked under the voice, loudness. Nothing here calls a paid service (the voice lines are bought by
// the caller's tts, which keeps them).
const fs = require("fs");
const path = require("path");
const grade = require("../grade");
const stitch = require("../stitch");
const { mixStory } = require("../sound");
const { renderMood, MOODS } = require("../music");
const { LOOKS, spoken } = require("./director");

const PRESETS = {
  tiktok: { label: "TikTok", width: 1080, height: 1920, maxSeconds: 600 },
  reels: { label: "Instagram Reels", width: 1080, height: 1920, maxSeconds: 180 },
  shorts: { label: "YouTube Shorts", width: 1080, height: 1920, maxSeconds: 180 },
  vertical: { label: "Vertical 9:16", width: 1080, height: 1920 },
  custom: { label: "Custom", width: 1080, height: 1920 },
};
const num = (v, d, lo, hi) => (v === "" || v == null || !Number.isFinite(+v) ? d : Math.min(hi, Math.max(lo, +v)));
const even = (n) => Math.round(n / 2) * 2;

function settings(given = {}, product = null) {
  const c = given.captions || {}, g = given.grade || {}, m = given.music || {};
  const preset = PRESETS[given.preset] ? given.preset : "vertical";
  return {
    preset,
    width: even(preset === "custom" ? num(given.width, 1080, 360, 2160) : PRESETS[preset].width),
    height: even(preset === "custom" ? num(given.height, 1920, 360, 3840) : PRESETS[preset].height),
    captions: { on: c.on !== false, position: ["top", "middle", "bottom"].includes(c.position) ? c.position : "bottom", size: num(c.size, 88, 40, 130), margin: num(c.margin, 380, 120, 640),
      color: /^#[0-9a-f]{6}$/i.test(c.color || "") ? c.color : "#ffffff", outline: /^#[0-9a-f]{6}$/i.test(c.outline || "") ? c.outline : product?.brand?.color || "#000000", font: c.font === "Arial" ? "Arial" : "Anton" },
    grade: { on: g.on !== false, look: LOOKS[g.look] ? g.look : "", strength: num(g.strength, 70, 0, 100), match: g.match !== false },
    music: { mood: m.mood === "none" || MOODS.includes(m.mood) ? m.mood : "", below: num(m.below, 20, 8, 34) },
    trimSilence: given.trimSilence !== false,
    disclosure: given.disclosure === true, // off unless you turn it on; the platform's own AI label is set when you post
  };
}

// ---------- voice ----------
const applyPronunciation = (text, list = []) => list.reduce((t, p) => t.replace(new RegExp(`(?<![\\p{L}\\p{N}])${p.word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "giu"), p.say), text);
// "Hi there. [pause 0.6s] Bye." -> [{say}, {pause}, {say}]
function voiceParts(text) {
  const out = [];
  for (const piece of String(text || "").split(/(\[pause[^\]]*\])/i)) {
    const p = piece.match(/^\[pause\s*([\d.]*)/i);
    if (p) out.push({ pause: Math.min(3, Number(p[1]) || 0.5) });
    else for (const sentence of piece.split(/(?<=[.!?])\s+/)) if (sentence.trim()) out.push({ say: sentence.trim() });
  }
  return out;
}
// each sentence is bought on its own, so its start and end in the track are measured, not guessed
async function buildVoice({ run, duration, tts, dir, out, text, voice }) {
  const parts = voiceParts(text), files = [], timing = [];
  const pace = voice.pace || 1;
  let at = 0;
  for (const [i, p] of parts.entries()) {
    const f = `${out}.${i}.wav`;
    if (p.pause) await run(["-y", "-f", "lavfi", "-i", "anullsrc=r=48000:cl=mono", "-t", String(p.pause), f], dir);
    else {
      fs.writeFileSync(path.join(dir, `${out}.${i}.mp3`), await tts({ model: voice.model, voice: voice.voice, text: applyPronunciation(p.say, voice.pronunciation) }));
      await run(["-y", "-i", `${out}.${i}.mp3`, "-af", `atempo=${pace}`, "-ar", "48000", "-ac", "1", f], dir);
    }
    const len = await duration(path.join(dir, f));
    if (p.say) timing.push({ text: p.say, from: +at.toFixed(3), to: +(at + len).toFixed(3) });
    at += len; files.push(f);
  }
  if (!files.length) throw new Error("There is nothing to say.");
  await run(["-y", ...files.flatMap((f) => ["-i", f]), "-filter_complex", `${files.map((_, i) => `[${i}:a]`).join("")}concat=n=${files.length}:v=0:a=1[a]`, "-map", "[a]", "-c:a", "libmp3lame", "-b:a", "160k", out], dir);
  for (let i = 0; i < parts.length; i++) for (const ext of ["wav", "mp3"]) fs.rmSync(path.join(dir, `${out}.${i}.${ext}`), { force: true });
  return { file: out, seconds: +at.toFixed(3), timing };
}

// ---------- where sound is heard in a clip ----------
async function speechSpan(run, dir, file, total) {
  const log = String(await run(["-i", file, "-vn", "-af", "silencedetect=noise=-38dB:d=0.25", "-f", "null", "-"], dir));
  const gaps = []; let start = null;
  for (const m of log.matchAll(/silence_(start|end): (-?[\d.]+)/g)) {
    if (m[1] === "start") start = Math.max(0, +m[2]);
    else { gaps.push([start ?? 0, +m[2]]); start = null; }
  }
  if (start != null) gaps.push([start, total]);
  const head = gaps.find((g) => g[0] <= 0.05), tail = gaps.find((g) => g[1] >= total - 0.1);
  const from = head ? head[1] : 0, to = tail ? tail[0] : total;
  return to - from > 0.3 ? { from, to, silent: false } : { from: 0, to: total, silent: !!gaps.length && from >= to };
}

// ---------- captions ----------
function phrases(text, from, to, size = 4) {
  const w = spoken(text).split(" ").filter(Boolean);
  if (!w.length || to - from < 0.2) return [];
  const chunks = [];
  for (let i = 0; i < w.length;) {
    let n = Math.min(size, w.length - i);
    for (let k = 1; k < n; k++) if (/[.!?,;:]$/.test(w[i + k - 1])) { n = k; break; }
    chunks.push(w.slice(i, i + n)); i += n;
  }
  const letters = chunks.map((c) => c.join(" ").length), sum = letters.reduce((a, b) => a + b, 0);
  let at = from;
  return chunks.map((c, i) => { const len = ((to - from) * letters[i]) / sum, ev = { from: +at.toFixed(2), to: +(at + len).toFixed(2), text: c.join(" ") }; at += len; return ev; });
}
// words: real word timestamps [{text, from, to}] give word-level captions; sentence timing or the heard span give
// phrase-level ones, and the report says which
function captionsFor({ text, at, words = null, timing = null, offset = 0, span }) {
  if (words?.length) return { level: "word", events: words.map((w) => ({ from: at + offset + w.from, to: at + offset + w.to, text: w.text })) };
  if (timing?.length) return { level: "phrase", events: timing.flatMap((t) => phrases(t.text, at + offset + t.from, at + offset + t.to)) };
  return { level: "phrase, estimated timing", events: phrases(text, at + span.from, at + span.to) };
}

const assTime = (t) => { const c = Math.round(Math.max(0, t) * 100); return `${Math.floor(c / 360000)}:${String(Math.floor(c / 6000) % 60).padStart(2, "0")}:${String(Math.floor(c / 100) % 60).padStart(2, "0")}.${String(c % 100).padStart(2, "0")}`; };
const assColour = (hex) => `&H00${hex.slice(5, 7)}${hex.slice(3, 5)}${hex.slice(1, 3)}`.toUpperCase();
const assText = (t) => String(t).replace(/[{}\\]/g, "").replace(/\r?\n/g, " ");
function assDoc(events, o, width, height, note = "", total = 0) {
  const k = height / 1920, align = { bottom: 2, middle: 5, top: 8 }[o.position];
  const side = Math.round(width * 0.08), v = o.position === "middle" ? 0 : Math.round(o.margin * k);
  return `[Script Info]\nScriptType: v4.00+\nPlayResX: ${width}\nPlayResY: ${height}\nWrapStyle: 0\n\n[V4+ Styles]\n` +
    "Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding\n" +
    `Style: Cap,${o.font},${Math.round(o.size * k)},${assColour(o.color)},&H000000FF,${assColour(o.outline)},&H80000000,0,0,0,0,100,100,0,0,1,${Math.max(2, Math.round(6 * k))},1,${align},${side},${side},${v},1\n` +
    `Style: Note,Arial,${Math.round(30 * k)},&H40FFFFFF,&H000000FF,&H60000000,&H80000000,0,0,0,0,100,100,0,0,1,2,0,7,${side},${side},${Math.round(120 * k)},1\n` +
    `Style: Title,${o.font},${Math.round(112 * k)},&H00FFFFFF,&H000000FF,${assColour(o.outline)},&H80000000,0,0,0,0,100,100,0,0,1,${Math.max(3, Math.round(7 * k))},2,2,${side},${side},${Math.round(250 * k)},1\n` +
    `Style: Sub,${o.font},${Math.round(64 * k)},&H00D0D642,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,${Math.max(2, Math.round(5 * k))},1,2,${side},${side},${Math.round(150 * k)},1\n` +
    `Style: Label,${o.font},${Math.round(58 * k)},&H00FFFFFF,&H000000FF,&H00000000,&HB0161C2A,0,0,0,0,100,100,0,0,3,${Math.max(6, Math.round(14 * k))},0,1,0,0,0,1\n\n[Events]\n` +
    "Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text\n" +
    events.map((e) => e.style ? `Dialogue: 2,${assTime(e.from)},${assTime(e.to)},${e.style},,0,0,0,,${e.pos ? `{\\pos(${e.pos[0]},${e.pos[1]})}` : ""}{\\fad(220,160)}${assText(e.text)}` : `Dialogue: 0,${assTime(e.from)},${assTime(e.to)},Cap,,0,0,0,,${assText(e.text)}`).join("\n") +
    (note ? `\nDialogue: 1,${assTime(0)},${assTime(total)},Note,,0,0,0,,${assText(note)}` : "") + "\n";
}

const x264 = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-pix_fmt", "yuv420p"];
const cover = (w, h) => `scale=${w}:${h}:force_original_aspect_ratio=increase:flags=lanczos,crop=${w}:${h},setsar=1`;

// the real product photo as a shot: whole picture over a blurred copy of itself, a slow push in. No AI, exact packaging.
const photoFilter = (w, h, frames, fps, titled = false) =>
  `[0:v]split[a][b];[a]${cover(w, h)},boxblur=24:2,eq=brightness=-0.12[bg];[b]scale=${even(w * 0.9)}:${even(h * (titled ? 0.58 : 0.7))}:force_original_aspect_ratio=decrease:flags=lanczos[fg];` +
  `[bg][fg]overlay=(W-w)/2:(H-h)/2${titled ? `-${Math.round(h * 0.08)}` : ""},scale=${w * 2}:${h * 2},zoompan=z='1+0.07*on/${frames}':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=${frames}:s=${w}x${h}:fps=${fps},setsar=1[v]`;

async function measureVolume(run, dir, file) {
  const m = String(await run(["-i", file, "-vn", "-af", "volumedetect", "-f", "null", "-"], dir)).match(/mean_volume: (-?[\d.]+)/);
  return m ? +m[1] : null;
}

// shots: [{ id, name, source: "video"|"photo"|"upload", file (absolute), speech, text, duration, voice: {file, seconds,
// timing} | null, insert, transition }]. Every shot must have its file. -> { file, seconds, fps, captions, notes, shots }
// The words, titles and product cards of an ad on its joined timeline (seconds), shared by the server render and the phone's timeline
function adText({ segs, plan, opts, productImage, W, H }) {
  let events = []; const levels = new Set();
  segs.forEach((s, i) => {
    if (!s.text) return;
    const c = captionsFor({ text: s.text, at: plan.at[i], timing: s.speech === "voiceover" ? s.voice?.timing : null, offset: s.tight ? 0.05 : 0.2, span: s.span || { from: 0.1, to: s.len - 0.1 } });
    levels.add(c.level); events.push(...c.events);
  });
  events.sort((a, b) => a.from - b.from);
  events.forEach((e, i) => { if (events[i + 1]) e.to = Math.min(e.to, events[i + 1].from); });
  if (!opts.captions.on) events = [];
  const cardW = even(W * 0.38), margin = Math.round(W * 0.05), cardY = Math.round(H * 0.4); // mid-left: clear of the face, the hand with the product and the captions
  segs.forEach((s, i) => {
    const a = plan.at[i], b = plan.at[i] + s.len;
    if (s.title) { events.push({ style: "Title", from: a + 0.1, to: b, text: s.title }); if (s.sub) events.push({ style: "Sub", from: a + 0.35, to: b, text: s.sub }); }
    if (productImage && s.insert && s.source !== "photo" && s.card) events.push({ style: "Label", from: a + 0.55, to: b - 0.2, text: s.card, pos: [margin, cardY - Math.round(12 * H / 1920)] });
  });
  const inserts = productImage ? segs.map((s, i) => (s.insert && s.source !== "photo" ? [plan.at[i] + 0.4, plan.at[i] + s.len - 0.2] : null)).filter(Boolean) : [];
  return { events, levels, inserts, cardW, margin, cardY };
}

// The cut of a UGC ad, decided before anything is encoded: the frame rate, and for each shot which part of its clip is used (start, len,
// whole frames), whether it has sound, where the words fall (span) and whether it gets the punch-in. Only reads the clips (no encode).
async function planCut({ run, duration, hasAudio, dir, shots, opts, notes = [] }) {
  const rates = [];
  for (const s of shots) if (s.source !== "photo") {
    const m = String(await run(["-i", s.file, "-frames:v", "1", "-an", "-f", "null", "-"], dir)).match(/Video:.*?([\d.]+) fps/);
    if (m) rates.push(Math.round(+m[1]));
  }
  const fps = Math.max(20, Math.min(30, rates.length ? Math.min(...rates) : 24));
  const out = []; let filmed = 0;
  for (const s of shots) {
    const photo = s.source === "photo";
    const length = photo ? 0 : await duration(s.file);
    let start = 0, len = photo ? s.duration : Math.min(length, s.duration), span = null;
    const sound = !photo && (await hasAudio(s.file));
    if (s.speech === "native") {
      if (!sound) notes.push(`${s.name}: the clip has no sound, though the person was meant to speak.`);
      span = sound ? await speechSpan(run, dir, s.file, length) : { from: 0, to: length };
      // keep a breath before and after; pauses inside the speech are never touched
      if (opts.trimSilence && sound && !span.silent) { start = Math.max(0, span.from - 0.08); len = Math.min(length, span.to + 0.18) - start; }
      else len = length;
      // an ad of an exact length (Ad Maker): the shot runs its planned seconds, never past the clip and never cutting the last word
      if (s.exact && s.duration > 0) len = Math.min(length - start, Math.max(s.duration, sound && !span.silent ? span.to - start + 0.18 : 0));
      span = { from: Math.max(0, span.from - start), to: Math.min(len, span.to - start) };
    } else if (s.speech === "voiceover" && s.voice) {
      // a told story (tight): the cut lands on the end of the phrase, so one voice runs on across the cuts
      // an action shot keeps its planned length so the action finishes (the voice ends a moment before the cut)
      len = s.exact ? Math.max(s.voice.seconds + 0.14, photo ? s.duration : Math.min(length, s.duration))
        : s.tight ? Math.max(1.2, s.voice.seconds + 0.14, s.act && !photo ? Math.min(length, s.duration) : 0) : Math.max(photo ? s.duration : Math.min(length, s.duration), s.voice.seconds + 0.45);
      if (!photo && len > length + 0.05) notes.push(`${s.name}: the voice is ${(len - length).toFixed(1)} s longer than the clip, so its last frame is held.`);
    }
    const frames = Math.max(12, Math.round(len * fps)); len = frames / fps;
    const punch = !photo && !s.tight && filmed++ % 2 === 1; // a told story already changes picture on every phrase
    out.push({ photo, length, start, len, frames, sound, span, punch });
  }
  return { fps, shots: out };
}

// The same ad as a shared timeline, without encoding anything: what a phone renders from (lib/timeline.js). The cut, the words
// and the cards are decided by the same code as render(); the music bed is made here (free, a second of work) and its level
// is set on the phone from how loud the voice really is, the same rule as render().
async function planAd({ run, duration, hasAudio, dir, shots, opts, productImage = null, look = "natural_daylight", musicMood = "chill" }) {
  fs.mkdirSync(dir, { recursive: true });
  const { width: W, height: H } = opts, notes = [];
  const missing = shots.filter((s) => !s.file || !fs.existsSync(s.file));
  if (missing.length) throw new Error(`Missing clip for ${missing.map((s) => s.name).join(", ")}. Generate or upload it, or remove the shot.`);
  const cut = await planCut({ run, duration, hasAudio, dir, shots, opts, notes });
  const fps = cut.fps;
  const segs = shots.map((s, i) => { const c = cut.shots[i]; return { ...s, len: c.len, frames: c.frames, span: c.span, start: c.start, sound: c.sound, punch: c.punch }; });
  const plan = stitch.planJoin(segs.map((s) => s.frames), segs.map((s) => s.transition || "cut"), fps);
  const { events, inserts, cardW, margin, cardY } = adText({ segs, plan, opts, productImage, W, H });
  const mood = opts.music.mood || (MOODS.includes(musicMood) ? musicMood : "chill");
  let bed = null;
  if (mood !== "none") {
    const file = await renderMood(run, mood, dir, plan.total);
    if (file && fs.existsSync(file)) {
      const keep = path.join(dir, "bed" + path.extname(file)); fs.renameSync(file, keep);
      const voiced = segs.some((s) => s.speech !== "none" && s.text);
      bed = { src: keep, volume: null, musicDb: await measureVolume(run, dir, keep), below: voiced ? opts.music.below : 0 };
    }
  }
  // the colour look: the same table the server bakes (lib/grade.js), applied on the phone's graphics chip to filmed shots only
  let lookOut = null;
  const chosen = LOOKS[opts.grade.look || look] || LOOKS.natural_daylight;
  if (opts.grade.on && opts.grade.strength > 0) {
    const cube = path.join(dir, "look.cube"), p = grade.clean(chosen.params), s = opts.grade.strength / 100;
    fs.writeFileSync(cube, grade.bake(chosen.params, { strength: opts.grade.strength, size: 17 }));
    lookOut = { name: opts.grade.look || look, strength: opts.grade.strength, lut: cube, size: 17, vignette: p.vignette * s > 0 ? +(0.15 + 0.55 * (p.vignette / 100) * s).toFixed(3) : 0, sharpen: +((p.sharpen / 100) * s).toFixed(3) };
  }
  const timeline = require("../timeline").fromUgc({ width: W, height: H, fps, segs, plan, events, inserts, productImage,
    card: { x: margin, y: cardY, w: cardW, h: even(H * 0.3) + 24 }, music: bed, captions: opts.captions, look: lookOut });
  return { timeline, notes, mood, segs: segs.map((s, i) => ({ id: s.id, name: s.name, start: +plan.at[i].toFixed(3), length: +s.len.toFixed(3) })) };
}

async function render({ run, duration, hasAudio, FFMPEG = "ffmpeg", dir, shots, opts, productImage = null, look = "natural_daylight", musicMood = "chill", note = "", out = "final.mp4", price = "", graphics, captions = "bold", header = "" }) {
  // the words and cards on screen are drawn by HyperFrames when it can run here (lib/ugc/ad-graphics.js), else burnt in by FFmpeg as before
  const eng = graphics !== undefined ? graphics : process.env.VD0_GRAPHICS === "ffmpeg" ? null : require("../narration-graphics").engine();
  fs.mkdirSync(dir, { recursive: true });
  const { width: W, height: H } = opts, notes = [];
  const missing = shots.filter((s) => !s.file || !fs.existsSync(s.file));
  if (missing.length) throw new Error(`Missing clip for ${missing.map((s) => s.name).join(", ")}. Generate or upload it, or remove the shot.`);
  // the cut, decided once (planCut): which part of each clip, how long, where the words are. The server encodes from it here,
  // and the same plan becomes the timeline a phone can render (lib/timeline.js)
  const cut = await planCut({ run, duration, hasAudio, dir, shots, opts, notes });
  const fps = cut.fps;
  const segs = [];
  for (const [i, s] of shots.entries()) {
    const c = cut.shots[i], seg = `seg${i}.mp4`, photo = c.photo, start = c.start, sound = c.sound, span = c.span, punch = c.punch;
    let len = c.len; const frames = c.frames;
    const args = ["-y"];
    if (photo) args.push("-i", s.file);
    else args.push("-ss", start.toFixed(3), "-i", s.file);
    const useVoice = s.speech === "voiceover" && s.voice;
    if (useVoice) args.push("-i", s.voice.file);
    args.push("-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo");
    const silent = useVoice ? 2 : 1;
    const v = photo ? photoFilter(W, H, frames, fps, !!s.title) : `[0:v]${cover(W, H)},${punch ? `scale=${even(W * 1.14)}:${even(H * 1.14)}:flags=lanczos,crop=${W}:${H}:(iw-ow)/2:(ih-oh)*0.3,setsar=1,` : ""}fps=${fps},tpad=stop_mode=clone:stop_duration=${len.toFixed(3)}[v]`;
    const a = useVoice ? `[1:a]aformat=sample_rates=48000:channel_layouts=stereo,adelay=${s.tight ? 50 : 200}:all=1,apad[a]`
      : s.speech === "native" && sound ? `[0:a]aformat=sample_rates=48000:channel_layouts=stereo,apad[a]` : `[${silent}:a]anull[a]`;
    await run([...args, "-filter_complex", `${v};${a}`, "-map", "[v]", "-map", "[a]", "-frames:v", String(frames), "-t", len.toFixed(3), ...x264, "-c:a", "aac", "-b:a", "192k", seg], dir);
    segs.push({ ...s, seg, len, frames, span, start, sound, punch });
  }

  // colour: the chosen look on generated and uploaded footage, shots matched to each other. Real product photos are
  // left alone so packaging colours stay true.
  const chosen = LOOKS[opts.grade.look || look] || LOOKS.natural_daylight;
  if (opts.grade.on && opts.grade.strength > 0) {
    const sp = grade.spec({ on: true, params: chosen.params, strength: opts.grade.strength, shots: segs.filter((x) => x.source !== "photo").map((x) => x.id), match: { on: opts.grade.match, strength: 50 } });
    try {
      const plan = await grade.plan({ run, dir, clips: segs.map((x) => ({ id: x.id, name: x.name, file: x.seg, start: 0, duration: x.len })), spec: sp });
      for (const [i, p] of plan.entries()) {
        if (!p.graded) continue;
        const cube = `g${i}.cube`, graded = `seg${i}g.mp4`;
        fs.writeFileSync(path.join(dir, cube), grade.bake(sp.params, { strength: sp.strength, match: p.match }));
        await run(["-y", "-i", segs[i].seg, "-filter_complex", grade.chain("[0:v]", "[v]", { cube, params: sp.params, strength: sp.strength, probe: p.probe, W, H, n: i }), "-map", "[v]", "-map", "0:a", ...x264, ...grade.TAGS, "-c:a", "copy", graded], dir);
        segs[i].seg = graded;
      }
    } catch (e) { notes.push("Colour grading was skipped: " + e.message.slice(0, 160)); }
  }

  // join
  const frames = [];
  for (const s of segs) frames.push(await stitch.videoFrames(path.join(dir, s.seg), FFMPEG));
  const plan = stitch.planJoin(frames, segs.map((s) => s.transition || "cut"), fps);

  // captions and product inserts on the joined timeline
  const { events, levels, inserts, cardW, margin, cardY } = adText({ segs, plan, opts, productImage, W, H });
  const layered = !!eng && events.length > 0; // drawn later on the finished cut; only the note stays in this pass
  fs.writeFileSync(path.join(dir, "subs.ass"), assDoc(layered ? [] : events, opts.captions, W, H, note, plan.total));
  const font = path.join(__dirname, "..", "..", "fonts", "Anton-Regular.ttf");
  if (fs.existsSync(font)) { fs.mkdirSync(path.join(dir, "fonts"), { recursive: true }); fs.copyFileSync(font, path.join(dir, "fonts", "Anton-Regular.ttf")); }

  const graph = [...plan.parts];
  let video = plan.v;
  if (inserts.length) {
    graph.push(`[${segs.length}:v]scale=${cardW - 24}:${even(H * 0.3)}:force_original_aspect_ratio=decrease:flags=lanczos,pad=iw+24:ih+24:12:12:0x161C2A,split=${inserts.length}${inserts.map((_, k) => `[card${k}]`).join("")}`);
    inserts.forEach(([a, b], k) => {
      graph.push(`${video}[card${k}]overlay=x='${margin}-max(0,(${(a + 0.3).toFixed(2)}-t)/0.3)*(w+${margin})':y=${cardY}:enable='between(t,${a.toFixed(2)},${b.toFixed(2)})'[ins${k}]`);
      video = `[ins${k}]`;
    });
  }
  // 0.1 s of black at every hard cut, drawn after the captions and cards so the beat between shots is fully black
  graph.push(`${video}subtitles=subs.ass:fontsdir=fonts${stitch.cutBlack(plan, fps, 0.1)},format=yuv420p[vo]`, `${plan.a}afade=t=out:st=${Math.max(0, plan.total - 0.3).toFixed(3)}:d=0.3[ao]`);
  await run(["-y", ...segs.flatMap((s) => ["-i", s.seg]), ...(inserts.length ? ["-i", productImage] : []), "-filter_complex", graph.join(";"), "-map", "[vo]", "-map", "[ao]", ...x264, "-r", String(fps), "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "joined.mp4"], dir);

  // mix: the music level follows how loud the voice really is, dips further while someone speaks
  const mood = opts.music.mood || (MOODS.includes(musicMood) ? musicMood : "chill");
  let mixed = "joined.mp4", bed = null;
  if (mood !== "none") {
    const file = await renderMood(run, mood, dir, plan.total);
    const voiced = segs.some((s) => s.speech !== "none" && s.text);
    const voiceDb = voiced ? await measureVolume(run, dir, "joined.mp4") : null;
    const musicDb = await measureVolume(run, dir, file);
    const volume = musicDb == null ? 0.2 : Math.min(2, Math.max(0.02, 10 ** (((voiceDb ?? -18) - (voiced ? opts.music.below : 0) - musicDb) / 20)));
    await mixStory(run, dir, { input: "joined.mp4", output: "mixed.mp4", total: plan.total, hasVoice: voiced, style: { music: { file, volume: +volume.toFixed(3) }, duck: "threshold=0.02:ratio=8:attack=15:release=400", fadeIn: 0.05, fadeOut: 0.4 } });
    mixed = "mixed.mp4";
    if (file && fs.existsSync(file)) { const keep = path.join(dir, "bed" + path.extname(file)); fs.copyFileSync(file, keep); bed = { src: keep, volume: +volume.toFixed(3) }; }
  }
  // the loudness pass fails ("Cannot select channel layout") when a clip's sound track has no readable layout: it is tried as stereo first,
  // then with stereo forced, and as a last resort without the loudness step, so one odd clip never stops the render
  const LOUD = "loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000", finish = (pre, af) => run(["-y", "-i", mixed, "-c:v", "copy", ...pre, ...(af ? ["-af", af] : ["-ar", "48000"]), "-c:a", "aac", "-b:a", "192k", "-t", plan.total.toFixed(3), "-movflags", "+faststart", out], dir);
  try { await finish([], LOUD); } catch (e1) { try { await finish(["-ac", "2"], LOUD); } catch (e2) { await finish(["-ac", "2"], ""); } }
  let drawnBy = events.length ? "ffmpeg" : "none";
  if (layered) {
    try {
      await require("./ad-graphics").draw({ eng, events, W, H, fps, total: plan.total, price, look: captions, header, accent: opts.accent, run, dir, input: out, output: "layer.mp4" });
      fs.renameSync(path.join(dir, "layer.mp4"), path.join(dir, out)); drawnBy = "hyperframes";
    } catch (e) { // the same words burnt in by FFmpeg, so the ad is never lost to the graphics
      notes.push("The animated captions could not be drawn, so plain ones were used: " + String(e.message).slice(0, 140));
      fs.writeFileSync(path.join(dir, "subs.ass"), assDoc(events, opts.captions, W, H, "", plan.total));
      await run(["-y", "-i", out, "-vf", "subtitles=subs.ass:fontsdir=fonts,format=yuv420p", ...x264, "-c:a", "copy", "-movflags", "+faststart", "layer.mp4"], dir);
      fs.renameSync(path.join(dir, "layer.mp4"), path.join(dir, out));
    }
  }
  for (const f of fs.readdirSync(dir)) if (/^(joined|mixed)\.mp4$|\.cube$|^music-/.test(f)) fs.rmSync(path.join(dir, f), { force: true });
  // the same ad as a shared timeline (lib/timeline.js): what a phone renders from, frame for frame the cut made here
  const timeline = require("../timeline").fromUgc({ width: W, height: H, fps, segs, plan, events, inserts, productImage,
    card: { x: margin, y: cardY, w: cardW, h: even(H * 0.3) + 24 }, music: bed, captions: opts.captions, look: opts.grade.on ? { name: opts.grade.look || look, strength: opts.grade.strength } : null });
  try { fs.writeFileSync(path.join(dir, "timeline.json"), JSON.stringify(timeline)); } catch {}

  return {
    file: path.join(dir, out), seconds: +plan.total.toFixed(2), fps, width: W, height: H, captions: { count: events.length, level: [...levels].join(", ") || "none", events },
    music: mood, graphics: drawnBy, notes, timeline, shots: segs.map((s, i) => ({ id: s.id, name: s.name, start: +plan.at[i].toFixed(3), length: +s.len.toFixed(3), segment: path.join(dir, s.seg) })),
  };
}

module.exports = { PRESETS, settings, buildVoice, voiceParts, applyPronunciation, phrases, captionsFor, assDoc, speechSpan, render, planAd, planCut };
