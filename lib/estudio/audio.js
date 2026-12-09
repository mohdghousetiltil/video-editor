// Sound for Explainer Studio films: narration (the app's own voice endpoint, passed in as `tts`), captions (SRT, and burned in with
// FFmpeg's libass), and a quiet music bed from lib/music.js (made from maths or CC0 recordings, so no rights issues).
// Nothing here calls a service by itself: `tts`, `run` and `duration` are handed in, so tests need no paid call.
// Order of work: narrate -> fitToAudio (a scene is never shorter than its narration) -> draw the silent film -> assemble.
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const engine = require("./engine");
const { TTS_PER_SEC } = require("../spend");
const { VOICES } = require("../voices");

const FPS = 30, LEAD = 0.25, TAIL = 0.6; // narration starts a beat after the scene does and the scene waits a beat after it
const DEFAULT_VOICE = VOICES.find((v) => v.voice === "george" && /eleven/.test(v.model)) || VOICES[0];

const narrated = (m) => m.scenes.map((s, i) => ({ s, i })).filter((x) => x.s.narration);

// what narrating this film costs, before it is bought (the app's own price table, same formula as server.js)
function estimate(manifest, model = DEFAULT_VOICE.model) {
  const chars = narrated(manifest).reduce((a, x) => a + x.s.narration.length, 0);
  return { chars, scenes: narrated(manifest).length, cost: +((chars / 15) * (TTS_PER_SEC[model] ?? 0.0005)).toFixed(4), model };
}

const runner = (ffmpeg = "ffmpeg") => (args, cwd) => new Promise((res, rej) => {
  const p = spawn(ffmpeg, ["-hide_banner", "-nostats", ...args], { cwd, windowsHide: true }); let e = "";
  p.stderr.on("data", (d) => { e = (e + d).slice(-600); }); p.on("error", rej); p.on("close", (c) => (c === 0 ? res() : rej(new Error("FFmpeg: " + e.trim().split("\n").slice(-3).join(" ")))));
});
const probe = (ffmpeg = "ffmpeg") => (file) => new Promise((res) => {
  const p = spawn(ffmpeg, ["-hide_banner", "-i", file], { windowsHide: true }); let e = ""; p.stderr.on("data", (d) => (e += d)); p.on("error", () => res(0));
  p.on("close", () => { const m = /Duration: (\d+):(\d+):(\d+\.\d+)/.exec(e); res(m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0); });
});

// one MP3 per narrated scene. -> [{ i, file, sec }]
async function narrate(manifest, { tts, voice = DEFAULT_VOICE, dir, duration, signal }) {
  fs.mkdirSync(dir, { recursive: true });
  const out = [];
  for (const { s, i } of narrated(manifest)) {
    if (signal && signal.aborted) throw Object.assign(new Error("cancelled"), { cancelled: true });
    const buf = await tts({ model: voice.model, voice: voice.voice, text: s.narration });
    const file = path.join(dir, `narration-${i}.mp3`);
    fs.writeFileSync(file, buf);
    const sec = await duration(file);
    if (!(sec > 0.2)) throw new Error(`The narration for scene ${i + 1} came back empty.`);
    out.push({ i, file, sec });
  }
  return out;
}

// the picture waits for the voice: dur = max(its own length, voice + a beat), on the frame grid
function fitToAudio(manifest, tracks) {
  const m = JSON.parse(JSON.stringify(manifest)), by = new Map(tracks.map((t) => [t.i, t.sec]));
  m.scenes.forEach((s, i) => { if (by.has(i)) s.dur = Math.min(40, Math.max(s.dur, Math.ceil((by.get(i) + LEAD + TAIL) * FPS) / FPS)); });
  return m;
}
const starts = (m) => { let t = 0; return m.scenes.map((s) => { const a = t; t += s.dur; return a; }); };

// ---- captions ----
function chunks(text, maxChars) {
  const words = String(text).split(/\s+/).filter(Boolean), out = []; let cur = "";
  for (const w of words) { if (cur && (cur + " " + w).length > maxChars) { out.push(cur); cur = w; } else cur = cur ? cur + " " + w : w; }
  if (cur) out.push(cur);
  return out;
}
// cues timed across each scene's voice by word count. -> [{ start, end, text }]
function cues(manifest, tracks = []) {
  const by = new Map(tracks.map((t) => [t.i, t.sec])), st = starts(manifest), out = [];
  manifest.scenes.forEach((s, i) => {
    if (!s.narration) return;
    const sentences = s.narration.match(/[^.!?]+[.!?]*/g) || [s.narration], parts = sentences.flatMap((x) => chunks(x.trim(), manifest.aspect === "9:16" ? 28 : 42)).filter(Boolean);
    const total = parts.reduce((a, x) => a + x.split(/\s+/).length, 0) || 1, span = by.get(i) ?? Math.max(0.5, s.narration.split(/\s+/).length / 2.5);
    let t = st[i] + LEAD;
    for (const x of parts) { const d = span * (x.split(/\s+/).length / total); out.push({ start: t, end: t + d, text: x }); t += d; }
  });
  return out;
}
const stamp = (t, sep) => { const ms = Math.round(t * 1000), p = (n, l = 2) => String(n).padStart(l, "0"); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)}${sep}${p(ms % 1000, 3)}`; };
const srt = (cs) => cs.map((c, i) => `${i + 1}\n${stamp(c.start, ",")} --> ${stamp(c.end - 0.02, ",")}\n${c.text}\n`).join("\n");
// burned-in look: big, white, dark outline, inside the area each shape keeps free (engine layout: caption zone at the bottom)
function ass(cs, aspect) {
  const [W, H] = engine.SIZES[aspect], size = aspect === "9:16" ? 62 : aspect === "1:1" ? 54 : 50, mv = aspect === "9:16" ? 150 : aspect === "1:1" ? 60 : 44, t = (x) => stamp(x, ".").replace(/^0/, "").replace(/(\.\d\d)\d$/, "$1");
  return `[Script Info]\nScriptType: v4.00+\nPlayResX: ${W}\nPlayResY: ${H}\nWrapStyle: 0\n\n[V4+ Styles]\nFormat: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding\n` +
    `Style: Cap,Inter,${size},&H00FFFFFF,&H00FFFFFF,&HE6000000,&H80000000,-1,0,0,0,100,100,0,0,1,${Math.round(size / 9)},0,2,${Math.round(W * 0.08)},${Math.round(W * 0.08)},${mv},1\n\n[Events]\nFormat: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text\n` +
    cs.map((c) => `Dialogue: 0,${t(c.start)},${t(c.end)},Cap,,0,0,0,,${c.text.replace(/[{}\\]/g, "")}`).join("\n") + "\n";
}

// ---- the mix ----
// opts: { video, manifest, tracks, music: mood|null, captions: "burn"|"srt"|"none", cueList, out, dir, run, duration, renderMood?, fontsDir? }
// -> { file, srt, captionsBurned, warnings }
async function assemble(o) {
  const { video, manifest, tracks = [], dir, run } = o, warnings = [], st = starts(manifest), total = manifest.scenes.reduce((a, s) => a + s.dur, 0);
  const cs = o.captions === "none" ? [] : o.cueList || cues(manifest, tracks), srtFile = cs.length ? path.join(dir, "captions.srt") : null;
  if (srtFile) fs.writeFileSync(srtFile, srt(cs));
  let music = null;
  if (o.music) { try { music = await (o.renderMood || require("../music").renderMood)(run, o.music, dir, total); } catch (e) { warnings.push("The music bed could not be made: " + e.message); } }
  if (!tracks.length && !music) { fs.copyFileSync(video, o.out); return { file: o.out, srt: srtFile, captionsBurned: false, warnings: cs.length ? warnings : warnings }; }
  const args = ["-y", "-i", video], f = [];
  tracks.forEach((t) => args.push("-i", t.file));
  if (music) args.push("-i", music);
  const mi = 1 + tracks.length;
  tracks.forEach((t, k) => f.push(`[${k + 1}:a]aresample=48000,adelay=${Math.round((st[t.i] + LEAD) * 1000)}:all=1[n${k}]`));
  let voice = null;
  if (tracks.length) { f.push(`${tracks.map((_, k) => `[n${k}]`).join("")}amix=inputs=${tracks.length}:normalize=0:dropout_transition=0[voice]`); voice = "voice"; }
  if (music) f.push(`[${mi}:a]aresample=48000,volume=${voice ? 0.22 : 0.5},afade=t=in:d=1.5,afade=t=out:st=${Math.max(0, total - 2.5).toFixed(2)}:d=2.5[bed]`);
  let last;
  if (voice && music) { f.push("[voice]asplit[v1][v2]", "[bed][v1]sidechaincompress=threshold=0.03:ratio=10:attack=20:release=500[duck]", "[duck][v2]amix=inputs=2:normalize=0:duration=longest[mix]"); last = "mix"; }
  else last = voice || "bed";
  f.push(`[${last}]loudnorm=I=-16:TP=-1.5:LRA=11,apad,atrim=0:${total.toFixed(3)}[aud]`);
  const burn = o.captions === "burn" && cs.length, tryRun = async (withCaps) => {
    const a = [...args, "-filter_complex", f.join(";"), "-map", "0:v", "-map", "[aud]"];
    if (withCaps) {
      const assFile = path.join(dir, "captions.ass"); fs.writeFileSync(assFile, ass(cs, manifest.aspect));
      const esc = (p) => p.replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'");
      a.splice(a.indexOf("-map"), 0, "-vf", `ass='${esc(assFile)}'${o.fontsDir ? `:fontsdir='${esc(o.fontsDir)}'` : ""}`);
      a.push("-c:v", "libx264", "-preset", "veryfast", "-crf", "17", "-pix_fmt", "yuv420p");
    } else a.push("-c:v", "copy");
    a.push("-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", o.out);
    await run(a, dir);
  };
  let burned = false;
  if (burn) { try { await tryRun(true); burned = true; } catch (e) { warnings.push("Captions could not be burned in (" + e.message.slice(0, 120) + "); the SRT file is provided instead."); } }
  if (!burned) await tryRun(false);
  return { file: o.out, srt: srtFile, captionsBurned: burned, warnings };
}

module.exports = { DEFAULT_VOICE, estimate, narrate, fitToAudio, cues, srt, ass, assemble, runner, probe, starts, LEAD, TAIL };
