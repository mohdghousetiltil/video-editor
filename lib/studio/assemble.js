"use strict";
// One film from one manifest. Order of work (the same as the Explainer Studio's, so its sound and quality checks are reused):
//   narrate (optional, the only paid step, only when the caller says it was approved) -> fit each scene to its voice ->
//   draw every scene (a finished scene is kept by its content hash and never drawn twice) -> join the scenes ->
//   mix narration, music and the effects the action makes -> captions -> the file.
// A scene whose renderer cannot run here (a generated picture, a card, a code graphic) stops the film with a plain message that
// names the scene: nothing is ever swapped for another renderer, and nothing paid starts from this file except the narration.
const fs = require("fs");
const path = require("path");
const manifestLib = require("./manifest");
const R = require("./renderers");
const ink = require("../formats/ink");
const audio = require("../estudio/audio");

const LOCAL = new Set(["procedural_stickman"]); // what this module can draw by itself today

// the Explainer Studio's audio functions read { aspect, scenes:[{ dur, narration }] }; this is the same film in that shape
const view = (m) => ({ aspect: m.aspect, fps: m.fps, scenes: m.scenes.map((s) => ({ id: s.scene_id, type: s.renderer_type, dur: s.duration, narration: m.narration.enabled ? s.narration_text : "", data: { title: s.visual_description || s.scene_id } })) });

// scenes that cannot be drawn here -> [{ scene, id, renderer, why }]
function blockers(m) {
  return m.scenes.map((s, i) => ({ s, i })).filter(({ s }) => !LOCAL.has(s.renderer_type)).map(({ s, i }) => ({ scene: i + 1, id: s.scene_id, renderer: s.renderer_type, why: s.renderer_type === "generated_illustration" ? "generated pictures are not connected to the Studio yet" : s.renderer_type === "composite_scene" ? "hybrid scenes need the generated pictures, which are not connected yet" : `the ${s.renderer_type.replace("_", " ")} renderer is not connected to the film assembly yet` }));
}

// a dip in and out over the first and last third of a second (never to full black, which the film check rightly calls a fault), and (when nobody is narrating) the scene's text as captions
function dressed(d, scene, manifest) {
  const [W, H] = [d.W, d.H], FADE = 0.3, cap = !manifest.narration.enabled && scene.captions.on && scene.narration_text ? scene.narration_text : "";
  const lines = cap ? require("../formats/illus-cards").wrap(cap, W < H ? 26 : 44).slice(0, 3) : [];
  const fs0 = W < H ? 56 : 46, y0 = H - (W < H ? 220 : 90) - (lines.length - 1) * fs0 * 1.25;
  const captions = lines.length ? `<rect x="${(W * 0.05).toFixed(0)}" y="${(y0 - fs0).toFixed(0)}" width="${(W * 0.9).toFixed(0)}" height="${(lines.length * fs0 * 1.25 + 16).toFixed(0)}" rx="10" fill="#000" opacity="0.55"/>` + lines.map((l, i) => `<text x="${W / 2}" y="${(y0 + i * fs0 * 1.25).toFixed(0)}" font-family="Arial,Helvetica,sans-serif" font-weight="800" font-size="${fs0}" fill="#fff" text-anchor="middle">${l.replace(/[<&>]/g, " ")}</text>`).join("") : "";
  return { ...d, frame: (t) => {
    const a = scene.transition_in === "cut" ? 1 : Math.min(1, t / FADE), b = scene.transition_out === "cut" ? 1 : Math.min(1, (d.duration - t) / FADE), k = Math.max(0, Math.min(a, b));
    return d.frame(t) + captions + (k < 1 ? `<rect width="${W}" height="${H}" fill="#000" opacity="${((1 - k) * 0.6).toFixed(3)}"/>` : "");
  } };
}

// a drawn scene is kept under this name: what it draws (manifest.sceneHash) plus what only this film adds around it
const sceneKey = (film, s) => require("crypto").createHash("sha256").update(manifestLib.sceneHash(film, s) + "|" + [film.narration.enabled, s.captions.on, film.narration.enabled ? "" : s.narration_text, s.transition_in, s.transition_out].join("|")).digest("hex").slice(0, 40);

// opts: { dir, ffmpeg, run, duration, tts, voice, approvedVoice, music, captions, onProgress(0..1), onStep(text), signal }
// -> { file, scenes:[{ id, hash, cached }], seconds, voiced, srt, warnings, notes }
async function assemble(manifest, o) {
  const { dir, run } = o, onStep = o.onStep || (() => {}), onProgress = o.onProgress || (() => {}), warnings = [], notes = [];
  fs.mkdirSync(path.join(dir, "clips"), { recursive: true });
  const stop = blockers(manifest);
  if (stop.length) throw Object.assign(new Error(`Scene ${stop[0].scene} (${stop[0].renderer.replace("_", " ")}) cannot be made yet: ${stop[0].why}.${stop.length > 1 ? ` ${stop.length - 1} more scene(s) are in the same position.` : ""}`), { status: 422, blockers: stop });
  let film = manifest, tracks = [];
  if (manifest.narration.enabled) {
    if (!o.approvedVoice) throw Object.assign(new Error("The narration costs money. Approve its price first."), { status: 402 });
    onStep("Recording the narration");
    const v = view(manifest);
    tracks = await audio.narrate(v, { tts: o.tts, voice: o.voice || audio.DEFAULT_VOICE, dir, duration: o.duration, signal: o.signal });
    const fitted = audio.fitToAudio(v, tracks);
    film = JSON.parse(JSON.stringify(manifest)); // the picture waits for the voice: the scene takes the longer of its own time and the voice
    let at = 0; film.scenes.forEach((s, i) => { s.duration = fitted.scenes[i].dur; s.narration_start = +at.toFixed(3); at += s.duration; s.narration_end = +at.toFixed(3); });
  }
  const done = [], events = []; let at = 0;
  for (let i = 0; i < film.scenes.length; i++) {
    if (o.signal && o.signal.aborted) throw Object.assign(new Error("cancelled"), { cancelled: true });
    const s = film.scenes[i], hash = sceneKey(film, s);
    const file = path.join(dir, "clips", hash + ".mp4"), cached = fs.existsSync(file);
    onStep(`Drawing scene ${i + 1} of ${film.scenes.length}${cached ? " (already drawn)" : ""}`);
    const d = R.prepare(s, film);
    if (!cached) await R.renderClip(dressed({ ...d, duration: s.duration }, s, film), { file: file + ".part.mp4", fps: film.fps }).then(() => fs.renameSync(file + ".part.mp4", file));
    for (const e of d.events || []) if (e.t < s.duration) events.push({ t: +(at + e.t).toFixed(3), type: e.type });
    for (const e of s.sound_effects) events.push({ t: +(at + e.t).toFixed(3), type: e.type });
    done.push({ id: s.scene_id, hash, cached, file });
    at += s.duration; onProgress(0.8 * (i + 1) / film.scenes.length);
  }
  for (const s of film.scenes) if (s.transition_in === "slide" || s.transition_in === "zoom" || s.transition_out === "slide" || s.transition_out === "zoom") { notes.push("The slide and zoom transitions are drawn as a fade for now."); break; }
  // join the scenes (they share one codec, so nothing is re-encoded)
  onStep("Joining the scenes");
  const list = path.join(dir, "list.txt"), silent = path.join(dir, "silent.mp4");
  fs.writeFileSync(list, done.map((c) => `file '${c.file.replace(/\\/g, "/").replace(/'/g, "'\\''")}'`).join("\n"));
  await run(["-y", "-f", "concat", "-safe", "0", "-i", list, "-c", "copy", silent], dir);
  // the sound: narration and music through the Explainer Studio's mix, then the action's own effects on top
  onStep(tracks.length || o.music ? "Mixing the sound" : "Finishing");
  const mode = film.audio.mode, effectsOn = mode !== "silent" && mode !== "narration", voiced = tracks.length > 0;
  const base = path.join(dir, effectsOn ? "base.mp4" : "final.mp4");
  const out = await audio.assemble({ video: silent, manifest: view(film), tracks, music: o.music || null, captions: voiced && o.captions !== "none" ? (o.captions || "burn") : "none", out: base, dir, run, duration: o.duration, fontsDir: o.fontsDir });
  warnings.push(...out.warnings);
  const total = film.scenes.reduce((a, s) => a + s.duration, 0);
  if (effectsOn && events.length) {
    const wav = path.join(dir, "effects.wav"); fs.writeFileSync(wav, ink.synth(events.sort((p, q) => p.t - q.t), total));
    const had = voiced || !!o.music;
    await run(had ? ["-y", "-i", base, "-i", wav, "-filter_complex", `[1:a]volume=0.7,aresample=48000[fx];[0:a][fx]amix=inputs=2:normalize=0:duration=first[a]`, "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", path.join(dir, "final.mp4")]
      : ["-y", "-i", base, "-i", wav, "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-shortest", "-movflags", "+faststart", path.join(dir, "final.mp4")], dir);
    fs.rmSync(base, { force: true });
  } else if (effectsOn) fs.renameSync(base, path.join(dir, "final.mp4"));
  fs.rmSync(silent, { force: true });
  onProgress(1);
  return { file: path.join(dir, "final.mp4"), scenes: done.map(({ id, hash, cached }) => ({ id, hash, cached })), seconds: total, voiced, srt: out.srt, warnings, notes, film };
}

module.exports = { sceneKey, assemble, blockers, view, dressed, LOCAL };
